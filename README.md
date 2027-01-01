# Annie 的个人博客

> 由 AI 辅助构建

原生 HTML + CSS + JavaScript 的静态博客。构建是六步：`build-site.js`（校验图标 + 按白名单复制到 `dist/`）→ `build-comment-counts.js`（抓每篇文章的真实评论数）→ `build-posts.js`（每篇文章的 `/posts/<id>/` 静态页 + `sitemap.xml` + `robots.txt`）→ `minify.js`（压缩产物里的 JS/CSS）→ `build-critical-css.js`（非首页静态页内联首屏关键 CSS，完整样式改异步加载）→ `strip-html-comments.js`（删掉产物 HTML 里的普通注释，保留构建标记）。一键：`npm run build`。

完整配置教程在站内「使用指南」文章（`project_subpage/blog/guide.html`），本文件只做速查。

## 依赖（本地构建）

在本地跑 `npm run build` 需要下面这些。

| 依赖 | 版本 | 用途 | 缺了会怎样 | 怎么装 |
| --- | --- | --- | --- | --- |
| **Node.js** | 18+ | 跑 `tools/*.js`：构建、图标校验、git 钩子 | 任何构建命令都跑不起来 | [nodejs.org](https://nodejs.org/) 装 LTS |
| **npm** | 随 Node 附带 | 装下面那个 esbuild | 压缩那步会被跳过，其余步骤照常 | 装 Node 就有 |
| **esbuild** | 0.28.x | 压缩 `dist/` 里的 JS/CSS（gzip 约省一半） | `minify.js` 报错退出，产物偏大一倍 | `npm install` |
| **Python** | 3.9+ | 裁图标子集：用到哪些 `ri-*` 就只保留哪些字形 | **提交被钩子拦下，`build-site.js` 也中止** | [python.org](https://www.python.org/) |
| **fonttools** | 4.x | 读 / 写字体文件（上一条的实现） | 同上 | `python -m pip install fonttools` |
| **brotli** | 1.x | 生成 woff2 的压缩算法 | 同上 | `python -m pip install brotli` |

一次装完：

```bash
# Node 装好之后，在仓库根跑一次
npm install

# Python 装好之后
python -m pip install fonttools brotli
```

确认都到位：

```bash
node --version                        # v18.x 以上
npm --version
python --version                      # 3.9 以上
python -c "import fontTools, brotli"  # 没有任何输出 = 装好了
npm ls --depth=0                      # 应该只有一行 esbuild
```

## 目录

```text
index.html                  入口：首页 / 文章列表 / 文章详情 / 电影 / 关于
movie/loader.js             电影模块启动器（index.html 只引这一行；首次进入电影页才按序加载 player.css、videos.js、player.js；加载期间显示与最终版式同构的骨架屏，样式随启动器内联注入；电影页地址 /movie/，静态页由 build-posts.js 生成）
movie/videos.js             电影片单数据（window.ANNIE_MOVIE_VIDEOS：每条的 name / url / desc，可选 crop；加片、改简介只动这里；自带黑边的片源用 node tools/detect-movie-crop.js 片名 自动测 crop）
movie/player.js             电影模块：视图标记（播放器 + 信息 / 选集栏）+ 播放逻辑 / 投稿与联系浮窗
movie/player.css            电影模块样式（播放器 / 投稿与联系浮窗；用全站变量，按需加载）
404.html                    找不到页面时的提示 + 旧链接兜底；「获取联系」浮窗也在这里
favicon.svg                 站点图标
manifest.webmanifest        添加到手机主屏的清单（名称、图标、启动方式）
images/apple-touch-icon.png 主屏图标 180×180，由 tools/make-app-icons.js 从 favicon.svg 生成
images/icon-192.png         主屏图标 192×192（同上）
images/icon-512.png         主屏图标 512×512（同上，兼作 maskable）
share_cover.jpg             分享卡片封面，1080×1080
images/manor_photos/        照图集
css/style.css               全站样式与响应式（含首页骨架扫光）
css/desktop-cards.css       桌面信息卡 / 手机卡片 / 骨架样式（懒加载，见 guide 第十步）
css/feedback-view.css       反馈页 / 提交成功页样式（按需加载）
fonts/icons.css             图标字体样式（由 style.css 引入的生成物）
fonts/remixicon.woff2       图标字体子集，约 7 KB（只含用到的图标）
open-md.bat                 双击写新文章：问标题和标签，建好 posts/<id>-<标题>.md 并打开
editor/                     文章编辑器（发布在 /editor，入口隐藏、不进导航、noindex）：富文本编辑、导出 .md
重新构建.bat                双击重新构建：默认构建一次，也可以选「持续监听」自动重建
check-icons.bat             双击检查图标：图标名写错会指出文件与行号（不需要 Python）
检测电影黑边.bat            双击检测电影片源内嵌黑边并写入 movie/videos.js（输片名或直接回车测整份片单）
_template.html              新建页面时复制这份，head 已经引对了样式
feed.xml                    RSS 订阅源，由 tools/build-feed.js 生成
.github/workflows/feed.yml  push 文章数据时自动重建并提交 feed.xml
.github/workflows/deploy.yml 跑构建并把 dist/ 发布到 GitHub Pages
tools/check-icons.js        图标自检：CDN 残留、图标名是否存在、页面是否引了样式
tools/make-app-icons.js     从 favicon.svg 栅格化出主屏 PNG 图标（改了图标才需要跑）
tools/subset-icons.py       裁图标子集（扫 ri-* → 生成 fonts/ 下两个文件）
tools/precommit-icons.js    提交前自动重生成图标（由 git 钩子调用）
tools/setup.bat             新机器初始化：查环境、装依赖、装钩子
tools/update-icons.bat      手动重裁图标（平时钩子会自动跑）
tools/install-hooks.bat     只装 git 钩子（setup.bat 已包含）
tools/remixicon-src.*       图标全量源（不发布，别删）
tools/build-posts-data.js   由 posts/*.md 生成 js/posts-data.js（构建第一步）
tools/new-post.js           新建 / 导入一篇文章（生成 posts/<id>-<标题>.md）
tools/serve.js              本地预览服务器（指向 dist/，带 CORS；/editor/ 的本地保存接口也在这里）
tools/html-to-md.js         把写在 content 里的旧 HTML 正文转成 Markdown（迁移用）
tools/build-feed.js         从 js/posts-data.js 生成 feed.xml
tools/build-site.js         校验图标 + 按白名单生成 dist/（构建第一步）
tools/build-comment-counts.js 抓 giscus 的真实评论数写进 dist/js/（第二步）
tools/build-posts.js        生成每篇文章的静态页 + sitemap.xml + robots.txt（第三步）
tools/minify.js             压缩 dist/ 里的 JS 和 CSS（第四步，需要 npm install）
tools/build-critical-css.js 非首页静态页内联首屏关键 CSS（第五步；完整 style.css 改异步加载）
tools/strip-html-comments.js 剥离产物 HTML 里的普通注释，保留构建标记（第六步）
package.json                唯一的 devDependency：esbuild（只给 minify 用）
tools/README.md             上面这些怎么用、报错怎么修
dist/                       发布产物，已 gitignore，由上面几个脚本生成
AGENTS.md                   给 AI 工具的项目约定，跨工具生效
posts/                      文章本体：每篇一个 Markdown 文件（前置元信息 + 正文）
js/posts-data.js            由 posts/*.md 生成的文章数据（**不要手改**）
js/markdown.js              正文的 Markdown 渲染器，浏览器和构建脚本共用这一份
js/script.js                筛选、搜索、路由、页面状态、滚动渐显
js/desktop-cards.js         桌面两侧信息卡、手机卡片、天气与定位（懒加载）
js/page-scroll-guard.js     懒加载门卫：按视口插入卡片资源 + 锁背景滚动
js/context-menu.js          全站右键 / 触屏长按菜单
js/page-loader.js           顶部加载条：首屏 / 整页跳转 / 懒加载视图共用（独立页由构建注入）
js/feedback-view.js         反馈页 / 提交成功页的标记与表单逻辑（按需加载）
css/feedback-view.css       反馈页 / 提交成功页样式（按需加载）
js/tweaks-data.js           博客更新记录（首页「本周折腾」+ 独立页共用）
js/theme.js                 深色模式
js/touch-hover.js           触屏悬停修正
music/                      音乐模块：曲目 / 界面 / 播放引擎（引擎点播放才加载）
js/copyToClipboard.js       联系方式复制
js/forms-config.js          表单共用配置：access_key（换 key 只改这里）+ 防克隆站误投检测（反馈 / 电影投稿 / 编辑器「提交文章」都读它）
js/leave-confirm.js         外链「即将离开」确认弹窗（独立页各引一行）
js/scroll-reveal.js         独立页 / 内嵌页的滚动出现（首页那套在 script.js）
js/image-loading.js         图片占位、清晰化与高速/慢速直链（每张图每天 1 次高速）
project_subpage/blog/       站点页：guide / contact / submission（电影投稿）/ thanks / 文章不可用提示与原因页 / 文章内嵌页 ...
project_subpage/projects/   项目页：appeal-guide ...
forms/                      表单与 key 的交接说明 + 位置检查脚本（不发布，见 forms/README.md）
archive/                    留档的旧文件，不进产物（构建白名单里没有这个目录）
```

## 功能

- 导航五个视图：首页、文章列表、归档、电影、关于（另有文章详情、「本周折腾」、「问题反馈」、「提交成功」四个不占导航的视图），移动端自适应
- 标签筛选，支持置顶文章；首页「最新 / 全部 / 置顶 / 随笔」都支持原地分页（「全部」每页 8 篇，其余每页 6 篇，带上一页 / 页码 / 下一页）
- 全站搜索（<kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd> 或 <kbd>/</kbd>）：搜标题、摘要、标签、正文；多关键词按「与」匹配，命中高亮，空状态给最近搜索与标签入口
- 文章卡片「⋯」菜单支持三类：站内文章、独立页面（`externalPage`）、自定义链接（`link`）
- 文章可内嵌独立 HTML（`embeddedPage`），自动调高并跟随主题
- 每篇公开文章使用 Giscus 展示 GitHub Discussions 评论；博客启动时会低优先级预载 Giscus 脚本和连接，打开文章时再加载对应讨论；文章卡片的「查看评论」切到站内评论视图（`/?view=comments`），讨论串按文章 ID 区分；仓库需启用 Discussions 并安装 Giscus App
- 每个标签都有落地页 `/tags/<标签>/`：构建时生成真页面，能单独分享，也进 sitemap；站内点击标签链接走 `#view-tag` 标签详情视图（`js/script.js` 的 `renderTagView` / `navigateToTag`，地址仍是 `/tags/<标签>/`，返回不整页重载），直接打开 / 刷新 / 爬虫仍落到静态标签页
- 文章地址形如 `/posts/<id>/`（站内点卡片、分享、RSS、sitemap 全用它）；旧链接 `/?article=<id>` 仍然可用，打开后自动换回新地址。地址栏不留 `index.html`（启动时自动收敛成根路径）
- `isPublic: false` 关闭单篇正文：详情区嵌入 `project_subpage/blog/article_unavailable.html` 提示页，点「查看可能原因」再进 `article_unavailable_reasons.html`（六类原因 + 获取联系浮窗）；改为 `true` 恢复
- 页面状态记忆：离开文章、切标签、关页后返回，恢复视图与滚动位置
- 文章底部有「上一篇 / 下一篇」，按发布日期排序（置顶不参与顺序）；标签里带日期，避免对方向产生歧义
- 长文辅助：正文小标题自动变成目录（桌面端右侧常驻、手机端折叠卡片，滚动时高亮当前一节，可单独分享某一节）；顶部阅读进度条；正文小 / 中 / 大三档字号，选择会被记住
- 文末「相关文章」按标签重合度推荐（共同标签数 → 主标签是否相同 → 日期），没有重合标签就整块隐藏，不拿最新几篇硬凑
- 支持「添加到主屏」：manifest + 三张 PNG 图标，安卓和 iOS 各有对应的图标尺寸
- 正文链接加 `class="gated-link"` 后点击弹出「链接已停止访问」提示
- 外链确认：`<a data-confirm-leave="站点名">` 点击先问「即将前往…」，可再用 `data-confirm-title` / `data-confirm-desc` 换整句文案；逻辑在 `js/leave-confirm.js`，不引 script.js 的独立页要自己引一行。`posts/*.md` 里 Markdown 写法的站外链接 `[文字](https://…)` 渲染时会自动补 `target="_blank"` / `rel` / `data-confirm-leave="域名"`（站内链接不补），不用手写 `<a>`；只有自定义文案或中文站点名才需要直接写 HTML
- 桌面两侧信息卡（≥1500×740 且精确指针）：首页左栏天气 / 欢迎 / 随机一篇 / 最近足迹 / 最近折腾，右栏日历与时间 / 最近更新 / 精选置顶 / 今日一句 / 小站一览 / 站点年轮 / 标签 / 快捷入口；日历与时间卡按秒刷新（时:分:秒）；下方是可上下滚动的连续月份日历（只保留今天前后各 120 个月，滚到边界即停、不露空白），滚轮一次约走两行并带平滑惯性；今天不在可视区时在时间右侧出现纯文字「回到今日」按钮（无底色），点击平滑滚回居中，回到视野内自动隐藏；头部箭头翻月、点年月面板跳任意年份/月份（超出范围的月份禁用）；日期格显示公历 + 农历 + 24 节气 + 常见节日并能点选；卡片背景沿用默认主题，灰黑只改字体与选中态（今天深灰、选中浅灰），左侧日历图标保留站点强调色；年月面板带弹出 / 收起过渡；右键可复制当前时间；其它支持的视图按当前页面换一套卡片（找文章、归档速览、本文速览、相关文章等；反馈 / 感谢 / 评论页不显示卡片），两侧栏各自滚动、上下渐隐，播放条出现时右栏底部留净空，卡片带专属右键菜单；卡片入场动画每张只播一次（`data-dr-entered`），切视图返回不重播，两侧栏按视图记住滚动位置，日历几何没变时只恢复位置不重画；滚轮热区只在卡片（左右对称，栏内留白与卡片间隙直接滚主页面）；卡片上能滚时走原生平滑滚动，到边界 / 卡片栏本身不可滚一律吞掉不带动主页面；连续滚动期间卡片滑走露出的留白仍归侧栏接管，停手 220ms 后热区缩回卡片；内层可滚区与日历优先内部滚动
- 卡片按钮过渡：日历、天气位置面板、随机 / 标签 / 快捷入口、路由按钮与行项目、标题链接统一带颜色 / 描边 / 位移过渡，按下时轻微缩小或抬底（触屏 `:active` 同样生效）；系统开启减少动态效果时全部直切（`css/desktop-cards.css` 末尾「卡片功能性按钮」段）
- 卡片站内跳转：快捷入口（归档 / 标签 / 折腾 / 歌单 / 反馈 / 关于）、最近常听、小站名片的「标签总览」、右键菜单里的「打开归档 / 打开歌单 / 查看全部折腾」等所有 `index.html?view=xxx` 链接统一走 SPA（`js/desktop-cards.js` 的 `openInternalViewLink()` → `annie:open-view`），不再整页跳转；返回时卡片不重新加载、不重播入场动画。指向 `/tags/<标签>/` 的标签胶囊 / 热门标签也走站内标签详情视图 `#view-tag`（同样 SPA，不整页刷新）
- 页脚速览：点「Annie / RH 工作室」展开浮层；浮层里的「在关于页查看全部」由 `js/footer-info.js` 收起浮层后发 `annie:open-view` 走 SPA；`js/script.js` 另有 `?view=xxx` 站内链接的统一点击兜底，新加的普通 `<a href="index.html?view=...">` 也不会整页重载
- 手机端信息卡（≤720px）：首页英雄区后是天气摘要与欢迎卡，标签云后依次是站点年轮 / 最近足迹 / 快捷入口 / 随机一篇；其它支持的视图不再照搬整组桌面卡片，在正文末尾保留不重复正文、彼此不同类的补充卡片（随机一篇只留在首页；文章列表：站点年轮 + 标签；归档：归档速览 + 热门标签 + 今日一句；折腾：最近更新 + 折腾速览；标签：最近更新 + 热门标签；关于：小站一览 + 小站名片；歌单：最近在听 + 今日一句；文章详情：站点年轮 + 文章详情），反馈 / 感谢 / 评论页不显示；懒加载 + 2.1s 扫光骨架占位（骨架与真实卡片同序同数量），挂载 / 失败 / 省流量时自动摘掉
- 天气与定位：Open-Meteo 天气（10 分钟刷新）、GeoCN 自动 IP 定位、浏览器精确定位、城市搜索（Open-Meteo Geocoding + Photon + BigDataCloud 反查）；手动 / GPS 位置保留 10 分钟；手机 IP 定位提示可点「精确定位」或关闭；失败给原因与重试；天气图标按天气现象和昼夜换颜色（晴 / 少云 / 夜 / 阴 / 雾 / 雨 / 雪 / 雷，深浅色各一套），卡片本身不变色
- 滚动出现：首页、文章列表、文章页、归档、关于的元素以及桌面 / 手机信息卡滚进视口才淡入（首页用 1000ms 毛玻璃化开、子页用 520ms 上移弹入）；独立页用 `js/scroll-reveal.js` + `data-reveal-targets`，可选 `data-reveal-stagger` / `-distance` / `-duration` / `-inset`，隐藏态只由脚本添加；系统开启减少动态效果时一律直接可见
- 懒加载门卫：`js/page-scroll-guard.js` 在首屏 load（最迟 1.6s）+ 空闲 + 当前视图可用时才插 `css/desktop-cards.css` 与 `js/desktop-cards.js`（桌面宽屏或手机 ≤720px；中间窄屏与 Save-Data 不下载）；直开非首页时门卫首屏注入对应骨架
- 电影（页面地址 `/movie/`，每部影片有独立链接 `/movie/01/`、`/movie/02/`…（按 `movie/videos.js` 片单顺序两位补零；条目写了 `slug` 就用 `/movie/<slug>/`，原序号地址留跳转页），静态页与各自的分享 meta 由 `build-posts.js` 生成；版式同标签页：`.tweaks-hero` 抬头 + 播放器；标记 / 样式 / 逻辑全在 `movie/` 目录，主干只留空 `#view-movie` 与一行 `movie/loader.js`，首次进入才按序加载 `movie/player.css`、`movie/videos.js` 与 `movie/player.js`，加载期间 `loader.js` 先铺一层与最终版式同构的骨架屏（抬头 / 16:9 画面与控件条 / 右侧信息与选集，照首页骨架的 2.1s 单条斜向扫光，深浅色各一套，reduced-motion 停扫光；骨架样式随启动器内联注入、不依赖未到的 player.css，挂载或失败后连同 `#mv-skel-style` 一起收掉））：「// MOVIE 电影」抬头与播放器同列（正在播放胶囊贴播放器右上缘，不再有播放器顶部标题条）；播放器卡片（16:9 画面 + 底部叠加控件）与右侧影片信息 / 选集栏按约 76:24 并排（≤900px 收到画面下方），选集栏常驻（无折叠按钮 / 列表键，卡片视频列表按钮与右键打开 / 关闭视频列表均已删），点选集任一项即开始播放（键盘 Enter / 空格同样，右键「播放这个视频」、桌面左栏片单速览 / 观看历史点行也一样；浏览器自动播放策略拦下时退回只加载并显示中央播放键）、选片后保持展开、中央加载动画延迟 180ms 露出防闪、切源一次到位、有观看历史（≥5 秒且未看完）且从片头起播时在进度条左上方弹出「回到上次观看 02:03」提示（左 × 关闭本片不再提示，点右侧跳到上次位置继续播；拖过进度 / 已看完 / 进度太短不弹；从片头播放时不会把历史进度写成 0）、水印、进度条拖动、倍速 / 音量 / 全屏、键盘快捷键；移动端普通模式画面比例调高为 3:2（cover 裁掉左右少量边缘铺满，网页全屏 / 原生全屏仍完整 contain）；`VIDEO_LIST` 在 `movie/videos.js`，每条自带 `desc` 专属简介（侧栏标题下显示；默认按 `--mv-desc-lines` 折叠 4 行、≤900px 3 行，超出才露出「展开简介」按钮，展开不重置播放状态）；功能栏是裸图标 + `1.0X` 文字按钮（悬停 / 按下 / 激活时只铺一层纯半透明白底），音量和倍速弹层为纯半透明深色面板 + 浅虚化（竖直音量滑条，无噪点 / 高光 / 描边，仅 `blur(6px)` 轻柔和柔和投影）；新增「网页全屏」（`#btnWebFull`，铺满浏览器窗口、控件浮层自动隐藏，Esc / 再点按钮 / 右键菜单退出）；单击画面功能栏停留 3 秒；专属右键二级菜单（播放 / 暂停、上 / 下一个、重新加载、网页全屏、全屏、复制片名、复制视频链接、联系我们、我要投稿；已无「打开 / 关闭视频列表」）；选集每一行右侧有「分享视频」图标按钮（微信内与文章同一通道：复制链接 + 弹出「点右上角 ···」引导浮层，「再次复制」也复制该影片链接；其它浏览器优先系统分享、不可用时退回复制该影片链接；只分享不触发播放）；播放失败走站内报错浮窗（挂 body，桌面居中卡片 / 手机底部抽屉，汇总「播放失败」+ 控制台报错细节（原始链接隐藏）+「播放失败，请联系管理员」，详情单独滚动，× / 遮罩 / Esc 关闭，不再塞在视频画面里被裁掉）；已进入播放但始终没有画面（`videoWidth = 0` / 解码失败）时提示「此浏览器不支持该视频格式」。信息栏里的「联系我们」「我要投稿」都是浮窗（`contact.html?embedded=1` / `submission.html?embedded=1`，投稿与当前播放电影分离，不带片名 / id；**投稿目前暂停（上游服务调整）**：按钮改显「投稿暂停」、右键「我要投稿（暂停）」，点击只弹提示「上游服务调整，暂停投稿」不打开表单，直接访问 `submission.html` 也只见暂停说明；恢复改 `movie/player.js` 与 `submission.html` 的 `SUBMISSION_PAUSED`）：桌面居中面板、手机底部抽屉，带骨架加载与进出场动效，主题实时同步，遮罩 / 标题栏 / × / Esc / 浏览器返回关闭；桌面端点浮窗内任意非表单处关闭，移动端不接管空白点击（只走 × / 表单里的「关闭」/ 返回）；打开浮窗时锁住背后博客（手机触屏 `html overflow:hidden` + `body overflow:clip`，桌面由滚动守卫拦滚轮/翻页键），iframe 固定填满面板、由投稿页自己在框内滚动（原来把 iframe 撑到内容全高、滚外层容器，滚轮/触摸落在 iframe 上滚不动）宽屏桌面只在左栏显示电影相关卡片（电影速览 + 观看历史 + 片单速览——列出全部影片与简介、点行切播；三张卡跟随博客主题（浅色白卡 / 深色深卡），强调色用全站强调色而非玫瑰粉），右栏不放卡片、留给影片信息 / 选集栏（选集栏落在原右侧卡片区，播放器区从左侧卡片右边铺到视口右缘；宽版按视口断点首帧即铺开，不随卡片懒加载先缩后放），移动端不加；观看历史存 `localStorage`（`annie-movie-history-v1`，只记片名 / 进度 / 时长，不存链接），点记录按片名回片单播放；切到任意导航离开电影页时只暂停、不卸载片源与进度，切回来直接续上（在播则自动续播，不重新加载），页面被刷新 / 手机内核重载后也会按 sessionStorage 里的播放现场恢复进度；全屏键在所有平台都走浏览器原生全屏（被拒时回退网页全屏），页面内控件条不再被安全区顶起
- 点击图标复制微信号、QQ 号、邮箱
- 反馈表单：文章问题、Bug、功能建议、排版样式、其他；和电影投稿（`submission.html`）、文章编辑器底部的「提交文章」按钮（把当前文章信息 + 完整 Markdown 提交给站主，每天一次，成功才记）一起提交到 Web3Forms；三处共用同一把 `access_key`，统一写在 `js/forms-config.js` 的 `access_key` 一处（换 key 只改这一行）。还挂着原始 key 却部署在 `https://annie106.github.io` 以外的站点时，三处都禁止提交并提示「你当前使用的key不是你自己的」。key 位置、换 key、整块删功能的步骤见 `forms/README.md`
- 「获取联系」页（`project_subpage/blog/contact.html`）：微信号 / QQ 号一键复制、主邮箱 + 备用邮箱；404 页和文章不可用原因页点「获取联系」时都以浮窗加载它（404 支持 Esc / 遮罩 / 右上角 × / 浏览器返回四种关闭方式；原因页那份是独立实现，支持前三种）

## 修改

| 想改什么 | 改哪里 |
| --- | --- |
| 姓名、简介、头像、联系方式、关于页 | `index.html`（页头、hero、`#view-about`、页脚各一处，没有统一配置） |
| 写新文章 | 双击根目录 `open-md.bat`，或 `node tools/new-post.js "标题" --tags 随笔` |
| 改完要重新构建 | 双击 `重新构建.bat`（约 2 秒）；想边改边看就选里面的「持续监听」 |
| 文章 | `posts/*.md`（正文和元信息都在这里，改完跑 `npm run build`） |
| 置顶 | 改那篇 md 里的 `pinned`（默认 `false`，改成 `true` 即可） |
| 外链确认 | 给链接加 `data-confirm-leave`，并确认页面引了 `js/leave-confirm.js`（文章正文的 `[文字](https://…)` 会自动补，站内链接除外） |
| 滚动出现 | 独立页引 `js/scroll-reveal.js`，选择器写在 `data-reveal-targets`；站内页面目标在 `js/script.js` 的 `REVEAL_TARGETS` |
| 桌面 / 手机信息卡 | `js/desktop-cards.js`（卡片内容与顺序、天气定位）+ `css/desktop-cards.css`（样式、断点）；详见 `guide.html` 第十步 |
| 今日一句 / 快捷入口 | `js/desktop-cards.js` 顶部的 `QUOTES` / `linksCardHtml()` 里的 `items` |
| 卡片骨架与懒加载 | `js/page-scroll-guard.js`（加载时机与骨架注入）、`css/style.css` 的 `.dr-skel-*` / `.m-route-skel`、`index.html` 首页静态骨架 |
| 文章不可用提示 / 原因页 | `project_subpage/blog/article_unavailable.html` / `article_unavailable_reasons.html` |
| 表单收件 / 删掉反馈与投稿 | `forms/README.md`（key 在哪、怎么换、怎么整块删）；`node forms/find-form-refs.js` 出位置清单 |
| 文章卡片菜单 | `js/script.js` 的 `articleMenus`（按文章 id） |
| 音乐 | `music/tracks.js`（加歌、换直链、换封面只改这里；完整曲库页已删，只保留首页卡片 + 播放浮层 + 播放列表；每首歌独立地址 `/music/<slug>/`，slug 由 `id` 推出来，打开即首页 + 播放浮层） |
| 视频列表 | `movie/videos.js` 的 `window.ANNIE_MOVIE_VIDEOS`（站点里是 `/movie/`，每部影片地址 `/movie/<两位序号或slug>/`（条目写了 `slug` 就用 slug，原序号地址留跳转页），选集项是真链接、点击 / 切播 / 自动连播都会同步地址栏与标签页标题；`desc` 过长时侧栏自动折叠，支持换行（单换行折行、空行分段，模板字符串直接多行书写））；`cdn.rlax.cn` 链接填原地址即可：模块自动加 `download=1` 走 302 签名直链，过期自动续播 |
| 电影片源内嵌黑边 | 填好 `movie/videos.js` 后双击根目录 `检测电影黑边.bat`（输入片名；直接回车测整份片单），自动检测并写入 `crop`；没有内嵌黑边或本身是宽银幕尺寸（如 1920×800）不用写 |
| 样式 | `css/style.css` |
| 图标 | 直接写 `<i class="ri-xxx"></i>`，字体已在本地 |
| 分享封面 | 换图后同步 `index.html` 里的三处地址与宽高 |

### 新建独立 HTML 页面

直接复制 `_template.html` 改名，或只在 `<head>` 里引主样式：

```html
<link rel="stylesheet" href="../../css/style.css">
```

**只需要这一行。** 引了 style.css，正文、标题、按钮和表单控件就会默认使用博客字体与主题变量，也能直接复用文章页的 `.article-topbar`、`.article-bottombar`、`.back-link`、`.article-feedback`、`.divider-thin` 等 UI 样式。

图标字体（Remix Icon）也在这一行里：`fonts/` 下的是**从全量 4.3.0 裁出来的子集**（只含站内用到的图标，约 7 KB），由 `style.css` 顶部的 `@import` 带进来，所以不需要、也不要再引任何 CDN 图标样式表（那会让图标在 CDN 抖动时整片消失）。图标名去 [remixicon.com](https://remixicon.com/) 挑；**换了字体里没有的新图标，要双击 `tools/update-icons.bat` 重新生成**（全量源在 `tools/remixicon-src.*`）。名字拼错或忘了重新生成都不报错、只显示空白，所以改完跑一次检查——**双击根目录的 `check-icons.bat`**，或在项目目录里执行：

```bash
node tools/check-icons.js
```

站点的顶部导航是一条**通栏、吸顶的半透明磨砂条**（`background` 给 64% 不透明白 + `backdrop-filter: blur(20px)`，页面一开始滚动时由 JS 给 `.site-header` 加 `.is-scrolled` 把底色压实到 78%，保证内容经过时文字仍清楚；不支持背景模糊的浏览器退回 96% 实底）：它在 HTML 里位于 `.main-container` 之外，样式靠「宽度加回左右留白 + 等量负 margin」顶到视口两侧，再用内边距让内容与 1080 主体容器对齐。条带高、控件高、导航胶囊高由 `:root` 里的 `--header-h` / `--header-control` / `--nav-h` 三个令牌统一控制（移动端在 `@media (max-width: 600px)` 里覆盖前两个），改它们即可整体缩放；需要给「顶部让位」的浮层（如音频提示条）读 `--header-h` 即可，别写死数字。

几个注意点：

- 分享封面必须写绝对地址，如 `https://annie106.github.io/share_cover.jpg`；相对路径抓不到，带 Referer 鉴权的 CDN 也抓不到。
- **全站 `noindex`**：页面能访问、能分享（卡片正常），但不出现在搜索结果里。开关在 `tools/build-posts.js` 顶部的 `ALLOW_SEARCH_INDEXING`，改回 `true` 时记得同步 `index.html` 里那条 robots 标签
- 每篇文章有独立的静态页 `/posts/<id>/`，微信和爬虫抓得到标题、摘要、正文；封面默认仍共用 `share_cover.jpg`，想换就在文章数据里加 `cover`。
- 改文章 `id` 会让已分享的链接失效。
- 首页标签：`最新` / `全部` 由 `renderTagPills` 固定，其余由 `HOME_TAGS` 决定；分页每页 8 篇（`HOME_PAGE_SIZE`）或 6 篇（`HOME_POST_LIMIT`），超过一页才出现控件。
- 移动或重命名子页面后，同步 `embeddedPage` 与 `articleMenus` 的路径。
- 被 `embeddedPage` 嵌进文章时，页面必须自己清掉站点外壳：`body` 的 `min-height: 100vh`、`display: flex`、左右 padding，以及 `body::before` / `::after` 那两个固定虚化层（否则 iframe 越量越高、内容一直往上跑）。判断是否在 iframe 里，再打 `is-standalone` / `is-inline-embed` 之类的标记；高度用 `postMessage` 报给外层（`manor_photo.html`、`contact.html`、`article_unavailable_reasons.html` 都是现成例子）。`?embedded=1` 是浮窗 / 内嵌面板的紧凑模式（404、原因页的联系浮窗与投稿成功页会带），正文内嵌不带它。
- 独立页要用外链确认，自己引一行 `js/leave-confirm.js`（`style.css` 不会带它），否则 `data-confirm-*` 静默失效；要用滚动出现，引 `js/scroll-reveal.js` 并写 `data-reveal-targets`，别在 HTML / CSS 里预置隐藏态。

## 文章编辑器（发布在 `/editor`，隐藏入口）

`editor/` 是文章编辑器，随站点构建发布在线上 `/editor`（`tools/build-site.js` 把 `editor/` 整目录复制进 `dist/`，四个文件都在 `MUST_HAVE` 里，`tools/minify.js` 也会压缩它的 JS/CSS）。**入口隐藏**：导航 / 页脚 / 卡片里没有链接，整站其它页面也不引用 `editor/` 下的任何 CSS/JS —— 只有直接访问 `/editor` 时才加载这些资源，不影响首页和其它页面的加载速度。页面带 `<meta name="robots" content="noindex,nofollow">`，不进 `sitemap.xml`；`build-site.js` 的右键菜单 / 顶部加载条注入也跳过 `editor/`。

- **地址**：线上是 `https://<站点>/editor`，本地预览是 <http://localhost:8000/editor>（带不带末尾 `/` 都能打开）。
- **版本号**：顶栏「文章编辑器」右侧常驻一个淡色版本标签（当前 `v0.0.3`，悬停显示「编辑器版本 0.0.3」），本地预览服务连接后底部状态栏也显示同一版本。版本号只在 `editor/index.html` 的 `#edVersion` 改一处（`v0.0.x` 文本），`editor.js` 启动时会读它并写回顶栏标题和状态栏，不用再改 JS。
- **提交文章**：底部状态栏「提交文章」按钮把当前文章整篇提交给站主——先弹 `#submitDialog` 要填**署名**和**邮箱**（都必填，邮箱校验格式，上次填的记在本机下次回填），再带上文章信息（front matter）+ 完整 Markdown（和「导出 .md」一致）以及标题 / 文章 ID / 日期 / 简介 / 标签 / 置顶 / 建议文件名、**当前设备信息**（UA、平台、语言、时区、屏幕 / 视口、像素比、桌面或移动端、是否触屏、CPU 线程数，字段 `device_info`）和**这篇写了多久**（页面可见才计时、切后台暂停、随草稿保存恢复；`writing_seconds` + `writing_duration` 如「12 分 34 秒」），AJAX 发到 Web3Forms；每天只能成功提交一次（`localStorage` 键 `annie-editor-submit-date`，失败不记、可重试）。key 与提交地址读 `js/forms-config.js`（`editor/index.html` 在 `editor/editor.js` 前引它）：配置缺失，或还挂着原作者的 key 却不在 `https://annie106.github.io` 时禁止提交并提示「你当前使用的key不是你自己的」；提交不会改动草稿 / 导出状态。
- **线上导出**：纯静态站点没有写仓库的后端，线上（以及普通静态服务器）点「导出 .md」会走浏览器下载，下载到默认下载目录。
- **本地预览 + 直存 `posts/`**：先 `npm run build`，再 `node tools/serve.js`（默认 8000 端口），打开 <http://localhost:8000/editor>（见下面「本地预览」）。`tools/serve.js` 提供只认本机同源请求的本地接口（不返回 CORS 头，别的网站 / 局域网设备调不到）：`/__editor/status`、`/__editor/save`（导出写入）、`/__editor/posts`（列出 `posts/*.md`）、`/__editor/post?file=…`（读取单篇）、`/__editor/delete`（移到回收站）。此时点「导出 .md」或按 <kbd>Ctrl</kbd>+<kbd>S</kbd> 会直接把文件写进仓库的 `posts/` 目录，文件名按仓库惯例 `NN-标题.md`（`NN` 是文章 ID 补两位，标题去掉文件名非法字符并截 18 字，和 `tools/new-post.js` 一致）；打开已有 `.md` 后沿用原文件名。同名文件已存在时会先弹站内确认框（`posts/xx.md 已存在` / 「覆盖保存」标红），确认后才覆盖。用 `python -m http.server` 或直接双击 `editor/index.html` 打开时没有这些接口，导出退回浏览器下载、目录功能提示不可用。若本地预览服务器（例如自己另起的静态服务器占着 8000 端口）没有这些接口，导出会变成下载：换成本仓库的 `node tools/serve.js`，或让那个服务器也补上同样的接口即可。
- **首次打开 / 显示 404**：`/editor` 只存在于构建产物 `dist/` 里，源码目录没有可直接打开的 `dist/editor`。先跑一次 `npm run build`，并确保本地服务器指向的是 `dist/`（不是仓库根目录）。在本地预览里导出新文章后，要重新 `npm run build` 再刷新，首页 / 文章页才会出现这篇新文章。
- **导出 / 复制结果提示**：导出成功、覆盖、失败或复制 Markdown 时，右下角（手机宽度下横在底部状态栏上方）会弹出提示卡片：成功是绿色勾 + 「已导出到 posts/xx.md」（覆盖时是「已覆盖 posts/xx.md」），失败 / 改成浏览器下载是红色感叹号并写明原因和文件名；约 4~5 秒自动收起，点提示上的 × 可以立刻关闭，底部状态栏文字也同步变化。
- **所见即所得**：正文编辑区本身带着博客的 `.article-content` 类，直接复用 `css/style.css` 里文章正文的排版（1.05rem / 行高 1.78 / 标题 / 引用 / 列表 / 行内代码 / 代码块 / 图片 / 链接），纸面宽度也按博客的 860px 正文列 + 左右内边距设置；博客把 Markdown 的 `#` 和 `##` 都渲染成 h2，编辑区的「标题 1」也按 h2 样子显示。页面带 `<base href="../">`，在 `/editor` 下基准就是站点根，`images/a.png` 这类相对路径在编辑器里和博客（`<base href="/">`）里显示一致。
- **能做什么**：像 Word 一样用顶部功能区编辑文字——字体下拉（等线、微软雅黑、宋体、楷体、仿宋、黑体）、字号数字输入框（8–200px，回车或失焦生效，留空恢复默认；旁边的 A^ / A_v 按钮按档增大 / 减小，快捷键 <kbd>Ctrl</kbd>+<kbd>]</kbd> / <kbd>Ctrl</kbd>+<kbd>[</kbd>）、加粗 / 斜体 / 下划线 / 删除线 / 行内代码 / 清除格式、彩色字迹与文字高光、引用 / 无序列表 / 有序列表 / 分割线、正文与标题 1~3 样式、撤销 / 重做；标题框里的文字用作导出文件名；底部「复制 Markdown」和功能区「</>」源码面板看得到将要导出的完整内容。
- **颜色 / 高光按钮**：仿 Word 的拆分按钮——**点主按钮直接用当前颜色**（按钮下方色条就是当前色，初始红色字迹 / 黄色高光），**点旁边的小箭头**才弹出色板换颜色（预设色 + 自定义取色 + 默认颜色 / 无高光）；从色板选中的颜色会变成新的当前色。选中文字或折叠光标（先选颜色再打字）都支持，局部改回默认不影响旁边文字；导出为 `<span style="color:…;background-color:…;font-size:…;font-family:…">…</span>` 内联样式，站内渲染器原样保留。
- **图片与尺寸**：功能区「图片」组——「插入图片」选本地文件（或拖进弹窗，非链接形式限 **≤50KB**，base64 内嵌）或切到「图片链接」页签填图片地址 / 仓库相对路径（如 `images/a.png`，链接形式不限大小）。插入后或点击正文里的图片会出现选中框：拖右下角手柄即可缩放，也可以用图片上方尺寸条输入精确宽度（px）或点「还原尺寸」。调过尺寸的图片导出为 `<img src="…" alt="…" style="width:320px">`，没调过仍导出 `![alt](url)`。
- **文章信息**：标题下方是日期、标签、文章 ID、置顶、简介；导出时写成 front matter（`id / title / date / excerpt / tags / pinned`），和 `posts/*.md` 对得上。文章 ID 按当前博客文章顺序自动填写（现有文章最大 id + 1，打开已有 `.md` 时显示该文章自己的 id），**只读展示、不能手动修改**；新建时日期默认今天。
- **插入链接**：功能区「链接」按钮（或 <kbd>Ctrl</kbd>+<kbd>K</kbd>）填写文字和地址。点击正文里的链接会先弹出站内同款「即将前往…」确认框（复用 `js/leave-confirm.js` + `css/style.css`），点「继续」才在新标签页打开；按住 <kbd>Alt</kbd> 点击可定位到链接文字继续改。导出的 `[文字](链接)` 发到博客后，`js/markdown.js` 会给站外链接自动补上 `target="_blank"` / `rel` / `data-confirm-leave="域名"`，文章页里点它同样先弹确认框。
- **自定义跳转确认框文案**：链接弹窗里「跳转确认框文案（可选）」折叠区可填三项——站点名称（对应 `data-confirm-leave`，留空用域名）、标题（`data-confirm-title`，留空显示「即将前往 站点名称」）、说明（`data-confirm-desc`，留空显示「即将离开当前页面，前往 站点名称，是否继续？」）。填了任意一项的链接导出为内联 HTML `<a href="…" target="_blank" rel="noopener noreferrer" data-confirm-leave="…" data-confirm-title="…" data-confirm-desc="…">文字</a>`，博客里原样保留这些文案；没填的仍导出干净的 `[文字](链接)`。再次编辑这类链接时自动展开折叠区并回填文案，清空后回到默认站点名与 Markdown 写法。
- **右键菜单**：正文区右键有编辑器专属菜单——剪切 / 复制 / 粘贴（纯文本）/ 全选编辑区 / 插入链接… / 插入图片… / 复制 Markdown / 导出 .md；**选中文字后**菜单顶部多出一块文字格式面板（5 列两行小格子：加粗 / 斜体 / 下划线 / 删除线 / 行内代码 / 清除格式 / 增大字号 / 减小字号 / 文字颜色 / 文字高光，和工具栏「字体 / 颜色」组同一套操作，颜色与高光点开是同一个调色板，作用在右键时选中的文字上，键盘上下键也能走到）；**右键点在链接上**时，菜单顶部会多出和这条链接直接相关的「编辑链接…」（直接打开编辑弹窗并回填文字 / 地址 / 确认框文案）、「复制链接地址」（复制完整地址，带坐标提示）与「取消链接」（拆掉链接保留文字）。页面空白处右键有导出 .md、复制 Markdown、查看 / 收起 Markdown 源码、切换深浅色、回到顶部。输入框、下拉框和弹窗内部保留浏览器原生菜单。
- **文章目录（左侧栏，仅本地预览）**：顶栏与工具栏保持全宽不动，编辑器左侧在工具栏下方默认展开一列文章目录（宽 280px；鼠标悬停目录上时滚轮只滚目录、不带动正文；滚到头也不会滚到正文），自动读取服务器 `posts/` 目录的全部 `.md`，按文章 id 倒序显示标题、`#id`、日期、标签（文件名放在行的悬停提示里），标题栏是「文章目录 + 共 N 篇」胶囊和「刷新 / 收起」两个图标键；当前文章左侧一条主题色竖条、角标反色显示「当前」。点一行直接读进编辑区；每行右侧的垃圾桶按钮删除该文章：确认后把 `posts/xx.md` 移到仓库根目录的 **`回收站/`**（不是彻底删除，重名自动加时间戳后缀；`回收站/` 已加进 `.gitignore`，不会提交也不会发布），删掉当前打开的文章时同时解除文件关联。顶栏「目录」按钮和栏内「‹」按钮可收起 / 展开：桌面端默认展开，手动收起 / 展开的选择记在本机 localStorage；窄屏（≤760px）目录改成参考 404 页「获取联系」浮窗的底部上滑面板（上圆角 20px、标题栏是 15px 标题 + 32px 圆形刷新 / 关闭键、背后半透明模糊遮罩；上滑 0.46s、收起 0.22s，点遮罩 / × / Esc 收起，打开时锁住背后滚动，点一行或点当前文章即收起面板；删除确认框照旧盖在面板上方），窄屏每次进入都默认收起、不记选择（手机上点开文章收起面板不会影响桌面端；窗口宽度跨过 760px 时按各自布局切换状态）。线上 / 没有本地接口的服务器打开时，目录里提示不可用。
- **未导出修改提示**：当前文章自上次打开 / 保存后一旦改过（正文、标题、文章信息都算），底部状态栏会出现琥珀色「● 有未导出的修改」，目录里当前文章的角标变成「当前 · 已修改」；导出成功（写入 `posts/`）后提示消失。是否「改过」是拿当前导出内容（front matter + 正文 Markdown）和上次打开 / 保存时的基线实时比对——改了又改回和原版一致，提示会自动消失。**点击「● 有未导出的修改」**会滚到第一处修改，并在改动过的正文块 / 文章信息栏上短暂亮起琥珀色高亮框（约 1.8 秒，多处修改一起标出；只删不增时高亮删除位置旁边的块）。
- **切换文章的确认**：从目录或「打开 .md」切换到另一篇文章时，**只有当前文章改过**才会弹站内确认弹窗（标题「当前文章还没导出」，按钮「放弃修改并切换」标红，默认焦点在取消）；没改过就直接切换，不打扰。删除文章、覆盖已有 `.md`、新建清空仍会弹确认。
- **弹窗样式**：插入链接 / 插入图片弹窗对齐 `404.html` 的「获取联系」浮窗：18px 圆角面板、头部分隔线 + 圆形关闭键、带模糊的深色背板，进出场动画一致；窄屏（≤640px）变成贴底上滑的 bottom sheet，底部留出安全区，底部操作按钮整行平分、高 44px 方便点按。窄屏（≤760px）工具栏的「链接 / 取消」按钮也改成图标 + 文字并加大触控面积（取消的分组标题「链接」省掉），避免两个相近的链条图标点错。
- **继续编辑已有文章**：「打开 .md」可载入仓库里 `posts/*.md` 或任何 Markdown 文件，自动识别并去掉 front matter，把 `id / title / date / excerpt / tags / pinned` 填回文章信息，正文经 `js/markdown.js` 渲染回编辑区。
- **草稿**：标题、文章信息、正文、最近保存的文件名一起自动存在当前浏览器的 localStorage（键 `annie-editor-draft-v1`），刷新 / 误关不丢；「新建」会清空。内嵌图片过多导致草稿超出容量时状态栏会提示及时导出。
- **边界**：粘贴只保留纯文本；本地图片直接内嵌 base64，体积会变大，博客配图建议先放进 `images/` 再用「图片链接」；下划线、删除线和带样式的文字用内联 HTML `<u>` / `<s>` / `<span style>` 表示（站内渲染器不支持 `~~`，这样写线上也能正常显示）；导出只写上述六个 front matter 字段，原文件里的 `updated / cover / isPublic` 等其它字段不会保留；导出后编辑器的站点数据（`js/posts-data.js`）不会自动重建，要预览再跑 `npm run build`。

复用但不改动站内运行时：`css/style.css`（变量 / 确认框样式 / 字体图标）、`js/leave-confirm.js`、`js/markdown.js`；转换器在 `editor/html-to-markdown.js`，可以单独拿来把编辑器 DOM 转 Markdown。

## 本地预览

两种，看你要预览什么：

**① 只看站点（改文章、调样式）** —— 对着仓库根：

```bash
python -m http.server 8000
```

访问 <http://localhost:8000>，或直接打开 `index.html`。音乐要点播放才开始加载，进站不会自动出声。

> 评论区的黑 / 白聚焦框本地也能看到：主题 CSS 由页面自己读进来、转成 `data:` URL 传给 giscus，不走跨域请求（https 的 giscus.app 取 localhost 的 CSS 会被 Chrome 拦掉）。

**② 看线上那一份（含文章专属地址 `/posts/<id>/`）** —— 先构建，再起本地服务器：

```bash
npm run build
node tools/serve.js
```

访问 <http://localhost:8000>。`tools/serve.js` 指向 `dist/`，并给每个响应加 CORS 头（B 站外链预览、图标等还会用到）。这个服务器同时提供文章编辑器的本地保存接口：构建后打开 <http://localhost:8000/editor>（入口隐藏，站内没有链接）即可编辑，导出直接写入仓库 `posts/`。

⚠️ `/posts/<id>/` 只存在于 `dist/` 里。对着仓库根起服务器，站内点进文章会 404 —— 这不是 bug，是产物没生成或服务器指错了目录。

## 部署

自己构建，GitHub 只负责托管。

```bash
npm install                        # 只需一次：装 esbuild（压缩用）
node tools/build-posts-data.js     # 前置：由 posts/*.md 生成 js/posts-data.js
node tools/build-site.js           # 第一步：生成 dist/，白名单在脚本顶部
node tools/build-comment-counts.js # 第二步：抓真实评论数（会联网，失败按 0 处理）
node tools/build-posts.js          # 第三步：生成文章静态页 + sitemap + robots
node tools/minify.js               # 第四步：压缩 dist/ 里的 JS 和 CSS
node tools/build-critical-css.js   # 第五步：非首页静态页内联首屏关键 CSS
node tools/strip-html-comments.js  # 第六步：删掉产物 HTML 里的普通注释
```

- 该发布的文件由 `tools/build-site.js` 的白名单决定，开发文件（`AGENTS.md`、`README.md`、`tools/`、`check-icons.bat`、`open-md.bat`、`重新构建.bat`）不会进入产物 —— 线上访问它们是 404。
- 新页面放在 `project_subpage/` 里会自动带上；放在根目录、新建根级目录、或者 `archive/` 这种**故意不发布**的目录才要动白名单。**忘了加不会静默放过**：脚本会比对仓库里的 `.html` 和产物，发现有源码没产物的页面就报错退出。
- push 到 main 后 `.github/workflows/deploy.yml` 自动构建并发布 `dist/`。
- ⚠️ 仓库设置的 Pages → Source 必须是「GitHub Actions」。改成网页上那一步只能人工做；如果源还是分支发布，站点会由旧的 Jekyll 流程提供，新产物不会生效。
- `dist/` 是产物、已 gitignore，不要提交。
- `feed.xml` 是构建产物但必须提交（Pages 不会替你跑脚本），由 `.github/workflows/feed.yml` 在文章数据变化时自动重建。

## 许可证

保留所有权利。
