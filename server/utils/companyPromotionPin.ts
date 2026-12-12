import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import {
  applyDuePromotionPinRotation,
  defaultPromotionPinSettings,
  generatePromotionPinCode,
  mapPromotionPin,
  type PromotionPinSettings,
} from './promotionPin.ts'
import { createCompanyNotification } from '../notifications/companyNotifications.ts'

function serializePromotionPin(settings: PromotionPinSettings) {
  return {
    code: settings.code,
    rotation: settings.rotation,
    nextRotationAt: settings.nextRotationAt ? Timestamp.fromDate(settings.nextRotationAt) : null,
    lastRotatedAt: settings.lastRotatedAt ? Timestamp.fromDate(settings.lastRotatedAt) : null,
    updatedAt: Timestamp.now(),
  }
}

export async function resolveCompanyPromotionPin(
  companyRef: FirebaseFirestore.DocumentReference,
  companyData: FirebaseFirestore.DocumentData,
): Promise<string> {
  const privateRef = companyRef.collection('private').doc('promotionPin')
  const privateSnap = await privateRef.get()
  const privatePin = mapPromotionPin(privateSnap.data() as Record<string, unknown> | undefined)
  const legacyPin = mapPromotionPin(
    companyData.promotionPin as Record<string, unknown> | undefined,
  )
  const base = privatePin ?? legacyPin ?? defaultPromotionPinSettings()
  const { settings, rotated } = applyDuePromotionPinRotation(base)

  if (!privatePin || rotated || legacyPin) {
    const batch = companyRef.firestore.batch()
    batch.set(privateRef, serializePromotionPin(settings))
    if ('promotionPin' in companyData) {
      batch.update(companyRef, { promotionPin: FieldValue.delete() })
    }
    await batch.commit()
  }

  return settings.code
}

/**
 * Fallos de PIN por local. El tope por cliente (12 por hora) no basta: con muchas
 * cuentas falsas se podían ir probando los 10 000 PIN posibles de un local.
 * - A los WRONG_PIN_ROTATE fallos en un día, el PIN cambia solo y el local recibe
 *   un aviso para ver el nuevo en Promociones.
 * - A los WRONG_PIN_LOCK fallos, el PIN de ese local no se acepta hasta que pase el
 *   día o el dueño ponga uno nuevo en el panel (eso borra el recuento).
 * Así, como mucho se prueban 60 PIN al día por local (0,6 % de acertar).
 */
export const WRONG_PIN_ROTATE = 30
export const WRONG_PIN_LOCK = 60
const WRONG_PIN_WINDOW_MS = 24 * 60 * 60 * 1000
export const PIN_LOCKED_MESSAGE = 'Este local ha recibido demasiados PIN incorrectos. Pide al personal que ponga un PIN nuevo en su panel.'

export function promotionPinGuardRef(companyRef: FirebaseFirestore.DocumentReference) {
  return companyRef.collection('private').doc('promotionPinGuard')
}

/** true si el local ha llegado al tope de fallos de hoy. */
export async function isPromotionPinLocked(companyRef: FirebaseFirestore.DocumentReference): Promise<boolean> {
  const data = (await promotionPinGuardRef(companyRef).get()).data()
  const windowStart = (data?.windowStart as Timestamp | undefined)?.toMillis?.() ?? 0
  return Date.now() - windowStart <= WRONG_PIN_WINDOW_MS && Number(data?.count ?? 0) >= WRONG_PIN_LOCK
}

export async function recordWrongPromotionPin(
  companyRef: FirebaseFirestore.DocumentReference,
): Promise<{ rotated: boolean }> {
  const guardRef = promotionPinGuardRef(companyRef)
  const pinRef = companyRef.collection('private').doc('promotionPin')
  const nowMs = Date.now()
  const rotated = await companyRef.firestore.runTransaction(async (transaction) => {
    const [guardSnap, pinSnap] = await Promise.all([transaction.get(guardRef), transaction.get(pinRef)])
    const windowStartTs = guardSnap.data()?.windowStart as Timestamp | undefined
    const fresh = nowMs - (windowStartTs?.toMillis?.() ?? 0) > WRONG_PIN_WINDOW_MS
    const count = (fresh ? 0 : Number(guardSnap.data()?.count ?? 0)) + 1
    transaction.set(guardRef, {
      count,
      windowStart: fresh || !windowStartTs ? Timestamp.fromMillis(nowMs) : windowStartTs,
    }, { merge: true })
    if (count !== WRONG_PIN_ROTATE) {
      return false
    }
    const current = mapPromotionPin(pinSnap.data() as Record<string, unknown> | undefined)
      ?? defaultPromotionPinSettings()
    let code = generatePromotionPinCode()
    while (code === current.code) code = generatePromotionPinCode()
    transaction.set(pinRef, serializePromotionPin({ ...current, code, lastRotatedAt: new Date(nowMs) }))
    return true
  })

  if (rotated) {
    await createCompanyNotification(companyRef.id, {
      type: 'pin_rotated',
      title: 'Hemos cambiado tu PIN',
      body: 'Alguien ha probado muchos PIN incorrectos. Por seguridad hay uno nuevo: míralo en Promociones.',
      icon: '🔒',
      actionTab: 'clients-promotions',
      actionLabel: 'Ver PIN',
      dedupeKey: `pin_rotated_${nowMs}`,
    }).catch((error) => console.error('PIN rotation notice failed:', error))
  }
  return { rotated }
}
