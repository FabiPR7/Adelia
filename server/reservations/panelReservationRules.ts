// Reglas del panel del restaurante sobre sus reservas. Están en el servidor para
// que no se puedan saltar llamando a la API directamente (el panel las repite
// solo para avisar antes). Los plazos vienen de appConfig/businessRules.

export interface StoredReservationState {
  status: string
  noShow: boolean
  /** Hora de la reserva en ms (0 si no se sabe). */
  startMs: number
}

export interface RuleBlock {
  httpStatus: 400 | 409
  error: string
}

/** Plazos para pasar lista (de la base de datos). */
export interface AttendanceWindow {
  /** Desde cuántos minutos antes de la hora. */
  earlyMinutes: number
  /** Hasta cuántos días después. */
  maxDays: number
}

const DAY_MS = 24 * 60 * 60_000

function daysLabel(days: number): string {
  return days === 1 ? '1 día' : `${days} días`
}

/**
 * Pasar lista («Asistió» o «No vino»). Devuelve por qué no se puede, o null.
 * - Solo cuando llega la hora: una falta en una reserva futura castigaría al cliente.
 * - Solo los primeros días: marcar semanas después castigaría (o premiaría) sin que
 *   nadie se acuerde ya de si vino.
 * - Nunca sobre una reserva cancelada (por el cliente o por el local): daría XP o
 *   castigaría sin motivo. Solo se puede corregir un «No vino» ya marcado.
 */
export function attendanceChangeBlock(
  current: StoredReservationState,
  nowMs: number,
  window: AttendanceWindow,
): RuleBlock | null {
  if (current.startMs && current.startMs > nowMs + window.earlyMinutes * 60_000) {
    return { httpStatus: 400, error: 'Aún no ha llegado la hora de esta reserva: la asistencia se marca cuando pase.' }
  }
  if (current.startMs && nowMs - current.startMs > window.maxDays * DAY_MS) {
    return {
      httpStatus: 400,
      error: `Han pasado más de ${daysLabel(window.maxDays)} desde esta reserva: ya no se puede marcar ni cambiar la asistencia.`,
    }
  }
  if (current.status === 'cancelled' && !current.noShow) {
    return { httpStatus: 409, error: 'Esta reserva está cancelada: no se puede marcar la asistencia.' }
  }
  return null
}

/** Cancelar desde el restaurante: solo reservas vivas que aún no han pasado. */
export function restaurantCancelBlock(current: StoredReservationState, nowMs: number): RuleBlock | null {
  if (current.status === 'cancelled') {
    return { httpStatus: 409, error: 'Esta reserva ya estaba cancelada.' }
  }
  // Pasada: «No vino» se marca en el control de asistencia (cancelarla borraba la falta).
  if (current.startMs && current.startMs <= nowMs) {
    return { httpStatus: 400, error: 'Esta reserva ya ha pasado: usa el control de asistencia para marcar si vino.' }
  }
  return null
}

/** Editar una reserva desde el panel. Devuelve por qué no se puede, o null. */
export function editReservationBlock(
  current: StoredReservationState,
  next: { status: string; startMs: number; slotChanged: boolean },
  nowMs: number,
): RuleBlock | null {
  // Cancelada: los avisos y la fianza ya se gestionaron.
  if (current.status === 'cancelled') {
    return { httpStatus: 409, error: 'Esta reserva está cancelada: no se puede editar.' }
  }
  // Pasada: eso se arregla con el control de asistencia.
  if (current.startMs && current.startMs <= nowMs) {
    return { httpStatus: 400, error: 'No se puede editar una reserva que ya ha pasado. Usa el control de asistencia.' }
  }
  // La asistencia se marca en su control, no al editar (antes daba XP antes de la hora).
  if (next.status !== 'completed' && next.status !== 'cancelled') {
    return { httpStatus: 400, error: '«Asistió» se marca en el control de asistencia, cuando llega la hora.' }
  }
  if (next.status !== 'cancelled' && next.slotChanged && !(next.startMs > nowMs)) {
    return { httpStatus: 400, error: 'No se puede mover una reserva a una hora que ya ha pasado.' }
  }
  return null
}

/**
 * Si la visita cuenta para la promo, lo decide el servidor (no el panel):
 * - con gasto mínimo, solo vale lo verificado con el PIN (`minSpendVerification`,
 *   que se guarda aparte: así corregir un «No vino» no borra lo ya verificado);
 *   si no, queda «pending» hasta verificarlo;
 * - con promo sin gasto mínimo, cuenta al asistir;
 * - sin promo, o si no vino, no aplica.
 */
export function promotionVisitStatusFor(
  reservation: {
    minimumSpendCents?: unknown
    promotionId?: unknown
    minSpendVerification?: unknown
  },
  status: 'confirmed' | 'cancelled',
): 'eligible' | 'pending' | 'n/a' {
  if (status === 'cancelled') return 'n/a'
  const minimum = typeof reservation.minimumSpendCents === 'number' ? reservation.minimumSpendCents : 0
  if (minimum > 0) {
    const verification = reservation.minSpendVerification as { meetsMinimumSpend?: unknown } | undefined
    return verification?.meetsMinimumSpend === true ? 'eligible' : 'pending'
  }
  return typeof reservation.promotionId === 'string' && reservation.promotionId ? 'eligible' : 'n/a'
}
