// Service worker generado en el build (ver vite.config.ts).
// - Guarda la app (HTML, JS, CSS, íconos) para que abra sin conexión.
// - NUNCA guarda pedidos a /api/ ni a servicios externos: esos datos
//   los maneja la app en IndexedDB.
// - Una versión nueva queda "en espera" hasta que el usuario toca
//   "Actualizar" en el aviso.
const VERSION = __VERSION__
const ARCHIVOS = __ARCHIVOS__
const CACHE = 'app-inversiones-' + VERSION

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS)))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((claves) =>
        Promise.all(
          claves
            .filter((k) => k.startsWith('app-inversiones-') && k !== CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('message', (event) => {
  if (event.data === 'ACTIVAR_VERSION_NUEVA') self.skipWaiting()
  if (event.data === 'VERSION' && event.ports[0]) event.ports[0].postMessage(VERSION)
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/')) return

  if (req.mode === 'navigate') {
    // La app se abre desde la copia guardada (así funciona sin conexión).
    // Las versiones nuevas llegan por el aviso "Hay una versión nueva".
    event.respondWith(
      caches.open(CACHE).then((c) => c.match('./')).then((r) => r || fetch(req)),
    )
    return
  }

  event.respondWith(
    caches.open(CACHE).then((c) => c.match(req).then((r) => r || fetch(req))),
  )
})
