#!/usr/bin/env node
/* ==================== 非首页页面内联首屏关键 CSS ====================

   为什么要有这一步：

   /posts/<id>/、/music/<slug>/、/tags/<tag>/、/movie/... 这些「非首页链接」在
   产物里都是同一份 SPA 壳（见 build-posts.js）。打开时首屏本来要等整份
   css/style.css 下载 + 解析完才能画第一帧 —— 源文件约 370KB、压完约 160KB，
   而首屏其实用不到「全站搜索面板 / 右键菜单 / 离开确认弹窗 / 音乐歌单浮层……」
   这些样式。

   做法：把 style.css 按**规则**（不是按注释分节 —— 分节里混着好几个模块的规则）
   归到几个模块里，再按页面类型取「基础 + 该页首屏会用到的模块」拼成关键 CSS
   内联进 <head>；原来的 <link rel="stylesheet"> 换成 preload 异步加载
   （完整样式照旧会到，noscript 兜底）。图标样式不内联，另给一行
   <link rel="stylesheet" href="fonts/icons.css">（和 index.html 里的 preload 对得上）。

   页面类型 → 关键模块（PAGE_SETS）：
     posts/<id>/   文章页：base + article + nonhome
     music/<slug>/ 歌曲页：base + home（body 就是首页，只是自动弹播放器）
     tags/<tag>/   标签页：base + tag
     movie/...     电影页：base（电影自己的样式在懒加载的 movie/player.css）

   ⚠️ 首页 index.html 故意不动（INLINE_HOME = false）：它是被缓存、访问最多的
      页面，保留外链 style.css 更省。想让首页也内联，把这个开关改成 true。

   归类原则（宁可多带，不能漏）：
   - 只有「能确认这个选择器只属于某模块」才归到该模块；拿不准一律 base。
   - rest = 首屏绝对用不到、等完整样式到了再说的（浮层 / 其它视图）。
   - .search-trigger 是头部搜索按钮（首屏可见），白名单，留在 base。
   - @keyframes 按名字归：只有主题切换那两条很大，归 rest；其余都只有几十字节，
     统一放 base（哪个页面用得上都不会漏）。
   - 空掉的 @media / @supports / @container 整块丢掉。
   - @import 不内联（HTML 里另给 icons.css 的 <link>）。

   ⚠️ 必须在 minify.js 之后跑：切出来的块直接来自已压缩的 style.css，HTML 不压。
   ================================================================ */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const STYLE_FILE = path.join(DIST, 'css', 'style.css');

/* 已经内联过的页面再跑一次时，靠这对标记整块替换（幂等） */
const MARK_START = '<!-- annie-critical-css -->';
const MARK_END = '<!-- /annie-critical-css -->';

/* 首页是否也内联关键 CSS。默认 false：首页保持原来的外链 style.css。 */
const INLINE_HOME = false;

/* ---------- 1. 页面类型 ---------- */

const PAGE_SETS = {
    article: { label: '文章页', modules: ['base', 'article', 'nonhome'] },
    music: { label: '歌曲页', modules: ['base', 'home'] },
    tag: { label: '标签页', modules: ['base', 'tag'] },
    movie: { label: '电影页', modules: ['base'] },
};

/* 只认构建出来的这几种静态页；404 / project_subpage / archive 这些独立页不动。 */
function pageTypeOf(rel) {
    if (rel === 'index.html') return INLINE_HOME ? 'music' : null;
    if (/^posts\/[^/]+\/index\.html$/.test(rel)) return 'article';
    if (/^music\/[^/]+\/index\.html$/.test(rel)) return 'music';
    if (/^tags\/[^/]+\/index\.html$/.test(rel)) return 'tag';
    if (rel === 'movie/index.html' || /^movie\/[^/]+\/index\.html$/.test(rel)) return 'movie';
    return null;
}

/* ---------- 2. CSS 解析（顶层块 + 嵌套容器） ---------- */

function skipString(s, i) {
    const q = s[i];
    i++;
    while (i < s.length) {
        if (s[i] === '\\') { i += 2; continue; }
        if (s[i] === q) return i + 1;
        i++;
    }
    return i;
}

/* 把样式表切成顶层块：
     rule      普通规则（prelude 是选择器）
     at        原子 @ 规则（@keyframes / @font-face / @property ……）
     at-statement  以分号结尾的 @ 语句（@import / @charset）
     container @media / @supports / @layer / @container，children 递归 */
function parseBlocks(css) {
    const root = [];

    function parseRange(from, to, out) {
        let i = from;
        while (i < to) {
            while (i < to && /\s/.test(css[i])) i++;
            if (i >= to) break;
            if (css[i] === '/' && css[i + 1] === '*') {
                const end = css.indexOf('*/', i + 2);
                i = end < 0 ? to : end + 2;
                continue;
            }
            const start = i;
            let j = i;
            let paren = 0;
            while (j < to) {
                const c = css[j];
                if (c === '/' && css[j + 1] === '*') {
                    const end = css.indexOf('*/', j + 2);
                    j = end < 0 ? to : end + 2;
                    continue;
                }
                if (c === '"' || c === "'") { j = skipString(css, j); continue; }
                if (c === '(') paren++;
                else if (c === ')') paren--;
                else if (paren === 0 && (c === '{' || c === ';')) break;
                j++;
            }
            const prelude = css.slice(start, j);
            if (j >= to) break;
            if (css[j] === ';') {
                out.push({ type: 'at-statement', prelude: prelude.trim() });
                i = j + 1;
                continue;
            }
            let k = j + 1;
            let depth = 1;
            while (k < to) {
                const c = css[k];
                if (c === '/' && css[k + 1] === '*') {
                    const end = css.indexOf('*/', k + 2);
                    k = end < 0 ? to : end + 2;
                    continue;
                }
                if (c === '"' || c === "'") { k = skipString(css, k); continue; }
                if (c === '{') depth++;
                else if (c === '}') { depth--; if (depth === 0) break; }
                k++;
            }
            const end = Math.min(k + 1, to);
            const head = prelude.trim();
            if (/^@(media|supports|layer|container|document)\b/i.test(head)) {
                const node = { type: 'container', prelude: head, children: [] };
                parseRange(j + 1, k, node.children);
                out.push(node);
            } else if (/^@/.test(head)) {
                out.push({ type: 'at', prelude: head, text: css.slice(start, end) });
            } else {
                out.push({ type: 'rule', prelude: head, text: css.slice(start, end) });
            }
            i = end;
        }
    }

    parseRange(0, css.length, root);
    return root;
}

/* ---------- 3. 规则 → 模块 ---------- */

/* 头部搜索按钮虽然叫 search-trigger，但它和搜索浮层不是一回事：首屏就在导航里。
   只要选择器里出现这些类名就归 base（不进 rest）。 */
const WHITELIST = [/^search-trigger/];

/* 类名 → 模块。只写「确定只属于某模块」的类名；其余都落 base。 */
const CLASS_MODULES = {
    rest: [
        /^search-/,           /* 全站搜索浮层（search-trigger 已白名单） */
        /^ctx-/,              /* 右键菜单 .ctx-menu / 查看原图 .ctx-viewer */
        /^post-menu/,         /* 卡片二级菜单 */
        /^leave-confirm/,     /* 离开本站确认弹窗 */
        /^wechat-/,           /* 微信分享引导浮层 */
        /^archive-/,          /* 归档视图 */
        /^comments-view/,     /* 评论视图（?view=comments），不是文章页的评论区 */
        /^tag-landing/,       /* 标签总览视图 */
        /^tweak-entry/,       /* 最近折腾视图里的条目（首页三张卡是 .tweak-card） */
        /^music-sheet-/,      /* 窄屏歌单浮层 */
        /^is-sheet/,
        /^link-gate/,         /* 外链门控弹窗 */
        /^about-/,            /* 关于视图 */
        /^footer-info-/,      /* 页脚速览浮层 */
    ],
    home: [
        /^hero-/,             /* 首页个人简介 */
        /^tweak-/,            /* 首页「最近折腾」三张卡 */
        /^timeline$/, /^tl-/, /* 首页时间线 */
        /^tag-cloud/,         /* 首页标签云 */
        /^music-entry/, /^mt-/, /* 首页音乐卡片 + 播放列表行 */
        /^home-skeleton/, /^sk-/, /^dr-skel-/, /^mobile-extra-placeholder/,
        /^weather-placeholder/, /^mobile-welcome-placeholder/,
        /^posts-list/, /^post-card/, /* 首页文章列表 */
        /^home-/,             /* home-section-head / home-tag-filter / home-pager ... */
        /^tag-filter/, /^is-tag-wrap/,
    ],
    article: [
        /^article-/,          /* 文章详情页（标题 / 正文 / 相邻文章 / 评论区容器 ...） */
        /^reading-progress/, /^fontsize-btn/, /^comments-/, /^giscus/,
        /^divider-thin/, /^embedded-article/,
        /^comments-skeleton/,
    ],
    tag: [
        /^tag-hub/,           /* 标签落地页 /tags/<标签>/ */
        /^tag-post-/,
    ],
};

/* 移动端「非首页卡片骨架」：page-scroll-guard.js 在首屏解析时注入，文章 / 标签页可见。
   选择器里常同时出现 .dr-skel-*（首页模块），所以优先判断，命中就归 nonhome。 */
const NONHOME_CLASSES = [/^m-route-skel$/];

const ID_MODULES = {
    'view-home': 'home',
    'view-article': 'article',
    'view-tag': 'tag',
    'view-blog': 'rest',
    'view-archive': 'rest',
    'view-tweaks': 'rest',
    'view-tags': 'rest',
    'view-comments': 'rest',
    'view-about': 'rest',
};

function classifyRule(prelude) {
    const classes = [];
    const ids = [];
    let m;
    const reClass = /\.([A-Za-z_][\w-]*)/g;
    while ((m = reClass.exec(prelude))) classes.push(m[1]);
    const reId = /#([A-Za-z_][\w-]*)/g;
    while ((m = reId.exec(prelude))) ids.push(m[1]);

    for (const name of classes) {
        if (WHITELIST.some(function (re) { return re.test(name); })) return 'base';
    }
    if (classes.some(function (name) {
        return NONHOME_CLASSES.some(function (re) { return re.test(name); });
    })) {
        return 'nonhome';
    }

    const hit = new Set();
    for (const name of classes) {
        for (const mod of Object.keys(CLASS_MODULES)) {
            if (CLASS_MODULES[mod].some(function (re) { return re.test(name); })) hit.add(mod);
        }
    }
    for (const id of ids) {
        if (ID_MODULES[id]) hit.add(ID_MODULES[id]);
    }
    if (hit.size === 1) return Array.from(hit)[0];
    /* 命中多个（一条规则横跨两三个模块）或一个都没有 → base，宁可多带 */
    return 'base';
}

/* @keyframes：只有主题切换那两条很大（十几 KB），首屏用不到，放 rest；
   其它都只有几十字节，一律 base（省得哪个首屏动画被误删）。 */
const KEYFRAMES_MODULES = {
    'annie-theme-circle': 'rest',
    'annie-theme-counter': 'rest',
};

function classifyKeyframes(prelude) {
    const name = prelude
        .replace(/^@(?:-webkit-)?keyframes\s+/i, '')
        .trim()
        .replace(/^["']|["']$/g, '');
    return KEYFRAMES_MODULES[name] || 'base';
}

/* ---------- 4. 拼关键 CSS ---------- */

function emit(blocks, include, out) {
    for (const block of blocks) {
        if (block.type === 'container') {
            const inner = [];
            emit(block.children, include, inner);
            if (inner.length) out.push(block.prelude + '{' + inner.join('') + '}');
        } else if (block.type === 'at-statement') {
            /* @import 不内联：图标另走 HTML 里的 <link>；其它 @ 语句原样留 */
            if (/^@import\b/i.test(block.prelude)) continue;
            out.push(block.prelude + ';');
        } else if (block.type === 'at') {
            if (include.has(classifyKeyframes(block.prelude))) out.push(block.text);
        } else if (include.has(classifyRule(block.prelude))) {
            out.push(block.text);
        }
    }
}

function buildCritical(blocks, modules) {
    const out = [];
    emit(blocks, new Set(modules), out);
    return out.join('');
}

/* ---------- 5. 注入页面 ---------- */

const ORIGINAL_LINK_RE = /([ \t]*)<link rel="stylesheet" href="css\/style\.css">/;

function injectBlock(critical, indent) {
    return [
        MARK_START,
        '<link rel="stylesheet" href="fonts/icons.css">',
        '<style id="critical-css">' + critical + '</style>',
        '<link rel="preload" href="css/style.css" as="style" onload="this.onload=null;this.rel=\'stylesheet\'">',
        '<noscript><link rel="stylesheet" href="css/style.css"></noscript>',
        MARK_END,
    ].map(function (line) { return indent + line; }).join('\n');
}

function injectIntoHtml(html, critical) {
    /* 幂等：之前跑过（有标记）就整块换掉，缩进沿用原来那行 */
    const oldStart = html.indexOf(MARK_START);
    if (oldStart >= 0) {
        const endAt = html.indexOf(MARK_END, oldStart);
        if (endAt < 0) {
            throw new Error('页面里有 ' + MARK_START + ' 但没有 ' + MARK_END + '，产物坏了，先重新构建');
        }
        const lineStart = html.lastIndexOf('\n', oldStart) + 1;
        const indent = html.slice(lineStart, oldStart);
        return html.slice(0, lineStart) +
            injectBlock(critical, indent) +
            html.slice(endAt + MARK_END.length);
    }

    if (!ORIGINAL_LINK_RE.test(html)) {
        throw new Error('页面里找不到 <link rel="stylesheet" href="css/style.css">，没法内联关键 CSS');
    }
    return html.replace(ORIGINAL_LINK_RE, function (match, indent) {
        return injectBlock(critical, indent);
    });
}

/* ---------- 6. 遍历 dist/ ---------- */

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

function kb(bytes) {
    return (bytes / 1024).toFixed(1);
}

function main() {
    if (!fs.existsSync(DIST)) {
        throw new Error('dist/ 不存在。先跑完整的构建（build-site → build-posts → minify）。');
    }
    if (!fs.existsSync(STYLE_FILE)) {
        throw new Error('dist/css/style.css 不存在。先跑 build-site.js。');
    }

    const css = fs.readFileSync(STYLE_FILE, 'utf8');
    const blocks = parseBlocks(css);

    /* 每种页面类型的关键 CSS 只算一次 */
    const critical = {};
    for (const type of Object.keys(PAGE_SETS)) {
        critical[type] = buildCritical(blocks, PAGE_SETS[type].modules);
    }

    const pages = [];
    collectHtml(DIST, '', pages);

    const done = {};   /* type → 处理了几个页面 */
    let skipped = 0;

    for (const rel of pages) {
        const type = pageTypeOf(rel);
        if (!type) continue;
        const file = path.join(DIST, rel);
        const html = fs.readFileSync(file, 'utf8');
        /* 只动真正带 #app 的 SPA 壳；认不出来的页面跳过，别把独立页搞坏 */
        if (html.indexOf('id="app"') < 0) { skipped++; continue; }
        const next = injectIntoHtml(html, critical[type]);
        if (next !== html) fs.writeFileSync(file, next, 'utf8');
        done[type] = (done[type] || 0) + 1;
    }

    const totalPages = Object.values(done).reduce(function (a, b) { return a + b; }, 0);
    if (!totalPages) {
        throw new Error('一个页面都没处理：产物里没有 posts/、music/、tags/、movie/ 的静态页，先跑 build-posts.js');
    }

    console.log('✅ 首屏关键 CSS 已内联（' + totalPages + ' 个非首页页面；完整 style.css 改为 preload 异步加载）\n');
    console.log('  ' + String('页面').padEnd(8) + String('数量').padEnd(8) +
        String('关键 KB').padEnd(12) + String('完整 KB').padEnd(12) + '占比');
    const fullKb = Buffer.byteLength(css, 'utf8');
    for (const type of Object.keys(PAGE_SETS)) {
        if (!done[type]) continue;
        const kbKey = Buffer.byteLength(critical[type], 'utf8');
        const ratio = Math.round((kbKey / fullKb) * 100);
        console.log('  ' + PAGE_SETS[type].label.padEnd(8) + String(done[type]).padEnd(10) +
            String(kb(kbKey)).padStart(7) + '    ' + String(kb(fullKb)).padStart(7) + '    ' + ratio + '%');
    }
    if (skipped) console.log('\n  跳过 ' + skipped + ' 个非 SPA 页面');
    if (!INLINE_HOME) console.log('  首页 index.html 保持原样（INLINE_HOME = false）');
    console.log('');
}

try {
    main();
} catch (error) {
    console.error('\n[X] 关键 CSS 内联失败：' + error.message + '\n');
    process.exit(1);
}
