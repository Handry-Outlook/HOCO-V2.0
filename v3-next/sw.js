// HOCO v3 service worker: makes the app installable and lets the page open offline.
// Network first for our own files (so updates show straight away), cache as the fallback.
// Forecast data, maps, radar and sign-in always go to the network and are never cached here.
const CACHE = 'hoco-next-shell-204';
// Storm-alert push messages (Firebase Cloud Messaging). Messages carry a notification, which the SDK shows
// itself, and a link that opens HOCO when tapped. If the SDK cannot load, the rest of the worker still runs.
try {
  importScripts('https://www.gstatic.com/firebasejs/10.8.0/firebase-app-compat.js', 'https://www.gstatic.com/firebasejs/10.8.0/firebase-messaging-compat.js');
  firebase.initializeApp({ apiKey: 'AIzaSyA8IYTApDl8vhZENPJXIw48rR_SUhfFPVQ', authDomain: 'hoco-3b23e.firebaseapp.com', projectId: 'hoco-3b23e',
    storageBucket: 'hoco-3b23e.firebasestorage.app', messagingSenderId: '409513272369', appId: '1:409513272369:web:a857d9b039d53710f8a110' });
  firebase.messaging();
} catch (e) { /* push alerts unavailable; caching still works */ }
const SHELL = ['./', './index.html', './styles.css', './severity.js', './export.js', './gif-encoder.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './privacy.html'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.pathname.includes('/v3-next/')) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(u.origin + u.pathname, copy)).catch(() => {}); }
    return r;
  }).catch(() => caches.match(u.origin + u.pathname).then(m => m || caches.match('./'))));
});
