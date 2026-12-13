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
 * 类名和 CSS 那 4 处锁滚动的类一一对应，改了要一起改。 */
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
