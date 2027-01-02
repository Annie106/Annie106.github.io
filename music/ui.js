/* ==================== 音乐模块 · 界面 ====================
 *
 * 这一个文件负责音乐的所有「看得见的部分」：
 *   1. 首页那张卡片（封面 / 标题 / 上一首·播放·下一首 / 进度 / 播放列表）
 *   2. 文章页右下角的迷你播放条（同样带播放列表）
 *   3. 播放浮层（歌词 / 进度 / 音量 / 播放列表）
 *
 * 播放本身不在这里：core.js 里只有一个 <audio>，本文件只是它的几块 UI。
 * 为了让卡片首屏就有封面、标题和歌单，本文件是**首屏加载**的（约 12KB gzip），
 * 真正重的 core.js（播放引擎）、dock.css、player.css 仍然等到用时才下载。
 *
 * 状态来源有两层：
 *   · 引擎没加载前，用本文件里的 state（数据来自 tracks.js）
 *   · 引擎加载后，一切以 AnnieMusic.getState() 为准，本文件只做镜像
 * ======================================================== */
(function () {
    'use strict';

    if (window.AnnieMusicUI) return;

    var TRACKS = (Array.isArray(window.ANNIE_MUSIC_TRACKS) ? window.ANNIE_MUSIC_TRACKS : [])
        .filter(function (track) { return track && track.src && track.title; });

    /* ---------------- 歌曲独立链接 ----------------
     * 每首歌一个地址：/music/<slug>/。slug 由 tracks.js 的 id 推出来（小写、
     * 连续非字母数字压成一个 -）；和 tools/build-posts.js 的 musicSlug() 必须
     * 逐字一致，否则静态页目录和前端认的地址会对不上。没写 id / 推出空串时
     * 回退成 track-<序号>（两边同样回退）。 */
    var SITE_TITLE_FALLBACK = 'Annie · 个人博客';

    function slugify(value) {
        return String(value == null ? '' : value)
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
    }

    function trackSlugAt(index) {
        var track = TRACKS[index];
        var slug = slugify(track && track.id);
        return slug || ('track-' + (index + 1));
    }

    function trackIndexBySlug(slug) {
        if (!slug) return -1;
        for (var i = 0; i < TRACKS.length; i += 1) {
            if (trackSlugAt(i) === slug) return i;
        }
        return -1;
    }

    /* 当前地址是不是 /music/<slug>/（或 /music/<slug>/index.html） */
    function readTrackSlugFromPath() {
        var matched = /\/music\/([a-z0-9-]+)\/(?:index\.html)?$/i.exec(window.location.pathname);
        return matched ? matched[1].toLowerCase() : '';
    }

    function siteDisplayTitle() {
        var meta = document.querySelector('meta[property="og:site_name"]');
        return (meta && meta.getAttribute('content')) || SITE_TITLE_FALLBACK;
    }

    /* 和静态页 <title> 保持同一格式：歌名 · 音乐 · 站点名 */
    function trackDocumentTitle(track) {
        var title = String(track && track.title || '').trim();
        return (title ? title + ' · ' : '') + '音乐 · ' + siteDisplayTitle();
    }

    function trackPageUrlAt(index) {
        return resolveUrl('music/' + trackSlugAt(index) + '/');
    }

    var MODES = ['list', 'shuffle', 'one'];
    var MODE_TEXT = { list: '顺序播放', shuffle: '随机播放', one: '循环播放' };
    var STORAGE_KEY = 'annie-music-prefs-v1';
    /* core.js 里同名常量 + todayKey() 必须保持一致：引擎是懒加载的，
       首屏读不到它的锁，只能自己看一遍 localStorage。改一处记得同步另一处
       （和 normalizeVolume 一样，是刻意的重复）。 */
    var LOCK_KEY = 'annie-music-lockout';
    /* 和 core.js 的 COOLDOWN_KEY 必须一致：失败次数 / 等待截止时间落盘，
       刷新页面后首屏就能接着显示倒计时（引擎还没加载时由本文件自己走秒）。 */
    var COOLDOWN_KEY = 'annie-music-cooldown-v1';
    var DEFAULT_ACCENT = '#b45f74';

    /* 播放不出来时统一说这句：限流、防盗链、直链过期，对访客来说都是
       「今天听不了了」。具体额度规则不出现在页面上。
       等待期（retryIn > 0）内不显示这句 —— 那会儿说「明天再来」和
       「10 秒后可重试」互相打架，见 errorText()。 */
    var ERROR_TEXT = {
        quota: '当前 IP 今日播放额度已用完，请明天再来',
        blocked: '浏览器拦截了播放，请再点一次',
        play: '播放失败，请稍后再试',
        module: '播放器没加载出来，点一下重试'
    };

    var ICONS = {
        play: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8.2 5.4v13.2L19 12z"/></svg>',
        pause: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 5.5h2.9v13H8zM13.1 5.5H16v13h-2.9z"/></svg>',
        prev: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 5.5h1.8v13H7zM18.5 5.6v12.8L9.6 12z"/></svg>',
        next: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M15.2 5.5H17v13h-1.8zM5.5 5.6v12.8L14.4 12z"/></svg>',
        list: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h16M4 12h16M4 17h10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
        close: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.4 6.4l11.2 11.2M17.6 6.4L6.4 17.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
        modeList: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h11M4 12h11M4 17h7" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M17.4 15.2l2.1 1.8-2.1 1.8M19.5 17H15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        modeShuffle: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h3.2l9.6 10H20M4 17h3.2l2.6-2.7M13.4 9.6L16.8 7H20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M17.6 4.6L20 7l-2.4 2.4M17.6 14.6L20 17l-2.4 2.4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        modeOne: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h11M4 12h11M4 17h7" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M17.4 14.4l1.6-1.1v5.9M16.4 19.2h4.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        /* 播放页专用：收起（顶部那颗）、音量 */
        chevronDown: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 9.4l6 6 6-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        chevronUp: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 14.6l6-6 6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        volume: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 9.5h3l3.6-3.1v11.2L8 14.5H5z" fill="currentColor"/><path d="M15 9.2a3.7 3.7 0 010 5.6M17.4 6.9a7 7 0 010 10.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
        /* 全屏 / 退出全屏：四个角括号朝外（展开）和朝内（收起） */
        fullscreen: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9.5 4H4v5.5M14.5 4H20v5.5M9.5 20H4v-5.5M14.5 20H20v-5.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        fullscreenExit: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 9.5h5.5V4M20 9.5h-5.5V4M4 14.5h5.5V20M20 14.5h-5.5V20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        volumeOff: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 9.5h3l3.6-3.1v11.2L8 14.5H5z" fill="currentColor"/><path d="M15.4 9.6l4.2 4.8M19.6 9.6l-4.2 4.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>'
    };

    /* ---------------- 基础状态 ---------------- */

    var baseUrl = resolveBase();
    var engine = null;
    var engineLoading = null;
    /* 还没开始放就点歌词：起播位置先记着，等音频真正开始（'play'）再补一次 seek。
       元数据没到之前设的 currentTime 只能算「期望位置」，各家浏览器不一定认。 */
    var pendingPlaySeek = null;
    var dockDismissed = false;
    var cardVisible = true;
    var seeking = false;

    /* 首屏就把音量偏好读出来，别等 core.js（点播放才加载）起来后再回推 ——
       否则有历史记录时，卡片会先显示默认 70%、点播放后「跳」到上次的音量。
       ui.js 和 core.js 读的是同一份 localStorage（STORAGE_KEY），且用同一套
       校验回退：无效值一律回退到 0.3，两边永远不会算出不同的初始音量。 */
    var initialPrefs = readPrefs();

    /* 今天已经被锁死（失败阶梯爬到 60 秒）：首屏就说清楚，别让用户先点一下
       才发现听不了。引擎起来后 init() 会再判一次，结论一致。 */
    var lockedOnLoad = readLockedToday();

    function readLockedToday() {
        try {
            var raw = localStorage.getItem(LOCK_KEY);
            if (!raw) return false;
            var date = new Date();
            return raw === date.getFullYear() + '-' + (date.getMonth() + 1) + '-' + date.getDate();
        } catch (error) {
            return false;
        }
    }

    function uiTodayKey() {
        var date = new Date();
        return date.getFullYear() + '-' + (date.getMonth() + 1) + '-' + date.getDate();
    }

    /* 刷新 / 重开页面后接上 core.js 落盘的等待期与失败次数（跨天作废） */
    function readCooldownToday() {
        try {
            var raw = JSON.parse(localStorage.getItem(COOLDOWN_KEY) || 'null');
            if (!raw || typeof raw !== 'object' || raw.day !== uiTodayKey()) return null;
            var failures = parseInt(raw.failures, 10);
            if (!isFinite(failures) || failures < 0) failures = 0;
            if (failures > 8) failures = 8;
            var retryAt = Number(raw.retryAt);
            if (!isFinite(retryAt) || retryAt < 0) retryAt = 0;
            return { failures: failures, retryAt: retryAt };
        } catch (error) {
            return null;
        }
    }

    var cooldownOnLoad = readCooldownToday();
    var initialCooldownAt = cooldownOnLoad && cooldownOnLoad.retryAt > Date.now()
        ? cooldownOnLoad.retryAt
        : 0;
    var initialRetryIn = initialCooldownAt
        ? Math.ceil((initialCooldownAt - Date.now()) / 1000)
        : 0;

    /* 直接打开 /music/<slug>/ 时先把选中曲目定在那首（不播放；引擎起来后沿用） */
    var initialTrackIndex = trackIndexBySlug(readTrackSlugFromPath());
    if (initialTrackIndex < 0) initialTrackIndex = 0;

    var state = {
        index: initialTrackIndex,
        playing: false,
        buffering: false,
        error: (lockedOnLoad || initialRetryIn > 0) ? 'quota' : '',
        /* 失败链：failures 是连续失败次数，retryIn 是还剩几秒才能再请求，
           locked 是「今天已经彻底放不出来」（失败阶梯涨到 60 秒就锁到明天）。
           首屏先从 localStorage 恢复，刷新页面不会把倒计时清零。 */
        failures: cooldownOnLoad ? cooldownOnLoad.failures : 0,
        retryIn: initialRetryIn,
        locked: lockedOnLoad,
        currentTime: 0,
        duration: TRACKS[initialTrackIndex] ? Number(TRACKS[initialTrackIndex].duration) || 0 : 0,
        mode: MODES.indexOf(initialPrefs.mode) >= 0 ? initialPrefs.mode : 'list',
        volume: normalizeVolume(initialPrefs.volume, 0.3),
        muted: initialPrefs.muted === true,
        count: TRACKS.length
    };

    /* 引擎还没加载时，首屏恢复的等待期由这里按绝对时间戳走秒；引擎起来后
       立刻交给 core.js 的 retryTick，避免两套计时器互相覆盖。 */
    var initialCooldownTimer = 0;

    function stopInitialCooldownTick() {
        if (!initialCooldownTimer) return;
        window.clearInterval(initialCooldownTimer);
        initialCooldownTimer = 0;
    }

    function startInitialCooldownTick() {
        if (!initialCooldownAt || initialCooldownAt <= Date.now()) return;
        stopInitialCooldownTick();
        initialCooldownTimer = window.setInterval(function () {
            if (engine) { stopInitialCooldownTick(); return; }
            var remain = initialCooldownAt - Date.now();
            if (remain <= 0) {
                initialCooldownAt = 0;
                stopInitialCooldownTick();
                state.retryIn = 0;
                if (!state.locked && state.error !== 'blocked') state.error = '';
                renderAll();
                return;
            }
            var seconds = Math.ceil(remain / 1000);
            if (seconds !== state.retryIn) {
                state.retryIn = seconds;
                renderAll();
            }
        }, 250);
    }

    function resolveBase() {
        var self = document.currentScript;
        if (self && self.src) {
            try { return new URL('..', self.src).href; } catch (error) {}
        }
        return document.baseURI;
    }

    function readPrefs() {
        try {
            var prefs = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
            return prefs && typeof prefs === 'object' ? prefs : {};
        } catch (error) {
            return {};
        }
    }

    /* 和 core.js 里同名函数保持一致：数字且在 0~1 之间才认，否则回退默认值。
       两边改一处就要改另一处，不然首屏显示和真实播放音量又会不一致。 */
    function normalizeVolume(value, fallback) {
        var number = Number(value);
        if (typeof value !== 'number' || !isFinite(number) || number < 0 || number > 1) {
            return fallback;
        }
        return number;
    }

    function resolveUrl(path) {
        if (!path) return '';
        if (/^(https?:|data:|blob:)/i.test(path)) return path;
        try { return new URL(String(path).replace(/^\.?\//, ''), baseUrl).href; } catch (error) { return path; }
    }

    /* 歌曲页的标签图标 / 主屏图标跟着正在播放的歌走（有封面用封面，没封面回站点图标）；
       和 tools/build-posts.js 生成的 /music/<slug>/ 静态 head 保持同一套规则。 */
    var SITE_ICON_URL = resolveUrl('favicon.svg');
    var SITE_APPLE_ICON_URL = resolveUrl('images/apple-touch-icon.png');

    function iconMimeForUrl(url) {
        var clean = String(url).split(/[?#]/)[0].toLowerCase();
        if (/\.jpe?g$/.test(clean)) return 'image/jpeg';
        if (/\.png$/.test(clean)) return 'image/png';
        if (/\.webp$/.test(clean)) return 'image/webp';
        if (/\.gif$/.test(clean)) return 'image/gif';
        return '';
    }

    function syncPageIcon(track) {
        var cover = track && track.cover ? resolveUrl(track.cover) : '';
        var icon = document.querySelector('link[rel="icon"]');
        if (icon) {
            if (cover) {
                var type = iconMimeForUrl(cover);
                icon.setAttribute('href', cover);
                if (type) icon.setAttribute('type', type);
                else icon.removeAttribute('type');
            } else {
                icon.setAttribute('href', SITE_ICON_URL);
                icon.setAttribute('type', 'image/svg+xml');
            }
        }
        var apple = document.querySelector('link[rel="apple-touch-icon"]');
        if (apple) apple.setAttribute('href', cover || SITE_APPLE_ICON_URL);
    }

    /* 分享卡片元信息（og / twitter / image_src）也跟着当前歌曲走。
       从首页点播放时地址只是 SPA 改写成 /music/<slug>/，如果不同步这里，
       微信等抓取当前页面 DOM 分享时，标题变了但缩略图还是首页的 share_cover。 */
    var SITE_DESC_FALLBACK = '记录阅读、成长和日常灵感。';

    function setMetaContent(selector, value) {
        var el = document.head.querySelector(selector);
        if (el) el.setAttribute('content', value);
    }

    function trackShareDesc(track) {
        var who = [];
        if (track.artist) who.push(String(track.artist).trim());
        if (track.album) who.push('专辑《' + String(track.album).trim() + '》');
        var text = '在 Annie 的音乐页收听《' + String(track.title || '').trim() + '》' +
            (who.length ? ' - ' + who.join(' · ') : '') +
            '，附歌词与完整曲目列表。';
        var chars = Array.from(text);
        return chars.length > 120 ? chars.slice(0, 120).join('') + '…' : chars.join('');
    }

    function syncPageShareMeta(track) {
        var title, desc, url, image;
        if (track) {
            title = trackDocumentTitle(track);
            desc = trackShareDesc(track);
            url = trackPageUrlAt(state.index);
            image = track.cover ? resolveUrl(track.cover) : resolveUrl('share_cover.jpg');
        } else {
            title = siteDisplayTitle();
            desc = SITE_DESC_FALLBACK;
            url = resolveUrl('.');
            image = resolveUrl('share_cover.jpg');
        }
        setMetaContent('meta[name="description"]', desc);
        setMetaContent('meta[property="og:title"]', title);
        setMetaContent('meta[property="og:description"]', desc);
        setMetaContent('meta[property="og:url"]', url);
        setMetaContent('meta[property="og:image"]', image);
        setMetaContent('meta[name="twitter:title"]', title);
        setMetaContent('meta[name="twitter:description"]', desc);
        setMetaContent('meta[name="twitter:image"]', image);
        var imageSrc = document.head.querySelector('link[rel="image_src"]');
        if (imageSrc) imageSrc.setAttribute('href', image);
    }

    function formatTime(seconds) {
        var total = Math.max(0, Math.floor(Number(seconds) || 0));
        return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
    }

    function currentTrack() {
        return TRACKS[state.index] || TRACKS[0] || null;
    }

    function subTitle(track) {
        if (!track) return '';
        return [track.artist, track.album].filter(Boolean).join(' · ');
    }

    /* 播放浮层打开时，把地址栏和标签页标题同步成当前歌曲的独立链接
       /music/<slug>/ —— 复制 / 分享出去的链接就是这首歌，标签标题也带歌名。
       关闭浮层时恢复到打开前的地址和标题（通常是首页 / 与站点默认标题）。 */
    var playerReturnPath = null;
    var playerReturnTitle = null;

    function sitePath() {
        try { return new URL(baseUrl).pathname; } catch (error) { return '/'; }
    }

    function syncTrackRoute() {
        if (!playerOpen) return;
        var track = currentTrack();
        if (!track) return;
        var title = trackDocumentTitle(track);
        if (document.title !== title) document.title = title;
        syncPageIcon(track);
        syncPageShareMeta(track);
        try {
            var next = new URL('music/' + trackSlugAt(state.index) + '/', baseUrl);
            if (next.pathname !== window.location.pathname) {
                history.replaceState(history.state, '', next.pathname);
            }
        } catch (error) {}
    }

    function rememberPlayerRoute() {
        var onTrackPath = !!readTrackSlugFromPath();
        playerReturnPath = onTrackPath ? sitePath() : (window.location.pathname + window.location.search);
        playerReturnTitle = onTrackPath ? siteDisplayTitle() : document.title;
    }

    function restorePlayerRoute() {
        if (playerReturnPath == null) return;
        var target = playerReturnPath;
        var title = playerReturnTitle;
        playerReturnPath = null;
        playerReturnTitle = null;
        try {
            if (target !== window.location.pathname + window.location.search) {
                history.replaceState(history.state, '', target);
            }
        } catch (error) {}
        if (title && document.title !== title) document.title = title;
        syncPageIcon(null);
        syncPageShareMeta(null);
    }

    /* ---------------- 元素 ---------------- */

    var card = document.querySelector('[data-music-card]');

    var el = {
        cover: document.getElementById('musicEntryCover'),
        art: document.getElementById('musicEntryArt'),
        title: document.getElementById('musicEntryTitle'),
        meta: document.getElementById('musicEntryMeta'),
        toggle: document.getElementById('musicEntryToggle'),
        progress: document.getElementById('musicEntryProgress'),
        bar: document.getElementById('musicEntryBar'),
        fill: document.getElementById('musicEntryFill'),
        time: document.getElementById('musicEntryCurTime'),
        duration: document.getElementById('musicEntryDuration'),
        listToggle: document.getElementById('musicListToggle'),
        volBar: document.getElementById('musicEntryVolBar'),
        volFill: document.getElementById('musicEntryVolFill'),
        volValue: document.getElementById('musicEntryVolValue'),
        mute: document.getElementById('musicEntryMute'),
        list: document.getElementById('musicEntryList'),
        sheetClose: document.getElementById('musicSheetClose'),
        rows: document.getElementById('musicCardList')
    };

    var dock = null;
    var dockEl = null;
    var dockRows = null;
    var dockBackdrop = null;

    /* ---------------- 引擎（懒加载） ---------------- */

    function loadStyle(href) {
        return new Promise(function (resolve) {
            var link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = href;
            link.setAttribute('data-music-style', '');
            link.onload = function () { resolve(); };
            link.onerror = function () { resolve(); }; /* 样式失败也要继续，否则永远播不了 */
            document.head.appendChild(link);
        });
    }

    function loadScript(href) {
        return new Promise(function (resolve, reject) {
            var script = document.createElement('script');
            script.src = href;
            script.async = false;
            script.onload = function () { resolve(); };
            script.onerror = function () { reject(new Error('加载失败：' + href)); };
            document.body.appendChild(script);
        });
    }

    function ensureEngine() {
        if (engine) return Promise.resolve(engine);
        if (engineLoading) return engineLoading;

        var dir = (card && card.getAttribute('data-music-module')) || 'music/';
        /* ⚠️ 不能用 document.baseURI：地址被 syncTrackRoute / syncUrlWithView 改成
           /music/<slug>/ 后，没有 <base> 的页面（首页 SPA、仓库根预览）baseURI
           会跟着变成嵌套路径，拼出 /music/<slug>/music/core.js 直接 404。
           baseUrl 是脚本启动时按 ui.js 自己的 src 算的站点根，之后不再变。 */
        var root = new URL(dir, baseUrl).href;

        engineLoading = loadStyle(root + 'dock.css')
            .then(function () { return loadScript(root + 'core.js'); })
            .then(function () {
                stopInitialCooldownTick();
                engine = window.AnnieMusic;
                engine.init(TRACKS, state.index);
                buildDock();
                /* subscribe 会立刻用当前状态回调一次，所以这里不用再手动 applyState */
                engine.subscribe(applyState);
                return engine;
            })
            .catch(function (error) {
                engineLoading = null;
                state.error = 'module';
                renderAll();
                throw error;
            });

        return engineLoading;
    }

    /* reason 是 core 的 emit 理由（'play' / 'track' / 'time' …），
       只有「点歌词起播」那一条收尾要用到它 */
    function applyState(next, reason) {
        var wasPlaying = state.playing;
        state.playing = next.playing;
        state.buffering = next.buffering;
        state.error = next.error;
        state.failures = Number(next.failures) || 0;
        state.retryIn = Number(next.retryIn) || 0;
        state.locked = next.locked === true;
        state.currentTime = next.currentTime;
        state.duration = next.duration || state.duration;
        state.index = next.index;
        state.mode = next.mode;
        state.volume = next.volume;
        state.muted = next.muted;
        renderAll();
        syncTrackRoute();

        /* 暂停时用户滚开了歌词 → 那时候不回中（见 scheduleLyricReturn）；
           重新起播就把「跟着唱到哪」这条规则接回来，照样停手 5 秒才回 */
        if (!wasPlaying && state.playing && lyric.detached) scheduleLyricReturn();
        /* 正在播放 → 暂停：撤掉「几秒后回中」的计时，暂停期间不接管歌词 */
        if (wasPlaying && !state.playing) cancelLyricReturn();

        /* 点歌词起播的收尾：真出声了（'play'）元数据一定到了，这时看真实位置
           有没有落在那一句上，偏了才补一次 seek（位置已经对就别白等一次缓冲）；
           换歌 / 出错就让这个期望位置作废 */
        if (pendingPlaySeek != null) {
            if (reason === 'play') {
                var target = pendingPlaySeek;
                pendingPlaySeek = null;
                if (engine && Math.abs((next.currentTime || 0) - target) > 1) {
                    markLyricSeek();
                    engine.seek(target);
                }
            } else if (reason === 'track' || reason === 'error') {
                pendingPlaySeek = null;
            }
        }
    }

    /* ---------------- 操作 ---------------- */

    function toggle() {
        if (engine) {
            engine.toggle();
            return;
        }
        setCardLoading(true);
        ensureEngine().then(function (instance) {
            setCardLoading(false);
            instance.toggle();
        }).catch(function () { setCardLoading(false); });
    }

    /* 首页音乐卡片的播放键：开始播放的同时打开播放器浮层。
       暂停仍然只暂停；迷你条里的播放键仍只管播放/暂停，不抢着开浮层。 */
    function toggleFromCard() {
        var current = engine ? engine.getState() : state;
        if (!current.playing) openPlayer();
        toggle();
    }

    function select(index) {
        if (engine) {
            var current = engine.getState();
            if (current.index === index && current.playing) engine.pause();
            else if (current.index === index) engine.play();
            else engine.play(index);
            return;
        }
        /* 引擎还没加载（第一次点歌）：先把界面和地址同步到目标曲目再拉引擎。
           否则 openPlayer() 紧跟着同步地址时会拿旧曲目写历史，关掉播放页
           一后退地址又跳回上一首。 */
        if (index !== state.index && TRACKS[index]) {
            state.index = index;
            state.duration = Number(TRACKS[index].duration) || 0;
            state.currentTime = 0;
            renderAll();
            syncTrackRoute();
        }
        setCardLoading(true);
        ensureEngine().then(function (instance) {
            setCardLoading(false);
            instance.play(index);
        }).catch(function () { setCardLoading(false); });
    }

    function step(direction) {
        ensureEngine().then(function (instance) {
            if (direction === 'next') instance.next();
            else instance.prev();
        }).catch(function () {});
    }

    function cycleMode() {
        ensureEngine().then(function (instance) {
            instance.cycleMode();
            /* emit('mode') 是同步的：这里读到的已经是切换后的模式 */
            notifyMode(instance.getState().mode);
        }).catch(function () {});
    }

    /* 切换播放模式后的轻提示：复用全站顶部轻提示（.site-toast，定义在 script.js，
       以 window.AnnieToast 暴露），文案和按钮 aria-label 用同一份 MODE_TEXT。 */
    function notifyMode(mode) {
        var text = MODE_TEXT[mode];
        if (!text || typeof window.AnnieToast !== 'function') return;
        window.AnnieToast('已切换为' + text);
    }

    /* 播放器里的轻提示统一走全站顶部提示（script.js 的 window.AnnieToast） */
    function notify(text, isError) {
        if (typeof window.AnnieToast === 'function') window.AnnieToast(text, isError);
    }

    function legacyCopyText(text) {
        if (typeof document.execCommand !== 'function') return false;
        var area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.top = '-9999px';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        var ok = false;
        try { ok = document.execCommand('copy'); } catch (error) { ok = false; }
        document.body.removeChild(area);
        return ok;
    }

    function copyShareText(text) {
        if (navigator.clipboard && window.isSecureContext && typeof navigator.clipboard.writeText === 'function') {
            return navigator.clipboard.writeText(text).then(
                function () { return true; },
                function () { return legacyCopyText(text); }
            );
        }
        return Promise.resolve(legacyCopyText(text));
    }

    /* 分享正在播放（或当前选中）的歌：链接就是它的独立页面 /music/<slug>/。
       微信内置浏览器走全站那套「复制链接 + 右上角分享引导浮层」；
       其它浏览器优先系统分享面板，不可用 / 被拒时退回复制链接并轻提示。 */
    function shareCurrentTrack() {
        var track = currentTrack();
        if (!track) return;
        var url = trackPageUrlAt(state.index);
        var title = trackDocumentTitle(track);
        function fallback() {
            copyShareText(url).then(function (ok) {
                notify(ok ? '歌曲链接已复制' : '复制失败，可长按地址栏手动复制', !ok);
            });
        }
        var bridge = window.AnnieShareInWeChat;
        if (typeof bridge === 'function'
            && typeof bridge.isWeChat === 'function'
            && bridge.isWeChat()) {
            bridge(url);
            return;
        }
        if (typeof window.AnnieSystemShare === 'function') {
            if (!window.AnnieSystemShare({ title: title, url: url }, fallback)) fallback();
            return;
        }
        if (typeof navigator.share === 'function') {
            try {
                var result = navigator.share({ title: title, url: url });
                if (result && typeof result.then === 'function') {
                    result.catch(function (error) {
                        if (error && error.name === 'AbortError') return;
                        fallback();
                    });
                    return;
                }
            } catch (error) {
                if (error && error.name === 'AbortError') return;
            }
        }
        fallback();
    }

    function seekRatio(ratio) {
        ensureEngine().then(function (instance) {
            /* 标记要在 seek 之前打：engine 的 emit 是同步的，
               标记放后面的话这一次渲染已经画完了 */
            markLyricSeek();
            instance.seekRatio(ratio);
        }).catch(function () {});
    }

    /* 点歌单里的一首：让它唱起来，再把播放页拉出来。
       点的是正在放的那一首时**不动播放状态**（否则「想进播放页」会变成
       「给暂停了」）；那一首只是暂停着，就接着放。 */
    function playFromRow(index) {
        var current = engine ? engine.getState() : state;
        if (current.index !== index || !current.playing) select(index);
        /* 卡片歌单的窄屏浮层这时候该退场了：播放浮层在它上面，
           留着它等于关掉播放浮层后还挡着一层歌单。
           浮层有自己的历史记录，先退掉它、落地后再拉播放页，
           否则栈里多一层，返回键要多按一次。 */
        if (cardSheet.open) requestCloseCardSheet('tap', true, openPlayer);
        else openPlayer();
    }

    /* 跳到一个绝对时间点（歌词点句用）。引擎没起来就先拉起来，
       拉不起来（限流 / 直链坏了）就什么都不做 —— core.js 自己会报错。 */
    function seekSeconds(seconds) {
        ensureEngine().then(function (instance) {
            markLyricSeek();
            instance.seek(seconds);
        }).catch(function () {});
    }

    /* 点歌词那一句。**还没开始放**的时候这一下就等于「从这一句开始听」：
       先起播再跳（顺序不能反 —— core 的 load() 会把 currentTime 归零）。
       已经放过（就算是暂停着）就只跳位置，不替用户按下播放。 */
    function playFromLyric(seconds) {
        ensureEngine().then(function (instance) {
            var current = instance.getState();
            var idle = !current.playing && !(current.currentTime > 0);

            markLyricSeek();
            if (idle) instance.play(current.index);

            /* ⚠️ 这一行必须排在 play() 后面：起播会 emit('track')，
               而 applyState 收到 'track' 就把待补的起播位置作废（见那里）。 */
            pendingPlaySeek = idle ? seconds : null;

            /* 起播可能把 currentTime 归零（load 里做的），这里再跳一次才落到点上。
               两次都是瞬时居中，同一帧里完成，看不到中间位置。 */
            markLyricSeek();
            instance.seek(seconds);
        }).catch(function () {});
    }

    /* 音量条拖到哪就是哪：先把界面刷成目标值（不等引擎，手感才跟手），
       再让引擎跟上。卡片和播放页共用这一份。 */
    function applyVolumeUi(ratio) {
        var value = Math.max(0, Math.min(1, Number(ratio) || 0));
        var percentText = Math.round(value * 100) + '%';
        var width = (value * 100).toFixed(1) + '%';
        if (el.volBar) el.volBar.style.setProperty('--progress', width);
        if (el.volFill) el.volFill.style.width = width;
        if (el.volValue) el.volValue.textContent = percentText;
        if (player) {
            player.volBar.style.setProperty('--progress', width);
            player.volFill.style.width = width;
        }
    }

    function setVolumeRatio(ratio) {
        applyVolumeUi(ratio);
        ensureEngine().then(function (instance) {
            instance.setVolume(Math.max(0, Math.min(1, Number(ratio) || 0)));
        }).catch(function () {});
    }

    function setCardLoading(loading) {
        if (el.toggle) el.toggle.dataset.loading = loading ? 'true' : 'false';
        if (loading && el.meta && !state.error) {
            el.meta.textContent = '正在加载播放器…';
        }
    }

    /* ---------------- 渲染 ---------------- */

    /* 有等待期就先说还剩多少秒 —— 这时候让用户点播放是没用的（引擎会
       直接拦掉），必须把「为什么点了没反应」写出来。等待结束后才回到
       普通失败文案。seconds 由引擎按时间戳算，UI 不自己倒计时。 */
    function errorText() {
        if (!state.error) return '';
        if (state.retryIn > 0 && state.error !== 'blocked') {
            return '请求次数过多，请 ' + state.retryIn + ' 秒后再试';
        }
        return ERROR_TEXT[state.error] || '';
    }

    /* 播放条信息区只有一百来像素宽：用 WORD JOINER 把「已用完」「请明天再来」连住，
       长错误句优先断在「已用完」前 / 逗号后，不会把「用完」拆到两行。 */
    function dockErrorText(text) {
        return String(text || '')
            .replace('已用完', '已\u2060用\u2060完')
            .replace('请明天再来', '请\u2060明\u2060天\u2060再\u2060来');
    }

    /* 卡片歌单、迷你播放条、播放浮层读的是同一份数据，写一处就够了。 */
    function renderAll() {
        renderCard();
        renderDock();
        renderPlayer();
    }

    function renderCard() {
        if (!card) return;
        var track = currentTrack();
        if (!track) {
            if (el.title) el.title.textContent = '还没有曲目';
            if (el.meta) el.meta.textContent = '';
            return;
        }

        var error = state.error ? errorText() : '';
        var duration = state.duration || Number(track.duration) || 0;
        var percent = duration ? Math.min(100, (state.currentTime / duration) * 100) : 0;

        card.dataset.playing = state.playing ? 'true' : 'false';
        card.dataset.error = error ? 'true' : 'false';

        if (el.title) el.title.textContent = track.title;
        if (el.meta) {
            el.meta.textContent = error
                ? error
                : (track.artist ? track.artist + ' · ' : '') + '共 ' + TRACKS.length + ' 首';
        }

        applyCover(track);

        if (el.fill) el.fill.style.width = percent.toFixed(2) + '%';
        /* 滑块要跟着进度走：把百分比写进 --progress，CSS 用它定位滑块 */
        if (el.bar) el.bar.style.setProperty('--progress', percent.toFixed(2) + '%');
        if (el.time) el.time.textContent = formatTime(state.currentTime);
        if (el.duration) el.duration.textContent = formatTime(duration);
        if (el.bar) {
            el.bar.setAttribute('aria-valuemax', String(Math.round(duration) || 0));
            el.bar.setAttribute('aria-valuenow', String(Math.round(state.currentTime) || 0));
            el.bar.setAttribute('aria-valuetext', formatTime(state.currentTime) + ' / ' + formatTime(duration));
        }
        card.dataset.muted = state.muted ? 'true' : 'false';
        var volumePercent = Math.round((state.muted ? 0 : state.volume) * 100);
        if (el.volFill) el.volFill.style.width = volumePercent + '%';
        if (el.volBar) {
            el.volBar.style.setProperty('--progress', volumePercent + '%');
            el.volBar.setAttribute('aria-valuenow', String(volumePercent));
        }
        if (el.volValue) el.volValue.textContent = volumePercent + '%';

        if (el.toggle) {
            var loading = state.buffering || (!engine && !!engineLoading);
            el.toggle.dataset.playing = state.playing ? 'true' : 'false';
            el.toggle.dataset.loading = loading ? 'true' : 'false';
            el.toggle.setAttribute('aria-pressed', state.playing ? 'true' : 'false');
            el.toggle.setAttribute('aria-label', state.playing
                ? '暂停'
                : (state.locked ? '今日不可再试' : (error ? '重试播放' : '播放')));
        }

        markRows(el.rows);
    }

    /* ---------------- 封面占位 ----------------
       切歌时封面图往往还没解码完。原来 src 一设就把黑胶藏起来，
       那块圆会空白一下（甚至留着上一首的残影）。现在改成：
       先让黑胶顶着，等 <img> 真的 load 了再淡出黑胶、露出封面。

       loadedCovers 记本次会话里已经成功解码过的封面地址：切回听过的歌时直接
       换图，不再走一遍 260ms 的黑胶淡出（否则来回切歌会一直在闪唱片）。
       浏览器此时手里有缓存，设 src 后基本当帧就能画出来，不会留空白。

       幂等：src 没变且已就绪就什么都不做 ——
       renderCard 跟着 timeupdate 每秒跑好几次，不能每次都把黑胶翻回来。 */
    var loadedCovers = {};

    function setCoverArt(art, img, url, alt) {
        if (!art || !img) return;
        if (!url) {
            img.hidden = true;
            art.dataset.cover = 'false';
            return;
        }
        if (alt) img.alt = alt;
        if (img.getAttribute('src') !== url) {
            /* 换封面：之前成功解码过的直接显示，第一次见的先退回黑胶等 load */
            if (loadedCovers[url]) {
                img.hidden = false;
                art.dataset.cover = 'true';
            } else {
                art.dataset.cover = 'false';
                img.hidden = true;
            }
            img.setAttribute('src', url);
        } else if (loadedCovers[url] && img.complete && img.naturalWidth > 0) {
            /* src 没变、已经就绪：保持显示（timeupdate 每秒都会走到这里） */
            img.hidden = false;
            art.dataset.cover = 'true';
        }
    }

    /* load / error 只绑一次（页面上一共就这两个封面 img）。 */
    function watchCoverArt(art, img) {
        if (!art || !img || img.dataset.coverWatch === '1') return;
        img.dataset.coverWatch = '1';
        img.addEventListener('load', function () {
            var src = img.getAttribute('src');
            if (src) loadedCovers[src] = true;
            img.hidden = false;
            art.dataset.cover = 'true';
        });
        /* 封面挂了就停在那张黑胶上，别露出浏览器的破图图标 */
        img.addEventListener('error', function () {
            var src = img.getAttribute('src');
            if (src) delete loadedCovers[src];
            img.hidden = true;
            art.dataset.cover = 'false';
        });
    }

    function applyCover(track) {
        if (!el.art) return;
        var url = track.cover ? resolveUrl(track.cover) : '';
        setCoverArt(el.art, el.cover, url, track.title + ' 封面');
        if (!url) el.art.style.setProperty('--art-accent', track.accent || DEFAULT_ACCENT);
    }

    function markRows(list) {
        if (!list) return;
        var rows = list.children;
        for (var i = 0; i < rows.length; i += 1) {
            var row = rows[i];
            var isCurrent = Number(row.dataset.index) === state.index;
            row.classList.toggle('is-current', isCurrent);
            row.classList.toggle('is-playing', isCurrent && state.playing);
            var button = row.querySelector('.mt-row-hit');
            if (button) {
                if (isCurrent) button.setAttribute('aria-current', 'true');
                else button.removeAttribute('aria-current');
            }
        }
    }

    /* ---------------- 播放列表行 ----------------
     * deferCover：封面先不挂 src，只放 data-src，等这一行所在的列表
     * 真正露出来、入场动画演完再挂（见 loadDeferredCovers）。
     * 音乐页那份必须这么做：视图第一次显示的那一刻如果同时开始解码
     * 十几张封面，解码会一直占着合成线程，350ms 的入场动画直接掉帧。 */
    function buildRows(list, variant, deferCover) {
        if (!list || list.dataset.built === '1' || !TRACKS.length) return;
        list.dataset.built = '1';

        TRACKS.forEach(function (track, index) {
            var item = document.createElement('li');
            item.className = 'mt-row' + (variant === 'lg' ? ' mt-row--lg' : '');
            item.dataset.index = String(index);

            /* 真链接：中键 / Ctrl 点能在新标签打开这首歌的独立地址 /music/<slug>/；
               普通点击仍由本模块接管（播这首 + 拉播放页），地址栏同步成同一地址。 */
            var button = document.createElement('a');
            button.className = 'mt-row-hit';
            button.href = trackPageUrlAt(index);
            button.setAttribute('aria-label', '播放 ' + track.title);

            var slot = document.createElement('span');
            slot.className = 'mt-slot';
            var num = document.createElement('span');
            num.className = 'mt-num';
            num.textContent = (index + 1 < 10 ? '0' : '') + (index + 1);
            var eq = document.createElement('span');
            eq.className = 'mt-eq';
            eq.setAttribute('aria-hidden', 'true');
            eq.innerHTML = '<i></i><i></i><i></i>';
            /* hover 时序号位置换成播放三角（CSS 控制显隐） */
            var play = document.createElement('span');
            play.className = 'mt-play';
            play.setAttribute('aria-hidden', 'true');
            play.innerHTML = ICONS.play;
            slot.appendChild(num);
            slot.appendChild(play);
            slot.appendChild(eq);

            var art = document.createElement('span');
            art.className = 'mt-art';
            art.setAttribute('aria-hidden', 'true');
            if (track.cover) {
                /* 封面走 <img> 而不是 background-image：只有真实解码完成
                   才能知道「什么时候可以盖掉黑胶」。列表行的 .mt-art 本身
                   就是一张黑胶，图片没就绪之前正好当占位。 */
                var cover = document.createElement('img');
                cover.className = 'mt-cover';
                cover.alt = '';
                cover.decoding = 'async';
                /* 收起的歌单 / 视口外的行先不下载，展开滚到时再取 —— 
                   lazy 的图不会触发 load，正好一直显示黑胶 */
                cover.loading = 'lazy';
                cover.addEventListener('load', function () {
                    cover.classList.add('is-ready');
                });
                cover.addEventListener('error', function () {
                    /* 加载失败就留着黑胶，不要把 <img> 换成破图 */
                    cover.classList.remove('is-ready');
                });
                if (deferCover) cover.dataset.src = resolveUrl(track.cover);
                else cover.src = resolveUrl(track.cover);
                art.appendChild(cover);
            } else {
                art.style.setProperty('--row-accent', track.accent || DEFAULT_ACCENT);
            }

            var text = document.createElement('span');
            text.className = 'mt-text';
            var title = document.createElement('span');
            title.className = 'mt-title';
            title.textContent = track.title;
            text.appendChild(title);
            if (subTitle(track)) {
                var sub = document.createElement('span');
                sub.className = 'mt-sub';
                sub.textContent = subTitle(track);
                text.appendChild(sub);
            }

            var time = document.createElement('span');
            time.className = 'mt-time';
            time.textContent = track.duration ? formatTime(track.duration) : '--:--';

            button.appendChild(slot);
            button.appendChild(art);
            button.appendChild(text);
            button.appendChild(time);
            button.addEventListener('click', function (event) {
                /* Ctrl / Cmd / Shift / Alt / 中键：交给浏览器按 href 开新标签 */
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                event.preventDefault();
                playFromRow(index);
                closeDockPanel();
            });
            button.addEventListener('keydown', function (event) {
                if (event.key !== ' ' && event.key !== 'Spacebar') return;
                event.preventDefault();
                playFromRow(index);
                closeDockPanel();
            });

            item.appendChild(button);
            list.appendChild(item);
        });

        markRows(list);
    }

    /* ---------------- 卡片交互 ---------------- */

    /* ---------------- 卡片歌单 · 窄屏浮层 ----------------
     * ≤640px 时点「播放列表」不再在卡片下方挂个小浮层，而是把整块搬到
     * body 上，做成 404.html「获取联系」那种贴底浮层：背板淡入、面板从下沿
     * 升起来、上圆角，收起 0.22s 落回去。
     * 为什么必须搬家：卡片在 .hero-player 里（带 z-index），position: fixed
     * 待在里头会被那个层叠上下文压住，背板也盖不住整页。
     * 桌面（>640px）还是卡片下方/上方那个小浮层，逻辑一行没动。
     */
    var cardSheet = {
        open: false, parent: null, anchor: null, backdrop: null, timer: null,
        /* 窄屏浮层占一层历史：打开时压一条带 annieMusicSheet 标记的记录，
           返回键先退回它 → popstate 收起浮层、页面不动，再按一次才回上一页。
           和播放页浮层（pushPlayerHistory）同一套做法。 */
        history: false,
        exitReason: 'tap',
        exitImmediate: false,
        afterClose: null,
        /* 已经对浮层那条记录喊过 back()：popstate 是异步的，同一手势里
           背板 pointerdown + backdrop click 会连着来两次，不挡住就会退两层 */
        closing: false
    };

    function isCompactSheet() {
        return !!(window.matchMedia && window.matchMedia('(max-width: 640px)').matches);
    }

    function ensureSheetBackdrop() {
        if (cardSheet.backdrop) return cardSheet.backdrop;
        var node = document.createElement('div');
        node.className = 'music-sheet-backdrop';
        node.hidden = true;
        /* 点背板就收。pointerdown 那条在 bindOutsideClose 里（真机点击先来 pointerdown），
           这里补一条 click，指针事件被拦掉的场景 тоже 能关 */
        node.addEventListener('click', function () { requestCloseCardSheet('blur'); });
        document.body.appendChild(node);
        cardSheet.backdrop = node;
        return node;
    }

    function lockSheetScroll() {
        var root = document.documentElement;
        var gap = window.innerWidth - root.clientWidth;
        if (gap > 0) root.style.setProperty('--mm-gap', gap + 'px');
        else root.style.removeProperty('--mm-gap');
        root.classList.add('music-sheet-open');
    }

    function unlockSheetScroll() {
        var root = document.documentElement;
        root.classList.remove('music-sheet-open');
        root.style.removeProperty('--mm-gap');
    }

    function openCardSheet() {
        if (!el.list || cardSheet.open) return;
        var list = el.list;

        if (cardSheet.timer) {
            window.clearTimeout(cardSheet.timer);
            cardSheet.timer = null;
        }

        cardSheet.parent = list.parentNode;
        cardSheet.anchor = list.nextSibling;
        document.body.appendChild(list);

        /* 收起演到一半又被点开：别让它重新从屏幕底下爬一遍，
           给个短一半的进场，看起来像「收回又放出来」而不是「重开」 */
        var wasClosing = list.classList.contains('is-closing');
        list.classList.remove('is-closing');
        list.classList.add('is-sheet', 'is-open');
        if (wasClosing) list.style.setProperty('--me-enter-dur', '0.24s');
        else list.style.removeProperty('--me-enter-dur');
        list.setAttribute('tabindex', '-1');
        el.list.inert = false;
        cardSheet.open = true;
        loadDeferredCovers(el.rows);

        var backdrop = ensureSheetBackdrop();
        backdrop.hidden = false;
        backdrop.classList.remove('is-closing');
        backdrop.classList.add('is-open');

        if (card) card.classList.add('is-sheet-open');
        if (el.listToggle) el.listToggle.setAttribute('aria-expanded', 'true');
        lockSheetScroll();

        /* 焦点给浮层自己（tabindex=-1，outline:none）：键盘用户的 Tab 才会
           从浮层里开始，而不是在背板背后的卡片上走 */
        try { list.focus({ preventScroll: true }); } catch (error) {}

        /* 浮层真显示了才压历史，别让「样式 / 布局失败」留一条空记录 */
        pushCardSheetHistory();
    }

    function closeCardSheet(reason, immediate) {
        if (!cardSheet.open || !el.list) return;
        cardSheet.open = false;
        cardSheet.closing = false;
        var list = el.list;

        if (el.listToggle) el.listToggle.setAttribute('aria-expanded', 'false');
        if (card) card.classList.remove('is-sheet-open');
        list.inert = true;
        unlockSheetScroll();

        function finish() {
            cardSheet.timer = null;
            list.classList.remove('is-sheet', 'is-open', 'is-closing');
            list.removeAttribute('tabindex');
            if (cardSheet.backdrop) {
                cardSheet.backdrop.classList.remove('is-open', 'is-closing');
                cardSheet.backdrop.hidden = true;
            }
            /* 搬回卡片原位：桌面那份样式全靠「在 .music-entry 里面」 */
            if (cardSheet.parent) {
                if (cardSheet.anchor && cardSheet.anchor.parentNode === cardSheet.parent) {
                    cardSheet.parent.insertBefore(list, cardSheet.anchor);
                } else {
                    cardSheet.parent.appendChild(list);
                }
            }
            cardSheet.parent = null;
            cardSheet.anchor = null;
            if (el.listToggle && document.contains(el.listToggle)) {
                try { el.listToggle.focus({ preventScroll: true }); } catch (error) {}
            }
        }

        if (immediate) {
            finish();
            return;
        }

        /* 收起：抽屉整块滑出屏幕，时长跟其它面板共用 --me-exit-dur；
           搬回卡片的时间必须跟动画对齐，否则会在半路上被「抽」回去。 */
        var preset = applyExitMotion(list, reason, 'sheet');
        applyExitMotion(cardSheet.backdrop, reason, 'sheet');

        list.classList.remove('is-open');
        list.classList.add('is-closing');
        if (cardSheet.backdrop) {
            cardSheet.backdrop.classList.remove('is-open');
            cardSheet.backdrop.classList.add('is-closing');
        }
        cardSheet.timer = window.setTimeout(finish, Math.round(preset.dur * 1000) + 24);
    }

    /* ---------------- 卡片歌单浮层的历史 ----------------
     * ≤640px 时这块是贴底抽屉，盖住整页，但它不是一个页面。不压记录的话，
     * 返回键要么直接离站、要么被别处的视图记录吞掉，浮层和画面就对不上。
     * 打开时压一条带 annieMusicSheet 的记录：系统返回先退回上一条，
     * popstate 认出标记没了就收起浮层、页面不动；再按一次才回上一个页面。
     *
     * 主动关闭（× / 背板 / Esc / 点歌 / 完整曲库）一律走 requestCloseCardSheet：
     * 先 back() 让记录退掉，等 popstate 落地再收，否则记录留在栈里，
     * 下次返回会「关一个已经关掉的浮层」。
     */
    function pushCardSheetHistory() {
        if (cardSheet.history) return;
        try {
            /* 「前进」退回一条旧的浮层记录时，先把标记摘掉再压新的一条。
               否则新浮层没有自己的可退层级，一按返回会连页面一起退走。 */
            var current = history.state;
            if (current && current.annieMusicSheet) {
                var cleaned = Object.assign({}, current);
                delete cleaned.annieMusicSheet;
                history.replaceState(cleaned, '', window.location.href);
            }
            var next = Object.assign({}, stampCurrentView(), {
                annieMusicSheet: true,
                annieScrollTop: Math.round(window.scrollY)
            });
            history.pushState(next, '', window.location.href);
            cardSheet.history = true;
        } catch (error) {
            cardSheet.history = false;
        }
    }

    function runCardSheetAfterClose() {
        var next = cardSheet.afterClose;
        cardSheet.afterClose = null;
        if (!next) return;
        /* 等这一轮 popstate 的所有监听器走完：ui.js 比 script.js 先注册，
           这里直接切视图会被 script.js 同一次 popstate 的还原覆盖回去。 */
        window.setTimeout(next, 0);
    }

    function requestCloseCardSheet(reason, immediate, afterClose) {
        if (!cardSheet.open) {
            if (afterClose) afterClose();
            return;
        }
        /* 背板 pointerdown 和 backdrop 的 click 是同一个手势里的两次请求：
           第一次已经喊了 back()，这里只补记后续动作，别再退一层 */
        if (cardSheet.closing) {
            if (afterClose) cardSheet.afterClose = afterClose;
            return;
        }
        cardSheet.exitReason = reason || 'tap';
        cardSheet.exitImmediate = !!immediate;
        if (afterClose) cardSheet.afterClose = afterClose;

        if (!cardSheet.history) {
            closeCardSheet(cardSheet.exitReason, cardSheet.exitImmediate);
            runCardSheetAfterClose();
            return;
        }
        cardSheet.closing = true;
        try {
            history.back();
        } catch (error) {
            cardSheet.closing = false;
            cardSheet.history = false;
            closeCardSheet(cardSheet.exitReason, cardSheet.exitImmediate);
            runCardSheetAfterClose();
        }
    }

    /* ---------------- 收起动效的三档参数 ----------------
     * 同样是「收起」，用户是怎么走的，它就该怎么消失：
     *   tap    再点一下按钮：意图明确，稍微快一点，带一点朝卡片的回缩；
     *   blur   点空白处：视线已经移开，慢半拍、飘一点，不抢注意力；
     *   scroll 滚轮滚走了：页面正在动，越快越好、纯淡出不带位移
     *          （有位移的话面板会像在「追」页面，看着更乱）。
     * 时长 / 缓动 / 位移都写进元素自己的 --me-exit-*，CSS 统一读，
     * 三档只是参数不同，收起的形状始终一致，不会各演各的。
     * dur 是整体（位移 + 高度），fade 略短 —— 让「消失」稍微先于「缩回」。
     * scale 目前只给迷你条面板用，卡片歌单不动缩放（小字经不起缩）。 */
    var EXIT_MOTION = {
        tap: { dur: 0.28, fade: 0.22, ease: 'cubic-bezier(0.4, 0, 0.2, 1)', shift: 6, scale: 0.992 },
        blur: { dur: 0.36, fade: 0.3, ease: 'cubic-bezier(0.4, 0, 0.2, 1)', shift: 3, scale: 0.996 },
        scroll: { dur: 0.2, fade: 0.16, ease: 'cubic-bezier(0.32, 0.72, 0, 1)', shift: 0, scale: 1 }
    };

    /* mode：'down' 卡片下方 / 'up' 卡片上方 / 'side' 右侧停靠 / 'sheet' 贴底抽屉。
       位移方向永远是「朝它弹出来的地方回去」。 */
    function applyExitMotion(root, reason, mode) {
        var preset = EXIT_MOTION[reason] || EXIT_MOTION.tap;
        if (!root) return preset;

        var shift = preset.shift;
        var x = 0;
        var y = 0;
        if (shift) {
            if (mode === 'side') x = -shift;
            else if (mode === 'up' || mode === 'sheet') y = shift;
            else y = -shift;
        }

        root.style.setProperty('--me-exit-dur', preset.dur + 's');
        root.style.setProperty('--me-exit-fade', preset.fade + 's');
        root.style.setProperty('--me-exit-ease', preset.ease);
        root.style.setProperty('--me-exit-x', x + 'px');
        root.style.setProperty('--me-exit-y', y + 'px');
        root.style.setProperty('--me-exit-scale', String(preset.scale));
        return preset;
    }

    /* ---------------- 卡片歌单 · 宽屏右侧停靠 ----------------
     * 容器是 1080 居中，视口一宽，卡片右边就空出一大片（1440 下约 490px）。
     * 与其把列表叠在卡片下面盖住正文，不如让它从卡片右边弹出来，
     * 正好落在「博客右边的空白」里：正文不被遮、下面内容也不用往下顶。
     *
     * 只在右侧真的放得下时才走这条路（见 canDockSide）；
     * 空间不够（1200 左右的窗口）仍然回落到卡片下方/上方那个小浮层。
     * 位置写死在 CSS（left: 100% + 14px），高度按「卡片顶部到视口底」算，
     * 由这里写进 --me-side-max，免得窗口矮的时候面板伸出屏幕。 */
    var SIDE_WIDTH = 320;
    var SIDE_GAP = 14;

    function canDockSide() {
        if (!card) return false;
        var rect = card.getBoundingClientRect();
        /* 留 16px 给页面右边距，别贴着视口边缘 */
        return window.innerWidth - rect.right - SIDE_GAP - 16 >= SIDE_WIDTH;
    }

    function syncSideMax() {
        if (!card) return;
        var rect = card.getBoundingClientRect();
        var avail = window.innerHeight - Math.max(rect.top, 16) - 24;
        /* 不要给下限：原来兜的 240 会在矮窗口里让面板伸到视口外，
           「打开完整曲库」直接被切掉。宁可少露几首，也要留在屏幕里。 */
        card.style.setProperty('--me-side-max', Math.round(Math.max(0, avail)) + 'px');
    }

    /* 歌单面板的两个尺寸：自然高度 ≈ 260（列表最多 192 + 上下内边距 +
       「打开完整曲库」），CSS 里的上限是 300。 */
    var LIST_MAX = 300;
    var LIST_NEED = 260;
    var LIST_GAP = 8;

    /* 吸顶导航常驻顶部，向上弹的面板要从它下沿开始算，
       否则会整块钻到导航底下（半透明模糊层只透出一条白边）。 */
    function headerBottom() {
        var header = document.querySelector('.site-header');
        if (!header) return 0;
        var rect = header.getBoundingClientRect();
        return Math.max(0, Math.min(rect.bottom, window.innerHeight));
    }

    /* 停靠与否只在「打开」时决定；收起时不要摘 is-list-side，
       否则面板会在淡出的这 0.18s 里先跳回卡片下面。 */
    function placeCardList() {
        if (!card) return;
        var rect = card.getBoundingClientRect();
        var side = canDockSide();
        card.classList.toggle('is-list-side', side);
        if (side) {
            card.style.removeProperty('--me-list-max');
            card.classList.remove('is-list-upward');
            syncSideMax();
            return;
        }

        /* 上下各量一遍再决定往哪边弹。只看「下面够不够」会在矮窗口里
           把面板整个顶到视口外（露出来的那一条还压在导航下面）；
           反过来只看上面，卡片靠顶时同样会顶出屏幕。
           所以：下面放得下就放下边，放不下才往上，且上面必须真的更宽裕；
           选定方向后按那边的剩余空间压高度，宁少露几首也不越界。 */
        var below = window.innerHeight - rect.bottom - LIST_GAP - 16;
        var above = rect.top - headerBottom() - LIST_GAP - 16;
        var up = below < LIST_NEED && above > below;
        var avail = up ? above : below;

        card.classList.toggle('is-list-upward', up);
        card.style.setProperty('--me-list-max',
            Math.round(Math.max(0, Math.min(LIST_MAX, avail))) + 'px');
    }

    function toggleCardList() {
        if (!card || !el.listToggle || !el.list) return;

        if (isCompactSheet()) {
            if (cardSheet.open) requestCloseCardSheet('tap');
            else openCardSheet();
            return;
        }

        /* 已展开 → 收起。走 closeCardList 是为了统一入口，
           场景参数也只有这一个地方需要维护 */
        if (card.classList.contains('is-list-open')) {
            closeCardList('tap');
            return;
        }

        card.classList.add('is-list-open');
        el.listToggle.setAttribute('aria-expanded', 'true');
        el.list.inert = false;
        loadDeferredCovers(el.rows);
        placeCardList();
    }

    function closeCardList(reason, afterClose) {
        if (!card || !el.listToggle || !el.list) {
            if (afterClose) afterClose();
            return;
        }
        if (cardSheet.open) {
            requestCloseCardSheet(reason, false, afterClose);
            return;
        }
        /* 已经收起来了就别再动：点空白和滚轮可能在同一帧连着来，
           第二次进来重设动画参数会让正在淡出的面板突然「跳」一下 */
        if (!card.classList.contains('is-list-open')) {
            if (afterClose) afterClose();
            return;
        }

        applyExitMotion(el.list, reason, card.classList.contains('is-list-side') ? 'side'
            : (card.classList.contains('is-list-upward') ? 'up' : 'down'));

        card.classList.remove('is-list-open');
        el.listToggle.setAttribute('aria-expanded', 'false');
        el.list.inert = true;
        if (afterClose) afterClose();
    }

    /* 点 / 滚到面板外面 → 收起面板。抽成一份，pointerdown（点）和 wheel（滚）
       共用，免得两边各写一套排除条件、越改越不一致。
       reason 决定收起动画：'blur' 点空白、'scroll' 滚走（见 EXIT_MOTION）。 */
    function dismissOpenPanels(target, reason) {
        /* 窄屏浮层：点背板 / 浮层外面就收（浮层自己已经搬到 body 上了）。
           收起后要挡住紧随其后的那一次 click，否则它会落到背后页面上（见 sheetClickGuard） */
        if (cardSheet.open) {
            if (el.list && el.list.contains(target)) return;
            requestCloseCardSheet(reason);
            armSheetClickGuard();
            return;
        }

        if (card && card.classList.contains('is-list-open')) {
            if (el.listToggle && el.listToggle.contains(target)) return;
            if (el.list && el.list.contains(target)) return;
            closeCardList(reason);
        }

        if (dock && dock.classList.contains('is-list-open')) {
            if (dockEl && dockEl.listBtn && dockEl.listBtn.contains(target)) return;
            if (dockEl && dockEl.panel && dockEl.panel.contains(target)) return;
            closeDockPanel(reason);
        }
    }

    /* 点背板收起浮层的同一次手势，不能再被背景页面收一次。
       pointerdown 一响面板就开始收，背板也可能很快收完（long press 时手指
       抬起来已经晚了几百毫秒）—— 那一次 click 于是落在背板后面的元素上。
       这里记一个短守卫，把它吞掉；新的 pointerdown 会立刻作废守卫，
       所以「收起来之后再点别的」照常生效。 */
    var sheetClickGuard = 0;

    function armSheetClickGuard() {
        sheetClickGuard = Date.now();
    }

    function consumeGuardedClick(event) {
        if (!sheetClickGuard) return;
        var armedAt = sheetClickGuard;
        sheetClickGuard = 0;
        /* 间隔太久说明是另一次点击，放过去 */
        if (Date.now() - armedAt > 1200) return;
        event.preventDefault();
        event.stopPropagation();
    }

    /* 点卡片歌单 / 迷你条歌单之外的地方 → 收起面板。
       用 document 级委托，但要排除开关本身和面板内部，
       否则点面板里的歌曲时刚触发播放就被这里关掉了。 */
    function bindOutsideClose() {
        document.addEventListener('pointerdown', function (event) {
            /* 新的一次按下就是新的一次点击，上一发守卫作废 */
            sheetClickGuard = 0;
            dismissOpenPanels(event.target, 'blur');
        }, true);

        /* 捕获阶段就要拦住：背板自己的 click 是冒泡阶段的监听，
           拦晚了背景页面（以及背板上那个关浮层的监听）都已经收到了 */
        document.addEventListener('click', consumeGuardedClick, true);

        /* 滚轮落在面板外面 → 顺手收起来：鼠标已经滚去别处看了，
           还挂着那块面板只会碍事。这里单独给一档更快的收起（'scroll'），
           页面在动的时候任何拖泥带水的动画都会显得卡。
           passive:true —— 只观察不拦截，绝不能拖慢正文滚动。 */
        document.addEventListener('wheel', function (event) {
            /* 横向滑动（shift + 滚轮、触控板横扫）不算「滚走了」 */
            if (!event.deltaY) return;
            dismissOpenPanels(event.target, 'scroll');
        }, { passive: true });
    }

    /* ---------------- 滚轮 · 只滚面板里的列表 ----------------
     * 面板是悬空的一张卡（右下角的迷你条歌单、宽屏停在右侧的歌单都是），
     * 浏览器默认会把「列表滚到头之后多出来的那点滚动」继续传给 body ——
     * 表现就是列表拉到底、整页跟着往下跑。
     *
     * 只在两种情况下 preventDefault：
     *   · 列表滚不动（歌太少，压根没有 overflow）；
     *   · 已经到顶 / 到底，还要往那个方向滚。
     * 中间状态完全交给浏览器，内部滚动保持原生手感（含触控板惯性）。
     * 落在面板的内边距 / 头部 / 「打开完整曲库」上时，手动把 delta 转给列表，
     * 否则那些地方会直接去滚页面。
     *
     * 必须 passive:false —— 否则 preventDefault 只是个摆设。
     */
    function wheelDelta(event) {
        /* deltaMode: 0 像素 / 1 行 / 2 页。行模式下 deltaY 只有 3，
           当像素加会几乎不动，按 16px 一行折一下 */
        return event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
    }

    function bindListWheel(root) {
        if (!root) return;
        root.addEventListener('wheel', function (event) {
            var delta = wheelDelta(event);
            if (!delta) return;

            /* 谁在滚：卡片歌单 / 窄屏浮层是里面的 ul（面板自己 overflow:hidden），
               迷你条歌单是面板自己（max-height + overflow:auto）。
               先看 ul 滚不滚得动；滚不动再看面板的 overflowY ——
               面板也是 hidden 的话就是真的没得滚，别把它的 scrollHeight
               （被 hidden 裁掉的那部分）当成可滚区域。 */
            var list = root.querySelector('.music-tracklist');
            if (!list || list.scrollHeight - list.clientHeight <= 1) {
                var overflowY = window.getComputedStyle(root).overflowY;
                list = /(auto|scroll)/.test(overflowY) ? root : null;
            }

            /* 没得滚：整块吃掉，别漏给正文 */
            if (!list || list.scrollHeight - list.clientHeight <= 1) {
                event.preventDefault();
                return;
            }

            var max = list.scrollHeight - list.clientHeight;

            if (list.contains(event.target)) {
                var atTop = list.scrollTop <= 0;
                var atBottom = list.scrollTop >= max - 1;
                if ((delta < 0 && atTop) || (delta > 0 && atBottom)) event.preventDefault();
                return;
            }

            /* 面板里但不在列表上（内边距、头部、底部链接）：手动转给列表 */
            event.preventDefault();
            list.scrollTop = Math.min(max, Math.max(0, list.scrollTop + delta));
        }, { passive: false });
    }

    function bindCard() {
        if (!card) return;

        /* 封面 <img> 的 load/error 只绑这一次，之后靠 data-cover 切换黑胶 */
        watchCoverArt(el.art, el.cover);

        /* 预热封面（只做一次）：鼠标移到卡片上 / 键盘聚焦 / 手指按下时就先下好，
           别等「打开完整曲库」点下去 —— 那时视图入场动画正在跑（见 warmCovers）。 */
        var warmed = false;
        function warmOnIntent() {
            if (warmed) return;
            warmed = true;
            warmCovers();
        }
        card.addEventListener('pointerenter', warmOnIntent, { passive: true });
        card.addEventListener('focusin', warmOnIntent);
        card.addEventListener('touchstart', warmOnIntent, { passive: true });

        /* 点封面 / 标题 / 歌手那一块 → 打开播放页（设计稿里红圈标的就是这一块）。
           播放键、上一首/下一首、进度、音量都在自己的按钮/滑杆上，不受影响；
           用 closest('[data-music]') 排除掉它们，免得点播放键反而跳走了。
           标题块额外补上 role/tabindex：原来只有鼠标能点，键盘用户进不去。 */
        var hit = card.querySelector('.music-entry-info');
        var art = card.querySelector('.music-entry-art');
        function openFromHit(event) {
            if (event.target.closest('button, input, a, [data-music]')) return;
            openPlayer();
        }
        if (hit) hit.addEventListener('click', openFromHit);
        if (art) art.addEventListener('click', openFromHit);
        if (hit) {
            hit.setAttribute('role', 'button');
            hit.setAttribute('tabindex', '0');
            hit.setAttribute('aria-label', '打开播放页');
            hit.addEventListener('keydown', function (event) {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                openPlayer();
            });
        }

        if (el.toggle) el.toggle.addEventListener('click', toggleFromCard);

        var prev = card.querySelector('[data-music="prev"]');
        var next = card.querySelector('[data-music="next"]');
        if (prev) prev.addEventListener('click', function () { step('prev'); });
        if (next) next.addEventListener('click', function () { step('next'); });

        if (el.listToggle && el.list) {
            el.listToggle.addEventListener('click', toggleCardList);
            el.list.inert = true;
            bindListWheel(el.list);
        }

        /* 开着歌单的时候改窗口大小：重新决定「停靠右侧 / 卡片下方 / 上方」，
           并刷新停靠面板的高度上限。rAF 节流，拖一次窗口只算一遍。 */
        var sideRaf = 0;
        window.addEventListener('resize', function () {
            if (!card || !el.list || cardSheet.open) return;
            if (!card.classList.contains('is-list-open')) return;
            if (isCompactSheet()) {
                /* 拉到手机宽度：右侧停靠/下拉都装不下，直接收回卡片 */
                closeCardList();
                return;
            }
            if (sideRaf) return;
            sideRaf = window.requestAnimationFrame(function () {
                sideRaf = 0;
                placeCardList();
            });
        });

        if (el.sheetClose) {
            el.sheetClose.addEventListener('click', function () { requestCloseCardSheet('tap'); });
        }

        document.addEventListener('keydown', function (event) {
            if (!cardSheet.open || event.key !== 'Escape') return;
            event.preventDefault();
            requestCloseCardSheet('tap');
        });

        /* 开着的时候把窗口拉宽了：立刻收回卡片里，
           否则那块会以浮层的定位留在 body 上 */
        if (window.matchMedia) {
            var compactQuery = window.matchMedia('(max-width: 640px)');
            var handleCompactChange = function () {
                if (!compactQuery.matches && cardSheet.open) requestCloseCardSheet('tap', true);
            };
            if (compactQuery.addEventListener) compactQuery.addEventListener('change', handleCompactChange);
            else if (compactQuery.addListener) compactQuery.addListener(handleCompactChange);
        }

        if (el.bar) bindSeek(el.bar, function (ratio) { seekRatio(ratio); });

        /* 音量进度条：点 / 拖到哪就是哪（和播放进度条同一套 bindSeek）。
           拖一下也会顺便把引擎加载起来，符合「点播放才加载」的约定。
           第三个参数是键盘行为：在音量条上按左右键调音量，
           别落到 bindSeek 默认的「快进 5 秒」上（以前就是这么错的）。 */
        if (el.volBar) {
            bindSeek(el.volBar, setVolumeRatio, function (event) {
                var step = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 0.05
                    : (event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -0.05 : 0);
                if (!step) return;
                event.preventDefault();
                setVolumeRatio((state.muted ? 0 : state.volume) + step);
            });
        }

        if (el.mute) {
            el.mute.addEventListener('click', function () {
                ensureEngine().then(function (instance) {
                    instance.toggleMute();
                }).catch(function () {});
            });
        }
    }

    /* 进度 / 音量共用的拖动条。
       onKey 可选：给了就由它处理键盘（音量条用它把左右键改成调音量），
       不给就是默认的「左右键 ±5 秒」。 */
    function bindSeek(bar, onSeek, onKey) {
        var dragging = false;

        function ratioOf(event) {
            var rect = bar.getBoundingClientRect();
            if (!rect.width) return 0;
            return (event.clientX - rect.left) / rect.width;
        }

        bar.addEventListener('pointerdown', function (event) {
            dragging = true;
            bar.classList.add('is-dragging');
            if (bar.setPointerCapture) {
                try { bar.setPointerCapture(event.pointerId); } catch (error) {}
            }
            onSeek(ratioOf(event));
            event.preventDefault();
        });
        bar.addEventListener('pointermove', function (event) {
            if (dragging) onSeek(ratioOf(event));
        });
        function stop(event) {
            if (!dragging) return;
            dragging = false;
            bar.classList.remove('is-dragging');
            if (bar.releasePointerCapture && event.pointerId != null) {
                try { bar.releasePointerCapture(event.pointerId); } catch (error) {}
            }
        }
        bar.addEventListener('pointerup', stop);
        bar.addEventListener('pointercancel', stop);

        bar.addEventListener('keydown', function (event) {
            if (onKey) {
                onKey(event);
                return;
            }
            var step = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 5
                : (event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -5 : 0);
            if (!step) return;
            event.preventDefault();
            ensureEngine().then(function (instance) {
                /* 走 seekSeconds：它会把「刚跳过进度」标记打上，
                   播放页里的歌词才会立刻跟着重新居中 */
                seekSeconds(instance.getState().currentTime + step);
            }).catch(function () {});
        });
    }

    /* ---------------- 迷你播放条 ---------------- */

    function buildDock() {
        if (dock || !TRACKS.length) return;

        dock = document.createElement('div');
        dock.className = 'music-dock';
        dock.setAttribute('role', 'region');
        dock.setAttribute('aria-label', '音乐播放条');
        dock.innerHTML = [
            /* 移动端折叠态的圆钮：点它展开成完整胶囊（桌面端 CSS 里 display:none） */
            '<button class="music-dock-fab" type="button" data-music="expand" aria-label="展开播放条" aria-expanded="false"><i class="ri-music-2-line" aria-hidden="true"></i></button>',
            '<span class="music-dock-progress" role="slider" tabindex="0" aria-label="播放进度" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0"><span class="music-dock-progress-fill"></span></span>',
            '<button class="music-dock-open" type="button" data-music="open-player" aria-label="打开播放页">',
            '    <span class="music-dock-art" data-cover="false"><img class="music-dock-cover" alt="" hidden><span class="music-dock-disc"></span></span>',
            '</button>',
            '<div class="music-dock-info">',
            '    <p class="music-dock-title"></p>',
            '    <p class="music-dock-artist"></p>',
            '</div>',
            '<div class="music-dock-actions">',
            '    <button class="music-dock-btn" type="button" data-music="list" aria-label="播放列表" aria-expanded="false" aria-controls="musicDockRows">' + ICONS.list + '</button>',
            '    <button class="music-dock-btn" type="button" data-music="prev" aria-label="上一首">' + ICONS.prev + '</button>',
            '    <button class="music-dock-btn is-primary" type="button" data-music="toggle" aria-label="播放">' + ICONS.play + '</button>',
            '    <button class="music-dock-btn" type="button" data-music="next" aria-label="下一首">' + ICONS.next + '</button>',
            '    <button class="music-dock-btn is-quiet" type="button" data-music="close" aria-label="收起播放条">' + ICONS.close + '</button>',
            '</div>',
            '<div class="music-dock-panel" inert>',
            '    <p class="music-dock-panel-title">播放列表</p>',
            '    <ul class="music-tracklist music-tracklist--dock" id="musicDockRows"></ul>',
            '</div>'
        ].join('');
        document.body.appendChild(dock);

        /* 展开时的压暗遮罩：点一下遮罩（页面别处）就收回 */
        if (!dockBackdrop) {
            dockBackdrop = document.createElement('div');
            dockBackdrop.className = 'music-dock-backdrop';
            /* 点遮罩、或在遮罩上滑动都收回 */
            dockBackdrop.addEventListener('click', collapseDock);
            dockBackdrop.addEventListener('touchmove', collapseDock, { passive: true });
            document.body.appendChild(dockBackdrop);
        }

        dockEl = {
            fab: dock.querySelector('.music-dock-fab'),
            fill: dock.querySelector('.music-dock-progress-fill'),
            progress: dock.querySelector('.music-dock-progress'),
            cover: dock.querySelector('.music-dock-cover'),
            art: dock.querySelector('.music-dock-art'),
            title: dock.querySelector('.music-dock-title'),
            artist: dock.querySelector('.music-dock-artist'),
            toggle: dock.querySelector('[data-music="toggle"]'),
            listBtn: dock.querySelector('[data-music="list"]'),
            panel: dock.querySelector('.music-dock-panel')
        };

        dockRows = dock.querySelector('#musicDockRows');
        buildRows(dockRows);
        /* 迷你条歌单同样：滚到头别把正文带着一起滚 */
        bindListWheel(dockEl.panel);
        /* 迷你条的封面同样是「黑胶顶着，加载完再淡入」 */
        watchCoverArt(dockEl.art, dockEl.cover);

        dock.addEventListener('click', function (event) {
            /* 刚拖动过就别把这次手势当成点击（否则拖完会误触展开/播放） */
            if (Date.now() - dockDragEndAt < 350) return;
            var button = event.target.closest('[data-music]');
            if (!button) return;
            var action = button.getAttribute('data-music');
            if (action === 'prev') step('prev');
            else if (action === 'next') step('next');
            else if (action === 'toggle') toggle();
            /* 迷你条只出现在卡片看不见的页面（文章页等）。点封面直接拉起播放浮层，
               不再去已删掉的完整曲库页。 */
            else if (action === 'open-player') openPlayer();
            else if (action === 'expand') expandDock();
            else if (action === 'list') toggleDockPanel();
            else if (action === 'close') {
                if (isMobileDock()) {
                    /* 移动端：× 只是把胶囊收回到圆钮，音乐继续放；再点圆钮又能展开 */
                    closeDockPanel();
                    collapseDock();
                } else {
                    /* 桌面端：彻底收起播放条，音乐继续放 —— 随时能从卡片 / 音乐页再操作 */
                    dockDismissed = true;
                    closeDockPanel();
                    renderDock();
                }
            }
        });

        bindSeek(dockEl.progress, function (ratio) { seekRatio(ratio); });
        observeCard();
        initDockDrag();
        restoreDockTop();
        renderDock();
    }

    /* 移动端（≤600px）才启用「圆钮 ↔ 胶囊」两态；桌面端恒为横条。 */
    function isMobileDock() {
        return !!(window.matchMedia && window.matchMedia('(max-width: 600px)').matches);
    }

    /* ---------------- 位置记忆 & 上下拖动（仅移动端折叠态） ----------------
       折叠的小胶囊贴在左边缘，按住可上下拖；松手把 top 存进 localStorage，
       下次进来还在原处。展开态不参与拖动（避免误触里面的按钮）。 */
    var DOCK_TOP_KEY = 'annie:musicDockTop';
    var dockDrag = { active: false, moved: false, startY: 0, startTop: 0, id: null };
    var dockDragEndAt = 0;

    function dockHeightNow() {
        var rect = dock && dock.getBoundingClientRect();
        return rect && rect.height ? rect.height : 42;
    }

    function clampDockTop(top) {
        var h = dockHeightNow();
        var min = 8;
        var max = window.innerHeight - h - 8;
        if (max < min) max = min;
        return Math.max(min, Math.min(max, top));
    }

    function applyDockTop(top) {
        if (dock) dock.style.setProperty('--dock-top', Math.round(top) + 'px');
    }

    function restoreDockTop() {
        if (!dock) return;
        var saved = NaN;
        try { saved = parseFloat(localStorage.getItem(DOCK_TOP_KEY)); } catch (e) {}
        var top = isFinite(saved) ? saved : window.innerHeight * 0.55;
        applyDockTop(clampDockTop(top));
    }

    function initDockDrag() {
        if (!dock) return;

        dock.addEventListener('pointerdown', function (event) {
            if (!isMobileDock()) return;
            if (dock.classList.contains('is-expanded')) return; /* 只有折叠小胶囊可拖 */
            if (event.pointerType === 'mouse' && event.button !== 0) return;
            var rect = dock.getBoundingClientRect();
            dockDrag.active = true;
            dockDrag.moved = false;
            dockDrag.startY = event.clientY;
            dockDrag.startTop = rect.top;
            dockDrag.id = event.pointerId;
        });

        window.addEventListener('pointermove', function (event) {
            if (!dockDrag.active || event.pointerId !== dockDrag.id) return;
            var dy = event.clientY - dockDrag.startY;
            if (Math.abs(dy) > 5) dockDrag.moved = true;
            if (!dockDrag.moved) return;
            applyDockTop(clampDockTop(dockDrag.startTop + dy));
            if (event.cancelable) event.preventDefault();
        }, { passive: false });

        function endDrag(event) {
            if (!dockDrag.active) return;
            if (event && event.pointerId != null && event.pointerId !== dockDrag.id) return;
            dockDrag.active = false;
            if (dockDrag.moved) {
                dockDragEndAt = Date.now();
                try {
                    var top = parseFloat(window.getComputedStyle(dock).top);
                    if (isFinite(top)) localStorage.setItem(DOCK_TOP_KEY, String(Math.round(top)));
                } catch (e) {}
            }
            dockDrag.id = null;
        }

        window.addEventListener('pointerup', endDrag);
        window.addEventListener('pointercancel', endDrag);

        /* 旋屏 / 改窗口大小后，原来的 px 可能已经越界：重新夹回可视范围 */
        window.addEventListener('resize', function () {
            if (!dock) return;
            /* 拉宽到桌面宽度就不再是迷你两态，顺手把展开态和遮罩收掉 */
            if (!isMobileDock() && dock.classList.contains('is-expanded')) collapseDock();
            var top = parseFloat(window.getComputedStyle(dock).top);
            if (isFinite(top)) applyDockTop(clampDockTop(top));
        });
    }

    function expandDock() {
        if (!dock || !dockEl) return;
        dock.classList.add('is-expanded');
        if (dockBackdrop) dockBackdrop.classList.add('is-open');
        if (dockEl.fab) dockEl.fab.setAttribute('aria-expanded', 'true');
        /* 展开后变高（42 → 54），贴着屏幕底部时可能冒出去，重新夹一下 */
        var top = parseFloat(window.getComputedStyle(dock).top);
        if (isFinite(top)) applyDockTop(Math.max(8, Math.min(window.innerHeight - 54 - 8, top)));
        /* 展开后圆钮被隐藏，把焦点交给播放键，键盘用户不至于丢焦点 */
        if (dockEl.toggle && document.activeElement === dockEl.fab) dockEl.toggle.focus();
    }

    function collapseDock() {
        if (!dock || !dockEl) return;
        dock.classList.remove('is-expanded');
        if (dockBackdrop) dockBackdrop.classList.remove('is-open');
        if (dockEl.fab) {
            dockEl.fab.setAttribute('aria-expanded', 'false');
            if (document.activeElement && dock.contains(document.activeElement)) dockEl.fab.focus();
        }
    }

    function toggleDockPanel() {
        if (!dock || !dockEl) return;
        if (dock.classList.contains('is-list-open')) {
            closeDockPanel('tap');
            return;
        }
        /* 面板从播放条上方弹出：按上方剩余空间限制高度，别顶出屏幕被裁 */
        var rect = dock.getBoundingClientRect();
        var avail = rect.top - 20;
        var cap = Math.max(140, Math.min(window.innerHeight * 0.6, avail));
        dockEl.panel.style.maxHeight = cap + 'px';
        dock.classList.add('is-list-open');
        dockEl.listBtn.setAttribute('aria-expanded', 'true');
        dockEl.panel.inert = false;
    }

    /* 迷你条歌单排在播放条**上方**，收起时朝下缩回去（mode 'up'）。 */
    function closeDockPanel(reason) {
        if (!dock || !dockEl) return;
        if (!dock.classList.contains('is-list-open')) return;
        applyExitMotion(dockEl.panel, reason, 'up');
        dock.classList.remove('is-list-open');
        dockEl.listBtn.setAttribute('aria-expanded', 'false');
        /* 不清空 maxHeight：收起时保持当前高度淡出下移。
           一旦清空会瞬间回退到 CSS 的 46vh，高度变大就会闪出一帧顶出屏幕的溢出。 */
        dockEl.panel.inert = true;
    }

    function renderDock() {
        if (!dock || !dockEl) return;
        var track = currentTrack();
        if (!track) return;

        var error = state.error ? errorText() : '';
        var duration = state.duration || Number(track.duration) || 0;
        var percent = duration ? Math.min(100, (state.currentTime / duration) * 100) : 0;

        dockEl.title.textContent = track.title || '';
        dockEl.artist.textContent = error ? dockErrorText(error) : subTitle(track);
        dock.classList.toggle('is-playing', state.playing);
        dock.classList.toggle('has-error', !!error);
        dockEl.toggle.innerHTML = state.playing ? ICONS.pause : ICONS.play;
        dockEl.toggle.setAttribute('aria-label', state.playing
            ? '暂停'
            : (state.locked ? '今日不可再试' : '播放'));
        dockEl.fill.style.width = percent.toFixed(2) + '%';
        /* 折叠圆钮那圈进度环读这个变量（见 dock.css 的 .music-dock-fab::before） */
        dock.style.setProperty('--dock-progress', percent.toFixed(2));
        dockEl.progress.setAttribute('aria-valuemax', String(Math.round(duration) || 0));
        dockEl.progress.setAttribute('aria-valuenow', String(Math.round(state.currentTime) || 0));

        var coverUrl = track.cover ? resolveUrl(track.cover) : '';
        setCoverArt(dockEl.art, dockEl.cover, coverUrl, track.title + ' 封面');
        if (!coverUrl) dockEl.art.style.setProperty('--bar-accent', track.accent || DEFAULT_ACCENT);

        markRows(dockRows);
        syncDock();
    }

    function observeCard() {
        if (card && ('IntersectionObserver' in window)) {
            var observer = new IntersectionObserver(function (entries) {
                var entry = entries[0];
                cardVisible = entry.isIntersecting && entry.intersectionRatio > 0.3;
                syncDock();
            }, { threshold: [0, 0.3, 0.6, 1] });
            observer.observe(card);
        }

        /* 滚动时只需要把展开的迷你条收回（顺手同步一次可见性）。
           注意别再按「滚到页脚就隐藏」处理：窄屏迷你条是贴左沿的半枚小胶囊，
           不挡页脚内容，滚到底还藏起来会显得图标凭空消失。 */
        var scheduled = false;
        window.addEventListener('scroll', function () {
            if (scheduled) return;
            scheduled = true;
            window.requestAnimationFrame(function () {
                scheduled = false;
                /* 展开状态下只要页面一滚就自动收回 */
                if (dock && dock.classList.contains('is-expanded')) collapseDock();
                syncDock();
            });
        }, { passive: true });
    }

    /* 卡片看得见时不出播放条，否则一屏两个一模一样的控件。
       停在中途（currentTime > 0）或出错时也留着，方便回去接着听 / 重试。
       播放页（全屏浮层）盖着的时候同理 —— 它已经把控件全摆在屏幕上了。 */
    function syncDock() {
        if (!dock) return;
        var started = state.currentTime > 0 || state.playing || !!state.error;
        var visible = started && !dockDismissed && !cardVisible && !playerOpen;

        /* 不再做页脚避让：窄屏的迷你条已经收成贴左边缘的半枚小胶囊
           （见 dock.css 的 ≤600px 段），只占屏幕左沿一小块，不会再盖住
           页脚的版权/链接。滚到底还把它藏起来反而像「图标消失了」。 */

        if (!visible && dock.classList.contains('is-expanded')) collapseDock();
        dock.classList.toggle('is-visible', visible);
        dock.setAttribute('aria-hidden', visible ? 'false' : 'true');
        /* 桌面右栏据此在底部留出播放条净空（见 desktop-cards.css），
           滚到底时末尾卡片能完整露在播放条上方，不被浮层压住 */
        var root = document.documentElement;
        if (root.classList.contains('has-music-dock') !== visible) {
            root.classList.toggle('has-music-dock', visible);
        }
    }

    /* ---------------- 播放页（对话框） ----------------
     *
     * 版式和动效整体照 404.html 的「获取联系」：
     *   · 桌面：背板 0.24s 淡入，面板 0.34s 从 16px 下方浮起、收到原大
     *   · 窄屏（≤640px）：贴着下沿升起来的一层，上圆角、0.46s
     *   · 收起：`.is-closing` + @keyframes 演 0.2s（窄屏 0.22s），220ms 后 hidden
     * 面板里还是原来那套内容：唱片、歌词、进度、走带控件；
     * 播放列表在面板里就地展开，行样式学 movie.html 的选片条。
     *
     * 参考稿里的 播放器模式 / 全屏 / 收藏 / 评论 / 全景声 / 弹幕 / 百科 /
     * 相似推荐 一律没做，留下的都是真会用到的。
     */

    var player = null;              // 元素引用表
    var modal = null;               // 浮层本体（挂在 body 上）
    var playerOpen = false;
    var playerReturnFocus = null;   // 关掉后把焦点还回打开它的那个元素
    /* 播放页自己压的那层历史是不是还在栈顶：手机返回键 / 系统手势
       应该先收起浮层，而不是把人直接带出站点（和搜索面板同一套约定）。 */
    var playerHistoryActive = false;
    var playerQueueOpen = false;
    var queueAnims = [];            // 播放列表抽屉开关的 WAAPI 动画（连点时要掐掉）
    var queueCloseTimer = 0;        // 收起动画结束后落 hidden 的定时器
    var fsAnims = [];               // 网页全屏展开 / 收拢的 WAAPI 动画（连点时要掐掉）
    var fsSettleTimer = 0;          // 退出全屏动画收尾后恢复背板模糊的定时器
    var playerStyleReady = false;
    var playerStylePending = null;
    var playerCoverUrl = '';
    var closeTimer = null;          // 收起动画结束后落 hidden 的定时器

    /* 歌词的三份状态：解析出来的数据、当前高亮行、用户有没有手动滚过。
       「用户手动滚过就先别抢」是为了想往回看两句时不被自动居中拽回来。 */
    var lyric = {
        index: -1,
        timed: false,
        lines: [],
        nodes: [],
        active: -1,
        detached: false,
        idleTimer: null,    /* 滚开之后的回中倒计时（见 scheduleLyricReturn） */
        pendingSeek: false, /* 刚跳过进度：下一次同步不用等换行，立刻定位 */
        /* 手机端「离开当前句 → 再滚回来 → 等下一次歌词换行」才接管跟随。
           leftActive 记离开过，returnedAt 记滚回来的时刻（0 = 还没回来）。 */
        leftActive: false,
        returnedAt: 0,
        ref: -1             /* 窄屏浏览时停在焦点高度上的「基准句」（见 paintLyricRef） */
    };

    /* 统一记录「用户手动滚开了歌词」：除了 detached 标记，还给歌词区挂
       .is-browsing —— 窄屏只在浏览时高亮中心那句（见 player.css）。 */
    function setLyricDetached(on) {
        lyric.detached = !!on;
        if (!lyric.detached) {
            lyric.leftActive = false;
            lyric.returnedAt = 0;
        }
        if (player && player.lyric) {
            player.lyric.classList.toggle('is-browsing', lyric.detached);
        }
        /* 进入浏览：等滚动落地再认基准句（此刻还没滚，焦点上是谁就是谁）；
           退出浏览：线和时间一起收掉 */
        if (lyric.detached) paintLyricRefSoon();
        else clearLyricRef();
    }

    /* 用户滚开歌词后，停手满这么久才把正在唱的那句滚回中间。
       期间播放器里任何一次操作都会把这个计时按回 0。 */
    var LYRIC_RETURN_DELAY = 5000;

    /* 读过的 .lrc 文本（url → 文本，读失败记 false），同一次会话不再读第二遍；
       lyricRequest 是「当前这次」的序号，切歌后回来的旧请求直接丢掉 */
    var lyricCache = {};
    var lyricRequest = 0;

    function playerRoot() {
        /* 同 ensureEngine：站点根固定用启动时的 baseUrl，别用会随地址栏变化的 baseURI */
        return new URL((card && card.getAttribute('data-music-module')) || 'music/', baseUrl).href;
    }

    function prefersReducedMotion() {
        return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }

    /* player.css 懒加载：和 dock.css 一样（加载失败也 resolve，
       宁可样式没跟上也不能让按钮点了没反应） */
    function ensurePlayerStyle() {
        if (playerStyleReady) return Promise.resolve();
        if (playerStylePending) return playerStylePending;
        playerStylePending = loadStyle(playerRoot() + 'player.css').then(function () {
            playerStyleReady = true;
            playerStylePending = null;
        });
        return playerStylePending;
    }

    function buildPlayer() {
        if (modal || !TRACKS.length) return;

        var layer = document.createElement('div');
        layer.className = 'mp-modal';
        layer.id = 'mpModal';
        layer.hidden = true;
        layer.innerHTML = [
            '<div class="mp-backdrop" data-mp-close></div>',
            '<div class="mp-panel" role="dialog" aria-modal="true" aria-labelledby="mpPanelTitle" tabindex="-1">',
            '  <div class="mp-panel-head">',
            '    <h2 class="mp-panel-title" id="mpPanelTitle">正在播放</h2>',
            '    <div class="mp-panel-actions">',
            '      <button class="mp-submit-link mp-share-btn" type="button" data-mp="share" aria-label="分享这首歌曲" title="分享这首歌曲"><i class="ri-share-line" aria-hidden="true"></i><span>分享</span></button>',
            '      <a class="mp-submit-link" href="https://wj.qq.com/s2/28952923/g929/" target="_blank" rel="noopener noreferrer" data-confirm-leave="腾讯问卷" data-confirm-title="打开音乐投稿问卷" data-confirm-desc="继续会在新标签页打开腾讯问卷，填完关掉就回到播放页。" title="投稿音乐"><i class="ri-send-plane-line" aria-hidden="true"></i><span>投稿</span></a>',
            '      <button class="mp-panel-close" type="button" data-mp="close" aria-label="关闭播放页">' + ICONS.close + '</button>',
            '    </div>',
            '  </div>',
            '  <div class="mp-panel-body">',
            '    <div class="mp-body">',
            '      <div class="mp-stage">',
            '        <div class="mp-art" data-cover="false">',
            '          <img class="mp-art-img" alt="" hidden>',
            '          <span class="mp-disc" aria-hidden="true"></span>',
            '          <span class="mp-spindle" aria-hidden="true"></span>',
            '        </div>',
            '      </div>',
            '      <div class="mp-info">',
            '        <div class="mp-heading">',
            '          <h3 class="mp-title"></h3>',
            '          <p class="mp-meta"></p>',
            '        </div>',
            '        <p class="mp-error" hidden></p>',
            '        <div class="mp-lyric" role="region" aria-label="歌词"></div>',
            '        <p class="mp-note">每日播放流量存在一定限制，具体限流由音频所在的服务器执行。</p>',
            '      </div>',
            '    </div>',
            '  </div>',
            /* 播放列表：独立一层覆盖在面板之上（不进滚动流，不挤唱片 / 歌词）。
               桌面是贴右侧边的抽屉，窄屏是面板内底部抽起来的抽屉，版面全在 player.css。 */
            '  <div class="mp-queue" id="mpQueue" hidden>',
            '    <div class="mp-queue-scrim" data-mp="queue" aria-hidden="true"></div>',
            '    <div class="mp-queue-sheet" role="dialog" aria-modal="true" aria-labelledby="mpQueueTitle" tabindex="-1">',
            '      <div class="mp-queue-head">',
            '        <div class="mp-queue-heading">',
            '          <h3 class="mp-queue-title" id="mpQueueTitle">播放列表</h3>',
            '          <span class="mp-queue-count">共 ' + TRACKS.length + ' 首</span>',
            '        </div>',
            '        <button class="mp-panel-close mp-queue-close" type="button" data-mp="queue" aria-label="收起播放列表" title="收起播放列表">' + ICONS.close + '</button>',
            '      </div>',
            '      <ul class="music-tracklist mp-queue-list"></ul>',
            '    </div>',
            '  </div>',
            '  <div class="mp-barwrap">',
            '    <div class="mp-progress">',
            '    <span class="mp-time mp-time--cur">00:00</span>',
            '    <span class="mp-bar" role="slider" tabindex="0" aria-label="播放进度" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0"><span class="mp-bar-fill"></span></span>',
            '    <span class="mp-time mp-time--dur">00:00</span>',
            '    </div>',
            '    <div class="mp-transport">',
            '    <div class="mp-modeslot">',
            '      <button class="mp-btn mp-fs-btn" type="button" data-mp="fullscreen" aria-label="网页全屏" title="网页全屏">' + ICONS.fullscreen + '</button>',
            '      <button class="mp-btn mp-mode" type="button" data-mp="mode" data-mode="list" aria-label="播放模式：顺序播放" title="播放模式">' + ICONS.modeList + ICONS.modeShuffle + ICONS.modeOne + '</button>',
            '    </div>',
            '    <div class="mp-controls">',
            '      <button class="mp-btn" type="button" data-mp="prev" aria-label="上一首">' + ICONS.prev + '</button>',
            '      <button class="mp-btn mp-play" type="button" data-mp="toggle" aria-label="播放" data-playing="false" data-loading="false">',
            '        <span class="mp-play-icon">' + ICONS.play + '</span>',
            '        <span class="mp-play-icon mp-play-icon--pause">' + ICONS.pause + '</span>',
            '      </button>',
            '      <button class="mp-btn" type="button" data-mp="next" aria-label="下一首">' + ICONS.next + '</button>',
            '    </div>',
            '    <div class="mp-extras">',
            '      <button class="mp-btn mp-vol-btn" type="button" data-mp="mute" aria-label="静音 / 取消静音">',
            '        <span class="mp-vol-on">' + ICONS.volume + '</span>',
            '        <span class="mp-vol-off">' + ICONS.volumeOff + '</span>',
            '      </button>',
            '      <span class="mp-vol" role="slider" tabindex="0" aria-label="音量" aria-valuemin="0" aria-valuemax="100" aria-valuenow="30" style="--progress:30%"><span class="mp-vol-fill"></span></span>',
            '      <button class="mp-queue-btn" type="button" data-mp="queue" aria-label="播放列表" aria-expanded="false" aria-controls="mpQueue">',
            '        ' + ICONS.list + '<span class="mp-queue-label">播放列表</span>',
            '      </button>',
            '    </div>',
            '    </div>',
            '  </div>',
            '</div>'
        ].join('');

        document.body.appendChild(layer);
        modal = layer;

        player = {
            panel: layer.querySelector('.mp-panel'),
            head: layer.querySelector('.mp-panel-head'),
            body: layer.querySelector('.mp-panel-body'),
            barwrap: layer.querySelector('.mp-barwrap'),
            close: layer.querySelector('.mp-panel-close'),
            art: layer.querySelector('.mp-art'),
            artImg: layer.querySelector('.mp-art-img'),
            title: layer.querySelector('.mp-title'),
            meta: layer.querySelector('.mp-meta'),
            error: layer.querySelector('.mp-error'),
            lyric: layer.querySelector('.mp-lyric'),
            bar: layer.querySelector('.mp-bar'),
            fill: layer.querySelector('.mp-bar-fill'),
            curTime: layer.querySelector('.mp-time--cur'),
            durTime: layer.querySelector('.mp-time--dur'),
            toggle: layer.querySelector('.mp-play'),
            mode: layer.querySelector('.mp-mode'),
            fullscreenBtn: layer.querySelector('[data-mp="fullscreen"]'),
            queueBtn: layer.querySelector('.mp-queue-btn'),
            queue: layer.querySelector('.mp-queue'),
            queueSheet: layer.querySelector('.mp-queue-sheet'),
            queueScrim: layer.querySelector('.mp-queue-scrim'),
            rows: layer.querySelector('.mp-queue-list'),
            volBtn: layer.querySelector('.mp-vol-btn'),
            volBar: layer.querySelector('.mp-vol'),
            volFill: layer.querySelector('.mp-vol-fill')
        };

        buildRows(player.rows, 'lg', true);
        watchCoverArt(player.art, player.artImg);
        bindPlayer();
    }

    function bindPlayer() {
        modal.addEventListener('click', function (event) {
            /* 背板（data-mp-close）点一下就关 */
            if (event.target.hasAttribute('data-mp-close')) {
                requestClosePlayer();
                return;
            }
            var button = event.target.closest('[data-mp]');
            if (!button) return;
            var action = button.getAttribute('data-mp');
            if (action === 'close') requestClosePlayer();
            else if (action === 'toggle') toggle();
            else if (action === 'prev') step('prev');
            else if (action === 'next') step('next');
            else if (action === 'mode') cycleMode();
            else if (action === 'fullscreen') toggleFullscreen();
            else if (action === 'queue') toggleQueue();
            else if (action === 'share') shareCurrentTrack();
            else if (action === 'mute') {
                ensureEngine().then(function (instance) { instance.toggleMute(); }).catch(function () {});
            }
        });

        bindSeek(player.bar, function (ratio) { seekRatio(ratio); });
        bindSeek(player.volBar, setVolumeRatio, function (event) {
            var delta = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 0.05
                : (event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -0.05 : 0);
            if (!delta) return;
            event.preventDefault();
            setVolumeRatio((state.muted ? 0 : state.volume) + delta);
        });

        /* 用户一动滚轮 / 手指就标记「别自动滚了」。
           用 scroll 事件不行：程序自己居中也会触发 scroll。
           标完开始数 5 秒，停手就自己回到正在唱的那句。 */
        ['wheel', 'touchstart', 'pointerdown'].forEach(function (name) {
            player.lyric.addEventListener(name, function () {
                /* 用户自己接管了：正在跑的居中动画立刻停，别跟他抢滚轮 */
                stopLyricScroll();
                setLyricDetached(true);
                scheduleLyricReturn();
            }, { passive: true });
        });

        /* 窄屏 / 触屏：滚动时记录「离开 / 又滚回当前句」；等下一次歌词换行
           且回来满 1 秒才把自动跟随接回来——见 noteLyricPosition / maybeTakeOverLyric。 */
        player.lyric.addEventListener('scroll', onLyricScroll, { passive: true });

        /* 「任何操作都重置 5 秒」：监听整个面板，不只监听歌词区 ——
           点播放键、拖进度条、翻歌单、按方向键都算一次操作，
           只要还在动，就不把歌词抢回来。 */
        ['pointerdown', 'wheel', 'touchstart'].forEach(function (name) {
            modal.addEventListener(name, noteLyricActivity, { passive: true });
        });
        modal.addEventListener('keydown', noteLyricActivity);

        modal.addEventListener('keydown', onPlayerKeydown);

        /* 内容区能不能继续往下滚：控件条上沿那层淡出靠它开关 */
        player.body.addEventListener('scroll', syncBodyFade, { passive: true });

        /* 转屏 / 改窗口大小之后：歌词区高度变了，焦点高度上的那句可能换了，
           重新认一次（播放列表抽屉是覆盖层，不参与内容区高度计算） */
        window.addEventListener('resize', function () {
            if (!playerOpen) return;
            if (lyric.detached) {
                window.requestAnimationFrame(function () {
                    if (playerOpen && lyric.detached) paintLyricRef(nearestLyricIndex());
                });
            }
            syncLyricTail();
        });
    }

    /* ---------------- 播放页 · 网页全屏 ----------------
       注意「网页全屏」不是 requestFullscreen：不要真去请求浏览器整屏全屏
       （那会把地址栏 / 标签栏一起赶走），只是让播放页铺满**当前网页视口**。
       版面只认 .is-fullscreen 这条 class（见 player.css），由 toggleFullscreen
       挂 / 摘；切换瞬间在这里用 FLIP（WAAPI）演一段面板从卡片矩形展开成整屏
       （收拢时反向）的动画，背板同时淡出 / 淡入。减弱动效或没有 WAAPI 就直接切。 */
    function syncFullscreenButton() {
        if (!player || !player.fullscreenBtn) return;
        var on = !!(modal && modal.classList.contains('is-fullscreen'));
        player.fullscreenBtn.innerHTML = on ? ICONS.fullscreenExit : ICONS.fullscreen;
        player.fullscreenBtn.setAttribute('aria-label', on ? '退出网页全屏' : '网页全屏');
        player.fullscreenBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
        player.fullscreenBtn.setAttribute('title', on ? '退出网页全屏' : '网页全屏');
    }

    /* 面板尺寸变了：重算「内容区能不能继续滚」（播放列表是覆盖层，不用管） */
    function relayoutAfterFullscreen() {
        if (!playerOpen) return;
        syncBodyFade();
        /* 歌词区高了矮了，末尾留白和「正在唱的那句」的位置都要跟着走 */
        syncLyricTail();
        if (!lyric.detached && lyric.active >= 0) centerLyric(lyric.active);
    }

    function cancelFsAnim() {
        if (fsSettleTimer) {
            window.clearTimeout(fsSettleTimer);
            fsSettleTimer = 0;
        }
        if (modal) modal.classList.remove('is-fs-switching');
        fsAnims.forEach(function (anim) {
            try { anim.cancel(); } catch (error) {}
        });
        fsAnims = [];
    }

    function readRadius(panel) {
        var styles = window.getComputedStyle(panel);
        return {
            tl: styles.borderTopLeftRadius,
            tr: styles.borderTopRightRadius,
            bl: styles.borderBottomLeftRadius,
            br: styles.borderBottomRightRadius
        };
    }

    function applyFullscreen(on) {
        if (!modal || modal.classList.contains('is-fullscreen') === on) return;
        var panel = player && player.panel;
        var animatable = !!panel && typeof panel.animate === 'function' && !prefersReducedMotion();

        /* 位置要在掐旧动画之前量：连点两下时它带着上一段动画的 transform，
           直接读 layout 位置会让第二段从错误的地方起跳 */
        var before = animatable ? panel.getBoundingClientRect() : null;
        var beforeRadius = animatable ? readRadius(panel) : null;
        cancelFsAnim();
        /* 进过全屏（或切过一次）就别再让入场动画复活：见 player.css 的 .has-opened */
        modal.classList.add('has-opened');
        /* 退出动画期间先别恢复背板模糊（模糊静态到位不卡，叠在动画上会掉帧） */
        if (!on && animatable) modal.classList.add('is-fs-switching');

        modal.classList.toggle('is-fullscreen', on);
        syncFullscreenButton();
        relayoutAfterFullscreen();

        if (!animatable) return;

        var after = panel.getBoundingClientRect();
        var afterRadius = readRadius(panel);
        var dx = before.left - after.left;
        var dy = before.top - after.top;
        var sx = before.width / after.width;
        var sy = before.height / after.height;

        /* FLIP：把终态版面先摆成「旧矩形」的样子，再放回原位。
           只动 transform + 圆角，都是合成层的事，不改宽高就不会每帧重排。 */
        fsAnims.push(panel.animate([
            {
                transformOrigin: '0 0',
                transform: 'translate(' + dx + 'px, ' + dy + 'px) scale(' + sx + ', ' + sy + ')',
                borderTopLeftRadius: beforeRadius.tl,
                borderTopRightRadius: beforeRadius.tr,
                borderBottomLeftRadius: beforeRadius.bl,
                borderBottomRightRadius: beforeRadius.br
            },
            {
                transformOrigin: '0 0',
                transform: 'none',
                borderTopLeftRadius: afterRadius.tl,
                borderTopRightRadius: afterRadius.tr,
                borderBottomLeftRadius: afterRadius.bl,
                borderBottomRightRadius: afterRadius.br
            }
        ], { duration: on ? 440 : 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }));

        if (!on) {
            /* 面板收拢的那段长度 + 一点余量，再把背板模糊静态补回来 */
            fsSettleTimer = window.setTimeout(function () {
                fsSettleTimer = 0;
                if (modal && !modal.classList.contains('is-fullscreen')) {
                    modal.classList.remove('is-fs-switching');
                }
            }, 400);
        }

        /* 全屏的新排版直接缩在旧卡片框里会挤：内容稍晚一点淡入，
           等面板展开到七八成时正好清晰；收拢时同样从略淡回到清晰 */
        [player.body, modal.querySelector('.mp-barwrap')].forEach(function (node) {
            if (!node || typeof node.animate !== 'function') return;
            fsAnims.push(node.animate(
                on ? [{ opacity: 0.3 }, { opacity: 1 }] : [{ opacity: 0.72 }, { opacity: 1 }],
                {
                    duration: on ? 300 : 220,
                    delay: on ? 70 : 0,
                    easing: 'ease-out',
                    fill: 'backwards'
                }
            ));
        });

        /* 背板淡出 / 淡入：不然背景会从「压暗模糊」一瞬间切成清晰页面 */
        var backdrop = modal.querySelector('.mp-backdrop');
        if (backdrop && typeof backdrop.animate === 'function') {
            fsAnims.push(backdrop.animate(
                on ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 1 }],
                { duration: 300, easing: 'ease-out' }
            ));
        }
    }

    function enterFullscreen() {
        applyFullscreen(true);
    }

    /* immediate = 关播放页时只把状态复位，不演收回卡片的动画（closePlayer 传 true） */
    function exitFullscreen(immediate) {
        if (!modal || !modal.classList.contains('is-fullscreen')) return;
        if (!immediate) {
            applyFullscreen(false);
            return;
        }
        cancelFsAnim();
        modal.classList.remove('is-fullscreen');
        syncFullscreenButton();
        relayoutAfterFullscreen();
    }

    function toggleFullscreen() {
        if (!modal) return;
        if (modal.classList.contains('is-fullscreen')) exitFullscreen();
        else enterFullscreen();
    }

    /* 面板内容溢出了才在控件条上沿飘一层淡出 —— 直接量 scrollHeight，
       只有滚动 / 开歌单 / 换歌这几个时机调，不放进每帧的渲染里 */
    function syncBodyFade() {
        if (!player || !player.body || !player.panel) return;
        var body = player.body;
        var more = body.scrollHeight - body.scrollTop - body.clientHeight > 4;
        player.panel.classList.toggle('is-scrollable', more);
    }

    /* Esc 关浮窗、Tab 不许跑到背后的页面上 */
    function onPlayerKeydown(event) {
        if (event.key === 'Escape') {
            event.preventDefault();
            /* 全屏时 Esc 先退全屏，再按才关播放页（和浏览器全屏的直觉一致） */
            if (playerQueueOpen) toggleQueue(false);
            else if (modal && modal.classList.contains('is-fullscreen')) exitFullscreen();
            else requestClosePlayer();
            return;
        }
        if (event.key !== 'Tab') return;

        var nodes = modal.querySelectorAll('button, [href], [tabindex]:not([tabindex="-1"])');
        var items = Array.prototype.filter.call(nodes, function (node) {
            /* 播放列表抽屉开着时，抽屉背后的面板三块是 inert 的：
               Tab 只能在抽屉里循环，别把焦点送进看不见的地方 */
            return !node.disabled && node.offsetParent !== null && !node.closest('[inert]');
        });
        if (!items.length) return;
        var first = items[0];
        var last = items[items.length - 1];
        var active = document.activeElement;

        /* 焦点在面板 / 抽屉自己身上（刚打开）或已经跑到浮层外面时，先把它扳回来 */
        if (!modal.contains(active)) {
            event.preventDefault();
            first.focus();
            return;
        }
        if (active === player.panel || (playerQueueOpen && active === player.queueSheet)) {
            event.preventDefault();
            if (event.shiftKey) last.focus();
            else first.focus();
            return;
        }
        if (event.shiftKey && active === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && active === last) {
            event.preventDefault();
            first.focus();
        }
    }

    /* ---------------- 播放页的返回历史 ----------------
     * 浮层本身不是一条页面记录，手机的系统返回 / 浏览器后退会直接离站。
     * 打开时压一条带标记的记录，返回时 popstate 认出标记没了就收起浮层。
     * history.state 整份复制过去：script.js 靠 annieView / annieScrollTop
     * 记住当前视图和滚动位置，丢掉它们返回后会跳回首页。 */
    function pushPlayerHistory() {
        if (playerHistoryActive) return;
        try {
            var next = Object.assign({}, stampCurrentView(), {
                annieMusicPlayer: true,
                annieScrollTop: Math.round(window.scrollY)
            });
            history.pushState(next, '', window.location.href);
            playerHistoryActive = true;
        } catch (error) {
            playerHistoryActive = false;
        }
    }

    /* 直接打开某个站内视图（书签 / 分享链接，比如 ?view=archive）时，
       那一条历史记录里是没有 annieView 的。收起播放页靠 back() 退回它，
       script.js 的 popstate 认不出视图就兜底成首页 —— 于是「关播放页」
       变成「回首页」。所以压播放页记录之前，先给当前这条补上视图名
       （字段和 script.js 压视图记录时一致）。
       ⚠️ article 视图跳过：它的历史靠 annieArticleId + articleHistoryEntryActive
       那一套认，凭空补一个 annieView 会让「前进回文章」落到没渲染内容的文章页。 */
    function stampCurrentView() {
        var current = history.state || null;
        if (current && typeof current.annieView === 'string') return current;
        var active = document.querySelector('.view.active-view');
        var name = active && active.id ? active.id.replace(/^view-/, '') : '';
        if (!name || name === 'article') return current;
        var stamped = Object.assign({}, current || {}, {
            annieView: name,
            annieScrollTop: Math.round(window.scrollY)
        });
        history.replaceState(stamped, '', window.location.href);
        return stamped;
    }

    /* × / 背板 / Esc 也走 history.back()，让历史栈和画面同步：
       否则浮层关了、那条记录还留着，下次按返回会「关一个已经关掉的浮层」。
       popstate 里统一收起；pushState 被浏览器拒绝时直接关。 */
    function requestClosePlayer() {
        if (!playerOpen) return;
        if (!playerHistoryActive) {
            closePlayer();
            return;
        }
        try {
            history.back();
        } catch (error) {
            playerHistoryActive = false;
            closePlayer();
        }
    }

    function bindPlayerHistory() {
        window.addEventListener('popstate', function (event) {
            var state = event.state;
            var isPlayer = !!(state && state.annieMusicPlayer);
            if (!isPlayer) playerHistoryActive = false;
            /* 前进回到播放页那条记录时不自动弹回浮层：
               用户上一次是主动关掉的，不该被「前进」强迫重开。 */
            if (playerOpen && !isPlayer) closePlayer();

            /* 卡片歌单浮层：标记没了 = 用户退掉了它那一层 → 收起浮层，
               页面由 script.js 的同一次 popstate 照常还原（所以这里只收浮层）。
               标记还在 = 前进回旧的浮层记录，什么都不做，别强迫重开。 */
            var isSheet = !!(state && state.annieMusicSheet);
            if (!isSheet) cardSheet.history = false;
            if (cardSheet.open && !isSheet) {
                closeCardSheet(cardSheet.exitReason, cardSheet.exitImmediate);
                runCardSheetAfterClose();
            }
        });
    }

    /* 播放页唱片 morph 的起点：当前曲目在页面上可见的那个圆封面。
       首页是音乐卡片（.music-entry-art）。整块曲库页已经删掉，不再有列表行候选。
       隐藏 / 无渲染框的元素不能拿来当旧快照来源。 */
    function findMorphSource() {
        if (!card) return null;
        var cardArt = card.querySelector('.music-entry-art');
        if (!cardArt) return null;
        var rect = cardArt.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 ? cardArt : null;
    }

    function openPlayer() {
        if (!TRACKS.length) return;
        if (playerOpen) {
            renderPlayer();
            return;
        }

        /* 先记下打开前的地址 / 标题（通常是首页 `/`），再切到当前歌曲的独立地址；
           关浮层时由 restorePlayerRoute() 原样恢复。 */
        rememberPlayerRoute();
        playerOpen = true;
        syncTrackRoute();
        playerReturnFocus = document.activeElement;

        /* ⚠️ 先等样式到位再建 DOM：反过来元素会先以「无样式」插进页面，
           样式一到才带着动画演一遍，一打开就能看到它抖。 */
        var ready = modal ? Promise.resolve() : ensurePlayerStyle();

        ready.then(function () {
            if (!playerOpen) return;

            /* 真正把浮层显示出来。抽成函数是为了让下面两种打开方式
               （普通浮起动画 / View Transition 唱片过渡）走同一份逻辑。 */
            function reveal() {
                buildPlayer();
                renderPlayer();

                /* 上一轮收起的定时器还在：撤掉，否则它会把刚打开的浮窗 hidden 掉 */
                if (closeTimer) {
                    window.clearTimeout(closeTimer);
                    closeTimer = null;
                }
                modal.classList.remove('is-closing');
                /* 入场动画每轮打开只演第一次：挂过 .has-opened 的话先摘掉，
                   等这一轮入场演完（下面的 520ms 定时器）再挂回去 */
                modal.classList.remove('has-opened');
                modal.hidden = false;
                modal.inert = false;
                /* 浮层真要显示了才压历史，别让「样式加载失败」留一条空记录 */
                pushPlayerHistory();
                lockPageScroll();

                /* 焦点给面板本身，不给关闭按钮：程序化聚焦同样会命中 :focus-visible，
                   每次打开都在那颗叉外面顶一圈框，看着像被选中了 */
                if (player.panel) {
                    try { player.panel.focus({ preventScroll: true }); } catch (error) {}
                }
                syncBodyFade();
                syncDock();
                /* 面板刚从 display:none 变为可见：renderLyric 那一刻量不到高度，
                   正在唱的那句还停在顶部。等一帧把它摆到焦点线上。
                   上次离开时停在浏览态的话，这里顺便把中心那句的高亮补上。 */
                window.requestAnimationFrame(function () {
                    if (!playerOpen) return;
                    /* 面板可见了才量得到歌词区高度：末尾留白先补上，再居中 */
                    syncLyricTail();
                    if (lyric.detached) {
                        paintLyricRef(nearestLyricIndex());
                    } else if (lyric.active >= 0) {
                        centerLyric(lyric.active);
                    }
                    syncBodyFade();
                });
                /* 入场动画（窄屏 0.46s）跑完前量到的位置带着 transform，居中会算偏；
                   等动画结束再摆一次（用户这期间动了歌词就不打扰） */
                window.setTimeout(function () {
                    if (!playerOpen) return;
                    /* 入场（含窄屏 0.46s 的升起）已经演完：摘掉入场动画，
                       之后全屏 / 卡片之间切换不会再触发它重播 */
                    modal.classList.add('has-opened');
                    /* 歌单封面同样是延后挂的（buildRows 的 deferCover）：
                       等入场动画演完再取图，动画里就不夹着十几张图的解码 */
                    loadDeferredCovers(player.rows);
                    syncLyricTail();
                    if (lyric.detached) {
                        paintLyricRef(nearestLyricIndex());
                        return;
                    }
                    if (lyric.active >= 0) centerLyric(lyric.active);
                }, 520);
                /* 上次离开时歌词停在用户翻到的位置：回来重新开始数 5 秒，
                   不马上抢回去（「离开播放器不触发回中」的另一半） */
                scheduleLyricReturn();
            }

            /* 桌面端 + 支持 View Transitions + 未要求减弱动效：
               把当前曲目可见的圆封面和面板里的 .mp-art 挂同一个名字，
               让唱片从卡片 / 曲库行「飞」到面板里的位置（尺寸和位置由浏览器
               在旧、新快照间插值）。窄屏是贴底整块面板，布局差太多，不演；
               找不到可见封面也直接走原动画。这一步任何异常都退回 reveal()。 */
            var morphSource = null;
            if (document.startViewTransition && !prefersReducedMotion()
                && window.innerWidth > 640) {
                morphSource = findMorphSource();
            }
            if (!morphSource) {
                reveal();
                return;
            }

            var applied = false;
            function clearMorphNames() {
                try { morphSource.style.viewTransitionName = ''; } catch (error) {}
                try {
                    if (player && player.art) player.art.style.viewTransitionName = '';
                } catch (error) {}
            }
            try {
                morphSource.style.viewTransitionName = 'mp-morph-art';
                var transition = document.startViewTransition(function () {
                    applied = true;
                    try {
                        // 名字先交给面板里的新唱片（同一名字不能同时出现在两个元素上）
                        morphSource.style.viewTransitionName = '';
                        reveal();
                        /* modal 首次打开是在 reveal() 里 buildPlayer() 才创建的，
                           所以 .is-morph 必须等它建好再加（同一任务里，拍新快照前） */
                        if (modal) modal.classList.add('is-morph');
                        if (player && player.art) player.art.style.viewTransitionName = 'mp-morph-art';
                    } catch (error) {
                        try { if (modal) modal.hidden = false; } catch (innerError) {}
                    }
                });
                transition.finished.catch(function () {}).then(clearMorphNames);
            } catch (error) {
                clearMorphNames();
                if (!applied) reveal();
            }
        });
    }

    function closePlayer() {
        if (!playerOpen) return;
        playerOpen = false;
        restorePlayerRoute();
        /* 网页全屏跟着播放页一起收：留着的话下次打开直接铺满，
           跟第一次打开的样子不一致；这里不演动画，直接复位 */
        cancelFsAnim();
        exitFullscreen(true);
        /* 收起就作废回中计时：离开播放器不该把歌词滚回中间，
           下次打开再重新数 */
        cancelLyricReturn();
        stopLyricScroll();
        /* 播放列表抽屉跟着播放页一起收：正在收（playerQueueOpen 已是 false）
           也要把定时器 / 动画掐掉并隐藏，否则下次打开可能撞上上一轮的收尾 */
        cancelQueueAnim();
        toggleQueue(false, true);
        if (player && player.queue) {
            player.queue.hidden = true;
            player.queue.inert = true;
        }
        setQueueBackgroundInert(false);

        if (!modal) {
            syncDock();
            return;
        }

        modal.inert = true;
        unlockPageScroll();
        /* 唱片过渡那次打开给面板挂的 .is-morph 必须在加 .is-closing 之前摘掉：
           它只是压住入场浮起动画，留在元素上的话下次普通打开会没有入场动画 */
        modal.classList.remove('is-morph');
        if (player && player.art) player.art.style.viewTransitionName = '';

        function finish() {
            modal.hidden = true;
            modal.classList.remove('is-closing');
            closeTimer = null;
        }

        if (prefersReducedMotion()) {
            finish();
        } else {
            /* 收起靠 .is-closing + @keyframes：同一帧里两次样式变更会被合并，
               transition 会被整条跳过（404.html 里同一个坑） */
            modal.classList.add('is-closing');
            closeTimer = window.setTimeout(finish, 220);
        }

        var back = playerReturnFocus;
        playerReturnFocus = null;
        if (back && back.focus && document.contains(back)) {
            try { back.focus({ preventScroll: true }); } catch (error) {}
        }
        syncDock();
    }

    /* ---------------- 播放列表 · 抽屉 ----------------
       独立覆盖在面板之上的一层（不挤正文、不参与滚动流）：
         · 桌面（>640）：贴面板右边的侧栏，左边留一块压暗的背板（scrim），
           点它 / 右上角 X / Esc 都能收起
         · 窄屏（≤640）：从面板底边升起来的底部抽屉（上圆角、最高约七成高）
       抽屉是模态的：打开时把面板头 / 内容区 / 走带栏标 inert，Tab 只在抽屉里循环；
       焦点给抽屉本体（tabindex=-1），收起时还回那颗「播放列表」按钮。
       进出动画走 WAAPI（滑入 340ms，收起 220ms），减弱动效 / 没 WAAPI 直接切；
       连点 / 中途反向时从当前视觉位置接着演，不从头重播。 */
    function queueAnimates() {
        return typeof Element !== 'undefined'
            && typeof Element.prototype.animate === 'function'
            && !prefersReducedMotion();
    }

    function cancelQueueAnim() {
        if (queueCloseTimer) {
            window.clearTimeout(queueCloseTimer);
            queueCloseTimer = 0;
        }
        queueAnims.forEach(function (anim) {
            try { anim.cancel(); } catch (error) {}
        });
        queueAnims = [];
    }

    function setQueueBackgroundInert(on) {
        if (!player) return;
        [player.head, player.body, player.barwrap].forEach(function (node) {
            if (node) node.inert = !!on;
        });
    }

    /* 打开歌单时把当前这首挪进视野（5 首之后才看得出来）。
       ⚠️ 不能用 scrollIntoView：它会连文档一起滚，把整页推走。只滚列表自己。 */
    function centerQueueRow() {
        var list = player.rows;
        if (!list) return;
        var row = list.querySelector('.mt-row.is-current');
        if (!row) return;
        var listRect = list.getBoundingClientRect();
        var rowRect = row.getBoundingClientRect();
        if (rowRect.top < listRect.top || rowRect.bottom > listRect.bottom) {
            list.scrollTop += rowRect.top - listRect.top - (list.clientHeight - rowRect.height) / 2;
        }
    }

    /* immediate = true 时不做动画、不动焦点（关播放页时顺带收起）。 */
    function toggleQueue(force, immediate) {
        if (!player || !player.queue || !player.queueSheet) return;
        var open = typeof force === 'boolean' ? force : !playerQueueOpen;
        if (open === playerQueueOpen) return;

        var sheet = player.queueSheet;
        var scrim = player.queueScrim;
        var narrow = window.matchMedia && window.matchMedia('(max-width: 640px)').matches;
        var outTransform = narrow ? 'translateY(100%)' : 'translateX(100%)';
        var animate = !immediate && queueAnimates();

        /* 中途反向：先记下正在演的那一帧的位置 / 透明度，接着它继续演，
           别先跳回起点或终点再重播（连点两下最明显） */
        var fromTransform = null;
        var fromOpacity = null;
        if (animate && !player.queue.hidden) {
            var sheetStyle = window.getComputedStyle(sheet);
            if (sheetStyle.transform && sheetStyle.transform !== 'none') fromTransform = sheetStyle.transform;
            if (scrim) {
                var opacity = parseFloat(window.getComputedStyle(scrim).opacity);
                if (isFinite(opacity)) fromOpacity = opacity;
            }
        }

        cancelQueueAnim();
        playerQueueOpen = open;
        player.queueBtn.setAttribute('aria-expanded', open ? 'true' : 'false');

        if (open) {
            player.queue.hidden = false;
            player.queue.inert = false;
            setQueueBackgroundInert(true);
            centerQueueRow();
            if (animate) {
                queueAnims.push(sheet.animate(
                    [{ transform: fromTransform || outTransform }, { transform: 'none' }],
                    { duration: 340, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
                ));
                if (scrim) {
                    queueAnims.push(scrim.animate(
                        [{ opacity: fromOpacity == null ? 0 : fromOpacity }, { opacity: 1 }],
                        { duration: fromOpacity == null ? 240 : 180, easing: 'ease-out' }
                    ));
                }
            }
            /* 焦点给抽屉本体，不给第一颗按钮：鼠标点开时不会在关闭键外顶一圈 focus-visible */
            try { sheet.focus({ preventScroll: true }); } catch (error) {}
            return;
        }

        /* 收起：先不可交互，别让键盘 / 点击落进正在离场的抽屉 */
        player.queue.inert = true;
        setQueueBackgroundInert(false);
        if (!animate) {
            player.queue.hidden = true;
            if (!immediate && player.queueBtn) {
                try { player.queueBtn.focus({ preventScroll: true }); } catch (error) {}
            }
            return;
        }
        queueAnims.push(sheet.animate(
            [{ transform: fromTransform || 'none' }, { transform: outTransform }],
            { duration: 220, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }
        ));
        if (scrim) {
            queueAnims.push(scrim.animate(
                [{ opacity: fromOpacity == null ? 1 : fromOpacity }, { opacity: 0 }],
                { duration: 180, easing: 'ease-in' }
            ));
        }
        queueCloseTimer = window.setTimeout(function () {
            queueCloseTimer = 0;
            if (playerQueueOpen) return;
            player.queue.hidden = true;
            /* 收掉 fill:forwards 的动画，下次打开时元素回到干净基准态 */
            queueAnims.forEach(function (anim) {
                try { anim.cancel(); } catch (error) {}
            });
            queueAnims = [];
        }, 240);
        if (player.queueBtn) {
            try { player.queueBtn.focus({ preventScroll: true }); } catch (error) {}
        }
    }

    /* 浮窗打开时背后不许滚。和搜索面板同一套：锁 html + 把滚动条宽度补回
       body 的内边距里（直接 body{overflow:hidden} 在 iOS 上会把页面顶回顶部） */
    function lockPageScroll() {
        var root = document.documentElement;
        var gap = window.innerWidth - root.clientWidth;
        if (gap > 0) root.style.setProperty('--mp-modal-gap', gap + 'px');
        else root.style.removeProperty('--mp-modal-gap');
        root.classList.add('mp-modal-open');
    }

    function unlockPageScroll() {
        var root = document.documentElement;
        root.classList.remove('mp-modal-open');
        root.style.removeProperty('--mp-modal-gap');
    }

    /* ---------------- 播放页 · 渲染 ---------------- */

    function renderPlayer() {
        if (!player) return;
        var track = currentTrack();
        if (!track) return;

        var error = state.error ? errorText() : '';
        var duration = state.duration || Number(track.duration) || 0;
        var percent = duration ? Math.min(100, (state.currentTime / duration) * 100) : 0;
        var coverUrl = track.cover ? resolveUrl(track.cover) : '';

        player.panel.setAttribute('data-cover', coverUrl ? 'true' : 'false');
        player.panel.setAttribute('data-playing', state.playing ? 'true' : 'false');
        player.panel.setAttribute('data-muted', state.muted ? 'true' : 'false');

        /* 唱片中心标的颜色只在换歌时改一次：timeupdate 每秒跑好几次，
           反复 setProperty 也是在白白触发样式重算 */
        if (coverUrl !== playerCoverUrl) {
            playerCoverUrl = coverUrl;
            player.panel.style.setProperty('--mp-accent', track.accent || DEFAULT_ACCENT);
        }

        setCoverArt(player.art, player.artImg, coverUrl, (track.title || '') + ' 封面');

        player.title.textContent = track.title || '';
        var metaParts = [];
        if (track.artist) metaParts.push('歌手 ' + track.artist);
        if (track.album) metaParts.push('专辑 ' + track.album);
        player.meta.textContent = metaParts.join(' · ');

        player.error.hidden = !error;
        if (error) player.error.textContent = error;

        player.fill.style.width = percent.toFixed(2) + '%';
        player.bar.style.setProperty('--progress', percent.toFixed(2) + '%');
        player.curTime.textContent = formatTime(state.currentTime);
        player.durTime.textContent = formatTime(duration);
        player.bar.setAttribute('aria-valuemax', String(Math.round(duration) || 0));
        player.bar.setAttribute('aria-valuenow', String(Math.round(state.currentTime) || 0));
        player.bar.setAttribute('aria-valuetext', formatTime(state.currentTime) + ' / ' + formatTime(duration));

        var volumePercent = Math.round((state.muted ? 0 : state.volume) * 100);
        player.volFill.style.width = volumePercent + '%';
        player.volBar.style.setProperty('--progress', volumePercent + '%');
        player.volBar.setAttribute('aria-valuenow', String(volumePercent));

        var loading = state.buffering || (!engine && !!engineLoading);
        player.toggle.setAttribute('data-playing', state.playing ? 'true' : 'false');
        player.toggle.setAttribute('data-loading', loading ? 'true' : 'false');
        player.toggle.setAttribute('data-locked', state.locked ? 'true' : 'false');
        player.toggle.setAttribute('aria-label', state.playing
            ? '暂停'
            : (state.locked ? '今日不可再试' : (error ? '重试播放' : '播放')));

        player.mode.setAttribute('data-mode', state.mode);
        player.mode.setAttribute('aria-label', '播放模式：' + MODE_TEXT[state.mode]);

        var queueLabel = player.queueBtn.querySelector('.mp-queue-label');
        if (queueLabel) queueLabel.textContent = '播放列表 ' + TRACKS.length;

        markRows(player.rows);
        syncLyric(false);
    }

    /* ---------------- 播放页 · 歌词 ---------------- */

    /* LRC 行首时间戳：[mm:ss] / [mm:ss.xx] / [mm:ss:xx]，一行可以有好几个。 */
    var LEAD_TIME_TAG = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/;
    var LEAD_META_TAG = /^\[[a-zA-Z]+:.*\]$/;

    /* 三种写法统一成 { timed, lines: [{ time, text }] }：
       · 数组（time 秒）→ 有时间的就按时间走
       · 字符串里有 [mm:ss] → 当 LRC 解析（[ti:] 这类元信息丢掉）
       · 字符串里没有时间 → 一行一句，只滚动不跟着高亮
       返回 null 表示「这首歌没配歌词」，播放页显示那句提示。 */
    function parseLyric(raw) {
        if (!raw) return null;

        if (Object.prototype.toString.call(raw) === '[object Array]') {
            var list = [];
            raw.forEach(function (item) {
                if (item == null) return;
                if (typeof item === 'string') {
                    list.push({ time: null, text: item });
                    return;
                }
                var seconds = Number(item.time);
                list.push({
                    time: isFinite(seconds) && seconds >= 0 ? seconds : null,
                    text: String(item.text == null ? '' : item.text)
                });
            });
            if (!list.length) return null;
            var allTimed = list.every(function (line) { return line.time != null; });
            if (allTimed) list.sort(function (a, b) { return a.time - b.time; });
            else list = list.filter(function (line) { return line.text || line.time != null; });
            return list.length ? { timed: allTimed, lines: list } : null;
        }

        if (typeof raw !== 'string') return null;

        var lines = [];
        var timed = false;
        raw.replace(/\r\n?/g, '\n').split('\n').forEach(function (row) {
            var rest = row.replace(/^\s+/, '');
            var times = [];
            var match = rest.match(LEAD_TIME_TAG);
            while (match) {
                var minutes = parseInt(match[1], 10) || 0;
                var seconds = parseInt(match[2], 10) || 0;
                var fraction = match[3] ? Number('0.' + match[3]) : 0;
                times.push(minutes * 60 + seconds + fraction);
                rest = rest.slice(match[0].length);
                match = rest.match(LEAD_TIME_TAG);
            }

            if (!times.length) {
                if (LEAD_META_TAG.test(rest)) return;   /* [ti:歌名] 之类，不要 */
                lines.push({ time: null, text: rest.trim() });
                return;
            }

            timed = true;
            var body = rest.trim();
            times.forEach(function (time) {
                lines.push({ time: time, text: body });
            });
        });

        if (!timed) {
            lines = lines.filter(function (line) { return line.text; });
            return lines.length ? { timed: false, lines: lines } : null;
        }
        lines = lines.filter(function (line) { return line.time != null; })
            .sort(function (a, b) { return a.time - b.time; });
        return lines.length ? { timed: true, lines: lines } : null;
    }

    function loadLyric(track, index) {
        lyric.index = index;
        lyric.active = -1;
        setLyricDetached(false);
        lyric.pendingSeek = false;
        cancelLyricReturn();

        var raw = track && track.lyric;
        if (!raw && track && track.lyricFile) {
            loadLyricFile(track.lyricFile);
            return;
        }
        applyLyric(raw);
    }

    function applyLyric(raw) {
        var parsed = parseLyric(raw);
        lyric.timed = !!(parsed && parsed.timed);
        lyric.lines = parsed ? parsed.lines : [];
        renderLyric();
    }

    /* .lrc 文件按需读：第一次放到这一首才发请求，读过就留在内存里。
       ⚠️ 走的是 fetch，同源文件，所以本地要起服务器（双击 HTML 打不开）；
       线上是 GitHub Pages，天然没问题。 */
    function loadLyricFile(path) {
        var url = resolveUrl(path);
        var token = ++lyricRequest;

        lyric.timed = false;
        lyric.lines = [];
        showLyricNotice('歌词加载中…');

        if (url in lyricCache) {
            if (lyricCache[url] === false) showLyricNotice('歌词加载失败');
            else applyLyric(lyricCache[url]);
            return;
        }

        if (!window.fetch) {
            showLyricNotice('歌词加载失败');
            return;
        }

        window.fetch(url, { credentials: 'same-origin' })
            .then(function (response) {
                if (!response.ok) throw new Error('HTTP ' + response.status);
                return response.arrayBuffer();
            })
            .then(function (buffer) {
                var text = decodeLyric(buffer);
                lyricCache[url] = text;
                /* 期间又切了歌：这份结果回填缓存就够了，不要画到界面上 */
                if (token === lyricRequest) applyLyric(text);
            })
            .catch(function () {
                lyricCache[url] = false;
                if (token === lyricRequest) showLyricNotice('歌词加载失败');
            });
    }

    /* 国内流传的 LRC 十有八九是 GBK：先按 UTF-8 解，出现替换字符（U+FFFD）
       就说明不是 UTF-8，再用 GBK 解一次 */
    function decodeLyric(buffer) {
        var text = '';
        try {
            text = new TextDecoder('utf-8').decode(buffer);
        } catch (error) {
            return '';
        }
        if (text.indexOf('\uFFFD') < 0) return text;
        try {
            return new TextDecoder('gbk').decode(buffer);
        } catch (error) {
            return text;
        }
    }

    /* 歌词区里那行提示：「该歌曲未配置歌词」/「歌词加载中…」/「歌词加载失败」 */
    function showLyricNotice(text) {
        var box = player && player.lyric;
        if (!box) return;
        box.innerHTML = '';
        box.dataset.empty = 'true';
        lyric.nodes = [];
        lyric.ref = -1;
        var note = document.createElement('p');
        note.className = 'mp-lyric-empty';
        note.textContent = text;
        box.appendChild(note);
    }

    function renderLyric() {
        var box = player && player.lyric;
        if (!box) return;

        box.innerHTML = '';
        stopLyricScroll();
        box.scrollTop = 0;
        box.dataset.empty = lyric.lines.length ? 'false' : 'true';
        lyric.nodes = [];
        lyric.active = -1;
        lyric.ref = -1;

        if (!lyric.lines.length) {
            showLyricNotice('该歌曲未配置歌词');
            return;
        }

        lyric.lines.forEach(function (line) {
            var item = document.createElement('p');
            item.className = 'mp-lyric-line';
            if (line.time != null) {
                item.classList.add('is-timed', 'is-seekable');
                item.title = '跳到这一句';

                var text = document.createElement('span');
                text.className = 'mp-lyric-text';
                text.textContent = line.text || '';
                item.appendChild(text);

                /* 时间块放在正文后面，靠 CSS 绝对定位贴到歌词区最右边：
                   不占正文的排版位置，正文照旧整行居中，悬停露出 / 收起
                   都不会把字推来推去。 */
                var stamp = document.createElement('span');
                stamp.className = 'mp-lyric-time';
                /* 只做视觉提示，读屏念歌词本身就好，不用每句前都念一遍时间 */
                stamp.setAttribute('aria-hidden', 'true');

                /* 时间前面那枚小三角：「点这一句就从这里放」的提示。
                   点击由整行接管（见下面 item 的 click），它自己不接事件 */
                var cue = document.createElement('span');
                cue.className = 'mp-lyric-cue';
                cue.innerHTML = ICONS.play;
                stamp.appendChild(cue);

                var clock = document.createElement('span');
                clock.className = 'mp-lyric-clock';
                clock.textContent = formatTime(line.time);
                stamp.appendChild(clock);

                item.appendChild(stamp);

                /* 点一句跳过去（还没开始放的话就顺带放起来）。不做 Tab 焦点
                   （几十个 Tab 停靠点会把键盘用户困在歌词里） */
                item.addEventListener('click', function () { playFromLyric(line.time); });
            } else {
                item.textContent = line.text || '';
            }
            box.appendChild(item);
            lyric.nodes.push(item);
        });

        /* 歌词是 fetch 回来的，或者是打开播放页那一刻本来就暂停着：
           画完立刻按当前进度认一次「现在唱到哪句」，不然要等下一次
           timeupdate 才有高亮和居中（暂停时永远等不到）。 */
        syncLyricTail();
        lyric.active = -1;
        syncLyric(true);
        /* 重新渲染过：基准句的引用全废了，还停在浏览态就重新认一句 */
        if (lyric.detached) paintLyricRefSoon();
    }

    /* 每帧都可能被叫（timeupdate），所以只在「当前行真的变了」时动 DOM */
    function syncLyric(force) {
        if (!player) return;
        if (lyric.index !== state.index) {
            loadLyric(currentTrack(), state.index);
            force = true;
        }

        /* 跳进度是用户明确要看这一句：不管之前是不是被滚走了都重新居中。
           只在播放页里算数（面板隐藏时量不到尺寸，滚了也没意义）。 */
        var jumped = lyric.pendingSeek && playerOpen;
        lyric.pendingSeek = false;

        if (!lyric.timed || !lyric.lines.length) return;

        var time = state.currentTime + 0.15;
        var active = -1;
        for (var i = 0; i < lyric.lines.length; i += 1) {
            if (lyric.lines[i].time <= time) active = i;
            else break;
        }

        var moved = active !== lyric.active;
        if (moved) {
            lyric.active = active;
            for (var j = 0; j < lyric.nodes.length; j += 1) {
                lyric.nodes[j].classList.toggle('is-active', j === active);
                lyric.nodes[j].classList.toggle('is-past', j < active);
            }
        }

        if (jumped) {
            /* 拖进度条 / 点歌词之后按新进度重新定位（平滑滚动，见 centerLyric） */
            if (active >= 0) centerLyric(active);
            else scrollLyricTo(0);
            return;
        }

        if (active < 0) return;
        /* 正常播放：换行时把新的那句挪到中间。用户滚开过就先别抢：
           · 手机端「离开 → 又滚回来」之后，等这次换行接管（见 maybeTakeOverLyric）；
           · 其余情况等停手 5 秒，由 scheduleLyricReturn 带回来。 */
        if (!lyric.detached) {
            if (moved || force) centerLyric(active);
        } else if (moved) {
            maybeTakeOverLyric();
        }
    }

    /* 歌词区的滚动动画状态（同一时刻只有一个）。
       不用原生 scrollTo({behavior:'smooth'})：它的时长由浏览器定（跨几十行要滑一两秒），
       而且连续点击时没法精确接管。这里自己按帧推进，随时可以从「当前位置」改目标。 */
    var lyricScroll = null;   // { frame, from, distance, duration, startAt }

    function stopLyricScroll() {
        if (!lyricScroll) return;
        window.cancelAnimationFrame(lyricScroll.frame);
        lyricScroll = null;
    }

    /* 把所有歌词行挪到指定 scrollTop。
       · 默认 easeOutCubic，时长按距离给（一句 320ms、跨半首歌也不超过 700ms）
       · 动画中途再次调用：从当前滚动位置接着走，不回到起点重新来
       · 减弱动效 / 不支持 rAF：直接落位 */
    function scrollLyricTo(top) {
        var box = player && player.lyric;
        if (!box) return;

        stopLyricScroll();

        var from = box.scrollTop;
        var distance = top - from;
        if (!window.requestAnimationFrame || prefersReducedMotion() || Math.abs(distance) < 1) {
            box.scrollTop = top;
            return;
        }

        var run = {
            frame: 0,
            from: from,
            distance: distance,
            duration: Math.min(700, Math.max(320, Math.abs(distance) * 1.4)),
            startAt: null
        };

        function step(now) {
            /* 已经被新的目标接管 / 被用户停掉了 */
            if (lyricScroll !== run) return;
            if (run.startAt == null) run.startAt = now;
            var progress = Math.min(1, (now - run.startAt) / run.duration);
            var eased = 1 - Math.pow(1 - progress, 3);
            box.scrollTop = run.from + run.distance * eased;
            if (progress < 1) run.frame = window.requestAnimationFrame(step);
            else lyricScroll = null;
        }

        lyricScroll = run;
        run.frame = window.requestAnimationFrame(step);
    }

    /* 歌词区里「正在唱的那句」该落在多高的位置（0~1，0.5 = 正中）。
       数值写在 player.css 的 --mp-lyric-focus：桌面 0.5，窄屏 0.38 ——
       窄屏歌词区一直铺到走带栏，按正中摆会显得偏下。 */
    function lyricFocusRatio(box) {
        var raw = window.getComputedStyle(box).getPropertyValue('--mp-lyric-focus');
        var value = parseFloat(raw);
        if (!isFinite(value) || value <= 0) return 0.5;
        /* 写 38 和写 38% 都认 */
        return value > 1 ? value / 100 : value;
    }

    /* 末尾留白：滚到底时最后一句也要能停在焦点高度上。
       滚动范围 = 内容高 - 可视高，最后一句中心离内容末尾只有半行，
       所以末尾必须补出「焦点以下那一段」的空位（--mp-lyric-tail）。
       少补 → 最后一句永远贴底；多补 → 到底时最后一句跑到焦点上方。
       所以按歌词区实时高度和最后一行实测高度算，不写死。 */
    function syncLyricTail() {
        var box = player && player.lyric;
        if (!box) return;
        var last = lyric.nodes.length ? lyric.nodes[lyric.nodes.length - 1] : null;
        if (!last) {
            /* 没有歌词（空状态提示）：别留一大块空白，回到原始内边距 */
            box.style.setProperty('--mp-lyric-tail', '18px');
            return;
        }
        var half = last.offsetHeight / 2;
        var tail = box.clientHeight * (1 - lyricFocusRatio(box)) - half;
        box.style.setProperty('--mp-lyric-tail', Math.max(18, Math.round(tail)) + 'px');
    }

    function centerLyric(index) {
        var box = player && player.lyric;
        var node = lyric.nodes[index];
        if (!box || !node) return;

        var boxRect = box.getBoundingClientRect();
        var nodeRect = node.getBoundingClientRect();
        /* 当前这句的中心离歌词区顶部多远 → 差多少就滚多少 */
        var currentCenter = (nodeRect.top - boxRect.top) + nodeRect.height / 2;
        var targetCenter = box.clientHeight * lyricFocusRatio(box);
        scrollLyricTo(Math.max(0, box.scrollTop + currentCenter - targetCenter));
    }

    /* 用户滚开歌词之后：停手满 LYRIC_RETURN_DELAY 就把正在唱的那句滚回中间。
       「停手」按播放器里最后一次操作算，所以每次都先撤掉旧计时再重挂。
       ⚠️ 没在放的时候不抢：暂停着往后翻两句歌词是很正常的读法，
       这时候把视图拽回去等于不让人看。放下 detached 不管，等真的起播
       再由 applyState 里那次「暂停 → 播放」重新排一次计时。 */
    function scheduleLyricReturn() {
        cancelLyricReturn();
        /* 没在播放就不排这个计时：暂停时翻歌词是正常读法，
           不需要过几秒又被拉回正在唱的那句 */
        if (!playerOpen || !lyric.detached || !state.playing) return;
        lyric.idleTimer = window.setTimeout(function () {
            lyric.idleTimer = null;
            /* 关掉播放器 / 已经暂停 / 已经接管 之后才到点的计时什么也不做 */
            if (!playerOpen || !lyric.detached || !state.playing) return;
            takeOverLyric();
        }, LYRIC_RETURN_DELAY);
    }

    function cancelLyricReturn() {
        if (!lyric.idleTimer) return;
        window.clearTimeout(lyric.idleTimer);
        lyric.idleTimer = null;
    }

    /* 窄屏 / 触屏专用：浏览歌词（detached）时，把视焦点滚过「正在唱的那一句」
       就视为「他跟上了」—— 立刻收回自动跟随，不用再等满 5 秒。
       往回翻（焦点还在当前句之前）不动，让他继续看。 */
    var lyricTakeoverRaf = 0;

    function isTouchLyric() {
        if (!window.matchMedia) return false;
        return window.matchMedia('(max-width: 720px)').matches
            || window.matchMedia('(pointer: coarse)').matches;
    }

    /* 当前正在唱的那一行现在还在不在视口里（露出一部分就算） */
    function lyricActiveVisible() {
        var box = player && player.lyric;
        var node = lyric.nodes[lyric.active];
        if (!box || !node) return false;
        var boxRect = box.getBoundingClientRect();
        var rect = node.getBoundingClientRect();
        return rect.bottom > boxRect.top + 1 && rect.top < boxRect.bottom - 1;
    }

    /* 手机端：记录「离开当前句 / 又滚回来」两种状态。
       当前句滚出视口算离开，重新滚回视口算回来。
       只有离开过、并且回到了当前正在唱的那一句，后续的歌词换行才可能接管。 */
    function noteLyricPosition() {
        lyricTakeoverRaf = 0;
        if (!playerOpen || !lyric.detached || !state.playing || lyric.active < 0) return;
        if (!isTouchLyric()) return;
        if (!lyricActiveVisible()) {
            /* 当前句不在视口里：算离开；同时作废上一次「回来」的记录 */
            lyric.leftActive = true;
            lyric.returnedAt = 0;
        } else if (lyric.leftActive) {
            /* 当前句又回到视口里了 */
            lyric.returnedAt = Date.now();
        }
    }

    /* 离开过、又回来了，等下一次歌词换行（并且回来已满 1 秒）才接管。
       没在播放时什么都不做（暂停翻歌词很正常，不该被抢）。 */
    function maybeTakeOverLyric() {
        if (!playerOpen || !lyric.detached || !state.playing || lyric.active < 0) return;
        if (!isTouchLyric()) return;
        if (!lyric.leftActive || !lyric.returnedAt) return;
        if (Date.now() - lyric.returnedAt < 1000) return;
        takeOverLyric();
    }

    function takeOverLyric() {
        setLyricDetached(false);
        cancelLyricReturn();
        centerLyric(lyric.active);
    }

    function onLyricScroll() {
        if (!lyric.detached) return;
        if (lyricTakeoverRaf) return;
        lyricTakeoverRaf = window.requestAnimationFrame(function () {
            noteLyricPosition();
            /* 手指还在滚就一直在动：5 秒回中要跟着往后推，否则滑到一半被拽回去 */
            scheduleLyricReturn();
            paintLyricRefSoon();
        });
    }

    /* ---------------- 窄屏 · 基准句（.is-ref） ----------------
     * 手机没有悬停，平时只有「正在唱的那句」是亮的。用户自己滚歌词时，
     * 停在焦点高度上的那一句就是「正在看的那句」，给它同样的高亮
     * （颜色提亮 + 不透明），仅此而已 —— 不描线、不出时间、不加底纹。
     */

    var lyricRefRaf = 0;

    /* 和 player.css 里那条媒体查询必须同一个条件，否则 JS 画了 CSS 不显示 */
    function isLyricChrome() {
        return !!(window.matchMedia && window.matchMedia('(max-width: 720px)').matches);
    }

    /* 焦点高度上最近的那一句。按行中心算，折行的行也不会判偏。
       用 offsetTop 而不是 getBoundingClientRect：几十行一起量时不触发布局。 */
    function nearestLyricIndex() {
        var box = player && player.lyric;
        if (!box || !lyric.nodes.length) return -1;
        var focus = box.clientHeight * lyricFocusRatio(box);
        var best = -1;
        var bestGap = Infinity;
        for (var i = 0; i < lyric.nodes.length; i += 1) {
            var node = lyric.nodes[i];
            if (!node) continue;
            var center = node.offsetTop + node.offsetHeight / 2 - box.scrollTop;
            var gap = Math.abs(center - focus);
            if (gap < bestGap) {
                bestGap = gap;
                best = i;
            }
        }
        return best;
    }

    function clearLyricRef() {
        if (lyric.ref >= 0 && lyric.nodes[lyric.ref]) {
            lyric.nodes[lyric.ref].classList.remove('is-ref');
        }
        lyric.ref = -1;
        if (lyricRefRaf) {
            window.cancelAnimationFrame(lyricRefRaf);
            lyricRefRaf = 0;
        }
    }

    function paintLyricRefSoon() {
        if (lyricRefRaf) return;
        lyricRefRaf = window.requestAnimationFrame(function () {
            lyricRefRaf = 0;
            if (!playerOpen || !lyric.detached) return;
            paintLyricRef(nearestLyricIndex());
        });
    }

    function paintLyricRef(index) {
        var box = player && player.lyric;
        if (!box) return;
        if (!lyric.detached || !isLyricChrome() || index < 0) {
            clearLyricRef();
            return;
        }
        var node = lyric.nodes[index];
        if (!node) {
            clearLyricRef();
            return;
        }
        if (index === lyric.ref) return;

        if (lyric.ref >= 0 && lyric.nodes[lyric.ref]) {
            lyric.nodes[lyric.ref].classList.remove('is-ref');
        }
        lyric.ref = index;
        node.classList.add('is-ref');
    }

    /* 播放器里任意一次操作都从这一刻重新数 5 秒（没滚开就不用管） */
    function noteLyricActivity() {
        if (!lyric.detached) return;
        scheduleLyricReturn();
    }

    /* 拖进度条 / 点歌词 / ←→ 键：先记下「这次跳是用户点的」，
       再让引擎去 seek（engine 的 emit 是同步的，标记必须打在它前面） */
    function markLyricSeek() {
        lyric.pendingSeek = true;
        setLyricDetached(false);
        cancelLyricReturn();
    }

    /* ---------------- 播放页歌单 · 封面延迟挂载 ----------------
     * 播放浮层里的歌单用 deferCover：等入场动画演完再挂图，
     * 否则十几张封面一起解码会把入场挤掉帧（openPlayer 的 520ms 定时里调用）。 */
    function loadDeferredCovers(list) {
        if (!list) return;
        var covers = list.querySelectorAll('.mt-cover[data-src]');
        for (var i = 0; i < covers.length; i += 1) {
            covers[i].src = covers[i].getAttribute('data-src');
            covers[i].removeAttribute('data-src');
        }
    }

    /* ---------------- 封面预热 ----------------
     * 播放浮层歌单里的封面是延后挂 src 的（见 buildRows 的 deferCover）：
     * 鼠标移到卡片上、键盘聚焦、手指按下时先悄悄下载并 decode() 一遍，
     * 真正打开播放页时直接命中缓存，动画一结束封面就在了。
     * 省流量：只有真的对卡片有动作才下（不是首屏无条件预取），
     * Save-Data 或 2G 网络直接跳过（封面一共约 140KB）。 */
    function warmCovers() {
        var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        if (conn && (conn.saveData || /2g$/.test(conn.effectiveType || ''))) return;
        var images = [];
        TRACKS.forEach(function (track) {
            if (!track.cover) return;
            var img = new Image();
            img.decoding = 'async';
            img.src = resolveUrl(track.cover);
            images.push(img);
        });
        /* 只下载不解码等于没热：decode() 才会把位图放进解码缓存 */
        images.forEach(function (img) {
            if (img.decode) img.decode().catch(function () {});
        });
    }

    /* ---------------- 启动 ---------------- */

    /* 直接打开 /music/<歌曲>/（分享链接 / 新标签页）时，自动拉开播放页
       （暂停态、不自动出声），打开就是这首歌；普通站内点击由 playFromRow 播这首并打开。 */
    function openDeepLinkedTrack() {
        var index = trackIndexBySlug(readTrackSlugFromPath());
        if (index < 0 || index !== state.index || playerOpen) return;
        openPlayer();
    }

    function init() {
        if (!TRACKS.length) {
            renderCard();
            return;
        }
        if (card) {
            /* 卡片歌单默认收起（max-height:0 + inert），封面先只放 data-src，
               等真正展开歌单 / 窄屏浮层时才挂 —— 不然首屏冷启动会被这 16 张图
               多拉 ~110KB（真正展开前鼠标划过卡片 warmCovers 仍会预热，不冲突） */
            buildRows(el.rows, '', true);
            bindCard();
        }
        /* 播放引擎保持懒加载：第一次点播放才拉 core.js + dock.css。
           首页卡片和播放浮层共享状态；曲目行 / 播放键 / 下一首等都走同一套。 */
        bindOutsideClose();
        bindPlayerHistory();
        renderAll();
        if (state.retryIn > 0 && !state.locked) startInitialCooldownTick();

        /* 直接打开 /music/<slug>/：ui.js 就在音乐卡片后面（见 index.html），
           脚本跑起来时卡片 DOM 已经就绪，不用等 load —— load 要等 body 末尾
           那一串首屏脚本和图片全下载完，深链打开会白白干等好几秒。
           下一帧就拉开播放器；player.css 和封面已在页面 head 里 preload。 */
        if (readTrackSlugFromPath()) {
            window.requestAnimationFrame(openDeepLinkedTrack);
        }
    }

    window.AnnieMusicUI = {
        init: init,
        select: select,
        toggle: toggle,
        openView: openPlayer,
        openPlayer: openPlayer,
        getState: function () { return state; }
    };

    init();
})();
