/* NAPA Portal — offline cache. Raise V when the app files change. */
const V = 'napa-portal-v1';
const SHELL = [
  './', 'index.html', 'napa-app.js', 'app.css', 'manifest.webmanifest',
  'vendor/jspdf.umd.min.js', 'vendor/qrcode.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png',
  ...['bengali', 'latin'].flatMap(s => [400, 500, 600, 700].map(w => `fonts/hind-siliguri-${s}-${w}-normal.woff2`))
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

/* Same-origin GET: answer from the cache at once, refresh the copy in the background. */
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.open(V).then(async c => {
    const key = r.mode === 'navigate' ? './' : r;
    const hit = await c.match(key, { ignoreSearch: true });
    const net = fetch(r).then(res => { if (res.ok && res.type === 'basic') c.put(key, res.clone()); return res; });
    if (hit) { net.catch(() => {}); return hit; }
    return net;
  }));
});
