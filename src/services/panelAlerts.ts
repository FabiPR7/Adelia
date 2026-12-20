import { app } from '../config/firebase'
import { isAppleMobile, isInstalledApp } from '../utils/panelInstall'
import { callCompanyApi } from './companyApi'

/** Avisos de reservas en este móvil u ordenador, aunque el panel esté cerrado. */
export type DeviceAlertSupport = 'ok' | 'needs-install' | 'blocked' | 'unsupported'

export interface CompanyAlertSettings {
  emailEnabled: boolean
  /** «Tu mes en Lunelia»: el correo del día 1 con lo que le trajo la app. */
  monthlySummaryEnabled: boolean
  emailTo: string
}

const STORAGE_KEY = 'adelia.panel.avisos'

interface StoredDevice {
  companyId: string
  token: string
}

function readStored(): StoredDevice | null {
  try {
    const value = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null') as StoredDevice | null
    return value && typeof value.token === 'string' && typeof value.companyId === 'string' ? value : null
  } catch {
    return null
  }
}

function writeStored(value: StoredDevice | null): void {
  try {
    if (value) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
    else window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Sin almacenamiento: al recargar habrá que volver a activarlos.
  }
}

export function deviceAlertSupport(): DeviceAlertSupport {
  // En el iPhone solo hay avisos si el panel está en la pantalla de inicio.
  if (isAppleMobile() && !isInstalledApp()) return 'needs-install'
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) return 'unsupported'
  return Notification.permission === 'denied' ? 'blocked' : 'ok'
}

export function deviceAlertsOn(companyId: string): boolean {
  return readStored()?.companyId === companyId && 'Notification' in window && Notification.permission === 'granted'
}

async function requestDeviceToken(): Promise<string> {
  const { getMessaging, getToken } = await import('firebase/messaging')
  const registration = await navigator.serviceWorker.register('/panel-avisos.js', { scope: '/panel' })
  await waitUntilActive(registration)
  const token = await getToken(getMessaging(app), { serviceWorkerRegistration: registration })
  if (!token) throw new Error('No se pudieron activar los avisos en este dispositivo.')
  return token
}

/** Recién instalado tarda un instante en estar listo y, sin esperar, el navegador da error. */
async function waitUntilActive(registration: ServiceWorkerRegistration): Promise<void> {
  const worker = registration.installing ?? registration.waiting
  if (registration.active || !worker) return
  await new Promise<void>((resolve) => {
    worker.addEventListener('statechange', () => {
      if (worker.state === 'activated' || worker.state === 'redundant') resolve()
    })
  })
}

/** Hay que llamarla desde un toque: el navegador pide permiso. */
export async function enableDeviceAlerts(companyId: string): Promise<'on' | 'denied'> {
  if ((await Notification.requestPermission()) !== 'granted') return 'denied'
  const token = await requestDeviceToken()
  await callCompanyApi('/alerts/device', 'POST', { token }, 'No se pudieron activar los avisos.')
  writeStored({ companyId, token })
  return 'on'
}

export async function disableDeviceAlerts(): Promise<void> {
  const stored = readStored()
  if (!stored) return
  await callCompanyApi('/alerts/device/remove', 'POST', { token: stored.token }, 'No se pudieron apagar los avisos.')
  writeStored(null)
}

/** Al abrir el panel: la clave del dispositivo puede cambiar sola y dejarían de llegar. */
export async function refreshDeviceAlerts(companyId: string): Promise<void> {
  if (!deviceAlertsOn(companyId) || deviceAlertSupport() !== 'ok') return
  const token = await requestDeviceToken()
  await callCompanyApi('/alerts/device', 'POST', { token })
  writeStored({ companyId, token })
}

/** Al cerrar sesión, este móvil deja de recibir reservas. Nunca retrasa la salida más de 3 s. */
export async function forgetDeviceOnLogout(): Promise<void> {
  await Promise.race([
    disableDeviceAlerts().catch(() => undefined),
    new Promise<void>((resolve) => { window.setTimeout(resolve, 3000) }),
  ])
  writeStored(null)
}

export async function sendTestAlert(): Promise<void> {
  const stored = readStored()
  if (!stored) return
  await callCompanyApi('/alerts/test', 'POST', { token: stored.token }, 'No se pudo enviar el aviso de prueba.')
}

export function fetchAlertSettings(): Promise<CompanyAlertSettings> {
  return callCompanyApi<CompanyAlertSettings>('/alerts', 'GET', undefined, 'No se pudieron cargar los avisos.')
}

export async function saveEmailAlerts(emailEnabled: boolean): Promise<void> {
  await callCompanyApi('/alerts', 'PUT', { emailEnabled })
}

export async function saveMonthlySummary(monthlySummaryEnabled: boolean): Promise<void> {
  await callCompanyApi('/alerts', 'PUT', { monthlySummaryEnabled })
}
