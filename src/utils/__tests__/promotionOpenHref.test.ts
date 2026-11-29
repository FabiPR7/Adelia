import { describe, expect, it } from 'vitest'
import { buildPromotionOpenHref, isPromotionSoldOut } from '../promotionBooking'

describe('buildPromotionOpenHref', () => {
  it('el cliente va a su ficha en Promos y quien no tiene cuenta a la página del premio', () => {
    const promo = { companySlug: 'carol', id: 'p1' }
    expect(buildPromotionOpenHref(promo, true)).toBe('/app/promociones?local=carol&promo=p1')
    expect(buildPromotionOpenHref(promo, false)).toBe('/reservar/carol/promo/p1')
  })
})

describe('isPromotionSoldOut', () => {
  it('solo cuando hay tope y se ha llegado', () => {
    expect(isPromotionSoldOut({ maxRedemptions: 5, currentRedemptions: 5 })).toBe(true)
    expect(isPromotionSoldOut({ maxRedemptions: 5, currentRedemptions: 4 })).toBe(false)
    expect(isPromotionSoldOut({ maxRedemptions: null, currentRedemptions: 40 })).toBe(false)
  })
})
