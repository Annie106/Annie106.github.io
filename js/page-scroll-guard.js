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
 * 文件末尾还兼一个很小的「首页信息卡」加载门卫：
 * 首屏 load（或最迟 1.6 秒兜底）+ 首页 active-view + 空闲时，宽屏精确指针加载
 * 桌面两侧卡，≤720px 加载手机天气摘要卡；其余窄屏不下载。业务代码全在
 * css/desktop-cards.css 与 js/desktop-cards.js，不往 script.js / index.html 写。
 * 桌面断点 1500×740 与桌面信息卡样式里的媒体查询保持一致。 */
(function () {
    'use strict';

    const LOCK_CLASSES = ['search-open', 'mp-modal-open', 'ctx-viewer-open', 'music-sheet-open'];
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
   不把卡片写进 index.html，也不往已经很长的 script.js 里塞代码：
   这里只做一件事 —— 等首屏 load（慢图最多等 1.6 秒）、首页可见，并且浏览器空闲时，
   才插入 css/desktop-cards.css 和 js/desktop-cards.js（先样式后脚本，
   样式失败就连脚本也不请求，免得出现无样式的裸卡片）。

   · 宽屏精确指针：挂载桌面两侧卡；≤720px：挂载手机天气摘要卡；
   · 721–1499px 的中间窄屏：两个资源一个字节都不下载；
   · 直接打开文章页：首页没激活，先只挂 MutationObserver，等回到首页再排空闲；
   · 省流量模式（Save-Data）：整块跳过；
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
    if (!desktopMedia || !mobileMedia || !home) return;

    function wanted() { return desktopMedia.matches || mobileMedia.matches; }

    let ready = false;       // 卡片已挂载
    let loading = null;      // 样式 + 脚本的加载 Promise
    let idle = 0;            // requestIdleCallback / setTimeout 句柄
    let watch = null;        // 首页 active-view 监听（挂载后断开）
    let loadDone = document.readyState === 'complete';
    let gateTimer = 0;

    function homeActive() { return home.classList.contains('active-view'); }
    function saveData() { return !!(navigator.connection && navigator.connection.saveData); }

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
            try { api.mount(); } catch (error) { loading = null; return; }
            ready = true;
            if (watch) { watch.disconnect(); watch = null; }
        }).catch(function () { /* 旁栏信息加载失败就安静不显示，不影响正文 */ });
    }

    function scheduleWhenIdle() {
        if (!loadDone || ready || idle || loading || !wanted() || !homeActive() || saveData()) return;
        const run = function () { idle = 0; if (wanted() && homeActive()) ensureCards(); };
        idle = 'requestIdleCallback' in window
            ? window.requestIdleCallback(run, { timeout: 1800 })
            : window.setTimeout(run, 900);
    }

    if (desktopMedia.addEventListener) desktopMedia.addEventListener('change', scheduleWhenIdle);
    else if (desktopMedia.addListener) desktopMedia.addListener(scheduleWhenIdle);
    if (mobileMedia.addEventListener) mobileMedia.addEventListener('change', scheduleWhenIdle);
    else if (mobileMedia.addListener) mobileMedia.addListener(scheduleWhenIdle);
    if (typeof MutationObserver === 'function') {
        watch = new MutationObserver(scheduleWhenIdle);
        watch.observe(home, { attributes: true, attributeFilter: ['class'] });
    }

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
})();
