/*
 * 编辑器 DOM → Markdown（文章编辑器专用，见 editor/）。
 *
 * 输入是 contenteditable 的 DOM 节点（或一段 HTML 字符串），输出 Markdown 正文。
 * 没有依赖，浏览器里挂到 window.AnnieHtmlToMarkdown，Node 里可 require（需要
 * 自己传 DOM 节点，节点环境没有 document 时传字符串会原样返回）。
 *
 * 和站内 js/markdown.js 的关系：
 *   js/markdown.js 负责 Markdown → HTML（导入 .md 时用），这里负责反向。
 *   站内渲染器只认有限的几种语法，所以：
 *     · 下划线没有 Markdown 写法，输出内联 HTML <u>…</u>；
 *     · 删除线输出 <s>…</s>（站内渲染器不支持 ~~ 语法，输出 ~~ 会显示成字面量）；
 *     · 段落内换行输出 <br>（站内渲染器会把普通换行合并成一行）；
 *     · 正文文本不做反斜杠转义（站内渲染器不处理反斜杠转义，转了会出现可见的 \）。
 *   这些内联 HTML 在 CommonMark / GitHub 上同样有效，导出文件在别处也能正常显示。
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.AnnieHtmlToMarkdown = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    var BLOCK_TAGS = {
        P: 1, DIV: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1,
        BLOCKQUOTE: 1, UL: 1, OL: 1, PRE: 1, HR: 1, TABLE: 1, FIGURE: 1,
        SECTION: 1, ARTICLE: 1, HEADER: 1, FOOTER: 1
    };

    function isElement(node) {
        return Boolean(node) && node.nodeType === 1;
    }

    function tagOf(node) {
        return isElement(node) ? node.nodeName.toUpperCase() : '';
    }

    function isBlock(node) {
        return isElement(node) && Boolean(BLOCK_TAGS[tagOf(node)]);
    }

    function childrenOf(node) {
        return Array.prototype.slice.call(node.childNodes || []);
    }

    /* HTML 的空白折叠：源码里的换行、缩进按一个空格算；零宽空格去掉 */
    function collapse(text) {
        return String(text == null ? '' : text)
            .replace(/\u200b/g, '')
            .replace(/\u00a0/g, ' ')
            .replace(/[\t\n\r ]+/g, ' ');
    }

    /* 给行内标记加壳时把首尾空格留在壳外："** 粗 **" 这种写法不会被识别 */
    function wrapInline(inner, open, close) {
        var match = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner);
        if (!match || !match[2]) return inner;
        return match[1] + open + match[2] + close + match[3];
    }

    /* 正文纯文本按 HTML 实体转义：站内渲染器不处理反斜杠转义，但浏览器会解码实体。
       这样正文里手打的 # / * / 反引号 / [x](y) / <tag> 导出后仍按字面显示，不会被当成语法或 HTML。 */
    function escapeText(text) {
        return String(text == null ? '' : text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/`/g, '&#96;')
            .replace(/\*/g, '&#42;')
            .replace(/\[/g, '&#91;')
            .replace(/\]/g, '&#93;');
    }

    /* 段落行首的块级标记也要挡掉（- / + / 1. / # / ---），否则纯文本段落会被渲染成列表、标题或分割线 */
    function protectBlockStart(line) {
        if (!line || line.charAt(0) === '<') return line;
        var match;
        if ((match = /^(\s*)(#{1,6})(\s)/.exec(line))) {
            return match[1] + match[2].replace(/#/g, '&#35;') + match[3] + line.slice(match[0].length);
        }
        if (/^\s*-{3,}\s*$/.test(line)) return line.replace('-', '&#45;');
        if ((match = /^(\s*)([-+])(\s)/.exec(line))) {
            return match[1] + (match[2] === '-' ? '&#45;' : '&#43;') + match[3] + line.slice(match[0].length);
        }
        if ((match = /^(\s*)(\d+)([.)])\s/.exec(line))) {
            var number = match[2].split('').map(function (digit) { return '&#' + (48 + Number(digit)) + ';'; }).join('');
            return match[1] + number + match[3] + ' ' + line.slice(match[0].length);
        }
        return line;
    }

    function hasBlockChild(el) {
        return childrenOf(el).some(function (child) { return isBlock(child); });
    }

    function inlineChildren(el) {
        var out = '';
        childrenOf(el).forEach(function (child) { out += inlineNode(child); });
        return out;
    }

    /* 行内代码：内容里如果自带反引号，用更长的反引号围栏并补空格 */
    function codeSpan(text) {
        var value = String(text == null ? '' : text).replace(/\u200b/g, '').replace(/\n/g, ' ');
        if (!value) return '';
        var runs = value.match(/`+/g) || [];
        var longest = 0;
        runs.forEach(function (run) {
            if (run.length > longest) longest = run.length;
        });
        var fence = new Array(longest + 2).join('`');
        var pad = (/^`|`$/.test(value) || /^\s|\s$/.test(value)) ? ' ' : '';
        return fence + pad + value + pad + fence;
    }

    /* 链接文字里的 ] 会让 [文字](地址) 提前结束，用 HTML 实体躲过去（浏览器会显示成 ]） */
    function escapeLabel(text) {
        return String(text == null ? '' : text)
            .replace(/&/g, '&amp;')
            .replace(/\]/g, '&#93;')
            .replace(/"/g, '&quot;')
            .replace(/\r?\n/g, ' ');
    }

    /* 地址里的空格和括号会打断 Markdown 链接语法，换成百分号编码 */
    function encodeHref(href) {
        return String(href).trim()
            .replace(/ /g, '%20')
            .replace(/\(/g, '%28')
            .replace(/\)/g, '%29');
    }

    function escapeAttr(text) {
        return String(text == null ? '' : text)
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }

    /* 博客渲染 Markdown 的 [文字](https://…) 时会自动补 target/rel 和
       data-confirm-leave="域名"；自定义过确认框文案的链接（站点名不是域名，或者
       填了标题 / 说明）Markdown 语法表达不了，得输出内联 HTML <a>，站内渲染器
       会原样保留。没自定义的链接仍输出干净的 [文字](链接)。 */
    function defaultConfirmHost(href) {
        var matched = /^https?:\/\/([^\/?#]+)/i.exec(href);
        if (!matched) return '';
        return matched[1].replace(/^[^@]*@/, '').replace(/:\d+$/, '').replace(/^www\./i, '');
    }

    function anchorHtml(node, href, label) {
        var leave = String(node.getAttribute('data-confirm-leave') || '').trim();
        var title = String(node.getAttribute('data-confirm-title') || '').trim();
        var desc = String(node.getAttribute('data-confirm-desc') || '').trim();
        var customLeave = Boolean(leave) && leave !== defaultConfirmHost(href);
        if (!customLeave && !title && !desc) return '';
        var html = '<a href="' + escapeAttr(href) + '"';
        if (/^https?:\/\//i.test(href)) html += ' target="_blank" rel="noopener noreferrer"';
        if (leave) html += ' data-confirm-leave="' + escapeAttr(leave) + '"';
        if (title) html += ' data-confirm-title="' + escapeAttr(title) + '"';
        if (desc) html += ' data-confirm-desc="' + escapeAttr(desc) + '"';
        return html + '>' + label + '</a>';
    }

    /* 编辑器里拖动 / 手填过的图片宽度（px 或 %）；没有显式尺寸就返回空 */
    function imageWidthStyle(img) {
        var styleWidth = String((img.style && img.style.width) || '').trim();
        if (/^\d+(\.\d+)?(px|%)$/i.test(styleWidth)) return styleWidth;
        var attrWidth = String(img.getAttribute('width') || '').trim();
        if (/^\d+(\.\d+)?$/.test(attrWidth)) return attrWidth + 'px';
        return '';
    }

    /* 颜色统一成 #rrggbb（Chrome 的 style.color 会返回 rgb(...)），半透明保留 rgba(...) */
    function normalizeColor(value) {
        var text = String(value == null ? '' : value).trim();
        if (!text) return '';
        var match = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?\s*\)$/i.exec(text);
        if (match) {
            var alpha = match[4] === undefined ? 1 : parseFloat(match[4]);
            if (!isNaN(alpha) && alpha < 1) {
                return 'rgba(' + match[1] + ',' + match[2] + ',' + match[3] + ',' + alpha + ')';
            }
            return '#' + [1, 2, 3].map(function (index) {
                var n = Math.max(0, Math.min(255, parseInt(match[index], 10)));
                return (n < 16 ? '0' : '') + n.toString(16);
            }).join('');
        }
        if (/^#[0-9a-f]{3,8}$/i.test(text)) return text.toLowerCase();
        if (/^[a-z]+$/i.test(text)) return text.toLowerCase();
        return '';
    }

    /* 只导出编辑器支持的 4 种行内样式（颜色 / 高光 / 字号 / 字体），其它一律丢掉 */
    function spanStyleText(el) {
        if (!el.style) return '';
        var parts = [];
        var color = normalizeColor(el.style.color);
        if (color) parts.push('color:' + color);
        var background = normalizeColor(el.style.backgroundColor);
        if (background && background !== 'transparent' && background !== 'rgba(0,0,0,0)') {
            parts.push('background-color:' + background);
        }
        var size = String(el.style.fontSize || '').trim();
        if (/^\d+(\.\d+)?(px|em|rem|%)$/i.test(size)) parts.push('font-size:' + size);
        var family = String(el.style.fontFamily || '').trim();
        if (family && /^[a-zA-Z0-9\u4e00-\u9fff ,._'"-]+$/.test(family)) {
            parts.push('font-family:' + family.replace(/"/g, '&quot;'));
        }
        return parts.join(';');
    }

    /* 保留原始 HTML 用：figcaption、表格、带 class 的链接/区块编辑器表示不了，原样输出 */
    var RAW_BLOCK_TAGS = { FIGURE: 1, TABLE: 1, DETAILS: 1, SUMMARY: 1 };

    function hasPreservedAttrs(el) {
        if (!el || !el.attributes) return false;
        for (var i = 0; i < el.attributes.length; i++) {
            var name = String(el.attributes[i].name || '').toLowerCase();
            if (name === 'style' || name === 'class' || name === 'id' || name.indexOf('data-') === 0) return true;
        }
        return false;
    }

    function rawHtmlOf(el) {
        return String((el && el.outerHTML) || '').trim();
    }

    function hasUnsupportedSpanStyle(el) {
        if (!el || !el.style) return false;
        for (var i = 0; i < el.style.length; i++) {
            var prop = String(el.style[i] || '').toLowerCase();
            if (prop !== 'color' && prop !== 'background-color' && prop !== 'font-size' && prop !== 'font-family') return true;
        }
        return false;
    }

    function inlineNode(node) {
        if (!node) return '';
        if (node.nodeType === 3) return escapeText(collapse(node.nodeValue));
        if (!isElement(node)) return '';

        var tag = tagOf(node);
        switch (tag) {
            case 'BR':
                return '<br>';
            case 'SPAN': {
                if (hasPreservedAttrs(node) || hasUnsupportedSpanStyle(node)) return rawHtmlOf(node);
                var spanInner = inlineChildren(node);
                if (!spanInner.trim()) return '';
                var styleText = spanStyleText(node);
                return styleText ? wrapInline(spanInner, '<span style="' + styleText + '">', '</span>') : spanInner;
            }
            case 'STRONG':
            case 'B':
                return wrapInline(inlineChildren(node), '**', '**');
            case 'EM':
            case 'I':
                return wrapInline(inlineChildren(node), '*', '*');
            case 'U':
                return wrapInline(inlineChildren(node), '<u>', '</u>');
            case 'S':
            case 'STRIKE':
            case 'DEL':
                return wrapInline(inlineChildren(node), '<s>', '</s>');
            case 'CODE':
                return codeSpan(node.textContent);
            case 'A': {
                var href = node.getAttribute('href') || '';
                var label = inlineChildren(node).trim();
                if (!href) return label;
                if (hasPreservedAttrs(node)) return rawHtmlOf(node);
                if (!label) label = escapeLabel(href);
                var customAnchor = anchorHtml(node, href, label);
                if (customAnchor) return customAnchor;
                return '[' + label + '](' + encodeHref(href) + ')';
            }
            case 'IMG': {
                var src = node.getAttribute('src') || '';
                if (!src) return '';
                var alt = node.getAttribute('alt') || '';
                /* 调过尺寸的图片 Markdown 语法表达不了宽度，直接输出内联 HTML <img>；
                   站内渲染器对以 < 开头的行原样输出，行内也会原样保留标签。 */
                var imgWidth = imageWidthStyle(node);
                if (imgWidth) {
                    return '<img src="' + escapeAttr(src) + '" alt="' + escapeAttr(alt) +
                        '" style="width:' + imgWidth + '">';
                }
                return '![' + escapeLabel(alt) + '](' + encodeHref(src) + ')';
            }
            case 'SCRIPT':
            case 'STYLE':
                return '';
            default: {
                var rawInline = rawHtmlOf(node);
                return rawInline || inlineChildren(node);
            }
        }
    }

    /* 列表：按缩进嵌套。列表项里如果还有子列表，子列表直接接在父项下面 */
    function listToMarkdown(list, depth) {
        var ordered = tagOf(list) === 'OL';
        var startAttr = parseInt(list.getAttribute('start'), 10);
        var number = isNaN(startAttr) ? 1 : startAttr;
        var indent = new Array(depth + 1).join('  ');
        var lines = [];

        childrenOf(list).forEach(function (child) {
            if (tagOf(child) !== 'LI') return;

            var inlineParts = '';
            var nestedLines = [];
            childrenOf(child).forEach(function (part) {
                var tag = tagOf(part);
                if (tag === 'UL' || tag === 'OL') {
                    var nested = listToMarkdown(part, depth + 1);
                    if (nested) nestedLines.push(nested);
                } else if (tag === 'P' || tag === 'DIV') {
                    var piece = inlineChildren(part).trim();
                    if (piece) inlineParts += (inlineParts ? ' ' : '') + piece;
                } else {
                    inlineParts += inlineNode(part);
                }
            });

            var content = inlineParts.trim();
            if (!content && !nestedLines.length) return;

            var marker = ordered ? (number++) + '. ' : '- ';
            lines.push(indent + marker + content);
            nestedLines.forEach(function (nested) { lines.push(nested); });
        });

        return lines.join('\n');
    }

    function headingInlineContent(el) {
        if (!hasBlockChild(el)) return inlineChildren(el).replace(/\s+/g, ' ').trim();
        var parts = [];
        childrenOf(el).forEach(function (child) {
            if (isBlock(child)) {
                var piece = inlineChildren(child).trim();
                if (piece) parts.push(piece);
            } else {
                var inline = inlineNode(child);
                if (inline && inline.trim()) parts.push(inline.trim());
            }
        });
        return parts.join('<br>');
    }

    function convertBlock(el, out) {
        var tag = tagOf(el);

        if (tag === 'HR') {
            out.push('---');
            return;
        }

        /* figure / 表格 / details，以及带 class、id、style、data-* 的原生区块（如文章里的
           gated-link、自定义 figure），WYSIWYG 无法无损转成 Markdown，直接原样输出 HTML 行 */
        if (RAW_BLOCK_TAGS[tag] || ((tag === 'P' || tag === 'DIV' || tag === 'SECTION' || tag === 'ARTICLE' || tag === 'HEADER' || tag === 'FOOTER') && hasPreservedAttrs(el))) {
            var rawBlock = rawHtmlOf(el);
            if (rawBlock) out.push(rawBlock);
            return;
        }

        if (/^H[1-6]$/.test(tag)) {
            var heading = headingInlineContent(el);
            if (heading && !/^(<br>)+$/.test(heading)) {
                out.push(new Array(Number(tag.charAt(1)) + 1).join('#') + ' ' + heading);
            }
            return;
        }

        if (tag === 'UL' || tag === 'OL') {
            var list = listToMarkdown(el, 0);
            if (list) out.push(list);
            return;
        }

        if (tag === 'BLOCKQUOTE') {
            var inner = [];
            if (hasBlockChild(el)) collectBlocks(el, inner);
            else {
                var quoted = inlineChildren(el).trim();
                if (quoted) inner.push(quoted);
            }
            if (!inner.length) return;
            var body = inner.join('\n\n');
            out.push(body.split('\n').map(function (line) {
                return line ? '> ' + line : '>';
            }).join('\n'));
            return;
        }

        if (tag === 'PRE') {
            var code = String(el.textContent || '')
                .replace(/\r\n?/g, '\n')
                .replace(/^\n+/, '')
                .replace(/\n+$/, '');
            if (!code) return;
            var codeEl = el.querySelector ? el.querySelector('code') : null;
            var cls = (codeEl && codeEl.getAttribute('class')) || el.getAttribute('class') || '';
            var langMatch = /(?:language|lang)-([a-z0-9_+-]+)/i.exec(cls);
            var lang = langMatch ? langMatch[1] : '';
            var runs = code.match(/`+/g) || [];
            var longest = 0;
            runs.forEach(function (run) {
                if (run.length > longest) longest = run.length;
            });
            var fence = new Array(Math.max(3, longest + 1) + 1).join('`');
            out.push(fence + lang + '\n' + code + '\n' + fence);
            return;
        }

        if (tag === 'P' || tag === 'DIV' || tag === 'SECTION' || tag === 'ARTICLE' ||
            tag === 'HEADER' || tag === 'FOOTER' || tag === 'FIGURE' || tag === 'TABLE') {
            if (hasBlockChild(el)) {
                collectBlocks(el, out);
                return;
            }
            var line = inlineChildren(el).trim();
            // 空段落（Chrome 里按回车留下的 <div><br></div>）不输出
            if (line && !/^(<br>\s*)+$/.test(line)) out.push(protectBlockStart(line));
            return;
        }

        // 其它不认识的块：当容器继续拆
        collectBlocks(el, out);
    }

    /* 把一串兄弟节点拆成块：连续的行内节点合成一个段落，遇到块级节点先结算再转换 */
    function collectBlocks(parent, out) {
        var buffer = [];

        function flush() {
            if (!buffer.length) return;
            var line = '';
            buffer.forEach(function (node) { line += inlineNode(node); });
            line = line.replace(/^[ \t]+|[ \t]+$/g, '');
            if (line && !/^(<br>\s*)+$/.test(line)) out.push(protectBlockStart(line));
            buffer = [];
        }

        childrenOf(parent).forEach(function (child) {
            if (isBlock(child)) {
                flush();
                convertBlock(child, out);
            } else {
                buffer.push(child);
            }
        });
        flush();
    }

    function convert(input) {
        if (!input) return '';
        var root = input;

        if (typeof input === 'string') {
            if (typeof document === 'undefined') return input;
            root = document.createElement('div');
            root.innerHTML = input;
        }

        var blocks = [];
        collectBlocks(root, blocks);
        return blocks.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
    }

    return { convert: convert };
});
