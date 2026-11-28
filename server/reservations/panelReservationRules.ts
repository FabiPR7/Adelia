// Reglas del panel del restaurante sobre sus reservas. Están en el servidor para
// que no se puedan saltar llamando a la API directamente (el panel las repite
// solo para avisar antes).

/** La asistencia se puede marcar desde 15 min antes de la hora de la reserva. */
export const ATTENDANCE_EARLY_MS = 15 * 60_000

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

/**
 * Pasar lista («Asistió» o «No vino»). Devuelve por qué no se puede, o null.
 * - Solo cuando llega la hora: una falta en una reserva futura castigaría al cliente.
 * - Nunca sobre una reserva cancelada (por el cliente o por el local): daría XP o
 *   castigaría sin motivo. Solo se puede corregir un «No vino» ya marcado.
 */
export function attendanceChangeBlock(
  current: StoredReservationState,
  nowMs: number,
): RuleBlock | null {
  if (current.startMs && current.startMs > nowMs + ATTENDANCE_EARLY_MS) {
    return { httpStatus: 400, error: 'Aún no ha llegado la hora de esta reserva: la asistencia se marca cuando pase.' }
  }
  if (current.status === 'cancelled' && !current.noShow) {
    return { httpStatus: 409, error: 'Esta reserva está cancelada: no se puede marcar la asistencia.' }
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
  if (next.status !== 'cancelled' && next.slotChanged && next.startMs <= nowMs) {
    return { httpStatus: 400, error: 'No se puede mover una reserva a una hora que ya ha pasado.' }
  }
  // «Asistió» antes de la hora daría XP al cliente sin haber venido.
  if (next.status === 'confirmed' && next.startMs > nowMs + ATTENDANCE_EARLY_MS) {
    return { httpStatus: 400, error: 'Aún no ha llegado la hora de esta reserva: «Asistió» se marca cuando pase.' }
  }
  return null
}

/**
 * Si la visita cuenta para la promo, lo decide el servidor (no el panel):
 * - con gasto mínimo, solo vale lo verificado con el PIN («eligible» ya guardado);
 *   si no, queda «pending» hasta verificarlo;
 * - con promo sin gasto mínimo, cuenta al asistir;
 * - sin promo, o si no vino, no aplica.
 */
export function promotionVisitStatusFor(
  reservation: { minimumSpendCents?: unknown; promotionId?: unknown; promotionVisitStatus?: unknown },
  status: 'confirmed' | 'cancelled',
): 'eligible' | 'pending' | 'n/a' {
  if (status === 'cancelled') return 'n/a'
  const minimum = typeof reservation.minimumSpendCents === 'number' ? reservation.minimumSpendCents : 0
  if (minimum > 0) return reservation.promotionVisitStatus === 'eligible' ? 'eligible' : 'pending'
  return typeof reservation.promotionId === 'string' && reservation.promotionId ? 'eligible' : 'n/a'
}
