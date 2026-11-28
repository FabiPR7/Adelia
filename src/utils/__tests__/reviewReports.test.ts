import { describe, expect, it } from 'vitest'
import type { CompanyReview } from '../../types/review'
import {
  computeRatingDistribution,
  computeReviewKpis,
  computeReviewTrend,
  filterReviewsInRange,
  getReportDateRange,
} from '../reviewReports'

function review(changes: Partial<CompanyReview>): CompanyReview {
  return {
    id: 'r1',
    companyId: 'c1',
    reservationId: 'res1',
    customerUid: 'u1',
    customerName: 'Ana',
    rating: 4,
    comment: '',
    hasPhoto: false,
    mediaItems: [],
    taggedProducts: [],
    taggedPromotions: [],
    adelinasEarned: 4,
    createdAt: new Date(2026, 10, 22, 12),
    ownerReply: null,
    ...changes,
  } as CompanyReview
}

describe('informe de reseñas', () => {
  it('el trimestre enseña el nombre de cada mes (antes «Mes 1», «Mes 2»…)', () => {
    const trend = computeReviewTrend([review({})], { granularity: 'quarterly', year: 2026, month: 11, quarter: 4 })
    expect(trend.labels).toEqual(['Oct', 'Nov', 'Dic'])
    expect(trend.reviews).toEqual([0, 1, 0])
  })

  it('una reseña del último minuto del mes cuenta en ese mes', () => {
    const range = getReportDateRange({ granularity: 'monthly', year: 2026, month: 11, quarter: 4 })
    expect(filterReviewsInRange([review({ createdAt: range.end })], range)).toHaveLength(1)
  })

  it('una respuesta en blanco no cuenta como respondida', () => {
    const kpis = computeReviewKpis([
      review({ ownerReply: { text: '   ', createdAt: new Date() } }),
      review({ id: 'r2', ownerReply: { text: 'Gracias', createdAt: new Date() } }),
    ])
    expect(kpis.withReply).toBe(1)
  })

  it('las estrellas van de 1 a 5 y una nota con decimales cae en la más cercana', () => {
    const data = computeRatingDistribution([review({ rating: 4.6 }), review({ id: 'r2', rating: 1 })])
    expect(data.labels).toEqual(['1 ★', '2 ★', '3 ★', '4 ★', '5 ★'])
    expect(data.values).toEqual([1, 0, 0, 0, 1])
  })
})
