// Keeps a copy of the game on this computer, so it opens quickly and single player works without internet.
// Bump VERSION whenever the game's files change, so players get the new version.
const VERSION = 'fortify-3';
const FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  "assets/audio/ambience.mp3",
  "assets/audio/bell.mp3",
  "assets/audio/built.mp3",
  "assets/audio/coin.mp3",
  "assets/audio/demolish.mp3",
  "assets/audio/evening_in_the_vale.mp3",
  "assets/audio/fanfare.mp3",
  "assets/audio/grand_village_circle.mp3",
  "assets/audio/music.mp3",
  "assets/audio/place.mp3",
  "assets/audio/the_millers_rest.mp3",
  "assets/audio/tree.mp3",
  "assets/audio/vo_famine.mp3",
  "assets/audio/vo_welcome.mp3",
  "css/style.css",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "js/advisor.js",
  "js/art.js",
  "js/art_life.js",
  "js/audio.js",
  "js/build.js",
  "js/data.js",
  "js/folk.js",
  "js/main.js",
  "js/net.js",
  "js/render.js",
  "js/sim.js",
  "js/threats.js",
  "js/ui.js",
  "js/util.js",
  "js/world.js",
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// game files: try the network first so updates arrive, fall back to the saved copy when offline
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const cp = r.clone(); caches.open(VERSION).then(c => c.put(e.request, cp)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
