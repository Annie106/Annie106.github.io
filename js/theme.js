(function () {
    const STORAGE_KEY = 'annie-theme';
    const root = document.documentElement;
    const btn = document.getElementById('themeToggle');
    const icon = btn ? btn.querySelector('i') : null;

    function getTheme() {
        try {
            const stored = localStorage.getItem(STORAGE_KEY);
            if (stored === 'light' || stored === 'dark') return stored;
        } catch (e) {}
        return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }

    function applyTheme(theme) {
        root.setAttribute('data-theme', theme);
        /* 手机浏览器地址栏 / 状态栏的颜色跟着实际主题走。
           只用 <meta media="(prefers-color-scheme: dark)"> 是不够的：
           用户手动切过深色之后，系统偏好那套不会跟着变，地址栏会一直是白的。 */
        const themeColorMeta = document.getElementById('themeColorMeta');
        if (themeColorMeta) {
            themeColorMeta.setAttribute('content', theme === 'dark' ? '#0f1115' : '#ffffff');
        }
        if (icon) {
            // 深色模式显示“太阳”图标（点击切回浅色），浅色模式显示“月亮”图标
            icon.className = theme === 'dark' ? 'ri-sun-line' : 'ri-moon-line';
        }
        if (btn) {
            btn.setAttribute('aria-label', theme === 'dark' ? '切换到浅色模式' : '切换到深色模式');
        }
        const embeddedPageFrame = document.getElementById('embeddedPageFrame');
        if (embeddedPageFrame && embeddedPageFrame.contentWindow) {
            embeddedPageFrame.contentWindow.postMessage({ type: 'annie-theme', theme: theme }, '*');
        }
        /* 评论区的 giscus 主题不在这里算：主题 CSS 必须先转成 data: URL 才能进
           那个跨域 iframe（算法在 js/script.js 的 syncGiscusTheme 里），这边只
           通知一声 —— 两处各算一遍的话，改一处就漏一处。 */
        document.dispatchEvent(new CustomEvent('annie:themechange', {
            detail: { theme: theme },
        }));
    }

    function prefersReducedMotion() {
        return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }

    /* ==================== 主题切换：圆形揭示（无 clip-path） ====================
       保持原来的「新主题从点击点以圆形展开、盖住旧画面」效果，但不再动
       clip-path（每帧重光栅整屏快照，一加长时间就掉帧），改成纯 transform：
         1. 换色前给 html 挂 view-transition-name: annie-theme-out，回调里
            改成 annie-theme-in 再 applyTheme —— 旧 / 新快照拆成两张互不相干
            的层：old(out) 原位垫底不动，new(in) 单独一组（CSS 在 style.css）；
         2. new 那组裁成 2R×2R 的圆（圆角 50% + overflow hidden），里面把
            image-pair 用负偏移摆回视口原点、1:1 放整屏新快照；
         3. group 做 scale(s) 从约 6px 小圆长到盖满视口，同时 image-pair 做
            scale(1/s)，两者相乘恒为 1 —— 圆外框长大、圆里内容大小位置不动。
       全程只有 transform，交给合成器，不触发整屏重绘；时长可以放长到 600ms。
       两个动画共用同一组按 s 几何递增的采样关键帧（group 正比、pair 反比，
       插值误差极小）。曲线用标准缓动（0.4,0,0.2,1）而不是原来的急停曲线：
       原曲线 25% 时间就扩到 76% 半径，加长时长也几乎看不出；标准曲线中段
       持续外扩，600ms 全程都有可见的扩张感。
       连点时旧过渡的 finished 会先回来，令牌保证不会误清新一次还在用的状态。
       减弱动效 / 不支持 View Transitions → 直接切，不拦着。 */

    const REVEAL_MS = 600;
    const REVEAL_EASE = [0.4, 0, 0.2, 1];
    const REVEAL_RATIO = 1.06;   // 相邻关键帧 s 最多增长 6%：保证正反比插值后内容缩放误差 < 0.1%
    const VARS = ['--theme-cx', '--theme-cy', '--theme-r', '--theme-vw', '--theme-vh'];
    let themeToken = 0;
    let revealAnims = [];

    function stopRevealAnims() {
        for (let i = 0; i < revealAnims.length; i++) {
            try { revealAnims[i].cancel(); } catch (e) {}
        }
        revealAnims = [];
    }

    function bezierAxis(t, p1, p2) {
        const mt = 1 - t;
        return 3 * mt * mt * t * p1 + 3 * mt * t * t * p2 + t * t * t;
    }

    /* 给定缓动曲线输出进度 e（0..1），反求归一化时间 x。
       曲线 y(t) 单调递增；先二分参数 t 使 y(t)=e，再取同一 t 的 x(t)。 */
    function timeForProgress(e) {
        let lo = 0, hi = 1, t = e;
        for (let i = 0; i < 24; i++) {
            t = (lo + hi) / 2;
            if (bezierAxis(t, REVEAL_EASE[1], REVEAL_EASE[3]) < e) lo = t;
            else hi = t;
        }
        return bezierAxis(t, REVEAL_EASE[0], REVEAL_EASE[2]);
    }

    function buildRevealFrames(radius) {
        /* 起手圆半径约 6px（超大视口也封顶反比缩放到 ~1/167，避免极端缩放） */
        const sMin = Math.max(0.006, 6 / radius);
        const count = Math.ceil(Math.log(1 / sMin) / Math.log(REVEAL_RATIO));
        const group = [];
        const pair = [];
        let lastOffset = 0;
        for (let i = 0; i <= count; i++) {
            const s = i === count ? 1 : sMin * Math.pow(1 / sMin, i / count);
            const e = (s - sMin) / (1 - sMin);
            let offset = i === 0 ? 0 : (i === count ? 1 : timeForProgress(e));
            if (offset <= lastOffset) offset = Math.min(1, lastOffset + 0.00001);
            lastOffset = offset;
            group.push({ offset: offset, transform: 'scale(' + s + ')' });
            pair.push({ offset: offset, transform: 'scale(' + (1 / s) + ')' });
        }
        return { group: group, pair: pair };
    }

    function clearThemeClasses(token) {
        if (token !== themeToken) return;
        stopRevealAnims();
        root.classList.remove('theme-switching');
        root.classList.remove('theme-reveal');
        root.style.removeProperty('view-transition-name');
        for (let i = 0; i < VARS.length; i++) root.style.removeProperty(VARS[i]);
    }

    function circleCenter(origin) {
        if (origin && typeof origin.x === 'number' && typeof origin.y === 'number'
            && isFinite(origin.x) && isFinite(origin.y)) {
            return { x: origin.x, y: origin.y };
        }
        /* 主题按钮可能不在当前视图里（文章页只显示文章详情，按钮藏在
           display:none 的首页里）：rect 全是 0 时别从左上角 (0,0) 长，
           退回视口中心；内嵌页会把换算后的点击坐标传进 origin */
        const rect = btn && btn.getBoundingClientRect ? btn.getBoundingClientRect() : null;
        if (rect && rect.width > 0 && rect.height > 0) {
            return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        }
        return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    }

    function switchTheme(next, origin) {
        // localStorage 永远同步写，不等动画——动画被跳过或中途关页也不丢选择
        try {
            localStorage.setItem(STORAGE_KEY, next);
        } catch (e) {}

        if (typeof document.startViewTransition !== 'function' || prefersReducedMotion()) {
            applyTheme(next);
            return;
        }

        /* 快照尺寸等于 innerWidth / innerHeight（含常驻滚动条那一列），
           不是 clientWidth：用 clientWidth 会把新快照压窄一个滚动条宽度
           （内容被横向缩放 ~0.8%），过渡结束交还真页面时就「抖一下」。
           （css 里 html 有 overflow-y:scroll，滚动条一直占位，宽约 10px） */
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const center = circleCenter(origin);
        const radius = Math.hypot(
            Math.max(center.x, vw - center.x),
            Math.max(center.y, vh - center.y)
        ) + 2;
        const frames = buildRevealFrames(radius);

        let applied = false;
        const token = ++themeToken;
        stopRevealAnims();
        try {
            root.classList.add('theme-switching');
            root.classList.add('theme-reveal');
            root.style.setProperty('--theme-cx', center.x + 'px');
            root.style.setProperty('--theme-cy', center.y + 'px');
            root.style.setProperty('--theme-r', radius + 'px');
            root.style.setProperty('--theme-vw', vw + 'px');
            root.style.setProperty('--theme-vh', vh + 'px');
            /* 旧 / 新快照靠改名拆成两层：old(out) 静态垫底、new(in) 做圆形揭示 */
            root.style.setProperty('view-transition-name', 'annie-theme-out');
            const transition = document.startViewTransition(function () {
                applied = true;
                root.style.setProperty('view-transition-name', 'annie-theme-in');
                applyTheme(next);
            });
            transition.ready.then(function () {
                if (token !== themeToken || prefersReducedMotion()) return;
                revealAnims.push(
                    root.animate(frames.group, {
                        duration: REVEAL_MS,
                        easing: 'linear',
                        fill: 'both',
                        pseudoElement: '::view-transition-group(annie-theme-in)'
                    }),
                    root.animate(frames.pair, {
                        duration: REVEAL_MS,
                        easing: 'linear',
                        fill: 'both',
                        pseudoElement: '::view-transition-image-pair(annie-theme-in)'
                    })
                );
            }).catch(function () {});
            transition.finished.catch(function () {}).then(function () {
                clearThemeClasses(token);
            });
        } catch (error) {
            clearThemeClasses(token);
            if (!applied) applyTheme(next);
        }
    }

    function init() {
        applyTheme(getTheme());

        const embeddedPageFrame = document.getElementById('embeddedPageFrame');

        if (btn) {
            btn.addEventListener('click', function () {
                switchTheme(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
            });
        }

        /* 给别的入口（右键菜单等）用：语义和点一下主题按钮一样，
           可以带一个视口坐标当圆形揭示的圆心。右键菜单里按钮不在手边，
           从菜单项的位置开始长，视线才不用去找页面另一头的按钮。 */
        window.AnnieTheme = {
            toggle: function (origin) {
                switchTheme(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark', origin);
            }
        };

        // 用户未手动选择主题时，跟随系统主题变化
        if (window.matchMedia) {
            window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function (e) {
                try {
                    if (!localStorage.getItem(STORAGE_KEY)) applyTheme(e.matches ? 'dark' : 'light');
                } catch (err) {}
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
