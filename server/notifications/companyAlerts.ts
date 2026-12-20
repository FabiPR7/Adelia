import { createHash } from 'node:crypto'
import { FieldValue } from 'firebase-admin/firestore'
import { getMessaging } from 'firebase-admin/messaging'
import { adminAuth, adminDb } from '../firebase-admin.ts'
import { COLLECTIONS } from '../data/collections.ts'
import { isValidClientEmail } from '../email/config.ts'
import { sendCompanyReservationAlertEmail, type CompanyReservationAlertData } from '../email/companyReservationAlert.ts'

/**
 * Avisos que llegan al restaurante aunque tenga el panel cerrado: correo y aviso
 * en los móviles u ordenadores donde lo haya activado.
 *
 * Cada dispositivo es un documento de `companyAlertDevices` cuyo id sale de su
 * clave: un móvil solo puede avisar de un local (el último que lo activó).
 */
export const MAX_ALERT_DEVICES = 15

const DEAD_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
])

const devicesRef = () => adminDb.collection(COLLECTIONS.companyAlertDevices)
const settingsRef = (companyId: string) => adminDb
  .collection(COLLECTIONS.companies).doc(companyId).collection('private').doc('alerts')

export function isValidDeviceToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_:-]{60,1024}$/.test(value)
}

function deviceId(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

/** Correo del local; si no lo tiene puesto, el correo con el que entra al panel. */
export async function resolveAlertEmail(company: FirebaseFirestore.DocumentData): Promise<string> {
  const contact = typeof company.contactEmail === 'string' ? company.contactEmail.trim() : ''
  if (isValidClientEmail(contact)) return contact
  const ownerUid = typeof company.ownerUid === 'string' ? company.ownerUid : ''
  if (!ownerUid) return ''
  const owner = await adminAuth.getUser(ownerUid).catch(() => null)
  return owner?.email && isValidClientEmail(owner.email) ? owner.email : ''
}

export async function readCompanyAlertSettings(companyId: string) {
  const [company, settings] = await Promise.all([
    adminDb.collection(COLLECTIONS.companies).doc(companyId).get(),
    settingsRef(companyId).get(),
  ])
  return {
    emailEnabled: settings.data()?.emailEnabled !== false,
    monthlySummaryEnabled: settings.data()?.monthlySummaryEnabled !== false,
    emailTo: company.exists ? await resolveAlertEmail(company.data()!) : '',
  }
}

export async function saveCompanyAlertSettings(
  companyId: string,
  patch: { emailEnabled?: boolean; monthlySummaryEnabled?: boolean },
): Promise<void> {
  await settingsRef(companyId).set({ ...patch, updatedAt: FieldValue.serverTimestamp() }, { merge: true })
}

export async function registerAlertDevice(companyId: string, uid: string, token: string): Promise<void> {
  await devicesRef().doc(deviceId(token)).set({ companyId, uid, token, updatedAt: FieldValue.serverTimestamp() })
  // Si se acumulan dispositivos viejos, se quedan los últimos que se usaron.
  const all = await devicesRef().where('companyId', '==', companyId).get()
  if (all.size <= MAX_ALERT_DEVICES) return
  const oldestFirst = [...all.docs].sort(
    (a, b) => (a.data().updatedAt?.toMillis?.() ?? 0) - (b.data().updatedAt?.toMillis?.() ?? 0),
  )
  await Promise.all(oldestFirst.slice(0, all.size - MAX_ALERT_DEVICES).map((doc) => doc.ref.delete()))
}

export async function isAlertDeviceRegistered(companyId: string, token: string): Promise<boolean> {
  const doc = await devicesRef().doc(deviceId(token)).get()
  return doc.data()?.companyId === companyId
}

export async function removeAlertDevice(companyId: string, token: string): Promise<void> {
  const ref = devicesRef().doc(deviceId(token))
  const doc = await ref.get()
  if (doc.data()?.companyId === companyId) await ref.delete()
}

/** Al cerrar sesión en todos los dispositivos o al borrar el local. */
export async function removeAllAlertDevices(companyId: string): Promise<void> {
  const all = await devicesRef().where('companyId', '==', companyId).get()
  await Promise.all(all.docs.map((doc) => doc.ref.delete()))
}

export interface PushMessage {
  title: string
  body: string
  tag: string
  tab: string
}

async function sendToTokens(tokens: string[], message: PushMessage): Promise<number> {
  if (tokens.length === 0) return 0
  const result = await getMessaging().sendEachForMulticast({
    tokens,
    // Solo datos: el aviso lo pinta nuestro /panel-avisos.js, igual en todos los navegadores.
    data: { title: message.title, body: message.body, tag: message.tag, tab: message.tab },
    webpush: { headers: { Urgency: 'high', TTL: '43200' } },
  })
  const dead: string[] = []
  result.responses.forEach((response, index) => {
    if (response.success) return
    const code = response.error?.code ?? ''
    if (DEAD_TOKEN_CODES.has(code)) dead.push(tokens[index])
    else console.error('company push failed:', code || response.error)
  })
  await Promise.all(dead.map((token) => devicesRef().doc(deviceId(token)).delete()))
  return result.successCount
}

export async function pushToCompany(companyId: string, message: PushMessage): Promise<number> {
  const devices = await devicesRef().where('companyId', '==', companyId).limit(MAX_ALERT_DEVICES).get()
  return sendToTokens(devices.docs.map((doc) => doc.data().token).filter(isValidDeviceToken), message)
}

/** Aviso de prueba, solo al dispositivo que lo pide. */
export async function sendTestPush(companyId: string, token: string): Promise<boolean> {
  if (!(await isAlertDeviceRegistered(companyId, token))) return false
  return (await sendToTokens([token], {
    title: 'Avisos activados',
    body: 'Así te llegarán las reservas nuevas y las cancelaciones.',
    tag: 'prueba',
    tab: 'reservations',
  })) > 0
}

/** Correo y aviso a la vez; si uno falla, el otro sale igual. */
export async function alertCompanyAboutReservation(
  companyId: string,
  push: PushMessage,
  email: Omit<CompanyReservationAlertData, 'to' | 'restaurantName'>,
): Promise<void> {
  const results = await Promise.allSettled([
    pushToCompany(companyId, push),
    (async () => {
      const companySnap = await adminDb.collection(COLLECTIONS.companies).doc(companyId).get()
      const company = companySnap.data()
      // Fichas sin dueño (local de ejemplo, sin reclamar): no hay a quién escribir.
      if (!company?.ownerUid) return
      const settings = await settingsRef(companyId).get()
      if (settings.data()?.emailEnabled === false) return
      const to = await resolveAlertEmail(company)
      if (!to) return
      await sendCompanyReservationAlertEmail({
        ...email,
        to,
        restaurantName: typeof company.name === 'string' ? company.name : 'Tu restaurante',
      })
    })(),
  ])
  for (const result of results) {
    if (result.status === 'rejected') console.error(`company alert failed (${companyId}):`, result.reason)
  }
}
