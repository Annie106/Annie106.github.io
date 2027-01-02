/* ==================== 桌面端右键菜单 ====================
   桌面端右键不再交给浏览器，换成站内自己做的一层浮层。形状、配色、动效都
   对齐卡片右上角的三点菜单（css/style.css 里的 .post-menu）：
   同一组 --menu-* 配色令牌、同样的 14px 圆角和三层的 --menu-shadow、
   同样的「淡入 + 轻微位移」曲线，菜单项直接复用 .post-menu-item 的样式，
   所以两边永远不会长歪。

   为什么不用原生菜单：它的字体、圆角、投影跟站点无关，深色模式下还会突然
   弹出一块纯亮（或纯黑）的面板，和整站的灰阶对不上。

   什么时候放行给浏览器 —— 别让「接管右键」变成「什么都右键不了」：
     · 下拉框 / 媒体控件   —— 选项列表、播放控制是浏览器原生的
     · 按住 Shift            —— 紧急逃生口（和不少站点、IDE 的习惯一致），
                               输入框里要拼写检查 / 系统菜单也走这里
     · 触屏设备              —— 长按菜单里还有「选择文字 / 分享」，换掉更差
     · 提示条 / 外链确认这类浮层内部 —— 层级和焦点都是它们自己的

   搜索面板也接管（以前放行）：它虽然模态，但在桌面上右键仍然该弹站内菜单，
   否则同一块页面会出现两套外观。面板里按位置给对应动作（见 buildSearchMenu）。

   可输入区域（input / textarea / contenteditable）也接管：给「剪切 / 复制 /
   粘贴 / 全选」这一组和原生对等的编辑动作（见 buildEditableMenu）。
   以前这里整体放行给浏览器，反馈页的输入框右键会弹出和整站两套的原生面板。

   内容按右键点到的位置变：
     · 可输入区域 → 剪切 / 复制 / 粘贴 / 全选
     · 选中了文字 → 复制选中文字 / 复制本页链接
     · 文章卡片   → 打开文章 / 在新标签页打开 / 复制文章链接
     · 歌单一行   → 播放这首 / 复制歌名
     · 链接       → 在新标签页打开 / 复制链接地址
     · 两侧信息卡 → 按卡片给专属操作（天气刷新/复制/换位置/网络重定位、折腾全部/复制、
                    最近更新打开/新标签打开/复制链接、今日一句换一句/复制、小站归档/复制、
                    标签总览/复制；右键某个标签还多「打开 / 复制标签链接」）
     · 图片       → 查看原图（当前页放大；外面包着链接就多一项「复制链接地址」）
     · 音乐播放器 → 打开播放页面 / 复制本页链接 / 站内搜索 / 回到顶部 / 切换主题
                     （右键封面再多一项「查看原图」）
     · 播放页     → 关闭播放页 / 复制歌曲信息 / 复制本页链接 / 切换主题
     · 搜索面板   → 搜索结果 / 最近更新：打开文章 / 在新标签页打开 / 复制文章链接；
                     标签：按这个标签搜索 / 复制标签名；历史与建议词：再搜一次 / 复制关键词；
                     快速前往：前往对应视图；面板空白与背板：关闭搜索 / 复制本页链接 / 切换主题
     · 文章页     → 返回 / 复制本页链接 / 站内搜索 / 回到顶部 / 切换主题
     · 其它空白处 → 复制本页链接 / 站内搜索 / 回到顶部 / 切换主题
*/
(function () {
    'use strict';

    /* 只在「有精确指针 + 能悬停」的设备上接管。触屏（含手机、平板）连
       contextmenu 事件都不一定会发，长按还会弹系统菜单，接管只会更差。 */
    const FINE_POINTER = window.matchMedia('(hover: hover) and (pointer: fine)');

    const MARGIN = 8;   // 菜单离视口边缘的最小距离
    const GAP = 2;      // 光标到菜单左上角的距离（贴太紧会像粘在指针上）

    /* 这些地方右键交给浏览器。下拉框和**带原生 controls 的**媒体控件原样放行
       （选项列表、浏览器播放条是原生的）；不带 controls 的自定义播放器（电影模块
       的 video 占满整个舞台）照常被站内菜单接管 —— 否则右键电影画面只会弹浏览器菜单。
       输入框 / 文本域 / contenteditable **不**在这里 —— 它们有自己的编辑菜单，
       见下面的 buildEditableMenu。搜索面板**也不**在这里 —— 它虽然模态，但搜索
       结果 / 标签 / 历史词 / 空白处都要弹站内菜单，见 buildSearchMenu。
       播放页（#mpModal）和歌单**不**在这里：它们有自己的一套菜单，
       见 buildMenu 里的 player / .mt-row 分支。
       元旦弹窗（.ny-popup）**不**在这里：它不像 .leave-confirm 那种一闪而过的
       确认框，里面的站内菜单要接管 —— 菜单已置顶（.ctx-menu z-index 3000）
       压过弹窗（2000），右键照样弹得出来、也点得到。 */
    const SKIP_SELECTOR = [
        'select', 'video[controls]', 'audio[controls]',
        '#siteToast', '.leave-confirm', '.ctx-viewer',
    ].join(', ');

    let menu = null;          // 懒创建，整个页面只有这一个节点
    let items = [];           // 当前菜单项，键盘上下移动用
    let openedByKeyboard = false;
    let restoreFocusTo = null;
    /* 在播放页里打开时，焦点原本属于那个对话框；菜单收起后要还回去，
       否则 Tab 顺序会跑到背板背后的页面里 */
    let restoreToPanel = null;
    /* 右键点中的那一块（歌单行 / 播放器卡片），菜单开着期间给它挂
       .is-ctx-target，CSS 据此复刻它的 :hover 外观 */
    let ctxTarget = null;

    /* 「查看原图」只给**正文里的图**。头像、站名、音乐封面这些是界面的一部分：
       放大看没有意义，而且会把本该属于页面 / 播放器的菜单顶掉。
       正文容器：文章视图（.article-content）、百度那篇（.baidu-article）、
       归宿照片（.manor-article）、操作指南（.guide-content）。 */
    const CONTENT_IMAGE_ROOT = '.article-content, .baidu-article, .manor-article, .guide-content';

    /* 右键命中的那一块：先认「整块可点」的容器，再退回最近的链接 / 按钮。
       顺序不能反 —— 卡片里的三点按钮会先命中 button，那样整张卡片就不会
       像悬停时那样抬起来（.task:hover 本来就包含「悬停在按钮上」）。 */
    const CTX_TARGET_BLOCK = [
        '.task', '.mt-row', '.music-entry', '.tl-post',
        '.tweak-card', '.tweak-entry', '.tag-post-item', '.tag-landing-item',
        '.back-link',
    ].join(', ');
    const CTX_TARGET_CONTROL = 'a, button';

    /* 鼠标一移到菜单上，原来那一块的 :hover 就没了 —— 菜单会像是悬空的，
       看不出自己要对谁下手。所以右键时把命中的那块标出来，CSS 里每条
       :hover 规则都写成 :is(:hover, .is-ctx-target)，把悬停外观钉住；
       收起时摘掉（那时指针在哪儿，:hover 自己会接管）。 */
    function setCtxTarget(target) {
        clearCtxTarget();
        const hit = target.closest(CTX_TARGET_BLOCK) || target.closest(CTX_TARGET_CONTROL);
        if (!hit) return;
        hit.classList.add('is-ctx-target');
        ctxTarget = hit;
    }

    function clearCtxTarget() {
        if (!ctxTarget) return;
        ctxTarget.classList.remove('is-ctx-target');
        ctxTarget = null;
    }

    function ensureMenu() {
        if (menu) return menu;
        menu = document.createElement('div');
        menu.className = 'ctx-menu';
        menu.id = 'siteContextMenu';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', '页面菜单');
        /* 面板自己可聚焦：右键打开时焦点给它（键盘能直接接管），
           鼠标打开时又不至于让某一项亮着高亮 —— 和播放浮层的做法一致。 */
        menu.tabIndex = -1;
        menu.inert = true;
        document.body.appendChild(menu);
        return menu;
    }

    function hasSelection() {
        const selection = window.getSelection();
        return !!(selection && !selection.isCollapsed && String(selection).trim());
    }

    /* ---------------- 可输入区域：接管编辑动作 ----------------
       输入框 / 文本域 / contenteditable 不再整体放行给浏览器原生菜单：
       原生面板的字体、圆角、配色跟站点无关，深色下还会弹出一块纯亮。
       这里给一组对等的编辑动作（剪切 / 复制 / 粘贴 / 全选）。
       ⚠️ open() 会把焦点挪到菜单上（Esc / 方向键要能接管），所以打开那一刻
       先把字段和选区记成快照，动作执行前再还原 —— 不然「粘贴」会落错位置、
       「全选」也针对不到输入框。 */
    const EDITABLE_SELECTOR = [
        'textarea',
        /* 单行文本类 input；勾选框 / 单选 / 滑块 / 按钮这些不算可输入 */
        'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"])' +
            ':not([type="submit"]):not([type="button"]):not([type="reset"])' +
            ':not([type="image"]):not([type="file"]):not([type="range"]):not([type="color"])',
        '[contenteditable]:not([contenteditable="false"])',
    ].join(', ');

    function snapshotEditable(field) {
        const canEdit = field.readOnly !== true;
        if (field.isContentEditable) {
            const selection = window.getSelection();
            let range = null;
            if (selection && selection.rangeCount && !selection.isCollapsed
                && field.contains(selection.getRangeAt(0).commonAncestorContainer)) {
                range = selection.getRangeAt(0).cloneRange();
            }
            const text = field.textContent || '';
            return {
                field: field,
                canEdit: canEdit,
                known: true,
                range: range,
                hasSelection: !!range,
                selectedText: range ? String(range) : '',
                hasContent: text.length > 0,
            };
        }
        const value = field.value == null ? '' : String(field.value);
        let start = null;
        let end = null;
        try {
            start = field.selectionStart;
            end = field.selectionEnd;
        } catch (e) {}
        if (typeof start === 'number' && typeof end === 'number') {
            return {
                field: field,
                canEdit: canEdit,
                known: true,
                start: start,
                end: end,
                hasSelection: end > start,
                selectedText: value.slice(start, end),
                hasContent: value.length > 0,
            };
        }
        /* email / number 这类 input 不开放 selectionStart（取到 null），
           读不出选了什么：按「框里有内容」决定给不给项，动作交给 execCommand */
        return {
            field: field,
            canEdit: canEdit,
            known: false,
            hasSelection: value.length > 0,
            selectedText: '',
            hasContent: value.length > 0,
        };
    }

    function notify(message, isError) {
        if (typeof window.AnnieToast === 'function') {
            window.AnnieToast(message, !!isError);
        }
    }

    /* 把焦点和选区还给字段（菜单点完就收起了，焦点不能留在已经 inert 的菜单里） */
    function focusEditable(snap) {
        const field = snap.field;
        if (!field || !field.isConnected) return false;
        try {
            field.focus({ preventScroll: true });
        } catch (e) {
            field.focus();
        }
        if (field.isContentEditable) {
            if (snap.range) {
                const selection = window.getSelection();
                if (selection) {
                    selection.removeAllRanges();
                    selection.addRange(snap.range);
                }
            }
            return true;
        }
        if (snap.known) {
            try {
                field.setSelectionRange(snap.start, snap.end);
            } catch (e) {}
        }
        return true;
    }

    function copyEditable(snap) {
        if (snap.known) {
            if (!snap.hasSelection) return;
            const text = snap.selectedText;
            focusEditable(snap);
            copyText(text, '已复制选中文字');
            return;
        }
        if (!focusEditable(snap)) return;
        let ok = false;
        try {
            ok = document.execCommand('copy');
        } catch (e) {}
        if (ok) {
            notify('已复制选中文字');
        } else if (snap.field.value) {
            /* 选没选中、选了什么读不出来（email 输入框）：干脆复制整个字段 */
            copyText(snap.field.value, '已复制输入框内容');
        }
    }

    function removeEditableSelection(snap) {
        const field = snap.field;
        if (field.isContentEditable) {
            try {
                document.execCommand('delete');
            } catch (e) {}
            const selection = window.getSelection();
            snap.range = selection && selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
            return;
        }
        let ok = false;
        try {
            ok = document.execCommand('insertText', false, '');
        } catch (e) {}
        if (!ok) {
            try {
                field.setRangeText('', snap.start, snap.end, 'end');
                field.dispatchEvent(new Event('input', { bubbles: true }));
            } catch (e) {}
        }
        snap.end = snap.start;
    }

    function cutEditable(snap) {
        if (!snap.known) {
            if (!focusEditable(snap)) return;
            let ok = false;
            try {
                ok = document.execCommand('cut');
            } catch (e) {}
            if (ok) notify('已剪切选中文字');
            return;
        }
        if (!snap.hasSelection) return;
        const text = snap.selectedText;
        const remove = function () {
            focusEditable(snap);
            removeEditableSelection(snap);
        };
        /* 先确认剪贴板写进去了再删，写失败时不能把用户输入的文字弄丢 */
        if (navigator.clipboard && window.isSecureContext
            && typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(text).then(function () {
                notify('已剪切选中文字');
                remove();
            }, function () {
                notify('剪贴板写入失败，未剪切', true);
            });
            return;
        }
        if (typeof window.copyToClipboard === 'function') {
            window.copyToClipboard(text, '已剪切选中文字');
        }
        remove();
    }

    function insertEditableText(snap, text) {
        const field = snap.field;
        if (!field || !field.isConnected) return;
        if (!focusEditable(snap)) return;
        let inserted = false;
        try {
            inserted = document.execCommand('insertText', false, text);
        } catch (e) {}
        if (inserted) {
            if (field.isContentEditable) {
                const selection = window.getSelection();
                if (selection && selection.rangeCount) snap.range = selection.getRangeAt(0).cloneRange();
            } else if (snap.known) {
                try {
                    snap.start = field.selectionStart;
                    snap.end = field.selectionEnd;
                } catch (e) {}
            }
            return;
        }
        /* 个别环境 execCommand 被拦：支持 setRangeText 的输入框手动兜一层 */
        if (!field.isContentEditable && snap.known) {
            try {
                field.setRangeText(text, snap.start, snap.end, 'end');
                snap.start = field.selectionStart;
                snap.end = field.selectionEnd;
                field.dispatchEvent(new Event('input', { bubbles: true }));
            } catch (e) {}
        }
    }

    function pasteEditable(snap) {
        const clipboard = navigator.clipboard;
        if (!clipboard || typeof clipboard.readText !== 'function') {
            notify('当前环境无法读取剪贴板', true);
            return;
        }
        /* readText 必须在这一次点击的用户手势里同步发起 */
        clipboard.readText().then(function (text) {
            if (!text) return;
            insertEditableText(snap, text);
        }, function () {
            notify('无法读取剪贴板', true);
        });
    }

    function selectAllEditable(snap) {
        const field = snap.field;
        if (!field || !field.isConnected) return;
        try {
            field.focus({ preventScroll: true });
        } catch (e) {
            field.focus();
        }
        if (field.isContentEditable) {
            try {
                const range = document.createRange();
                range.selectNodeContents(field);
                const selection = window.getSelection();
                if (selection) {
                    selection.removeAllRanges();
                    selection.addRange(range);
                    snap.range = range.cloneRange();
                }
            } catch (e) {}
            return;
        }
        if (snap.known) {
            try {
                field.select();
                return;
            } catch (e) {}
        }
        try {
            document.execCommand('selectAll');
        } catch (e) {}
    }

    function buildEditableMenu(frag, snap) {
        if (snap.hasSelection && snap.canEdit) {
            frag.appendChild(makeItem('剪切', 'ri-scissors-cut-line', function () {
                cutEditable(snap);
            }));
        }
        if (snap.hasSelection) {
            frag.appendChild(makeItem('复制', 'ri-file-copy-line', function () {
                copyEditable(snap);
            }));
        }
        if (snap.canEdit) {
            frag.appendChild(makeItem('粘贴', 'ri-clipboard-line', function () {
                pasteEditable(snap);
            }));
        }
        if (snap.hasContent) {
            frag.appendChild(makeItem('全选', 'ri-text', function () {
                selectAllEditable(snap);
            }));
        }
        return frag;
    }

    /* ---------------- 菜单项 ---------------- */

    function makeItem(label, icon, run) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'post-menu-item';
        button.setAttribute('role', 'menuitem');
        button.tabIndex = -1;
        /* 文案和图标都是写死的常量，不掺用户输入，所以直接拼 */
        button.innerHTML = '<i class="' + icon + '" aria-hidden="true"></i>' + label;
        button.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            /* 带着 'select' 收起：这一下是「选了某一项」，焦点该跟着动作走，
               别再还回打开菜单之前的位置。事件也传下去 —— 主题那一项
               要拿点击位置当圆形揭示的圆心 */
            close('select');
            run(e);
        });
        return button;
    }

    /* ---------------- 具体动作 ---------------- */

    function copyText(text, message) {
        /* copyToClipboard 在 js/copyToClipboard.js 里（全站一份，自带顶部轻提示）。
           极端情况下它没加载：自己兜一层，别让「复制」变成点了没反应。 */
        if (typeof window.copyToClipboard === 'function') {
            window.copyToClipboard(text, message);
            return;
        }
        if (navigator.clipboard) {
            navigator.clipboard.writeText(text).catch(function () {});
        }
    }

    function openUrlInNewTab(url) {
        if (!url) return;
        window.open(url, '_blank', 'noopener,noreferrer');
    }

    /* ---------------- 查看原图：在当前页放大，不开新标签页 ----------------
       复用浏览器已经解码过的那张图（currentSrc），所以点开是「立刻就有」，
       不额外消耗一次图床额度；关掉时把 src 摘掉，别让大图一直占着内存。 */

    let viewer = null;
    let viewerImg = null;
    let viewerHideTimer = null;

    function ensureViewer() {
        if (viewer) return viewer;
        viewer = document.createElement('div');
        viewer.className = 'ctx-viewer';
        viewer.id = 'ctxImageViewer';
        viewer.hidden = true;
        viewer.tabIndex = -1;
        viewer.setAttribute('role', 'dialog');
        viewer.setAttribute('aria-modal', 'true');
        viewer.setAttribute('aria-label', '查看原图');
        viewer.innerHTML = [
            '<div class="ctx-viewer-backdrop"></div>',
            '<figure class="ctx-viewer-frame"><img class="ctx-viewer-img" alt=""></figure>',
            '<p class="ctx-viewer-hint">点击图片或按 Esc 退出</p>',
            '<button class="ctx-viewer-close" type="button" aria-label="关闭">',
            '  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">',
            '    <path d="M6.4 6.4l11.2 11.2M17.6 6.4L6.4 17.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"></path>',
            '  </svg>',
            '</button>',
        ].join('');
        document.body.appendChild(viewer);
        viewerImg = viewer.querySelector('.ctx-viewer-img');

        viewer.querySelector('.ctx-viewer-backdrop').addEventListener('click', function () { closeViewer(); });
        viewer.querySelector('.ctx-viewer-close').addEventListener('click', function () { closeViewer(); });
        /* 点图片本身也关：放大看图时最顺手的动作就是再点一下 */
        viewerImg.addEventListener('click', function () { closeViewer(); });
        return viewer;
    }

    function openViewer(src) {
        if (!src) return;
        /* 在 iframe 里右键时，浮层要画在**博客（父文档）**上，不是 iframe 里：
           iframe 高度 = 全文高度，而且在博客里永远压在吸顶导航下面 ——
           在 iframe 里画只能盖住正文那一段，图上下的页面 / 导航都还露着。
           自己是同源 iframe 时就把这件事交给父文档里那一个实例去开
           （它本来就在，hostDocument() 在那边是 null，不会再转发一次）。 */
        const parentDoc = hostDocument();
        if (parentDoc) {
            parentDoc.dispatchEvent(new CustomEvent('annie:view-image', { detail: { src: src } }));
            return;
        }
        ensureViewer();

        /* 浮层要盖住「用户看得见的那一段」，不是整张文档：
           内嵌在文章 iframe 里时，iframe 高度 = 全文高度（manor_photo 那篇 2668px），
           照 .ctx-viewer 默认的 inset:0 + 垂直居中，图会落在视口外面 ——
           用户只看得到一层暗背景，这就是「查看原图没反应」。
           普通页面 band 就是 [0, innerHeight]，和 inset:0 等价。 */
        const band = visibleBand();
        const bandHeight = Math.max(120, Math.round(band.bottom - band.top));
        /* 内边距和灯箱同一条公式 clamp(12px, 3vw, 40px)：内嵌 iframe 里 3vw 是
           相对 iframe 宽度，和 vh 那套不一样，这里按窗口宽度算更稳 */
        const pad = Math.min(40, Math.max(12, Math.round(window.innerWidth * 0.03)));
        viewer.style.top = Math.round(band.top) + 'px';
        viewer.style.bottom = 'auto';
        viewer.style.height = bandHeight + 'px';
        viewer.style.padding = pad + 'px';
        /* 图片上限 = 可见高度 − 上下内边距；CSS 里的 100% 在 flex 里量不准 */
        viewerImg.style.maxHeight = Math.max(80, bandHeight - pad * 2) + 'px';

        /* 锁滚动会少掉一根滚动条，先把这段宽度量出来补到 body 右内边距上，
           否则背后的页面会横跳一下（播放页那边是同一个做法） */
        const gap = window.innerWidth - document.documentElement.clientWidth;
        document.documentElement.style.setProperty('--ctx-viewer-gap', (gap > 0 ? gap : 0) + 'px');
        document.documentElement.classList.add('ctx-viewer-open');

        window.clearTimeout(viewerHideTimer);
        viewerImg.src = src;
        viewer.hidden = false;
        /* 先让 display:flex 生效，再挂 .is-open，淡入和缩放才会真的播 */
        void viewer.offsetWidth;
        viewer.classList.add('is-open');
        viewer.focus({ preventScroll: true });
    }

    function closeViewer() {
        if (!viewer || viewer.hidden) return;
        viewer.classList.remove('is-open');
        document.documentElement.classList.remove('ctx-viewer-open');
        window.clearTimeout(viewerHideTimer);
        viewerHideTimer = window.setTimeout(function () {
            viewer.hidden = true;
            viewerImg.removeAttribute('src');
        }, 200);
    }

    /* 内嵌在同源 iframe 里时，有些动作得由**博客那边**来做：
       搜索面板、主题开关、文章页的「返回」都在父文档里，iframe 里根本没有。
       拿不到（普通页面 / 跨域）就返回 null，下面的代码一律退回本窗口。 */
    function hostDocument() {
        const frame = window.frameElement;
        if (!frame) return null;
        try {
            return frame.ownerDocument;
        } catch (e) {
            return null;
        }
    }

    function hostWindow() {
        const doc = hostDocument();
        return doc ? doc.defaultView : null;
    }

    /* 「在哪儿滚」这件事在 iframe 里和外面不一样：
       内嵌页高度=全文，滚的是父窗口，本窗口的 scrollTo / scrollY 全是 0。 */
    function scrollContext() {
        const win = hostWindow() || window;
        return win;
    }

    /* 去掉查询串和锚点，只留干净的地址 */
    function cleanUrl(url) {
        try {
            const parsed = new URL(url, window.location.href);
            parsed.search = '';
            parsed.hash = '';
            return parsed.href;
        } catch (e) {
            return url;
        }
    }

    function copyPageLink() {
        /* 文章视图的地址栏本来就收敛成 /posts/<id>/，直接拿就是干净的文章地址。
           构建出的静态文章页还带 canonical，用它更保险。
           内嵌在 iframe 里时「本页」指的是**外面那篇文章**，不是 iframe 的原始
           地址（guide.html 这种）—— 复制出去要能直接看，所以找宿主的 canonical。 */
        const doc = hostDocument() || document;
        const canonical = doc.querySelector('link[rel="canonical"]');
        const url = canonical && canonical.href
            ? canonical.href
            : cleanUrl(doc === document ? window.location.href : doc.location.href);
        copyText(url, '本页链接已复制');
    }

    function scrollToTop() {
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        /* 内嵌时滚父窗口 —— 内嵌页自己是不可滚的 */
        scrollContext().scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
    }

    /* 主题开关在博客的顶栏里；内嵌页自己没有就借宿主的 */
    function themeToggleButton() {
        const hosts = [document, hostDocument()];
        for (let i = 0; i < hosts.length; i++) {
            if (!hosts[i]) continue;
            const button = hosts[i].getElementById('themeToggle');
            if (button) return button;
        }
        return null;
    }

    /* 切换主题。优先走 theme.js 暴露的 window.AnnieTheme.toggle：
       右键菜单点这一项时能把自己被点的位置传进去，圆形揭示从菜单处展开，
       而不是从页面另一头的主题按钮长过来。
       这里立即切，不用再等菜单淡出：主题切换现在是 View Transitions 快照
       圆形揭示（js/theme.js），不是纯色遮罩盖屏；菜单淡出和主题过渡互不干扰
       （旧快照里菜单照常收，新快照里已消失）。
       内嵌页里的坐标属于 iframe 视口，和宿主页面对不上：会换算成宿主坐标，
       拿不到就不传 origin，theme.js 退回用宿主页面里的主题按钮当圆心。 */
    function toggleTheme(origin) {
        const button = themeToggleButton();
        if (!button) return;
        const win = hostWindow() || window;
        const api = win.AnnieTheme && typeof win.AnnieTheme.toggle === 'function' ? win.AnnieTheme : null;
        if (!api) {
            button.click();
            return;
        }
        let o = origin;
        if (hostDocument()) {
            /* 内嵌页里的右键发生在 iframe 视口里：换算成宿主视口坐标
               （iframe 高度=全文、自己不滚，frame.getBoundingClientRect 就是
               它在宿主视口里的位置）；拿不到就传 null，退回按钮 / 视口中心 */
            try {
                const frameRect = window.frameElement && window.frameElement.getBoundingClientRect
                    ? window.frameElement.getBoundingClientRect()
                    : null;
                o = (o && frameRect) ? { x: frameRect.left + o.x, y: frameRect.top + o.y } : null;
            } catch (error) {
                o = null;
            }
        }
        api.toggle(o);
    }

    /* 主题那一项在两个分支里都要用，文案和图标跟着当前主题走，
       和导航里那个按钮同一个口径（浅色下是「切深色 + 月亮」） */
    function themeMenuItem() {
        if (!themeToggleButton()) return null;
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        return makeItem(
            isDark ? '切换到浅色模式' : '切换到深色模式',
            isDark ? 'ri-sun-line' : 'ri-moon-line',
            function (event) {
                let origin = null;
                if (event && (event.clientX || event.clientY)) {
                    origin = { x: event.clientX, y: event.clientY };
                } else if (event && event.currentTarget && event.currentTarget.getBoundingClientRect) {
                    /* 键盘回车选中：没有鼠标坐标，圆心落在这一项的中心 */
                    const rect = event.currentTarget.getBoundingClientRect();
                    origin = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
                }
                toggleTheme(origin);
            }
        );
    }

    function textOf(node) {
        return node ? node.textContent.replace(/\s+/g, ' ').trim() : '';
    }

    /* 「婚 - 沐可儿」：标题在 .mp-title，歌手藏在 .mp-meta 里，
       那行的写法是「歌手 沐可儿 · 专辑 婚」，按「·」切开找「歌手」那一段 */
    function playerTrackInfo() {
        const modal = document.getElementById('mpModal');
        if (!modal) return '';
        const title = textOf(modal.querySelector('.mp-title'));
        const meta = textOf(modal.querySelector('.mp-meta'));
        const artist = (meta.split('·').map(function (part) { return part.trim(); })
            .filter(function (part) { return part.indexOf('歌手') === 0; })[0] || '')
            .replace(/^歌手\s*/, '');
        if (title && artist) return title + ' - ' + artist;
        return title || meta;
    }

    /* 搜索入口是 [data-search-open]（首页 / 文章列表各一枚）。
       独立页（guide / contact / 文章附属页…）根本没有这个按钮，
       那边就不摆「站内搜索」这一项 —— 点了没反应的菜单项比没有更糟。 */
    function searchTrigger() {
        /* 内嵌页里没有搜索按钮，但父文档（博客）里有 —— 借它，菜单才一致 */
        const docs = [document, hostDocument()];
        for (let i = 0; i < docs.length; i++) {
            const doc = docs[i];
            if (!doc) continue;
            const triggers = Array.prototype.slice.call(doc.querySelectorAll('[data-search-open]'));
            if (!triggers.length) continue;
            const visible = triggers.filter(function (el) {
                return el.offsetParent !== null && !el.closest('[hidden]');
            });
            return visible[0] || triggers[0];
        }
        return null;
    }

    function openSearch() {
        /* 元旦弹窗是模态浮层（z-index 2000，压在搜索面板 1150 上面）：
           从弹窗上的右键菜单点「站内搜索」时先把弹窗关掉，搜索面板才看得见。
           关弹窗是 180ms 淡出后才摘 ny-popup-open 类，紧接着点搜索按钮不冲突。 */
        if (window.AnnieNewYearPopup && document.documentElement.classList.contains('ny-popup-open')) {
            window.AnnieNewYearPopup.close();
        }
        /* 点可见的那枚，关闭时焦点才会还到屏幕上真实存在的按钮上 */
        const target = searchTrigger();
        if (target) target.click();
    }

    /* ---------------- 按右键位置决定菜单内容 ---------------- */

    /* 文章页左上 / 文末那两个「返回」是同一件事（都调 returnToArticlePosition，
       历史记录、回到列表的滚动位置全在那边管）。这里只找节点、点它，
       不自己再实现一遍返回 —— 两套返回逻辑迟早会分叉。 */
    /* 当前激活的视图根节点。文章详情挂的是 .active（不是 .active-view），
       而且它优先级最高：开着文章时别的视图元素还在 DOM 里。 */
    function activeViewRoot(doc) {
        if (!doc) return null;
        const article = doc.getElementById('view-article');
        if (article && article.classList.contains('active')) return article;
        return doc.querySelector('.view.active-view');
    }

    /* 视图自带的「返回」按钮：文章页两个（顶 / 底）、标签总览、评论页、
       音乐页各一个。都是页面本来就有、点了会走完整返回逻辑（历史记录、
       回原视图的滚动位置），菜单只负责点它，不自己再实现一遍。
       内嵌页里没有视图，返回控件在宿主（博客）那边。 */
    function viewBackControl() {
        const docs = [document, hostDocument()];
        for (let i = 0; i < docs.length; i++) {
            const root = activeViewRoot(docs[i]);
            if (!root) continue;
            const controls = Array.prototype.slice.call(
                root.querySelectorAll('.back-link, .music-view-back')
            );
            if (!controls.length) continue;
            /* 优先视口里看得见的那个；读到文末时顶部那个已经滚出去了，
               但点它的效果一样，所以拿不到可见的就退回第一个 */
            const visible = controls.filter(function (el) { return el.offsetParent !== null; });
            return visible[0] || controls[0];
        }
        return null;
    }

    /* 没有返回按钮的视图（最近折腾 / 问题反馈）：退浏览器记录，
       和站内那些返回按钮同一个效果（popstate 会切回上一个视图）。
       内嵌时要退的是宿主的记录，退 iframe 自己那条没意义。 */
    function goBack() {
        const win = hostWindow();
        (win || window).history.back();
    }

    /* 页面级的那几项（普通空白处、音乐播放器共用）。
       文章页多一项「返回」放最前面 —— 读到文末时左上角那个返回链接早就
       滚出去了，右键正好补上，和它同一个动作。 */
    function pageItems(frag) {
        const backControl = viewBackControl();
        if (backControl) {
            frag.appendChild(makeItem('返回', 'ri-arrow-left-line', function () {
                backControl.click();
            }));
        } else {
            /* 视图没有返回按钮，但也不是首页（最近折腾 / 问题反馈这类）：
               用浏览器返回，效果一样 */
            const root = activeViewRoot(document) || activeViewRoot(hostDocument());
            if (root && root.id !== 'view-home') {
                frag.appendChild(makeItem('返回', 'ri-arrow-left-line', goBack));
            }
        }
        frag.appendChild(makeItem('复制本页链接', 'ri-file-copy-line', copyPageLink));
        if (searchTrigger()) {
            frag.appendChild(makeItem('站内搜索', 'ri-search-line', openSearch));
        }

        /* 已经在页顶就不用摆「回到顶部」：点了没反应的菜单项比没有更糟。
           内嵌页里 scrollY 恒为 0，得看父窗口滚到哪儿了（滚的本来就是它） */
        if (scrollContext().scrollY > 80) {
            frag.appendChild(makeItem('回到顶部', 'ri-arrow-up-line', scrollToTop));
        }

        const theme = themeMenuItem();
        if (theme) frag.appendChild(theme);

        return frag;
    }

    /* ---------------- 搜索面板：按右键位置决定内容 ----------------
       面板是模态的，但它盖在页面上时右键也该弹站内这一套，不然同一块页面
       会出现两种菜单。动作一律点元素本身（搜索结果的收起面板、历史记录、
       openArticle 全在 script.js 的点击委托里），这里不另写一套。 */
    function searchArticleItems(frag, el) {
        frag.appendChild(makeItem('打开文章', 'ri-article-line', function () {
            el.click();
        }));
        /* 文章地址由 script.js 渲染时写进 data-search-url（和卡片标题 href 同源），
           只拿得到标题的旧节点不给「新标签页 / 复制链接」，别猜地址 */
        const url = el.getAttribute('data-search-url') || '';
        if (!url) return frag;
        frag.appendChild(makeItem('在新标签页打开', 'ri-external-link-line', function () {
            openUrlInNewTab(url);
        }));
        frag.appendChild(makeItem('复制文章链接', 'ri-link', function () {
            copyText(url, '文章链接已复制');
        }));
        return frag;
    }

    function buildSearchMenu(frag, target, overlay) {
        /* 搜索条（放大镜图标 / 输入框两侧留白）也算可输入区：
           右键点在图标上时借用输入框的编辑菜单，而不是整块只给「关闭搜索」。
           清空按钮在条内但不属于输入区，别把它也当成输入框。 */
        const bar = target.closest('.search-bar');
        if (bar && !target.closest('button, a')) {
            const input = bar.querySelector('input');
            if (input && !input.disabled) {
                buildEditableMenu(frag, snapshotEditable(input));
                if (frag.childNodes.length) return frag;
            }
        }

        /* 搜索结果 / 最近更新里的一行文章：和首页文章卡片同一组动作 */
        const article = target.closest('.search-result, .search-recent-item');
        if (article) return searchArticleItems(frag, article);

        const tagButton = target.closest('[data-search-tag]');
        if (tagButton) {
            const tag = tagButton.getAttribute('data-search-tag') || '';
            frag.appendChild(makeItem('按这个标签搜索', 'ri-search-line', function () {
                tagButton.click();
            }));
            if (tag) {
                frag.appendChild(makeItem('复制标签名', 'ri-price-tag-3-line', function () {
                    copyText(tag, '标签已复制');
                }));
            }
            return frag;
        }

        /* 历史搜索与空状态里的建议词：点一下会把词填进搜索框并重搜 */
        const keywordButton = target.closest('[data-search-history], [data-search-suggest]');
        if (keywordButton) {
            const attr = keywordButton.hasAttribute('data-search-history')
                ? 'data-search-history' : 'data-search-suggest';
            const keyword = keywordButton.getAttribute(attr) || '';
            frag.appendChild(makeItem('再搜一次', 'ri-search-line', function () {
                keywordButton.click();
            }));
            if (keyword) {
                frag.appendChild(makeItem('复制关键词', 'ri-file-copy-line', function () {
                    copyText(keyword, '关键词已复制');
                }));
            }
            return frag;
        }

        /* 快速前往 / 「全部文章」：都是收起面板后切到别的视图 */
        const viewButton = target.closest('[data-search-view]');
        if (viewButton) {
            const label = textOf(viewButton) || '该页面';
            frag.appendChild(makeItem('前往' + label, 'ri-arrow-right-line', function () {
                viewButton.click();
            }));
            return frag;
        }
        const moreButton = target.closest('#searchRecentMore');
        if (moreButton) {
            frag.appendChild(makeItem('查看全部文章', 'ri-file-list-3-line', function () {
                moreButton.click();
            }));
            return frag;
        }

        /* 面板其余空白 / 标题 / 底栏 / 背板：只做搜索面板自己的事。
           不摆「站内搜索」——面板已经开着，那一下只会把它自己关掉。 */
        const closeButton = overlay.querySelector('#searchClose');
        if (closeButton) {
            frag.appendChild(makeItem('关闭搜索', 'ri-close-line', function () {
                closeButton.click();
            }));
        }
        frag.appendChild(makeItem('复制本页链接', 'ri-file-copy-line', copyPageLink));
        const theme = themeMenuItem();
        if (theme) frag.appendChild(theme);
        return frag;
    }

    function buildMenu(target) {
        const frag = document.createDocumentFragment();

        /* 可输入区域（反馈页的反馈内容 / 联系方式 / 补充说明…）：
           先给编辑菜单，不走下面的页面 / 选中文字分支。
           禁用状态的输入框点不了也选不了，交给通用菜单。 */
        const editable = target.closest(EDITABLE_SELECTOR);
        if (editable && !editable.disabled) {
            buildEditableMenu(frag, snapshotEditable(editable));
            if (frag.childNodes.length) return frag;
        }

        /* 选中了文字：最常见的是想把这段话复制走。这里给一项「复制选中文字」，
           而不是把右键让给浏览器 —— 交接做成「选字就弹原生菜单」的话，
           用户会以为右键坏了（同一块页面两种菜单）。输入框里的选择走上面
           的可输入区域分支，不会落到这里。 */
        if (hasSelection()) {
            /* 选中的内容在打开这一刻就抄下来：焦点一会儿会被挪到菜单上，
               有的浏览器会顺手把选区收掉，等点菜单项时再读就成空字符串了 */
            const selected = String(window.getSelection() || '').trim();
            frag.appendChild(makeItem('复制选中文字', 'ri-file-copy-line', function () {
                copyText(selected, '已复制选中内容');
            }));
            frag.appendChild(makeItem('复制本页链接', 'ri-link', copyPageLink));
            return frag;
        }

        /* 搜索面板（#searchOverlay）：模态浮层也归站内菜单管。
           排在文章卡片 / 播放页前面 —— 面板里没有这些元素，但输入框分支
           已经在上面先接走了，这里按搜索面板自己的结构分流。 */
        const searchOverlay = target.closest('.search-overlay');
        if (searchOverlay) return buildSearchMenu(frag, target, searchOverlay);

        /* 模块专属二级菜单：容器上标 data-ctx-menu-provider="全局名"，
           模块对外暴露 buildContextMenu(target) 返回 [{label, icon, run}]。
           电影模块（#view-movie）就走这条路，菜单项全在 movie/ 里，
           主干不写电影自己的菜单内容。 */
        const providerEl = target.closest('[data-ctx-menu-provider]');
        if (providerEl) {
            const providerName = providerEl.getAttribute('data-ctx-menu-provider') || '';
            const providerApi = providerName ? window[providerName] : null;
            if (providerApi && typeof providerApi.buildContextMenu === 'function') {
                const entries = providerApi.buildContextMenu(target);
                if (entries && entries.length) {
                    entries.forEach(function (entry) {
                        if (entry && entry.label) {
                            frag.appendChild(makeItem(entry.label,
                                entry.icon || 'ri-arrow-right-s-line',
                                entry.run || function () {}));
                        }
                    });
                    if (frag.childNodes.length) return frag;
                }
            }
        }

        const card = target.closest('.post-card[data-article-id]');
        if (card) {
            const link = card.querySelector('.task-title a');
            const href = link ? cleanUrl(link.href) : '';
            frag.appendChild(makeItem('打开文章', 'ri-article-line', function () {
                /* 点标题那个真链接，而不是自己再找一遍 openArticle：
                   站内翻页、历史记录、返回落点这些逻辑都在卡片自己的
                   click 处理里，绕过去就会多压一条或者丢掉视图状态。 */
                if (link) link.click();
            }));
            frag.appendChild(makeItem('在新标签页打开', 'ri-external-link-line', function () {
                openUrlInNewTab(href);
            }));
            frag.appendChild(makeItem('复制文章链接', 'ri-link', function () {
                copyText(href, '文章链接已复制');
            }));
            return frag;
        }

        /* 歌单的一行（播放页队列、音乐页列表、卡片歌单共用这一套结构）：
           右键一行，想干的就是「放这首」和「把歌名抄走」 */
        const row = target.closest('.mt-row');
        if (row) {
            const hit = row.querySelector('.mt-row-hit');
            const title = textOf(row.querySelector('.mt-title'));
            const sub = textOf(row.querySelector('.mt-sub'));
            frag.appendChild(makeItem('播放这首', 'ri-play-line', function () {
                if (hit) hit.click();
            }));
            frag.appendChild(makeItem('复制歌名', 'ri-music-2-line', function () {
                copyText([title, sub].filter(Boolean).join(' - '), '歌名已复制');
            }));
            /* 每首歌都有独立地址 /music/<slug>/（曲目行本身就是真链接） */
            if (hit && hit.href) {
                frag.appendChild(makeItem('复制歌曲链接', 'ri-link', function () {
                    copyText(hit.href, '歌曲链接已复制');
                }));
            }
            return frag;
        }

        /* 音乐播放器（首页那张卡片、底下的迷你播放条）：先给一项
           「打开播放页面」。动作就是点卡片上的封面 / 标题那块 —— music/ui.js
           在 `openFromHit` 里挂的就是 openPlayer。卡片哪怕当前视图看不见、
           还藏在 #view-home 里，程序化点它照样能开（事件监听不看可见性）。
           ⚠️ 这一支必须排在图片前面：卡片封面自己就是 <img>，排在后面的话
           右键封面只会得到「查看原图」，反而没有「打开播放页面」。 */
        const musicCard = target.closest('.hero-player, .music-dock');
        if (musicCard) {
            const entry = document.querySelector('.music-entry-info');
            frag.appendChild(makeItem('打开播放页面', 'ri-equalizer-2-line', function () {
                if (entry) entry.click();
            }));
            /* 封面是界面的一部分（不是正文里的图），不给「查看原图」 */
            return pageItems(frag);
        }

        /* 桌面两侧信息卡（js/desktop-cards.js 懒加载）：卡片自己给菜单项，
           这里只负责接进全站统一的右键面板；未加载 / 欢迎卡返回空时照常往下走。 */
        const drCard = target.closest('.desktop-aside .dr-card');
        if (drCard && window.AnnieDesktopCards && typeof window.AnnieDesktopCards.buildContextMenu === 'function') {
            const entries = window.AnnieDesktopCards.buildContextMenu(drCard, target);
            if (entries && entries.length) {
                entries.forEach(function (entry) {
                    if (entry && entry.label) {
                        frag.appendChild(makeItem(entry.label, entry.icon || 'ri-arrow-right-line',
                            entry.run || function () {}));
                    }
                });
                return frag;
            }
        }

        /* 图片要排在链接前面：正文里的配图几乎都包在 <a> 里（点开看原图），
           按链接处理就会变成「打开一个图片文件」，看不出差别还少了「看原图」。
           外面那层链接的地址单独补一项，两边都不丢。
           ⚠️ 不要加「复制图片地址」：图床给的是带时效的高速直链，
           复制出去过一会儿就打不开了，拿到的等于一条死链。 */
        const image = target.closest('img');
        if (image && image.closest(CONTENT_IMAGE_ROOT)) {
            const src = image.currentSrc || image.src;
            frag.appendChild(makeItem('查看原图', 'ri-image-line', function () {
                openViewer(src);
            }));
            const imageLink = image.closest('a[href]');
            if (imageLink && imageLink.href) {
                frag.appendChild(makeItem('复制链接地址', 'ri-link', function () {
                    copyText(imageLink.href, '链接地址已复制');
                }));
            }
            return frag;
        }

        const link = target.closest('a[href]');
        if (link && link.href) {
            frag.appendChild(makeItem('在新标签页打开', 'ri-external-link-line', function () {
                openUrlInNewTab(link.href);
            }));
            frag.appendChild(makeItem('复制链接地址', 'ri-link', function () {
                copyText(link.href, '链接地址已复制');
            }));
            return frag;
        }

        /* 播放页：这里不能摆「回到顶部」（页面锁着滚动，点了什么也不会发生），
           也不能摆「站内搜索」（搜索面板层级比播放页低，开了会藏在它后面），
           换成播放页自己的几件事 */
        const player = target.closest('#mpModal');
        if (player) {
            frag.appendChild(makeItem('关闭播放页', 'ri-close-line', function () {
                /* 和右上角那个 × 是同一个按钮，收起动效、历史记录回退都在 ui.js 里 */
                const closeButton = player.querySelector('.mp-panel-close');
                if (closeButton) closeButton.click();
            }));
            const info = playerTrackInfo();
            if (info) {
                frag.appendChild(makeItem('复制歌曲信息', 'ri-music-2-line', function () {
                    copyText(info, '歌曲信息已复制');
                }));
            }
            frag.appendChild(makeItem('复制本页链接', 'ri-link', copyPageLink));
            const playerTheme = themeMenuItem();
            if (playerTheme) frag.appendChild(playerTheme);
            return frag;
        }

        /* 空白处 / 音乐卡片共用这一组：只放「在哪儿都用得上」的几件事 */
        return pageItems(frag);
    }

    /* ---------------- 打开 / 收起 ---------------- */

    function focusItem(index) {
        if (!items.length) return;
        const next = (index + items.length) % items.length;
        items[next].focus({ preventScroll: true });
    }

    /* 可见区域的上下边界（用本窗口的坐标表示）。
       普通页面就是 [0, innerHeight]；被同源 iframe 内嵌时换成父窗口的视口：
       iframe 盒子在父窗口里的位置矩形的 top 是负的，换算过来就是「父窗口
       视口在这个子文档坐标里对应的那一段」。拿不到（跨域）就退回自己的视口。 */
    function visibleBand() {
        const frame = window.frameElement;
        if (!frame) return { top: 0, bottom: window.innerHeight };
        try {
            const rect = frame.getBoundingClientRect();
            const hostDoc = frame.ownerDocument;
            const hostWindow = hostDoc.defaultView;
            const height = hostWindow ? hostWindow.innerHeight : window.innerHeight;
            let top = -rect.top;
            const bottom = height - rect.top;
            /* 博客的吸顶导航盖在正文上面（且层级比 iframe 高）：内嵌页里
               贴着 iframe 顶部的菜单 / 关闭键会被它压住，所以可见区域的上沿
               再让一个导航高度出来。别让 top 越过 bottom。 */
            const header = hostDoc.querySelector('.site-header');
            if (header) {
                const headerBottom = header.getBoundingClientRect().bottom - rect.top;
                if (headerBottom > top) top = Math.min(headerBottom, bottom - 120);
            }
            return { top: top, bottom: bottom };
        } catch (e) {
            return { top: 0, bottom: window.innerHeight };
        }
    }

    function open(x, y, target, byKeyboard) {
        ensureMenu();

        /* 菜单项换掉之前，先把上一份的布局状态清掉：
           否则新内容会按旧的 transform-origin / 位移量播动画 */
        menu.classList.remove('is-open');
        menu.replaceChildren(buildMenu(target));
        items = Array.prototype.slice.call(menu.querySelectorAll('.post-menu-item'));
        menu.inert = false;
        setCtxTarget(target);

        /* 先按光标位置摆一次，量尺寸。用 offsetWidth / offsetHeight 而不是
           getBoundingClientRect：后者会把收起态的 translate + scale 算进去，
           量出来的宽高偏小 3%，夹边的时候就会算错几个像素。 */
        menu.style.left = x + GAP + 'px';
        menu.style.top = y + GAP + 'px';

        const width = menu.offsetWidth;
        const height = menu.offsetHeight;

        let left = x + GAP;
        let top = y + GAP;
        let flipX = false;
        let flipY = false;
        /* 上下夹边按「用户真正看得见的那一段」算：普通页就是自己的视口，
           内嵌 iframe 里是父窗口的视口（内嵌 iframe 高度 = 全文高度，
           拿自己的 innerHeight 夹边，菜单会一路排到屏幕外面去） */
        const band = visibleBand();

        if (left + width > window.innerWidth - MARGIN) {
            left = x - width - GAP;
            flipX = true;
        }
        if (top + height > band.bottom - MARGIN) {
            top = y - height - GAP;
            flipY = true;
        }
        /* 菜单比可见区域还宽 / 还高时（窄窗口、缩放到很大）上面两步都救不回来，
           最后再夹一次，宁可盖住光标也别伸到屏幕外面去 */
        left = Math.max(MARGIN, Math.min(left, window.innerWidth - width - MARGIN));
        top = Math.max(band.top + MARGIN, Math.min(top, band.bottom - height - MARGIN));

        menu.style.left = Math.round(left) + 'px';
        menu.style.top = Math.round(top) + 'px';

        /* 动画从「离光标最近的那个角」长出来：往上翻就从底部起，往左翻就从
           右边起。位移方向也跟着翻，否则收起时会朝着反方向窜一下。 */
        menu.style.transformOrigin = (flipX ? 'right' : 'left') + ' ' + (flipY ? 'bottom' : 'top');
        menu.style.setProperty('--ctx-shift', (flipY ? 4 : -4) + 'px');

        /* 先把「已定位 + 收起」这一帧提交掉，再加 .is-open，
           不然两次样式变更会被合并，淡入和位移整个被跳过（硬闪出来） */
        void menu.offsetWidth;
        menu.classList.add('is-open');

        openedByKeyboard = !!byKeyboard;
        restoreFocusTo = byKeyboard && document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        /* 播放页 / 搜索面板里打开时记下面板，收起后把焦点还回去：
           播放页是模态对话框，焦点不能掉到 body 上（Tab 顺序会跑出面板）；
           搜索面板要把焦点还给输入框，关掉菜单后能继续打字。 */
        restoreToPanel = target.closest('#mpModal')
            ? document.querySelector('#mpModal .mp-panel')
            : (target.closest('.search-overlay') ? document.getElementById('searchInput') : null);

        if (byKeyboard) focusItem(0);
        else menu.focus({ preventScroll: true });

        /* 这里必须真的拿到焦点：播放页里焦点一旦不在菜单上，Esc 就会被
           播放页自己的键盘处理接走，按一次把播放页也关了。
           前提是 CSS 里 `.ctx-menu.is-open` 的 visibility 不过渡（0s）——
           跟着淡入一起过渡的话，这一瞬间元素还算「不可见」，focus() 会被
           静默忽略。 */
    }

    function close(reason) {
        if (!menu || !menu.classList.contains('is-open')) return;
        const focusStuckInMenu = menu.contains(document.activeElement);
        menu.classList.remove('is-open');
        menu.inert = true;
        /* 和菜单一起「松手」：这时指针在菜单上，摘掉类那一行会自然回到常态 */
        clearCtxTarget();

        /* 键盘打开的，用键盘关掉（Esc / 选项）之后焦点要回到原来的位置；
           鼠标打开的不用还 —— 焦点跟着鼠标走，硬拉回去反而怪。 */
        if (openedByKeyboard && restoreFocusTo && reason !== 'select' && document.contains(restoreFocusTo)) {
            restoreFocusTo.focus({ preventScroll: true });
        } else if (focusStuckInMenu && restoreToPanel && restoreToPanel.isConnected
            && restoreToPanel.getClientRects().length) {
            /* 播放页是模态对话框：焦点不能就这么掉到 body 上，
               否则 Tab 顺序会跑到背板背后的页面里。面板还开着就还给它。 */
            restoreToPanel.focus({ preventScroll: true });
        }
        openedByKeyboard = false;
        restoreFocusTo = null;
        restoreToPanel = null;
    }

    /* ---------------- 事件 ---------------- */

    document.addEventListener('contextmenu', function (e) {
        if (!FINE_POINTER.matches) return;
        if (e.defaultPrevented) return;

        const target = e.target instanceof Element ? e.target : null;
        if (!target) return;

        /* 菜单自己身上右键：拦住原生菜单，也不重新定位（否则面板会跳一下） */
        if (menu && target.closest('#siteContextMenu')) {
            e.preventDefault();
            return;
        }

        if (e.shiftKey) return;                     // Shift + 右键 = 放行原生菜单
        if (target.closest(SKIP_SELECTOR)) return;  // 表单、可编辑区、别的浮层

        e.preventDefault();

        let x = e.clientX;
        let y = e.clientY;
        let byKeyboard = false;

        /* 键盘触发（Shift + F10 / 菜单键）时坐标可能全是 0，
           那就贴着当前焦点的左上角弹，别飘到屏幕角落去 */
        if (!x && !y) {
            const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            const rect = active && active !== document.body ? active.getBoundingClientRect() : null;
            if (rect) {
                x = Math.round(rect.left + Math.min(rect.width / 2, 24));
                y = Math.round(rect.top + Math.min(rect.height, 24));
            } else {
                x = Math.round(window.innerWidth / 2);
                y = Math.round(window.innerHeight / 2);
            }
            byKeyboard = true;
        }

        /* 卡片的二级菜单如果还开着，先让它收起：两张浮层叠在一起，
           右键菜单（fixed、z-index 1520）会把卡片菜单压住一半，看着像错位。
           点一下三点按钮走它自己的收起逻辑，别在这边手动改类名。 */
        const openCardMenu = document.querySelector('.post-card.menu-open');
        if (openCardMenu) {
            const options = openCardMenu.querySelector('.options');
            if (options) options.click();
        }

        open(x, y, target, byKeyboard);
    }, true);

    /* 点到别处（包括再按一次右键）就收起。用 pointerdown 而不是 click：
       右键的 pointerdown 先于 contextmenu 到达，旧菜单能先让位。 */
    document.addEventListener('pointerdown', function (e) {
        if (!menu || !menu.classList.contains('is-open')) return;
        if (e.target instanceof Node && menu.contains(e.target)) return;
        close('outside');
    }, true);

    /* 页面一动，浮层就没有依附的点了：滚轮 / 窗口尺寸变化 / 切走标签页都收起。
       scroll 用捕获阶段，连内部滚动容器也一起管住。 */
    window.addEventListener('scroll', function () { close('scroll'); }, { passive: true, capture: true });
    window.addEventListener('resize', function () { close('resize'); });
    window.addEventListener('blur', function () { close('blur'); });
    document.addEventListener('visibilitychange', function () {
        if (document.hidden) close('hidden');
    });

    /* 查看原图开着时 Esc 关掉它。菜单那一套 Esc 在下面另一支里，
       两边不会打架：点「查看原图」的那一刻菜单就已经收起了。 */
    document.addEventListener('keydown', function (e) {
        if (!viewer || viewer.hidden || e.key !== 'Escape') return;
        e.preventDefault();
        closeViewer();
    });

    /* 同源 iframe 里的「查看原图」转发到这里：由博客自己那一份实例开浮层，
       盖住整页（含吸顶导航），滚动锁 / Esc / 焦点也都归博客管。 */
    document.addEventListener('annie:view-image', function (e) {
        const src = e.detail && e.detail.src;
        if (src) openViewer(src);
    });

    /* 键盘：上下移动、Home / End、Esc 收起。Tab 直接放行 ——
       焦点交回页面，让浏览器按正常顺序走。 */
    document.addEventListener('keydown', function (e) {
        if (!menu || !menu.classList.contains('is-open')) return;
        const index = items.indexOf(document.activeElement);

        if (e.key === 'Escape') {
            e.preventDefault();
            /* 菜单开在搜索面板 / 播放页这类模态浮层上时，Esc 只关菜单这一层：
               别让文档上后注册的 Esc 处理（script.js 关搜索、播放页关自己）
               跟着把整层也关掉。菜单的监听先注册，这里拦下来最合适。 */
            e.stopImmediatePropagation();
            /* restoreFocusTo 由 close() 自己还回去，这里不用再补一次 */
            close('escape');
            return;
        }
        if (e.key === 'Tab') {
            close('tab');
            return;
        }
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            focusItem(index < 0 ? 0 : index + 1);
            return;
        }
        if (e.key === 'ArrowUp') {
            e.preventDefault();
            focusItem(index < 0 ? items.length - 1 : index - 1);
            return;
        }
        if (e.key === 'Home') {
            e.preventDefault();
            focusItem(0);
            return;
        }
        if (e.key === 'End') {
            e.preventDefault();
            focusItem(items.length - 1);
        }
    });

    /* ---------------- 内嵌 iframe：由博客把菜单送进去 ----------------
       文章正文里的「独立 HTML 页」（guide / article_14_baidu / manor_photo…）
       是塞在同源 iframe 里看的。那些页面本身不引本站脚本，**也不为右键去改
       它们的 HTML** —— 这里由博客这边把两个脚本注入进去，注入失败就自然没有：
         · 跨域（拿不到 contentDocument）
         · 那页没引 css/style.css（404）—— 没皮肤的菜单不如不给
         · 博客脚本还没跑起来（内嵌页单独打开时也一样，本来就没有宿主）
       注入的是脚本而不是样式：菜单本身就是按「页面里有个 style.css」写的，
       内嵌页只要引了那份样式，注入进去的菜单和主站长得一模一样。 */
    const SELF_SRC = document.currentScript && document.currentScript.src
        ? document.currentScript.src
        : '';

    function injectMenuIntoFrame(frame) {
        let doc = null;
        try {
            doc = frame.contentDocument;
        } catch (e) {
            return false;
        }
        if (!doc || !doc.body || !doc.documentElement) return false;
        if (doc.documentElement.hasAttribute('data-annie-ctx-menu')) return true;
        if (!doc.querySelector('link[rel="stylesheet"][href*="style.css"]')) return false;
        doc.documentElement.setAttribute('data-annie-ctx-menu', '1');

        const base = SELF_SRC.replace(/[^/]*$/, '');
        if (!base) return false;
        ['copyToClipboard.js', 'context-menu.js'].forEach(function (name) {
            /* 内嵌页自己引过的（contact / submission 这些）别重复加载 */
            if (doc.querySelector('script[src*="' + name + '"]')) return;
            const script = doc.createElement('script');
            script.src = base + name;
            script.setAttribute('data-annie-ctx-menu', '1');
            doc.body.appendChild(script);
        });
        return true;
    }

    /* ⚠️ 只等 iframe 的 load 太晚了：那一页要下载、解析、跑完脚本才轮到我，
       快的几百毫秒、慢的两三秒，这期间右键还是浏览器原生菜单。
       所以「body 一出现就注入」—— 每 120ms 试一次，最多盯 WATCH_MS；
       注入成功后立刻停，超时交给 load 兜底（跨域 / 404 这类永远注入不了的
       也不会一直轮询下去）。 */
    const WATCH_MS = 8000;
    const watching = new Map();

    function watchFrame(frame) {
        if (watching.has(frame)) return;
        const startedAt = Date.now();
        const timer = window.setInterval(function () {
            if (injectMenuIntoFrame(frame) || Date.now() - startedAt > WATCH_MS || !frame.isConnected) {
                window.clearInterval(timer);
                watching.delete(frame);
            }
        }, 120);
        watching.set(frame, timer);
    }

    function scanFrames() {
        const frames = document.querySelectorAll('iframe');
        for (let i = 0; i < frames.length; i++) {
            if (!injectMenuIntoFrame(frames[i])) watchFrame(frames[i]);
        }
    }

    scanFrames();
    /* iframe 的 load 不冒泡，用捕获接；文章页切视图时是换 iframe 的 src，
       每次 load 都会再走一遍（documentElement 上那枚标记保证只注入一次） */
    document.addEventListener('load', function (e) {
        if (!e.target || e.target.tagName !== 'IFRAME') return;
        if (injectMenuIntoFrame(e.target)) {
            /* 已经注入过就別再轮询了 */
            const timer = watching.get(e.target);
            if (timer) {
                window.clearInterval(timer);
                watching.delete(e.target);
            }
        }
    }, true);

    /* 内嵌 iframe 是 script.js 后面才设 src 的（一开始是空 / about:blank），
       那时候上面那次 scan 已经跑过了。盯一下 src 变化和新插入的 iframe。 */
    if (window.MutationObserver) {
        const frameObserver = new MutationObserver(function (records) {
            for (let i = 0; i < records.length; i++) {
                const record = records[i];
                if (record.type === 'attributes' && record.target.tagName === 'IFRAME') {
                    scanFrames();
                    return;
                }
                if (record.type === 'childList') {
                    for (let j = 0; j < record.addedNodes.length; j++) {
                        const node = record.addedNodes[j];
                        if (node.nodeName === 'IFRAME'
                            || (node.querySelector && node.querySelector('iframe'))) {
                            scanFrames();
                            return;
                        }
                    }
                }
            }
        });
        /* 只看 iframe：src 变化（换文章）和新插入的 iframe。
           别把 <img src> 也收进来 —— 图片加载会把这里点成筛子。 */
        frameObserver.observe(document.documentElement, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['src'],
        });
    }

    /* ---------------- 加载期兜底 ----------------
       index.html / 各独立页 <head> 里有一小段内联脚本：在本文件下载完之前，
       右键会先 preventDefault 并把这一次记进 window.__annieCtxPending。
       这里接管过来：标记就绪，并把那一次补开。
       ⚠️ 不设「太旧就丢掉」的时限：那一次右键的原生菜单已经被压掉了，
       补开得晚一点总比什么都没有好；上限由 <head> 里那段的 5 秒放弃时间兜着。 */
    window.__annieCtxReady = true;
    (function replayPending() {
        const pending = window.__annieCtxPending;
        window.__annieCtxPending = null;
        if (!pending) return;
        if (!pending.target || !pending.target.isConnected) return;
        open(pending.x, pending.y, pending.target, false);
    })();

    /* 内嵌在 iframe 里时，滚的是父窗口 —— 子窗口收不到那个 scroll，
       菜单会一直挂在原地，得借父窗口的滚动 / 尺寸变化把它收掉 */
    (function watchHostWindow() {
        const frame = window.frameElement;
        if (!frame) return;
        let hostWindow = null;
        try {
            hostWindow = frame.ownerDocument.defaultView;
        } catch (e) {
            return;
        }
        if (!hostWindow) return;
        hostWindow.addEventListener('scroll', function () {
            close('scroll');
            /* 看图浮层是 fixed 在子文档里的，父窗口一滚它也跟着页面走，
               干脆收掉，别让人看着一张贴在文档中间的大图 */
            closeViewer();
        }, { passive: true, capture: true });
        hostWindow.addEventListener('resize', function () { close('resize'); });
    })();
})();
