// Cache uniquement les ressources statiques publiques.
// Les appels Supabase et les navigations ne sont jamais mis en cache :
// aucun message scellé ne peut être servi depuis un cache local.
const CACHE = 'noel-static-v1'
const STATIC_PATHS = ['/assets/', '/audio/']

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)),
    )).then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  if (!STATIC_PATHS.some((prefix) => url.pathname.startsWith(prefix)) && !url.pathname.endsWith('.svg')) return

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(request)
      if (cached) return cached
      const response = await fetch(request)
      if (response.ok) cache.put(request, response.clone())
      return response
    }),
  )
})
