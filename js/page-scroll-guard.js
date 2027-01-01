/* 锁滚动，但**不让滚动条消失**。
 *
 * 为什么不用 overflow: hidden 锁：html 一旦 hidden，右侧滚动条就没了，
 * 那 10px 会在「有 / 无」之间吞吐 —— 页面看着像左右抖一下。
 * 短视图（标签总览 / 评论）那边靠 html{overflow-y: scroll} 常驻解决，
 * 但锁滚动的浮层（搜索面板 / 播放页 / 看图 / 窄屏歌单）当时还是直接改 overflow，
 * 所以打开它们的瞬间照样吞吐一次。
 *
 * 现在：桌面（精确指针）只拦滚动事件，滚动条留在原地、布局一个像素都不变；
 * 触屏设备本来就没有占位滚动条，仍然用 CSS 的 overflow 锁
 * （见 css/style.css、music/player.css 里的 (hover: none), (pointer: coarse) 分支）。
 *
 * 拦的是「背景」的滚动：指针落在自己能滚的区域里（搜索面板的结果列表、
 * 播放页的歌词区…）而且还没滚到边界时放行，滚到边界就交回来 —— 否则
 * 到底之后会继续链式滚背景。
 *
 * 由 index.html 引一行，文章页从 index.html 的产物里继承。
 * 类名和 CSS 那 4 处锁滚动的类一一对应，改了要一起改。
 *
 * 文件末尾还兼一个很小的「信息卡」加载门卫：
 * 首屏 load（或最迟 1.6 秒兜底）+ 当前视图可见 + 空闲时，宽屏精确指针加载
 * 桌面两侧卡（首页与文章列表 / 归档 / 折腾 / 标签 / 关于 / 歌单 / 文章详情等子页各有卡片；
 * 反馈 / 感谢 / 评论页不显示卡片），≤720px 加载手机天气、欢迎与精简卡片
 * （首页末尾年轮 / 足迹 / 快捷入口 / 随机一篇；其余支持的视图每页 2–3 张
 * 不重复正文的补充卡片，归档 3 张）；中间窄屏不下载。
 * 业务代码全在 css/desktop-cards.css 与 js/desktop-cards.js；
 * 首页两处占位骨架静态写在 index.html 里（和首页文章骨架同一帧出现），
 * 真实卡片挂载 / 加载失败 / 省流量时由这里和 desktop-cards.js 从 DOM 摘掉，
 * 扫光不会一直留在页面上。桌面断点 1500×740 与桌面信息卡样式里的媒体查询保持一致。 */
(function () {
    'use strict';

    const LOCK_CLASSES = ['search-open', 'mp-modal-open', 'ctx-viewer-open', 'music-sheet-open', 'movie-contact-open', 'movie-web-fullscreen-open', 'movie-error-open', 'ny-popup-open'];
    const root = document.documentElement;
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');

    /* 压缩后仍然存在的标记：这个脚本被改名 / 被压没会静默失效，
       tools/minify.js 的 ASSERTIONS 靠它兜底 */
    root.setAttribute('data-scroll-guard', 'on');

    function locked() {
        for (let i = 0; i < LOCK_CLASSES.length; i += 1) {
            if (root.classList.contains(LOCK_CLASSES[i])) return true;
        }
        return false;
    }

    /* 沿祖先链找「自己滚得动」的容器：找到且该方向还没到边界 → 放行。
       只找到 body 为止 —— html 自己是背景滚动容器，不能算内部。 */
    function canScrollInside(target, dx, dy) {
        const vertical = Math.abs(dy) >= Math.abs(dx);
        let el = target && target.nodeType === 1 ? target : null;
        while (el && el !== document.body && el !== root) {
            const style = window.getComputedStyle(el);
            if (vertical) {
                if (/(auto|scroll)/.test(style.overflowY) && el.scrollHeight - el.clientHeight > 1) {
                    const atEnd = dy < 0
                        ? el.scrollTop <= 0
                        : el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
                    if (!atEnd) return true;
                }
            } else if (/(auto|scroll)/.test(style.overflowX) && el.scrollWidth - el.clientWidth > 1) {
                const atEnd = dx < 0
                    ? el.scrollLeft <= 0
                    : el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
                if (!atEnd) return true;
            }
            el = el.parentElement;
        }
        return false;
    }

    function blockBackgroundScroll(event, dx, dy) {
        if (!locked() || !finePointer.matches) return;
        /* 已经有人处理过（卡片菜单、面板内滚动库…）就别再插手 */
        if (event.defaultPrevented) return;
        if (canScrollInside(event.target, dx, dy)) return;
        event.preventDefault();
    }

    window.addEventListener('wheel', function (event) {
        blockBackgroundScroll(event, event.deltaX, event.deltaY);
    }, { passive: false });

    /* 触屏笔记本 / 触控板拖出来的 touchmove 也拦一份。
       delta 用「上一帧位置 - 这一帧位置」，和 wheel 的方向一致（向下为正）。 */
    let lastTouch = null;

    window.addEventListener('touchstart', function (event) {
        lastTouch = event.touches.length === 1
            ? { x: event.touches[0].clientX, y: event.touches[0].clientY }
            : null;
    }, { passive: true });

    window.addEventListener('touchmove', function (event) {
        if (event.touches.length !== 1 || !lastTouch) return;
        const touch = event.touches[0];
        const dx = lastTouch.x - touch.clientX;
        const dy = lastTouch.y - touch.clientY;
        lastTouch = { x: touch.clientX, y: touch.clientY };
        blockBackgroundScroll(event, dx, dy);
    }, { passive: false });

    /* 键盘翻页：空格 / PageUp / PageDown 也能滚背景。
       输入框、可编辑区里的空格是打字；按钮 / 链接上的空格是「点击」，都要放行。 */
    window.addEventListener('keydown', function (event) {
        if (!locked() || !finePointer.matches) return;
        if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
        const key = event.key;
        if (key !== ' ' && key !== 'Spacebar' && key !== 'PageDown' && key !== 'PageUp') return;
        const target = event.target;
        if (target && target.nodeType === 1) {
            if (target.isContentEditable) return;
            if (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
            if (target.closest('button, a, [role="button"], [role="link"]')) return;
        }
        event.preventDefault();
    });
})();

/* ==================== 首页信息卡：加载门卫 ====================
   卡片本体不写进 index.html，也不往已经很长的 script.js 里塞代码：
   这里只做一件事 —— 等首屏 load（慢图最多等 1.6 秒）、当前视图可用，并且浏览器空闲时，
   才插入 css/desktop-cards.css 和 js/desktop-cards.js（先样式后脚本，
   样式失败就连脚本也不请求，免得出现无样式的裸卡片）。首屏只有静态骨架占位
   （index.html 里的 .dr-skel-rail 与 .weather-placeholder），和文章骨架同时出现。

   · 宽屏精确指针：挂载桌面两侧卡；≤720px：挂载手机天气 / 欢迎 / 精简卡片；
   · 721–1499px 的中间窄屏：两个资源一个字节都不下载；
   · 直接打开文章页：首页没激活，先只挂 MutationObserver，等回到首页再排空闲；
   · 省流量模式（Save-Data）：整块跳过，并把静态骨架摘掉；
   · 资源地址按本脚本自己的 src 推站点根，文章页 / 子路径 / file:// 都能用。 */
(function () {
    'use strict';

    const selfScript = document.currentScript;
    const base = (function () {
        try {
            if (selfScript && selfScript.src) return new URL('../', selfScript.src).href;
        } catch (error) {}
        const style = document.querySelector('link[data-desktop-cards-style]');
        return style ? style.href.replace(/css\/desktop-cards\.css(?:\?.*)?$/, '') : new URL('./', location.href).href;
    })();
    const desktopMedia = window.matchMedia
        ? window.matchMedia('(min-width: 1500px) and (min-height: 740px) and (hover: hover) and (pointer: fine)')
        : null;
    const mobileMedia = window.matchMedia ? window.matchMedia('(max-width: 720px)') : null;
    const home = document.getElementById('view-home');
    const article = document.getElementById('view-article');
    if (!desktopMedia || !mobileMedia || !home) return;

    /* 桌面两侧卡支持的视图（首页 + 子页）；反馈 / 感谢 / 评论视图不加载侧栏卡片。
       电影视图只在桌面端加载（移动端不加电影卡片，见 wantedView）。 */
    const CARD_VIEW_IDS = ['view-home', 'view-blog', 'view-archive', 'view-tweaks', 'view-tags',
        'view-about', 'view-movie'];

    function wantedView() {
        let activeId = '';
        if (article && article.classList.contains('active')) activeId = 'view-article';
        if (!activeId) {
            for (let i = 0; i < CARD_VIEW_IDS.length; i += 1) {
                const el = document.getElementById(CARD_VIEW_IDS[i]);
                if (el && el.classList.contains('active-view')) { activeId = CARD_VIEW_IDS[i]; break; }
            }
        }
        if (!activeId) return false;
        /* 电影视图：只给宽屏桌面挂两侧卡片；手机端什么都不加载 */
        if (activeId === 'view-movie') return !!(desktopMedia && desktopMedia.matches);
        if (desktopMedia && desktopMedia.matches) return true;
        if (mobileMedia && mobileMedia.matches) return true;
        return false;
    }

    /* ==================== 移动端非首页卡片骨架（≤720px） ====================
       与各视图真实卡片同序、同数量（每页 2–3 张不重复正文的补充卡片，归档 3 张）：
       顺序必须与 js/desktop-cards.js 的 MOBILE_ROUTE_CARD_SPECS 一致。
       用 .dr-skel-card + 2.1s 扫光先占住文档流，真实卡片挂载 / 加载失败 /
       省流量时摘掉。静态写进 index.html 的只有首页骨架；非首页视图由这里
       在首屏解析时就注入。 */
    const MOBILE_SKELETON_VIEWS = {
        blog: ['yearbook', 'tags'],
        archive: ['archive', 'tagRank', 'quote'],
        tweaks: ['latest', 'tweaks'],
        tags: ['latest', 'tagRank'],
        about: ['stats', 'about'],
        music: ['recentListen', 'quote'],
        article: ['yearbook', 'article'],
    };
    const SK_HEAD = '<div class="dr-skel-head"><span class="dr-skel-block dr-skel-label"></span></div>';
    const SK_HEAD_SIDE = '<div class="dr-skel-head"><span class="dr-skel-block dr-skel-label"></span><span class="dr-skel-block dr-skel-side"></span></div>';
    const SK_STATS = '<div class="dr-skel-xstats"><span class="dr-skel-block"></span><span class="dr-skel-block"></span><span class="dr-skel-block"></span></div>';
    function skLines(mods) {
        let out = '<div class="dr-skel-xlines">';
        for (let i = 0; i < mods.length; i += 1) {
            out += '<span class="dr-skel-block dr-skel-xline' + (mods[i] ? ' ' + mods[i] : '') + '"></span>';
        }
        return out + '</div>';
    }
    const MOBILE_SKELETON_CARDS = {
        search: '<section class="dr-skel-card dr-skel-search">' + SK_HEAD_SIDE + skLines(['', 'dr-skel-xline--short']) + '<span class="dr-skel-block dr-skel-xbtn"></span></section>',
        archive: '<section class="dr-skel-card dr-skel-archive">' + SK_HEAD_SIDE + skLines(['']) + '</section>',
        tweaks: '<section class="dr-skel-card dr-skel-tweaks-route">' + SK_HEAD + skLines(['', 'dr-skel-xline--mid', '', 'dr-skel-xline--short']) + '</section>',
        recentListen: '<section class="dr-skel-card dr-skel-recent-listen">' + SK_HEAD + skLines(['', 'dr-skel-xline--short']) + '</section>',
        tagRank: '<section class="dr-skel-card dr-skel-tag-rank">' + SK_HEAD_SIDE + skLines(['', 'dr-skel-xline--short', '', 'dr-skel-xline--mid', '', 'dr-skel-xline--short', '', 'dr-skel-xline--mid', '']) + '</section>',
        about: '<section class="dr-skel-card dr-skel-about">' + SK_HEAD_SIDE + '<div class="dr-skel-xstats"><span class="dr-skel-block" style="height:22px"></span><span class="dr-skel-block" style="height:22px"></span></div>' + skLines(['', 'dr-skel-xline--mid', 'dr-skel-xline--short']) + '<div class="dr-skel-xpillrow"><span style="flex:1 1 0;height:34px"></span><span style="flex:1 1 0;height:34px"></span></div></section>',
        music: '<section class="dr-skel-card dr-skel-music-card">' + SK_HEAD_SIDE + skLines(['dr-skel-xline--short', '', 'dr-skel-xline--mid']) + '<span class="dr-skel-block dr-skel-xbtn"></span></section>',
        article: '<section class="dr-skel-card dr-skel-article-card">' + SK_HEAD_SIDE + skLines(['', 'dr-skel-xline--mid']) + SK_STATS + '<div class="dr-skel-xpillrow"><span style="width:44px"></span><span style="width:54px"></span></div></section>',
        related: '<section class="dr-skel-card dr-skel-related">' + SK_HEAD_SIDE + skLines(['', 'dr-skel-xline--mid', '', 'dr-skel-xline--short']) + '</section>',
        tip: '<section class="dr-skel-card dr-skel-tip">' + SK_HEAD + skLines(['', 'dr-skel-xline--short']) + '<span class="dr-skel-block dr-skel-xbtn"></span></section>',
        random: '<section class="dr-skel-card dr-skel-random">' + SK_HEAD_SIDE + '<div class="dr-skel-xlines"><span class="dr-skel-block dr-skel-xline"></span><span class="dr-skel-block dr-skel-xline dr-skel-xline--mid"></span></div><div class="dr-skel-xfoot"><span class="dr-skel-block dr-skel-xpill"></span><span class="dr-skel-block dr-skel-xlink"></span></div></section>',
        yearbook: '<section class="dr-skel-card dr-skel-yearbook">' + SK_HEAD_SIDE + '<div class="dr-skel-xbars" aria-hidden="true"><span style="height:42%"></span><span style="height:28%"></span><span style="height:26%"></span><span style="height:58%"></span><span style="height:76%"></span><span style="height:86%"></span><span style="height:100%"></span></div>' + SK_STATS + '</section>',
        tags: '<section class="dr-skel-card dr-skel-tags">' + SK_HEAD_SIDE + '<div class="dr-skel-chips"><span class="dr-skel-chip dr-skel-chip--a"></span><span class="dr-skel-chip dr-skel-chip--b"></span><span class="dr-skel-chip dr-skel-chip--c"></span><span class="dr-skel-chip dr-skel-chip--d"></span><span class="dr-skel-chip dr-skel-chip--e"></span><span class="dr-skel-chip dr-skel-chip--f"></span><span class="dr-skel-chip dr-skel-chip--g"></span><span class="dr-skel-chip dr-skel-chip--h"></span><span class="dr-skel-chip dr-skel-chip--i"></span></div></section>',
        links: '<section class="dr-skel-card dr-skel-links">' + SK_HEAD + '<div class="dr-skel-xgrid"><span></span><span></span><span></span><span></span><span></span><span></span></div></section>',
        latest: '<section class="dr-skel-card dr-skel-latest">' + SK_HEAD + '<div class="dr-skel-title-lines"><span class="dr-skel-block dr-skel-tline"></span><span class="dr-skel-block dr-skel-tline dr-skel-tline--mid"></span><span class="dr-skel-block dr-skel-tline dr-skel-tline--short"></span></div><div class="dr-skel-meta"><span class="dr-skel-block dr-skel-tagsline"></span><span class="dr-skel-block dr-skel-date"></span></div><span class="dr-skel-block dr-skel-more"></span></section>',
        pinned: '<section class="dr-skel-card dr-skel-pinned">' + SK_HEAD_SIDE + skLines(['', 'dr-skel-xline--mid']) + '</section>',
        quote: '<section class="dr-skel-card dr-skel-quote">' + SK_HEAD_SIDE + '<div class="dr-skel-lines"><span class="dr-skel-block dr-skel-line dr-skel-line--a"></span><span class="dr-skel-block dr-skel-line dr-skel-line--b"></span><span class="dr-skel-block dr-skel-line dr-skel-line--c"></span><span class="dr-skel-block dr-skel-line dr-skel-line--d"></span></div><div class="dr-skel-note"><span class="dr-skel-block dr-skel-note-line"></span><span class="dr-skel-block dr-skel-note-line dr-skel-note-line--short"></span></div><div class="dr-skel-source"><span class="dr-skel-block dr-skel-keys"></span><span class="dr-skel-block dr-skel-ref"></span></div></section>',
        stats: '<section class="dr-skel-card dr-skel-stats">' + SK_HEAD + '<div class="dr-skel-cols"><span class="dr-skel-col"><span class="dr-skel-block dr-skel-num"></span><span class="dr-skel-block dr-skel-cap"></span></span><span class="dr-skel-col"><span class="dr-skel-block dr-skel-num"></span><span class="dr-skel-block dr-skel-cap"></span></span><span class="dr-skel-col"><span class="dr-skel-block dr-skel-num"></span><span class="dr-skel-block dr-skel-cap"></span></span></div></section>',
    };

    function injectMobileRouteSkeletons() {
        if (!mobileMedia || !mobileMedia.matches || saveData()) return;
        const views = Object.keys(MOBILE_SKELETON_VIEWS);
        for (let i = 0; i < views.length; i += 1) {
            const view = views[i];
            const host = document.getElementById('view-' + view);
            if (!host) continue;
            let done = false;
            for (let c = 0; c < host.children.length; c += 1) {
                const cls = host.children[c].classList;
                if (cls && (cls.contains('m-route-cards') || cls.contains('m-route-skel'))) { done = true; break; }
            }
            if (done) continue;
            const wrap = document.createElement('div');
            wrap.className = 'm-route-skel';
            wrap.setAttribute('data-m-route-skel', view);
            wrap.setAttribute('aria-hidden', 'true');
            wrap.innerHTML = MOBILE_SKELETON_VIEWS[view].map(function (type) { return MOBILE_SKELETON_CARDS[type]; }).join('');
            host.appendChild(wrap);
        }
    }

    let ready = false;       // 卡片已挂载
    let loading = null;      // 样式 + 脚本的加载 Promise
    let idle = 0;            // requestIdleCallback / setTimeout 句柄
    let watch = null;        // 视图切换 / 节点注入监听（挂载后断开）
    let loadDone = document.readyState === 'complete';
    let gateTimer = 0;

    function saveData() { return !!(navigator.connection && navigator.connection.saveData); }

    /* index.html 里写死的首屏骨架（两侧信息卡 / 移动端天气卡）：真实卡片挂载后、
       加载失败、省流量或放弃时都要摘掉，别让扫光一直留在页面上。 */
    function removeSkeletons() {
        const nodes = document.querySelectorAll('.dr-skel-rail, .weather-placeholder, .mobile-welcome-placeholder, .mobile-extra-placeholder, .m-route-skel');
        for (let i = 0; i < nodes.length; i += 1) {
            if (nodes[i].parentNode) nodes[i].parentNode.removeChild(nodes[i]);
        }
    }

    function loadCards() {
        if (loading) return loading;
        loading = new Promise(function (resolve, reject) {
            function loadScript() {
                const old = document.querySelector('script[data-desktop-cards]');
                if (old) {
                    if (window.AnnieDesktopCards) resolve(window.AnnieDesktopCards);
                    else reject(new Error('桌面信息卡不可用'));
                    return;
                }
                const script = document.createElement('script');
                script.async = true;
                if ('fetchPriority' in script) script.fetchPriority = 'low';
                script.setAttribute('data-desktop-cards', '');
                script.src = base + 'js/desktop-cards.js';
                script.onload = function () {
                    if (window.AnnieDesktopCards) resolve(window.AnnieDesktopCards);
                    else reject(new Error('桌面信息卡不可用'));
                };
                script.onerror = function () { reject(new Error('桌面信息卡脚本加载失败')); };
                document.body.appendChild(script);
            }
            if (document.querySelector('link[data-desktop-cards-style]')) { loadScript(); return; }
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            if ('fetchPriority' in link) link.fetchPriority = 'low';
            link.setAttribute('data-desktop-cards-style', '');
            link.href = base + 'css/desktop-cards.css';
            link.onload = loadScript;
            link.onerror = function () { reject(new Error('桌面信息卡样式加载失败')); };
            document.head.appendChild(link);
        }).catch(function (error) {
            /* 失败后允许下次重试；清掉半截资源，避免留下裸 DOM */
            loading = null;
            const script = document.querySelector('script[data-desktop-cards]');
            if (script && !window.AnnieDesktopCards) script.remove();
            const link = document.querySelector('link[data-desktop-cards-style]');
            if (link && !document.querySelector('script[data-desktop-cards]')) link.remove();
            throw error;
        });
        return loading;
    }

    function ensureCards() {
        if (ready || loading || saveData()) return;
        loadCards().then(function (api) {
            if (ready || !api || typeof api.mount !== 'function') return;
            try { api.mount(); } catch (error) {
                loading = null;
                removeSkeletons();
                return;
            }
            ready = true;
            removeSkeletons();
            if (watch) { watch.disconnect(); watch = null; }
        }).catch(function () {
            /* 旁栏信息加载失败就安静不显示，并把首屏骨架收掉，不影响正文 */
            removeSkeletons();
        });
    }

    function scheduleWhenIdle() {
        if (!loadDone || ready || idle || loading || !wantedView() || saveData()) return;
        const run = function () { idle = 0; if (wantedView()) ensureCards(); };
        idle = 'requestIdleCallback' in window
            ? window.requestIdleCallback(run, { timeout: 1800 })
            : window.setTimeout(run, 900);
    }

    const onMobileMediaChange = function () { injectMobileRouteSkeletons(); scheduleWhenIdle(); };
    if (desktopMedia.addEventListener) desktopMedia.addEventListener('change', scheduleWhenIdle);
    else if (desktopMedia.addListener) desktopMedia.addListener(scheduleWhenIdle);
    if (mobileMedia.addEventListener) mobileMedia.addEventListener('change', onMobileMediaChange);
    else if (mobileMedia.addListener) mobileMedia.addListener(onMobileMediaChange);
    if (typeof MutationObserver === 'function') {
        watch = new MutationObserver(function () { injectMobileRouteSkeletons(); scheduleWhenIdle(); });
        /* 子页视图切换、反馈 / 感谢视图按需注入都会落到 #app 子树里：
           监听 class 与新增节点，等想要的视图出现后再排空闲加载 */
        watch.observe(document.getElementById('app') || document.body, {
            attributes: true,
            attributeFilter: ['class'],
            subtree: true,
            childList: true,
        });
    }

    /* 移动端首屏就把非首页各视图的卡片骨架占好位（只注入 DOM，不发请求） */
    injectMobileRouteSkeletons();

    /* 首屏 load 之前不发请求；慢图最多拖到 1.6 秒就放行 */
    if (loadDone) scheduleWhenIdle();
    else {
        const release = function () {
            if (loadDone) return;
            loadDone = true;
            window.clearTimeout(gateTimer);
            scheduleWhenIdle();
        };
        window.addEventListener('load', release, { once: true });
        gateTimer = window.setTimeout(release, 1600);
    }

    /* 省流量模式：整块跳过，静态骨架也别一直扫下去 */
    if (saveData()) removeSkeletons();
})();
