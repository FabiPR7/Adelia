import { describe, expect, it } from 'vitest'
import { defaultPromotionInput, validatePromotionInput, type PromotionInput } from '../company'
import { generatePromotionPinCode } from '../../utils/promotionPin'

function promo(type: PromotionInput['type'], extra: Partial<PromotionInput> = {}): PromotionInput {
  return {
    ...defaultPromotionInput(type),
    title: 'Café gratis',
    description: 'Con tu desayuno',
    offer: { kind: 'custom', bundleGet: null, bundlePay: null, discountPercent: null, fixedPriceCents: null, customLabel: 'Café gratis' },
    ...extra,
  }
}

describe('reglas de una promoción', () => {
  it('una válida pasa', () => {
    expect(validatePromotionInput(promo('time_limited'), [], null)).toBeNull()
  })

  it('«Otro / personalizado» necesita etiqueta (si no, el cliente veía «Personalizada»)', () => {
    const empty = promo('time_limited', { offer: { ...promo('time_limited').offer, customLabel: '  ' } })
    expect(validatePromotionInput(empty, [], null)).toMatch(/etiqueta destacada/)
  })

  it('la franja tiene que ser una hora de verdad y no la misma de inicio y fin', () => {
    expect(validatePromotionInput(promo('time_limited', { activeFromTime: 'ab:cd' }), [], null)).toMatch(/13:00/)
    expect(validatePromotionInput(promo('time_limited', { activeFromTime: '13:00', activeToTime: '13:00' }), [], null)).toMatch(/misma/)
  })

  it('franja que pasa de medianoche: sí en franja horaria, no en asistencia puntual', () => {
    expect(validatePromotionInput(promo('time_limited', { activeFromTime: '22:00', activeToTime: '02:00' }), [], null)).toBeNull()
    expect(validatePromotionInput(promo('attendance', { activeFromTime: '22:00', activeToTime: '02:00' }), [], null)).toMatch(/medianoche/)
  })

  it('plazas, usos y gasto mínimo en números enteros y con sentido', () => {
    expect(validatePromotionInput(promo('time_limited', { maxRedemptions: 2.5 }), [], null)).toMatch(/plazas/)
    expect(validatePromotionInput(promo('time_limited', { maxRedemptions: 0 }), [], null)).toMatch(/plazas/)
    expect(validatePromotionInput(promo('time_limited', { maxClaimsPerCustomer: 0 }), [], null)).toMatch(/usos/)
    expect(validatePromotionInput(promo('time_limited', { minimumSpendEnabled: true, minimumSpendCents: 1250.5 }), [], null)).toMatch(/gasto mínimo/)
    expect(validatePromotionInput(promo('time_limited', { minimumSpendEnabled: true, minimumSpendCents: 1250 }), [], null)).toBeNull()
  })
})

describe('PIN de canje', () => {
  it('siempre 4 cifras', () => {
    for (let index = 0; index < 200; index += 1) {
      expect(generatePromotionPinCode()).toMatch(/^[1-9]\d{3}$/)
    }
  })
})
