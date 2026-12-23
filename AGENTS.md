# AGENTS.md

## 未得到批准禁止提交和推送

给在这个仓库里写代码的 AI 工具看的约定。人看的速查是 `README.md`，完整手册是站内 `project_subpage/blog/guide.html`。
`CLAUDE.md` / `.cursorrules` 只是指向本文件的指针，规则一律写在这里，别在那边另开一套。

## 写入时注意 
- 非必要内容不要写进此文档内，以节省token和上下文占用

## 硬前提

- 纯静态博客：原生 HTML + CSS + JS，**运行时零依赖、无后端**，托管在 GitHub Pages。不引框架、打包器、TypeScript、CSS 预处理器。
- 唯一 npm 依赖 `esbuild`，只给 `tools/minify.js` 用。`minifyIdentifiers` 必须 `false`（三处内联 `onclick` 靠全局函数名），`charset` 必须 `utf8`。
- 本地要 **Node 18+**（构建）和 **Python 3.9+**（裁图标子集，需 `fonttools` + `brotli`）。新机器先跑一次 `tools/setup.bat`。
- `dist/` 是产物、已 gitignore，**不要提交**。源码保持「双击就能打开」的原样。
- `js/script.js` 是 SPA 路由核心（视图切换、浏览器返回、滚动恢复），逻辑和历史强耦合。改动前先读相关注释，**不要顺手重构**。

## 五条一改就整页崩的坑

1. `index.html` **不能加 `<base>`**：预加载扫描器在脚本执行前就解析资源，加了全站 404。
2. `body` 末尾的相对 `<script src="js/…">` **必须排在 `script.js` 前面**，否则在 `/posts/<id>/` 下会解析成 `/posts/<id>/js/…`。
3. 运行时拼地址一律用 `siteBaseUrl()`，**不要拿 `location.href` 当基准**。
4. 站内视图激活是 `.active-view`，文章详情才是 `.active`。写成 `.active` 不报错，只会静默不生效。
5. 文章之间翻页用 `replaceState` 不用 `pushState`，否则读十篇要按十次返回。

## 图标：本地子集，禁止 CDN

- `fonts/icons.css` + `fonts/remixicon.woff2` 是从 Remix Icon 4.3.0 裁出来的子集（约 100 个字形、7KB）。`css/style.css` 首行 `@import`，引了 style.css 的页面自动有图标。
- **加图标**：写 `<i class="ri-xxx">` 然后提交，pre-commit 钩子会自动重裁并暂存 `fonts/`；手动补跑 `tools/update-icons.bat`。
- **改完必跑 `node tools/check-icons.js`**（构建已把它设为前置）。图标名写错或忘了重裁**不会报错，只会渲染成空白**。
- **禁止**引 CDN 图标字体。版本刻意停在 4.3.0，别主动升级；真要升就替换 `tools/remixicon-src.*` 再跑 `tools/update-icons.bat`。
- **换了 `favicon.svg` 必须跑 `node tools/make-app-icons.js`**，否则主屏图标还是旧的（同样不报错）。

## 新建页面

- 复制根目录 `_template.html` 改名，按层级改相对路径即可（模板自带 noindex 和 favicon）。
- 只引一行样式表 `<link rel="stylesheet" href="<层级>/css/style.css">`；页面专用样式写页内 `<style>`。**别用根路径** `/css/style.css`（`file://` 打开会失效）。
- `404.html` 是唯一例外：favicon 和内部链接必须用站点根路径（它会被兜到任意 URL 上渲染）。
- 放 `project_subpage/` 里自动发布；根级新文件 / 新目录要加进 `tools/build-site.js` 的 `PUBLISH_FILES` / `PUBLISH_DIRS`。
- 草稿和测试用 `_` 前缀（自动不发布）。不该上线但要正常命名的，写进脚本顶部的 `IGNORE_HTML`——`archive/` 就是这么处理的。

## 改样式

- 全站样式在单文件 `css/style.css`。颜色一律用 CSS 变量，深色在 `[data-theme="dark"]` 里覆盖变量，**不要写死色值**。
- 位移/透明度动画要处理 `@media (prefers-reduced-motion: reduce)`；进出场用 `@keyframes` 不用 `transition`（同一帧的两次样式变更会被合并、整个跳过）。
- 标签胶囊 `.tag-pill` **必须是 `<button>`**，不能是 `<span>`（键盘和读屏要用）。`<body>` 首行的 skip link 和 `#app` 的 `tabindex="-1"` 也别删。
- 文章正文基础字体是 `--font-sans`，别改回 serif（`ul`/`blockquote` 会掉进宋体）；`blockquote` 不要 italic。
- 滚动条只在 `html` 上声明 `scrollbar-width` / `scrollbar-color`（都是继承属性），**不要写 `::-webkit-scrollbar`** —— 祖先非 `auto` 时 Chrome 会忽略它，写了是死代码。

## 构建与部署

`npm run build` 四步，顺序固定：

1. `build-site.js` —— 图标校验 + 白名单复制（会先清空 `dist/`）
2. `build-comment-counts.js` —— 抓 giscus 真实评论数（要覆盖第 1 步复制过去的空表占位）
3. `build-posts.js` —— `/posts/<id>/` 静态页 + `sitemap.xml` + `robots.txt`
4. `minify.js` —— 压缩，必须最后（否则被复制覆盖）

- 评论数**在构建时抓**：`giscus.app/api/discussions` 的 CORS 只放行它自己，浏览器里请求会被拦。仓库里的 `js/comment-counts.js` 是空表占位，**别把抓下来的数字提交回来**；抓取失败按 0 处理，不能让部署失败。
- `build-site.js` 是发布入口：白名单复制 + 孤儿页检查（有源码没产物就报错）+ `MUST_HAVE` 校验。用白名单是因为漏发会立刻 404，误发却没人察觉。
- ⚠️ **别用 `fs.cpSync` / `fs.rmSync`**：这台机器上前者让 node 静默崩溃（退出码 127、无任何输出），后者被 shim 成回收站操作、偶发失败。脚本里是手写递归复制。
- `.github/workflows/deploy.yml` 在 push 到 main 时构建并发布。**Pages 的 Source 必须是「GitHub Actions」**（只能人工在网页设置）。
- **本地预览指向 `dist/`**：`/posts/<id>/` 只在产物里存在，对着仓库根起服务器点文章会 404。

## 搜索引擎收录：默认全站 noindex

- 开关在 `tools/build-posts.js` 顶部 `ALLOW_SEARCH_INDEXING`；改回 `true` 时还要同步 `index.html` 第 5 行的 robots 标签。
- ⚠️ **`robots.txt` 绝不能写 Disallow**：爬虫进不来就读不到 noindex，已收录的页面永远删不掉。保持 `Allow: /` + `Sitemap:`。

## 文章地址与数据

- 站内文章地址是 `/posts/<id>/`，`?article=N` 只是旧链接别名（打开后自动收敛）。卡片标题是**真链接**（爬虫要实际地址），点击由 JS 拦截，**别去掉那个 `preventDefault`**。
- **正文和元信息在 `posts/*.md`**（每篇一个文件，`---` 里是元信息）。`js/posts-data.js` 是 `tools/build-posts-data.js` 生成的，**不要手改**；改完文章跑一次生成，`npm run build` 已经包含这一步。
- 正文是 Markdown，渲染器是 `js/markdown.js`，**浏览器和构建脚本共用这一份**（构建时静态页也用它渲染）；动手改语法支持时两边会同时变，这是有意的。
- `js/tweaks-data.js`：可增删条目，**不要改字段名**（`script.js` 依赖）。
- `feed.xml` 是生成物，不手改；冲突就重跑 `node tools/build-feed.js` 覆盖。加文章只动 `posts/*.md`。输出必须幂等（`lastBuildDate` 取最新文章日期，别改回 `new Date()`）。
- `isPublic: false` 是「不展示」不是「保密」：`build-posts-data.js` 不下发 `content`、`build-feed.js` 不进 feed、`build-posts.js` 不出静态页，前端 `isArticlePublic()` 再挡列表 / 搜索 / 翻页。仓库是公开的，`posts/*.md` 原文照样能读到。
- 文章页由 `build-posts.js` 从 `dist/index.html` 改出来：`index.html` 改了不用跟，但 `MARK_*` 锚点常量改了必须同步（对不上会构建失败）。模板读入先统一成 LF。

## 各模块一句话

- **首页列表**：切筛选 / 翻页走 `swapPostsList()`，别直接 `innerHTML`；卡片高度保持自然（不固定、不等比化）。触屏长按卡片 500ms（位移 >12px 取消）展开该卡片二级菜单（`script.js` 末尾；只认 `pointerType === 'touch'`，`.options` / `.post-menu` 不接管）；触发后要吞掉随后补发的 `click`（否则顺手开文章），标记在**下一次 `pointerdown` 必须清掉**（iOS 可能不发 click，否则会误吞菜单点击）；`contextmenu` 在 `window` 捕获阶段拦（要抢在 `context-menu.js` 的 document 捕获前面），CSS 靠 `html.is-touch-input .post-card` 关 callout / user-select。
- **图片**：`data-fast-src` / `data-slow-src` 双直链，每张图每天 1 次高速额度。头像走**单独通道**（内联 `onerror`）：**别接进** `image-loading.js`，也不打任何控制台日志。
- **音乐**：模块在 `music/`（**只放资源，没有独立页面**），音乐页是**站内视图** `/?view=music`。分层：`tracks.js`（数据）+ `ui.js`（界面，首屏加载）+ `core.js`（全站唯一 `<audio>`，**第一次点播放才加载**）+ `dock.css` / `player.css`（各自懒加载）。加歌只改 `tracks.js`：`src` 要直链且支持 Range，`cover` 不填画黑胶，`lyric` 支持 `[{time,text}]` / LRC / 纯文本。**播放模块是内容区顶上的卡片，别改回全屏浮层**（`#app` 首个子元素 + `#app.is-player-open`；`index.html` 首帧文案写死，改第一首两处一起改）。歌词：时间绝对定位贴最右、**不进正文排版**；≤720 只在「基准句」`.is-ref` 露时间，两侧细线**必须用 `Range.getClientRects()` 量正文首行**（别用固定焦点基线、也别给行加 flex / padding 让位 —— 正文会被挤偏或提前折行）；滚动统一 `scrollLyricTo()`，别用 `scrollTo({behavior:'smooth'})`；跳进度必须走 `seekSeconds` / `seekRatio`，`markLyricSeek()` 要打在 `engine.seek` **之前**；点歌词是 `play()` 再 `seek()`（顺序不能反）；回中靠 `LYRIC_RETURN_DELAY` 的 5 秒计时，暂停不抢。锁滚动的规则见下面「锁滚动 / 滚动条」那一条（桌面别给 `html` 设 `overflow:hidden`）。`music/` 已进 `build-site.js` 的 `PUBLISH_DIRS` 与 `minify.js` 的 `TARGETS`，压缩断言 `AnnieMusic` / `AnnieMusicUI`。
- **电影**：**全在 `movie/` 目录，别往主干（`index.html` / `css/style.css` / `js/script.js`）写电影代码或样式**。`index.html` 只留空的 `#view-movie` 与一行 `<script src="movie/loader.js">`；路由只负责把 `#view-movie` 显隐 + `.active-view` 切换（`?view=movie`）。`movie/loader.js` 观察这两处属性，首次进入才懒加载 `movie/player.css` + `movie/player.js`，并调 `AnnieMovie.show()/hide()`；`player.js` 在 mount 时把 `.tweaks-hero` 抬头（右上角 `#movieNow` 显示正在播放片名）+ 播放器标记注入 `#view-movie`，投稿浮窗与联系我们浮窗挂 `document.body`（`.view.active-view` 带 transform，fixed 放里面会错位）。样式用全站 `--color-*` 变量，不许再自带主题变量 / 深色覆盖。**不再有 `movie.html` / 整页 iframe / 对父页 postMessage**（iframe 内的 postMessage 只用于联系 / 投稿页的高度、主题与关闭）。**右键专属二级菜单**：容器标 `data-ctx-menu-provider="AnnieMovie"`，`js/context-menu.js` 的 provider 钩子调 `AnnieMovie.buildContextMenu(target)`，菜单项都在 `movie/player.js`，别往 context-menu.js 写电影条目。选片后自动收片单；单击画面功能栏 3 秒后隐藏。失败提示：通用失败仍只显示「播放失败」+ 控制台报错信息（`stripUrls` 去掉原始链接）+「播放失败，请联系管理员」；已进入播放但没画面（`videoWidth = 0` 持续 1.2 秒）或解码失败（`MEDIA_ERR_DECODE`）改弹「此浏览器不支持该视频格式」。联系我们 = 照 404「获取联系」的浮窗（挂 body，iframe `project_subpage/blog/contact.html?embedded=1`、骨架、高度 postMessage `annie-contact-height`、Esc / 遮罩 / × / 历史返回；pushState 必须带 `annieView: 'movie'` 否则 script.js popstate 会把视图切回首页）。投稿 = 同款浮窗（`submission.html?embedded=1` 只带 embedded、不传 `movie` / `title`；**iframe 必须 `height:100%` 填满面板、由投稿页自己在框内滚**：面板 `.movie-submission-body` 是 `overflow:hidden`、`html.is-embedded` 是 `overflow-y:auto`，别再上报高度撑 iframe / 滚父容器——滚轮与触摸落在 iframe 里不会冒泡到父文档；手机若改回内容全高会直接滚不动。⚠️ `submission.html` 的 `html.is-embedded body` **禁止 `overscroll-behavior: contain`**（body 因 overflow-x 会变成不可滚的滚动容器，滚轮会被它吞掉、不链到视口：实测 scrollY 恒 0，删掉 contain + `overflow-x: clip; overflow-y: visible; overscroll-behavior: auto` 后 wheel / touch 立刻正常）；桌面端点击遮罩 / 标题栏 / 浮窗内非表单处关闭，**移动端（≤640px）不接管空白点击**，只走 × / 表单里的「关闭」/ Esc / 返回；打开任一浮窗时 html 与 body 都加 `movie-contact-open`：触屏媒体下 `html{overflow:hidden}` + `body{overflow:clip}` 锁住背后博客（`page-scroll-guard.js` 的 `LOCK_CLASSES` 也认这个类，桌面拦滚轮/翻页键但不隐藏滚动条），`submission.html` 的 `html.is-embedded{overscroll-behavior:none}` 防止框内滚到底再链给博客；submission.html 内嵌时带 `is-embedded`、空白点击仅宽 >640px 才回发 `annie-movie-submission`，且不加载 scroll-reveal）；两处 iframe 都推 `annie-theme` 实时跟主题。宽屏桌面信息卡：`desktop-cards.js` 的 `dr-route-movie`（电影速览，状态走 `AnnieMovie.getState()` + `annie:movie-state`）与 `dr-route-movie-history`（观看历史，走 `AnnieMovie.getHistory / playByName / clearHistory` + `annie:movie-history`；历史存 `annie-movie-history-v1`，只记片名 / 进度 / 时长 / 时间，不存 URL，最多 8 条、卡上显示 4 条）；`page-scroll-guard.js` 的 `wantedView` 仅宽屏桌面放行 `view-movie`；**移动端不加电影卡片**。加视频只改 `player.js` 顶部 `VIDEO_LIST`。
- **反馈页**：`?view=feedback|thanks` 的标记与逻辑在 `js/feedback-view.js`、样式在 `css/feedback-view.css`，`script.js` 的 `ensureFeedbackView()` 按需注入；**别搬回主干**，`switchView` 的加载守卫 / 令牌别删，地址用 `siteBaseUrl()` 拼。
- **桌面两侧信息卡**：样式 / 逻辑只在懒加载的 `css/desktop-cards.css` 与 `js/desktop-cards.js`，**别写进 `index.html` 或 `js/script.js`**。加载门卫在 `js/page-scroll-guard.js` 末尾：首屏 `load`（最迟 1.6s）后 + `(min-width:1500px) and (min-height:740px) and (hover:hover) and (pointer:fine)` + 当前视图可用（首页或支持的子页）+ 空闲才插入；断点两处同步。非首页视图按 `html[data-dr-view]` 切换一组 `dr-route` 子页卡片（左栏页面速览 + 随机一篇，右栏站点数据 / 延伸阅读）；首页卡片带 `dr-home-only`，宽屏桌面电影视图有专用「电影速览」卡片，移动端不加电影卡片（门卫 `wantedView` 对 `view-movie` 只放行桌面）。卡片不再按高度隐藏：左右侧栏各自 `max-height: calc(100dvh - header - 48px)` + `overflow-y:auto` 纵向滚动（原生滚动条隐藏，`can-scroll-up/down` 类控制上下渐隐，`desktop-cards.js` 的 `bindRailScrollState` 监听 scroll / Mutation / Resize 更新，换视图时 scrollTop 归零）；**滚轮热区只在卡片、只滚卡片不滚主页面**：`.desktop-aside` `pointer-events:none`，只有 `.dr-card` `pointer-events:auto`（左右侧栏卡片同宽同居中，靠中间留白的热区边界对称）；空闲时留白 / 卡片间隙直接滚主页面（别把 aside 改回 auto，否则整栏都是热区）。`onRailWheel`（`bindRailScrollState` 绑定 `{passive:false}`）只在卡片上启动；朝该方向余量足够就放行原生滚动（保留系统平滑滚动 / 触控板惯性）并 `noteRailWheel()` 加 `.is-rail-wheel`（`overscroll-behavior:contain` + `pointer-events:auto`，220ms 无滚轮后自动撤掉；手势期间卡片滑走露出的留白仍由侧栏接管）；余量不够跨边界则 `preventDefault` + `scrollTo({behavior:'smooth'})` 补到边界；到顶 / 到底 / 侧栏本身不可滚一律 `preventDefault` 吞掉，**别再交还主页面**；内层可滚区（`.dr-loc-results` 等）与日历 `onCalendarWheel` 优先。**别改回手动 `rail.scrollTop += dy` 全局吞轮**（会丢原生平滑滚动且热区过大）；高度不足 740px 仍整体不显示。侧栏宽 `clamp(178px, 留白−44px, 280px)`，贴着正文一侧（与正文 18px、外沿≥10px），别再随留白无限放大；字号只有 `<250 / ≥250` 两档容器查询。**歌单直接盖在侧栏卡片上，不隐藏卡片**：`html.dr-home-visible #view-home.active-view { position:relative; z-index:3 }`（侧栏 2，歌单首页内 z30），别再用 `dr-music-list-open` / 淡出右栏。卡片：左天气 + 欢迎 + 随机一篇 + 最近足迹（双栏：最近在读 / 最近常听，别改回竖排，否则常见 1920×1080 下被挤出侧栏视口）+ 最近折腾；右最近更新 + 精选置顶 + 今日一句 + 小站一览 + 站点年轮 + 标签 + 快捷入口（全部渲染，超出部分侧栏内滚动）。**功能性卡片的专属二级菜单就是全站右键菜单**：`js/context-menu.js` 的 `buildMenu` 调 `window.AnnieDesktopCards.buildContextMenu(card, target)` 取 `{label, icon, run}`，卡片不输出三点按钮、不自己做菜单（欢迎卡返回 null 走通用菜单）。今日一句 36 条、36 天周期洗牌且跨周期交界不重、右键「换一句」按当日 offset 轮换；每条含原文 + 两句话小注 + 关键词 + 出处。**天气每次打开都请求**（快照只用于先画旧值），开着每 10 分钟刷新；手动刷新 / 重试 `loadWeather(true)` 若发现 `weatherLoading` 会先 `cancelWeatherRequest()` 再重发（不能被并发守卫吞掉）；`weatherTimeText` 用抓取时刻（不是接口 15 分钟观测时间），点刷新立刻显示「正在刷新…」+ 图标旋转 + 时间变化；**定位每次打开只问 GeoCN**（`ip.netart.cn/` → `ipv4.netart.cn/` 同库同本地 mmdb、CORS、含区县；**按顺序优先双栈入口拿 IPv6 出口结果（v6 更准），没有 IPv6 / 失败才退 IPv4**，不能并行竞速——v4 与 v6 在 GeoCN 里可能落到不同区县，竞速会让首次加载和手动重测结果来回跳；有 `annie-weather-gps-v1` 精确定位记录时同时请求 v6/v4 两份候选，任一与 GPS 同名或同省同市就信 GPS 记录（坐标用 GPS 的），都不一致才 v6 优先、无 v6/失败退 v4）。**别再接入 ipapi.co / DB-IP / ip.sb / ipinfo 来定城市**：同一出口实测它们给出的城市各不相同，不同浏览器走到不同备用库天气就完全不同。有上次结果时先用 `annie-weather-auto-v6` 的**上次位置 + 2 小时内的天气快照（`annie-weather-v3`，更旧不显示）**占位（不空白、不闪「正在定位」，首次才骨架），后台仍每次请求 GeoCN；同名地点沿用上次坐标（含 GPS，不再请求 Photon），换城市/首次才用 Photon 查区县中心 → 市中心；**Photon 失败即定位失败，绝不借别的 IP 库坐标**（会把甲地名配上乙地天气）。GeoCN 全挂：有上次位置就保留；无则 `requestPreciseFallback` 请求浏览器精确定位（成功写 auto 缓存；拒绝/超时/不可用显示「点此选择位置」+ 重试，绝不回退到固定城市）。手动/GPS 存 `annie-weather-place-v1`；面板/右键「网络重新定位」强制重测。 `build-site.js` 的 `MUST_HAVE` 与 `minify.js` 的断言点名了这两个资源。 移动端精简卡片：≤720px 首页复用桌面卡片 HTML 加 `.m-card` 紧凑样式——标签云后 `.m-extra-bottom` 依次放站点年轮 / 最近足迹 / 快捷入口 / 随机一篇；其余视图不再照搬桌面整组卡片，末尾保留 2–3 张不重复正文、彼此不同类的补充卡片（`desktop-cards.js` 的 `MOBILE_ROUTE_CARD_SPECS`：blog = 年轮+标签；archive = 归档速览+热门标签+今日一句；tweaks = 最近更新+折腾速览；tags = 最近更新+热门标签；about = 小站一览+小站名片；music = 最近在听+今日一句；article = 年轮+文章详情；随机一篇只留给首页），在视图末尾追加 `.m-route-cards`（`html[data-dr-view]` 之外直接挂在各 `#view-*` 里），反馈 / 感谢懒加载注入后由 MutationObserver 补挂；首页骨架 `.mobile-extra-placeholder` 含四张 `.dr-skel-card`；非首页视图由门卫 `injectMobileRouteSkeletons()` 按 `MOBILE_SKELETON_VIEWS` / `MOBILE_SKELETON_CARDS` 在首屏解析时注入 `.m-route-skel`（顺序和数量必须与 `MOBILE_ROUTE_CARD_SPECS` 一致，同位置、同间距、同 2.1s 扫光；新增视图或改卡片要同步两处）。`clearSkeletonPlaceholders` 与门卫 `removeSkeletons` 一起摘掉 `.m-route-skel` 与首页骨架；门卫 `wantedView()` 在 ≤720px 对全部支持视图放行。滚动渐显：`js/script.js` 的 `REVEAL_TARGETS` 含 `#view-home .m-extra-bottom > .m-card` 与 `.m-route-cards > .m-card`；desktop-cards.js 异步插入卡片后派发 `annie:scroll-reveal-refresh` 让 `refreshScrollReveal` 补登记；`.m-card[data-reveal]` 禁用一次性 `dr-card-in`（否则屏幕外先播完，且和 WAAPI 抢 opacity/transform）。**注意**：移动端子页卡片位于 `#app` 内，`syncArticleInfoCards/syncRelatedCards/syncMusicCard` 必须「内容变了才写 DOM」，否则会被 `#app` 的 MutationObserver 反复触发成死循环。
- **评论**：giscus，term 是「文章 N：标题」。文章页和 `?view=comments` 两处配置要一起改。配色用 `css/giscus-annie-light.css` / `-dark.css`（官方原样，只换输入框聚焦框 —— 新版那条框是 `box-shadow: 0 0 0 2px` 画的，**border-color 和 box-shadow 都要写**）。⚠️ **绝不能把 CSS 的 URL 交给 giscus**：它站在公网 origin，取 localhost 的 CSS 会被 Chrome 的本地网络访问检查拒掉，主题变量一缺编辑器就塌成一片空白。`syncGiscusTheme()` 是同源 fetch 后转 `data:text/css;base64` 塞进去；切主题由 `theme.js` 发 `annie:themechange` 事件，别在 theme.js 里自己算地址。
- **锁滚动 / 滚动条**：`html` 上常驻 `overflow-y: scroll`（**不是** `scrollbar-gutter: stable` —— 那玩意锁滚动时会让 `fixed` 浮层缩 10px，播放页又变成「侧边缺一块」）。没有它，标签总览 / 评论这类内容不足一屏的视图一进去滚动条就消失，居中的正文右移半个滚动条宽度，看着像整页横跳。浮层（搜索 / 播放页 / 看图 / 窄屏歌单）**桌面端不要给 `html` 设 `overflow:hidden`**：条一消失右侧 10px 就在有 / 无之间吞吐，同样是一次横跳。改由 `js/page-scroll-guard.js` 拦 wheel / touchmove / 空格翻页键（`index.html` 引一行、文章页由构建继承、独立页不需要）；指针落在自己滚得动的区域里且没到边界时放行，到边界就拦，避免链式滚背景。只有触屏 `@media (hover: none), (pointer: coarse)` 才真锁 `overflow`，那边 `body` 必须 `clip`（hidden 会让 sticky 顶栏被推出屏幕）。四个锁类 `search-open` / `mp-modal-open` / `ctx-viewer-open` / `music-sheet-open` 与守卫里的 `LOCK_CLASSES` **一一对应，改名两边一起改**。
- **外链确认**：`<a data-confirm-leave="GitHub">` 的弹窗在 `js/leave-confirm.js`，全站一份（`index.html` + 各独立页各自引一行）。**别搬回 `script.js`**：不引 script.js 的页面（guide.html 等）拿不到它，属性静默失效。弹窗建在最顶层同源文档里，内嵌页面（guide.html）也不会跑位。
- **桌面端右键菜单**：在 `js/context-menu.js`（全站一份，`index.html` 引一行，文章页由构建继承）。**别搬回 `script.js`**。**独立页的 HTML 一个字都不改**，两处兜住：
  ① **构建时注入**：`tools/build-site.js` 的 `injectContextMenu()` 在复制完之后，给 `dist/` 里「引了 `css/style.css`、还没引 `context-menu.js`」的独立页补两行 `<script>`（相对路径按层级算，`posts/` 跳过）。所以线上/预览里**直开 `guide.html` 也有菜单**；源码文件保持原样，代价是从磁盘双击打开时没有（没构建过）。
  ② **运行时注入**：内嵌在同源 iframe 里时（文章正文的 `guide` / `article_14_baidu` / `manor_photo`），父页面把两个脚本注进子文档（`injectMenuIntoFrame` + `watchFrame`，`data-annie-ctx-menu` 防重复）。**不等 iframe 的 `load`**：每 120ms 试一次「body 出现没」，最多 8 秒（慢网实测注入时子文档还 `readyState=loading`）；父页面用 MutationObserver 只盯 iframe 的 `src` 变化和新 iframe，**别把 `img src` 也算进来**。
  - 跨域 / 那页没引 `css/style.css`（`404`）自动跳过。
  - **加载期也得接管**：`context-menu.js` 是 body 末尾才下载的，那之前右键会弹原生菜单。所以 `index.html` 的 `<head>` 里有一小段内联脚本（`tools/build-site.js` 的 `CTX_STUB` 会把它补进每个独立页的 `<head>`）：正式菜单没到时先 `preventDefault()`、把这次右键记进 `window.__annieCtxPending`；脚本加载完在末尾置 `window.__annieCtxReady = true` 并把那次补开（**不设「太旧就丢」时限**：原生菜单已经被压掉了，晚开总比不开好）。兜底段自己 5 秒后放弃接管，避免脚本挂了之后右键永久失效。改这段要两处同步（`index.html` 与 `build-site.js`）。
  - **giscus 评论是跨域 iframe（giscus.app）**：`contentDocument` 拿不到，右键在它里面就是浏览器原生菜单 —— 别试图往里注入脚本 / 覆盖护盾（护盾会把评论框的点击输入一起挡死）。评论区外围（标题、空白、评论视图的顶栏）本来就正常接管。
  - **菜单按 `visibleBand()` 摆**（不是 iframe 的 `innerHeight`）：内嵌 iframe 高 = 全文高度，按它夹边菜单会排到屏幕外。`visibleBand()` 的上沿还额外让出一个 `.site-header` 的高度 —— 吸顶导航盖在正文上面，贴着 iframe 顶部的菜单会被它压住。**看图浮层反过来：不在 iframe 里画**，`openViewer()` 检测到 `hostDocument()` 就 `dispatchEvent('annie:view-image')` 交给博客那一份实例，浮层建在父文档、盖住整页（含导航）。**内嵌页的菜单要借宿主**，否则条目和博客对不上：`hostDocument()` 提供父文档，`searchTrigger()`（搜索面板）、`themeToggleButton()`、`viewBackControl()`（视图「返回」）、`scrollToTop()` / 回到顶部的判断（滚的是父窗口，子窗口 `scrollY` 恒 0）、`copyPageLink()`（拿父文档的 canonical，不然复制的是 iframe 原始地址）都按「本页优先、没有就找宿主」取。**内嵌页里 `window.frameElement` 有值，`visibleBand()` 会把夹边换成父窗口的视口** —— 内嵌 iframe 高度 = 全文高度，拿自己的 `innerHeight` 夹边菜单会排到屏幕外面；滚动也是父窗口在滚，所以还要挂父窗口的 scroll/resize 来收菜单。外形复用 `css/style.css` 里 `.post-menu` 的 `--menu-*` 令牌和 `.post-menu-item` 类，改菜单样式改那两处就够；`z-index: 1520`（要压在播放页的 1500 上面），新加的浮层如果比它高，要把选择器补进 `SKIP_SELECTOR`，否则右键菜单会被盖住。播放页 / 歌单行 / 文章页各有自己的一组菜单项（见 `buildMenu`）。**「返回」在每个视图都有**：`viewBackControl()` 优先点视图自带的返回按钮（文章页 / 标签总览 / 评论页 / 音乐页都有 `.back-link` 或 `.music-view-back`，点了走各自的完整返回逻辑）；最近折腾 / 问题反馈这类没有按钮的，退回 `history.back()`（内嵌时退的是宿主的记录）。首页不加。**「查看原图」是当前页放大**（`.ctx-viewer`，同文件里现建，Esc / 点背板 / 点图关闭，`z-index: 1700`；版式对齐 manor_photo 自己的灯箱：背板 `rgba(10,10,12,.88)` + `blur(10px)`、图片圆角 10px、右上圆形关闭键、底部「点击图片或按 Esc 退出」提示，别自己改回另一种观感），别改回 `window.open` 开新标签页；**而且只给正文里的图**（`CONTENT_IMAGE_ROOT` = `.article-content / .baidu-article / .manor-article / .guide-content`）—— 头像、站名、音乐封面、播放页封面这些界面图不给，右键它们要回到页面 / 播放器自己的菜单。右键命中的元素会临时挂 `.is-ctx-target`（认哪一块见 `setCtxTarget()` 的 `CTX_TARGET_BLOCK` / `CTX_TARGET_CONTROL`），**全站的 `:hover` 规则都写成 `:is(:hover, .is-ctx-target)`**，把悬停外观钉住（鼠标移到菜单上也不掉色）。`.mt-row` 是唯一例外：类挂在 `<li>` 上、规则在 `.mt-row-hit` 上，所以用「并列一条 `.mt-row.is-ctx-target .mt-row-hit`」。**以后新写悬停样式照这个写法**，否则右键那一块会掉色；改别人的悬停样式时别把 `:is()` 拆掉。可输入区域（input / textarea / contenteditable）也接管：菜单是「剪切 / 复制 / 粘贴 / 全选」（`EDITABLE_SELECTOR`，打开时快照选区、动作前还原焦点与选区；粘贴走 `navigator.clipboard.readText()`，`email` 这类 input 没有 `selectionStart`，复制 / 粘贴走 `execCommand` 兜底）。加载期兜底 stub（`index.html` 与 `build-site.js` 的 `CTX_STUB`）的跳过表要和 `SKIP_SELECTOR` 同步（现在只跳过 `select, video, audio` 与浮层）。下拉框 / 媒体控件、Shift + 右键、触屏、搜索浮层内部仍然交给浏览器。
- **滚动出现**：首页 / 文章列表 / 文章页 / 关于 / 归档的元素滚进视口才淡入上移。隐藏态 `.is-reveal-hidden` **只能由 `script.js` 的 `refreshScrollReveal()` 挂**，CSS / HTML 里预置就是「脚本一挂全站白屏」；新加的站内视图要写进 `REVEAL_TARGETS`。
- **独立页（不引 script.js）**：`article_14_baidu` / `manor_photo` / `guide` 各自引一行 `<script src="../../js/scroll-reveal.js" data-reveal-targets="选择器">`，同一批滚进来的元素再用 `data-reveal-stagger` 错开（全部参数见脚本头部注释）；目标要拆到「段」而不是整个 section，否则一屏只有一两块，看着等于没动画。它被文章页 iframe 内嵌时按**父窗口的滚动**换算（iframe 高度=全文，自己的 viewport 等于全文高度，IO 会判「全部已出现」）；跨域拿不到 `frameElement` 就退回独立页逻辑，全部直接可见，不会坏。
- **表单 / key / 反馈入口**：换 key、删反馈功能、查「所有会把数据送到原作者那儿的位置」，看 `forms/README.md`；`node forms/find-form-refs.js` 出实时清单。**key 只留在原处（两处表单各一行），别复制到别的文件**。
- **`contact.html` / 404 浮窗**：改动前先读这两个文件里的注释——行高、`min-width`、iframe、内联 SVG、高度上报这些坑都记在那儿了。

## 提交前

```bash
node tools/check-icons.js   # 图标名、CDN 残留、页面是否引了 style.css
node tools/build-feed.js    # 动过文章数据后跑（CI 也会跑，本地跑能立刻看 diff）
```

查不到的东西按这个顺序找：`README.md`（速查）→ `tools/README.md`（环境、脚本、报错对照）→ `guide.html`（完整手册）→ 相关文件里的注释。