const CACHE = 'stations-v1';
const CORE = ['./', 'index.html', 'style.css', 'app.js', 'stations.json', 'manifest.webmanifest', 'icon.svg'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Safari and some Android browsers require proper 206 responses for audio.
async function rangeResponse(req, res) {
  const buf = await res.arrayBuffer();
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  if (!m) return res;
  const total = buf.byteLength;
  const start = m[1] ? parseInt(m[1], 10) : 0;
  const end = m[2] ? Math.min(parseInt(m[2], 10), total - 1) : total - 1;
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': res.headers.get('Content-Type') || 'audio/mpeg',
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes'
    }
  });
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (url.pathname.includes('/audio/')) {
    // Cache first for audio, so downloaded stations work offline.
    e.respondWith((async () => {
      const cached = await caches.match(url.href);
      if (cached) return req.headers.has('range') ? rangeResponse(req, cached) : cached;
      return fetch(req);
    })());
    return;
  }

  // Network first for the app itself, falling back to cache when offline.
  e.respondWith((async () => {
    try {
      const net = await fetch(req);
      if (net.ok) { const c = await caches.open(CACHE); c.put(req, net.clone()); }
      return net;
    } catch (err) {
      return (await caches.match(req, { ignoreSearch: true })) || (await caches.match('./')) || Response.error();
    }
  })());
});
