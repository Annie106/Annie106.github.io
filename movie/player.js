/* ==================== 电影模块 · 播放器 ====================
 *
 * 原来是独立页面 movie.html（首页电影视图用 <iframe> 套进来）；
 * 现在整个模块搬进博客，成为站内视图 ?view=movie 的一部分：
 *
 *   movie/loader.js   ← 启动器（index.html 只引这一行；首次进入 ?view=movie 才加载下面两个）
 *   movie/player.css  ← 样式（用全站变量，深浅色自动跟 html[data-theme]）
 *   movie/player.js   ← 本文件：视图标记注入 + 播放器 / 片单 / 投稿面板逻辑
 *
 * 主干里只有一个空的 #view-movie；视图标记由本文件 mount 时注入（.tweaks-hero
 * 抬头 + 播放器等，版式同标签页）。不再有 iframe、不再和父页 postMessage：
 * 进退视图由 loader.js 调 show() / hide()，退出时暂停、退全屏、收投稿面板。
 *
 * 对外只暴露 window.AnnieMovie：
 *   mount(options)  注入标记、绑定事件（只会执行一次）
 *   isMounted()
 *   show()          进入电影视图（每次进入都回到片单初始状态，和以前重载 iframe 一致）
 *   hide()          离开电影视图（暂停、退全屏、收投稿面板）
 * options: { siteBaseUrl }
 *
 * 加视频只改下面 ① 的 VIDEO_LIST。播放失败不再做任何原因判断：
 * 只提示「播放失败」，把控制台里的报错信息列出来（不含原始链接），
 * 并提示「播放失败，请联系管理员」。
 * ======================================================== */
(function () {
    'use strict';

    if (window.AnnieMovie) return;

    /* =========================================================
       ① 视频直链列表
       ========================================================= */
    const VIDEO_LIST = [
        {
            name: '默杀',
            url: 'https://cdn.rlax.cn/s/di3.mp4',
            desc: '2024 年上映的悬疑犯罪片，柯汶利执导，王传君、张钧甯、吴镇宇、王圣迪等主演。故事从一所中学里的校园霸凌事件切入，几个家庭在沉默与真相之间被卷进一连串案件。'
        },
        {
            name: '复仇者联盟3',
            url: 'https://cdn.rlax.cn/s/h8z.mp4',
            desc: '漫威电影宇宙 2018 年的超级英雄大片《复仇者联盟3：无限战争》。复仇者联盟与银河护卫队联手对抗灭霸，试图阻止他集齐无限宝石、抹去宇宙一半生命。'
        },
        {
            name: '视频',
            url: 'https://cdn.rlax.cn/s/m9a.mp4',
            desc: '站点自用的测试短片，用来演示直链视频的加载、进度拖动、倍速与音量调节，以及网页全屏、全屏等播放模式。'
        },
    ];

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
    const WATCHDOG_TIMEOUT = 60000;     // 60 秒还没出元数据就当播放失败
    const LOADING_SHOW_DELAY = 180;     // 加载动画延迟露出：秒开 / 快速 seek 时闪一下的根源
    const RESUME_MIN_TIME = 5;          // 历史进度至少 5 秒才提示「回到上次观看」
    const RESUME_END_GAP = 3;           // 距结尾 3 秒内视为已看完，不再提示
    const NO_PICTURE_DELAY = 1200;      // 已开始播放但 1.2 秒后仍没有画面（videoWidth = 0）就报格式不支持
    const HISTORY_KEY = 'annie-movie-history-v1';
    const HISTORY_LIMIT = 8;            // 本地最多留 8 条；桌面「观看历史」卡展示前几条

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
                    <p class="movie-info-desc" id="movieSideDesc">正在准备片单…</p>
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
    let mainEl = null;
    let video = null;
    let bar = null;
    let layoutEl = null;
    let panel = null;
    let sideTitle = null;
    let sideIndex = null;
    let sideState = null;
    let sideDesc = null;
    let listCount = null;
    let listEl = null;
    let resumePrompt = null;
    let resumeGo = null;
    let resumeClose = null;
    let resumeTimeEl = null;
    let resumeHideTimer = 0;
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

    let barTimer = 0;
    let dragging = false;
    let dragRatio = 0;
    let volPanelOpen = false;
    let speedPanelOpen = false;
    let volWarned = false;
    let switching = false;
    let timedOut = false;
    let currentRate = 1;
    let index = -1;
    let watchdog = 0;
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
    let historyLoaded = false;
    /* 签名直链续期用：本轮 src 有没有拿到过元数据 / 已续过几次 / 正在续 / 续播要用的进度与播放意图 */
    let sourceReady = false;
    let sourceRefreshCount = 0;
    let refreshingSource = false;
    let pendingRefreshMeta = null;
    let lastKnownTime = 0;
    let lastWasPlaying = false;

    let playlist = VIDEO_LIST.map(function (item) {
        return { name: item.name || item.url, url: item.url, desc: item.desc || '' };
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
        const iconSvg = btn.icon === 'refresh' ? REFRESH_SVG : (btn.icon === 'list' ? LIST_SVG : '');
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
        const target = ovBtns.querySelector('.ov-btn') || errorClose;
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

    async function showPlaybackError(extra) {
        const wasTimeout = timedOut;
        timedOut = false;
        clearTimeout(watchdog);
        if (!active) return;
        if (!(video.currentSrc || video.src)) return;

        const detail = buildErrorDetail(wasTimeout ? '加载超时：等待 60 秒仍未出画面' : (extra || ''));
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
                    label: '重新加载', icon: 'refresh', onClick: function () {
                        if (index >= 0) loadOnly(index);
                    }
                }
            ].concat(playlist.length > 1 ? [{
                label: '换一个视频', icon: 'list', ghost: true, onClick: function () {
                    hideOverlay();
                    setPanel(true);
                    revealSide();
                }
            }] : [])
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
        clearTimeout(watchdog);

        const detail = buildErrorDetail(reason || '浏览器没有解码出视频画面（videoWidth = 0）');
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
            buttons: [
                {
                    label: '重新加载', icon: 'refresh', onClick: function () {
                        if (index >= 0) loadOnly(index);
                    }
                }
            ].concat(playlist.length > 1 ? [{
                label: '换一个视频', icon: 'list', ghost: true, onClick: function () {
                    hideOverlay();
                    setPanel(true);
                    revealSide();
                }
            }] : [])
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
        let settled = false;

        sourceRefreshCount++;
        refreshingSource = true;
        clearTimeout(watchdog);
        clearTimeout(noPictureTimer);
        noPictureTimer = 0;
        unsupportedNotified = false;
        timedOut = false;

        switching = true;
        try { video.pause(); } catch (e) {}
        video.src = toPlayableUrl(item.url, Date.now());
        try { video.playbackRate = currentRate; } catch (e) {}
        try { video.load(); } catch (e) {}
        switching = false;

        showLoading();

        const onMeta = function () {
            video.removeEventListener('loadedmetadata', onMeta);
            if (pendingRefreshMeta === onMeta) pendingRefreshMeta = null;
            settled = true;
            sourceRefreshCount = 0;
            clearTimeout(watchdog);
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

        watchdog = setTimeout(function () {
            if (!settled && video.readyState < 1) {
                refreshingSource = false;
                timedOut = true;
                showPlaybackError();
            }
        }, WATCHDOG_TIMEOUT);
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
        if (sideDesc) sideDesc.textContent = (item && item.desc) ? item.desc : DEFAULT_DESC;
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
    async function toggleFull() {
        try {
            if (!getFsEl()) {
                if (stage.requestFullscreen) await stage.requestFullscreen();
                else if (stage.webkitRequestFullscreen) stage.webkitRequestFullscreen();
                else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
            } else {
                if (document.exitFullscreen) await document.exitFullscreen();
                else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
            }
        } catch (e) {
            toast('无法进入全屏，请用视频自带的按钮');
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
        if (container) container.classList.toggle('is-web-fullscreen', on);
        if (btnWebFull) {
            btnWebFull.classList.toggle('active', on);
            btnWebFull.setAttribute('aria-pressed', on ? 'true' : 'false');
            btnWebFull.title = on ? '退出网页全屏 (Esc)' : '网页全屏';
            btnWebFull.setAttribute('aria-label', on ? '退出网页全屏' : '网页全屏');
        }
        document.documentElement.classList.toggle('movie-web-fullscreen-open', on);
        document.body.classList.toggle('movie-web-fullscreen-open', on);
        if (!on && layoutEl) layoutEl.style.removeProperty('--movie-wfs-h');
    }

    function setWebFullscreen(on, opts) {
        on = !!on;
        if (on === webFullscreen) return;
        if (on && !active) return;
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
        if (index < 0 || !(video.currentSrc || video.src)) {
            toast('请选择视频后播放');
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
            const li = el('li', 'item' + (active ? ' active' : ''));
            li.dataset.i = i;
            li.setAttribute('role', 'button');
            li.tabIndex = 0;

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
            li.appendChild(cover);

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
            li.appendChild(meta);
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

    /* 载入第 i 部（不自动起播）。autoplay 为 true 时（选集点击、桌面片单 / 观看历史这类
       「点片即播」入口）挂上地址后在同一轮调用 play() 直接开播：必须在用户手势里同步调用，
       iOS Safari 才认；被浏览器自动播放策略拦下时退回「只加载 + 中央播放图标」，和普通载入一致。 */
    function loadOnly(i, autoplay) {
        if (i < 0 || i >= playlist.length) return;
        const wantPlay = autoplay === true;
        if (currentPlayStarted) recordHistory(true);
        clearTimeout(historySyncTimer);
        historySyncTimer = 0;
        currentPlayStarted = false;
        index = i;
        const item = playlist[i];

        sourceReady = false;
        sourceRefreshCount = 0;
        refreshingSource = false;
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
        clearTimeout(watchdog);
        clearTimeout(pauseIconTimer);
        timedOut = false;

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

        video.src = toPlayableUrl(item.url, Date.now());
        try { video.playbackRate = currentRate; } catch (e) {}
        try { video.load(); } catch (e) {}
        if (!wantPlay) { try { video.pause(); } catch (e) {} }
        switching = false;

        updatePlayBtn();

        const onMeta = function () {
            video.removeEventListener('loadedmetadata', onMeta);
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
            try {
                const p = video.play();
                if (p && typeof p.then === 'function') {
                    p.catch(function (err) {
                        /* 连续点别的片子 / 切走视图导致的 AbortError 不算被拦，保持静默 */
                        if (err && err.name === 'AbortError') return;
                        fallBackToPaused();
                    });
                }
            } catch (e) {
                fallBackToPaused();
            }
        }

        watchdog = setTimeout(function () {
            if (video.readyState < 1) {
                timedOut = true;
                showPlaybackError();
            }
        }, WATCHDOG_TIMEOUT);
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

    /* 每次进入电影视图都回到「刚打开播放器」的状态（和以前每次重进都重载 iframe 一致）：
       片单展开、没有选中视频、中央播放图标留着。 */
    function resetPlayer() {
        exitFullscreenIfNeeded();
        clearWebFullscreen();
        clearTimeout(watchdog);
        clearTimeout(barTimer);
        clearTimeout(toastTimer);
        clearTimeout(pauseIconTimer);
        clearTimeout(tapTimer);
        clearTimeout(overlayHideTimer);
        clearTimeout(stateEmitTimer);
        stateEmitTimer = 0;
        clearTimeout(historySyncTimer);
        historySyncTimer = 0;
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

        timedOut = false;
        switching = false;
        dragging = false;
        index = -1;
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

        if (playlist.length) {
            /* 两端都自动展开选集；没有加载任何片子时画面是黑的，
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

    function show() {
        if (!mounted) return;
        active = true;
        applyMobileMode();
        resetPlayer();
        sizeMovieFrame();
    }

    function hide() {
        recordHistory(true);
        active = false;
        closeSubmission(true, true);
        closeContact(true, true);
        clearTimeout(watchdog);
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
        hideResumePrompt();
        document.removeEventListener('keydown', onErrorKeydown, true);
        document.documentElement.classList.remove('movie-error-open');
        document.body.classList.remove('movie-error-open');
        overlay.classList.remove('is-open');
        overlay.hidden = true;
        bar.classList.remove('show');
        setPanelState(false);
        hideLoading();
        hidePlayIcon();
        exitFullscreenIfNeeded();
        clearWebFullscreen();
        try { video.pause(); } catch (e) {}
        clearTimeout(pauseIconTimer);
        video.removeAttribute('src');
        try { video.load(); } catch (e) {}
        index = -1;
        switching = false;
        timedOut = false;
        resetPictureWatch();
        clearTimeout(stateEmitTimer);
        stateEmitTimer = 0;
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

    function mountContactFrame() {
        if (!contactFrame) {
            const frame = document.createElement('iframe');
            frame.className = 'movie-contact-frame';
            frame.title = '联系我们';
            frame.src = baseUrl + CONTACT_PAGE + '?embedded=1';
            frame.addEventListener('load', function () {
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
        });
        video.addEventListener('progress', updateBuffer);
        video.addEventListener('loadedmetadata', function () { sourceReady = true; updateProgress(); updateBuffer(); });
        video.addEventListener('durationchange', function () { updateProgress(); updateBuffer(); });
        video.addEventListener('seeked', updateProgress);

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

        /* watchdog 收尾：拿到元数据 / 有进度就收掉超时计时 */
        video.addEventListener('loadedmetadata', function () { clearTimeout(watchdog); });
        ['loadeddata', 'canplay', 'playing'].forEach(function (ev) {
            video.addEventListener(ev, function () { clearTimeout(watchdog); });
        });
        video.addEventListener('suspend', function () {
            if (video.readyState >= 1) clearTimeout(watchdog);
        });
        video.addEventListener('progress', function () {
            if (video.readyState >= 1 || video.buffered.length > 0) clearTimeout(watchdog);
        });

        /* 播放失败：统一入口；解码失败（MEDIA_ERR_DECODE）等同于「没有画面 → 格式不支持」 */
        video.addEventListener('error', function () {
            clearTimeout(watchdog);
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
            const item = e.target.closest('.item');
            if (!item) return;
            loadOnly(Number(item.dataset.i), true);
        });
        listEl.addEventListener('keydown', function (e) {
            if (e.key !== 'Enter' && e.key !== ' ') return;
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
                if (container) container.classList.toggle('in-fullscreen', on);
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

        /* ---- 窗口尺寸 / 横竖屏 ---- */
        let resizeRaf = 0;
        window.addEventListener('resize', function () {
            if (resizeRaf) return;
            resizeRaf = requestAnimationFrame(function () {
                resizeRaf = 0;
                applyMobileMode();
                if (active) sizeMovieFrame();
            });
        }, { passive: true });
        window.addEventListener('orientationchange', function () {
            setTimeout(function () {
                applyMobileMode();
                if (active) sizeMovieFrame();
            }, 150);
        }, { passive: true });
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

        container.innerHTML = VIEW_HTML;
        container.setAttribute('data-ctx-menu-provider', 'AnnieMovie');

        /* 投稿浮窗、联系我们浮窗都挂到 body，不进带 transform 的 .view 里 */
        const holder = document.createElement('div');
        holder.innerHTML = SUBMISSION_HTML;
        submissionModal = holder.firstElementChild;
        document.body.appendChild(submissionModal);

        const contactHolder = document.createElement('div');
        contactHolder.innerHTML = CONTACT_HTML;
        contactModal = contactHolder.firstElementChild;
        document.body.appendChild(contactModal);

        /* 站内报错浮窗也挂 body，不进带 transform 的 .view */
        const errorHolder = document.createElement('div');
        errorHolder.innerHTML = ERROR_HTML;
        overlay = errorHolder.firstElementChild;
        document.body.appendChild(overlay);

        mainEl = $('movieMain');
        stage = $('stage');
        video = $('player');
        bar = $('bar');
        layoutEl = $('movieLayout');
        panel = $('panel');
        sideTitle = $('movieSideTitle');
        sideIndex = $('movieSideIndex');
        sideState = $('movieSideState');
        sideDesc = $('movieSideDesc');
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
