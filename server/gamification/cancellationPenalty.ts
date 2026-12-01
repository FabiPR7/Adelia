import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { getBusinessRules } from '../config/businessRules.ts'
import { adminDb } from '../firebase-admin.ts'
import { readGamificationFromDocs, userGamificationRef, writeGamification } from '../data/userGamification.ts'
import { findCustomerUidByEmail, resolveCustomerUidForReservation } from '../notifications/service.ts'
import { consumeInventoryItem, inventoryQty, numberRecord } from './inventory.ts'
import { CANCEL_SHIELD_ITEM_ID, DEPOSIT_PASS_ITEM_ID, EXTRA_PAX_ITEM_ID } from './inventoryItems.ts'
import { cancellationPenaltyRates, promoLockStrikes } from './penaltyConfig.ts'

export const PROMO_LOCK_BOOKING_MESSAGE =
  'Tienes bloqueadas las reservas con promoción por cancelar demasiadas veces. Aún puedes reservar mesa sin promo.'

export const PROMO_LOCK_CLAIM_MESSAGE =
  'Tienes bloqueado el canje de promociones por cancelar demasiadas reservas.'

const MAX_CANCELLED_RESERVATION_IDS = 80

export interface CancellationPenaltyResult {
  applied: boolean
  xpLost: number
  xpBefore: number
  xpAfter: number
  strikeCount: number
  percent: number
  nextPercent: number | null
  promoLocked: boolean
  justLocked: boolean
  warning: string
  shielded?: boolean
  /** Cancelada con 24 h o más de antelación: no cuenta como falta. */
  free?: boolean
}

/** Cancelar con al menos estas horas de antelación es gratis (ni XP ni aviso ni escudo). */
/** Horas de antelación para que cancelar sea gratis (en la base de datos). */
export function freeCancelHours(): number {
  return getBusinessRules().freeCancelHours
}

const FREE_CANCEL_WARNING =
  'Cancelación gratis: la has hecho con 24 h o más de antelación. No pierdes puntos ni cuenta como aviso.'

function reservationStartMs(data: Record<string, unknown>): number | null {
  const value = data.startTime as { toMillis?: () => number; toDate?: () => Date } | Date | undefined
  if (value instanceof Date) return value.getTime()
  if (value && typeof value.toMillis === 'function') return value.toMillis()
  if (value && typeof value.toDate === 'function') return value.toDate().getTime()
  return null
}

/** El cliente cancela con 24 h o más: no es falta. Un «no se presentó» nunca lo es. */
export function isFreeCancellation(data: Record<string, unknown>, at = Date.now()): boolean {
  if (data.noShow === true) return false
  const startMs = reservationStartMs(data)
  return startMs != null && startMs - at >= freeCancelHours() * 60 * 60 * 1000
}

function freeCancellationResult(state: Record<string, unknown>): CancellationPenaltyResult {
  const xp = Math.max(0, Math.trunc(numberValue(state.xp)))
  const strikeCount = Math.max(0, Math.trunc(numberValue(state.cancellationStrikeCount)))
  return {
    applied: false,
    free: true,
    xpLost: 0,
    xpBefore: xp,
    xpAfter: xp,
    strikeCount,
    percent: 0,
    nextPercent: penaltyForStrike(strikeCount + 1).percent,
    promoLocked: isPromoLockedFromState(state),
    justLocked: false,
    warning: FREE_CANCEL_WARNING,
  }
}

function numberValue(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0))]
    : []
}

export function penaltyForStrike(strike: number): { strike: number; percent: number; minXp: number } {
  const rates = cancellationPenaltyRates()
  const last = rates[rates.length - 1]
  return rates.find((entry) => entry.strike === strike) ?? last
}

export function computeCancellationXpLoss(currentXp: number, strike: number): number {
  const safeXp = Math.max(0, Math.floor(currentXp))
  if (safeXp <= 0) {
    return 0
  }

  const { percent, minXp } = penaltyForStrike(strike)
  const percentLoss = Math.ceil(safeXp * (percent / 100))
  return Math.min(safeXp, Math.max(minXp, percentLoss))
}

export function isPromoLockedFromState(state: Record<string, unknown>): boolean {
  if (state.promoLocked === true) {
    return true
  }

  return numberValue(state.cancellationStrikeCount) >= promoLockStrikes()
}

export function assertCustomerCanUsePromos(state: Record<string, unknown>): void {
  if (isPromoLockedFromState(state)) {
    throw new Error(PROMO_LOCK_CLAIM_MESSAGE)
  }
}

export function buildCancelPenaltyWarning(strikeCount: number, promoLocked: boolean): string {
  if (promoLocked && strikeCount >= promoLockStrikes()) {
    if (strikeCount === promoLockStrikes()) {
      return 'Has llegado al límite: ya no puedes reservar ni canjear promociones.'
    }

    return 'Sigues sin poder usar promociones. Cada cancelación te seguirá quitando puntos.'
  }

  const nextPercent = penaltyForStrike(strikeCount + 1).percent
  if (strikeCount + 1 >= promoLockStrikes()) {
    return `Cuidado: si cancelas otra reserva te quitaremos un ${nextPercent}% de tus puntos y se te bloquearán las promociones.`
  }

  return `Cuidado: si cancelas otra reserva te quitaremos un ${nextPercent}% de tus puntos.`
}

function buildPenaltyResult(input: {
  xpLost: number
  xpBefore: number
  xpAfter: number
  strikeCount: number
  promoLocked: boolean
  justLocked: boolean
}): CancellationPenaltyResult {
  const percent = penaltyForStrike(input.strikeCount).percent
  const nextPercent = penaltyForStrike(input.strikeCount + 1).percent

  return {
    applied: true,
    xpLost: input.xpLost,
    xpBefore: input.xpBefore,
    xpAfter: input.xpAfter,
    strikeCount: input.strikeCount,
    percent,
    nextPercent,
    promoLocked: input.promoLocked,
    justLocked: input.justLocked,
    warning: buildCancelPenaltyWarning(input.strikeCount, input.promoLocked),
  }
}

export function parseStoredPenalty(data: Record<string, unknown>): CancellationPenaltyResult | null {
  const raw = data.xpPenalty
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null
  }

  const penalty = raw as Record<string, unknown>
  if (penalty.free === true) {
    return freeCancellationResult({
      xp: numberValue(penalty.xpAfter, numberValue(penalty.xpBefore)),
      cancellationStrikeCount: numberValue(penalty.strikeCount),
      promoLocked: penalty.promoLocked === true,
    })
  }
  if (penalty.shielded === true) {
    const strikeCount = Math.max(0, Math.trunc(numberValue(penalty.strikeCount)))
    const xp = Math.max(0, Math.trunc(numberValue(penalty.xpAfter, numberValue(penalty.xpBefore))))
    return {
      applied: false,
      shielded: true,
      xpLost: 0,
      xpBefore: xp,
      xpAfter: xp,
      strikeCount,
      percent: 0,
      nextPercent: penaltyForStrike(Math.max(1, strikeCount + 1)).percent,
      promoLocked: penalty.promoLocked === true || strikeCount >= promoLockStrikes(),
      justLocked: false,
      warning: 'Has usado un Escudo de Mesa. Esta cancelación no te quita puntos ni cuenta como aviso.',
    }
  }
  const strikeCount = Math.max(1, Math.trunc(numberValue(penalty.strikeCount)))
  const xpLost = Math.max(0, Math.trunc(numberValue(penalty.xpLost)))
  const xpBefore = Math.max(0, Math.trunc(numberValue(penalty.xpBefore, xpLost)))
  const xpAfter = Math.max(0, Math.trunc(numberValue(penalty.xpAfter, xpBefore - xpLost)))
  const promoLocked = penalty.promoLocked === true || strikeCount >= promoLockStrikes()

  return buildPenaltyResult({
    xpLost,
    xpBefore,
    xpAfter,
    strikeCount,
    promoLocked,
    justLocked: penalty.justLocked === true,
  })
}

function computePendingPenalty(state: Record<string, unknown>): CancellationPenaltyResult {
  const xpBefore = Math.max(0, Math.trunc(numberValue(state.xp)))
  const previousStrikes = Math.max(0, Math.trunc(numberValue(state.cancellationStrikeCount)))
  const strikeCount = previousStrikes + 1
  const xpLost = computeCancellationXpLoss(xpBefore, strikeCount)
  const xpAfter = xpBefore - xpLost
  const promoLocked = strikeCount >= promoLockStrikes()
  const justLocked = promoLocked && previousStrikes < promoLockStrikes()

  return buildPenaltyResult({
    xpLost,
    xpBefore,
    xpAfter,
    strikeCount,
    promoLocked,
    justLocked,
  })
}

export async function isPromoLockedForBooking(
  customerUid: string | null | undefined,
  email: string,
): Promise<boolean> {
  let uid = typeof customerUid === 'string' ? customerUid.trim() : ''

  if (!uid && email.trim()) {
    uid = await findCustomerUidByEmail(email) ?? ''
  }

  if (!uid) {
    return false
  }

  const [userSnap, statsSnap] = await Promise.all([
    adminDb.collection('users').doc(uid).get(),
    userGamificationRef(uid).get(),
  ])

  return isPromoLockedFromState(readGamificationFromDocs(statsSnap.data(), userSnap.data()))
}

export async function previewCancellationPenalty(
  reservation: Record<string, unknown>,
  reservationId?: string,
): Promise<CancellationPenaltyResult | null> {
  const stored = parseStoredPenalty(reservation)
  if (stored) {
    return stored
  }

  const userId = await resolveCustomerUidForReservation(reservation)
  if (!userId) {
    return null
  }

  const [userSnap, statsSnap] = await Promise.all([
    adminDb.collection('users').doc(userId).get(),
    userGamificationRef(userId).get(),
  ])
  const state = readGamificationFromDocs(statsSnap.data(), userSnap.data())

  if (isFreeCancellation(reservation)) {
    return freeCancellationResult(state)
  }

  if (reservationId && stringArray(state.cancelledReservationIds).includes(reservationId)) {
    return computePendingPenalty({
      ...state,
      cancellationStrikeCount: Math.max(0, numberValue(state.cancellationStrikeCount) - 1),
    })
  }

  return computePendingPenalty(state)
}

export async function previewCancelShieldCount(
  reservation: Record<string, unknown>,
): Promise<number> {
  const userId = await resolveCustomerUidForReservation(reservation)
  if (!userId) {
    return 0
  }

  const [userSnap, statsSnap] = await Promise.all([
    adminDb.collection('users').doc(userId).get(),
    userGamificationRef(userId).get(),
  ])

  return inventoryQty(readGamificationFromDocs(statsSnap.data(), userSnap.data()), CANCEL_SHIELD_ITEM_ID)
}

export async function applyReservationCancellationPenalty(
  reservationId: string,
  reservation: Record<string, unknown>,
  options?: { consumeShield?: boolean },
): Promise<CancellationPenaltyResult | null> {
  const userId = await resolveCustomerUidForReservation(reservation)
  if (!userId || !reservationId.trim()) {
    return null
  }

  const reservationRef = adminDb.collection('reservations').doc(reservationId)
  const userRef = adminDb.collection('users').doc(userId)
  const statsRef = userGamificationRef(userId)

  return adminDb.runTransaction(async (transaction) => {
    const [reservationSnap, userSnap, statsSnap] = await Promise.all([
      transaction.get(reservationRef),
      transaction.get(userRef),
      transaction.get(statsRef),
    ])

    const reservationData = (reservationSnap.data() ?? reservation) as Record<string, unknown>
    // Solo se penaliza si cancela el cliente o si el restaurante marca que no se
    // presentó. Si el restaurante cancela por su cuenta, el cliente no tiene la
    // culpa: ni pierde XP, ni gasta su Escudo de Mesa, ni le cuenta como aviso.
    if (reservationData.status !== 'cancelled') {
      return null
    }
    if (reservationData.cancelledBy !== 'client' && reservationData.noShow !== true) {
      return null
    }
    // Solo se castiga en la cuenta que hizo la reserva. Una reserva de invitado
    // con el mismo correo podría hacerla otra persona para perjudicarle.
    if (reservationData.customerUid !== userId) {
      return null
    }
    const stored = parseStoredPenalty(reservationData)
    if (stored) {
      return stored
    }

    const state = readGamificationFromDocs(statsSnap.data(), userSnap.data())
    const cancelledIds = stringArray(state.cancelledReservationIds)
    if (cancelledIds.includes(reservationId)) {
      const previousStrikes = Math.max(1, Math.trunc(numberValue(state.cancellationStrikeCount)))
      return buildPenaltyResult({
        xpLost: 0,
        xpBefore: Math.max(0, Math.trunc(numberValue(state.xp))),
        xpAfter: Math.max(0, Math.trunc(numberValue(state.xp))),
        strikeCount: previousStrikes,
        promoLocked: isPromoLockedFromState(state),
        justLocked: false,
      })
    }

    // Con 24 h o más de antelación es gratis: ni XP, ni aviso, ni se gasta el
    // Escudo de Mesa, y las cartas que usó en la reserva (Invitación extra,
    // Salvoconducto) se le devuelven.
    if (reservationData.cancelledBy === 'client' && isFreeCancellation(reservationData)) {
      const result = freeCancellationResult(state)
      const refundExtraPax = reservationData.usedExtraPax === true && reservationData.extraPaxRefunded !== true
      const refundDepositPass = reservationData.usedDepositPass === true && reservationData.depositPassRefunded !== true
      if (refundExtraPax || refundDepositPass) {
        const inventory = { ...numberRecord(state.inventory) }
        if (refundExtraPax) inventory[EXTRA_PAX_ITEM_ID] = (inventory[EXTRA_PAX_ITEM_ID] ?? 0) + 1
        if (refundDepositPass) inventory[DEPOSIT_PASS_ITEM_ID] = (inventory[DEPOSIT_PASS_ITEM_ID] ?? 0) + 1
        writeGamification(transaction, userId, { ...state, inventory })
      }
      if (reservationSnap.exists) {
        transaction.update(reservationRef, {
          xpPenalty: result,
          xpPenaltyAppliedAt: Timestamp.now(),
          ...(refundExtraPax ? { extraPaxRefunded: true } : {}),
          ...(refundDepositPass ? { depositPassRefunded: true } : {}),
        })
      }
      return result
    }

    const wantShield = options?.consumeShield === true
      || reservationData.cancelShieldRequested === true
    const canShield = wantShield && inventoryQty(state, CANCEL_SHIELD_ITEM_ID) > 0
    const xpBefore = Math.max(0, Math.trunc(numberValue(state.xp)))
    const previousStrikes = Math.max(0, Math.trunc(numberValue(state.cancellationStrikeCount)))

    if (canShield) {
      const consumed = consumeInventoryItem(state, CANCEL_SHIELD_ITEM_ID, 1)
      const shielded: CancellationPenaltyResult = {
        applied: false,
        shielded: true,
        xpLost: 0,
        xpBefore,
        xpAfter: xpBefore,
        strikeCount: previousStrikes,
        percent: 0,
        nextPercent: penaltyForStrike(previousStrikes + 1).percent,
        promoLocked: isPromoLockedFromState(state),
        justLocked: false,
        warning: 'Has usado un Escudo de Mesa. Esta cancelación no te quita puntos ni cuenta como aviso.',
      }
      writeGamification(transaction, userId, consumed)
      if (reservationSnap.exists) {
        transaction.update(reservationRef, {
          xpPenalty: shielded,
          xpPenaltyAppliedAt: Timestamp.now(),
        })
      }
      return shielded
    }

    const result = computePendingPenalty(state)
    const nextIds = [...cancelledIds, reservationId].slice(-MAX_CANCELLED_RESERVATION_IDS)

    writeGamification(transaction, userId, {
      ...state,
      xp: result.xpAfter,
      cancellationStrikeCount: result.strikeCount,
      cancelledReservationIds: nextIds,
      xpPenaltyTotal: numberValue(state.xpPenaltyTotal) + result.xpLost,
      promoLocked: result.promoLocked,
    })

    if (reservationSnap.exists) {
      transaction.update(reservationRef, {
        xpPenalty: result,
        xpPenaltyAppliedAt: Timestamp.now(),
      })
    }

    return result
  })
}

/** Lo que se le devuelve al cliente al corregir un «No vino». */
export interface PenaltyRefund {
  xp: number
  shield: boolean
  strike: boolean
}

/**
 * Deshace en el estado del cliente el castigo guardado en una reserva: los puntos
 * perdidos, el aviso (y el bloqueo de promos si lo provocó esta falta) o el Escudo
 * de Mesa gastado. Función pura: no toca la base de datos.
 */
export function revertPenaltyState(
  state: Record<string, unknown>,
  rawPenalty: unknown,
  reservationId: string,
): { state: Record<string, unknown>; refund: PenaltyRefund } | null {
  if (!rawPenalty || typeof rawPenalty !== 'object' || Array.isArray(rawPenalty)) return null
  const penalty = rawPenalty as Record<string, unknown>
  if (penalty.free === true) return null

  if (penalty.shielded === true) {
    const inventory = { ...numberRecord(state.inventory) }
    inventory[CANCEL_SHIELD_ITEM_ID] = (inventory[CANCEL_SHIELD_ITEM_ID] ?? 0) + 1
    return { state: { ...state, inventory }, refund: { xp: 0, shield: true, strike: false } }
  }

  const cancelledIds = stringArray(state.cancelledReservationIds)
  // Si la falta no llegó a contar (no está en la lista), no hay aviso que quitar.
  const counted = cancelledIds.includes(reservationId)
  const xpLost = Math.max(0, Math.trunc(numberValue(penalty.xpLost)))
  const strikes = Math.max(0, Math.trunc(numberValue(state.cancellationStrikeCount)))
  const nextStrikes = counted ? Math.max(0, strikes - 1) : strikes
  const next: Record<string, unknown> = {
    ...state,
    xp: Math.max(0, Math.trunc(numberValue(state.xp))) + xpLost,
    xpPenaltyTotal: Math.max(0, numberValue(state.xpPenaltyTotal) - xpLost),
    cancellationStrikeCount: nextStrikes,
    cancelledReservationIds: cancelledIds.filter((id) => id !== reservationId),
  }
  // Solo se quita el bloqueo de promos si lo puso esta falta.
  if (penalty.justLocked === true) {
    next.promoLocked = nextStrikes >= promoLockStrikes()
  }
  return { state: next, refund: { xp: xpLost, shield: false, strike: counted } }
}

/**
 * El restaurante corrige un «No vino» marcado por error: se le devuelve al cliente
 * lo que perdió y la reserva queda sin castigo (si se vuelve a marcar, se castiga
 * de nuevo). Una sola vez: después ya no hay castigo guardado.
 */
export async function revertReservationCancellationPenalty(
  reservationId: string,
): Promise<PenaltyRefund | null> {
  if (!reservationId.trim()) return null
  const reservationRef = adminDb.collection('reservations').doc(reservationId)

  return adminDb.runTransaction(async (transaction) => {
    const reservationSnap = await transaction.get(reservationRef)
    const reservation = reservationSnap.data()
    if (!reservation || reservation.status !== 'confirmed' || !reservation.xpPenalty) return null
    const userId = typeof reservation.customerUid === 'string' ? reservation.customerUid : ''
    if (!userId) return null

    const userRef = adminDb.collection('users').doc(userId)
    const statsRef = userGamificationRef(userId)
    const [userSnap, statsSnap] = await Promise.all([transaction.get(userRef), transaction.get(statsRef)])
    const state = readGamificationFromDocs(statsSnap.data(), userSnap.data())
    const reverted = revertPenaltyState(state, reservation.xpPenalty, reservationId)

    if (reverted) {
      writeGamification(transaction, userId, reverted.state)
    }
    transaction.update(reservationRef, {
      xpPenalty: FieldValue.delete(),
      xpPenaltyAppliedAt: FieldValue.delete(),
      xpPenaltyRevertedAt: Timestamp.now(),
    })
    return reverted?.refund ?? null
  })
}
