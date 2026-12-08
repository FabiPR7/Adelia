import { describe, expect, it } from 'vitest'
import {
  clusterScreenPoints,
  countPromotionsByCompany,
  markerSizeForGap,
  nearestNeighborDistances,
  promoTierForCount,
  summarizePromotionsByCompany,
} from '../mapMarkerLayout'

describe('nearestNeighborDistances', () => {
  it('measures each point against its closest neighbour', () => {
    const distances = nearestNeighborDistances([
      { x: 0, y: 0 },
      { x: 30, y: 40 },
      { x: 300, y: 0 },
    ])

    expect(distances[0]).toBe(50)
    expect(distances[1]).toBe(50)
    expect(Math.round(distances[2])).toBe(273)
  })

  it('treats a lonely point as having all the room it needs', () => {
    expect(nearestNeighborDistances([{ x: 10, y: 10 }])).toEqual([Number.POSITIVE_INFINITY])
  })
})

describe('markerSizeForGap', () => {
  it('shrinks markers as they get closer together', () => {
    expect(markerSizeForGap(Number.POSITIVE_INFINITY)).toBe('large')
    expect(markerSizeForGap(120)).toBe('large')
    expect(markerSizeForGap(80)).toBe('medium')
    expect(markerSizeForGap(20)).toBe('small')
  })
})

describe('promoTierForCount', () => {
  it('caps the highlight at three promotions', () => {
    expect([0, 1, 2, 3, 7].map(promoTierForCount)).toEqual([0, 1, 2, 3, 3])
  })
})

describe('countPromotionsByCompany', () => {
  it('counts active promotions per restaurant', () => {
    expect(
      countPromotionsByCompany([{ companyId: 'a' }, { companyId: 'b' }, { companyId: 'a' }]),
    ).toEqual({ a: 2, b: 1 })
  })
})

describe('clusterScreenPoints', () => {
  it('groups points that would overlap and leaves the rest alone', () => {
    const groups = clusterScreenPoints(
      [
        { x: 0, y: 0 },
        { x: 20, y: 10 },
        { x: 200, y: 0 },
        { x: 30, y: -20 },
      ],
      50,
    )

    expect(groups).toEqual([[0, 1, 3], [2]])
  })

  it('keeps every point alone when the radius is zero', () => {
    expect(clusterScreenPoints([{ x: 0, y: 0 }, { x: 0, y: 0 }], 0)).toEqual([[0], [1]])
  })
})

describe('summarizePromotionsByCompany', () => {
  it('counts promotions and keeps the most claimed title per restaurant', () => {
    expect(
      summarizePromotionsByCompany([
        { companyId: 'a', title: 'Café gratis', currentRedemptions: 2 },
        { companyId: 'a', title: '2×1 tostadas', currentRedemptions: 9 },
        { companyId: 'b', title: 'Postre', currentRedemptions: 0 },
        { companyId: 'a', title: 'Caña', currentRedemptions: 3 },
      ]),
    ).toEqual({
      a: { count: 3, title: '2×1 tostadas' },
      b: { count: 1, title: 'Postre' },
    })
  })
})
