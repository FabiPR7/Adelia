import { describe, expect, it } from 'vitest'
import { rankPromotionGroups, rankPromotions, ZONE_KM, type RankablePromotion } from './promoRanking'

const HOME = { lat: 42.4627, lng: -2.445 } // Logroño

function promo(id: string, extra: Partial<RankablePromotion> = {}): RankablePromotion {
  return {
    id,
    companyId: `c-${id}`,
    companySlug: `s-${id}`,
    type: 'time_limited',
    companyLatitude: HOME.lat,
    companyLongitude: HOME.lng,
    currentRedemptions: 0,
    popularity: 0,
    ...extra,
  }
}

describe('rankPromotions', () => {
  it('sin historial, sube la que más triunfa', () => {
    const list = [promo('quiet', { popularity: 2 }), promo('viral', { popularity: 400 })]
    expect(rankPromotions(list, { coords: HOME }).map((item) => item.id)).toEqual(['viral', 'quiet'])
  })

  it('las de tu zona van antes aunque una de lejos triunfe más', () => {
    const far = promo('far', { popularity: 1000, companyLatitude: 40.4168, companyLongitude: -3.7038 }) // Madrid
    const near = promo('near', { popularity: 1 })
    expect(rankPromotions([far, near], { coords: HOME }).map((item) => item.id)).toEqual(['near', 'far'])
    expect(ZONE_KM).toBeLessThan(200)
  })

  it('tus gustos pesan: un favorito con algo de movimiento gana a uno algo más visto', () => {
    const favorite = promo('fav', { popularity: 60 })
    const other = promo('other', { popularity: 90 })
    const ranked = rankPromotions([other, favorite], { coords: HOME, favoriteSlugs: ['s-fav'] })
    expect(ranked[0].id).toBe('fav')
  })

  it('pero algo que arrasa sigue arriba aunque no sea de tus favoritos', () => {
    const favorite = promo('fav', { popularity: 1 })
    const hit = promo('hit', { popularity: 2000 })
    const ranked = rankPromotions([favorite, hit], { coords: HOME, favoriteSlugs: ['s-fav'] })
    expect(ranked[0].id).toBe('hit')
  })

  it('sin popularidad del servidor usa los canjes', () => {
    const list = [promo('a', { popularity: undefined, currentRedemptions: 1 }), promo('b', { popularity: undefined, currentRedemptions: 9 })]
    expect(rankPromotions(list, { coords: null })[0].id).toBe('b')
  })
})

describe('rankPromotionGroups', () => {
  it('ordena los locales por su mejor promo', () => {
    const groups = [
      { name: 'A', promotions: [promo('a1', { popularity: 3 })] },
      { name: 'B', promotions: [promo('b1', { popularity: 1 }), promo('b2', { popularity: 300 })] },
    ]
    expect(rankPromotionGroups(groups, { coords: HOME }).map((group) => group.name)).toEqual(['B', 'A'])
  })
})
