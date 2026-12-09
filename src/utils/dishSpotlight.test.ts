import { describe, expect, it } from 'vitest'
import { formatSpotlightPrice, pickSpotlightDishes } from './dishSpotlight'

const dish = (name: string) => ({ name, description: '', photoUrl: `https://x/${name}.jpg`, priceCents: 1000, priceCurrency: 'EUR' })

describe('pancarta de platos', () => {
  it('reparte entre restaurantes antes de repetir local', () => {
    const picked = pickSpotlightDishes([
      { id: 'a', name: 'A', slug: 'a', photoDishes: [dish('a1'), dish('a2'), dish('a3')] },
      { id: 'b', name: 'B', slug: 'b', photoDishes: [dish('b1')] },
      { id: 'c', name: 'C', slug: 'c', photoDishes: [dish('c1'), dish('c2')] },
    ], 10, () => 0.5)
    expect(new Set(picked.slice(0, 3).map((item) => item.restaurant.id)).size).toBe(3)
    expect(picked).toHaveLength(6)
    expect(new Set(picked.map((item) => item.key)).size).toBe(6)
  })

  it('con un solo local, enseña sus platos', () => {
    const picked = pickSpotlightDishes([{ id: 'a', name: 'A', slug: 'a', photoDishes: [dish('a1'), dish('a2')] }])
    expect(picked).toHaveLength(2)
  })

  it('sin platos con foto, nada', () => {
    expect(pickSpotlightDishes([{ id: 'a', name: 'A', slug: 'a' }])).toEqual([])
  })

  it('respeta el máximo', () => {
    const many = Array.from({ length: 8 }, (_, index) => ({ id: `r${index}`, name: 'R', slug: 'r', photoDishes: [dish('x'), dish('y')] }))
    expect(pickSpotlightDishes(many, 10)).toHaveLength(10)
  })

  it('precio en euros', () => {
    expect(formatSpotlightPrice(1250)).toMatch(/12,50/)
    expect(formatSpotlightPrice(null)).toBe('')
  })
})
