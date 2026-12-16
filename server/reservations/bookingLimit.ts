/** Reservas activas que una misma persona puede tener en un local el mismo día. */
export const MAX_ACTIVE_BOOKINGS_PER_DAY = 2

export function bookingLimitMessage(): string {
  return `Ya tienes ${MAX_ACTIVE_BOOKINGS_PER_DAY} reservas en este restaurante ese día. Si sois más, elige una mesa más grande o habla con el local.`
}

/** Cuántas reservas activas (no canceladas) tiene esa persona en este local, de las de ese día. */
export function countActiveBookingsHere(rows: Array<{ companyId?: unknown; status?: unknown }>, companyId: string): number {
  return rows.filter((row) => row.companyId === companyId && row.status !== 'cancelled').length
}

/** ¿Ya ha llegado al tope y esta nueva reserva no se acepta? */
export function reachedBookingLimit(rows: Array<{ companyId?: unknown; status?: unknown }>, companyId: string): boolean {
  return countActiveBookingsHere(rows, companyId) >= MAX_ACTIVE_BOOKINGS_PER_DAY
}
