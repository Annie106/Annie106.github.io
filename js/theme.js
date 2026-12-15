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

    let themeVtToken = 0;

    function prefersReducedMotion() {
        return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }

    /* 切主题：
       · 支持 View Transitions 且没要求减弱动效 → 新主题从切换按钮中心
         （传了 origin 就用它，比如右键菜单里点的那一项的位置）
         以圆形展开到盖住最远一角（::view-transition-new(root) 的 clip-path 动画，
         伪元素规则见 css/style.css 末尾）；
       · 不支持 / 减弱动效 / 中途抛错 → 直接切，不拦着。
       localStorage 永远同步写，不等动画——动画被跳过或中途关页也不丢选择。 */
    function switchTheme(next, origin) {
        try {
            localStorage.setItem(STORAGE_KEY, next);
        } catch (e) {}

        if (!document.startViewTransition || prefersReducedMotion()) {
            applyTheme(next);
            return;
        }
        let applied = false;
        let token = 0;
        try {
            // 伪元素规则在 css/style.css 末尾，靠 html.theme-vt 限定
            //（不限定的话会连带把播放页唱片 morph 的根交叉淡化也关掉）。
            // 连点两次时第一次的 finished 会先回来，令牌保证不会把第二次
            // 还在用的 theme-vt 提前摘掉。
            token = ++themeVtToken;
            root.classList.add('theme-vt');
            var transition = document.startViewTransition(function () {
                applied = true;
                applyTheme(next);
            });
            transition.finished.catch(function () {}).then(function () {
                if (token === themeVtToken) root.classList.remove('theme-vt');
            });
            transition.ready.then(function () {
                if (prefersReducedMotion()) return;
                var hasOrigin = origin && typeof origin.x === 'number' && typeof origin.y === 'number';
                var rect = btn && btn.getBoundingClientRect ? btn.getBoundingClientRect() : null;
                /* 主题按钮可能不在当前视图里（文章页只显示文章详情，按钮藏在
                   display:none 的首页里）：rect 全是 0 时别从左上角 (0,0) 长，
                   退回视口中心；内嵌页会把换算后的点击坐标传进 origin */
                var hasBtn = rect && rect.width > 0 && rect.height > 0;
                var x = hasOrigin ? origin.x : (hasBtn ? rect.left + rect.width / 2 : window.innerWidth / 2);
                var y = hasOrigin ? origin.y : (hasBtn ? rect.top + rect.height / 2 : window.innerHeight / 2);
                var radius = Math.hypot(
                    Math.max(x, window.innerWidth - x),
                    Math.max(y, window.innerHeight - y)
                );
                root.animate(
                    {
                        clipPath: [
                            'circle(0px at ' + x + 'px ' + y + 'px)',
                            'circle(' + radius + 'px at ' + x + 'px ' + y + 'px)'
                        ]
                    },
                    {
                        duration: 420,
                        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                        pseudoElement: '::view-transition-new(root)'
                    }
                );
            }).catch(function () {});
            transition.finished.catch(function () {});
        } catch (error) {
            if (token === themeVtToken) root.classList.remove('theme-vt');
            // startViewTransition 同步抛错（比如被浏览器策略禁用）时别让主题落后
            if (!applied) applyTheme(next);
        }
    }

    function init() {
        applyTheme(getTheme());

        const embeddedPageFrame = document.getElementById('embeddedPageFrame');

        if (btn) {
            btn.addEventListener('click', function () {
                const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
                switchTheme(next);
            });
        }

        /* 给别的入口（右键菜单等）用：语义和点一下主题按钮一样，
           可以带一个视口坐标当圆形揭示的圆心。右键菜单里按钮不在手边，
           从菜单项的位置开始长，视线才不用去找页面另一头的按钮。 */
        window.AnnieTheme = {
            toggle: function (origin) {
                const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
                switchTheme(next, origin);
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
