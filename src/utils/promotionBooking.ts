import type { PublicPromotion } from '../services/publicPromotions'
import type { AppUser } from '../types'
import type { User } from 'firebase/auth'


export function isPromoTimeConstrained(promotion: PublicPromotion): boolean {
  return promotion.type === 'time_limited' || promotion.type === 'attendance'
}

export function canRedeemPromotionAsCustomer(
  user: User | null | undefined,
  profile: AppUser | null | undefined,
): boolean {
  return Boolean(user && profile?.role === 'customer')
}

export function buildPromotionBookingHref(
  companySlug: string,
  promotionId: string,
  options?: { fromPromotions?: boolean },
): string {
  const params = new URLSearchParams({ reservar: '1', promo: promotionId })
  if (options?.fromPromotions) {
    params.set('from', 'promociones')
  }
  return `/reservar/${encodeURIComponent(companySlug)}?${params.toString()}`
}

export function buildPromotionLandingPath(companySlug: string, promotionId: string): string {
  return `/reservar/${encodeURIComponent(companySlug)}/promo/${encodeURIComponent(promotionId)}`
}

/**
 * Al tocar una promo: el cliente va a su ficha en «Promos» (sabe si se reserva, se
 * consume en el local o es de visitas, y lleva su progreso); quien no tiene cuenta, a
 * la página del premio, que le invita a registrarse. Antes iba directa a reservar,
 * también en locales sin reservas.
 */
export function buildPromotionOpenHref(
  promotion: { companySlug: string; id: string },
  isCustomer: boolean,
): string {
  if (!isCustomer) return buildPromotionLandingPath(promotion.companySlug, promotion.id)
  const params = new URLSearchParams({ local: promotion.companySlug, promo: promotion.id })
  return `/app/promociones?${params.toString()}`
}

/** Sin plazas: ya se han canjeado todas. */
export function isPromotionSoldOut(promotion: { maxRedemptions: number | null; currentRedemptions: number }): boolean {
  return promotion.maxRedemptions != null && promotion.maxRedemptions > 0
    && promotion.currentRedemptions >= promotion.maxRedemptions
}





export function getPromoBookingHint(promotion: PublicPromotion): string {
  const from = promotion.activeFromTime
  const to = promotion.activeToTime

  if (promotion.type === 'time_limited') {
    return `Promo activa de ${from} a ${to}. Elige una hora dentro de ese tramo.`
  }

  if (promotion.type === 'attendance') {
    const grace = promotion.arrivalWindowMinutes ?? 30
    return `Asistencia puntual de ${from} a ${to}. Solo la primera hora libre del tramo. Debes confirmar tu asistencia en el local en ${grace} min o pierdes la promo.`
  }

  return ''
}
