/*
 * 文章编辑器交互（editor/，发布在 /editor/；独立页面、入口隐藏，不访问就不会加载）。
 *
 * 依赖（按 index.html 里的顺序先加载，路径以 <base href="../"> 后的站点根为准）：
 *   js/posts-data.js          现有文章数据（只用来算下一个文章 id）
 *   js/leave-confirm.js       站内同款「即将前往」确认框（点击正文链接时调用）
 *   js/markdown.js            Markdown → HTML（打开已有 .md 时渲染）
 *   editor/html-to-markdown.js HTML → Markdown（导出 / 复制 / 源码预览）
 *
 * 约定：
 *   · 正文是 contenteditable，基础格式用 document.execCommand；
 *   · 颜色 / 高光 / 字号 / 字体用自定义的行内 <span style>（带占位处理，
 *     选中文字时切文本节点再包，折叠选区时插零宽占位 span 供接着输入）；
 *   · 文章信息（日期 / 标签 / 是否置顶 / 简介 / id）和正文一起导出为 front matter；
 *   · 点击正文里的链接一律先过站内确认框，确认后才开新标签页；
 *   · 草稿自动存 localStorage（键名 annie-editor-draft-v1），不会上传到任何地方；
 *   · 导出：本地预览服务 tools/serve.js 提供 /__editor/status 与 /__editor/save，
 *     可用时直接写进仓库 posts/；线上静态页 / 普通静态服务器没有这个接口，自动退回浏览器下载。
 */
(function () {
    'use strict';

    var editor = document.getElementById('editor');
    var titleInput = document.getElementById('docTitle');
    var ribbon = document.getElementById('ribbon');
    var statusEl = document.getElementById('edStatus');
    var countEl = document.getElementById('wordCount');
    var mdPanel = document.getElementById('mdPanel');
    var mdPreview = document.getElementById('mdPreview');
    var btnMdPanel = ribbon ? ribbon.querySelector('[data-cmd="mdPanel"]') : null;
    var btnMdClose = document.getElementById('btnMdClose');
    var btnCopy = document.getElementById('btnCopy');
    var btnExport = document.getElementById('btnExport');
    var btnSubmitArticle = document.getElementById('btnSubmitArticle');
    var btnNew = document.getElementById('btnNew');
    var btnOpen = document.getElementById('btnOpen');
    var fileInput = document.getElementById('fileInput');
    var btnTheme = document.getElementById('btnTheme');

    // 结果提示（右下角 toast）
    var toastEl = document.getElementById('edToast');
    var toastIcon = document.getElementById('edToastIcon');
    var toastTitle = document.getElementById('edToastTitle');
    var toastDetail = document.getElementById('edToastDetail');
    var toastClose = document.getElementById('edToastClose');

    // 文章信息
    var postDate = document.getElementById('postDate');
    var postTags = document.getElementById('postTags');
    var postId = document.getElementById('postId');
    var postPinned = document.getElementById('postPinned');
    var postExcerpt = document.getElementById('postExcerpt');

    // 字体选择 / 颜色 / 高光 / 字号
    var fontFamilySelect = document.getElementById('fontFamilySelect');
    var fontSizeInput = document.getElementById('fontSizeInput');
    var btnFontSizeUp = document.getElementById('btnFontSizeUp');
    var btnFontSizeDown = document.getElementById('btnFontSizeDown');
    var btnTextColor = document.getElementById('btnTextColor');
    var btnHighlight = document.getElementById('btnHighlight');
    var textColorPopover = document.getElementById('textColorPopover');
    var highlightPopover = document.getElementById('highlightPopover');
    var textColorGrid = document.getElementById('textColorGrid');
    var highlightGrid = document.getElementById('highlightGrid');
    var textColorCustom = document.getElementById('textColorCustom');
    var highlightCustom = document.getElementById('highlightCustom');
    var btnTextColorReset = document.getElementById('btnTextColorReset');
    var btnHighlightReset = document.getElementById('btnHighlightReset');
    var textColorBar = document.getElementById('textColorBar');
    var highlightBar = document.getElementById('highlightBar');
    var mobileBar = document.getElementById('mobileBar');
    var mobileBlockSelect = document.getElementById('mobileBlockSelect');
    var btnMobileMore = document.getElementById('btnMobileMore');
    var mobileColorBar = document.getElementById('mobileColorBar');
    var mobileHighlightBar = document.getElementById('mobileHighlightBar');
    var btnMetaToggle = document.getElementById('btnMetaToggle');
    var paperEl = document.querySelector('.ed-paper');

    // 链接弹窗
    var linkDialog = document.getElementById('linkDialog');
    var linkForm = document.getElementById('linkForm');
    var linkText = document.getElementById('linkText');
    var linkUrl = document.getElementById('linkUrl');
    var linkError = document.getElementById('linkError');
    var linkDialogTitle = document.getElementById('linkDialogTitle');
    var btnLinkSubmit = document.getElementById('btnLinkSubmit');
    var btnLinkCancel = document.getElementById('btnLinkCancel');
    var btnLinkClose = document.getElementById('btnLinkClose');
    var linkConfirmBox = document.getElementById('linkConfirmBox');
    var linkConfirmLeave = document.getElementById('linkConfirmLeave');
    var linkConfirmTitle = document.getElementById('linkConfirmTitle');
    var linkConfirmDesc = document.getElementById('linkConfirmDesc');

    // 顶栏：文章目录开关
    var btnPosts = document.getElementById('btnPosts');
    var appEl = document.querySelector('.ed-app');
    var edVersion = document.getElementById('edVersion');

    // 左侧文章目录（仅本地预览可读取 posts/；窄屏是底部上滑面板 + 遮罩）
    var postsBar = document.getElementById('postsBar');
    var postsBackdrop = document.getElementById('postsBackdrop');
    var postsList = document.getElementById('postsList');
    var postsCount = document.getElementById('postsCount');
    var postsHint = document.getElementById('postsHint');
    var btnPostsRefresh = document.getElementById('btnPostsRefresh');
    var btnPostsCollapse = document.getElementById('btnPostsCollapse');

    // 未导出修改提示（状态栏 + 目录里的「当前 · 已修改」）
    var edDirty = document.getElementById('edDirty');

    // 站内确认弹窗（替代浏览器 confirm）
    var confirmDialog = document.getElementById('confirmDialog');
    var confirmTitleEl = document.getElementById('confirmTitle');
    var confirmDescEl = document.getElementById('confirmDesc');
    var btnConfirmOk = document.getElementById('btnConfirmOk');
    var btnConfirmCancel = document.getElementById('btnConfirmCancel');

    // 提交文章弹窗（署名 / 邮箱必填；设备信息与写作时长自动附带）
    var submitDialog = document.getElementById('submitDialog');
    var submitForm = document.getElementById('submitForm');
    var submitAuthor = document.getElementById('submitAuthor');
    var submitEmail = document.getElementById('submitEmail');
    var submitError = document.getElementById('submitError');
    var btnSubmitCancel = document.getElementById('btnSubmitCancel');
    var btnSubmitClose = document.getElementById('btnSubmitClose');
    var btnSubmitConfirm = document.getElementById('btnSubmitConfirm');

    // 图片弹窗
    var imageDialog = document.getElementById('imageDialog');
    var imageForm = document.getElementById('imageForm');
    var imageDialogTitle = document.getElementById('imageDialogTitle');
    var imageTabLocal = document.getElementById('imageTabLocal');
    var imageTabLink = document.getElementById('imageTabLink');
    var imagePanelLocal = document.getElementById('imagePanelLocal');
    var imagePanelLink = document.getElementById('imagePanelLink');
    var imageDrop = document.getElementById('imageDrop');
    var imageFile = document.getElementById('imageFile');
    var btnChooseImage = document.getElementById('btnChooseImage');
    var imageLocalPreview = document.getElementById('imageLocalPreview');
    var imageLocalThumb = document.getElementById('imageLocalThumb');
    var imageLocalName = document.getElementById('imageLocalName');
    var btnClearImage = document.getElementById('btnClearImage');
    var imageUrl = document.getElementById('imageUrl');
    var imageAlt = document.getElementById('imageAlt');
    var imageError = document.getElementById('imageError');
    var btnImageSubmit = document.getElementById('btnImageSubmit');
    var btnImageCancel = document.getElementById('btnImageCancel');
    var btnImageClose = document.getElementById('btnImageClose');

    if (!editor) return;

    // 图片尺寸调节浮层（fixed 挂 body：不改正文 DOM，导出 / 草稿都不受浮层影响）
    var imgOutline = document.createElement('div');
    imgOutline.className = 'ed-img-outline';
    imgOutline.hidden = true;
    document.body.appendChild(imgOutline);

    var imgHandle = document.createElement('div');
    imgHandle.className = 'ed-img-handle';
    imgHandle.hidden = true;
    imgHandle.title = '拖动调整图片大小';
    imgHandle.innerHTML = '<svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9l6-6M5.5 3H9v3.5M6.5 9H3V5.5"/></svg>';
    document.body.appendChild(imgHandle);

    var imgToolbar = document.createElement('div');
    imgToolbar.className = 'ed-img-toolbar';
    imgToolbar.hidden = true;
    imgToolbar.innerHTML = '<span>宽度</span>' +
        '<input type="number" class="ed-img-width-input" min="24" max="2400" step="1" placeholder="自动" aria-label="图片宽度（像素）">' +
        '<span>px</span>' +
        '<button type="button" class="ed-text-btn" data-img-reset>还原尺寸</button>';
    document.body.appendChild(imgToolbar);
    var imgWidthInput = imgToolbar.querySelector('.ed-img-width-input');
    var imgResetBtn = imgToolbar.querySelector('[data-img-reset]');

    var DRAFT_KEY = 'annie-editor-draft-v1';
    var DRAFT_PREFIX = DRAFT_KEY + ':';
    var SESSION_TAB_KEY = 'annie-editor-tab-id';
    var MAX_DRAFT_SLOTS = 5;
    var TAB_ID = (function () {
        try {
            var id = sessionStorage.getItem(SESSION_TAB_KEY);
            if (id) return id;
            id = 'tab-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
            sessionStorage.setItem(SESSION_TAB_KEY, id);
            return id;
        } catch (error) {
            return 'tab-' + Math.random().toString(36).slice(2, 10);
        }
    })();
    /* 从原文 front matter 原样保留的未知字段（updated / embeddedPage / isPublic 等），导出时写回 */
    var extraFrontMatter = [];
    /* 原文里的 <style> 块不进编辑器 DOM，导出时原样放回正文顶部 */
    var preservedStyleBlocks = [];
    /* 撤销 / 重做快照：覆盖自定义行内样式、块样式、链接、图片等非 execCommand 操作 */
    var historyStack = [];
    var historyIndex = -1;
    var historyRestoring = false;
    var historyTimer = null;
    var loadRequestId = 0;
    var restoredSavedAt = 0;
    var dirtyTimer = null;
    var imageReadSeq = 0;
    var imageAltAutoValue = '';
    var lastDraftWriteRaw = '';
    var draftQuotaWarned = false;
    var exportInFlight = false;
    /* 「提交文章」每天只能提交一次：localStorage 记最后一次成功提交的日期（只防手滑重复，
       清缓存 / 换浏览器就能绕过，不是安全措施）。只有 web3forms 返回成功才写入。 */
    var SUBMIT_DATE_KEY = 'annie-editor-submit-date';
    /* 上次填过的署名 / 邮箱记在本地，下次打开弹窗自动回填（可改） */
    var SUBMIT_AUTHOR_KEY = 'annie-editor-submit-author';
    var SUBMIT_EMAIL_KEY = 'annie-editor-submit-email';
    var submitInFlight = false;
    /* 写作时长：累计「打开这篇文章后页面可见」的秒数；切到后台暂停，随草稿一起保存/恢复 */
    var writingSecondsBase = 0;
    var writingSegmentStart = Date.now();
    /* 编辑器版本号：只写在 editor/index.html 的 #edVersion 里，这里读出来给
       顶栏标签和本地服务状态栏共用——以后升级版本只改 HTML 那一处文本即可 */
    var EDITOR_VERSION = (function () {
        var raw = edVersion ? String(edVersion.textContent || '').trim() : '';
        return raw.replace(/^v/i, '') || '0.0.5';
    })();
    if (edVersion) {
        edVersion.textContent = 'v' + EDITOR_VERSION;
        edVersion.title = '编辑器版本 ' + EDITOR_VERSION;
    }
    /* 桌面端左栏的收起 / 展开记忆。v1 曾被窄屏底部面板的自动收起写成 closed，
       导致桌面端打开也是收起的；换 v2 只记桌面端手动操作，窄屏面板不再写 */
    var POSTS_BAR_KEY = 'annie-editor-postsbar-v2';
    var BASE_STATUS = '草稿自动保存在本机浏览器';
    var MAX_LOCAL_IMAGE = 120 * 1024;
    var MAX_INLINE_IMAGE_TOTAL = 3200 * 1024;
    var SAVE_MODE = 'download';
    var currentPostFile = '';
    var overwriteTrustedFile = '';
    var selectedImage = null;
    var imgDrag = null;
    /* 当前文章自上次打开 / 保存后有没有改过：状态栏提示 + 切换文章时才弹确认 */
    var dirty = false;
    /* 干净基线（导出内容快照 / 文章信息 / 正文分块）：用来判断是否改回原样、以及点击定位修改位置 */
    var cleanSnapshot = null;
    var cleanMeta = null;
    var cleanBlocks = [];
    var locateFlashTimer = null;
    var locateFlashBoxes = [];
    /* 目录状态分两套：桌面左栏默认展开、手动收起才记 localStorage；窄屏底部面板每次默认收起、不持久化 */
    var postsBarOpenState = true;
    var desktopPostsbarOpen = true;
    var postsSheetOpen = false;
    var postsViewportIsSheet = false;
    var editorServerReady = null;

    var draftTimer = null;
    var statusTimer = null;
    var toastHideTimer = null;
    var toastLeaveTimer = null;
    var confirmResolver = null;

    // 编辑器专属右键菜单
    var ctxMenu = null;
    var ctxMenuRange = null;
    var ctxMenuLink = null;
    var ctxMenuItems = [];
    var ctxMenuReturnFocus = null;
    var ctxMenuOpenedByKeyboard = false;
    var lastRange = null;
    var savedRange = null;
    var editingLink = null;
    var imageRange = null;
    var imageMode = 'local';
    var imageDataUrl = '';
    var imageFileName = '';
    var activePopover = null;
    var lastTextColor = '#b91c1c';
    var lastHighlight = '#fef08a';

    // 字号：输入框限制 8–200 px；增大 / 减小按钮按这些常用档位跳动
    var FONT_SIZE_MIN = 8;
    var FONT_SIZE_MAX = 200;
    var FONT_SIZE_STEPS = [8, 10, 12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 42, 48, 56, 64, 72, 88, 104, 120];

    var TEXT_COLORS = [
        { value: '#1f2328', name: '墨黑' },
        { value: '#6b7280', name: '灰色' },
        { value: '#b91c1c', name: '红色' },
        { value: '#c2410c', name: '橙色' },
        { value: '#b45309', name: '琥珀' },
        { value: '#15803d', name: '绿色' },
        { value: '#0f766e', name: '青色' },
        { value: '#1d4ed8', name: '蓝色' },
        { value: '#4f46e5', name: '靛蓝' },
        { value: '#7e22ce', name: '紫色' },
        { value: '#9d174d', name: '玫红' },
        { value: '#92400e', name: '棕色' },
        { value: '#0e7490', name: '湖蓝' },
        { value: '#be185d', name: '桃红' },
        { value: '#3f6212', name: '橄榄' },
        { value: '#111827', name: '深黑' }
    ];

    var HIGHLIGHT_COLORS = [
        { value: '#fef08a', name: '黄色高光' },
        { value: '#bbf7d0', name: '绿色高光' },
        { value: '#a5f3fc', name: '青色高光' },
        { value: '#fbcfe8', name: '粉色高光' },
        { value: '#fed7aa', name: '橙色高光' },
        { value: '#e9d5ff', name: '紫色高光' },
        { value: '#bfdbfe', name: '蓝色高光' },
        { value: '#e5e7eb', name: '灰色高光' }
    ];

    /* ==================== 基础工具 ==================== */

    function pad2(n) {
        return (n < 10 ? '0' : '') + n;
    }

    function todayIso() {
        var now = new Date();
        return now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
    }

    function isValidIsoDate(value) {
        var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
        if (!match) return false;
        var y = Number(match[1]);
        var m = Number(match[2]);
        var d = Number(match[3]);
        if (m < 1 || m > 12 || d < 1 || d > 31) return false;
        var date = new Date(y, m - 1, d);
        return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
    }

    function suggestNextId() {
        var posts = Array.isArray(window.BLOG_POSTS) ? window.BLOG_POSTS : [];
        var max = 0;
        posts.forEach(function (post) {
            var n = post && Number(post.id);
            if (isFinite(n) && n > max) max = n;
        });
        return max + 1;
    }

    function normalizeTags(text) {
        return String(text || '').split(/[,，]/).map(function (tag) {
            return tag.trim();
        }).filter(Boolean);
    }

    function cleanLine(text) {
        return String(text == null ? '' : text).replace(/[\r\n]+/g, ' ').trim();
    }

    function selectionRangeInEditor() {
        var sel = window.getSelection();
        if (!sel || !sel.rangeCount) return null;
        var range = sel.getRangeAt(0);
        if (!editor.contains(range.commonAncestorContainer)) return null;
        return range;
    }

    /* 记住编辑区里最后一次选区：键盘 Tab 到工具栏、或者在调色板里点颜色时用 */
    function rememberSelection() {
        var range = selectionRangeInEditor();
        if (range) lastRange = range.cloneRange();
    }

    function hasBlockingFieldFocus() {
        var active = document.activeElement;
        if (!active || active === editor) return false;
        return active === titleInput || active === postDate || active === postTags || active === postExcerpt;
    }

    function ensureEditorSelection() {
        if (selectionRangeInEditor()) return true;
        if (hasBlockingFieldFocus()) return false;
        editor.focus();
        if (!lastRange) return false;
        try {
            var sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(lastRange);
        } catch (error) {
            return false;
        }
        return Boolean(selectionRangeInEditor());
    }

    function resetTransientSelections() {
        lastRange = null;
        savedRange = null;
        ctxMenuRange = null;
        imageRange = null;
    }

    function closestTag(node, tagName, stopAt) {
        var current = node;
        while (current && current !== stopAt) {
            if (current.nodeType === 1 && current.nodeName === tagName) return current;
            current = current.parentNode;
        }
        return null;
    }

    function placeCaretAfter(node) {
        if (!node || !node.parentNode) return;
        var range = document.createRange();
        range.setStartAfter(node);
        range.collapse(true);
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
    }

    function selectElementContents(el) {
        var range = document.createRange();
        range.selectNodeContents(el);
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
    }

    /* 把元素拆掉、只留里面的内容（取消链接 / 取消行内代码 / 清空后的占位 span） */
    function unwrapElement(el) {
        var parent = el.parentNode;
        if (!parent) return;
        var first = el.firstChild;
        var last = el.lastChild;
        while (el.firstChild) parent.insertBefore(el.firstChild, el);
        parent.removeChild(el);
        if (first && last && first.parentNode && last.parentNode) {
            try {
                var range = document.createRange();
                range.setStartBefore(first);
                range.setEndAfter(last);
                var sel = window.getSelection();
                sel.removeAllRanges();
                sel.addRange(range);
            } catch (error) {}
        }
    }

    function unwrapElementKeepSelection(el) {
        var parent = el.parentNode;
        if (!parent) return;
        while (el.firstChild) parent.insertBefore(el.firstChild, el);
        parent.removeChild(el);
    }

    function editorPlainText() {
        return (editor.innerText || editor.textContent || '').replace(/\u200b/g, '');
    }

    function editorHasBody() {
        return Boolean(editorPlainText().trim() || editor.querySelector('img, hr, pre, table'));
    }

    function hasContent() {
        return Boolean(
            (titleInput && titleInput.value.trim()) ||
            (postTags && postTags.value.trim()) ||
            (postExcerpt && postExcerpt.value.trim()) ||
            editorHasBody()
        );
    }

    /* ==================== 文章信息（front matter） ==================== */

    function resetMetaDefaults() {
        if (postDate) postDate.value = todayIso();
        if (postTags) postTags.value = '';
        if (postId) postId.value = String(suggestNextId());
        if (postPinned) postPinned.checked = false;
        if (postExcerpt) postExcerpt.value = '';
        autoGrowExcerpt();
    }

    function fillMetaFromFrontMatter(meta) {
        if (postId) postId.value = meta.id != null ? String(meta.id) : String(suggestNextId());
        if (postDate) postDate.value = isValidIsoDate(meta.date) ? meta.date : todayIso();
        if (postTags) postTags.value = Array.isArray(meta.tags) ? meta.tags.join(', ') : (meta.tags || '');
        if (postPinned) postPinned.checked = Boolean(meta.pinned);
        if (postExcerpt) postExcerpt.value = meta.excerpt || '';
        autoGrowExcerpt();
    }

    function getPostMeta() {
        var idValue = parseInt(postId ? postId.value : '', 10);
        if (!(idValue > 0)) idValue = suggestNextId();
        var dateValue = postDate && isValidIsoDate(postDate.value) ? postDate.value : todayIso();
        return {
            id: idValue,
            title: cleanLine(titleInput ? titleInput.value : '') || '未命名文章',
            date: dateValue,
            excerpt: cleanLine(postExcerpt ? postExcerpt.value : ''),
            tags: normalizeTags(postTags ? postTags.value : ''),
            pinned: Boolean(postPinned && postPinned.checked)
        };
    }

    function buildFrontMatter() {
        var meta = getPostMeta();
        var lines = [
            '---',
            'id: ' + meta.id,
            'title: ' + meta.title,
            'date: ' + meta.date,
            'excerpt: ' + meta.excerpt,
            'tags: ' + meta.tags.join(', '),
            'pinned: ' + (meta.pinned ? 'true' : 'false')
        ];
        if (extraFrontMatter.length) {
            extraFrontMatter.forEach(function (line) {
                if (String(line || '').trim() && String(line).trim() !== '---') lines.push(String(line));
            });
        }
        lines.push('---');
        return lines.join('\n');
    }

    /* ==================== 当前格式状态 ==================== */

    function currentBlockInfo() {
        var range = selectionRangeInEditor();
        if (!range) return { tag: '' };
        var node = range.startContainer;
        if (node.nodeType === 3) node = node.parentNode;
        var tag = 'p';
        while (node && node !== editor) {
            if (node.nodeType === 1) {
                var name = node.nodeName;
                if (name === 'H1') return { tag: 'h1' };
                if (name === 'H2') return { tag: 'h2' };
                if (name === 'H3' || name === 'H4' || name === 'H5' || name === 'H6') return { tag: 'h3' };
                if (name === 'BLOCKQUOTE') tag = 'blockquote';
                else if (name === 'LI') tag = (node.parentNode && node.parentNode.nodeName === 'OL') ? 'ol' : 'ul';
            }
            node = node.parentNode;
        }
        return { tag: tag };
    }

    function closestStyledValue(node, property) {
        var current = node;
        while (current && current !== editor) {
            if (current.nodeType === 1 && current.style && current.style.getPropertyValue(property)) {
                return current.style.getPropertyValue(property);
            }
            current = current.parentNode;
        }
        return '';
    }

    function setPressed(btn, pressed) {
        if (!btn) return;
        btn.classList.toggle('is-active', Boolean(pressed));
        btn.setAttribute('aria-pressed', pressed ? 'true' : 'false');
    }

    function syncStyleControls(range) {
        var container = range ? range.startContainer : null;

        if (fontSizeInput && document.activeElement !== fontSizeInput) {
            fontSizeInput.value = fontSizeValueForRange(range || null);
        }

        if (fontFamilySelect) {
            var family = container ? closestStyledValue(container, 'font-family') : '';
            var familyKey = family ? String(family).split(',')[0].replace(/["']/g, '').trim().toLowerCase() : '';
            var matchedFamily = '';
            Array.prototype.forEach.call(fontFamilySelect.options, function (opt) {
                if (!opt.value) return;
                var key = opt.value.split(',')[0].replace(/["']/g, '').trim().toLowerCase();
                if (key === familyKey) matchedFamily = opt.value;
            });
            fontFamilySelect.value = matchedFamily;
        }

        var color = container ? closestStyledValue(container, 'color') : '';
        if (textColorBar) textColorBar.style.background = color || lastTextColor;
        if (mobileColorBar) mobileColorBar.style.background = color || lastTextColor;
        var bg = container ? closestStyledValue(container, 'background-color') : '';
        if (highlightBar) highlightBar.style.background = bg || lastHighlight;
        if (mobileHighlightBar) mobileHighlightBar.style.background = bg || lastHighlight;
    }

    function refreshToolbar() {
        if (!ribbon) return;
        var range = selectionRangeInEditor();
        var inEditor = Boolean(range);

        ['bold', 'italic', 'underline', 'strikeThrough'].forEach(function (command) {
            var btn = ribbon.querySelector('[data-cmd="' + command + '"]');
            var on = false;
            if (inEditor) {
                try { on = document.queryCommandState(command); } catch (error) {}
            }
            setPressed(btn, on);
            if (mobileBar) setPressed(mobileBar.querySelector('[data-cmd="' + command + '"]'), on);
        });

        var codeOn = false;
        if (range) codeOn = Boolean(closestTag(range.commonAncestorContainer, 'CODE', editor));
        setPressed(ribbon.querySelector('[data-cmd="inlineCode"]'), codeOn);

        var info = inEditor ? currentBlockInfo() : { tag: '' };
        setPressed(ribbon.querySelector('[data-cmd="blockquote"]'), info.tag === 'blockquote');
        setPressed(ribbon.querySelector('[data-cmd="insertUnorderedList"]'), info.tag === 'ul');
        setPressed(ribbon.querySelector('[data-cmd="insertOrderedList"]'), info.tag === 'ol');

        Array.prototype.forEach.call(ribbon.querySelectorAll('.ed-style'), function (tile) {
            setPressed(tile, tile.getAttribute('data-block') === info.tag);
        });
        if (mobileBlockSelect) {
            var mobileTags = { p: 1, h1: 1, h2: 1, h3: 1, blockquote: 1 };
            mobileBlockSelect.value = inEditor && mobileTags[info.tag] ? info.tag : '';
        }

        syncStyleControls(range);
    }

    /* ==================== 格式命令 ==================== */

    function afterContentChange() {
        scheduleDirtySync();
        syncEmpty();
        updateCount();
        updateMdPreview();
        refreshToolbar();
        scheduleSave();
        if (selectedImage) updateImageOverlay();
        queueHistory();
    }

    // 手机上每次按键都做全量 Markdown 转换会卡：修改状态延后一小段再比对
    function scheduleDirtySync() {
        if (dirtyTimer) clearTimeout(dirtyTimer);
        dirtyTimer = setTimeout(function () {
            dirtyTimer = null;
            syncDirtyFromContent();
        }, 120);
    }

    function flushPendingDirty() {
        if (dirtyTimer) {
            clearTimeout(dirtyTimer);
            dirtyTimer = null;
        }
        if (cleanSnapshot != null) syncDirtyFromContent();
    }

    function runCommand(command, value) {
        ensureEditorSelection();
        editor.focus();
        try {
            document.execCommand(command, false, value == null ? null : value);
        } catch (error) {}
        afterContentChange();
    }

    /* ==================== 撤销 / 重做（统一历史栈） ====================
       浏览器原生 undo 只认 execCommand，颜色 / 字号 / 链接 / 图片 / 块样式等直接改 DOM
       的操作不会进栈；这里在每次内容变化后存快照（HTML + 文本选区偏移），由工具栏和
       Ctrl/Cmd+Z / Ctrl+Y / Cmd+Shift+Z 统一走这一套。 */
    function selectionTextOffsets() {
        var range = selectionRangeInEditor();
        if (!range) return null;
        try {
            var pre = document.createRange();
            pre.selectNodeContents(editor);
            pre.setEnd(range.startContainer, range.startOffset);
            var start = pre.toString().length;
            pre.setEnd(range.endContainer, range.endOffset);
            var end = pre.toString().length;
            return { start: start, end: end };
        } catch (error) {
            return null;
        }
    }

    function restoreSelectionFromOffsets(offsets) {
        if (!offsets) return;
        try {
            var walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT, null, false);
            var pos = 0;
            var node;
            var startNode = null;
            var startOffset = 0;
            var endNode = null;
            var endOffset = 0;
            var total = 0;
            var nodes = [];
            while ((node = walker.nextNode())) {
                nodes.push({ node: node, start: total, end: total + node.nodeValue.length });
                total += node.nodeValue.length;
            }
            if (!nodes.length) return;
            function locate(target) {
                for (var i = 0; i < nodes.length; i++) {
                    var info = nodes[i];
                    if (target <= info.end) return { node: info.node, offset: Math.max(0, target - info.start) };
                }
                var last = nodes[nodes.length - 1];
                return { node: last.node, offset: last.node.nodeValue.length };
            }
            var a = locate(offsets.start);
            var b = locate(offsets.end);
            startNode = a.node; startOffset = a.offset;
            endNode = b.node; endOffset = b.offset;
            var range = document.createRange();
            range.setStart(startNode, startOffset);
            range.setEnd(endNode, endOffset);
            editor.focus();
            var sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);
            lastRange = range.cloneRange();
        } catch (error) {}
    }

    function recordHistoryNow() {
        if (historyRestoring) return;
        var html = editor.innerHTML;
        var sel = selectionTextOffsets();
        if (historyStack[historyIndex] && historyStack[historyIndex].html === html) {
            if (sel) historyStack[historyIndex].sel = sel;
            return;
        }
        historyStack = historyStack.slice(0, historyIndex + 1);
        historyStack.push({ html: html, sel: sel });
        if (historyStack.length > 100) historyStack.shift();
        historyIndex = historyStack.length - 1;
    }

    function queueHistory() {
        if (historyRestoring) return;
        if (historyTimer) clearTimeout(historyTimer);
        historyTimer = setTimeout(function () {
            historyTimer = null;
            recordHistoryNow();
        }, 0);
    }

    function resetHistory() {
        if (historyTimer) {
            clearTimeout(historyTimer);
            historyTimer = null;
        }
        historyStack = [];
        historyIndex = -1;
        recordHistoryNow();
    }

    function flushHistory() {
        if (historyTimer) {
            clearTimeout(historyTimer);
            historyTimer = null;
            recordHistoryNow();
        }
    }

    function applyHistoryEntry(entry) {
        if (!entry) return;
        historyRestoring = true;
        editor.innerHTML = entry.html;
        restoreSelectionFromOffsets(entry.sel);
        afterContentChange();
        historyRestoring = false;
    }

    function historyUndo() {
        flushHistory();
        if (historyIndex <= 0) return false;
        historyIndex -= 1;
        applyHistoryEntry(historyStack[historyIndex]);
        return true;
    }

    function historyRedo() {
        flushHistory();
        if (historyIndex < 0 || historyIndex >= historyStack.length - 1) return false;
        historyIndex += 1;
        applyHistoryEntry(historyStack[historyIndex]);
        return true;
    }

    /* formatBlock 的坑：同一块里带 <br> 换行、又只选中其中一行时，Chrome 不会替换外层块，
       而是把选区包成块中块（<h2><p>…</p>…</h2>），样式看上去毫无变化。先把选区扩到整块
       再交给 execCommand，才能整块换成目标标签。 */
    function nearestBlockForFormat(node) {
        var current = node;
        if (current && current.nodeType === 3) current = current.parentNode;
        while (current && current !== editor) {
            if (current.nodeType === 1 && /^(P|DIV|H[1-6]|LI|BLOCKQUOTE|PRE)$/.test(current.nodeName)) return current;
            current = current.parentNode;
        }
        return null;
    }

    function expandRangeToBreakBlock() {
        var range = selectionRangeInEditor();
        if (!range) return;
        var startBlock = nearestBlockForFormat(range.startContainer);
        if (!startBlock || startBlock !== nearestBlockForFormat(range.endContainer)) return;
        if (!startBlock.querySelector('br')) return;
        var whole = document.createRange();
        whole.selectNodeContents(startBlock);
        var sel = window.getSelection();
        if (!sel) return;
        sel.removeAllRanges();
        sel.addRange(whole);
        lastRange = whole.cloneRange();
    }

    function runFormatBlock(tag) {
        ensureEditorSelection();
        repairNestedBlocks(editor);
        expandRangeToBreakBlock();
        editor.focus();
        try {
            document.execCommand('formatBlock', false, '<' + String(tag).toUpperCase() + '>');
        } catch (error) {}
        afterContentChange();
    }

    /* 引用块里包着 <p> / 标题 / <div> 时 formatBlock 改不动外层（常见于粘贴 HTML / 回车），
       手动把外层 blockquote 拆掉并保留里面的段落内容 */
    function unwrapBlockquoteToParagraphs(quote) {
        if (!quote || !quote.parentNode) return false;
        var parent = quote.parentNode;
        var frag = document.createDocumentFragment();
        var inlineBuffer = null;
        function flushInline() {
            if (!inlineBuffer) return;
            if (hasMeaningfulNodes(Array.prototype.slice.call(inlineBuffer.childNodes))) frag.appendChild(inlineBuffer);
            inlineBuffer = null;
        }
        Array.prototype.slice.call(quote.childNodes).forEach(function (child) {
            if (child.nodeType === 1) {
                var name = child.nodeName;
                if (name === 'P' || name === 'DIV' || /^H[1-6]$/.test(name)) {
                    flushInline();
                    var p = document.createElement('p');
                    while (child.firstChild) p.appendChild(child.firstChild);
                    if (hasMeaningfulNodes(Array.prototype.slice.call(p.childNodes))) frag.appendChild(p);
                    return;
                }
                if (/^(UL|OL|PRE|BLOCKQUOTE|HR|TABLE|FIGURE)$/.test(name)) {
                    flushInline();
                    frag.appendChild(child);
                    return;
                }
            }
            if (!inlineBuffer) inlineBuffer = document.createElement('p');
            inlineBuffer.appendChild(child);
        });
        flushInline();
        if (!frag.childNodes.length) return false;
        parent.insertBefore(frag, quote);
        parent.removeChild(quote);
        return true;
    }

    function applyBlock(tag) {
        ensureEditorSelection();
        repairNestedBlocks(editor);
        var info = currentBlockInfo();
        var target = tag;
        // 再点一次当前样式（标题 / 引用）就回到正文
        if (tag !== 'p' && info.tag === tag) target = 'p';
        var range = selectionRangeInEditor();
        if (target === 'p' && info.tag === 'blockquote' && range) {
            var quote = closestTag(range.commonAncestorContainer, 'BLOCKQUOTE', editor);
            if (quote && unwrapBlockquoteToParagraphs(quote)) {
                editor.focus();
                afterContentChange();
                return;
            }
        }
        if (target === 'p' && (info.tag === 'h1' || info.tag === 'h2' || info.tag === 'h3')) {
            var block = range ? nearestBlockForFormat(range.startContainer) : null;
            if (block && /^H[1-6]$/.test(block.nodeName)) stripHeadingInlineStyles(block);
        }
        runFormatBlock(target);
    }

    function toggleInlineCode() {
        ensureEditorSelection();
        var range = selectionRangeInEditor();
        if (!range) return;

        var startBlock = nearestBlockForFormat(range.startContainer);
        var endBlock = nearestBlockForFormat(range.endContainer);
        if (startBlock && endBlock && startBlock !== endBlock) {
            showToast('行内代码只能用在同一个段落里', '请缩小选区到一段文字内再试', true);
            return;
        }

        var existing = closestTag(range.commonAncestorContainer, 'CODE', editor);
        if (existing) {
            unwrapElement(existing);
            afterContentChange();
            return;
        }

        var code = document.createElement('code');
        if (range.collapsed) {
            code.textContent = '代码';
            range.insertNode(code);
            editor.focus();
            selectElementContents(code);
        } else {
            try {
                range.surroundContents(code);
            } catch (error) {
                code.appendChild(range.extractContents());
                range.insertNode(code);
            }
            editor.focus();
            selectElementContents(code);
        }
        afterContentChange();
    }

    function unlinkSelection() {
        ensureEditorSelection();
        var range = selectionRangeInEditor();
        if (!range) return;
        var anchors = [];
        var commonAnchor = closestTag(range.commonAncestorContainer, 'A', editor);
        if (commonAnchor) anchors.push(commonAnchor);
        Array.prototype.forEach.call(editor.querySelectorAll('a'), function (anchor) {
            if (anchors.indexOf(anchor) >= 0) return;
            try {
                if (range.intersectsNode(anchor)) anchors.push(anchor);
            } catch (error) {}
        });
        if (!anchors.length) return;
        anchors.forEach(function (anchor) { unwrapElementKeepSelection(anchor); });
        editor.focus();
        afterContentChange();
    }

    /* ==================== 颜色 / 高光 / 字号 / 字体 ==================== */

    /* 把选区相交的文本节点按选区边界切开，返回「完全在选区里」的文本节点片段 */
    function selectedTextSegments(range) {
        var nodes = [];
        var walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT, null, false);
        var node;
        while ((node = walker.nextNode())) {
            if (!node.nodeValue) continue;
            if (!range.intersectsNode(node)) continue;
            nodes.push(node);
        }
        var segments = [];
        nodes.forEach(function (textNode) {
            var length = textNode.nodeValue.length;
            var start = textNode === range.startContainer ? range.startOffset : 0;
            var end = textNode === range.endContainer ? range.endOffset : length;
            if (start < 0) start = 0;
            if (end > length) end = length;
            if (start >= end) return;
            var middle = textNode;
            if (start > 0) middle = middle.splitText(start);
            if (end - start < middle.nodeValue.length) middle.splitText(end - start);
            segments.push(middle);
        });
        return segments;
    }

    function selectTextSegments(segments) {
        if (!segments.length) return;
        var first = segments[0];
        var last = segments[segments.length - 1];
        var range = document.createRange();
        range.setStart(first, 0);
        range.setEnd(last, last.nodeValue.length);
        editor.focus();
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
    }

    /* 选区里每个文本节点的最近行内字号都已经是 px 时，不再重复包一层 span */
    function rangeFontSizeMatches(range, px) {
        if (!range) return false;
        if (range.collapsed) {
            var inline = parseFloat(closestStyledValue(range.startContainer, 'font-size'));
            return isFinite(inline) && Math.abs(inline - px) < 0.5;
        }
        var walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT, null, false);
        var node;
        var checked = false;
        while ((node = walker.nextNode())) {
            if (!node.nodeValue || !range.intersectsNode(node)) continue;
            checked = true;
            var value = parseFloat(closestStyledValue(node, 'font-size'));
            if (!isFinite(value) || Math.abs(value - px) >= 0.5) return false;
        }
        return checked;
    }

    /* 当前选区实际显示的字号：优先最近的 span 行内字号，没有就取计算样式（比如默认正文 16.8px） */
    function currentEffectiveFontSize(range) {
        if (!range) return 16;
        var inline = parseFloat(closestStyledValue(range.startContainer, 'font-size'));
        if (isFinite(inline) && inline > 0) return inline;
        var node = range.startContainer;
        var el = node && node.nodeType === 3 ? node.parentNode : node;
        if (el && el.nodeType === 1 && window.getComputedStyle) {
            var computed = parseFloat(window.getComputedStyle(el).fontSize);
            if (isFinite(computed) && computed > 0) return computed;
        }
        return 16;
    }

    function applyFontSizePx(px) {
        px = Math.round(Number(px));
        if (!isFinite(px)) return;
        px = Math.max(FONT_SIZE_MIN, Math.min(FONT_SIZE_MAX, px));
        if (fontSizeInput) fontSizeInput.value = String(px);

        ensureEditorSelection();
        var range = selectionRangeInEditor();
        if (!range) return;
        if (rangeFontSizeMatches(range, px)) return;

        // 先去掉选区里旧的行内字号再包新值：24 → 22 → 28 每次都只有一层 span，导出也干净
        clearInlineProperty('font-size');
        ensureEditorSelection();
        if (!selectionRangeInEditor()) return;
        applyInlineStyle('font-size', px + 'px');
    }

    /* 当前选区该在字号框里显示什么：有行内字号显示数字，没有就留空（占位「默认」） */
    function fontSizeValueForRange(range) {
        if (!range) return '';
        var style = closestStyledValue(range.startContainer, 'font-size');
        var px = parseFloat(style);
        return (isFinite(px) && px > 0) ? String(Math.round(px)) : '';
    }

    function commitFontSizeInput() {
        if (!fontSizeInput) return;
        var raw = fontSizeInput.value.trim();
        if (!raw) {
            // 留空 = 去掉行内字号，恢复文章默认字号
            clearInlineProperty('font-size');
            refreshToolbar();
            fontSizeInput.value = '';
            return;
        }
        var value = parseInt(raw, 10);
        if (!isFinite(value)) {
            refreshToolbar();
            fontSizeInput.value = fontSizeValueForRange(selectionRangeInEditor() || lastRange);
            return;
        }
        applyFontSizePx(value);
        refreshToolbar();
    }

    function stepFontSize(direction) {
        // 输入框里改了数字还没回车就直接点 A 按钮：先把输入框的数字用上，再继续增减
        if (document.activeElement === fontSizeInput && fontSizeInput) {
            commitFontSizeInput();
        }
        ensureEditorSelection();
        var range = selectionRangeInEditor();
        if (!range) return;
        var current = currentEffectiveFontSize(range);
        var target = null;
        var i;
        if (direction > 0) {
            for (i = 0; i < FONT_SIZE_STEPS.length; i += 1) {
                if (FONT_SIZE_STEPS[i] > current + 0.5) { target = FONT_SIZE_STEPS[i]; break; }
            }
            if (target == null) target = Math.min(FONT_SIZE_MAX, Math.max(Math.round(current) + 1, Math.round(current * 1.1)));
            if (target <= Math.round(current)) target = Math.min(FONT_SIZE_MAX, Math.round(current) + 1);
        } else {
            for (i = FONT_SIZE_STEPS.length - 1; i >= 0; i -= 1) {
                if (FONT_SIZE_STEPS[i] < current - 0.5) { target = FONT_SIZE_STEPS[i]; break; }
            }
            if (target == null) target = Math.max(FONT_SIZE_MIN, Math.round(current) - 1);
            if (target >= Math.round(current)) target = Math.max(FONT_SIZE_MIN, Math.round(current) - 1);
        }
        if (direction > 0 && Math.round(current) >= FONT_SIZE_MAX) return;
        if (direction < 0 && Math.round(current) <= FONT_SIZE_MIN) return;
        applyFontSizePx(target);
    }

    function applyInlineStyle(property, value) {
        ensureEditorSelection();
        var range = selectionRangeInEditor();
        if (!range) return;

        // 非折叠选区先清掉同属性旧样式，连续改色 / 换字体不会无限嵌套 span
        if (!range.collapsed) {
            clearInlineProperty(property);
            ensureEditorSelection();
            range = selectionRangeInEditor();
            if (!range) return;
        }

        // 折叠选区：插一个零宽占位 span，接着输入的字就带这个样式
        if (range.collapsed) {
            var existingPlaceholder = closestStyledSpanWith(range.startContainer, property);
            if (existingPlaceholder && existingPlaceholder.textContent === '\u200b') {
                existingPlaceholder.style.setProperty(property, value);
                afterContentChange();
                return;
            }
            var placeholder = document.createElement('span');
            placeholder.style.setProperty(property, value);
            placeholder.appendChild(document.createTextNode('\u200b'));
            range.insertNode(placeholder);
            editor.focus();
            var caret = document.createRange();
            caret.setStart(placeholder.firstChild, 1);
            caret.collapse(true);
            var sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(caret);
            afterContentChange();
            return;
        }

        var segments = selectedTextSegments(range);
        if (!segments.length) return;
        segments.forEach(function (textNode) {
            var span = document.createElement('span');
            span.style.setProperty(property, value);
            textNode.parentNode.insertBefore(span, textNode);
            span.appendChild(textNode);
        });
        selectTextSegments(segments);
        afterContentChange();
    }

    function closestStyledSpanWith(node, property) {
        var current = node.nodeType === 3 ? node.parentNode : node;
        while (current && current !== editor) {
            if (current.nodeType === 1 && current.nodeName === 'SPAN' &&
                current.style && current.style.getPropertyValue(property)) {
                return current;
            }
            current = current.parentNode;
        }
        return null;
    }

    /* 把 span 沿着「包住 textNode 的那条分支」拆成前 / 后两份克隆 + 中间去掉该属性的部分，
       用来做局部「默认颜色 / 无高光 / 默认字号」，不影响选区外的文字 */
    function splitSpanAroundBranch(span, textNode, property) {
        var parent = span.parentNode;
        if (!parent) return;
        var branch = textNode;
        while (branch && branch.parentNode !== span) branch = branch.parentNode;
        if (!branch || branch.parentNode !== span) return;

        var before = span.cloneNode(false);
        var after = span.cloneNode(false);
        var children = Array.prototype.slice.call(span.childNodes);
        var index = children.indexOf(branch);
        children.forEach(function (child, i) {
            if (i < index) before.appendChild(child);
            else if (i > index) after.appendChild(child);
        });

        span.style.removeProperty(property);
        var keep = null;
        if (span.style.length) {
            keep = span.cloneNode(false);
            keep.appendChild(branch);
        }

        var replacement = [];
        if (before.firstChild) replacement.push(before);
        replacement.push(keep || branch);
        if (after.firstChild) replacement.push(after);
        replacement.forEach(function (node) { parent.insertBefore(node, span); });
        parent.removeChild(span);
    }

    function clearInlineProperty(property) {
        ensureEditorSelection();
        var range = selectionRangeInEditor();
        if (!range) return;

        if (range.collapsed) {
            var span = closestStyledSpanWith(range.startContainer, property);
            if (span) {
                span.style.removeProperty(property);
                if (span.style.length === 0) unwrapElementKeepSelection(span);
            }
            afterContentChange();
            return;
        }

        var segments = selectedTextSegments(range);
        if (!segments.length) return;
        segments.forEach(function (textNode) {
            var guard = 0;
            var found;
            while ((found = closestStyledSpanWith(textNode, property)) && guard < 40) {
                splitSpanAroundBranch(found, textNode, property);
                guard += 1;
            }
        });
        selectTextSegments(segments);
        afterContentChange();
    }

    /* ==================== 调色板 ==================== */

    function buildSwatches(grid, colors, kind) {
        if (!grid) return;
        colors.forEach(function (item) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'ed-swatch';
            btn.style.background = item.value;
            btn.title = item.name;
            btn.setAttribute('aria-label', item.name);
            btn.setAttribute('data-color', item.value);
            btn.addEventListener('mousedown', function (event) { event.preventDefault(); });
            btn.addEventListener('click', function () {
                if (kind === 'textColor') {
                    lastTextColor = item.value;
                    applyInlineStyle('color', item.value);
                } else {
                    lastHighlight = item.value;
                    applyInlineStyle('background-color', item.value);
                }
                closePopover();
            });
            grid.appendChild(btn);
        });
    }

    function closePopover() {
        if (!activePopover) return;
        var anchor = activePopover.anchor;
        var restore = activePopover.el.contains(document.activeElement);
        activePopover.el.hidden = true;
        if (anchor) anchor.setAttribute('aria-expanded', 'false');
        activePopover = null;
        if (restore && anchor && typeof anchor.focus === 'function') {
            try { anchor.focus({ preventScroll: true }); } catch (error) {}
        }
    }

    function openPopover(kind, anchor) {
        var el = kind === 'textColor' ? textColorPopover : highlightPopover;
        if (!el || !anchor) return;
        if (activePopover && activePopover.kind === kind && activePopover.anchor === anchor) {
            closePopover();
            return;
        }
        closePopover();
        el.hidden = false;
        anchor.setAttribute('aria-expanded', 'true');
        activePopover = { kind: kind, el: el, anchor: anchor };
        var rect = anchor.getBoundingClientRect();
        var view = visibleViewport();
        var width = el.offsetWidth || 232;
        var height = el.offsetHeight || 130;
        var left = Math.min(Math.max(view.left + 8, rect.left), Math.max(view.left + 8, view.left + view.width - width - 8));
        var top = rect.bottom + 6;
        if (top + height > view.top + view.height - 8) top = Math.max(view.top + 8, rect.top - height - 6);
        el.style.left = left + 'px';
        el.style.top = top + 'px';
        try {
            var firstSwatch = el.querySelector('.ed-swatch');
            if (firstSwatch) firstSwatch.focus({ preventScroll: true });
        } catch (error) {}
    }

    [textColorPopover, highlightPopover].forEach(function (popover) {
        if (!popover) return;
        popover.addEventListener('mousedown', function (event) {
            if (event.target.closest && event.target.closest('button')) event.preventDefault();
        });
    });

    document.addEventListener('mousedown', function (event) {
        if (!activePopover) return;
        if (activePopover.el.contains(event.target)) return;
        if (event.target.closest && event.target.closest('[data-popover]')) return;
        closePopover();
    }, true);

    window.addEventListener('resize', closePopover);
    if (ribbon) ribbon.addEventListener('scroll', closePopover, { passive: true });

    /* ==================== 链接 ==================== */

    function normalizeUrl(raw) {
        var value = String(raw || '').trim();
        if (!value) return { error: '请输入链接地址' };
        if (/\s/.test(value)) return { error: '链接地址里不能有空格' };
        if (/^(javascript|data|vbscript):/i.test(value)) return { error: '不支持这种协议的链接' };

        if (/^www\./i.test(value)) {
            value = 'https://' + value;
        } else if (!/^[a-z][a-z0-9+.-]*:/i.test(value) &&
            !/^(\/|\.{1,2}\/|#|\?)/.test(value) &&
            /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(:\d+)?([/?#].*)?$/i.test(value)) {
            // 只写了 example.com/xxx 这种域名：补 https://
            value = 'https://' + value;
        }
        return { url: value };
    }

    function hostLabel(href) {
        try {
            var url = new URL(href, window.location.href);
            if (url.protocol === 'http:' || url.protocol === 'https:') {
                return url.hostname.replace(/^www\./, '') || href;
            }
            if (url.protocol === 'mailto:') return '邮件应用';
            return href.length > 30 ? href.slice(0, 29) + '…' : href;
        } catch (error) {
            return '链接';
        }
    }

    /* 写站内约定的 data-confirm-leave / title / desc 和 target 等属性，复制出去的 HTML 也带得上。
       confirm 是弹窗里「跳转确认框文案」三项：留空就按默认（站点名用域名，标题 / 说明由
       leave-confirm.js 自动拼）。自定义过文案的链接导出为内联 HTML <a>（见 html-to-markdown.js）。 */
    function applyLinkAttrs(anchor, href, confirm) {
        anchor.setAttribute('href', href);
        anchor.removeAttribute('target');
        anchor.removeAttribute('rel');
        anchor.removeAttribute('data-confirm-leave');
        anchor.removeAttribute('data-confirm-title');
        anchor.removeAttribute('data-confirm-desc');
        var isHttp = /^https?:\/\//i.test(href);
        if (isHttp) {
            anchor.setAttribute('target', '_blank');
            anchor.setAttribute('rel', 'noopener noreferrer');
        }
        var leave = confirm && confirm.leave ? confirm.leave : '';
        if (leave) anchor.setAttribute('data-confirm-leave', leave);
        /* http(s) 外链保留默认站点名（域名）写进属性；站内 / mailto 链接留空就不写，
           点它时点击拦截里会用 hostLabel 兜底，导出也还是干净的 [文字](链接) */
        else if (isHttp) anchor.setAttribute('data-confirm-leave', hostLabel(href));
        if (confirm && confirm.title) anchor.setAttribute('data-confirm-title', confirm.title);
        if (confirm && confirm.desc) anchor.setAttribute('data-confirm-desc', confirm.desc);
    }

    function readLinkConfirmFields() {
        return {
            leave: linkConfirmLeave ? cleanLine(linkConfirmLeave.value).trim() : '',
            title: linkConfirmTitle ? cleanLine(linkConfirmTitle.value).trim() : '',
            desc: linkConfirmDesc ? cleanLine(linkConfirmDesc.value).trim() : ''
        };
    }

    function resetLinkConfirmFields() {
        if (linkConfirmLeave) linkConfirmLeave.value = '';
        if (linkConfirmTitle) linkConfirmTitle.value = '';
        if (linkConfirmDesc) linkConfirmDesc.value = '';
        if (linkConfirmBox) linkConfirmBox.open = false;
    }

    function resetLinkState() {
        savedRange = null;
        editingLink = null;
        if (linkError) linkError.textContent = '';
        resetLinkConfirmFields();
    }

    /* 弹窗关闭：先播 0.2s 收起动画（窄屏是底部下滑）再真正 close，
       和 404.html「获取联系」浮窗的节奏一致；开/关期间禁用重复操作 */
    function closeModalDialog(dialog, onClosed) {
        if (!dialog || !dialog.open) {
            if (onClosed) onClosed();
            return;
        }
        if (dialog.classList.contains('is-closing')) return;
        dialog.classList.add('is-closing');
        var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        setTimeout(function () {
            dialog.classList.remove('is-closing');
            if (dialog.open) {
                if (typeof dialog.close === 'function') dialog.close();
                else dialog.removeAttribute('open');
            }
            if (onClosed) onClosed();
        }, reduce ? 0 : 220);
    }

    /* ==================== 站内确认弹窗（替代浏览器的 confirm / alert） ==================== */

    function settleConfirm(value) {
        var resolver = confirmResolver;
        confirmResolver = null;
        if (!confirmDialog) {
            if (resolver) resolver(value);
            return;
        }
        closeModalDialog(confirmDialog, function () {
            if (resolver) resolver(value);
        });
    }

    /* 返回 Promise<boolean>：确认 true / 取消 false。
       options: { title, desc, okText, cancelText, danger }，danger 时确认按钮标红、默认焦点落在取消 */
    function showConfirm(options) {
        options = options || {};
        if (!confirmDialog) return Promise.resolve(false);
        if (confirmDialog.open) settleConfirm(false);
        return new Promise(function (resolve) {
            confirmResolver = resolve;
            var danger = Boolean(options.danger);
            confirmDialog.classList.toggle('is-danger', danger);
            if (confirmTitleEl) confirmTitleEl.textContent = options.title || '请确认';
            if (confirmDescEl) confirmDescEl.textContent = options.desc || '';
            if (btnConfirmOk) {
                btnConfirmOk.textContent = options.okText || '确定';
                btnConfirmOk.classList.toggle('ed-btn-danger', danger);
                btnConfirmOk.classList.toggle('ed-btn-primary', !danger);
            }
            if (btnConfirmCancel) btnConfirmCancel.textContent = options.cancelText || '取消';
            if (typeof confirmDialog.showModal === 'function') confirmDialog.showModal();
            else confirmDialog.setAttribute('open', '');
            /* 危险操作默认把焦点放「取消」，回车不会顺手删掉东西 */
            try {
                var focusEl = danger ? btnConfirmCancel : btnConfirmOk;
                if (focusEl) focusEl.focus({ preventScroll: true });
            } catch (error) {}
        });
    }

    /* ==================== 文章目录（读取本地 posts/，仅本地预览服务提供接口） ==================== */

    function postsApiAvailable() {
        return SAVE_MODE === 'posts' && /^https?:$/.test(window.location.protocol);
    }

    function setPostsMessage(text) {
        if (!postsList) return;
        postsList.replaceChildren();
        var li = document.createElement('li');
        li.className = 'ed-postlist-empty';
        li.textContent = text;
        postsList.appendChild(li);
        if (postsCount) postsCount.textContent = '';
    }

    function formatPostMeta(post) {
        var parts = [];
        parts.push(post.id != null ? '#' + String(post.id).padStart(2, '0') : '#--');
        if (post.date) parts.push(post.date);
        if (post.pinned) parts.push('置顶');
        if (post.tags) parts.push(post.tags);
        return parts.join(' · ');
    }

    function renderPosts(posts) {
        if (!postsList) return;
        postsList.replaceChildren();
        if (postsCount) postsCount.textContent = posts.length ? '共 ' + posts.length + ' 篇' : '';
        if (!posts.length) {
            var empty = document.createElement('li');
            empty.className = 'ed-postlist-empty';
            empty.textContent = 'posts/ 目录里还没有 .md 文章';
            postsList.appendChild(empty);
            return;
        }
        posts.forEach(function (post) {
            var isCurrent = Boolean(currentPostFile) && post.file === currentPostFile;
            var li = document.createElement('li');
            li.className = 'ed-postrow' + (isCurrent ? ' is-current' : '');
            li.setAttribute('data-file', post.file);

            var openBtn = document.createElement('button');
            openBtn.type = 'button';
            openBtn.className = 'ed-postrow-open';
            openBtn.setAttribute('title', '打开 posts/' + post.file);
            var top = document.createElement('span');
            top.className = 'ed-postrow-top';
            var title = document.createElement('span');
            title.className = 'ed-postrow-title';
            title.textContent = post.title || post.file;
            top.appendChild(title);
            if (isCurrent) {
                var badge = document.createElement('span');
                badge.className = 'ed-postrow-badge';
                badge.textContent = dirty ? '当前 · 已修改' : '当前';
                top.appendChild(badge);
            }
            var meta = document.createElement('span');
            meta.className = 'ed-postrow-meta';
            meta.textContent = formatPostMeta(post);
            openBtn.appendChild(top);
            openBtn.appendChild(meta);
            openBtn.addEventListener('click', function () { openPostFromList(post); });

            var delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'ed-postrow-del';
            delBtn.setAttribute('aria-label', '删除 ' + (post.title || post.file));
            delBtn.setAttribute('title', '删除（移至回收站）');
            delBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16"/><path d="M9.5 7V4.8h5V7"/><path d="M6.5 7l.9 12.2h9.2L17.5 7"/><path d="M10.2 10.8v5.2M13.8 10.8v5.2"/></svg>';
            delBtn.addEventListener('click', function (event) {
                event.preventDefault();
                event.stopPropagation();
                deletePostFromList(post);
            });

            li.appendChild(openBtn);
            li.appendChild(delBtn);
            postsList.appendChild(li);
        });
    }

    function loadPostsList() {
        if (!postsList) return Promise.resolve();
        var ready = editorServerReady || Promise.resolve();
        return ready.then(function () {
            if (!postsApiAvailable()) {
                if (postsHint) postsHint.hidden = true;
                setPostsMessage('当前无法使用本地目录与直存接口：请用电脑上的 node tools/serve.js 并以 localhost / 127.0.0.1 打开编辑器（手机通过局域网 IP 访问、或线上静态页都只能浏览器下载导出）。');
                if (btnPostsRefresh) btnPostsRefresh.disabled = true;
                return;
            }
            if (postsHint) postsHint.hidden = false;
            /* 目录里已经有行时静默刷新：不换成「正在读取…」也不禁用刷新键，免得每次刷新列表闪一下 */
            var hasRows = Boolean(postsList.querySelector('.ed-postrow'));
            var keepScroll = postsList.scrollTop;
            if (!hasRows) {
                if (btnPostsRefresh) btnPostsRefresh.disabled = true;
                setPostsMessage('正在读取 posts/ 目录…');
            }
            return fetch('/__editor/posts', { cache: 'no-store' }).then(function (response) {
                return response.json().catch(function () { return {}; }).then(function (data) {
                    return { ok: response.ok, data: data || {} };
                });
            }).then(function (result) {
                if (!result.ok || !result.data.ok) throw new Error(result.data.error || '读取目录失败');
                renderPosts(result.data.posts || []);
                if (hasRows) postsList.scrollTop = keepScroll;
            }).catch(function (error) {
                setPostsMessage('读取 posts/ 目录失败：' + (error && error.message ? error.message : '未知错误'));
            }).then(function () {
                if (btnPostsRefresh) btnPostsRefresh.disabled = false;
            });
        });
    }

    /* ---------- 目录栏：桌面左侧栏 / 窄屏底部上滑面板 ----------
       两套状态互不影响：桌面左栏默认展开，手动收起 / 展开记 localStorage；
       窄屏底部面板每次进入、每次从桌面宽度缩回来都默认收起，只活在本次会话里（不写存储），
       这样在手机上点一篇文章自动收起面板，不会把桌面端的左栏也带成收起 */

    var postsBarCloseTimer = null;
    var POSTS_SHEET_MQ = '(max-width: 760px)';

    /* 窄屏（≤760px）目录是贴底的面板：遮罩、进出场动画、锁背后滚动都只在这一档生效 */
    function isPostsSheetViewport() {
        return Boolean(window.matchMedia && window.matchMedia(POSTS_SHEET_MQ).matches);
    }

    /* 当前布局下目录是否展开 */
    function isPostsbarOpen() {
        return isPostsSheetViewport() ? postsSheetOpen : desktopPostsbarOpen;
    }

    function postsBarStoredPref() {
        try { return localStorage.getItem(POSTS_BAR_KEY); } catch (error) { return null; }
    }

    /* 窄屏面板打开时给 html 挂 is-posts-sheet-open（锁背后页面滚动，样式见 editor.css），
       同时把面板标成模态对话框；桌面端保持普通侧栏语义 */
    function syncPostsSheetState() {
        var open = Boolean(appEl) && !appEl.classList.contains('is-postsbar-collapsed');
        var sheet = open && isPostsSheetViewport();
        document.documentElement.classList.toggle('is-posts-sheet-open', sheet);
        if (postsBar) {
            if (sheet) {
                postsBar.setAttribute('role', 'dialog');
                postsBar.setAttribute('aria-modal', 'true');
            } else {
                postsBar.removeAttribute('role');
                postsBar.removeAttribute('aria-modal');
            }
        }
    }

    function applyPostsbarCollapsed(collapsed) {
        if (appEl) appEl.classList.toggle('is-postsbar-collapsed', collapsed);
        if (btnPosts) btnPosts.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        syncPostsSheetState();
    }

    /* 按当前布局把目录 DOM 同步成对应状态（初始化、跨过断点切换布局时用） */
    function applyPostsbarForViewport() {
        if (postsBarCloseTimer) {
            clearTimeout(postsBarCloseTimer);
            postsBarCloseTimer = null;
        }
        if (appEl) appEl.classList.remove('is-postsbar-closing');
        var open = isPostsbarOpen();
        postsBarOpenState = open;
        applyPostsbarCollapsed(!open);
        if (open) loadPostsList();
    }

    /* 窄屏面板退场动画播完：清掉 closing、真正隐藏并解锁滚动；焦点原本在面板里就还给顶栏「目录」键 */
    function finishPostsSheetClose() {
        if (postsBarCloseTimer) {
            clearTimeout(postsBarCloseTimer);
            postsBarCloseTimer = null;
        }
        var restoreFocus = Boolean(postsBar) && (postsBar.contains(document.activeElement) || document.activeElement === document.body);
        if (appEl) appEl.classList.remove('is-postsbar-closing');
        postsSheetOpen = false;
        postsBarOpenState = false;
        applyPostsbarCollapsed(true);
        if (restoreFocus && btnPosts) {
            try { btnPosts.focus({ preventScroll: true }); } catch (error) {}
        }
    }

    function setPostsbarOpen(open, persist) {
        var next = Boolean(open);
        if (postsBarCloseTimer) {
            clearTimeout(postsBarCloseTimer);
            postsBarCloseTimer = null;
        }
        if (appEl) appEl.classList.remove('is-postsbar-closing');

        if (isPostsSheetViewport()) {
            /* 窄屏底部面板：只改本次会话状态，persist 参数忽略（不写 localStorage） */
            postsSheetOpen = next;
            postsBarOpenState = next;
            /* 收起：先播 0.22s 下滑退场动画（和 404「获取联系」浮窗同一节奏），再真正隐藏 */
            if (!next && appEl && !appEl.classList.contains('is-postsbar-collapsed')) {
                if (btnPosts) btnPosts.setAttribute('aria-expanded', 'false');
                appEl.classList.add('is-postsbar-closing');
                var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                postsBarCloseTimer = setTimeout(finishPostsSheetClose, reduce ? 0 : 220);
                return;
            }
            applyPostsbarCollapsed(!next);
            if (next) loadPostsList();
            return;
        }

        /* 桌面端左栏：默认展开，手动收起 / 展开记进 localStorage */
        desktopPostsbarOpen = next;
        postsBarOpenState = next;
        if (persist) {
            try { localStorage.setItem(POSTS_BAR_KEY, next ? 'open' : 'closed'); } catch (error) {}
        }
        applyPostsbarCollapsed(!next);
        if (next) loadPostsList();
    }

    function togglePostsbar() {
        var next = !isPostsbarOpen();
        if (next) dismissKeyboard();
        setPostsbarOpen(next, true);
        /* 窄屏面板刚展开：焦点移进面板（和 404 联系浮窗一样），Tab / Esc 直接作用在面板上 */
        if (next && isPostsSheetViewport() && postsBar) {
            try { postsBar.focus({ preventScroll: true }); } catch (error) { postsBar.focus(); }
        }
    }

    /* 窄屏面板里点开一篇文章：面板收起（只是本次会话收起，不碰桌面端记忆） */
    function closePostsSheetAfterOpen() {
        if (isPostsSheetViewport() && postsSheetOpen) setPostsbarOpen(false, true);
    }

    /* 窗口跨过 760px 断点时切换布局：桌面端按桌面状态（默认展开），窄屏面板从收起开始 */
    function handlePostsViewportChange() {
        var sheet = isPostsSheetViewport();
        if (sheet === postsViewportIsSheet) {
            syncPostsSheetState();
            return;
        }
        postsViewportIsSheet = sheet;
        if (sheet) postsSheetOpen = false;
        applyPostsbarForViewport();
    }

    /* 目录顶端贴着工具栏下缘：工具栏高度会随宽度变化（窄屏分组换行），这里实时量 */
    function updatePostsbarTop() {
        if (!ribbon || !appEl) return;
        var top = Math.round(ribbon.getBoundingClientRect().bottom);
        appEl.style.setProperty('--ed-postsbar-top', top + 'px');
    }

    /* 滚轮：指针在列表上时不接管，交给浏览器原生滚动（滚轮 / 触控板都顺），
       `.ed-postlist` 的 overscroll-behavior: contain 保证滚到头也不带动正文。
       只有指针落在标题 / 说明这片不会滚的区域时，才把滚轮转给列表 */
    if (postsBar) {
        postsBar.addEventListener('wheel', function (event) {
            if (!event.deltaY || !postsList) return;
            if (event.target === postsList || postsList.contains(event.target)) return;
            event.preventDefault();
            var dy = event.deltaY;
            if (event.deltaMode === 1) dy *= 16; /* 行模式 */
            else if (event.deltaMode === 2) dy *= postsList.clientHeight; /* 页模式 */
            postsList.scrollTop += dy;
        }, { passive: false });
    }

    /* ---------- 当前文章修改标记（状态栏提示 + 目录「当前」角标） ---------- */

    function setDirty(value) {
        dirty = Boolean(value);
        if (edDirty) edDirty.hidden = !dirty;
        if (!dirty) clearLocateFlash();
        syncCurrentRowBadge();
    }

    /* ---------- 判断「改回原样」：和上次打开 / 保存时的导出内容比对 ---------- */

    function exportSnapshot() {
        return buildFrontMatter() + '\n\n' + getBodyMarkdown();
    }

    function blockMarkdownOf(node) {
        if (!window.AnnieHtmlToMarkdown) return '';
        var holder = document.createElement('div');
        holder.appendChild(node.cloneNode(true));
        return window.AnnieHtmlToMarkdown.convert(holder).trim();
    }

    /* 和 html-to-markdown.js 里的块级标签表一致：块级元素各自成段，连续的文本 / 行内节点合成一段 */
    var BODY_BLOCK_TAGS = {
        P: 1, DIV: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1,
        BLOCKQUOTE: 1, UL: 1, OL: 1, PRE: 1, HR: 1, TABLE: 1, FIGURE: 1,
        SECTION: 1, ARTICLE: 1, HEADER: 1, FOOTER: 1
    };

    function collectBodyGroups() {
        var groups = [];
        var inlineGroup = null;
        Array.prototype.forEach.call(editor.childNodes, function (node) {
            if (node.nodeType === 1 && BODY_BLOCK_TAGS[node.nodeName.toUpperCase()]) {
                inlineGroup = null;
                groups.push({ nodes: [node], el: node, md: blockMarkdownOf(node) });
                return;
            }
            if (node.nodeType === 3) {
                if (!node.nodeValue.replace(/\u200b/g, '').trim()) return;
            } else if (node.nodeType !== 1) {
                return;
            }
            if (!inlineGroup) {
                inlineGroup = { nodes: [], el: null, md: '' };
                groups.push(inlineGroup);
            }
            inlineGroup.nodes.push(node);
        });
        groups.forEach(function (group) {
            if (group.md || !group.nodes.length) return;
            if (group.nodes.length === 1 && group.nodes[0].nodeType === 1) group.el = group.nodes[0];
            var holder = document.createElement('div');
            group.nodes.forEach(function (node) { holder.appendChild(node.cloneNode(true)); });
            group.md = window.AnnieHtmlToMarkdown ? window.AnnieHtmlToMarkdown.convert(holder).trim() : '';
        });
        return groups;
    }

    function captureBaseline() {
        return {
            snapshot: exportSnapshot(),
            meta: getPostMeta(),
            blocks: collectBodyGroups().map(function (group) { return group.md; })
        };
    }

    /* 把当前状态记成「干净基线」：打开文章 / 新建 / 导出成功后调用。
       传入 preset 时记的是导出那一刻的快照，导出期间用户继续改的字仍会正确显示为未导出修改。 */
    function markDocumentClean(preset) {
        if (preset && typeof preset === 'object') {
            cleanSnapshot = preset.snapshot;
            cleanMeta = preset.meta;
            cleanBlocks = preset.blocks || [];
        } else {
            cleanSnapshot = exportSnapshot();
            cleanMeta = getPostMeta();
            cleanBlocks = collectBodyGroups().map(function (group) { return group.md; });
        }
        setDirty(false);
    }

    /* 每次内容或文章信息变化都重新比对：内容改回和原版一致就不再算「有修改」 */
    function syncDirtyFromContent() {
        if (cleanSnapshot == null) {
            setDirty(true);
            return;
        }
        setDirty(exportSnapshot() !== cleanSnapshot);
    }

    /* ---------- 点击「有未导出的修改」：定位修改位置 ---------- */

    function clearLocateFlash() {
        clearTimeout(locateFlashTimer);
        locateFlashTimer = null;
        locateFlashBoxes.forEach(function (box) { box.remove(); });
        locateFlashBoxes = [];
    }

    function addLocateBox(left, top, width, height) {
        if (!(width > 0) || !(height > 0)) return;
        var box = document.createElement('div');
        box.className = 'ed-loc-flash';
        box.setAttribute('aria-hidden', 'true');
        box.style.left = Math.round(left) + 'px';
        box.style.top = Math.round(top) + 'px';
        box.style.width = Math.round(width) + 'px';
        box.style.height = Math.round(height) + 'px';
        document.body.appendChild(box);
        locateFlashBoxes.push(box);
    }

    /* 正文分块按 Markdown 文本做一次 LCS 比对：返回当前分块、改动 / 新增的分块，以及删除发生的位置 */
    function diffBodyGroups() {
        var current = collectBodyGroups();
        var base = cleanBlocks;
        var n = base.length;
        var m = current.length;
        var changed = [];
        var deletionAt = -1;
        if (n * m > 4000000) {
            for (var t = 0; t < m; t++) {
                if (t >= n || base[t] !== current[t].md) changed.push(current[t]);
            }
            return { groups: current, changed: changed, deletionAt: deletionAt };
        }
        var w = m + 1;
        var dp = new Uint32Array((n + 1) * w);
        for (var a = n - 1; a >= 0; a--) {
            for (var b = m - 1; b >= 0; b--) {
                dp[a * w + b] = base[a] === current[b].md
                    ? dp[(a + 1) * w + b + 1] + 1
                    : Math.max(dp[(a + 1) * w + b], dp[a * w + b + 1]);
            }
        }
        var matched = new Array(m);
        var i = 0;
        var j = 0;
        while (i < n && j < m) {
            if (base[i] === current[j].md) {
                matched[j] = true;
                i++;
                j++;
            } else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) {
                if (deletionAt < 0) deletionAt = j;
                i++;
            } else {
                j++;
            }
        }
        if (i < n && deletionAt < 0) deletionAt = j;
        for (var k = 0; k < m; k++) {
            if (!matched[k]) changed.push(current[k]);
        }
        return { groups: current, changed: changed, deletionAt: deletionAt };
    }

    function locateChanges() {
        flushPendingDirty();
        if (!dirty || cleanSnapshot == null) return;
        clearLocateFlash();

        var targets = [];
        var meta = getPostMeta();
        var baseMeta = cleanMeta || meta;
        if (titleInput && meta.title !== baseMeta.title) targets.push({ el: titleInput });
        if (postDate && meta.date !== baseMeta.date) targets.push({ el: postDate.closest('.ed-meta-field') || postDate });
        if (postTags && meta.tags.join('\u0001') !== baseMeta.tags.join('\u0001')) targets.push({ el: postTags.closest('.ed-meta-field') || postTags });
        if (postPinned && meta.pinned !== baseMeta.pinned) targets.push({ el: postPinned.closest('.ed-meta-check') || postPinned });
        if (postExcerpt && meta.excerpt !== baseMeta.excerpt) targets.push({ el: postExcerpt.closest('.ed-meta-field') || postExcerpt });

        var diff = diffBodyGroups();
        var changedGroups = diff.changed.slice();
        /* 只删了内容（没有新增 / 改动的块）：高亮删除位置旁边的块 */
        if (!changedGroups.length && diff.deletionAt >= 0) {
            var neighbor = diff.groups[diff.deletionAt] || diff.groups[diff.deletionAt - 1];
            if (neighbor) changedGroups.push(neighbor);
        }
        changedGroups.forEach(function (group) { targets.push({ group: group }); });
        if (!targets.length) return;

        /* 先滚到第一处修改（居中），再按滚动后的位置画高亮框 */
        var first = targets[0];
        if (first.el) {
            first.el.scrollIntoView({ block: 'center', inline: 'nearest' });
        } else {
            var firstRange = document.createRange();
            firstRange.setStartBefore(first.group.nodes[0]);
            firstRange.setEndAfter(first.group.nodes[first.group.nodes.length - 1]);
            var firstRects = firstRange.getClientRects();
            if (firstRects.length) window.scrollBy(0, firstRects[0].top - window.innerHeight / 2);
        }

        var scrollX = window.pageXOffset || document.documentElement.scrollLeft || 0;
        var scrollY = window.pageYOffset || document.documentElement.scrollTop || 0;
        var pad = 4;
        targets.forEach(function (target) {
            if (target.group) {
                var group = target.group;
                if (group.el) {
                    var gr = group.el.getBoundingClientRect();
                    addLocateBox(gr.left + scrollX - pad, gr.top + scrollY - pad, gr.width + pad * 2, gr.height + pad * 2);
                    return;
                }
                var range = document.createRange();
                range.setStartBefore(group.nodes[0]);
                range.setEndAfter(group.nodes[group.nodes.length - 1]);
                Array.prototype.forEach.call(range.getClientRects(), function (rect) {
                    if (rect.width < 1 || rect.height < 1) return;
                    addLocateBox(rect.left + scrollX - 2, rect.top + scrollY - 2, rect.width + 4, rect.height + 4);
                });
                return;
            }
            var r = target.el.getBoundingClientRect();
            addLocateBox(r.left + scrollX - pad, r.top + scrollY - pad, r.width + pad * 2, r.height + pad * 2);
        });
        locateFlashTimer = setTimeout(clearLocateFlash, 1800);
    }

    if (edDirty) edDirty.addEventListener('click', locateChanges);

    /* 切换文章时只改目录里的「当前」标记，不重新拉目录也不重建行（重建会让列表闪一下、滚动位置也丢） */
    function syncCurrentPostRow() {
        if (!postsList) return;
        Array.prototype.forEach.call(postsList.querySelectorAll('.ed-postrow'), function (li) {
            li.classList.toggle('is-current', Boolean(currentPostFile) && li.getAttribute('data-file') === currentPostFile);
        });
        syncCurrentRowBadge();
    }

    function syncCurrentRowBadge() {
        if (!postsList) return;
        Array.prototype.forEach.call(postsList.querySelectorAll('.ed-postrow'), function (li) {
            var isCurrent = Boolean(currentPostFile) && li.getAttribute('data-file') === currentPostFile;
            var top = li.querySelector('.ed-postrow-top');
            var badge = li.querySelector('.ed-postrow-badge');
            if (!isCurrent) {
                if (badge) badge.remove();
                return;
            }
            if (!badge) {
                if (!top) return;
                badge = document.createElement('span');
                badge.className = 'ed-postrow-badge';
                top.appendChild(badge);
            }
            badge.textContent = dirty ? '当前 · 已修改' : '当前';
        });
    }

    function openPostFromList(post) {
        if (!post || !post.file) return;
        flushPendingDirty();
        if (post.file === currentPostFile) {
            /* 点的就是当前这篇：窄屏直接把面板收起来，回到编辑区 */
            closePostsSheetAfterOpen();
            return;
        }
        function proceed() {
            var token = ++loadRequestId;
            fetch('/__editor/post?file=' + encodeURIComponent(post.file), { cache: 'no-store' }).then(function (response) {
                return response.json().catch(function () { return {}; }).then(function (data) {
                    return { ok: response.ok, data: data || {} };
                });
            }).then(function (result) {
                if (token !== loadRequestId) return;
                if (!result.ok || !result.data.ok || typeof result.data.content !== 'string') {
                    throw new Error(result.data.error || '读取文件失败');
                }
                var openedName = result.data.filename || post.file;
                loadMarkdownIntoEditor(result.data.content, openedName, true);
                closePostsSheetAfterOpen();
                editor.focus();
                flashStatus('已打开 posts/' + openedName + '，可以继续编辑');
                showToast('已打开 ' + (post.title || openedName), 'posts/' + openedName, false);
            }).catch(function (error) {
                if (token !== loadRequestId) return;
                showToast('打开失败', (error && error.message ? error.message : '读取文件失败'), true);
            });
        }
        /* 只有当前文章改过才需要确认；没改过直接切过去，不打扰 */
        if (!dirty) {
            proceed();
            return;
        }
        showConfirm({
            title: '当前文章还没导出',
            desc: '「' + (currentPostFile || '当前文章') + '」有未导出的修改，切换到「' + (post.title || post.file) + '」后这些修改会被覆盖，确定切换吗？',
            okText: '放弃修改并切换',
            cancelText: '取消',
            danger: true
        }).then(function (confirmed) {
            if (confirmed) proceed();
        });
    }

    function deletePostFromList(post) {
        if (!post || !post.file) return;
        showConfirm({
            title: '删除这篇文章？',
            desc: 'posts/' + post.file + ' 会移到仓库根目录的「回收站/」里，不是彻底删除，误删可以拿回来。',
            okText: '移至回收站',
            cancelText: '取消',
            danger: true
        }).then(function (confirmed) {
            if (!confirmed) return;
            fetch('/__editor/delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json; charset=utf-8' },
                body: JSON.stringify({ filename: post.file })
            }).then(function (response) {
                return response.json().catch(function () { return {}; }).then(function (data) {
                    return { ok: response.ok, data: data || {} };
                });
            }).then(function (result) {
                if (!result.ok || !result.data.ok) throw new Error(result.data.error || '删除失败');
                if (currentPostFile === post.file) {
                    currentPostFile = '';
                    overwriteTrustedFile = '';
                }
                showToast('已移至回收站', result.data.recycledTo || ('回收站/' + post.file), false);
                flashStatus('已删除 posts/' + post.file + '（移到回收站）');
                loadPostsList();
            }).catch(function (error) {
                showToast('删除失败', (error && error.message ? error.message : '删除失败'), true);
            });
        });
    }

    function closeLinkDialog(onClosed) {
        if (!linkDialog) return;
        closeModalDialog(linkDialog, function () {
            resetLinkState();
            if (onClosed) onClosed();
        });
    }

    function openLinkDialog() {
        if (!linkDialog || linkDialog.open) return;
        if (hasBlockingFieldFocus() && !selectionRangeInEditor()) return;
        closePopover();
        ensureEditorSelection();
        var range = selectionRangeInEditor();
        savedRange = range ? range.cloneRange() : null;
        editingLink = null;

        var text = '';
        if (range) {
            var anchor = closestTag(range.commonAncestorContainer, 'A', editor);
            if (anchor) {
                editingLink = anchor;
                text = anchor.textContent || '';
            } else {
                text = range.toString();
            }
        }

        linkText.value = text.trim();
        linkUrl.value = editingLink ? (editingLink.getAttribute('href') || '') : '';
        linkError.textContent = '';
        linkDialogTitle.textContent = editingLink ? '编辑链接' : '插入链接';
        btnLinkSubmit.textContent = editingLink ? '保存' : '插入链接';

        resetLinkConfirmFields();
        if (editingLink) {
            var curLeave = editingLink.getAttribute('data-confirm-leave') || '';
            var curTitle = editingLink.getAttribute('data-confirm-title') || '';
            var curDesc = editingLink.getAttribute('data-confirm-desc') || '';
            var linkHref = editingLink.getAttribute('href') || '';
            /* http(s) 外链的默认站点名就是域名，不算自定义：输入框留空（占位提示默认域名），
               这样只改链接地址时站点名会跟着新域名走，不用手动改 */
            var customLeave = /^https?:\/\//i.test(linkHref)
                ? Boolean(curLeave) && curLeave !== hostLabel(linkHref)
                : Boolean(curLeave);
            if (linkConfirmLeave) linkConfirmLeave.value = customLeave ? curLeave : '';
            if (linkConfirmTitle) linkConfirmTitle.value = curTitle;
            if (linkConfirmDesc) linkConfirmDesc.value = curDesc;
            /* 已经自定义过文案的链接：直接展开折叠区，方便看到和修改 */
            if (linkConfirmBox) {
                linkConfirmBox.open = Boolean(curTitle || curDesc || customLeave);
            }
        }

        dismissKeyboard();
        if (typeof linkDialog.showModal === 'function') linkDialog.showModal();
        else linkDialog.setAttribute('open', '');

        if (linkText.value) {
            linkUrl.focus();
            linkUrl.select();
        } else {
            linkText.focus();
        }
    }

    function submitLinkDialog() {
        if (!linkDialog || !linkDialog.open || linkDialog.classList.contains('is-closing')) return;
        var result = normalizeUrl(linkUrl.value);
        if (result.error) {
            linkError.textContent = result.error;
            linkUrl.focus();
            return;
        }
        var href = result.url;
        var text = linkText.value.trim() || href;
        var confirm = readLinkConfirmFields();

        var anchor;
        if (editingLink && editor.contains(editingLink)) {
            anchor = editingLink;
            if (text !== String(anchor.textContent || '').trim()) anchor.textContent = text;
            applyLinkAttrs(anchor, href, confirm);
            closeLinkDialog(function () {
                editor.focus();
                placeCaretAfter(anchor);
            });
        } else {
            anchor = document.createElement('a');
            anchor.textContent = text;
            applyLinkAttrs(anchor, href, confirm);

            var range = savedRange;
            if (!range) {
                range = document.createRange();
                range.selectNodeContents(editor);
                range.collapse(false);
            }
            range.deleteContents();
            range.insertNode(anchor);

            // 链接后面补一个空格，接着打字不会粘在链接文字上
            var tail = document.createTextNode(' ');
            if (anchor.parentNode) anchor.parentNode.insertBefore(tail, anchor.nextSibling);

            closeLinkDialog(function () {
                editor.focus();
                placeCaretAfter(tail);
            });
        }
        afterContentChange();
    }

    /* 确认后真正打开链接：统一新标签页，别把正在编辑的页面顶掉 */
    function openConfirmedLink(link) {
        var href = link.getAttribute('href') || '';
        if (!href) return;
        /* 一律新开标签 / 交给系统处理，不把正在编辑的当前页顶掉（mailto / tel 也一样） */
        var a = document.createElement('a');
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        a.remove();
    }

    /* ==================== 图片 ==================== */

    function setImageMode(mode) {
        imageMode = mode === 'link' ? 'link' : 'local';
        var local = imageMode === 'local';
        if (imageTabLocal) {
            imageTabLocal.classList.toggle('is-active', local);
            imageTabLocal.setAttribute('aria-selected', local ? 'true' : 'false');
        }
        if (imageTabLink) {
            imageTabLink.classList.toggle('is-active', !local);
            imageTabLink.setAttribute('aria-selected', !local ? 'true' : 'false');
        }
        if (imagePanelLocal) imagePanelLocal.hidden = !local;
        if (imagePanelLink) imagePanelLink.hidden = local;
        if (imageDialogTitle) imageDialogTitle.textContent = local ? '插入图片' : '插入图片链接';
        if (imageError) imageError.textContent = '';
    }

    function resetImageLocal() {
        imageReadSeq += 1;
        imageDataUrl = '';
        imageFileName = '';
        if (imageFile) imageFile.value = '';
        if (imageLocalPreview) imageLocalPreview.hidden = true;
        if (imageLocalThumb) imageLocalThumb.removeAttribute('src');
        if (imageLocalName) imageLocalName.textContent = '';
        if (imageAlt && imageAltAutoValue && imageAlt.value === imageAltAutoValue) imageAlt.value = '';
        imageAltAutoValue = '';
    }

    function resetImageDialog() {
        resetImageLocal();
        if (imageUrl) imageUrl.value = '';
        if (imageAlt) imageAlt.value = '';
        if (imageError) imageError.textContent = '';
        imageRange = null;
    }

    function closeImageDialog(onClosed) {
        if (!imageDialog) return;
        closeModalDialog(imageDialog, function () {
            resetImageDialog();
            if (onClosed) onClosed();
        });
    }

    function openImageDialog(mode) {
        if (!imageDialog || imageDialog.open) return;
        if (hasBlockingFieldFocus() && !selectionRangeInEditor()) return;
        closePopover();
        hideImageOverlay();
        resetImageDialog();
        ensureEditorSelection();
        var range = selectionRangeInEditor();
        imageRange = range ? range.cloneRange() : null;
        dismissKeyboard();
        setImageMode(mode);
        if (typeof imageDialog.showModal === 'function') imageDialog.showModal();
        else imageDialog.setAttribute('open', '');
        if (imageMode === 'local') {
            if (btnChooseImage) btnChooseImage.focus();
        } else if (imageUrl) {
            imageUrl.focus();
        }
    }

    function inlineImageTotalSize() {
        var total = 0;
        Array.prototype.forEach.call(editor.querySelectorAll('img'), function (img) {
            var src = img.getAttribute('src') || '';
            if (/^data:image\//i.test(src)) total += src.length;
        });
        return total;
    }

    function applyLocalImage(dataUrl, fileName, bytes, compressed) {
        if (inlineImageTotalSize() + dataUrl.length > MAX_INLINE_IMAGE_TOTAL) {
            if (imageError) imageError.textContent = '正文里本地图片总量过大（约 2.4MB 上限），请改用「图片链接」或先删掉一些本地图片';
            return;
        }
        imageDataUrl = dataUrl;
        imageFileName = fileName || 'image';
        if (imageError) imageError.textContent = '';
        if (imageLocalThumb) imageLocalThumb.src = dataUrl;
        if (imageLocalName) {
            var kb = Math.max(1, Math.round(bytes / 1024));
            imageLocalName.textContent = imageFileName + ' · ' + (compressed ? '已压缩 · ' : '') + kb + ' KB';
        }
        if (imageLocalPreview) imageLocalPreview.hidden = false;
        var autoAlt = imageFileName.replace(/\.[^.]+$/, '');
        if (imageAlt && (!imageAlt.value.trim() || imageAlt.value === imageAltAutoValue)) {
            imageAlt.value = autoAlt;
            imageAltAutoValue = autoAlt;
        }
    }

    /* 手机照片 / 截图通常远超 120KB：用 canvas 缩小 + 逐级降 JPEG 质量压到限制以内 */
    function compressImageDataUrl(dataUrl, maxBytes) {
        return new Promise(function (resolve, reject) {
            var img = new Image();
            img.onload = function () {
                var steps = [
                    { max: 1600, q: 0.82 }, { max: 1600, q: 0.68 }, { max: 1600, q: 0.54 },
                    { max: 1200, q: 0.72 }, { max: 1200, q: 0.56 }, { max: 1200, q: 0.42 },
                    { max: 900, q: 0.62 }, { max: 900, q: 0.46 }, { max: 720, q: 0.5 }, { max: 720, q: 0.36 }
                ];
                var best = null;
                for (var i = 0; i < steps.length; i++) {
                    var step = steps[i];
                    var scale = Math.min(1, step.max / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
                    var w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
                    var h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
                    var canvas = document.createElement('canvas');
                    canvas.width = w;
                    canvas.height = h;
                    var ctx = canvas.getContext('2d');
                    if (!ctx) { reject(new Error('no canvas')); return; }
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, w, h);
                    ctx.drawImage(img, 0, 0, w, h);
                    var out = canvas.toDataURL('image/jpeg', step.q);
                    var bytes = Math.round((out.length - out.indexOf(',') - 1) * 3 / 4);
                    best = { dataUrl: out, bytes: bytes };
                    if (bytes <= maxBytes) { resolve(best); return; }
                }
                resolve(best);
            };
            img.onerror = function () { reject(new Error('decode failed')); };
            img.src = dataUrl;
        });
    }

    function handleImageFile(file) {
        if (!file) return;
        if (imageError) imageError.textContent = '';
        if (!/^image\//i.test(file.type || '')) {
            if (imageError) imageError.textContent = '请选择图片文件（png / jpg / gif / webp 等）';
            return;
        }
        var compressible = /^image\/(jpeg|png|webp|bmp)$/i.test(file.type || '');
        if (file.size > MAX_LOCAL_IMAGE && !compressible) {
            if (imageError) imageError.textContent = '本地图片不能超过 120KB（GIF / SVG / HEIC 等不会自动压缩，请改用图片链接）';
            return;
        }
        var seq = ++imageReadSeq;
        var reader = new FileReader();
        reader.onload = function () {
            if (seq !== imageReadSeq) return;
            var dataUrl = String(reader.result || '');
            if (file.size <= MAX_LOCAL_IMAGE) {
                applyLocalImage(dataUrl, file.name, file.size, false);
                return;
            }
            compressImageDataUrl(dataUrl, MAX_LOCAL_IMAGE).then(function (result) {
                if (seq !== imageReadSeq) return;
                if (!result || result.bytes > MAX_LOCAL_IMAGE) {
                    if (imageError) imageError.textContent = '这张图片压缩后仍超过 120KB，请裁剪或降低分辨率后再试';
                    return;
                }
                applyLocalImage(result.dataUrl, file.name, result.bytes, true);
            }, function () {
                if (seq !== imageReadSeq) return;
                if (imageError) imageError.textContent = '图片压缩失败，请换一张图片或改用图片链接';
            });
        };
        reader.onerror = function () {
            if (seq === imageReadSeq && imageError) imageError.textContent = '读取图片失败，请重试';
        };
        reader.readAsDataURL(file);
    }

    function normalizeImageUrl(raw) {
        var value = String(raw || '').trim();
        if (!value) return { error: '请输入图片地址' };
        if (/\s/.test(value)) return { error: '图片地址里不能有空格' };
        if (/^(javascript|vbscript):/i.test(value)) return { error: '不支持这种协议的图片地址' };
        if (/^data:/i.test(value) && !/^data:image\//i.test(value)) return { error: '只支持 data:image/ 开头的内嵌图片' };

        if (/^www\./i.test(value)) {
            value = 'https://' + value;
        } else if (!/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^(\/|\.{1,2}\/|#|\?)/.test(value)) {
            var hostPart = value.split(/[/?#]/)[0];
            if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(:\d+)?$/i.test(hostPart) &&
                !/\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(hostPart)) {
                // 只写了 example.com/a.png 这种域名：补 https://；images/a.png、a.png 保持相对路径
                value = 'https://' + value;
            }
        }
        return { url: value };
    }

    function submitImageDialog() {
        if (!imageDialog || !imageDialog.open || imageDialog.classList.contains('is-closing')) return;
        var src = '';
        var alt = imageAlt ? imageAlt.value.trim() : '';

        if (imageMode === 'local') {
            if (!imageDataUrl) {
                if (imageError) imageError.textContent = '请先选择一张图片文件';
                if (btnChooseImage) btnChooseImage.focus();
                return;
            }
            src = imageDataUrl;
            if (!alt) alt = imageFileName.replace(/\.[^.]+$/, '');
        } else {
            var result = normalizeImageUrl(imageUrl ? imageUrl.value : '');
            if (result.error) {
                if (imageError) imageError.textContent = result.error;
                if (imageUrl) imageUrl.focus();
                return;
            }
            src = result.url;
        }

        var img = document.createElement('img');
        img.setAttribute('src', src);
        img.setAttribute('alt', alt);

        var insertRange = imageRange;
        closeImageDialog(function () {
            insertImageBlock(img, insertRange);
            normalizeImageBlocks();
            afterContentChange();
            selectImage(img);
        });
    }

    /* ==================== 图片尺寸调节 ==================== */

    function hasMeaningfulNodes(nodes) {
        return nodes.some(function (node) {
            if (node.nodeType === 3) return node.nodeValue.replace(/\u200b/g, '').trim() !== '';
            if (node.nodeType === 1) {
                if (node.nodeName === 'BR') return false;
                if (node.querySelector && node.querySelector('img, hr, pre, table')) return true;
                return (node.textContent || '').replace(/\u200b/g, '').trim() !== '';
            }
            return false;
        });
    }

    /* 把块（p / div / 标题）里直接包含的图片拆出来、提到编辑区顶层。
       Chromium 的 contenteditable 里，块级图片留在段落中、打字紧跟其后时选区会
       跳到编辑区外（页脚状态栏）；图片单独作为顶层块后和博客里 markdown 的块级
       图片显示一致，也不会再跳光标。 */
    function splitBlockAroundImage(block, img) {
        var parent = block.parentNode;
        if (!parent) return;
        var beforeNodes = [];
        var afterNodes = [];
        var seen = false;
        Array.prototype.slice.call(block.childNodes).forEach(function (child) {
            if (child === img) {
                seen = true;
                return;
            }
            if (!seen) beforeNodes.push(child);
            else afterNodes.push(child);
        });

        function buildBlock(nodes) {
            if (!hasMeaningfulNodes(nodes)) return null;
            var clone = block.cloneNode(false);
            nodes.forEach(function (node) { clone.appendChild(node); });
            return clone;
        }

        var beforeBlock = buildBlock(beforeNodes);
        var afterBlock = buildBlock(afterNodes);
        if (beforeBlock) parent.insertBefore(beforeBlock, block);
        parent.insertBefore(img, block);
        if (afterBlock) parent.insertBefore(afterBlock, block);
        parent.removeChild(block);
    }

    /* 旧的 formatBlock 曾把标题改成块中块（<h2><p>…</p><p>…</p></h2>），Chrome 之后
       再也改不动外层块。把标题 / 段落里的嵌套块摊平成同一块内的 <br> 换行，节点原地
       搬移（不重建文本节点），当前选区不会丢 */
    var NESTED_BLOCK_TAGS = /^(P|DIV|H[1-6]|BLOCKQUOTE|UL|OL|LI|PRE)$/;

    function flattenBlockChildren(host) {
        var children = Array.prototype.slice.call(host.childNodes);
        var hasBlockChild = children.some(function (node) {
            return node.nodeType === 1 && NESTED_BLOCK_TAGS.test(node.nodeName);
        });
        if (!hasBlockChild) return;
        var frag = document.createDocumentFragment();
        var hasOutput = false;
        var lastWasBlock = false;
        children.forEach(function (child) {
            if (child.nodeType === 1 && NESTED_BLOCK_TAGS.test(child.nodeName)) {
                flattenBlockChildren(child);
                var hasBody = Boolean((child.textContent || '').trim() || child.querySelector('img, hr, video'));
                if (!hasBody) return;
                if (hasOutput) frag.appendChild(document.createElement('br'));
                while (child.firstChild) frag.appendChild(child.firstChild);
                hasOutput = true;
                lastWasBlock = true;
                return;
            }
            var meaningful = child.nodeType === 1 || (child.nodeType === 3 && child.nodeValue && child.nodeValue.trim());
            if (lastWasBlock && meaningful) {
                frag.appendChild(document.createElement('br'));
                lastWasBlock = false;
            }
            frag.appendChild(child);
            if (meaningful) hasOutput = true;
        });
        while (host.firstChild) host.removeChild(host.firstChild);
        host.appendChild(frag);
    }

    function repairNestedBlocks(root) {
        if (!root) return;
        var blocks = Array.prototype.slice.call(root.querySelectorAll('h1,h2,h3,h4,h5,h6,p'));
        for (var i = blocks.length - 1; i >= 0; i--) {
            var block = blocks[i];
            if (!block.parentNode || !root.contains(block)) continue;
            flattenBlockChildren(block);
        }
    }

    /* 从标题转正文时，去掉粘贴进来的整行 span 里照搬标题样式的内联字重 / 字距，
       否则字号变成正文了字还是加粗的，看着仍像标题 */
    function stripHeadingInlineStyles(block) {
        if (!block) return;
        Array.prototype.forEach.call(block.querySelectorAll('span'), function (span) {
            if (!span.style) return;
            var changed = false;
            if (span.style.fontWeight) { span.style.removeProperty('font-weight'); changed = true; }
            if (span.style.letterSpacing) { span.style.removeProperty('letter-spacing'); changed = true; }
            if (changed && !span.getAttribute('style')) span.removeAttribute('style');
        });
    }

    function normalizeImageBlocks() {
        if (!editor) return;
        var images = Array.prototype.slice.call(editor.querySelectorAll('img'));
        images.forEach(function (img) {
            if (!img.parentNode || img.parentNode === editor) return;
            var top = img;
            while (top.parentNode && top.parentNode !== editor) top = top.parentNode;
            if (!top || top === img || !top.parentNode) return;
            var tag = top.nodeName;
            if ((tag === 'P' || tag === 'DIV' || /^H[1-6]$/.test(tag)) && img.parentNode === top) {
                splitBlockAroundImage(top, img);
            }
            // 嵌在 figure / a / li 等里面的图片保持原样，由 CSS 兜底避免光标问题
        });
    }

    function placeCaretAtBlockStart(block) {
        var range = document.createRange();
        range.setStart(block, 0);
        range.collapse(true);
        editor.focus();
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
    }

    /* 图片永远作为顶层块插入（单独一行、和博客一致），光标落到图片后面的新段落里 */
    function insertImageBlock(img, range) {
        if (!range) {
            range = document.createRange();
            range.selectNodeContents(editor);
            range.collapse(false);
        }

        var block = range.startContainer;
        if (block.nodeType === 3) block = block.parentNode;
        while (block && block !== editor && !/^(P|DIV|H[1-6]|BLOCKQUOTE|LI)$/.test(block.nodeName)) {
            block = block.parentNode;
        }
        if (!block || block === editor || !block.contains(range.endContainer)) block = null;

        // 列表项里：图片提到整个列表后面，不能把 img 塞进 ul / ol
        if (block && block.nodeName === 'LI') {
            var list = block.parentNode;
            while (list && list !== editor && list.nodeName !== 'UL' && list.nodeName !== 'OL') list = list.parentNode;
            if (list && list !== editor && list.parentNode) {
                range.deleteContents();
                var afterList = document.createElement('p');
                afterList.appendChild(document.createElement('br'));
                list.parentNode.insertBefore(img, list.nextSibling);
                list.parentNode.insertBefore(afterList, img.nextSibling);
                placeCaretAtBlockStart(afterList);
                return;
            }
            block = null;
        }

        // 把块收敛到直接挂在编辑区下的顶层块（嵌套在 blockquote 等情况）
        while (block && block.parentNode && block.parentNode !== editor) block = block.parentNode;
        if (!block || block === editor) block = null;

        // 光标在顶层（还没形成段落 / 选区直接落在编辑区根上）
        if (!block) {
            range.deleteContents();
            range.insertNode(img);
            var nextBlock = document.createElement('p');
            nextBlock.appendChild(document.createElement('br'));
            if (img.parentNode) img.parentNode.insertBefore(nextBlock, img.nextSibling);
            placeCaretAtBlockStart(nextBlock);
            return;
        }

        // 把光标之后的内容从当前块里拆出来
        var afterRange = document.createRange();
        afterRange.selectNodeContents(block);
        try {
            afterRange.setStart(range.endContainer, range.endOffset);
        } catch (error) {
            afterRange.collapse(false);
        }
        var afterFrag = afterRange.extractContents();
        if (!range.collapsed) {
            try { range.deleteContents(); } catch (error) {}
        }

        var parent = block.parentNode;
        var blockNodes = Array.prototype.slice.call(block.childNodes);
        if (hasMeaningfulNodes(blockNodes)) {
            parent.insertBefore(img, block.nextSibling);
        } else {
            var insertRef = block.nextSibling;
            parent.removeChild(block);
            parent.insertBefore(img, insertRef);
        }

        var afterNodes = Array.prototype.slice.call(afterFrag.childNodes);
        var afterBlock = null;
        if (hasMeaningfulNodes(afterNodes)) {
            var afterTag = block.nodeName === 'BLOCKQUOTE' ? 'blockquote' : (/^H[1-6]$/.test(block.nodeName) ? block.nodeName.toLowerCase() : 'p');
            afterBlock = document.createElement(afterTag);
            afterNodes.forEach(function (node) { afterBlock.appendChild(node); });
            parent.insertBefore(afterBlock, img.nextSibling);
        }

        if (afterBlock) {
            placeCaretAtBlockStart(afterBlock);
        } else {
            var tailBlock = document.createElement('p');
            tailBlock.appendChild(document.createElement('br'));
            parent.insertBefore(tailBlock, img.nextSibling);
            placeCaretAtBlockStart(tailBlock);
        }
    }

    function parseImageWidthPx(img) {
        if (!img) return 0;
        var width = String((img.style && img.style.width) || '').trim();
        var match = /^(\d+(?:\.\d+)?)px$/i.exec(width);
        return match ? Math.round(parseFloat(match[1])) : 0;
    }

    function setImageWidth(img, px) {
        if (!img) return;
        var next = Math.max(24, Math.min(2400, Math.round(px)));
        img.style.width = next + 'px';
        img.removeAttribute('width');
        img.removeAttribute('height');
    }

    function resetImageWidth(img) {
        if (!img) return;
        img.style.removeProperty('width');
        img.removeAttribute('width');
        img.removeAttribute('height');
    }

    function hideImageOverlay() {
        selectedImage = null;
        imgDrag = null;
        imgOutline.hidden = true;
        imgHandle.hidden = true;
        imgToolbar.hidden = true;
        document.body.classList.remove('is-img-resizing');
    }

    function updateImageOverlay() {
        if (!selectedImage || !editor.contains(selectedImage)) {
            hideImageOverlay();
            return;
        }
        var rect = selectedImage.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) {
            hideImageOverlay();
            return;
        }

        imgOutline.hidden = false;
        imgOutline.style.left = (rect.left - 3) + 'px';
        imgOutline.style.top = (rect.top - 3) + 'px';
        imgOutline.style.width = (rect.width + 6) + 'px';
        imgOutline.style.height = (rect.height + 6) + 'px';

        imgHandle.hidden = false;
        imgHandle.style.left = (rect.right - 9) + 'px';
        imgHandle.style.top = (rect.bottom - 9) + 'px';

        imgToolbar.hidden = false;
        var tbWidth = imgToolbar.offsetWidth;
        var tbHeight = imgToolbar.offsetHeight;
        var view = visibleViewport();
        var left = Math.min(Math.max(view.left + 8, rect.left), Math.max(view.left + 8, view.left + view.width - tbWidth - 8));
        var top = rect.top - tbHeight - 8;
        if (top < view.top + 64) top = Math.min(view.top + view.height - tbHeight - 8, rect.top + 8);
        imgToolbar.style.left = left + 'px';
        imgToolbar.style.top = Math.max(view.top + 8, top) + 'px';

        if (document.activeElement !== imgWidthInput) {
            var px = parseImageWidthPx(selectedImage);
            imgWidthInput.value = px ? String(px) : '';
            imgWidthInput.placeholder = String(Math.round(rect.width));
        }
    }

    function selectImage(img) {
        if (!img || !editor.contains(img)) {
            hideImageOverlay();
            return;
        }
        selectedImage = img;
        // 图片可能还在解码：加载完尺寸变了要重新对一次浮层和宽度占位
        if (!img.complete) {
            img.addEventListener('load', function () {
                if (selectedImage === img) updateImageOverlay();
            }, { once: true });
        }
        updateImageOverlay();
    }

    /* ==================== Markdown 导出 ==================== */

    function withPreservedStyleBlocks(body) {
        if (!preservedStyleBlocks.length) return body;
        var styles = preservedStyleBlocks.slice();
        return styles.join('\n\n') + (body ? '\n\n' + body : '');
    }

    function getBodyMarkdown() {
        if (!window.AnnieHtmlToMarkdown) return '';
        return withPreservedStyleBlocks(window.AnnieHtmlToMarkdown.convert(editor));
    }

    function updateMdPreview() {
        if (!mdPanel || mdPanel.hidden) return;
        var body = getBodyMarkdown();
        mdPreview.textContent = buildFrontMatter() + '\n\n' + (body || '（正文为空）');
    }

    function toggleMdPanel(force) {
        if (!mdPanel) return;
        var open = typeof force === 'boolean' ? force : mdPanel.hidden;
        mdPanel.hidden = !open;
        document.documentElement.classList.toggle('is-mdpanel-open', open);
        if (btnMdPanel) btnMdPanel.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) {
            updateMdPreview();
            mdPreview.scrollTop = 0;
        }
    }

    /* 仓库 posts/ 的命名习惯和 tools/new-post.js 一致：NN-标题.md（标题去非法字符、去空白、最多 18 字） */
    function sanitizeFileTitle(title) {
        return String(title || '')
            .replace(/[\\/:*?"<>|]/g, '')
            .replace(/\s+/g, '')
            .slice(0, 18);
    }

    function suggestedPostFileName() {
        var meta = getPostMeta();
        var clean = sanitizeFileTitle(meta.title);
        return String(meta.id).padStart(2, '0') + (clean ? '-' + clean : '') + '.md';
    }

    function targetFileName() {
        return currentPostFile || suggestedPostFileName();
    }

    function saveViaDownload(name, markdown, fallbackReason) {
        var blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = name;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
        if (fallbackReason) {
            flashStatus('已下载 ' + name + '（' + fallbackReason + '）', true);
            showToast('已改为浏览器下载', fallbackReason + '，' + name + ' 已下载到浏览器默认下载目录', true);
        } else {
            flashStatus('已下载 ' + name + '（用本地预览服务 node tools/serve.js 打开可直存 posts/）');
            showToast('已导出 ' + name, '已下载到浏览器默认下载目录；用本地预览服务（node tools/serve.js）打开可直接存入 posts/', false);
        }
    }

    function postMarkdownToServer(name, markdown, overwrite) {
        return fetch('/__editor/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: JSON.stringify({ filename: name, content: markdown, overwrite: Boolean(overwrite) })
        }).then(function (response) {
            return response.json().catch(function () { return {}; }).then(function (data) {
                return { ok: response.ok && Boolean(data && data.ok), status: response.status, data: data || {} };
            });
        });
    }

    function exportMarkdown() {
        var body = getBodyMarkdown();
        if (!body) {
            flashStatus('正文为空，先写点内容再导出', true);
            showToast('没有可导出的内容', '正文是空的，先写点内容再导出', true);
            return;
        }
        var markdown = buildFrontMatter() + '\n\n' + body + '\n';
        var name = targetFileName();
        var exportedBaseline = captureBaseline();
        if (SAVE_MODE === 'posts' && exportInFlight) {
            flashStatus('正在保存到 posts/，请稍候…');
            return;
        }

        if (SAVE_MODE !== 'posts') {
            saveViaDownload(name, markdown);
            if (!currentPostFile) currentPostFile = name;
            saveDraft();
            markDocumentClean(exportedBaseline);
            loadPostsListIfOpen();
            return;
        }

        exportInFlight = true;
        var overwrite = Boolean(currentPostFile) && name === currentPostFile && overwriteTrustedFile === name;
        postMarkdownToServer(name, markdown, overwrite).then(function (result) {
            if (result.ok) {
                var savedName = result.data.filename || name;
                var wasOverwrite = Boolean(currentPostFile) && overwrite;
                currentPostFile = savedName;
                overwriteTrustedFile = currentPostFile;
                flashStatus((wasOverwrite ? '已覆盖 posts/' : '已保存到 posts/') + currentPostFile);
                showToast((wasOverwrite ? '已覆盖 ' : '已导出到 ') + 'posts/' + currentPostFile,
                    wasOverwrite ? '文件已更新到仓库的 posts 目录' : '文件已保存到仓库的 posts 目录', false);
                saveDraft();
                markDocumentClean(exportedBaseline);
                syncDirtyFromContent();
                if (postsBarOpenState) loadPostsList();
                return;
            }
            if (result.status === 409 && result.data && result.data.exists) {
                return showConfirm({
                    title: 'posts/' + name + ' 已存在',
                    desc: '覆盖后原文件的内容会被这次导出的内容替换掉，原文件里其它手写内容不会保留。',
                    okText: '覆盖保存',
                    cancelText: '取消',
                    danger: true
                }).then(function (confirmed) {
                    if (!confirmed) {
                        flashStatus('已取消保存（posts/' + name + ' 已存在）', true);
                        return;
                    }
                    return postMarkdownToServer(name, markdown, true).then(function (second) {
                        if (second.ok) {
                            currentPostFile = second.data.filename || name;
                            overwriteTrustedFile = currentPostFile;
                            flashStatus('已覆盖 posts/' + currentPostFile);
                            showToast('已覆盖 posts/' + currentPostFile, '文件已更新到仓库的 posts 目录', false);
                            saveDraft();
                            markDocumentClean(exportedBaseline);
                            syncDirtyFromContent();
                            if (postsBarOpenState) loadPostsList();
                        } else {
                            var secondMessage = (second.data && second.data.error) || '保存到 posts/ 失败';
                            flashStatus(secondMessage, true);
                            showToast('导出失败', secondMessage, true);
                        }
                    });
                });
            }
            var message = (result.data && result.data.error) || '保存到 posts/ 失败';
            flashStatus(message, true);
            showToast('导出失败', message, true);
        }).catch(function () {
            // 本地保存接口没响应（预览服务停了 / 线上静态页）：退回浏览器下载，别把内容丢了
            SAVE_MODE = 'download';
            saveViaDownload(name, markdown, '本地保存接口未响应');
            if (!currentPostFile) currentPostFile = name;
            saveDraft();
            markDocumentClean(exportedBaseline);
            syncDirtyFromContent();
        }).then(function () {
            exportInFlight = false;
        });
    }

    function loadPostsListIfOpen() {
        if (postsBarOpenState && postsApiAvailable()) loadPostsList();
    }

    /* ==================== 提交文章（Web3Forms） ====================
       key 与提交地址统一从 js/forms-config.js 读（换 key 只改那一处）：
       · 配置缺失，或还挂着原 key 却部署在 https://annie106.github.io 以外的站点 →
         AnnieForms.isBlocked() 为 true，禁止提交任何数据，提示「你当前使用的key不是你自己的」；
       · 每天只能提交一次（成功才记 localStorage `annie-editor-submit-date`），失败可重试；
       · 提交内容 = 文章信息（front matter）+ 完整导出用的 Markdown，和「导出 .md」一致。 */

    function getFormsBlock() {
        if (!window.AnnieForms || typeof window.AnnieForms.isBlocked !== 'function') {
            return { blocked: true, text: '表单配置缺失：请检查 js/forms-config.js 是否已加载。' };
        }
        return window.AnnieForms.isBlocked();
    }

    function submitTodayKey() {
        var d = new Date();
        return d.getFullYear() + '-' +
            String(d.getMonth() + 1).padStart(2, '0') + '-' +
            String(d.getDate()).padStart(2, '0');
    }

    function readSubmitDate() {
        try { return localStorage.getItem(SUBMIT_DATE_KEY); } catch (error) { return null; }
    }

    function writeSubmitDate(value) {
        try { localStorage.setItem(SUBMIT_DATE_KEY, value); } catch (error) {}
    }

    function submittedToday() {
        return readSubmitDate() === submitTodayKey();
    }

    function syncSubmitButtonTitle() {
        if (!btnSubmitArticle) return;
        var block = getFormsBlock();
        if (block.blocked) btnSubmitArticle.title = block.text;
        else if (submittedToday()) btnSubmitArticle.title = '今天已经提交过一次文章啦，明天再来吧～';
        else btnSubmitArticle.title = '把当前文章提交给站主（每天一次）';
    }

    /* ---------- 写作时长（页面可见才计时，切后台暂停） ---------- */

    function writingElapsedSeconds() {
        var total = writingSecondsBase;
        if (writingSegmentStart != null) total += (Date.now() - writingSegmentStart) / 1000;
        return Math.max(0, Math.round(total));
    }

    function flushWritingSegment() {
        if (writingSegmentStart == null) return;
        writingSecondsBase += (Date.now() - writingSegmentStart) / 1000;
        writingSegmentStart = Date.now();
    }

    function resetWritingTimer(seconds) {
        writingSecondsBase = Math.max(0, Number(seconds) || 0);
        writingSegmentStart = document.visibilityState === 'hidden' ? null : Date.now();
    }

    function formatWritingDuration(totalSeconds) {
        var sec = Math.max(0, Math.round(totalSeconds));
        var hours = Math.floor(sec / 3600);
        var minutes = Math.floor((sec % 3600) / 60);
        var rest = sec % 60;
        if (hours > 0) return hours + ' 小时 ' + minutes + ' 分 ' + rest + ' 秒';
        if (minutes > 0) return minutes + ' 分 ' + rest + ' 秒';
        return rest + ' 秒';
    }

    function collectDeviceInfo() {
        var nav = window.navigator || {};
        var scr = window.screen || {};
        var ua = nav.userAgent || '';
        var tzName = '';
        try { tzName = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (error) {}
        var offsetMin = -new Date().getTimezoneOffset();
        var absMin = Math.abs(offsetMin);
        var tzOffset = 'UTC' + (offsetMin >= 0 ? '+' : '-') +
            String(Math.floor(absMin / 60)).padStart(2, '0') + ':' + String(absMin % 60).padStart(2, '0');
        var touch = ('ontouchstart' in window) || (nav.maxTouchPoints > 0);
        var mobile = /Mobi|Android|iPhone|iPad|iPod/i.test(ua) ||
            Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
        return [
            'User-Agent: ' + ua,
            '平台: ' + (nav.platform || '未知'),
            '语言: ' + (nav.language || '未知') + (nav.languages && nav.languages.length ? '（' + nav.languages.join(', ') + '）' : ''),
            '时区: ' + (tzName ? tzName + ' ' : '') + tzOffset,
            '屏幕: ' + (scr.width || 0) + '×' + (scr.height || 0) + '，视口: ' + window.innerWidth + '×' + window.innerHeight + '，像素比: ' + (window.devicePixelRatio || 1),
            '设备类型: ' + (mobile ? '移动端' : '桌面端') + '，触屏: ' + (touch ? '是' : '否') +
                (nav.hardwareConcurrency ? '，CPU 线程: ' + nav.hardwareConcurrency : '')
        ].join('\n');
    }

    /* ---------- 提交文章弹窗（署名 / 邮箱必填） ---------- */

    function readSavedSubmitIdentity() {
        try {
            return {
                author: localStorage.getItem(SUBMIT_AUTHOR_KEY) || '',
                email: localStorage.getItem(SUBMIT_EMAIL_KEY) || ''
            };
        } catch (error) {
            return { author: '', email: '' };
        }
    }

    function saveSubmitIdentity(author, email) {
        try {
            localStorage.setItem(SUBMIT_AUTHOR_KEY, author);
            localStorage.setItem(SUBMIT_EMAIL_KEY, email);
        } catch (error) {}
    }

    function closeSubmitDialog() {
        if (submitError) submitError.textContent = '';
        closeModalDialog(submitDialog);
    }

    function openSubmitDialog() {
        if (!submitDialog) return;
        dismissKeyboard();
        if (submitError) submitError.textContent = '';
        var saved = readSavedSubmitIdentity();
        if (submitAuthor && !submitAuthor.value) submitAuthor.value = saved.author;
        if (submitEmail && !submitEmail.value) submitEmail.value = saved.email;
        if (typeof submitDialog.showModal === 'function') submitDialog.showModal();
        else submitDialog.setAttribute('open', '');
        if (submitAuthor && !submitAuthor.value.trim()) submitAuthor.focus();
        else if (submitEmail && !submitEmail.value.trim()) submitEmail.focus();
        else if (btnSubmitConfirm) btnSubmitConfirm.focus();
    }

    /* 点「提交文章」：先过 key 检测 / 当日次数 / 空正文，再弹署名邮箱弹窗 */
    function submitArticle() {
        if (submitInFlight) return;
        var block = getFormsBlock();
        if (block.blocked) {
            flashStatus(block.text, true);
            showToast('无法提交', block.text, true);
            return;
        }
        if (submittedToday()) {
            flashStatus('今天已经提交过一次文章啦，明天再来吧～', true);
            showToast('每天只能提交一次', '今天已经提交过一次文章啦，明天再来吧～', true);
            return;
        }
        if (!titleInput || !titleInput.value.trim()) {
            flashStatus('还没有写标题', true);
            showToast('缺少标题', '先填写文章标题再提交', true);
            if (titleInput) titleInput.focus();
            return;
        }
        if (!getBodyMarkdown()) {
            flashStatus('正文为空，先写点内容再提交', true);
            showToast('没有可提交的内容', '正文是空的，先写点内容再提交', true);
            return;
        }
        openSubmitDialog();
    }

    /* 弹窗点「确认提交」后真正发送：文章信息 + 完整 Markdown + 署名 / 邮箱 / 设备信息 / 写作时长 */
    function performSubmitArticle(author, email) {
        if (submitInFlight) return;
        var block = getFormsBlock();
        if (block.blocked) {
            flashStatus(block.text, true);
            showToast('无法提交', block.text, true);
            return;
        }
        if (submittedToday()) {
            flashStatus('今天已经提交过一次文章啦，明天再来吧～', true);
            showToast('每天只能提交一次', '今天已经提交过一次文章啦，明天再来吧～', true);
            return;
        }
        var body = getBodyMarkdown();
        if (!body) {
            flashStatus('正文为空，先写点内容再提交', true);
            showToast('没有可提交的内容', '正文是空的，先写点内容再提交', true);
            return;
        }
        var cfg = window.ANNIE_FORMS_CONFIG || {};
        var meta = getPostMeta();
        var markdown = buildFrontMatter() + '\n\n' + body + '\n';
        var seconds = writingElapsedSeconds();
        var data = new FormData();
        data.append('access_key', cfg.access_key || '');
        data.append('subject', '博客文章投稿');
        data.append('from_name', 'Annie 的文章编辑器');
        data.append('module', 'editor-article');
        data.append('source_origin', window.location.origin);
        data.append('author', author);
        data.append('email', email);
        data.append('title', meta.title);
        data.append('article_id', String(meta.id));
        data.append('date', meta.date);
        data.append('excerpt', meta.excerpt);
        data.append('tags', meta.tags.join(', '));
        data.append('pinned', meta.pinned ? 'true' : 'false');
        data.append('filename', targetFileName());
        data.append('device_info', collectDeviceInfo());
        data.append('writing_seconds', String(seconds));
        data.append('writing_duration', formatWritingDuration(seconds));
        data.append('content', markdown);

        submitInFlight = true;
        function setSubmitBusy(busy) {
            if (!btnSubmitArticle) return;
            btnSubmitArticle.disabled = busy;
            var longLabel = btnSubmitArticle.querySelector('.ed-btn-long');
            var shortLabel = btnSubmitArticle.querySelector('.ed-btn-short');
            if (longLabel) longLabel.textContent = busy ? '提交中…' : '提交文章';
            if (shortLabel) shortLabel.textContent = busy ? '提交中' : '提交';
            else if (!longLabel) btnSubmitArticle.textContent = busy ? '提交中…' : '提交文章';
        }
        setSubmitBusy(true);
        flashStatus('正在提交文章……');
        var controller = typeof AbortController === 'function' ? new AbortController() : null;
        var timeoutTimer = controller ? setTimeout(function () { controller.abort(); }, 20000) : null;
        fetch(cfg.web3forms_url || 'https://api.web3forms.com/submit', {
            method: 'POST',
            headers: { 'Accept': 'application/json' },
            body: data,
            signal: controller ? controller.signal : undefined
        }).then(function (response) {
            return response.json().catch(function () { return null; });
        }).then(function (result) {
            if (result && result.success) {
                writeSubmitDate(submitTodayKey());
                flashStatus('已提交文章：' + meta.title);
                showToast('已提交文章', '《' + meta.title + '》已提交，等待处理（每天只能提交一次）', false);
                return;
            }
            throw new Error('submit failed');
        }).catch(function () {
            flashStatus('提交失败，请检查网络后重试', true);
            showToast('提交失败', '没有提交成功，请检查网络后重试', true);
        }).then(function () {
            if (timeoutTimer) clearTimeout(timeoutTimer);
            submitInFlight = false;
            setSubmitBusy(false);
            syncSubmitButtonTitle();
        });
    }

    // 提交弹窗：校验署名 / 邮箱（必填、邮箱格式），通过后保存回填并发送
    if (submitForm) {
        submitForm.addEventListener('submit', function (event) {
            event.preventDefault();
            var author = submitAuthor ? submitAuthor.value.trim() : '';
            var email = submitEmail ? submitEmail.value.trim() : '';
            if (!author) {
                if (submitError) submitError.textContent = '请填写署名后再提交';
                if (submitAuthor) submitAuthor.focus();
                return;
            }
            if (!email) {
                if (submitError) submitError.textContent = '请填写邮箱后再提交';
                if (submitEmail) submitEmail.focus();
                return;
            }
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                if (submitError) submitError.textContent = '邮箱格式不对，请检查一下';
                if (submitEmail) submitEmail.focus();
                return;
            }
            saveSubmitIdentity(author, email);
            closeSubmitDialog();
            performSubmitArticle(author, email);
        });
    }
    [submitAuthor, submitEmail].forEach(function (input) {
        if (!input) return;
        input.addEventListener('input', function () {
            if (submitError) submitError.textContent = '';
        });
    });
    if (btnSubmitCancel) btnSubmitCancel.addEventListener('click', closeSubmitDialog);
    if (btnSubmitClose) btnSubmitClose.addEventListener('click', closeSubmitDialog);
    if (submitDialog) {
        submitDialog.addEventListener('cancel', function (event) {
            event.preventDefault();
            closeSubmitDialog();
        });
        submitDialog.addEventListener('click', function (event) {
            if (event.target === submitDialog) closeSubmitDialog();
        });
    }

    /* 检测页面是否由本地预览服务 tools/serve.js 提供：是的话导出直接写 posts/；线上静态页没有这个接口，走浏览器下载 */
    function detectEditorServer() {
        if (!window.fetch || !/^https?:$/.test(window.location.protocol)) return Promise.resolve();
        /* 返回 Promise：目录 / 默认展开状态要等检测结果出来再决定 */
        return fetch('/__editor/status', { cache: 'no-store' }).then(function (response) {
            if (!response.ok) throw new Error('no editor server');
            return response.json();
        }).then(function (data) {
            if (!data || !data.savesDirect) return;
            SAVE_MODE = 'posts';
            BASE_STATUS = '编辑器版本 ' + EDITOR_VERSION;
            if (!statusTimer && statusEl) statusEl.textContent = BASE_STATUS;
            if (btnExport) btnExport.setAttribute('title', '保存 .md 直接到仓库 posts/ 目录 (Ctrl+S)');
        }).catch(function () {});
    }

    function copyMarkdown() {
        var body = getBodyMarkdown();
        if (!body) {
            flashStatus('正文为空，没有可复制的 Markdown', true);
            return;
        }
        var markdown = buildFrontMatter() + '\n\n' + body;
        function done() {
            flashStatus('已复制 Markdown（含文章信息）');
            showToast('已复制 Markdown', '包含文章信息和正文，可直接粘贴保存为 posts/ 下的 .md 文件', false);
        }
        function fail() {
            flashStatus('复制失败，请打开 Markdown 源码手动复制', true);
            showToast('复制失败', '请点工具栏的「</>」打开 Markdown 源码手动复制', true);
        }
        function fallback() {
            var area = document.createElement('textarea');
            area.value = markdown;
            area.setAttribute('readonly', '');
            area.style.position = 'fixed';
            area.style.top = '-1000px';
            area.style.opacity = '0';
            document.body.appendChild(area);
            area.select();
            var ok = false;
            try { ok = document.execCommand('copy'); } catch (error) {}
            area.remove();
            if (ok) done();
            else fail();
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            try {
                navigator.clipboard.writeText(markdown).then(done, fallback);
            } catch (error) {
                fallback();
            }
        } else {
            fallback();
        }
    }

    /* ==================== 草稿（localStorage） ==================== */

    function syncEmpty() {
        editor.classList.toggle('is-empty', !editorHasBody());
    }

    function updateCount() {
        var text = editorPlainText().replace(/\s+/g, '');
        countEl.textContent = text.length + ' 字';
    }

    function setStatus(text, isError) {
        statusEl.textContent = text;
        statusEl.classList.toggle('is-error', Boolean(isError));
    }

    function flashStatus(text, isError) {
        setStatus(text, isError);
        statusEl.classList.add('is-temp');
        clearTimeout(statusTimer);
        statusTimer = setTimeout(function () {
            statusTimer = null;
            statusEl.classList.remove('is-error', 'is-temp');
            statusEl.textContent = BASE_STATUS;
        }, 2800);
    }

    /* ==================== 结果提示（右下角 toast） ====================
       导出成功 / 失败、复制结果除了写状态栏，还在右下角弹一张提示卡，
       几秒后自动收起，点 × 也能立刻关掉。图标沿用站内 toast 的圆片风格。 */
    var TOAST_ICON_OK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22C6.47715 22 2 17.5228 2 12C2 6.47715 6.47715 2 12 2C17.5228 2 22 6.47715 22 12C22 17.5228 17.5228 22 12 22ZM12 20C16.4183 20 20 16.4183 20 12C20 7.58172 16.4183 4 12 4C7.58172 4 4 7.58172 4 12C4 16.4183 7.58172 20 12 20ZM11.0026 16L6.75999 11.7574L8.17421 10.3431L11.0026 13.1716L16.6595 7.51472L18.0737 8.92893L11.0026 16Z"/></svg>';
    var TOAST_ICON_ERROR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22C6.47715 22 2 17.5228 2 12C2 6.47715 6.47715 2 12 2C17.5228 2 22 6.47715 22 12C22 17.5228 17.5228 22 12 22ZM12 20C16.4183 20 20 16.4183 20 12C20 7.58172 16.4183 4 12 4C7.58172 4 4 7.58172 4 12C4 16.4183 7.58172 20 12 20ZM11 15H13V17H11V15ZM11 7H13V13H11V7Z"/></svg>';

    function hideToast() {
        if (!toastEl || toastEl.hidden) return;
        clearTimeout(toastHideTimer);
        clearTimeout(toastLeaveTimer);
        toastHideTimer = null;
        toastEl.classList.remove('is-show');
        void toastEl.offsetWidth;
        toastEl.classList.add('is-leaving');
        // 淡出动画 0.2s 结束再真正隐藏；reduced-motion 下动画被禁用也照常收起
        toastLeaveTimer = setTimeout(function () {
            toastLeaveTimer = null;
            toastEl.hidden = true;
            toastEl.classList.remove('is-leaving', 'is-error');
        }, 210);
    }

    function showToast(title, detail, isError) {
        if (!toastEl || !toastTitle || !toastDetail) return;
        clearTimeout(toastHideTimer);
        clearTimeout(toastLeaveTimer);
        toastHideTimer = null;
        toastLeaveTimer = null;

        // 先显示再写内容，aria-live 朗读区域才容易把新文案读出来
        toastEl.hidden = false;
        toastEl.classList.remove('is-leaving');
        toastTitle.textContent = title || '';
        toastDetail.textContent = detail || '';
        if (toastIcon) toastIcon.innerHTML = isError ? TOAST_ICON_ERROR : TOAST_ICON_OK;
        toastEl.classList.toggle('is-error', Boolean(isError));

        // 上一条还在屏幕上时重播入场动画，避免文字硬切
        toastEl.classList.remove('is-show');
        void toastEl.offsetWidth;
        toastEl.classList.add('is-show');

        toastHideTimer = setTimeout(hideToast, isError ? 5200 : 3800);
    }

    function scheduleSave() {
        clearTimeout(draftTimer);
        draftTimer = setTimeout(saveDraft, 500);
    }

    function draftSlotKey(id) {
        return DRAFT_PREFIX + (id || TAB_ID);
    }

    function parseDraftRaw(raw) {
        if (!raw) return null;
        try {
            var data = JSON.parse(raw);
            if (!data || typeof data !== 'object') return null;
            return data;
        } catch (error) {
            return null;
        }
    }

    function listDraftSlots() {
        var slots = [];
        try {
            if (localStorage.getItem(DRAFT_KEY)) slots.push({ key: DRAFT_KEY, legacy: true });
            for (var i = 0; i < localStorage.length; i++) {
                var key = localStorage.key(i);
                if (key && key.indexOf(DRAFT_PREFIX) === 0) slots.push({ key: key, legacy: false });
            }
        } catch (error) {}
        return slots;
    }

    function pruneDraftSlots() {
        try {
            var own = draftSlotKey();
            var entries = [];
            for (var i = 0; i < localStorage.length; i++) {
                var key = localStorage.key(i);
                if (!key || key.indexOf(DRAFT_PREFIX) !== 0 || key === own) continue;
                var data = parseDraftRaw(localStorage.getItem(key));
                entries.push({ key: key, savedAt: data && Number(data.savedAt) ? Number(data.savedAt) : 0 });
            }
            entries.sort(function (a, b) { return b.savedAt - a.savedAt; });
            entries.slice(Math.max(0, MAX_DRAFT_SLOTS - 1)).forEach(function (entry) {
                try { localStorage.removeItem(entry.key); } catch (error) {}
            });
        } catch (error) {}
    }

    function saveDraft() {
        clearTimeout(draftTimer);
        draftTimer = null;
        try {
            var payload = JSON.stringify({
                title: titleInput ? titleInput.value : '',
                html: editor.innerHTML,
                extraFrontMatter: extraFrontMatter.slice(),
                styleBlocks: preservedStyleBlocks.slice(),
                date: postDate ? postDate.value : '',
                tags: postTags ? postTags.value : '',
                id: postId ? postId.value : '',
                pinned: Boolean(postPinned && postPinned.checked),
                excerpt: postExcerpt ? postExcerpt.value : '',
                postFile: currentPostFile || '',
                writingSeconds: writingElapsedSeconds(),
                savedAt: Date.now(),
                writer: TAB_ID
            });
            localStorage.setItem(draftSlotKey(), payload);
            lastDraftWriteRaw = payload;
            /* 旧版单槽草稿已经迁到本标签页的槽位里，删掉避免新开标签页反复读到旧版本 */
            try { localStorage.removeItem(DRAFT_KEY); } catch (error) {}
            draftQuotaWarned = false;
            if (statusEl.classList.contains('is-error') && statusEl.textContent.indexOf('草稿太大') === 0) {
                statusEl.classList.remove('is-error', 'is-temp');
                statusEl.textContent = BASE_STATUS;
            }
            pruneDraftSlots();
        } catch (error) {
            if (error && (error.name === 'QuotaExceededError' || error.code === 22)) {
                setStatus('草稿太大，无法自动保存；请及时导出 .md', true);
                if (!draftQuotaWarned) {
                    draftQuotaWarned = true;
                    showToast('草稿太大，自动保存失败', '本机浏览器存储已满：先导出 .md，或删掉正文里较大的本地图片', true);
                }
            }
        }
    }

    /* 导入的 .md / 本机草稿进 innerHTML 前做一遍清理：去掉脚本、样式、嵌入内容和危险属性。
       <style> 由 extractPreservedStyleBlocks 单独提出保存，不留在编辑器 DOM 里干扰界面。 */
    var BLOCKED_TAGS = 'script, style, iframe, object, embed, link, meta, base, form, input, button, textarea, select, option, svg, math, video, audio, source, track, canvas, noscript, template';
    var URL_ATTRS = { href: 1, src: 1, 'xlink:href': 1, formaction: 1, action: 1, poster: 1, background: 1, cite: 1, longdesc: 1 };

    function sanitizeHtml(html) {
        var tpl = document.createElement('template');
        tpl.innerHTML = String(html || '');
        Array.prototype.forEach.call(tpl.content.querySelectorAll(BLOCKED_TAGS), function (el) { el.remove(); });
        Array.prototype.forEach.call(tpl.content.querySelectorAll('*'), function (el) {
            Array.prototype.slice.call(el.attributes).forEach(function (attr) {
                var name = attr.name.toLowerCase();
                var value = String(attr.value || '');
                if (name.indexOf('on') === 0 || name === 'srcdoc' || name === 'contenteditable' || name === 'tabindex') {
                    el.removeAttribute(attr.name);
                    return;
                }
                // 本地插入的内嵌图片（data:image/…）允许保留；其它 data: 一律清掉
                if (name === 'src' && el.tagName === 'IMG' && /^\s*data:image\//i.test(value)) return;
                if (URL_ATTRS[name] && /^\s*(javascript|vbscript|data):/i.test(value)) {
                    el.removeAttribute(attr.name);
                    return;
                }
                if (name === 'srcset' && /(?:javascript|vbscript|data):/i.test(value) && !/^\s*data:image\//i.test(value)) {
                    el.removeAttribute(attr.name);
                }
            });
        });
        return tpl.innerHTML;
    }

    function restoreDraft() {
        try {
            var ownKey = draftSlotKey();
            var chosen = null;
            var ownRaw = localStorage.getItem(ownKey);
            if (ownRaw) {
                var ownData = parseDraftRaw(ownRaw);
                if (ownData) chosen = { key: ownKey, data: ownData };
            }
            if (!chosen) {
                var candidates = [];
                listDraftSlots().forEach(function (slot) {
                    var data = parseDraftRaw(localStorage.getItem(slot.key));
                    if (data) candidates.push({ key: slot.key, data: data, savedAt: Number(data.savedAt) || 0 });
                });
                candidates.sort(function (a, b) { return b.savedAt - a.savedAt; });
                if (candidates.length) chosen = candidates[0];
            }
            if (!chosen) return false;
            var data = chosen.data;
            restoredSavedAt = Number(data.savedAt) || 0;
            if (titleInput) titleInput.value = typeof data.title === 'string' ? data.title : '';
            autoGrowTitle();
            if (postDate) postDate.value = isValidIsoDate(data.date) ? data.date : todayIso();
            if (postTags) postTags.value = typeof data.tags === 'string' ? data.tags : '';
            currentPostFile = typeof data.postFile === 'string' ? data.postFile.replace(/[\\/]/g, '') : '';
            if (postId) {
                // 已有文章的草稿保留它自己的 id；还没落盘的新文章按当前博客文章顺序重算，避免用到草稿里的旧号
                var draftId = parseInt(data.id, 10);
                postId.value = (currentPostFile && isFinite(draftId) && draftId > 0)
                    ? String(draftId)
                    : String(suggestNextId());
            }
            if (postPinned) postPinned.checked = Boolean(data.pinned);
            if (postExcerpt) postExcerpt.value = typeof data.excerpt === 'string' ? data.excerpt : '';
            overwriteTrustedFile = '';
            extraFrontMatter = Array.isArray(data.extraFrontMatter)
                ? data.extraFrontMatter.map(function (line) { return String(line); }).filter(function (line) { return line.trim() && line.trim() !== '---'; })
                : [];
            var draftHtml = typeof data.html === 'string' ? data.html : '';
            var extracted = extractPreservedStyleBlocks(draftHtml);
            preservedStyleBlocks = Array.isArray(data.styleBlocks)
                ? data.styleBlocks.map(function (block) { return String(block || '').trim(); }).filter(Boolean)
                : extracted.blocks;
            editor.innerHTML = sanitizeHtml(extracted.html);
            repairNestedBlocks(editor);
            normalizeImageBlocks();
            if (!editorHasBody()) editor.innerHTML = '';
            resetWritingTimer(typeof data.writingSeconds === 'number' ? data.writingSeconds : 0);
            updateMetaExtraNotice();
            return hasContent();
        } catch (error) {
            return false;
        }
    }

    /* ==================== 打开 .md ==================== */

    function parseFrontMatterValue(raw) {
        var value = String(raw || '').trim();
        if (value.length >= 2) {
            var first = value.charAt(0);
            if ((first === '"' || first === "'") && value.charAt(value.length - 1) === first) {
                value = value.slice(1, -1);
            }
        }
        return value;
    }

    function parseMarkdownFile(text, fileName) {
        var source = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
        var meta = { id: null, title: '', date: '', excerpt: '', tags: [], pinned: false };
        var body = source;
        var extraLines = [];
        // 仓库里的文章带 YAML 头（--- 包起来）：字段拿来填文章信息，头本身不进正文
        var front = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(source);
        if (front) {
            var frontLines = front[1].split('\n');
            var validFront = true;
            var hasKnown = false;
            var knownKeys = { id: 1, title: 1, date: 1, excerpt: 1, tags: 1, pinned: 1 };
            frontLines.forEach(function (line) {
                var trimmed = line.trim();
                if (!trimmed) return;
                if (/^\s/.test(line) || !/^[A-Za-z0-9_-]+\s*:/.test(trimmed)) {
                    validFront = false;
                    return;
                }
                var key = trimmed.slice(0, trimmed.indexOf(':')).trim().toLowerCase();
                if (knownKeys[key]) hasKnown = true;
            });
            /* 没有 front matter、只是用 --- 分节的文章不能被误当元信息吞掉正文：
               要求块里每行都是「键: 值」并且至少出现一个认识的字段 */
            if (validFront && hasKnown) {
                body = source.slice(front[0].length);
                frontLines.forEach(function (line) {
                    var trimmed = line.trim();
                    if (!trimmed) return;
                    var at = line.indexOf(':');
                    if (at < 0) return;
                    var key = line.slice(0, at).trim().toLowerCase();
                    var value = line.slice(at + 1).trim();
                    if (key === 'id') {
                        var n = parseInt(value, 10);
                        if (isFinite(n) && n > 0) meta.id = n;
                    } else if (key === 'title') {
                        meta.title = parseFrontMatterValue(value);
                    } else if (key === 'date') {
                        meta.date = parseFrontMatterValue(value);
                    } else if (key === 'excerpt') {
                        meta.excerpt = parseFrontMatterValue(value);
                    } else if (key === 'tags') {
                        meta.tags = normalizeTags(value);
                    } else if (key === 'pinned') {
                        meta.pinned = /^(true|yes|1)$/i.test(value);
                    } else {
                        /* updated / embeddedPage / isPublic 等字段编辑器不编辑，但原样保留 */
                        extraLines.push(line.replace(/\s+$/, ''));
                    }
                });
            }
        }
        if (!meta.title) meta.title = String(fileName || '').replace(/\.(md|markdown)$/i, '');
        return { title: meta.title, body: body.replace(/^\n+/, ''), meta: meta, extraLines: extraLines };
    }

    function extractPreservedStyleBlocks(html) {
        var tpl = document.createElement('template');
        tpl.innerHTML = String(html || '');
        var blocks = [];
        Array.prototype.forEach.call(tpl.content.querySelectorAll('style'), function (el) {
            var outer = String(el.outerHTML || '').trim();
            if (outer) blocks.push(outer);
            el.remove();
        });
        return { html: tpl.innerHTML, blocks: blocks };
    }

    /* 把一段 Markdown 文本装进编辑区（打开本地 .md 文件 / 从目录打开文章共用） */
    function loadMarkdownIntoEditor(text, fileName, fromRepo) {
        var parsed = parseMarkdownFile(text, fileName);
        if (titleInput) titleInput.value = parsed.title;
        autoGrowTitle();
        fillMetaFromFrontMatter(parsed.meta);
        extraFrontMatter = parsed.extraLines.slice();
        var html = window.AnnieMarkdown ? window.AnnieMarkdown.render(parsed.body) : parsed.body;
        var extracted = extractPreservedStyleBlocks(html);
        preservedStyleBlocks = extracted.blocks;
        hideImageOverlay();
        editor.innerHTML = sanitizeHtml(extracted.html);
        repairNestedBlocks(editor);
        normalizeImageBlocks();
        currentPostFile = fromRepo ? String(fileName || '').replace(/[\\/]/g, '') : '';
        overwriteTrustedFile = '';
        resetTransientSelections();
        updateDocumentTitle();
        updateMetaExtraNotice();
        updateMetaSummary();
        afterContentChange();
        /* 刚装进来的内容不算「修改过」，记成干净基线 */
        markDocumentClean();
        resetHistory();
        /* 目录内容没变，只更新当前行标记（不重新请求列表，避免切换时列表闪烁） */
        syncCurrentPostRow();
        /* 换了文章：这篇的写作时长从 0 起算 */
        resetWritingTimer(0);
    }

    function openMarkdownFile(file) {
        if (!file) return;
        var token = ++loadRequestId;
        file.text().then(function (text) {
            if (token !== loadRequestId) return;
            loadMarkdownIntoEditor(text, file.name, false);
            flashStatus('已打开本地文件 ' + file.name + '（导出时不会覆盖仓库文章）');
        }).catch(function () {
            if (token === loadRequestId) flashStatus('读取文件失败', true);
        });
    }

    function autoGrowTitle() {
        if (!titleInput) return;
        titleInput.style.height = 'auto';
        titleInput.style.height = Math.max(40, titleInput.scrollHeight) + 'px';
    }

    function autoGrowExcerpt() {
        if (!postExcerpt) return;
        postExcerpt.style.height = 'auto';
        postExcerpt.style.height = Math.max(54, postExcerpt.scrollHeight) + 'px';
    }

    function dismissKeyboard() {
        var active = document.activeElement;
        if (!active || active === document.body) return;
        var tag = active.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active.isContentEditable) {
            try { active.blur(); } catch (error) {}
        }
    }

    function syncViewportVars() {
        var vv = window.visualViewport;
        var height = vv ? vv.height : window.innerHeight;
        var inset = vv ? Math.max(0, window.innerHeight - (vv.height + vv.offsetTop)) : 0;
        document.documentElement.style.setProperty('--ed-vv-height', Math.round(height) + 'px');
        document.documentElement.style.setProperty('--ed-keyboard-inset', Math.round(inset) + 'px');
    }

    function visibleViewport() {
        var vv = window.visualViewport;
        if (vv) {
            return { left: vv.offsetLeft, top: vv.offsetTop, width: vv.width, height: vv.height };
        }
        return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    }

    function updateMetaSummary() {
        var summary = document.getElementById('metaSummary');
        if (!summary) return;
        var parts = [];
        var dateValue = postDate && postDate.value ? postDate.value : '';
        if (dateValue) parts.push(dateValue);
        var tags = postTags ? normalizeTags(postTags.value) : [];
        if (tags.length) parts.push(tags.join(' / '));
        if (postPinned && postPinned.checked) parts.push('置顶');
        summary.textContent = parts.join(' · ') || '点开填写日期 / 标签 / 简介';
    }

    function updateMetaExtraNotice() {
        var notice = document.getElementById('metaExtraNotice');
        if (!notice) return;
        var keys = [];
        extraFrontMatter.forEach(function (line) {
            var at = String(line).indexOf(':');
            if (at > 0) {
                var key = String(line).slice(0, at).trim();
                if (key && keys.indexOf(key) < 0) keys.push(key);
            }
        });
        if (!keys.length) {
            notice.hidden = true;
            notice.textContent = '';
            return;
        }
        notice.hidden = false;
        notice.textContent = '原文其它 front matter 字段已原样保留：' + keys.join('、');
    }

    function updateDocumentTitle() {
        var value = titleInput ? titleInput.value.trim() : '';
        document.title = value ? value + ' · 文章编辑器' : '文章编辑器';
    }

    function onMetaChanged() {
        syncDirtyFromContent();
        updateMdPreview();
        updateMetaSummary();
        scheduleSave();
    }

    /* ==================== 事件绑定 ==================== */

    function handleToolbarButton(btn) {
        if (!btn) return;
        if (hasBlockingFieldFocus() && !selectionRangeInEditor()) return;
        var applyColor = btn.getAttribute('data-apply-color');
        if (applyColor) {
            closePopover();
            if (applyColor === 'color') applyInlineStyle('color', lastTextColor);
            else if (applyColor === 'highlight') applyInlineStyle('background-color', lastHighlight);
            return;
        }

        var popoverKind = btn.getAttribute('data-popover');
        if (popoverKind) {
            openPopover(popoverKind, btn);
            return;
        }

        var block = btn.getAttribute('data-block');
        if (block) {
            applyBlock(block);
            return;
        }

        var command = btn.getAttribute('data-cmd');
        switch (command) {
            case 'inlineCode':
                toggleInlineCode();
                break;
            case 'clearFormat':
                runCommand('removeFormat');
                runFormatBlock('p');
                break;
            case 'blockquote':
                applyBlock('blockquote');
                break;
            case 'link':
                openLinkDialog();
                break;
            case 'unlink':
                unlinkSelection();
                break;
            case 'image':
                openImageDialog('local');
                break;
            case 'imageLink':
                openImageDialog('link');
                break;
            case 'mdPanel':
                toggleMdPanel();
                break;
            case 'undo':
                if (!historyUndo()) runCommand('undo');
                break;
            case 'redo':
                if (!historyRedo()) runCommand('redo');
                break;
            case 'bold':
            case 'italic':
            case 'underline':
            case 'strikeThrough':
            case 'insertUnorderedList':
            case 'insertOrderedList':
            case 'insertHorizontalRule':
                runCommand(command);
                break;
            default:
                break;
        }
    }

    function bindToolbarMousedown(bar) {
        if (!bar) return;
        bar.addEventListener('mousedown', function (event) {
            if (event.target.closest && event.target.closest('button')) event.preventDefault();
        });
        bar.addEventListener('click', function (event) {
            var btn = event.target.closest ? event.target.closest('button') : null;
            if (btn) handleToolbarButton(btn);
        });
    }

    // 工具栏按钮：mousedown 阻止默认行为，点按钮时编辑区选区不会丢
    bindToolbarMousedown(ribbon);
    bindToolbarMousedown(mobileBar);

    if (mobileBlockSelect) {
        mobileBlockSelect.addEventListener('change', function () {
            var value = mobileBlockSelect.value;
            if (!value) return;
            applyBlock(value);
            refreshToolbar();
        });
    }

    if (btnMobileMore) {
        btnMobileMore.addEventListener('click', function () {
            if (!appEl) return;
            var open = !appEl.classList.contains('is-ribbon-open');
            appEl.classList.toggle('is-ribbon-open', open);
            btnMobileMore.setAttribute('aria-expanded', open ? 'true' : 'false');
            btnMobileMore.classList.toggle('is-active', open);
            closePopover();
            updatePostsbarTop();
        });
    }

    if (btnMetaToggle && paperEl) {
        btnMetaToggle.addEventListener('click', function () {
            var open = !paperEl.classList.contains('is-meta-open');
            paperEl.classList.toggle('is-meta-open', open);
            btnMetaToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        });
    }

    // 字号输入框 + 增大 / 减小字号按钮
    if (fontSizeInput) {
        var fontSizeFocusValue = '';
        fontSizeInput.addEventListener('focus', function () {
            fontSizeFocusValue = fontSizeInput.value;
        });
        fontSizeInput.addEventListener('change', function () {
            commitFontSizeInput();
        });
        fontSizeInput.addEventListener('keydown', function (event) {
            if (event.key === 'Enter') {
                // 回车交给 change / 失焦提交，避免重复包 span
                event.preventDefault();
                fontSizeInput.blur();
                return;
            }
            if (event.key === 'Escape') {
                event.preventDefault();
                fontSizeInput.value = fontSizeFocusValue;
                fontSizeInput.blur();
                return;
            }
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                event.preventDefault();
                var current = parseInt(fontSizeInput.value, 10);
                if (!isFinite(current)) {
                    ensureEditorSelection();
                    current = Math.round(currentEffectiveFontSize(selectionRangeInEditor() || lastRange));
                }
                current += event.key === 'ArrowUp' ? 1 : -1;
                current = Math.max(FONT_SIZE_MIN, Math.min(FONT_SIZE_MAX, current));
                fontSizeInput.value = String(current);
            }
        });
        fontSizeInput.addEventListener('blur', function () {
            // 超范围被夹到 8–200、或者没改动时，把框里的值同步回当前选区
            refreshToolbar();
        });
    }
    if (btnFontSizeUp) {
        btnFontSizeUp.addEventListener('click', function () { stepFontSize(1); });
    }
    if (btnFontSizeDown) {
        btnFontSizeDown.addEventListener('click', function () { stepFontSize(-1); });
    }
    if (fontFamilySelect) {
        fontFamilySelect.addEventListener('change', function () {
            var value = fontFamilySelect.value;
            if (value) applyInlineStyle('font-family', value);
            else clearInlineProperty('font-family');
        });
    }

    // 自定义颜色
    if (textColorCustom) {
        textColorCustom.addEventListener('change', function () {
            lastTextColor = textColorCustom.value;
            applyInlineStyle('color', lastTextColor);
            if (textColorBar) textColorBar.style.background = lastTextColor;
            closePopover();
        });
    }
    if (highlightCustom) {
        highlightCustom.addEventListener('change', function () {
            lastHighlight = highlightCustom.value;
            applyInlineStyle('background-color', lastHighlight);
            if (highlightBar) highlightBar.style.background = lastHighlight;
            closePopover();
        });
    }
    if (btnTextColorReset) {
        btnTextColorReset.addEventListener('click', function () {
            clearInlineProperty('color');
            closePopover();
        });
    }
    if (btnHighlightReset) {
        btnHighlightReset.addEventListener('click', function () {
            clearInlineProperty('background-color');
            closePopover();
        });
    }

    // 编辑区输入 / 粘贴 / 选区
    editor.addEventListener('input', function () {
        // 开始打字就取消图片选中浮层，别让选中框一直跟着
        if (selectedImage) hideImageOverlay();
        afterContentChange();
    });

    /* 只收纯文本，避免从 Word / 网页粘进来一堆用不上的内联样式；
       右键菜单的「粘贴（纯文本）」也复用这里 */
    function insertPlainTextAtSelection(text) {
        text = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
        ensureEditorSelection();
        var inserted = false;
        try {
            inserted = document.execCommand('insertText', false, text);
        } catch (error) {}
        if (!inserted) {
            var range = selectionRangeInEditor();
            if (!range) {
                range = document.createRange();
                range.selectNodeContents(editor);
                range.collapse(false);
            }
            range.deleteContents();
            var node = document.createTextNode(text);
            range.insertNode(node);
            placeCaretAfter(node);
        }
        afterContentChange();
    }

    editor.addEventListener('paste', function (event) {
        var data = event.clipboardData || window.clipboardData;
        if (!data) return;
        var text = data.getData('text/plain');
        if (text == null) return;
        event.preventDefault();
        insertPlainTextAtSelection(text);
    });

    document.addEventListener('selectionchange', function () {
        rememberSelection();
        refreshToolbar();
    });

    /* 正文里的链接点击：先过站内同款确认框，确认后再开新标签页。
       图片点击则选中它，显示尺寸调节浮层。
       捕获阶段拦下来，免得 leave-confirm.js 的 document 监听重复弹一次。 */
    editor.addEventListener('click', function (event) {
        var target = event.target;
        var link = target && target.closest ? target.closest('a[href]') : null;
        if (link && editor.contains(link)) {
            // Alt + 点击：不跳转，把光标定位到链接文字里直接修改（和弹窗提示一致）
            if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.button === 0) {
                event.preventDefault();
                event.stopPropagation();
                var editRange = null;
                try {
                    if (document.caretRangeFromPoint) editRange = document.caretRangeFromPoint(event.clientX, event.clientY);
                    else if (document.caretPositionFromPoint) {
                        var cpos = document.caretPositionFromPoint(event.clientX, event.clientY);
                        if (cpos && cpos.offsetNode) {
                            editRange = document.createRange();
                            editRange.setStart(cpos.offsetNode, cpos.offset);
                            editRange.collapse(true);
                        }
                    }
                } catch (error) {}
                if (!editRange || !editor.contains(editRange.startContainer) || !link.contains(editRange.startContainer)) {
                    editRange = document.createRange();
                    editRange.selectNodeContents(link);
                    editRange.collapse(false);
                }
                editor.focus();
                var editSel = window.getSelection();
                editSel.removeAllRanges();
                editSel.addRange(editRange);
                lastRange = editRange.cloneRange();
                return;
            }
            // 修饰键 / 中键和站内约定一致：不拦，交回浏览器
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;

            event.preventDefault();
            event.stopPropagation();

            if (link.__leaveConfirmPass) {
                openConfirmedLink(link);
                return;
            }
            if (!window.LeaveConfirm) {
                openConfirmedLink(link);
                return;
            }
            var name = link.getAttribute('data-confirm-leave') || hostLabel(link.getAttribute('href') || '');
            // detail === 0 是键盘触发的点击（Enter / 空格），和站内 leave-confirm 的判断一致
            window.LeaveConfirm.open(link, name, event.detail === 0);
            return;
        }

        var image = target && target.closest ? target.closest('img') : null;
        if (image && editor.contains(image)) {
            event.preventDefault();
            event.stopPropagation();
            selectImage(image);
        }
    }, true);

    // 图片尺寸调节：点别处收起浮层；滚轮 / 缩放时跟着图片走
    editor.addEventListener('load', function () {
        if (selectedImage) updateImageOverlay();
    }, true);
    document.addEventListener('mousedown', function (event) {
        if (!selectedImage) return;
        if (imgToolbar.contains(event.target) || imgHandle.contains(event.target)) return;
        if (event.target.closest && event.target.closest('#editor img')) return;
        hideImageOverlay();
    }, true);
    window.addEventListener('resize', function () {
        if (selectedImage) updateImageOverlay();
    });
    window.addEventListener('scroll', function () {
        if (selectedImage) updateImageOverlay();
    }, true);

    // 标题与文章信息
    if (titleInput) {
        titleInput.addEventListener('input', function () {
            if (/[\r\n]/.test(titleInput.value)) titleInput.value = titleInput.value.replace(/[\r\n]+/g, ' ');
            autoGrowTitle();
            syncDirtyFromContent();
            updateDocumentTitle();
            updateMdPreview();
            scheduleSave();
        });
        titleInput.addEventListener('keydown', function (event) {
            if (event.key === 'Enter' && !event.isComposing) {
                event.preventDefault();
                editor.focus();
            }
        });
    }

    [postDate, postTags, postId, postPinned, postExcerpt].forEach(function (el) {
        if (!el) return;
        el.addEventListener('input', function () {
            if (el === postExcerpt) autoGrowExcerpt();
            onMetaChanged();
        });
        el.addEventListener('change', function () {
            if (el === postDate && !isValidIsoDate(postDate.value)) postDate.value = todayIso();
            onMetaChanged();
        });
    });

    [titleInput, postDate, postTags, postExcerpt].forEach(function (el) {
        if (!el) return;
        el.addEventListener('focus', function () {
            if (selectionRangeInEditor()) {
                lastRange = null;
                savedRange = null;
                ctxMenuRange = null;
            }
        });
    });

    if (postExcerpt) {
        postExcerpt.addEventListener('keydown', function (event) {
            if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) event.preventDefault();
        });
    }

    if (postId) {
        postId.addEventListener('blur', function () {
            var n = parseInt(postId.value, 10);
            if (!(n > 0)) postId.value = String(suggestNextId());
        });
    }

    // 链接弹窗
    if (linkForm) {
        linkForm.addEventListener('submit', function (event) {
            event.preventDefault();
            submitLinkDialog();
        });
    }
    if (btnLinkCancel) btnLinkCancel.addEventListener('click', closeLinkDialog);
    if (btnLinkClose) btnLinkClose.addEventListener('click', closeLinkDialog);
    if (linkDialog) {
        linkDialog.addEventListener('close', function () {
            // close 事件是异步排队的：如果用户已经马上重新打开，别再清掉新一轮的状态
            if (!linkDialog.open) resetLinkState();
        });
        linkDialog.addEventListener('cancel', function (event) {
            // Esc：不直接关，走和按钮相同的收起动画
            event.preventDefault();
            closeLinkDialog();
        });
        linkDialog.addEventListener('click', function (event) {
            if (event.target === linkDialog) closeLinkDialog();
        });
    }

    // 图片弹窗
    if (imageForm) {
        imageForm.addEventListener('submit', function (event) {
            event.preventDefault();
            submitImageDialog();
        });
    }
    if (imageAlt) imageAlt.addEventListener('input', function () {
        if (imageAlt.value !== imageAltAutoValue) imageAltAutoValue = '';
    });
    if (imageTabLocal) imageTabLocal.addEventListener('click', function () { setImageMode('local'); });
    if (imageTabLink) imageTabLink.addEventListener('click', function () {
        setImageMode('link');
        if (imageUrl) imageUrl.focus();
    });
    if (btnChooseImage && imageFile) {
        btnChooseImage.addEventListener('click', function () { imageFile.click(); });
        imageFile.addEventListener('change', function () {
            var file = imageFile.files && imageFile.files[0];
            if (file) handleImageFile(file);
        });
    }
    if (btnClearImage) {
        btnClearImage.addEventListener('click', function () {
            resetImageLocal();
            if (imageError) imageError.textContent = '';
        });
    }
    if (imageDrop) {
        ['dragenter', 'dragover'].forEach(function (name) {
            imageDrop.addEventListener(name, function (event) {
                event.preventDefault();
                imageDrop.classList.add('is-dragover');
            });
        });
        ['dragleave', 'dragend', 'drop'].forEach(function (name) {
            imageDrop.addEventListener(name, function () { imageDrop.classList.remove('is-dragover'); });
        });
        imageDrop.addEventListener('drop', function (event) {
            event.preventDefault();
            var files = event.dataTransfer && event.dataTransfer.files;
            if (files && files[0]) {
                setImageMode('local');
                if (files.length > 1 && imageError) imageError.textContent = '一次只插入一张图片，已使用第一张';
                handleImageFile(files[0]);
            }
        });
    }
    /* 文件拖到编辑区 / 页面空白处时浏览器默认会直接打开文件把编辑页顶掉：拦下来并引导到图片弹窗 */
    document.addEventListener('dragover', function (event) {
        if (event.dataTransfer && Array.prototype.indexOf.call(event.dataTransfer.types || [], 'Files') >= 0) event.preventDefault();
    });
    document.addEventListener('drop', function (event) {
        var files = event.dataTransfer && event.dataTransfer.files;
        if (!files || !files[0]) return;
        if (event.target && event.target.closest && event.target.closest('#imageDrop')) return;
        event.preventDefault();
        if (document.querySelector('dialog[open]')) return;
        openImageDialog('local');
        setImageMode('local');
        if (files.length > 1 && imageError) imageError.textContent = '一次只插入一张图片，已使用第一张';
        handleImageFile(files[0]);
    });
    if (btnImageCancel) btnImageCancel.addEventListener('click', closeImageDialog);
    if (btnImageClose) btnImageClose.addEventListener('click', closeImageDialog);
    if (imageDialog) {
        imageDialog.addEventListener('close', function () {
            if (!imageDialog.open) resetImageDialog();
        });
        imageDialog.addEventListener('cancel', function (event) {
            event.preventDefault();
            closeImageDialog();
        });
        imageDialog.addEventListener('click', function (event) {
            if (event.target === imageDialog) closeImageDialog();
        });
    }

    // 图片尺寸调节浮层
    if (imgWidthInput) {
        imgWidthInput.addEventListener('keydown', function (event) {
            if (event.key === 'Enter') {
                event.preventDefault();
                imgWidthInput.blur();
            }
        });
        imgWidthInput.addEventListener('change', function () {
            if (!selectedImage) return;
            var raw = imgWidthInput.value.trim();
            var value = parseFloat(raw);
            if (raw && isFinite(value) && value > 0) setImageWidth(selectedImage, value);
            else resetImageWidth(selectedImage);
            imgWidthInput.value = parseImageWidthPx(selectedImage) ? String(parseImageWidthPx(selectedImage)) : '';
            afterContentChange();
            updateImageOverlay();
        });
    }
    if (imgResetBtn) {
        imgResetBtn.addEventListener('click', function () {
            if (!selectedImage) return;
            resetImageWidth(selectedImage);
            afterContentChange();
            updateImageOverlay();
        });
    }
    imgHandle.addEventListener('pointerdown', function (event) {
        if (!selectedImage) return;
        event.preventDefault();
        event.stopPropagation();
        var rect = selectedImage.getBoundingClientRect();
        imgDrag = {
            startX: event.clientX,
            startWidth: rect.width,
            pointerId: event.pointerId,
            maxWidth: Math.max(120, editor.clientWidth)
        };
        try { imgHandle.setPointerCapture(event.pointerId); } catch (error) {}
        document.body.classList.add('is-img-resizing');
    });
    imgHandle.addEventListener('pointermove', function (event) {
        if (!imgDrag || !selectedImage) return;
        var next = imgDrag.startWidth + (event.clientX - imgDrag.startX);
        next = Math.max(24, Math.min(imgDrag.maxWidth, next));
        setImageWidth(selectedImage, next);
        updateImageOverlay();
    });
    function finishImageDrag() {
        if (!imgDrag) return;
        var pointerId = imgDrag.pointerId;
        imgDrag = null;
        document.body.classList.remove('is-img-resizing');
        try { imgHandle.releasePointerCapture(pointerId); } catch (error) {}
        afterContentChange();
    }
    imgHandle.addEventListener('pointerup', finishImageDrag);
    imgHandle.addEventListener('pointercancel', finishImageDrag);
    imgHandle.addEventListener('lostpointercapture', function () {
        if (imgDrag) finishImageDrag();
    });

    // 顶栏与底部按钮
    if (btnExport) btnExport.addEventListener('click', exportMarkdown);
    if (btnSubmitArticle) btnSubmitArticle.addEventListener('click', submitArticle);
    if (btnCopy) btnCopy.addEventListener('click', copyMarkdown);
    if (btnMdClose) btnMdClose.addEventListener('click', function () { toggleMdPanel(false); });

    function resetForNewDocument() {
        loadRequestId += 1;
        if (draftTimer) { clearTimeout(draftTimer); draftTimer = null; }
        if (dirtyTimer) { clearTimeout(dirtyTimer); dirtyTimer = null; }
        if (titleInput) titleInput.value = '';
        autoGrowTitle();
        hideImageOverlay();
        editor.innerHTML = '';
        resetMetaDefaults();
        extraFrontMatter = [];
        preservedStyleBlocks = [];
        currentPostFile = '';
        overwriteTrustedFile = '';
        resetTransientSelections();
        try { localStorage.removeItem(draftSlotKey()); } catch (error) {}
        updateDocumentTitle();
        updateMetaSummary();
        updateMetaExtraNotice();
        afterContentChange();
        markDocumentClean();
        resetHistory();
        resetWritingTimer(0);
        if (postsBarOpenState) loadPostsList();
        editor.focus();
        flashStatus('已新建空白文档');
    }

    if (btnNew) {
        btnNew.addEventListener('click', function () {
            if (!hasContent()) {
                resetForNewDocument();
                return;
            }
            showConfirm({
                title: '新建空白文档？',
                desc: '当前编辑的内容（含标题和文章信息）会被清空，本机草稿也会一起删掉，无法恢复。',
                okText: '清空并新建',
                cancelText: '取消',
                danger: true
            }).then(function (confirmed) {
                if (confirmed) resetForNewDocument();
            });
        });
    }

    if (btnOpen && fileInput) {
        btnOpen.addEventListener('click', function () { fileInput.click(); });
        fileInput.addEventListener('change', function () {
            var file = fileInput.files && fileInput.files[0];
            if (!file) return;
            flushPendingDirty();
            /* 没改过就直接打开；改过才弹确认，避免无谓的打断 */
            if (!dirty) {
                openMarkdownFile(file);
                fileInput.value = '';
                return;
            }
            showConfirm({
                title: '当前文章还没导出',
                desc: '打开「' + file.name + '」会替换当前编辑区的内容，这些未导出的修改会丢失。',
                okText: '放弃修改并打开',
                cancelText: '取消',
                danger: true
            }).then(function (confirmed) {
                if (confirmed) openMarkdownFile(file);
                fileInput.value = '';
            });
        });
    }

    // 文章目录（顶栏按钮展开 / 收起左侧栏；窄屏是底部面板，点遮罩或按 Esc 也能收起）
    if (btnPosts) btnPosts.addEventListener('click', togglePostsbar);
    if (btnPostsCollapse) btnPostsCollapse.addEventListener('click', function () { setPostsbarOpen(false, true); });
    if (btnPostsRefresh) btnPostsRefresh.addEventListener('click', function () { loadPostsList(); });
    if (postsBackdrop) {
        postsBackdrop.addEventListener('click', function () {
            if (isPostsSheetViewport()) setPostsbarOpen(false, true);
        });
    }
    document.addEventListener('keydown', function (event) {
        if (!postsBarOpenState || !isPostsSheetViewport()) return;
        if (document.querySelector('dialog[open]')) return;
        if (event.key === 'Tab') {
            if (!postsBar) return;
            var focusables = Array.prototype.slice.call(postsBar.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'))
                .filter(function (el) { return el.offsetParent !== null || el === postsBar; });
            if (!focusables.length) return;
            var first = focusables[0];
            var last = focusables[focusables.length - 1];
            var active = document.activeElement;
            if (!postsBar.contains(active)) {
                event.preventDefault();
                first.focus({ preventScroll: true });
            } else if (event.shiftKey && active === first) {
                event.preventDefault();
                last.focus({ preventScroll: true });
            } else if (!event.shiftKey && active === last) {
                event.preventDefault();
                first.focus({ preventScroll: true });
            }
            return;
        }
        if (event.key !== 'Escape') return;
        setPostsbarOpen(false, true);
    });
    window.addEventListener('resize', function () {
        updatePostsbarTop();
        handlePostsViewportChange();
    });

    // 站内确认弹窗
    if (confirmDialog) {
        if (btnConfirmOk) btnConfirmOk.addEventListener('click', function () { settleConfirm(true); });
        if (btnConfirmCancel) btnConfirmCancel.addEventListener('click', function () { settleConfirm(false); });
        confirmDialog.addEventListener('click', function (event) {
            if (event.target === confirmDialog) settleConfirm(false);
        });
        confirmDialog.addEventListener('cancel', function (event) {
            event.preventDefault();
            settleConfirm(false);
        });
    }

    if (btnTheme) {
        btnTheme.addEventListener('click', function () {
            var root = document.documentElement;
            var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
            root.setAttribute('data-theme', next);
            try { localStorage.setItem('annie-theme', next); } catch (error) {}
            updateThemeButton();
        });
    }

    function updateThemeButton() {
        if (!btnTheme) return;
        var dark = document.documentElement.getAttribute('data-theme') === 'dark';
        var label = dark ? '切换到浅色模式' : '切换到深色模式';
        btnTheme.setAttribute('aria-label', label);
        btnTheme.setAttribute('title', label);
    }

    // 鼠标 / 触摸操作后隐藏焦点光圈（Chrome 对 select 和复选框容器也会触发 focus-visible /
    // focus-within）；用 Tab 键盘导航时再恢复，键盘用户仍有聚焦提示
    document.addEventListener('pointerdown', function () {
        document.documentElement.classList.add('is-pointer-input');
    }, true);
    document.addEventListener('keydown', function (event) {
        if (event.key === 'Tab') document.documentElement.classList.remove('is-pointer-input');
    }, true);

    function isExternalTextEntry(target) {
        var el = target && target.nodeType === 1 ? target : (target && target.parentElement);
        if (!el || el === editor || editor.contains(el)) return false;
        var tag = el.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
    }

    function hasOpenModalDialog() {
        return Boolean(document.querySelector('dialog[open]'));
    }

    // 快捷键：Ctrl/Cmd+K 插链接，Ctrl/Cmd+S 导出 .md，Ctrl/Cmd+] / [ 增大 / 减小字号，Ctrl/Cmd+Z 撤销
    document.addEventListener('keydown', function (event) {
        if (event.isComposing || event.keyCode === 229) return;
        if (event.key === 'Escape' && activePopover) {
            event.preventDefault();
            closePopover();
            return;
        }
        if (event.key === 'Escape' && mdPanel && !mdPanel.hidden && !hasOpenModalDialog() && !(ctxMenu && ctxMenu.classList.contains('is-open'))) {
            event.preventDefault();
            toggleMdPanel(false);
            return;
        }
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
        var key = event.key.toLowerCase();
        if (isExternalTextEntry(event.target) || hasOpenModalDialog()) return;
        var inEditorContext = Boolean(selectionRangeInEditor()) || document.activeElement === editor || document.activeElement === document.body;
        if (key === 'z' && inEditorContext) {
            event.preventDefault();
            if (event.shiftKey) historyRedo();
            else historyUndo();
            return;
        }
        if (key === 'y' && inEditorContext) {
            event.preventDefault();
            historyRedo();
            return;
        }
        if (key === 'k') {
            if (linkDialog && linkDialog.open) return;
            event.preventDefault();
            openLinkDialog();
        } else if (key === 's') {
            event.preventDefault();
            exportMarkdown();
        } else if (key === ']' || key === '[') {
            event.preventDefault();
            stepFontSize(key === ']' ? 1 : -1);
        }
    });

    // 离开页面前把防抖中的草稿落盘
    window.addEventListener('beforeunload', function () {
        if (draftTimer) saveDraft();
    });
    document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'hidden') {
            flushWritingSegment();
            writingSegmentStart = null;
            if (draftTimer) saveDraft();
        } else if (writingSegmentStart == null) {
            writingSegmentStart = Date.now();
        }
    });

    /* ==================== 编辑器专属右键菜单 ====================
       复用站内 .ctx-menu / .post-menu-item 外观（css/style.css），只在编辑器页出现：
       · 正文区：选中文字时顶部多一块文字格式面板（加粗 / 斜体 / 下划线 / 删除线 /
         行内代码 / 清除格式 / 增大减小字号 / 文字颜色 / 文字高光，对齐工具栏的字体与颜色组）
         + 剪切 / 复制 / 粘贴（纯文本）/ 全选编辑区 / 插入链接 / 插入图片 / 复制导出 Markdown
       · 页面空白处：导出 .md / 复制 Markdown / Markdown 源码 / 切换深浅色 / 回到顶部
       输入框、下拉框、原生弹窗内部仍用浏览器自带菜单（粘贴、拼写检查更顺手）。 */

    function ensureEditorContextMenu() {
        if (ctxMenu) return ctxMenu;
        ctxMenu = document.createElement('div');
        ctxMenu.className = 'ctx-menu ed-ctx';
        ctxMenu.id = 'edContextMenu';
        ctxMenu.setAttribute('role', 'menu');
        ctxMenu.setAttribute('aria-label', '编辑器菜单');
        ctxMenu.tabIndex = -1;
        ctxMenu.inert = true;
        document.body.appendChild(ctxMenu);
        return ctxMenu;
    }

    function makeContextMenuItem(label, icon, action, disabled) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'post-menu-item';
        button.setAttribute('role', 'menuitem');
        button.tabIndex = -1;
        button.disabled = Boolean(disabled);
        var iconEl = document.createElement('i');
        iconEl.className = 'ri ' + icon;
        iconEl.setAttribute('aria-hidden', 'true');
        button.appendChild(iconEl);
        button.appendChild(document.createTextNode(label));
        button.addEventListener('click', function (event) {
            event.preventDefault();
            event.stopPropagation();
            if (button.disabled) return;
            closeEditorContextMenu();
            action();
        });
        return button;
    }

    function addContextMenuSeparator(container) {
        var sep = document.createElement('div');
        sep.className = 'ed-ctx-sep';
        sep.setAttribute('role', 'separator');
        container.appendChild(sep);
    }

    function closeEditorContextMenu(restoreFocus) {
        if (!ctxMenu || !ctxMenu.classList.contains('is-open')) return;
        ctxMenu.classList.remove('is-open');
        ctxMenu.inert = true;
        if (restoreFocus && ctxMenuReturnFocus && document.contains(ctxMenuReturnFocus)) {
            try { ctxMenuReturnFocus.focus({ preventScroll: true }); } catch (error) {}
        }
        ctxMenuReturnFocus = null;
    }

    function focusContextMenuItem(delta) {
        var enabled = ctxMenuItems.filter(function (item) { return !item.disabled; });
        if (!enabled.length) return;
        var index = enabled.indexOf(document.activeElement);
        var next;
        if (index < 0) next = delta > 0 ? 0 : enabled.length - 1;
        else next = (index + delta + enabled.length) % enabled.length;
        try { enabled[next].focus({ preventScroll: true }); } catch (error) {}
    }

    function restoreContextRange(range) {
        var target = range || ctxMenuRange;
        if (!target) return false;
        lastRange = target.cloneRange();
        try {
            editor.focus();
            var sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(target.cloneRange());
        } catch (error) {}
        return true;
    }

    function copyEditorSelection(cut) {
        if (!ctxMenuRange) return;
        var text = ctxMenuRange.toString();
        if (!text) return;
        var range = ctxMenuRange.cloneRange();
        function done() {
            if (cut) {
                try { range.deleteContents(); } catch (error) {}
                var sel = window.getSelection();
                if (sel) { sel.removeAllRanges(); sel.addRange(range); }
                lastRange = range.cloneRange();
                afterContentChange();
                showToast('已剪切选中文字', '', false);
            } else {
                showToast('已复制选中文字', '', false);
            }
        }
        function fallback() {
            restoreContextRange();
            var ok = false;
            try { ok = document.execCommand(cut ? 'cut' : 'copy'); } catch (error) {}
            if (ok) {
                if (cut) { rememberSelection(); afterContentChange(); }
                showToast(cut ? '已剪切选中文字' : '已复制选中文字', '', false);
            } else {
                showToast(cut ? '剪切失败' : '复制失败', '浏览器没有允许操作剪贴板，请用快捷键 ' + (cut ? 'Ctrl+X' : 'Ctrl+C'), true);
            }
        }
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function' && window.isSecureContext) {
            navigator.clipboard.writeText(text).then(done, fallback);
        } else {
            fallback();
        }
    }

    function pastePlainTextFromClipboard() {
        if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
            showToast('无法读取剪贴板', '请按 Ctrl+V 粘贴', true);
            return;
        }
        var savedRange = ctxMenuRange ? ctxMenuRange.cloneRange() : null;
        navigator.clipboard.readText().then(function (text) {
            restoreContextRange(savedRange);
            insertPlainTextAtSelection(text || '');
        }, function () {
            showToast('无法读取剪贴板', '浏览器没有允许读取剪贴板，请按 Ctrl+V 粘贴', true);
        });
    }

    function selectAllEditorContent() {
        editor.focus();
        var range = document.createRange();
        range.selectNodeContents(editor);
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        lastRange = range.cloneRange();
        refreshToolbar();
    }

    /* ---------- 右键点在链接上用的几个动作 ---------- */

    function editLinkFromMenu(anchor) {
        if (!anchor || !editor.contains(anchor)) return;
        // 选中整个链接文字再开弹窗：openLinkDialog 会认出选区在 <a> 里，直接进「编辑链接」
        editor.focus();
        var range = document.createRange();
        range.selectNodeContents(anchor);
        var sel = window.getSelection();
        if (sel) {
            sel.removeAllRanges();
            sel.addRange(range);
        }
        lastRange = range.cloneRange();
        openLinkDialog();
    }

    function removeLinkFromMenu(anchor) {
        if (!anchor || !editor.contains(anchor)) return;
        unwrapElement(anchor);
        editor.focus();
        afterContentChange();
        showToast('已取消链接', '', false);
    }

    function copyLinkAddress(anchor) {
        if (!anchor) return;
        var href = anchor.getAttribute('href') || '';
        if (!href) return;
        var absolute = href;
        try { absolute = new URL(href, window.location.href).href; } catch (error) {}
        function done() {
            var shown = absolute.length > 64 ? absolute.slice(0, 63) + '…' : absolute;
            showToast('已复制链接地址', shown, false);
        }
        function fallback() {
            var area = document.createElement('textarea');
            area.value = absolute;
            area.setAttribute('readonly', '');
            area.style.position = 'fixed';
            area.style.top = '-1000px';
            area.style.opacity = '0';
            document.body.appendChild(area);
            area.select();
            var ok = false;
            try { ok = document.execCommand('copy'); } catch (error) {}
            area.remove();
            if (ok) done();
            else showToast('复制失败', '浏览器没有允许操作剪贴板，请手动复制链接地址', true);
        }
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function' && window.isSecureContext) {
            navigator.clipboard.writeText(absolute).then(done, fallback);
        } else {
            fallback();
        }
    }

    /* ---------- 选中文字时的文字格式面板（右键菜单顶部，对齐工具栏「字体 / 颜色」组） ---------- */

    function openPopoverAtRect(kind, rect) {
        /* 右键菜单点颜色时菜单已收起，用点之前量到的格子位置当锚点 */
        openPopover(kind, {
            getBoundingClientRect: function () { return rect; },
            setAttribute: function () {}
        });
    }

    function applyContextFormat(rect, command) {
        if (command === 'color' || command === 'highlight') {
            openPopoverAtRect(command === 'color' ? 'textColor' : 'highlight', rect);
            return;
        }
        if (command === 'inlineCode') {
            toggleInlineCode();
            return;
        }
        if (command === 'clearFormat') {
            runCommand('removeFormat');
            runFormatBlock('p');
            return;
        }
        if (command === 'fontSizeUp') {
            stepFontSize(1);
            return;
        }
        if (command === 'fontSizeDown') {
            stepFontSize(-1);
            return;
        }
        runCommand(command);
    }

    function buildContextFormatPanel() {
        var panel = document.createElement('div');
        panel.className = 'ed-ctx-fmt';
        panel.setAttribute('role', 'group');
        panel.setAttribute('aria-label', '文字格式');

        function addButton(command, caption, title, ariaLabel, buildIcon) {
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'ed-ctx-fmt-btn';
            button.tabIndex = -1;
            button.setAttribute('role', 'menuitem');
            button.title = title;
            button.setAttribute('aria-label', ariaLabel);
            var icon = document.createElement('span');
            icon.className = 'ed-ctx-fmt-ic';
            icon.setAttribute('aria-hidden', 'true');
            buildIcon(icon);
            button.appendChild(icon);
            var cap = document.createElement('span');
            cap.className = 'ed-ctx-fmt-cap';
            cap.textContent = caption;
            button.appendChild(cap);
            button.addEventListener('click', function (event) {
                event.preventDefault();
                event.stopPropagation();
                var rect = button.getBoundingClientRect();
                closeEditorContextMenu();
                restoreContextRange();
                applyContextFormat(rect, command);
            });
            panel.appendChild(button);
        }

        function addGlyph(className, text) {
            return function (icon) {
                var span = document.createElement('span');
                span.className = 'ed-glyph ' + className;
                span.textContent = text;
                icon.appendChild(span);
            };
        }

        function addColorBar(icon, wrap, color) {
            var bar = document.createElement('span');
            bar.className = 'ed-color-bar';
            bar.style.background = color;
            wrap.appendChild(bar);
            icon.appendChild(wrap);
        }

        addButton('bold', '加粗', '加粗 (Ctrl+B)', '加粗', addGlyph('ed-glyph-bold', 'B'));
        addButton('italic', '斜体', '斜体 (Ctrl+I)', '斜体', addGlyph('ed-glyph-italic', 'I'));
        addButton('underline', '下划线', '下划线 (Ctrl+U)', '下划线', addGlyph('ed-glyph-underline', 'U'));
        addButton('strikeThrough', '删除线', '删除线', '删除线', addGlyph('ed-glyph-strike', 'S'));
        addButton('inlineCode', '行内代码', '行内代码', '行内代码', addGlyph('ed-glyph-code', '</>'));
        addButton('clearFormat', '清除格式', '清除格式（加粗 / 颜色 / 字号等，不删链接文字）', '清除格式', addGlyph('ed-glyph-clear', 'Tx'));
        addButton('fontSizeUp', '增大字号', '增大字号（Ctrl + ]）', '增大字号', function (icon) {
            var span = document.createElement('span');
            span.className = 'ed-glyph ed-glyph-size';
            span.innerHTML = 'A<svg viewBox="0 0 8 8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.6 5.1 4 2.7l2.4 2.4"/></svg>';
            icon.appendChild(span);
        });
        addButton('fontSizeDown', '减小字号', '减小字号（Ctrl + [）', '减小字号', function (icon) {
            var span = document.createElement('span');
            span.className = 'ed-glyph ed-glyph-size';
            span.innerHTML = 'A<svg viewBox="0 0 8 8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.6 2.9 4 5.3l2.4-2.4"/></svg>';
            icon.appendChild(span);
        });
        addButton('color', '文字颜色', '文字颜色（打开调色板）', '文字颜色', function (icon) {
            var current = ctxMenuRange ? closestStyledValue(ctxMenuRange.startContainer, 'color') : '';
            var wrap = document.createElement('span');
            wrap.className = 'ed-color-icon';
            wrap.textContent = 'A';
            addColorBar(icon, wrap, current || lastTextColor);
        });
        addButton('highlight', '文字高光', '文字高光（打开调色板）', '文字高光', function (icon) {
            var current = ctxMenuRange ? closestStyledValue(ctxMenuRange.startContainer, 'background-color') : '';
            var wrap = document.createElement('span');
            wrap.className = 'ed-color-icon';
            wrap.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.6 2.2l3.2 3.2-6.6 6.6-3.6.4.4-3.6 6.6-6.6Z"/><path d="M9.2 3.6l3.2 3.2"/></svg>';
            addColorBar(icon, wrap, current || lastHighlight);
        });
        return panel;
    }

    function buildEditorContextItems(container, inEditor) {
        if (inEditor) {
            var hasSelection = Boolean(ctxMenuRange && !ctxMenuRange.collapsed && ctxMenuRange.toString().trim());
            /* 选中文字时：最上面加文字格式面板（和工具栏的字体 / 颜色组同一套操作） */
            if (hasSelection) {
                container.appendChild(buildContextFormatPanel());
                addContextMenuSeparator(container);
            }
            /* 右键点在链接上：把和这个链接直接相关的操作提到最上面 */
            var anchor = ctxMenuLink && editor.contains(ctxMenuLink) ? ctxMenuLink : null;
            if (anchor) {
                container.appendChild(makeContextMenuItem('编辑链接…', 'ri-link', function () {
                    editLinkFromMenu(anchor);
                }, false));
                container.appendChild(makeContextMenuItem('复制链接地址', 'ri-file-copy-line', function () {
                    copyLinkAddress(anchor);
                }, false));
                container.appendChild(makeContextMenuItem('取消链接', 'ri-close-line', function () {
                    removeLinkFromMenu(anchor);
                }, false));
                addContextMenuSeparator(container);
            }
            container.appendChild(makeContextMenuItem('剪切', 'ri-scissors-cut-line', function () { copyEditorSelection(true); }, !hasSelection));
            container.appendChild(makeContextMenuItem('复制', 'ri-file-copy-line', function () { copyEditorSelection(false); }, !hasSelection));
            container.appendChild(makeContextMenuItem('粘贴（纯文本）', 'ri-clipboard-line', pastePlainTextFromClipboard, false));
            container.appendChild(makeContextMenuItem('全选编辑区', 'ri-checkbox-circle-line', selectAllEditorContent, false));
            addContextMenuSeparator(container);
            container.appendChild(makeContextMenuItem('插入链接…', 'ri-link', function () {
                restoreContextRange();
                openLinkDialog();
            }, false));
            container.appendChild(makeContextMenuItem('插入图片…', 'ri-image-line', function () {
                restoreContextRange();
                openImageDialog('local');
            }, false));
            addContextMenuSeparator(container);
            container.appendChild(makeContextMenuItem('复制 Markdown', 'ri-file-copy-line', copyMarkdown, false));
            container.appendChild(makeContextMenuItem('导出 .md', 'ri-download-2-line', exportMarkdown, false));
            return;
        }
        container.appendChild(makeContextMenuItem('导出 .md', 'ri-download-2-line', exportMarkdown, false));
        container.appendChild(makeContextMenuItem('复制 Markdown', 'ri-file-copy-line', copyMarkdown, false));
        var mdOpen = mdPanel && !mdPanel.hidden;
        container.appendChild(makeContextMenuItem(mdOpen ? '收起 Markdown 源码' : '查看 Markdown 源码', 'ri-code-s-slash-line', function () {
            toggleMdPanel();
        }, false));
        var dark = document.documentElement.getAttribute('data-theme') === 'dark';
        container.appendChild(makeContextMenuItem(dark ? '切换到浅色模式' : '切换到深色模式', dark ? 'ri-sun-line' : 'ri-moon-line', function () {
            if (btnTheme) btnTheme.click();
        }, false));
        container.appendChild(makeContextMenuItem('回到顶部', 'ri-arrow-up-line', function () {
            window.scrollTo(0, 0);
        }, false));
    }

    function openEditorContextMenu(x, y, inEditor, byKeyboard) {
        ensureEditorContextMenu();
        ctxMenu.classList.remove('is-open');
        ctxMenu.replaceChildren();
        buildEditorContextItems(ctxMenu, inEditor);
        ctxMenuItems = Array.prototype.slice.call(ctxMenu.querySelectorAll('.post-menu-item, .ed-ctx-fmt-btn'));
        ctxMenu.inert = false;

        ctxMenu.style.left = '0px';
        ctxMenu.style.top = '0px';
        var width = ctxMenu.offsetWidth;
        var height = ctxMenu.offsetHeight;
        var view = visibleViewport();
        var left = x + 2;
        var top = y + 2;
        var flipX = false;
        var flipY = false;
        var margin = 8;
        if (left + width > view.left + view.width - margin) { left = x - width - 2; flipX = true; }
        if (top + height > view.top + view.height - margin) { top = y - height - 2; flipY = true; }
        left = Math.max(view.left + margin, Math.min(left, view.left + view.width - width - margin));
        top = Math.max(view.top + margin, Math.min(top, view.top + view.height - height - margin));
        ctxMenu.style.left = Math.round(left) + 'px';
        ctxMenu.style.top = Math.round(top) + 'px';
        ctxMenu.style.transformOrigin = (flipX ? 'right' : 'left') + ' ' + (flipY ? 'bottom' : 'top');
        ctxMenu.style.setProperty('--ctx-shift', (flipY ? 4 : -4) + 'px');

        ctxMenuReturnFocus = byKeyboard && document.activeElement instanceof HTMLElement ? document.activeElement : null;
        ctxMenuOpenedByKeyboard = Boolean(byKeyboard);
        void ctxMenu.offsetWidth;
        ctxMenu.classList.add('is-open');
        try { ctxMenu.focus({ preventScroll: true }); } catch (error) {}
        if (byKeyboard) focusContextMenuItem(1);
    }

    document.addEventListener('contextmenu', function (event) {
        if (event.defaultPrevented || event.shiftKey) return;
        var target = event.target;
        if (!(target instanceof Element)) return;
        if (ctxMenu && ctxMenu.contains(target)) return;
        // 弹窗里保留浏览器原生菜单；输入框 / 文本域 / 下拉框也放行（拼写检查、粘贴更顺手）
        if (document.querySelector('.ed-dialog[open]')) return;
        if (target.closest('input, textarea, select')) return;

        var inEditor = Boolean(target.closest('#editor'));
        if (inEditor) {
            // 右键没点在选区上时，浏览器通常已经把光标挪到点击处；没有编辑区选区就按坐标补一个
            var sel = window.getSelection();
            if (!selectionRangeInEditor()) {
                var pointRange = null;
                if (document.caretRangeFromPoint) pointRange = document.caretRangeFromPoint(event.clientX, event.clientY);
                else if (document.caretPositionFromPoint) {
                    var pos = document.caretPositionFromPoint(event.clientX, event.clientY);
                    if (pos && pos.offsetNode) {
                        pointRange = document.createRange();
                        pointRange.setStart(pos.offsetNode, pos.offset);
                        pointRange.collapse(true);
                    }
                }
                if (pointRange && editor.contains(pointRange.startContainer) && sel) {
                    sel.removeAllRanges();
                    sel.addRange(pointRange);
                }
            }
            var range = selectionRangeInEditor();
            ctxMenuRange = range ? range.cloneRange() : null;
            var anchorTarget = target.closest('a[href]');
            ctxMenuLink = (anchorTarget && editor.contains(anchorTarget)) ? anchorTarget : null;
            rememberSelection();
        } else {
            ctxMenuRange = null;
            ctxMenuLink = null;
        }

        event.preventDefault();
        var x = event.clientX;
        var y = event.clientY;
        var emptyPoint = (x === 0 && y === 0);
        var byKeyboard = emptyPoint && event.button === 0 && !(ctxMenuRange && !ctxMenuRange.collapsed);
        if (byKeyboard) {
            var rect = target.getBoundingClientRect();
            x = rect.left + Math.min(24, rect.width / 2);
            y = rect.top + Math.min(18, rect.height / 2);
        } else if (emptyPoint && ctxMenuRange) {
            // 移动端长按偶尔给 0,0：退回到选区位置，别把菜单弹到屏幕左上角
            var selRect = ctxMenuRange.getBoundingClientRect();
            x = selRect.left + Math.min(24, Math.max(1, selRect.width / 2));
            y = selRect.top + Math.min(18, Math.max(1, selRect.height / 2));
        }
        openEditorContextMenu(x, y, inEditor, byKeyboard);
    }, true);

    document.addEventListener('mousedown', function (event) {
        if (ctxMenu && ctxMenu.classList.contains('is-open') && !ctxMenu.contains(event.target)) {
            closeEditorContextMenu();
        }
    }, true);

    document.addEventListener('keydown', function (event) {
        if (!ctxMenu || !ctxMenu.classList.contains('is-open')) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            closeEditorContextMenu(true);
            return;
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            event.stopPropagation();
            focusContextMenuItem(event.key === 'ArrowDown' ? 1 : -1);
            return;
        }
        if (event.key === 'Tab') {
            event.preventDefault();
            event.stopPropagation();
            closeEditorContextMenu(true);
        }
    }, true);

    window.addEventListener('scroll', function () { closeEditorContextMenu(); }, true);
    window.addEventListener('resize', function () {
        closeEditorContextMenu();
        syncViewportVars();
        closePopover();
        autoGrowTitle();
        autoGrowExcerpt();
        if (selectedImage) updateImageOverlay();
    });
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', function () {
            syncViewportVars();
            closePopover();
            if (selectedImage) updateImageOverlay();
        });
        window.visualViewport.addEventListener('scroll', syncViewportVars);
    }

    /* ==================== 初始化 ==================== */

    buildSwatches(textColorGrid, TEXT_COLORS, 'textColor');
    buildSwatches(highlightGrid, HIGHLIGHT_COLORS, 'highlight');

    if (toastClose) toastClose.addEventListener('click', hideToast);

    updateThemeButton();
    resetMetaDefaults();
    editorServerReady = detectEditorServer();

    var restored = restoreDraft();
    if (!restored) resetWritingTimer(0);
    autoGrowTitle();
    autoGrowExcerpt();
    if (restored) {
        /* 恢复草稿说明有未导出的修改：不能当干净基线，否则切文章 / 打开文件会不确认直接覆盖 */
        cleanSnapshot = null;
        cleanMeta = null;
        cleanBlocks = [];
        setDirty(true);
    } else {
        markDocumentClean();
    }
    resetHistory();
    syncSubmitButtonTitle();
    updateDocumentTitle();
    updateMetaSummary();
    updateMetaExtraNotice();
    syncViewportVars();
    syncEmpty();
    updateCount();
    refreshToolbar();
    if (restored) {
        var restoredTime = restoredSavedAt ? new Date(restoredSavedAt) : new Date();
        setStatus('已恢复上次未导出的草稿（' + restoredTime.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) + '），尚未导出');
        statusEl.classList.add('is-temp');
        clearTimeout(statusTimer);
        statusTimer = setTimeout(function () {
            statusTimer = null;
            statusEl.classList.remove('is-error', 'is-temp');
            statusEl.textContent = BASE_STATUS;
        }, 3600);
    }

    /* 目录：桌面端默认展开（只有桌面端手动收起才记 localStorage v2）；窄屏底部面板每次进入都默认收起 */
    postsViewportIsSheet = isPostsSheetViewport();
    desktopPostsbarOpen = postsBarStoredPref() !== 'closed';
    postsSheetOpen = false;
    postsBarOpenState = isPostsbarOpen();
    if (postsBarOpenState) {
        setPostsbarOpen(true, false);
    } else {
        applyPostsbarCollapsed(true);
    }
    updatePostsbarTop();
    editorServerReady.then(function () {
        /* 检测完本地接口：不是本地预览、桌面端也没手动展开过 → 收起左栏，别留一块空面板 */
        if (!postsApiAvailable() && postsBarStoredPref() === null && !isPostsSheetViewport()) {
            desktopPostsbarOpen = false;
            postsBarOpenState = false;
            applyPostsbarCollapsed(true);
        }
    });
})();
