#!/usr/bin/env node
/* ==================== 电影片源黑边检测（生成 videos.js 的 crop） ====================

   为什么要有这个脚本：
   movie/videos.js 里的 crop 用来告诉播放器「片源像素里自带多少黑边」，
   这样水印才能贴到真正画面的左上角（见 movie/player.js 的 layoutWatermark）。
   有些片源是 1920×1080 的 16:9 画幅，但上下烧死了 2.39:1 的黑边，文件本身
   读不出这层信息；跨域视频又没法在页面里用 canvas 读像素，所以新增这类片子时，
   在本机跑一次这个脚本，自动把 top / bottom / left / right 算好写回 videos.js。

   用法（在仓库根目录）：
       node tools/detect-movie-crop.js 深海
       node tools/detect-movie-crop.js 深海 复仇者联盟3
       node tools/detect-movie-crop.js --all
       node tools/detect-movie-crop.js 深海 --fracs=0.25,0.55   # 可选：采样时间（占片长比例）

   它做的事：
     1. 从 movie/videos.js 读出片单（沙箱里求值 window.ANNIE_MOVIE_VIDEOS，不改文件格式）
     2. 在临时目录写一个测试页，用无头 Chrome 通过 file:// 打开：
        视频被拉伸铺满 960×540 视口（object-fit: fill，不引入播放器自己的黑边），
        按片长比例跳到某一帧后截屏
        （用 file:// 而不是本地 HTTP：实测 HTTP 下虚拟时间会先耗尽，截图全黑）
     3. 纯 Node 解码 PNG，按行 / 列中位亮度找黑边，多个采样取「最小黑边」（避免暗场误判）
     4. 把结果四舍五入到 4 位小数写回 movie/videos.js（已有 crop 就原位更新）
       检测不到黑边就不写 crop；若原本已有 crop 会移除（例如片源更新成无内嵌黑边 /
       本身是宽银幕尺寸，靠播放器 contain 自动留边；旧 crop 留着会把水印压进画面里）。

   说明：
     - 需要本机有 Chrome 或 Edge（可用环境变量 CHROME_PATH 指定路径）。
     - 只用 Node 自带模块，不需要 npm 包、不需要 ffmpeg，也不会改 dist/。
     - 无头 Chrome 复用固定 profile 目录（%TEMP%/annie106-crop-detect），
       不是每次新建临时目录，避免在 TEMP 里堆一堆 profile。
     - 只对「黑边烧在画面像素里」的片源生效。像 1920×800 这种文件本身就是
       宽银幕尺寸的片子，播放器 contain 会自动留边，检测结果也是无黑边，
       不会写 crop。
   ================================================================ */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');
const { pathToFileURL } = require('url');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const VIDEOS_FILE = path.join(ROOT, 'movie', 'videos.js');
const WORK_DIR = path.join(os.tmpdir(), 'annie106-crop-detect');
const PROFILE_DIR = path.join(WORK_DIR, 'chrome-profile');
const SHOT_W = 960;
const SHOT_H = 540;
const DEFAULT_FRACS = [0.35, 0.60];
const MIN_BAR_FRAC = 0.004;        // 低于 0.4% 视为噪点，不写 crop
const DARK_ROW = 3;                // 行 / 列中位亮度低于它算黑边（0~255）
const MAX_BAR_FRAC = 0.45;         // 单边超过 45% 视为异常
const CHROME_TIMEOUT = 120000;
const DEBUG = process.env.CROP_DEBUG === '1';

/* 找本机浏览器：优先 CHROME_PATH，其次常见安装位置 */
function findChrome() {
    const local = process.env.LOCALAPPDATA || '';
    const candidates = [
        process.env.CHROME_PATH,
        process.env.CHROME_BIN,
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        local ? path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/usr/bin/google-chrome',
        '/usr/bin/google-chrome-stable',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser'
    ].filter(Boolean);
    for (const p of candidates) {
        try { if (fs.existsSync(p)) return p; } catch (e) {}
    }
    throw new Error('找不到 Chrome / Edge，可用环境变量 CHROME_PATH 指定浏览器路径');
}

/* 在沙箱里读出 movie/videos.js 的片单 */
function loadVideos() {
    const src = fs.readFileSync(VIDEOS_FILE, 'utf8');
    const sandbox = { window: {} };
    vm.runInNewContext(src, sandbox, { filename: 'movie/videos.js' });
    const list = sandbox.window.ANNIE_MOVIE_VIDEOS;
    if (!Array.isArray(list)) throw new Error('movie/videos.js 没有给出 ANNIE_MOVIE_VIDEOS 数组');
    return list;
}

/* 测试页：视频拉伸铺满视口（不产生额外黑边），按片长比例 seek 后等截图 */const PAGE_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><style>
html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#000}
video{display:block;width:100vw;height:100vh;object-fit:fill;background:#000}
</style></head><body><video id="v" muted playsinline preload="auto"></video><script>
(function () {
    var q = new URLSearchParams(location.search);
    var v = document.getElementById('v');
    var frac = parseFloat(q.get('f'));
    if (!isFinite(frac)) frac = 0.35;
    function seek() {
        var d = v.duration;
        if (!isFinite(d) || d <= 0) return;
        var t = d * frac;
        if (t > d - 0.25) t = Math.max(0, d - 0.25);
        try { v.currentTime = t; } catch (e) {}
    }
    v.addEventListener('loadedmetadata', seek);
    v.addEventListener('loadeddata', function () {
        if (!v.seeking && v.currentTime === 0) seek();
    });
    v.addEventListener('error', function () {
        document.body.style.background = '#004400';
    });
    v.src = q.get('url');
    try { v.load(); } catch (e) {}
})();
</script></body></html>`;

/* 纯 Node 解码 8-bit RGB / RGBA PNG（Chrome 截图不会交错） */
function decodePng(file) {
    const buf = fs.readFileSync(file);
    if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47 || buf.readUInt32BE(4) !== 0x0d0a1a0a) {
        throw new Error('不是有效的 PNG 文件');
    }
    let pos = 8;
    let width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0;
    const idat = [];
    while (pos + 8 <= buf.length) {
        const len = buf.readUInt32BE(pos);
        const type = buf.toString('ascii', pos + 4, pos + 8);
        const data = buf.subarray(pos + 8, pos + 8 + len);
        pos += 12 + len;
        if (type === 'IHDR') {
            width = data.readUInt32BE(0);
            height = data.readUInt32BE(4);
            bitDepth = data[8];
            colorType = data[9];
            interlace = data[12];
        } else if (type === 'IDAT') {
            idat.push(data);
        } else if (type === 'IEND') {
            break;
        }
    }
    if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6) || interlace !== 0) {
        throw new Error('不支持的 PNG 格式（bitDepth=' + bitDepth + ' colorType=' + colorType + '）');
    }
    const ch = colorType === 6 ? 4 : 3;
    const raw = zlib.inflateSync(Buffer.concat(idat));
    const stride = width * ch;
    const out = Buffer.alloc(stride * height);
    let p = 0;
    for (let y = 0; y < height; y++) {
        const filter = raw[p++];
        const rowOff = y * stride;
        const prevOff = rowOff - stride;
        for (let x = 0; x < stride; x++) {
            const b = raw[p + x];
            let val;
            if (filter === 0) {
                val = b;
            } else {
                const a = x >= ch ? out[rowOff + x - ch] : 0;
                const up = y > 0 ? out[prevOff + x] : 0;
                const c = (x >= ch && y > 0) ? out[prevOff + x - ch] : 0;
                if (filter === 1) val = b + a;
                else if (filter === 2) val = b + up;
                else if (filter === 3) val = b + ((a + up) >> 1);
                else if (filter === 4) {
                    const pa = Math.abs(up - c), pb = Math.abs(a - c), pc = Math.abs(a + up - 2 * c);
                    val = b + ((pa <= pb && pa <= pc) ? a : (pb <= pc ? up : c));
                } else {
                    throw new Error('PNG 过滤类型异常：' + filter);
                }
                val &= 255;
            }
            out[rowOff + x] = val;
        }
        p += stride;
    }
    return { width, height, ch, data: out };
}

function median(values) {
    values.sort((a, b) => a - b);
    return values[values.length >> 1];
}

/* 从一帧截图里量黑边比例；整帧全黑 / 正常无法判定时返回 null */
function analyzeFrame(img) {
    const w = img.width, h = img.height, ch = img.ch, d = img.data;
    const lumAt = (x, y) => {
        const i = (y * w + x) * ch;
        return d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
    };
    const rowStep = Math.max(1, Math.round(w / 180));
    /* 行亮度用画面中间 60% 的宽度取中位数：避开字幕（稀疏白字）和左右黑边，
       字幕不会把黑边行整体照亮，左右 pillarbox 也不会影响上下判定 */
    const rowMedians = new Float64Array(h);
    const x0 = Math.floor(w * 0.20), x1 = Math.ceil(w * 0.80);
    for (let y = 0; y < h; y++) {
        const vals = [];
        for (let x = x0; x < x1; x += rowStep) vals.push(lumAt(x, y));
        rowMedians[y] = vals.length ? median(vals) : 0;
    }
    let maxRow = 0;
    for (let y = 0; y < h; y++) if (rowMedians[y] > maxRow) maxRow = rowMedians[y];
    if (maxRow < 4) return null; // 全黑帧 / 没加载出画面
    /* 阈值跟着这一帧的亮度走：缩放到 960×540 后，黑边和画面的交界会混出一行
       中间亮度（约亮场的 8%），固定阈值 3 会把它算进画面、黑边少算 1px；
       按画面峰值取 8% 就能把这条过渡行归回黑边，暗场也不会误判。 */
    const rowCut = Math.max(DARK_ROW, Math.min(24, maxRow * 0.08));

    let top = 0;
    while (top < h && rowMedians[top] < rowCut) top++;
    let bottom = h - 1;
    while (bottom >= 0 && rowMedians[bottom] < rowCut) bottom--;
    if (bottom <= top) return null;
    const picH = bottom - top + 1;
    const topFrac = top / h;
    const bottomFrac = (h - 1 - bottom) / h;
    if (picH < h * 0.1 || topFrac > MAX_BAR_FRAC || bottomFrac > MAX_BAR_FRAC) return null;

    /* 左右黑边：只看上下黑边之间的画面行（避开上下黑边与字幕带） */
    const ys = Math.max(top + Math.round(picH * 0.12), Math.round(h * 0.22));
    const ye = Math.min(bottom - Math.round(picH * 0.12), Math.round(h * 0.78));
    const colStep = Math.max(1, Math.round((ye - ys) / 160));
    const colMedians = new Float64Array(w);
    let maxCol = 0;
    for (let x = 0; x < w; x++) {
        const vals = [];
        for (let y = ys; y <= ye; y += colStep) vals.push(lumAt(x, y));
        const m = vals.length ? median(vals) : 0;
        colMedians[x] = m;
        if (m > maxCol) maxCol = m;
    }
    if (maxCol < 4) return null;
    const colCut = Math.max(DARK_ROW, Math.min(24, maxCol * 0.08));
    let left = 0;
    while (left < w && colMedians[left] < colCut) left++;
    let right = w - 1;
    while (right >= 0 && colMedians[right] < colCut) right--;
    if (right <= left) return null;
    let leftFrac = left / w;
    let rightFrac = (w - 1 - right) / w;
    if (leftFrac > MAX_BAR_FRAC) leftFrac = 0;
    if (rightFrac > MAX_BAR_FRAC) rightFrac = 0;

    return { top: topFrac, bottom: bottomFrac, left: leftFrac, right: rightFrac };
}

function runChrome(chrome, args) {
    return new Promise((resolve) => {
        let settled = false;
        let timer = 0;
        let child;
        const done = (result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(result);
        };
        try {
            child = spawn(chrome, args, { stdio: 'ignore', windowsHide: true });
        } catch (e) {
            done({ error: e });
            return;
        }
        timer = setTimeout(() => {
            try { child.kill(); } catch (e) {}
            done({ error: new Error('Chrome 截图超时') });
        }, CHROME_TIMEOUT);
        child.on('error', (e) => done({ error: e }));
        child.on('close', (code) => done({ code }));
    });
}

/* 截一帧并返回黑边比例；失败 / 全黑返回 null（由调用方重试另一比例） */
async function sampleFrame(chrome, pageFileUrl, url, frac, shotPath) {
    try { fs.unlinkSync(shotPath); } catch (e) {}
    const pageUrl = pageFileUrl + '?url=' + encodeURIComponent(url) + '&f=' + encodeURIComponent(String(frac));
    const args = [
        '--headless=new',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--disable-background-networking',
        '--mute-audio',
        '--hide-scrollbars',
        '--force-device-scale-factor=1',
        '--user-data-dir=' + PROFILE_DIR,
        '--window-size=' + SHOT_W + ',' + SHOT_H,
        '--virtual-time-budget=45000',
        '--screenshot=' + shotPath,
        pageUrl
    ];
    const r = await runChrome(chrome, args);
    if (r.error) throw r.error;
    if (!fs.existsSync(shotPath)) {
        if (DEBUG) console.error('[debug] 没生成截图：' + shotPath + ' exit=' + r.code);
        return null;
    }
    let res = null;
    try {
        const img = decodePng(shotPath);
        if (DEBUG) console.error('[debug] 截图 ' + img.width + 'x' + img.height + ' ' + shotPath);
        res = analyzeFrame(img);
        if (DEBUG && !res) console.error('[debug] 画面无法判定（全黑或黑边异常）');
    } finally {
        if (!DEBUG) { try { fs.unlinkSync(shotPath); } catch (e) {} }
    }
    return res;
}

const fmtNum = (n) => Number(n.toFixed(4)).toString();

/* 与 movie/player.js 的 toPlayableUrl 保持同一套：cdn.rlax.cn 的 .mp4 直链要补
   download=1 才会 302 到真正能播的签名直链，否则截到的是 HTML 播放页（全黑） */
function playableUrl(raw, stamp) {
    try {
        const u = new URL(String(raw || ''));
        if (u.hostname !== 'cdn.rlax.cn') return u.href;
        if (!u.searchParams.has('download')) u.searchParams.set('download', '1');
        if (stamp) u.searchParams.set('_r', String(stamp));
        return u.href;
    } catch (e) {
        return String(raw || '');
    }
}

function formatCrop(crop) {
    const parts = [];
    for (const key of ['top', 'bottom', 'left', 'right']) {
        const v = crop[key];
        if (v > 0) parts.push(key + ': ' + fmtNum(v));
    }
    return parts.length ? '{ ' + parts.join(', ') + ' }' : '';
}

/* 按片名找条目块，原位更新 / 在 url 行后插入 crop 行；不重排、不动其它注释 */
function updateVideosSource(src, cropByName) {
    const eol = src.indexOf('\r\n') >= 0 ? '\r\n' : '\n';
    const lines = src.split(/\r?\n/);
    const report = [];
    for (const name of Object.keys(cropByName)) {
        const crop = cropByName[name];
        const props = formatCrop(crop);
        let start = -1, end = -1;
        for (let i = 0; i < lines.length; i++) {
            if (!/^\s*\{\s*$/.test(lines[i])) continue;
            let j = i + 1;
            while (j < lines.length && !/^\s*\},?\s*$/.test(lines[j])) j++;
            let match = false;
            for (let k = i + 1; k < j; k++) {
                const m = lines[k].match(/^\s*name:\s*(['"])(.*?)\1\s*,?\s*$/);
                if (m && m[2] === name) { match = true; break; }
            }
            if (match) { start = i; end = j; break; }
            i = j;
        }
        if (start < 0) throw new Error('在 movie/videos.js 里找不到条目：' + name);
        let cropIdx = -1, urlIdx = -1;
        for (let k = start + 1; k < end; k++) {
            if (cropIdx < 0 && /^\s*crop:\s*\{/.test(lines[k])) cropIdx = k;
            if (urlIdx < 0 && /^\s*url:\s*/.test(lines[k])) urlIdx = k;
        }
        if (!props) {
            if (cropIdx >= 0) {
                lines.splice(cropIdx, 1);
                report.push({ name, action: 'remove', props: '未检测到黑边，已移除旧 crop' });
            } else {
                report.push({ name, action: 'none', props: '未检测到黑边' });
            }
            continue;
        }
        if (cropIdx >= 0) {
            const indent = (lines[cropIdx].match(/^(\s*)/) || ['', ''])[1];
            lines[cropIdx] = indent + 'crop: ' + props + ',';
            report.push({ name, action: 'update', props });
        } else {
            if (urlIdx < 0) throw new Error('条目 ' + name + ' 缺少 url 行，无法插入 crop');
            const indent = (lines[urlIdx].match(/^(\s*)/) || ['', ''])[1];
            lines.splice(urlIdx + 1, 0, indent + 'crop: ' + props + ',');
            report.push({ name, action: 'add', props });
        }
    }
    return { text: lines.join(eol), report };
}

function parseArgs(argv) {
    const names = [];
    let all = false;
    let fracs = DEFAULT_FRACS;
    for (const arg of argv) {
        if (arg === '--all') all = true;
        else if (arg === '--help' || arg === '-h') names.push('__help__');
        else if (arg.indexOf('--fracs=') === 0) {
            const arr = arg.slice('--fracs='.length).split(',').map(Number).filter((n) => isFinite(n) && n > 0 && n < 1);
            if (arr.length) fracs = arr;
        } else if (arg.indexOf('--') === 0) {
            throw new Error('未知参数：' + arg);
        } else {
            names.push(arg);
        }
    }
    return { names, all, fracs };
}

function printUsage(videos) {
    console.log('用法：node tools/detect-movie-crop.js <片名...> [--fracs=0.35,0.6]');
    console.log('      node tools/detect-movie-crop.js --all');
    console.log('片单：' + videos.map((v) => v.name).join('、'));
    console.log('已有 crop：' + (videos.filter((v) => v.crop && Object.keys(v.crop).length).map((v) => v.name).join('、') || '无'));
}

async function main() {
    let opts;
    try { opts = parseArgs(process.argv.slice(2)); } catch (e) {
        console.error(e.message);
        process.exit(1);
    }
    let videos = loadVideos();
    if (opts.names.indexOf('__help__') >= 0 || (!opts.names.length && !opts.all)) {
        printUsage(videos);
        process.exit(0);
    }
    const known = new Set(videos.map((v) => v.name));
    const unknown = opts.names.filter((n) => !known.has(n));
    if (unknown.length) {
        console.error('片单里没有：' + unknown.join('、'));
        printUsage(videos);
        process.exit(1);
    }
    const targets = opts.all ? videos : videos.filter((v) => opts.names.indexOf(v.name) >= 0);

    const chrome = findChrome();
    fs.mkdirSync(PROFILE_DIR, { recursive: true });
    /* 测试页走 file://：虚拟时间预算在本地 HTTP 页面上会先耗尽、截出全黑帧 */
    const pagePath = path.join(WORK_DIR, 'page.html');
    fs.writeFileSync(pagePath, PAGE_HTML, 'utf8');
    const pageFileUrl = pathToFileURL(pagePath).href;

    const updates = {};
    const failures = [];
    let shotNo = 0;
    for (const item of targets) {
        const frames = [];
        const errors = [];
        for (const frac of opts.fracs) {
            const shotPath = path.join(WORK_DIR, 'shot-' + (++shotNo) + '.png');
            try {
                const res = await sampleFrame(chrome, pageFileUrl, playableUrl(item.url, Date.now()), frac, shotPath);
                if (res) frames.push(res);
                else errors.push('比例 ' + frac + ' 没取到有效画面');
            } catch (e) {
                errors.push('比例 ' + frac + ' 截图失败：' + e.message);
            }
        }
        if (!frames.length) {
            failures.push(item.name + '：' + errors.join('；'));
            console.log('[失败] ' + item.name + '：' + errors.join('；'));
            continue;
        }
        /* 多个采样取「最小黑边」：黑边固定不变，暗场可能把整行判黑，取交集更稳 */
        const crop = {
            top: Math.min.apply(null, frames.map((f) => f.top)),
            bottom: Math.min.apply(null, frames.map((f) => f.bottom)),
            left: Math.min.apply(null, frames.map((f) => f.left)),
            right: Math.min.apply(null, frames.map((f) => f.right))
        };
        for (const key of Object.keys(crop)) {
            if (crop[key] < MIN_BAR_FRAC) crop[key] = 0;
            else crop[key] = Math.round(crop[key] * 10000) / 10000;
        }
        updates[item.name] = crop;
        const preview = formatCrop(crop) || '未检测到黑边';
        console.log('[完成] ' + item.name + '（有效采样 ' + frames.length + '/' + opts.fracs.length + '）：' + preview);
    }

    if (Object.keys(updates).length) {
        const src = fs.readFileSync(VIDEOS_FILE, 'utf8');
        const { text, report } = updateVideosSource(src, updates);
        if (text !== src) fs.writeFileSync(VIDEOS_FILE, text, 'utf8');
        for (const r of report) {
            const label = r.action === 'add' ? '已写入'
                : (r.action === 'update' ? '已更新'
                    : (r.action === 'remove' ? '已移除' : '未改动'));
            console.log('  · ' + r.name + '：' + label + ' ' + r.props);
        }
        console.log('已更新 movie/videos.js');
    }
    if (failures.length) {
        console.error('有 ' + failures.length + ' 部影片没测出来，未写入：');
        for (const f of failures) console.error('  - ' + f);
        process.exit(1);
    }
}

main().catch((e) => {
    console.error(e && e.stack ? e.stack : e);
    process.exit(1);
});
