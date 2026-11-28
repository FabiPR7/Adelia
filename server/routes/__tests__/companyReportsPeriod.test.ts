import { describe, expect, it, vi } from 'vitest'

vi.mock('../../firebase-admin.ts', () => ({ adminDb: {} }))
vi.mock('../../auth/verifyRequest.ts', () => ({ ensureCompanyOwner: vi.fn() }))
vi.mock('../../stats/companyLedger.ts', () => ({ ledgerReady: vi.fn(), loadLedgerParts: vi.fn() }))

const { parsePeriod, productReportRange, sumCounterTrees } = await import('../companyReports.ts')

const NOW = new Date('2026-11-28T12:00:00Z')

describe('periodo de los informes en el servidor', () => {
  it('un mes de verano empieza a las 00:00 de España (22:00 UTC del día anterior)', () => {
    const period = parsePeriod({ year: '2026', month: '7' }, NOW)
    expect(period?.start.toDate().toISOString()).toBe('2026-06-30T22:00:00.000Z')
    expect(period?.end.toDate().toISOString()).toBe('2026-07-31T22:00:00.000Z')
  })

  it('el año entero va de 00:00 del 1 de enero a 00:00 del siguiente, hora de España', () => {
    const period = parsePeriod({ year: '2025' }, NOW)
    expect(period?.start.toDate().toISOString()).toBe('2024-12-31T23:00:00.000Z')
    expect(period?.end.toDate().toISOString()).toBe('2025-12-31T23:00:00.000Z')
  })

  it('el 4.º trimestre termina el 1 de enero', () => {
    const period = parsePeriod({ year: '2026', quarter: '4' }, NOW)
    expect(period?.end.toDate().toISOString()).toBe('2026-12-31T23:00:00.000Z')
  })

  it('productos: del 1 de octubre del año anterior al 1 de enero siguiente (hora de España)', () => {
    const range = productReportRange(2026)
    expect(range.start.toDate().toISOString()).toBe('2025-09-30T22:00:00.000Z')
    expect(range.end.toDate().toISOString()).toBe('2026-12-31T23:00:00.000Z')
  })

  it('app: suma los contadores repartidos del mes y deja fuera fechas y textos', () => {
    const total = sumCounterTrees({}, { month: '2026-11', views: { profile: 2 }, daily: { '2026-11-01': { views: 1 } } })
    sumCounterTrees(total, { companyId: 'c1', views: { profile: 3 }, daily: { '2026-11-01': { views: 4 } } })
    expect(total).toEqual({ views: { profile: 5 }, daily: { '2026-11-01': { views: 5 } } })
  })

  it('rechaza periodos raros', () => {
    expect(parsePeriod({ year: '2019' }, NOW)).toBeNull()
    expect(parsePeriod({ year: '2026', month: '13' }, NOW)).toBeNull()
    expect(parsePeriod({ year: '2026', month: '1', quarter: '1' }, NOW)).toBeNull()
  })
})
