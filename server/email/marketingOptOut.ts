import { createHash, timingSafeEqual } from 'node:crypto'
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { APP_URL } from './config.ts'

/**
 * Bajas de publicidad en los correos de reserva (ley de comercio electrónico, art. 21):
 * quien se da de baja no vuelve a ver ofertas de ningún local en esos correos. Se guarda
 * solo un resumen (hash) del correo, nunca el correo en claro.
 */
export const MARKETING_OPT_OUT_COLLECTION = 'emailMarketingOptOuts'

export function normalizeOptOutEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function marketingOptOutKey(email: string): string {
  return createHash('sha256').update(`adelia-optout:${normalizeOptOutEmail(email)}`).digest('hex')
}

export async function isMarketingOptedOut(email: string): Promise<boolean> {
  const normalized = normalizeOptOutEmail(email)
  if (!normalized) return false
  try {
    const snap = await adminDb.collection(MARKETING_OPT_OUT_COLLECTION).doc(marketingOptOutKey(normalized)).get()
    return snap.exists
  } catch (error) {
    // Ante la duda, sin publicidad.
    console.error('Marketing opt-out read error:', error)
    return true
  }
}

export async function recordMarketingOptOut(email: string, source: 'email_link' | 'one_click' | 'booking_form' | 'account'): Promise<void> {
  const normalized = normalizeOptOutEmail(email)
  if (!normalized) return
  await adminDb.collection(MARKETING_OPT_OUT_COLLECTION).doc(marketingOptOutKey(normalized)).set({
    source,
    createdAt: FieldValue.serverTimestamp(),
  }, { merge: true })
}

export async function removeMarketingOptOut(email: string): Promise<void> {
  const normalized = normalizeOptOutEmail(email)
  if (!normalized) return
  await adminDb.collection(MARKETING_OPT_OUT_COLLECTION).doc(marketingOptOutKey(normalized)).delete()
}

/** Clave del enlace de baja: sale de la clave de cancelar, pero no la revela. */
export function marketingOptOutToken(reservationId: string, cancelToken: string): string {
  return createHash('sha256').update(`optout:${reservationId}:${cancelToken}`).digest('hex').slice(0, 40)
}

export function verifyMarketingOptOutToken(reservationId: string, cancelToken: string, token: string): boolean {
  if (!reservationId || !cancelToken || !token) return false
  const expected = Buffer.from(marketingOptOutToken(reservationId, cancelToken))
  const given = Buffer.from(token)
  return expected.length === given.length && timingSafeEqual(expected, given)
}

export function buildMarketingOptOutUrl(reservationId: string, cancelToken: string): string {
  if (!reservationId || !cancelToken) return ''
  const base = APP_URL.replace(/\/$/, '')
  return `${base}/api/public/email-preferences/optout?r=${encodeURIComponent(reservationId)}&t=${marketingOptOutToken(reservationId, cancelToken)}`
}
