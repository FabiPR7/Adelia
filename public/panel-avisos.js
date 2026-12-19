// Avisos del panel del restaurante con el panel cerrado. Solo recibe avisos: no
// guarda páginas ni archivos, así que nunca deja a nadie con una versión vieja.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data?.json()?.data ?? {}
  } catch {
    data = {}
  }
  // Siempre se enseña algo: el iPhone retira el permiso si llega un aviso y no se ve.
  event.waitUntil(self.registration.showNotification(data.title || 'Lunelia', {
    body: data.body || 'Tienes novedades en tu panel.',
    tag: data.tag || undefined,
    icon: '/panel-icono-192.png',
    lang: 'es',
    data: { tab: data.tab || 'reservations' },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const tab = event.notification.data?.tab || 'reservations'
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const panel = windows.find((client) => new URL(client.url).pathname === '/panel')
    if (panel) {
      // Se lo pide al panel abierto, que avisa antes si hay cambios sin guardar.
      panel.postMessage({ type: 'adelia-open-tab', tab })
      await panel.focus()
      return
    }
    await self.clients.openWindow(`/panel?tab=${encodeURIComponent(tab)}`)
  })())
})
