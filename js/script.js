        (function() {
            // ==================== ★★★ 在这里修改你的博客内容 ★★★ ====================
            // 文章数据在 js/posts-data.js（window.BLOG_POSTS），
            // 首页和归档页共用同一份，增删改只改那个文件。
            const blogPosts = Array.isArray(window.BLOG_POSTS) ? window.BLOG_POSTS : [];

            /* 正文是 Markdown，渲染器在 js/markdown.js（要在本文件之前加载）。
               这里留一个降级版：万一那个文件没加载成功，就把正文当纯文本显示，
               总比整页空白好 —— 但这属于故障状态，正常构建不会出现。 */
            const MARKDOWN = window.AnnieMarkdown || {
                render: function (source) {
                    return String(source == null ? '' : source);
                },
                toPlainText: function (source) {
                    return String(source == null ? '' : source);
                },
                firstImage: function () {
                    return '';
                },
            };

            // ==================== 统一管理文章卡片的二级菜单 ====================
            // 使用文章 id 对应菜单项；未配置的文章默认显示“评论”入口。
            // 菜单项支持这些类型：
            //   article      打开站内文章
            //   link         打开指定网址或 HTML 页面
            //   externalPage 打开该文章数据中的独立页面
            //   share        复制这篇文章的链接
            //   comments     站内切到评论视图（?view=comments）
            //   feedback     站内切到问题反馈视图（?view=feedback）

            const articleMenus = {
                // 新增指南文章
                //10: [
                    //{ label: '返回文章列表', type: 'link', url: 'index.html#blog' },
                //],
            };

            // ---------------- 二级菜单的打开 / 收起 ----------------
            /* 弹出和收起的形状对齐桌面端播放列表（music/ui.js 的卡片歌单）：
               展开时内层 .post-menu-body 的 max-height 从 0 长到内容高度、
               整块淡入并从上往下落；收起时先淡出，等看不见了才塌陷。
               收起速度分三档，理由和那边一样 —— 用户是怎么走的，
               它就该怎么消失：
                 tap    再点按钮 / 选了菜单项：意图明确，快一点，朝按钮回缩；
                 blur   点了空白处：视线已经移开，慢半拍，别抢注意力；
                 scroll 滚轮滚走了：页面正在动，越快越好，纯淡出不带位移。 */
            const POST_MENU_EXIT = {
                tap: { dur: 0.26, fade: 0.2, ease: 'cubic-bezier(0.4, 0, 0.2, 1)', shift: 6 },
                blur: { dur: 0.34, fade: 0.28, ease: 'cubic-bezier(0.4, 0, 0.2, 1)', shift: 3 },
                scroll: { dur: 0.18, fade: 0.14, ease: 'cubic-bezier(0.32, 0.72, 0, 1)', shift: 0 },
            };

            /* 当前展开的那张卡片。滚动收起是每帧都会问一次的事，
               有个变量就能直接短路，不必每帧扫一遍 DOM。 */
            let activePostMenuCard = null;

            /* 只改状态，不碰动画参数。hidden 只用于无障碍语义
               （CSS 里 .post-menu[hidden] 仍是 display:block，视觉由透明度管），
               inert 顺手把收起后的菜单项从 Tab 序列里摘掉。 */
            function setPostMenuState(card, open) {
                const menu = card.querySelector('.post-menu');
                const button = card.querySelector('.options');
                if (!menu) return null;
                card.classList.toggle('menu-open', open);
                if (button) button.setAttribute('aria-expanded', open ? 'true' : 'false');
                menu.hidden = !open;
                menu.inert = !open;
                return menu;
            }

            function openPostMenu(card) {
                if (!card) return;
                /* 同时只留一个：切到别的卡片是明确的动作，走 tap 那档快速收起 */
                closeAllPostMenus('tap', card);

                const menu = card.querySelector('.post-menu');
                const body = menu && menu.querySelector('.post-menu-body');
                if (body) {
                    /* 收起态 max-height 是 0，但 scrollHeight 仍是内容高度 ——
                       先把目标值写好再展开，动画才是一次落到位的 */
                    const height = Math.ceil(body.scrollHeight);
                    if (height > 0) menu.style.setProperty('--menu-max', height + 'px');
                }
                setPostMenuState(card, true);
                activePostMenuCard = card;
            }

            function closePostMenu(card, reason) {
                if (!card || !card.classList.contains('menu-open')) return;
                const menu = card.querySelector('.post-menu');
                const preset = POST_MENU_EXIT[reason] || POST_MENU_EXIT.tap;
                if (menu) {
                    menu.style.setProperty('--menu-exit-dur', preset.dur + 's');
                    menu.style.setProperty('--menu-exit-fade', preset.fade + 's');
                    menu.style.setProperty('--menu-exit-ease', preset.ease);
                    /* 菜单挂在按钮下方 —— 收回去就是往上，位移取负 */
                    menu.style.setProperty('--menu-exit-y', (preset.shift ? -preset.shift : 0) + 'px');
                }
                setPostMenuState(card, false);
                if (activePostMenuCard === card) activePostMenuCard = null;
            }

            function closeAllPostMenus(reason, except) {
                /* 列表重渲染过之后旧节点已经脱离文档，别再拿它当「有菜单开着」 */
                if (activePostMenuCard && !activePostMenuCard.isConnected) activePostMenuCard = null;
                document.querySelectorAll('.post-card.menu-open').forEach(card => {
                    if (card === except) return;
                    closePostMenu(card, reason);
                });
            }

            // ==================== DOM 引用 ====================
            const $ = (sel) => document.querySelector(sel);
            const $$ = (sel) => document.querySelectorAll(sel);

            const siteHeader = $('.site-header');
            const siteNav = $('#siteNav');
            const navPill = $('.nav-pill');
            const navLinks = $('#navLinks');
            const homeLink = $('#homeLink');
            const viewHome = $('#view-home');
            const viewBlog = $('#view-blog');
            const viewArchive = $('#view-archive');
            const viewTweaks = $('#view-tweaks');
            const viewTags = $('#view-tags');
            const viewTag = $('#view-tag');
            const tagLandingList = $('#tagLandingList');
            /* 电影视图（?view=movie）：主干里只有一个空的 #view-movie，
               标记 / 样式 / 逻辑都在 movie/ 目录（loader.js 首次进入时自己加载），
               路由这边只负责显示 / 隐藏它。 */
            const viewMovie = $('#view-movie');
            const viewAbout = $('#view-about');
            const viewArticle = $('#view-article');
            /* 反馈 / 感谢两个视图是按需加载的（见 ensureFeedbackView）：
               首屏的 DOM 里没有它们，挂上之后才在这里补引用，所以不能用 const。 */
            let viewFeedback = $('#view-feedback');
            let viewThanks = $('#view-thanks');
            const viewComments = $('#view-comments');
            const postsListHome = $('#postsListHome');
            const postsListBlog = $('#postsListBlog');
            const tagFilterHome = $('#tagFilterHome');
            const tagFilterBlog = $('#tagFilterBlog');
            const homePostsLabel = $('#homePostsLabel');
            const homePager = $('#homePager');
            const homePagerPages = $('#homePagerPages');
            const searchOverlay = $('#searchOverlay');
            const searchBackdrop = $('#searchBackdrop');
            const searchPanel = $('#searchPanel');
            const searchInput = $('#searchInput');
            const searchClear = $('#searchClear');
            const searchSpinner = $('#searchSpinner');
            const searchMeta = $('#searchMeta');
            const searchBody = $('#searchBody');
            const searchSuggest = $('#searchSuggest');
            const searchResults = $('#searchResults');
            const searchClose = $('#searchClose');
            const searchBack = $('#searchBack');
            const searchHistoryBlock = $('#searchHistoryBlock');
            const searchHistoryChips = $('#searchHistoryChips');
            const searchHistoryClear = $('#searchHistoryClear');
            const searchTriggers = $$('[data-search-open]');
            const searchMobile = window.matchMedia('(max-width: 600px)');
            const searchDesktop = window.matchMedia('(min-width: 601px)');
            const articleTitle = $('#articleTitle');
            const articleMeta = $('#articleMeta');
            const articleContent = $('#articleContent');
            const articleAdjacent = $('#articleAdjacent');
            const articleRelated = $('#articleRelated');
            const articleToc = $('#articleToc');
            const articleTocToggle = $('#articleTocToggle');
            const articleTocList = $('#articleTocList');
            const articleFontSize = $('#articleFontSize');
            const readingProgress = $('#readingProgress');
            const readingProgressBar = $('#readingProgressBar');
            const articleUnavailableNotice = $('#articleUnavailableNotice');
            const articleUnavailableMount = $('#articleUnavailableMount');
            const articleCommentsDivider = $('#articleCommentsDivider');
            const articleCommentsSection = $('#articleCommentsSection');
            const articleComments = $('#articleComments');
            const articleCommentsStage = $('#articleCommentsStage');
            const embeddedArticleNormalMount = $('#embeddedArticleNormalMount');
            const embeddedPageFrame = $('#embeddedPageFrame');
            const embeddedArticleWrap = $('#embeddedArticleWrap');
            const backBtn = $('#backBtn');
            const backBtn2 = $('#backBtn2');
            const articleShare = $('#articleShare');
            const articleFeedback = $('#articleFeedback');
            const wechatShareGuide = $('#wechatShareGuide');
            const wechatShareGuideCopy = $('#wechatShareGuideCopy');
            const wechatShareGuideClose = $('#wechatShareGuideClose');

            let currentView = 'home';
            /* 首页和文章页各记各的标签：
               在文章页选了「教程」，回到首页不该被这个选择带走——
               首页默认永远是「最新」。两行标签互不影响。

               首页标签行里有两个虚拟项，不是文章标签：
                 latest = 最新（只摊开最近 6 篇，默认）
                 all    = 全部（完整列表 + 每页 8 篇的分页）
               早先「最新」也存成 all，那样分页没法区分「6 篇」和「全部」，
               所以拆成两个值；老快照里的 all 由 restoreTagsFromSnapshot 迁移。 */
            const HOME_TAG_LATEST = 'latest';
            const HOME_TAG_ALL = 'all';
            let homeTag = HOME_TAG_LATEST;
            // 「全部」当前停在第几页（切标签时归 1）
            let homePage = 1;
            let blogTag = 'all';
            // 某个视图对应的筛选项
            function tagOfView(viewName) {
                return viewName === 'blog' ? blogTag : homeTag;
            }
            function setTagOfView(viewName, tag) {
                if (viewName === 'blog') blogTag = tag;
                else homeTag = tag;
            }
            let currentArticleId = null;
            /* 站内标签详情视图（#view-tag）当前显示的标签名；真实地址仍是 /tags/<标签>/ */
            let currentTagName = '';
            /* 上一次真正写进 DOM 的是哪篇文章。
               从文章返回首页、再点开同一篇时，正文可以原样留着——
               重新写 innerHTML 会把图片、内嵌内容全部重建一遍，
               图片的「模糊 → 清晰」淡入也跟着重播，看上去就是闪一下。 */
            let renderedArticleId = null;
            let renderedArticleUnavailable = false;
            /* 目录：当前这篇里的小标题元素，按文档顺序；以及高亮到第几个。
               renderArticleToc 每渲染一篇文章重算一次，滚动时只改 class。 */
            let tocHeadings = [];
            let tocActiveIndex = -1;
            /* 跟随高亮项的那块滑块（做法照搬 guide.html 的侧栏目录）。
               renderArticleToc 重写列表时它会被一起清掉，所以要能重建。 */
            let tocIndicator = null;
            let tocIndicatorReady = false;
            let embeddedPageObserver = null;
            let embeddedPageResizeHandler = null;
            let embeddedPageFallbackTimer = null;
            /* 内嵌页的「量内容高度」函数（在 onload 里定义）。
               字号一变要立刻重量一次，所以得把它存出来 —— 见 applyEmbeddedScale。 */
            let embeddedMeasure = null;
            // 上一次量出的 iframe 高度：内容没变就不重复写 height，
            // 避免「改高度 → 触发 ResizeObserver → 再改高度」的循环
            let embeddedFrameHeight = 0;
            let articleReturnView = 'home';
            let articleReturnScroll = 0;
            /* 问题反馈视图要带的那篇文章。地址栏用 fa / ft 两个参数传，
               不能复用 ?article= —— 那个参数的含义是「直接打开这篇文章」。 */
            let feedbackContext = { id: '', title: '' };
            /* 评论视图要带的那篇文章（ca / ct），同一个道理 */
            let commentsContext = { id: '', title: '' };
            let commentsEntryActive = false;
            /* 感谢页倒计时句柄现在由 js/feedback-view.js 自己管，
               切走视图时调 stopThanksCountdown() 转发一下就行。 */
            // ==================== 搜索状态 ====================
            // 当前关键词始终以输入框的值为准，不另存一份，避免两边不一致。
            let searchOpen = false;
            let searchComposing = false;
            // 每次输入都清掉上一个定时器，只有停下来才真正检索（防抖）
            let searchDebounceTimer = null;
            let searchPendingTimer = null;
            // 搜索请求标识：异步回调回来时用它判断这次结果是不是已经过期
            let searchRequestId = null;
            // 最近一次渲染出来的结果（用于 ↑↓ 选中和 Enter 打开）
            let searchHits = [];
            let searchActiveIndex = -1;
            // 打开搜索前的焦点，关闭时还回去
            let searchReturnFocus = null;
            // 键盘高度追踪：用 visualViewport 判断键盘是否弹起
            let searchViewportHeight = 0;
            let searchKeyboardVisible = false;
            // 搜索面板是否往历史里压了一条记录。
            // 打开搜索时压一条，手机的返回键 / 手势、浏览器的后退按钮
            // 就会先收起面板，而不是直接离开站点。
            let searchHistoryEntryActive = false;
            // 我们自己调用的 history.back() 会异步触发 popstate。
            // 这里记一个待忽略的次数，避免那次 popstate 被当成
            // 「用户按了返回」而多退一页（在文章页按 Ctrl+K 时尤其明显）。
            let searchPendingHistoryBack = 0;
            // 后退真正落地后要补做的收尾（比如重新同步地址栏）。
            // 退回到的那条历史记录带着旧 URL，而视图已经变了，
            // 不同步一次的话地址栏会和当前视图对不上。
            let searchHistoryBackCallback = null;
            let articleHistoryEntryActive = false;
            let returningFromArticleButton = false;
            const viewScrollPositions = {
                home: 0, blog: 0, movie: 0, about: 0,
                archive: 0, tweaks: 0, tags: 0, tag: 0,
                feedback: 0, thanks: 0, comments: 0,
            };
            /* 快速来回切换视图（首页 ⇄ 文章）时，每次切换都会让入场动画
               从 opacity:0 重新开始。间隔比 350ms 的动画还短的话，页面
               几乎一直停在半透明状态，看起来就是在「闪」。
               这里记下上次切换的时刻，间隔太短就干脆不播动画。 */
            let lastViewSwitchAt = 0;
            const VIEW_ENTER_ANIM_GAP = 420;
            /* 滚动恢复任务的「世代号」。切视图时递增，之前排着队的
               恢复定时器就全部作废——否则上一个视图的恢复逻辑会在
               新视图上继续把滚动条拽回旧位置，表现就是来回切时画面乱跳。 */
            let scrollRestoreToken = 0;

            function restoreViewScroll(viewName) {
                const scrollTop = viewScrollPositions[viewName] || 0;
                window.scrollTo({ top: scrollTop, behavior: 'instant' });
            }

            /* 切视图后复原滚动位置：在一个很短的窗口里反复校正。
               单帧不够用——图片/字体可能还没把高度撑开，浏览器在 popstate 后
               还会按自己的账本再回填一次滚动位置（值可能是另一个视图的），
               任何一次都能把结果冲掉，表现就是「返回后停在页面底部」。
               窗口只有 ~300ms，且用户一旦自己滚动（滚轮/触摸/按键）立刻停手，
               不会跟他抢控制权。 */
            function restoreViewScrollSettled(viewName) {
                const target = Math.max(0, viewScrollPositions[viewName] || 0);
                // 每次调用都拿一个新世代号，旧的恢复任务随之失效
                const token = ++scrollRestoreToken;
                let cancelled = false;
                const stop = () => { cancelled = true; };
                const events = ['wheel', 'touchstart', 'keydown'];
                events.forEach(name => window.addEventListener(name, stop, { passive: true, once: true }));
                const cleanup = () => events.forEach(name => window.removeEventListener(name, stop));
                const isStale = () => cancelled || token !== scrollRestoreToken;

                const apply = () => {
                    if (isStale()) {
                        cleanup();
                        return;
                    }
                    if (Math.abs(window.scrollY - target) > 1) {
                        window.scrollTo({ top: target, behavior: 'instant' });
                    }
                };
                window.requestAnimationFrame(() => {
                    if (isStale()) { cleanup(); return; }
                    apply();
                    window.requestAnimationFrame(apply);
                    window.setTimeout(apply, 90);
                    window.setTimeout(apply, 200);
                    window.setTimeout(() => { apply(); cleanup(); }, 320);
                });
            }

            /* 切视图时把还没跑完的滚动恢复全部作废。
               快速来回切的时候，离开首页那一刻排上的恢复任务会在文章页
               才醒过来，把页面往下拽一下，再被文章页自己滚回顶部——
               一上一下就是那道闪。 */
            function cancelScrollRestore() {
                scrollRestoreToken += 1;
            }

            // ==================== 离开时的界面记忆 ====================
            // 点击文章跳到独立 HTML 页面后，返回本站时恢复离开时所在的界面：
            // 视图（首页 / 文章列表 / 文章详情 / 电影 / 关于）、当前标签、滚动位置。
            const VIEW_STATE_KEY = 'annie-view-state';
            const VALID_VIEWS = ['home', 'blog', 'archive', 'tweaks', 'tags', 'tag', 'movie', 'about', 'article', 'feedback', 'thanks', 'comments'];

            function saveViewState() {
                if (!VALID_VIEWS.includes(currentView)) return;
                if (currentView !== 'article') {
                    viewScrollPositions[currentView] = window.scrollY;
                }
                try {
                    sessionStorage.setItem(VIEW_STATE_KEY, JSON.stringify({
                        // 感谢页是一次性的：下次进来还原到首页，别让人再看一遍倒计时
                        view: currentView === 'thanks' ? 'home' : currentView,
                        articleId: currentArticleId,
                        tag: homeTag,
                        homeTag: homeTag,
                        homePage: homePage,
                        homeTagRev: 2,
                        blogTag: blogTag,
                        scroll: window.scrollY,
                        scrollPositions: viewScrollPositions,
                        returnView: articleReturnView,
                        returnScroll: articleReturnScroll,
                        tagName: currentTagName,
                        feedbackArticle: feedbackContext.id,
                        feedbackTitle: feedbackContext.title,
                    }));
                } catch (e) {}
            }

            function readViewState() {
                try {
                    const state = JSON.parse(sessionStorage.getItem(VIEW_STATE_KEY) || 'null');
                    return state && VALID_VIEWS.includes(state.view) ? state : null;
                } catch (e) {
                    return null;
                }
            }

            // 从快照（sessionStorage / history.state）里还原两行标签各自的选择。
            // 旧数据里只有一个 tag 字段，那就两边都按它走。
            function restoreTagsFromSnapshot(snapshot) {
                if (!snapshot) return;
                const allTags = getAllTags();
                const pickBlogTag = value => (typeof value === 'string' && allTags.includes(value) ? value : null);
                // 「最新」是首页的虚拟项，不在文章标签里，要单独放行
                const pickHomeTag = value => {
                    if (typeof value !== 'string') return null;
                    if (value === HOME_TAG_LATEST) return value;
                    return allTags.includes(value) ? value : null;
                };
                const legacy = pickHomeTag(snapshot.tag);
                const savedHomeTag = pickHomeTag(snapshot.homeTag) || legacy;
                /* 旧版本把「最新」也存成 all（那时首页还没有「全部 + 分页」）。
                   没有 homeTagRev 标记的快照一律按「最新」解释，
                   免得升级后老会话一进来就落在「全部」的第 1 页上。 */
                homeTag = savedHomeTag
                    ? (savedHomeTag === HOME_TAG_ALL && snapshot.homeTagRev !== 2 ? HOME_TAG_LATEST : savedHomeTag)
                    : homeTag;
                blogTag = pickBlogTag(snapshot.blogTag) || pickBlogTag(snapshot.tag) || blogTag;
                if (typeof snapshot.homePage === 'number' && snapshot.homePage > 0) {
                    homePage = snapshot.homePage;
                }
            }

            // ==================== 分享链接 ====================
            /* 文章地址是 /posts/<id>/ 这种目录形式，由 tools/build-posts.js 生成。
               复制出去的链接别人点开能直接读，爬虫也抓得到标题和正文
               —— 以前是 ?article=<id>，整站只有一份 HTML，爬虫什么也拿不到。
               ?article=<id> 保留成**旧链接的别名**：以前分享过的地址、feed 里
               还在发的链接、收藏夹里的地址都长那样，读到它照样能打开文章，
               switchView 之后地址栏会自动收敛成 /posts/<id>/。新链接一律发路径。 */
            const ARTICLE_PARAM = 'article';
            const VIEW_PARAM = 'view';
            /* 反馈页的「针对哪篇文章」用单独的短参数名（fa = feedback article，
               ft = feedback title）。之所以不直接用 article / title：
               ?article=N 的含义是「打开第 N 篇文章」，init() 会先按它进文章视图，
               两个语义撞在一起就没法区分「看文章」和「给这篇文章提意见」。 */
            const FEEDBACK_ARTICLE_PARAM = 'fa';
            const FEEDBACK_TITLE_PARAM = 'ft';
            /* 评论视图同理，用 ca / ct（ca = comments article，ct = comments title），
               也不能和 ?article= 混用 */
            const COMMENTS_ARTICLE_PARAM = 'ca';
            const COMMENTS_TITLE_PARAM = 'ct';

            /* 站点根的绝对地址（带协议 / 主机 / 端口，结尾是 /），**启动时算一次就固定**。
               文章页是 /posts/<id>/ 这种目录形式，其它视图都在根上；页面里要拼的
               相对地址必须按「根」算，不能按「当前地址」算 —— 打开文章后地址栏会
               变成 /posts/<id>/，再拿 location.href 当基准就会拼出
               /posts/<id>/js/… 这种必 404 的地址。
               为什么不用 <base> 统一：脚本里设 <base href> 是无效的，浏览器的
               预加载扫描器在脚本执行前就按当前地址把 <link>/<script> 解析掉了
               （实测整站资源全 404）。
               为什么不能写死 '/'：file:// 下根是 file:///C:/…/，写死会让本地预览失效。 */
            const SITE_BASE_URL = (function () {
                /* 目录形式的站内页面：文章页 /posts/<id>/、电影页 /movie/ 与影片页 /movie/<序号>/、
                   音乐页 /music/ 与歌曲页 /music/<slug>/。
                   它们都在根下面一层（或两层），资源要按站点根解析。 */
                const matched = /^(.*?)\/(?:posts\/\d+|movie(?:\/\d+)?|music(?:\/[a-z0-9-]+)?)(?:\/(?:index\.html)?)?$/i.exec(window.location.pathname);
                try {
                    return new URL(matched ? matched[1] + '/' : './', window.location.href).href;
                } catch (e) {
                    return window.location.href;
                }
            })();

            // 站点根的路径部分（/，file:// 下是 /C:/…/），给 history API 和 href 用
            function siteBasePath() {
                try {
                    return new URL(SITE_BASE_URL).pathname;
                } catch (e) {
                    return '/';
                }
            }

            function siteBaseUrl() {
                return SITE_BASE_URL;
            }

            /* ==================== giscus 主题 ====================
               评论框是 https://giscus.app 里的跨域 iframe，外面的 style.css
               进不去，只能通过 data-theme 告诉它用哪份主题。本站要的是自己的
               两份变体（css/giscus-annie-light.css / -dark.css，giscus 官方主题
               原样，只把输入区聚焦时那条蓝框换成黑 / 白）。

               ⚠️ 不能把这两个文件的 URL 交给 giscus：那个 iframe 站在公网
               origin 上，来取 http://localhost 的 CSS 会被 Chrome 的本地网络
               访问检查拦掉（corsError: LocalNetworkAccessPermissionDenied，
               加 CORS 头也没用，是浏览器权限层）。主题变量一缺，giscus 里大量
               var(--color-*) 全部失效 —— 登录之后整个编辑器只剩一行「写评论」
               和一大片空白，切深浅也切不动。

               做法：父页**同源** fetch 这两个文件，拼成 data:text/css;base64
               交给 giscus。data: 不产生任何跨网络请求，本地和线上都能用，
               而且比让它自己再去下载一次 CSS 还快一点。

               首帧不用等：dataset.theme 先给内置的 light / dark，iframe 一出来
               就有完整样式；data URL 拿到的瞬间再 postMessage 覆盖，两套只差
               聚焦边框那一根颜色，看不出跳变。 */
            const giscusThemeDataUrl = Object.create(null);   // 'light'|'dark' -> data: URL
            const giscusThemeLoading = Object.create(null);   // 同 key -> Promise

            function currentThemeKey() {
                return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
            }

            /* 读本站主题 CSS 转成 data: URL。失败返回 ''（调用方保持内置主题）。
               文件里有中文注释，btoa 只吃 latin1，所以先按 UTF-8 取字节。 */
            function loadGiscusThemeDataUrl(theme) {
                const key = theme === 'dark' ? 'dark' : 'light';
                if (giscusThemeDataUrl[key]) return Promise.resolve(giscusThemeDataUrl[key]);
                if (giscusThemeLoading[key]) return giscusThemeLoading[key];

                const request = fetch(siteBaseUrl() + 'css/giscus-annie-' + key + '.css')
                    .then(function (res) { return res.ok ? res.text() : ''; })
                    .then(function (text) {
                        if (!text) return '';
                        const bytes = new TextEncoder().encode(text);
                        let binary = '';
                        for (let i = 0; i < bytes.length; i += 0x8000) {
                            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
                        }
                        const url = 'data:text/css;base64,' + btoa(binary);
                        giscusThemeDataUrl[key] = url;
                        return url;
                    })
                    .catch(function () { return ''; })
                    .then(function (url) {
                        delete giscusThemeLoading[key];
                        return url;
                    });

                giscusThemeLoading[key] = request;
                return request;
            }

            /* 把当前主题推给页面上所有 giscus iframe（文章正文下那块 + 评论视图那块）。
               先用内置主题名立刻切一次（一定成功，保证「切深浅会跟着变」这个基本
               预期），data URL 到手后再覆盖成站点的黑 / 白聚焦框。 */
            function syncGiscusTheme() {
                const theme = currentThemeKey();

                function apply(value) {
                    /* 每次重新查：异步期间 iframe 可能被换掉 */
                    document.querySelectorAll('iframe.giscus-frame').forEach(function (frame) {
                        if (!frame.contentWindow) return;
                        frame.contentWindow.postMessage({
                            giscus: { setConfig: { theme: value } }
                        }, 'https://giscus.app');
                    });
                }

                apply(theme);
                loadGiscusThemeDataUrl(theme).then(function (url) {
                    if (url) apply(url);
                });
            }

            /* 站点切主题时由 theme.js 发这个事件（它不自己算 giscus 地址，
               否则两处各算一遍，改一处漏一处） */
            document.addEventListener('annie:themechange', syncGiscusTheme);

            // 当前地址是不是文章页（/posts/<id>/），是就返回 id，否则 null
            function readArticleIdFromPath() {
                const matched = /\/posts\/(\d+)\/?$/.exec(window.location.pathname);
                return matched ? parseInt(matched[1], 10) : null;
            }

            // 当前地址是不是电影页（/movie/ 或 /movie/01/ 这种影片页），是就返回 true
            function isMoviePagePath() {
                return /\/movie(?:\/(?:\d+\/?)?(?:index\.html)?)?$/i.test(window.location.pathname);
            }

            // 当前地址是不是某部影片（/movie/<序号>/），是就交给播放器按序号载入
            function isMovieVideoPath() {
                return /\/movie\/\d+\/?$/i.test(window.location.pathname);
            }

            // 当前地址是不是音乐页（/music/）或某首歌的独立页（/music/<slug>/）
            function isMusicPagePath() {
                return /\/music(?:\/(?:[a-z0-9-]+\/?)?)?(?:index\.html)?$/i.test(window.location.pathname);
            }

            // 当前地址是不是某首歌（/music/<slug>/），歌曲 slug 由 music/ui.js 维护
            function isMusicTrackPath() {
                return /\/music\/[a-z0-9-]+\/?(?:index\.html)?$/i.test(window.location.pathname);
            }

            function buildArticleUrl(id) {
                return siteBaseUrl() + 'posts/' + id + '/';
            }

            /* 把正文里的相对地址补成绝对地址。
               文章内容里的配图写的是 images/xxx.jpg，注入到 /posts/<id>/ 这一页时
               会按当前地址解析成 /posts/<id>/images/xxx.jpg。已经带协议、以 // 或 /
               开头、纯锚点、data:/mailto: 这类一概不动。 */
            function absolutizeHtml(html) {
                const base = siteBaseUrl();
                return String(html || '').replace(
                    /(\s(?:src|href|poster)=["'])([^"']+)(["'])/gi,
                    function (whole, before, url, after) {
                        if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/|#)/i.test(url)) return whole;
                        try {
                            return before + new URL(url, base).href + after;
                        } catch (e) {
                            return whole;
                        }
                    }
                );
            }

            // 读地址栏里的文章 id；没有或不是有效数字时返回 null
            function readArticleIdFromUrl() {
                try {
                    const raw = new URL(window.location.href).searchParams.get(ARTICLE_PARAM);
                    if (raw === null || raw === '') return null;
                    const id = parseInt(raw, 10);
                    return Number.isFinite(id) ? id : null;
                } catch (e) {
                    return null;
                }
            }

            /* 地址栏里不留 index.html。
               GitHub Pages 访问 /index.html 会照常返回页面、不会 301 到根路径，
               所以从站外链接、404 兜底、子页面跳回首页时地址栏会一直挂着这个文件名；
               而 syncUrlWithView 只改 query、原样保留 pathname，它就跟着一路走下去。
               这里在启动时把它收敛成目录形式（/index.html → /），
               ?article= / ?view= 等参数一个不动，history.state 也照旧，
               前进后退的落点不受影响。
               只在 http(s) 下做：file:// 下把 index.html 换成目录，
               浏览器会去列目录而不是渲染页面，本地预览反而打不开。 */
            function normalizeHomeUrl() {
                if (location.protocol === 'file:') return;
                if (!/\/index\.html$/i.test(location.pathname)) return;
                try {
                    history.replaceState(
                        history.state,
                        '',
                        location.pathname.replace(/index\.html$/i, '') + location.search + location.hash
                    );
                } catch (e) {}
            }

            // 把地址栏同步成当前状态：文章页写入 /posts/<id>/，其它视图回到根路径 + 查询串。
            // 用 replaceState 而不是 pushState，避免污染历史记录
            //（文章的前进/后退由已有的 history.state 机制负责）。
            function syncUrlWithView() {
                /* 文章页的地址是纯路径，不带任何查询串 —— 带上就不像个文章地址了，
                   也容易让人以为 ?article= 还是主形式。这里直接整条替换。 */
                if (currentView === 'article' && currentArticleId !== null) {
                    const next = buildArticleUrl(currentArticleId);
                    // 只比较路径：next 是绝对地址，address 那一侧是相对路径
                    const nextPath = new URL(next).pathname + new URL(next).search;
                    if (nextPath !== window.location.pathname + window.location.search) {
                        history.replaceState(history.state, '', nextPath);
                    }
                    return;
                }
                /* 标签详情：地址保持真实的 /tags/<标签>/（可复制、刷新落到静态标签页），
                   但视图在站内渲染，返回不再整页重载。 */
                if (currentView === 'tag' && currentTagName) {
                    const tagPath = siteBasePath() + 'tags/' + encodeURIComponent(currentTagName) + '/';
                    if (tagPath !== window.location.pathname + window.location.search) {
                        history.replaceState(history.state, '', tagPath);
                    }
                    return;
                }
                /* 电影页同样用目录地址 /movie/（静态页由 tools/build-posts.js 生成，
                   可复制、刷新直接落到电影视图）；正在看某部影片时地址是 /movie/<序号>/，
                   具体序号由播放器维护，这里不要把它改回 /movie/。 */
                if (currentView === 'movie') {
                    if (isMovieVideoPath()) return;
                    const moviePath = siteBasePath() + 'movie/';
                    if (moviePath !== window.location.pathname + window.location.search) {
                        history.replaceState(history.state, '', moviePath);
                    }
                    return;
                }
                /* 完整曲库页已删，音乐改为「首页 + 播放浮层 + 播放列表」。
                   点开列表里的一首歌时，music/ui.js 会把地址和标签页标题同步成
                   /music/<slug>/ 与「歌名 · 音乐 · 站点名」；在首页视图下要保留，
                   关闭播放浮层时由 ui.js 自己收回站点根。 */
                if (currentView === 'home' && isMusicTrackPath()) return;
                const url = new URL(window.location.href);
                /* 从文章页离开时把路径收回站点根：这时 pathname 还停在
                   /posts/<id>/ 上，不重置的话首页会变成 /posts/<id>/?view=blog */
                url.pathname = siteBasePath();
                url.searchParams.delete(ARTICLE_PARAM);
                if (currentView === 'about' || currentView === 'archive' || currentView === 'tweaks'
                    || currentView === 'tags'
                    || currentView === 'feedback' || currentView === 'thanks'
                    || currentView === 'comments') {
                    url.searchParams.set(VIEW_PARAM, currentView);
                } else {
                    url.searchParams.delete(VIEW_PARAM);
                }
                /* 反馈页的文章上下文只在反馈视图里留在地址栏：
                   离开时一并清掉，别让首页也拖着 ?fa=3&ft=… */
                if (currentView === 'feedback' && feedbackContext.id) {
                    url.searchParams.set(FEEDBACK_ARTICLE_PARAM, String(feedbackContext.id));
                } else {
                    url.searchParams.delete(FEEDBACK_ARTICLE_PARAM);
                }
                if (currentView === 'feedback' && feedbackContext.title) {
                    url.searchParams.set(FEEDBACK_TITLE_PARAM, feedbackContext.title);
                } else {
                    url.searchParams.delete(FEEDBACK_TITLE_PARAM);
                }
                // 评论视图的 ca / ct 同理，切走就清掉
                if (currentView === 'comments' && commentsContext.id) {
                    url.searchParams.set(COMMENTS_ARTICLE_PARAM, String(commentsContext.id));
                } else {
                    url.searchParams.delete(COMMENTS_ARTICLE_PARAM);
                }
                if (currentView === 'comments' && commentsContext.title) {
                    url.searchParams.set(COMMENTS_TITLE_PARAM, commentsContext.title);
                } else {
                    url.searchParams.delete(COMMENTS_TITLE_PARAM);
                }
                url.hash = '';
                /* 离开文章 / 电影后标题回到站点默认；文章标题由 openArticle 维护，
                   电影标题由播放器维护，这两条都在上面提前 return 了。 */
                if (currentView !== 'article') {
                    const siteNameMeta = document.querySelector('meta[property="og:site_name"]');
                    document.title = (siteNameMeta && siteNameMeta.getAttribute('content')) || 'Annie · 个人博客';
                }
                const next = url.pathname + url.search;
                const current = window.location.pathname + window.location.search;
                if (next !== current) {
                    history.replaceState(history.state, '', next);
                }
            }

            // ==================== 视图历史记录 ====================
            /* 切到「文章 / 电影 / 关于」时往历史里压一条记录，
               手机返回键 / 侧滑返回、桌面后退才有「上一级」可退。
               没有这条记录时，用户在这些页面按返回会被直接带出站点，
               而他的预期是回到首页。 */
            let pendingViewHistoryPush = null;

            /* 滚动位置完全由我们自己管。popstate 时浏览器也会按它账本里的位置
               再还原一次，而那个值往往是「另一个视图」的（切视图时页面高度差很多），
               落回来就会把页面甩到最底部。交给 restoreViewScroll 单独负责。 */
            if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

            /* 离开某个视图前，把「当下」的界面状态写进当前这条历史记录：
               滚动位置、两行标签。popstate 回来时直接用它，不必依赖闭包里
               的变量有没有被别处改过。

               还要顺着更新 annieViewSnapshot —— 那条快照是打开文章时留下的，
               回来过一次之后它的 view/scroll/tag 就过期了；如果不刷新，
               之后再从首页去文章页、按返回，popstate 会优先走快照分支，
               把页面还原成「很久以前那一次」的滚动位置（表现就是在底部）。 */
            function rememberEntryScroll() {
                if (currentView === 'article') return;
                const top = Math.round(window.scrollY);
                try {
                    const next = Object.assign({}, history.state);
                    const snapshot = next.annieViewSnapshot;
                    if (snapshot && snapshot.view === currentView) {
                        snapshot.scroll = top;
                        snapshot.scrollPositions = snapshot.scrollPositions || {};
                        snapshot.scrollPositions[currentView] = top;
                        snapshot.homeTag = homeTag;
                        snapshot.homePage = homePage;
                        snapshot.homeTagRev = 2;
                        snapshot.blogTag = blogTag;
                    }
                    next.annieScrollTop = top;
                    history.replaceState(next, '', window.location.href);
                } catch (e) {}
            }

            function pushViewHistoryEntry(viewName, force) {
                if (viewName === 'home') return false;
                // 已经在这个视图的记录上了，别重复压，否则返回键要按两次才有反应
                if (history.state && history.state.annieView === viewName) return false;
                if (!force && currentView === viewName) return false;
                try {
                    // URL 交给 switchView 里的 syncUrlWithView 统一同步
                    history.pushState({ annieView: viewName }, '', window.location.href);
                    return true;
                } catch (e) {
                    return false;
                }
            }

            // 所有「点导航 / 点入口切视图」的地方都走这里：先记历史，再切视图
            function navigateToView(viewName) {
                // 正在读文章时点导航：不新增记录，直接把那条文章记录改掉。
                // 否则返回键会先弹回刚才那篇文章，看起来像「点了没反应」
                if (currentView === 'article') {
                    articleHistoryEntryActive = false;
                    returningFromArticleButton = false;
                    try {
                        history.replaceState({ annieView: viewName }, '', window.location.href);
                    } catch (e) {}
                    switchView(viewName);
                    return;
                }
                // 搜索面板收起时会自己 history.back() 退掉那条搜索记录。
                // 这时立刻 pushState 会和队列里的后退打架（落点会错位），
                // 先记下来，等 popstate 落定之后再补这条视图记录
                if (searchPendingHistoryBack > 0) {
                    pendingViewHistoryPush = viewName;
                    switchView(viewName);
                    return;
                }
                rememberEntryScroll();
                pushViewHistoryEntry(viewName);
                switchView(viewName);
            }

            // 顶部轻提示（复制成功等），样式复用 .site-toast
            let toastHideTimer = null;
            let toastCleanupTimer = null;
            // 留多久：原来 3.2s，提到 3.6s —— 提示改成从导航下方落下来之后，
            // 用户的视线要先「找」到它，多给半秒才读得完一句话
            const TOAST_DURATION = 3600;
            // 淡出走完之后才真正 hidden。transition 是 opacity 0.24s +
            // transform 0.34s，按 0.24s 收就会把最后那段下移切掉，
            // 所以取 380ms（> 0.34s）
            const TOAST_EXIT_MS = 380;
            function showToast(message, isError) {
                const toast = document.getElementById('siteToast');
                const text = document.getElementById('siteToastText');
                if (!toast || !text) return;
                text.textContent = message;
                // 图标跟结果走：成功是勾、失败是感叹号。
                // 只在 CSS 里给 .is-error 换色不够，图标本身也得换，
                // 不然「复制失败」配一个勾会自相矛盾。
                // 图标是内联 SVG（见 copyToClipboard.js 顶部的注释：图标字体
                // 在没下完时会渲染成空白方框），所以换的是 innerHTML 不是类名。
                const icon = toast.querySelector('.site-toast-icon');
                if (icon && window.AnnieToastIcons) {
                    icon.innerHTML = isError ? window.AnnieToastIcons.error : window.AnnieToastIcons.ok;
                }
                toast.classList.toggle('is-error', !!isError);
                clearTimeout(toastHideTimer);
                clearTimeout(toastCleanupTimer);

                // 已经在屏幕上（上一条还没消失）：这时候只换文案是硬切，
                // 得把入场动画重头播一遍，才算「又来了一条」。
                // 判断要放在 hidden=false 之前，否则永远是 false。
                const replaying = !toast.hidden && toast.classList.contains('visible');

                // 关键：先让元素变成 display:flex，并强制一次样式重算，
                // 把 opacity:0 变成"已经生效的起始状态"。
                // 否则 display:none → flex 和 opacity:0 → 1 会被合并进
                // 同一次样式计算，浏览器找不到起始值，过渡动画就被跳过
                //（表现就是第一次点「复制链接」时弹窗是硬闪出来的）。
                toast.hidden = false;
                void toast.offsetHeight;
                toast.classList.add('visible');

                if (replaying) {
                    // 先摘类再强制重排，动画才会真的从 0% 重播，而不是原地不动
                    toast.classList.remove('is-replaying');
                    void toast.offsetWidth;
                    toast.classList.add('is-replaying');
                }

                toastHideTimer = setTimeout(() => {
                    // ⚠️ 顺序不能换：先摘动画类、强制重排，再摘 .visible。
                    // is-replaying 的 animation-fill-mode 是 both，动画播完会把
                    // opacity 钉在 1；这两个类如果在同一帧一起摘，浏览器会把
                    // 1→0 当成「动画被取消」的跳变，transition 根本不启动 ——
                    // 表现就是叠加过的提示「啪」地消失。没叠加过的那条反而
                    // 正常（它从没挂过 is-replaying），所以这个 bug 只在
                    // 连点两次复制时才看得到。
                    toast.classList.remove('is-replaying');
                    void toast.offsetWidth;
                    toast.classList.remove('visible');
                    // 等淡出过渡走完再真正隐藏，否则会被 display:none 打断
                    toastCleanupTimer = setTimeout(() => { toast.hidden = true; }, TOAST_EXIT_MS);
                }, TOAST_DURATION);
            }
            /* 音乐模块（music/ui.js）切播放模式时也弹这条轻提示。
               它比 script.js 先加载、拿不到 IIFE 里的 showToast，所以挂到 window 上。 */
            window.AnnieToast = showToast;

            // 把链接写入剪贴板。优先 Clipboard API，失败则退回 execCommand。
            // 两者都不行时返回 false，由调用方用页面提示告诉用户手动复制，
            // 不弹浏览器原生 prompt（会打断阅读，样式也跟站点不一致）。
            function copyLink(url) {
                if (navigator.clipboard && window.isSecureContext) {
                    return navigator.clipboard.writeText(url).then(
                        () => true,
                        () => legacyCopy(url)
                    );
                }
                return Promise.resolve(legacyCopy(url));
            }

            function legacyCopy(url) {
                const textarea = document.createElement('textarea');
                textarea.value = url;
                textarea.setAttribute('readonly', '');
                textarea.style.position = 'fixed';
                textarea.style.top = '-9999px';
                textarea.style.opacity = '0';
                document.body.appendChild(textarea);
                textarea.select();
                let ok = false;
                try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
                document.body.removeChild(textarea);
                return ok;
            }

            // 尝试唤起系统分享面板（Web Share API）。
            // 返回 false：当前环境没有可用的系统分享，调用方直接走复制降级；
            // 返回 true：已经发起分享，后续由这里接管——用户取消（AbortError）
            // 静默结束；同步抛错或 Promise 被拒（非 AbortError）时调用 onFallback
            // 回退复制，避免「点了没反应」。
            // 必须在点击事件的同步调用链里调用，任何 await / setTimeout 之后再调
            // 都会丢掉用户手势，浏览器会以 NotAllowedError 拒绝。
            function trySystemShare(data, onFallback) {
                if (typeof navigator.share !== 'function') return false;
                let fellBack = false;
                function fallback() {
                    if (fellBack) return;
                    fellBack = true;
                    if (typeof onFallback === 'function') onFallback();
                }
                let result;
                try {
                    result = navigator.share(data);
                } catch (error) {
                    if (!error || error.name !== 'AbortError') fallback();
                    return true;
                }
                if (result && typeof result.then === 'function') {
                    result.then(function () {}, function (error) {
                        if (error && error.name === 'AbortError') return;
                        fallback();
                    });
                }
                return true;
            }

            // 复制文章链接（总是走复制，不弹系统分享面板）
            function copyArticleLink(post) {
                const url = buildArticleUrl(post.id);
                Promise.resolve(copyLink(url)).then(function (ok) {
                    // 失败时不再弹原生 prompt，统一用顶部轻提示告诉用户手动复制
                    showToast(ok
                        ? '链接已复制，打开连接可查看此文章'
                        : '复制失败，可长按地址栏手动复制', !ok);
                });
            }

            // 是否在微信内置浏览器里打开。
            // 微信各端的 UA 都会追加自己的标记：iOS / Android / Windows / Mac /
            // 鸿蒙 NEXT 版都是 MicroMessenger，部分 Android 版本还会同时带
            // WeChat/arm64，企业微信带 wxwork；页面里通常还注入了
            // WeixinJSBridge / __wxjs_environment。
            //
            // 只认这些「正向」的微信标记，不再用「ArkWeb 内核 + 没有
            // navigator.share」去反推微信：鸿蒙 NEXT 的微信确实换成了 ArkWeb
            // 内核，但鸿蒙上的系统浏览器 / 第三方浏览器同样基于 ArkWeb，
            // 而且不少也没有实现 Web Share API。之前那条兜底会把它们一并
            // 误判成微信，点分享时不走系统分享、直接复制链接并弹出
            //「点右上角 ···」的引导。
            //
            // 靠 UA 黑名单排除普通浏览器并不可靠：黑名单外的浏览器、带兼容 UA
            // 的鸿蒙浏览器、ArkWeb 默认 UA（不带 HuaweiBrowser 等标识）都会漏网。
            // 所以这里改成白名单：只有明确带微信标记的才按微信处理，
            // 其余 ArkWeb 浏览器一律走普通浏览器的分享流程（先试系统分享面板，
            // 不可用再复制链接 + 轻提示）。
            const WECHAT_UA = /MicroMessenger|Weixin|wxwork|WeChat\//i;

            function isWeChatBrowser() {
                // 微信注入的 JS 桥：有它就一定是微信（比 UA 更可靠）
                if (window.WeixinJSBridge || window.__wxjs_environment) return true;
                return WECHAT_UA.test(navigator.userAgent || '');
            }

            // 微信内置浏览器既不支持 Web Share API，也没有让网页主动唤起
            // 「分享给朋友」面板的接口（官方 JS-SDK 也只能改分享卡片的标题/
            // 缩略图，不能代替用户点）。所以这里只能：先复制链接，
            // 再弹引导浮层指向分享入口，让用户自己完成分享。
            let wechatGuideHideTimer = null;
            let wechatSharedUrl = '';

            // Windows / macOS 桌面版微信的分享入口在窗口左上角（「···」在左边），
            // 手机端（iOS / Android / 鸿蒙）才在右上角。这里按 UA 区分，
            // 把气泡和文案的指向一起换掉，避免桌面端点错方向。
            function isWeChatDesktop() {
                const ua = navigator.userAgent || '';
                // Windows 微信带 WindowsWechat，macOS 微信带 MacWechat
                if (/WindowsWechat|MacWechat/i.test(ua)) return true;
                // 兜底：UA 是桌面系统、又不是手机/平板，就按桌面端处理。
                // iPadOS 13+ 的 Safari 会伪装成 Macintosh（带 Mobile），
                // 所以 "Mobile" 也要算进移动端，否则 iPad 会被当成桌面微信。
                const isDesktopOS = /Windows NT|Macintosh|X11|Linux x86_64/i.test(ua);
                const isMobile = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|OpenHarmony|Tablet/i.test(ua);
                return isDesktopOS && !isMobile;
            }

            // 按平台切换引导浮层的指向：手机 → 右上角，桌面 → 左上角
            function applyWechatGuideDirection() {
                const desktop = isWeChatDesktop();
                const arrowText = $('#wechatShareGuideArrowText');
                const arrowIcon = $('#wechatShareGuideArrowIcon');
                const titleText = $('#wechatShareGuideTitleText');
                const arrow = $('#wechatShareGuideArrow');

                if (arrow) {
                    arrow.classList.toggle('is-left', desktop);
                }
                if (arrowText) {
                    arrowText.textContent = desktop ? '分享入口在左上角' : '分享入口在这里';
                }
                if (arrowIcon) {
                    arrowIcon.className = desktop
                        ? 'ri-arrow-left-up-line'
                        : 'ri-arrow-right-up-line';
                }
                if (titleText) {
                    titleText.textContent = desktop ? '点击左上角' : '点击右上角';
                }
                if (wechatShareGuide) {
                    wechatShareGuide.classList.toggle('is-desktop', desktop);
                }
            }

            function openWechatShareGuide() {
                if (!wechatShareGuide) return;
                clearTimeout(wechatGuideHideTimer);
                /* 记下当前滚动距离：锁滚动后 sticky 导航栏会失位，靠它平移回顶部 */
                document.documentElement.style.setProperty('--wechat-guide-shift', Math.max(0, window.scrollY || 0) + 'px');
                wechatShareGuide.hidden = false;
                applyWechatGuideDirection();
                document.documentElement.classList.add('wechat-guide-open');
                document.body.classList.add('wechat-guide-open');
                // 强制一次样式重算，否则 opacity 0 → 1 会被合并进同一次
                // 样式计算，淡入动画会被跳过（和 showToast 同样的坑）
                void wechatShareGuide.offsetHeight;
                wechatShareGuide.classList.add('visible');
                if (wechatShareGuideClose) wechatShareGuideClose.focus({ preventScroll: true });
            }

            function closeWechatShareGuide() {
                if (!wechatShareGuide || wechatShareGuide.hidden) return;
                wechatShareGuide.classList.remove('visible');
                document.documentElement.classList.remove('wechat-guide-open');
                document.body.classList.remove('wechat-guide-open');
                document.documentElement.style.removeProperty('--wechat-guide-shift');
                // 等淡出过渡走完再隐藏，否则会被 display:none 打断
                clearTimeout(wechatGuideHideTimer);
                wechatGuideHideTimer = setTimeout(function () {
                    wechatShareGuide.hidden = true;
                }, 240);
            }

            // 微信内分享：复制链接 + 引导浮层（记下这次分享的链接，供「再次复制」用）
            function shareLinkInWeChat(url) {
                const target = String(url || '');
                wechatSharedUrl = target;
                Promise.resolve(copyLink(target)).then(function (ok) {
                    openWechatShareGuide();
                    // 复制失败时不谎称「已复制」，浮层里还有「再次复制链接」可以补救
                    if (!ok) showToast('链接复制失败，可长按地址栏手动复制', true);
                });
            }

            function shareInWeChat(post) {
                shareLinkInWeChat(buildArticleUrl(post.id));
            }

            /* 供其它模块（电影页等）复用同一条通道：是微信内置浏览器就返回 true，
               内部复制链接并弹出引导浮层；不是微信返回 false，由调用方走系统分享 / 复制。 */
            window.AnnieShareInWeChat = function (url) {
                if (!isWeChatBrowser()) return false;
                shareLinkInWeChat(url);
                return true;
            };
            window.AnnieShareInWeChat.isWeChat = isWeChatBrowser;

            // 分享文章：微信内走引导浮层，其它浏览器优先唤起系统分享面板；
            // 面板不可用、或被浏览器拒绝时，自动退回「复制链接」，
            // 避免点了没反应。用户主动取消（AbortError）则什么都不做。
            function shareArticle(post) {
                if (isWeChatBrowser()) {
                    shareInWeChat(post);
                    return;
                }
                const url = buildArticleUrl(post.id);
                function fallback() { copyArticleLink(post); }
                if (!trySystemShare({ title: post.title, url: url }, fallback)) fallback();
            }

            /* 供其它模块（电影页等）复用同一套系统分享 / 降级逻辑 */
            window.AnnieSystemShare = trySystemShare;

            function isArticlePublic(post) {
                return post.isPublic !== false;
            }

            function restoreViewState(state) {
                if (!state) return false;
                if (typeof state.returnView === 'string' && VALID_VIEWS.includes(state.returnView)) {
                    articleReturnView = state.returnView;
                }
                if (typeof state.returnScroll === 'number') articleReturnScroll = state.returnScroll;
                if (state.view === 'tag' && typeof state.tagName === 'string' && state.tagName) {
                    currentTagName = state.tagName;
                }
                // 反馈页要还原「针对哪篇文章」的上下文，否则顶部那张卡片会空着
                if (state.view === 'feedback') {
                    applyFeedbackContext({ id: state.feedbackArticle, title: state.feedbackTitle });
                }

                const post = state.view === 'article'
                    ? blogPosts.find(p => p.id === state.articleId)
                    : null;
                if (post && (!post.externalPage || post.embeddedPage || !isArticlePublic(post))) {
                    articleHistoryEntryActive = true;
                    renderArticle(post);
                    switchView('article');
                } else {
                    switchView(state.view === 'article' ? 'home' : state.view);
                }

                // switchView 会把上一个视图的滚动位置记成 0，这里用离开时的记录覆盖回来
                const savedScrolls = state.scrollPositions || {};
                Object.keys(viewScrollPositions).forEach(key => {
                    if (typeof savedScrolls[key] === 'number') viewScrollPositions[key] = savedScrolls[key];
                });

                if (typeof state.scroll === 'number' && state.scroll > 0) {
                    // 关掉浏览器自带的滚动还原，避免和这里的恢复互相打架
                    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
                    window.requestAnimationFrame(() => {
                        window.scrollTo({ top: state.scroll, behavior: 'instant' });
                    });
                }
                return true;
            }

            // 跳转到独立 HTML 页面 / 切到后台 / 关闭标签页之前记录界面状态
            window.addEventListener('pagehide', saveViewState);
            document.addEventListener('visibilitychange', function() {
                if (document.visibilityState === 'hidden') saveViewState();
            });
            // 从子页面返回时补播一次入场动画。
            // 只切 class 不管用：.view.active-view / .article-detail 本身已经声明了同名的
            // fadeSlideIn，remove 再 add 不会让动画重新开始，会直接停在 finished 状态。
            // 所以这里用 Web Animations API 显式播一遍，数值与 CSS 里的 fadeSlideIn 对齐。
            function replayViewEnterAnimation(el) {
                if (!el || typeof el.animate !== 'function') return;
                if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
                // 元素自带的 CSS fadeSlideIn 有时会自己跑起来，先撤掉，
                // 避免两段动画叠在同一个 opacity 上，淡入会变慢、发灰
                el.getAnimations().forEach(function(item) {
                    if (item.animationName) item.cancel();
                });
                const anim = el.animate(
                    [
                        { opacity: 0, transform: 'translateY(14px)' },
                        { opacity: 1, transform: 'translateY(0)' }
                    ],
                    { duration: 350, easing: 'ease', fill: 'both' }
                );
                // 播完就撤掉，避免 fill 一直盖着，影响下次站内切换的 CSS 动画
                anim.addEventListener('finish', function() { anim.cancel(); }, { once: true });
            }

            // 判断这次加载是不是「从站内其它页面返回」：
            //   1) 浏览器后退导致的整页重载（bfcache 没命中）→ navigation type 是 back_forward；
            //   2) 子页面点「返回」链接跳回来 → referrer 是同源的另一个页面。
            function isReturningFromPage() {
                const entries = performance.getEntriesByType
                    ? performance.getEntriesByType('navigation')
                    : null;
                const navType = entries && entries[0] ? entries[0].type : '';
                if (navType === 'back_forward') return true;
                if (!document.referrer) return false;
                try {
                    const ref = new URL(document.referrer);
                    if (ref.origin !== window.location.origin) return false;
                    // 同源同路径说明是自己刷新，不算返回
                    return ref.pathname !== window.location.pathname;
                } catch (e) {
                    return false;
                }
            }

            // 返回后的首帧先把目标视图藏住，等首帧画完再淡入；
            // 否则会先看到完整内容、再闪一下重新淡入。
            function playReturnEnterAnimation() {
                if (!isReturningFromPage()) return;
                const activeView = document.querySelector('.view.active-view, .article-detail.active');
                if (!activeView) return;
                activeView.style.opacity = '0';
                window.requestAnimationFrame(function() {
                    window.requestAnimationFrame(function() {
                        activeView.style.opacity = '';
                        replayViewEnterAnimation(activeView);
                    });
                });
            }

            window.addEventListener('pageshow', function(event) {
                if (!event.persisted) return;
                const activeView = document.querySelector('.view.active-view, .article-detail.active');
                if (!activeView) return;
                replayViewEnterAnimation(activeView);
            });

            // ==================== 内嵌文章高度上报 ====================
            // 内嵌页面会把自己的内容高度 postMessage 上来，这里直接采用。
            // 比外层测量更可靠：内嵌页自己最清楚内容到哪里结束，不会把
            // 继承来的 body { min-height: 100vh } 也算成内容高度。
            window.addEventListener('message', function(event) {
                const data = event.data;
                if (!data || data.type !== 'annie-embedded-height') return;
                if (currentView !== 'article') return;
                const frameWindow = embeddedPageFrame.contentWindow;
                if (!frameWindow || event.source !== frameWindow) return;
                const height = Number(data.height);
                if (!isFinite(height) || height <= 0) return;
                const contentHeight = Math.ceil(height);
                // 和内层量到的一致就不再重复写 height，避免来回振荡
                if (contentHeight === embeddedFrameHeight) return;
                embeddedFrameHeight = contentHeight;
                embeddedPageFrame.style.height = `${contentHeight}px`;
                revealEmbeddedPage();
            });

            // ==================== 工具函数 ====================
            /* 只统计「正文能读」的文章的标签。
               口径必须和 tools/build-posts.js 生成 /tags/<标签>/ 时一致：
               那一步用的是 isPublic 过滤后的列表，这里多算一个标签，
               标签总览里就会多一条点进去 404 的链接。 */
            function getAllTags() {
                const tagSet = new Set();
                blogPosts.filter(isArticlePublic).forEach(p => (p.tags || []).forEach(t => tagSet.add(t)));
                return ['all', ...Array.from(tagSet)];
            }

            /* 标签 + 统计，给文章页的标签栏用：篇数、该标签下最近一次更新的日期。
               排序依次是「篇数多的在前 → 更新晚的在前 → 拼音首字母」，
               最常用、最近还在写的标签会浮到左边，不用在一长排里找。
               中文按拼音比较靠 Intl.Collator('zh-Hans-CN')，不用手写映射表。 */
            function getTagStats() {
                const stats = new Map();
                // 同上：隐藏正文的文章不参与统计，否则标签页和站内篇数会对不上
                blogPosts.filter(isArticlePublic).forEach(p => {
                    const date = postDisplayDate(p);
                    (p.tags || []).forEach(t => {
                        const item = stats.get(t) || { name: t, count: 0, latest: '' };
                        item.count += 1;
                        if (date > item.latest) item.latest = date;
                        stats.set(t, item);
                    });
                });
                const collator = new Intl.Collator('zh-Hans-CN');
                return Array.from(stats.values()).sort((a, b) => {
                    if (b.count !== a.count) return b.count - a.count;
                    if (a.latest !== b.latest) return a.latest < b.latest ? 1 : -1;
                    return collator.compare(a.name, b.name);
                });
            }

            function escapeHtml(value) {
                return String(value).replace(/[&<>"']/g, character => ({
                    '&': '&amp;',
                    '<': '&lt;',
                    '>': '&gt;',
                    '"': '&quot;',
                    "'": '&#39;',
                })[character]);
            }

            // ==================== 全站搜索：检索核心 ====================
            // 检索范围：标题、摘要、标签、正文（正文只用于排序与生成命中片段，
            // 不直接把整段正文塞进结果行，避免列表被长文撑开）。
            //
            // 打分是「字段权重 × 命中质量」的加法：
            //   - 整串出现在标题里（0 位置命中）权重最高，用户多半就是在找这篇；
            //   - 多个关键词全部命中 > 只命中一部分，命中全部关键词的会排在前面；
            //   - 标签命中给中等权重，让「按主题找」也能有结果；
            //   - 正文命中权重最低，只用于把相关文章捞出来并生成片段。
            const SEARCH_FIELD_LABELS = {
                title: '标题',
                excerpt: '摘要',
                tag: '标签',
                content: '正文',
            };
            const SEARCH_FIELD_WEIGHT = {
                title: 120,
                tag: 46,
                excerpt: 34,
                content: 12,
            };
            // 结果里最多展示多少条，避免一次性铺满一屏
            const SEARCH_RESULT_LIMIT = 24;
            // 输入停顿多久才真正检索。搜索本身是同步的，这个值只影响手感：
            // 太短会在中文输入法里频繁打断，太长会显得迟钝。
            const SEARCH_DEBOUNCE = 180;
            // 骨架屏至少停留的时间。检索是本地瞬时完成的，
            // 不留一点过渡会「闪一下」反而显得廉价，也会让人以为没响应。
            const SEARCH_MIN_PENDING = 240;
            const SEARCH_HISTORY_KEY = 'annie-search-history';
            const SEARCH_HISTORY_LIMIT = 6;

            // 去掉首尾空白并把连续空白压成一个空格，
            // 这样输入法里的全角空格、换行也不会把关键词切碎
            function normalizeQuery(value) {
                return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
            }

            // 把 HTML 正文压成纯文本：去标签、解常见实体、压空白、转小写。
            // 只用于检索和生成片段，不参与渲染。
            function normalizeText(value) {
                return String(value == null ? '' : value)
                    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
                    .replace(/<[^>]*>/g, ' ')
                    .replace(/&nbsp;/gi, ' ')
                    .replace(/&amp;/gi, '&')
                    .replace(/&lt;/gi, '<')
                    .replace(/&gt;/gi, '>')
                    .replace(/&quot;/gi, '"')
                    .replace(/&#39;/gi, "'")
                    .replace(/\s+/g, ' ')
                    .trim()
                    .toLowerCase();
            }

            // 拆关键词：空格分词 + 转小写。
            // 中文没有词边界，所以整串也会作为一个词保留，
            // 输入「第五人格 归宿」时两个词都要命中。
            function getKeywords(query) {
                return normalizeQuery(query)
                    .toLowerCase()
                    .split(' ')
                    .filter(Boolean);
            }

            // 每篇文章的检索缓存。正文正则去标签不算便宜，
            // 而文章数据在页面生命周期内不会变，算一次就够了。
            const searchIndexCache = new Map();

            function getSearchIndex(post) {
                const cached = searchIndexCache.get(post.id);
                if (cached && cached.source === post) return cached;
                const index = {
                    source: post,
                    title: normalizeText(post.title),
                    excerpt: normalizeText(post.excerpt),
                    tags: (post.tags || []).map(tag => normalizeText(tag)),
                    tagLine: (post.tags || []).map(tag => normalizeText(tag)).join(' '),
                    // 正文只在需要时才算：embeddedPage 是 iframe，
                    // 外站内容读不到，只能靠标题/摘要/标签匹配。
                    // 搜索匹配的是「读者看到的字」，所以先剥掉 Markdown 记法。
                    // isPublic: false 的文章压根没有 content（生成脚本不下发），
                    // toPlainText 对空值返回空串，这里不用再判一次。
                    content: normalizeText(MARKDOWN.toPlainText(post.content)),
                    date: String(post.date || ''),
                };
                searchIndexCache.set(post.id, index);
                return index;
            }

            function countHits(text, keywords) {
                if (!text) return 0;
                let hits = 0;
                keywords.forEach(keyword => {
                    let from = 0;
                    while (true) {
                        const at = text.indexOf(keyword, from);
                        if (at === -1) break;
                        hits += 1;
                        from = at + keyword.length;
                    }
                });
                return hits;
            }

            // 用「所有关键词都出现」做门槛，但允许分别落在不同字段。
            // 例如「阅读 工作流」：一个在标题、一个在摘要，也算命中。
            function matchesAllKeywords(index, keywords) {
                const haystack = `${index.title} ${index.excerpt} ${index.tagLine} ${index.content}`;
                return keywords.every(keyword => haystack.includes(keyword));
            }

            // 命中质量：0 位置命中（前缀）额外加权，整词等于字段内容再加权。
            function fieldScore(text, keywords, weight) {
                if (!text) return 0;
                let score = 0;
                keywords.forEach(keyword => {
                    const at = text.indexOf(keyword);
                    if (at === -1) return;
                    score += weight;
                    if (at === 0) score += weight * 0.55;
                    else if (/[\s，。、,.!?！？:：;；\-—]/.test(text.charAt(at - 1))) {
                        // 落在词边界上，比句中偶然出现更相关
                        score += weight * 0.2;
                    }
                    // 同一个词出现多次只给一点递减的加成，防止刷分
                    const extra = countHits(text, [keyword]) - 1;
                    if (extra > 0) score += Math.min(extra, 3) * weight * 0.08;
                });
                return score;
            }

            // 生成命中片段：优先取第一个关键词出现的位置，
            // 前后各截一段，让用户一眼看到「为什么这条被搜出来」。
            function buildSearchSnippet(index, keywords) {
                const source = index.content || index.excerpt;
                if (!source) return index.excerpt;
                const at = keywords
                    .map(keyword => source.indexOf(keyword))
                    .filter(pos => pos >= 0)
                    .sort((a, b) => a - b)[0];
                if (at == null || at < 0) return index.excerpt;
                // 正文里命中点可能离摘要很远，截 40 字上下文
                const start = Math.max(0, at - 26);
                const end = Math.min(source.length, at + 78);
                return `${start > 0 ? '…' : ''}${source.slice(start, end)}${end < source.length ? '…' : ''}`;
            }

            // 搜索并按相关度排序。返回 [{ post, score, fields, snippet }]。
            function searchPosts(query) {
                const keywords = getKeywords(query);
                if (keywords.length === 0) return [];
                const results = [];

                blogPosts.forEach(post => {
                    // 未开放的文章不出现在搜索结果里：
                    // 搜得到却点不进去，比搜不到更让人困惑。
                    if (!isArticlePublic(post)) return;
                    const index = getSearchIndex(post);
                    if (!matchesAllKeywords(index, keywords)) return;

                    const fields = [];
                    let score = 0;

                    const titleScore = fieldScore(index.title, keywords, SEARCH_FIELD_WEIGHT.title);
                    if (titleScore > 0) {
                        score += titleScore;
                        fields.push('title');
                    }
                    const tagScore = fieldScore(index.tagLine, keywords, SEARCH_FIELD_WEIGHT.tag);
                    if (tagScore > 0) {
                        score += tagScore;
                        fields.push('tag');
                    }
                    const excerptScore = fieldScore(index.excerpt, keywords, SEARCH_FIELD_WEIGHT.excerpt);
                    if (excerptScore > 0) {
                        score += excerptScore;
                        fields.push('excerpt');
                    }
                    const contentScore = fieldScore(index.content, keywords, SEARCH_FIELD_WEIGHT.content);
                    if (contentScore > 0) {
                        score += contentScore;
                        fields.push('content');
                    }

                    // 整串（含空格）在标题里原样出现，几乎可以肯定就是要找的那篇
                    const phrase = normalizeQuery(query).toLowerCase();
                    if (phrase.includes(' ') && index.title.includes(phrase)) score += 90;

                    // 命中的关键词个数：全中的排前面，部分命中的往后放
                    const hitKeywordCount = keywords.filter(keyword =>
                        `${index.title} ${index.excerpt} ${index.tagLine} ${index.content}`.includes(keyword)
                    ).length;
                    score += hitKeywordCount * 6;

                    results.push({
                        post,
                        score,
                        fields: fields.sort((a, b) => SEARCH_FIELD_WEIGHT[b] - SEARCH_FIELD_WEIGHT[a]),
                        snippet: buildSearchSnippet(index, keywords),
                    });
                });

                results.sort((a, b) => {
                    if (b.score !== a.score) return b.score - a.score;
                    // 分数相同：置顶优先，再按 id 新的在前
                    const pinnedDiff = Number(Boolean(b.post.pinned)) - Number(Boolean(a.post.pinned));
                    if (pinnedDiff !== 0) return pinnedDiff;
                    return b.post.id - a.post.id;
                });

                return results.slice(0, SEARCH_RESULT_LIMIT);
            }

            // 把命中的关键词包成 <mark>。先转义再替换，
            // 这样用户输入 <script> 之类的字符不会变成真的标签。
            function highlightKeyword(value, query, extraClass) {
                const text = String(value == null ? '' : value);
                const keywords = getKeywords(query);
                if (keywords.length === 0) return escapeHtml(text);
                const escaped = keywords
                    .map(keyword => keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
                    .sort((a, b) => b.length - a.length);
                const pattern = new RegExp(`(${escaped.join('|')})`, 'gi');
                const cls = extraClass ? `search-hl ${extraClass}` : 'search-hl';
                return escapeHtml(text).replace(pattern, `<mark class="${cls}">$1</mark>`);
            }

            // 首页标签行固定展示的筛选项（「最新」「全部」由代码单独处理）
            const HOME_TAGS = ['置顶', '随笔'];

            /* 首页标签云的规则：
                 · 只列 2 篇以上的标签（和标签总览页 /tags/<标签>/ 的收录门槛一致）
                 · 按篇数从多到少，左边大、右边小
                 · 候选最多 9 个，但**必须挤在一行里** —— 真正露出几个由
                   fitTagCloud() 按可用宽度决定，放不下的从末尾隐掉，不会换行。 */
            const TAG_CLOUD_LIMIT = 9;
            const TAG_CLOUD_MIN_POSTS = 2;

            function renderTagPills(containerId) {
                const container = document.getElementById(containerId);
                if (!container) return;
                const isHome = containerId === 'tagFilterHome';
                const tag = isHome ? homeTag : blogTag;
                if (isHome) {
                    /* 首页这一行：「最新」= 最近 6 篇（默认），
                       「全部」= 完整列表 + 每页 8 篇的分页，两个都是站内筛选，
                       点「全部」不再跳到文章页。 */
                    container.innerHTML = [
                        { tag: HOME_TAG_LATEST, label: '最新' },
                        { tag: HOME_TAG_ALL, label: '全部' },
                        ...HOME_TAGS.map(t => ({ tag: t, label: t })),
                    ].map(item =>
                        `<button type="button" class="tag-pill${item.tag === tag ? ' active' : ''}" data-tag="${escapeHtml(item.tag)}">${escapeHtml(item.label)}</button>`
                    ).join('');
                } else {
                    /* 标签后面跟篇数，但只在 2 篇以上才显示：大部分标签只有一篇，
                       每个都挂个「1」既啰嗦又把标签栏撑成两行。
                       数字前面加 #，和标签名拉开一眼能分清的层次。 */
                    const withCount = (tagName, label, count, isActive) =>
                        `<button type="button" class="tag-pill${isActive ? ' active' : ''}" data-tag="${escapeHtml(tagName)}">${escapeHtml(label)}${count >= 2 ? `<span class="tag-pill-count">#${count}</span>` : ''}</button>`;
                    container.innerHTML = [
                        withCount('all', '全部', blogPosts.length, tag === 'all'),
                        ...getTagStats().map(item => withCount(item.name, item.name, item.count, item.name === tag)),
                    ].join('');
                }
                container.querySelectorAll('.tag-pill').forEach(pill => {
                    pill.addEventListener('click', function() {
                        const nextTag = this.getAttribute('data-tag');
                        if (!nextTag) return;
                        /* 当前选中的是谁要现读，不能用渲染时闭包里的 tag——
                           现在切标签只改 class、不重建这一行，闭包里那个值会过期。 */
                        const activeTag = isHome ? homeTag : blogTag;
                        // 点的是当前这一项：什么也不做，免得列表白白重画一次（会闪）
                        if (nextTag === activeTag) return;
                        // 首页换筛选：分页回到第 1 页，从最新的那篇重新看起
                        const scrollTarget = isHome ? homeListScrollTarget() : null;
                        if (isHome) homePage = 1;
                        setTagOfView(isHome ? 'home' : 'blog', nextTag);
                        /* 只改选中态、不重建整行：胶囊节点留着，下划线和字色的
                           过渡才跑得起来（重建 DOM 会直接跳到终态）。另一行筛选
                           没变，也不必跟着重画。 */
                        syncTagPillsActive(containerId);
                        swapPostsList(isHome ? 'postsListHome' : 'postsListBlog');
                        if (isHome) scrollHomeListToTop(scrollTarget);
                    });
                });
                /* 全部文章页：标签只露两行，其余折叠起来。
                   首页不参与——它只有「最新 / 全部 / 置顶 / 随笔」几个固定标签，
                   而且是横向滚动，不存在折行的问题。 */
                if (!isHome) updateTagFilterCollapse();
                // 标签数量和文字长度都变了，重新判断搜索入口放不放得下
                scheduleSearchTriggerFit();
            }

            /* ==================== 全部文章页：标签行折叠 ====================
               标签是从所有文章里收集的，越写越多，手机上能铺四五轮。
               默认只露前两行，剩下的先藏起来，下面给一个「展示更多」。
               判断方式是真的量位置（按 top 聚成行），不写死高度：
               字号、间距、屏宽怎么变都跟得上。
               首页那一行不受影响，见上面的调用条件。 */
            const TAG_COLLAPSE_ROWS = 2;
            /* 展开状态记在内存里：切换文章页视图会重建这一行，
               用户点过「展示更多」就别让他每次进来重点一遍。
               刷新页面重置（存 localStorage 反而会让新读者看到一堆标签）。 */
            let tagCollapseExpanded = false;

            /* 「展示更多」拆成两层：一行占位容器 + 里面一个按内容宽的按钮。
               容器只负责把它挤到新的一行（flex-basis:100%），自己不接点击；
               按钮的盒子就是热区，收在「文字 + 左右 8px、上下 6px」以内。
               这样点行里的空白处不会有任何反应，也不会误伤旁边的元素。 */
            function ensureTagMoreRow(container) {
                let row = container.querySelector('.tag-filter-more-row');
                if (row) return row;
                row = document.createElement('div');
                row.className = 'tag-filter-more-row';
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'tag-filter-more';
                btn.innerHTML = '<span class="tag-filter-more-label">展示更多</span>'
                    + '<i class="ri-arrow-down-s-line" aria-hidden="true"></i>';
                btn.addEventListener('click', function() {
                    // 本来就只有两行时整行是 hidden 的，挡住脚本/键盘的误触发
                    if (row.hidden) return;
                    const next = !container.classList.contains('is-expanded');
                    animateTagCollapse(container, function() {
                        tagCollapseExpanded = next;
                        syncTagCollapseState(container);
                        /* 收起时要按当前选中项重算截断点：展开期间用户可能选了
                           折叠区里的标签。forceCollapse 表示这是用户主动要两行，
                           此时不再为选中项破例（见 updateTagFilterCollapse）。 */
                        if (!next) updateTagFilterCollapse(true);
                    }, 300);
                });
                row.appendChild(btn);
                container.appendChild(row);
                return row;
            }

            // 只切类和文案，不重建节点（重建会让按钮上的过渡失效）
            function syncTagCollapseState(container) {
                const btn = container.querySelector('.tag-filter-more');
                container.classList.toggle('is-expanded', tagCollapseExpanded);
                if (!btn) return;
                btn.setAttribute('aria-expanded', tagCollapseExpanded ? 'true' : 'false');
                const label = btn.querySelector('.tag-filter-more-label');
                if (label) label.textContent = tagCollapseExpanded ? '收起' : '展示更多';
            }

            function updateTagFilterCollapse(forceCollapse) {
                const container = document.getElementById('tagFilterBlog');
                if (!container) return;
                const pills = Array.from(container.querySelectorAll('.tag-pill'));
                if (!pills.length) return;
                // 视图隐藏时所有位置都是 0，量不出行数；
                // 等它真的显示出来（switchView → scheduleSearchTriggerFit）再算
                if (!container.offsetParent) return;

                const row = ensureTagMoreRow(container);
                // 先把上次的折叠痕迹清掉，才能量到完整分布
                pills.forEach(pill => pill.classList.remove('is-extra'));

                const tops = [];
                pills.forEach(pill => {
                    const top = Math.round(pill.getBoundingClientRect().top);
                    if (!tops.some(t => Math.abs(t - top) <= 1)) tops.push(top);
                });
                tops.sort((a, b) => a - b);

                // 两行以内：不需要按钮，展开状态也一并清掉
                if (tops.length <= TAG_COLLAPSE_ROWS) {
                    row.hidden = true;
                    tagCollapseExpanded = false;
                    container.classList.remove('is-expanded');
                    return;
                }

                row.hidden = false;
                const limitTop = tops[TAG_COLLAPSE_ROWS - 1];
                /* 当前选中的标签落在折叠区时，默认自动展开：否则会出现
                   「正在按某个标签筛选，却找不到它」。用户自己点「收起」是
                   明确要看两行，那时（forceCollapse）不再破例。 */
                const activePill = pills.find(pill => pill.classList.contains('active'));
                if (!forceCollapse && activePill
                    && Math.round(activePill.getBoundingClientRect().top) > limitTop + 1) {
                    tagCollapseExpanded = true;
                    syncTagCollapseState(container);
                    return;
                }
                pills.forEach(pill => {
                    if (Math.round(pill.getBoundingClientRect().top) > limitTop + 1) {
                        pill.classList.add('is-extra');
                    }
                });
                syncTagCollapseState(container);
            }

            /* 展开 / 收起做一段高度过渡。
               容器高度是 flex-wrap 自然决定的，CSS transition 管不到 auto，
               所以用 WAAPI 在容器上补 height 动画；同时两个方向各补一点内容效果：
                 · 收起：待藏的胶囊先别 display:none，继续占位、只淡出，
                   由外层 overflow:hidden 跟着高度把它裁掉。否则内容一瞬间
                   被抽走，看到的是「底部一段空白在缩」。
                 · 展开：新露出来的胶囊从上方 4px 落下来，跟高度一起长开。 */
            let tagCollapseAnim = null;

            function animateTagCollapse(container, mutate, duration) {
                // 连点：先收掉上一段，否则两段 height 动画会叠着跑
                if (tagCollapseAnim) {
                    tagCollapseAnim.cancel();
                    tagCollapseAnim = null;
                }
                container.classList.remove('is-animating');

                const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                const before = container.getBoundingClientRect().height;

                mutate();

                const after = container.getBoundingClientRect().height;
                if (reduce || Math.abs(after - before) < 1) return;

                if (after < before) {
                    // 收起方向：保留占位（display 由 .is-animating 覆盖回 inline-block）
                    container.classList.add('is-animating');
                } else {
                    container.querySelectorAll('.tag-pill.is-extra').forEach(pill => {
                        pill.animate(
                            [{ opacity: 0, transform: 'translateY(-4px)' },
                             { opacity: 1, transform: 'none' }],
                            { duration: 200, delay: 60, easing: 'ease-out', fill: 'backwards' }
                        );
                    });
                }

                container.style.overflow = 'hidden';
                const anim = container.animate(
                    [{ height: before + 'px' }, { height: after + 'px' }],
                    { duration, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }
                );
                tagCollapseAnim = anim;
                const done = function() {
                    if (tagCollapseAnim === anim) tagCollapseAnim = null;
                    container.classList.remove('is-animating');
                    container.style.overflow = '';
                    container.style.height = '';
                };
                anim.finished.then(done).catch(done);
            }

            /* 把某一行的选中态同步到当前 tag，只切 class、不重建节点。
               重建会让 .tag-pill 的 transition 失效——新节点从终态开始，
               下划线是"啪"地出现而不是滑过去。 */
            function syncTagPillsActive(containerId) {
                const container = document.getElementById(containerId);
                if (!container) return;
                const tag = containerId === 'tagFilterHome' ? homeTag : blogTag;
                container.querySelectorAll('.tag-pill').forEach(pill => {
                    pill.classList.toggle('active', pill.getAttribute('data-tag') === tag);
                });
            }

            // ==================== 搜索入口：空间自适应 ====================
            // 手机上搜索按钮带「搜索」两个字，但如果这一行已经放不下
            //（屏幕太窄，或者以后标签变多占满横向空间），就把文字收起来、
            // 只留放大镜，免得标题被挤得换行或文字被截成半截。
            //
            // 判断方式：把「标题 + 搜索按钮 + 标签行」按不换行时的自然宽度
            // 加起来，和整行可用宽度比。超过就加 is-tight。
            // 比写死屏宽可靠——标签数量、字号、屏幕宽度怎么变都能跟上。
            let searchTriggerFitTimer = null;
            let searchTriggerFitRaf = null;

            function isSearchTriggerRowTight(header) {
                if (!header) return false;
                const head = header.querySelector('.home-section-head');
                const trigger = header.querySelector('.search-trigger');
                const label = header.querySelector('.section-label');
                const tagFilter = header.querySelector('.tag-filter');
                if (!head || !trigger || !label) return false;

                // 先把可能残留的 is-tight 撤掉，才能量到「文字展开时」的真实宽度
                header.classList.remove('is-tight');

                const headStyle = window.getComputedStyle(head);
                const headerStyle = window.getComputedStyle(header);
                const gap = parseFloat(headerStyle.columnGap || headerStyle.gap) || 0;
                const headGap = parseFloat(headStyle.columnGap || headStyle.gap) || 0;

                // 标题 + 搜索按钮的自然宽度
                const naturalHeadWidth =
                    label.scrollWidth + headGap + trigger.scrollWidth;
                // 标签行不换行时的自然宽度
                const naturalTagsWidth = tagFilter ? getTagFilterNaturalWidth(tagFilter) : 0;

                // 整行可用宽度 = 自身内容宽度（不受 justify-content 影响）
                const available = header.clientWidth;

                const needed =
                    naturalHeadWidth + (naturalTagsWidth ? gap + naturalTagsWidth : 0);

                // 留 2px 余量，避开 sub-pixel 取整造成的误判
                if (needed > available + 2) return true;

                // 保险：如果实际渲染已经把标签行挤到了下一行
                //（两者不在一行），同样视为「放不下」，收起搜索文字。
                // 这样即使某处 CSS 没生效，也不会出现「标题一行、标签一行」。
                if (tagFilter) {
                    const headRect = head.getBoundingClientRect();
                    const tagRect = tagFilter.getBoundingClientRect();
                    if (tagRect.top >= headRect.bottom - 2) return true;
                }
                return false;
            }

            // 标签行如果允许换行，scrollWidth 拿不到「不换行时的宽度」，
            // 这里逐个子元素累加，得到真实的自然宽度。
            function getTagFilterNaturalWidth(tagFilter) {
                const gap = parseFloat(window.getComputedStyle(tagFilter).columnGap || '0') || 0;
                let width = 0;
                let count = 0;
                tagFilter.querySelectorAll('.tag-pill').forEach(pill => {
                    width += pill.getBoundingClientRect().width;
                    count += 1;
                });
                if (count > 1) width += gap * (count - 1);
                return width;
            }

            function applySearchTriggerFit() {
                // 只有手机布局才自动收文字；桌面本来就有键盘提示，宽度也够
                const isNarrow = window.matchMedia('(max-width: 600px)').matches;

                // 全部文章页在手机上允许换行（标题一行、标签一行），
                // 换行后第一行只剩「全部文章 + 搜索」，空间充足，
                // 不需要再收起搜索文字。把它从自适应逻辑里排除掉，
                // 同时清掉可能残留的 is-tight / 内联样式。
                const blogHeader = document.querySelector('#view-blog > .section-header');
                if (blogHeader) {
                    blogHeader.classList.remove('is-tight');
                    clearHeaderInlineFit(blogHeader);
                    // 桌面端：标签放不下时独占一行、左对齐标题，
                    // 放得下时紧跟标题靠右。用实测决定用哪种形态。
                    updateBlogTagWrap(blogHeader);
                    // 标签行宽窄变了，重新算「只露两行」的截断位置
                    updateTagFilterCollapse();
                }

                // 首页：始终不换行，空间不够时收起搜索文字
                const headers = document.querySelectorAll('#view-home > .section-header');
                headers.forEach(header => {
                    if (!isNarrow) {
                        header.classList.remove('is-tight');
                        clearHeaderInlineFit(header);
                        return;
                    }
                    // 视图隐藏时 clientWidth 是 0，量不出结果，跳过
                    if (!header.clientWidth) return;
                    const tight = isSearchTriggerRowTight(header);
                    header.classList.toggle('is-tight', tight);
                    // CSS 已经用 flex + margin-left:auto 做了对齐，
                    // 但部分内核（如鸿蒙微信的 ArkWeb）对 flex 自动外边距、
                    // flex-basis 的处理不一致，会出现「标签没贴右」。
                    // 这里再用实测宽度写一次内联样式兜底，跑在 CSS 之后，
                    // 优先级更高，能覆盖掉内核差异。
                    applyHeaderInlineFit(header);
                });
            }

            // 全部文章页（桌面端）的标签形态切换。
            // 标签是从所有文章收集的，数量不定：放得下就让它们紧跟标题靠右；
            // 放不下就整体落到第二行、从左边开始，和「全部文章」对齐——
            // 否则换行后那一坨标签会孤零零地缩在右边，看着和标题脱节。
            // 判断方式：把标题组和标签的自然宽度加起来，跟整行可用宽度比。
            function updateBlogTagWrap(header) {
                if (!header) return;
                // 只有桌面端才有两种形态；手机端 CSS 里已经固定成换行布局
                if (!window.matchMedia('(min-width: 601px)').matches) {
                    header.classList.remove('is-tag-wrap');
                    return;
                }
                const head = header.querySelector('.home-section-head');
                const tagFilter = header.querySelector('.tag-filter');
                if (!head || !tagFilter) return;
                if (!header.clientWidth) return;

                // 先复位，才能量到「标签按内容展开」时的自然宽度
                header.classList.remove('is-tag-wrap');

                const headerStyle = window.getComputedStyle(header);
                const gap = parseFloat(headerStyle.columnGap || headerStyle.gap) || 0;
                const headWidth = head.getBoundingClientRect().width;
                const tagsWidth = getTagFilterNaturalWidth(tagFilter);
                const needed = headWidth + gap + tagsWidth;

                // 留 2px 余量，避开 sub-pixel 取整造成的误判
                header.classList.toggle('is-tag-wrap', needed > header.clientWidth + 2);
            }

            // 实测后把标签行宽度钉死，并把它推到最右。
            // 放得下：宽度 = 内容宽度；放不下：宽度 = 剩余空间（内部横向滚动）。
            //
            // 关键：不依赖 CSS 的 margin-left: auto。
            // 部分内核（鸿蒙微信的 ArkWeb 等）对 flex 自动外边距支持不一致，            // 会出现「标签没贴右」。这里直接用计算出的像素值写死 margin-left，
            // 内联样式优先级最高，任何内核都会照做。
            function applyHeaderInlineFit(header) {
                const head = header.querySelector('.home-section-head');
                const tagFilter = header.querySelector('.tag-filter');
                if (!head || !tagFilter) return;

                // 先清掉上一次的内联宽度，否则会被上次的定宽裁剪，
                // 量出来的内容宽度是错的（越量越窄）
                tagFilter.style.width = '';
                tagFilter.style.marginLeft = '';

                const headerStyle = window.getComputedStyle(header);
                const gap = parseFloat(headerStyle.columnGap || headerStyle.gap) || 0;
                const avail = header.clientWidth;
                const headWidth = head.getBoundingClientRect().width;
                const contentWidth = getTagFilterNaturalWidth(tagFilter);
                // 标签行最多能用的宽度
                const remaining = Math.max(0, avail - headWidth - gap);
                const targetWidth = Math.min(contentWidth, remaining);
                // 放得下就推到最右；放不下就紧贴标题（宽度占满剩余）
                const marginLeft = Math.max(0, Math.round(avail - headWidth - gap - targetWidth));

                tagFilter.style.flex = '0 0 auto';
                tagFilter.style.width = `${Math.round(targetWidth)}px`;
                tagFilter.style.minWidth = '0';
                tagFilter.style.maxWidth = 'none';
                tagFilter.style.marginLeft = `${marginLeft}px`;
                tagFilter.style.marginRight = '0';
                tagFilter.style.overflowX = 'auto';
                tagFilter.style.overflowY = 'hidden';
            }

            function clearHeaderInlineFit(header) {
                const tagFilter = header.querySelector('.tag-filter');
                if (!tagFilter) return;
                tagFilter.style.flex = '';
                tagFilter.style.width = '';
                tagFilter.style.minWidth = '';
                tagFilter.style.maxWidth = '';
                tagFilter.style.marginLeft = '';
                tagFilter.style.marginRight = '';
                tagFilter.style.overflowX = '';
                tagFilter.style.overflowY = '';
            }

            function scheduleSearchTriggerFit() {
                window.clearTimeout(searchTriggerFitTimer);
                searchTriggerFitTimer = window.setTimeout(applySearchTriggerFit, 0);
            }

            // 「置顶」既可能是 pinned 字段，也可能是同名的标签，两处都算
            function isPinnedPost(post) {
                return Boolean(post.pinned) || (post.tags || []).includes('置顶');
            }

            /* 卡片、文章页里「给人看的那个日期」一律走这里：
               写过 updated（且跟发布日期不同）就用 updated，否则用 date。
               注意只影响显示，不影响排序和归档分组——那两处仍然按 date，
               否则老文章改一下就会跳到最新月份里去。 */
            function postDisplayDate(post) {
                const published = String(post.date || '');
                const updated = typeof post.updated === 'string' ? post.updated.trim() : '';
                return updated && updated !== published ? updated : published;
            }

            // 是否「发布后又改过」——决定要不要露发布日/更新时间这类附加信息
            function postHasUpdate(post) {
                const published = String(post.date || '');
                const updated = typeof post.updated === 'string' ? post.updated.trim() : '';
                return Boolean(updated) && updated !== published;
            }

            function getFilteredPosts(tag) {
                const activeTag = tag || 'all';
                const posts = activeTag === 'all'
                    ? [...blogPosts]
                    : activeTag === '置顶'
                        ? blogPosts.filter(isPinnedPost)
                        : blogPosts.filter(p => p.tags.includes(activeTag));
                // 置顶永远排在最前面
                return posts.sort((a, b) => Number(isPinnedPost(b)) - Number(isPinnedPost(a)));
            }

            // 首页「最新」只摊开最近更新的几篇，剩下的都在「文章」页
            const HOME_POST_LIMIT = 6;
            // 首页「全部」每页展示的篇数（两列网格，8 篇正好四行）
            const HOME_PAGE_SIZE = 8;

            // 首页当前筛选下的完整文章池：置顶在最前，其余按展示日期倒序
            function getHomePool() {
                const tag = homeTag === HOME_TAG_LATEST ? 'all' : homeTag;
                return getFilteredPosts(tag).sort((a, b) => {
                    const pinnedDiff = Number(isPinnedPost(b)) - Number(isPinnedPost(a));
                    if (pinnedDiff) return pinnedDiff;
                    // 改过的文章用 updated 参与排序，跟卡片上显示的日期保持一致
                    return postDisplayDate(b).localeCompare(postDisplayDate(a));
                });
            }

            function isHomePaged() {
                return homeTag === HOME_TAG_ALL;
            }

            /* 每页几篇：「全部」看满一屏 8 篇；其余标签（最新 / 置顶 / 随笔）
               一页 6 篇，超过 6 篇就出分页。 */
            function getHomePageSize() {
                return isHomePaged() ? HOME_PAGE_SIZE : HOME_POST_LIMIT;
            }

            function getHomeTotalPages() {
                return Math.max(1, Math.ceil(getHomePool().length / getHomePageSize()));
            }

            /* 首页这次要画的卡片：当前筛选、当前页的那一批。
               「最新」按 6 篇一页翻，「全部」按 8 篇一页翻；
               页码越界（文章删了、从旧快照回来）在这里收回来。 */
            function getHomePosts() {
                const pool = getHomePool();
                const size = getHomePageSize();
                const total = Math.max(1, Math.ceil(pool.length / size));
                homePage = Math.min(Math.max(homePage, 1), total);
                const start = (homePage - 1) * size;
                return pool.slice(start, start + size);
            }

            /* 分页控件：只要不止一页就出现（不限「全部」）。
               页码区最多 4 个槽位，超出的用「…」省略：
                 总页数 ≤ 4      全列         1 2 3 4
                 当前在前 3 页    1 2 3 … N
                 当前在后 3 页    1 … N-2 N-1 N
                 当前在中间       1 … 当前 … N
               后两行是必须的：如果永远只显示「1 2 3 … N」，翻到第 5 页时页码区
               里没有一页是高亮的，人会不知道自己站在哪。 */
            function buildPagerPages(current, total) {
                if (total <= 4) return Array.from({ length: total }, (_, i) => i + 1);
                if (current <= 3) return [1, 2, 3, 'gap', total];
                if (current >= total - 2) return [1, 'gap', total - 2, total - 1, total];
                return [1, 'gap', current, 'gap', total];
            }

            /* 页码按当前状态重画：上一页 / 下一页走到头就禁用，
               当前页用 aria-current 标出来（读屏和样式共用这一个状态）。 */
            function renderHomePager() {
                if (!homePager || !homePagerPages) return;
                const total = getHomeTotalPages();
                // 只有一页时控件没有意义，直接收起（任何标签都一样）
                const visible = total > 1;
                homePager.hidden = !visible;
                if (!visible) {
                    homePagerPages.innerHTML = '';
                    return;
                }
                const current = Math.min(Math.max(homePage, 1), total);
                homePagerPages.innerHTML = buildPagerPages(current, total).map(page =>
                    page === 'gap'
                        ? '<span class="home-pager-gap" aria-hidden="true">…</span>'
                        : `<button type="button" class="home-pager-page" data-page="${page}"${page === current ? ' aria-current="page"' : ''}>${page}</button>`
                ).join('');
                const prev = homePager.querySelector('[data-page="prev"]');
                const next = homePager.querySelector('[data-page="next"]');
                if (prev) prev.disabled = current <= 1;
                if (next) next.disabled = current >= total;
            }

            // 列表开头在文档里的位置（减去吸顶的页头，别让第一行贴到导航条上）
            function homeListScrollTarget() {
                if (!postsListHome) return null;
                const headerOffset = siteHeader ? siteHeader.offsetHeight + 16 : 24;
                return Math.max(0, postsListHome.getBoundingClientRect().top + window.scrollY - headerOffset);
            }

            /* 翻页 / 换筛选后，如果列表开头已经滚出视口，就平滑地回到列表顶部。
               否则从第 2 页开始看时，人还停在上一页滚动到的位置，会以为没翻页。 */
            function scrollHomeListToTop(target) {
                if (typeof target !== 'number') return;
                if (window.scrollY <= target + 8) return;
                window.scrollTo({ top: target, behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
            }

            function goHomePage(page) {
                const next = Math.min(Math.max(page, 1), getHomeTotalPages());
                if (!Number.isFinite(next) || next === homePage) return;
                // 先把起点位置量好：列表淡出时会带 -6px 位移，量晚了会差一截
                const scrollTarget = homeListScrollTarget();
                homePage = next;
                // 页码高亮立刻跟上，别等 120ms 的淡出跑完
                renderHomePager();
                swapPostsList('postsListHome');
                scrollHomeListToTop(scrollTarget);
            }

            if (homePager) {
                homePager.addEventListener('click', function(e) {
                    const button = e.target.closest('[data-page]');
                    if (!button || button.disabled) return;
                    const raw = button.getAttribute('data-page');
                    const page = raw === 'prev' ? homePage - 1 : raw === 'next' ? homePage + 1 : parseInt(raw, 10);
                    goHomePage(page);
                });
            }

            /* 首页底部「查看全部文章 →」带上总篇数，省得点进去才知道有多少篇。
               数量取「文章」视图里的全部文章（不加标签筛选），和点进去看到的条数一致。
               直接写 textContent、不在里面套 <span>：那条 data-nav="blog" 的点击
               判断用的是 e.target.matches(...)，多包一层元素会让点击落空。 */
            function syncAllPostsCount() {
                const link = document.getElementById('viewAllPosts');
                if (!link || !blogPosts.length) return;
                link.textContent = `查看全部 ${blogPosts.length} 篇文章 →`;
            }

            /* 记住每个列表上次是按哪个筛选画的。
               从文章返回、或者来回切视图时会重新调用 renderPostsList，
               内容其实没变却整块重画——卡片里的图片被重建，
               「模糊 → 清晰」的淡入又放一遍，看着就是闪。 */
            const postsRenderKeys = new Map();

            /* 每个列表最近一次「淡出后重画」的编号。
               期间又切了筛选时，靠它把前一次排队的回调作废，
               避免慢一步的旧数据把新内容盖回去。 */
            const listSwapTokens = new Map();

            function prefersReducedMotion() {
                return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
            }

            /* 切换筛选 / 翻页的统一入口：旧卡片先整体淡出 120ms，再换内容淡入。
               直接 innerHTML 覆盖是一帧硬切——卡片"啪"地换掉，列表高度也跟着跳；
               淡出这 120ms 里高度变化藏在透明里，看起来是一次交叉过渡。
               入场动画仍由 renderPostsList 的 animate 分支负责（.post-card-enter）。
               注意：卡片本身的尺寸一点没动，高度差只在这里用动画吸收。 */
            function swapPostsList(containerId) {
                const container = document.getElementById(containerId);
                if (!container) return;
                const token = (listSwapTokens.get(containerId) || 0) + 1;
                listSwapTokens.set(containerId, token);
                // 上一轮的高度过渡还没跑完就又要切：先把残留的内联高度清掉
                clearListHeight(container);
                // 没有旧卡片（首屏 / 骨架还在）/ 用户要求减弱动效：直接画
                if (!container.querySelector('.post-card') || prefersReducedMotion()) {
                    renderPostsList(containerId, true);
                    return;
                }
                // 换内容前后各量一次高度：6 篇 ↔ 8 篇差一整行，硬切会让
                // 下面「查看全部」和「本周折腾」整体跳一下，这里让它滑过去
                const fromHeight = container.getBoundingClientRect().height;
                container.classList.add('is-filtering');
                window.setTimeout(function() {
                    if (listSwapTokens.get(containerId) !== token) return;
                    renderPostsList(containerId, true);
                    container.classList.remove('is-filtering');
                    animateListHeight(container, fromHeight);
                }, 120);
            }

            /* 列表高度过渡：把容器高度先钉在换内容前的高度，再过渡到新高度。
               overflow: hidden 只在过渡这 260ms 里临时挂——高度比内容矮时，
               卡片会溢出压到下面的「查看全部」上；结束后把内联样式全部摘掉，
               回到自然高度，字体缩放、窗口变宽都不用再管。 */
            function animateListHeight(container, fromHeight) {
                if (!fromHeight || prefersReducedMotion()) return;
                const toHeight = container.getBoundingClientRect().height;
                if (!toHeight || Math.abs(toHeight - fromHeight) < 1) return;
                container.style.height = fromHeight + 'px';
                container.style.overflow = 'hidden';
                // 先把起始高度应用掉，否则同一帧里改两次 height 会被合并成一次
                void container.offsetHeight;
                container.style.transition = 'height 0.26s cubic-bezier(0.4, 0, 0.2, 1)';
                container.style.height = toHeight + 'px';
                let finished = false;
                const finish = function() {
                    if (finished) return;
                    finished = true;
                    container.removeEventListener('transitionend', onEnd);
                    clearListHeight(container);
                };
                // 只认 height 的结束事件：卡片入场动画的 transitionend 也会冒泡上来
                const onEnd = function(e) {
                    if (e.target === container && e.propertyName === 'height') finish();
                };
                container.addEventListener('transitionend', onEnd);
                // 兜底：切到后台 / 打断过渡时 transitionend 不一定来
                window.setTimeout(finish, 400);
            }

            function clearListHeight(container) {
                container.style.height = '';
                container.style.overflow = '';
                container.style.transition = '';
            }

            /* 标题跟着筛选走：「最新」→ 最新文章，「全部」→ 全部文章。
               两个都是四字，宽度不变，不用重新量搜索入口。 */
            function syncHomeSectionLabel() {
                if (!homePostsLabel) return;
                homePostsLabel.textContent = isHomePaged() ? '全部文章' : '最新文章';
            }

            /* 首页骨架屏退场。
               直接把骨架删掉（innerHTML 整个覆盖）是一帧硬切：灰块瞬间消失、
               卡片瞬间出现，像闪了一下。这里换个做法——量下骨架此刻的位置和高度，
               把它摘下来改成 fixed 定位盖在原地，让真实卡片在下面顶上来，
               再让它淡出：骨架和内容在同一次重排里完成交替，看到的是交叉淡化。
               尺寸按退场瞬间的 rect 写死，新内容比骨架高或矮都不会把它拉变形。 */
            function releaseSkeleton(container) {
                const skeleton = container.querySelector('.home-skeleton');
                if (!skeleton) return;
                const rect = skeleton.getBoundingClientRect();
                skeleton.classList.add('home-skeleton--ghost');
                skeleton.style.left = rect.left + 'px';
                skeleton.style.top = rect.top + 'px';
                skeleton.style.width = rect.width + 'px';
                skeleton.style.height = rect.height + 'px';
                // 先搬出列表：下面 innerHTML 会把列表整个换掉，
                // 留在里面只会被一起删掉，动画也就无从谈起
                document.body.appendChild(skeleton);
                // 等下一帧再加 is-leaving。同一帧里刚插入就写 opacity:0，
                // 起始态不会被算进过渡，整段动画会被跳过（直接消失）
                if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                    // 减弱动效时没有过渡，跳过这一帧等待，否则影子会实心闪一下
                    skeleton.classList.add('is-leaving');
                } else {
                    requestAnimationFrame(function () {
                        skeleton.classList.add('is-leaving');
                    });
                }
                // 淡出 260ms，多留一点余量再摘节点
                window.setTimeout(function () {
                    skeleton.remove();
                }, 420);
            }

            function renderPostsList(containerId, animate = false) {
                const container = document.getElementById(containerId);
                if (!container) return;
                const isHomeList = postsListHome && container === postsListHome;
                const posts = isHomeList ? getHomePosts() : getFilteredPosts(blogTag);
                const listKey = (isHomeList ? 'home:' : 'blog:') + (isHomeList ? homeTag : blogTag)
                    + (isHomeList ? ':' + homePage : '');
                // 列表没重画，页码和标题也可能需要同步（比如从文章返回首页）
                if (isHomeList) {
                    syncHomeSectionLabel();
                    renderHomePager();
                }
                // 换筛选 / 翻页、或明确要求播入场动画（animate）时才真的重画
                if (!animate && postsRenderKeys.get(containerId) === listKey && container.firstChild) {
                    /* 列表没重画，但它可能刚从 display:none 显示出来
                       （之前量不到尺寸、没能登记），这里补一次 */
                    refreshScrollReveal(container);
                    return;
                }
                postsRenderKeys.set(containerId, listKey);
                /* 这一帧是即时局部重画：把可能在跑的淡出/高度过渡中止掉，
                   否则 120ms 后那次定时回调会用旧数据把列表盖回去。 */
                if (!animate) {
                    listSwapTokens.set(containerId, (listSwapTokens.get(containerId) || 0) + 1);
                    container.classList.remove('is-filtering');
                    clearListHeight(container);
                }
                if (posts.length === 0) {
                    releaseSkeleton(container);
                    container.innerHTML = '<p style="color:#999;text-align:center;padding:30px 0;">暂无文章</p>';
                    return;
                }
                // 首屏：骨架在场就交叉淡出，卡片本身不再播入场动画
                // （不然透明度从 0 起步，骨架淡掉的那 260ms 里会看到一块空白）
                const fromSkeleton = !!container.querySelector('.home-skeleton');
                releaseSkeleton(container);
                container.innerHTML = posts.map(p => {
                    // 卡片顶部的元信息行：日期 + 主标签（当作分类）+ 其余标签做成 #胶囊。
                    // 日期从原来的统计行挪到最上面，和标签排成一行，层次更干净。
                    // 「置顶」是作者用来标记文章的一个标签，不适合当分类读，
                    // 所以单独做成前面那枚「置顶」徽标（pinned 字段同样会触发）。
                    const allTags = p.tags || [];
                    const isPinned = p.pinned || allTags.includes('置顶');
                    const visibleTags = allTags.filter(t => t !== '置顶');
                    const firstTag = visibleTags[0] || '文章';
                    const restTags = visibleTags.slice(1);
                    /* 真实评论数：由 tools/build-comment-counts.js 在构建时从
                       giscus（GitHub Discussions）抓下来，写进 js/comment-counts.js。
                       查不到的（还没人评论、discussion 尚未创建）一律是 0。 */
                    const commentCount = (window.BLOG_COMMENT_COUNTS || {})[p.id] || 0;
                // ================ 二级菜单默认选项 ================
                    // url 里可以用占位符：{id} 换成文章 id，{title} 换成文章标题。
                    // 「问题反馈」和「查看评论」用 type: 'feedback' / 'comments'：
                    // 都是站内切视图，不整页跳转。
                    const menuItems = articleMenus[p.id] || [
                        { label: '复制文章链接', type: 'share' },
                        { label: '查看评论', type: 'comments' },
                        { label: '问题反馈', type: 'feedback' },
                    ];
                    const menuLinks = menuItems.map(item => {
                        if (item.type === 'article') {
                            return `<button class="post-menu-item" type="button" role="menuitem" data-action="article"><i class="ri-article-line"></i>${escapeHtml(item.label)}</button>`;
                        }
                        // 分享：直接复制这篇文章的链接（?article=id）
                        if (item.type === 'share') {
                            return `<button class="post-menu-item" type="button" role="menuitem" data-action="share"><i class="ri-link"></i>${escapeHtml(item.label)}</button>`;
                        }
                        // 反馈 / 评论：站内切视图。做成按钮而不是带 URL 的链接，
                        // 否则整页重载，回来还得重新渲染一遍文章
                        if (item.type === 'feedback') {
                            return `<button class="post-menu-item" type="button" role="menuitem" data-action="feedback"><i class="ri-feedback-line"></i>${escapeHtml(item.label)}</button>`;
                        }
                        if (item.type === 'comments') {
                            return `<button class="post-menu-item" type="button" role="menuitem" data-action="comments"><i class="ri-chat-3-line"></i>${escapeHtml(item.label)}</button>`;
                        }
                        let url = item.type === 'externalPage' ? p.externalPage : item.url;
                        if (!url) return '';
                        // 替换 URL 模板中的占位符
                        url = url.replace(/{id}/g, p.id).replace(/{title}/g, encodeURIComponent(p.title));
                        // 注意命名顺序：Remix Icon 里是 arrow-right-up，没有 arrow-up-right。
                        // 之前这里写反了顺序，字体里查不到那个类名，
                        // 菜单里「自定义链接」那一项的图标一直是空白（不会报错，只是不显示）。
                        const icon = item.type === 'externalPage' ? 'ri-external-link-line' : 'ri-arrow-right-up-line';
                        const target = new URL(url, window.location.href).origin === window.location.origin
                            ? ''
                            : ' target="_blank" rel="noopener noreferrer"';
                        return `<a class="post-menu-item" role="menuitem" href="${escapeHtml(url)}"${target}><i class="${icon}"></i>${escapeHtml(item.label)}</a>`;
                    }).join('');

                    return `
                        <article class="task post-card${animate && !fromSkeleton ? ' post-card-enter' : ''}" data-article-id="${p.id}" draggable="true">
                            <div class="tags">
                                <div class="tags-left">
                                    ${isPinned ? '<span class="tag-pinned" title="置顶文章"><i class="ri-pushpin-2-line" aria-hidden="true"></i></span><span class="tag-pinned-label">置顶</span>' : ''}
                                    <span class="tag-cat">${firstTag}</span>
                                    <time class="post-card-date" datetime="${postDisplayDate(p)}">${postDisplayDate(p)}</time>
                                </div>
                                <button class="options" type="button" aria-label="更多选项" aria-haspopup="menu" aria-expanded="false">
                                    <svg xml:space="preserve" viewBox="0 0 41.915 41.916" xmlns="http://www.w3.org/2000/svg" id="Capa_1" version="1.1" fill="#000000" aria-hidden="true"><g stroke-width="0" id="SVGRepo_bgCarrier"></g><g stroke-linejoin="round" stroke-linecap="round" id="SVGRepo_tracerCarrier"></g><g id="SVGRepo_iconCarrier"><g><g><path d="M11.214,20.956c0,3.091-2.509,5.589-5.607,5.589C2.51,26.544,0,24.046,0,20.956c0-3.082,2.511-5.585,5.607-5.585 C8.705,15.371,11.214,17.874,11.214,20.956z"></path><path d="M26.564,20.956c0,3.091-2.509,5.589-5.606,5.589c-3.097,0-5.607-2.498-5.607-5.589c0-3.082,2.511-5.585,5.607-5.585 C24.056,15.371,26.564,17.874,26.564,20.956z"></path><path d="M41.915,20.956c0,3.091-2.509,5.589-5.607,5.589c-3.097,0-5.606-2.498-5.606-5.589c0-3.082,2.511-5.585,5.606-5.585 C39.406,15.371,41.915,17.874,41.915,20.956z"></path></g></g></g></svg>
                                </button>
                                <div class="post-menu" role="menu" hidden>
                                    <div class="post-menu-body" role="presentation">${menuLinks}</div>
                                </div>
                            </div>
                            <h3 class="task-title"><a href="posts/${p.id}/">${p.title}</a></h3>
                            <p class="task-excerpt">${p.excerpt}</p>
                            <div class="stats">
                                <div class="stats-main">
                                    <div><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><g stroke-width="0" id="SVGRepo_bgCarrier"></g><g stroke-linejoin="round" stroke-linecap="round" id="SVGRepo_tracerCarrier"></g><g id="SVGRepo_iconCarrier"><path stroke-linejoin="round" stroke-linecap="round" stroke-width="1.5" d="M16 10H16.01M12 10H12.01M8 10H8.01M3 10C3 4.64706 5.11765 3 12 3C18.8824 3 21 4.64706 21 10C21 15.3529 18.8824 17 12 17C11.6592 17 11.3301 16.996 11.0124 16.9876L7 21V16.4939C4.0328 15.6692 3 13.7383 3 10Z"></path></g></svg>${commentCount}</div>
                                </div>
                                ${restTags.length ? `<div class="post-card-tags">${restTags.map(t => `<span class="tag">#${escapeHtml(t)}</span>`).join('')}</div>` : ''}
                            </div>
                        </article>
                    `;
                }).join('');
                container.querySelectorAll('.post-card').forEach(card => {
                    /* 入场动画播完就摘掉类。动画已经改用独立 translate 属性，
                       不会压住悬停的 transform；但类留着会让卡片一直处于
                       「带动画」的状态，悬停重绘时多一层合成开销。 */
                    card.addEventListener('animationend', function(e) {
                        if (e.animationName === 'postCardEnter') card.classList.remove('post-card-enter');
                    });
                    card.addEventListener('click', function(e) {
                        if (e.target.closest('.options, .post-menu')) return;
                        /* 标题现在是真链接（href 指向 /posts/<id>/，给爬虫和
                           「在新标签打开」用），点它别走浏览器默认跳转：
                           站内打开交给 openArticle，整页重载会丢掉视图历史。
                           按着修饰键 / 中键时放行，让浏览器开新标签。 */
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                        e.preventDefault();
                        const id = parseInt(this.getAttribute('data-article-id'));
                        openArticle(id);
                    });
                    // 移动端按下卡片时的触感反馈。
                    // 只在自己写这个类时才缩小：点在三点按钮或菜单上时不缩小，
                    // 否则菜单一展开整张卡片会缩一下再弹回去，看起来像在跳动。
                    card.addEventListener('pointerdown', function(e) {
                        if (e.target.closest('.options, .post-menu')) return;
                        card.classList.add('is-pressed');
                    });
                    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function(type) {
                        card.addEventListener(type, function() {
                            card.classList.remove('is-pressed');
                        });
                    });
                });
                container.querySelectorAll('.options').forEach(button => {
                    button.addEventListener('click', function(e) {
                        e.stopPropagation();
                        const card = this.closest('.post-card');
                        if (!card) return;
                        /* 再点一次就是收起，和播放列表的列表按钮一个节奏 */
                        if (card.classList.contains('menu-open')) closePostMenu(card, 'tap');
                        else openPostMenu(card);
                    });
                });
                container.querySelectorAll('.post-menu [data-action="article"]').forEach(button => {
                    button.addEventListener('click', function(e) {
                        e.stopPropagation();
                        const card = this.closest('.post-card');
                        closePostMenu(card, 'tap');
                        openArticle(parseInt(card.getAttribute('data-article-id')));
                    });
                });
                container.querySelectorAll('.post-menu [data-action="share"]').forEach(button => {
                    button.addEventListener('click', function(e) {
                        e.stopPropagation();
                        const card = this.closest('.post-card');
                        closePostMenu(card, 'tap');
                        const post = blogPosts.find(item => item.id === parseInt(card.getAttribute('data-article-id'), 10));
                        // 菜单项写的是「复制链接」，就只复制，不弹系统分享面板
                        if (post) copyArticleLink(post);
                    });
                });
                container.querySelectorAll('.post-menu [data-action="comments"]').forEach(button => {
                    button.addEventListener('click', function(e) {
                        e.stopPropagation();
                        const card = this.closest('.post-card');
                        closePostMenu(card, 'tap');
                        const post = blogPosts.find(item => item.id === parseInt(card.getAttribute('data-article-id'), 10));
                        openComments(post || null);
                    });
                });
                container.querySelectorAll('.post-menu [data-action="feedback"]').forEach(button => {
                    button.addEventListener('click', function(e) {
                        e.stopPropagation();
                        const card = this.closest('.post-card');
                        closePostMenu(card, 'tap');
                        const post = blogPosts.find(item => item.id === parseInt(card.getAttribute('data-article-id'), 10));
                        openFeedback(post || null);
                    });
                });
                container.querySelectorAll('.post-menu a').forEach(link => {
                    link.addEventListener('click', function(e) {
                        e.stopPropagation();
                        const card = this.closest('.post-card');
                        closePostMenu(card, 'tap');
                        // 同标签页跳转到其它 HTML 页面时，先记住当前界面
                        if (this.target !== '_blank') saveViewState();
                    });
                });
                /* 新卡片登记「滚动出现」：只有还在视口下方的才会被藏起来，
                   已经在屏幕里的是直接可见的（首屏 / 翻页后落在顶部都一样）。 */
                refreshScrollReveal(container);
            }

            // ==================== 本周折腾 ====================
            // 数据在 js/tweaks-data.js：首页只露前三张，
            // 「全部折腾」切到站内的折腾视图（#view-tweaks）看完整列表，
            // 两处共用同一份数组。
            const blogTweaks = Array.isArray(window.BLOG_TWEAKS) ? window.BLOG_TWEAKS : [];

            function renderTweaks() {
                const list = document.getElementById('tweakList');
                if (!list) return;
                /* 首页这三张只是「看一眼」：不加 role/tabindex，也不挂点击，
                   进完整列表只走右上角「全部折腾 →」。 */
                list.innerHTML = blogTweaks.map(item => `
                    <article class="tweak-card">
                        <div class="tweak-meta">
                            <time class="tweak-date" datetime="${item.iso}">${item.date}</time>
                            <span class="tweak-cat"><span class="tweak-emoji" aria-hidden="true">${item.emoji}</span>${escapeHtml(item.label)}</span>
                        </div>
                        <p class="tweak-text">${escapeHtml(item.text)}</p>
                    </article>`).join('');
            }

            // 「全部折腾」：切到站内的折腾视图（不占导航栏，走视图历史，
            // 返回键能退回首页原位），进列表顶部。
            function openTweaksView() {
                viewScrollPositions.tweaks = 0;
                navigateToView('tweaks');
                window.scrollTo({ top: 0, behavior: 'instant' });
            }

            (function bindTweakAll() {
                const allLink = document.getElementById('tweakAll');
                if (!allLink) return;
                allLink.addEventListener('click', function(e) {
                    e.preventDefault();
                    openTweaksView();
                });
            })();

            // 折腾视图的完整列表（首页只露前三张，这里全给）
            function renderTweaksFeed() {
                const feed = document.getElementById('tweaksFeed');
                if (!feed) return;
                if (!blogTweaks.length) {
                    feed.innerHTML = '<p class="tweaks-empty">还没有记录。</p>';
                    return;
                }
                feed.innerHTML = blogTweaks.map(item => `
                    <article class="tweak-entry">
                        <div class="tweak-meta">
                            <time class="tweak-date" datetime="${item.iso}">${item.date}</time>
                            <span class="tweak-cat"><span class="tweak-emoji" aria-hidden="true">${item.emoji}</span>${escapeHtml(item.label)}</span>
                        </div>
                        <p class="tweak-text">${escapeHtml(item.text)}</p>
                    </article>`).join('');
            }

            // ==================== 时间线 ====================
            // 按「年 → 月 → 文章」把 blogPosts 归一遍，年、月都能折叠。
            // 不另外维护数据：新发一篇，这里自动就多一条。
            const MONTH_LABEL = ['1 月', '2 月', '3 月', '4 月', '5 月', '6 月',
                '7 月', '8 月', '9 月', '10 月', '11 月', '12 月'];

            function buildTimeline() {
                const byYear = new Map();
                // 日期倒序：新的年份、月份和文章都排在最前面。
                // 一律用 postDisplayDate：改过的文章按最近更新日排/归月，跟卡片一致
                const posts = [...blogPosts].sort((a, b) => postDisplayDate(b).localeCompare(postDisplayDate(a)));
                posts.forEach(post => {
                    const raw = postDisplayDate(post);
                    const matched = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
                    if (!matched) return;
                    const year = matched[1];
                    const month = matched[2];
                    if (!byYear.has(year)) byYear.set(year, new Map());
                    const months = byYear.get(year);
                    if (!months.has(month)) months.set(month, []);
                    months.get(month).push({
                        id: post.id,
                        title: post.title,
                        // 时间线里只写「月.日」，年份已经在上一级了
                        day: `${Number(month)}.${Number(matched[3])}`,
                    });
                });

                return Array.from(byYear.entries()).map(([year, months]) => {
                    const monthList = Array.from(months.entries()).map(([month, list]) => ({
                        month,
                        label: MONTH_LABEL[Number(month) - 1] || `${Number(month)} 月`,
                        posts: list,
                    }));
                    return {
                        year,
                        count: monthList.reduce((sum, item) => sum + item.posts.length, 0),
                        months: monthList,
                    };
                });
            }

            /* 首页时间线下面的标签云：2 篇以上的标签，篇数多的在前，最多 9 个。
               排序直接用 getTagStats()，和文章页标签栏是同一套规则
               （篇数 → 更新时间 → 拼音），两处不会打架。
               点一下等于「去文章页 + 筛到这个标签」，省得自己再找一遍。 */
            function renderTagCloud() {
                const mount = document.getElementById('tagCloud');
                if (!mount) return;
                const section = document.getElementById('tagCloudSection');

                const top = getTagStats()
                    .filter(item => item.count >= TAG_CLOUD_MIN_POSTS)
                    .slice(0, TAG_CLOUD_LIMIT);
                if (!top.length) {
                    mount.innerHTML = '';
                    // 一个够格的标签都没有时，连标题和「全部标签」一起收起来
                    if (section) section.hidden = true;
                    return;
                }
                if (section) section.hidden = false;

                mount.innerHTML = top.map(item =>
                    `<button type="button" class="tag-pill" data-cloud-tag="${escapeHtml(item.name)}">${escapeHtml(item.name)}<span class="tag-pill-count">#${item.count}</span></button>`
                ).join('');

                mount.querySelectorAll('[data-cloud-tag]').forEach(pill => {
                    pill.addEventListener('click', function () {
                        setTagOfView('blog', this.getAttribute('data-cloud-tag'));
                        // 只改文章页那一行的选中态；首页的行没变，不用跟着重建
                        syncTagPillsActive('tagFilterBlog');
                        renderPostsList('postsListBlog', true);
                        // 清掉记忆里的位置，否则跳过去会被「恢复上次位置」拽回来
                        viewScrollPositions.blog = 0;
                        navigateToView('blog');
                        window.scrollTo({ top: 0, behavior: 'instant' });
                    });
                });

                fitTagCloud();
            }

            /* 标签云只占一行：按实际宽度决定露出几个。
               为什么不用 CSS 的 nowrap + overflow 了事：那样右边缘会把胶囊切一半，
               而且露出几个是浏览器决定的、脚本不知道。
               做法是把全部候选先显示出来量一遍（hidden 的元素量出来是 0，会误判），
               再从第一个越界的开始，把它和它后面的全部隐掉。 */
            function fitTagCloud() {
                const mount = document.getElementById('tagCloud');
                if (!mount) return;
                /* 首页视图还是 display:none 时量出来全是 0，照这么算会把 9 个标签
                   全隐掉。等 switchView 把它显示出来再算（那里有第二次调用）。 */
                if (!mount.clientWidth) return;
                const items = Array.from(mount.querySelectorAll('[data-cloud-tag]'));
                if (!items.length) return;

                items.forEach(item => { item.hidden = false; });
                const rightEdge = mount.getBoundingClientRect().right;

                let overflowed = false;
                items.forEach(item => {
                    /* 一旦有一个放不下，后面的就不能再靠「量出来还在容器里」来判断：
                       hidden 会让后面的元素前移，逐个判断会得出「它挤得下」的错觉。 */
                    if (overflowed || item.getBoundingClientRect().right > rightEdge + 1) {
                        overflowed = true;
                        item.hidden = true;
                    }
                });
            }

            /* 标签总览：每个标签都指向构建出来的 /tags/<标签>/ 独立页。
               href 是**真链接**：地址栏里的地址天然可以复制、可以直接发人，
               禁用 JS / 爬虫直接打开时也落到那份静态标签页；
               有 JS 时由下面的点击拦截在站内 #view-tag 渲染，返回不整页重载。
               链接要按站点根拼，不能写相对路径 —— 站内某个视图的地址不一定是根，
               相对路径会拼到 /posts/<id>/tags/ 下面去。 */
            function buildTagUrl(tag) {
                return siteBasePath() + 'tags/' + encodeURIComponent(tag) + '/';
            }

            /* 标签详情（#view-tag）：与构建出来的 /tags/<标签>/ 静态页同一套内容口径
               （公开文章、按 updated/date 倒序、同日期 id 倒序）。 */
            function renderTagView(tag) {
                if (!viewTag) return;
                const titleEl = document.getElementById('tagViewTitle');
                const leadEl = document.getElementById('tagViewLead');
                const listEl = document.getElementById('tagViewList');
                const name = String(tag || '');
                const posts = (Array.isArray(window.BLOG_POSTS) ? window.BLOG_POSTS : [])
                    .filter(function (post) {
                        return post && post.isPublic !== false && Array.isArray(post.tags)
                            && post.tags.map(String).indexOf(name) >= 0;
                    })
                    .slice()
                    .sort(function (a, b) {
                        const diff = String(b.updated || b.date || '').localeCompare(String(a.updated || a.date || ''));
                        return diff !== 0 ? diff : (Number(b.id) || 0) - (Number(a.id) || 0);
                    });
                const latest = posts.length ? String(posts[0].updated || posts[0].date || '').slice(0, 10) : '';
                if (titleEl) titleEl.textContent = name;
                if (leadEl) {
                    leadEl.textContent = posts.length
                        ? '共 ' + posts.length + ' 篇文章' + (latest ? '，最新一篇写于 ' + latest : '') + '。按时间倒序。'
                        : '还没有这个标签下的文章。';
                }
                if (listEl) {
                    listEl.innerHTML = posts.map(function (post) {
                        const date = String(post.updated || post.date || '').slice(0, 10);
                        return '<li><a class="tag-post-item" href="' + escapeHtml(buildArticleUrl(post.id)) + '" data-tag-article="' + post.id + '">' +
                            '<span class="tag-post-date">' + escapeHtml(date) + '</span>' +
                            '<span class="tag-post-title">' + escapeHtml(post.title || '') + '</span>' +
                            '</a></li>';
                    }).join('');
                }
            }

            function navigateToTag(tag) {
                const name = String(tag || '');
                if (!name) return;
                if (currentView === 'tag' && currentTagName === name) return;
                if (currentView === 'article') {
                    articleHistoryEntryActive = false;
                    returningFromArticleButton = false;
                    try {
                        history.replaceState({ annieView: 'tag', annieTag: name }, '', window.location.href);
                    } catch (e) {}
                } else {
                    rememberEntryScroll();
                    try {
                        /* 直接打开 ?view=xxx（历史记录里没有 annieView）时先给当前这条
                           补上视图标记，返回键 / 「返回」才知道要回到哪一页。 */
                        const currentState = Object.assign({}, history.state || {});
                        if (!currentState.annieView) {
                            currentState.annieView = currentView;
                            history.replaceState(currentState, '', window.location.href);
                        }
                        history.pushState({ annieView: 'tag', annieTag: name }, '', window.location.href);
                    } catch (e) {}
                }
                currentTagName = name;
                switchView('tag');
                window.scrollTo({ top: 0, behavior: 'instant' });
            }

            /* 和 tools/build-posts.js 的 TAG_PAGE_MIN_POSTS 保持一致：
               那边只给 2 篇以上的标签生成页面，这边就只列这些，
               否则会列出点进去 404 的链接。改数字记得两边一起改。 */
            const TAG_PAGE_MIN_POSTS = 2;

            function renderTagLanding() {
                if (!tagLandingList) return;
                const stats = getTagStats().filter(function (item) {
                    return item.count >= TAG_PAGE_MIN_POSTS;
                });
                if (!stats.length) {
                    tagLandingList.innerHTML = '<p class="tag-landing-empty">还没有文章数达到 2 篇的标签。</p>';
                    return;
                }
                tagLandingList.innerHTML = stats.map(function (item) {
                    return '<a class="tag-landing-item" href="' + escapeHtml(buildTagUrl(item.name)) + '">' +
                        '<span class="tag-landing-name">' + escapeHtml(item.name) + '</span>' +
                        '<span class="tag-landing-count">' + item.count + ' 篇</span>' +
                        '<i class="ri-arrow-right-line" aria-hidden="true"></i>' +
                    '</a>';
                }).join('');
            }

            /* 标签总览底部「回到首页」。
               只调 goHome()，不碰 viewScrollPositions —— switchView('home') 会把
               离开首页时记下的位置还回去。和文章列表页那个「首页」胶囊按钮不一样，
               那个的语义是「回首页顶部」。 */
            (function bindTagsBackHome() {
                const back = document.getElementById('tagsBackHome');
                if (!back) return;
                back.addEventListener('click', function (e) {
                    e.preventDefault();
                    goHome();
                });
            })();

            /* 站内标签详情的「返回」：和静态标签页同一套逻辑——有上一页就后退
               （保留离开时的视图和滚动位置），直接进来才回首页。 */
            (function bindTagViewBack() {
                const back = document.getElementById('tagViewBack');
                if (!back) return;
                back.addEventListener('click', function (e) {
                    e.preventDefault();
                    if (window.history.length > 1) window.history.back();
                    else goHome();
                });
            })();

            // 「全部标签」入口：站内切视图，不整页刷新
            (function bindTagAll() {
                const allLink = document.getElementById('tagAll');
                if (!allLink) return;
                allLink.addEventListener('click', function (e) {
                    e.preventDefault();
                    navigateToView('tags');
                });
            })();

            function renderTimeline() {
                const mount = document.getElementById('timelineMount');
                if (!mount) return;
                renderTagCloud();
                const years = buildTimeline();
                if (!years.length) {
                    mount.innerHTML = '<p class="tl-empty">还没有文章。</p>';
                    return;
                }
                mount.innerHTML = years.map((yearGroup, yearIndex) => {
                    // 默认只展开最新的那一年，其余年份收起来
                    const yearOpen = yearIndex === 0;
                    const months = yearGroup.months.map((monthGroup, monthIndex) => {
                        // 默认展开最新的那个月
                        const monthOpen = yearOpen && monthIndex === 0;
                        const posts = monthGroup.posts.map(post => `
                            <li class="tl-post">
                                <span class="tl-date">${post.day}</span>
                                <a class="tl-post-title" href="posts/${post.id}/" data-timeline-article="${post.id}">${escapeHtml(post.title)}</a>
                            </li>`).join('');
                        return `
                            <div class="tl-month${monthOpen ? ' is-open' : ''}">
                                <button class="tl-month-head" type="button" aria-expanded="${monthOpen}">
                                    <span class="tl-month-label">${monthGroup.label}</span>
                                    <span class="tl-side">
                                        <span class="tl-count">${monthGroup.posts.length} 篇</span>
                                        <i class="ri-arrow-right-s-line" aria-hidden="true"></i>
                                    </span>
                                </button>
                                <ul class="tl-posts">${posts}</ul>
                            </div>`;
                    }).join('');

                    return `
                        <div class="tl-year${yearOpen ? '' : ' is-collapsed'}">
                            <button class="tl-year-head" type="button" aria-expanded="${yearOpen}">
                                <span class="tl-year-label">${yearGroup.year}</span>
                                <span class="tl-side">
                                    <span class="tl-count">${yearGroup.count} 篇</span>
                                    <i class="ri-arrow-down-s-line" aria-hidden="true"></i>
                                </span>
                            </button>
                            <div class="tl-months">${months}</div>
                        </div>`;
                }).join('');
            }

            // 月份展开 / 收起：把高度从当前值补到目标值，动画结束就撤掉，
            // 高度还回 CSS 里的 auto / 0，排版不会留下写死的像素。
            const collapseAnimations = new WeakMap();
            const timelineReduceMotion = window.matchMedia
                ? window.matchMedia('(prefers-reduced-motion: reduce)')
                : null;

            function animateCollapse(list, start, end, onSettled) {
                const settle = typeof onSettled === 'function' ? onSettled : null;
                if (start === end
                    || typeof list.animate !== 'function'
                    || (timelineReduceMotion && timelineReduceMotion.matches)) {
                    /* 没有动画也要结算一次，否则这种路径下展开后
                       新露出的行永远不会被重新登记。 */
                    if (settle) window.requestAnimationFrame(settle);
                    return;
                }
                // 动画期间才裁切（见 .tl-months.is-animating 的注释）
                list.classList.add('is-animating');
                const cleanup = () => list.classList.remove('is-animating');
                const anim = list.animate(
                    [{ height: `${start}px` }, { height: `${end}px` }],
                    { duration: 280, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)' }
                );
                anim.onfinish = function () {
                    cleanup();
                    if (settle) settle();
                };
                /* 取消不结算：280ms 内连点时，后一段动画会自己收尾，
                   用中间高度去登记会判错位置。 */
                anim.oncancel = cleanup;
                collapseAnimations.set(list, anim);
            }

            // 年 / 月共用：给 host 切一个类，再让 list 的高度从当前值补到目标值
            function toggleCollapse(host, list, open, applyClass) {
                if (!list) return;
                // 先记下当前可见高度（可能正处在上一段动画里，接得上）
                const start = list.getBoundingClientRect().height;
                const previous = collapseAnimations.get(list);
                if (previous) previous.cancel();

                /* 展开前把待出现的行退回未登记（动画期间内容必须可见），
                   收起前先停掉在播的行级动画，再退回未登记。 */
                if (open) {
                    resetRevealWithin(host);
                } else {
                    cancelRevealWithin(host);
                    resetRevealWithin(host);
                }

                applyClass(host, open);
                // 量一次目标状态的自然高度：展开是内容高度，收起是 0
                list.style.height = 'auto';
                const natural = list.getBoundingClientRect().height;
                list.style.height = '';
                /* 展开要等高度动画结束再登记：用最终几何判断首屏，
                   视口内的直接显示，视口下方的等滚动再逐项出现。 */
                animateCollapse(list, start, open ? natural : 0, open
                    ? function () { refreshScrollReveal(host); }
                    : undefined);
            }

            function setMonthOpen(monthEl, open) {
                toggleCollapse(monthEl, monthEl.querySelector('.tl-posts'), open,
                    (host, next) => host.classList.toggle('is-open', next));
            }

            function setYearOpen(yearEl, open) {
                // 年份的类是反过来的：收起才有 is-collapsed
                toggleCollapse(yearEl, yearEl.querySelector('.tl-months'), open,
                    (host, next) => host.classList.toggle('is-collapsed', !next));
            }

            // 年 / 月折叠与文章跳转都用事件委托，重绘后不用重新绑
            (function bindTimeline() {
                const mount = document.getElementById('timelineMount');
                if (!mount) return;
                mount.addEventListener('click', function(e) {
                    const monthHead = e.target.closest('.tl-month-head');
                    if (monthHead) {
                        const month = monthHead.closest('.tl-month');
                        const open = !month.classList.contains('is-open');
                        setMonthOpen(month, open);
                        monthHead.setAttribute('aria-expanded', String(open));
                        return;
                    }
                    const yearHead = e.target.closest('.tl-year-head');
                    if (yearHead) {
                        const year = yearHead.closest('.tl-year');
                        const open = year.classList.contains('is-collapsed');
                        setYearOpen(year, open);
                        yearHead.setAttribute('aria-expanded', String(open));
                        return;
                    }
                    const title = e.target.closest('[data-timeline-article]');
                    if (title) {
                        e.preventDefault();
                        openArticle(parseInt(title.getAttribute('data-timeline-article'), 10));
                    }
                });
            })();

            // 「完整归档」：去文章页看完整列表
            // ==================== 归档视图 ====================
            // 和首页时间线读同一份 blogPosts：按年份分组，年份内按日期倒序。
            // 「目前共计 N 篇」也在这里算，新发文不用手动改数字。
            function renderArchive() {
                const feed = document.getElementById('archiveFeed');
                if (!feed) return;
                const countEl = document.getElementById('archiveCount');

                const valid = blogPosts
                    .map(post => {
                        // 归月、排序、显示的日期统一取「最近更新优先」的那个值
                        const display = postDisplayDate(post);
                        const matched = display.match(/^(\d{4})-(\d{2})-(\d{2})$/);
                        if (!matched) return null;
                        return {
                            id: post.id,
                            title: post.title,
                            year: matched[1],
                            month: Number(matched[2]),
                            day: Number(matched[3]),
                            date: display,
                        };
                    })
                    .filter(Boolean)
                    .sort((a, b) => b.date.localeCompare(a.date));

                if (countEl) countEl.textContent = String(valid.length);
                if (!valid.length) {
                    feed.innerHTML = '<p class="archive-empty">还没有文章。</p>';
                    return;
                }

                // 已经按日期倒序，所以年份、月份、日都是新的在前
                const years = [];
                const byYear = new Map();
                valid.forEach(item => {
                    if (!byYear.has(item.year)) {
                        byYear.set(item.year, []);
                        years.push(item.year);
                    }
                    byYear.get(item.year).push(item);
                });

                feed.innerHTML = years.map(year => {
                    const rows = byYear.get(year).map(item => `
                        <li class="archive-item">
                            <time class="archive-date" datetime="${item.date}">${item.year}年${item.month}月${item.day}日</time>
                            <a class="archive-link" href="posts/${item.id}/" data-archive-article="${item.id}">${escapeHtml(item.title)}</a>
                        </li>`).join('');
                    return `
                        <section class="archive-year">
                            <span class="archive-ring" aria-hidden="true"></span>
                            <h2 class="archive-year-label">${year}</h2>
                            <ul class="archive-list">${rows}</ul>
                        </section>`;
                }).join('');
            }

            // 「完整归档」：切到站内的归档视图（走视图历史，返回键能回首页）
            (function bindTimelineAll() {
                const allLink = document.getElementById('timelineAll');
                if (!allLink) return;
                allLink.addEventListener('click', function(e) {
                    e.preventDefault();
                    viewScrollPositions.archive = 0;
                    navigateToView('archive');
                    window.scrollTo({ top: 0, behavior: 'instant' });
                });
            })();

            // iframe 的普通导航（设置 src / 移除 src）都会往浏览器历史里塞记录，
            // 这些记录会占掉一次“返回”，导致返回首页要按两次，所以统一改用
            // location.replace() 切换内嵌页面：它只替换当前记录，不新增记录。
            function setFrameSource(frame, url) {
                /* 基准用站点根，不用当前地址：打开文章后地址栏在 /posts/<id>/，
                   拿它当基准会把 project_subpage/… 拼进文章目录。 */
                const target = url ? new URL(url, siteBaseUrl()).href : 'about:blank';
                let current = '';
                try {
                    current = frame.contentWindow ? frame.contentWindow.location.href : '';
                } catch (error) {
                    current = frame.src || '';
                }
                if (current === target) return false;
                if (!url && current === 'about:blank') return false;
                try {
                    frame.contentWindow.location.replace(target);
                } catch (error) {
                    // 跨域页面读不到 location，只能退回直接设置 src
                    if (url) {
                        frame.src = url;
                    } else {
                        frame.removeAttribute('src');
                    }
                }
                return true;
            }

            // 内嵌页面就绪：收起加载动画，把内容淡入
            function revealEmbeddedPage() {
                clearTimeout(embeddedPageFallbackTimer);
                embeddedPageFallbackTimer = null;
                embeddedArticleWrap.classList.remove('is-loading');
                embeddedArticleWrap.classList.add('is-ready');
            }

            // 更新分享卡片元信息（og:title / og:description / og:image / og:url）。
            // 微信抓取的是「被分享的那个 URL」，而本站文章都是 index.html?article=N
            // 同一个页面靠 JS 换内容，微信不会执行 JS 后再抓，所以这里改 meta
            // 对微信无效、对支持动态渲染的抓取器（部分浏览器 / Slack 等）有效。
            // 保留它是为了：链接被其它平台抓取时标题能对上当前文章。
            function updateShareMeta(post) {
                const url = buildArticleUrl(post.id);
                const setMeta = (selector, attr, value) => {
                    const el = document.head.querySelector(selector);
                    if (el) el.setAttribute(attr, value);
                };
                const title = post.title || 'Annie · 个人博客';
                const desc = post.excerpt || '思考 · 记录 · 创造';
                setMeta('meta[property="og:title"]', 'content', title);
                setMeta('meta[property="og:description"]', 'content', desc);
                setMeta('meta[property="og:url"]', 'content', url);
                setMeta('meta[name="twitter:title"]', 'content', title);
                setMeta('meta[name="twitter:description"]', 'content', desc);
                // 浏览器标签页标题也一起换掉，复制链接时更清楚
                document.title = `${title}`;
            }

            /* ============================================================
               链接提示窗
               正文里给链接加 class="gated-link"、href 写 #，点它就弹这个窗：
                      <a class="gated-link" href="#">点击前往</a>
               窗里只有「前往 / 取消 / × / 点遮罩」，都只是关掉窗口：
               不做密码校验、不跳转，地址也不存在代码里。
               ============================================================ */
            let linkGateEls = null;
            function ensureLinkGate() {
                if (linkGateEls) return linkGateEls;
                const wrap = document.createElement('div');
                wrap.className = 'link-gate';
                wrap.hidden = true;
                wrap.innerHTML = [
                    '<div class="link-gate-backdrop" data-close></div>',
                    '<div class="link-gate-card" role="dialog" aria-modal="true" aria-labelledby="linkGateTitle">',
                    '<button type="button" class="link-gate-close" data-close aria-label="关闭">×</button>',
                    '<h2 class="link-gate-title" id="linkGateTitle">根据相关规定，链接已停止访问</h2>',
                    '<p class="link-gate-desc">点击任意处关闭</p>',
                    '</div>'
                ].join('');
                document.body.appendChild(wrap);
                const els = {
                    wrap: wrap
                };
                /* 「前往」「取消」「×」「点遮罩」都只是关掉窗口 */
                wrap.addEventListener('click', function (event) {
                    if (event.target.closest('[data-close]')) hideLinkGate();
                });
                document.addEventListener('keydown', function (event) {
                    if (event.key === 'Escape' && !wrap.hidden) hideLinkGate();
                });
                linkGateEls = els;
                return els;
            }

            function showLinkGate() {
                const els = ensureLinkGate();
                els.wrap.hidden = false;
            }

            function hideLinkGate() {
                if (!linkGateEls || linkGateEls.wrap.hidden) return;
                linkGateEls.wrap.hidden = true;
            }

            /* 外链确认弹窗（data-confirm-leave）已经挪到 js/leave-confirm.js。
               首页和 guide.html 这类独立页各引一份，逻辑不在这里。
               别再往 script.js 里加回来：不引 script.js 的页面拿不到它。 */

            let commentsObserver = null;
            let commentsFailTimer = null;
            let commentsFrameObserver = null;
            let commentsReadyTimer = null;
            let commentsWarmTimer = null;
            let commentsWarmFallbackTimer = null;
            let commentsIdleId = null;
            /* 每次渲染文章递增，用来作废上一篇文章留下的预热任务（切文章/回列表时） */
            let commentsWarmToken = 0;
            /* 当前 iframe 对应的 giscus term。同一篇文章来回切换时靠它判断能否复用 */
            let commentsMountedTerm = null;

            function commentsTerm(post) {
                return `文章 ${post.id}：${post.title}`;
            }

            function clearCommentsLoading() {
                if (commentsFailTimer) {
                    clearTimeout(commentsFailTimer);
                    commentsFailTimer = null;
                }
                if (commentsWarmTimer) {
                    clearTimeout(commentsWarmTimer);
                    commentsWarmTimer = null;
                }
                if (commentsWarmFallbackTimer) {
                    clearTimeout(commentsWarmFallbackTimer);
                    commentsWarmFallbackTimer = null;
                }
                if (commentsIdleId !== null) {
                    if ('cancelIdleCallback' in window) window.cancelIdleCallback(commentsIdleId);
                    commentsIdleId = null;
                }
                if (commentsReadyTimer) {
                    clearInterval(commentsReadyTimer);
                    commentsReadyTimer = null;
                }
                if (commentsObserver) {
                    commentsObserver.disconnect();
                    commentsObserver = null;
                }
                if (commentsFrameObserver) {
                    commentsFrameObserver.disconnect();
                    commentsFrameObserver = null;
                }
            }

            function removeCommentsSkeleton() {
                const skeleton = articleCommentsStage
                    ? articleCommentsStage.querySelector('.comments-skeleton')
                    : null;
                if (skeleton) skeleton.remove();
            }

            /* 骨架和 giscus 卡片共用同一套网格：头像 40px、右侧 12px 间距、上下 14px，
               所以骨架淡出时 iframe 不会挪位置 */
            function buildCommentsSkeleton(count) {
                const wrap = document.createElement('div');
                wrap.className = 'comments-skeleton';
                wrap.setAttribute('aria-hidden', 'true');
                for (let i = 0; i < (count || 2); i += 1) {
                    const card = document.createElement('div');
                    card.className = 'comments-skeleton-card';

                    const avatar = document.createElement('div');
                    avatar.className = 'comments-skeleton-avatar';

                    const main = document.createElement('div');
                    main.className = 'comments-skeleton-main';

                    const name = document.createElement('div');
                    name.className = 'comments-skeleton-line comments-skeleton-line--name';

                    const time = document.createElement('div');
                    time.className = 'comments-skeleton-line comments-skeleton-line--time';

                    const body = document.createElement('div');
                    body.className = 'comments-skeleton-line';

                    const bodyShort = document.createElement('div');
                    bodyShort.className = 'comments-skeleton-line comments-skeleton-line--short';

                    main.append(name, time, body, bodyShort);
                    card.append(avatar, main);
                    wrap.appendChild(card);
                }
                return wrap;
            }

            function showCommentsRetry(post) {
                if (!articleComments) return;
                /* 重试面板会清空容器，这里先把还没跑完的轮询/观察器收掉 */
                clearCommentsLoading();
                articleComments.replaceChildren();
                removeCommentsSkeleton();
                const box = document.createElement('div');
                box.className = 'comments-retry';
                const text = document.createElement('p');
                text.className = 'comments-retry-text';
                text.textContent = '评论加载失败，可能是网络问题。';
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'comments-retry-btn';
                btn.textContent = '重新加载';
                btn.addEventListener('click', function () {
                    clearCommentsLoading();
                    mountArticleComments(post, true);
                });
                box.append(text, btn);
                articleComments.appendChild(box);
            }

            /* 页面就绪就把 giscus 整条链拉起来（client.js → iframe → GitHub API 是串行的，
               等读者滚到底才开始就得干等着）。iframe 在正文下方，加载过程看不见。
               只在两种情况下让路：
               1) 正文还没渲染完 → 等 DOMContentLoaded。不等到 load：动态插入的第三方
                  脚本/iframe 在浏览器里本就是低优先级，不会挤掉正文图片
               2) 慢网或开了省流量 → 延后 1.5s */
            function scheduleCommentsWarmMount(callback) {
                const token = commentsWarmToken;
                let fired = false;

                function stale() {
                    return token !== commentsWarmToken;
                }

                function fire() {
                    if (fired || stale()) return;
                    fired = true;
                    commentsWarmTimer = null;
                    commentsIdleId = null;
                    callback();
                }

                function whenIdle() {
                    if (stale()) return;
                    /* 后台标签页先不抢流量，等读者切回前台再补 */
                    if (document.hidden) {
                        document.addEventListener('visibilitychange', function onVisible() {
                            if (document.hidden) return;
                            document.removeEventListener('visibilitychange', onVisible);
                            whenIdle();
                        });
                        return;
                    }
                    if ('requestIdleCallback' in window) {
                        /* 不等空闲窗口白等太久：1s 内一定执行 */
                        commentsIdleId = window.requestIdleCallback(fire, { timeout: 1000 });
                    } else {
                        commentsWarmTimer = setTimeout(fire, 0);
                    }
                }

                function start() {
                    if (stale()) return;
                    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
                    const onSlowNetwork = Boolean(conn && (conn.saveData || /2g$/.test(conn.effectiveType || '')));
                    if (onSlowNetwork) {
                        commentsWarmTimer = setTimeout(whenIdle, 1500);
                        return;
                    }
                    whenIdle();
                }

                if (document.readyState === 'complete' || document.readyState === 'interactive') {
                    start();
                } else {
                    document.addEventListener('DOMContentLoaded', start, { once: true });
                    /* 解析被拖住时的兜底，别让评论区一直不启动 */
                    commentsWarmFallbackTimer = setTimeout(start, 3000);
                }
            }

            function mountArticleComments(post, force) {
                if (!articleComments) return;
                const term = commentsTerm(post);

                /* 顺手把主题 CSS 读成 data: URL 缓存起来：giscus 整条链要 2-3 秒，
                   这点请求早就跑完了，iframe 就绪时能立刻换成站点配色 */
                loadGiscusThemeDataUrl(currentThemeKey());

                /* 已经挂着同一篇文章的 iframe：直接复用，不再走一遍完整请求链 */
                if (!force && commentsMountedTerm === term
                    && articleComments.querySelector('iframe.giscus-frame')) {
                    return;
                }
                commentsMountedTerm = null;
                articleComments.replaceChildren();
                if (articleCommentsStage && !articleCommentsStage.querySelector('.comments-skeleton')) {
                    articleCommentsStage.appendChild(buildCommentsSkeleton());
                }

                const script = document.createElement('script');
                script.src = 'https://giscus.app/client.js';
                script.async = true;
                script.crossOrigin = 'anonymous';
                script.dataset.repo = 'Annie106/Annie106.github.io';
                script.dataset.repoId = 'R_kgDOSTMWsg';
                script.dataset.category = 'General';
                script.dataset.categoryId = 'DIC_kwDOSTMWss4DKarQ';
                script.dataset.mapping = 'specific';
                script.dataset.term = term;
                script.dataset.strict = '0';
                script.dataset.reactionsEnabled = '0';
                script.dataset.emitMetadata = '0';
                script.dataset.inputPosition = 'bottom';
                /* 先挂内置主题（不用等任何请求，iframe 一出来就是完整样式）；
                   就绪后再由 syncGiscusTheme() 换成站点的黑 / 白变体 */
                script.dataset.theme = currentThemeKey();
                script.dataset.lang = 'zh-CN';
                articleComments.appendChild(script);
                commentsMountedTerm = term;

                /* 骨架留到 iframe 真正出现再撤，中间这段时间不留白 */
                if (commentsFrameObserver) commentsFrameObserver.disconnect();
                commentsFrameObserver = new MutationObserver(function () {
                    const frame = articleComments.querySelector('iframe.giscus-frame');
                    if (!frame) return;
                    commentsFrameObserver.disconnect();
                    commentsFrameObserver = null;

                    /* 等 iframe 高度稳定（说明评论内容已经渲染完）再撤骨架，
                       否则会看到 iframe 从 150px 慢慢长到成稿高度的过程 */
                    /* giscus 自己的「正在加载评论……」也是一个高度约 150px 的稳定块，
                       所以不能用「高度稳定」当完成信号。评论区真正渲染出来至少 200px 以上，
                       要求连续 450ms 高于 200px 才算就绪；10 秒兜底，避免一直盖着骨架 */
                    let lastHeight = -1;
                    let stableTicks = 0;
                    let ticks = 0;
                    if (commentsReadyTimer) clearInterval(commentsReadyTimer);
                    commentsReadyTimer = setInterval(function () {
                        ticks += 1;
                        const height = frame.getBoundingClientRect().height;
                        if (height > 200 && Math.abs(height - lastHeight) < 2) {
                            stableTicks += 1;
                        } else {
                            stableTicks = 0;
                        }
                        lastHeight = height;
                        if (stableTicks >= 2 || ticks > 70) {
                            clearInterval(commentsReadyTimer);
                            commentsReadyTimer = null;
                            /* 预热挂载比读者先到，这期间 iframe 里的 giscus 还没装好
                               消息监听、收不到主题，就绪后再补一次（内部会先发内置
                               主题名，再换成站点的 data: 变体） */
                            syncGiscusTheme();
                            frame.classList.add('is-ready');
                            const skeleton = articleCommentsStage ? articleCommentsStage.querySelector('.comments-skeleton') : null;
                            if (skeleton) {
                                skeleton.classList.add('is-hidden');
                                setTimeout(function () {
                                    if (skeleton.parentNode) skeleton.remove();
                                }, 260);
                            }
                        }
                    }, 150);
                });
                commentsFrameObserver.observe(articleComments, { childList: true });

                /* 兜底：12 秒后如果 iframe 还没撑起来，说明请求失败，给一个重试入口 */
                if (commentsFailTimer) clearTimeout(commentsFailTimer);
                commentsFailTimer = setTimeout(function () {
                    commentsFailTimer = null;
                    const frame = articleComments.querySelector('iframe.giscus-frame');
                    const height = frame ? frame.getBoundingClientRect().height : 0;
                    if (height < 80) showCommentsRetry(post);
                }, 12000);
            }

            function renderArticleComments(post, isUnavailableArticle) {
                if (!articleCommentsSection || !articleComments) return;

                /* 作废上一篇留下的预热任务：否则它可能在切文章之后才醒来，
                   把旧文章的评论区挂到新文章上 */
                commentsWarmToken += 1;

                articleCommentsSection.hidden = isUnavailableArticle;
                if (articleCommentsDivider) articleCommentsDivider.hidden = isUnavailableArticle;

                if (isUnavailableArticle) {
                    clearCommentsLoading();
                    articleComments.replaceChildren();
                    removeCommentsSkeleton();
                    commentsMountedTerm = null;
                    return;
                }

                /* 返回后再打开同一篇文章：iframe 还在 DOM 里，直接复用。
                   这里省掉的是 client.js → iframe → GitHub API 整条串行链 */
                if (commentsMountedTerm === commentsTerm(post)
                    && articleComments.querySelector('iframe.giscus-frame')) {
                    clearCommentsLoading();
                    removeCommentsSkeleton();
                    return;
                }

                clearCommentsLoading();
                commentsMountedTerm = null;
                articleComments.replaceChildren();
                removeCommentsSkeleton();
                if (articleCommentsStage) articleCommentsStage.appendChild(buildCommentsSkeleton());

                let mounted = false;
                function mountOnce() {
                    if (mounted) return;
                    mounted = true;
                    clearCommentsLoading();
                    mountArticleComments(post);
                }

                if ('IntersectionObserver' in window) {
                    /* 快滚的读者：距离视口还有 1200px 就开始挂载 */
                    commentsObserver = new IntersectionObserver(function (entries) {
                        if (entries.some(function (entry) { return entry.isIntersecting; })) {
                            mountOnce();
                        }
                    }, { rootMargin: '1200px 0px' });
                    commentsObserver.observe(articleCommentsSection);

                    /* 慢读的读者：不等滚动，首屏稳定后就在后台跑完整条链 */
                    scheduleCommentsWarmMount(mountOnce);
                } else {
                    mountOnce();
                }
            }

            /* 按「发布日期倒序」排出前后篇。置顶不参与排序 —— 它是展示策略，
               不该改变「哪篇更早写」这个事实。同一天的两篇按 id 倒序，
               和列表、时间线、feed 用的是同一套规则。
               只收能正常站内打开的文章：未开放的和「跳到站外」的那几篇不参与。 */
            function getAdjacentPosts(post) {
                const ordered = blogPosts
                    .filter(item => isArticlePublic(item) && (!item.externalPage || item.embeddedPage))
                    .slice()
                    .sort(function (a, b) {
                        const diff = postDisplayDate(b).localeCompare(postDisplayDate(a));
                        return diff !== 0 ? diff : (b.id || 0) - (a.id || 0);
                    });
                const index = ordered.findIndex(item => item.id === post.id);
                if (index < 0) return { prev: null, next: null };
                /* ordered 是新的在前，所以：
                     下标 +1 = 更早写的（上一篇）
                     下标 -1 = 更晚写的（下一篇） */
                return {
                    prev: ordered[index + 1] || null,
                    next: ordered[index - 1] || null,
                };
            }

            /* 正文下面那对翻页卡片。标签里带日期，避免读者对「上一篇 / 下一篇」
               到底朝哪个方向有歧义。href 是真实地址（/posts/<id>/），
               点击由 document 上的委托拦下交给 openArticle，不整页刷新。 */
            function renderAdjacentArticles(post, isUnavailableArticle) {
                if (!articleAdjacent) return;
                if (isUnavailableArticle) {
                    articleAdjacent.innerHTML = '';
                    return;
                }
                const { prev, next } = getAdjacentPosts(post);
                const itemMarkup = (target, className, label, icon) => {
                    if (!target) return '';
                    return `
                        <a class="article-adjacent-link ${className}" href="posts/${target.id}/" data-adjacent-article="${target.id}">
                            <span class="adj-label"><i class="${icon}" aria-hidden="true"></i> ${label} · ${postDisplayDate(target)}</span>
                            <span class="adj-title">${escapeHtml(target.title)}</span>
                        </a>`;
                };
                articleAdjacent.classList.toggle('is-single', Boolean(prev) !== Boolean(next));
                articleAdjacent.innerHTML = [
                    itemMarkup(prev, 'is-prev', '上一篇', 'ri-arrow-left-line'),
                    itemMarkup(next, 'is-next', '下一篇', 'ri-arrow-right-line'),
                ].join('');
            }

            /* ==================== 阅读辅助：目录 / 进度 / 字号 / 相关文章 ==================== */

            /* 目录锚点：中文标题直接当 id，地址栏会把它转义成 %E4…，但链接本身稳定。
               题首那截「一、二、」先去掉，否则 id 会变成 "一-当生活变成一潭死水" 这种噪音。
               同一篇里重名时补 -2、-3，保证全篇唯一。 */
            function slugifyHeading(text, used) {
                const base = normalizeText(text)
                    .replace(/^[一二三四五六七八九十百千]+[、.．,，)）]\s*/, '')
                    .replace(/[^\p{L}\p{N}]+/gu, '-')
                    .replace(/^-+|-+$/g, '') || 'section';
                let slug = base;
                let n = 2;
                while (used.has(slug)) {
                    slug = base + '-' + n;
                    n += 1;
                }
                used.add(slug);
                return slug;
            }

            /* 只有一个小标题的目录只是占地方，直接不出。
               内嵌页和「文章暂不开放」也没有目录可列。 */
            function renderArticleToc(post, isUnavailableArticle) {
                if (!articleToc || !articleTocList) return;
                tocHeadings = [];
                tocActiveIndex = -1;
                const hideToc = function () {
                    articleToc.hidden = true;
                    articleToc.classList.remove('is-open');
                    articleTocList.innerHTML = '';
                    tocIndicator = null;
                    tocIndicatorReady = false;
                    syncTocAria();
                };
                if (isUnavailableArticle || !post || post.embeddedPage) {
                    hideToc();
                    return;
                }
                const headings = Array.prototype.slice.call(articleContent.querySelectorAll('h2'));
                if (headings.length < 2) {
                    hideToc();
                    return;
                }
                const used = new Set();
                const items = headings.map(function (heading) {
                    /* 正文被复用（renderArticle 里那条 canReuseContent）时 id 已经在了，
                        这时候收进 used 就行，不要重新生成 —— 重新算会让锚点漂移 */
                    if (heading.id) used.add(heading.id);
                    else heading.id = slugifyHeading(heading.textContent, used);
                    const label = (heading.textContent || '').trim() || heading.id;
                    /* 标题包一层 span：截断（两行 + 省略号）挂在 span 上，
                       直接钳 <a> 的话第三行会从它的 padding 里漏出来 */
                    return '<li><a class="article-toc-link" href="#' + encodeURIComponent(heading.id) +
                        '" data-toc-target="' + escapeHtml(heading.id) + '">' +
                        '<span class="article-toc-label">' + escapeHtml(label) + '</span></a></li>';
                });
                articleTocList.innerHTML = items.join('');
                /* 列表整段被换掉，滑块也跟着没了：清引用，等下次定位时重建，
                   并且重新走一遍「首帧不加过渡」的流程，别从上一项的旧位置滑过来 */
                tocIndicator = null;
                tocIndicatorReady = false;
                tocHeadings = headings;
                articleToc.hidden = false;
                /* 换文章 = 整块列表换内容，展开状态一并归零。
                   这里必须 instant：下面紧接着就要量正文坐标，
                   如果目录还在演 0.28s 的收起，高度是变化的，落点会算偏。 */
                toggleArticleToc(false, true);
                animateTocListIn();
            }

            /* 目录整块换内容（换文章）时，别让文字「啪」一下变成另一篇的标题：
               新内容先落位，再用一段极短的淡入 + 上移把它托进来。
               收起状态下看不见，就不必演了。 */
            function animateTocListIn() {
                if (!articleToc || !articleTocList || !articleTocList.children.length) return;
                if (!tocWideQuery.matches && !articleToc.classList.contains('is-open')) return;
                if (prefersReducedMotion() || typeof articleTocList.animate !== 'function') return;
                articleTocList.animate(
                    [
                        { opacity: 0, transform: 'translateY(6px)' },
                        { opacity: 1, transform: 'translateY(0)' }
                    ],
                    { duration: 240, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)' }
                );
            }

            /* instant = 这一刻布局必须马上到位：切文章要量正文坐标、点目录项要量落点，
               都不能被 0.28s 的高度过渡拖住。做法是临时关掉过渡、改完读一次布局、
               再把过渡交还给 CSS —— 同一帧里改 class 又删 class 会被合批，所以中间那次
               offsetHeight 不能省。 */
            function toggleArticleToc(open, instant) {
                if (!articleToc) return;
                if (instant && !tocWideQuery.matches) {
                    articleToc.classList.add('is-instant');
                    articleToc.classList.toggle('is-open', open);
                    void articleToc.offsetHeight;
                    articleToc.classList.remove('is-instant');
                } else {
                    articleToc.classList.toggle('is-open', open);
                }
                syncTocAria();
            }

            /* 桌面端目录是常驻展开的（CSS 那边强制显示列表），
               所以 aria-expanded 也要按断点报 true，否则读屏会被告知「已折叠」。 */
            const tocWideQuery = window.matchMedia('(min-width: 1180px)');
            function syncTocAria() {
                if (!articleTocToggle || !articleToc) return;
                const expanded = tocWideQuery.matches || articleToc.classList.contains('is-open');
                articleTocToggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
            }
            tocWideQuery.addEventListener('change', function () {
                // 跨断点等于整个形态换掉，别演动画，直接落到目标状态
                if (tocWideQuery.matches && articleToc) toggleArticleToc(false, true);
                syncTocAria();
                syncReadingUi();
            });

            /* 高亮「当前读到哪一节」。滚动时只切 class，不重建 DOM。 */
            function setTocActive(index) {
                if (index === tocActiveIndex || !articleTocList) return;
                tocActiveIndex = index;
                const links = articleTocList.querySelectorAll('.article-toc-link');
                let activeLink = null;
                for (let i = 0; i < links.length; i += 1) {
                    const on = i === index;
                    links[i].classList.toggle('is-active', on);
                    if (on) {
                        links[i].setAttribute('aria-current', 'location');
                        activeLink = links[i];
                    } else {
                        links[i].removeAttribute('aria-current');
                    }
                }
                moveTocIndicator(activeLink);
            }

            /* 滑块只认两个数：相对列表的 y 和自身高度。都用 rect 相减算，
               不用 offsetTop —— 链接外面还包着一层 <li>，offsetParent 链靠不住。 */
            function moveTocIndicator(link) {
                const indicator = ensureTocIndicator();
                if (!indicator) return;
                if (!link) {
                    indicator.style.opacity = '0';
                    return;
                }
                const listRect = articleTocList.getBoundingClientRect();
                const linkRect = link.getBoundingClientRect();
                indicator.style.transform = 'translate3d(0, ' + (linkRect.top - listRect.top) + 'px, 0)';
                indicator.style.height = linkRect.height + 'px';
                if (!tocIndicatorReady) {
                    /* 第一下必须直接落位：这时候要是带着过渡，它会从列表顶端滑过来。
                       所以先写好位置（还没上过渡），下一帧再打开过渡并淡入。 */
                    tocIndicatorReady = true;
                    window.requestAnimationFrame(function () {
                        if (!tocIndicator || !tocIndicator.parentNode) return;
                        tocIndicator.classList.add('is-ready');
                        window.requestAnimationFrame(function () {
                            if (tocIndicator) tocIndicator.style.opacity = '1';
                        });
                    });
                    return;
                }
                indicator.style.opacity = '1';
            }

            function ensureTocIndicator() {
                if (!articleTocList) return null;
                if (tocIndicator && tocIndicator.parentNode === articleTocList) return tocIndicator;
                tocIndicator = document.createElement('span');
                tocIndicator.className = 'article-toc-indicator';
                tocIndicator.setAttribute('aria-hidden', 'true');
                articleTocList.appendChild(tocIndicator);
                tocIndicatorReady = false;
                return tocIndicator;
            }

            /* 窗口宽度变了，某一项可能从一行折成两行，滑块高度得跟着改。
               滚动不走这里 —— 那种情况高亮项本身就会换，setTocActive 会重定位。 */
            let tocResizeRaf = null;
            window.addEventListener('resize', function () {
                if (tocResizeRaf) return;
                tocResizeRaf = window.requestAnimationFrame(function () {
                    tocResizeRaf = null;
                    if (tocActiveIndex < 0 || !tocIndicator || !articleTocList) return;
                    const link = articleTocList.querySelectorAll('.article-toc-link')[tocActiveIndex];
                    if (link) moveTocIndicator(link);
                });
            });

            /* ==================== 目录跳转的滚动动画 ==================== */
            /* 浏览器自带的 scrollIntoView({behavior:'smooth'}) 时长是按距离算的，
               跨几屏时几乎是「唰」一下冲过去，读起来很僵。这里自己用 rAF 走一条
               easeOutCubic：起步就有速度、快到位时慢慢收住。
               中途用户自己滚、翻页、切视图，都要立刻让位，不能跟他抢。 */
            let tocScrollRaf = null;
            let tocScrollCleanup = null;

            function cancelTocScroll() {
                if (tocScrollRaf) {
                    window.cancelAnimationFrame(tocScrollRaf);
                    tocScrollRaf = null;
                }
                if (tocScrollCleanup) {
                    const cleanup = tocScrollCleanup;
                    tocScrollCleanup = null;
                    cleanup();
                }
            }

            function animateTocScroll(destY) {
                cancelTocScroll();
                const startY = window.scrollY;
                const distance = destY - startY;
                // 差几像素就别演了，直接落位
                if (Math.abs(distance) < 4) {
                    window.scrollTo(0, destY);
                    return;
                }
                /* 距离越远走得越久，两头都收个口：
                   相邻小节别磨叽，跨三四屏也别让人干等。 */
                const duration = Math.min(720, Math.max(280, Math.abs(distance) * 0.6));
                const root = document.documentElement;
                /* html 上写着 scroll-behavior: smooth，逐帧调 scrollTo 会被它
                   再接管一次，变成「每一帧都重新开一段动画」，结果是抖或者干脆不动。
                   动画期间临时关掉，收尾（或被打断）再还原。 */
                const previousBehavior = root.style.scrollBehavior;
                root.style.scrollBehavior = 'auto';

                const stop = function () {
                    cancelTocScroll();
                };
                /* 键盘整屏翻页也算「用户自己接管了」，同样让位 */
                const onScrollKey = function (event) {
                    const key = event.key;
                    if (key === ' ' || key === 'PageDown' || key === 'PageUp'
                        || key === 'Home' || key === 'End'
                        || key === 'ArrowUp' || key === 'ArrowDown') {
                        cancelTocScroll();
                    }
                };
                window.addEventListener('wheel', stop, { passive: true });
                window.addEventListener('touchstart', stop, { passive: true });
                window.addEventListener('keydown', onScrollKey);
                tocScrollCleanup = function () {
                    window.removeEventListener('wheel', stop);
                    window.removeEventListener('touchstart', stop);
                    window.removeEventListener('keydown', onScrollKey);
                    root.style.scrollBehavior = previousBehavior;
                };

                const startedAt = window.performance.now();
                const easeOutCubic = function (t) {
                    return 1 - Math.pow(1 - t, 3);
                };
                const step = function (now) {
                    const progress = Math.min(1, (now - startedAt) / duration);
                    window.scrollTo(0, startY + distance * easeOutCubic(progress));
                    if (progress < 1) {
                        tocScrollRaf = window.requestAnimationFrame(step);
                    } else {
                        // 收尾时把 scroll-behavior 和监听一起还原
                        cancelTocScroll();
                    }
                };
                tocScrollRaf = window.requestAnimationFrame(step);
            }

            /* 目标位置按 h2 自己的 scroll-margin-top 算 —— 跟 CSS 那边共用一份规则，
               不在这里重复写一遍「导航高度 + 24」，改样式时不会两处对不上。 */
            function scrollToHeading(target) {
                /* 目标还没「出现过」时它正带着 18px 的下移（见「滚动出现」那节），
                   直接量会把这段位移算进落点，滚到位之后元素再上移就成了差一截。
                   先让它原地显形（instant：不播动画、不动位置）再量。 */
                if (target.classList.contains('is-reveal-hidden')) playReveal(target, 0, true);
                const margin = parseFloat(window.getComputedStyle(target).scrollMarginTop) || 0;
                const destY = target.getBoundingClientRect().top + window.scrollY - margin;
                if (prefersReducedMotion()) {
                    /* 系统开了「减少动态效果」就直接落位。
                       注意不能只写 window.scrollTo(0, destY) —— html 上有
                       scroll-behavior: smooth，那样还是会滑一段过去，跟这个偏好相反。 */
                    const root = document.documentElement;
                    const previousBehavior = root.style.scrollBehavior;
                    root.style.scrollBehavior = 'auto';
                    window.scrollTo(0, destY);
                    root.style.scrollBehavior = previousBehavior;
                    return;
                }
                animateTocScroll(destY);
            }

            if (articleTocList) {
                articleTocList.addEventListener('click', function (event) {
                    const link = event.target.closest('.article-toc-link');
                    if (!link) return;
                    // 修饰键 / 中键：交回浏览器，「在新标签打开这一节」照常可用
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                    const target = document.getElementById(link.getAttribute('data-toc-target'));
                    if (!target) return;
                    event.preventDefault();
                    /* replaceState 而不是 pushState：目录跳转是在同一篇里移动，
                       压历史记录的话，返回键会一节一节往回退，而不是退出文章。 */
                    history.replaceState(history.state, '', '#' + encodeURIComponent(target.id));
                    /* 手机上点完目录会收起折叠卡片，卡片一消失正文整体上移 ——
                       必须先把这一步做完再量位置，否则按收起前的坐标算，
                       会正好差出一张卡片的高度。
                       instant 是因为收起现在带 0.28s 高度过渡：等它演完再滚，
                       点击到滚动之间会空一拍；不等它，量到的又是过渡中间的高度。 */
                    toggleArticleToc(false, true);
                    scrollToHeading(target);
                });
            }

            if (articleTocToggle) {
                articleTocToggle.addEventListener('click', function () {
                    // 桌面端的标题只是个标签，不该有开关行为
                    if (tocWideQuery.matches || articleToc.hidden) return;
                    toggleArticleToc(!articleToc.classList.contains('is-open'));
                });
            }

            /* ---------------- 正文字号 ---------------- */
            const ARTICLE_SCALE_KEY = 'annie-article-scale';
            const ARTICLE_SCALES = { sm: 0.94, md: 1, lg: 1.13 };
            let articleScale = 'md';

            /* 字号切换的阅读锚点。字一变全文重排，正在读的那一段会从视口里
               跑掉（字变大把它顶上去、变小往下坠），用户还得自己找刚才读到哪。
               切换前记下视口里第一个还露着的正文块和它的屏幕位置，改完字号后
               立刻把滚动差值补齐（behavior: instant，不能吃 html 的 smooth）。
               内嵌文章的正文在 iframe 里：iframe 高度等于全文、本身不滚，
               拿它在父页里的 rect 换算成屏幕坐标，同样做锚定。 */
            function captureReadAnchor() {
                if (currentView !== 'article' || !viewArticle || viewArticle.style.display === 'none') {
                    return null;
                }
                if (embeddedArticleWrap && !embeddedArticleWrap.hidden && embeddedPageFrame) {
                    try {
                        var doc = embeddedPageFrame.contentDocument;
                        if (!doc || !doc.body) return null;
                        var frameTop = embeddedPageFrame.getBoundingClientRect().top;
                        var host = doc.querySelector('.guide-content, .manor-article, .baidu-article') || doc.body;
                        var blocks = host.children;
                        var docTop = 8 - frameTop;
                        for (var i = 0; i < blocks.length; i += 1) {
                            var r = blocks[i].getBoundingClientRect();
                            if (r.bottom > docTop) {
                                return { frame: true, el: blocks[i], top: r.top + frameTop };
                            }
                        }
                    } catch (error) {
                        /* 跨域拿不到子文档就放弃锚定，不影响字号本身 */
                    }
                    return null;
                }
                var content = document.getElementById('articleContent');
                if (!content) return null;
                var nodes = content.children;
                for (var j = 0; j < nodes.length; j += 1) {
                    var rect = nodes[j].getBoundingClientRect();
                    if (rect.bottom > 8) {
                        return { frame: false, el: nodes[j], top: rect.top };
                    }
                }
                return null;
            }

            function restoreReadAnchor(anchor) {
                if (!anchor || !anchor.el || !anchor.el.isConnected) return;
                var rect = anchor.el.getBoundingClientRect();
                var nowTop = anchor.frame
                    ? rect.top + embeddedPageFrame.getBoundingClientRect().top
                    : rect.top;
                var delta = nowTop - anchor.top;
                if (Math.abs(delta) > 0.5) {
                    window.scrollBy({ top: delta, left: 0, behavior: 'instant' });
                }
            }

            function applyArticleScale(level, persist) {
                const key = ARTICLE_SCALES[level] ? level : 'md';
                const anchor = persist ? captureReadAnchor() : null;
                articleScale = key;
                // 倍率挂在文章视图上，正文和 h2 各自的 font-size 都乘它
                if (viewArticle) {
                    viewArticle.style.setProperty('--article-scale', String(ARTICLE_SCALES[key]));
                }
                if (articleFontSize) {
                    const buttons = articleFontSize.querySelectorAll('.fontsize-btn');
                    for (let i = 0; i < buttons.length; i += 1) {
                        const on = buttons[i].getAttribute('data-fontscale') === key;
                        buttons[i].classList.toggle('is-active', on);
                        buttons[i].setAttribute('aria-pressed', on ? 'true' : 'false');
                    }
                }
                if (persist) {
                    try {
                        window.localStorage.setItem(ARTICLE_SCALE_KEY, key);
                    } catch (e) {
                        /* 隐私模式下 localStorage 会抛异常，字号当次生效就够 */
                    }
                }
                // 内嵌文章的正文在 iframe 里，得单独同步一次
                applyEmbeddedScale();
                // 重排已经发生，立刻把刚才那个正文块拉回原来的屏幕位置
                if (anchor) restoreReadAnchor(anchor);
            }

            function readArticleScale() {
                try {
                    const saved = window.localStorage.getItem(ARTICLE_SCALE_KEY);
                    if (saved && ARTICLE_SCALES[saved]) return saved;
                } catch (e) {
                    /* 同上，读不到就按标准字号 */
                }
                return 'md';
            }

            /* 内嵌文章（embeddedPage）的正文在 iframe 里，是另一份文档，
               站点的 --article-scale 传不进去，只能往里塞一条样式。
               同源才做得到（本站的内嵌页都在自己目录下），跨域时 contentDocument
               是 null，直接跳过 —— 那就保持原样大小，不会抛错。
               能生效的前提是内嵌页用 rem 排版（本站那几个页面都是）。
               改完 html 字号后 body 高度会变，onload 里挂的 ResizeObserver
               会自己把 iframe 的高度重新量一遍。 */
            function applyEmbeddedScale() {
                if (!embeddedPageFrame || !embeddedArticleWrap || embeddedArticleWrap.hidden) return;
                let doc = null;
                try {
                    doc = embeddedPageFrame.contentDocument;
                } catch (e) {
                    return;
                }
                if (!doc || !doc.documentElement) return;
                let styleEl = doc.getElementById('annie-embedded-scale');
                if (!styleEl) {
                    styleEl = doc.createElement('style');
                    styleEl.id = 'annie-embedded-scale';
                    (doc.head || doc.documentElement).appendChild(styleEl);
                }
                const percent = (ARTICLE_SCALES[articleScale] * 100).toFixed(2);
                styleEl.textContent = 'html{font-size:' + percent + '%}';
                /* 字号变了，内嵌页也变高/变矮了，iframe 得跟着重量。
                   这里不能只叫 resizeFrame：内嵌页是 `display:flex` + `min-height:100vh`，
                   正文那一栏被撑成「正好等于 iframe 现高」，所以量出来永远等于当前高度
                   —— 变大能发现，变小发现不了，文章下面会留一大片空白。
                   先把 iframe 压到 1px 让 100vh 塌下来，同步量完再一次性写回，
                   全程在同一个任务里，中间状态不会被画出来。 */
                if (typeof embeddedMeasure === 'function' && embeddedPageFrame) {
                    const frame = embeddedPageFrame;
                    frame.style.height = '1px';
                    const contentHeight = Math.max(Math.ceil(embeddedMeasure()), 120);
                    frame.style.height = contentHeight + 'px';
                    embeddedFrameHeight = contentHeight;
                    revealEmbeddedPage();
                }
            }

            if (articleFontSize) {
                articleFontSize.addEventListener('click', function (event) {
                    const btn = event.target.closest('.fontsize-btn');
                    if (!btn) return;
                    applyArticleScale(btn.getAttribute('data-fontscale'), true);
                    // 字号一变，正文总高度就变了，进度条的换算要立刻跟上
                    syncReadingUi();
                });
            }

            /* ---------------- 进度条 + 目录高亮 ---------------- */
            /* 和 syncHeaderScroll 共用同一个 passive scroll 监听，再经 rAF 合并：
               另开一个 scroll 监听会让两套回调抢同一帧，滚动反而更抖。 */
            let readingUiTick = null;
            function syncReadingUi() {
                if (readingUiTick) return;
                readingUiTick = window.requestAnimationFrame(function () {
                    readingUiTick = null;
                    applyReadingUi();
                });
            }

            function applyReadingUi() {
                const isArticle = currentView === 'article' && viewArticle.classList.contains('active');
                /* 进度条：正文比一屏还短的时候不显示 —— 否则它永远是条卡住的线，
                   看着像加载失败。 */
                if (readingProgress) {
                    let ratio = 0;
                    let scrollable = false;
                    if (isArticle) {
                        const total = document.documentElement.scrollHeight - window.innerHeight;
                        scrollable = total > 80;
                        if (scrollable) ratio = Math.min(1, Math.max(0, window.scrollY / total));
                    }
                    readingProgress.classList.toggle('is-visible', isArticle && scrollable);
                    if (readingProgressBar) {
                        // 用 transform 不用 width：不触发重排
                        readingProgressBar.style.transform = 'scaleX(' + ratio.toFixed(4) + ')';
                    }
                }
                /* 目录高亮：取「最后一个顶端已经越过导航下沿」的标题。
                   用 getBoundingClientRect 而不是 offsetTop —— 正文里有图片和
                   内嵌内容，offsetTop 是相对定位祖先算的，换一层就错。 */
                if (!isArticle || !tocHeadings.length || !articleToc || articleToc.hidden) return;
                const headerHeight = siteHeader ? siteHeader.getBoundingClientRect().height : 0;
                const line = headerHeight + 40;
                let active = -1;
                for (let i = 0; i < tocHeadings.length; i += 1) {
                    if (tocHeadings[i].getBoundingClientRect().top <= line) active = i;
                    else break;
                }
                /* 滚到底了就直接锁最后一节：最后一个标题可能永远越不过那条线 */
                if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) {
                    active = tocHeadings.length - 1;
                }
                setTocActive(active);
            }

            /* 别人分享的「第 3 节」：脚本渲染完正文时，浏览器早就错过了原生锚点跳转，
               这里补一次。地址里没有锚点或找不到目标就什么都不做。 */
            function scrollToHashTarget() {
                const raw = window.location.hash.replace(/^#/, '');
                if (!raw) return false;
                let target = null;
                try {
                    target = document.getElementById(decodeURIComponent(raw));
                } catch (e) {
                    target = null;
                }
                if (!target) return false;
                window.requestAnimationFrame(function () {
                    target.scrollIntoView({ block: 'start' });
                });
                return true;
            }

            /* ---------------- 相关文章 ---------------- */
            /* 按「共同标签数」打分，主标签相同再加一档，最后才按日期。
               全程没有随机：刷新十次推荐顺序必须一模一样，否则读者会觉得站点在乱跳。 */
            function getRelatedPosts(post, limit) {
                const tags = (post.tags || []).map(String);
                if (!tags.length) return [];
                const scored = [];
                blogPosts.forEach(function (item) {
                    if (item.id === post.id) return;
                    if (!isArticlePublic(item)) return;
                    // 跳到站外的文章在站内没有正文可读，不推荐
                    if (item.externalPage && !item.embeddedPage) return;
                    let score = 0;
                    (item.tags || []).map(String).forEach(function (tag) {
                        if (tags.indexOf(tag) < 0) return;
                        score += 10;
                        if (tag === tags[0]) score += 4;
                    });
                    if (score > 0) scored.push({ post: item, score: score });
                });
                scored.sort(function (a, b) {
                    if (b.score !== a.score) return b.score - a.score;
                    const byDate = postDisplayDate(b.post).localeCompare(postDisplayDate(a.post));
                    if (byDate !== 0) return byDate;
                    return (b.post.id || 0) - (a.post.id || 0);
                });
                return scored.slice(0, limit || 3).map(item => item.post);
            }

            function renderRelatedArticles(post, isUnavailableArticle) {
                if (!articleRelated) return;
                const list = (isUnavailableArticle || !post) ? [] : getRelatedPosts(post, 3);
                if (!list.length) {
                    // 没有共同标签就整块收起，不拿「最新几篇」硬凑
                    articleRelated.hidden = true;
                    articleRelated.innerHTML = '';
                    return;
                }
                articleRelated.innerHTML =
                    '<h2 class="article-related-title" id="articleRelatedTitle">' +
                        '<i class="ri-bookmark-3-line" aria-hidden="true"></i> 相关文章' +
                    '</h2>' +
                    '<ul class="article-related-list">' +
                        list.map(function (item) {
                            const tagMarkup = (item.tags || []).slice(0, 2).map(function (tag) {
                                return '<span class="related-tag">' + escapeHtml(tag) + '</span>';
                            }).join('');
                            return '<li>' +
                                '<a class="article-related-link" href="posts/' + item.id + '/" data-related-article="' + item.id + '">' +
                                    '<span class="related-title">' + escapeHtml(item.title) + '</span>' +
                                    '<span class="related-meta">' + tagMarkup +
                                        '<span>' + postDisplayDate(item) + '</span>' +
                                    '</span>' +
                                '</a>' +
                            '</li>';
                        }).join('') +
                    '</ul>';
                articleRelated.hidden = false;
            }

            function renderArticle(post) {
                const isUnavailableArticle = !isArticlePublic(post);
                /* 同一篇文章重新进入时正文可以原样复用：
                   重写 innerHTML 会把图片全部重建，图片的模糊淡入、
                   内嵌内容都跟着重播，来回切的时候看着就是闪。
                   只有「上次渲染的就是这篇、且可读状态没变、正文不是空的」
                   才复用；换文章或状态变了仍走完整渲染。 */
                const canReuseContent = renderedArticleId === post.id
                    && renderedArticleUnavailable === isUnavailableArticle
                    && !isUnavailableArticle
                    && !post.embeddedPage
                    && articleContent.firstChild !== null;
                currentArticleId = post.id;
                updateShareMeta(post);
                articleTitle.hidden = isUnavailableArticle;
                articleMeta.hidden = isUnavailableArticle;
                articleUnavailableNotice.hidden = !isUnavailableArticle;
                articleShare.hidden = isUnavailableArticle;
                // 底部「问题反馈」入口：把当前文章带给反馈页（地址格式见 buildFeedbackUrl）
                if (articleFeedback) {
                    articleFeedback.href = buildFeedbackUrl(post.id, post.title || '');
                }
                articleTitle.textContent = post.title;
                /* 日期优先读「最近更新」：发布后改过的文章，主日期直接是 updated，
                   下面再补一行「发布于 原发布日」，两边的值不会重复。
                   posts-data.js 里没写 updated（或写的跟 date 一样）就只显示发布日期。 */
                const updatedMarkup = (!isUnavailableArticle && postHasUpdate(post))
                    ? `<span class="article-updated"><i class="ri-history-line" aria-hidden="true"></i> 发布于 ${post.date}</span>`
                    : '';
                articleMeta.innerHTML = isUnavailableArticle ? '' : `
                    <span><i class="ri-calendar-line"></i> ${postDisplayDate(post)}</span>
                    ${post.tags.map(t => `<span class="post-tag">${t}</span>`).join(' ')}
                    ${updatedMarkup}
                `;
                const embeddedPage = isUnavailableArticle
                    ? 'project_subpage/blog/article_unavailable.html'
                    : post.embeddedPage;
                const isEmbeddedPage = Boolean(embeddedPage);
                articleContent.hidden = isUnavailableArticle || isEmbeddedPage;
                embeddedArticleWrap.hidden = !isEmbeddedPage;
                const embeddedMount = isUnavailableArticle
                    ? articleUnavailableMount
                    : embeddedArticleNormalMount;
                if (embeddedArticleWrap.parentElement !== embeddedMount) {
                    embeddedMount.appendChild(embeddedArticleWrap);
                }
                embeddedPageFrame.title = isUnavailableArticle
                    ? '当前文章不对外开放'
                    : '文章内嵌页面';
                if (!canReuseContent) {
                    // 正文里的相对配图要按站点根补全，不能按 /posts/<id>/ 解析
                    articleContent.innerHTML = isUnavailableArticle
                        ? ''
                        // 正文是 Markdown：先渲染成 HTML，再补全相对地址
                        // （顺序不能反，absolutize 作用在 HTML 字符串上）
                        : absolutizeHtml(MARKDOWN.render(post.content || ''));
                    if (window.AnnieImageLoading) {
                        window.AnnieImageLoading.initialize(articleContent);
                    }
                }
                renderedArticleId = post.id;
                renderedArticleUnavailable = isUnavailableArticle;
                renderAdjacentArticles(post, isUnavailableArticle);
                // 目录必须放在正文写入之后：它靠 articleContent 里的小标题生成
                renderArticleToc(post, isUnavailableArticle);
                renderRelatedArticles(post, isUnavailableArticle);
                syncReadingUi();
                renderArticleComments(post, isUnavailableArticle);
                // 换了文章就重新开始量高度，否则会沿用上一篇记下的旧值
                embeddedFrameHeight = 0;
                if (embeddedPageObserver) {
                    embeddedPageObserver.disconnect();
                    embeddedPageObserver = null;
                }
                if (embeddedPageResizeHandler) {
                    window.removeEventListener('resize', embeddedPageResizeHandler);
                    embeddedPageResizeHandler = null;
                }
                // 上一篇的量高函数跟着它的文档一起作废
                embeddedMeasure = null;
                if (isEmbeddedPage) {
                    // 开始加载：先显示加载动画，等页面就绪后再淡入内容
                    embeddedArticleWrap.classList.add('is-loading');
                    embeddedArticleWrap.classList.remove('is-ready');
                    clearTimeout(embeddedPageFallbackTimer);
                    embeddedPageFallbackTimer = setTimeout(revealEmbeddedPage, 10000);
                    embeddedPageFrame.onload = () => {
                        const embeddedWindow = embeddedPageFrame.contentWindow;
                        if (embeddedWindow) {
                            embeddedWindow.postMessage({
                                type: 'annie-theme',
                                theme: document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light',
                            }, '*');
                        }
                        let embeddedBody;
                        let embeddedRoot;
                        try {
                            const embeddedDocument = embeddedPageFrame.contentDocument;
                            if (!embeddedDocument || !embeddedDocument.body) {
                                throw new Error('加载失败');
                            }
                            if (window.AnnieImageLoading) {
                                window.AnnieImageLoading.initialize(embeddedDocument);
                            }
                            embeddedBody = embeddedDocument.body;
                            embeddedRoot = embeddedDocument.documentElement;
                            // 高度由外层统一控制，关掉内嵌页面自己的根滚动条，
                            // 否则文章里会多出一条滚动条
                            embeddedRoot.style.overflow = 'hidden';
                            embeddedBody.style.overflow = 'hidden';
                            embeddedRoot.style.scrollbarWidth = 'none';
                            // 字号倍率也要带进这份文档，且必须在量高度之前
                            applyEmbeddedScale();
                        } catch (error) {
                            console.error('无法读取内嵌页面尺寸，将保留可滚动的视口高度。', error);
                            embeddedPageFrame.style.height = `${Math.max(window.innerHeight * 0.8, 600)}px`;
                            revealEmbeddedPage();
                            return;
                        }
                        // 量出内嵌页面里真正的内容底部。
                        // 不能直接用 body.scrollHeight：内嵌页面会继承站点的
                        // body { min-height: 100vh }，那个 100vh 是相对 iframe 自身高度的，
                        // 于是 iframe 会被自己撑住、永远收不回去，文章末尾就会多出一大块空白。
                        const measureContentHeight = () => {
                            const embeddedWindow = embeddedPageFrame.contentWindow;
                            const embeddedDocument = embeddedPageFrame.contentDocument;
                            if (!embeddedWindow || !embeddedDocument || !embeddedDocument.body) {
                                return embeddedBody.scrollHeight;
                            }
                            const scrollTop = embeddedWindow.scrollY
                                || embeddedDocument.documentElement.scrollTop
                                || 0;
                            let bottom = 0;
                            const nodes = embeddedDocument.body.querySelectorAll('*');
                            for (let i = 0; i < nodes.length; i += 1) {
                                const node = nodes[i];
                                const style = embeddedWindow.getComputedStyle(node);
                                if (style.display === 'none'
                                    || style.visibility === 'hidden'
                                    || style.position === 'fixed') {
                                    continue;
                                }
                                const rect = node.getBoundingClientRect();
                                if (rect.width === 0 && rect.height === 0) continue;
                                bottom = Math.max(bottom, rect.bottom + scrollTop);
                            }
                            // 兜底：一个元素都量不到时，退回文档自身高度
                            return bottom > 0 ? bottom : embeddedBody.scrollHeight;
                        };

                        const resizeFrame = () => {
                            window.requestAnimationFrame(() => {
                                // 只按下限 120px 兜底，保证 iframe 始终贴合真实内容，
                                // 底部不再出现大片空白。
                                // 不要再往量到的高度上加余量：内嵌页如果把自己的
                                // 高度当成 iframe 高度（比如还带着 100vh），多出的
                                // 几像素会被下一轮重新量进去，越滚越大。
                                const contentHeight = Math.max(Math.ceil(measureContentHeight()), 120);
                                if (contentHeight === embeddedFrameHeight) return;
                                embeddedFrameHeight = contentHeight;
                                embeddedPageFrame.style.height = `${contentHeight}px`;
                                revealEmbeddedPage();
                            });
                        };
                        resizeFrame();
                        if ('ResizeObserver' in window) {
                            embeddedPageObserver = new ResizeObserver(resizeFrame);
                            embeddedPageObserver.observe(embeddedBody);
                            embeddedPageObserver.observe(embeddedRoot);
                        }
                        embeddedPageResizeHandler = resizeFrame;
                        embeddedMeasure = measureContentHeight;
                        window.addEventListener('resize', embeddedPageResizeHandler);
                    };
                    if (!setFrameSource(embeddedPageFrame, embeddedPage) && embeddedPageFrame.contentWindow) {
                        // 已经停在这个内嵌页面上，补跑一次初始化
                        embeddedPageFrame.onload();
                    }
                } else {
                    embeddedPageFrame.onload = null;
                    clearTimeout(embeddedPageFallbackTimer);
                    embeddedPageFallbackTimer = null;
                    embeddedArticleWrap.classList.remove('is-loading', 'is-ready');
                    setFrameSource(embeddedPageFrame, null);
                }

                // 正文里标了 gated-link 的链接：点它弹出提示窗（不校验、不跳转）
                // 复用的正文里这些监听已经绑过了，重复绑定会让一次点击弹好几个窗
                if (canReuseContent) return;
                const gatedLinks = articleContent.querySelectorAll('a.gated-link');
                for (let i = 0; i < gatedLinks.length; i += 1) {
                    gatedLinks[i].addEventListener('click', function (event) {
                        event.preventDefault();
                        showLinkGate(post);
                    });
                }
            }

            // ==================== 全站搜索：交互 ====================
            // 结构：一层浮层（overlay）里放一块面板（panel）。
            // 桌面端是顶部居中的浮层，手机端是全屏面板。
            // 键盘避让靠 visualViewport：把可视高度写进 CSS 变量，
            // 面板整体缩短，输入框和结果始终留在键盘上方。

            // ---------- 最近搜索（存在本地，最多 6 条） ----------
            function readSearchHistory() {
                try {
                    const raw = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || '[]');
                    if (!Array.isArray(raw)) return [];
                    return raw
                        .filter(item => typeof item === 'string')
                        .map(item => normalizeQuery(item))
                        .filter(Boolean)
                        .slice(0, SEARCH_HISTORY_LIMIT);
                } catch (e) {
                    return [];
                }
            }

            function writeSearchHistory(list) {
                try {
                    localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(list));
                } catch (e) {}
            }

            function rememberSearch(query) {
                const value = normalizeQuery(query);
                if (!value) return;
                const list = readSearchHistory().filter(item => item !== value);
                list.unshift(value);
                writeSearchHistory(list.slice(0, SEARCH_HISTORY_LIMIT));
            }

            function renderSearchHistory() {
                if (!searchHistoryChips || !searchHistoryBlock) return;
                const list = readSearchHistory();
                searchHistoryBlock.hidden = list.length === 0;
                searchHistoryChips.innerHTML = list.map(item => `
                    <button class="search-chip" type="button" data-search-history="${escapeHtml(item)}">
                        <i class="ri-history-line" aria-hidden="true"></i>${escapeHtml(item)}
                    </button>
                `).join('');
            }

            // ---------- 空状态：按标签 + 最近更新 + 快速前往 ----------
            // 渲染顺序不影响视觉顺序（视觉顺序由 index.html 的 DOM 决定），
            // 这里两块都是幂等的，先渲染谁都可以。
            function renderSearchSuggestions() {
                renderSearchRecent();
                renderSearchTagCloud();
            }

            // 标签网格：按出现次数排序，取前 8 个铺成两列卡片。
            // 每张卡右上角带文章数，点一下就把标签当关键词搜。
            function renderSearchTagCloud() {
                const cloud = document.getElementById('searchTagCloud');
                if (!cloud) return;
                const counter = new Map();
                blogPosts.forEach(post => {
                    if (!isArticlePublic(post)) return;
                    (post.tags || []).forEach(tag => {
                        counter.set(tag, (counter.get(tag) || 0) + 1);// 统计每个标签出现次数
                    });
                });
                const tags = Array.from(counter.entries()).sort((a, b) => {
                    if (b[1] !== a[1]) return b[1] - a[1];// 出现次数多的在前
                    return a[0].localeCompare(b[0], 'zh');    
                });
                if (!tags.length) {
                    cloud.innerHTML = '';
                    return;
                }
                const max = Math.max.apply(null, tags.map(entry => entry[1]));
                // 三列布局，6 个标签正好两行——比两列四行省下近一半高度，
                // 面板里还要放「最近更新」和「快速前往」，这块不能占太多
                cloud.innerHTML = tags.slice(0, 6).map(entry => {// 只取前 6 个
                    const [tag, count] = entry;
                    // 出现次数映射到 1~3 档，用来给字号/字重分层次
                    const weight = max <= 1 ? 1 : Math.min(3, Math.max(1, Math.ceil(count / max * 3)));
                    return `<button class="search-cloud-tag" type="button"
                                    data-search-tag="${escapeHtml(tag)}" data-weight="${weight}">
                        <span class="search-cloud-tag-name">${escapeHtml(tag)}</span>
                        <span class="search-cloud-count">${count}</span>
                    </button>`;
                }).join('');
            }
            // 最近更新：按日期倒序取最新的几篇，直接摊在搜索框下面。
            // 搜索面板空着的时候有个「可以点进去看看」的落点，
            // 手机上也不会只剩一大片空白。
            // 「最新」按 postDisplayDate 算：改过的文章用 updated，跟显示的日期对得上。
            function renderSearchRecent() {
                const list = document.getElementById('searchRecentList');
                if (!list) return;
                const posts = blogPosts
                    .filter(post => isArticlePublic(post))
                    .sort((a, b) => {
                        // 先按日期倒序，同一天的按 id 新的在前
                        const dateDiff = postDisplayDate(b).localeCompare(postDisplayDate(a));
                        return dateDiff !== 0 ? dateDiff : b.id - a.id;
                    })
                    .slice(0, 4);
                list.innerHTML = posts.map(post => {
                    const tag = post.tags && post.tags[0] ? ' · ' + escapeHtml(post.tags[0]) : '';
                    return `
                    <button class="search-recent-item" type="button" data-search-recent="${post.id}"
                            data-search-url="${escapeHtml(buildArticleUrl(post.id))}">
                        <span class="search-recent-dot" aria-hidden="true"></span>
                        <span class="search-recent-main">
                            <span class="search-recent-title">${escapeHtml(post.title)}</span>
                            <span class="search-recent-date">${escapeHtml(postDisplayDate(post))}${tag}</span>
                        </span>
                        <i class="ri-arrow-right-s-line search-recent-arrow" aria-hidden="true"></i>
                    </button>`;
                }).join('');
            }

            // ---------- 状态行 ----------
            function setSearchMeta(html) {
                if (!searchMeta) return;
                if (!html) {
                    searchMeta.innerHTML = '';
                    searchMeta.classList.add('is-empty');
                    return;
                }
                searchMeta.innerHTML = html;
                searchMeta.classList.remove('is-empty');
            }

            // ---------- 结果渲染 ----------
            function renderSearchSkeletons(count) {
                if (!searchResults) return;
                const total = Math.max(2, Math.min(count || 4, 6));
                const card = `
                    <div class="search-skeleton" aria-hidden="true">
                        <span class="sk-avatar"></span>
                        <span class="sk-lines">
                            <span class="sk-line sk-title"></span>
                            <span class="sk-line"></span>
                            <span class="sk-line sk-short"></span>
                        </span>
                    </div>`;
                searchResults.innerHTML = card.repeat(total);
                searchResults.hidden = false;
                if (searchSuggest) searchSuggest.hidden = true;
            }

            function setSearchActiveIndex(nextIndex, options = {}) {
                if (!searchResults) return;
                const items = searchResults.querySelectorAll('.search-result');
                if (!items.length) {
                    searchActiveIndex = -1;
                    if (searchInput) searchInput.setAttribute('aria-activedescendant', '');
                    return;
                }
                const max = items.length - 1;
                let index = nextIndex;
                if (index < 0) index = options.wrap ? max : 0;
                if (index > max) index = options.wrap ? 0 : max;
                searchActiveIndex = index;
                items.forEach((item, i) => {
                    const isActive = i === index;
                    item.classList.toggle('is-active', isActive);
                    // role=option 的选中态要跟着键盘走，读屏软件靠它念出当前项
                    item.setAttribute('aria-selected', isActive ? 'true' : 'false');
                });
                const active = items[index];
                if (active) {
                    if (searchInput) searchInput.setAttribute('aria-activedescendant', active.id);
                    // 只滚动容器内部，不牵动整个页面；减少动效时直接跳到位
                    const scrollBehavior = prefersReducedMotion() ? 'instant' : 'smooth';
                    const itemTop = active.offsetTop;
                    const itemBottom = itemTop + active.offsetHeight;
                    const viewTop = searchBody.scrollTop;
                    const viewBottom = viewTop + searchBody.clientHeight;
                    if (itemTop < viewTop) {
                        searchBody.scrollTo({ top: itemTop - 6, behavior: scrollBehavior });
                    } else if (itemBottom > viewBottom) {
                        searchBody.scrollTo({ top: itemBottom - searchBody.clientHeight + 6, behavior: scrollBehavior });
                    }
                }
            }

            function renderSearchResults(hits, query) {
                if (!searchResults) return;
                searchHits = hits;
                searchActiveIndex = -1;
                if (searchInput) searchInput.removeAttribute('aria-activedescendant');

                if (!hits.length) {
                    searchResults.innerHTML = `
                        <div class="search-empty">
                            <span class="search-empty-icon"><i class="ri-search-eye-line" aria-hidden="true"></i></span>
                            <p class="search-empty-title">没有找到与「${escapeHtml(query)}」相关的内容</p>
                            <p class="search-empty-desc">试试更短的关键词，或者从下面的标签里挑一个。</p>
                            <div class="search-empty-actions" id="searchEmptyActions"></div>
                        </div>`;
                    // 空结果时给一个「退一步」的出口：用更短的关键词再试
                    const actions = searchResults.querySelector('#searchEmptyActions');
                    const keywords = getKeywords(query);
                    const fallback = keywords.length > 1 ? keywords[0] : '';
                    if (actions) {
                        actions.innerHTML = fallback
                            ? `<button class="search-chip" type="button" data-search-suggest="${escapeHtml(fallback)}">
                                   <i class="ri-search-line" aria-hidden="true"></i>只搜「${escapeHtml(fallback)}」
                               </button>`
                            : '';
                    }
                    searchResults.hidden = false;
                    if (searchSuggest) searchSuggest.hidden = true;
                    return;
                }

                searchResults.innerHTML = hits.map((hit, index) => {
                    const post = hit.post;
                    const fields = hit.fields.slice(0, 3);
                    // 标签要和文章详情页完全一致：之前这里 slice(0, 2) 只取前两个，
                    // 「第五人格 / 随笔 / 社交」三标签的文章在搜索结果里会少一个，
                    // 看着就像标签对不上。这里改成全部展示（数量本身很少，
                    // 多一个也放得下，超长时由 .search-result-tags 自动换行）。
                    const keywords = getKeywords(query);
                    const tagChips = (post.tags || []).map(tag => {
                        const isHit = keywords.some(keyword => tag.toLowerCase().includes(keyword));
                        return `<span class="search-result-tag${isHit ? ' is-hit' : ''}">${escapeHtml(tag)}</span>`;
                    }).join('');
                    const hitChips = fields
                        .filter(field => field !== 'tag')
                        .map(field => `<span class="search-result-tag is-hit">${SEARCH_FIELD_LABELS[field] || '命中'}</span>`)
                        .join('');
                    const snippetSource = hit.snippet || post.excerpt || '';
                    return `
                        <button class="search-result" type="button" role="option"
                                id="searchResult${index}" data-search-result="${index}"
                                data-search-url="${escapeHtml(buildArticleUrl(post.id))}"
                                aria-selected="false" tabindex="-1"
                                style="--result-delay:${Math.min(index * 24, 168)}ms">
                            <span class="search-result-icon"><i class="ri-article-line" aria-hidden="true"></i></span>
                            <span class="search-result-main">
                                <span class="search-result-title">${highlightKeyword(post.title, query, 'is-title')}</span>
                                <span class="search-result-excerpt">${highlightKeyword(snippetSource, query)}</span>
                                <span class="search-result-tags">${hitChips}${tagChips}</span>
                            </span>
                            <i class="ri-arrow-right-line search-result-go" aria-hidden="true"></i>
                        </button>`;
                }).join('');

                searchResults.hidden = false;
                if (searchSuggest) searchSuggest.hidden = true;
                if (searchInput) searchInput.setAttribute('aria-expanded', 'true');
            }

            // ---------- 检索调度 ----------
            function clearSearchTimers() {
                window.clearTimeout(searchDebounceTimer);
                window.clearTimeout(searchPendingTimer);
                searchDebounceTimer = null;
                searchPendingTimer = null;
                searchRequestId = null;
            }

            function showSearchIdle() {
                searchHits = [];
                searchActiveIndex = -1;
                if (searchResults) {
                    searchResults.innerHTML = '';
                    searchResults.hidden = true;
                }
                if (searchSuggest) searchSuggest.hidden = false;
                if (searchSpinner) searchSpinner.hidden = true;
                if (searchClear) searchClear.hidden = !normalizeQuery(searchInput ? searchInput.value : '');
                if (searchInput) {
                    searchInput.setAttribute('aria-expanded', 'false');
                    searchInput.removeAttribute('aria-activedescendant');
                }
                renderSearchHistory();
                setSearchMeta('');
            }

            // 真正执行一次检索。先给「检索中」的骨架屏，
            // 满足最短停留时间后再把结果换进来，避免闪一下。
            function runSearch(rawQuery) {
                const query = normalizeQuery(rawQuery);
                clearSearchTimers();
                if (!query) {
                    showSearchIdle();
                    return;
                }

                const requestId = `${Date.now()}-${Math.random()}`;
                searchRequestId = requestId;
                // 检索期间用转圈替掉清空按钮：两个都显示会在右侧挤成一团
                if (searchClear) searchClear.hidden = true;
                if (searchSpinner) searchSpinner.hidden = false;
                renderSearchSkeletons(4);
                setSearchMeta('<i class="ri-loader-4-line" aria-hidden="true"></i><span>正在检索…</span>');

                const finish = () => {
                    // 期间又输入了新关键词，或已经关闭：这次结果作废
                    if (searchRequestId !== requestId || !searchOpen) return;
                    searchRequestId = null;
                    if (searchSpinner) searchSpinner.hidden = true;
                    if (searchClear) searchClear.hidden = !normalizeQuery(searchInput ? searchInput.value : '');
                    const hits = searchPosts(query);
                    renderSearchResults(hits, query);
                    setSearchMeta(
                        hits.length
                            ? `<i class="ri-search-line" aria-hidden="true"></i><span>找到 <strong>${hits.length}</strong> 篇与「${escapeHtml(query)}」相关的内容</span>`
                            : `<i class="ri-emotion-sad-line" aria-hidden="true"></i><span>没有找到与「${escapeHtml(query)}」相关的内容</span>`
                    );
                };
                searchPendingTimer = window.setTimeout(finish, SEARCH_MIN_PENDING);
            }

            function scheduleSearch(rawQuery) {
                const query = normalizeQuery(rawQuery);
                clearSearchTimers();
                if (!query) {
                    showSearchIdle();
                    return;
                }
                if (searchClear) searchClear.hidden = false;
                // 防抖期间不显示骨架屏，只有真正开始检索才显示，
                // 否则连续输入时会一直闪灰条
                searchDebounceTimer = window.setTimeout(() => {
                    runSearch(rawQuery);
                }, SEARCH_DEBOUNCE);
            }

            // ---------- 键盘避让 ----------
            // 把当前可视区高度写给面板。手机上键盘弹起时 visualViewport.height
            // 会变小，面板随之变矮，输入框和结果就不会被键盘盖住。
            function syncSearchViewport() {
                if (!searchOverlay) return;
                const vv = window.visualViewport;
                const height = Math.round(vv ? vv.height : window.innerHeight);
                searchOverlay.style.setProperty('--search-viewport-height', `${height}px`);
                if (!searchMobile.matches) {
                    // 桌面端不需要顶部偏移补偿，避免窗口缩放时留下空隙
                    searchOverlay.style.removeProperty('--search-viewport-offset');
                    return;
                }
                // iOS 在键盘弹起时会把可视区整体上移，这里把面板也上移同样的量，
                // 否则面板底部会露在键盘下方
                const offsetTop = vv ? Math.max(0, Math.round(vv.offsetTop)) : 0;
                searchOverlay.style.setProperty('--search-viewport-offset', `${offsetTop}px`);
            }

            function handleSearchViewportChange() {
                if (!searchOpen) return;
                const vv = window.visualViewport;
                const height = Math.round(vv ? vv.height : window.innerHeight);
                const previous = searchViewportHeight;
                searchViewportHeight = height;
                syncSearchViewport();
                if (!searchMobile.matches) return;
                // 键盘弹起后，如果当前滚动位置让输入框跑到了可视区上方，
                // 把结果区滚回顶部，保证输入框和第一条结果都在视野里
                if (previous && height < previous - 80) {
                    searchKeyboardVisible = true;
                    if (searchBody) searchBody.scrollTop = 0;
                } else if (searchKeyboardVisible && previous && height > previous + 80) {
                    searchKeyboardVisible = false;
                }
            }

            // ---------- 打开 / 关闭 ----------
            // 浮层打开时锁滚动会让页面宽度突然变宽（滚动条消失），
            // 这里补回同样的宽度，避免背景内容横向抖一下。
            function lockSearchScroll() {
                const root = document.documentElement;
                const scrollbarWidth = window.innerWidth - root.clientWidth;
                if (scrollbarWidth > 0) {
                    root.style.setProperty('--search-scrollbar-gap', `${scrollbarWidth}px`);
                } else {
                    root.style.removeProperty('--search-scrollbar-gap');
                }
                root.classList.add('search-open');
            }

            function unlockSearchScroll() {
                document.documentElement.classList.remove('search-open');
                document.documentElement.style.removeProperty('--search-scrollbar-gap');
            }

            // 把焦点困在面板里：Tab 走到最后一个可聚焦元素后回到第一个。
            // 浮层是 aria-modal，焦点跑到背后的页面上会让读屏软件念错内容。
            function trapSearchFocus(event) {
                if (event.key !== 'Tab' || !searchOpen || !searchPanel) return;
                const focusable = searchPanel.querySelectorAll(
                    'button:not([disabled]):not([hidden]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'
                );
                const list = Array.prototype.filter.call(focusable, el =>
                    el.offsetParent !== null || el === document.activeElement
                );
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

            function openSearch(options = {}) {
                if (!searchOverlay || searchOpen) return;
                searchOpen = true;
                searchViewportHeight = Math.round(
                    (window.visualViewport ? window.visualViewport.height : window.innerHeight)
                );
                syncSearchViewport();

                // 记住是哪个按钮打开的：关闭时把焦点还给它。
                // 用 document.activeElement 兜底——用键盘（Ctrl+K）打开时
                // 焦点可能还在 body 上，这时归还给触发按钮更合理。
                const opener = options.opener instanceof HTMLElement
                    ? options.opener
                    : (document.activeElement instanceof HTMLElement ? document.activeElement : null);
                searchReturnFocus = opener && opener !== document.body ? opener : null;
                searchOverlay.hidden = false;
                // 先让 display 生效再加强制重排，否则淡入动画会被合并跳过
                void searchOverlay.offsetHeight;
                searchOverlay.classList.add('is-open');
                lockSearchScroll();
                searchTriggers.forEach(btn => btn.setAttribute('aria-expanded', 'true'));

                // 往历史里压一条「搜索中」的记录：
                // 手机上按返回键 / 侧滑返回、桌面按后退，都会先收起面板，
                // 而不是直接离开站点。这一步放在 DOM 就绪之后，
                // 避免 pushState 抛错时面板已经打开、历史却没记录。
                if (options.pushHistory !== false && !searchHistoryEntryActive) {
                    try {
                        history.pushState(
                            Object.assign({}, history.state, { annieSearch: true }),
                            '',
                            window.location.href
                        );
                        searchHistoryEntryActive = true;
                    } catch (e) {
                        searchHistoryEntryActive = false;
                    }
                }

                if (options.query) {
                    if (searchInput) searchInput.value = options.query;
                    runSearch(options.query);
                } else {
                    showSearchIdle();
                }

                // 等面板动画把位置稳定下来再聚焦：在 0 宽/隐藏元素上聚焦
                // 会让 iOS 直接把键盘弹出来并把页面顶上去。
                // 手机端面板是 0.38s 的整块上滑，聚焦太早的话键盘会在
                // 滑动途中把可视区改矮，面板高度跟着跳一下，看着很别扭；
                // 所以等它基本滑到位（300ms）再弹键盘。
                window.setTimeout(() => {
                    if (!searchOpen) return;
                    if (searchInput) {
                        searchInput.focus({ preventScroll: true });
                        // 光标放到末尾，从入口带词进来时不用再点一下
                        const length = searchInput.value.length;
                        try {
                            searchInput.setSelectionRange(length, length);
                        } catch (e) {}
                    }
                }, searchMobile.matches ? 300 : 120);
            }

            // options:
            //   skipHistory  不碰历史（由调用方接管，比如打开文章时
            //                让 openArticle 的 replaceState 覆盖掉这条记录）
            //   fromHistory  这次关闭是浏览器返回触发的，历史里已经退回去了
            function closeSearch(options = {}) {
                if (!searchOverlay || !searchOpen) return;
                searchOpen = false;
                clearSearchTimers();
                searchKeyboardVisible = false;
                if (searchSpinner) searchSpinner.hidden = true;
                searchOverlay.classList.remove('is-open');
                unlockSearchScroll();
                searchTriggers.forEach(btn => btn.setAttribute('aria-expanded', 'false'));

                // 有搜索结果时把它记进「最近搜索」，下次打开能直接复用
                const query = normalizeQuery(searchInput ? searchInput.value : '');
                if (options.remember !== false && query && searchHits.length) {
                    rememberSearch(query);
                }

                // 把打开搜索时压进去的那条历史退掉。
                // 先清标记再 back()：back 是异步的，如果期间用户又打开了搜索，
                // 标记已经归零，不会出现「连退两条」把用户带出站点。
                // searchPendingHistoryBack 让随后到来的 popstate 知道
                // 「这次后退是我们自己发起的」，不要当成用户返回处理。
                if (searchHistoryEntryActive && options.skipHistory !== true && options.fromHistory !== true) {
                    searchHistoryEntryActive = false;
                    searchPendingHistoryBack += 1;
                    // 退回去的那条记录带的是打开搜索前的 URL。
                    // 期间视图可能已经变了（例如 Ctrl+K 打开搜索后又切到「电影」），
                    // 所以落地后再同步一次地址栏，别让 URL 和画面脱节。
                    searchHistoryBackCallback = function() {
                        syncUrlWithView();
                    };
                    try {
                        history.back();
                    } catch (e) {
                        searchPendingHistoryBack = Math.max(0, searchPendingHistoryBack - 1);
                        searchHistoryBackCallback = null;
                    }
                } else if (options.fromHistory === true) {
                    searchHistoryEntryActive = false;
                }

                // 等退场动画走完再真正隐藏。
                // 手机端面板退场是 0.26s 的整块下滑（见 style.css 里
                // .search-overlay:not(.is-open) .search-panel），
                // 等待时间必须比它长一点，否则动画还没滑完就被 display:none
                // 掐断，看起来是「啪」地消失而不是滑走。
                window.setTimeout(() => {
                    if (searchOpen) return;
                    if (searchOverlay) searchOverlay.hidden = true;
                    if (searchResults) {
                        searchResults.innerHTML = '';
                        searchResults.hidden = true;
                    }
                    if (searchInput) {
                        searchInput.value = '';
                        searchInput.setAttribute('aria-expanded', 'false');
                        searchInput.removeAttribute('aria-activedescendant');
                    }
                    if (searchClear) searchClear.hidden = true;
                    searchHits = [];
                    searchActiveIndex = -1;
                    setSearchMeta('');
                    if (searchSuggest) searchSuggest.hidden = false;
                }, searchMobile.matches ? 300 : 220);

                // 焦点还给打开搜索的那个按钮（如果它还在页面上）
                const returnFocus = searchReturnFocus;
                searchReturnFocus = null;
                if (options.restoreFocus !== false && returnFocus && document.contains(returnFocus)) {
                    window.setTimeout(() => {
                        if (!searchOpen) returnFocus.focus({ preventScroll: true });
                    }, 0);
                }
                if (searchInput && document.activeElement === searchInput) searchInput.blur();
            }

            // 打开某个搜索结果：先收起面板，再走正常的文章打开流程。
            // 这里不 back()：openArticle 会先 replaceState 把「搜索中」这条记录
            // 换成返回快照，再 pushState 文章记录。
            function activateSearchResult(index) {
                const hit = searchHits[index];
                if (!hit) return;
                const query = normalizeQuery(searchInput ? searchInput.value : '');
                rememberSearch(query);
                // 收起面板再去开文章。这里不需要记「搜索现场」：
                // 用户从文章返回时，期望的是回到「打开搜索之前的那一页」，
                // 而不是重新弹出搜索面板。所以只要把历史链收拾干净——
                // openArticle 会用 replaceState 把「搜索中」那条记录
                // 覆盖成返回快照，再 pushState 文章记录，于是返回时
                // 自然落在打开搜索前的页面。
                closeSearch({ remember: false, restoreFocus: false, skipHistory: true });
                // 那条「搜索中」的记录马上会被 openArticle 的 replaceState
                // 覆盖成返回快照，标记要一起清掉，否则之后关闭搜索会多退一页
                searchHistoryEntryActive = false;
                openArticle(hit.post.id);
            }

            // 按标签搜索：把标签当作关键词填进去
            function searchByTag(tag) {
                if (!searchInput) return;
                searchInput.value = tag;
                runSearch(tag);
                searchInput.focus({ preventScroll: true });
                const length = tag.length;
                try {
                    searchInput.setSelectionRange(length, length);
                } catch (e) {}
            }

            // ---------- 事件绑定 ----------
            searchTriggers.forEach(btn => {
                btn.addEventListener('click', function() {
                    if (searchOpen) closeSearch();
                    // 把触发按钮传进去，关闭时焦点才能准确还回来
                    else openSearch({ opener: btn });
                });
            });

            if (searchClose) {
                searchClose.addEventListener('click', function() {
                    closeSearch();
                });
            }

            // 面板左上角的「‹」：和系统返回键保持完全一致的两级行为——
            // 有关键词先清空回到空白搜索页，没关键词才收起面板。
            if (searchBack) {
                searchBack.addEventListener('click', function() {
                    if (normalizeQuery(searchInput ? searchInput.value : '')) {
                        if (searchInput) searchInput.value = '';
                        clearSearchTimers();
                        showSearchIdle();
                        if (searchInput) searchInput.focus({ preventScroll: true });
                        return;
                    }
                    closeSearch();
                });
            }

            if (searchBackdrop) {
                searchBackdrop.addEventListener('click', function() {
                    closeSearch();
                });
            }

            if (searchClear) {
                searchClear.addEventListener('click', function() {
                    if (searchInput) searchInput.value = '';
                    clearSearchTimers();
                    showSearchIdle();
                    searchInput?.focus({ preventScroll: true });
                });
            }

            if (searchHistoryClear) {
                searchHistoryClear.addEventListener('click', function() {
                    writeSearchHistory([]);
                    renderSearchHistory();
                    if (searchHistoryChips) searchHistoryChips.innerHTML = '';
                    if (searchHistoryBlock) searchHistoryBlock.hidden = true;
                });
            }

            if (searchInput) {
                // 中文输入法：合成期间不检索，否则每敲一个拼音都会闪一次骨架屏
                searchInput.addEventListener('compositionstart', function() {
                    searchComposing = true;
                    clearSearchTimers();
                });
                searchInput.addEventListener('compositionend', function() {
                    searchComposing = false;
                    scheduleSearch(this.value);
                });
                searchInput.addEventListener('input', function() {
                    if (!searchComposing) scheduleSearch(this.value);
                });

                // 键盘导航：↑↓ 选中，Enter 打开，Esc 逐级退出
                searchInput.addEventListener('keydown', function(e) {
                    if (e.isComposing || searchComposing) return;
                    const count = searchHits.length;
                    if (e.key === 'ArrowDown') {
                        if (!count) return;
                        e.preventDefault();
                        setSearchActiveIndex(searchActiveIndex + 1, { wrap: true });
                    } else if (e.key === 'ArrowUp') {
                        if (!count) return;
                        e.preventDefault();
                        setSearchActiveIndex(searchActiveIndex - 1, { wrap: true });
                    } else if (e.key === 'Enter') {
                        e.preventDefault();
                        // 回车：有选中项就打开选中项，否则立即完成当前检索
                        if (searchActiveIndex >= 0 && count) {
                            activateSearchResult(searchActiveIndex);
                        } else if (count === 1) {
                            activateSearchResult(0);
                        } else {
                            runSearch(this.value);
                        }
                    } else if (e.key === 'Escape') {
                        e.preventDefault();
                        e.stopPropagation();
                        if (this.value) {
                            this.value = '';
                            clearSearchTimers();
                            showSearchIdle();
                        } else {
                            closeSearch();
                        }
                    }
                });
            }

            // 结果区与空状态里的按钮都用事件委托，
            // 结果列表会被整块重绘，逐条绑事件既慢又容易漏
            if (searchBody) {
                searchBody.addEventListener('click', function(e) {
                    const result = e.target.closest('[data-search-result]');
                    if (result) {
                        activateSearchResult(parseInt(result.getAttribute('data-search-result'), 10));
                        return;
                    }
                    const history = e.target.closest('[data-search-history]');
                    if (history) {
                        const value = history.getAttribute('data-search-history');
                        if (searchInput) searchInput.value = value;
                        runSearch(value);
                        return;
                    }
                    const tag = e.target.closest('[data-search-tag]');
                    if (tag) {
                        searchByTag(tag.getAttribute('data-search-tag'));
                        return;
                    }
                    const suggest = e.target.closest('[data-search-suggest]');
                    if (suggest) {
                        const value = suggest.getAttribute('data-search-suggest');
                        if (searchInput) searchInput.value = value;
                        runSearch(value);
                        return;
                    }
                    const view = e.target.closest('[data-search-view]');
                    if (view) {
                        const target = view.getAttribute('data-search-view');
                        closeSearch({ restoreFocus: false });
                        navigateToView(target);
                        return;
                    }
                    // 「最近更新」里的文章：直接打开，和点搜索结果一样
                    const recent = e.target.closest('[data-search-recent]');
                    if (recent) {
                        const id = parseInt(recent.getAttribute('data-search-recent'), 10);
                        if (!Number.isFinite(id)) return;
                        closeSearch({ restoreFocus: false, skipHistory: true });
                        searchHistoryEntryActive = false;
                        openArticle(id);
                        return;
                    }
                    // 「全部文章」入口：收起面板并切到文章列表
                    if (e.target.closest('#searchRecentMore')) {
                        closeSearch({ restoreFocus: false });
                        viewScrollPositions.blog = 0;
                        navigateToView('blog');
                        window.scrollTo({ top: 0, behavior: 'instant' });
                    }
                });

                // 鼠标移到某条结果上时同步选中态，键盘和鼠标不会各指一处
                searchBody.addEventListener('pointermove', function(e) {
                    if (!searchDesktop.matches) return;
                    const result = e.target.closest('[data-search-result]');
                    if (!result) return;
                    const index = parseInt(result.getAttribute('data-search-result'), 10);
                    if (index === searchActiveIndex) return;
                    setSearchActiveIndex(index);
                });
            }

            // 点击面板外面（桌面端的空白区域）关闭
            if (searchOverlay) {
                searchOverlay.addEventListener('pointerdown', function(e) {
                    if (e.target === searchOverlay) closeSearch();
                });
            }

            // 全局快捷键：Ctrl/⌘ + K 打开，/ 也可以（不在输入框里时）
            document.addEventListener('keydown', function(e) {
                if (searchOpen) trapSearchFocus(e);
                const isTyping = e.target instanceof HTMLElement && (
                    e.target.isContentEditable ||
                    /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)
                );
                if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
                    e.preventDefault();
                    if (searchOpen) closeSearch();
                    // 键盘打开时焦点可能停在 body 上，归还给当前视图的入口按钮
                    else openSearch({ opener: document.querySelector('.view.active-view [data-search-open]') });
                    return;
                }
                if (e.key === '/' && !isTyping && !searchOpen && !e.ctrlKey && !e.metaKey && !e.altKey) {
                    e.preventDefault();
                    openSearch({ opener: document.querySelector('.view.active-view [data-search-open]') });
                    return;
                }
                if (e.key === 'Escape' && searchOpen) {
                    closeSearch();
                }
            });

            // 键盘弹起 / 收起、横竖屏切换时重新量可视高度
            if (window.visualViewport) {
                window.visualViewport.addEventListener('resize', handleSearchViewportChange);
                window.visualViewport.addEventListener('scroll', function() {
                    if (!searchOpen || !searchMobile.matches) return;
                    syncSearchViewport();
                });
            }
            /* 搜索入口自适应：窗口尺寸变化或旋转屏幕时重新测量 */
            window.addEventListener('resize', function() {
                scheduleSearchTriggerFit();
                if (!searchOpen) return;
                searchViewportHeight = Math.round(
                    (window.visualViewport ? window.visualViewport.height : window.innerHeight)
                );
                syncSearchViewport();
            });
            /* 字体加载完成后文字宽度会变，重新量一次 */
            if (document.fonts && document.fonts.ready) {
                document.fonts.ready.then(scheduleSearchTriggerFit).catch(function() {});
            }
            /* 横屏 / 竖屏切换时面板形态会变，重新算一次 */
            if (searchMobile.addEventListener) {
                searchMobile.addEventListener('change', function() {
                    scheduleSearchTriggerFit();
                    if (!searchOpen) return;
                    syncSearchViewport();
                });
            }
            // 切到后台再回来时，键盘状态可能已经变了，重新量一次
            document.addEventListener('visibilitychange', function() {
                if (document.visibilityState === 'visible' && searchOpen) syncSearchViewport();
            });

            // 离开首页 / 切视图时收起搜索，避免再回来时还留着一层浮层
            function dismissSearchOnViewChange(viewName) {
                if (!searchOpen) return;
                closeSearch({ restoreFocus: false });
            }

            /* 文章之间翻页的过渡。
               用 Web Animations API 而不是给 .article-detail 加一个动画类：
               那个元素本身挂着 `animation: fadeSlideIn`，加类再删类会让它重播
               一次（表现为淡入两遍、中间闪一下）。脚本动画优先级更高，只在
               这 300ms 盖住它，播完自动交还，不碰任何样式状态。
               方向跟点的是哪一侧一致：下一篇从右边进、上一篇从左边进。 */
            let articleSwapAnimation = null;
            function playArticleSwapAnimation(direction) {
                if (!viewArticle || !direction) return;
                if (prefersReducedMotion()) return;
                if (typeof viewArticle.animate !== 'function') return;
                const offset = direction === 'prev' ? -28 : 28;
                if (articleSwapAnimation) articleSwapAnimation.cancel();
                articleSwapAnimation = viewArticle.animate(
                    [
                        { opacity: 0, transform: `translate3d(${offset}px, 0, 0)` },
                        { opacity: 1, transform: 'translate3d(0, 0, 0)' },
                    ],
                    { duration: 300, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)' }
                );
            }

            /* options.direction：'prev' / 'next'，只有「上一篇 / 下一篇」会传，
               决定翻页动画从哪一侧进来。其它入口不传，就等于没有额外动画。 */
            function openArticle(id, options) {
                const post = blogPosts.find(p => p.id === id);
                if (!post) return;
                /* 已经在读这篇了（比如连点两下卡片）：什么都不用做。
                   再走一遍会多压一条历史记录，返回键要按两次才有反应，
                   正文也会被重新渲染一次。 */
                if (currentView === 'article' && currentArticleId === post.id) return;
                if (isArticlePublic(post) && post.externalPage && !post.embeddedPage) {
                    // 记住当前界面，返回时才能回到原处
                    saveViewState();
                    /* 自己改 location 的跳转绕过了 page-loader 的链接点击判断，
                       显式点亮顶部进度条（外部页面加载通常比较慢） */
                    if (window.AnniePageLoader && window.AnniePageLoader.navigate) window.AnniePageLoader.navigate();
                    window.location.href = post.externalPage;
                    return;
                }

                /* 已经在读某一篇时又点了「上一篇 / 下一篇」：把**当前这条**历史记录
                   改掉，不新增一条。这样页面里的「返回」和浏览器返回都直接回到
                   进文章之前的那个页面，而不是一篇一篇往回翻 —— 长文章里翻十篇
                   就要按十次返回才出得去。 */
                const isSwitchingArticle = currentView === 'article' && currentArticleId !== null;

                if (isSwitchingArticle) {
                    /* 返回落点沿用原来那条记录里存的（首页 / 文章列表 / 归档…），
                       不要因为「当前正在读文章」就把它覆盖成 home。 */
                    const previous = history.state || {};
                    if (typeof previous.annieReturnView === 'string') {
                        articleReturnView = previous.annieReturnView;
                    }
                    if (typeof previous.annieReturnScroll === 'number') {
                        articleReturnScroll = previous.annieReturnScroll;
                    }
                } else {
                    articleReturnView = currentView;
                    articleReturnScroll = window.scrollY;
                    const viewStateSnapshot = {
                        view: currentView,
                        articleId: currentArticleId,
                        homeTag: homeTag,
                        homePage: homePage,
                        homeTagRev: 2,
                        blogTag: blogTag,
                        scroll: articleReturnScroll,
                        scrollPositions: {
                            ...viewScrollPositions,
                            [currentView]: articleReturnScroll,
                        },
                        returnView: articleReturnView,
                        returnScroll: articleReturnScroll,
                        tagName: currentTagName,
                    };
                    history.replaceState({ annieViewSnapshot: viewStateSnapshot }, '', window.location.href);
                }

                const articleHistoryState = {
                    annieArticleId: post.id,
                    annieReturnView: articleReturnView,
                    annieReturnScroll: articleReturnScroll,
                };
                if (isSwitchingArticle) {
                    history.replaceState(articleHistoryState, '', window.location.href);
                } else {
                    history.pushState(articleHistoryState, '', window.location.href);
                    articleHistoryEntryActive = true;
                }

                // 动画先起、内容紧接着渲染，两者落在同一帧，不会先闪一下旧正文
                playArticleSwapAnimation(options && options.direction);
                renderArticle(post);
                switchView('article');
                /* 直接落到顶部，不要平滑滚动。
                   从首页下方点进来时，平滑滚动会让刚淡入的正文跟着往上滑，
                   和视图淡入叠在一起就是那道闪；滚动期间用户再切回去，
                   两段滚动还会互相抢。 */
                window.scrollTo({ top: 0, behavior: 'instant' });
            }

            // ==================== 滚动出现（首页 / 文章列表 / 文章页） ====================
            /* 元素滚进视口时淡入 + 轻轻上移。改之前先读这五条：
               1. 隐藏态 .is-reveal-hidden 只在脚本里加，HTML / CSS 里没有预置。
                  脚本没跑到、跑挂了，页面就是普通的全可见页面，不会白屏。
               2. 只有「整个元素都在视口下方」时才藏。首屏里哪怕露出一像素
                  也直接算已出现 —— 首屏永远立刻可读，不参与动画。
               3. 出现过就打 data-reveal="in" 并 unobserve，来回滚动不重播。
                  列表 / 正文重画出来的是全新节点，会重新登记。
               4. 入场用 Web Animations 而不是 transition：.task / .tag-pill 这些
                  元素自己带了 transition（悬停上浮、底色），在它们身上再声明一条
                  transition 会整条覆盖掉，悬停动画直接失效。播完 cancel()，
                  transform 不再被动画钉住，悬停照常。
               5. 系统开了「减少动态效果」→ 一律直接可见；核数 / 内存很小的设备
                  收一档（10px / 320ms / 不错开）—— 淡入本身合成层就能做。 */
            const REVEAL_TARGETS = [
                // —— 首页 ——
                '#view-home .section-header',
                '#view-home .post-card',
                '#view-home .home-more',
                '#view-home .tweak-head',
                '#view-home .tweak-card',
                /* —— 时间线：年标题 / 月标题 / 每条文章，三个粒度各算各的 ——
                   不挂 .tl-year / .tl-month 整块：块级目标上的 opacity:0
                   会乘到所有子元素，行级动画永远突破不了那层透明。
                   一屏约 21 个目标（17 行 + 4 个头）不人为分批：分批会让
                   滚入过程变成「一批出现、停一下、再一批」的断档，
                   最多 3 档（270ms）的错开已经压得住末项延迟。 */
                '#view-home .tl-year-head',
                '#view-home .tl-month-head',
                '#view-home .tl-post',
                '#view-home .tag-cloud .tag-pill',
                /* —— 移动端精简卡片（首页底部四张 + 非首页照搬卡片）——
                   desktop-cards.js 懒加载插入，插完会派发 annie:scroll-reveal-refresh
                   让下面 refreshScrollReveal 再登记一次；桌面端 .m-card 不渲染，不命中。 */
                '#view-home .m-extra-bottom > .m-card',
                '.m-route-cards > .m-card',
                // —— 文章列表（导航「文章」） ——
                '#view-blog .section-header',
                '#view-blog .post-card',
                /* —— 关于页：抬头、正文逐段、右侧资料卡、工作室、方向、版本号 ——
                   注意只挂块级容器，别挂到 .about-facts 里的每一行 dd 上：
                   六行一屏一起进场会变成「一串在抖」，不是渐变。 */
                '#view-about .about-intro',
                '#view-about .about-copy > *',
                '#view-about .about-facts',
                '#view-about .about-studio > *',
                '#view-about .about-topics',
                '#view-about .about-version',
                /* —— 归档页：抬头 + 年份标题 + 每一条 ——
                   不能只挂 .archive-year：现在的文章全在同一年里，整页 1294px
                   就是一个大块，一屏之内全「已出现」，等于没有效果。
                   挂 <li class="archive-item"> 而不是里面的 <a>：a 是 inline，
                   transform 对它无效，只会淡不会浮。 */
                '#view-archive .archive-hero',
                '#view-archive .archive-year-label',
                '#view-archive .archive-item',
                // —— 文章页：正文逐块出现（标题、小标题、段落、列表、代码块…） ——
                '#view-article .article-full-title',
                '#view-article .article-full-meta',
                '#articleContent > *',
                '#articleAdjacent > *',
                '#articleRelated > *',
                '#view-article .article-comments',
                /* —— 音乐：首页卡片 + 播放浮层 + 播放列表（无独立曲库页） —— */
                /* —— 最近折腾（?view=tweaks）：抬头 + 每一条小记 ——
                   列表由 renderTweaksFeed() 画进 #tweaksFeed，切视图时已经在了。 */
                '#view-tweaks .tweaks-hero',
                '#view-tweaks .tweak-entry',
                /* —— 标签总览（?view=tags）：抬头 + 每个标签 + 底部返回 ——
                   标签是构建时生成的 <a class="tag-landing-item">，一屏 12 个左右，错开正合适。 */
                '#view-tags .tweaks-hero',
                '#view-tags .tag-landing-item',
                '#view-tags .tag-hub-back',
                /* —— 标签详情（站内 #view-tag，点标签卡片不再整页跳） —— */
                '#view-tag .tweaks-hero',
                '#view-tag .tag-post-item',
                '#view-tag .tag-hub-back',
                /* —— 问题反馈（?view=feedback，按需注入）——
                   只挂抬头和 .feedback-body 的三块。别拆到每个输入框：
                   键盘 Tab 可能把焦点送进还没显形的字段，人看不见光标在哪。
                   表单里那些条件显示的小块（联系方式等）也不挂，避免一露头就被藏。 */
                '#view-feedback .feedback-hero',
                '#view-feedback .feedback-body > *',
                /* —— 评论（?view=comments）：抬头 + 底部两个入口 ——
                   中间的 giscus 是异源 iframe，高度一直在长，不参与。 */
                '#view-comments .comments-view-head',
                '#view-comments .comments-view-bottombar'
            ].join(',');

            /* 两套节奏，按元素在不在首页（#view-home）分：

               ① 站内其它视图 + 独立页 —— 照 project_subpage/blog/guide.html
                  那套（就是 js/scroll-reveal.js）：全透明起步、上移 18px、
                  520ms、cubic-bezier(0.22,1,0.36,1)，每项错开 60ms。
                  这是「向下滚动时内容一块块弹出来」的观感。

               ② 首页 —— 2026-12-13 用户要求「首页回到之前版本」，所以保留旧节奏：
                  40% 透明 + 6px 毛玻璃起步、1000ms 慢慢化开、错开 90ms。
                  首页是落地页，慢慢化开比「弹出」更像原来的样子，别顺手改成 ①。 */
            const REVEAL_STAGGER = 60;
            const REVEAL_STAGGER_MAX = 5;
            /* 一次命中超过这么多，多半是快速滚动 / 锚点跳转（整屏跨过去那种），
               整批立刻出现、不做错开，别让人盯着空屏等 —— 和 guide 那边同一个数。 */
            const REVEAL_BATCH_MAX = 9;
            /* 低性能设备只看两个信号：逻辑核数、设备内存（Safari / Firefox
               不报 deviceMemory，取 0 就跳过这条判断，不会误伤）。 */
            const REVEAL_LITE = (function () {
                const cores = navigator.hardwareConcurrency || 0;
                const memory = navigator.deviceMemory || 0;
                return (cores > 0 && cores <= 2) || (memory > 0 && memory <= 2);
            })();

            /* ① 弹出（guide 同款）。低性能机 320ms / 10px，主要靠合成层，
               拖长了更像卡顿。 */
            const REVEAL_PROFILE = {
                duration: REVEAL_LITE ? 320 : 520,
                distance: REVEAL_LITE ? 10 : 18,
                opacity: 0,
                /* 不加 blur：内容一出现就是清晰的，「弹出」才有冲击力 */
                blur: 0,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                stagger: REVEAL_STAGGER,
                staggerMax: REVEAL_STAGGER_MAX
            };
            /* ② 首页旧版：先是一团毛玻璃 + 略低，再走到清晰 —— 只有透明度的话
               「出现」是个弱信号，加一点 blur 才有对焦感。低性能机不加
               （filter 动画最费的是合成，不是位移），位移也收一档。 */
            const HOME_REVEAL_PROFILE = {
                duration: REVEAL_LITE ? 320 : 1000,
                distance: REVEAL_LITE ? 10 : 18,
                opacity: 0.4,
                blur: REVEAL_LITE ? 0 : 6,
                easing: 'cubic-bezier(0.165, 0.84, 0.44, 1)',
                stagger: 90,
                staggerMax: 3
            };

            function revealProfileOf(el) {
                return (el.closest && el.closest('#view-home'))
                    ? HOME_REVEAL_PROFILE
                    : REVEAL_PROFILE;
            }

            let revealObserver = null;
            /* 还没显形的元素。IO 负责「正常的滚入」，这份名单负责「直接被跳过」
               的那一屏（见 sweepPendingReveal），也是松开引用用的。 */
            const revealPending = new Set();
            /* 在播的入场动画。只给「收起折叠块」时按 host 批量 cancel 用，
               播完即删，不参与任何状态判定。WeakMap 才能随节点回收。 */
            const revealAnimations = new WeakMap();

            function revealDisabled() {
                return prefersReducedMotion() || typeof window.IntersectionObserver !== 'function';
            }

            function getRevealObserver() {
                if (revealObserver) return revealObserver;
                revealObserver = new IntersectionObserver(function (entries) {
                    const batch = [];
                    entries.forEach(function (entry) {
                        if (!entry.isIntersecting) return;
                        // 出现过就不再观察。这是「不重播」的唯一保证，别去掉
                        revealObserver.unobserve(entry.target);
                        batch.push(entry.target);
                    });
                    if (!batch.length) return;
                    batch.sort(function (a, b) {
                        return a.getBoundingClientRect().top - b.getBoundingClientRect().top;
                    });
                    /* 错开的档数按元素所在的那套节奏走（首页 90ms/3 档，
                       其它 60ms/5 档）。一次命中太多（快速滚动 / 跳转）就整批同时出现。 */
                    const allowStagger = batch.length <= REVEAL_BATCH_MAX;
                    batch.forEach(function (el, index) {
                        if (REVEAL_LITE) { playReveal(el, 0); return; }
                        const profile = revealProfileOf(el);
                        const step = allowStagger ? profile.stagger : 0;
                        playReveal(el, Math.min(index, profile.staggerMax) * step);
                    });
                }, {
                    /* 底边不内缩也不外扩：
                       `-6%` 会让视口最下面约 50px 变成永远不触发的空带（元素在里面
                       一直 opacity:0，看起来就是「到底了」）；
                       `+8%` 又会在元素进视口之前把动画演完，渐显等于没有。
                       只有 0 两头都成立：一露头就开始，静止后视口内不再有隐藏元素。 */
                    rootMargin: '0px',
                    threshold: 0
                });
                return revealObserver;
            }

            function playReveal(el, delay, instant) {
                const wasHidden = el.classList.contains('is-reveal-hidden');
                revealPending.delete(el);
                if (revealObserver) revealObserver.unobserve(el);
                el.classList.remove('is-reveal-hidden');
                el.setAttribute('data-reveal', 'in');
                if (instant || !wasHidden || typeof el.animate !== 'function') return;
                /* 两帧由 revealProfileOf 给：首页是「40% + 毛玻璃 → 清晰」的旧版，
                   其余视图是「全透明 + 低 18px → 归位」的弹出（guide 同款）。 */
                const profile = revealProfileOf(el);
                const start = {
                    opacity: profile.opacity,
                    transform: 'translate3d(0, ' + profile.distance + 'px, 0)'
                };
                const end = { opacity: 1, transform: 'none' };
                if (profile.blur) {
                    start.filter = 'blur(' + profile.blur + 'px)';
                    end.filter = 'blur(0px)';
                }
                const animation = el.animate([start, end], {
                    duration: profile.duration,
                    delay: delay,
                    easing: profile.easing,
                    fill: 'both'
                });
                /* 播完把动画撤掉。留着 fill:both 会把 transform 钉成 none、
                   把 filter 钉成 blur(0)（一样要建合成层），
                   卡片悬停上浮（.task:hover 的 translateY(-2px)）也压不过它。 */
                revealAnimations.set(el, animation);
                /* 先删引用再 cancel：cancel 会走 oncancel，别让那条路径
                   看到残留的引用。oncancel 只负责删引用，不改任何状态。 */
                animation.onfinish = function () {
                    revealAnimations.delete(el);
                    animation.cancel();
                };
                animation.oncancel = function () { revealAnimations.delete(el); };
            }

            /* 目标是不是正被折叠藏起来。判定与 CSS 的 .tl-month.is-open /
               .tl-year.is-collapsed 同源，纯读类名，不量布局：
               折叠中的元素仍有布局盒、rect.top 贴在被折叠的位置，
               直接按几何判断会被当成「已经在首屏」，行级效果就没了。 */
            function revealFoldHidden(el) {
                if (!el || typeof el.closest !== 'function') return false;
                const posts = el.closest('.tl-posts');
                if (posts) {
                    const month = posts.closest('.tl-month');
                    if (!month || !month.classList.contains('is-open')) return true;
                }
                const months = el.closest('.tl-months');
                if (months) {
                    const year = months.closest('.tl-year');
                    if (year && year.classList.contains('is-collapsed')) return true;
                }
                /* 年头不在这两个容器里：收起整年时它自己仍然可见，
                   不能被误伤。 */
                return false;
            }

            /* 把 root 里还没登记过的目标登记一遍。
               调用时机只有两个：视图刚显示出来（switchView 末尾）、列表重画之后。
               之所以要等视图显示：display:none 的元素量不到尺寸，分不清
               「在视口下方」和「压根没显示」。 */
            function refreshScrollReveal(root) {
                const scope = root || document;
                if (!scope.querySelectorAll) return;
                const nodes = scope.querySelectorAll(REVEAL_TARGETS);
                if (!nodes.length) return;
                const off = revealDisabled();
                const observer = off ? null : getRevealObserver();
                const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
                for (let i = 0; i < nodes.length; i += 1) {
                    const el = nodes[i];
                    if (el.hasAttribute('data-reveal')) continue;
                    /* 折叠里的行这次不登记：既不进 pending 也不标 in，
                       留给展开动画结束后按最终几何重新判定。 */
                    if (revealFoldHidden(el)) continue;
                    /* 所在视图还是 display:none（尺寸为 0）：这次先跳过，
                       等它被 switchView 显示出来时会再走一遍这里。 */
                    if (!off && !el.getClientRects().length) continue;
                    /* 顶部已经进视口的（包括只露出一角的）直接算已出现。
                       首屏不能有任何元素先透明一下再浮现。 */
                    if (off || el.getBoundingClientRect().top < viewportHeight) {
                        el.setAttribute('data-reveal', 'in');
                        continue;
                    }
                    /* 筛选 / 翻页时新卡片自带 .post-card-enter 入场动画：
                       再叠一层隐藏态会和它打架（动画的 fill 会盖过 opacity:0，
                       滚到时反而一点变化都没有），直接放过。 */
                    if (el.classList.contains('post-card-enter')) {
                        el.setAttribute('data-reveal', 'in');
                        continue;
                    }
                    el.classList.add('is-reveal-hidden');
                    el.setAttribute('data-reveal', 'pending');
                    revealPending.add(el);
                    observer.observe(el);
                }
            }

            /* 移动端精简卡片是 desktop-cards.js 异步插入 / 替换骨架的：
               插入后派发 annie:scroll-reveal-refresh，这里按 root（不传则整页）补登记。 */
            document.addEventListener('annie:scroll-reveal-refresh', function (event) {
                const root = event && event.detail && event.detail.root;
                refreshScrollReveal(root && typeof root.querySelectorAll === 'function' ? root : document);
            });

            /* 展开折叠块之前，把里面「待出现」的行退回未登记态：
               展开动画期间内容必须是完全可见的，不能滑出一片透明行。
               只动 pending，data-reveal="in" 永不回退（出现过就出现过）。
               幂等：第二次调用查不到 pending，什么也不做。 */
            function resetRevealWithin(root) {
                if (!root || !root.querySelectorAll) return;
                const nodes = root.querySelectorAll('[data-reveal="pending"]');
                for (let i = 0; i < nodes.length; i += 1) {
                    const el = nodes[i];
                    if (revealObserver) revealObserver.unobserve(el);
                    revealPending.delete(el);
                    el.removeAttribute('data-reveal');
                    el.classList.remove('is-reveal-hidden');
                }
            }

            /* 收起折叠块时立刻停掉里面没播完的入场动画，
               否则行会悬在半透明 / 半位移的位置被裁掉。
               用同一份 REVEAL_TARGETS 找目标，避免漏项；cancel 后
               元素保持 data-reveal="in" 且无隐藏类，回到自然位置。 */
            function cancelRevealWithin(root) {
                if (!root || !root.querySelectorAll) return;
                const nodes = root.querySelectorAll(REVEAL_TARGETS);
                for (let i = 0; i < nodes.length; i += 1) {
                    const el = nodes[i];
                    const animation = revealAnimations.get(el);
                    if (!animation) continue;
                    revealAnimations.delete(el);
                    animation.cancel();
                }
            }

            /* IntersectionObserver 只在「相交状态变化」时回调。直接跳到页底
               （End / 拖一下滚动条 / 恢复上次位置）时，中间那一整屏元素
               上一帧还在视口下方、这一帧已经在视口上方，一次都没「相交」过，
               回调永远不会来 —— 它们就那么透明着，直到用户滚回来。
               这里跟着已有的 scroll 监听补扫一遍。
               三档刹车，保证它几乎不花钱：
               ① 名单空了直接返回，只剩一次 size 判断；
               ② 位移不到 0.6 屏就不扫 —— 慢慢滚的那些 IO 会按时回调，
                  只有「一跳就过一屏」才可能整屏跨过去；
               ③ 松手 220ms 后再扫一次（force，不看滚了多远），
                  兜住 IO 时序上的漏网：静止时视口里不许留隐藏元素。 */
            let lastRevealSweepY = 0;
            let revealSweepTimer = null;
            function sweepPendingReveal(force) {
                if (!revealPending.size) return;
                const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
                if (!force && Math.abs(window.scrollY - lastRevealSweepY) < viewportHeight * 0.6) return;
                lastRevealSweepY = window.scrollY;
                /* rootMargin 是 0，所以「顶边已经进视口」就等于「它该出现了」。
                   留一点余量会重新造出一条半透明空带 —— 那正是要修的东西。 */
                const cutoff = viewportHeight;
                // 先读完再动：中间夹着样式写入会让每个元素都强制一次重排
                const hits = [];
                revealPending.forEach(function (el) {
                    if (!el.isConnected) {
                        revealPending.delete(el);
                        return;
                    }
                    const rect = el.getBoundingClientRect();
                    /* 尺寸为 0 = 它所在的视图现在还是 display:none。
                       这种元素的 rect.top 也是 0，直接当成「已经在视口上方」
                       就会把别的视图里排队的元素全放掉 —— 等那个视图显示出来
                       再按真实位置算。 */
                    if (!rect.width && !rect.height) return;
                    if (rect.top < cutoff) hits.push(el);
                });
                hits.forEach(function (el) { playReveal(el, 0); });
            }

            /* 滚动停了再补扫一次。IO 的交回调是异步的，慢速拖拽 / 惯性滚动
               收尾时偶尔会差一帧，那一帧里视口最下面就是一条空白。
               名单空了就不排定时器，正常页面几乎不进这里。 */
            function scheduleRevealSweep() {
                if (!revealPending.size) return;
                if (revealSweepTimer) window.clearTimeout(revealSweepTimer);
                revealSweepTimer = window.setTimeout(function () {
                    revealSweepTimer = null;
                    sweepPendingReveal(true);
                }, 220);
            }

            /* Tab 键可能把焦点送进还没显形的内容里（opacity:0 拦不住焦点）。
               挨到就立刻显形，别让人对着空气按键盘。
               这里是「直接给结果」，不走滚动进度 —— 键盘用户不该等滚动。 */
            document.addEventListener('focusin', function (event) {
                const target = event.target;
                if (!target || !target.closest) return;
                const hidden = target.closest('.is-reveal-hidden');
                if (hidden) playReveal(hidden, 0);
            }, true);

            /* 系统「减少动态效果」中途被打开 / 关掉：立刻收干净或重新登记。
               （style.css 里还有一条同名的兜底，改的是同一个类） */
            function revealAllPending() {
                revealPending.forEach(function (el) {
                    if (revealObserver) revealObserver.unobserve(el);
                    el.classList.remove('is-reveal-hidden');
                    el.setAttribute('data-reveal', 'in');
                });
                revealPending.clear();
            }

            (function watchRevealMotion() {
                if (!window.matchMedia) return;
                const query = window.matchMedia('(prefers-reduced-motion: reduce)');
                const onChange = function () {
                    if (query.matches) revealAllPending();
                    else refreshScrollReveal(document);
                };
                if (typeof query.addEventListener === 'function') {
                    query.addEventListener('change', onChange);
                } else if (typeof query.addListener === 'function') {
                    query.addListener(onChange);
                }
            })();

            // ==================== 导航栏：滚动状态 ====================
            /* 半透明的顶栏在页面静止时背后是空白，透出的几乎是纯底色；
               一旦开始滚动，才真的有内容从下面经过。这时候给条带加一个
               .is-scrolled，把底色压实一点点（72% → 84%），
               既不改变观感，又能保证任何内容经过时文字都够清楚。
               只切一个 class，不读其它布局，用 passive 监听。 */
            function syncHeaderScroll() {
                if (!siteHeader) return;
                siteHeader.classList.toggle('is-scrolled', window.scrollY > 4);
            }

            // ==================== 导航栏：滑动指示块 ====================
            /* 把黑色药丸挪到当前激活项下方。用 getBoundingClientRect 实时量：
               字体异步加载完成、窗口缩放、移动端四项等分后宽度变化都能算准。
               首次定位时临时关掉过渡，避免刚进页面就从左往右「飞」一遍。 */
            let navPillReady = false;
            function updateNavPill() {
                if (!siteNav || !navPill || !navLinks) return;
                const active = navLinks.querySelector('a.active');
                if (!active || !active.offsetWidth) {
                    siteNav.classList.remove('has-pill');
                    navPillReady = false;
                    return;
                }
                const navRect = siteNav.getBoundingClientRect();
                const linkRect = active.getBoundingClientRect();
                // 绝对定位的基准是内边距盒，所以扣掉左侧边框的宽度
                const left = linkRect.left - navRect.left - siteNav.clientLeft;
                // 药丸要比链接热区再缩一圈（值写在 CSS 的 --pill-inset-x 里，
                // 上下那一圈由 .nav-pill 的 top/height 负责），
                // 这样点得到的地方比看到的色块大，但不显得顶满胶囊
                const insetX = parseFloat(
                    getComputedStyle(siteNav).getPropertyValue('--pill-inset-x')
                ) || 0;
                const pillWidth = Math.max(0, linkRect.width - insetX * 2);

                navPill.style.width = `${pillWidth}px`;
                navPill.style.transform = `translate3d(${left + insetX}px, 0, 0)`;

                if (!navPillReady) {
                    navPill.style.transition = 'none';
                    siteNav.classList.add('has-pill');
                    // 读一次布局，让首帧的宽度/位移立即生效
                    void navPill.offsetWidth;
                    window.requestAnimationFrame(function() {
                        navPill.style.transition = '';
                        navPillReady = true;
                    });
                }
            }

            /* 音乐模块在 music/ 里，不引 script.js，想打开站内页面就发这个事件。
               只放行 VALID_VIEWS 里的名字，拼错时宁可什么都不做。
               旧入口的 music 不是视图了：直接拉起播放浮层（首页卡片 / 桌面卡片的
               「歌单」「打开播放页」都走这里）。 */
            document.addEventListener('annie:open-view', function (event) {
                const target = event.detail && event.detail.view;
                if (target === 'music') {
                    if (window.AnnieMusicUI && typeof window.AnnieMusicUI.openPlayer === 'function') {
                        window.AnnieMusicUI.openPlayer();
                    }
                    return;
                }
                if (!target || !VALID_VIEWS.includes(target)) return;
                if (currentView === target) return;
                /* 和点导航一样走 navigateToView：会压一条历史记录，
                   所以从音乐页按返回能回到刚才那一页，而不是直接退出站点。 */
                navigateToView(target);
            });

            /* 卡片右键菜单 / 卡片里的标签链接：标签详情也走站内视图，不整页跳。 */
            document.addEventListener('annie:open-tag', function (event) {
                const tag = event.detail && event.detail.tag;
                if (!tag) return;
                navigateToTag(tag);
            });

            /* ---------- 懒加载视图的加载提示 ----------
               反馈 / 感谢视图要等 js/feedback-view.js 与 css/feedback-view.css 到位。
               等待期间旧画面一动不动，像点了没反应：这里同时亮顶部进度条
               （AnniePageLoader，延迟 120ms 才显形）并在 100ms 后盖上内容区
               占位（转圈 + 文案）。快加载不会闪；慢加载有明确反馈。
               令牌与 feedbackSwitchToken 同步：中途切别的视图/加载失败时
               收掉占位和进度条，不留下永远转圈的遮罩。 */
            let viewLoadingEl = null;
            let viewLoadingToken = 0;
            let viewLoadingTimer = 0;
            let viewLoadingActive = false;
            let viewLoadingBarOn = false;

            function ensureViewLoading() {
                if (viewLoadingEl) return viewLoadingEl;
                viewLoadingEl = document.createElement('div');
                viewLoadingEl.className = 'view-loading';
                viewLoadingEl.id = 'viewLoading';
                viewLoadingEl.setAttribute('role', 'status');
                viewLoadingEl.setAttribute('aria-live', 'polite');
                viewLoadingEl.innerHTML = '<span class="view-loading-spinner" aria-hidden="true"></span>'
                    + '<span class="view-loading-text"></span>';
                document.body.appendChild(viewLoadingEl);
                return viewLoadingEl;
            }

            function setAppBusy(on) {
                const app = document.getElementById('app');
                if (!app) return;
                if (on) app.setAttribute('aria-busy', 'true');
                else app.removeAttribute('aria-busy');
            }

            function beginViewLoad(label) {
                /* 上一轮还没收（连点反馈 / 并发入口）：先还掉进度条计数，避免泄漏 */
                if (viewLoadingBarOn) {
                    viewLoadingBarOn = false;
                    if (window.AnniePageLoader && window.AnniePageLoader.done) window.AnniePageLoader.done();
                }
                if (viewLoadingTimer) {
                    window.clearTimeout(viewLoadingTimer);
                    viewLoadingTimer = 0;
                }
                const token = ++viewLoadingToken;
                viewLoadingActive = true;
                if (window.AnniePageLoader && window.AnniePageLoader.start) {
                    window.AnniePageLoader.start();
                    viewLoadingBarOn = true;
                }
                viewLoadingTimer = window.setTimeout(function () {
                    viewLoadingTimer = 0;
                    if (!viewLoadingActive || token !== viewLoadingToken) return;
                    const el = ensureViewLoading();
                    const text = el.querySelector('.view-loading-text');
                    if (text) text.textContent = label || '正在加载页面…';
                    el.classList.add('is-visible');
                    setAppBusy(true);
                }, 100);
                return token;
            }

            function finishViewLoad(token) {
                if (token !== undefined && token !== viewLoadingToken) return;
                if (!viewLoadingActive) return;
                viewLoadingActive = false;
                if (viewLoadingTimer) {
                    window.clearTimeout(viewLoadingTimer);
                    viewLoadingTimer = 0;
                }
                if (viewLoadingBarOn) {
                    viewLoadingBarOn = false;
                    if (window.AnniePageLoader && window.AnniePageLoader.done) window.AnniePageLoader.done();
                }
                if (viewLoadingEl) viewLoadingEl.classList.remove('is-visible');
                setAppBusy(false);
            }

            function cancelViewLoad() {
                if (!viewLoadingActive && !viewLoadingTimer && !viewLoadingBarOn) return;
                viewLoadingToken += 1;
                viewLoadingActive = false;
                if (viewLoadingTimer) {
                    window.clearTimeout(viewLoadingTimer);
                    viewLoadingTimer = 0;
                }
                if (viewLoadingBarOn) {
                    viewLoadingBarOn = false;
                    if (window.AnniePageLoader && window.AnniePageLoader.done) window.AnniePageLoader.done();
                }
                if (viewLoadingEl) viewLoadingEl.classList.remove('is-visible');
                setAppBusy(false);
            }

            function switchView(viewName) {
                /* 反馈 / 感谢是懒加载的视图                /* 反馈 / 感谢是懒加载的视图：还没挂上时先拉资源，挂好了再切。
                   这里必须记一个令牌 —— 加载那几百毫秒里用户可能又点了首页 / 文章，
                   那次切换会立刻执行；等脚本回来时不能再把画面抢回反馈页。 */
                if ((viewName === 'feedback' || viewName === 'thanks') && !feedbackViewMounted()) {
                    const token = ++feedbackSwitchToken;
                    const loadToken = beginViewLoad(viewName === 'thanks' ? '正在加载提交成功页…' : '正在加载问题反馈…');
                    ensureFeedbackView().then(function () {
                        if (token !== feedbackSwitchToken) return;
                        switchView(viewName);
                    }, function () {
                        if (token !== feedbackSwitchToken) return;
                        finishViewLoad(loadToken);
                        showToast('反馈页加载失败，请检查网络后重试', true);
                    });
                    return;
                }
                feedbackSwitchToken += 1;
                const previousView = currentView;
                // 若「返回列表」的退场动画正在播（返回被另一种方式接管了），先收掉
                cancelArticleLeave();
                // 任何一次真正的视图切换都收掉懒加载占位（加载成功后的那次递归切换也走这里）
                cancelViewLoad();
                // 上一次切视图排下的滚动恢复任务立刻作废，
                // 免得它在新视图里把滚动条拽回旧位置
                cancelScrollRestore();
                // 目录跳转的滚动动画同理：换了视图还继续滚，就是在跟用户抢
                cancelTocScroll();
                /* 间隔太短的连续切换不播入场动画：动画从 opacity:0 起步，
                   350ms 没走完就被切走，页面会一直停在半透明状态——那就是「闪」。
                   注意顺序：必须在所有视图都还没有 active 类的时候设置/移除
                   这个开关，否则恢复 animation 会让当前视图重新播一遍淡入。 */
                const now = (window.performance && performance.now) ? performance.now() : Date.now();
                const suppressEnterAnimation = lastViewSwitchAt > 0
                    && (now - lastViewSwitchAt) < VIEW_ENTER_ANIM_GAP;
                lastViewSwitchAt = now;
                // 切到别的视图时收起搜索浮层，回来时是干净的页面
                dismissSearchOnViewChange(viewName);
                if (previousView !== 'article') {
                    viewScrollPositions[previousView] = window.scrollY;
                }
                currentView = viewName;
                // 离开感谢页就把倒计时停掉，别再偷偷把用户送回首页
                if (viewName !== 'thanks') stopThanksCountdown();
                [viewHome, viewBlog, viewArchive, viewTweaks, viewTags, viewTag, viewMovie, viewAbout,
                    viewArticle, viewFeedback, viewThanks, viewComments].forEach(v => {
                    // 反馈 / 感谢在加载完成前是 null，跳过就好
                    if (!v) return;
                    v.style.display = 'none';
                    v.classList.remove('active-view');
                });
                viewArticle.classList.remove('active');
                // 所有视图都清干净了，这时候改动画开关不会引起重播
                document.documentElement.classList.toggle('is-switch-throttled', suppressEnterAnimation);


                if (viewName === 'home') {
                    viewHome.style.display = 'block';
                    viewHome.classList.add('active-view');
                    /* 从历史 / 文章页回来时，首页的筛选、页码可能已经被快照
                       改过（restoreTagsFromSnapshot），这里按当前状态补一次；
                       内容没变时 renderPostsList 会自己跳过重画。 */
                    syncTagPillsActive('tagFilterHome');
                    renderPostsList('postsListHome');
                    // 首页重新显示，尺寸要等到下一帧才准
                    scheduleSearchTriggerFit();
                    // 首页藏起来时标签云量不出宽度，这里补一次
                    fitTagCloud();
                } else if (viewName === 'blog') {
                    viewBlog.style.display = 'block';
                    viewBlog.classList.add('active-view');
                    renderPostsList('postsListBlog');
                    renderTagPills('tagFilterBlog');
                    scheduleSearchTriggerFit();
                } else if (viewName === 'archive') {
                    viewArchive.style.display = 'block';
                    viewArchive.classList.add('active-view');
                    renderArchive();
                } else if (viewName === 'tweaks') {
                    viewTweaks.style.display = 'block';
                    viewTweaks.classList.add('active-view');
                    renderTweaksFeed();
                } else if (viewName === 'tags') {
                    viewTags.style.display = 'block';
                    viewTags.classList.add('active-view');
                    renderTagLanding();
                } else if (viewName === 'tag') {
                    if (viewTag) {
                        viewTag.style.display = 'block';
                        viewTag.classList.add('active-view');
                        renderTagView(currentTagName);
                    }
                } else if (viewName === 'movie') {
                    viewMovie.style.display = 'block';
                    viewMovie.classList.add('active-view');
                } else if (viewName === 'about') {
                    viewAbout.style.display = 'block';
                    viewAbout.classList.add('active-view');
                } else if (viewName === 'feedback') {
                    viewFeedback.style.display = 'block';
                    viewFeedback.classList.add('active-view');
                } else if (viewName === 'comments') {
                    viewComments.style.display = 'block';
                    viewComments.classList.add('active-view');
                    // 进来（或从历史里回到这里）就挂一次；同一篇文章会复用 iframe
                    mountCommentsView();
                } else if (viewName === 'thanks') {
                    viewThanks.style.display = 'block';
                    viewThanks.classList.add('active-view');
                    startThanksCountdown();
                } else if (viewName === 'article') {
                    viewArticle.style.display = 'block';
                    viewArticle.classList.add('active');
                }

                if (viewName !== 'article') {
                    restoreViewScrollSettled(viewName);
                }

                $$('.nav-links a').forEach(link => {
                    link.classList.remove('active');
                    link.removeAttribute('aria-current');
                });
                /* 反馈 / 感谢不属于导航里的任何一栏，映射成 null：
                   否则站在反馈页上会看到「首页」是选中态，比没有高亮更误导。
                   指示块那边找不到 .active 会自己收起，不用额外处理。 */
                const navMap = { home: 'home', blog: 'blog', archive: 'archive', tweaks: 'home', tags: null, tag: null, movie: 'movie', about: 'about', article: 'blog', feedback: null, thanks: null, comments: null };
                const activeNav = (viewName in navMap) ? navMap[viewName] : 'home';
                const navLink = activeNav
                    ? document.querySelector(`.nav-links a[data-nav="${activeNav}"]`)
                    : null;
                if (navLink) {
                    navLink.classList.add('active');
                    navLink.setAttribute('aria-current', 'page');
                }
                // 视图切换后指示块要跟着走；等下一帧元素显示出来再量，尺寸才准
                window.requestAnimationFrame(updateNavPill);

                /* 进度条只在文章视图出现：切走这一刻它可能还停在 43%，
                   不主动收一次会一直留到下次滚动。等下一帧再算，此时新视图已经显示出来了。 */
                syncReadingUi();

                // 地址栏跟着视图走，分享出去的链接才能定位到具体文章
                syncUrlWithView();

                /* 视图显示出来了，元素这时才有真实尺寸：把还没露过面的区块
                   登记进「滚动出现」。放到下一帧，等 display 变更的布局算完。
                   只扫刚显示出来的这个视图：别的视图还是 display:none，既量不到
                   尺寸也登记不了，全文档扫一遍等于在入场动画的第一帧白逼一次
                   样式 + 布局（目标从 133 个降到二十来个），切换会跟手一些。 */
                window.requestAnimationFrame(function () {
                    refreshScrollReveal(document.querySelector('.view.active-view, .article-detail.active'));
                });
            }

            // 回到首页（用户主动点「首页」入口时走这里，而不是直接 switchView）。
            // 关键：把当前这条「模块」历史记录改写回首页，这样从首页再进别的模块、
            // 按返回键时退回的是首页，而不是刚才浏览过的上一个模块。
            function goHome() {
                if (currentView === 'article') {
                    articleHistoryEntryActive = false;
                    returningFromArticleButton = false;
                }
                if (currentView !== 'home') {
                    try {
                        history.replaceState({ annieView: 'home' }, '', window.location.href);
                    } catch (e) {}
                }
                switchView('home');
            }

            // ==================== 问题反馈 / 提交成功（按需加载） ====================
            /* 反馈页与感谢页仍然是站内视图（?view=feedback / ?view=thanks），
               但标记和逻辑已经搬出主文档：
                 js/feedback-view.js    ← 视图标记 + 表单交互（window.AnnieFeedbackView）
                 css/feedback-view.css  ← 两段样式
               只有用户真的切到这两个视图时才注入。以前它们是跟着首屏一起下载的，
               而首页 / 文章页根本用不到那 500 行样式和三百多行表单逻辑。

               switchView 里有一层守卫：视图还没挂上时先加载，加载完再切；
               加载的那几帧里旧视图继续显示，不会先白一下。
               ⚠️ 地址一律用 siteBaseUrl() 拼：文章页的 URL 会被改写成 /posts/<id>/，
                  相对路径的 js/… 会被解析成 /posts/<id>/js/…，直接 404。 */
            let feedbackViewLoading = null;
            /* 排队等待加载的切换请求只认最后一次：加载期间用户可能又点了别的入口，
               那次切换会立刻执行，等脚本回来时不能把画面抢回反馈页。 */
            let feedbackSwitchToken = 0;

            function feedbackViewMounted() {
                return !!(window.AnnieFeedbackView && window.AnnieFeedbackView.isMounted());
            }

            function loadFeedbackStyle() {
                return new Promise(function (resolve) {
                    // 脚本加载失败后重试时，样式可能已经在页面里了，别重复插一份
                    if (document.querySelector('link[data-feedback-view-style]')) {
                        resolve();
                        return;
                    }
                    const link = document.createElement('link');
                    link.rel = 'stylesheet';
                    link.href = siteBaseUrl() + 'css/feedback-view.css';
                    link.setAttribute('data-feedback-view-style', '');
                    link.onload = function () { resolve(); };
                    /* 样式挂了也继续：宁可裸样式，也别让反馈页直接打不开。
                       和音乐模块的 loadStyle 同一个取舍。 */
                    link.onerror = function () { resolve(); };
                    document.head.appendChild(link);
                });
            }

            function loadFeedbackScript() {
                return new Promise(function (resolve, reject) {
                    // 同理：重试时脚本可能已经插过一次了，重复执行会再挂一份同样的视图
                    if (document.querySelector('script[data-feedback-view]')) {
                        resolve();
                        return;
                    }
                    const script = document.createElement('script');
                    script.src = siteBaseUrl() + 'js/feedback-view.js';
                    script.async = false;
                    script.setAttribute('data-feedback-view', '');
                    script.onload = function () { resolve(); };
                    script.onerror = function () { reject(new Error('反馈视图脚本加载失败')); };
                    document.body.appendChild(script);
                });
            }

            function ensureFeedbackView() {
                if (feedbackViewMounted()) return Promise.resolve();
                if (feedbackViewLoading) return feedbackViewLoading;
                feedbackViewLoading = Promise.all([loadFeedbackStyle(), loadFeedbackScript()])
                    .then(function () {
                        window.AnnieFeedbackView.mount({
                            context: feedbackContext,
                            goHome: goHome,
                            showToast: showToast,
                            siteBaseUrl: siteBaseUrl(),
                        });
                        // 视图是现插的，文件开头取到的那两个引用一直是 null，这里补上
                        viewFeedback = $('#view-feedback');
                        viewThanks = $('#view-thanks');
                    })
                    .catch(function (error) {
                        // 失败后允许下次重试；否则一次网络抖动就把入口永久钉死
                        feedbackViewLoading = null;
                        throw error;
                    });
                return feedbackViewLoading;
            }

            /* 把「这次反馈针对哪篇文章」写进表单的隐藏字段和顶部卡片。
               视图还没挂上时只存着，mount 时会把这份上下文带过去。
               没有文章（比如直接从地址栏打开反馈页）时整张卡片收起来。 */
            function applyFeedbackContext(ctx) {
                const id = ctx && ctx.id !== undefined && ctx.id !== null ? String(ctx.id) : '';
                const title = ctx && ctx.title ? String(ctx.title) : '';
                feedbackContext = { id: id, title: title };
                if (window.AnnieFeedbackView && window.AnnieFeedbackView.setContext) {
                    window.AnnieFeedbackView.setContext(id, title);
                }
            }

            function readFeedbackContextFromUrl() {
                try {
                    const params = new URL(window.location.href).searchParams;
                    return {
                        id: params.get(FEEDBACK_ARTICLE_PARAM) || '',
                        title: params.get(FEEDBACK_TITLE_PARAM) || '',
                    };
                } catch (e) {
                    return { id: '', title: '' };
                }
            }

            /* 反馈页自己的地址。留着它给「在新标签页打开」和右键复制用，
               站内点击则走 openFeedback（不重新加载页面）。
               只用查询串、不带文件名：新标签打开时落在当前 pathname 上，
               配合启动时的 normalizeHomeUrl，地址栏里就不会出现 index.html。 */
            function buildFeedbackUrl(id, title) {
                const params = new URLSearchParams();
                params.set(VIEW_PARAM, 'feedback');
                if (id !== undefined && id !== null && id !== '') {
                    params.set(FEEDBACK_ARTICLE_PARAM, String(id));
                }
                if (title) params.set(FEEDBACK_TITLE_PARAM, title);
                /* 带上站点根路径：从 /posts/<id>/ 点「反馈」时，裸 '?' 会拼成
                   /posts/<id>/?view=feedback，那不是首页的地址。 */
                return siteBasePath() + '?' + params.toString();
            }

            function openFeedback(post) {
                applyFeedbackContext({
                    id: post ? post.id : '',
                    title: post ? post.title : '',
                });
                viewScrollPositions.feedback = 0;
                /* 这里不用 navigateToView：它在「正在读文章」时会改写当前那条记录，
                   返回键就直接离开文章了。反馈是从文章里点进去的二级页，
                   要能原路退回那篇文章，所以一律新压一条记录。 */
                rememberEntryScroll();
                pushViewHistoryEntry('feedback', true);
                switchView('feedback');
                /* 视图还在加载时先别滚：这会先把用户正在读的那篇文章拽到顶部。
                   加载完成后那次 switchView 会按 viewScrollPositions.feedback = 0
                   自己归零，滚动位置不会丢。 */
                if (feedbackViewMounted()) {
                    window.scrollTo({ top: 0, behavior: 'instant' });
                }
            }

            /* 感谢页的倒计时也跟着视图搬进了 js/feedback-view.js。
               这里只做转发：switchView 每次切走都要停表，模块没加载时无事可做。 */
            function startThanksCountdown() {
                if (window.AnnieFeedbackView) window.AnnieFeedbackView.startThanksCountdown();
            }

            function stopThanksCountdown() {
                if (window.AnnieFeedbackView) window.AnnieFeedbackView.stopThanksCountdown();
            }


            // ==================== 文章评论视图 ====================
            /* 原来是独立页 project_subpage/blog/comments.html（已归档成 archive/comments.html
               的跳转桩），现在也是站内视图
               （?view=comments）。评论本身没变：同一套 giscus、同一个 term，
               和文章正文下面那块是同一份数据；唯一的差别是 reactionsEnabled，
               这里 1（独立入口保留表情回应），文章内是 0。

               没有复用 renderArticleComments()：那套带着预热、滚动预加载、
               同一 term 复用 iframe 等一堆针对「正文下方」位置做的优化；
               这边是点了菜单就进来，进来挂一次就够，单独写一条更清楚。 */
            const commentsViewWidget = $('#commentsViewWidget');
            const commentsViewStage = $('#commentsViewStage');
            const commentsViewTitle = $('#commentsViewTitle');
            const commentsViewLead = $('#commentsViewLead');
            const commentsViewBack = $('#commentsViewBack');
            const commentsViewFeedback = $('#commentsViewFeedback');
            /* 当前 iframe 对应的 term：同一篇文章来回切时直接复用，不重走一遍请求链 */
            let commentsViewTerm = null;
            let commentsViewObserver = null;
            let commentsViewReadyTimer = null;
            let commentsViewFailTimer = null;
            let commentsViewParkTimer = null;
            let articleGiscusParked = false;

            /* ★ 这一条是评论区能不能显示的关键：
               giscus 的 client.js 不支持「挂到指定容器」，它只挂到
               document.querySelector('.giscus') —— 页面里第一个带这个类的元素。
               文章页的 #articleComments 在 DOM 里排在 #view-comments 前面，
               所以直接往评论视图里插脚本，iframe 会被塞进隐藏的文章视图，
               页面上看着就是「评论一直加载不出来」（控制台还会跟着报
               Discussion not found 之类的请求失败）。
               做法：挂之前先把文章那个的类摘掉，让 .giscus 只命中评论视图这一个，
               iframe 建出来之后再把类还回去（还回去不影响已经建好的 iframe）。 */
            function parkArticleGiscus(parked) {
                if (!articleComments) return;
                if (parked === articleGiscusParked) return;
                articleGiscusParked = parked;
                articleComments.classList.toggle('giscus', !parked);
            }

            function restoreArticleGiscus() {
                if (commentsViewParkTimer) {
                    clearTimeout(commentsViewParkTimer);
                    commentsViewParkTimer = null;
                }
                parkArticleGiscus(false);
            }

            function applyCommentsContext(ctx) {
                const id = ctx && ctx.id !== undefined && ctx.id !== null ? String(ctx.id) : '';
                const title = ctx && ctx.title ? String(ctx.title) : '';
                commentsContext = { id: id, title: title };

                if (commentsViewTitle) commentsViewTitle.textContent = title || '评论';
                if (commentsViewLead) {
                    commentsViewLead.textContent = title
                        ? '这篇文章的留言都在下面。'
                        : '缺少文章信息，请从文章卡片的「查看评论」入口打开。';
                }
                // 没有文章信息时把评论区整个收起来，只留底栏
                if (commentsViewStage) commentsViewStage.hidden = !title;
                if (commentsViewFeedback) commentsViewFeedback.href = buildFeedbackUrl(id, title);
            }

            function readCommentsContextFromUrl() {
                try {
                    const params = new URL(window.location.href).searchParams;
                    return {
                        id: params.get(COMMENTS_ARTICLE_PARAM) || '',
                        title: params.get(COMMENTS_TITLE_PARAM) || '',
                    };
                } catch (e) {
                    return { id: '', title: '' };
                }
            }

            /* giscus 的 term 必须和文章页那边一字不差，否则就是另一个讨论串。
               文章页用的是 `文章 ${post.id}：${post.title}`，这里照抄。 */
            function commentsViewTermOf() {
                return '文章 ' + commentsContext.id + '：' + commentsContext.title;
            }

            function clearCommentsViewLoading() {
                if (commentsViewReadyTimer) {
                    clearInterval(commentsViewReadyTimer);
                    commentsViewReadyTimer = null;
                }
                if (commentsViewFailTimer) {
                    clearTimeout(commentsViewFailTimer);
                    commentsViewFailTimer = null;
                }
                if (commentsViewObserver) {
                    commentsViewObserver.disconnect();
                    commentsViewObserver = null;
                }
            }

            function fadeCommentsViewSkeleton() {
                const skeleton = commentsViewStage
                    ? commentsViewStage.querySelector('.comments-skeleton')
                    : null;
                if (!skeleton) return;
                skeleton.classList.add('is-hidden');
                setTimeout(function () {
                    if (skeleton.parentNode) skeleton.remove();
                }, 260);
            }

            function showCommentsViewRetry() {
                if (!commentsViewWidget) return;
                clearCommentsViewLoading();
                restoreArticleGiscus();
                commentsViewWidget.replaceChildren();
                const skeleton = commentsViewStage
                    ? commentsViewStage.querySelector('.comments-skeleton')
                    : null;
                if (skeleton) skeleton.remove();

                const box = document.createElement('div');
                box.className = 'comments-retry';
                const text = document.createElement('p');
                text.className = 'comments-retry-text';
                text.textContent = '评论加载失败，可能是网络问题。';
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'comments-retry-btn';
                btn.textContent = '重新加载';
                btn.addEventListener('click', function () {
                    mountCommentsView(true);
                });
                box.append(text, btn);
                commentsViewWidget.appendChild(box);
            }

            /* force = true 时不看缓存，重挂一遍（重试按钮用） */
            function mountCommentsView(force) {
                if (!commentsViewWidget || !commentsContext.id || !commentsContext.title) return;
                const term = commentsViewTermOf();

                /* 同 mountArticleComments：提前把主题 CSS 读成 data: URL */
                loadGiscusThemeDataUrl(currentThemeKey());

                // 同一篇文章的 iframe 还挂着：直接复用
                if (!force && commentsViewTerm === term
                    && commentsViewWidget.querySelector('iframe.giscus-frame')) {
                    return;
                }

                clearCommentsViewLoading();
                commentsViewTerm = null;
                commentsViewWidget.replaceChildren();
                const staleSkeleton = commentsViewStage
                    ? commentsViewStage.querySelector('.comments-skeleton')
                    : null;
                if (staleSkeleton) staleSkeleton.remove();
                if (commentsViewStage) commentsViewStage.appendChild(buildCommentsSkeleton());

                const script = document.createElement('script');
                script.src = 'https://giscus.app/client.js';
                script.async = true;
                script.crossOrigin = 'anonymous';
                script.dataset.repo = 'Annie106/Annie106.github.io';
                script.dataset.repoId = 'R_kgDOSTMWsg';
                script.dataset.category = 'General';
                script.dataset.categoryId = 'DIC_kwDOSTMWss4DKarQ';
                script.dataset.mapping = 'specific';
                script.dataset.term = term;
                script.dataset.strict = '0';
                // 独立入口保留表情回应；文章页那块是 0
                script.dataset.reactionsEnabled = '1';
                script.dataset.emitMetadata = '0';
                /* 独立入口先挂内置主题，和文章页那块同一套逻辑（见 syncGiscusTheme） */
                script.dataset.inputPosition = 'bottom';
                script.dataset.theme = currentThemeKey();
                script.dataset.lang = 'zh-CN';
                // 先让 .giscus 只命中评论视图这一个，再插脚本（见 parkArticleGiscus 的注释）
                parkArticleGiscus(true);
                commentsViewWidget.appendChild(script);
                commentsViewTerm = term;

                /* 脚本加载失败也要把类还回去，否则文章页的评论区以后都挂不上 giscus */
                if (commentsViewParkTimer) clearTimeout(commentsViewParkTimer);
                commentsViewParkTimer = setTimeout(function () {
                    commentsViewParkTimer = null;
                    parkArticleGiscus(false);
                }, 2500);

                /* 和文章页同一套就绪判定：iframe 出来之后高度连续 3 次
                   （约 450ms）超过 200px 才算真渲染完。giscus 自己的
                   「正在加载评论」也有 150px，用「高度稳定」当完成信号会误判 */
                commentsViewObserver = new MutationObserver(function () {
                    const frame = commentsViewWidget.querySelector('iframe.giscus-frame');
                    if (!frame) return;
                    commentsViewObserver.disconnect();
                    commentsViewObserver = null;
                    // iframe 已经落到评论视图里了，可以把文章那边还原
                    restoreArticleGiscus();

                    let lastHeight = -1;
                    let stableTicks = 0;
                    let ticks = 0;
                    commentsViewReadyTimer = setInterval(function () {
                        ticks += 1;
                        const height = frame.getBoundingClientRect().height;
                        if (height > 200 && Math.abs(height - lastHeight) < 2) {
                            stableTicks += 1;
                        } else {
                            stableTicks = 0;
                        }
                        lastHeight = height;
                        if (stableTicks >= 2 || ticks > 70) {
                            clearInterval(commentsViewReadyTimer);
                            commentsViewReadyTimer = null;
                            /* 和文章页一样：就绪后补一次主题（换成站点自己的变体） */
                            syncGiscusTheme();
                            fadeCommentsViewSkeleton();
                        }
                    }, 150);
                });
                commentsViewObserver.observe(commentsViewWidget, { childList: true });

                // 兜底：12 秒还没撑起来就是失败了，给个重试入口
                commentsViewFailTimer = setTimeout(function () {
                    commentsViewFailTimer = null;
                    const frame = commentsViewWidget.querySelector('iframe.giscus-frame');
                    const height = frame ? frame.getBoundingClientRect().height : 0;
                    if (height < 80) showCommentsViewRetry();
                }, 12000);
            }

            function openComments(post) {
                applyCommentsContext({
                    id: post ? post.id : '',
                    title: post ? post.title : '',
                });
                viewScrollPositions.comments = 0;
                /* 和反馈页同理：不用 navigateToView（它在文章视图下会改写当前记录，
                   返回键就直接离开文章了），这里一律新压一条记录 */
                rememberEntryScroll();
                commentsEntryActive = pushViewHistoryEntry('comments', true);
                switchView('comments');
                window.scrollTo({ top: 0, behavior: 'instant' });
            }

            /* 底栏的「返回」：从站内点进来就按浏览器后退走（回到列表或文章原位），
               直接输网址打开的没有上一级可退，退回首页 */
            function returnFromComments() {
                if (commentsEntryActive) {
                    commentsEntryActive = false;
                    history.back();
                    return;
                }
                goHome();
            }

            if (commentsViewBack) {
                commentsViewBack.addEventListener('click', returnFromComments);
            }

            // ==================== 事件绑定 ====================
            $$('.nav-links a').forEach(link => {
                /* Nav items without href are not native links: Enter/Space must fire click */
                link.addEventListener('keydown', function(e) {
                    if (this.hasAttribute('href')) return;
                    if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
                    e.preventDefault();
                    this.click();
                });
                link.addEventListener('click', function(e) {
                    const nav = this.getAttribute('data-nav');
                    if (!nav) return;
                    e.preventDefault();
                    if (nav === 'home') goHome();
                    if (nav === 'blog') navigateToView('blog');
                    if (nav === 'archive') navigateToView('archive');
                    if (nav === 'movie') navigateToView('movie');
                    if (nav === 'about') navigateToView('about');
                });
            });

            homeLink.addEventListener('click', function(e) {
                e.preventDefault();
                goHome();
            });

            // 文章列表页标题旁的「首页」按钮：回到首页并滚到顶部。
            // 用事件委托，以后别的视图想加同样的入口不用重复绑事件。
            document.addEventListener('click', function(e) {
                const btn = e.target.closest('[data-goto-home]');
                if (!btn) return;
                e.preventDefault();
                // 这个入口的语义就是「回首页顶部」：先把记下的位置清零，
                // 否则 switchView 会先把你送回原来的位置、再滑到顶部，一上一下
                viewScrollPositions.home = 0;
                goHome();
                window.scrollTo({ top: 0, behavior: 'instant' });
            });

            // 窗口尺寸/横竖屏变化后，四项的宽度会变，指示块要重新量
            let navResizeTick = null;
            window.addEventListener('resize', function() {
                if (navResizeTick) window.cancelAnimationFrame(navResizeTick);
                navResizeTick = window.requestAnimationFrame(function() {
                    navResizeTick = null;
                    updateNavPill();
                    // 视口高度变了，正文的「可滚动比例」跟着变
                    syncReadingUi();
                    // 宽度变了，标签云这一行能露几个也跟着变
                    fitTagCloud();
                    // 版面重排后目录跳转的目标位置也变了，动画别按旧坐标继续跑
                    cancelTocScroll();
                });
            });

            // 字体加载完成后文字宽度会变，再量一次
            if (document.fonts && document.fonts.ready) {
                document.fonts.ready.then(function () {
                    updateNavPill();
                    // 字体一换字宽也换，标签云能露几个跟着重算
                    fitTagCloud();
                }).catch(function () {});
            }
            updateNavPill();

            // 滚动状态：进出页面时都同步一次，避免刷新后停在中间位置却没打上标
            window.addEventListener('scroll', function () {
                syncHeaderScroll();
                // 进度条和目录高亮跟着同一帧走，不另开监听
                syncReadingUi();
                // 被一次跳转「跨过」的那一屏元素在这里补显形，见 sweepPendingReveal
                sweepPendingReveal();
                // 松手后再补一次，保证静止时视口内没有还藏在半透明的元素
                scheduleRevealSweep();
            }, { passive: true });
            syncHeaderScroll();

            backBtn.addEventListener('click', function(e) {
                e.preventDefault();
                returnToArticlePosition();
            });
            backBtn2.addEventListener('click', function(e) {
                e.preventDefault();
                returnToArticlePosition();
            });

            // 文章页顶部的分享按钮
            if (articleShare) {
                articleShare.addEventListener('click', function() {
                    const post = blogPosts.find(item => item.id === currentArticleId);
                    if (post) shareArticle(post);
                });
            }

            /* 底部「问题反馈」：站内切到反馈视图，不跳页面。
               按住 Ctrl / Cmd / Shift 或中键点击时交回浏览器（href 是同一页的带参地址），
               想在新标签页开的人照样能开。 */
            if (articleFeedback) {
                articleFeedback.addEventListener('click', function(e) {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                    e.preventDefault();
                    const post = blogPosts.find(item => item.id === currentArticleId);
                    openFeedback(post || null);
                });
            }

            // ==================== 微信分享引导浮层 ====================
            if (wechatShareGuide) {
                if (wechatShareGuideClose) {
                    wechatShareGuideClose.addEventListener('click', closeWechatShareGuide);
                }
                // 点遮罩空白处关闭；点浮层内容本身不关闭
                wechatShareGuide.addEventListener('click', function(e) {
                    if (e.target === wechatShareGuide) closeWechatShareGuide();
                });
                // 浮层里的「再次复制链接」：复制这次分享的链接（文章或其它模块传进来的影片链接）
                if (wechatShareGuideCopy) {
                    wechatShareGuideCopy.addEventListener('click', function() {
                        const post = blogPosts.find(item => item.id === currentArticleId);
                        const url = wechatSharedUrl || (post ? buildArticleUrl(post.id) : '');
                        if (!url) return;
                        Promise.resolve(copyLink(url)).then(function(ok) {
                            showToast(ok ? '链接已复制，粘贴给好友即可' : '链接复制失败，可长按地址栏手动复制', !ok);
                        });
                    });
                }
            }

            // Esc 关闭引导浮层（桌面版微信 / 外接键盘时用得上）
            document.addEventListener('keydown', function(e) {
                if (e.key === 'Escape' && wechatShareGuide && !wechatShareGuide.hidden) {
                    closeWechatShareGuide();
                }
            });

            /* ---------- 返回列表：文章的短促退场 ----------
               打开文章有 350ms 的淡入上移（fadeSlideIn），返回原来却是瞬间切回，
               一进一出不对称。这里在真正切回列表前先让文章上移 8px、淡出 140ms。
               只包「返回 / 浏览器后退」两个入口，不碰历史与状态机的逻辑。
               · 减少动效 / 不在文章视图 / 元素不可见 → 直接放行；
               · 连点返回或中途改走别的导航 → 令牌作废，动画取消，不会切两次；
               · fill: both 的动画结束后必须 cancel 掉，否则残留的 opacity 0
                 会在下次打开同一篇文章时盖住正文（切换前已经 cancel 再 proceed）。
               · 收起的那 140ms 里 currentView 仍是 article，若用户点了顶部导航，
                 switchView 开头的 cancelArticleLeave() 会收掉动画和令牌。 */
            let articleLeaveToken = 0;
            let articleLeaveAnim = null;

            function cancelArticleLeave() {
                articleLeaveToken += 1;
                if (articleLeaveAnim) {
                    try { articleLeaveAnim.cancel(); } catch (error) {}
                    articleLeaveAnim = null;
                }
            }

            function leaveArticleWithFade(proceed) {
                if (currentView !== 'article' || prefersReducedMotion()
                    || !viewArticle || viewArticle.style.display === 'none'
                    || typeof viewArticle.animate !== 'function') {
                    proceed();
                    return;
                }
                if (articleLeaveAnim) {
                    try { articleLeaveAnim.cancel(); } catch (error) {}
                    articleLeaveAnim = null;
                }
                const token = ++articleLeaveToken;
                let finished = false;
                const done = function () {
                    if (finished || token !== articleLeaveToken) return;
                    finished = true;
                    const anim = articleLeaveAnim;
                    articleLeaveAnim = null;
                    if (anim) {
                        try { anim.cancel(); } catch (error) {}
                    }
                    proceed();
                };
                // 元素自带的 CSS 动画优先于 WAAPI，先撤掉
                viewArticle.getAnimations().forEach(function (item) {
                    if (item.animationName) item.cancel();
                });
                try {
                    articleLeaveAnim = viewArticle.animate(
                        [
                            { opacity: 1, transform: 'translateY(0)' },
                            { opacity: 0, transform: 'translateY(-8px)' }
                        ],
                        { duration: 140, easing: 'ease-in', fill: 'both' }
                    );
                    articleLeaveAnim.addEventListener('finish', done, { once: true });
                } catch (error) {
                    done();
                    return;
                }
                // 兜底：切后台 / 浏览器省掉动画时 finish 不一定来
                window.setTimeout(done, 200);
            }

            function returnToArticlePosition() {
                if (history.state && history.state.annieArticleId === currentArticleId) {
                    returningFromArticleButton = true;
                    history.back();
                    return;
                }
                leaveArticleWithFade(function () {
                    articleHistoryEntryActive = false;
                    switchView(articleReturnView);
                    window.requestAnimationFrame(() => {
                        window.scrollTo({ top: articleReturnScroll, behavior: 'instant' });
                    });
                });
            }

            window.addEventListener('popstate', function(event) {
                const state = event.state;

                // 这次 popstate 是我们自己调用 history.back() 引起的
                // （收起搜索时退掉那条记录），页面状态不用动。
                if (searchPendingHistoryBack > 0) {
                    searchPendingHistoryBack -= 1;
                    const afterBack = searchHistoryBackCallback;
                    searchHistoryBackCallback = null;
                    if (afterBack) afterBack();
                    // 取消搜索的同时点了「全部文章」这类入口：现在落点定了，
                    // 才把视图记录补上，返回键照样能回到首页
                    if (pendingViewHistoryPush) {
                        const targetView = pendingViewHistoryPush;
                        pendingViewHistoryPush = null;
                        if (!(event.state && event.state.annieView === targetView)) {
                            pushViewHistoryEntry(targetView, true);
                            syncUrlWithView();
                        }
                    }
                    return;
                }

                // 用户按了返回键 / 侧滑返回。
                // 搜索面板开着时，返回键分两级处理：
                //   1) 输入框里有内容 → 只清空关键词，回到空白搜索页
                //      （最近搜索 / 按标签 / 最近更新 那套推荐），面板不关；
                //   2) 输入框已经空了 → 收起面板，回到原页面。
                // 这样和 Esc 的行为一致，也符合「返回上一层」的直觉：
                // 有关键词时上一层是空搜索页，没关键词时上一层才是页面。
                if (searchOpen) {
                    const typed = normalizeQuery(searchInput ? searchInput.value : '');
                    if (typed) {
                        // 清空输入和结果，但保留面板与历史记录：
                        // 用户再按一次返回才会真的关掉面板
                        if (searchInput) searchInput.value = '';
                        clearSearchTimers();
                        showSearchIdle();
                        if (searchInput) searchInput.focus({ preventScroll: true });
                        return;
                    }
                    closeSearch({ fromHistory: true });
                    return;
                }

                // 历史记录已经退到「搜索之前」，但面板还留着标记
                //（比如用户连按两次返回），把标记清掉，避免之后误触发 back()
                if (searchHistoryEntryActive) {
                    searchHistoryEntryActive = false;
                }

                // 用「前进」回到那条搜索记录：面板早就关了，
                // 这里什么都不做，别拿它去还原某个旧视图
                if (state && state.annieSearch === true) return;

                const viewSnapshot = state && state.annieViewSnapshot;
                if (viewSnapshot && VALID_VIEWS.includes(viewSnapshot.view)) {
                    // 快照里的滚动位置可能已经过期，记录里带了更新的就以它为准
                    if (state && typeof state.annieScrollTop === 'number') {
                        viewSnapshot.scroll = state.annieScrollTop;
                    }
                    restoreTagsFromSnapshot(viewSnapshot);
                    returningFromArticleButton = false;
                    articleHistoryEntryActive = false;
                    // 从「搜索结果打开的文章」返回时会走到这里
                    //（openArticle 把搜索那条记录 replaceState 成了快照）。
                    // 直接还原打开搜索前的那一页即可，不重新弹搜索面板。
                    restoreViewState(viewSnapshot);
                    return;
                }

                const post = state && blogPosts.find(item => item.id === state.annieArticleId);
                if (post && (!post.externalPage || post.embeddedPage || !isArticlePublic(post))) {
                    articleHistoryEntryActive = true;
                    /* 白名单决定「前进 / 后退回到这篇文章」时该退回哪个视图。
                       必须含 archive：从归档点进文章后，先返回、再前进回文章，
                       这里不认 archive 就会被兜底成 home，再按返回就跑到首页去了。 */
                    articleReturnView = typeof state.annieReturnView === 'string'
                        && ['home', 'blog', 'archive', 'movie', 'about', 'tag', 'tags'].includes(state.annieReturnView)
                        ? state.annieReturnView
                        : 'home';
                    articleReturnScroll = typeof state.annieReturnScroll === 'number'
                        ? state.annieReturnScroll
                        : 0;
                    renderArticle(post);
                    switchView('article');
                    window.scrollTo({ top: 0, behavior: 'instant' });
                    return;
                }

                if (!articleHistoryEntryActive && currentView !== 'article') {
                    // 在「文章 / 电影 / 关于」页按了返回键：回到记录里的上一级视图
                    //（正常情况下就是首页），别让用户被直接带出站点。
                    // state 为空说明退到了站点的第一条记录，那里是首页。
                    const stateView = state && typeof state.annieView === 'string'
                        && VALID_VIEWS.includes(state.annieView)
                        ? state.annieView
                        : 'home';
                    // 记录里存着这个视图离开时的滚动位置，优先用它
                    if (state && typeof state.annieScrollTop === 'number') {
                        viewScrollPositions[stateView] = state.annieScrollTop;
                    }
                    const previousTag = currentTagName;
                    if (stateView === 'tag' && state && typeof state.annieTag === 'string' && state.annieTag) {
                        currentTagName = state.annieTag;
                    }
                    if (stateView !== currentView || (stateView === 'tag' && currentTagName !== previousTag)) {
                        switchView(stateView);
                    }
                    return;
                }
                const returnView = articleReturnView;
                const returnScroll = articleReturnScroll;
                returningFromArticleButton = false;
                articleHistoryEntryActive = false;

                leaveArticleWithFade(function () {
                    switchView(returnView);
                    const applyReturnScroll = () => window.scrollTo({ top: returnScroll, behavior: 'instant' });
                    window.requestAnimationFrame(() => {
                        applyReturnScroll();
                        window.requestAnimationFrame(applyReturnScroll);
                    });
                });
            });

            /* 标签页链接（/tags/<标签>/）走站内导航：标签总览的卡片、卡片里的
               标签胶囊 / 热门标签都落到这里。href 仍是真地址（新标签 / 禁用 JS /
               爬虫直接打开走静态标签页），有 JS 时在 #view-tag 里无刷新打开，
               这样返回不会整页重载首页、也不会重播卡片入场动画。 */
            document.addEventListener('click', function(e) {
                const link = e.target instanceof Element ? e.target.closest('a[href]') : null;
                if (!link) return;
                if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                const targetAttr = (link.getAttribute('target') || '').trim().toLowerCase();
                if (targetAttr && targetAttr !== '_self') return;
                if (link.hasAttribute('download') || link.hasAttribute('data-confirm-leave')) return;
                let url;
                try { url = new URL(link.href, window.location.href); } catch (error) { return; }
                if (url.origin !== window.location.origin) return;
                const prefix = siteBasePath() + 'tags/';
                if (url.pathname.indexOf(prefix) !== 0) return;
                const matched = /^([^/]+)\/(?:index\.html)?$/.exec(url.pathname.slice(prefix.length));
                if (!matched) return;
                let tag = '';
                try { tag = decodeURIComponent(matched[1]); } catch (error) { return; }
                if (!tag) return;
                e.preventDefault();
                navigateToTag(tag);
            });

            /* 站内视图链接兜底：任何指向本站 index.html?view=xxx（或 ?view=xxx）
               的普通左键点击都不该整页跳转。整页重载会重建首页，返回时两侧
               卡片、侧栏滚动位置、入场动画全部重来（页脚「在关于页查看全部」
               就漏过拦截，踩过这个坑）。nav / 页脚 / 各卡片入口有自己的处理，
               它们的 preventDefault 会让这里直接跳过；这里只兜住之后新增的
               普通 <a href>。href 保留原样，新标签 / 禁用 JS / 爬虫照旧走真地址。 */
            document.addEventListener('click', function(e) {
                const link = e.target instanceof Element ? e.target.closest('a[href]') : null;
                if (!link) return;
                if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                const targetAttr = (link.getAttribute('target') || '').trim().toLowerCase();
                if (targetAttr && targetAttr !== '_self') return;
                if (link.hasAttribute('download') || link.hasAttribute('data-confirm-leave')) return;
                let url;
                try { url = new URL(link.href, window.location.href); } catch (error) { return; }
                if (url.origin !== window.location.origin || url.hash) return;
                let basePath = siteBasePath();
                if (basePath.charAt(basePath.length - 1) !== '/') basePath += '/';
                if (url.pathname !== basePath && url.pathname !== basePath + 'index.html') return;
                const view = url.searchParams.get('view');
                if (!view || !VALID_VIEWS.includes(view)) return;
                e.preventDefault();
                document.dispatchEvent(new CustomEvent('annie:open-view', { detail: { view: view } }));
            });

            /* 站内标签详情里的文章条目：和归档 / 相关文章一样走 openArticle。 */
            document.addEventListener('click', function(e) {
                const link = e.target instanceof Element ? e.target.closest('[data-tag-article]') : null;
                if (!link) return;
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                openArticle(Number(link.getAttribute('data-tag-article')));
            });

            /* 归档里的文章链接走站内导航，不要整页重载。
               href 保留着（禁用 JS 时还能用，也是给爬虫看的真实地址），
               有 JS 就拦下来交给 openArticle —— 关键就在这一步：
               整页重载会绕开我们的历史记录，返回时只能回到 ?view=archive
               重新加载一遍，归档页的滚动位置也就丢了。
               加了 data-archive-article 的链接，点它等于「在这个视图里打开文章」，
               openArticle 会把当前这条记录改写成归档快照（含 scrollY），
               返回时由 popstate 还回去，页面内返回和浏览器返回走的是同一条路。 */
            document.addEventListener('click', function(e) {
                const link = e.target.closest('[data-archive-article]');
                if (!link) return;
                // Ctrl / Cmd / Shift / Alt / 中键：交给浏览器开新标签
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                openArticle(Number(link.getAttribute('data-archive-article')));
            });

            /* 文章底部的「上一篇 / 下一篇」同理：href 是真地址（爬虫和
               「在新标签打开」都靠它），有 JS 就站内切换，别整页重载 ——
               整页重载会绕开视图历史，返回键就回不到刚才那一屏。 */
            document.addEventListener('click', function(e) {
                const link = e.target.closest('[data-adjacent-article]');
                if (!link) return;
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                openArticle(Number(link.getAttribute('data-adjacent-article')), {
                    // 动画方向跟着点的那一侧走，别一律从右边进
                    direction: link.classList.contains('is-prev') ? 'prev' : 'next',
                });
            });

            /* 文末「相关文章」同理：href 是真地址，有 JS 就站内切换。
               方向不做左右动画 —— 相关文章不是线性翻页，硬套「下一篇」的动效会误导。 */
            document.addEventListener('click', function (e) {
                const link = e.target.closest('[data-related-article]');
                if (!link) return;
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                openArticle(Number(link.getAttribute('data-related-article')));
            });

            document.addEventListener('click', function(e) {
                if (e.target.matches('[data-nav="blog"]') && e.target.closest('.tag-pill')) {
                    e.preventDefault();
                    viewScrollPositions.blog = 0;
                    navigateToView('blog');
                    window.scrollTo({ top: 0, behavior: 'instant' });
                }
            });

            /* ---------------- 触屏长按卡片 → 展开这张卡片的二级菜单 ----------------
               手机上三点按钮很小，长按整张卡片更顺手（和长按图标弹菜单的习惯一致）。
               只在触摸输入上生效：桌面右键走 js/context-menu.js。
               判定：按住 500ms 且手指没挪动（超过 12px 视为在滚动，立刻作废），
               不接管 .options / .post-menu（按钮和菜单自己的地盘），也不拦
               touchmove —— 从卡片上起手滚动必须照常能滚。
               触发后要压住两件浏览器补的动作：
                 · 随后补发的 click —— 不拦会顺手打开文章（iOS 长按可能不发 click，
                   所以标记同时在下一次 pointerdown 清掉，不能一直挂着误吞菜单点击）；
                 · contextmenu —— Android 长按会弹系统菜单，这里用 window 捕获阶段
                   赶在 context-menu.js 前面接走（那边在 document 捕获阶段）。
               长按期间浏览器还可能开始选字 / 链接预览，靠 css 的
               html.is-touch-input .post-card 关掉 callout 和 user-select。 */
            const CARD_LONG_PRESS_MS = 500;
            const CARD_LONG_PRESS_SLOP = 12;
            let cardPressTimer = null;
            let cardPressCard = null;
            let cardPressX = 0;
            let cardPressY = 0;
            let cardPressPointerId = null;
            let suppressCardClickCard = null;
            let suppressCardClickTimer = null;

            function cancelCardLongPress() {
                if (cardPressTimer) {
                    window.clearTimeout(cardPressTimer);
                    cardPressTimer = null;
                }
                cardPressCard = null;
                cardPressPointerId = null;
            }

            function clearSuppressCardClick() {
                if (suppressCardClickTimer) {
                    window.clearTimeout(suppressCardClickTimer);
                    suppressCardClickTimer = null;
                }
                suppressCardClickCard = null;
            }

            function armSuppressCardClick(card) {
                clearSuppressCardClick();
                suppressCardClickCard = card;
                suppressCardClickTimer = window.setTimeout(function () {
                    suppressCardClickCard = null;
                    suppressCardClickTimer = null;
                }, 800);
            }

            function triggerCardLongPress(card) {
                if (!card || !card.isConnected) return;
                if (!card.querySelector('.post-menu')) return;
                cancelCardLongPress();
                card.classList.remove('is-pressed');
                openPostMenu(card);
                armSuppressCardClick(card);
            }

            document.addEventListener('pointerdown', function(e) {
                /* 新的按下动作一律先作废上一次长按留下的「吞一次 click」标记 */
                clearSuppressCardClick();
                if (e.pointerType !== 'touch' || e.isPrimary === false) return;
                cancelCardLongPress();
                const target = e.target instanceof Element ? e.target : null;
                const card = target && target.closest('.post-card');
                if (!card || !card.querySelector('.post-menu')) return;
                if (target.closest('.options, .post-menu')) return;
                cardPressCard = card;
                cardPressPointerId = e.pointerId;
                cardPressX = e.clientX;
                cardPressY = e.clientY;
                cardPressTimer = window.setTimeout(function () {
                    cardPressTimer = null;
                    const pressed = cardPressCard;
                    cardPressCard = null;
                    cardPressPointerId = null;
                    triggerCardLongPress(pressed);
                }, CARD_LONG_PRESS_MS);
            }, { capture: true, passive: true });

            document.addEventListener('pointermove', function(e) {
                if (!cardPressTimer || e.pointerId !== cardPressPointerId) return;
                const dx = e.clientX - cardPressX;
                const dy = e.clientY - cardPressY;
                if (dx * dx + dy * dy > CARD_LONG_PRESS_SLOP * CARD_LONG_PRESS_SLOP) cancelCardLongPress();
            }, { capture: true, passive: true });

            ['pointerup', 'pointercancel'].forEach(function(type) {
                document.addEventListener(type, function(e) {
                    if (e.pointerId !== cardPressPointerId) return;
                    cancelCardLongPress();
                }, { capture: true, passive: true });
            });

            window.addEventListener('scroll', function() {
                if (cardPressTimer) cancelCardLongPress();
            }, { passive: true });

            document.addEventListener('click', function(e) {
                const card = suppressCardClickCard;
                if (!card) return;
                clearSuppressCardClick();
                const target = e.target instanceof Element ? e.target : null;
                if (target && target.closest('.post-card') === card) {
                    e.preventDefault();
                    e.stopPropagation();
                }
            }, true);

            /* 触屏长按卡片触发的 contextmenu：压在 window 捕获阶段，抢在
               context-menu.js（document 捕获）前面，避免平板这类「报告有精确指针」
               的触屏设备同时弹出站内右键菜单。鼠标右键不经过这里
               （touch-hover.js 在鼠标按下时已摘掉 is-touch-input）。 */
            window.addEventListener('contextmenu', function(e) {
                if (!document.documentElement.classList.contains('is-touch-input')) return;
                const target = e.target instanceof Element ? e.target : null;
                const card = target && target.closest('.post-card');
                if (!card) return;
                e.preventDefault();
                e.stopPropagation();
                if (target.closest('.post-menu')) return;
                if (card.querySelector('.post-menu') && !card.classList.contains('menu-open')) {
                    triggerCardLongPress(card);
                }
            }, true);

            /* 点、滚都收菜单 —— 和播放列表的 dismissOpenPanels 一个思路：
               点用 pointerdown（捕获阶段），手指 / 鼠标一按下就收，不等抬手；
               滚轮只观察（passive），不插手滚动本身。 */
            document.addEventListener('pointerdown', function(e) {
                if (!activePostMenuCard) return;
                /* 点自己的三点按钮：交给它的 click 去 toggle，这里先收了会来回闪 */
                if (e.target.closest('.options')) return;
                /* 点菜单内部：正常操作菜单项，别半路收走 */
                if (e.target.closest('.post-menu')) return;
                /* 点卡片本体（接下来要打开文章）意图明确，走快的 tap 那档；
                   点空白处视线已经移开，慢半拍 */
                closeAllPostMenus(e.target.closest('.post-card') ? 'tap' : 'blur');
            }, true);

            /* 滚走了就收起，这一档最快、纯淡出不带位移 —— 页面正在动的时候，
               任何拖泥带水的动画都会显得卡。 */
            document.addEventListener('wheel', function(e) {
                if (!e.deltaY || !activePostMenuCard) return;
                closeAllPostMenus('scroll');
            }, { passive: true });

            /* 键盘翻页、拖滚动条这类不经过 wheel 的滚动也走同一档 */
            window.addEventListener('scroll', function() {
                if (!activePostMenuCard) return;
                closeAllPostMenus('scroll');
            }, { passive: true });

            document.addEventListener('keydown', function(e) {
                if (e.key !== 'Escape') return;
                const openCard = document.querySelector('.post-card.menu-open');
                if (!openCard) return;
                closePostMenu(openCard, 'tap');
                const button = openCard.querySelector('.options');
                if (button) button.focus();
            });

            // ==================== 初始化 ====================
            function init() {
                // 先把地址栏里的 /index.html 收敛掉，后面的路由和分享链接都基于干净的路径
                normalizeHomeUrl();
                /* 字号在读第一篇文章之前就挂上去：等 renderArticle 之后再套，
                   已经按标准字号画好的正文会跳一下。 */
                applyArticleScale(readArticleScale(), false);
                const savedState = readViewState();
                restoreTagsFromSnapshot(savedState);
                renderTagPills('tagFilterHome');
                renderTagPills('tagFilterBlog');
                renderPostsList('postsListHome');
                renderPostsList('postsListBlog');
                syncAllPostsCount();
                renderTweaks();
                renderTweaksFeed();
                renderTimeline();
                renderArchive();
                // 搜索面板的初始内容：最近搜索 + 标签入口
                renderSearchSuggestions();
                renderSearchHistory();

                /* 优先处理地址栏里的文章地址，两种形式都认：
                   ① /posts/15/ —— 现在的正式地址（这一份脚本同时跑在文章静态页里）
                   ② ?article=15 —— 旧链接的别名，打开后地址栏会自动收敛成 ①
                   别人分享过来的链接要能直接打开那篇文章。 */
                const pathArticleId = readArticleIdFromPath();
                const urlArticleId = pathArticleId !== null ? pathArticleId : readArticleIdFromUrl();
                const urlPost = urlArticleId === null
                    ? null
                    : blogPosts.find(p => p.id === urlArticleId);
                if (urlPost && (!urlPost.externalPage || urlPost.embeddedPage || !isArticlePublic(urlPost))) {
                    articleReturnView = 'home';
                    articleReturnScroll = 0;
                    // 直接进入的文章没有可回退的站内记录，标记为未激活，
                    // 这样点「返回」会走 switchView 而不是 history.back()
                    articleHistoryEntryActive = false;
                    renderArticle(urlPost);
                    switchView('article');
                    playReturnEnterAnimation();
                    /* 链接里带了 #小节 的（别人分享的「第 3 节」）：
                       原生锚点跳转在脚本渲染正文之前就错过了，这里补一次。 */
                    scrollToHashTarget();
                    return;
                }
                // 旧链接里的 id 不存在（文章被删了、链接被改过）时，
                // 清掉参数并回到首页，避免地址栏留着一个无效值
                if (urlArticleId !== null && !urlPost) {
                    const clean = new URL(window.location.href);
                    // 路径形式要连 /posts/<id>/ 一起收回到根，只删查询串不够
                    clean.pathname = siteBasePath();
                    clean.searchParams.delete(ARTICLE_PARAM);
                    clean.hash = '';
                    history.replaceState(history.state, '', clean.pathname + clean.search);
                }

                /* 电影页的正式地址是 /movie/ 与 /movie/<序号>/（静态页由 tools/build-posts.js 生成）。
                   直接打开 / 刷新 / 从分享链接进入都落到电影视图；旧 ?view=movie 不再兼容。 */
                if (isMoviePagePath()) {
                    switchView('movie');
                    playReturnEnterAnimation();
                    return;
                }

                /* 音乐：完整曲库页已删，歌曲页 /music/<slug>/ 只是首页 + 播放浮层。
                   首页照常激活，music/ui.js 在 load 后按路径自动拉开播放浮层；
                   这里只要保留路径和标题，别被 syncUrlWithView 收回站点根。 */
                if (isMusicPagePath()) {
                    switchView('home');
                    playReturnEnterAnimation();
                    return;
                }

                // 关于 / 归档 / 折腾 / 反馈 / 提交成功 / 评论 也可以通过 ?view=xxx 直接打开，
                // 不受本地界面记忆影响。
                const urlView = new URL(window.location.href).searchParams.get(VIEW_PARAM);
                /* 旧链接 ?view=music：统一回首页并直接拉起播放浮层（它是站内唯一的音乐界面）。 */
                if (urlView === 'music') {
                    switchView('home');
                    playReturnEnterAnimation();
                    window.requestAnimationFrame(function () {
                        if (window.AnnieMusicUI && typeof window.AnnieMusicUI.openPlayer === 'function') {
                            window.AnnieMusicUI.openPlayer();
                        }
                    });
                    return;
                }
                /* 反馈 / 感谢视图不在首屏 HTML 里，得先把资源拉下来再切：                /* 反馈 / 感谢视图不在首屏 HTML 里，得先把资源拉下来再切：
                   直接 switchView 也能用（它自己会排一次队），但入场动画会
                   演在还显示着的上一页上，所以这里显式等加载完成。 */
                if (urlView === 'feedback' || urlView === 'thanks') {
                    if (urlView === 'feedback') applyFeedbackContext(readFeedbackContextFromUrl());
                    /* 和 switchView 里那层守卫用同一个令牌：加载期间用户点了首页 / 文章，
                       那边会立刻切走并让令牌 +1，这里就不能再把画面抢回来。 */
                    const token = ++feedbackSwitchToken;
                    const loadToken = beginViewLoad(urlView === 'thanks' ? '正在加载提交成功页…' : '正在加载问题反馈…');
                    ensureFeedbackView().then(function () {
                        if (token !== feedbackSwitchToken) return;
                        switchView(urlView);
                        playReturnEnterAnimation();
                    }, function () {
                        if (token !== feedbackSwitchToken) return;
                        finishViewLoad(loadToken);
                        showToast('反馈页加载失败，请检查网络后重试', true);
                        switchView('home');
                    });
                    return;
                }
                if (urlView === 'about' || urlView === 'archive' || urlView === 'tweaks'
                    || urlView === 'tags' || urlView === 'comments') {
                    // 评论的文章信息跟着地址栏走，直接打开也能带上
                    if (urlView === 'comments') applyCommentsContext(readCommentsContextFromUrl());
                    switchView(urlView);
                    playReturnEnterAnimation();
                    return;
                }

                // 从别的 HTML 页面返回时，回到离开时的界面
                if (!restoreViewState(savedState)) switchView('home');
                playReturnEnterAnimation();
            }

            init();
            // init() 内部无论从哪条分支返回（首页 / 文章直链 / ?view=xxx），
            // 走到这里都说明数据已经渲染完了

            console.log('✅ Annie 的个人博客已就绪！');
        })();
