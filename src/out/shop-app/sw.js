// Shop Cuts: keeps a full copy of the app on the tablet so it opens with no signal.
// With signal, the app page comes fresh from the web (so updates show up straight away); after 3 seconds, or offline, the tablet's copy is used.
const CACHE = 'shopcuts-9afb20f6ce';
const CORE = ['./', 'index.html', 'app.webmanifest', 'ra-icon-192.png', 'ra-icon-512.png', 'pdf.min.js', 'pdf.worker.min.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('shopcuts-') && k !== CACHE   /* only ours: Rail Measure and Shop Welds keep their copies at this same address */).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;                       // saves to Drive go straight out
  if (url.pathname.indexOf('/weld/') >= 0) return;         // Shop Welds lives in /weld/ with its own worker and its own copy
  if (url.hostname.endsWith('script.google.com') || url.hostname.endsWith('googleusercontent.com')) return;
  // the 3D page (3d/) is its own page: keep it apart from the app's saved copy, newest first, saved copy when offline
  if (req.mode === 'navigate' && /\/3d\/(index\.html)?$/.test(url.pathname)) {
    e.respondWith(caches.open(CACHE).then(c => fetch(req.url, { cache: 'no-cache' }).then(r => { if (r.ok) c.put('3d/index.html', r.clone()); return r; }).catch(() => c.match('3d/index.html'))));
    return;
  }
  if (req.mode === 'navigate') {
    e.respondWith(caches.open(CACHE).then(c => {
      const net = fetch(req.url, { cache: 'no-cache' }).then(r => { if (r.ok) c.put('index.html', r.clone()); return r; });
      const slow = new Promise(res => setTimeout(res, 3000));
      return Promise.race([net.catch(() => null), slow.then(() => null)])
        .then(r => r || c.match('index.html').then(hit => hit || net));
    }));
    return;
  }
  e.respondWith(caches.open(CACHE).then(c => c.match(req).then(hit => hit || fetch(req).then(r => {   // fonts, icons
    if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r;
  }))));
});

// ---------- message notifications (Matt's phone) ----------
// The backend sends an empty push; this fetches the new messages from it and shows them.
// The app hands over the backend address and crew PIN (kept in its own cache, which updates don't clear).
const MP_CACHE = 'mattpush-conf';
const mpConf = () => caches.open(MP_CACHE).then(c => c.match('conf')).then(r => r ? r.json() : null).catch(() => null);
const mpSave = conf => caches.open(MP_CACHE).then(c => c.put('conf', new Response(JSON.stringify(conf))));
self.addEventListener('message', e => {
  const m = e.data && e.data.mpConf; if (!m) return;
  e.waitUntil(mpConf().then(old => mpSave({ api: m.api, pin: m.pin, since: Math.max((old && old.since) || 0, m.since || 0) })));
});
self.addEventListener('push', e => {
  e.waitUntil(mpConf().then(conf => {
    if (!conf || !conf.api) return null;
    return fetch(conf.api, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'mattpushnotes', pin: conf.pin, since: conf.since || 0 }) })
      .then(r => r.json()).then(res => {
        const notes = (res && res.notes) || [];
        if (!notes.length) return notes;
        conf.since = notes[notes.length - 1].at;
        return mpSave(conf).then(() => notes);
      });
  }).catch(() => null).then(notes => {
    // always show something: iPhones turn notifications off for an app whose pushes show nothing
    if (!notes || !notes.length) return self.registration.showNotification('Shop Cuts', { body: 'New message on the shop board. Tap to open.', tag: 'msgs', icon: 'ra-icon-192.png', renotify: true, data: { url: './#msgs' } });
    return self.registration.showNotification(notes.length > 1 ? 'Shop Cuts · ' + notes.length + ' new messages' : 'Shop Cuts · new message', {
      body: notes.slice(-4).map(n => n.t).join('\n'), tag: 'msgs', icon: 'ra-icon-192.png', badge: 'ra-icon-192.png',
      vibrate: [250, 120, 250], renotify: true, data: { url: './#msgs' }
    });
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    for (const c of cs) if ('focus' in c){ c.postMessage({ type: 'open-msgs' }); return c.focus(); }
    return clients.openWindow('./#msgs');
  }));
});
