/**
 * Service Worker for the offline app shell.
 * GAS data uses DataAPI's separate offline cache.
 */
const CACHE_PREFIX = 'mp-logmanager-gas-';
const CACHE_NAME = CACHE_PREFIX + 'v2-4-3-perf2';
const appPaths = [
    './',
    'index.html',
    'css/style.css?v=2.4.3',
    'js/app.js?v=2.4.3-perf2',
    'js/api.js?v=2.4.3-perf2',
    'js/safe-render.js?v=2.4.3',
    'js/tasks.js?v=2.4.3-perf2',
    'js/journal.js?v=2.4.3-perf2',
    'js/journal-images.js?v=2.4.3',
    'vendor/dompurify/purify.min.js',
    'vendor/marked/marked.umd.js',
    'vendor/katex/katex.min.js',
    'vendor/highlight/highlight.min.js',
    'vendor/highlight/github.min.css',
    'vendor/highlight/github-dark.min.css',
    'vendor/easymde/easymde.min.js',
    'vendor/easymde/easymde.min.css',
    'vendor/font-awesome/font-awesome.min.css',
    'vendor/font-awesome/fonts/fontawesome-webfont.woff2',
    'icons/icon-192.png',
    'icons/icon-512.png',
    'manifest.json'
];
const appUrls = new Set(appPaths.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => {
    event.waitUntil(caches.open(CACHE_NAME)
        .then(cache => cache.addAll([...appUrls].map(url => new Request(url, { cache: 'reload' }))))
        .then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
    event.waitUntil(caches.keys().then(cacheNames => Promise.all(cacheNames
        .filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
        .map(name => caches.delete(name)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
    const request = event.request;
    if (request.method !== 'GET' || !appUrls.has(request.url)) return;
    event.respondWith((async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
            const response = request.mode === 'navigate'
                ? await fetch(request, { cache: 'no-cache' })
                : await fetch(request);
            if (response.ok) {
                try {
                    await cache.put(request, response.clone());
                } catch (error) {
                    console.warn('Could not update app cache:', error);
                }
            }
            return response;
        } catch {
            return await cache.match(request) || Response.error();
        }
    })());
});
