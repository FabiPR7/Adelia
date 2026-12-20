import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeFirestore, FakeFieldValue, FakeTimestamp } from '../../testUtils/fakeFirestore.ts'

const fake = createFakeFirestore()
const emails: Array<{ to: string; restaurantName: string; impact: { reservations: number; pax: number } }> = []
let failFor = ''

vi.mock('../../firebase-admin.ts', () => ({ adminDb: fake.db }))
vi.mock('firebase-admin/firestore', () => ({ FieldValue: FakeFieldValue, Timestamp: FakeTimestamp }))
vi.mock('../companyAlerts.ts', () => ({
  resolveAlertEmail: async (company: Record<string, unknown>) => (typeof company.contactEmail === 'string' ? company.contactEmail : ''),
}))
vi.mock('../../email/monthlyImpactEmail.ts', () => ({
  sendMonthlyImpactEmail: async (data: { to: string; restaurantName: string; impact: { reservations: number; pax: number } }) => {
    if (data.to === failFor) throw new Error('correo caído')
    emails.push(data)
  },
}))

const { sendMonthlyImpactReports } = await import('../monthlyImpactReport.ts')

// Día 1 de enero: se manda el resumen de diciembre.
const NOW = new Date('2027-01-01T10:00:00+01:00')
const inDecember = (day: number) => new FakeTimestamp(new Date(`2026-12-${String(day).padStart(2, '0')}T21:00:00+01:00`).getTime())

function company(id: string, data: Record<string, unknown>) {
  fake.store.set(`companies/${id}`, { name: id, ownerUid: `u-${id}`, contactEmail: `${id}@bar.es`, priceRange: 2, ...data })
}
function reservation(id: string, data: Record<string, unknown>) {
  fake.store.set(`reservations/${id}`, { status: 'completed', pax: 2, source: 'customer', ...data })
}

beforeEach(() => {
  fake.store.clear()
  emails.length = 0
  failFor = ''
})

describe('resumen de cada mes para los locales', () => {
  it('manda el mes anterior solo a locales con dueño, con algo que contar y que no lo han apagado', async () => {
    company('activo', {})
    company('apagado', {})
    fake.store.set('companies/apagado/private/alerts', { monthlySummaryEnabled: false })
    company('sin-dueno', { unclaimed: true, ownerUid: '' })
    company('vacio', {})
    reservation('r1', { companyId: 'activo', startTime: inDecember(5), pax: 4 })
    reservation('r2', { companyId: 'activo', startTime: inDecember(20), pax: 2 })
    reservation('r3', { companyId: 'activo', startTime: inDecember(21), status: 'cancelled' })
    reservation('r4', { companyId: 'activo', startTime: inDecember(22), source: 'panel', pax: 10 })
    reservation('r5', { companyId: 'activo', startTime: new FakeTimestamp(new Date('2027-01-01T13:00:00+01:00').getTime()) })
    reservation('r6', { companyId: 'apagado', startTime: inDecember(5) })
    reservation('r7', { companyId: 'sin-dueno', startTime: inDecember(5) })

    const result = await sendMonthlyImpactReports(NOW)
    expect(result).toEqual({ sent: 1, skipped: 3, failed: 0 })
    expect(emails).toHaveLength(1)
    expect(emails[0]).toMatchObject({ to: 'activo@bar.es', impact: { reservations: 2, pax: 6 } })
    expect(fake.store.get('companies/activo/private/alerts')).toMatchObject({ monthlySummarySentFor: '2026-12' })
  })

  it('si la tarea se lanza dos veces, no repite el correo', async () => {
    company('activo', {})
    reservation('r1', { companyId: 'activo', startTime: inDecember(5) })
    await sendMonthlyImpactReports(NOW)
    const again = await sendMonthlyImpactReports(NOW)
    expect(emails).toHaveLength(1)
    expect(again.sent).toBe(0)
  })

  it('si falla un correo, sigue con los demás y lo vuelve a intentar la próxima vez', async () => {
    company('a', {})
    company('b', {})
    reservation('ra', { companyId: 'a', startTime: inDecember(5) })
    reservation('rb', { companyId: 'b', startTime: inDecember(5) })
    failFor = 'a@bar.es'
    expect(await sendMonthlyImpactReports(NOW)).toMatchObject({ sent: 1, failed: 1 })
    failFor = ''
    expect(await sendMonthlyImpactReports(NOW)).toMatchObject({ sent: 1, failed: 0 })
    expect(emails.map((item) => item.to).sort()).toEqual(['a@bar.es', 'b@bar.es'])
  })

  it('recorre todos los locales aunque sean muchos (de 300 en 300)', async () => {
    for (let index = 0; index < 650; index += 1) company(`bar-${String(index).padStart(3, '0')}`, { unclaimed: true })
    const result = await sendMonthlyImpactReports(NOW)
    expect(result.skipped).toBe(650)
  })
})
