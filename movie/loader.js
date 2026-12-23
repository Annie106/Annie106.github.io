/* ==================== 电影模块 · 启动器 ====================
 *
 * 主干里只引这一行（index.html 的 <script src="movie/loader.js"></script>），
 * 其余全在 movie/ 目录里：
 *   movie/player.css  ← 播放器 / 片单 / 投稿面板样式
 *   movie/player.js   ← 播放器逻辑 + 视图标记注入（window.AnnieMovie）
 *
 * 什么时候加载：script.js 切到 ?view=movie 只是把 #view-movie 从 display:none
 * 切成 block 并加 .active-view —— 这个文件盯着这两处属性变化，第一次真的进入
 * 电影视图才去拉 player.css 与 player.js；切走时再调 AnnieMovie.hide() 暂停 / 收面板。
 * 所以电影模块和主干（index.html / css/style.css / js/script.js）不互相写代码：
 * 主干只把它当成一个普通的 .view 容器。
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

    var loading = null;
    var shown = false;

    function isActive() {
        return container.classList.contains('active-view') && container.style.display !== 'none';
    }

    function bootPlaceholder(text) {
        container.innerHTML = '<p style="margin:40px 0;text-align:center;color:var(--color-text-tertiary);font-size:.88rem">'
            + text + '</p>';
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

    function loadScript() {
        return new Promise(function (resolve, reject) {
            if (window.AnnieMovie) {
                resolve();
                return;
            }
            var script = document.createElement('script');
            script.src = base + 'movie/player.js';
            script.async = false;
            script.setAttribute('data-movie-view-script', '');
            script.onload = function () { resolve(); };
            script.onerror = function () {
                script.remove();
                reject(new Error('电影播放器脚本加载失败'));
            };
            document.body.appendChild(script);
        });
    }

    function boot() {
        if (loading) return loading;
        bootPlaceholder('正在加载播放器…');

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

        loading = Promise.all([loadStyle(), loadScript()])
            .then(function () {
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
       ?view=movie 直开时 script.js 的 init 会在同一轮切换视图，observer 微任务里能收到）。 */
    sync();
})();
