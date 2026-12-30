const CACHE = 'fude-workbench-release-v26-dev-1';
const CORE = ['./morning.svg','./fude-nav.css','./fude-nav.js','./', './index.html', './manifest.webmanifest', './icon.svg', './bulletin-photo.jpg', './fude-config.js', './fude-api.js', './fude-planner.js', './fude-sync.js', './fude-home.js', './fude-home.css', './fude-access.js', './fude-access.css', './fude-backup.js', './fude-draft.js', './fude-bulletin.js', './fude-word.js', './fude-display.js', './fude-display.css', './progress.html', './church-calendar.js', './church-calendar.css'];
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
