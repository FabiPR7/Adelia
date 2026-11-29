import { describe, expect, it } from 'vitest'
import { nextWeekStart } from '../missionNudges'
import { getMonthKey, getWeekKey } from '../gamificationProgress'

describe('semana de misiones con la hora de España', () => {
  it('el domingo a las 23:30 de Madrid aún es esa semana y termina en 30 min', () => {
    const sundayLate = new Date('2026-11-29T22:30:00Z') // 23:30 en Madrid
    expect(nextWeekStart(sundayLate).toISOString()).toBe('2026-11-29T23:00:00.000Z')
    expect(getWeekKey(sundayLate)).toBe('2026-W48')
  })

  it('el lunes a las 00:30 de Madrid ya es la semana siguiente (aunque en UTC sea domingo)', () => {
    const mondayEarly = new Date('2026-11-29T23:30:00Z') // lunes 00:30 en Madrid
    expect(getWeekKey(mondayEarly)).toBe('2026-W49')
    expect(nextWeekStart(mondayEarly).toISOString()).toBe('2026-12-06T23:00:00.000Z')
  })

  it('el mes cambia a la medianoche de Madrid', () => {
    expect(getMonthKey(new Date('2026-11-30T23:30:00Z'))).toBe('2026-12')
  })
})
