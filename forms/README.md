# forms —— 表单、反馈、以及「会把东西送到原作者那儿」的全部位置

给拿到这套源码、准备另起一个站的人看。

这个目录**只有说明和一个扫描脚本**，没有可执行代码。真正在跑的表单还在原位——
纯静态站没有配置中心，把表单代码搬进子目录要改加载顺序、`build-site.js` 白名单、
`minify.js` 压缩目标，为「集中」付这个代价不值得，而且一改就是全站 404 的风险。
所以这里做的是**索引**：告诉你哪几处必须改、怎么删、删了会牵连什么。

---

## 一、30 秒接管清单（不做就会往 Annie 的邮箱投稿）

两处表单共用**同一把** Web3Forms access_key，收件箱是 Annie 的邮箱。
直接部署什么都不改，访客填的反馈和电影投稿都会发到她那儿。

| 必改 | 位置 | 搜索词 |
|---|---|---|
| 1 | `js/feedback-view.js` | `access_key`（反馈表单） |
| 2 | `project_subpage/blog/submission.html` | `access_key`（电影投稿表单） |
| 3 | `index.html`、`project_subpage/blog/contact.html` | `anniedv106@`（邮箱/联系方式） |

换 key 的做法：去 <https://web3forms.com> 用**你自己的**邮箱注册，新建表单拿到新 key，
替换上面两处 `value` 即可。两处要填同一把（同一个收件箱），也可以故意填两把不同的。

---

## 二、完整清单

`node forms/find-form-refs.js` 会把下面每一项的实际文件:行号打出来，行号会漂移，以脚本输出为准。

### A. 表单与 key（必看）

| 文件 | 作用 | 搜索词 |
|---|---|---|
| `js/feedback-view.js` | 站内反馈视图 `?view=feedback` 的表单标记与提交逻辑 | `access_key`、`api.web3forms.com` |
| `project_subpage/blog/submission.html` | 电影投稿表单（被 `movie/player.js` 的投稿浮窗用 iframe 打开；内嵌时上报高度、点空白处回传关闭） | `access_key`、`api.web3forms.com`、`is-embedded` |
| `movie/loader.js` | 电影模块启动器：index.html 只引这一行，首次进入电影页（`/movie/` 或 `/movie/01/`）才加载 `movie/player.css` 与 `movie/player.js` | `movie/player.js`、`movie/player.css` |
| `movie/player.js` | 电影模块（`/movie/`、每部影片 `/movie/<两位序号>/`）：播放器、片单、联系 / 投稿浮窗与视图标记（标记 / 样式 / 逻辑全在 `movie/`，主干不写电影内容） | `SUBMIT_PAGE`、`annie-movie-submission` |
| `js/script.js` | 反馈视图的按需注入、`?view=feedback` 路由、卡片「⋯」菜单里的入口；电影视图只做显隐切换（模块加载在 `movie/loader.js`） | `ensureFeedbackView`、`'feedback'` |
| `css/feedback-view.css` | 反馈视图与感谢页样式 | — |

两个表单都直接 POST 到 `https://api.web3forms.com/submit`，免费额度 250 提交/月（账号级，两处共享）。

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
| `annie-movie-submit-date` | 投稿每日一次 |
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
3. `project_subpage/blog/thanks.html` 可以一起删（投稿成功页），但注意反馈页也走
   `?view=thanks`，那是站内视图，不在这个文件里，别误删路由。

---

## 五、注意事项（都是踩过的）

1. **access_key 是公开凭据，别试图藏。** Web3Forms 官方 FAQ 原话：*"The Access Key is not
   a secret API Key. it can be Public"*。它只决定「投递到哪个邮箱」，不能读你的提交、不能
   进后台、不能改设置。混淆、构建时注入变量、塞进 JS —— 浏览器要读得到才能发出去，全是白费。

2. **别人下载源码换域名部署，仍能把数据投到 key 所属的邮箱。** 纯静态站没有服务端，
   这一层拦不住。现在两处表单各带一个 `source_origin` 隐藏字段（值 = `window.location.origin`），
   你自己站恒为 `https://annie106.github.io`；通知邮件里出现别的域名、或者是空的，
   就是别人家的页面。**它只能识别，不能阻止。**

3. **换 key 是有效的止血手段。** 克隆站是静态快照，key 固化在它下载那份 HTML 里。
   换新 key 重新发布，所有已部署的副本立刻失效。代价是改前端那两行 + 重新构建。

4. **Cloudflare Worker 代理那条路走不通，别再试。** `*.workers.dev` 在国内不可达。
   2026-12 试过一次：Worker 部署得了、环境变量也加得了，但国内访客打不开它，
   接上之后投稿整块失效，当天回滚。想挡克隆站只能走「换 key + `source_origin` 识别」这套。

5. **免费额度 250 提交/月，两个表单共享。** 超了服务端直接拒收，不排队。这是被利用时
   最先崩的地方。

6. **「每天一次」是 localStorage 限制，不是安全措施。** 清缓存、换浏览器、
   无痕模式都能绕过，它只防手滑重复提交。

7. **改过评论仓库后要重跑构建。** giscus 的评论数是 `tools/build-comment-counts.js`
   在构建时抓的（浏览器里跨域请求会被 CORS 拦），换 repo 不重跑会一直是 0。

---

## 六、自检

```bash
node forms/find-form-refs.js
```

按分类列出所有命中位置，key 做了脱敏（只显示前 8 位和后 4 位），可以直接贴给别人看。
输出里如果出现你没预期的文件，说明有人又加了一处表单，回去补本文件的清单。
