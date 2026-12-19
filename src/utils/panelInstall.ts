/**
 * El panel se instala en el móvil como «Lunelia para locales», aparte de la web de
 * clientes: en /panel se cambia la ficha de instalación (manifest) por la suya.
 * Se carga con la web entera porque el navegador ofrece instalar muy pronto.
 */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const CLIENT_MANIFEST = '/manifest.webmanifest'
const PANEL_MANIFEST = '/panel.webmanifest'

let pending: InstallPromptEvent | null = null
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

/** La llama App en cada cambio de página: el panel y su acceso usan la ficha del panel. */
export function syncInstallManifest(pathname: string): void {
  const on = pathname === '/panel' || pathname === '/login'
  document.querySelector('link[rel="manifest"]')?.setAttribute('href', on ? PANEL_MANIFEST : CLIENT_MANIFEST)
  document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', on ? 'Lunelia locales' : 'Lunelia')
}

if (typeof window !== 'undefined') {
  syncInstallManifest(window.location.pathname)
  window.addEventListener('beforeinstallprompt', (event) => {
    if (window.location.pathname !== '/panel') return
    event.preventDefault()
    pending = event as InstallPromptEvent
    emit()
  })
  window.addEventListener('appinstalled', () => {
    pending = null
    emit()
  })
}

export function subscribeInstall(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function canInstallPanel(): boolean {
  return pending !== null
}

export async function installPanel(): Promise<boolean> {
  if (!pending) return false
  const event = pending
  pending = null
  await event.prompt()
  const { outcome } = await event.userChoice
  emit()
  return outcome === 'accepted'
}

export function isInstalledApp(): boolean {
  return (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches)
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

export function isAppleMobile(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
    || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
}
