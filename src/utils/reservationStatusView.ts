import type { Reservation, ReservationStatus } from '../types'

export type ReservationTone = 'ok' | 'info' | 'warn' | 'muted' | 'danger'

/**
 * Cómo se llama el estado de una reserva en el panel, igual en todas partes
 * (Inicio, lista, por mesas, clientes e informes):
 *  - «Reservada»: aún no ha llegado la hora.
 *  - «Por marcar»: ya pasó la hora y falta decir si vino.
 *  - «Asistió», «No vino» o «Cancelada».
 */
export function reservationStatusView(
  reservation: Pick<Reservation, 'status' | 'noShow' | 'startTime'>,
  now: number = Date.now(),
): { label: string; tone: ReservationTone } {
  if (reservation.status === 'cancelled') {
    return reservation.noShow ? { label: 'No vino', tone: 'danger' } : { label: 'Cancelada', tone: 'muted' }
  }
  if (reservation.status === 'confirmed') return { label: 'Asistió', tone: 'ok' }
  return reservation.startTime.getTime() <= now
    ? { label: 'Por marcar', tone: 'warn' }
    : { label: 'Reservada', tone: 'info' }
}

/** Nombres del selector de estado al crear o editar una reserva. */
export const RESERVATION_STATUS_LABELS: Record<ReservationStatus, string> = {
  completed: 'Reservada',
  confirmed: 'Asistió',
  cancelled: 'Cancelada',
}
