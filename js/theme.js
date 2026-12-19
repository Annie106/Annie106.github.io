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
         3. group 做 scale(s) 从 0.004 长到 1，同时 image-pair 做 scale(1/s)，
           两者相乘恒为 1 —— 圆外框长大、圆里内容大小位置不动。
       ⚠️ 动画用 style.css 里的 @keyframes（时长 / 0.004 起始 / 1.03 采样密度都
       写死在那边），JS 只写几何变量和换名。实测（Chrome 158 / 180Hz / 2560×1440）：
       View Transition 伪元素上的动画（不管 UA 默认淡入淡出、CSS @keyframes 还是
       WAAPI pseudoElement）每帧都要主线程跑一小段 style / PrePaint，不是纯合成器
       线程；所以别在 JS 里按帧驱动它，也别用 WAAPI 现场造关键帧（每点一次白算
       一遍）。静态关键帧按 s 每步 1.03 倍采样，group 正比、pair 反比，插值误差
       ≤ 0.022%（内容呼吸 ≤ 0.2px），曲线 cubic-bezier(0.4,0,0.2,1)，600ms。
       改样式 / 采样 / 时长要同步 style.css 的规则和两个 @keyframes。
       点击到动画开始前不要做会触发整页 recalc 的事（见 switchTheme 内注释），
       结束时也别在交还帧上摘类 —— 这两段是 180Hz 下仅有的掉帧点。
       连点时旧过渡的 finished 会先回来，令牌保证不会误清新一次还在用的状态。
       减弱动效 / 不支持 View Transitions → 直接切，不拦着。 */

    const VARS = ['--theme-cx', '--theme-cy', '--theme-r', '--theme-vw', '--theme-vh'];
    let themeToken = 0;

    function clearThemeClasses(token) {
        if (token !== themeToken) return;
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

        let applied = false;
        const token = ++themeToken;
        try {
            /* 点击到动画开始前只做「不触发整页 style recalc」的事：
               theme-reveal 类本身只新增伪元素规则，几乎零成本；
               而 theme-switching（全站关过渡）× 自定义属性（改根变量）都会
               让整页重算样式 —— 提前写就发生在旧快照拍摄之前，白白拖慢
               起手。统一挪进 update 回调，跟换 data-theme 的那次 recalc
               并成同一帧，旧快照拍完立刻出新快照。 */
            root.classList.add('theme-reveal');
            /* 旧 / 新快照靠改名拆成两层：old(out) 静态垫底、new(in) 做圆形揭示 */
            root.style.setProperty('view-transition-name', 'annie-theme-out');
            const transition = document.startViewTransition(function () {
                applied = true;
                root.classList.add('theme-switching');
                root.style.setProperty('--theme-cx', center.x + 'px');
                root.style.setProperty('--theme-cy', center.y + 'px');
                root.style.setProperty('--theme-r', radius + 'px');
                root.style.setProperty('--theme-vw', vw + 'px');
                root.style.setProperty('--theme-vh', vh + 'px');
                root.style.setProperty('view-transition-name', 'annie-theme-in');
                applyTheme(next);
            });
            transition.ready.catch(function () {});
            transition.finished.catch(function () {}).then(function () {
                /* 过渡结束摘类 / 清变量：推迟一帧到空闲时段再摘 theme-switching，
                   别在交还真页面的那一帧上触发 2ms 全页 recalc（180Hz 一帧才 5.5ms） */
                setTimeout(function () { clearThemeClasses(token); }, 0);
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
