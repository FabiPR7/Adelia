import { describe, expect, it, vi } from 'vitest'

vi.mock('../../firebase-admin.ts', () => ({ adminDb: {} }))

const { parseBusinessRules } = await import('../businessRules.ts')

describe('premios de la liga en la base de datos', () => {
  it('sin nada guardado: 500/300/200, 50 el top 10 y 3 locales como mínimo', () => {
    const rules = parseBusinessRules({})
    expect(rules.leaguePrizeXp).toEqual([500, 300, 200])
    expect(rules.leagueTop10Xp).toBe(50)
    expect(rules.leaguePrizeMinRestaurants).toBe(3)
  })

  it('se pueden cambiar desde la base de datos; un valor raro no rompe nada', () => {
    expect(parseBusinessRules({ leaguePrizeXp: [800, 400, 100], leaguePrizeMinRestaurants: 4 })).toMatchObject({
      leaguePrizeXp: [800, 400, 100],
      leaguePrizeMinRestaurants: 4,
    })
    expect(parseBusinessRules({ leaguePrizeXp: [1, 'dos'], leaguePrizeMinRestaurants: -2 })).toMatchObject({
      leaguePrizeXp: [500, 300, 200],
      leaguePrizeMinRestaurants: 3,
    })
  })
})
