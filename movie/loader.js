/* ==================== 电影模块 · 启动器 ====================
 *
 * 主干里只引这一行（index.html 的 <script src="movie/loader.js"></script>），
 * 其余全在 movie/ 目录里：
 *   movie/player.css  ← 播放器 / 片单 / 投稿面板样式
 *   movie/videos.js   ← 片单数据（window.ANNIE_MOVIE_VIDEOS，加片 / 改简介只动这个文件）
 *   movie/player.js   ← 播放器逻辑 + 视图标记注入（window.AnnieMovie）
 * 加载顺序固定：videos.js 先于 player.js，播放器执行时片单已就绪。
 *
 * 什么时候加载：script.js 切到电影页（/movie/ 或 /movie/<序号>/）只是把 #view-movie 从 display:none
 * 切成 block 并加 .active-view —— 这个文件盯着这两处属性变化，第一次真的进入
 * 电影视图才去拉 player.css 与 player.js；切走时再调 AnnieMovie.hide() 暂停 / 收面板。
 * 所以电影模块和主干（index.html / css/style.css / js/script.js）不互相写代码：
 * 主干只把它当成一个普通的 .view 容器。
 *
 * 首次加载期间先铺一层与最终版式同构的骨架屏（抬头 / 16:9 画面 + 控件条 /
 * 右侧信息与选集），沿用首页骨架那套单条斜向扫光。骨架样式随本文件内联注入，
 * 不依赖还没到的 player.css；挂载或失败后连同 <style> 一起收掉。
 * ======================================================== */
(function () {
    'use strict';

    if (window.AnnieMovieLoader) return;
    window.AnnieMovieLoader = true;

    var container = document.getElementById('view-movie');
    if (!container) return;

    var self = document.currentScript;
    var base;
    try {
        base = self && self.src ? new URL('../', self.src).href : new URL('./', window.location.href).href;
    } catch (e) {
        base = new URL('./', window.location.href).href;
    }

    /* ===== 首次加载骨架屏 =====
       骨架结构与 player.js 的 VIEW_HTML 同构（抬头 + 16:9 画面/控件条 + 右侧信息与选集），
       色值 / 扫光节奏照 首页骨架（css/style.css 的 .home-skeleton）：
       整块共用 ::after 一条斜向高光，2.1s 一轮，前 60% 扫完歇一会儿；
       浅底用淡灰块 + 白光，深底用低亮度白 + 更淡的光；reduced-motion 关掉扫光。
       因为播放器样式还没到，这份 CSS 由本文件注入 <style id="mv-skel-style">。 */
    var SKELETON_STYLE = `
.mv-skel {
    --mv-sk-fill: rgba(17, 17, 17, 0.09);
    --mv-sk-fill-soft: rgba(17, 17, 17, 0.06);
    --mv-sk-sheen: rgba(255, 255, 255, 0.95);
    --mv-sk-card-bg: var(--color-bg);
    --mv-sk-border: rgba(17, 17, 17, 0.07);
    --mv-sk-knock: rgba(255, 255, 255, 0.82);
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) clamp(276px, 23.5%, 318px);
    column-gap: 16px;
    row-gap: 26px;
    align-items: stretch;
    overflow: hidden;
}
[data-theme='dark'] .mv-skel {
    --mv-sk-fill: rgba(255, 255, 255, 0.075);
    --mv-sk-fill-soft: rgba(255, 255, 255, 0.05);
    --mv-sk-sheen: rgba(255, 255, 255, 0.09);
    --mv-sk-card-bg: rgba(255, 255, 255, 0.035);
    --mv-sk-border: rgba(255, 255, 255, 0.09);
    --mv-sk-knock: rgba(255, 255, 255, 0.09);
}
/* 骨架还在时压住视图入场淡入（player.css 一到就会给 .active-view 挂上），
   免得骨架先闪暗再淡入；真实内容挂载后摘掉类名，照常淡入一次 */
#view-movie.mv-skel-on.active-view { animation: none; }
/* 电影视图右栏留给骨架右侧卡片：从首页切进来时桌面信息卡脚本往往已经挂好，
   它的右栏（最近更新 / 站一览 / 今日一句…）会压在骨架右卡上。
   desktop-cards.css 与 player.css 各有一条永久隐藏规则，这里再兜一层，
   覆盖「样式还是旧缓存 / 还没生效」的加载窗口 */
html[data-dr-view="movie"] .desktop-aside--right { display: none !important; }
.mv-skel .mv-sk {
    display: block;
    border-radius: 5px;
    background: var(--mv-sk-fill);
}
.mv-skel-hero {
    grid-column: 1;
    grid-row: 1;
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 16px;
    min-width: 0;
}
.mv-skel-hero-text { display: flex; flex-direction: column; }
.mv-skel .mv-sk-kicker { width: 56px; height: 10px; margin-bottom: 18px; }
.mv-skel .mv-sk-title { width: 86px; height: 44px; border-radius: 8px; }
.mv-skel .mv-sk-now {
    flex: none;
    width: 132px;
    height: 31px;
    margin-bottom: 3px;
    border-radius: 999px;
    background: var(--mv-sk-fill-soft);
}
.mv-skel-main {
    grid-column: 1;
    grid-row: 2;
    position: relative;
    min-width: 0;
    aspect-ratio: 16 / 9;
    overflow: hidden;
    border: 1px solid var(--mv-sk-border);
    border-radius: 14px;
    background: var(--mv-sk-fill);
}
@supports not (aspect-ratio: 16 / 9) {
    .mv-skel-main { height: 56.25vw; max-height: 70vh; }
}
.mv-skel .mv-sk-play {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 46px;
    height: 46px;
    margin: -23px 0 0 -23px;
    border-radius: 50%;
    background: var(--mv-sk-knock);
}
.mv-skel-bar {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 14px;
}
.mv-skel-progress { display: flex; align-items: center; gap: 10px; }
.mv-skel .mv-sk-time {
    flex: none;
    width: 34px;
    height: 7px;
    border-radius: 4px;
    background: var(--mv-sk-knock);
}
.mv-skel .mv-sk-track { flex: 1; height: 6px; border-radius: 999px; background: var(--mv-sk-knock); opacity: .68; }
.mv-skel-controls { display: flex; align-items: center; gap: 8px; }
.mv-skel .mv-sk-ico { width: 22px; height: 22px; border-radius: 7px; background: var(--mv-sk-knock); opacity: .82; }
.mv-skel .mv-sk-speed {
    width: 42px;
    height: 24px;
    margin-left: auto;
    border-radius: 8px;
    background: var(--mv-sk-knock);
    opacity: .82;
}
.mv-skel-side { grid-column: 2; grid-row: 2; position: relative; min-width: 0; }
.mv-skel-side-card {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border: 1px solid var(--mv-sk-border);
    border-radius: 14px;
    background: var(--mv-sk-card-bg);
}
.mv-skel-info {
    display: flex;
    flex-direction: column;
    padding: 15px 16px 14px;
    border-bottom: 1px solid var(--mv-sk-border);
}
.mv-skel .mv-sk-side-kicker { width: 78px; height: 8px; margin-bottom: 8px; background: var(--mv-sk-fill-soft); }
.mv-skel .mv-sk-side-title { width: 62%; height: 17px; border-radius: 5px; }
.mv-skel-chips { display: flex; gap: 6px; margin-top: 10px; }
.mv-skel .mv-sk-chip { width: 46px; height: 23px; border-radius: 999px; background: var(--mv-sk-fill-soft); }
.mv-skel .mv-sk-chip--b { width: 54px; }
.mv-skel-desc { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; }
.mv-skel .mv-sk-line { width: 100%; height: 10px; background: var(--mv-sk-fill-soft); }
.mv-skel .mv-sk-line--mid { width: 86%; }
.mv-skel .mv-sk-line--short { width: 58%; }
.mv-skel-actions { display: flex; gap: 8px; margin-top: 14px; }
.mv-skel .mv-sk-btn { flex: 1 1 0; height: 36px; border-radius: 10px; background: var(--mv-sk-fill-soft); }
.mv-skel-picks { padding: 12px 10px 8px; }
.mv-skel-picks-head { display: flex; align-items: center; justify-content: space-between; padding: 0 6px 8px; }
.mv-skel .mv-sk-pick-title { width: 34px; height: 12px; }
.mv-skel .mv-sk-pick-count { width: 32px; height: 9px; background: var(--mv-sk-fill-soft); }
.mv-skel-picks-list { display: flex; flex-direction: column; gap: 3px; }
.mv-skel-pick { display: flex; align-items: center; gap: 11px; padding: 7px 8px; }
.mv-skel .mv-sk-cover { flex: none; width: 96px; height: 54px; border-radius: 8px; background: var(--mv-sk-fill-soft); }
.mv-skel-pick-lines { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 7px; }
/* 整块共用一条斜向高光，从左扫到右；用 translate 走合成层 */
.mv-skel::after {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: 100%;
    z-index: 2;
    background: linear-gradient(100deg, transparent 36%, var(--mv-sk-sheen) 50%, transparent 64%);
    transform: translate3d(-100%, 0, 0);
    animation: mvSkeletonSweep 2.1s cubic-bezier(0.45, 0.05, 0.55, 0.95) infinite;
    pointer-events: none;
    will-change: transform;
}
@keyframes mvSkeletonSweep {
    0% { transform: translate3d(-100%, 0, 0); }
    60%, 100% { transform: translate3d(100%, 0, 0); }
}
@media (min-width: 901px) {
    .mv-skel {
        width: min(1320px, calc(100vw - 48px));
        margin-left: 50%;
        transform: translateX(-50%);
    }
}
/* 宽屏桌面与 player.css 的 .movie-layout 同一套铺开规则，避免加载前后宽度跳一下 */
@media (min-width: 1500px) and (min-height: 740px) and (hover: hover) and (pointer: fine) {
    #view-movie.active-view .mv-skel {
        --mv-rail: calc((100vw - var(--max-width)) / 2 - 24px);
        --mv-card: clamp(178px, var(--mv-rail), 280px);
        --mv-left: calc((var(--mv-rail) + var(--mv-card)) / 2 + 24px);
        width: min(1680px, calc(100vw - var(--mv-left) - 48px));
        margin-left: calc(var(--mv-left) - (100vw - var(--max-width)) / 2);
        transform: none;
    }
}
@media (max-width: 900px) {
    .mv-skel {
        grid-template-columns: minmax(0, 1fr);
        row-gap: 20px;
        width: auto;
        margin-left: 0;
        transform: none;
    }
    .mv-skel-hero,
    .mv-skel-main,
    .mv-skel-side { grid-column: auto; grid-row: auto; }
    .mv-skel-side { position: static; }
    .mv-skel-side-card { position: static; }
}
@media (max-width: 768px) {
    .mv-skel-main { aspect-ratio: 3 / 2; }
    .mv-skel-bar { gap: 4px; padding: 8px; }
}
@media (prefers-reduced-motion: reduce) {
    .mv-skel::after { animation: none; opacity: 0; }
}
`;

    var SKELETON_HTML = `
<div class="mv-skel" role="status" aria-label="正在加载播放器">
    <div class="mv-skel-hero">
        <div class="mv-skel-hero-text">
            <span class="mv-sk mv-sk-kicker"></span>
            <span class="mv-sk mv-sk-title"></span>
        </div>
        <span class="mv-sk mv-sk-now"></span>
    </div>
    <div class="mv-skel-main">
        <span class="mv-sk mv-sk-play"></span>
        <div class="mv-skel-bar">
            <div class="mv-skel-progress">
                <span class="mv-sk mv-sk-time"></span>
                <span class="mv-sk mv-sk-track"></span>
                <span class="mv-sk mv-sk-time"></span>
            </div>
            <div class="mv-skel-controls">
                <span class="mv-sk mv-sk-ico"></span>
                <span class="mv-sk mv-sk-ico"></span>
                <span class="mv-sk mv-sk-ico"></span>
                <span class="mv-sk mv-sk-speed"></span>
                <span class="mv-sk mv-sk-ico"></span>
                <span class="mv-sk mv-sk-ico"></span>
                <span class="mv-sk mv-sk-ico"></span>
            </div>
        </div>
    </div>
    <div class="mv-skel-side">
        <div class="mv-skel-side-card">
            <div class="mv-skel-info">
                <span class="mv-sk mv-sk-side-kicker"></span>
                <span class="mv-sk mv-sk-side-title"></span>
                <div class="mv-skel-chips">
                    <span class="mv-sk mv-sk-chip"></span>
                    <span class="mv-sk mv-sk-chip mv-sk-chip--b"></span>
                </div>
                <div class="mv-skel-desc">
                    <span class="mv-sk mv-sk-line"></span>
                    <span class="mv-sk mv-sk-line mv-sk-line--mid"></span>
                    <span class="mv-sk mv-sk-line mv-sk-line--short"></span>
                </div>
                <div class="mv-skel-actions">
                    <span class="mv-sk mv-sk-btn"></span>
                    <span class="mv-sk mv-sk-btn"></span>
                </div>
            </div>
            <div class="mv-skel-picks">
                <div class="mv-skel-picks-head">
                    <span class="mv-sk mv-sk-pick-title"></span>
                    <span class="mv-sk mv-sk-pick-count"></span>
                </div>
                <div class="mv-skel-picks-list">
                    <div class="mv-skel-pick">
                        <span class="mv-sk mv-sk-cover"></span>
                        <div class="mv-skel-pick-lines">
                            <span class="mv-sk mv-sk-line"></span>
                            <span class="mv-sk mv-sk-line mv-sk-line--short"></span>
                        </div>
                    </div>
                    <div class="mv-skel-pick">
                        <span class="mv-sk mv-sk-cover"></span>
                        <div class="mv-skel-pick-lines">
                            <span class="mv-sk mv-sk-line"></span>
                            <span class="mv-sk mv-sk-line mv-sk-line--short"></span>
                        </div>
                    </div>
                    <div class="mv-skel-pick">
                        <span class="mv-sk mv-sk-cover"></span>
                        <div class="mv-skel-pick-lines">
                            <span class="mv-sk mv-sk-line"></span>
                            <span class="mv-sk mv-sk-line mv-sk-line--short"></span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</div>
`;

    var loading = null;
    var shown = false;

    function isActive() {
        return container.classList.contains('active-view') && container.style.display !== 'none';
    }

    function bootPlaceholder(text) {
        container.innerHTML = '<p style="margin:40px 0;text-align:center;color:var(--color-text-tertiary);font-size:.88rem">'
            + text + '</p>';
    }

    function ensureSkeletonStyle() {
        if (document.getElementById('mv-skel-style')) return;
        var style = document.createElement('style');
        style.id = 'mv-skel-style';
        style.textContent = SKELETON_STYLE;
        document.head.appendChild(style);
    }

    function showSkeleton() {
        ensureSkeletonStyle();
        container.classList.add('mv-skel-on');
        container.innerHTML = SKELETON_HTML;
    }

    /* 骨架只服务首次加载：挂载 / 失败后连同注入的样式一起收掉 */
    function clearSkeleton() {
        container.classList.remove('mv-skel-on');
        var style = document.getElementById('mv-skel-style');
        if (style && style.parentNode) style.parentNode.removeChild(style);
    }

    function loadStyle() {
        return new Promise(function (resolve) {
            if (document.querySelector('link[data-movie-view-style]')) {
                resolve();
                return;
            }
            var link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = base + 'movie/player.css';
            link.setAttribute('data-movie-view-style', '');
            link.onload = function () { resolve(); };
            /* 样式挂了也继续：宁可裸样式，也别让电影页打不开 */
            link.onerror = function () { resolve(); };
            document.head.appendChild(link);
        });
    }

    function loadScript(src, readyAttr, isReady) {
        return new Promise(function (resolve, reject) {
            if (isReady()) {
                resolve();
                return;
            }
            var script = document.createElement('script');
            script.src = base + src;
            script.async = false;
            script.setAttribute(readyAttr, '');
            script.onload = function () { resolve(); };
            script.onerror = function () {
                script.remove();
                reject(new Error('电影模块脚本加载失败：' + src));
            };
            document.body.appendChild(script);
        });
    }

    /* 片单数据必须先于播放器「执行」（player.js 顶层就读 ANNIE_MOVIE_VIDEOS），
       但下载不必串行：两个脚本同时发起，async=false 保证按插入顺序执行
       （videos.js 先落地、player.js 后执行），player.js 不用再等 videos.js
       下载完才起步。任何一步失败都交给 boot 的 catch 统一兜底。 */
    function loadScripts() {
        return Promise.all([
            loadScript('movie/videos.js', 'data-movie-videos-script', function () {
                return Array.isArray(window.ANNIE_MOVIE_VIDEOS);
            }),
            loadScript('movie/player.js', 'data-movie-view-script', function () {
                return !!window.AnnieMovie;
            })
        ]);
    }

    function boot() {
        if (loading) return loading;
        showSkeleton();

        var barOn = false;
        if (window.AnniePageLoader && window.AnniePageLoader.start) {
            window.AnniePageLoader.start();
            barOn = true;
        }
        function doneBar() {
            if (!barOn) return;
            barOn = false;
            if (window.AnniePageLoader && window.AnniePageLoader.done) window.AnniePageLoader.done();
        }

        loading = Promise.all([loadStyle(), loadScripts()])
            .then(function () {
                clearSkeleton();
                window.AnnieMovie.mount({ siteBaseUrl: base });
                doneBar();
                if (isActive()) {
                    shown = true;
                    window.AnnieMovie.show();
                }
            })
            .catch(function () {
                doneBar();
                loading = null;
                clearSkeleton();
                bootPlaceholder('播放器加载失败，请切换页面后重试');
                if (typeof window.AnnieToast === 'function') {
                    window.AnnieToast('电影播放器加载失败，请检查网络后重试', true);
                }
            });
        return loading;
    }

    function sync() {
        if (isActive()) {
            if (window.AnnieMovie && window.AnnieMovie.isMounted && window.AnnieMovie.isMounted()) {
                if (!shown) {
                    shown = true;
                    window.AnnieMovie.show();
                }
            } else {
                boot();
            }
        } else if (shown) {
            shown = false;
            if (window.AnnieMovie && typeof window.AnnieMovie.hide === 'function') {
                window.AnnieMovie.hide();
            }
        }
    }

    new MutationObserver(sync).observe(container, {
        attributes: true,
        attributeFilter: ['class', 'style']
    });

    /* 正常由 switchView 的属性变化触发；这里兜一下脚本顺序（loader 在 script.js 前执行，
       /movie/ 或 /movie/01/ 直开时 script.js 的 init 会在同一轮切换视图，observer 微任务里能收到）。 */
    sync();
})();
