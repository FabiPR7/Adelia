/**
 * Oferta de lanzamiento: un pago único de 199 € da el plan Local para siempre.
 * Solo se puede comprar hasta el 1 de enero de 2027 (hora de España).
 */
export const LIFETIME_OFFER = {
  /** Precio en euros, sin IVA (si cambia, cambia también el precio en Stripe). */
  price: 199,
  priceLabel: '199',
  planName: 'Local',
  /** 1/1/2027 a las 00:00 en Madrid (invierno, UTC+1). */
  endsAt: new Date('2027-01-01T00:00:00+01:00'),
} as const

export function isLifetimeOfferActive(now = new Date()): boolean {
  return now.getTime() < LIFETIME_OFFER.endsAt.getTime()
}

export function lifetimeOfferTimeLeft(now = new Date()): { days: number; hours: number; minutes: number } {
  const ms = Math.max(0, LIFETIME_OFFER.endsAt.getTime() - now.getTime())
  return {
    days: Math.floor(ms / 86_400_000),
    hours: Math.floor((ms % 86_400_000) / 3_600_000),
    minutes: Math.floor((ms % 3_600_000) / 60_000),
  }
}
