import { describe, expect, it } from 'vitest'
import { championResumeDate, championRewardMessage } from '../championRewards.ts'

describe('mes gratis del campeón', () => {
  it('vuelve a cobrar un mes después, sin pasarse de 31 días', () => {
    expect(championResumeDate(new Date('2026-12-01T00:00:00Z')).toISOString()).toBe('2027-01-01T00:00:00.000Z')
    const fromJan31 = championResumeDate(new Date('2027-01-31T00:00:00Z'))
    expect(fromJan31.getTime() - Date.parse('2027-01-31T00:00:00Z')).toBeLessThanOrEqual(31 * 24 * 60 * 60 * 1000)
  })

  it('explica al local qué pasó con su mes gratis', () => {
    expect(championRewardMessage('applied')).toContain('no te cobraremos')
    expect(championRewardMessage('pending_api_key')).toContain('próximos días')
    expect(championRewardMessage('no_paid_plan')).toContain('Sala o Local')
    expect(championRewardMessage('lifetime')).toBe('')
  })
})
