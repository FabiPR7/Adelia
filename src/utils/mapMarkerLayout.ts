export type MapMarkerSize = 'large' | 'medium' | 'small'
export type MapPromoTier = 0 | 1 | 2 | 3

export interface ScreenPoint {
  x: number
  y: number
}

/** Ancho de la tarjeta grande: por debajo de esta separación ya se pisan. */
const LARGE_MIN_GAP_PX = 104
const MEDIUM_MIN_GAP_PX = 74

export const MAP_MARKER_DIMENSIONS: Record<MapMarkerSize, { size: [number, number]; anchor: [number, number] }> = {
  large: { size: [96, 104], anchor: [48, 104] },
  medium: { size: [70, 78], anchor: [35, 78] },
  small: { size: [46, 54], anchor: [23, 54] },
}

/** Distancia en píxeles de cada punto a su vecino más cercano (Infinity si está solo). */
export function nearestNeighborDistances(points: ScreenPoint[]): number[] {
  return points.map((point, index) => {
    let nearest = Number.POSITIVE_INFINITY

    points.forEach((other, otherIndex) => {
      if (otherIndex === index) {
        return
      }
      const distance = Math.hypot(point.x - other.x, point.y - other.y)
      if (distance < nearest) {
        nearest = distance
      }
    })

    return nearest
  })
}

/** Cuanto más pegado está un local a otro, más pequeño se dibuja para que quepan todos. */
export function markerSizeForGap(gapPx: number): MapMarkerSize {
  if (gapPx >= LARGE_MIN_GAP_PX) {
    return 'large'
  }
  if (gapPx >= MEDIUM_MIN_GAP_PX) {
    return 'medium'
  }
  return 'small'
}

/** 0 sin promociones, 1 con una, 2 con dos y 3 con tres o más. */
export function promoTierForCount(count: number): MapPromoTier {
  if (count >= 3) {
    return 3
  }
  if (count === 2) {
    return 2
  }
  return count === 1 ? 1 : 0
}

export function countPromotionsByCompany(promotions: Array<{ companyId: string }>): Record<string, number> {
  const counts: Record<string, number> = {}

  for (const promotion of promotions) {
    if (promotion.companyId) {
      counts[promotion.companyId] = (counts[promotion.companyId] ?? 0) + 1
    }
  }

  return counts
}

/**
 * Junta los puntos que en pantalla quedan a menos de `radiusPx` del primero de
 * su grupo. Se recorre en el orden recibido, así el más importante (el primero)
 * es el que «atrae» a los de alrededor. Devuelve los índices de cada grupo.
 */
export function clusterScreenPoints(points: ScreenPoint[], radiusPx: number): number[][] {
  const assigned = new Array<boolean>(points.length).fill(false)
  const groups: number[][] = []

  points.forEach((point, index) => {
    if (assigned[index]) {
      return
    }
    assigned[index] = true
    const group = [index]
    for (let other = index + 1; other < points.length; other += 1) {
      if (!assigned[other] && Math.hypot(point.x - points[other].x, point.y - points[other].y) < radiusPx) {
        assigned[other] = true
        group.push(other)
      }
    }
    groups.push(group)
  })

  return groups
}

export interface MapPromotionSummary {
  count: number
  /** La promoción más canjeada del local, para enseñarla en la tarjeta del mapa. */
  title: string
}

/** Por restaurante: cuántas promociones tiene y cuál es la que más se ha canjeado. */
export function summarizePromotionsByCompany(
  promotions: Array<{ companyId: string; title: string; currentRedemptions?: number }>,
): Record<string, MapPromotionSummary> {
  const summary: Record<string, MapPromotionSummary & { best: number }> = {}

  for (const promotion of promotions) {
    if (!promotion.companyId) continue
    const redemptions = promotion.currentRedemptions ?? 0
    const current = summary[promotion.companyId]
    if (!current) {
      summary[promotion.companyId] = { count: 1, title: promotion.title, best: redemptions }
      continue
    }
    current.count += 1
    if (redemptions > current.best) {
      current.title = promotion.title
      current.best = redemptions
    }
  }

  return Object.fromEntries(
    Object.entries(summary).map(([id, { count, title }]) => [id, { count, title }]),
  )
}
