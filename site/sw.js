// Service worker de l'appli HBC Lezay : la rend installable et utilisable hors connexion.
// - Pages, scripts et données (data*.json) : réseau d'abord, pour toujours avoir la dernière mise à jour ;
//   la copie gardée en mémoire ne sert que sans connexion.
// - Logos, icônes, vignettes vidéo et polices : mémoire d'abord (ils ne changent pas).
// Firebase (présences) n'est jamais intercepté : il gère lui-même sa connexion.
const VERSION = 'hbc-v2';
const CORE = ['./', 'index.html', 'presentiel.js', 'presentiel.css', 'exercices.js', 'firebase-config.js', 'manifest.webmanifest',
  'data.json', 'data-2.json', 'data-3.json', 'data-4.json', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => Promise.allSettled(CORE.map(u => c.add(new Request(u, { cache: 'reload' }))))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

const STATIC = /\/(logos|icons|videos)\/|\.(webp|png|jpg|jpeg|svg|woff2?)$/i;
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url), same = url.origin === self.location.origin;
  if (!same && !FONTS.test(req.url)) return;            // Firebase, YouTube, FFHB… : pas touché

  if (FONTS.test(req.url) || (same && STATIC.test(url.pathname))) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok || res.type === 'opaque') { const cp = res.clone(); caches.open(VERSION).then(c => c.put(req, cp)); }
      return res;
    })));
    return;
  }

  // Réseau d'abord (la requête ?v=… est rangée sans ses paramètres pour servir hors connexion)
  const key = url.origin + url.pathname;
  e.respondWith(fetch(req).then(res => {
    if (res.ok) { const cp = res.clone(); caches.open(VERSION).then(c => c.put(key, cp)); }
    return res;
  }).catch(() => caches.match(key).then(hit => hit
    || (req.mode === 'navigate' ? caches.match(new URL('index.html', self.registration.scope).href) : undefined)
    || Response.error())));
});
