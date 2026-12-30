const CACHE = 'fude-workbench-release-v26-compat-1';
const CORE = ['./fude-home.js','./fude-home.css','./fude-nav.js','./fude-nav.css','./fude-display.js','./fude-display.css','./morning.svg','./', './index.html', './manifest.webmanifest', './icon.svg', './bulletin-photo.jpg', './fude-config.js', './fude-api.js', './progress.html', './church-calendar.js', './church-calendar.css'];
const PDF_MODULES = ['./pdf.min.mjs', './pdf.worker.min.mjs', './pdf-assets.mjs'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE)
    .then(cache => cache.addAll(CORE))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith('fude-workbench-') && key !== CACHE)
      .map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  const allowed = [...CORE, ...PDF_MODULES].some(path => new URL(path, self.registration.scope).pathname === url.pathname);
  if (request.method !== 'GET' || url.origin !== self.location.origin || !allowed) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const fresh = await fetch(request, {cache:'no-cache'});
      if (fresh.ok) {
        try {
          await cache.put(url.origin + url.pathname, fresh.clone());
        } catch {
          // The online copy remains usable if storage is full.
        }
      }
      return fresh;
    } catch {
      return await cache.match(url.origin + url.pathname) || Response.error();
    }
  })());
});
