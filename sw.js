const CACHE_NAME = 'hotelab-static-v60';
const IMG_CACHE_NAME = 'hotelab-catalog-imgs-v1';
const IMG_CACHE_MAX_ENTRIES = 400;
const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2',
  'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',
  'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js',
  'https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.2/dist/jspdf.plugin.autotable.min.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      Promise.allSettled(STATIC_ASSETS.map(url => cache.add(url)))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(k => k !== CACHE_NAME && k !== IMG_CACHE_NAME)
          .map(k => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

async function pruneImgCache(cache) {
  try {
    const keys = await cache.keys();
    if (keys.length > IMG_CACHE_MAX_ENTRIES) {
      const removeCount = keys.length - IMG_CACHE_MAX_ENTRIES;
      await Promise.all(keys.slice(0, removeCount).map(k => cache.delete(k)));
    }
  } catch {}
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.hostname.endsWith('supabase.co')) {
    // Cache-first para imágenes públicas del catálogo maestro (rutas con UUID inmutables)
    if (url.pathname.includes('/storage/v1/object/public/articulos-fotos/')) {
      event.respondWith(
        caches.open(IMG_CACHE_NAME).then(async cache => {
          const cached = await cache.match(req);
          if (cached) return cached;
          const res = await fetch(req);
          if (res && res.status === 200) {
            cache.put(req, res.clone()).then(() => pruneImgCache(cache));
          }
          return res;
        })
      );
    }
    return;
  }

  const isHtmlNav = req.mode === 'navigate' || (url.origin === self.location.origin && (url.pathname.endsWith('/') || url.pathname.endsWith('.html')));
  const fetchPromise = isHtmlNav
    ? fetch(new Request(req, { cache: 'no-cache' }))
    : fetch(req);

  event.respondWith(
    fetchPromise
      .then(res => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(req, clone));
        }
        return res;
      })
      .catch(() => caches.match(req).then(cached => cached || caches.match('./index.html')))
  );
});