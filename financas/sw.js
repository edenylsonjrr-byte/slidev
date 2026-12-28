// Rede primeiro; sem internet, usa a última versão guardada. Os dados não passam por aqui.
const CACHE = 'financas-2'
const ARQS = [
  './',
  'index.html',
  'estilo.css',
  'app.js',
  'dados.js',
  'exemplo.js',
  'motor.js',
  'manifest.webmanifest',
  'icone-180.png',
  'icone-512.png',
]
addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQS)).then(() => globalThis.skipWaiting())))
addEventListener('activate', e => e.waitUntil(globalThis.clients.claim()))
addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET')
    return
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok && r.url.startsWith(globalThis.registration.scope)) {
      const copia = r.clone()
      e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copia)))
    }
    return r
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || Response.error())))
})
