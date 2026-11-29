import { describe, expect, it, vi } from 'vitest'

vi.mock('../../firebase-admin.ts', () => ({ adminDb: {} }))

const { companyMissionProgress, defaultCompanyGamificationState, getWeekKey, getMonthKey } = await import('../companyProgress.ts')

function visit(id: string, startTime: Date, pax = 2) {
  return { id, status: 'confirmed', startTime, pax, clientEmail: `${id}@x.es`, clientPhone: '', clientName: id }
}

describe('retos del local con la hora de España', () => {
  it('el lunes a las 00:30 de España ya es la semana nueva', () => {
    // Domingo 23:30 UTC = lunes 00:30 en Madrid (invierno).
    const mondayMadrid = new Date('2026-11-29T23:30:00Z')
    const sundayMadrid = new Date('2026-11-29T22:30:00Z')
    expect(getWeekKey(mondayMadrid)).not.toBe(getWeekKey(sundayMadrid))
    expect(getWeekKey(mondayMadrid)).toBe('2026-W49')
  })

  it('el día 1 a las 00:30 de España ya es el mes nuevo', () => {
    expect(getMonthKey(new Date('2026-11-30T23:30:00Z'))).toBe('2026-12')
    expect(getMonthKey(new Date('2026-11-30T22:30:00Z'))).toBe('2026-11')
  })

  it('una reserva del domingo noche no cuenta en la semana que empieza el lunes', () => {
    const now = new Date('2026-12-01T12:00:00Z')
    const progress = companyMissionProgress(defaultCompanyGamificationState(), {
      reservations: [
        visit('a', new Date('2026-11-29T22:30:00Z')), // domingo 23:30 Madrid: semana anterior
        visit('b', new Date('2026-11-29T23:30:00Z')), // lunes 00:30 Madrid: esta semana
      ],
      reviews: [],
      activePromotionCount: 0,
      reviewAdelinas: 0,
      reviewCount: 0,
      reviewRatingSum: 0,
      now,
    })
    expect(progress.weekKey).toBe('2026-W49')
    expect(progress.monthKey).toBe('2026-12')
    const servicio = progress.weekly.find((row) => row.mission.id === 'servicio_semana' || row.mission.id === 'ritmo_semana')
    if (servicio) expect(servicio.current).toBe(1)
    for (const row of [...progress.weekly, ...progress.monthly, ...progress.historical]) {
      expect(row.current).toBeLessThanOrEqual(row.mission.target)
      expect(row.progress).toBeGreaterThanOrEqual(0)
      expect(row.progress).toBeLessThanOrEqual(1)
    }
  })

  it('un reto ya dado sale hecho y lleno aunque hoy no llegue', () => {
    const now = new Date('2026-12-01T12:00:00Z')
    const base = companyMissionProgress(defaultCompanyGamificationState(), {
      reservations: [], reviews: [], activePromotionCount: 0, reviewAdelinas: 0, reviewCount: 0, reviewRatingSum: 0, now,
    })
    const first = base.weekly[0]
    const state = { ...defaultCompanyGamificationState(), weeklyCompleted: [first.mission.id] }
    const done = companyMissionProgress(state, {
      reservations: [], reviews: [], activePromotionCount: 0, reviewAdelinas: 0, reviewCount: 0, reviewRatingSum: 0, now,
    })
    const row = done.weekly.find((item) => item.mission.id === first.mission.id)!
    expect(row.completed).toBe(true)
    expect(row.progress).toBe(1)
    expect(row.current).toBe(row.mission.target)
    expect(done.weeklyBonus.completedCount).toBe(1)
  })
})
