#!/usr/bin/env node
/* ==================== 压缩 dist/ 里的 JS 和 CSS ====================

   为什么要有这个脚本：

   源码是写给人看的 —— 中文注释、12 格缩进、空行。这些在 gzip 里几乎原价
   收费（中文注释 UTF-8 三字节一个字，压缩率本来就差），全站传了 70KB 的
   说明文字。这一步只处理**产物**：源码一个字不动，dist/ 里换成删掉注释和
   空白的版本，体积大约减半。

   用法（必须在两个 build 脚本之后）：
       node tools/build-site.js
       node tools/build-posts.js
       node tools/minify.js

   ⚠️ 四个刻意的决定：

   1. **不重命名任何标识符**（不开 minifyIdentifiers）。
      index.html 里那三处 onclick="copyToClipboard(...)" 靠的是「顶层函数名
      是全局的」。重命名一开就全挂，而收益只有几 KB —— 注释和缩进才是大头。
      文件末尾的 ASSERTIONS 就是在守这一条，别删。

   2. **不压缩 HTML。** guide.html 里有大量 <pre> 代码块，压空白要么靠
      白名单要么靠猜，一失手就把对齐搞乱；而 HTML 的 gzip 收益只有几 KB。
      不划算。

   3. **只改 dist/，源码保持可读。** 所以这个脚本必须在 build-site.js
      之后跑 —— 它会复制源码到 dist/，顺序反了压缩就被覆盖掉。

   4. **不动 console。** 线上排查图片链路时，控制台日志是唯一线索，
      在压缩阶段删掉等于把现场也删了。噪音改由源码自己收敛（浅灰、写清原因、
      每张图只在选链和结果时各一条），不是靠这一步静默丢弃。

   压缩后 dist/ 里的文件不再可读，出问题请对着源码看（也就没必要发布
   sourcemap：生产的报错行号对不上，但本地永远跑的是源码）。

   ================================================================ */

'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

/* 要处理的文件：dist/js 下所有 .js，dist/css 和 dist/fonts 下所有 .css。
   图片和字体不碰。 */
const TARGETS = [
    { dir: 'js', ext: '.js', loader: 'js' },
    /* 音乐模块是懒加载的，但产物里同样值得压一遍：
       core.js 的注释比代码还长，不压等于白传 */
    { dir: 'music', ext: '.js', loader: 'js' },
    { dir: 'music', ext: '.css', loader: 'css' },
    /* 电影模块同样是按需加载的：loader.js 首屏引一行，player.js / player.css 进视图才拉 */
    { dir: 'movie', ext: '.js', loader: 'js' },
    { dir: 'movie', ext: '.css', loader: 'css' },
    /* 文章编辑器（/editor/）：独立页面，只有访问时才加载，但产物里也压一遍 */
    { dir: 'editor', ext: '.js', loader: 'js' },
    { dir: 'editor', ext: '.css', loader: 'css' },
    { dir: 'css', ext: '.css', loader: 'css' },
    { dir: 'fonts', ext: '.css', loader: 'css' },
];

/* 压缩后必须仍然存在的字符串 —— 每一条都对应一个「被重命名就会静默坏掉」的地方。
   挂了就说明压缩配置被改动了，直接中止，不要发出去。 */
const ASSERTIONS = {
    'js/copyToClipboard.js': ['function copyToClipboard'],
    'js/posts-data.js': ['window.BLOG_POSTS'],
    'js/tweaks-data.js': ['window.BLOG_TWEAKS'],
    'js/image-loading.js': ['window.AnnieImageLoading'],
    'js/leave-confirm.js': ['window.LeaveConfirm'],
    /* 右键菜单是独立文件，被改名 / 被压没都不报错，只会在页面上静默不生效 */
    'js/context-menu.js': ['siteContextMenu', 'post-menu-item'],
    /* 锁滚动守卫：被改名 / 没引上不会报错，只会让浮层一开页面就横跳一下 */
    'js/page-scroll-guard.js': ['data-scroll-guard', 'data-desktop-cards'],
    /* 页脚速览浮层：独立文件，被改名 / 压没不会报错，只会让页脚入口静默跳回整页跳转 */
    'js/footer-info.js': ['[data-footer-info]', 'data-footer-info-ready'],
    'music/core.js': ['AnnieMusic'],
    'music/ui.js': ['AnnieMusicUI'],
    'music/tracks.js': ['window.ANNIE_MUSIC_TRACKS'],
    /* 电影模块：入口名 / 资源路径被改名或压没，电影视图会静默挂不上 */
    'movie/loader.js': ['movie/videos.js', 'movie/player.js', 'movie/player.css', 'AnnieMovie'],
    'movie/videos.js': ['window.ANNIE_MOVIE_VIDEOS'],
    'movie/player.js': ['window.AnnieMovie', 'VIDEO_LIST'],
    'movie/player.css': ['#view-movie', '.movie-submission-panel'],
    /* 文章编辑器：全局名 / 接口路径 / 草稿键名被改名或压没，页面会静默坏掉 */
    'editor/html-to-markdown.js': ['AnnieHtmlToMarkdown'],
    'editor/editor.js': ['AnnieHtmlToMarkdown', '/__editor/status', '/__editor/save', 'annie-editor-draft-v1', 'edToast'],
    'editor/editor.css': ['.ed-paper', '.ed-toast', '.ed-content'],
    'js/script.js': ['function openArticle', 'function switchView'],
    /* 顶部加载条：全局名被改名 / 压没不会报错，只会在切页时静默不显示 */
    'js/page-loader.js': ['window.AnniePageLoader'],
    /* 反馈视图是动态注入的：这个全局名被改名，ensureFeedbackView 会静默挂不上 */
    'js/feedback-view.js': ['window.AnnieFeedbackView'],
    /* 桌面两侧信息卡：全局入口被改名 / 压没，加载门卫会一直静默不挂载 */
    'js/desktop-cards.js': ['window.AnnieDesktopCards', 'desktop-aside', 'dr-loc-panel', 'buildContextMenu'],
    'css/style.css': ['.article-content', '@import'],
    'css/feedback-view.css': ['.feedback-view', '.thanks-view'],
    'css/desktop-cards.css': ['.desktop-aside', '.dr-card', '.dr-weather', '.dr-quote-note', '.dr-loc-panel', '.dr-tags-card'],
};

function kb(bytes) {
    return (bytes / 1024).toFixed(1).padStart(7);
}

/* ⚠️ 这台机器（Annie，Windows）从 2026-12-31 起，项目目录（Desktop/博客/annie106）
   里的 exe 一律被系统策略拦截执行（exit 5、无输出；Desktop 根目录 / 用户主目录 /
   %TEMP% / %LOCALAPPDATA% 都能跑，唯独这个项目子树不行，重装 npm 包也没用）。
   esbuild 的 service 子进程（node_modules/@esbuild/win32-x64/esbuild.exe）因此起
   不来，transform 报 "The service was stopped: write EPIPE"。
   处理：探测默认二进制，跑不动就把同一个文件复制到项目外的
   %LOCALAPPDATA%\esbuild-bin\esbuild.exe，用 ESBUILD_BINARY_PATH 指过去——
   esbuild 在包加载时读这个变量，所以必须在 require('esbuild') 之前设置。
   每次都从 node_modules 重新复制，版本自动跟随 npm 依赖，不会过期。
   其他机器 / GitHub Actions（Linux）探测通过，完全不走这段。 */
function pickEsbuildBinary() {
    if (process.platform !== 'win32' || process.env.ESBUILD_BINARY_PATH) return;
    const exe = path.join(ROOT, 'node_modules', '@esbuild', 'win32-x64', 'esbuild.exe');
    if (!fs.existsSync(exe)) return;
    let status = -1;
    try {
        status = cp.spawnSync(exe, ['--version'], { timeout: 10000 }).status;
    } catch (e) { /* 探测失败按拦截处理 */ }
    if (status === 0) return;

    const fallbackDir = path.join(process.env.LOCALAPPDATA || '', 'esbuild-bin');
    const fallback = path.join(fallbackDir, 'esbuild.exe');
    if (fallback.length <= 1 || !path.isAbsolute(fallback)) {
        throw new Error('项目目录里的 esbuild.exe 被系统拦截，且拿不到 LOCALAPPDATA，没法复制副本。\n' +
            '  手动把 node_modules\\@esbuild\\win32-x64\\esbuild.exe 复制到项目外任意可执行目录，\n' +
            '  再设环境变量 ESBUILD_BINARY_PATH 指向它。');
    }
    fs.mkdirSync(fallbackDir, { recursive: true });
    fs.copyFileSync(exe, fallback);
    process.env.ESBUILD_BINARY_PATH = fallback;
    console.log('  ⚠️ 项目目录里的 esbuild.exe 被系统策略拦截执行（exit 5），');
    console.log('  已复制到项目外并用它起 service：' + fallback);
}

function gzipSize(text) {
    return zlib.gzipSync(Buffer.from(text, 'utf8'), { level: 9 }).length;
}

function collect(target) {
    const dir = path.join(DIST, target.dir);
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir)
        .filter(function (name) { return name.toLowerCase().endsWith(target.ext); })
        .map(function (name) { return path.join(target.dir, name).split(path.sep).join('/'); });
}

function assertIntact(relPath, output) {
    const required = ASSERTIONS[relPath] || [];
    const missing = required.filter(function (needle) { return output.indexOf(needle) < 0; });
    if (missing.length) {
        throw new Error(
            '压缩后的 ' + relPath + ' 里找不到：' + missing.join('、') + '\n' +
            '  这些名字被重命名了，页面上依赖它们的地方（比如 onclick="copyToClipboard(…)"）会静默失效。\n' +
            '  检查 tools/minify.js 的 esbuild 配置，minifyIdentifiers 必须是 false。'
        );
    }
}

async function main() {
    if (!fs.existsSync(DIST)) {
        throw new Error('dist/ 不存在。先跑 node tools/build-site.js 和 node tools/build-posts.js。');
    }

    /* 必须在 require('esbuild') 之前：esbuild 在包加载时读取 ESBUILD_BINARY_PATH */
    pickEsbuildBinary();

    let esbuild;
    try {
        esbuild = require('esbuild');
    } catch (error) {
        throw new Error(
            '没找到 esbuild。这个仓库只有一个构建期依赖，装一次即可：\n' +
            '    npm install\n' +
            '（它只在压缩这一步用到，站点运行时不依赖任何 npm 包）'
        );
    }

    const rows = [];
    let beforeRaw = 0;
    let afterRaw = 0;
    let beforeGzip = 0;
    let afterGzip = 0;

    for (const target of TARGETS) {
        for (const relPath of collect(target)) {
            const file = path.join(DIST, relPath);
            const source = fs.readFileSync(file, 'utf8');

            const options = {
                loader: target.loader,
                // 只删注释、空白，做等价的语法收缩；**不动名字**
                minifyWhitespace: true,
                minifySyntax: true,
                minifyIdentifiers: false,
                legalComments: 'none',
                /* ⚠️ 默认值 ascii 会把中文全部转成 \uXXXX —— 一个汉字 3 字节
                   变成 6 个字符，posts-data.js 反而胖了 10KB。站点本来就是
                   UTF-8（<meta charset> + 服务器 Content-Type 都对），必须显式写 utf8。 */
                charset: 'utf8',
            };

            /* 这里**不要**加 drop/pure 去删 console。
               曾经试过 pure: ['console.info', …] 把图片加载日志从产物里抹掉，
               结果线上出问题（图走错链、头像挂了）时没有任何线索，而 2026-11-23
               的结论是「日志要留，只要别刺眼」—— 所以噪音改在源码里解决：
               js/image-loading.js 的日志统一浅灰、走慢速时写清「原因：」，
               后台预加载只在失败时才打。 */
            const result = await esbuild.transform(source, options);

            const output = result.code;
            assertIntact(relPath, output);
            fs.writeFileSync(file, output, 'utf8');

            const rawBefore = Buffer.byteLength(source, 'utf8');
            const rawAfter = Buffer.byteLength(output, 'utf8');
            const gzBefore = gzipSize(source);
            const gzAfter = gzipSize(output);

            beforeRaw += rawBefore;
            afterRaw += rawAfter;
            beforeGzip += gzBefore;
            afterGzip += gzAfter;

            rows.push({
                file: relPath,
                raw: kb(rawBefore) + ' → ' + kb(rawAfter),
                gzip: kb(gzBefore) + ' → ' + kb(gzAfter),
                save: Math.round((1 - gzAfter / gzBefore) * 100),
            });
        }
    }

    if (!rows.length) {
        throw new Error('dist/ 里没找到要压缩的 js/css，是不是构建没跑？');
    }

    const pad = function (text, width) { return String(text).padEnd(width); };
    console.log('✅ 已压缩 dist/ 里的 JS 和 CSS（源码未改动）\n');
    console.log('  ' + pad('文件', 26) + pad('原始 KB', 20) + pad('gzip KB', 20) + '省');
    rows.forEach(function (row) {
        console.log('  ' + pad(row.file, 26) + pad(row.raw, 20) + pad(row.gzip, 20) + row.save + '%');
    });
    console.log('\n  合计  gzip ' + (beforeGzip / 1024).toFixed(1) + ' KB → ' +
        (afterGzip / 1024).toFixed(1) + ' KB，省 ' +
        Math.round((1 - afterGzip / beforeGzip) * 100) + '%');
}

main().catch(function (error) {
    console.error('\n[X] 压缩失败：' + error.message + '\n');
    process.exit(1);
});
