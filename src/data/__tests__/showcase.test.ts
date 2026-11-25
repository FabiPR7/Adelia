import { describe, expect, it } from 'vitest'
import { SHOWCASE_MAX, cleanShowcaseKeys, normalizeShowcaseKey, resolveShowcase, showcaseCandidates } from '../showcase'

const badges = [
  { id: 'impecable', name: 'Impecable', tier: 'silver' as const },
  { id: 'favorito', name: 'Favorito', tier: 'gold' as const },
  { id: 'iman', name: 'Imán de clientes', tier: null },
]
const trophies = [
  { month: '2026-10', league: 'reservations', rank: 1, scope: 'city' as const },
  { month: '2026-09', league: 'rating', rank: 3, scope: 'city' as const },
  { month: '2026-09', league: 'reservations', rank: 2, scope: 'spain' as const },
]

describe('vitrina', () => {
  it('solo ofrece insignias conseguidas y trofeos del podio de su ciudad', () => {
    const keys = showcaseCandidates(badges, trophies).map((item) => item.key)
    expect(keys).toEqual(['trophy:2026-10:reservations', 'trophy:2026-09:rating', 'badge:favorito', 'badge:impecable'])
  })

  it('acepta las claves antiguas, quita lo que ya no tiene y como mucho 5', () => {
    expect(normalizeShowcaseKey('impecable')).toBe('badge:impecable')
    expect(normalizeShowcaseKey('<script>')).toBeNull()
    const candidates = showcaseCandidates(badges, trophies)
    expect(cleanShowcaseKeys(['impecable', 'badge:iman', 'trophy:2026-10:reservations', 'impecable'], candidates)).toEqual([
      'badge:impecable',
      'trophy:2026-10:reservations',
    ])
    const many = Array.from({ length: 9 }, (_, index) => ({ id: `b_${'abcdefghi'[index]}`, name: 'X', tier: 'bronze' as const }))
    expect(cleanShowcaseKeys(many.map((badge) => badge.id), showcaseCandidates(many, []))).toHaveLength(SHOWCASE_MAX)
  })

  it('si no eligió nada, enseña lo mejor que tiene', () => {
    const items = resolveShowcase([], showcaseCandidates(badges, trophies))
    expect(items[0]).toMatchObject({ key: 'trophy:2026-10:reservations', tier: 'gold', name: '1.º en reservas' })
    expect(items).toHaveLength(4)
  })
})
