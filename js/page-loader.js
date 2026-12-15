/* ==================== 全站页面加载条 ====================
 *
 * 切页时的顶部细进度条：SPA 懒加载视图（反馈 / 感谢）、整页跳转到独立
 * 页面（guide / submission / 标签页…）、以及首屏解析阶段都用这一条。
 * 样式在 css/style.css 的「页面加载条」一节。
 *
 * 行为：
 *   · 进度条元素懒创建（.page-loader，2px 贴顶）；
 *   · start() 后延迟 120ms 才显形 —— 快加载不闪一下；真正出现后至少亮
 *     280ms 再淡出，避免「刚出来就没了」；
 *   · 多任务计数：调用方成对调 start()/done()，嵌套不打架；
 *     track(promise) 是「开始 + 成功失败都收」的语法糖；
 *   · 整页跳转：监听挂在 window 冒泡末尾（document 上的事件委托都跑完了），
 *     已被 preventDefault 的站内 SPA 切换不会误触发；点真链接（非新标签、
 *     非下载、非同页 hash）才亮，并一直留到新文档接管（新页面自己那段
 *     「首屏」再收到 DOMContentLoaded）。导航被浏览器取消时 12 秒自动收；
 *   · 在 iframe 里整块跳过（文章内嵌页有自己那套加载动画），但
 *     window.AnniePageLoader 仍挂空壳，调用方不用判断；
 *   · bfcache 恢复（pageshow persisted）会清掉残留状态，进度条不会卡住。
 *
 * 引入方式：index.html 引一行（文章页由 build-posts 继承）；独立页不写源码，
 * 由 tools/build-site.js 的 injectPageLoader() 构建时注入；标签页模板在
 * tools/build-posts.js 里自带了这一行。
 */
(function () {
    'use strict';

    var embedded = false;
    try {
        embedded = window.parent !== window;
    } catch (error) {
        embedded = true;
    }

    if (embedded) {
        window.AnniePageLoader = {
            start: function () {},
            done: function () {},
            navigate: function () {},
            track: function (promise) { return promise; }
        };
        return;
    }

    var bar = null;
    var active = 0;       // 还在进行中的任务数
    var visible = false;  // 进度条已经真正出现过
    var showTimer = 0;
    var hideTimer = 0;
    var navTimer = 0;
    var shownAt = 0;
    var SHOW_DELAY = 120;   // 毫秒：快加载不闪
    var MIN_VISIBLE = 280;  // 毫秒：出现后最少停留
    var NAV_GUARD = 12000;  // 毫秒：整页跳转没发生（被拦 / 变下载）时的兜底

    function ensureBar() {
        if (bar) return bar;
        bar = document.createElement('div');
        bar.className = 'page-loader';
        bar.id = 'pageLoader';
        bar.setAttribute('aria-hidden', 'true');
        var inner = document.createElement('span');
        inner.className = 'page-loader-bar';
        bar.appendChild(inner);
        document.body.appendChild(bar);
        return bar;
    }

    function showNow() {
        showTimer = 0;
        if (active <= 0) return;
        var el = ensureBar();
        visible = true;
        shownAt = Date.now();
        el.classList.remove('is-active');
        /* 先落一帧隐藏态再加类，淡入和滑条动画才会真正启动 */
        void el.offsetWidth;
        el.classList.add('is-active');
    }

    function hideNow() {
        hideTimer = 0;
        if (active > 0) return;
        visible = false;
        if (bar) bar.classList.remove('is-active');
    }

    function start() {
        active += 1;
        if (hideTimer) {
            window.clearTimeout(hideTimer);
            hideTimer = 0;
        }
        if (visible || showTimer) return;
        showTimer = window.setTimeout(showNow, SHOW_DELAY);
    }

    function done() {
        if (active > 0) active -= 1;
        if (active > 0) return;
        if (showTimer) {
            window.clearTimeout(showTimer);
            showTimer = 0;
        }
        if (!visible) return;
        var remain = MIN_VISIBLE - (Date.now() - shownAt);
        if (remain > 0) {
            if (!hideTimer) hideTimer = window.setTimeout(hideNow, remain);
        } else {
            hideNow();
        }
    }

    /* 整页跳转：和点击处理同一套「开始 + 12 秒兜底」。script.js 里
       externalPage 那种先 preventDefault 再自己改 location 的入口也调它 */
    function navigate() {
        start();
        if (navTimer) window.clearTimeout(navTimer);
        navTimer = window.setTimeout(function () {
            navTimer = 0;
            done();
        }, NAV_GUARD);
    }

    function track(promise) {
        start();
        return promise.then(function (value) {
            done();
            return value;
        }, function (error) {
            done();
            throw error;
        });
    }

    window.AnniePageLoader = { start: start, done: done, navigate: navigate, track: track };

    /* ---------- 首屏：解析期显示，DOMContentLoaded 收掉 ----------
       只等 DOM 就绪，不等图片 / 外链字体 —— 那些有各自的占位与加载态，
       挂在 window.load 上会被一张慢图拖住几秒。 */
    if (document.readyState === 'loading') {
        start();
        document.addEventListener('DOMContentLoaded', function () {
            done();
        }, { once: true });
    }

    /* bfcache 恢复：离开页时可能还挂着一条「正在跳转」的进度条，
       回来得清干净，不能永远转下去 */
    window.addEventListener('pageshow', function (event) {
        if (!event.persisted) return;
        active = 0;
        if (showTimer) { window.clearTimeout(showTimer); showTimer = 0; }
        if (hideTimer) { window.clearTimeout(hideTimer); hideTimer = 0; }
        if (navTimer) { window.clearTimeout(navTimer); navTimer = 0; }
        visible = false;
        if (bar) bar.classList.remove('is-active');
    });

    /* ---------- 整页跳转：点了真链接就亮 ----------
       挂在 window 冒泡阶段：document 上的事件委托（script.js / leave-confirm /
       context-menu）都执行过了，被 preventDefault 的站内切换不会误触发。 */
    window.addEventListener('click', function (event) {
        if (event.defaultPrevented) return;
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        var target = event.target;
        var link = target && target.closest ? target.closest('a[href]') : null;
        if (!link) return;
        if (link.hasAttribute('download')) return;
        var targetAttr = (link.getAttribute('target') || '').trim().toLowerCase();
        if (targetAttr && targetAttr !== '_self') return;
        var raw = link.getAttribute('href');
        if (!raw || /^(javascript:|mailto:|tel:|blob:|data:)/i.test(raw.trim())) return;
        var url;
        try {
            url = new URL(link.href, window.location.href);
        } catch (error) {
            return;
        }
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
        /* 同页只改 hash 不算换页 */
        if (url.origin === window.location.origin
            && url.pathname === window.location.pathname
            && url.search === window.location.search) {
            return;
        }
        navigate();
    });
})();
