import { describe, expect, it } from 'vitest'
import { ACHIEVEMENTS, cuisineMatches } from '../achievements'
import { SHOWCASE_MAX, cleanShowcaseKeys, normalizeShowcaseKey, resolveShowcase, showcaseCandidates } from '../showcase'

const achievements = [
  { id: 'visits_1000', earned: true },
  { id: 'wine', earned: true },
  { id: 'reviews_10', earned: true },
  { id: 'qr_1000', earned: false },
]
const trophies = [
  { month: '2026-10', league: 'reservations', rank: 1, scope: 'city' as const },
  { month: '2026-09', league: 'rating', rank: 3, scope: 'city' as const },
  { month: '2026-09', league: 'reservations', rank: 2, scope: 'spain' as const },
]

describe('vitrina', () => {
  it('ofrece trofeos de liga de su ciudad y logros conseguidos, de más raro a menos', () => {
    const keys = showcaseCandidates(achievements, trophies).map((item) => item.key)
    expect(keys).toEqual([
      'trophy:2026-10:reservations',
      'trophy:2026-09:rating',
      'ach:visits_1000',
      'ach:wine',
      'ach:reviews_10',
    ])
    expect(showcaseCandidates(achievements, trophies)[0].art).toBe('/trophies/league_1.webp')
  })

  it('ignora las claves antiguas de insignias, lo que ya no tiene y como mucho 5', () => {
    expect(normalizeShowcaseKey('impecable')).toBeNull()
    expect(normalizeShowcaseKey('badge:impecable')).toBeNull()
    expect(normalizeShowcaseKey('ach:wine')).toBe('ach:wine')
    const candidates = showcaseCandidates(achievements, trophies)
    expect(cleanShowcaseKeys(['ach:wine', 'ach:qr_1000', 'trophy:2026-10:reservations', 'ach:wine'], candidates)).toEqual([
      'ach:wine',
      'trophy:2026-10:reservations',
    ])
    const all = ACHIEVEMENTS.filter((def) => def.group !== 'league').map((def) => ({ id: def.id, earned: true }))
    expect(cleanShowcaseKeys(all.map((item) => `ach:${item.id}`), showcaseCandidates(all, []))).toHaveLength(SHOWCASE_MAX)
  })

  it('si no eligió nada, enseña lo mejor que tiene', () => {
    const items = resolveShowcase([], showcaseCandidates(achievements, trophies))
    expect(items[0]).toMatchObject({ key: 'trophy:2026-10:reservations', name: '1.º en reservas' })
    expect(items).toHaveLength(5)
  })
})

describe('trofeos de cocina', () => {
  const def = (id: string) => ACHIEVEMENTS.find((item) => item.id === id)!
  it('se activan con platos de la carta o el tipo de local', () => {
    expect(cuisineMatches(def('kebab'), ['Döner kebab mixto'], [])).toBe(true)
    expect(cuisineMatches(def('pizza'), ['Pizza margarita'], [])).toBe(true)
    expect(cuisineMatches(def('pizza'), ['Ensalada césar'], [])).toBe(false)
    expect(cuisineMatches(def('wine'), [], ['wine_bar'])).toBe(true)
    expect(cuisineMatches(def('burger'), ['Hamburguesas de la casa'], [])).toBe(true)
  })
})
