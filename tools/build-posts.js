#!/usr/bin/env node
/* ==================== 生成文章静态页 + sitemap + robots ====================

   为什么要有这个脚本：

   本站是单页应用，文章地址是 /?article=16 —— 整站只有一个 index.html，
   标题、封面、正文都是脚本跑起来之后才写进 <head> 和 DOM 的。
   而搜索引擎、微信、Telegram 这类分享预览**都不执行 JS**，它们看到的
   永远是首页那一个标题、那一张 share_cover.jpg，正文一个字也抓不到。

   这个脚本给每篇公开文章烤一个真正的静态页：

       https://annie106.github.io/posts/16/

   head 里带这篇文章自己的 title / description / og:image / JSON-LD，
   body 里带完整正文。不跑 JS 也能读全，分享卡片也是对的。

   ⚠️ 站内链接也指向这里了：文章卡片的标题、时间线、归档的 href 都是 /posts/<id>/，
   点它是站内 pushState（不整页刷新），script.js 从地址栏认出「这是文章页」就直接渲染。
   所以站内跳转、刷新、从聊天软件点进来、爬虫抓取 —— 走的是同一个地址、同一份 DOM。
   ?article=<id> 只剩「旧链接别名」这一个用途。

   用法：
       node tools/build-site.js     # 先出 dist/（会先清空）
       node tools/build-posts.js    # 再往 dist/ 里补文章页、sitemap、robots

   顺序不能反：build-site.js 开头会清空 dist/，先跑它再跑这个。

   为什么写在 dist/ 而不是仓库根：产物和源码分开，dist/ 在 .gitignore 里，
   CI 每次重新生成。所以「本地忘了跑」不会把旧页面提交进仓库，
   也不会出现「仓库里那份和线上那份各说各话」。

   输出是确定性的（幂等）：同一份 posts-data.js，在哪台机器上跑都逐字节相同。
   时间只取文章自己的 date / updated，绝不用 new Date() —— 否则本地跑一次、
   CI 再跑一次，两边差几秒，git 里就成了两个版本互相打架。
   ================================================================ */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'dist');
const POSTS_FILE = path.join(ROOT, 'js', 'posts-data.js');
/* 正文已经是 Markdown 了，静态页得在构建时渲染成 HTML。
   用站点自己那一份渲染器（js/markdown.js），保证爬虫抓到的和浏览器里看到的是同一套规则 */
const markdown = require(path.join(ROOT, 'js', 'markdown.js'));

/* 站点根地址。文章页的绝对地址、sitemap 里的 loc、JSON-LD 里的 url
   都从这里拼。别写成带 index.html 的形式（地址栏约定见 AGENTS.md）。 */
const SITE = 'https://annie106.github.io/';
const SITE_NAME = 'Annie · 个人博客';
const AUTHOR = 'Annie';
const SITE_DESC = '思考 · 记录 · 创造 —— 记录阅读、成长和日常灵感。';

/* 没配封面的文章共用这张。和 build-feed.js 保持一致。 */
const FALLBACK_COVER = SITE + 'share_cover.jpg';

/* 是否允许搜索引擎收录文章页。2026-11-15 起改成 false（全站 noindex）：
   页面照常能打开、能分享、分享卡片正常，只是不会出现在搜索结果里。

   ⚠️ 改回 true 时还要改 `index.html` 里那条 robots 标签（文章页的标签是
   从它替换出来的，index 自己那份没人替换）。两处一起改，否则首页仍被排除。
   ⚠️ 无论 true 还是 false，`robots.txt` 里都**不要**写 Disallow：
   爬虫进不来就读不到 noindex，已经收录的页面会永远留在搜索结果里。 */
const ALLOW_SEARCH_INDEXING = false;

/* 页面里那条 robots 标签的原文（index.html 第 5 行）。文章页把它整条替换掉，
   而不是再插一条 —— 两条互相矛盾的 robots 标签，抓取器取哪条全看运气。 */
const MARK_ROBOTS = '<meta name="robots" content="noindex,follow">';

/* 描述兜底长度：中文一句话大约 40～60 字，120 足够放两句，
   再长会在搜索结果里被截断，反而把后半句切成半个词。 */
const DESC_MAX = 120;

/* ==================== 数据 ==================== */

function loadPosts() {
    const code = fs.readFileSync(POSTS_FILE, 'utf8');
    const sandbox = { window: {} };
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox, { filename: 'posts-data.js' });

    const posts = sandbox.window.BLOG_POSTS;
    if (!Array.isArray(posts) || !posts.length) {
        throw new Error('js/posts-data.js 里没拿到 window.BLOG_POSTS，格式是不是被改过？');
    }

    /* id 是目录名，重复了会互相覆盖 —— 表现是「线上少了一篇文章」，
       而且不报错，最难自己发现。宁可在这里直接拦住。 */
    const seen = new Map();
    posts.forEach(function (post) {
        if (post == null || post.id == null) {
            throw new Error('有文章缺 id 字段：' + JSON.stringify(post && post.title));
        }
        if (seen.has(post.id)) {
            throw new Error(
                '文章 id 重复：#' + post.id + '\n  ' + seen.get(post.id) + '\n  ' + post.title
            );
        }
        seen.set(post.id, post.title);
    });

    return posts;
}

/* 和 script.js 的 isArticlePublic 保持一致：只有显式写 isPublic: false 才不发布。
   静态页一旦发出去就会被搜索引擎收录，所以这里的口径必须和站内一致，
   不然会出现「站里点不开、Google 上却有」。 */
function isPublic(post) {
    return post.isPublic !== false;
}

function dateOf(post) {
    return String(post.date || '').slice(0, 10);
}

/* 排序一律按发布时间；updated 只用于「更新于 …」展示、sitemap lastmod 和 JSON-LD dateModified */
function sortKey(post) {
    return String(post.date || '');
}

function modifiedOf(post) {
    return String(post.updated || post.date || '').slice(0, 10);
}

function latestModified(posts) {
    return (posts || []).reduce(function (max, post) {
        const d = modifiedOf(post);
        return d > max ? d : max;
    }, '');
}

function publicNewestFirst(posts) {
    return posts.filter(isPublic).slice().sort(function (a, b) {
        const diff = sortKey(b).localeCompare(sortKey(a));
        return diff !== 0 ? diff : (b.id || 0) - (a.id || 0);
    });
}

/* ==================== 上一篇 / 下一篇 ====================

   ⚠️ 这里的排序和 script.js 的 getAdjacentPosts() 必须**逐字一致**：
   发布日期倒序、同日期按 id 倒序、置顶不参与。
   两边一旦不一致，静态页里给的翻页链接和 JS 渲染出来的会换人 ——
   表现是「点进去看到的上一篇，和刚才卡片上写的不是同一篇」。改一处就要改两处。

   预渲染这一栏的意义：静态页是给爬虫和分享预览用的，里面有真实的
   <a href> 才能让爬虫顺着文章之间的链接爬，而不是只靠 sitemap 一张清单。 */
function navigableNewestFirst(posts) {
    return posts.filter(function (post) {
        // 口径同 script.js 的 openArticle：未开放的、纯跳站外的不参与翻页
        return isPublic(post) && (!post.externalPage || post.embeddedPage);
    }).slice().sort(function (a, b) {
        const diff = sortKey(b).localeCompare(sortKey(a));
        return diff !== 0 ? diff : (b.id || 0) - (a.id || 0);
    });
}

function adjacentNav(post, ordered) {
    const index = ordered.findIndex(function (item) { return item.id === post.id; });
    if (index < 0) return MARK_ADJACENT;

    // ordered 是新的在前：下标 +1 是更早写的，-1 是更晚写的
    const prev = ordered[index + 1] || null;
    const next = ordered[index - 1] || null;
    if (!prev && !next) return MARK_ADJACENT;

    const itemMarkup = function (target, className, label, icon) {
        if (!target) return '';
        /* href 写的是 siteBasePath() 那种「站内相对」形式。文章页 head 里有
           <base href="/">，所以 posts/16/ 会解析成 /posts/16/ —— 和站内 JS
           渲染出来的那套完全一样。 */
        return (
            '\n                <a class="article-adjacent-link ' + className + '" href="posts/' + target.id + '/" data-adjacent-article="' + target.id + '">' +
            '<span class="adj-label"><i class="' + icon + '" aria-hidden="true"></i> ' + label + ' · ' + escapeHtml(dateOf(target)) + '</span>' +
            '<span class="adj-title">' + escapeHtml(target.title) + '</span>' +
            '</a>'
        );
    };

    // 只有一篇可翻时收成半宽（和 script.js 里 toggle 的类名保持一致）
    const singleClass = (Boolean(prev) !== Boolean(next)) ? ' is-single' : '';
    const items = itemMarkup(prev, 'is-prev', '上一篇', 'ri-arrow-left-line') +
        itemMarkup(next, 'is-next', '下一篇', 'ri-arrow-right-line');

    return '<nav class="article-adjacent' + singleClass + '" id="articleAdjacent" aria-label="相邻文章">' +
        items + '\n            </nav>';
}

/* ==================== 转义 / 取字段 ==================== */

function escapeHtml(value) {
    return String(value == null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escapeXml(value) {
    return String(value == null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

/* JSON-LD 塞在 <script> 里，正文或标题里只要出现 </script> 就会提前闭合。
   把 < 换成 < 转义（JSON 里的 \u003c 是等价的），彻底躲开这个坑。 */
function safeJson(value) {
    return JSON.stringify(value, null, 2).replace(/</g, '\\u003c');
}

function plainText(html) {
    // 正文是 Markdown 了，先按 Markdown 的记法剥一遍，再按 HTML 兜底
    // （两种写法混在同一份正文里是允许的 —— 原样通过的 HTML 块就是后者）
    return markdown.toPlainText(String(html || ''))
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function clamp(text, max) {
    const chars = Array.from(String(text || ''));
    return chars.length > max ? chars.slice(0, max).join('') + '…' : chars.join('');
}

/* 正文第一张图：Markdown 的 ![]() 和原样嵌入的 <img> 都要认 */
function firstImage(source) {
    return markdown.firstImage(source);
}

function absoluteUrl(raw) {
    const value = String(raw || '');
    if (!value) return '';
    if (/^(?:https?:)?\/\//i.test(value)) return value;
    /* 站内相对地址统一补成「根路径 + 相对仓库根」。
       这一步是必须的：文章页在 /posts/16/ 这一层，正文里写 images/a.jpg
       会被解析成 /posts/16/images/a.jpg，直接 404。补成 /images/a.jpg 才活。
       代价是 dist/ 用 file:// 直接打开时图片不显示 —— dist/ 本来就是给
       静态服务器/CI 用的，不算损失。 */
    return SITE + value.replace(/^(?:\.\.?\/)+/, '').replace(/^\//, '');
}

/* 正文里的相对地址不用在这里改写 —— 页面 head 里那条 <base href="../../">
   已经把它们按站点根解析了。以前这里有个 absolutize()，改成「文章页就是
   index.html 改出来的」之后就没用了：base 对 href/src/poster 一律生效，
   而且本地和线上都能用，比补死 https://annie106.github.io/ 更省事。 */

function coverUrl(post) {
    const raw = post.cover || firstImage(post.content) || FALLBACK_COVER;
    return absoluteUrl(raw);
}

function summaryOf(post) {
    return clamp(post.excerpt || plainText(post.content) || post.title || '', DESC_MAX);
}

function pageUrl(post) {
    return SITE + 'posts/' + post.id + '/';
}

/* ==================== 页面 ==================== */

/* 文章页不是另写一份模板，而是**拿构建好的 dist/index.html 改出来**：
   换掉 head 里的标题 / 描述 / 分享卡，把正文塞进文章视图，再把首页视图藏起来。
   于是页面上永远是同一份 DOM —— 导航、页脚、搜索浮层、评论区全都在，
   站内点进来是 SPA 体验，刷新、直接打开、爬虫抓到的也是同一份东西。
   反过来说：index.html 改了，这里不用跟着改。单一样本，不会各说各话。

   ⚠️ 下面几个锚点字符串来自 index.html 本身。任何一个对不上（有人改了 id、
   改了那行 style），构建直接失败并点名，而不是生成一堆静默坏掉的页面。 */
const TEMPLATE_FILE = path.join(OUT_DIR, 'index.html');

const MARK_VIEW_HOME = '<div id="view-home" class="view active-view">';
const MARK_VIEW_MOVIE = '<div id="view-movie" class="view" style="display:none;"></div>';
const MARK_VIEW_ARTICLE = '<div id="view-article" class="article-detail" style="display:none;">';
const MARK_TITLE = '<h1 class="article-full-title" id="articleTitle"></h1>';
const MARK_META = '<div class="article-full-meta" id="articleMeta"></div>';
const MARK_CONTENT = '<div class="article-content" id="articleContent"></div>';
const MARK_ADJACENT = '<nav class="article-adjacent" id="articleAdjacent" aria-label="相邻文章"></nav>';

/* ==================== 电影页（/movie/） ====================

   电影原本只是站内视图 ?view=movie，地址不好看也不好单独分享。
   和文章页一样，这里从 dist/index.html 烤真正的静态页：

       https://annie106.github.io/movie/
       https://annie106.github.io/movie/01/  （每部影片一个目录，序号按片单顺序两位补零）
       https://annie106.github.io/movie/shenhai/  （条目写了 slug 就用 slug 当正式地址）

   head 换成各自的 title / description / og，body 预先把电影视图激活
   （首页藏起来），打开时不会先闪首页。页面本身仍然跑同一份 script.js，
   路由认 /movie/ 与 /movie/<序号或slug>/ 路径；旧的 ?view=movie 已不再兼容。

   注意：movie/ 目录里同时放着播放器资源（loader.js 等），index.html 只是
   最后补进去的目录索引，GitHub Pages 访问 /movie/、/movie/01/ 时自动落到它。 */

const MOVIE_URL = SITE + 'movie/';
const MOVIE_TITLE = '电影';
const MOVIE_DESC = 'Annie 的电影放映室：在线播放精选影片与完整片单。';
const VIDEOS_FILE = path.join(ROOT, 'movie', 'videos.js');

/* 每部影片一个目录地址 /movie/01/、/movie/02/……（序号从 1 开始、两位补零）。
   片单顺序就是序号顺序：在 movie/videos.js 里加一部，它就自动多一个链接。
   条目上写了 slug（小写字母 / 数字 / -，不能纯数字）就用 /movie/<slug>/ 当正式地址
   （某条序号地址被平台拉黑时换地址用），原来的两位序号地址仍然生成一份跳转页，
   老链接不失效。⚠️ 规则要和 movie/player.js 的 movieSlugForIndex() 逐字一致。 */
const MOVIE_SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

function movieNumberSlug(index) {
    return String(index + 1).padStart(2, '0');
}

function movieSlug(index, video) {
    const custom = (video && typeof video.slug === 'string') ? video.slug.trim().toLowerCase() : '';
    if (custom && MOVIE_SLUG_RE.test(custom) && !/^\d+$/.test(custom)) return custom;
    return movieNumberSlug(index);
}

function movieVideoUrl(index, video) {
    return MOVIE_URL + movieSlug(index, video) + '/';
}

function loadMovieVideos() {
    const code = fs.readFileSync(VIDEOS_FILE, 'utf8');
    const sandbox = { window: {} };
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox, { filename: 'movie/videos.js' });

    const list = sandbox.window.ANNIE_MOVIE_VIDEOS;
    if (!Array.isArray(list)) {
        throw new Error('movie/videos.js 里没拿到 window.ANNIE_MOVIE_VIDEOS，格式是不是被改过？');
    }
    list.forEach(function (video, index) {
        if (!video || !video.name) {
            throw new Error('movie/videos.js 第 ' + (index + 1) + ' 条缺少 name，无法生成影片页');
        }
    });
    return list;
}

function movieHead(video, index) {
    const isVideo = !!video;
    const title = isVideo
        ? String(video.name) + ' · 电影 · ' + SITE_NAME
        : MOVIE_TITLE + ' · ' + SITE_NAME;
    const desc = isVideo
        ? clamp(String(video.desc || '').replace(/\s+/g, ' ').trim() || MOVIE_DESC, DESC_MAX)
        : MOVIE_DESC;
    const url = isVideo ? movieVideoUrl(index, video) : MOVIE_URL;
    const cover = FALLBACK_COVER;
    return [
        /* 电影页在 /movie/ 或 /movie/01/ 下面，相对资源按站点根解析；和文章页一致用静态 base */
        '    <base href="/">',
        '    <title>' + escapeHtml(title) + '</title>',
        '    <meta name="description" content="' + escapeHtml(desc) + '">',
        '    <meta name="author" content="' + escapeHtml(AUTHOR) + '">',
        '    <link rel="canonical" href="' + escapeHtml(url) + '">',

        '    <meta property="og:type" content="website">',
        '    <meta property="og:site_name" content="' + escapeHtml(SITE_NAME) + '">',
        '    <meta property="og:title" content="' + escapeHtml(title) + '">',
        '    <meta property="og:description" content="' + escapeHtml(desc) + '">',
        '    <meta property="og:url" content="' + escapeHtml(url) + '">',
        '    <meta property="og:image" content="' + escapeHtml(cover) + '">',

        '    <meta name="twitter:card" content="summary">',
        '    <meta name="twitter:title" content="' + escapeHtml(title) + '">',
        '    <meta name="twitter:description" content="' + escapeHtml(desc) + '">',
        '    <meta name="twitter:image" content="' + escapeHtml(cover) + '">',

        '    <link rel="image_src" href="' + escapeHtml(cover) + '">',
        '',

        /* 分享链接打开提速：这三个资源原先要等 loader.js 随脚本队列跑起来、
           视图激活后才开始下载（player.js 还要再等 videos.js 下载完），是两段
           串行往返。静态页本来就只服务于「直接打开电影页」，把预热标签写进
           head，HTML 一解析下载就并行起步，loader.js 到点只从缓存取。
           频道首页 ?view=movie 的懒加载路径不受影响（loader.js 逻辑没变）。
           注意 preload 的 as / crossorigin 要和 loader.js 实际发出的请求一致，
           否则浏览器会当两个资源重复下载。 */
        '    <!-- annie-movie-warmup -->',
        '    <link rel="preload" href="movie/player.css" as="style">',
        '    <link rel="preload" href="movie/videos.js" as="script">',
        '    <link rel="preload" href="movie/player.js" as="script">',
        '    <!-- /annie-movie-warmup -->'
    ].join('\n');
}

/* 影片用了自定义 slug 时，原来那份 /movie/<两位序号>/ 留一个极简跳转页：
   正常浏览器 0 秒跳到新地址（保留查询串与锚点），老链接 / 书签不失效。
   QQ 之类把旧序号地址记进黑名单的平台里这个页面照样被拦，不受影响。 */
function buildMovieRedirectPage(video, index, slug) {
    const target = MOVIE_URL + slug + '/';
    const localTarget = '/movie/' + slug + '/';
    const title = String(video.name) + ' · 电影 · ' + SITE_NAME;
    return [
        '<!DOCTYPE html>',
        '<html lang="zh-CN">',
        '<head>',
        '    <meta charset="UTF-8">',
        '    <title>' + escapeHtml(title) + '</title>',
        '    <link rel="canonical" href="' + escapeHtml(target) + '">',
        '    <meta name="robots" content="noindex,follow">',
        '    <meta http-equiv="refresh" content="0; url=' + escapeHtml(localTarget) + '">',
        '    <script>location.replace(' + JSON.stringify(localTarget) + ' + location.search + location.hash);</script>',
        '</head>',
        '<body>',
        '    <p>正在前往 <a href="' + escapeHtml(localTarget) + '">' + escapeHtml(String(video.name)) + '</a>…</p>',
        '</body>',
        '</html>',
        ''
    ].join('\n');
}

function buildMoviePage(template, video, index) {
    let html = template;
    // 先删首页那几条元信息，再插电影页自己的，顺序不能反
    html = html.replace(/^ {4}<title>[^\n]*<\/title>\n/m, '');
    html = html.replace(/^ {4}<meta name="description"[^\n]*\n/m, '');
    html = html.replace(/^ {4}<meta property="og:[^\n]*\n/mg, '');
    html = html.replace(/^ {4}<meta name="twitter:[^\n]*\n/mg, '');
    html = html.replace(/^ {4}<link rel="image_src"[^\n]*\n/m, '');

    html = replaceOnce(
        html,
        '<meta charset="UTF-8">',
        '<meta charset="UTF-8">\n' + movieHead(video, index),
        'head 插入点'
    );
    html = replaceOnce(
        html,
        MARK_ROBOTS,
        MARK_ROBOTS.replace(
            'noindex,follow',
            ALLOW_SEARCH_INDEXING ? 'index,follow' : 'noindex,follow'
        ),
        'robots 标签'
    );

    // 首屏只显示电影：首页默认 active-view 是可见的，不撤掉会先闪一下首页
    html = replaceOnce(html, MARK_VIEW_HOME,
        '<div id="view-home" class="view" style="display:none;">', '首页视图');
    /* ⚠️ 必须保留闭合的 </div>：index.html 的 #view-movie 是空容器，
       少了它后面的视图会全被嵌进来，播放器一铺骨架就把它们清空。 */
    html = replaceOnce(html, MARK_VIEW_MOVIE,
        '<div id="view-movie" class="view active-view"></div>', '电影视图');

    return html;
}

/* ==================== 每首歌的独立页（/music/<slug>/） ====================

   完整曲库页已删：音乐只保留首页卡片、播放浮层和播放列表。
   每首歌仍有一份自己的静态壳，用来分享 / 直接打开：
   打开时页面是首页 + 自动拉起的播放浮层（暂停态），head 换成这首歌的
   title / description / og（标签和分享标题都带歌名）。

       https://annie106.github.io/music/marriage/   （slug 由 tracks.js 的 id 推出）

   slug 规则必须和 music/ui.js 的 slugify() 逐字一致：id 转小写、连续非字母数字
   压成一个 -、去首尾 -；推不出内容时回退 track-<序号>。src/标题不完整的条目
   前端会过滤掉，这里也按同一口径过滤后再编序号，两边下标才对得上。

   注意：music/ 目录里同时放着曲目 / 界面 / 引擎资源与 lyrics/，<slug>/index.html
   只是补进去的页面；构建末尾会清掉上次生成、这次已不存在的歌曲目录（只认带
   MUSIC_PAGE_MARK 的 index.html，不碰歌词目录），旧版生成的 music/index.html 也顺手删掉。 */

const MUSIC_URL = SITE + 'music/';
const TRACKS_FILE = path.join(ROOT, 'music', 'tracks.js');
const MUSIC_PAGE_MARK = '<!-- annie-music-page -->';

/* 歌曲页专属：把 body 末尾的音乐两个脚本（tracks.js + ui.js）挪到音乐卡片后面。
   直接打开 /music/<slug>/ 时，解析到这里就执行 ui.js 并拉开播放器，不等后面
   posts-data / script.js 那些首屏脚本（它们照旧在 body 末尾）。
   ⚠️ 只改歌曲页产物，index.html / 文章页不动：提前的同步脚本会阻塞它后面的
   HTML 解析，而文章页正文、首页文章列表都在后面，提前会把它们的首屏拖慢。
   ⚠️ 这两段文字要和 index.html 逐字同步（对不上 replaceOnce 会直接报错）。 */
const MUSIC_SCRIPTS_BLOCK = [
    '    <!-- 音乐模块：tracks.js 只是数据（约 2KB），ui.js 负责卡片 / 迷你播放条 / 音乐页的界面。',
    '         真正重的播放引擎 core.js 和它的 dock.css 仍然要等第一次点播放才加载。 -->',
    '    <script src="music/tracks.js"></script>',
    '    <script src="music/ui.js"></script>',
    ''
].join('\n');
const MUSIC_SCRIPTS_ANCHOR = '            <!-- 移动端天气摘要卡骨架（≤720px）：静态写在首屏里，和上面的文章骨架';

function musicIdSlug(track) {
    return String(track && track.id != null ? track.id : '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

function musicSlug(index, track) {
    return musicIdSlug(track) || ('track-' + (index + 1));
}

function musicTrackUrl(index, track) {
    return MUSIC_URL + musicSlug(index, track) + '/';
}

function loadMusicTracks() {
    const code = fs.readFileSync(TRACKS_FILE, 'utf8');
    const sandbox = { window: {} };
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox, { filename: 'music/tracks.js' });

    const raw = sandbox.window.ANNIE_MUSIC_TRACKS;
    if (!Array.isArray(raw)) {
        throw new Error('music/tracks.js 里没拿到 window.ANNIE_MUSIC_TRACKS，格式是不是被改过？');
    }
    /* 过滤口径同 music/ui.js 顶部的 TRACKS：缺 src / 标题的条目前端直接不显示，
       这里也不能算进序号，否则 /music/<slug>/ 和页面里的曲目会错位。 */
    const list = raw.filter(function (track) {
        return track && track.src && track.title;
    });
    const seen = Object.create(null);
    list.forEach(function (track, index) {
        const slug = musicSlug(index, track);
        if (seen[slug]) {
            throw new Error(
                'music/tracks.js 第 ' + (index + 1) + ' 条（' + track.title + '）和前面的条目推出一样的链接名 ' +
                slug + '，请改掉其中一个 id'
            );
        }
        seen[slug] = true;
    });
    return list;
}

function musicCoverUrl(track) {
    if (!track || !track.cover) return FALLBACK_COVER;
    const raw = String(track.cover).trim();
    if (/^https?:\/\//i.test(raw)) return raw;
    try {
        return new URL(encodeURI(raw.replace(/^\.?\//, '')), SITE).href;
    } catch (error) {
        return FALLBACK_COVER;
    }
}

/* 歌曲页的标签图标用封面（有配封面才替换；没配就保留站点 favicon.svg）。
   封面都是正方形图，按扩展名给 type；认不出来就不写 type 交给浏览器猜。 */
function musicIconType(url) {
    const ext = String(url).split(/[?#]/)[0].toLowerCase();
    if (/\.jpe?g$/.test(ext)) return 'image/jpeg';
    if (/\.png$/.test(ext)) return 'image/png';
    if (/\.webp$/.test(ext)) return 'image/webp';
    if (/\.gif$/.test(ext)) return 'image/gif';
    return '';
}

function musicHead(track, index) {
    const titleText = String(track.title).trim();
    const title = titleText + ' · 音乐 · ' + SITE_NAME;
    const who = [];
    if (track.artist) who.push(String(track.artist).trim());
    if (track.album) who.push('专辑《' + String(track.album).trim() + '》');
    const desc = clamp(
        '在 Annie 的音乐页收听《' + titleText + '》' +
            (who.length ? ' - ' + who.join(' · ') : '') +
            '，附歌词与完整曲目列表。',
        DESC_MAX
    );
    const url = musicTrackUrl(index, track);
    const cover = musicCoverUrl(track);
    /* 播放页样式 / 封面提前拉：深链打开时 ui.js 一执行就 openPlayer()（见 index.html
       里音乐脚本的位置），不等它们再走两个来回。只给歌曲页加，首页 / 文章页不加。 */
    const preloads = ['    <link rel="preload" href="music/player.css" as="style">'];
    if (track.cover) preloads.push('    <link rel="preload" href="' + escapeHtml(cover) + '" as="image">');
    return [
        /* 歌曲页在 /music/<slug>/ 下面，相对资源按站点根解析；和文章页一致用静态 base */
        '    <base href="/">',
        '    <title>' + escapeHtml(title) + '</title>',
        '    <meta name="description" content="' + escapeHtml(desc) + '">',
        '    <meta name="author" content="' + escapeHtml(AUTHOR) + '">',
        '    <link rel="canonical" href="' + escapeHtml(url) + '">'
    ].concat(preloads, [

        '    <meta property="og:type" content="website">',
        '    <meta property="og:site_name" content="' + escapeHtml(SITE_NAME) + '">',
        '    <meta property="og:title" content="' + escapeHtml(title) + '">',
        '    <meta property="og:description" content="' + escapeHtml(desc) + '">',
        '    <meta property="og:url" content="' + escapeHtml(url) + '">',
        '    <meta property="og:image" content="' + escapeHtml(cover) + '">',

        '    <meta name="twitter:card" content="summary">',
        '    <meta name="twitter:title" content="' + escapeHtml(title) + '">',
        '    <meta name="twitter:description" content="' + escapeHtml(desc) + '">',
        '    <meta name="twitter:image" content="' + escapeHtml(cover) + '">',

        '    <link rel="image_src" href="' + escapeHtml(cover) + '">'
    ]).join('\n');
}

function hoistMusicScripts(html) {
    html = replaceOnce(html, MUSIC_SCRIPTS_BLOCK, '', '音乐脚本移除点');
    const moved = [
        '            <!-- 音乐模块（tracks.js 数据 + ui.js 界面）从 body 末尾挪到音乐卡片后面：',
        '                 直接打开 /music/<slug>/ 时，解析到这里就执行 ui.js 并拉开播放器，',
        '                 不用等后面的 posts-data / script.js 那些首屏脚本（见 music/ui.js init）。',
        '                 ⚠️ 必须在 script.js 之前（相对路径按解析到那一刻算）。 -->',
        '            <script src="music/tracks.js"></script>',
        '            <script src="music/ui.js"></script>',
        '',
        ''
    ].join('\n');
    return replaceOnce(html, MUSIC_SCRIPTS_ANCHOR, moved + MUSIC_SCRIPTS_ANCHOR, '音乐脚本插入点');
}

function buildMusicPage(template, track, index) {
    let html = template;
    // 先删首页那几条元信息，再插歌曲页自己的，顺序不能反
    html = html.replace(/^ {4}<title>[^\n]*<\/title>\n/m, '');
    html = html.replace(/^ {4}<meta name="description"[^\n]*\n/m, '');
    html = html.replace(/^ {4}<meta property="og:[^\n]*\n/mg, '');
    html = html.replace(/^ {4}<meta name="twitter:[^\n]*\n/mg, '');
    html = html.replace(/^ {4}<link rel="image_src"[^\n]*\n/m, '');

    html = replaceOnce(
        html,
        '<meta charset="UTF-8">',
        '<meta charset="UTF-8">\n' + musicHead(track, index),
        'head 插入点'
    );
    /* 有封面的歌把标签图标 / 主屏图标换成封面（模板里这两行是固定写法） */
    const coverHref = track && track.cover ? musicCoverUrl(track) : '';
    if (coverHref) {
        const type = musicIconType(coverHref);
        html = replaceOnce(
            html,
            '    <link rel="icon" type="image/svg+xml" href="favicon.svg">\n',
            '    <link rel="icon"' + (type ? ' type="' + type + '"' : '') +
                ' href="' + escapeHtml(coverHref) + '">\n',
            'favicon 标签'
        );
        html = replaceOnce(
            html,
            '    <link rel="apple-touch-icon" sizes="180x180" href="images/apple-touch-icon.png">\n',
            '    <link rel="apple-touch-icon" sizes="180x180" href="' + escapeHtml(coverHref) + '">\n',
            'apple-touch-icon 标签'
        );
    }

    html = replaceOnce(
        html,
        MARK_ROBOTS,
        MARK_ROBOTS.replace(
            'noindex,follow',
            ALLOW_SEARCH_INDEXING ? 'index,follow' : 'noindex,follow'
        ),
        'robots 标签'
    );

    /* 深链打开要尽快拉起播放器：音乐脚本挪到音乐卡片后面 */
    html = hoistMusicScripts(html);

    /* body 保持首页视图可见（不再有 #view-music 曲库页）：分享链接打开时
       页面是首页 + 自动拉起的播放浮层，关掉浮层就是首页。 */
    return MUSIC_PAGE_MARK + '\n' + html;
}

function loadTemplate() {
    if (!fs.existsSync(TEMPLATE_FILE)) {
        throw new Error('dist/index.html 不存在。先跑 node tools/build-site.js 再跑这个脚本。');
    }
    const raw = fs.readFileSync(TEMPLATE_FILE, 'utf8');
    /* 统一成 LF 再动刀。仓库里的 index.html 在 Windows 检出后是 CRLF，
       而下面删站点标题那条正则结尾要求 `</title>\n` —— 遇到 `\r\n` 就匹配不上，
       于是文章页会同时留下「站点标题」和「文章标题」两个 <title>。
       这个错只有逐字节比对产物才看得见（浏览器取第一个，所以本地看还像对的），
       而 CI 跑在 Linux、拿到的是 LF，线上一直是正常的 —— 正好掩盖了它。
       归一化之后本地产物与 CI 产物逐字节相同。 */
    return raw.replace(/\r\n/g, '\n');
}

/* 精确替换一次，少一处或多一处都算错。
   文章页是「改出来的」—— 锚点错位不会抛异常，只会生成一个空页面或者结构错乱，
   而且构建日志照样打「✅」。所以这里宁可让构建炸掉。 */
function replaceOnce(html, from, to, label) {
    const first = html.indexOf(from);
    if (first < 0) throw new Error('index.html 里找不到锚点（' + label + '）：' + from);
    if (html.indexOf(from, first + from.length) >= 0) {
        throw new Error('锚点在 index.html 里出现了不止一次（' + label + '）：' + from);
    }
    return html.slice(0, first) + to + html.slice(first + from.length);
}

function metaMarkup(post) {
    const parts = [
        '<span><i class="ri-calendar-line"></i> ' + escapeHtml(dateOf(post)) + '</span>'
    ];
    (post.tags || []).forEach(function (tag) {
        parts.push('<span class="post-tag">' + escapeHtml(tag) + '</span>');
    });
    /* 和站内一致：主日期固定是发布时间；只有改过（有 updated 且跟 date 不同）
       才在下面补一行「更新于 …」，没改过的不显示 */
    if (post.updated && post.date && String(post.updated).slice(0, 10) !== String(post.date).slice(0, 10)) {
        parts.push(
            '<span class="article-updated"><i class="ri-history-line"></i> 更新于 ' +
                escapeHtml(String(post.updated).slice(0, 10)) +
                '</span>'
        );
    }
    return parts.join('\n            ');
}

/* 正文。content 是 Markdown，先交给站点的渲染器转成 HTML；
   没有 content 的（正文是独立页面那几篇）退回摘要，免得留一个空 div。
   这里**不拼「打开正文页面」之类的入口**：那几篇的正文只该嵌在文章页里，
   静态页在脚本接管前露出一个跳转链接，反而会被当成独立页面打开。
   这里**不改写相对地址**：文章页 head 里插了 <base href="/">，
   images/a.jpg 会照常解析成 /images/a.jpg，源码里写什么样就是什么样。 */
function contentMarkup(post) {
    return (post.content && String(post.content).trim())
        ? markdown.render(post.content)
        : '<p>' + escapeHtml(post.excerpt || summaryOf(post)) + '</p>';
}

/* 文章专属的 head 片段。插在 <meta charset> 后面，
   同时首页那几条 description / og: / twitter: 会被下面的 buildPage 删掉 ——
   留着就有两套互相矛盾的分享信息，抓取器取哪一条全看运气。 */
function articleHead(post) {
    const title = post.title || '文章 ' + post.id;
    const desc = summaryOf(post);
    const url = pageUrl(post);
    const cover = coverUrl(post);
    const keywords = (post.tags || []).join(',');
    const published = String(post.date || dateOf(post)).slice(0, 10);

    /* 分享/收录用的结构化数据。BlogPosting 是 Google 认的文章类型，
       headline + datePublished + author 是它必看的三个字段。 */
    const jsonLd = {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        headline: title,
        description: desc,
        datePublished: published,
        dateModified: modifiedOf(post) || published,
        author: { '@type': 'Person', name: AUTHOR, url: SITE },
        publisher: { '@type': 'Person', name: AUTHOR, url: SITE },
        mainEntityOfPage: { '@type': 'WebPage', '@id': url },
        url: url,
        inLanguage: 'zh-CN'
    };
    if (cover) jsonLd.image = cover;
    if (keywords) jsonLd.keywords = keywords;

    return [
        /* 文章页在 /posts/<id>/ 这两层下面，而 css/、js/、favicon 这些引用是照
           index.html 里「相对站点根」的样子写的。这里必须是**静态的绝对地址**：
           试过写成 <base href="./"> 让浏览器自己算，Chrome 会在地址被 replaceState
           改写之后再解析一遍；试过用脚本设 <base href>，预加载扫描器根本等不到脚本
           执行，整页资源全 404。站点部署在域名根（用户站），所以 / 是对的。 */
        '    <base href="/">',
        '    <title>' + escapeHtml(title + ' · ' + SITE_NAME) + '</title>',
        '    <meta name="description" content="' + escapeHtml(desc) + '">',
        '    <meta name="author" content="' + escapeHtml(AUTHOR) + '">',
        keywords ? '    <meta name="keywords" content="' + escapeHtml(keywords) + '">' : '',
        '    <link rel="canonical" href="' + escapeHtml(url) + '">',

        '    <meta property="og:type" content="article">',
        '    <meta property="og:site_name" content="' + escapeHtml(SITE_NAME) + '">',
        '    <meta property="og:title" content="' + escapeHtml(title) + '">',
        '    <meta property="og:description" content="' + escapeHtml(desc) + '">',
        '    <meta property="og:url" content="' + escapeHtml(url) + '">',
        cover ? '    <meta property="og:image" content="' + escapeHtml(cover) + '">' : '',
        '    <meta property="article:published_time" content="' + escapeHtml(published) + '">',

        '    <meta name="twitter:card" content="summary">',
        '    <meta name="twitter:title" content="' + escapeHtml(title) + '">',
        '    <meta name="twitter:description" content="' + escapeHtml(desc) + '">',
        cover ? '    <meta name="twitter:image" content="' + escapeHtml(cover) + '">' : '',

        '    <script type="application/ld+json">\n' + safeJson(jsonLd).split('\n').map(function (line) {
            return '    ' + line;
        }).join('\n') + '\n    </script>'
    ].filter(function (line) {
        return line !== '';
    }).join('\n');
}

function buildPage(post, template, ordered) {
    const title = post.title || '文章 ' + post.id;
    let html = template;

    /* 顺序很重要：先删首页那几条元信息，再把文章自己的插进来。
       反过来的话，刚插进去的 `    <meta property="og:title">` 会被同一个正则
       一起删掉 —— 页面看着正常，分享卡却是空的。 */
    html = html.replace(/^ {4}<title>[^\n]*<\/title>\n/m, '');
    html = html.replace(/^ {4}<meta name="description"[^\n]*\n/m, '');
    html = html.replace(/^ {4}<meta property="og:[^\n]*\n/mg, '');
    html = html.replace(/^ {4}<meta name="twitter:[^\n]*\n/mg, '');
    html = html.replace(/^ {4}<link rel="image_src"[^\n]*\n/m, '');

    html = replaceOnce(
        html,
        '<meta charset="UTF-8">',
        '<meta charset="UTF-8">\n' + articleHead(post),
        'head 插入点'
    );

    /* 收录开关落在这一条上。整条替换而不是追加：两条 robots 标签会让
       抓取器自己挑一条，"别收录"就可能被忽略。 */
    html = replaceOnce(
        html,
        MARK_ROBOTS,
        MARK_ROBOTS.replace(
            'noindex,follow',
            ALLOW_SEARCH_INDEXING ? 'index,follow' : 'noindex,follow'
        ),
        'robots 标签'
    );

    /* ⚠️ 这里**不用**改 <base>：index.html 里的那段内联脚本会按
       location.pathname 自己算，文章页（/posts/<id>/）它会算出往上两级的根。
       早先试过在构建时把 <base href="./"> 换成 ../../，Chrome 会在地址被
       replaceState 之后重新解析相对值，照样失效。 */



    /* 首屏只显示文章：首页默认带着 active-view 是可见的，
       不撤掉就会出现「首页在上、文章在下」的叠罗汉。 */
    html = replaceOnce(html, MARK_VIEW_HOME,
        '<div id="view-home" class="view" style="display:none;">', '首页视图');
    html = replaceOnce(html, MARK_VIEW_ARTICLE,
        '<div id="view-article" class="article-detail active">', '文章视图');

    /* 正文预渲染进 DOM。脚本跑起来之后 renderArticle 会再写一遍同样的内容
       （不会闪），但对不执行 JS 的抓取器来说，这是它们唯一能看到正文的机会。 */
    html = replaceOnce(html, MARK_TITLE,
        '<h1 class="article-full-title" id="articleTitle">' + escapeHtml(title) + '</h1>',
        '标题挂载点');
    html = replaceOnce(html, MARK_META,
        '<div class="article-full-meta" id="articleMeta">\n                ' +
        metaMarkup(post) + '\n            </div>',
        'meta 挂载点');
    html = replaceOnce(html, MARK_CONTENT,
        '<div class="article-content" id="articleContent">' + contentMarkup(post) + '</div>',
        '正文挂载点');

    /* 翻页卡片也预渲染一份：爬虫不跑 JS，只有真实 <a href> 才爬得到相邻文章。
       脚本跑起来之后 renderAdjacentArticles 会用同样的内容再写一遍，不会闪。 */
    html = replaceOnce(html, MARK_ADJACENT, adjacentNav(post, ordered), '翻页挂载点');

    return html;
}

/* ==================== sitemap / robots ==================== */

/* ==================== 标签落地页 ==================== */

/* 一个标签至少要有这么多篇文章才值得单独一页。
   只有一篇的标签，那一篇本来就躺在文章列表里，再给它一个「只有一条」的目录页没有意义，
   反而会把 sitemap 和标签总览撑得很碎。 */
const TAG_PAGE_MIN_POSTS = 2;

/* 标签 → 文章。排序跟首页标签云同一套：篇数降序 → 该标签最新文章日期 → 拼音。
   两边顺序一致，读者从首页点进来不会觉得换了个逻辑。 */
function groupByTag(posts) {
    const map = new Map();
    posts.forEach(function (post) {
        (post.tags || []).forEach(function (tag) {
            const key = String(tag);
            if (!map.has(key)) map.set(key, []);
            map.get(key).push(post);
        });
    });
    const collator = new Intl.Collator('zh-Hans-CN');
    return Array.from(map.entries())
        .filter(function (entry) { return entry[1].length > 0; })
        .sort(function (a, b) {
            if (b[1].length !== a[1].length) return b[1].length - a[1].length;
            const byDate = dateOf(b[1][0]).localeCompare(dateOf(a[1][0]));
            return byDate !== 0 ? byDate : collator.compare(a[0], b[0]);
        });
}

function tagPagePath(tag) {
    return 'tags/' + tag + '/index.html';
}

function tagPageUrl(tag) {
    return SITE + 'tags/' + encodeURIComponent(tag) + '/';
}

/* 导航在这个独立页上没有 script.js 的拦截，href 必须是真的能跳的地址。
   从 index.html 里把整个 <header> 原样取过来，省得手抄一份、以后改了忘记同步。 */
const NAV_TARGETS = {
    home: '/',
    blog: '/',
    archive: '/?view=archive',
    movie: '/movie/',
    about: '/?view=about',
};

function siteHeaderMarkup() {
    const page = fs.readFileSync(path.join(OUT_DIR, 'index.html'), 'utf8');
    const match = /<header class="site-header">[\s\S]*?<\/header>/.exec(page);
    if (!match) throw new Error('dist/index.html 里找不到 <header class="site-header">');
    let html = match[0];
    // 标签页不属于任何一栏，首页那个 active 高亮要摘掉
    html = html.replace(/\sclass="active"/g, '').replace(/\saria-current="page"/g, '');
    // 「电影」原本是 role="link" 由脚本接管的，这里改成真链接
    html = html.replace(/<a data-nav="movie"([^>]*)>/, '<a data-nav="movie" href="/movie/"$1>');
    html = html.replace(/id="homeLink" href="#"/, 'id="homeLink" href="/"');
    html = html.replace(/<a([^>]*?)href="#"([^>]*?)>/g, function (whole, before, after) {
        const nav = /data-nav="([^"]+)"/.exec(before + after);
        const target = nav ? (NAV_TARGETS[nav[1]] || '/') : '/';
        return '<a' + before + 'href="' + target + '"' + after + '>';
    });
    return html;
}

function buildTagPage(tag, tagPosts, header) {
    const latest = dateOf(tagPosts[0]) || '';
    const title = '标签：' + tag + ' · ' + SITE_NAME;
    const description = '「' + tag + '」标签下的 ' + tagPosts.length + ' 篇文章，按时间倒序。';

    const items = tagPosts.map(function (post) {
        return '            <li><a class="tag-post-item" href="/posts/' + post.id + '/">' +
            '<span class="tag-post-date">' + escapeHtml(dateOf(post)) + '</span>' +
            '<span class="tag-post-title">' + escapeHtml(post.title || '') + '</span>' +
            '</a></li>';
    }).join('\n');

    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="robots" content="${ALLOW_SEARCH_INDEXING ? 'index,follow' : 'noindex,follow'}">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <base href="/">
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}">
    <link rel="canonical" href="${escapeHtml(tagPageUrl(tag))}">
    <meta name="theme-color" id="themeColorMeta" content="#ffffff">
    <link rel="icon" type="image/svg+xml" href="favicon.svg">
    <link rel="apple-touch-icon" sizes="180x180" href="images/apple-touch-icon.png">
    <link rel="stylesheet" href="css/style.css">
</head>
<body>
    <a class="skip-link" href="#app">跳到主要内容</a>
${header}
    <div class="main-container" id="app" tabindex="-1">
        <section class="view active-view tag-hub">
            <p class="tweaks-eyebrow">// TAG</p>
            <h1 class="tweaks-title">${escapeHtml(tag)}</h1>
            <p class="tweaks-lead">共 ${tagPosts.length} 篇文章${latest ? '，最新一篇写于 ' + escapeHtml(latest) : ''}。按时间倒序。</p>
            <ul class="tag-post-list">
${items}
            </ul>
            <p class="tag-hub-back">
                <a class="back-link" id="tagBack" href="/"><i class="ri-arrow-left-line" aria-hidden="true"></i> 返回</a>
            </p>
        </section>
    </div>
    <script>
        /* 从文章或首页点进这个标签页的，返回就回上一页（还带着那边的滚动位置）；
           直接打开这个地址（比如从别人发的链接进来）没有上一页，才回首页。
           JS 没跑起来时 href="/" 兜底。 */
        (function () {
            var back = document.getElementById('tagBack');
            if (!back) return;
            back.addEventListener('click', function (event) {
                if (window.history.length > 1) {
                    event.preventDefault();
                    window.history.back();
                }
            });
        })();
    </script>
    <script src="js/page-loader.js"></script>
    <script src="js/theme.js"></script>
    <script src="js/touch-hover.js"></script>
</body>
</html>
`;
}

function buildSitemap(posts, tagGroups, videos, tracks) {
    const latest = latestModified(posts);

    const lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<!-- 由 tools/build-posts.js 生成，不要手改。加文章只需改 js/posts-data.js -->',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        '  <url>',
        '    <loc>' + escapeXml(SITE) + '</loc>',
        latest ? '    <lastmod>' + escapeXml(latest) + '</lastmod>' : '',
        '    <changefreq>weekly</changefreq>',
        '    <priority>1.0</priority>',
        '  </url>'
    ].filter(Boolean);

    // 电影页（/movie/）与每部影片页（/movie/01/…）各有自己的可分享地址
    lines.push('  <url>');
    lines.push('    <loc>' + escapeXml(MOVIE_URL) + '</loc>');
    lines.push('    <changefreq>weekly</changefreq>');
    lines.push('    <priority>0.7</priority>');
    lines.push('  </url>');
    (videos || []).forEach(function (video, index) {
        lines.push('  <url>');
        lines.push('    <loc>' + escapeXml(movieVideoUrl(index, video)) + '</loc>');
        lines.push('    <changefreq>monthly</changefreq>');
        lines.push('    <priority>0.6</priority>');
        lines.push('  </url>');
    });

    // 每首歌的独立页（/music/<slug>/）；完整曲库页 /music/ 已删，不再生成索引页
    (tracks || []).forEach(function (track, index) {
        lines.push('  <url>');
        lines.push('    <loc>' + escapeXml(musicTrackUrl(index, track)) + '</loc>');
        lines.push('    <changefreq>monthly</changefreq>');
        lines.push('    <priority>0.6</priority>');
        lines.push('  </url>');
    });

    posts.forEach(function (post) {
        lines.push('  <url>');
        lines.push('    <loc>' + escapeXml(pageUrl(post)) + '</loc>');
        const lastmod = modifiedOf(post);
        if (lastmod) lines.push('    <lastmod>' + escapeXml(lastmod) + '</lastmod>');
        lines.push('    <changefreq>monthly</changefreq>');
        lines.push('    <priority>0.8</priority>');
        lines.push('  </url>');
    });

    /* 标签页：每个标签一个真地址，能单独分享，也进 sitemap。
       noindex 时进 sitemap 不矛盾 —— sitemap 只是告诉爬虫「这些地址存在」，
       页面自己的 noindex 才决定收不收录，两者配合反而删得更干净。 */
    (tagGroups || []).forEach(function (entry) {
        lines.push('  <url>');
        lines.push('    <loc>' + escapeXml(tagPageUrl(entry[0])) + '</loc>');
        const lastmod = latestModified(entry[1]);
        if (lastmod) lines.push('    <lastmod>' + escapeXml(lastmod) + '</lastmod>');
        lines.push('    <changefreq>weekly</changefreq>');
        lines.push('    <priority>0.5</priority>');
        lines.push('  </url>');
    });

    lines.push('</urlset>', '');
    return lines.join('\n');
}

function buildRobots() {
    /* 这个站是「能访问、不收录」：页面里带 noindex。
       所以这里必须 **Allow**，不能 Disallow —— 爬虫被拦住就进不来，
       读不到页面里的 noindex，已经收录的页面反而永远从搜索结果里删不掉。
       Sitemap 也保留：它让爬虫更快抓到页面、更快看到 noindex、更快退出索引。
       等全站彻底从搜索结果里消失之后，想省事可以把 Sitemap 那行删掉。 */
    return [
        '# 允许抓取。不要改成 Disallow：爬虫进不来就读不到页面里的 noindex，',
        '# 已经收录的页面会一直留在搜索结果里。',
        'User-agent: *',
        'Allow: /',
        '',
        'Sitemap: ' + SITE + 'sitemap.xml',
        ''
    ].join('\n');
}

/* ==================== 主流程 ==================== */

function writeFile(file, content) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, 'utf8');
}

/* 手写递归删除。不要用 fs.rmSync：这台机器上它被 shim 成回收站操作、偶发失败
   （AGENTS.md 里记着这条，build-site.js 也是因此手写了递归复制）。 */
function removeDir(dir) {
    if (!fs.existsSync(dir)) return;
    fs.readdirSync(dir).forEach(function (name) {
        const target = path.join(dir, name);
        if (fs.statSync(target).isDirectory()) removeDir(target);
        else fs.unlinkSync(target);
    });
    fs.rmdirSync(dir);
}

function main() {
    if (!fs.existsSync(OUT_DIR)) {
        throw new Error('dist/ 不存在。先跑 node tools/build-site.js 再跑这个脚本。');
    }

    const allPosts = loadPosts();
    const posts = publicNewestFirst(allPosts);
    // 翻页顺序要按「能站内打开」那一批来算，和 script.js 同口径
    const ordered = navigableNewestFirst(allPosts);
    // 模板只读一次，文章 / 电影页共用同一份 DOM 结构
    const template = loadTemplate();
    // 片单顺序就是 /movie/01/、/movie/02/… 的序号顺序
    const videos = loadMovieVideos();
    // 曲目顺序（按前端同一口径过滤后）决定 /music/<slug>/ 的编号回退
    const tracks = loadMusicTracks();

    /* 电影页：/movie/ 是目录索引，和播放器资源（loader.js 等）同在 dist/movie/ 下；
       每部影片再生成一份 dist/movie/<序号>/index.html（/movie/01/…），
       各自带自己的 title / description / og 分享信息。 */
    const movieRoot = path.join(OUT_DIR, 'movie');
    if (fs.existsSync(movieRoot)) {
        fs.readdirSync(movieRoot, { withFileTypes: true }).forEach(function (entry) {
            /* 影片页目录全是生成物（loader.js 等顶层脚本 / 样式都在 movie/ 根下） */
            if (entry.isDirectory()) {
                removeDir(path.join(movieRoot, entry.name));
            }
        });
    }
    writeFile(path.join(movieRoot, 'index.html'), buildMoviePage(template, null, -1));
    videos.forEach(function (video, index) {
        const slug = movieSlug(index, video);
        writeFile(path.join(movieRoot, slug, 'index.html'), buildMoviePage(template, video, index));
        const numSlug = movieNumberSlug(index);
        if (slug !== numSlug) {
            writeFile(path.join(movieRoot, numSlug, 'index.html'), buildMovieRedirectPage(video, index, slug));
        }
    });

    /* 音乐页：/music/ 是目录索引，和曲目 / 界面 / 引擎资源同在 dist/music/ 下；
       每首歌再生成一份 dist/music/<slug>/index.html，各自带自己的分享 meta。
       先清掉上次生成、这次已不存在的歌曲目录（只认带标记的 index.html，
       lyrics/ 等资源目录不动）。 */
    /* 音乐：完整曲库页 /music/ 已删，只给每首歌生成 /music/<slug>/
       （首页 + 自动拉起的播放浮层）。先清掉上次生成、这次已不存在的歌曲目录
       （只认带标记的 index.html，lyrics/ 等资源目录不动），旧版生成的
       dist/music/index.html 也顺手删掉，避免留下空的曲库页。 */
    const musicRoot = path.join(OUT_DIR, 'music');
    if (fs.existsSync(musicRoot)) {
        fs.readdirSync(musicRoot, { withFileTypes: true }).forEach(function (entry) {
            if (!entry.isDirectory()) return;
            const dir = path.join(musicRoot, entry.name);
            const indexFile = path.join(dir, 'index.html');
            if (!fs.existsSync(indexFile)) return;
            const head = fs.readFileSync(indexFile, 'utf8');
            if (head.indexOf(MUSIC_PAGE_MARK) === 0) removeDir(dir);
        });
        const oldMusicIndex = path.join(musicRoot, 'index.html');
        if (fs.existsSync(oldMusicIndex)) {
            const oldHead = fs.readFileSync(oldMusicIndex, 'utf8');
            if (oldHead.indexOf(MUSIC_PAGE_MARK) === 0) fs.unlinkSync(oldMusicIndex);
        }
    }
    tracks.forEach(function (track, index) {
        writeFile(path.join(musicRoot, musicSlug(index, track), 'index.html'), buildMusicPage(template, track, index));
    });

    posts.forEach(function (post) {
        writeFile(path.join(OUT_DIR, 'posts', String(post.id), 'index.html'), buildPage(post, template, ordered));
    });

    /* 标签落地页。先清一遍旧的：标签改名或某篇撤掉之后，
       不清会留下点进去空荡荡的孤儿页，而且没人会主动发现。 */
    /* 只收 2 篇以上的标签：单篇标签不单独成页 */
    const tagGroups = groupByTag(posts).filter(function (entry) {
        return entry[1].length >= TAG_PAGE_MIN_POSTS;
    });
    const tagRoot = path.join(OUT_DIR, 'tags');
    removeDir(tagRoot);
    const header = siteHeaderMarkup();
    tagGroups.forEach(function (entry) {
        writeFile(path.join(tagRoot, entry[0], 'index.html'), buildTagPage(entry[0], entry[1], header));
    });

    writeFile(path.join(OUT_DIR, 'sitemap.xml'), buildSitemap(posts, tagGroups, videos, tracks));
    writeFile(path.join(OUT_DIR, 'robots.txt'), buildRobots());

    console.log('✅ 静态文章页已生成');
    console.log('   电影页 → dist/movie/index.html（/movie/）');
    console.log('   影片 ' + videos.length + ' 部 → dist/movie/<序号>/index.html（/movie/01/ …）');
    console.log('   歌曲 ' + tracks.length + ' 首 → dist/music/<slug>/index.html（/music/marriage/ …，完整曲库页已删）');
    console.log('   文章 ' + posts.length + ' 篇 → dist/posts/<id>/index.html');
    console.log('   标签 ' + tagGroups.length + ' 个 → dist/tags/<标签>/index.html');
    console.log('   dist/sitemap.xml（' + (posts.length + 2 + videos.length + tracks.length + tagGroups.length) + ' 个地址）');
    console.log('   dist/robots.txt');
    videos.forEach(function (video, index) {
        console.log('   · /movie/' + movieSlug(index, video) + '/  ' + (video.name || ''));
    });
    tracks.forEach(function (track, index) {
        console.log('   · /music/' + musicSlug(index, track) + '/  ' + String(track.title || '').trim());
    });
    posts.forEach(function (post) {
        console.log('   · /posts/' + post.id + '/  ' + (post.title || ''));
    });
}

main();
