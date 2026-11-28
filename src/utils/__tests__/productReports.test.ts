import { describe, expect, it } from 'vitest'
import {
  computeProductHourChartData,
  computeProductKpis,
  computeProductTrendChartData,
  computeTopProducts,
  mapVerifiedConsumptionDoc,
} from '../productReports'

function doc(changes: Record<string, unknown>) {
  return mapVerifiedConsumptionDoc(String(changes.id ?? 'r1'), {
    reservationId: 'r1',
    clientName: 'Ana',
    mode: 'products',
    totalCents: 1000,
    lineItems: [{ nodeId: 'p1', name: 'Tostada', quantity: 2, unitPriceCents: 500, lineTotalCents: 1000 }],
    reservationStartTime: new Date(2026, 10, 14, 22, 30).toISOString(),
    verifiedAt: new Date(2026, 10, 14, 23, 0).toISOString(),
    ...changes,
  })!
}

describe('consumos verificados', () => {
  it('un consumo sin reserva se reconoce (antes salía como una reserva más)', () => {
    expect(doc({ source: 'walk_in', reservationId: 'consume-ab' }).source).toBe('walk_in')
    expect(doc({ reservationId: 'consume-ab' }).source).toBe('walk_in')
    expect(doc({}).source).toBe('reservation')
  })

  it('los de «sin importe» no entran en el informe', () => {
    expect(mapVerifiedConsumptionDoc('x', { mode: 'skip', totalCents: 0, verifiedAt: '2026-11-01', reservationStartTime: '2026-11-01' })).toBeNull()
  })

  it('las franjas suman euros: la verificación de «solo importe» ya no cuenta cero', () => {
    const data = computeProductHourChartData([
      doc({ mode: 'total', lineItems: [], totalCents: 1500, reservationStartTime: new Date(2026, 10, 13, 16, 43).toISOString() }),
      doc({ id: 'r2', reservationStartTime: new Date(2026, 10, 14, 22, 30).toISOString() }),
    ])
    expect(data.labels).toContain('16-18h')
    expect(data.values[data.labels.indexOf('16-18h')]).toBe(1500)
    expect(data.values[data.labels.indexOf('Desde 22h')]).toBe(1000)
  })

  it('las unidades solo salen de las verificaciones por productos', () => {
    const kpis = computeProductKpis([doc({}), doc({ id: 'r2', mode: 'total', lineItems: [], totalCents: 900 })])
    expect(kpis).toMatchObject({ verificationCount: 2, totalCents: 1900, unitsSold: 2, withProductDetail: 1, withTotalOnly: 1 })
  })

  it('un producto renombrado sale con su nombre más reciente', () => {
    const [product] = computeTopProducts([
      doc({ verifiedAt: new Date(2026, 9, 1).toISOString() }),
      doc({
        id: 'r2',
        verifiedAt: new Date(2026, 10, 1).toISOString(),
        lineItems: [{ nodeId: 'p1', name: 'Tostada de la casa', quantity: 1, unitPriceCents: 500, lineTotalCents: 500 }],
      }),
    ])
    expect(product).toEqual({ nodeId: 'p1', name: 'Tostada de la casa', quantity: 3, totalCents: 1500 })
  })

  it('la evolución del mes va por días y deja fuera otros meses', () => {
    const data = computeProductTrendChartData(
      [doc({}), doc({ id: 'r2', reservationStartTime: new Date(2026, 9, 31, 21).toISOString() })],
      { granularity: 'monthly', year: 2026, month: 11, quarter: 4 },
    )
    expect(data.labels).toHaveLength(30)
    expect(data.revenueCents[13]).toBe(1000)
    expect(data.revenueCents.reduce((sum, value) => sum + value, 0)).toBe(1000)
  })
})
