/**
 * Orden de las promociones para cada cliente (igual en la web y en la app).
 *
 * 1. Primero las de tu zona (a menos de ZONE_KM); las de fuera van después.
 * 2. Dentro de cada grupo, por una nota que mezcla:
 *    - tus gustos: tus locales favoritos, donde ya has ido, las promos que guardaste
 *      y el tipo de promo que sueles reclamar;
 *    - lo que triunfa: cuánta gente la mira, escanea su QR y la reclama (lo da el servidor);
 *    - lo cerca que está.
 *
 * Quien aún no tiene historial (sin favoritos ni visitas) ve sobre todo lo que triunfa
 * y lo cercano; cuanto más usa Lunelia, más pesan sus gustos.
 */

export interface RankablePromotion {
  id: string
  companyId: string
  companySlug: string
  type: string
  companyLatitude: number | null
  companyLongitude: number | null
  currentRedemptions: number
  /** Puntos de visitas, escaneos y canjes recientes (del servidor). */
  popularity?: number
}

export interface PromoRankingContext {
  /** Dónde estás (GPS o tu casa). */
  coords: { lat: number; lng: number } | null
  favoriteSlugs?: readonly string[]
  /** Locales donde ya has reservado o canjeado. */
  visitedCompanyIds?: readonly string[]
  /** Tipos de promo que has reclamado antes. */
  claimedTypes?: readonly string[]
  savedPromotionIds?: readonly string[]
}

/** Radio de «tu zona». */
export const ZONE_KM = 25

/** Cuánto pesa cada parte con historial. Sin historial, lo de gustos se reparte entre las otras dos. */
export const RANKING_WEIGHTS = { taste: 0.4, viral: 0.35, near: 0.25 } as const

export interface PromoScore {
  score: number
  inZone: boolean
  distanceKm: number | null
}

function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad
  const dLng = (b.lng - a.lng) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)))
}

function promotionDistance(promotion: RankablePromotion, coords: PromoRankingContext['coords']): number | null {
  if (!coords || promotion.companyLatitude == null || promotion.companyLongitude == null) return null
  return distanceKm(coords, { lat: promotion.companyLatitude, lng: promotion.companyLongitude })
}

/** Puntos «virales»: los del servidor o, si no llegan, los canjes de siempre. */
function viralPoints(promotion: RankablePromotion): number {
  if (typeof promotion.popularity === 'number' && promotion.popularity > 0) return promotion.popularity
  return Math.max(0, promotion.currentRedemptions) * 5
}

/** Nota de cada promo (0 a 1) y si está en tu zona. */
export function scorePromotions<T extends RankablePromotion>(
  promotions: readonly T[],
  context: PromoRankingContext,
): Map<string, PromoScore> {
  const favorites = new Set(context.favoriteSlugs ?? [])
  const visited = new Set(context.visitedCompanyIds ?? [])
  const claimedTypes = new Set(context.claimedTypes ?? [])
  const saved = new Set(context.savedPromotionIds ?? [])
  const hasHistory = favorites.size + visited.size + claimedTypes.size + saved.size > 0
  const weights = hasHistory
    ? RANKING_WEIGHTS
    : { taste: 0, viral: RANKING_WEIGHTS.viral + RANKING_WEIGHTS.taste * 0.6, near: RANKING_WEIGHTS.near + RANKING_WEIGHTS.taste * 0.4 }

  // Lo viral se compara con la promo que más triunfa (escala logarítmica: 10 visitas
  // no aplastan a 9, pero 500 sí se notan frente a 5).
  const maxViral = Math.max(0, ...promotions.map(viralPoints))
  const viralScale = Math.log1p(maxViral)

  const scores = new Map<string, PromoScore>()
  for (const promotion of promotions) {
    let taste = 0
    if (favorites.has(promotion.companySlug)) taste += 0.5
    if (visited.has(promotion.companyId)) taste += 0.3
    if (saved.has(promotion.id)) taste += 0.4
    if (claimedTypes.has(promotion.type)) taste += 0.2
    taste = Math.min(1, taste)

    const viral = viralScale > 0 ? Math.log1p(viralPoints(promotion)) / viralScale : 0
    const km = promotionDistance(promotion, context.coords)
    // 1 en la puerta, 0,5 a 3 km, 0,25 a 9 km… Sin ubicación, todas igual.
    const near = km == null ? 0.5 : 1 / (1 + km / 3)

    scores.set(promotion.id, {
      score: weights.taste * taste + weights.viral * viral + weights.near * near,
      inZone: km == null || km <= ZONE_KM,
      distanceKm: km,
    })
  }
  return scores
}

function compareScores(left: PromoScore | undefined, right: PromoScore | undefined): number {
  if (!left || !right) return left ? -1 : right ? 1 : 0
  if (left.inZone !== right.inZone) return left.inZone ? -1 : 1
  return right.score - left.score
}

/** Promos ordenadas: tu zona primero y, dentro, por la nota. */
export function rankPromotions<T extends RankablePromotion>(promotions: readonly T[], context: PromoRankingContext): T[] {
  const scores = scorePromotions(promotions, context)
  return [...promotions].sort((left, right) => compareScores(scores.get(left.id), scores.get(right.id)))
}

/** Locales con sus promos, ordenados por la mejor de cada uno (tu zona primero). */
export function rankPromotionGroups<G extends { promotions: readonly RankablePromotion[] }>(
  groups: readonly G[],
  context: PromoRankingContext,
): G[] {
  const scores = scorePromotions(groups.flatMap((group) => group.promotions), context)
  const best = (group: G): PromoScore | undefined => {
    let top: PromoScore | undefined
    for (const promotion of group.promotions) {
      const score = scores.get(promotion.id)
      if (score && (!top || compareScores(score, top) < 0)) top = score
    }
    return top
  }
  const bestByGroup = new Map(groups.map((group) => [group, best(group)] as const))
  return [...groups].sort((left, right) => compareScores(bestByGroup.get(left), bestByGroup.get(right)))
}
