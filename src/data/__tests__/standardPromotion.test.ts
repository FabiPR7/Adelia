import { describe, expect, it } from 'vitest'
import { planAllowsPromotionType, planMaxPromosOfType } from '../companyPlanLimits'
import { defaultPromotionInput, validatePromotionInput } from '../../types/company'
import { resolvePromotionDetail } from '../../utils/promotionOffer'

describe('promoción «Normal» (siempre disponible)', () => {
  it('va en Sala (3) y Local (10), no en el plan gratis', () => {
    expect(planAllowsPromotionType('free', 'standard')).toBe(false)
    expect(planMaxPromosOfType('basic', 'standard')).toBe(3)
    expect(planMaxPromosOfType('premium', 'standard')).toBe(10)
  })

  it('no pide horario ni reservas', () => {
    const input = {
      ...defaultPromotionInput('standard'),
      title: 'Patatas al 50 %',
      description: 'Todas las raciones de patatas a mitad de precio.',
      offer: { ...defaultPromotionInput('standard').offer, kind: 'discount' as const, discountPercent: 50 },
    }
    expect(input.activeFromTime).toBe('')
    expect(input.activeToTime).toBe('')
    expect(validatePromotionInput(input, [], null)).toBeNull()
  })

  it('al cliente le dice que está siempre', () => {
    expect(resolvePromotionDetail({ type: 'standard' } as Parameters<typeof resolvePromotionDetail>[0])).toBe('Siempre disponible')
  })
})
