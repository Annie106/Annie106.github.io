/* ==================== 电影模块 · 播放器 ====================
 *
 * 原来是独立页面 movie.html（首页电影视图用 <iframe> 套进来）；
 * 现在整个模块搬进博客，成为站内视图 ?view=movie 的一部分：
 *
 *   movie/loader.js   ← 启动器（index.html 只引这一行；首次进入 ?view=movie 才加载下面三个）
 *   movie/player.css  ← 样式（用全站变量，深浅色自动跟 html[data-theme]）
 *   movie/videos.js   ← 片单数据（name / url / desc，挂 window.ANNIE_MOVIE_VIDEOS）
 *   movie/player.js   ← 本文件：视图标记注入 + 播放器 / 片单 / 投稿面板逻辑
 *
 * 主干里只有一个空的 #view-movie；视图标记由本文件 mount 时注入（.tweaks-hero
 * 抬头 + 播放器等，版式同标签页）。不再有 iframe、不再和父页 postMessage：
 * 进退视图由 loader.js 调 show() / hide()，退出时暂停、退全屏、收投稿面板。
 *
 * 对外只暴露 window.AnnieMovie：
 *   mount(options)  注入标记、绑定事件（只会执行一次）
 *   isMounted()
 *   show()          进入电影视图（离开时只是暂停、片源与进度都还在，回来直接续上，不重新加载）
 *   hide()          离开电影视图（暂停、退全屏、收投稿面板；片源、缓冲与进度保留）
 * options: { siteBaseUrl }
 *
 * 加片 / 改简介只改 movie/videos.js 的片单（本文件由 loader.js 在它之后加载）。
 * 播放失败不再做任何原因判断：
 * 只提示「播放失败」，把控制台里的报错信息列出来（不含原始链接），
 * 并提示「播放失败，请联系管理员」。
 * ======================================================== */
(function () {
    'use strict';

    if (window.AnnieMovie) return;

    /* =========================================================
       ① 视频直链列表
       数据定义在 movie/videos.js（loader.js 保证先于本文件加载）；
       这里只做一层兜底，数据文件缺失时按空片单处理，不让整个播放器崩掉。
       ========================================================= */
    const VIDEO_LIST = Array.isArray(window.ANNIE_MOVIE_VIDEOS) ? window.ANNIE_MOVIE_VIDEOS : [];

    /* =========================================================
       ①.1 片源地址归一化（只对 cdn.rlax.cn 生效）
       cdn.rlax.cn 现在对 .mp4 直链返回的是 HTML 播放页而不是视频流，
       <video> 直接挂原地址会报 MEDIA_ERR_SRC_NOT_SUPPORTED (code 4)。
       加 download=1 让它 302 到支持 Range 的签名直链（约 15 分钟过期）：
       过期后播放出错时，用新时间戳再走一次 302，并从原进度静默续播。
       其它域名的地址原样使用，以后换成普通直链不用改这里。
       ========================================================= */
    const SIGNED_REDIRECT_HOST = 'cdn.rlax.cn';
    const SOURCE_REFRESH_LIMIT = 2;     // 同一片源签名过期后最多静默续几次，再失败才弹报错
    function isSignedRedirectUrl(rawUrl) {
        try {
            return new URL(String(rawUrl || ''), window.location.href).hostname === SIGNED_REDIRECT_HOST;
        } catch (e) {
            return false;
        }
    }
    function toPlayableUrl(rawUrl, stamp) {
        const raw = String(rawUrl || '');
        if (!isSignedRedirectUrl(raw)) return raw;
        try {
            const u = new URL(raw, window.location.href);
            if (!u.searchParams.has('download')) u.searchParams.set('download', '1');
            if (stamp) u.searchParams.set('_r', String(stamp));
            return u.href;
        } catch (e) {
            return raw;
        }
    }

    const SUBMIT_PAGE = 'project_subpage/blog/submission.html';
    const CONTACT_PAGE = 'project_subpage/blog/contact.html';

    /* 电影投稿暂停开关：true 时信息栏的投稿按钮 / 右键「我要投稿」只弹提示、不开表单。
       恢复时改 false，并同步 project_subpage/blog/submission.html 里的同名开关。 */
    const SUBMISSION_PAUSED = true;
    const SUBMISSION_PAUSED_TEXT = '上游服务调整，暂停投稿';

    /* =========================================================
       ② 常量
       ========================================================= */
    const HIDE_DELAY = 700;             // 桌面端：鼠标停止移动后 0.7 秒自动隐藏
    const TAP_HIDE_DELAY = 3000;        // 单击画面调出功能栏后停留 3 秒（桌面 / 手机统一）
    const MOBILE_HIDE_DELAY = 7000;     // 移动端：操作功能栏后 7 秒自动隐藏
    const DOUBLE_TAP_DELAY = 280;
    /* 水印的设计基准宽度：桌面 1280 宽时播放器画面约 920px，此时保持原尺寸；
       其它屏幕 / 全屏 / 网页全屏按实际可见画面宽度等比缩放。 */
    const WATERMARK_BASE_WIDTH = 920;
    /* 真实报错出现时，如果本次加载已经等了超过 5 秒，在报错详情里附上实际等待时间 */
    const LOAD_WAIT_REPORT_MS = 5000;
    /* 兜底：30 秒仍没有任何信息 / 报错时，提示链接超时 */
    const LOAD_FALLBACK_TIMEOUT = 30000;
    const LOADING_SHOW_DELAY = 180;     // 加载动画延迟露出：秒开 / 快速 seek 时闪一下的根源
    const RESUME_MIN_TIME = 5;          // 历史进度至少 5 秒才提示「回到上次观看」
    const RESUME_END_GAP = 3;           // 距结尾 3 秒内视为已看完，不再提示
    const RESUME_PROMPT_AUTO_HIDE = 7000; // 续播提示弹出后 7 秒自动收起
    const NO_PICTURE_DELAY = 1200;      // 已开始播放但 1.2 秒后仍没有画面（videoWidth = 0）就报格式不支持
    const HISTORY_KEY = 'annie-movie-history-v1';
    const HISTORY_LIMIT = 8;            // 本地最多留 8 条；桌面「观看历史」卡展示前几条
    /* 播放现场（当前影片 + 进度 + 是否在播）：只放 sessionStorage，关掉标签页即失效。
       SPA 内切走视图靠内存里的 suspended 续上，这里兜页面真的被重载的情况
       （刷新、或部分手机内核退出原生全屏时重建页面）。 */
    const PLAYBACK_SESSION_KEY = 'annie-movie-playback-v1';
    const PLAYBACK_SESSION_TTL = 6 * 60 * 60 * 1000;

    const SVG = {
        play:  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4v16l14-8z"/></svg>',
        pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
        /* 线框音量图标（对齐功能栏参考图）：喇叭描边 + 声波 / 静音叉 */
        volHigh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z"/><path d="M15.8 9a4.4 4.4 0 0 1 0 6"/><path d="M18.6 6.4a8 8 0 0 1 0 11.2"/></svg>',
        volLow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z"/><path d="M15.8 9a4.4 4.4 0 0 1 0 6"/></svg>',
        mute:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>',
        fsEnter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5"/><path d="M20 9V4h-5"/><path d="M4 15v5h5"/><path d="M20 15v5h-5"/></svg>',
        fsExit:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4v5H4"/><path d="M15 4v5h5"/><path d="M9 20v-5H4"/><path d="M15 20v-5h5"/></svg>'
    };
    const REFRESH_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><path d="M11.534 7h3.932a.25.25 0 0 1 .192.41l-1.966 2.36a.25.25 0 0 1-.384 0l-1.966-2.36a.25.25 0 0 1 .192-.41zm-11 2h3.932a.25.25 0 0 0 .192-.41L2.692 6.23a.25.25 0 0 0-.384 0L.342 8.59A.25.25 0 0 0 .534 9z"></path><path fill-rule="evenodd" d="M8 3c-1.552 0-2.94.707-3.857 1.818a.5.5 0 1 1-.771-.636A6.002 6.002 0 0 1 13.917 7H12.9A5.002 5.002 0 0 0 8 3zM3.1 9a5.002 5.002 0 0 0 8.757 2.182.5.5 0 1 1 .771.636A6.002 6.002 0 0 1 2.083 9H3.1z"></path></svg>';
    const LIST_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><path fill-rule="evenodd" d="M2.5 12a.5.5 0 0 1 .5-.5h10a.5.5 0 0 1 0 1H3a.5.5 0 0 1-.5-.5zm0-4a.5.5 0 0 1 .5-.5h10a.5.5 0 0 1 0 1H3a.5.5 0 0 1-.5-.5zm0-4a.5.5 0 0 1 .5-.5h10a.5.5 0 0 1 0 1H3a.5.5 0 0 1-.5-.5z"/></svg>';
    const CLOSE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z"/></svg>';
    const COPY_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><path d="M4 1.5H3a2 2 0 0 0-2 2V14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V3.5a2 2 0 0 0-2-2h-1v1h1a1 1 0 0 1 1 1V14a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1h1v-1z"/><path d="M9.5 1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-3a.5.5 0 0 1-.5-.5v-1a.5.5 0 0 1 .5-.5h3zm-3-1A1.5 1.5 0 0 0 5 1.5v1A1.5 1.5 0 0 0 6.5 4h3A1.5 1.5 0 0 0 11 2.5v-1A1.5 1.5 0 0 0 9.5 0h-3z"/></svg>';
    const DOWNLOAD_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><path d="M.5 9.9a.5.5 0 0 1 .5.5v2.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5a.5.5 0 0 1 1 0v2.5a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2v-2.5a.5.5 0 0 1 .5-.5z"/><path d="M7.646 11.854a.5.5 0 0 0 .708 0l3-3a.5.5 0 0 0-.708-.708L8.5 10.293V1.5a.5.5 0 0 0-1 0v8.793L5.354 8.146a.5.5 0 1 0-.708.708l3 3z"/></svg>';
    const OVERLAY_ICONS = {
        refresh: REFRESH_SVG,
        list: LIST_SVG,
        close: CLOSE_SVG,
        copy: COPY_SVG,
        download: DOWNLOAD_SVG
    };
    const CHROME_DOWNLOAD_URL = 'https://www.liniyun.com/d/d8ed644a18/ChromeSetup.exe';
    /* 侧栏简介默认文案（还没选片时）；每部视频的专属简介写在 VIDEO_LIST 条目的 desc 里 */
    const DEFAULT_DESC = '从「选集」里选一部影片开始播放，这里会显示对应影片的简介。';

    /* =========================================================
       ③ 视图标记（mount 时注入 #view-movie；主干 index.html 里只有一个空容器）
       ========================================================= */
    const VIEW_HTML = `
<div class="movie-layout" id="movieLayout">
    <!-- 抬头只在播放器这一列里（左侧 // MOVIE 电影、右侧正在播放胶囊），
         右边一列留给影片信息 / 选集，胶囊右缘与播放器右缘对齐 -->
    <header class="tweaks-hero movie-hero">
        <div class="movie-hero-text">
            <p class="tweaks-eyebrow">// MOVIE</p>
            <h1 class="tweaks-title">电影</h1>
        </div>
        <!-- 正在播放的电影：状态点 + 标签 + 片名（超长省略），没选片时显示「未选择视频」 -->
        <div class="movie-now" id="movieNow" data-state="idle" aria-live="polite">
            <span class="movie-now-dot" aria-hidden="true"></span>
            <span class="movie-now-label">正在播放</span>
            <strong class="movie-now-name" id="movieNowName">未选择视频</strong>
        </div>
    </header>

    <section class="movie-main" id="movieMain" aria-label="播放器">
        <div class="movie-frame" id="stage" tabindex="-1">
            <video id="player" playsinline preload="metadata"></video>

            <div id="watermark">RH STUDIO·VIDEO</div>

            <!-- 中央加载动画 -->
            <div id="loadingBox">
                <div class="spinner"></div>
                <div class="loading-text">加载中…</div>
            </div>

            <!-- 中央播放 / 暂停图标 -->
            <div id="playIcon">
                <label class="container">
                    <input type="checkbox" />
                    <svg class="play" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 384 512" aria-hidden="true">
                        <path d="M73 39c-14.8-9.1-33.4-9.4-48.5-.9S0 62.6 0 80V432c0 17.4 9.4 33.4 24.5 41.9s33.7 8.1 48.5-.9L361 297c14.3-8.7 23-24.2 23-41s-8.7-32.2-23-41L73 39z"/>
                    </svg>
                    <svg class="pause" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 512" aria-hidden="true">
                        <path d="M48 64C21.5 64 0 85.5 0 112V400c0 26.5 21.5 48 48 48H80c26.5 0 48-21.5 48-48V112c0-26.5-21.5-48-48-48H48zm192 0c-26.5 0-48 21.5-48 48V400c0 26.5 21.5 48 48 48h32c26.5 0 48-21.5 48-48V112c0-26.5-21.5-48-48-48H240z"/>
                    </svg>
                </label>
            </div>

            <!-- 续播提示：有历史进度、从头开始播放时弹出（左 ×，右侧回到上次观看时间戳） -->
            <div id="resumePrompt" class="movie-resume" hidden role="region" aria-label="继续观看">
                <button class="movie-resume-close" id="resumeClose" type="button" title="关闭提示" aria-label="关闭继续观看提示">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M6 6 L18 18 M18 6 L6 18"></path>
                    </svg>
                </button>
                <button class="movie-resume-go" id="resumeGo" type="button" title="回到上次看到的位置继续播放">
                    <span class="movie-resume-label">回到上次观看</span>
                    <span class="movie-resume-time" id="resumeTime">00:00</span>
                </button>
            </div>

            <div id="bar">
                <div id="progressRow">
                    <span id="timeCurrent">00:00</span>
                    <div id="progressBar">
                        <div id="progressBuffer"></div>
                        <div id="progressPlayed"></div>
                        <div id="progressThumb"></div>
                    </div>
                    <span id="timeTotal">00:00</span>
                </div>

                <div id="controlsRow">
                    <button class="icon-btn big" id="btnPrev" type="button" title="上一个" aria-label="上一个">
                        <svg viewBox="0 0 24 24" fill="currentColor">
                            <path d="M7 5h2v14H7z"/>
                            <path d="M20 5v14L9 12z"/>
                        </svg>
                    </button>

                    <button class="icon-btn big" id="btnPlay" type="button" title="播放/暂停 (双击画面)" aria-label="播放/暂停">
                        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4v16l14-8z"/></svg>
                    </button>

                    <button class="icon-btn big" id="btnNext" type="button" title="下一个" aria-label="下一个">
                        <svg viewBox="0 0 24 24" fill="currentColor">
                            <path d="M15 5h2v14h-2z"/>
                            <path d="M4 5v14l11-7z"/>
                        </svg>
                    </button>

                    <div id="speedBox">
                        <button id="btnSpeed" type="button" title="播放速度">1.0X</button>
                        <div id="speedMenu">
                            <button type="button" data-rate="0.5">0.5X</button>
                            <button type="button" data-rate="0.75">0.75X</button>
                            <button type="button" data-rate="1" class="active">1.0X</button>
                            <button type="button" data-rate="1.25">1.25X</button>
                            <button type="button" data-rate="1.5">1.5X</button>
                            <button type="button" data-rate="2">2.0X</button>
                        </div>
                    </div>

                    <div id="volBox">
                        <button class="icon-btn big" id="btnMute" type="button" title="音量" aria-label="音量">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z"/>
                                <path d="M15.8 9a4.4 4.4 0 0 1 0 6"/>
                                <path d="M18.6 6.4a8 8 0 0 1 0 11.2"/>
                            </svg>
                        </button>
                        <div id="volSlider">
                            <input type="range" id="volRange" min="0" max="100" value="100"
                                   aria-label="音量" step="1">
                        </div>
                    </div>

                    <button class="icon-btn" id="btnWebFull" type="button" title="网页全屏" aria-label="网页全屏" aria-pressed="false">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <rect x="3" y="5" width="18" height="14" rx="2.6"/>
                            <path d="M9.5 9.3 6.8 12l2.7 2.7"/>
                            <path d="M14.5 9.3 17.2 12l-2.7 2.7"/>
                        </svg>
                    </button>

                    <button class="icon-btn big" id="btnFull" type="button" title="全屏 (F)" aria-label="全屏">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M4 9V4h5"/>
                            <path d="M20 9V4h-5"/>
                            <path d="M4 15v5h5"/>
                            <path d="M20 15v5h-5"/>
                        </svg>
                    </button>
                </div>
            </div>

            <div id="toast" role="status" aria-live="polite"></div>
        </div>
    </section>

    <!-- 右侧：影片信息 + 操作 + 选集（桌面与播放器并排、≤860px 上下叠放） -->
    <div class="movie-side-wrap">
        <aside id="panel" class="movie-side open" aria-label="影片信息与选集">
            <div class="movie-side-scroll">
                <div class="movie-info">
                    <div class="movie-info-head">
                        <div class="movie-info-titles">
                            <span class="p-kicker">RH STUDIO · VIDEO</span>
                            <h2 class="movie-info-title" id="movieSideTitle">请选择视频</h2>
                        </div>
                    </div>
                    <div class="movie-info-meta">
                        <span class="movie-chip" id="movieSideIndex">共 0 部</span>
                        <span class="movie-chip movie-chip--state" id="movieSideState" data-state="idle">未播放</span>
                    </div>
                    <div class="movie-info-desc-wrap">
                        <p class="movie-info-desc" id="movieSideDesc">正在准备片单…</p>
                        <button class="movie-info-desc-toggle" id="movieSideDescToggle" type="button"
                                aria-expanded="false" aria-controls="movieSideDesc" hidden>展开简介</button>
                    </div>
                    <div class="movie-info-actions">
                        <button class="movie-foot-btn movie-foot-btn--contact" id="btnContact" type="button">
                            <span class="movie-foot-ico" aria-hidden="true">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                                    <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>
                                </svg>
                            </span>
                            <span class="movie-foot-text">联系我们</span>
                        </button>
                        <button class="movie-foot-btn movie-foot-btn--submit" id="btnSubmit" type="button">
                            <span class="movie-foot-ico" aria-hidden="true">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                                    <path d="M22 2 11 13"/>
                                    <path d="M22 2 15 22l-4-9-9-4 20-7z"/>
                                </svg>
                            </span>
                            <span class="movie-foot-text">我要投稿</span>
                        </button>
                    </div>
                </div>
                <div class="movie-picks">
                    <div class="movie-picks-head">
                        <strong>选集</strong>
                        <span class="movie-picks-count" id="movieListCount">共 0 部</span>
                    </div>
                    <ul id="list"></ul>
                </div>
            </div>
        </aside>
    </div>
</div>`;

    /* 投稿浮窗：结构 / 动效与「联系我们」同一套（桌面居中面板、手机底部抽屉，
       加载时先铺表单骨架），iframe 装 submission.html?embedded=1，首次打开才建。
       点击任意非表单处（遮罩 / 标题栏 / 留白）或 Esc 都能关。挂在 body 上，
       不进带 transform 的 .view。 */
    const SUBMISSION_HTML = `
<div class="movie-submission-modal" id="movieSubmissionModal" hidden>
    <div class="movie-submission-backdrop" data-movie-submission-close></div>
    <div class="movie-submission-panel" id="movieSubmissionPanel" role="dialog" aria-modal="true"
         aria-labelledby="movieSubmissionTitle" tabindex="-1">
        <div class="movie-submission-panel-head" data-movie-submission-close>
            <h2 id="movieSubmissionTitle">投稿</h2>
            <button class="movie-submission-close" id="movieSubmissionClose" type="button"
                    aria-label="关闭投稿窗口">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6 6 L18 18 M18 6 L6 18"></path>
                </svg>
            </button>
        </div>
        <div class="movie-submission-body" id="movieSubmissionBody">
            <div class="movie-submission-loading" id="movieSubmissionLoading" role="status">
                <span class="movie-submission-sr">正在打开投稿表单</span>
                <div class="movie-submission-sk-page" aria-hidden="true">
                    <span class="movie-submission-sk-line" style="width: 52%"></span>
                    <span class="movie-submission-sk-line movie-submission-sk-line--sm" style="width: 78%"></span>
                    <span class="movie-submission-sk-label"></span>
                    <span class="movie-submission-sk-input"></span>
                    <span class="movie-submission-sk-label" style="width: 38%"></span>
                    <span class="movie-submission-sk-chips">
                        <span></span><span></span><span></span><span></span><span></span>
                    </span>
                    <span class="movie-submission-sk-label" style="width: 44%"></span>
                    <span class="movie-submission-sk-area"></span>
                    <span class="movie-submission-sk-btn"></span>
                </div>
            </div>
            <iframe class="movie-submission-frame" id="movieSubmissionFrame"
                    title="投稿表单" loading="lazy"></iframe>
        </div>
    </div>
</div>`;

    /* 「联系我们」浮窗：动效与 ui 照 404.html 的「获取联系」浮窗来，
       内容是 project_subpage/blog/contact.html?embedded=1（iframe 首次打开时才建）。
       同样挂在 body 上，不进带 transform 的 .view。 */
    const CONTACT_HTML = `
<div class="movie-contact-modal" id="movieContactModal" hidden>
    <div class="movie-contact-backdrop" data-movie-contact-close></div>
    <div class="movie-contact-panel" role="dialog" aria-modal="true"
         aria-labelledby="movieContactTitle" tabindex="-1">
        <div class="movie-contact-panel-head">
            <h2 id="movieContactTitle">联系我们</h2>
            <button class="movie-contact-close" id="movieContactClose" type="button" aria-label="关闭">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6 6 L18 18 M18 6 L6 18"></path>
                </svg>
            </button>
        </div>
        <div class="movie-contact-body" id="movieContactBody">
            <!-- 加载骨架：形状照 contact.html 的两列四卡 + 底部说明排 -->
            <div class="movie-contact-loading" id="movieContactLoading" role="status">
                <span class="movie-contact-sr">正在打开联系我们</span>
                <div class="movie-contact-sk-page" aria-hidden="true">
                    <div class="movie-contact-sk-channels">
                        <div class="movie-contact-sk-group">
                            <div class="movie-contact-sk-card">
                                <span class="movie-contact-sk-avatar"></span>
                                <span class="movie-contact-sk-lines">
                                    <span class="movie-contact-sk-bar movie-contact-sk-bar-sm"></span>
                                    <span class="movie-contact-sk-bar movie-contact-sk-bar-lg"></span>
                                </span>
                            </div>
                            <div class="movie-contact-sk-card">
                                <span class="movie-contact-sk-avatar"></span>
                                <span class="movie-contact-sk-lines">
                                    <span class="movie-contact-sk-bar movie-contact-sk-bar-sm"></span>
                                    <span class="movie-contact-sk-bar movie-contact-sk-bar-lg"></span>
                                </span>
                            </div>
                        </div>
                        <div class="movie-contact-sk-group">
                            <div class="movie-contact-sk-card">
                                <span class="movie-contact-sk-avatar"></span>
                                <span class="movie-contact-sk-lines">
                                    <span class="movie-contact-sk-bar movie-contact-sk-bar-sm"></span>
                                    <span class="movie-contact-sk-bar movie-contact-sk-bar-lg"></span>
                                </span>
                            </div>
                            <div class="movie-contact-sk-card">
                                <span class="movie-contact-sk-avatar"></span>
                                <span class="movie-contact-sk-lines">
                                    <span class="movie-contact-sk-bar movie-contact-sk-bar-sm"></span>
                                    <span class="movie-contact-sk-bar movie-contact-sk-bar-lg"></span>
                                </span>
                            </div>
                        </div>
                    </div>
                    <div class="movie-contact-sk-note">
                        <span class="movie-contact-sk-bar" style="width: 78%"></span>
                        <span class="movie-contact-sk-bar" style="width: 42%"></span>
                    </div>
                </div>
            </div>
        </div>
    </div>
</div>`;

    /* 站内报错浮窗：和投稿 / 联系浮窗同一套弹层语言（挂 body、不压在视频画面里），
       手机端从底部升起且内容可滚，报错全文不再被 16:9 画面裁掉。 */
    const ERROR_HTML = `
<div class="movie-error-modal" id="overlay" hidden>
    <div class="movie-error-backdrop" data-movie-error-close></div>
    <div class="movie-error-panel" id="movieErrorPanel" role="alertdialog" aria-modal="true"
         aria-labelledby="ovTitle" aria-describedby="ovDetail" tabindex="-1">
        <div class="movie-error-head">
            <div class="ov-ico" id="ovIcon" aria-hidden="true">⚠️</div>
            <button class="movie-error-close" id="movieErrorClose" type="button" aria-label="关闭报错提示">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6 6 L18 18 M18 6 L6 18"></path>
                </svg>
            </button>
        </div>
        <h2 id="ovTitle">播放失败</h2>
        <pre class="ov-detail" id="ovDetail"></pre>
        <p class="ov-contact" id="ovContact">播放失败，请联系管理员</p>
        <div class="ov-btns" id="ovBtns"></div>
    </div>
</div>`;

    /* =========================================================
       ④ 状态
       ========================================================= */
    const $ = function (id) { return document.getElementById(id); };

    let baseUrl = '';
    let container = null;
    let stage = null;
    let watermark = null;
    let mainEl = null;
    let video = null;
    let bar = null;
    let layoutEl = null;
    let panel = null;
    let sideTitle = null;
    let sideIndex = null;
    let sideState = null;
    let sideDesc = null;
    let sideDescToggle = null;
    let descExpanded = false;
    let descOverflows = false;
    let descText = null;
    let listCount = null;
    let listEl = null;
    let resumePrompt = null;
    let resumeGo = null;
    let resumeClose = null;
    let resumeTimeEl = null;
    let resumeHideTimer = 0;
    let resumeAutoTimer = 0;
    let resumeCandidate = null;
    let resumePromptShown = false;
    let resumePromptDismissed = false;
    let overlay = null;
    let ovIcon = null;
    let ovTitle = null;
    let ovDetail = null;
    let ovContact = null;
    let ovBtns = null;
    let btnFull = null;
    let btnWebFull = null;
    let errorClose = null;
    let btnPlay = null;
    let playIcon = null;
    let volBox = null;
    let volRange = null;
    let btnMute = null;
    let speedBox = null;
    let btnSpeed = null;
    let speedMenu = null;
    let progressBar = null;
    let progressBuffer = null;
    let progressPlayed = null;
    let progressThumb = null;
    let timeCurrent = null;
    let timeTotal = null;
    let loadingBox = null;
    let toastEl = null;
    let movieNow = null;
    let movieNowName = null;
    let submissionModal = null;
    let submissionPanel = null;
    let submissionBody = null;
    let submissionLoading = null;
    let submissionFrame = null;
    let submissionClose = null;

    let mounted = false;
    let active = false;
    let isMobile = false;
    let webFullscreen = false;
    let webFullscreenFallback = false;  // 全屏键请求原生全屏被拒后，退回的网页全屏（全屏键显示退出态）
    let suspended = false;          // 离开视图时只暂停、保留片源与进度（回来续上，不重新加载）
    let resumeOnShow = false;       // 离开视图前正在播放：回来时自动续播
    let sessionSavedAt = 0;         // 上次写播放现场的时刻（限制 timeupdate 的写入频率）
    let pendingResumeAt = 0;        // 换源后待跳转的续播秒数（元数据到之前写现场按它算）
    let loadToken = 0;              // 每次换源 +1：旧片源挂着的 loadedmetadata 回调过期即作废
    let pictureReady = false;       // 已拿到当前片源的首帧画面，水印才显示

    let barTimer = 0;
    let dragging = false;
    let dragRatio = 0;
    let volPanelOpen = false;
    let speedPanelOpen = false;
    let volWarned = false;
    let switching = false;
    let currentRate = 1;
    let index = -1;
    let toastTimer = 0;
    let lastTapTime = 0;
    let tapTimer = 0;
    let pauseIconTimer = 0;
    let overlayHideTimer = 0;
    let submissionUrl = '';
    let submissionOpen = false;
    let submissionPushed = false;
    let submissionCloseTimer = 0;
    let contactModal = null;
    let contactPanel = null;
    let contactClose = null;
    let contactBody = null;
    let contactLoading = null;
    let contactFrame = null;
    let contactOpen = false;
    let contactPushed = false;
    let contactCloseTimer = 0;
    /* 没有画面的检测：「已经在放，但 videoWidth 还是 0」持续到计时结束就报格式不支持 */
    let noPictureTimer = 0;
    let unsupportedNotified = false;
    let stateEmitTimer = 0;
    let movieHistory = [];
    let historySyncTimer = 0;
    let currentPlayStarted = false;
    let loadStartedAt = 0;         // 本次加载开始时刻（真实报错时用来算等待时间）
    let loadFallbackTimer = 0;     // 30 秒无信息 / 无报错的兜底计时器
    let historyLoaded = false;
    /* 签名直链续期用：本轮 src 有没有拿到过元数据 / 已续过几次 / 正在续 / 续播要用的进度与播放意图 */
    let sourceReady = false;
    let sourceRefreshCount = 0;
    let refreshingSource = false;
    let pendingRefreshMeta = null;
    let lastKnownTime = 0;
    let lastWasPlaying = false;

    let playlist = VIDEO_LIST.map(function (item) {
        return { name: item.name || item.url, url: item.url, desc: item.desc || '', crop: item.crop || null };
    });

    /* =========================================================
       ⑤ 工具
       ========================================================= */
    function el(tag, cls, text) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }
    /* 失败弹窗里的操作按钮：沿用全站胶囊按钮那套（主按钮实心 / 次按钮描边），
       只带图标 + 文案，不再套 movie.html 时代那层 button-wrap 模糊阴影。 */
    function mkOverlayBtn(btn) {
        const b = el('button', 'ov-btn' + (btn.ghost ? ' ov-btn--ghost' : ' ov-btn--primary'));
        b.type = 'button';
        const iconSvg = btn.icon ? OVERLAY_ICONS[btn.icon] : '';
        if (iconSvg) {
            const ico = el('span', 'ov-btn-ico');
            ico.setAttribute('aria-hidden', 'true');
            ico.innerHTML = iconSvg;
            b.appendChild(ico);
        }
        b.appendChild(el('span', 'ov-btn-label', btn.label));
        b.addEventListener('click', btn.onClick);
        return b;
    }

    function toast(msg) {
        if (!toastEl) return;
        toastEl.textContent = msg;
        toastEl.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 1700);
    }
    function fmtTime(s) {
        if (!isFinite(s) || s < 0) s = 0;
        s = Math.floor(s);
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const sec = s % 60;
        if (h > 0) return h + ':' + String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
        return String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
    }

    /* =========================================================
       ⑥ 背景音乐：视频一开始播，让音乐模块停下来
       ========================================================= */
    function pauseBackgroundMusic() {
        if (window.AnnieMusic && typeof window.AnnieMusic.pause === 'function') {
            try { window.AnnieMusic.pause(); } catch (e) {}
        }
    }

    /* =========================================================
       ⑦ 播放失败提示
       不做任何原因判断：只提示「播放失败」，把控制台里的报错信息
       列出来（原始链接全部替换掉），并提示联系管理员。
       ========================================================= */
    function stripUrls(text) {
        return String(text || '')
            .replace(/https?:\/\/[^\s"'<>]+/gi, '[链接已隐藏]')
            .replace(/\bdata:[^\s"'<>]+/gi, '[链接已隐藏]')
            .trim();
    }

    function buildErrorDetail(extra) {
        const lines = [];
        const err = video.error;
        const codeNames = {
            1: 'MEDIA_ERR_ABORTED',
            2: 'MEDIA_ERR_NETWORK',
            3: 'MEDIA_ERR_DECODE',
            4: 'MEDIA_ERR_SRC_NOT_SUPPORTED'
        };
        const codeDesc = {
            1: '加载被中止',
            2: '网络错误，下载中断',
            3: '视频解码失败',
            4: '视频源不受支持或无法加载'
        };
        /* 没有任何报错信息时，详情只提示链接超时，不伪造 MediaError / 状态行 */
        if (!err && !extra) return '链接超时';
        if (err) {
            let line = (codeNames[err.code] || 'MediaError') + ' (code ' + (err.code || 0) + ')';
            if (codeDesc[err.code]) line += '：' + codeDesc[err.code];
            if (err.message) line += '\n' + err.message;
            lines.push(line);
        } else {
            lines.push('MediaError：无（浏览器没有给出错误码）');
        }
        if (extra) lines.push(extra);

        const nsNames = { 0: 'NETWORK_EMPTY', 1: 'NETWORK_IDLE', 2: 'NETWORK_LOADING', 3: 'NETWORK_NO_SOURCE' };
        const rsNames = { 0: 'HAVE_NOTHING', 1: 'HAVE_METADATA', 2: 'HAVE_CURRENT_DATA', 3: 'HAVE_FUTURE_DATA', 4: 'HAVE_ENOUGH_DATA' };
        lines.push('networkState: ' + (nsNames[video.networkState] || 'UNKNOWN') + ' (' + video.networkState + ')');
        lines.push('readyState: ' + (rsNames[video.readyState] || 'UNKNOWN') + ' (' + video.readyState + ')');
        return stripUrls(lines.join('\n'));
    }

    /* 站内报错浮窗：挂 body 的弹层；打开时 html/body 加 movie-error-open
       （触屏真锁 overflow，桌面交给页头滚动守卫拦滚轮 / 翻页键），
       Esc 只关这一层，不让快捷键顺手退全屏或切播放。 */
    function onErrorKeydown(event) {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        closeErrorOverlay();
    }
    function closeErrorOverlay() {
        hideOverlay();
        if (active && stage) stage.focus({ preventScroll: true });
    }
    function showOverlay() {
        clearTimeout(overlayHideTimer);
        overlay.hidden = false;
        void overlay.offsetWidth;
        overlay.classList.add('is-open');
        document.documentElement.classList.add('movie-error-open');
        document.body.classList.add('movie-error-open');
        document.addEventListener('keydown', onErrorKeydown, true);
        /* 焦点落在浮窗面板本身（不是第一个按钮）：手机端程序化聚焦按钮会触发
           :focus-visible，给「复制报错信息」套上一圈白色焦点环；面板自带 tabindex=-1。 */
        const errorPanel = $('movieErrorPanel') || overlay.querySelector('.movie-error-panel');
        const target = errorPanel || errorClose;
        if (target) {
            try { target.focus({ preventScroll: true }); } catch (e) {}
        }
    }
    function hideOverlay() {
        clearTimeout(overlayHideTimer);
        document.removeEventListener('keydown', onErrorKeydown, true);
        document.documentElement.classList.remove('movie-error-open');
        document.body.classList.remove('movie-error-open');
        const hadFocus = overlay.contains(document.activeElement);
        if (!overlay.hidden && overlay.classList.contains('is-open')) {
            overlay.classList.remove('is-open');
            overlayHideTimer = setTimeout(function () {
                if (!overlay.classList.contains('is-open')) overlay.hidden = true;
            }, 240);
        } else {
            overlay.hidden = true;
        }
        if (hadFocus && active && stage) {
            try { stage.focus({ preventScroll: true }); } catch (e) {}
        }
    }

    /* 复制当前报错全文（标题 + 详细报错）：
       复制成功把按钮文字临时改成「已复制」再恢复 —— 全站复制轻提示 z-index 1100
       低于报错浮窗 1700，会被遮住，所以反馈直接做在按钮上。 */
    function copyErrorInfo(btn) {
        const parts = [];
        if (ovTitle && ovTitle.textContent.trim()) parts.push(ovTitle.textContent.trim());
        if (ovDetail && !ovDetail.hidden && ovDetail.textContent.trim()) parts.push(ovDetail.textContent.trim());
        const text = parts.join('\n');
        const label = btn ? btn.querySelector('.ov-btn-label') : null;
        const finish = function (ok) {
            if (!label) return;
            clearTimeout(btn._copyResetTimer);
            if (!btn._copyLabel) btn._copyLabel = label.textContent;
            label.textContent = ok ? '已复制' : '复制失败';
            btn._copyResetTimer = window.setTimeout(function () {
                if (label.isConnected) label.textContent = btn._copyLabel || '复制报错信息';
            }, 1500);
        };
        const fallback = function () {
            let ok = false;
            try {
                const area = document.createElement('textarea');
                area.value = text;
                area.setAttribute('readonly', '');
                area.style.position = 'fixed';
                area.style.opacity = '0';
                document.body.appendChild(area);
                area.select();
                ok = document.execCommand('copy') !== false;
                document.body.removeChild(area);
            } catch (e) { ok = false; }
            if (btn) { try { btn.focus({ preventScroll: true }); } catch (e) {} }
            return ok;
        };
        if (!text) { finish(false); return; }
        if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText(text).then(function () { finish(true); }, function () { finish(fallback()); });
        } else {
            finish(fallback());
        }
    }

    /* 仅 Windows 端提供 Chrome 安装包下载（直链是 Windows 的 ChromeSetup.exe）；
       macOS / Linux / 手机等其它端不显示下载按钮，只保留「关闭」。 */
    function isWindowsClient() {
        const uaData = navigator.userAgentData;
        if (uaData && uaData.platform) return /^Windows$/i.test(uaData.platform);
        const platform = navigator.platform || '';
        if (platform) return /^Win/i.test(platform);
        return /Windows NT|Win64|Win32|WOW64/i.test(navigator.userAgent || '');
    }

    function openOverlay(opts) {
        ovIcon.textContent = opts.icon || '⚠️';
        ovTitle.textContent = opts.title || '播放失败';
        ovDetail.textContent = opts.detail || '';
        ovDetail.hidden = !opts.detail;
        ovContact.hidden = !opts.contact;
        ovBtns.innerHTML = '';
        (opts.buttons || []).forEach(function (btn) {
            ovBtns.appendChild(mkOverlayBtn(btn));
        });
        showOverlay();
    }

    /* 真实报错出现时，若本次加载等待已超过 5 秒，附一行「本次等待时间：X 秒」
       （不写固定超时文案，只记实际等了多久）。 */
    function withLoadWaitTime(extra) {
        const base = extra || '';
        if (!loadStartedAt) return base;
        const waited = Date.now() - loadStartedAt;
        if (!(waited > LOAD_WAIT_REPORT_MS)) return base;
        const line = '本次等待时间：' + (waited / 1000).toFixed(1) + ' 秒';
        return base ? base + '\n' + line : line;
    }

    /* 30 秒兜底：没有拿到任何视频信息、也没有真实报错时提示链接超时。
       错误详情只写「链接超时」，不附带 MediaError / networkState 等空信息。 */
    async function showLinkTimeout() {
        if (!active) return;
        if (!(video.currentSrc || video.src)) return;
        if (video.error) { showPlaybackError(); return; }
        const detail = '链接超时';
        console.error('[movie] 播放失败\n' + detail);
        await exitFullscreenIfNeeded();
        if (!active) return;
        hidePlayIcon();
        hideLoading();
        openOverlay({
            icon: '⚠️',
            title: '播放失败',
            detail: detail,
            contact: true,
            buttons: [
                {
                    label: '复制报错信息', icon: 'copy', onClick: function () {
                        copyErrorInfo(this);
                    }
                },
                {
                    label: '关闭', icon: 'close', ghost: true, onClick: function () {
                        closeErrorOverlay();
                    }
                }
            ]
        });
    }
    function clearLoadFallback() {
        if (loadFallbackTimer) {
            clearTimeout(loadFallbackTimer);
            loadFallbackTimer = 0;
        }
    }
    function armLoadFallback() {
        clearLoadFallback();
        loadFallbackTimer = setTimeout(function () {
            loadFallbackTimer = 0;
            if (!active || index < 0) return;
            if (video.readyState >= 1 || sourceReady || video.error) return;
            if (overlay && !overlay.hidden && overlay.classList.contains('is-open')) return;
            showLinkTimeout();
        }, LOAD_FALLBACK_TIMEOUT);
    }

    async function showPlaybackError(extra) {
        if (!active) return;
        if (!(video.currentSrc || video.src)) return;

        const detail = buildErrorDetail(withLoadWaitTime(extra));
        console.error('[movie] 播放失败\n' + detail);

        await exitFullscreenIfNeeded();
        if (!active) return;

        hidePlayIcon();
        hideLoading();

        openOverlay({
            icon: '⚠️',
            title: '播放失败',
            detail: detail,
            contact: true,
            buttons: [
                {
                    label: '复制报错信息', icon: 'copy', onClick: function () {
                        copyErrorInfo(this);
                    }
                },
                {
                    label: '关闭', icon: 'close', ghost: true, onClick: function () {
                        closeErrorOverlay();
                    }
                }
            ]
        });
    }

    function showNoVideoOverlay() {
        openOverlay({
            icon: '🎬',
            title: '没有视频',
            detail: '请在 movie/player.js 顶部的 VIDEO_LIST 数组中添加新视频链接。',
            contact: false,
            buttons: [{
                label: '打开视频列表', icon: 'list', onClick: function () {
                    hideOverlay();
                    setPanel(true);
                    revealSide();
                }
            }]
        });
    }

    /* 浏览器能把声音放出来、却解码不出任何画面（videoWidth = 0 / 解码报错）：
       统一弹「此浏览器不支持该视频格式」，仍然把控制台里的报错信息列出来。 */
    async function showUnsupportedFormatError(reason) {
        if (!active || unsupportedNotified) return;
        if (!(video.currentSrc || video.src)) return;
        unsupportedNotified = true;
        clearTimeout(noPictureTimer);
        noPictureTimer = 0;
        clearLoadFallback();

        const detail = buildErrorDetail(withLoadWaitTime(reason || '浏览器没有解码出视频画面（videoWidth = 0）'));
        console.error('[movie] 此浏览器不支持该视频格式\n' + detail);

        try { video.pause(); } catch (e) {}
        await exitFullscreenIfNeeded();
        if (!active) return;

        hidePlayIcon();
        hideLoading();

        openOverlay({
            icon: '🎬',
            title: '此浏览器不支持该视频格式',
            detail: detail,
            contact: true,
            buttons: (isWindowsClient() ? [{
                label: '下载Chrome浏览器', icon: 'download', onClick: function () {
                    /* 不跳新标签：直接把当前页导向安装包直链，由浏览器按响应下载 */
                    window.location.href = CHROME_DOWNLOAD_URL;
                }
            }] : []).concat([{
                label: '关闭', icon: 'close', ghost: true, onClick: function () {
                    closeErrorOverlay();
                }
            }])
        });
    }

    /* 签名直链过期（约 15 分钟）后，后续 Range 请求会被拒，<video> 触发 error。
       这里静默重新取一次 302 签名、跳回原进度并保持播放 / 暂停状态；
       连续失败超过 SOURCE_REFRESH_LIMIT 次才回到普通报错浮窗。
       首次加载就失败（sourceReady 还是 false）不做续期，直接报错。 */
    function tryRefreshPlaybackSource() {
        if (index < 0 || !(video.currentSrc || video.src)) return false;
        const item = playlist[index];
        if (!item || !isSignedRedirectUrl(item.url)) return false;
        if (!sourceReady || sourceRefreshCount >= SOURCE_REFRESH_LIMIT) return false;

        if (pendingRefreshMeta) {
            video.removeEventListener('loadedmetadata', pendingRefreshMeta);
            pendingRefreshMeta = null;
        }

        const resumeTime = (video.currentTime > 0.5 ? video.currentTime : lastKnownTime) || 0;
        const shouldResume = lastWasPlaying && !video.ended;

        sourceRefreshCount++;
        refreshingSource = true;
        clearTimeout(noPictureTimer);
        noPictureTimer = 0;
        unsupportedNotified = false;

        switching = true;
        try { video.pause(); } catch (e) {}
        loadStartedAt = Date.now();
        video.src = toPlayableUrl(item.url, Date.now());
        try { video.playbackRate = currentRate; } catch (e) {}
        try { video.load(); } catch (e) {}
        switching = false;

        showLoading();
        armLoadFallback();

        const onMeta = function () {
            video.removeEventListener('loadedmetadata', onMeta);
            if (pendingRefreshMeta === onMeta) pendingRefreshMeta = null;
            sourceRefreshCount = 0;
            clearTimeout(noPictureTimer);
            noPictureTimer = 0;
            if (resumeTime > 0.2) {
                const dur = video.duration;
                try {
                    video.currentTime = (isFinite(dur) && dur > 1)
                        ? Math.min(resumeTime, Math.max(0, dur - 0.5))
                        : resumeTime;
                } catch (e) {}
            }
            refreshingSource = false;
            if (shouldResume) {
                const p = video.play();
                if (p && p.catch) p.catch(function () {});
            } else {
                try { video.pause(); } catch (e) {}
                setTimeout(function () {
                    if (active && video.paused) showPauseIcon();
                }, 60);
            }
            updateProgress();
            updateBuffer();
            updateNowPlaying();
            queueMovieState();
        };
        pendingRefreshMeta = onMeta;
        video.addEventListener('loadedmetadata', onMeta);
        return true;
    }

    function resetPictureWatch() {
        clearTimeout(noPictureTimer);
        noPictureTimer = 0;
        unsupportedNotified = false;
    }

    /* 已经进入播放状态、但一直没有画面尺寸：持续 1.2 秒就报格式不支持。
       只认「正在播放」—— 暂停 / 缓冲 / 还没元数据都不算。 */
    function checkPictureSupport() {
        if (!active || unsupportedNotified || !video) return;
        if (video.paused || video.ended || video.readyState < 2) {
            clearTimeout(noPictureTimer);
            noPictureTimer = 0;
            return;
        }
        if (video.videoWidth > 0 && video.videoHeight > 0) {
            clearTimeout(noPictureTimer);
            noPictureTimer = 0;
            return;
        }
        if (noPictureTimer) return;
        noPictureTimer = window.setTimeout(function () {
            noPictureTimer = 0;
            if (!active || unsupportedNotified) return;
            if (video.paused || video.ended) return;
            if (video.videoWidth > 0 && video.videoHeight > 0) return;
            showUnsupportedFormatError('浏览器已经进入播放状态并推进进度，但画面尺寸始终为 0（可能只有声音，或视频编码不被该浏览器支持）');
        }, NO_PICTURE_DELAY);
    }

    /* ---------- 当前影片 / 对外状态（桌面信息卡读它） ---------- */
    function currentItem() {
        return index >= 0 && playlist[index] ? playlist[index] : null;
    }

    function readMovieState() {
        const item = currentItem();
        const duration = video && isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
        return {
            title: item ? item.name : '',
            index: index,
            total: playlist.length,
            playing: !!item && !video.paused && !video.ended,
            paused: !item || video.paused || video.ended,
            currentTime: item && isFinite(video.currentTime) ? video.currentTime : 0,
            duration: duration
        };
    }

    function emitMovieState() {
        try {
            document.dispatchEvent(new CustomEvent('annie:movie-state', { detail: readMovieState() }));
        } catch (e) {}
    }

    function queueMovieState() {
        if (stateEmitTimer) return;
        stateEmitTimer = window.setTimeout(function () {
            stateEmitTimer = 0;
            emitMovieState();
        }, 450);
    }

    /* ---------- 侧栏简介：默认按 CSS 行数折叠，超出才出现「展开简介」 ----------
       desc 允许换行：单个换行 = 折行，空行 = 分段（最多保留一个空行）。
       这里逐行压掉多余空格与缩进（模板字符串的缩进不会带进正文），保留换行符，
       由 CSS 的 white-space: pre-line 渲染成真实折行。
       具体展示几行由 player.css 的 -webkit-line-clamp 决定，JS 只比较
       scrollHeight / clientHeight 判断要不要露出按钮，改行数不用动这里。 */
    function normalizeDesc(raw) {
        return String(raw == null ? '' : raw)
            .replace(/\r\n?/g, '\n')
            .split('\n')
            .map(function (line) { return line.replace(/[^\S\n]+/g, ' ').trim(); })
            .join('\n')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
    }

    function measureDescOverflow() {
        if (!sideDesc || !sideDescToggle || descExpanded) return;
        /* 视图还是 display:none 时量不到高度，等 show() / resize 再量 */
        if (!sideDesc.clientHeight) return;
        descOverflows = sideDesc.scrollHeight - sideDesc.clientHeight > 2;
        sideDescToggle.hidden = !descOverflows;
    }

    function setDescExpanded(expand) {
        if (!sideDesc || !sideDescToggle || !descOverflows) return;
        descExpanded = !!expand;
        sideDesc.classList.toggle('is-expanded', descExpanded);
        sideDescToggle.setAttribute('aria-expanded', descExpanded ? 'true' : 'false');
        sideDescToggle.textContent = descExpanded ? '收起简介' : '展开简介';
        if (!descExpanded) measureDescOverflow();
    }

    function updateSideDesc(item) {
        if (!sideDesc) return;
        const text = normalizeDesc(item && item.desc) || DEFAULT_DESC;
        /* 同一部片反复刷新（播放 / 暂停 / 切换状态）时保留用户的展开状态 */
        if (text === descText) return;
        descText = text;
        descExpanded = false;
        descOverflows = false;
        sideDesc.textContent = text;
        sideDesc.classList.remove('is-expanded');
        if (sideDescToggle) {
            sideDescToggle.hidden = true;
            sideDescToggle.setAttribute('aria-expanded', 'false');
            sideDescToggle.textContent = '展开简介';
        }
        measureDescOverflow();
    }

    function updateNowPlaying() {
        const item = currentItem();
        const heroTitle = item ? item.name : '未选择视频';
        const title = item ? item.name : (playlist.length ? '请选择视频' : '没有视频');
        let state = 'idle';
        if (item) state = video.paused || video.ended ? 'paused' : 'playing';
        const stateText = state === 'playing' ? '正在播放' : (state === 'paused' ? '已暂停' : '未播放');

        if (movieNowName) movieNowName.textContent = heroTitle;
        if (movieNow) {
            movieNow.setAttribute('data-state', state);
            movieNow.setAttribute('aria-label', item ? '正在播放：' + item.name : '正在播放：未选择视频');
        }
        /* 右侧信息栏 */
        if (sideTitle) sideTitle.textContent = title;
        if (sideState) {
            sideState.textContent = stateText;
            sideState.setAttribute('data-state', state);
        }
        if (sideIndex) {
            sideIndex.textContent = item
                ? '第 ' + (index + 1) + ' / ' + playlist.length + ' 部'
                : '共 ' + playlist.length + ' 部';
        }
        updateSideDesc(item);
        const activeSub = listEl ? listEl.querySelector('.item.active .sub') : null;
        if (activeSub) activeSub.textContent = stateText;
        emitMovieState();
    }

    function copyText(text, okText) {
        if (!text) return;
        if (typeof window.copyToClipboard === 'function') {
            window.copyToClipboard(text, okText);
            return;
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () { toast(okText); }, function () {});
            return;
        }
        toast(okText);
    }

    /* 分享第 i 部影片：链接就是它的独立页面（/movie/01/ 这种） */
    function shareVideoAt(i) {
        const item = playlist[i];
        if (!item) return;
        /* 点分享只把这部设为选中（高亮 / 地址 / 标题 / 微信顶部分享的当前页地址），
           不加载片源、不请求视频数据；当前在播的旧片会被停掉清源，等用户点播放再加载 */
        selectOnly(i);
        const url = movieUrlForIndex(i);
        const title = item.name + ' · ' + siteDisplayTitle();
        /* 微信内置浏览器：和文章分享同一条通道——复制链接 + 弹出「点右上角 ···」引导浮层。
           微信顶部「分享给朋友」分享的是当前页面地址，所以未播放 / 看的是别的影片时，
           选中该部后地址已同步成 /movie/0X/，再打开引导浮层。 */
        const wechatBridge = window.AnnieShareInWeChat;
        if (typeof wechatBridge === 'function'
            && typeof wechatBridge.isWeChat === 'function'
            && wechatBridge.isWeChat()) {
            wechatBridge(url);
            return;
        }
        /* 其它浏览器优先唤起系统分享面板；不可用或被拒绝时退回复制链接
           （用户主动取消 AbortError 则不处理） */
        const fallback = function () { copyText(url, '视频链接已复制'); };
        if (typeof window.AnnieSystemShare === 'function') {
            if (!window.AnnieSystemShare({ title: title, url: url }, fallback)) fallback();
            return;
        }
        if (typeof navigator.share === 'function') {
            let settled = false;
            try {
                const result = navigator.share({ title: title, url: url });
                if (result && typeof result.then === 'function') {
                    result.then(function () { settled = true; }, function (error) {
                        settled = true;
                        if (error && error.name === 'AbortError') return;
                        fallback();
                    });
                    return;
                }
                settled = true;
            } catch (e) {
                settled = true;
            }
            if (settled) return;
        }
        fallback();
    }

    /* ---------- 观看历史（本地 localStorage，桌面左侧「观看历史」卡读它） ----------
       只存片名 / 进度 / 时长 / 时间，不存任何播放地址；点历史记录按片名回片单找。 */
    function loadHistoryFromStorage() {
        historyLoaded = true;
        movieHistory = [];
        try {
            const raw = JSON.parse(window.localStorage.getItem(HISTORY_KEY) || '[]');
            if (!Array.isArray(raw)) return;
            const seen = {};
            const items = [];
            raw.forEach(function (it) {
                if (!it || typeof it.name !== 'string') return;
                const name = it.name.trim();
                if (!name || seen[name]) return;
                seen[name] = true;
                items.push({
                    name: name,
                    currentTime: Math.max(0, Number(it.currentTime) || 0),
                    duration: Math.max(0, Number(it.duration) || 0),
                    updatedAt: Math.max(0, Number(it.updatedAt) || 0)
                });
            });
            items.sort(function (a, b) { return b.updatedAt - a.updatedAt; });
            movieHistory = items.slice(0, HISTORY_LIMIT);
        } catch (e) {
            movieHistory = [];
        }
    }

    function ensureHistoryLoaded() {
        if (!historyLoaded) loadHistoryFromStorage();
    }

    function getHistory() {
        ensureHistoryLoaded();
        return movieHistory.map(function (it) {
            return {
                name: it.name,
                currentTime: it.currentTime,
                duration: it.duration,
                updatedAt: it.updatedAt
            };
        });
    }

    function saveHistory() {
        try {
            window.localStorage.setItem(HISTORY_KEY, JSON.stringify(movieHistory));
        } catch (e) {}
    }

    function emitHistory() {
        try {
            document.dispatchEvent(new CustomEvent('annie:movie-history', {
                detail: { items: getHistory() }
            }));
        } catch (e) {}
    }

    function upsertHistory(name, currentTime, duration) {
        if (!name) return;
        ensureHistoryLoaded();
        const prev = movieHistory.filter(function (it) { return it.name === name; })[0] || null;
        const cur = Math.max(0, Math.round((Number(currentTime) || 0) * 10) / 10);
        let dur = Math.max(0, Math.round((Number(duration) || 0) * 10) / 10);
        /* 元数据还没到时报上来的 duration 是 0：别把上次已经知道的时长覆盖没 */
        if (!dur && prev && prev.duration > 0) dur = prev.duration;
        /* 刚开始播（播放事件在 currentTime=0 时写一次）：别用 0 把上次进度抹掉，
           否则续播提示和下次进入都拿不到「上次看到哪」；进度真的超过 0.5 秒后再正常覆盖 */
        if (cur < 0.5 && prev && prev.currentTime >= 1) return;
        const entry = { name: name, currentTime: cur, duration: dur, updatedAt: Date.now() };
        movieHistory = [entry].concat(movieHistory.filter(function (it) { return it.name !== name; })).slice(0, HISTORY_LIMIT);
        saveHistory();
        emitHistory();
    }

    function recordHistory(force) {
        ensureHistoryLoaded();
        if (!currentPlayStarted) return;
        const item = currentItem();
        if (!item) return;
        const name = item.name;
        const write = function () {
            historySyncTimer = 0;
            if (!currentPlayStarted && !force) return;
            const dur = video && isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
            const cur = video && isFinite(video.currentTime) && video.currentTime > 0 ? video.currentTime : 0;
            upsertHistory(name, cur, dur);
        };
        if (historySyncTimer) {
            if (!force) return;
            clearTimeout(historySyncTimer);
            historySyncTimer = 0;
        }
        if (force) write();
        else historySyncTimer = window.setTimeout(write, 1000);
    }

    /* ---------- 播放现场（sessionStorage）----------
       同一标签页里页面真的被重载（刷新 / 手机内核退出原生全屏后重建页面）时，
       回来能直接接上刚才那部影片和进度，而不是从头再来。
       SPA 内切视图不走这里（内存里的 suspended 足够，连网络请求都不会有）。 */
    function writePlaybackSession(i, t, playing) {
        sessionSavedAt = Date.now();
        try {
            window.sessionStorage.setItem(PLAYBACK_SESSION_KEY, JSON.stringify({
                i: i,
                t: Math.max(0, Math.round((Number(t) || 0) * 10) / 10),
                playing: !!playing,
                at: sessionSavedAt
            }));
        } catch (e) {}
    }
    function savePlaybackSession(force) {
        if (!mounted || !video || index < 0 || !currentItem()) return;
        if (!video.getAttribute('src') || video.error) return;
        const now = Date.now();
        if (!force && now - sessionSavedAt < 1000) return;
        const cur = isFinite(video.currentTime) ? video.currentTime : 0;
        writePlaybackSession(index, Math.max(cur, pendingResumeAt), !video.paused && !video.ended);
    }
    function clearPlaybackSession() {
        sessionSavedAt = 0;
        try { window.sessionStorage.removeItem(PLAYBACK_SESSION_KEY); } catch (e) {}
    }
    function readPlaybackSession() {
        try {
            const raw = JSON.parse(window.sessionStorage.getItem(PLAYBACK_SESSION_KEY) || 'null');
            if (!raw || typeof raw !== 'object') return null;
            const i = Number(raw.i);
            const t = Number(raw.t);
            const at = Number(raw.at);
            if (!Number.isInteger(i) || i < 0 || i >= playlist.length) return null;
            const now = Date.now();
            if (!Number.isFinite(at) || at > now + 60000 || now - at > PLAYBACK_SESSION_TTL) return null;
            return { i: i, t: Number.isFinite(t) && t > 0 ? t : 0, playing: !!raw.playing };
        } catch (e) {
            return null;
        }
    }

    function clearHistory() {
        ensureHistoryLoaded();
        movieHistory = [];
        clearTimeout(historySyncTimer);
        historySyncTimer = 0;
        saveHistory();
        emitHistory();
        resumeCandidate = null;
        resumePromptDismissed = true;
        hideResumePrompt();
        toast('观看历史已清空');
    }

    /* ---------- 续播提示（有本片历史进度、从头开始播时弹出，位置在进度条左上方） ---------- */
    function findResumeCandidate(name) {
        if (!name) return null;
        ensureHistoryLoaded();
        for (let i = 0; i < movieHistory.length; i += 1) {
            const it = movieHistory[i];
            if (!it || it.name !== name) continue;
            const cur = Number(it.currentTime) || 0;
            const dur = Number(it.duration) || 0;
            if (cur < RESUME_MIN_TIME) return null;
            if (dur > 0 && cur >= dur - RESUME_END_GAP) return null;
            return {
                time: dur > 0 ? Math.min(cur, Math.max(0, dur - 0.5)) : cur,
                duration: dur
            };
        }
        return null;
    }

    function hideResumePrompt() {
        if (!resumePrompt) return;
        clearTimeout(resumeHideTimer);
        clearTimeout(resumeAutoTimer);
        resumeAutoTimer = 0;
        resumePrompt.classList.remove('show');
        if (!resumePrompt.hidden) {
            resumeHideTimer = window.setTimeout(function () {
                if (resumePrompt && !resumePrompt.classList.contains('show')) resumePrompt.hidden = true;
            }, 180);
        }
    }

    function dismissResumePrompt() {
        resumePromptDismissed = true;
        hideResumePrompt();
    }

    function maybeShowResumePrompt() {
        if (!active || !resumePrompt || !resumeCandidate) return;
        if (resumePromptShown || resumePromptDismissed) return;
        if (!video || video.ended) return;
        /* 只从片头起播时提示；已经在历史点附近播放 / 用户先拖过进度就不再打扰 */
        if (video.currentTime > 1.5) return;
        resumePromptShown = true;
        if (resumeTimeEl) resumeTimeEl.textContent = fmtTime(resumeCandidate.time);
        clearTimeout(resumeHideTimer);
        resumePrompt.hidden = false;
        void resumePrompt.offsetWidth;
        resumePrompt.classList.add('show');
        clearTimeout(resumeAutoTimer);
        resumeAutoTimer = window.setTimeout(function () {
            resumeAutoTimer = 0;
            if (active) hideResumePrompt();
        }, RESUME_PROMPT_AUTO_HIDE);
    }

    function resumeFromHistory() {
        if (!resumeCandidate) {
            hideResumePrompt();
            return;
        }
        const dur = video.duration;
        const limit = dur && isFinite(dur) && dur > 0 ? Math.max(0, dur - 0.5) : resumeCandidate.time;
        const target = Math.max(0, Math.min(resumeCandidate.time, limit));
        resumePromptShown = true;
        resumePromptDismissed = true;
        hideResumePrompt();
        try { video.currentTime = target; } catch (e) {}
        try {
            const p = video.play();
            if (p && p.catch) p.catch(function () {});
        } catch (e) {}
        updateProgress();
        showBar();
        scheduleHide(HIDE_DELAY);
        toast('已回到上次观看 ' + fmtTime(target));
    }

    function findIndexByName(name) {
        const target = String(name || '').trim();
        if (!target) return -1;
        for (let i = 0; i < playlist.length; i += 1) {
            if (playlist[i] && playlist[i].name === target) return i;
        }
        return -1;
    }

    function getPlaylist() {
        return playlist.map(function (it, i) {
            return { index: i, name: it.name, desc: it.desc || '' };
        });
    }

    function playByName(name) {
        if (!mounted || !active) return;
        const i = findIndexByName(name);
        if (i < 0) {
            toast('这部视频已经不在片单里了');
            return;
        }
        loadOnly(i, true);
    }

    /* =========================================================
       ⑦-b 电影模块专属二级菜单（全站右键菜单通过
       data-ctx-menu-provider="AnnieMovie" 调这里取菜单项）
       ========================================================= */
    function buildContextMenu(target) {
        if (!mounted || !target || !target.closest) return [];
        const entries = [];
        function add(label, icon, run) {
            entries.push({ label: label, icon: icon, run: run });
        }
        const row = target.closest('#list .item');
        if (row) {
            const i = Number(row.dataset.i);
            const picked = playlist[i];
            if (picked) {
                add('播放这个视频', 'ri-play-line', function () {
                    loadOnly(i, true);
                });
                add('复制视频名称', 'ri-file-copy-line', function () {
                    copyText(picked.name, '视频名称已复制');
                });
                add('复制视频链接', 'ri-link', function () {
                    copyText(movieUrlForIndex(i), '视频链接已复制');
                });
            }
            return entries;
        }
        const item = currentItem();
        if (item) {
            const playing = !video.paused && !video.ended;
            add(playing ? '暂停' : '播放', playing ? 'ri-pause-line' : 'ri-play-line', function () {
                togglePlay();
            });
            if (index > 0) {
                add('上一个视频', 'ri-arrow-left-s-line', function () {
                    loadOnly(index - 1);
                });
            }
            if (index < playlist.length - 1) {
                add('下一个视频', 'ri-arrow-right-s-line', function () {
                    loadOnly(index + 1);
                });
            }
            add('重新加载当前视频', 'ri-refresh-line', function () {
                loadOnly(index);
            });
        }
        add(webFullscreen ? '退出网页全屏' : '网页全屏', 'ri-layout-top-line', function () {
            toggleWebFullscreen();
        });
        add(getFsEl() ? '退出全屏' : '全屏', 'ri-zoom-in-line', function () {
            toggleFull();
        });
        if (item) {
            add('复制视频名称', 'ri-file-copy-line', function () {
                copyText(item.name, '视频名称已复制');
            });
            add('复制视频链接', 'ri-link', function () {
                copyText(movieUrlForIndex(index), '视频链接已复制');
            });
        }
        add('联系我们', 'ri-chat-3-line', function () {
            openContact();
        });
        add(SUBMISSION_PAUSED ? '我要投稿（暂停）' : '我要投稿', 'ri-send-plane-line', function () {
            openSubmission();
        });
        return entries;
    }

    /* =========================================================
       ⑧ 全屏
       ========================================================= */
    function getFsEl() {
        return document.fullscreenElement || document.webkitFullscreenElement || null;
    }
    /* 所有平台（桌面 / 平板 / 手机，含各家内置浏览器与微信）的全屏键都先请求
       浏览器原生全屏（隐藏地址栏、状态栏等一切浏览器外壳）。
       个别内核对元素全屏不可用或直接拒绝时，catch 退回「网页全屏」
       （CSS fixed 铺满视口），同一枚全屏键此时切成退出态，再点即可退出。
       例外：安卓微信（X5 / XWEB 内核）对元素或 <video> 请求原生全屏会被内核
       接管成自带播放器，退出时页面容易重排甚至被重建（控件错位、进度和片源
       丢失），这类环境全屏键继续直接走「网页全屏」，控件和进度都在自己手里；
       鸿蒙 NEXT 微信（ArkWeb）、iOS 微信以及其它浏览器不在此列。 */
    function isAndroidWeChat() {
        const ua = navigator.userAgent || '';
        if (!/Android/i.test(ua)) return false;
        if (/OpenHarmony|HarmonyOS|ArkWeb/i.test(ua)) return false;
        if (/MicroMessenger|Weixin|wxwork/i.test(ua)) return true;
        return !!window.WeixinJSBridge || !!window.__wxjs_environment;
    }
    function prefersWebFullscreen() {
        return isMobile && isAndroidWeChat();
    }
    async function toggleFull() {
        /* 安卓微信（X5/XWEB）：直接走网页全屏（见上） */
        if (prefersWebFullscreen()) {
            toggleWebFullscreen();
            return;
        }
        /* 上次原生全屏被拒、已退回网页全屏：再点全屏键就是退出 */
        if (webFullscreenFallback && !getFsEl()) {
            setWebFullscreen(false);
            return;
        }
        try {
            if (!getFsEl()) {
                if (stage.requestFullscreen) await stage.requestFullscreen();
                else if (stage.webkitRequestFullscreen) stage.webkitRequestFullscreen();
                else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
                else setWebFullscreen(true, { silent: true, fallback: true });
            } else {
                if (document.exitFullscreen) await document.exitFullscreen();
                else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
            }
        } catch (e) {
            /* 原生全屏被拒（部分内置浏览器 / 策略限制）时退回网页全屏，而不是干等着 */
            if (!getFsEl()) setWebFullscreen(true, { silent: true, fallback: true });
            else toast('无法退出全屏，请再试一次');
        }
    }

    /* 出错 / 离开视图 / 开投稿面板前先退全屏：全屏时只能看到全屏元素内部 */
    async function exitFullscreenIfNeeded() {
        if (video && video.webkitDisplayingFullscreen && video.webkitExitFullscreen) {
            try { video.webkitExitFullscreen(); } catch (e) {}
        }

        const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
        if (fsEl) {
            try {
                if (document.exitFullscreen) await document.exitFullscreen();
                else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
            } catch (e) {}

            if (document.fullscreenElement || document.webkitFullscreenElement) {
                await new Promise(function (resolve) {
                    let done = false;
                    const finish = function () { if (done) return; done = true; resolve(); };
                    document.addEventListener('fullscreenchange', finish, { once: true });
                    document.addEventListener('webkitfullscreenchange', finish, { once: true });
                    window.setTimeout(finish, 400);
                });
            }
        }

        if (!document.fullscreenElement && !document.webkitFullscreenElement) {
            if (container) container.classList.remove('in-fullscreen');
            if (btnFull) {
                btnFull.innerHTML = SVG.fsEnter;
                btnFull.title = '全屏 (F)';
                btnFull.setAttribute('aria-label', '全屏');
            }
        }
    }

    /* =========================================================
       ⑧-b 网页全屏：铺满浏览器窗口（盖住页头与选集栏），保留顶部片名条，
       控件仍是画面底部浮层、照旧自动隐藏。Esc 或再点按钮退出；
       桌面由滚动守卫拦滚轮 / 翻页键，触屏才真锁 overflow（见 player.css）。
       ========================================================= */
    function applyWebFullscreenUi(on) {
        webFullscreen = on;
        if (!on) webFullscreenFallback = false;
        if (container) container.classList.toggle('is-web-fullscreen', on);
        if (btnWebFull) {
            btnWebFull.classList.toggle('active', on);
            btnWebFull.setAttribute('aria-pressed', on ? 'true' : 'false');
            btnWebFull.title = on ? '退出网页全屏 (Esc)' : '网页全屏';
            btnWebFull.setAttribute('aria-label', on ? '退出网页全屏' : '网页全屏');
        }
        document.documentElement.classList.toggle('movie-web-fullscreen-open', on);
        document.body.classList.toggle('movie-web-fullscreen-open', on);
        /* 全屏键请求原生全屏被拒、退回网页全屏时，同一枚按钮切成退出态 */
        if (btnFull) {
            const exitOn = getFsEl() === stage || (on && (webFullscreenFallback || prefersWebFullscreen()));
            btnFull.innerHTML = exitOn ? SVG.fsExit : SVG.fsEnter;
            btnFull.title = exitOn ? '退出全屏 (F)' : '全屏 (F)';
            btnFull.setAttribute('aria-label', exitOn ? '退出全屏' : '全屏');
        }
        if (!on && layoutEl) layoutEl.style.removeProperty('--movie-wfs-h');
        scheduleWatermarkLayout();
    }

    function setWebFullscreen(on, opts) {
        on = !!on;
        if (on === webFullscreen) return;
        if (on && !active) return;
        webFullscreenFallback = on && !!(opts && opts.fallback);
        if (on && layoutEl) {
            /* 记下原本高度给版面占位，避免 fixed 后页面高度塌掉、背后突然滚一段 */
            const h = Math.round(layoutEl.getBoundingClientRect().height);
            if (h > 0) layoutEl.style.setProperty('--movie-wfs-h', h + 'px');
        }
        applyWebFullscreenUi(on);
        if (on) {
            showBar();
            scheduleHide(TAP_HIDE_DELAY, true);
            if (!opts || !opts.silent) toast('网页全屏：按 Esc 退出');
        } else {
            showBar();
            scheduleHide(HIDE_DELAY);
        }
    }

    function toggleWebFullscreen() {
        setWebFullscreen(!webFullscreen);
    }

    function clearWebFullscreen() {
        applyWebFullscreenUi(false);
    }

    /* =========================================================
       ⑨ 加载动画 / 中央图标 / 进度条
       ========================================================= */
    /* 加载动画延后 180ms 才淡入：切集 / 拖动 / 缓冲常常几十毫秒就恢复，
       原来立刻 show 再立刻 hide 会闪一下；abort 事件也不再直接关掉加载态
       （loadOnly 换 src 时旧请求的 abort 会把刚打开的加载态提前熄掉）。 */
    let loadingShowTimer = 0;
    function showLoading() {
        if (loadingBox.classList.contains('show') || loadingShowTimer) return;
        loadingShowTimer = window.setTimeout(function () {
            loadingShowTimer = 0;
            if (active) loadingBox.classList.add('show');
        }, LOADING_SHOW_DELAY);
    }
    function hideLoading() {
        clearTimeout(loadingShowTimer);
        loadingShowTimer = 0;
        loadingBox.classList.remove('show');
    }

    function hidePlayIcon() {
        clearTimeout(pauseIconTimer);
        playIcon.classList.remove('persist');
    }
    function showPauseIcon() {
        void playIcon.offsetWidth;
        playIcon.classList.add('persist');
        playIcon.classList.remove('show-pause');
    }

    function updateProgress() {
        const d = video.duration;
        if (!d || !isFinite(d) || d <= 0) {
            progressPlayed.style.width = '0%';
            progressThumb.style.left = '0%';
            timeCurrent.textContent = '00:00';
            timeTotal.textContent = '00:00';
            return;
        }
        const ratio = dragging ? dragRatio : Math.max(0, Math.min(1, video.currentTime / d));
        const pct = (ratio * 100).toFixed(3) + '%';
        progressPlayed.style.width = pct;
        progressThumb.style.left = pct;
        timeCurrent.textContent = fmtTime(ratio * d);
        timeTotal.textContent = fmtTime(d);
    }

    function updateBuffer() {
        const d = video.duration;
        if (!d || !isFinite(d) || d <= 0 || !video.buffered.length) {
            progressBuffer.style.width = '0%';
            return;
        }
        let end = 0;
        try { end = video.buffered.end(video.buffered.length - 1); } catch (e) { end = 0; }
        const ratio = Math.max(0, Math.min(1, end / d));
        progressBuffer.style.width = (ratio * 100).toFixed(3) + '%';
    }

    function ratioFromEvent(e) {
        const rect = progressBar.getBoundingClientRect();
        if (rect.width <= 0) return 0;
        return Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    }
    function seekTo(ratio) {
        const d = video.duration;
        if (!d || !isFinite(d) || d <= 0) return;
        dragRatio = ratio;
        try { video.currentTime = ratio * d; } catch (e) {}
        updateProgress();
    }

    /* =========================================================
       ⑩ 播放速度 / 音量 / 播放暂停
       ========================================================= */
    function setRate(rate, silent) {
        rate = Number(rate);
        if (!isFinite(rate) || rate <= 0) rate = 1;
        currentRate = rate;
        video.playbackRate = rate;

        btnSpeed.textContent = (rate === 1 ? '1.0X' : rate + 'X');
        btnSpeed.classList.toggle('active', rate !== 1 || speedPanelOpen);

        Array.from(speedMenu.children).forEach(function (b) {
            const r = Number(b.dataset.rate);
            b.classList.toggle('active', Math.abs(r - rate) < 0.001);
        });

        if (!silent && rate !== 1) toast('播放速度 ' + btnSpeed.textContent);
    }
    function setSpeedPanel(open) {
        speedPanelOpen = open;
        speedBox.classList.toggle('open', open);
        btnSpeed.classList.toggle('active', open || currentRate !== 1);
        if (open) { showBar(); clearTimeout(barTimer); }
        else { scheduleHide(400); }
    }

    function paintVolume() {
        const v = video.muted ? 0 : video.volume;
        const pct = Math.round(v * 100);
        volRange.value = pct;
        volRange.style.setProperty('--v', pct + '%');

        if (v <= 0.001)      btnMute.innerHTML = SVG.mute;
        else if (v < 0.5)    btnMute.innerHTML = SVG.volLow;
        else                 btnMute.innerHTML = SVG.volHigh;

        btnMute.title = v <= 0.001 ? '取消静音' : '静音';
    }
    function applyVolume(v, fromUser) {
        v = Math.max(0, Math.min(1, v));
        video.muted = v <= 0.001;
        try { video.volume = v; } catch (e) {}
        if (fromUser && !volWarned && v > 0.001) {
            if (Math.abs(video.volume - v) > 0.05) {
                volWarned = true;
                toast('当前设备不支持网页调节音量，请用设备音量键');
            }
        }
        paintVolume();
    }
    function setVolPanel(open) {
        volPanelOpen = open;
        volBox.classList.toggle('open', open);
        if (open) { showBar(); clearTimeout(barTimer); }
        else { scheduleHide(400); }
    }

    function togglePlay() {
        if (index < 0) {
            toast('请选择视频后播放');
            return;
        }
        /* 仅选中（例如点过分享）还没挂片源：这时点播放才真正加载 */
        if (!video.getAttribute('src')) {
            loadOnly(index, true);
            return;
        }
        if (video.paused) video.play().catch(function () {});
        else video.pause();
    }
    function updatePlayBtn() {
        btnPlay.innerHTML = video.paused ? SVG.play : SVG.pause;
    }

    /* =========================================================
       ⑪ 列表 / 抽屉 / 加载视频
       ========================================================= */
    /* 每条影片的独立地址：/movie/01/、/movie/02/……（序号从 1 开始、两位补零，
       和 tools/build-posts.js 生成的静态页目录一一对应）。 */
    function movieSlugForIndex(i) {
        return String(i + 1).padStart(2, '0');
    }
    function movieUrlForIndex(i) {
        try {
            return new URL('movie/' + movieSlugForIndex(i) + '/', baseUrl || new URL('./', window.location.href).href).href;
        } catch (e) {
            return 'movie/' + movieSlugForIndex(i) + '/';
        }
    }
    /* 地址栏是 /movie/<序号>/ 就返回对应的片单下标（从 0 开始），否则 -1 */
    function readIndexFromMoviePath() {
        const matched = /\/movie\/(\d+)\/?$/.exec(window.location.pathname);
        if (!matched) return -1;
        const i = parseInt(matched[1], 10) - 1;
        return (Number.isFinite(i) && i >= 0 && i < playlist.length) ? i : -1;
    }
    function siteDisplayTitle() {
        const meta = document.querySelector('meta[property="og:site_name"]');
        const name = meta && meta.getAttribute('content');
        return name || 'Annie · 个人博客';
    }
    /* 标签页标题跟着当前影片走：和静态页 /movie/01/ 的 <title> 保持同一格式 */
    function setMovieDocumentTitle(i) {
        const base = siteDisplayTitle();
        const name = (i >= 0 && playlist[i] && playlist[i].name) ? playlist[i].name + ' · 电影' : '电影';
        document.title = name + ' · ' + base;
    }
    /* 切到 / 自动播到哪一部，地址栏就跟到哪一部（replaceState 不额外压历史记录） */
    function syncMovieUrl(i) {
        if (i < 0 || i >= playlist.length || !baseUrl) return;
        setMovieDocumentTitle(i);
        try {
            const next = new URL('movie/' + movieSlugForIndex(i) + '/', baseUrl);
            const target = next.pathname + next.search;
            if (target !== window.location.pathname + window.location.search) {
                history.replaceState(history.state, '', target);
            }
        } catch (e) {}
    }

    function renderList() {
        listEl.innerHTML = '';
        if (listCount) listCount.textContent = '共 ' + playlist.length + ' 部';
        if (!playlist.length) {
            listEl.appendChild(el('li', 'empty', '没有视频可播放'));
            return;
        }
        ensureHistoryLoaded();
        const historyByName = {};
        movieHistory.forEach(function (it) { historyByName[it.name] = it; });

        playlist.forEach(function (item, i) {
            const active = i === index;
            /* 整行保持 .item 样式与右键菜单识别；链接只包封面 + 片名（真链接，
               右键 / 中键可开新标签），右侧独立放一枚分享按钮，
               避免按钮嵌在 <a> 里点分享时顺手触发跳转 */
            const li = el('li', 'item' + (active ? ' active' : ''));
            li.dataset.i = i;
            const link = el('a', 'item-main');
            link.href = movieUrlForIndex(i);

            /* 封面位：没有海报图，用片名首字 + 序号做成海报卡，悬停 / 当前集显示播放键
               （版式参考视频站选集的「缩略图 + 片名」，不引入外部图片） */
            const cover = el('span', 'item-cover');
            cover.setAttribute('aria-hidden', 'true');
            const chars = Array.from(String(item.name || '').trim());
            cover.appendChild(el('span', 'item-cover-ch', chars[0] || '片'));
            cover.appendChild(el('span', 'item-cover-idx', String(i + 1).padStart(2, '0')));
            const coverPlay = el('span', 'item-cover-play');
            coverPlay.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
            cover.appendChild(coverPlay);
            link.appendChild(cover);

            const meta = el('div', 'meta');
            meta.appendChild(el('span', 'nm', item.name));
            let sub;
            if (active) {
                sub = video && !video.paused && !video.ended ? '正在播放' : '已暂停';
            } else if (historyByName[item.name] && historyByName[item.name].currentTime > 0) {
                sub = '上次看到 ' + fmtTime(historyByName[item.name].currentTime);
            } else {
                sub = '第 ' + (i + 1) + ' 部';
            }
            meta.appendChild(el('span', 'sub', sub));
            link.appendChild(meta);
            li.appendChild(link);

            const shareBtn = el('button', 'item-share');
            shareBtn.type = 'button';
            shareBtn.dataset.shareI = i;
            shareBtn.title = '分享视频';
            shareBtn.setAttribute('aria-label', '分享「' + (item.name || '') + '」');
            shareBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="2.4"/><circle cx="6" cy="12" r="2.4"/><circle cx="18" cy="19" r="2.4"/><path d="m8.1 10.8 7.8-4.5"/><path d="m8.1 13.2 7.8 4.5"/></svg>';
            li.appendChild(shareBtn);

            listEl.appendChild(li);
        });
    }

    /* 侧栏（选集）开关：只切类名，实际布局在 css 的 .movie-layout.is-list-collapsed */
    function setPanelState(open) {
        panel.classList.toggle('open', open);
        if (layoutEl) layoutEl.classList.toggle('is-list-collapsed', !open);
    }
    function setPanel(open) {
        setPanelState(open);
        if (open) { showBar(); hideOverlay(); }
        else { scheduleHide(400); }
    }
    /* 窄屏（上下叠放）里点开选集时，把侧栏滚进视口 */
    function revealSide() {
        if (!panel || window.innerWidth > 900) return;
        const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        try { panel.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'nearest' }); } catch (e) {}
    }

    function showBar() {
        clearTimeout(barTimer);
        bar.classList.add('show');
    }
    function scheduleHide(delay, exact) {
        clearTimeout(barTimer);
        /* 选集栏常驻在右侧、不再盖住画面，所以它开着也照常自动隐藏功能栏；
           只有倍速 / 音量弹层开着、或正在拖进度时暂停隐藏 */
        if (volPanelOpen || speedPanelOpen) return;
        if (dragging) return;
        const actualDelay = exact ? delay : (isMobile ? MOBILE_HIDE_DELAY : delay);
        barTimer = setTimeout(function () { bar.classList.remove('show'); }, actualDelay);
    }
    function isNearBar(e) {
        if (!e) return false;
        if (e.target && bar.contains(e.target)) return true;
        const rect = bar.getBoundingClientRect();
        if (rect.height <= 0) return false;
        return e.clientY >= rect.top - 40;
    }

    /* 仅选中第 i 部（分享入口用）：切列表高亮 / 侧栏信息 / 地址与标题，
       但**不挂片源、不请求视频数据**。原来若正在播放 / 加载旧片，先停掉并清空画面
       （removeAttribute + load 只是卸载旧源，不会去拉新数据）；之后用户主动点播放
       再由 togglePlay 走 loadOnly(index, true) 真正加载。 */
    function selectOnly(i) {
        if (i < 0 || i >= playlist.length) return;
        if (i === index) {
            syncMovieUrl(i);
            return;
        }
        if (currentPlayStarted) recordHistory(true);
        clearTimeout(historySyncTimer);
        historySyncTimer = 0;
        currentPlayStarted = false;
        clearLoadFallback();
        index = i;
        syncMovieUrl(i);

        sourceReady = false;
        sourceRefreshCount = 0;
        refreshingSource = false;
        pictureReady = false;
        scheduleWatermarkLayout();
        if (pendingRefreshMeta) {
            video.removeEventListener('loadedmetadata', pendingRefreshMeta);
            pendingRefreshMeta = null;
        }
        lastKnownTime = 0;
        lastWasPlaying = false;
        loadStartedAt = 0;

        resumePromptShown = false;
        resumePromptDismissed = false;
        resumeCandidate = null;
        hideResumePrompt();

        switching = true;
        try { video.pause(); } catch (e) {}
        video.removeAttribute('src');
        try { video.load(); } catch (e) {}
        switching = false;
        loadToken += 1;
        pendingResumeAt = 0;
        clearPlaybackSession();

        resetPictureWatch();
        progressPlayed.style.width = '0%';
        progressBuffer.style.width = '0%';
        progressThumb.style.left = '0%';
        timeCurrent.textContent = '00:00';
        timeTotal.textContent = '00:00';

        hideOverlay();
        hideLoading();
        updatePlayBtn();
        renderList();
        updateNowPlaying();
        showPauseIcon();
    }

    /* 载入第 i 部（不自动起播）。autoplay 为 true 时（选集点击、桌面片单 / 观看历史这类
       「点片即播」入口）挂上地址后在同一轮调用 play() 直接开播：必须在用户手势里同步调用，
       iOS Safari 才认；被浏览器自动播放策略拦下时退回「只加载 + 中央播放图标」，和普通载入一致。
       startTime 可选：从指定秒数接着看（页面重载 / 内核重建后按播放现场恢复时用，
       元数据一到先跳到该进度再起播，不闪片头）。 */
    function loadOnly(i, autoplay, startTime) {
        if (i < 0 || i >= playlist.length) return;
        const wantPlay = autoplay === true;
        const rawStart = Number(startTime);
        const resumeAt = Number.isFinite(rawStart) && rawStart > 0 ? rawStart : 0;
        const token = ++loadToken;
        pendingResumeAt = resumeAt;
        if (currentPlayStarted) recordHistory(true);
        clearTimeout(historySyncTimer);
        historySyncTimer = 0;
        currentPlayStarted = false;
        index = i;
        const item = playlist[i];
        syncMovieUrl(i);
        writePlaybackSession(i, resumeAt, wantPlay);

        sourceReady = false;
        sourceRefreshCount = 0;
        refreshingSource = false;
        pictureReady = false;
        scheduleWatermarkLayout();
        if (pendingRefreshMeta) {
            video.removeEventListener('loadedmetadata', pendingRefreshMeta);
            pendingRefreshMeta = null;
        }
        lastKnownTime = 0;
        lastWasPlaying = false;

        resumePromptShown = false;
        resumePromptDismissed = false;
        resumeCandidate = findResumeCandidate(item.name);
        hideResumePrompt();

        renderList();
        resetPictureWatch();
        updateNowPlaying();

        hideOverlay();
        hidePlayIcon();
        clearTimeout(pauseIconTimer);

        showLoading();

        /* 换 src 一次到位：不再先 removeAttribute + load() 再挂新地址，
           避免空源帧 / 额外 abort 让画面闪一下 */
        switching = true;
        try { video.pause(); } catch (e) {}

        progressPlayed.style.width = '0%';
        progressBuffer.style.width = '0%';
        progressThumb.style.left = '0%';
        timeCurrent.textContent = '00:00';
        timeTotal.textContent = '00:00';

        loadStartedAt = Date.now();
        video.src = toPlayableUrl(item.url, Date.now());
        try { video.playbackRate = currentRate; } catch (e) {}
        try { video.load(); } catch (e) {}
        if (!wantPlay) { try { video.pause(); } catch (e) {} }
        switching = false;
        armLoadFallback();

        updatePlayBtn();

        const onMeta = function () {
            video.removeEventListener('loadedmetadata', onMeta);
            /* 这一轮片源已经被更新的 loadOnly / selectOnly 顶掉：别再碰新片源的进度和播放状态 */
            if (token !== loadToken) return;
            if (resumeAt > 0) {
                const dur = video.duration;
                const target = dur && isFinite(dur) && dur > 0
                    ? Math.min(resumeAt, Math.max(0, dur - 0.5))
                    : resumeAt;
                try { video.currentTime = target; } catch (e) {}
                pendingResumeAt = 0;
                savePlaybackSession(true);
            }
            if (!wantPlay && !video.paused) {
                try { video.pause(); } catch (e) {}
            }
            updateProgress();
            updateBuffer();
            if (!wantPlay) {
                setTimeout(function () {
                    if (active && video.paused) showPauseIcon();
                }, 60);
            }
        };
        video.addEventListener('loadedmetadata', onMeta);

        if (wantPlay) {
            const fallBackToPaused = function () {
                try { video.pause(); } catch (e) {}
                updatePlayBtn();
                setTimeout(function () {
                    if (active && video.paused) showPauseIcon();
                }, 60);
            };
            const startPlay = function () {
                try {
                    const p = video.play();
                    if (p && typeof p.then === 'function') {
                        p.catch(function (err) {
                            /* 连续点别的影片 / 切走视图导致的 AbortError 不算被拦，保持静默 */
                            if (err && err.name === 'AbortError') return;
                            fallBackToPaused();
                        });
                    }
                } catch (e) {
                    fallBackToPaused();
                }
            };
            if (resumeAt > 0) {
                /* 从上次进度续播：等 onMeta 先把 currentTime 拨过去，再起播 */
                video.addEventListener('loadedmetadata', function onResumeMeta() {
                    video.removeEventListener('loadedmetadata', onResumeMeta);
                    if (token !== loadToken) return;
                    startPlay();
                });
            } else {
                startPlay();
            }
        }
    }

    /* =========================================================
       ⑫ 进入 / 离开视图
       ========================================================= */
    function detectMobile() {
        const ua = navigator.userAgent || '';
        if (/android|iphone|ipod|ipad|blackberry|iemobile|opera mini|mobile|windows phone|webos|kindle|silk/i.test(ua)) return true;
        if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return true;
        if (window.innerWidth <= 768) return true;
        return false;
    }
    function applyMobileMode() {
        isMobile = detectMobile();
        if (container) container.classList.toggle('is-mobile', isMobile);
    }

    /* 播放器画面高度：统一交给 CSS 的 16:9（选集栏已移到画面右侧 / 下方，
       不再需要把画面撑满一屏去容纳片单抽屉）；这里只负责清掉旧内联高度。 */
    function sizeMovieFrame() {
        if (!stage) return;
        if (stage.style.height) stage.style.height = '';
    }

    /* 水印只贴在视频实际画面的左上角：按 videoWidth/videoHeight 与当前 object-fit
       算出可见画面矩形（contain 扣掉播放器黑边；cover 取元素框内的可见部分），
       再扣掉片源自带黑边（videos.js 的 crop，按源画面占比），相对 #stage 定位；
       画面太窄时等比缩小，保证不越出画面。没有画面时隐藏。 */
    let watermarkRaf = 0;
    const WATERMARK_ID = 'watermark';
    const WATERMARK_TEXT = 'RH STUDIO·VIDEO';
    let watermarkObserver = null;
    let watermarkUpdating = false;
    const watermarkState = { left: null, top: null, scale: null, visible: false };
    function cropFraction(crop, key) {
        if (!crop) return 0;
        const n = Number(crop[key]);
        return Number.isFinite(n) && n > 0 ? Math.min(0.45, n) : 0;
    }
    /* 把受控的水印状态写回元素，并丢掉这次写入产生的 mutation 记录 */
    function applyWatermarkState() {
        if (!watermark) return;
        watermarkUpdating = true;
        if (watermarkState.left !== null) watermark.style.setProperty('--wm-left', watermarkState.left);
        if (watermarkState.top !== null) watermark.style.setProperty('--wm-top', watermarkState.top);
        if (watermarkState.scale !== null) watermark.style.setProperty('--wm-scale', watermarkState.scale);
        watermark.classList.toggle('is-visible', watermarkState.visible);
        watermarkUpdating = false;
        if (watermarkObserver) watermarkObserver.takeRecords();
    }
    /* 水印被删除 / 改文案 / 改样式 / 加属性 / 换 id 时恢复原样 */
    function restoreWatermark() {
        if (!stage) return;
        if (!watermark) {
            watermark = document.createElement('div');
            watermark.id = WATERMARK_ID;
        }
        watermarkUpdating = true;
        Array.from(watermark.attributes).forEach(function (attr) {
            if (attr.name !== 'id') watermark.removeAttribute(attr.name);
        });
        watermark.id = WATERMARK_ID;
        if (watermark.textContent !== WATERMARK_TEXT) watermark.textContent = WATERMARK_TEXT;
        watermark.className = watermarkState.visible ? 'is-visible' : '';
        if (watermarkState.left !== null) watermark.style.setProperty('--wm-left', watermarkState.left);
        if (watermarkState.top !== null) watermark.style.setProperty('--wm-top', watermarkState.top);
        if (watermarkState.scale !== null) watermark.style.setProperty('--wm-scale', watermarkState.scale);
        stage.querySelectorAll('[id="' + WATERMARK_ID + '"]').forEach(function (node) {
            if (node !== watermark) node.remove();
        });
        if (watermark.parentNode !== stage) {
            const anchor = stage.querySelector('#loadingBox');
            if (anchor && anchor.parentNode === stage) stage.insertBefore(watermark, anchor);
            else stage.appendChild(watermark);
        }
        watermarkUpdating = false;
        if (watermarkObserver) watermarkObserver.takeRecords();
    }
    function isWatermarkIntact() {
        if (!watermark || !stage) return false;
        if (!watermark.isConnected || watermark.parentNode !== stage) return false;
        if (watermark.id !== WATERMARK_ID) return false;
        if (watermark.textContent !== WATERMARK_TEXT) return false;
        if (watermark.children.length) return false;
        if (watermark.className !== (watermarkState.visible ? 'is-visible' : '')) return false;
        const attrs = watermark.attributes;
        for (let i = 0; i < attrs.length; i += 1) {
            const name = attrs[i].name;
            if (name !== 'id' && name !== 'class' && name !== 'style') return false;
        }
        const expected = [];
        if (watermarkState.left !== null) expected.push(['--wm-left', watermarkState.left]);
        if (watermarkState.top !== null) expected.push(['--wm-top', watermarkState.top]);
        if (watermarkState.scale !== null) expected.push(['--wm-scale', watermarkState.scale]);
        if (watermark.style.length !== expected.length) return false;
        for (let j = 0; j < expected.length; j += 1) {
            if (watermark.style.getPropertyValue(expected[j][0]) !== expected[j][1]) return false;
        }
        const list = stage.querySelectorAll('[id="' + WATERMARK_ID + '"]');
        return list.length === 1 && list[0] === watermark;
    }
    function guardWatermark() {
        if (watermarkUpdating || !watermark || !stage) return;
        if (isWatermarkIntact()) return;
        restoreWatermark();
    }
    function setupWatermarkGuard() {
        if (watermarkObserver || !stage || !watermark) return;
        watermarkObserver = new MutationObserver(guardWatermark);
        /* 盯住电影视图容器（含 stage）：移除、改属性、改文字都能收到 */
        watermarkObserver.observe(container || stage, {
            childList: true,
            subtree: true,
            attributes: true,
            characterData: true
        });
    }
    function layoutWatermark() {
        watermarkRaf = 0;
        if (!watermark || !video || !stage) return;
        const vw = video.videoWidth || 0;
        const vh = video.videoHeight || 0;
        let show = false;
        if (active && pictureReady && vw > 0 && vh > 0) {
            const fr = stage.getBoundingClientRect();
            const vr = video.getBoundingClientRect();
            if (fr.width > 0 && fr.height > 0 && vr.width > 0 && vr.height > 0) {
                const fit = (window.getComputedStyle(video).objectFit || 'contain').toLowerCase();
                let dw = vr.width;
                let dh = vr.height;
                if (fit !== 'fill') {
                    const scale = fit === 'cover'
                        ? Math.max(vr.width / vw, vr.height / vh)
                        : Math.min(vr.width / vw, vr.height / vh);
                    dw = vw * scale;
                    dh = vh * scale;
                }
                const dx = vr.left + (vr.width - dw) / 2;
                const dy = vr.top + (vr.height - dh) / 2;
                /* 片源自带黑边（如 2.39:1 压在 16:9 画布里）：先按 crop 收掉，再与元素框取交集 */
                const currentItem = index >= 0 ? playlist[index] : null;
                const crop = currentItem && currentItem.crop ? currentItem.crop : null;
                const picLeft = dx + dw * cropFraction(crop, 'left');
                const picRight = dx + dw * (1 - cropFraction(crop, 'right'));
                const picTop = dy + dh * cropFraction(crop, 'top');
                const picBottom = dy + dh * (1 - cropFraction(crop, 'bottom'));
                /* 画面矩形 ∩ video 元素框：contain 得到完整画面，cover 得到可见画面 */
                const left = Math.max(vr.left, picLeft);
                const top = Math.max(vr.top, picTop);
                const right = Math.min(vr.right, picRight);
                const bottom = Math.min(vr.bottom, picBottom);
                const pw = right - left;
                const ph = bottom - top;
                if (pw > 0 && ph > 0) {
                    /* 水印按可见画面宽度等比缩放：桌面 / 手机 / 全屏 / 网页全屏下
                       占画面的比例一致；内边距也一起缩放。画面太窄时再兜底不超出画面。 */
                    const sizeRatio = pw / WATERMARK_BASE_WIDTH;
                    const insetX = 30 * sizeRatio;
                    const insetY = 20 * sizeRatio;
                    const textW = watermark.offsetWidth || 0;
                    const maxW = pw - insetX * 2;
                    const fitScale = textW > 0 && maxW > 0
                        ? Math.min(sizeRatio, maxW / textW)
                        : sizeRatio;
                    watermarkState.left = (left - fr.left + insetX).toFixed(2) + 'px';
                    watermarkState.top = (top - fr.top + insetY).toFixed(2) + 'px';
                    watermarkState.scale = fitScale.toFixed(3);
                    show = true;
                }
            }
        }
        watermarkState.visible = show;
        applyWatermarkState();
    }
    function scheduleWatermarkLayout() {
        if (watermarkRaf) return;
        if (typeof window.requestAnimationFrame === 'function') {
            watermarkRaf = window.requestAnimationFrame(layoutWatermark);
        } else {
            layoutWatermark();
        }
    }

    /* 每次进入电影视图都回到「刚打开播放器」的状态（和以前每次重进都重载 iframe 一致）：
       片单展开、没有选中视频、中央播放图标留着。 */
    function resetPlayer() {
        exitFullscreenIfNeeded();
        clearWebFullscreen();
        clearLoadFallback();
        clearTimeout(barTimer);
        clearTimeout(toastTimer);
        clearTimeout(pauseIconTimer);
        clearTimeout(tapTimer);
        clearTimeout(overlayHideTimer);
        clearTimeout(stateEmitTimer);
        stateEmitTimer = 0;
        clearTimeout(historySyncTimer);
        historySyncTimer = 0;
        pictureReady = false;
        scheduleWatermarkLayout();
        currentPlayStarted = false;
        sourceReady = false;
        sourceRefreshCount = 0;
        refreshingSource = false;
        if (pendingRefreshMeta) {
            video.removeEventListener('loadedmetadata', pendingRefreshMeta);
            pendingRefreshMeta = null;
        }
        lastKnownTime = 0;
        lastWasPlaying = false;
        resetPictureWatch();

        switching = false;
        dragging = false;
        index = -1;
        loadStartedAt = 0;
        pendingResumeAt = 0;
        loadToken += 1;
        resumeCandidate = null;
        resumePromptShown = false;
        resumePromptDismissed = false;
        hideResumePrompt();
        lastTapTime = 0;
        progressBar.classList.remove('dragging');
        volPanelOpen = false;
        speedPanelOpen = false;
        volBox.classList.remove('open');
        speedBox.classList.remove('open');

        try { video.pause(); } catch (e) {}
        video.removeAttribute('src');
        try { video.load(); } catch (e) {}

        progressPlayed.style.width = '0%';
        progressBuffer.style.width = '0%';
        progressThumb.style.left = '0%';
        timeCurrent.textContent = '00:00';
        timeTotal.textContent = '00:00';

        hideOverlay();
        hidePlayIcon();
        hideLoading();
        updatePlayBtn();
        paintVolume();
        setRate(1, true);
        btnFull.innerHTML = SVG.fsEnter;
        btnFull.title = '全屏 (F)';
        if (toastEl) toastEl.classList.remove('show');
        const sideScroll = panel.querySelector('.movie-side-scroll');
        if (sideScroll) sideScroll.scrollTop = 0;
        renderList();
        updateNowPlaying();
        setMovieDocumentTitle(-1);

        if (playlist.length) {
            /* 两端都自动展开选集；没有加载任何影片时画面是黑的，
               把中央播放按钮留住，背后才看得出「这里原本是一个播放器」。 */
            setPanel(true);
            playIcon.classList.add('persist');
            barTimer = setTimeout(function () {
                if (!active) return;
                showBar();
                scheduleHide(2600);
            }, 400);
        } else {
            setPanelState(true);
            playIcon.classList.remove('persist');
            showNoVideoOverlay();
        }
    }

    /* 从内存挂起状态回到电影页：片源、进度、缓冲、倍速、音量、选集高亮都还在，
       这里只刷新界面状态，不碰 video.src / load()。 */
    function resumeFromSuspend(resume) {
        /* 标题 / 地址栏同步回当前影片（离开电影页时被换成了其它视图的标题与路径） */
        syncMovieUrl(index);
        setPanelState(true);
        sizeMovieFrame();
        measureDescOverflow();
        hideOverlay();
        hideLoading();
        hideResumePrompt();
        renderList();
        updateNowPlaying();
        updateProgress();
        updateBuffer();
        updatePlayBtn();
        paintVolume();
        const fsOn = getFsEl() === stage;
        btnFull.innerHTML = fsOn ? SVG.fsExit : SVG.fsEnter;
        btnFull.title = fsOn ? '退出全屏 (F)' : '全屏 (F)';
        scheduleWatermarkLayout();
        if (resume && !video.ended) {
            const fallBackToPaused = function () {
                if (!active) return;
                updateNowPlaying();
                updatePlayBtn();
                showPauseIcon();
            };
            try {
                const p = video.play();
                if (p && typeof p.then === 'function') {
                    p.catch(function (err) {
                        if (err && err.name === 'AbortError') return;
                        fallBackToPaused();
                    });
                }
            } catch (e) {
                fallBackToPaused();
            }
        } else {
            showPauseIcon();
            maybeShowResumePrompt();
        }
        showBar();
        scheduleHide(2600);
    }

    function show() {
        if (!mounted) return;
        active = true;
        document.documentElement.classList.add('movie-view-open');
        applyMobileMode();
        /* 从 /movie/01/ 这种影片链接进来时，载入对应那部（先暂停，等用户点播放） */
        const initialIndex = readIndexFromMoviePath();

        /* 从导航栏切走再回来：片源和进度还在内存里，直接续上——不重新挂 src、
           不重新 load、不重新缓冲。只有地址指向另一部影片时才重新载入。 */
        if (suspended && index >= 0 && video.getAttribute('src') && !video.error
            && (initialIndex < 0 || initialIndex === index)) {
            const resume = resumeOnShow;
            suspended = false;
            resumeOnShow = false;
            resumeFromSuspend(resume);
            return;
        }

        suspended = false;
        resumeOnShow = false;
        resetPlayer();

        /* 同一标签页里页面被刷新 / 被手机内核重载过：按离开前的播放现场接着来，
           不从头开始（例如部分手机微信退出原生全屏会重建页面）。 */
        const saved = readPlaybackSession();
        if (saved && (initialIndex < 0 || initialIndex === saved.i)) {
            loadOnly(saved.i, saved.playing, saved.t);
        } else {
            clearPlaybackSession();
            if (initialIndex >= 0) loadOnly(initialIndex, false);
        }
        sizeMovieFrame();
        measureDescOverflow();
    }

    function hide() {
        const hasSource = !!(index >= 0 && video && video.getAttribute('src') && !video.error);
        const wasPlaying = hasSource && !video.paused && !video.ended;
        const leavingTime = hasSource && isFinite(video.currentTime) ? video.currentTime : 0;
        recordHistory(true);
        active = false;
        document.documentElement.classList.remove('movie-view-open');
        scheduleWatermarkLayout();
        closeSubmission(true, true);
        closeContact(true, true);
        clearLoadFallback();
        clearTimeout(barTimer);
        clearTimeout(toastTimer);
        clearTimeout(pauseIconTimer);
        clearTimeout(tapTimer);
        clearTimeout(overlayHideTimer);
        clearTimeout(noPictureTimer);
        clearTimeout(stateEmitTimer);
        clearTimeout(historySyncTimer);
        noPictureTimer = 0;
        stateEmitTimer = 0;
        historySyncTimer = 0;
        dragging = false;
        progressBar.classList.remove('dragging');
        volPanelOpen = false;
        speedPanelOpen = false;
        volBox.classList.remove('open');
        speedBox.classList.remove('open');
        hideResumePrompt();
        document.removeEventListener('keydown', onErrorKeydown, true);
        document.documentElement.classList.remove('movie-error-open');
        document.body.classList.remove('movie-error-open');
        overlay.classList.remove('is-open');
        overlay.hidden = true;
        bar.classList.remove('show');
        hideLoading();
        hidePlayIcon();
        exitFullscreenIfNeeded();
        clearWebFullscreen();
        if (toastEl) toastEl.classList.remove('show');

        /* 片源已经挂好（在看 / 暂停中）：只暂停，**不卸载**。
           片源、缓冲、进度、倍速、音量、选集高亮与侧栏简介全部原样留着，
           从导航栏切回电影页时 show() 直接接着用（离开前在播就自动续播），
           不再重新加载、不再从头缓冲。 */
        if (hasSource) {
            suspended = true;
            resumeOnShow = wasPlaying;
            try { video.pause(); } catch (e) {}
            writePlaybackSession(index, leavingTime, resumeOnShow);
            lastWasPlaying = false;
            if (currentPlayStarted) recordHistory(true);
            updateNowPlaying();
            updatePlayBtn();
            return;
        }

        /* 还没挂片源（刚进视图 / 只点了分享选中 / 片源报错）：回到「刚打开播放器」
           的空状态，下次进来重新走初始流程 */
        suspended = false;
        resumeOnShow = false;
        clearPlaybackSession();
        pendingResumeAt = 0;
        currentPlayStarted = false;
        sourceReady = false;
        sourceRefreshCount = 0;
        refreshingSource = false;
        if (pendingRefreshMeta) {
            video.removeEventListener('loadedmetadata', pendingRefreshMeta);
            pendingRefreshMeta = null;
        }
        lastKnownTime = 0;
        lastWasPlaying = false;
        resumeCandidate = null;
        resumePromptShown = false;
        resumePromptDismissed = false;
        pictureReady = false;
        setPanelState(false);
        try { video.pause(); } catch (e) {}
        video.removeAttribute('src');
        try { video.load(); } catch (e) {}
        index = -1;
        switching = false;
        loadStartedAt = 0;
        loadToken += 1;
        resetPictureWatch();
        updateNowPlaying();
    }

    /* =========================================================
       ⑬ 投稿浮窗
       和「联系我们」共用一套容器语言：桌面居中面板、手机底部抽屉、
       加载时铺表单骨架；iframe 装 submission.html?embedded=1（首次才建），
       只带 embedded=1，不带当前在放的电影。点击遮罩 / 标题栏 / 留白
       （任意非表单处）、按 Esc、点右上角 × 或浏览器返回都能关。
       ========================================================= */
    function isSubmissionMessageFromPage(event) {
        return event.origin === window.location.origin
            || (window.location.protocol === 'file:' && event.origin === 'null');
    }

    function mountSubmissionFrame() {
        if (!submissionFrame) return;
        if (!submissionFrame._movieBound) {
            submissionFrame._movieBound = true;
            submissionFrame.addEventListener('load', function () {
                /* 骨架和 iframe 同一帧切换；等 60ms 让框里把内容高度报上来 */
                window.setTimeout(function () {
                    if (submissionLoading) submissionLoading.hidden = true;
                    submissionFrame.classList.add('is-ready');
                }, 60);
                syncFrameTheme(submissionFrame);
            });
        }
        const url = new URL(SUBMIT_PAGE, baseUrl);
        url.searchParams.set('embedded', '1');
        if (submissionUrl !== url.href) {
            submissionUrl = url.href;
            submissionFrame.src = submissionUrl;
        } else {
            syncFrameTheme(submissionFrame);
        }
    }

    function submissionFocusables() {
        const nodes = submissionPanel.querySelectorAll('button, iframe, a[href], input, textarea, select, [tabindex]:not([tabindex="-1"])');
        return Array.prototype.filter.call(nodes, function (el) {
            return !el.disabled && el.offsetParent !== null;
        });
    }

    function onSubmissionKeydown(event) {
        if (event.key === 'Escape') {
            event.preventDefault();
            closeSubmission(false, false);
            return;
        }
        if (event.key !== 'Tab') return;
        const list = submissionFocusables();
        if (!list.length) return;
        const first = list[0];
        const last = list[list.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    }

    async function openSubmission() {
        if (submissionOpen) return;
        /* 暂停期间（上游服务调整）：入口只弹提示，不挂载投稿 iframe */
        if (SUBMISSION_PAUSED) {
            toast(SUBMISSION_PAUSED_TEXT);
            return;
        }
        if (!submissionModal) return;
        await exitFullscreenIfNeeded();
        if (!active) return;
        if (contactOpen) closeContact(true, true);

        submissionOpen = true;
        mountSubmissionFrame();
        submissionModal.hidden = false;
        submissionModal.classList.remove('is-closing');
        document.documentElement.classList.add('movie-contact-open');
        document.body.classList.add('movie-contact-open');

        /* 压一条历史记录：手机返回键先关浮窗，不离开电影页。
           状态里必须带 annieView: 'movie'，理由同「联系我们」。 */
        try {
            const cur = history.state && typeof history.state === 'object' ? history.state : {};
            if (cur.annieView !== 'movie') {
                history.replaceState(Object.assign({}, cur, { annieView: 'movie' }), '', window.location.href);
            }
            history.pushState({ annieView: 'movie', movieSubmission: true }, '', window.location.href);
            submissionPushed = true;
        } catch (e) {
            submissionPushed = false;
        }

        submissionClose.focus({ preventScroll: true });
        document.addEventListener('keydown', onSubmissionKeydown, true);
    }

    function closeSubmission(fromPopState, skipHistory) {
        if (!submissionOpen) return;
        submissionOpen = false;
        document.removeEventListener('keydown', onSubmissionKeydown, true);
        document.documentElement.classList.remove('movie-contact-open');
        document.body.classList.remove('movie-contact-open');

        const needBack = submissionPushed && !fromPopState && !skipHistory;
        submissionPushed = false;

        submissionModal.classList.add('is-closing');
        clearTimeout(submissionCloseTimer);
        submissionCloseTimer = window.setTimeout(function () {
            if (submissionOpen) return;
            submissionModal.classList.remove('is-closing');
            submissionModal.hidden = true;
        }, 220);

        if (active && stage) stage.focus({ preventScroll: true });
        if (needBack) {
            try { history.back(); } catch (e) {}
        }
    }

    /* =========================================================
       ⑬-b 联系我们浮窗
       照 404.html 的「获取联系」浮窗：iframe 装 contact.html?embedded=1，
       首次打开才建；骨架占位加载完切 iframe；Esc / 遮罩 / × / 浏览器返回
       都能关；打开时往历史压一条记录，返回先关浮窗而不是离开电影页。
       ========================================================= */
    function currentTheme() {
        return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    }
    function syncFrameTheme(frame) {
        if (!frame || !frame.contentWindow) return;
        try {
            frame.contentWindow.postMessage({ type: 'annie-theme', theme: currentTheme() }, '*');
        } catch (e) {}
    }

    /* 联系浮窗里的 iframe 高度 = 内容高度，框内页自己滚不动；滚轮落在 iframe 上
       不会冒泡到父文档，浏览器就会把滚动链给背后博客。这里在同源 iframe 的
       document 上接住滚轮：转给外层 .movie-contact-body 滚动，并阻止继续链走；
       如果框内页真的超出上限需要自身滚动（高度被 1200 截断），仍放行原生滚动。 */
    function bindContactWheel(frame) {
        try {
            const win = frame && frame.contentWindow;
            const doc = win && win.document;
            if (!doc || doc._annieContactWheel) return;
            doc._annieContactWheel = true;
            doc.addEventListener('wheel', function (event) {
                if (!contactOpen || !contactBody || event.ctrlKey) return;
                const scroller = doc.scrollingElement || doc.documentElement || doc.body;
                if (scroller && scroller.scrollHeight > scroller.clientHeight + 1) return;
                const unit = event.deltaMode === 1 ? 16 : (event.deltaMode === 2 ? contactBody.clientHeight : 1);
                if (event.deltaY) contactBody.scrollTop += event.deltaY * unit;
                if (event.deltaX) contactBody.scrollLeft += event.deltaX * unit;
                event.preventDefault();
            }, { passive: false });
        } catch (e) {}
    }

    function mountContactFrame() {
        if (!contactFrame) {
            const frame = document.createElement('iframe');
            frame.className = 'movie-contact-frame';
            frame.title = '联系我们';
            frame.src = baseUrl + CONTACT_PAGE + '?embedded=1';
            frame.addEventListener('load', function () {
                bindContactWheel(frame);
                /* 骨架和 iframe 同一帧切换；等 60ms 让框里把高度报上来 */
                window.setTimeout(function () {
                    if (contactLoading) contactLoading.hidden = true;
                    frame.classList.add('is-ready');
                }, 60);
                syncFrameTheme(frame);
            });
            contactBody.appendChild(frame);
            contactFrame = frame;
        } else {
            syncFrameTheme(contactFrame);
        }
    }

    function contactFocusables() {
        const nodes = contactPanel.querySelectorAll('button, iframe, a[href], input, textarea, select, [tabindex]:not([tabindex="-1"])');
        return Array.prototype.filter.call(nodes, function (el) {
            return !el.disabled && el.offsetParent !== null;
        });
    }
    function onContactKeydown(event) {
        if (event.key === 'Escape') {
            event.preventDefault();
            closeContact(false, false);
            return;
        }
        if (event.key !== 'Tab') return;
        const list = contactFocusables();
        if (!list.length) return;
        const first = list[0];
        const last = list[list.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    }

    function openContact() {
        if (!contactModal || contactOpen) return;
        if (submissionOpen) closeSubmission(true, true);
        contactOpen = true;
        mountContactFrame();
        contactModal.hidden = false;
        contactModal.classList.remove('is-closing');
        document.documentElement.classList.add('movie-contact-open');
        document.body.classList.add('movie-contact-open');

        /* 压一条历史记录：手机返回键先关浮窗。
           状态里必须带 annieView: 'movie' —— script.js 的 popstate 会把
           「没有 annieView 的上一条」当成首页，顺手把视图切走。 */
        try {
            const cur = history.state && typeof history.state === 'object' ? history.state : {};
            if (cur.annieView !== 'movie') {
                history.replaceState(Object.assign({}, cur, { annieView: 'movie' }), '', window.location.href);
            }
            history.pushState({ annieView: 'movie', movieContact: true }, '', window.location.href);
            contactPushed = true;
        } catch (e) {
            contactPushed = false;
        }

        contactClose.focus({ preventScroll: true });
        document.addEventListener('keydown', onContactKeydown, true);
    }

    function closeContact(fromPopState, skipHistory) {
        if (!contactOpen) return;
        contactOpen = false;
        document.removeEventListener('keydown', onContactKeydown, true);
        document.documentElement.classList.remove('movie-contact-open');
        document.body.classList.remove('movie-contact-open');

        const needBack = contactPushed && !fromPopState && !skipHistory;
        contactPushed = false;

        contactModal.classList.add('is-closing');
        clearTimeout(contactCloseTimer);
        contactCloseTimer = window.setTimeout(function () {
            if (contactOpen) return;
            contactModal.classList.remove('is-closing');
            contactModal.hidden = true;
        }, 220);

        if (active && stage) stage.focus({ preventScroll: true });
        if (needBack) {
            try { history.back(); } catch (e) {}
        }
    }

    /* =========================================================
       ⑭ 绑定事件（mount 时执行一次）
       ========================================================= */
    function bindEvents() {
        /* ---- 进度条拖动 ---- */
        progressBar.addEventListener('pointerdown', function (e) {
            if (!video.duration || !isFinite(video.duration)) return;
            e.preventDefault();
            dragging = true;
            progressBar.classList.add('dragging');
            try { progressBar.setPointerCapture(e.pointerId); } catch (err) {}
            showBar();
            clearTimeout(barTimer);
            seekTo(ratioFromEvent(e));
        });
        progressBar.addEventListener('pointermove', function (e) {
            if (!dragging) return;
            seekTo(ratioFromEvent(e));
        });
        function endDrag(e) {
            if (!dragging) return;
            dragging = false;
            progressBar.classList.remove('dragging');
            try { progressBar.releasePointerCapture(e.pointerId); } catch (err) {}
            scheduleHide(HIDE_DELAY);
        }
        progressBar.addEventListener('pointerup', endDrag);
        progressBar.addEventListener('pointercancel', endDrag);
        progressBar.addEventListener('click', function (e) { e.stopPropagation(); });

        /* ---- video 事件 ---- */
        video.addEventListener('play', pauseBackgroundMusic, true);
        video.addEventListener('timeupdate', function () {
            updateProgress();
            if (!refreshingSource) {
                lastKnownTime = video.currentTime;
                lastWasPlaying = !video.paused && !video.ended;
            }
            checkPictureSupport();
            queueMovieState();
            recordHistory(false);
            savePlaybackSession(false);
        });
        video.addEventListener('progress', updateBuffer);
        video.addEventListener('loadedmetadata', function () {
            sourceReady = true;
            clearLoadFallback();
            updateProgress();
            updateBuffer();
        });
        video.addEventListener('durationchange', function () { updateProgress(); updateBuffer(); });
        video.addEventListener('seeked', function () { updateProgress(); savePlaybackSession(true); });

        /* 水印：拿到首帧画面后显示；换源 / 清空 / 报错时收起 */
        video.addEventListener('loadeddata', function () {
            pictureReady = true;
            scheduleWatermarkLayout();
        });
        ['emptied', 'error'].forEach(function (ev) {
            video.addEventListener(ev, function () {
                pictureReady = false;
                scheduleWatermarkLayout();
            });
        });
        video.addEventListener('resize', scheduleWatermarkLayout);

        video.addEventListener('volumechange', paintVolume);
        video.addEventListener('play', function () {
            lastWasPlaying = true;
            clearTimeout(pauseIconTimer);
            updatePlayBtn();
            hidePlayIcon();
            updateNowPlaying();
            checkPictureSupport();
            currentPlayStarted = true;
            recordHistory(true);
            maybeShowResumePrompt();
            savePlaybackSession(true);
        });
        video.addEventListener('playing', function () {
            checkPictureSupport();
            updateNowPlaying();
        });
        video.addEventListener('pause', function () {
            updatePlayBtn();
            hideLoading();
            updateNowPlaying();
            if (switching) return;
            lastWasPlaying = false;
            if (currentPlayStarted) recordHistory(true);
            savePlaybackSession(true);
            clearTimeout(pauseIconTimer);
            pauseIconTimer = setTimeout(function () {
                if (active && video.paused && !switching) showPauseIcon();
            }, 180);
        });
        video.addEventListener('ended', function () {
            lastWasPlaying = false;
            updatePlayBtn();
            hideLoading();
            updateNowPlaying();
            hideResumePrompt();
            if (currentPlayStarted) recordHistory(true);
            if (index >= 0) writePlaybackSession(index, 0, false);
            if (active) showPauseIcon();
            if (index + 1 < playlist.length) loadOnly(index + 1);
        });
        video.addEventListener('seeked', function () {
            if (active && !video.paused) updatePlayBtn();
            if (currentPlayStarted) recordHistory(true);
        });

        /* 加载动画 */
        ['loadstart', 'waiting', 'seeking', 'stalled'].forEach(function (ev) {
            video.addEventListener(ev, showLoading);
        });
        ['loadeddata', 'canplay', 'playing', 'seeked', 'error'].forEach(function (ev) {
            video.addEventListener(ev, hideLoading);
        });

        /* 播放失败：统一入口；解码失败（MEDIA_ERR_DECODE）等同于「没有画面 → 格式不支持」 */
        video.addEventListener('error', function () {
            clearLoadFallback();
            hidePlayIcon();
            if (!(video.currentSrc || video.src)) return;
            /* 续期中的一次重试又失败了：清掉挂起回调，交给 tryRefreshPlaybackSource 决定再续还是报错 */
            if (refreshingSource || pendingRefreshMeta) {
                if (pendingRefreshMeta) {
                    video.removeEventListener('loadedmetadata', pendingRefreshMeta);
                    pendingRefreshMeta = null;
                }
                refreshingSource = false;
            }
            if (tryRefreshPlaybackSource()) return;
            if (video.error && video.error.code === 3) {
                showUnsupportedFormatError('视频解码失败（MEDIA_ERR_DECODE）：浏览器不支持该视频编码或格式');
                return;
            }
            showPlaybackError();
        });

        /* ---- 速度 / 音量 ---- */
        speedMenu.addEventListener('click', function (e) {
            const b = e.target.closest('button[data-rate]');
            if (!b) return;
            e.stopPropagation();
            setRate(b.dataset.rate);
            setSpeedPanel(false);
        });
        btnSpeed.addEventListener('click', function (e) {
            e.stopPropagation();
            setVolPanel(false);
            setSpeedPanel(!speedPanelOpen);
        });
        volRange.addEventListener('input', function () {
            applyVolume(Number(volRange.value) / 100, true);
        });
        btnMute.addEventListener('click', function (e) {
            e.stopPropagation();
            setSpeedPanel(false);
            if (isMobile) {
                setVolPanel(!volPanelOpen);
            } else {
                if (video.muted || video.volume <= 0.001) {
                    applyVolume(video.volume > 0.001 ? video.volume : 0.6, false);
                } else {
                    video.muted = true;
                    paintVolume();
                }
                setVolPanel(true);
            }
        });
        document.addEventListener('click', function (e) {
            if (!volBox.contains(e.target)) setVolPanel(false);
            if (!speedBox.contains(e.target)) setSpeedPanel(false);
        });

        /* ---- 播放 / 暂停按钮 ---- */
        btnPlay.addEventListener('click', function () {
            togglePlay();
            showBar();
            scheduleHide(HIDE_DELAY);
        });

        /* ---- 舞台点击：单击显示/隐藏功能栏，双击播放/暂停 ---- */
        stage.addEventListener('click', function (e) {
            if (e.target !== video) return;

            const now = Date.now();
            const isDoubleTap = (now - lastTapTime) < DOUBLE_TAP_DELAY;

            if (isDoubleTap) {
                clearTimeout(tapTimer);
                lastTapTime = 0;
                togglePlay();
            } else {
                lastTapTime = now;
                clearTimeout(tapTimer);
                tapTimer = setTimeout(function () {
                    tapTimer = 0;
                    lastTapTime = 0;
                    if (bar.classList.contains('show')) {
                        clearTimeout(barTimer);
                        bar.classList.remove('show');
                    } else {
                        showBar();
                        /* 单击画面调出功能栏：桌面 / 手机都固定停留 3 秒 */
                        scheduleHide(TAP_HIDE_DELAY, true);
                    }
                }, DOUBLE_TAP_DELAY);
            }
        });

        /* ---- 桌面端鼠标移动 / 功能栏悬停（整个播放器卡片，含网页全屏后的顶部标题条） ---- */
        mainEl.addEventListener('mousemove', function (e) {
            if (isMobile) return;
            showBar();
            if (isNearBar(e)) clearTimeout(barTimer);
            else scheduleHide(HIDE_DELAY);
        }, { passive: true });
        bar.addEventListener('mouseenter', function () {
            if (isMobile) return;
            clearTimeout(barTimer);
        });
        bar.addEventListener('mouseleave', function () {
            if (isMobile) return;
            scheduleHide(HIDE_DELAY);
        });
        bar.addEventListener('click', function () {
            if (!isMobile) return;
            scheduleHide(MOBILE_HIDE_DELAY);
        });

        /* ---- 续播提示：× 关闭 / 点右侧回到上次观看 ---- */
        if (resumeClose) resumeClose.addEventListener('click', function (e) {
            e.stopPropagation();
            dismissResumePrompt();
        });
        if (resumeGo) resumeGo.addEventListener('click', function (e) {
            e.stopPropagation();
            resumeFromHistory();
        });

        /* ---- 报错浮窗：× / 点遮罩关闭（Esc 在 onErrorKeydown 里） ---- */
        if (errorClose) errorClose.addEventListener('click', closeErrorOverlay);
        overlay.addEventListener('click', function (event) {
            if (event.target && event.target.hasAttribute('data-movie-error-close')) {
                closeErrorOverlay();
            }
        });

        /* ---- 侧栏（选集）：选中即播（选片后侧栏保持展开） ---- */
        listEl.addEventListener('click', function (e) {
            /* 每行右侧独立的分享按钮：只分享这一部，不触发播放 / 跳转 */
            const shareBtn = e.target.closest('.item-share');
            if (shareBtn) {
                e.preventDefault();
                e.stopPropagation();
                shareVideoAt(Number(shareBtn.dataset.shareI));
                return;
            }
            const item = e.target.closest('.item');
            if (!item) return;
            /* Ctrl / Cmd / Shift / Alt / 中键：交给浏览器按 href 开新标签 */
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            loadOnly(Number(item.dataset.i), true);
        });
        listEl.addEventListener('keydown', function (e) {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            /* 分享按钮自己响应键盘（原生 button 会合成 click），别抢成播放 */
            if (e.target.closest('.item-share')) return;
            const item = e.target.closest('.item');
            if (!item) return;
            /* 吞掉事件：否则空格会继续冒泡到全局快捷键，顺手把播放也切了 */
            e.preventDefault();
            e.stopPropagation();
            loadOnly(Number(item.dataset.i), true);
        });
        $('btnPrev').addEventListener('click', function () {
            if (index > 0) loadOnly(index - 1); else toast('已经是第一个了');
        });
        $('btnNext').addEventListener('click', function () {
            if (index < playlist.length - 1) loadOnly(index + 1); else toast('已经是最后一个了');
        });

        /* ---- 侧栏简介：展开 / 收起 ---- */
        if (sideDescToggle) {
            sideDescToggle.addEventListener('click', function () {
                setDescExpanded(!descExpanded);
            });
        }

        /* ---- 联系方式 / 投稿（浮窗自己管理收起，不用再收选集侧栏） ---- */
        $('btnContact').addEventListener('click', function () {
            openContact();
        });
        $('btnSubmit').addEventListener('click', async function () {
            await openSubmission();
        });
        /* 投稿暂停时按钮置灰但仍可点（点击弹 toast 说明原因） */
        if (SUBMISSION_PAUSED) {
            const submitBtn = $('btnSubmit');
            if (submitBtn) {
                submitBtn.classList.add('is-paused');
                submitBtn.setAttribute('aria-disabled', 'true');
                submitBtn.title = SUBMISSION_PAUSED_TEXT;
                const submitText = submitBtn.querySelector('.movie-foot-text');
                if (submitText) submitText.textContent = '投稿暂停';
            }
        }

        /* ---- 联系我们浮窗（404 页同款：iframe 首次打开才建，骨架 + 进出场动画） ---- */
        contactClose.addEventListener('click', function () { closeContact(false, false); });
        contactModal.addEventListener('click', function (event) {
            if (event.target && event.target.hasAttribute('data-movie-contact-close')) {
                closeContact(false, false);
            }
        });
        window.addEventListener('popstate', function () {
            if (contactOpen) closeContact(true, false);
            if (submissionOpen) closeSubmission(true, false);
        });
        window.addEventListener('message', function (event) {
            const data = event.data;
            if (!data) return;
            if (data.type === 'annie-contact-height' && contactFrame
                && event.source === contactFrame.contentWindow) {
                const height = parseInt(data.height, 10);
                if (!height || height < 0) return;
                contactFrame.style.height = Math.min(height, 1200) + 'px';
                return;
            }
            if (data.type === 'annie-movie-submission' && submissionFrame
                && event.source === submissionFrame.contentWindow
                && isSubmissionMessageFromPage(event)
                && data.action === 'close') {
                closeSubmission(false, false);
            }
        });

        /* ---- 内嵌页主题同步：主题一切换就推给投稿 / 联系两页 ---- */
        if (window.MutationObserver) {
            new MutationObserver(function () {
                syncFrameTheme(contactFrame);
                syncFrameTheme(submissionFrame);
            }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        }

        /* ---- 投稿浮窗 ---- */
        submissionClose.addEventListener('click', function () { closeSubmission(false, false); });
        /* 桌面端：点击任意非表单处（遮罩 / 标题栏 / 面板留白）都关闭；
           移动端（≤640px）不做点击任意处关闭，只走右上角 × / 里面的「关闭」/
           Esc / 浏览器返回，免得手指滚动或点空白时误关表单。 */
        submissionModal.addEventListener('click', function (event) {
            if (!event.target || event.target === submissionFrame) return;
            if (window.matchMedia && window.matchMedia('(max-width: 640px)').matches) return;
            closeSubmission(false, false);
        });

        /* ---- 网页全屏 / 全屏 ---- */
        btnWebFull.addEventListener('click', toggleWebFullscreen);
        btnFull.addEventListener('click', toggleFull);
        ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (ev) {
            document.addEventListener(ev, function () {
                const fsEl = getFsEl();
                /* 别的元素进全屏（和本模块无关）时不插手 */
                if (fsEl && fsEl !== stage && !stage.contains(fsEl)) return;
                const on = fsEl === stage;
                btnFull.innerHTML = on ? SVG.fsExit : SVG.fsEnter;
                btnFull.title = on ? '退出全屏 (F)' : '全屏 (F)';
                btnFull.setAttribute('aria-label', on ? '退出全屏' : '全屏');
                if (container) container.classList.toggle('in-fullscreen', on);
                scheduleWatermarkLayout();
                if (active) {
                    showBar();
                    scheduleHide(HIDE_DELAY);
                }
            });
        });

        /* ---- 快捷键（只在电影视图里生效） ---- */
        document.addEventListener('keydown', function (e) {
            if (!active) return;
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const target = e.target;
            const tag = (target && target.tagName || '').toLowerCase();
            if (tag === 'textarea' || tag === 'input' || tag === 'select') return;
            if (target && target.isContentEditable) return;

            if (e.key === 'Escape') {
                /* 浮窗自己的 Esc 走捕获阶段并 preventDefault 过，这里不抢 */
                if (!e.defaultPrevented && webFullscreen) {
                    e.preventDefault();
                    setWebFullscreen(false);
                }
                return;
            }

            if (e.code === 'Space') {
                e.preventDefault();
                togglePlay();
                showBar();
                scheduleHide(HIDE_DELAY);
            } else if (e.key === 'f' || e.key === 'F') {
                e.preventDefault();
                toggleFull();
            } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                if (video.duration && isFinite(video.duration)) {
                    video.currentTime = Math.max(0, video.currentTime - 5);
                    showBar();
                    scheduleHide(HIDE_DELAY);
                }
            } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                if (video.duration && isFinite(video.duration)) {
                    video.currentTime = Math.min(video.duration, video.currentTime + 5);
                    showBar();
                    scheduleHide(HIDE_DELAY);
                }
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                applyVolume((video.muted ? 0 : video.volume) + 0.05, true);
                showBar();
                setVolPanel(true);
            } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                applyVolume((video.muted ? 0 : video.volume) - 0.05, true);
                showBar();
                setVolPanel(true);
            } else if (e.key === 'm' || e.key === 'M') {
                e.preventDefault();
                if (video.muted || video.volume <= 0.001) applyVolume(video.volume > 0.001 ? video.volume : 0.6, false);
                else { video.muted = true; paintVolume(); }
                showBar();
                setVolPanel(true);
            } else if (e.key === 'j' || e.key === 'J') {
                if (video.duration && isFinite(video.duration)) {
                    video.currentTime = Math.max(0, video.currentTime - 10);
                    showBar();
                    scheduleHide(HIDE_DELAY);
                }
            } else if (e.key === 'l' || e.key === 'L') {
                if (video.duration && isFinite(video.duration)) {
                    video.currentTime = Math.min(video.duration, video.currentTime + 10);
                    showBar();
                    scheduleHide(HIDE_DELAY);
                }
            }
        });

        /* 页面被刷新 / 被内核重载 / 切到后台前，把播放现场记进 sessionStorage：
           重新回到电影页时能接上同一部影片和进度，不从头再来 */
        window.addEventListener('pagehide', function () { savePlaybackSession(true); });
        window.addEventListener('beforeunload', function () { savePlaybackSession(true); });
        document.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'hidden') savePlaybackSession(true);
        });

        /* ---- 窗口尺寸 / 横竖屏 ---- */
        let resizeRaf = 0;
        window.addEventListener('resize', function () {
            if (resizeRaf) return;
            resizeRaf = requestAnimationFrame(function () {
                resizeRaf = 0;
                applyMobileMode();
                measureDescOverflow();
                if (active) sizeMovieFrame();
                scheduleWatermarkLayout();
            });
        }, { passive: true });
        window.addEventListener('orientationchange', function () {
            setTimeout(function () {
                applyMobileMode();
                measureDescOverflow();
                if (active) sizeMovieFrame();
                scheduleWatermarkLayout();
            }, 150);
        }, { passive: true });

        /* 版面变化（侧栏 / 骨架 / 宽屏展开）时同步水印位置 */
        if (typeof ResizeObserver === 'function' && stage) {
            const watermarkRO = new ResizeObserver(scheduleWatermarkLayout);
            watermarkRO.observe(stage);
        }
    }

    /* 模板里的说明注释只留在源码里，注入 DOM 的节点不带注释 */
    function stripHtmlComments(html) {
        return String(html || '').replace(/<!--[\s\S]*?-->/g, '');
    }

    /* =========================================================
       ⑮ 挂载 / 对外接口
       ========================================================= */
    function mount(options) {
        if (mounted) return api;
        container = document.getElementById('view-movie');
        if (!container) throw new Error('找不到电影视图容器 #view-movie');

        baseUrl = options && options.siteBaseUrl
            ? options.siteBaseUrl
            : new URL('../', (document.currentScript && document.currentScript.src) || window.location.href).href;
        loadHistoryFromStorage();

        container.innerHTML = stripHtmlComments(VIEW_HTML);
        container.setAttribute('data-ctx-menu-provider', 'AnnieMovie');

        /* 投稿浮窗、联系我们浮窗都挂到 body，不进带 transform 的 .view 里 */
        const holder = document.createElement('div');
        holder.innerHTML = stripHtmlComments(SUBMISSION_HTML);
        submissionModal = holder.firstElementChild;
        document.body.appendChild(submissionModal);

        const contactHolder = document.createElement('div');
        contactHolder.innerHTML = stripHtmlComments(CONTACT_HTML);
        contactModal = contactHolder.firstElementChild;
        document.body.appendChild(contactModal);

        /* 站内报错浮窗也挂 body，不进带 transform 的 .view */
        const errorHolder = document.createElement('div');
        errorHolder.innerHTML = stripHtmlComments(ERROR_HTML);
        overlay = errorHolder.firstElementChild;
        document.body.appendChild(overlay);

        mainEl = $('movieMain');
        stage = $('stage');
        watermark = $('watermark');
        video = $('player');
        bar = $('bar');
        layoutEl = $('movieLayout');
        panel = $('panel');
        sideTitle = $('movieSideTitle');
        sideIndex = $('movieSideIndex');
        sideState = $('movieSideState');
        sideDesc = $('movieSideDesc');
        sideDescToggle = $('movieSideDescToggle');
        listCount = $('movieListCount');
        listEl = $('list');
        ovIcon = $('ovIcon');
        ovTitle = $('ovTitle');
        ovDetail = $('ovDetail');
        ovContact = $('ovContact');
        ovBtns = $('ovBtns');
        errorClose = $('movieErrorClose');
        btnFull = $('btnFull');
        btnWebFull = $('btnWebFull');
        btnPlay = $('btnPlay');
        playIcon = $('playIcon');
        resumePrompt = $('resumePrompt');
        resumeGo = $('resumeGo');
        resumeClose = $('resumeClose');
        resumeTimeEl = $('resumeTime');
        volBox = $('volBox');
        volRange = $('volRange');
        btnMute = $('btnMute');
        speedBox = $('speedBox');
        btnSpeed = $('btnSpeed');
        speedMenu = $('speedMenu');
        progressBar = $('progressBar');
        progressBuffer = $('progressBuffer');
        progressPlayed = $('progressPlayed');
        progressThumb = $('progressThumb');
        timeCurrent = $('timeCurrent');
        timeTotal = $('timeTotal');
        loadingBox = $('loadingBox');
        toastEl = $('toast');
        movieNow = $('movieNow');
        movieNowName = $('movieNowName');
        submissionPanel = $('movieSubmissionPanel');
        submissionBody = $('movieSubmissionBody');
        submissionLoading = $('movieSubmissionLoading');
        submissionFrame = $('movieSubmissionFrame');
        submissionClose = $('movieSubmissionClose');
        contactPanel = contactModal.querySelector('.movie-contact-panel');
        contactClose = $('movieContactClose');
        contactBody = $('movieContactBody');
        contactLoading = $('movieContactLoading');

        bindEvents();
        setupWatermarkGuard();

        mounted = true;
        applyMobileMode();
        updatePlayBtn();
        paintVolume();
        setRate(1, true);
        btnFull.innerHTML = SVG.fsEnter;
        updateNowPlaying();
        return api;
    }

    const api = {
        mount: mount,
        isMounted: function () { return mounted; },
        show: show,
        hide: hide,
        /* 桌面信息卡 / 右键菜单读状态与操作影片的入口 */
        getState: readMovieState,
        getHistory: getHistory,
        getPlaylist: getPlaylist,
        clearHistory: clearHistory,
        playByName: playByName,
        buildContextMenu: buildContextMenu,
        openList: function () { if (mounted && active) { setPanel(true); revealSide(); } },
        closeList: function () { if (mounted) setPanel(false); },
        togglePlay: function () { if (mounted && active) togglePlay(); },
        playIndex: function (i) { if (mounted && active) loadOnly(Number(i), true); },
        next: function () { if (mounted && active && index + 1 < playlist.length) loadOnly(index + 1); },
        prev: function () { if (mounted && active && index > 0) loadOnly(index - 1); },
        reloadCurrent: function () { if (mounted && active && index >= 0) loadOnly(index); },
        toggleFull: function () { if (mounted && active) toggleFull(); }
    };

    window.AnnieMovie = api;
})();
