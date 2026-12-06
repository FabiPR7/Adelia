import { describe, expect, it } from 'vitest'
import { championResumeDate, championRewardMessage, monthlyRewardCents, planDiscountForRank } from '../championRewards.ts'

describe('premio de Compite en el plan', () => {
  it('vuelve a cobrar un mes después, sin pasarse de 31 días (Lemon Squeezy)', () => {
    expect(championResumeDate(new Date('2026-12-01T00:00:00Z')).toISOString()).toBe('2027-01-01T00:00:00.000Z')
    const fromJan31 = championResumeDate(new Date('2027-01-31T00:00:00Z'))
    expect(fromJan31.getTime() - Date.parse('2027-01-31T00:00:00Z')).toBeLessThanOrEqual(31 * 24 * 60 * 60 * 1000)
  })

  it('reparte 100 / 50 / 25 % por puesto con una liga grande', () => {
    expect(planDiscountForRank(1, 40)).toBe(100)
    expect(planDiscountForRank(3, 40)).toBe(100)
    expect(planDiscountForRank(4, 40)).toBe(50)
    expect(planDiscountForRank(8, 40)).toBe(50)
    expect(planDiscountForRank(9, 40)).toBe(25)
    expect(planDiscountForRank(18, 40)).toBe(25)
    expect(planDiscountForRank(19, 40)).toBe(0)
  })

  it('sin rivales suficientes no hay premio, y solo cuenta la mitad de arriba', () => {
    expect(planDiscountForRank(1, 4)).toBe(0)
    expect(planDiscountForRank(1, 5)).toBe(100)
    expect(planDiscountForRank(2, 5)).toBe(100)
    expect(planDiscountForRank(3, 5)).toBe(0)
    expect(planDiscountForRank(3, 6)).toBe(100)
    expect(planDiscountForRank(8, 15)).toBe(0)
    expect(planDiscountForRank(8, 16)).toBe(50)
    expect(planDiscountForRank(18, 35)).toBe(0)
    expect(planDiscountForRank(18, 36)).toBe(25)
  })

  it('un mes de plan con IVA, por el porcentaje', () => {
    expect(monthlyRewardCents(5999, 21, 100)).toBe(7259)
    expect(monthlyRewardCents(5999, 21, 50)).toBe(3630)
    expect(monthlyRewardCents(3999, 21, 25)).toBe(1210)
  })

  it('explica al local qué ha ganado', () => {
    expect(championRewardMessage({ status: 'applied', percent: 100, amountCents: 7259 })).toContain('mes gratis')
    expect(championRewardMessage({ status: 'applied', percent: 50, amountCents: 3630 })).toMatch(/50 %.*36,30/)
    expect(championRewardMessage({ status: 'pending_manual', percent: 25 })).toContain('próximos días')
    expect(championRewardMessage({ status: 'no_paid_plan', percent: 100 })).toContain('Sala o Local')
    expect(championRewardMessage({ status: 'lifetime', percent: 100 })).toBe('')
    expect(championRewardMessage({ status: 'already', percent: 100 })).toBe('')
  })
})
