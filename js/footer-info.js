/* ==================== 页脚速览浮层 ====================
 *
 * 页脚「Annie」「RH 工作室」两个入口原来点了整页跳去关于页
 * （index.html?view=about）。现在普通点击改为在当前页展开页脚上方的
 * 速览卡片，直接展示对应内容；Ctrl / Cmd / Shift / Alt / 中键不拦，
 * 仍交给浏览器开新标签。
 *
 * 标记和文案都在 index.html 的 .footer-info-pop 里（两个入口共用一块面板，
 * 按 data-footer-panel 切换显示），这里只管交互：
 *   · 点入口开 / 关，点另一个入口直接换内容（换内容会播「切换」动画）；
 *   · 关闭按钮 / Esc / 点面板与入口以外的地方 / 页面滚动 / 前进后退 → 收起；
 *     收起先播淡出动画，播完再 hidden，期间保留当前内容；
 *   · 打开时焦点落到面板（读屏从标题念起），收起后焦点回到刚才那个入口；
 *   · 非模态：不锁滚动、不困焦点，Tab 可以照常离开。
 *
 * 三套进出场动画（入场 / 切换 / 收起）的 keyframes 和类名在 css/style.css
 * 的页脚那一段，改时长要两边一起看。prefers-reduced-motion 下直接切，不等动画。
 *
 * 文章页从 index.html 的产物继承同一份标记和这一行脚本。
 */
(function () {
    'use strict';

    const footer = document.querySelector('.site-footer');
    const pop = document.getElementById('footerInfoPop');
    if (!footer || !pop) return;

    const triggers = Array.prototype.slice.call(footer.querySelectorAll('[data-footer-info]'));
    const panels = Array.prototype.slice.call(pop.querySelectorAll('[data-footer-panel]'));
    const closeBtn = document.getElementById('footerInfoClose');
    if (!triggers.length || !panels.length) return;

    /* 收起动画时长，对应 css 里的 --dur-1（0.16s），多留一点余量等末帧画完 */
    const LEAVE_MS = 170;
    const reduceMotion = window.matchMedia
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : { matches: false };

    /* 当前展开的入口（= data-footer-info 的值）；null 表示关着或正在收起 */
    let openKey = null;
    /* 收起以后焦点回哪儿：最后点的那个入口 */
    let lastTrigger = null;
    /* 收起动画的收尾定时器 */
    let closeTimer = 0;

    function moveFocus(el) {
        try {
            el.focus({ preventScroll: true });
        } catch (error) {
            el.focus();
        }
    }

    /* 按 openKey 切换两块内容，并把对话框的标题关联到当前那块 */
    function syncContent() {
        panels.forEach(function (panel) {
            const on = panel.getAttribute('data-footer-panel') === openKey;
            panel.hidden = !on;
            if (on) {
                const title = panel.querySelector('.footer-info-title');
                if (title && title.id) pop.setAttribute('aria-labelledby', title.id);
            }
        });
    }

    function syncTriggers() {
        triggers.forEach(function (trigger) {
            const on = trigger.getAttribute('data-footer-info') === openKey;
            trigger.setAttribute('aria-expanded', on ? 'true' : 'false');
        });
    }

    /* 换类重播动画：先摘掉所有动画类、强制回流，再加新的那个。
       不依赖 animationend，省得动画被禁用 / 被打断时卡在半路。 */
    function replayAnimation(cls) {
        pop.classList.remove('is-entering', 'is-switching', 'is-leaving');
        void pop.offsetWidth;
        pop.classList.add(cls);
    }

    function clearCloseTimer() {
        if (!closeTimer) return;
        window.clearTimeout(closeTimer);
        closeTimer = 0;
    }

    function openPop(key, trigger) {
        const wasOpen = openKey !== null;
        lastTrigger = trigger;
        openKey = key;
        clearCloseTimer();
        syncContent();
        syncTriggers();

        if (wasOpen) {
            /* 已经开着、换另一个入口：只播「切换」动画，卡片不用重新入场 */
            if (!reduceMotion.matches) replayAnimation('is-switching');
        } else {
            pop.hidden = false;
            if (!reduceMotion.matches) replayAnimation('is-entering');
        }

        /* 焦点交给面板本身（tabindex="-1"）：读屏从标题念起，
           接下来 Tab 是关闭按钮 → 内容里的链接 */
        moveFocus(pop);
    }

    /* 收起动画收尾：真正藏起来并清掉动画类。
       收起途中若又打开了（openKey 非 null）就什么都不做，交给 openPop。 */
    function finishClose() {
        closeTimer = 0;
        if (openKey !== null) return;
        pop.classList.remove('is-entering', 'is-switching', 'is-leaving');
        pop.hidden = true;
        panels.forEach(function (panel) { panel.hidden = true; });
    }

    function closePop(restoreFocus) {
        if (openKey === null) return;
        openKey = null;
        clearCloseTimer();
        /* 状态先改：入口立刻收起下划线、读屏也能马上听到 collapsed，
           面板内容留着，等淡出动画播完再藏 */
        syncTriggers();
        if (restoreFocus && lastTrigger) moveFocus(lastTrigger);

        if (reduceMotion.matches) {
            finishClose();
            return;
        }
        pop.classList.remove('is-entering', 'is-switching');
        void pop.offsetWidth;
        pop.classList.add('is-leaving');
        closeTimer = window.setTimeout(finishClose, LEAVE_MS);
    }

    triggers.forEach(function (trigger) {
        trigger.addEventListener('click', function (event) {
            /* 修饰键 / 中键 / 非左键：不拦，保留浏览器默认（新标签打开关于页） */
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
            event.preventDefault();
            const key = trigger.getAttribute('data-footer-info');
            if (openKey === key) {
                closePop(true);
            } else {
                openPop(key, trigger);
            }
        });
    });

    if (closeBtn) {
        closeBtn.addEventListener('click', function () {
            closePop(true);
        });
    }

    /* 「在关于页查看全部」：href 保留真地址（新标签 / 禁用 JS 照旧可用），
       普通左键点击改成站内 SPA 切到 about，并先收起浮层。
       别让浏览器整页跳转 —— 整页重载会重建首页，返回时卡片和侧栏
       都要重新加载一遍。 */
    const moreLink = pop.querySelector('.footer-info-more a[href]');
    if (moreLink) {
        moreLink.addEventListener('click', function (event) {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
            let view = '';
            try {
                view = new URL(moreLink.href, window.location.href).searchParams.get('view') || '';
            } catch (error) {
                return;
            }
            if (!view) return;
            event.preventDefault();
            closePop(true);
            document.dispatchEvent(new CustomEvent('annie:open-view', { detail: { view: view } }));
        });
    }

    /* 点面板和入口以外的地方：直接收起，不抢焦点（点哪儿就继续操作哪儿）。
       用捕获阶段：页面里不少卡片 / 按钮的点击处理会 stopPropagation，
       冒泡阶段挂在 document 上会被漏掉，点了空白处面板还赖着不走。
       入口自己的切换在目标阶段处理，这里看到目标在入口里就跳过。 */
    document.addEventListener('click', function (event) {
        if (openKey === null) return;
        const target = event.target;
        if (!(target instanceof Node)) return;
        if (pop.contains(target)) return;
        for (let i = 0; i < triggers.length; i += 1) {
            if (triggers[i].contains(target)) return;
        }
        closePop(false);
    }, true);

    document.addEventListener('keydown', function (event) {
        if (openKey === null) return;
        if (event.key !== 'Escape' && event.key !== 'Esc') return;
        event.preventDefault();
        closePop(true);
    });

    /* 页面滚动（滚轮 / 拖动滚动条 / 触屏滑背景 / 键盘翻页）就收起。
       面板内部滚动区（.footer-info-scroll）的 scroll 事件不冒泡到 window，
       在面板里翻长内容不会被误关。 */
    window.addEventListener('scroll', function () {
        if (openKey === null) return;
        closePop(true);
    }, { passive: true });

    /* 浏览器前进后退可能把视图换走（页脚会被隐藏），状态一并收掉 */
    window.addEventListener('popstate', function () {
        closePop(false);
    });

    /* 压缩后仍要留下的标记：被改名 / 被压没时 tools/minify.js 的断言会拦住 */
    pop.setAttribute('data-footer-info-ready', 'on');
})();
