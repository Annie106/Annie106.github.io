/* ==================== 2027 元旦祝福弹窗（全站通用） ====================

   用法：index.html 里在 script.js 之前引一行就行，文章 / 标签 / 歌曲 / 电影页
   从 index.html 的产物继承；不依赖 script.js，也不改页面 DOM 结构，弹窗节点由
   本文件在需要出现时才创建。

   ⚠️ 生效时间按「访客设备的系统本地时间」判断（new Date(2027, 0, 1) 这种本地
   写法，不写死 UTC 偏移），不依赖服务器或构建时间：
       开始：2027-01-01 00:00:00
       结束：2027-01-02 23:39:00（到点整不再出现；开着弹窗时跨过这个时间也会自动收起）
   过了结束时间文件里任何逻辑都不会跑（早起 return），不用回来删代码；真要提前
   下线，把下面 START / END 改成过去时间或删掉 index.html 里那一行引用即可。

   交互：点「收下祝福」/ 右上角 × / 点遮罩 / 按 Esc 都能关；打开期间焦点锁在
   弹窗的两个按钮里（Tab 循环），关掉后把焦点还给打开前的元素。
   滚动锁沿用全站一套：html 加 .ny-popup-open —— 桌面由 page-scroll-guard.js
   拦 wheel / 触摸 / 翻页键（不隐藏滚动条，页面不抖），触屏用 CSS overflow 锁。
   入场 / 退场用 @keyframes（同帧两次样式变更会被合并跳过），reduced-motion 下
   去掉位移缩放，只留淡出。

   冷却：弹窗真正弹出来一次后记下时间（localStorage 的 SHOWN_KEY），10 分钟内
   再打开 / 刷新页面都不弹；期间重复打开不会刷新这个时间（不随打开重置；
   10 分钟一过才会再弹并重新计时）。时间存访客自己的浏览器，换设备 / 清站点
   数据后会重新开始；隐私模式写不进去就当没记录（照常弹）。冷却只拦自动弹出，
   window.AnnieNewYearPopup.open() 手动调用同样受它限制 —— 这里没有后门。

   样式在 css/style.css 的「2027 元旦祝福弹窗」一节（.ny-popup-* 类名不匹配
   任何模块正则，关键 CSS 归类时自动落 base，非首页也能首屏带上）。
   ================================================================= */
(function () {
    'use strict';

    // 同一个文档重复加载时直接退出，别建两个弹窗
    if (window.AnnieNewYearPopup) return;

    /* 本地时间：2027-01-01 00:00:00 起，到 2027-01-02 23:39:00 前 */
    var START = new Date(2027, 0, 1, 0, 0, 0, 0).getTime();
    var END = new Date(2027, 0, 2, 23, 39, 0, 0).getTime();

    /* 淡出时长（ms），必须和 css/style.css 里 .ny-popup 的 --ny-popup-fade 对齐 */
    var FADE_MS = 180;
    /* 页面稳定一点再出来，别和首屏骨架 / 进场动画抢第一帧 */
    var OPEN_DELAY_MS = 420;

    /* 冷却：真正弹出那一下记时间，10 分钟内再打开页面不弹；时间不随再次打开重置 */
    var COOLDOWN_MS = 10 * 60 * 1000;
    var SHOWN_KEY = 'annie-newyear-popup-shown-v1';

    function readShownAt() {
        try {
            var value = Number(window.localStorage.getItem(SHOWN_KEY));
            return (isFinite(value) && value > 0) ? value : 0;
        } catch (error) {
            return 0;
        }
    }

    function writeShownAt(ts) {
        try { window.localStorage.setItem(SHOWN_KEY, String(ts)); } catch (error) {}
    }

    function inCooldown() {
        var last = readShownAt();
        if (!last) return false;
        var elapsed = Date.now() - last;
        /* 系统时间被往回调过（elapsed < 0）就当冷却已过，别一直卡着 */
        return elapsed >= 0 && elapsed < COOLDOWN_MS;
    }

    function inWindow() {
        var now = Date.now();
        return now >= START && now < END;
    }

    // 不在活动时段内：直接结束，连 DOM 都不建
    if (!inWindow()) {
        window.AnnieNewYearPopup = { open: function () {}, close: function () {} };
        return;
    }

    var root = document.documentElement;
    var els = null;
    var closing = false;
    var hideTimer = null;
    var openTimer = null;
    var endTimer = null;
    var lastFocus = null;

    function ensureDialog() {
        if (els) return els;

        var wrap = document.createElement('div');
        wrap.className = 'ny-popup';
        wrap.hidden = true;
        wrap.innerHTML = [
            '<div class="ny-popup-backdrop" data-ny-close></div>',
            /* tabindex="-1" 给鼠标打开时兜焦点用：焦点必须在浮层里，
               否则 Tab 会跑到背后页面上；卡片本身不可操作，CSS 里关掉了它的 outline */
            '<div class="ny-popup-card" role="dialog" aria-modal="true" tabindex="-1"',
            '     aria-labelledby="nyPopupTitle" aria-describedby="nyPopupDesc">',
            '<button class="ny-popup-close" type="button" aria-label="关闭弹窗" data-ny-close>',
            '<i class="ri-close-line" aria-hidden="true"></i>',
            '</button>',
            '<p class="ny-popup-eyebrow">HAPPY NEW YEAR</p>',
            '<p class="ny-popup-year" aria-hidden="true">2027</p>',
            '<h2 class="ny-popup-title" id="nyPopupTitle">元旦快乐</h2>',
            '<p class="ny-popup-desc" id="nyPopupDesc">新年的第一缕晨光已经抵达，愿你在 2027 年：</p>',
            '<ul class="ny-popup-wishes">',
            '<li>所求皆如愿，所行化坦途</li>',
            '<li>三餐四季，温暖有趣</li>',
            '<li>岁岁常欢愉，年年皆胜意</li>',
            '</ul>',
            '<button class="ny-popup-btn" type="button" data-ny-close>收下祝福</button>',
            '</div>'
        ].join('');
        document.body.appendChild(wrap);

        els = {
            wrap: wrap,
            card: wrap.querySelector('.ny-popup-card'),
            closeBtn: wrap.querySelector('.ny-popup-close'),
            okBtn: wrap.querySelector('.ny-popup-btn')
        };

        wrap.addEventListener('click', function (event) {
            if (event.target.closest('[data-ny-close]')) close();
        });

        /* 焦点只在弹窗内两个按钮之间转；Esc 关闭（同 leave-confirm 的处理） */
        wrap.addEventListener('keydown', function (event) {
            if (event.key === 'Escape') {
                event.preventDefault();
                close();
                return;
            }
            if (event.key !== 'Tab') return;
            var list = [els.closeBtn, els.okBtn];
            var index = list.indexOf(document.activeElement);
            event.preventDefault();
            if (index === -1) {
                list[0].focus();
            } else if (event.shiftKey) {
                list[(index - 1 + list.length) % list.length].focus();
            } else {
                list[(index + 1) % list.length].focus();
            }
        });

        return els;
    }

    function open() {
        if (!inWindow() || closing || inCooldown()) return;
        var dialog = ensureDialog();
        if (!dialog.wrap.hidden) return;
        lastFocus = document.activeElement;
        clearTimeout(hideTimer);
        hideTimer = null;
        dialog.wrap.classList.remove('is-closing');
        dialog.wrap.hidden = false;
        /* 真正弹出来了才记时：被冷却拦下的那些打开不碰它，时间不重置 */
        writeShownAt(Date.now());
        root.classList.add('ny-popup-open');
        dialog.card.focus({ preventScroll: true });
        /* 开着弹窗跨过结束时间也要自己收起来，别让祝福停在过期的日子里 */
        clearTimeout(endTimer);
        var remain = END - Date.now();
        if (remain > 0) {
            endTimer = setTimeout(function () {
                if (els && !els.wrap.hidden) close();
            }, remain);
        }
    }

    function close() {
        if (!els || els.wrap.hidden || closing) return;
        closing = true;
        clearTimeout(endTimer);
        endTimer = null;
        els.wrap.classList.add('is-closing');
        clearTimeout(hideTimer);
        hideTimer = setTimeout(function () {
            hideTimer = null;
            closing = false;
            els.wrap.classList.remove('is-closing');
            els.wrap.hidden = true;
            root.classList.remove('ny-popup-open');
            if (lastFocus && typeof lastFocus.focus === 'function' && document.contains(lastFocus)) {
                try { lastFocus.focus({ preventScroll: true }); } catch (error) {}
            }
            lastFocus = null;
        }, FADE_MS);
    }

    /* 后台标签页恢复时补一次判断：定时器在后台可能被浏览器节流，回来时若已过期就收起 */
    document.addEventListener('visibilitychange', function () {
        if (document.visibilityState !== 'visible') return;
        if (!inWindow() && els && !els.wrap.hidden) close();
        else if (inWindow() && !els && !closing && !inCooldown()) openTimer = setTimeout(open, 0);
    });

    window.AnnieNewYearPopup = { open: open, close: close };

    function start() {
        if (!inWindow() || inCooldown()) return;
        openTimer = setTimeout(open, OPEN_DELAY_MS);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start, { once: true });
    } else {
        start();
    }
})();
