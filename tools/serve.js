#!/usr/bin/env node
/*
 * 本地预览服务器：指向 dist/，并给所有响应加 Access-Control-Allow-Origin: *。
 *
 * 为什么不用 python -m http.server：
 *   它连 Content-Type 都靠猜，也没有 CORS 头 —— 有些独立页、外链资源靠那个头
 *   才能正常加载。这里统一带上。
 *   注意：评论区的自定义配色现在不受这个影响 —— giscus.app 是 https 公网页面，
 *   来取 http://localhost 的 CSS 会被 Chrome 的本地网络访问检查拦住（权限层，
 *   加头也过不去），所以 script.js 在 localhost 下直接用 giscus 内置主题。
 *   详见 js/script.js 里 giscusThemeUrl() 的注释。
 *
 * 本地文章编辑器（http://localhost:PORT/editor/）的保存接口也在这里：
 *   GET  /__editor/status   告诉编辑器「有本地保存接口」
 *   POST /__editor/save     把导出的 .md 直接写进仓库的 posts/（而不是浏览器下载目录）
 *   接口只认本机（127.0.0.1 / ::1）同源请求，且不返回 CORS 头，别的网页和局域网设备调不到；
 *   线上 GitHub Pages 没有这个接口，编辑器会自动退回浏览器下载。
 *
 * 用法：
 *   npm run build
 *   node tools/serve.js          # 默认 http://localhost:8000
 *   node tools/serve.js 8080     # 换端口
 *
 * 只服务 dist/：/posts/<id>/ 这种文章地址只存在于产物里，对着仓库根预览会 404。
 */

'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', 'dist');
const REPO_ROOT = path.resolve(__dirname, '..');
const POSTS_DIR = path.join(REPO_ROOT, 'posts');
/* 编辑器里删除的文章不直接删掉，移到仓库根目录的「回收站/」里，误删还能找回 */
const RECYCLE_DIR = path.join(REPO_ROOT, '回收站');
const PORT = Number(process.argv[2]) || 8000;
const MAX_BODY = 32 * 1024 * 1024;

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.xml': 'application/xml; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.mp3': 'audio/mpeg',
};

if (!fs.existsSync(ROOT)) {
    console.error('[serve] dist/ 不存在，先跑 npm run build');
    process.exit(1);
}

function send(res, status, body, type) {
    res.writeHead(status, {
        'Content-Type': type || 'text/plain; charset=utf-8',
        /* 关键：让 giscus.app 的 iframe 能跨域取到 css/giscus-annie-*.css */
        'Access-Control-Allow-Origin': '*',
        /* 还要这两条：giscus.app 是 https 公网页面，来取 http://localhost 算
           「公网 → 本地网络」，Chrome 会做 Local Network Access 检查。
           这两个头是放行的必要条件（预检响应里缺了就直接拒），但光有头还不够：
           浏览器那侧还得允许本站访问本地网络，否则 console 里还是
           corsError: LocalNetworkAccessPermissionDenied —— 主题 CSS 一失效，
           登录后的评论编辑器就只剩一行「写评论」和一片空白。
           所以 script.js 的 giscusThemeUrl() 在本地还会退回内置主题，不指望这条。
           带 Private-Network 的是旧名字，Chrome 138 以前叫 PNA，一起留着。 */
        'Access-Control-Allow-Local-Network': 'true',
        'Access-Control-Allow-Private-Network': 'true',
        'Cache-Control': 'no-store',
    });
    res.end(body);
}

/* ==================== 本地文章编辑器保存接口 ====================
   只在本地预览时可用（线上静态页没有这些路由）。
   只认本机回环地址 + 同源页面，响应也不带 Access-Control-Allow-Origin，
   避免别的网站或局域网设备借这个接口往仓库 posts/ 里写文件。 */

function isLoopbackAddress(addr) {
    return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function editorRequestAllowed(req) {
    if (!isLoopbackAddress(req.socket && req.socket.remoteAddress)) return false;

    /* Host 必须是本机地址：防 DNS rebinding 把别的域名指到 127.0.0.1 */
    const host = String(req.headers.host || '');
    const hostname = host.replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
    if (hostname !== 'localhost' && hostname !== '127.0.0.1' && hostname !== '::1') return false;

    /* 同源 POST 会带 Origin；必须和当前 Host 完全一致 */
    const origin = req.headers.origin;
    if (origin && origin !== 'http://' + host && origin !== 'https://' + host) return false;

    /* 现代浏览器的同源 / 直接访问标记；跨站 fetch 一定带 cross-site */
    const site = req.headers['sec-fetch-site'];
    if (site && site !== 'same-origin' && site !== 'none') return false;

    return true;
}

function sendApi(res, status, payload) {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Length': Buffer.byteLength(body),
        /* 刻意不带 Access-Control-Allow-Origin */
    });
    res.end(body);
}

/* 文件名只保留纯文件名：去掉路径分隔符、控制字符、Windows 非法字符；强制 .md 结尾 */
function sanitizeFilename(raw) {
    let name = String(raw == null ? '' : raw)
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .replace(/[\\/:*?"<>|]/g, '')
        .trim();
    name = path.basename(name);
    if (!name || name.startsWith('.')) return '';
    if (!/\.md$/i.test(name)) name += '.md';
    if (name.length > 140) name = name.slice(0, 137) + '.md';
    return name;
}

/* posts/ 下的目标文件：文件名清洗后必须仍在 posts 目录里 */
function resolvePostFile(raw) {
    const filename = sanitizeFilename(raw);
    if (!filename) return null;
    const filePath = path.join(POSTS_DIR, filename);
    if (path.dirname(filePath) !== POSTS_DIR) return null;
    return { filename: filename, filePath: filePath };
}

/* 读 front matter 里的几个字段（只用来在目录里展示，不做完整 YAML 解析） */
function parsePostMeta(content) {
    const meta = { id: null, title: '', date: '', tags: '', pinned: false };
    const matched = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(String(content || ''));
    if (!matched) return meta;
    matched[1].split(/\r?\n/).forEach(function (line) {
        const at = line.indexOf(':');
        if (at < 0) return;
        const key = line.slice(0, at).trim().toLowerCase();
        const value = line.slice(at + 1).trim().replace(/^["']|["']$/g, '');
        if (key === 'id') {
            const n = parseInt(value, 10);
            if (isFinite(n)) meta.id = n;
        } else if (key === 'title') meta.title = value;
        else if (key === 'date') meta.date = value;
        else if (key === 'tags') meta.tags = value;
        else if (key === 'pinned') meta.pinned = /^(true|yes|1)$/i.test(value);
    });
    return meta;
}

/* 自动读取 posts/ 目录：按文章 id 倒序（新的在前），给编辑器「目录」用 */
function listPosts() {
    let names = [];
    try {
        names = fs.readdirSync(POSTS_DIR, { withFileTypes: true })
            .filter(function (entry) { return entry.isFile() && /\.md$/i.test(entry.name); })
            .map(function (entry) { return entry.name; });
    } catch (error) {
        names = [];
    }
    const posts = names.map(function (file) {
        const full = path.join(POSTS_DIR, file);
        let stat = null;
        let content = '';
        try { stat = fs.statSync(full); } catch (error) {}
        try { content = fs.readFileSync(full, 'utf8').slice(0, 4096); } catch (error) {}
        const meta = parsePostMeta(content);
        return {
            file: file,
            id: meta.id,
            title: meta.title || file.replace(/\.md$/i, ''),
            date: meta.date,
            tags: meta.tags,
            pinned: meta.pinned,
            size: stat ? stat.size : 0,
            mtime: stat ? stat.mtimeMs : 0,
        };
    });
    posts.sort(function (a, b) {
        const ai = a.id == null ? -1 : a.id;
        const bi = b.id == null ? -1 : b.id;
        if (ai !== bi) return bi - ai;
        return a.file.localeCompare(b.file, 'zh');
    });
    return posts;
}

/* 读取请求体 JSON（带大小上限），供删除接口用 */
function readJsonBody(req, res, callback) {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', function (chunk) {
        size += chunk.length;
        if (size > MAX_BODY) {
            tooLarge = true;
            chunks.length = 0;
            return;
        }
        if (!tooLarge) chunks.push(chunk);
    });
    req.on('error', function () {
        if (!res.headersSent) sendApi(res, 400, { ok: false, error: '读取请求失败' });
    });
    req.on('end', function () {
        if (tooLarge) {
            sendApi(res, 413, { ok: false, error: '内容太大（超过 32MB）' });
            return;
        }
        let payload;
        try {
            payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch (error) {
            sendApi(res, 400, { ok: false, error: '请求不是合法的 JSON' });
            return;
        }
        callback(payload || {});
    });
}

/* 删除 = 把 posts/xxx.md 移到仓库根目录的「回收站/」；重名时加时间戳后缀 */
function handleEditorDelete(req, res) {
    readJsonBody(req, res, function (payload) {
        const target = resolvePostFile(payload.filename);
        if (!target) {
            sendApi(res, 400, { ok: false, error: '文件名不合法' });
            return;
        }
        let stat = null;
        try { stat = fs.statSync(target.filePath); } catch (error) {}
        if (!stat || !stat.isFile()) {
            sendApi(res, 404, { ok: false, error: '文件不存在：posts/' + target.filename });
            return;
        }
        try {
            fs.mkdirSync(RECYCLE_DIR, { recursive: true });
            let recycledName = target.filename;
            let destination = path.join(RECYCLE_DIR, recycledName);
            if (fs.existsSync(destination)) {
                const now = new Date();
                const pad = function (n) { return (n < 10 ? '0' : '') + n; };
                const stamp = now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) +
                    '-' + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds());
                recycledName = target.filename.replace(/\.md$/i, '') + '-' + stamp + '.md';
                destination = path.join(RECYCLE_DIR, recycledName);
            }
            fs.renameSync(target.filePath, destination);
            console.log('[serve] 已移到回收站：回收站/' + recycledName);
            sendApi(res, 200, { ok: true, filename: target.filename, recycledTo: '回收站/' + recycledName });
        } catch (error) {
            sendApi(res, 500, { ok: false, error: '移动到回收站失败：' + (error && error.message ? error.message : error) });
        }
    });
}

function handleEditorSave(req, res) {
    const chunks = [];
    let size = 0;
    let tooLarge = false;

    req.on('data', function (chunk) {
        size += chunk.length;
        if (size > MAX_BODY) {
            tooLarge = true;
            chunks.length = 0;
            return;
        }
        if (!tooLarge) chunks.push(chunk);
    });

    req.on('error', function () {
        if (!res.headersSent) sendApi(res, 400, { ok: false, error: '读取请求失败' });
    });

    req.on('end', function () {
        if (tooLarge) {
            sendApi(res, 413, { ok: false, error: '内容太大（超过 32MB），没有保存' });
            return;
        }

        let payload;
        try {
            payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch (error) {
            sendApi(res, 400, { ok: false, error: '请求不是合法的 JSON' });
            return;
        }
        if (!payload || typeof payload.content !== 'string') {
            sendApi(res, 400, { ok: false, error: '缺少正文内容' });
            return;
        }

        const filename = sanitizeFilename(payload.filename);
        if (!filename) {
            sendApi(res, 400, { ok: false, error: '文件名不合法' });
            return;
        }
        const filePath = path.join(POSTS_DIR, filename);
        if (path.dirname(filePath) !== POSTS_DIR) {
            sendApi(res, 400, { ok: false, error: '文件名不合法' });
            return;
        }

        const exists = fs.existsSync(filePath);
        if (exists && !payload.overwrite) {
            sendApi(res, 409, { ok: false, exists: true, filename: filename, error: '文件已存在' });
            return;
        }

        try {
            fs.mkdirSync(POSTS_DIR, { recursive: true });
            fs.writeFileSync(filePath, payload.content.replace(/\r\n?/g, '\n'), 'utf8');
        } catch (error) {
            sendApi(res, 500, { ok: false, error: '写入失败：' + (error && error.message ? error.message : error) });
            return;
        }

        console.log('[serve] 编辑器已保存 posts/' + filename + (exists ? '（覆盖）' : ''));
        sendApi(res, 200, { ok: true, filename: filename, path: 'posts/' + filename });
    });
}

function handleEditorApi(req, res, pathname) {
    if (!editorRequestAllowed(req)) {
        sendApi(res, 403, { ok: false, error: '只允许本机同源页面的请求' });
        return;
    }
    if (pathname === '/__editor/status') {
        if (req.method !== 'GET') {
            sendApi(res, 405, { ok: false, error: 'Method Not Allowed' });
            return;
        }
        sendApi(res, 200, { ok: true, savesDirect: true, postsDir: 'posts', recycleDir: '回收站' });
        return;
    }
    if (pathname === '/__editor/save') {
        if (req.method !== 'POST') {
            sendApi(res, 405, { ok: false, error: 'Method Not Allowed' });
            return;
        }
        handleEditorSave(req, res);
        return;
    }
    /* 目录：列出 posts/*.md（只读文件名与 front matter 概要） */
    if (pathname === '/__editor/posts') {
        if (req.method !== 'GET') {
            sendApi(res, 405, { ok: false, error: 'Method Not Allowed' });
            return;
        }
        sendApi(res, 200, { ok: true, postsDir: 'posts', recycleDir: '回收站', posts: listPosts() });
        return;
    }
    /* 单篇文章：?file=<文件名> 取原始 Markdown 文本 */
    if (pathname === '/__editor/post') {
        if (req.method !== 'GET') {
            sendApi(res, 405, { ok: false, error: 'Method Not Allowed' });
            return;
        }
        let fileParam = '';
        try { fileParam = new URL(req.url, 'http://localhost').searchParams.get('file') || ''; } catch (error) {}
        const target = resolvePostFile(fileParam);
        if (!target || !fs.existsSync(target.filePath)) {
            sendApi(res, 404, { ok: false, error: '文件不存在：posts/' + (fileParam || '') });
            return;
        }
        try {
            const content = fs.readFileSync(target.filePath, 'utf8');
            sendApi(res, 200, { ok: true, filename: target.filename, content: content });
        } catch (error) {
            sendApi(res, 500, { ok: false, error: '读取失败：' + (error && error.message ? error.message : error) });
        }
        return;
    }
    /* 删除：移到仓库根目录「回收站/」 */
    if (pathname === '/__editor/delete') {
        if (req.method !== 'POST') {
            sendApi(res, 405, { ok: false, error: 'Method Not Allowed' });
            return;
        }
        handleEditorDelete(req, res);
        return;
    }
    sendApi(res, 404, { ok: false, error: 'Not Found' });
}

const server = http.createServer(function (req, res) {
    let pathname;
    try {
        pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch (e) {
        send(res, 400, 'Bad Request');
        return;
    }

    /* 编辑器保存接口：在通用 OPTIONS 之前处理，且只认本机同源（响应不带 CORS 头） */
    if (pathname.indexOf('/__editor/') === 0) {
        handleEditorApi(req, res, pathname);
        return;
    }

    /* 预检：普通 CORS 预检 + Chrome 的 Private Network Access 预检都走这里。
       PNA 那条必须回 2xx 并带上 Access-Control-Allow-Private-Network，
       否则 giscus.app（https）取不到本机的主题 CSS。 */
    if (req.method === 'OPTIONS') {
        res.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
            'Access-Control-Allow-Headers': '*',
            'Access-Control-Allow-Local-Network': 'true',
            'Access-Control-Allow-Private-Network': 'true',
            'Access-Control-Max-Age': '600',
        });
        res.end();
        return;
    }

    let filePath = path.join(ROOT, pathname);
    /* 防目录穿越：URL 里的 ../ 不能跳出 dist/ */
    if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
        send(res, 403, 'Forbidden');
        return;
    }

    try {
        if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
            filePath = path.join(filePath, 'index.html');
        }
    } catch (e) {
        send(res, 500, 'Internal Server Error');
        return;
    }

    fs.readFile(filePath, function (error, data) {
        if (error) {
            send(res, 404, '404 Not Found');
            return;
        }
        send(res, 200, data, MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream');
    });
});

server.listen(PORT, function () {
    console.log('[serve] dist/ → http://localhost:' + PORT + '（已带 Access-Control-Allow-Origin: *）');
    console.log('[serve] 文章编辑器 → http://localhost:' + PORT + '/editor/ （导出直接写入仓库 posts/）');
    console.log('[serve] 评论框在 localhost 下用 giscus 内置主题（Chrome 不让 giscus.app 取本机 CSS）');
    console.log('[serve] Ctrl+C 退出');
});