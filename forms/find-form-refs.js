#!/usr/bin/env node
'use strict';

/**
 * 扫描仓库里所有「会把数据或流量送到原作者那边」的位置。
 *
 * 用法：node forms/find-form-refs.js
 *
 * 只报需要动手改的配置：注释行、块注释、.md 文档里的提及一律跳过（那些只是说明，
 * 改了也没用）。图床这种几十处重复的只给数量 + 前几个示例，不逐条铺开。
 * access_key 已脱敏（只留前 8 位 + 后 4 位），输出可以直接贴给别人。
 *
 * 换了一套源码之后跑一次：清单里的文件应该在输出里全都有；如果冒出你没预期的
 * 文件，说明有人新加了一处表单，回去补 forms/README.md 的清单。
 *
 * 排除的目录：node_modules、dist、.git、.workbuddy（备份）、forms（本脚本自己）、
 * archive（归档，不发布）、以及 fonts/images/music（二进制资源）。
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SKIP_DIRS = new Set([
    'node_modules', 'dist', '.git', '.workbuddy', 'forms',
    'archive', 'fonts', 'images', 'music'
]);
/* 不收 .md：文档里提到关键词是正常的，不是要改的地方 */
const EXTS = new Set(['.html', '.js', '.css', '.json', '.yml', '.yaml']);

const RULES = [
    {
        title: 'A. 表单端点与 key  —— 不换就会把投稿寄到原作者邮箱',
        items: [
            { re: /api\.web3forms\.com/, label: '提交地址' },
            { re: /access_key/, label: 'access_key' },
            { re: /ORIGINAL_KEY\s*=/, label: '原始 key 常量（换 key 时别改它）' },
            { re: /ORIGINAL_ORIGIN\s*=/, label: '原始站点域名（换域名才改）' },
            { re: /source_origin/, label: '来源识别字段' }
        ]
    },
    {
        title: 'B. 联系方式  —— 换成自己的',
        items: [
            { re: /anniedv106@[a-z0-9.]*/i, label: '邮箱' },
            { re: /mailto:[^\s"']*@/i, label: 'mailto' }
        ]
    },
    {
        title: 'C. 其他第三方服务  —— 不改就还是别人的账号',
        items: [
            { re: /wj\.qq\.com/, label: '腾讯问卷' },
            { re: /giscus\.app/, label: 'giscus 接口' },
            { re: /dataset\.repo\s*=/, label: 'giscus 仓库' },
            { re: /repoId|categoryId/, label: 'giscus 标识' },
            { re: /api\.ip\.sb/, label: 'IP 查询' },
            /* 图床太多，逐条列出来只会淹掉别的 */
            { re: /picgocloud\.com/, label: '图床（大量）', aggregate: true }
        ]
    },
    {
        title: 'D. 提交限制的 localStorage 键  —— 删功能时顺手清理',
        items: [
            { re: /annie-feedback-daily-count|annie-movie-submit-date|annie-editor-submit-date/, label: '每日限制' }
        ]
    }
];

function walk(dir) {
    const out = [];
    let entries;
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
        return out;
    }
    for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (SKIP_DIRS.has(entry.name)) continue;
            out.push.apply(out, walk(full));
        } else if (EXTS.has(path.extname(entry.name).toLowerCase())) {
            out.push(full);
        }
    }
    return out;
}

/* 注释行不算「要改的地方」。逐行跑一个最小状态机处理跨行 HTML / JS 块注释。 */
function commentFlags(lines) {
    const flags = new Array(lines.length).fill(false);
    let inHtml = false;
    let inBlock = false;
    for (let i = 0; i < lines.length; i++) {
        const text = lines[i].trim();
        if (inHtml) {
            flags[i] = true;
            if (text.indexOf('-->') !== -1) inHtml = false;
            continue;
        }
        if (inBlock) {
            flags[i] = true;
            if (text.indexOf('*/') !== -1) inBlock = false;
            continue;
        }
        if (text.indexOf('<!--') === 0) {
            flags[i] = true;
            if (text.indexOf('-->') === -1) inHtml = true;
            continue;
        }
        if (text.indexOf('/*') === 0) {
            flags[i] = true;
            if (text.indexOf('*/') === -1) inBlock = true;
            continue;
        }
        if (text.indexOf('//') === 0 || text.indexOf('*') === 0) {
            flags[i] = true;
        }
    }
    return flags;
}

/* 脱敏：uuid 形态的 key 只留头尾，避免把凭据抄进聊天记录或 issue */
function mask(text) {
    return text.replace(
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
        function (match) { return match.slice(0, 8) + '…' + match.slice(-4); }
    );
}

function tidy(text) {
    const one = mask(text.replace(/\s+/g, ' ').trim());
    return one.length > 105 ? one.slice(0, 105) + '…' : one;
}

const files = walk(ROOT).sort();
const source = new Map();
for (const file of files) {
    let text = '';
    try {
        text = fs.readFileSync(file, 'utf8');
    } catch (e) {
        continue;
    }
    const lines = text.split(/\r?\n/);
    source.set(file, { lines: lines, comments: commentFlags(lines) });
}

let total = 0;
const touched = new Set();

for (const rule of RULES) {
    const hits = [];
    const aggregates = [];

    for (const item of rule.items) {
        const bucket = [];
        for (const [file, data] of source) {
            data.lines.forEach(function (line, index) {
                if (data.comments[index]) return;
                if (!item.re.test(line)) return;
                bucket.push({
                    file: path.relative(ROOT, file).replace(/\\/g, '/'),
                    line: index + 1,
                    text: tidy(line)
                });
            });
        }
        if (!bucket.length) continue;

        if (item.aggregate) {
            aggregates.push({ label: item.label, bucket: bucket });
            continue;
        }
        bucket.forEach(function (hit) {
            hits.push({ file: hit.file, line: hit.line, label: item.label, text: hit.text });
        });
    }

    if (!hits.length && !aggregates.length) continue;
    console.log('\n' + rule.title);

    hits
        .sort(function (a, b) {
            return a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line;
        })
        .forEach(function (hit) {
            console.log('  ' + hit.file + ':' + hit.line + '  [' + hit.label + ']  ' + hit.text);
            touched.add(hit.file);
            total++;
        });

    aggregates.forEach(function (group) {
        const where = group.bucket.slice(0, 3).map(function (hit) {
            return hit.file + ':' + hit.line;
        });
        group.bucket.forEach(function (hit) { touched.add(hit.file); });
        console.log('  [' + group.label + '] 共 ' + group.bucket.length + ' 处，例：' +
            where.join('、') + (group.bucket.length > 3 ? ' …' : ''));
        total += group.bucket.length;
    });
}

console.log('\n共 ' + total + ' 处命中，涉及 ' + touched.size + ' 个文件。');
if (!total) {
    console.log('一处都没扫到 —— 不对劲。确认是在仓库根目录跑的（node forms/find-form-refs.js）。');
    process.exitCode = 1;
}
