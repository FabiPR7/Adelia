import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeFirestore, FakeFieldValue, FakeTimestamp } from '../../testUtils/fakeFirestore.ts'

const fake = createFakeFirestore()
const granted: Array<{ companyId: string; rank: number; percent: number }> = []
const refreshed: string[] = []

vi.mock('../../firebase-admin.ts', () => ({ adminDb: fake.db, adminAuth: {}, canUseAdminSdk: true }))
vi.mock('firebase-admin/firestore', () => ({ FieldValue: FakeFieldValue, Timestamp: FakeTimestamp, FieldPath: class {} }))
vi.mock('../../stats/companyLedger.ts', () => ({
  ledgerReady: async () => true,
  loadMonthSummaries: async (month: string) => [...fake.store.entries()]
    .filter(([path, data]) => path.startsWith('ledgerMonths/') && data.month === month).map(([, data]) => data),
  // Al cerrar se vuelve a contar: aparecen las cenas del último día.
  refreshMonthSummary: async (companyId: string, month: string) => {
    refreshed.push(companyId)
    const path = `ledgerMonths/${companyId}_${month}`
    const row = fake.store.get(path)!
    fake.store.set(path, { ...row, visits: Number(row.visits) + Number(row.lastNight ?? 0) })
  },
}))
vi.mock('../../config/businessRules.ts', () => ({
  ensureBusinessRules: async () => undefined,
  getBusinessRules: () => ({
    leaguePrizeXp: [500, 300, 200], leagueTop10Xp: 50, leaguePrizeMinRestaurants: 3,
    leaguePlanDiscountTiers: [{ fromRank: 1, toRank: 3, percent: 100 }],
  }),
}))
vi.mock('../championRewards.ts', async (original) => ({
  ...(await original<typeof import('../championRewards.ts')>()),
  grantLeaguePlanReward: async (companyId: string, _month: string, _city: string, rank: number, percent: number) => {
    granted.push({ companyId, rank, percent })
    return { status: 'applied', percent }
  },
}))
vi.mock('../../notifications/companyNotifications.ts', () => ({ createCompanyNotification: async () => undefined }))

let league: typeof import('../monthlyLeague.ts')
const MONTH = '2026-12'

beforeEach(async () => {
  vi.resetModules()
  vi.useFakeTimers({ toFake: ['Date'] })
  fake.store.clear()
  granted.length = 0
  refreshed.length = 0
  const visits = { a: 20, b: 18, c: 10, d: 8, e: 5 }
  for (const [id, count] of Object.entries(visits)) {
    fake.store.set(`companies/${id}`, { planId: 'premium' })
    fake.store.set(`companyGamification/${id}`, { xp: 0 })
    fake.store.set(`restaurantIndex/${id}`, { companyId: id, name: id, slug: id, municipality: 'Logroño', municipalityKey: 'logrono' })
    fake.store.set(`ledgerMonths/${id}_${MONTH}`, { companyId: id, month: MONTH, visits: count, noShows: 0, claims: 0, ratingSum: 0, ratingCount: 0 })
  }
  league = await import('../monthlyLeague.ts')
})
afterEach(() => vi.useRealTimers())

const at = (iso: string) => vi.setSystemTime(new Date(iso))
const winner = (result: Record<string, unknown> | null) =>
  (result as { byCity: Record<string, { reservations: Array<{ companyId: string }> }> }).byCity.logrono.reservations[0].companyId

describe('cierre del mes de la liga', () => {
  it('no reparte premios con lo que quedaba en memoria del último día', async () => {
    at('2026-12-31T23:50:00+01:00')
    expect((await league.computeLeague(MONTH, 'logrono'))[0].entries[0].companyId).toBe('a')
    // Las cenas de Nochevieja de «b» se cuentan al cerrar.
    fake.store.set(`ledgerMonths/b_${MONTH}`, { ...fake.store.get(`ledgerMonths/b_${MONTH}`)!, lastNight: 7 })
    at('2027-01-01T04:00:00+01:00')
    expect(winner(await league.closedMonthResults(MONTH, { closeNow: true }))).toBe('b')
    expect(granted[0]).toEqual({ companyId: 'b', rank: 1, percent: 100 })
  })

  it('una visita a las 00:05 no cierra el mes; a partir de las 6:00 sí, si falló la tarea', async () => {
    at('2027-01-01T00:05:00+01:00')
    expect(await league.closedMonthResults(MONTH)).toBeNull()
    expect(fake.store.has(`leagueResults/${MONTH}`)).toBe(false)
    expect(granted).toHaveLength(0)
    at('2027-01-01T06:01:00+01:00')
    expect(winner(await league.closedMonthResults(MONTH))).toBe('a')
  })

  it('con muchas visitas a la vez cierra y premia una sola vez', async () => {
    at('2027-01-01T08:00:00+01:00')
    await Promise.all(Array.from({ length: 10 }, () => league.closedMonthResults(MONTH)))
    await league.closedMonthResults(MONTH, { closeNow: true })
    // De 5 locales premian los 2 de arriba, una vez cada uno.
    expect(granted.map((row) => row.companyId)).toEqual(['a', 'b'])
    expect(refreshed).toHaveLength(5)
    expect(fake.store.get('companyGamification/a')?.xp).toBe(500 + 500)
  })
})

describe('zonas extra de Compite', () => {
  it('solo salen los que pagan Compite, de la ciudad, y todos pasan por delante', async () => {
    at('2026-12-20T12:00:00+01:00')
    fake.store.set('companies/c', { planId: 'free' })
    fake.store.set('companies/d', { planId: 'basic' })
    fake.store.set('restaurantIndex/e', { companyId: 'e', name: 'e', slug: 'e', municipality: 'Haro', municipalityKey: 'haro' })
    const { compiteSpotlight } = await import('../compiteSpotlight.ts')
    const first = await compiteSpotlight('logrono')
    expect(first.map((item) => item.companyId).sort()).toEqual(['a', 'b'])
    expect(first.find((item) => item.companyId === 'a')?.badge).toBe('1.º en más reservas')
    const next = await compiteSpotlight('logrono', Date.now() + 10 * 60_000)
    expect(next[0].companyId).not.toBe(first[0].companyId)
    expect(await compiteSpotlight('')).toEqual([])
  })
})
