/**
 * 反馈视图（?view=feedback）+ 提交成功视图（?view=thanks）
 *
 * 这两块原来是写死在 index.html 里的站内视图，表单逻辑在 js/script.js、
 * 样式在 css/style.css，首屏无论用不用都跟着下载。现在拆成独立资源：
 *
 *   js/feedback-view.js   ← 本文件（视图标记 + 表单交互）
 *   css/feedback-view.css ← 两段样式
 *
 * 由 js/script.js 的 ensureFeedbackView() 在用户真正进入 feedback / thanks
 * 视图时才注入，首屏不加载。标记放在模板字符串里而不是单独一个 .html：
 * 站点要能在 file:// 下双击打开，fetch 一个片段在本地是打不开的。
 *
 * 对外只暴露 window.AnnieFeedbackView：
 *   mount(options)            插入标记并绑定事件（只会执行一次）
 *   isMounted()               是否已经挂上
 *   setContext(id, title)     更新「这条反馈针对哪篇文章」
 *   startThanksCountdown()    感谢页 3 秒倒计时
 *   stopThanksCountdown()     离开感谢页时停掉倒计时
 *
 * options 由 script.js 传入：
 *   { context, goHome, showToast, siteBaseUrl }
 * 不要在别的文件里直接操作这里的 DOM —— 视图可能还没加载。
 */
(function () {
    'use strict';

    /* ==================== 视图标记 ==================== */
    /* 和原来 index.html 里的结构逐字一致，只去掉外层缩进。
       顺序也保持原样：反馈 → 评论 → 感谢，插入时按这个顺序拼回去。 */
    var FEEDBACK_HTML = `<!-- ==================== 问题反馈视图 ==================== -->
<!-- 文章页底部「问题反馈」、卡片「⋯」菜单、文章不可用页的入口都切到这里，
     不再跳原来的 project_subpage/blog/feedback.html（那个文件已归档到 archive/）。
     标题版式直接复用「最近折腾」那套 .tweaks-eyebrow / .tweaks-title /
     .tweaks-lead，两页看起来是同一层级的站内页。
     文章信息走地址栏的 fa / ft 带进来（fa=文章 id，ft=标题）：
     不能复用 ?article=，那个参数的含义是「直接打开这篇文章」，
     init() 会先按它进文章视图。 -->
<div id="view-feedback" class="view feedback-view" style="display:none;">
    <header class="feedback-hero">
        <p class="tweaks-eyebrow">// FEEDBACK</p>
        <h1 class="tweaks-title">问题反馈</h1>
        <p class="tweaks-lead">文章读着别扭、排版串了、某个功能不好用，都可以写在这里。你的意见会帮助这个博客变得更好。</p>
    </header>

    <div class="feedback-body">
        <div class="article-context-card" id="feedbackArticleCard" hidden>
            <i class="ri-article-line" aria-hidden="true"></i>
            <div>
                <span class="label">反馈的文章：</span>
                <span class="article-title" id="feedbackArticleTitle"></span>
            </div>
        </div>

        <div class="notice-card">
            <p>反馈后请耐心等待，我们会处理你的反馈。</p>
            <p class="disclaimer">
                提交的数据会被保留。你的信息会在第三方服务商中保留 30 天，请勿在表单中填写密码或其他敏感信息。
            </p>
        </div>

        <!-- 原生表单提交：web3forms 收下后把整页带到 ?view=thanks。
             redirect 值由本文件的 bind() 补成绝对地址（web3forms 只认绝对 https）。 -->
        <!-- access_key 统一从 js/forms-config.js 读（换 key 只改那一处）；这里不再写死 value：
             脚本没加载 / 配置缺失时字段为空，提交会被 web3forms 拒收，访客数据不会外流。
             被人换域名部署、还挂着原 key 时，AnnieForms.isBlocked() 会直接禁止提交。
             ⚠️ 别改回 Cloudflare Worker 代理：workers.dev 在国内不可达，试过，投稿
                会整块失效。想要服务端校验来源只能换掉整个收件服务，见 forms/README.md。 -->
        <form class="feedback-form" id="feedbackForm" action="https://api.web3forms.com/submit" method="POST">
            <input type="hidden" name="access_key">
            <input type="hidden" name="source_origin" value="">
            <!-- 蜜罐（honeypot）：真人看不见，脚本会顺手勾上。web3forms 收到
                 勾选过的请求直接丢弃。access_key 天生是公开的，前端限流只能
                 防君子，这一行才是挡批量提交的。别加 tabindex 之外的可用性
                 改动，也别让它变成 visible —— 被脚本跳过就失效了。 -->
            <input type="checkbox" name="botcheck" style="display:none" tabindex="-1" autocomplete="off" aria-hidden="true">
            <input type="hidden" name="redirect" value="index.html?view=thanks">
            <input type="hidden" name="subject" value="博客问题反馈">
            <input type="hidden" name="from_name" value="Annie 的博客">

            <!-- 自动填充的文章信息 -->
            <input type="hidden" name="article_id" id="feedbackArticleId" value="">
            <input type="hidden" name="article_title" id="feedbackArticleTitleInput" value="">

            <!-- ① 反馈类型：必选 -->
            <div class="field">
                <span class="field-label" id="feedbackTypeLabel"><span class="required-star" aria-hidden="true">*</span>反馈类型<span class="required">（必选）</span></span>
                <div class="radio-group" role="radiogroup" aria-labelledby="feedbackTypeLabel">
                    <label><input type="radio" name="type" value="文章问题" required><span>文章问题</span></label>
                    <label><input type="radio" name="type" value="Bug反馈"><span>Bug 反馈</span></label>
                    <label><input type="radio" name="type" value="功能建议"><span>功能建议</span></label>
                    <label><input type="radio" name="type" value="排版样式"><span>排版样式</span></label>
                    <label><input type="radio" name="type" value="其他" id="feedbackTypeOther"><span>其他</span></label>
                </div>
                <div class="other-input" id="feedbackTypeOtherBox">
                    <input type="text" name="type_other" id="feedbackTypeOtherText" placeholder="请简要说明具体类型">
                </div>
            </div>

            <!-- ② 整体评价：必选 -->
            <div class="field">
                <span class="field-label" id="feedbackRatingLabel"><span class="required-star" aria-hidden="true">*</span>整体评价<span class="required">（必选）</span></span>
                <div class="rating-group" role="radiogroup" aria-labelledby="feedbackRatingLabel">
                    <label><input type="radio" name="rating" value="1" required><span>1</span></label>
                    <label><input type="radio" name="rating" value="2"><span>2</span></label>
                    <label><input type="radio" name="rating" value="3"><span>3</span></label>
                    <label><input type="radio" name="rating" value="4"><span>4</span></label>
                    <label><input type="radio" name="rating" value="5"><span>5</span></label>
                </div>
                <p class="rating-hint">1 表示不满意，5 表示很满意</p>
            </div>

            <!-- ③ 反馈内容：必填 -->
            <div class="form-field">
                <label for="feedbackMessage"><span class="required-star" aria-hidden="true">*</span>反馈内容<span class="required">（必填）</span></label>
                <textarea
                    id="feedbackMessage"
                    name="message"
                    rows="6"
                    placeholder="请描述你的建议或遇到的问题"
                    required
                ></textarea>
            </div>

            <!-- ④ 是否允许联系 -->
            <div class="field">
                <span class="field-label" id="feedbackContactAllowedLabel"><span class="required-star" aria-hidden="true">*</span>是否允许我们联系你<span class="required">（必选）</span></span>
                <div class="radio-group" role="radiogroup" aria-labelledby="feedbackContactAllowedLabel">
                    <label><input type="radio" name="contact_allowed" value="允许" id="feedbackContactYes"><span>允许</span></label>
                    <label><input type="radio" name="contact_allowed" value="不允许" id="feedbackContactNo" checked><span>不允许</span></label>
                </div>
                <p class="rating-hint">选择「允许」后需留下联系方式，方便我们回复你</p>

                <!-- 选择「允许」时才出现 -->
                <div class="contact-input" id="feedbackContactBox">
                    <div class="field">
                        <span class="field-label" id="feedbackContactTypeLabel"><span class="required-star" aria-hidden="true">*</span>联系方式类型<span class="required">（必选）</span></span>
                        <div class="radio-group" role="radiogroup" aria-labelledby="feedbackContactTypeLabel">
                            <label><input type="radio" name="contact_type" value="微信" id="feedbackContactWechat"><span>微信</span></label>
                            <label><input type="radio" name="contact_type" value="邮箱" id="feedbackContactEmail"><span>邮箱</span></label>
                        </div>
                    </div>

                    <div class="field">
                        <label class="field-label" for="feedbackContactValue"><span class="required-star" aria-hidden="true">*</span><span class="contact-value-label-text" id="feedbackContactValueLabel">你的联系方式</span><span class="required">（必填）</span></label>
                        <input
                            type="text"
                            id="feedbackContactValue"
                            name="contact_value"
                            placeholder="请先选择联系方式类型"
                            autocomplete="off"
                            disabled
                        >
                    </div>
                </div>
            </div>

            <!-- ⑤ 同意声明：必填 -->
            <label class="agree-checkbox" for="feedbackAgree">
                <input type="checkbox" id="feedbackAgree" name="consent" value="同意" required>
                <svg viewBox="0 0 64 64" aria-hidden="true">
                    <rect class="box" x="6" y="6" width="52" height="52" rx="8" ry="8"></rect>
                    <path class="check" d="M 18 33 L 28 43 L 46 22"></path>
                </svg>
                <span class="checkbox-text">我已阅读并同意上述说明</span>
            </label>

            <div class="action-row">
                <button class="btn-primary" id="feedbackSubmit" type="submit" disabled>
                    提交反馈
                    <i class="ri-send-plane-line" aria-hidden="true"></i>
                </button>
                <button class="btn-ghost" id="feedbackCancel" type="button">返回首页</button>
            </div>

            <p class="submit-hint" id="feedbackSubmitHint">请填写必填项后提交</p>
        </form>
    </div>
</div>`;

    var THANKS_HTML = `<!-- ==================== 反馈提交成功视图 ==================== -->
<!-- web3forms 的 redirect 是一次真实的页面加载，会带着 ?view=thanks
     重新进站点，所以 init() 必须能直接打开这个视图。
     倒计时结束回首页，并在顶部弹一条「反馈已提交」的提示。 -->
<div id="view-thanks" class="view thanks-view" style="display:none;">
    <div class="thanks-page">
        <div class="thanks-icon"><i class="ri-check-line" aria-hidden="true"></i></div>
        <h1>感谢你的反馈</h1>
        <p>你的意见已提交，会用于改进这个博客。<br>页面会在倒计时结束后自动返回首页。</p>
        <p class="redirect-countdown" id="thanksCountdown" role="status" aria-live="polite">3 秒后自动返回首页</p>
    </div>
</div>`;

    /* ==================== 状态 ==================== */
    var mounted = false;
    var options = {
        context: { id: '', title: '' },
        goHome: null,
        showToast: null,
        siteBaseUrl: '',
    };
    var feedbackContext = { id: '', title: '' };
    var thanksCountdownTimer = null;
    var els = null;

    // 每天可提交的次数
    var FEEDBACK_DAILY_LIMIT = 1;
    var FEEDBACK_DAILY_COUNT_KEY = 'annie-feedback-daily-count';

    function $(sel) { return document.querySelector(sel); }

    /* 表单配置（js/forms-config.js）：key 缺失，或还挂着原 key 却不在原站点 → 禁止提交任何数据 */
    function getFormsBlock() {
        if (!window.AnnieForms || typeof window.AnnieForms.isBlocked !== 'function') {
            return { blocked: true, text: '表单配置缺失：请检查 js/forms-config.js 是否已加载。' };
        }
        return window.AnnieForms.isBlocked();
    }

    function getLocalDateKey() {
        var now = new Date();
        var month = String(now.getMonth() + 1).padStart(2, '0');
        var day = String(now.getDate()).padStart(2, '0');
        return now.getFullYear() + '-' + month + '-' + day;
    }

    function getFeedbackDailyCount() {
        var saved = window.localStorage.getItem(FEEDBACK_DAILY_COUNT_KEY);
        if (!saved) return 0;
        var record = JSON.parse(saved);
        if (!record || record.date !== getLocalDateKey()) return 0;
        if (!Number.isInteger(record.count) || record.count < 0) {
            throw new Error('反馈提交次数记录无效');
        }
        return record.count;
    }

    function saveFeedbackDailyCount(count) {
        window.localStorage.setItem(FEEDBACK_DAILY_COUNT_KEY, JSON.stringify({
            date: getLocalDateKey(),
            count: count,
        }));
    }

    /* 把「这次反馈针对哪篇文章」写进表单的隐藏字段和顶部卡片。
       没有文章（比如直接从地址栏打开反馈页）时整张卡片收起来。 */
    function setContext(id, title) {
        var nextId = id === undefined || id === null ? '' : String(id);
        var nextTitle = title ? String(title) : '';
        feedbackContext = { id: nextId, title: nextTitle };
        if (!mounted) return;
        if (els.articleIdInput) els.articleIdInput.value = nextId;
        if (els.articleTitleInput) els.articleTitleInput.value = nextTitle;
        if (els.articleCard && els.articleTitle) {
            els.articleCard.hidden = !nextTitle;
            els.articleTitle.textContent = nextTitle;
        }
    }

    /* ============================================================
       一句话 checkValidity() 就能把所有必填校验做完：
       浏览器会检查表单里所有带 required 的字段，
       单选组只要组里有一个 required，整组都算必填。
       ============================================================ */
    function updateFeedbackSubmitState() {
        if (!els.form || !els.submit) return;
        var block = getFormsBlock();
        if (block.blocked) {
            els.submit.disabled = true;
            if (els.submitHint) els.submitHint.textContent = block.text;
            return;
        }
        var ok = els.form.checkValidity();
        var count;
        try {
            count = getFeedbackDailyCount();
        } catch (error) {
            els.submit.disabled = true;
            if (els.submitHint) {
                els.submitHint.textContent = '无法读取每日反馈次数，请检查浏览器存储设置后重试';
            }
            return;
        }
        var remaining = Math.max(0, FEEDBACK_DAILY_LIMIT - count);
        els.submit.disabled = !ok || remaining === 0;
        if (els.submitHint) {
            if (remaining === 0) {
                els.submitHint.textContent = '今日反馈次数已达上限';
            } else {
                els.submitHint.textContent = ok
                    ? '信息已填写完整，可以提交'
                    : '请填写必填项后提交';
            }
        }
    }

    function isFeedbackContactAllowed() {
        if (!els.form) return false;
        var checked = els.form.querySelector('input[name="contact_allowed"]:checked');
        return !!checked && checked.value === '允许';
    }

    /* 只有在「允许联系」时才展开联系方式，并同步切换必填状态：
       隐藏的输入框如果还挂着 required，表单永远提交不了。 */
    function updateFeedbackContactField() {
        if (!els.contactBox) return;
        var allowed = isFeedbackContactAllowed();
        els.contactBox.classList.toggle('visible', allowed);
        if (allowed) {
            if (els.contactTypeRadios[0]) els.contactTypeRadios[0].required = true;
            return;
        }
        els.contactTypeRadios.forEach(function (radio) {
            radio.required = false;
            radio.checked = false;
        });
        if (els.contactValue) {
            els.contactValue.required = false;
            els.contactValue.disabled = true;
            els.contactValue.type = 'text';
            els.contactValue.placeholder = '请先选择联系方式类型';
            els.contactValue.value = '';
        }
        if (els.contactValueLabel) els.contactValueLabel.textContent = '你的联系方式';
    }

    /* 感谢页倒计时：结束后回首页，返回键不会再把用户带回感谢页 */
    function startThanksCountdown() {
        stopThanksCountdown();
        if (!els || !els.countdown) return;
        var secondsLeft = 3;
        els.countdown.textContent = secondsLeft + ' 秒后自动返回首页';
        thanksCountdownTimer = window.setInterval(function () {
            secondsLeft -= 1;
            if (secondsLeft > 0) {
                els.countdown.textContent = secondsLeft + ' 秒后自动返回首页';
                return;
            }
            stopThanksCountdown();
            // goHome() 会把当前这条历史记录改写成首页
            if (typeof options.goHome === 'function') options.goHome();
            if (typeof options.showToast === 'function') {
                options.showToast('反馈已提交，谢谢！');
            }
        }, 1000);
    }

    function stopThanksCountdown() {
        if (thanksCountdownTimer) {
            window.clearInterval(thanksCountdownTimer);
            thanksCountdownTimer = null;
        }
    }

    /* 表单提交前的最后一道闸：表单本身合法、今天还没用完额度。
       正常提交（浏览器接管后整页跳到 thanks）走不到这里，只有超限 / 存储
       异常时才拦下来，所以这里只处理「不让提交」的情况。 */
    function guardSubmit(event) {
        var block = getFormsBlock();
        if (block.blocked) {
            event.preventDefault();
            updateFeedbackSubmitState();
            return;
        }
        if (!els.form || !els.form.checkValidity()) {
            event.preventDefault();
            updateFeedbackSubmitState();
            return;
        }
        var count;
        try {
            count = getFeedbackDailyCount();
            if (count >= FEEDBACK_DAILY_LIMIT) {
                event.preventDefault();
                updateFeedbackSubmitState();
                return;
            }
            saveFeedbackDailyCount(count + 1);
        } catch (error) {
            event.preventDefault();
            if (els.submitHint) {
                els.submitHint.textContent = '无法保存每日反馈次数，请检查浏览器存储设置后重试';
            }
            if (els.submit) els.submit.disabled = true;
            return;
        }
        if (els.submit) {
            els.submit.classList.add('loading');
            els.submit.disabled = true;
        }
        if (els.submitHint) {
            els.submitHint.textContent = '正在提交……';
        }
    }

    /* 事件绑定：只在 mount 时做一次 */
    function bind() {
        var form = els.form;
        if (!form) return;

        /* key 与提交地址统一从 js/forms-config.js 读（换 key 只改那一处） */
        if (window.AnnieForms && typeof window.AnnieForms.applyToForm === 'function') {
            window.AnnieForms.applyToForm(form);
        }

        /* 提交成功后的落点（绝对地址；file:// 预览时 web3forms 会拦跳转，干脆不带）。
           必须用站点根拼，不能用当前地址：反馈页可能是在 /posts/<id>/ 上打开的。 */
        var redirectField = form.querySelector('input[name="redirect"]');
        if (redirectField) {
            if (/^https?:$/.test(window.location.protocol)) {
                var base = options.siteBaseUrl || (new URL('./', window.location.href)).href;
                redirectField.value = new URL('index.html?view=thanks', base).href;
            } else {
                redirectField.remove();
            }
        }

        /* 来源识别：真站恒为 https://annie106.github.io。克隆站上这个值会变成它的
           域名，邮件正文里一眼能看出来；它删掉这段脚本就是空值，同样值得警惕。 */
        var originField = form.querySelector('input[name="source_origin"]');
        if (originField) originField.value = window.location.origin;

        /* 选到「其他」时，把补充说明框显出来并设为必填；
           切走时清空，别把上一条说明残留在表单里 */
        form.querySelectorAll('input[name="type"]').forEach(function (radio) {
            radio.addEventListener('change', function () {
                if (!els.typeOther || !els.typeOtherBox || !els.typeOtherText) return;
                if (els.typeOther.checked) {
                    els.typeOtherBox.classList.add('visible');
                    els.typeOtherText.required = true;
                    els.typeOtherText.focus();
                } else {
                    els.typeOtherBox.classList.remove('visible');
                    els.typeOtherText.required = false;
                    els.typeOtherText.value = '';
                }
                updateFeedbackSubmitState();
            });
        });

        els.contactRadios.forEach(function (radio) {
            radio.addEventListener('change', function () {
                updateFeedbackContactField();
                updateFeedbackSubmitState();
            });
        });

        // 微信 / 邮箱 切换时改输入框类型、占位文案和字段名
        els.contactTypeRadios.forEach(function (radio) {
            radio.addEventListener('change', function () {
                if (!els.contactValue) return;
                els.contactValue.disabled = false;
                els.contactValue.required = true;
                if (radio.value === '邮箱') {
                    els.contactValue.type = 'email';
                    els.contactValue.placeholder = '请输入你的邮箱地址';
                    if (els.contactValueLabel) els.contactValueLabel.textContent = '你的邮箱地址';
                } else {
                    els.contactValue.type = 'text';
                    els.contactValue.placeholder = '请输入你的微信号';
                    if (els.contactValueLabel) els.contactValueLabel.textContent = '你的微信号';
                }
                els.contactValue.value = '';
                updateFeedbackSubmitState();
            });
        });

        form.addEventListener('input', updateFeedbackSubmitState);
        form.addEventListener('change', updateFeedbackSubmitState);
        form.addEventListener('submit', guardSubmit);

        if (els.cancel) {
            els.cancel.addEventListener('click', function () {
                if (typeof options.goHome === 'function') options.goHome();
            });
        }
    }

    function queryEls() {
        var form = $('#feedbackForm');
        return {
            form: form,
            articleCard: $('#feedbackArticleCard'),
            articleTitle: $('#feedbackArticleTitle'),
            articleIdInput: $('#feedbackArticleId'),
            articleTitleInput: $('#feedbackArticleTitleInput'),
            typeOther: $('#feedbackTypeOther'),
            typeOtherBox: $('#feedbackTypeOtherBox'),
            typeOtherText: $('#feedbackTypeOtherText'),
            submit: $('#feedbackSubmit'),
            submitHint: $('#feedbackSubmitHint'),
            cancel: $('#feedbackCancel'),
            contactBox: $('#feedbackContactBox'),
            contactValue: $('#feedbackContactValue'),
            contactValueLabel: $('#feedbackContactValueLabel'),
            contactRadios: form ? form.querySelectorAll('input[name="contact_allowed"]') : [],
            contactTypeRadios: form ? form.querySelectorAll('input[name="contact_type"]') : [],
            countdown: $('#thanksCountdown'),
        };
    }

    /* 挂载：插标记 → 取元素 → 绑事件 → 回过一次上下文和表单状态。
       只会执行一次；重复调用直接返回。 */
    function mount(opts) {
        if (mounted) return;
        if (opts) {
            if (opts.context) feedbackContext = opts.context;
            if (typeof opts.goHome === 'function') options.goHome = opts.goHome;
            if (typeof opts.showToast === 'function') options.showToast = opts.showToast;
            if (opts.siteBaseUrl) options.siteBaseUrl = opts.siteBaseUrl;
        }

        var commentsView = document.getElementById('view-comments');
        var app = document.getElementById('app');
        if (commentsView) {
            commentsView.insertAdjacentHTML('beforebegin', FEEDBACK_HTML);
            commentsView.insertAdjacentHTML('afterend', THANKS_HTML);
        } else if (app) {
            app.insertAdjacentHTML('beforeend', FEEDBACK_HTML + THANKS_HTML);
        } else {
            throw new Error('找不到可以挂载反馈视图的容器');
        }

        els = queryEls();
        mounted = true;
        bind();

        setContext(feedbackContext.id, feedbackContext.title);
        updateFeedbackContactField();
        updateFeedbackSubmitState();
    }

    window.AnnieFeedbackView = {
        mount: mount,
        isMounted: function () { return mounted; },
        setContext: setContext,
        startThanksCountdown: startThanksCountdown,
        stopThanksCountdown: stopThanksCountdown,
    };
})();
