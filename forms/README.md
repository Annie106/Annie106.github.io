# forms —— 表单、反馈、以及「会把东西送到原作者那儿」的全部位置

给拿到这套源码、准备另起一个站的人看。

这个目录**只有说明和一个扫描脚本**，没有可执行代码。真正在跑的配置只有一份：根目录 `js/forms-config.js`。
站点里三个会提交数据的地方——**问题反馈**（`?view=feedback`）、**电影投稿**（`submission.html`）、**文章编辑器里的「提交文章」按钮**（`editor/`，把当前写的文章整篇提交给站主）——都从这里读 `access_key`，换 key 只改这一处。

---

## 一、30 秒接管清单（不做就会往 Annie 的邮箱投稿）

三个表单共用同一把 Web3Forms access_key，收件箱是 Annie 的邮箱。
直接部署什么都不改，访客填的反馈、电影投稿和编辑器里点「提交文章」都会发到她那儿；而且站点域名不是 `https://annie106.github.io` 时，**三处都会直接禁止提交**，提示「你当前使用的key不是你自己的」。

| 必改 | 位置 | 搜索词 |
|---|---|---|
| 1 | `js/forms-config.js` 的 `access_key` | `access_key:`（换 key 只改这一行） |
| 2 | `index.html` 关于页、`project_subpage/blog/contact.html` | `anniedv106@`（邮箱/联系方式） |
| 3 | 想彻底不要某个表单：见下面第三 / 四 / 五节 | — |

换 key 的做法：去 <https://web3forms.com> 用**你自己的**邮箱注册，新建表单拿到新 key，
替换 `js/forms-config.js` 里 `access_key: '…'` 这一行即可，三个表单同时生效。

⚠️ **`ORIGINAL_KEY` 和 `ORIGINAL_ORIGIN` 两个常量不要改**：它们只用来判断「你有没有换 key」。

- 还挂着 `ORIGINAL_KEY`、站点又不是 `https://annie106.github.io` → 三处都禁止提交任何数据，提示「你当前使用的key不是你自己的，已禁止提交任何数据。」（本地 `localhost` / `file://` 打开编辑器点「提交文章」也会被拦，这是故意的；本地测试可以把 `access_key` 临时换成自己的另一把 key。）
- 换成自己的 key 之后，任何域名都放行。
- 原站长如果只是把站搬到新域名、仍用自己的原 key：把 `ORIGINAL_ORIGIN` 改成新域名即可。

---

## 二、完整清单

`node forms/find-form-refs.js` 会把下面每一项的实际文件:行号打出来，行号会漂移，以脚本输出为准。

### A. 表单与 key（必看）

| 文件 | 作用 | 搜索词 |
|---|---|---|
| `js/forms-config.js` | **唯一的表单配置**：`access_key`、`web3forms_url`、`ORIGINAL_KEY` / `ORIGINAL_ORIGIN`、禁止提交判断 `AnnieForms.isBlocked()` / `applyToForm()` | `access_key`、`AnnieForms` |
| `js/feedback-view.js` | 问题反馈视图 `?view=feedback` 的表单标记与提交逻辑（原生表单 POST + web3forms redirect） | `access_key`、`api.web3forms.com`、`AnnieForms` |
| `project_subpage/blog/submission.html` | 电影投稿表单（被 `movie/player.js` 的投稿浮窗用 iframe 打开；内嵌时上报高度、点空白处回传关闭） | `access_key`、`api.web3forms.com`、`is-embedded` |
| `editor/index.html` | 文章编辑器页：底部状态栏「提交文章」按钮 `#btnSubmitArticle` + 引 `js/forms-config.js` | `btnSubmitArticle`、`forms-config.js` |
| `editor/editor.js` | 编辑器逻辑：`submitArticle()` 把文章信息 + 完整 Markdown 提交到 Web3Forms，每天一次（`annie-editor-submit-date`） | `submitArticle`、`annie-editor-submit-date`、`forms-config.js` |
| `project_subpage/blog/thanks.html` | 电影投稿成功页：浮窗 iframe 内显示（关面板）、整页显示（回首页） | — |
| `movie/loader.js` | 电影模块启动器：index.html 只引这一行，首次进入电影页（`/movie/` 或 `/movie/01/`）才加载 `movie/player.css` 与 `movie/player.js` | `movie/player.js`、`movie/player.css` |
| `movie/player.js` | 电影模块（`/movie/`、每部影片 `/movie/<两位序号>/`）：播放器、片单、联系 / 投稿浮窗与视图标记（标记 / 样式 / 逻辑全在 `movie/`，主干不写电影内容） | `SUBMIT_PAGE`、`annie-movie-submission` |
| `js/script.js` | 反馈视图的按需注入、`?view=feedback` 路由、卡片「⋯」菜单里的入口；电影视图只做显隐切换（模块加载在 `movie/loader.js`） | `ensureFeedbackView`、`'feedback'` |
| `css/feedback-view.css` | 反馈视图与感谢页样式 | — |

提交地址统一走 `https://api.web3forms.com/submit`，免费额度 250 提交/月（账号级，三个表单共享）。
**三个表单的 HTML 里 `<input type="hidden" name="access_key">` 都没有写死 `value`**，由 `js/forms-config.js` 在运行时填进去；配置缺失或脚本没加载时 key 为空、提交会被 Web3Forms 拒收，不会发出去。

### B. 联系方式

| 位置 | 内容 |
|---|---|
| `index.html` | 侧栏社交按钮 `copyToClipboard('anniedv106@gmail.com')` |
| `index.html` | 关于页「联络邮箱」`<dt>/<dd>` |
| `project_subpage/blog/contact.html` | 两个 `mailto:` 频道（gmail / 126） |

### C. 其他指向原作者的第三方服务

| 服务 | 位置 | 不改会怎样 |
|---|---|---|
| 腾讯问卷 | `index.html` 音乐页「投稿」入口（`wj.qq.com/s2/28952923/g929/`） | 跳到 Annie 的问卷 |
| giscus 评论 | `js/script.js` 两处（`dataset.repo` / `repoId` / `categoryId`）+ `tools/build-comment-counts.js` 的 `REPO`，共三处要一起改 | 评论进 Annie 的 GitHub Discussions |
| 图床 | 文章图片 URL（`picgocloud.com`），在 `js/posts-data.js` / `posts/*.md` | 热链别人的图床 |

### D. 留在访客浏览器里的键（不是安全问题，删功能时顺手知道）

| 键 | 作用 |
|---|---|
| `annie-theme` | 主题偏好 |
| `annie-feedback-daily-count` | 反馈每日次数（1 次/天） |
| `annie-movie-submit-date` | 电影投稿每日一次 |
| `annie-editor-submit-date` | 编辑器「提交文章」每日一次 |
| `annie-article-scale`、`annie-search-history` 等 | 字号、搜索历史，与反馈无关 |

---

## 三、想彻底删掉反馈功能

**最稳的做法不是删路由，是删表单。** `js/feedback-view.js` 的 `bind()` 开头就是
`var form = els.form; if (!form) return;` —— 表单不存在时整段逻辑直接退出，不会报错。
所以：

1. 删 `js/feedback-view.js` 里 `<form ... id="feedbackForm">` 整块（到 `</form>`）。
2. 删掉入口：`js/script.js` 里卡片菜单的「问题反馈」项（搜 `'问题反馈'`），
   文章页底部和「文章不可用」页的反馈按钮（搜 `view=feedback`）。
3. `?view=feedback` 路由可以留着——没人能进，进去了也只是一个空壳。

**别做**：把 key 删掉但不删表单。这样按钮还在、点了提交会 400，访客看到「提交失败」，
比直接没有这个功能更糟。

## 四、想彻底删掉电影投稿

1. 删 `project_subpage/blog/submission.html` 里 `<form ... id="movieForm">` 整块。
2. `movie/player.js` 里搜 `btnSubmit`（投稿按钮）和 `SUBMIT_PAGE` / `openSubmission`，把投稿按钮 / 入口去掉——否则点开是空白 iframe。
3. `project_subpage/blog/thanks.html` 可以一起删（电影投稿成功页），但注意反馈页也走 `?view=thanks`（那是站内视图，不在这个文件里，别误删路由）。

## 五、想彻底删掉编辑器里的「提交文章」

编辑器本身的写文章 / 导出 .md / 草稿都不受影响，只拆掉提交这一块：

1. 删 `editor/index.html` 里底部状态栏的 `<button ... id="btnSubmitArticle">提交文章</button>` 一行。
2. 删 `editor/editor.js` 里 `submitArticle()` 函数、`btnSubmitArticle` 变量与点击监听、`SUBMIT_DATE_KEY` / `submitArticle` 相关初始化和 `syncSubmitButtonTitle()` 调用（搜 `btnSubmitArticle`、`annie-editor-submit-date`、`submitArticle`）。
3. 三个表单（反馈 / 电影投稿 / 编辑器提交）全删完时，再删 `js/forms-config.js`，并去掉 `index.html`、`submission.html`、`editor/index.html` 里引它的 `<script>`；只要还剩任意一个在提交，就留着它。

## 六、注意事项（都是踩过的）

1. **access_key 是公开凭据，别试图藏。** Web3Forms 官方 FAQ 原话：*"The Access Key is not
   a secret API Key. it can be Public"*。它只决定「投递到哪个邮箱」，不能读你的提交、不能
   进后台、不能改设置。混淆、构建时注入变量、塞进 JS —— 浏览器要读得到才能发出去，全是白费。

2. **集中到一个文件只解决「换 key 好换」，不改变 key 公开的事实。** 用原 key 的人换了域名部署，会被上面的检测禁掉三处提交；但直接拿 key 发 HTTP 请求仍然能投递。被滥用时换 key 是唯一有效的止血手段（现在只改 `js/forms-config.js` 一行，不要改 `ORIGINAL_KEY`）。

3. **`source_origin` 只能识别，不能阻止。** 三个表单各带一个 `source_origin` 隐藏字段（值 = `window.location.origin`），通知邮件里出现别的域名、或者是空的，就是别人家的页面。

4. **Cloudflare Worker 代理那条路走不通，别再试。** `*.workers.dev` 在国内不可达。
   2026-12 试过一次：Worker 部署得了、环境变量也加得了，但国内访客打不开它，
   接上之后投稿整块失效，当天回滚。

5. **免费额度 250 提交/月，三处提交共享。** 超了服务端直接拒收，不排队。这是被利用时
   最先崩的地方。

6. **「每天一次」是 localStorage 限制，不是安全措施。** 清缓存、换浏览器、
   无痕模式都能绕过，隐私模式下写入失败还会直接失效；它只防手滑重复提交。

7. **改过评论仓库后要重跑构建。** giscus 的评论数是 `tools/build-comment-counts.js`
   在构建时抓的（浏览器里跨域请求会被 CORS 拦），换 repo 不重跑会一直是 0。

---

## 七、自检

```bash
node forms/find-form-refs.js
```

按分类列出所有命中位置，key 做了脱敏（只显示前 8 位和后 4 位），可以直接贴给别人看。
输出里如果出现你没预期的文件，说明有人又加了一处表单，回去补本文件的清单。
