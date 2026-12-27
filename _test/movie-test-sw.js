/* 加载测试页专用的 Service Worker：只在 /_test/ 作用域内拦截 mock/ 下的请求，
   模拟「一直不返回」「延迟 N 秒后失败」「立即失败」三种视频加载情况。
   必须用本地 HTTP（localhost / 127.0.0.1）打开测试页，file:// 不支持 SW。 */
'use strict';

const scopeUrl = new URL('./', self.location.href);
const MOCK_PREFIX = new URL('mock/', scopeUrl).pathname;

self.addEventListener('install', function () {
    self.skipWaiting();
});

self.addEventListener('activate', function (event) {
    event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', function (event) {
    const url = new URL(event.request.url);
    if (!url.pathname.startsWith(MOCK_PREFIX)) return;

    const name = url.pathname.slice(MOCK_PREFIX.length);

    /* 一直不返回任何数据、也不报错：用来验证 30 秒「链接超时」兜底 */
    if (name === 'hang.mp4') {
        const stream = new ReadableStream({
            start: function () {}
        });
        event.respondWith(new Response(stream, {
            status: 200,
            headers: {
                'Content-Type': 'video/mp4',
                'Cache-Control': 'no-store'
            }
        }));
        return;
    }

    /* 延迟指定毫秒后返回 500，模拟加载了一阵才失败的真实报错 */
    const delayed = /^delay-fail-(\d+)\.mp4$/.exec(name);
    if (delayed) {
        const ms = parseInt(delayed[1], 10) || 0;
        event.respondWith(new Promise(function (resolve) {
            setTimeout(function () {
                resolve(new Response('', {
                    status: 500,
                    headers: { 'Cache-Control': 'no-store' }
                }));
            }, ms);
        }));
        return;
    }

    /* 其它 mock 视频立即返回 500，模拟很快出现的真实报错 */
    event.respondWith(new Response('', {
        status: 500,
        headers: { 'Cache-Control': 'no-store' }
    }));
});
