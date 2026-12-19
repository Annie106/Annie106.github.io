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

    /* 移动端天气摘要卡：挂载前先放一个占位骨架，等真实卡片 mount 时再替换。
       桌面侧栏是固定定位、不占文档流，不需要占位；这里只服务 ≤720px 的首页。
       占位样式内联注入（首屏同步、零额外请求），不写进 index.html 也不进
       desktop-cards.css（那两份资源要等 load 后才下载，占位就失去意义了）。 */
    let weatherPlaceholder = null;
    function ensureWeatherPlaceholder() {
        if (weatherPlaceholder || ready || !mobileMedia.matches || !homeActive() || saveData()) return;
        const host = home.querySelector('.section-header');
        if (!host) return;
        const ph = document.createElement('div');
        ph.className = 'weather-placeholder';
        ph.setAttribute('aria-hidden', 'true');
        ph.innerHTML = ''
            + '<span class="wp-icon"></span>'
            + '<span class="wp-readings"><span class="wp-line wp-line--big"></span><span class="wp-line wp-line--small"></span></span>'
            + '<span class="wp-arrow"></span>';
        home.insertBefore(ph, host);
        weatherPlaceholder = ph;
    }
    function releaseWeatherPlaceholder() {
        /* 同步移除：真实卡片自带 dr-card-in 淡入动画，视觉过渡由它承接。
           不做 opacity 淡出——占位淡出期间仍占文档流、和已插入的真实卡片
           高度叠加，正文会被顶下去再弹回来，反而更跳。 */
        if (!weatherPlaceholder) return;
        const el = weatherPlaceholder;
        weatherPlaceholder = null;
        if (el.parentNode) el.parentNode.removeChild(el);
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
            try { api.mount(); } catch (error) { loading = null; return; }
            ready = true;
            releaseWeatherPlaceholder();
            if (watch) { watch.disconnect(); watch = null; }
        }).catch(function () { /* 旁栏信息加载失败就安静不显示，不影响正文 */ releaseWeatherPlaceholder(); });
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

    /* 占位骨架的样式：内联注入，首屏同步生效。色值跟站内 home-skeleton 扫光
       同一套（浅底淡灰 + 白光，深底低亮度白），只做移动端（≤720px）一档。
       高度贴近真实天气摘要卡（72px 内容 + 上下内边距 + 底边距），
       替换时正文几乎不跳。 */
    const phStyle = document.createElement('style');
    phStyle.setAttribute('data-weather-placeholder-style', '');
    phStyle.textContent = ''
        + '.weather-placeholder{display:none;position:relative;overflow:hidden;'
        + 'align-items:center;gap:12px;min-height:72px;margin:0 0 16px;'
        + 'padding:9px 12px;border:1px solid rgba(17,17,17,.07);'
        + 'border-radius:16px;background:var(--color-bg);'
        + 'box-shadow:0 1px 2px rgba(15,23,42,.03),0 10px 24px -16px rgba(15,23,42,.10);'
        + 'animation:wpIn .34s cubic-bezier(.22,1,.36,1) backwards}'
        + '[data-theme="dark"] .weather-placeholder{border-color:rgba(255,255,255,.08);'
        + 'box-shadow:0 1px 2px rgba(0,0,0,.35),0 12px 28px -18px rgba(0,0,0,.55)}'
        + '@media (max-width:720px){.weather-placeholder{display:flex}}'
        + '.weather-placeholder .wp-icon{flex:none;width:38px;height:38px;border-radius:50%;'
        + 'background:rgba(17,17,17,.09)}'
        + '[data-theme="dark"] .weather-placeholder .wp-icon{background:rgba(255,255,255,.075)}'
        + '.weather-placeholder .wp-readings{display:flex;flex-direction:column;gap:8px;flex:1 1 auto}'
        + '.weather-placeholder .wp-line{display:block;border-radius:5px;background:rgba(17,17,17,.09)}'
        + '[data-theme="dark"] .weather-placeholder .wp-line{background:rgba(255,255,255,.075)}'
        + '.weather-placeholder .wp-line--big{width:64px;height:24px}'
        + '.weather-placeholder .wp-line--small{width:46px;height:11px}'
        + '.weather-placeholder .wp-arrow{flex:none;width:28px;height:28px;border-radius:50%;'
        + 'background:rgba(17,17,17,.07)}'
        + '[data-theme="dark"] .weather-placeholder .wp-arrow{background:rgba(255,255,255,.05)}'
        + '.weather-placeholder::after{content:"";position:absolute;top:0;bottom:0;left:0;width:100%;'
        + 'background:linear-gradient(100deg,transparent 36%,rgba(255,255,255,.95) 50%,transparent 64%);'
        + 'transform:translate3d(-100%,0,0);animation:wpSweep 2.1s cubic-bezier(.45,.05,.55,.95) infinite;'
        + 'pointer-events:none;will-change:transform}'
        + '[data-theme="dark"] .weather-placeholder::after{'
        + 'background:linear-gradient(100deg,transparent 36%,rgba(255,255,255,.09) 50%,transparent 64%)}'
        + '@keyframes wpSweep{0%{transform:translate3d(-100%,0,0)}60%,100%{transform:translate3d(100%,0,0)}}'
        + '@keyframes wpIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}'
        + '@media (prefers-reduced-motion:reduce){.weather-placeholder::after{animation:none}.weather-placeholder{animation:none}}';
    document.head.appendChild(phStyle);

    /* 脚本执行到这里 DOM 已就绪：移动端首页先占位，真实卡片挂载后再淡出替换 */
    if (mobileMedia.matches && homeActive()) ensureWeatherPlaceholder();
})();
