/*
 * 表单配置（反馈 / 电影投稿 / 编辑器「提交文章」共用一份）
 * ---------------------------------------------------------------------------
 * 站点里所有会往 Web3Forms 提交数据的地方，都从这里读 access_key：
 *   · 反馈表单        js/feedback-view.js（站内 ?view=feedback）
 *   · 电影投稿        project_subpage/blog/submission.html
 *   · 提交文章        editor/editor.js（文章编辑器底部的「提交文章」按钮）
 *
 * ★ 换收件邮箱 / 换 key：只改下面 access_key 这一行（新 key 去 https://web3forms.com
 *   用你自己的邮箱注册一个表单就能拿到）。三处同时生效，不用去各页面改。
 *
 * ★ ORIGINAL_KEY / ORIGINAL_ORIGIN：只用来识别「拿了这套源码、却没换 key 就部署到
 *   别的域名」的页面 —— 还挂着这把原始 key、但站点不是 https://annie106.github.io 时，
 *   三个表单都会禁止提交任何数据（提示「你当前使用的key不是你自己的」）。
 *   换 key 时**不要改这两行**；只有把整个站搬到新域名（仍用自己的原 key）时才改
 *   ORIGINAL_ORIGIN。换成自己的 key 后此项检测自动放行。
 *
 * 删掉全部提交功能时，这个文件可以一起删（记得去掉 index.html 里引它的那一行，
 * 以及 editor/index.html、submission.html 里的 <script src="...forms-config.js">）。详见 forms/README.md。
 */
(function () {
    'use strict';

    /* Annie 的原始收件 key 与站点地址：检测「key 没换」用，换 key 时别动它们 */
    var ORIGINAL_KEY = '14cc0dde-c616-4604-a802-84686ae0c843';
    var ORIGINAL_ORIGIN = 'https://annie106.github.io';

    /* ★ 换 key 只改这一处 */
    window.ANNIE_FORMS_CONFIG = {
        access_key: ORIGINAL_KEY,
        web3forms_url: 'https://api.web3forms.com/submit'
    };

    window.AnnieForms = {
        /* ---- 禁止提交时的提示文案 ---- */
        BLOCKED_TEXT: '你当前使用的key不是你自己的，已禁止提交任何数据。',
        MISSING_TEXT: '表单配置缺失：请在 js/forms-config.js 里填写 access_key。',

        /* ---- 读配置（脚本没加载时返回空对象） ---- */
        getConfig: function () {
            return window.ANNIE_FORMS_CONFIG || {};
        },

        /* ---- 是否禁止提交 ----
           返回 { blocked: true/false, text }：
           · 配置缺失（key 为空）→ 禁止
           · 仍在使用原始 key，但当前站点不是原始站点 → 禁止（防止克隆站把访客投稿寄到原主邮箱）
           · 换成自己的 key 后，任何域名都放行；原站点用原 key 正常放行 */
        isBlocked: function () {
            var cfg = window.ANNIE_FORMS_CONFIG || {};
            var key = String(cfg.access_key || '').trim();
            if (!key) return { blocked: true, text: this.MISSING_TEXT };
            var origin = String(window.location.origin || '');
            if (key === ORIGINAL_KEY && origin !== ORIGINAL_ORIGIN) {
                return { blocked: true, text: this.BLOCKED_TEXT };
            }
            return { blocked: false, text: '' };
        },

        /* ---- 把配置写进表单：access_key 隐藏字段 + 提交地址 ---- */
        applyToForm: function (form) {
            if (!form) return;
            var cfg = window.ANNIE_FORMS_CONFIG || {};
            var keyField = form.querySelector('input[name="access_key"]');
            if (keyField) keyField.value = cfg.access_key || '';
            if (cfg.web3forms_url) form.setAttribute('action', cfg.web3forms_url);
        }
    };
})();
