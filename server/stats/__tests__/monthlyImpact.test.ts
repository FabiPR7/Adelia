import { describe, expect, it } from 'vitest'
import { hasAnyImpact, previousMadridMonth, summarizeImpact, ticketCentsForPriceRange } from '../monthlyImpact.ts'
import { buildMonthlyImpactHtml, buildMonthlyImpactSubject, buildMonthlyImpactText } from '../../email/monthlyImpactEmail.ts'

const rows = [
  { pax: 4, status: 'completed', source: 'app' },
  { pax: 2, status: 'confirmed' },
  { pax: 6, status: 'cancelled', depositStatus: 'captured', depositAmountCents: 3000 },
  { pax: 10, status: 'confirmed', source: 'panel' },
]
const metrics = { views: { profile: 120, menuBoardOpens: 30, menuZone: 5 }, qr: { total: 8 }, promo: { claims: 3 }, favorites: { add: 5, remove: 1 } }

describe('Tu mes en Lunelia', () => {
  it('cuenta solo lo que llega por Lunelia, sin canceladas ni las apuntadas en el panel', () => {
    const impact = summarizeImpact('2026-11', rows, metrics, ticketCentsForPriceRange('2'))
    expect(impact).toMatchObject({
      reservations: 2, pax: 6, estimatedRevenueCents: 15000, depositsKept: 1, depositsKeptCents: 3000,
      profileViews: 120, menuViews: 35, qrScans: 8, promoClaims: 3, favorites: 4,
    })
    expect(hasAnyImpact(impact)).toBe(true)
  })

  it('sin nada en el mes no hay correo', () => {
    expect(hasAnyImpact(summarizeImpact('2026-11', [], {}, 2500))).toBe(false)
  })

  it('el gasto medio sale del nivel de precios; sin nivel, 25 €', () => {
    expect(ticketCentsForPriceRange('4')).toBe(6000)
    expect(ticketCentsForPriceRange('')).toBe(2500)
  })

  it('el mes anterior se mira en hora de España, también en enero', () => {
    expect(previousMadridMonth(new Date('2027-01-01T09:00:00Z'))).toEqual({ year: 2026, month: 12 })
    expect(previousMadridMonth(new Date('2026-11-30T23:30:00Z'))).toEqual({ year: 2026, month: 11 })
  })

  it('el correo se entiende y no deja colar código en el nombre', () => {
    const impact = summarizeImpact('2026-11', rows, metrics, 2500)
    const data = { to: 'a@b.es', restaurantName: '<b>Bar</b>', impact }
    expect(buildMonthlyImpactSubject(data)).toBe('Lunelia en noviembre de 2026: 2 reservas y unos 150 € en mesas')
    expect(buildMonthlyImpactHtml(data, { logoMode: 'remote' })).not.toContain('<b>Bar</b>')
    expect(buildMonthlyImpactText(data)).toContain('Fianzas cobradas')
  })
})
