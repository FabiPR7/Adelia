/** Reservas activas que una misma persona puede tener en un local el mismo día. */
export const MAX_ACTIVE_BOOKINGS_PER_DAY = 2

export function bookingLimitMessage(): string {
  return `Ya tienes ${MAX_ACTIVE_BOOKINGS_PER_DAY} reservas en este restaurante ese día. Si sois más, elige una mesa más grande o habla con el local.`
}
