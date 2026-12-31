#!/usr/bin/env node
/* ==================== 剥离产物 HTML 里的注释 ====================

   源码里的 <!-- ... --> 是写给维护者看的，但构建复制进 dist/ 后会跟着每个
   页面一起被下载（当前首页一份就有 ~21KB，文章 / 歌曲页再各带一份）。
   这一步只在**产物**里删掉普通 HTML 注释，源码保持原样；展示和功能不变。

   必须在所有构建步骤之后跑（最后一步）：build-posts.js / build-critical-css.js
   都靠某些注释标记识别页面，提前删了会出问题。

   刻意保留的构建标记（后续增量构建还要认）：
     <!-- annie-music-page -->        build-posts.js 清理旧歌曲页时认它
     <!-- annie-critical-css -->      build-critical-css.js 幂等替换时认它
     <!-- /annie-critical-css -->

   不碰 <script> / <style> / <textarea> / <title> 的内容：
   那里面出现的 "<!--" 是文本而不是注释（比如 JS 里的字符串），删了会坏脚本。
   ================================================================ */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

const KEEP = new Set([
    '<!-- annie-music-page -->',
    '<!-- annie-critical-css -->',
    '<!-- /annie-critical-css -->',
    '<!-- annie-movie-warmup -->',
    '<!-- /annie-movie-warmup -->',
]);

const RAW_TEXT_RE = /^<(script|style|textarea|title)(?=[\s>/])/i;

function stripHtmlComments(html) {
    let out = '';
    let removed = 0;
    let i = 0;

    while (i < html.length) {
        const lt = html.indexOf('<', i);
        if (lt < 0) {
            out += html.slice(i);
            break;
        }
        out += html.slice(i, lt);

        /* 原样复制 raw text 元素（脚本 / 样式 / 文本域 / 标题）整段 */
        const raw = RAW_TEXT_RE.exec(html.slice(lt, lt + 16));
        if (raw) {
            const tag = raw[1].toLowerCase();
            const closeRe = new RegExp('</' + tag + '\\s*>', 'ig');
            closeRe.lastIndex = lt;
            const close = closeRe.exec(html);
            const end = close ? close.index + close[0].length : html.length;
            out += html.slice(lt, end);
            i = end;
            continue;
        }

        if (html.startsWith('<!--', lt)) {
            const end = html.indexOf('-->', lt + 4);
            if (end < 0) {
                /* 没闭合的注释：原样留着，免得误删后面的正文 */
                out += html.slice(lt);
                break;
            }
            const comment = html.slice(lt, end + 3);
            if (KEEP.has(comment.trim())) {
                out += comment;
                i = end + 3;
                continue;
            }

            /* 注释独占一行时，连这行的缩进和换行一起拿掉，不留空行 */
            const lineStart = out.lastIndexOf('\n') + 1;
            const beforeOnLine = out.slice(lineStart);
            const after = html.slice(end + 3);
            if (/^[ \t]*$/.test(beforeOnLine)) {
                const lineEnd = /^[ \t]*\r?\n/.exec(after);
                if (lineEnd) {
                    out = out.slice(0, lineStart);
                    i = end + 3 + lineEnd[0].length;
                    removed++;
                    continue;
                }
            }

            i = end + 3;
            removed++;
            continue;
        }

        out += html[lt];
        i = lt + 1;
    }

    return { html: out, removed: removed };
}

function collectHtml(dir, rel, out) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
        const childRel = rel ? rel + '/' + entry.name : entry.name;
        if (entry.isDirectory()) {
            collectHtml(path.join(dir, entry.name), childRel, out);
        } else if (/\.html$/i.test(entry.name)) {
            out.push(childRel);
        }
    }
}

function main() {
    if (!fs.existsSync(DIST)) {
        throw new Error('dist/ 不存在。先跑完整的构建（build-site → build-posts → minify → build-critical-css）。');
    }

    const pages = [];
    collectHtml(DIST, '', pages);

    let removedTotal = 0;
    let bytesBefore = 0;
    let bytesAfter = 0;
    let pagesChanged = 0;

    for (const rel of pages) {
        const file = path.join(DIST, rel);
        const html = fs.readFileSync(file, 'utf8');
        const result = stripHtmlComments(html);
        if (!result.removed) continue;

        const before = Buffer.byteLength(html, 'utf8');
        const after = Buffer.byteLength(result.html, 'utf8');
        fs.writeFileSync(file, result.html, 'utf8');
        pagesChanged++;
        removedTotal += result.removed;
        bytesBefore += before;
        bytesAfter += after;
    }

    if (!pages.length) {
        throw new Error('dist/ 里一个 HTML 页面都没有，先跑 build-site.js。');
    }

    const saved = bytesBefore - bytesAfter;
    console.log('✅ HTML 注释已剥离：改动 ' + pagesChanged + ' / ' + pages.length + ' 个页面，' +
        '删除 ' + removedTotal + ' 条注释，省下 ' + (saved / 1024).toFixed(1) + ' KB' +
        '（保留构建标记注释）\n');
}

try {
    main();
} catch (error) {
    console.error('\n[X] 剥离 HTML 注释失败：' + error.message + '\n');
    process.exit(1);
}
