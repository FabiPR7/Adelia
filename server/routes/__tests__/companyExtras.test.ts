import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Request, Response } from 'express'
import { createFakeFirestore, FakeFieldValue, FakeTimestamp } from '../../testUtils/fakeFirestore.ts'
import { startTestServer } from '../../testUtils/testServer.ts'

const fake = createFakeFirestore()
const notifications: Array<{ uid: string; type: string; dedupeKey?: string }> = []
const supportEmails: Array<{ subject: string; fields: Array<[string, string]>; message: string }> = []

vi.mock('../../firebase-admin.ts', () => ({ adminDb: fake.db }))
vi.mock('firebase-admin/firestore', () => ({ FieldValue: FakeFieldValue, Timestamp: FakeTimestamp }))
vi.mock('../../notifications/service.ts', () => ({
  createCustomerNotification: async (uid: string, payload: { type: string; dedupeKey?: string }) => {
    notifications.push({ uid, type: payload.type, dedupeKey: payload.dedupeKey })
    return true
  },
}))
vi.mock('../../email/supportInbox.ts', () => ({
  sendSupportInboxEmail: async (email: { subject: string; fields: Array<[string, string]>; message: string }) => { supportEmails.push(email) },
}))
vi.mock('../../notifications/companyAlerts.ts', () => ({ resolveAlertEmail: async () => 'dueno@bar.es' }))
vi.mock('../../auth/verifyRequest.ts', () => ({
  ensureCompanyOwner: async (req: Request, res: Response, companyId: string) => {
    if (req.headers['x-owner'] === companyId) return true
    res.status(403).json({ error: 'No tienes acceso a este restaurante.' })
    return false
  },
}))

const todayOfferRouter = (await import('../companyTodayOffer.ts')).default
const menuSetupModule = await import('../companyMenuSetup.ts')

let server: Awaited<ReturnType<typeof startTestServer>>
beforeAll(async () => {
  server = await startTestServer((app) => {
    app.use('/api/company', todayOfferRouter)
    app.use('/api/company', menuSetupModule.default)
  })
})
afterAll(async () => { await server.close(); vi.useRealTimers() })

// Martes a las 18:00 en España.
const NOW = new Date('2026-12-22T18:00:00+01:00')
const owner = { 'x-owner': 'bar' }

beforeEach(() => {
  fake.store.clear()
  notifications.length = 0
  supportEmails.length = 0
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  fake.store.set('companies/bar', { name: 'Bar Laurel', slug: 'bar-laurel', ownerUid: 'u-bar' })
  fake.store.set('users/fan1', { role: 'customer', favoriteSlugs: ['bar-laurel', 'otro'] })
  fake.store.set('users/fan2', { role: 'customer', favoriteSlugs: ['bar-laurel'] })
  fake.store.set('users/nada', { role: 'customer', favoriteSlugs: ['otro'] })
})

describe('«Mesas libres hoy»', () => {
  const publish = (body: unknown, headers: Record<string, string> = owner) =>
    server.call('PUT', '/api/company/bar/today-offer', { headers, body })

  it('solo el dueño la publica', async () => {
    expect((await publish({ text: '20 % en la cena', until: '22:00' }, { 'x-owner': 'otro' })).status).toBe(403)
    expect(fake.store.get('companies/bar')?.todayOffer).toBeUndefined()
  })

  it('pide un texto y una hora de hoy que no haya pasado', async () => {
    expect((await publish({ text: 'ok', until: '22:00' })).status).toBe(400)
    expect((await publish({ text: '20 % en la cena', until: '17:00' })).status).toBe(400)
    expect((await publish({ text: '20 % en la cena', until: '25:00' })).status).toBe(400)
    expect((await publish({ text: '20 % en la cena', until: { $gt: '' } })).status).toBe(400)
  })

  it('una ficha sin reclamar no puede lanzar ofertas', async () => {
    fake.store.set('companies/bar', { name: 'Bar', slug: 'bar-laurel', unclaimed: true })
    expect((await publish({ text: '20 % en la cena', until: '22:00' })).status).toBe(403)
  })

  it('avisa solo a quien lo tiene en favoritos, y una vez al día aunque la cambie', async () => {
    const first = await publish({ text: '<b>20 %</b> en la cena', until: '22:00' })
    expect(first.status).toBe(200)
    expect(first.data).toMatchObject({ offer: { text: '20 % en la cena', day: '2026-12-22', until: '22:00' }, notified: 2 })
    expect(notifications.map((item) => item.uid).sort()).toEqual(['fan1', 'fan2'])
    expect(notifications.every((item) => item.type === 'today_offer' && item.dedupeKey === 'today-offer-bar-2026-12-22')).toBe(true)
    const second = await publish({ text: 'Mesa para 2 con vino', until: '23:00' })
    expect(second.data.notified).toBe(0)
    expect(notifications).toHaveLength(2)
    expect(fake.store.get('companies/bar')?.todayOffer).toEqual({ text: 'Mesa para 2 con vino', day: '2026-12-22', until: '23:00' })
  })

  it('el dueño la ve y la puede quitar', async () => {
    await publish({ text: '20 % en la cena', until: '22:00' })
    const read = await server.call('GET', '/api/company/bar/today-offer', { headers: owner })
    expect(read.data).toMatchObject({ offer: { until: '22:00' }, notifiedToday: true })
    expect((await server.call('DELETE', '/api/company/bar/today-offer', { headers: owner })).status).toBe(200)
    expect(fake.store.get('companies/bar')?.todayOffer).toBeUndefined()
    expect((await server.call('DELETE', '/api/company/bar/today-offer', { headers: { 'x-owner': 'otro' } })).status).toBe(403)
  })
})

describe('«Te montamos la carta»', () => {
  const photo = (name: string) => `https://res.cloudinary.com/lunelia/image/upload/v1/${name}.jpg`
  const send = (body: unknown, headers: Record<string, string> = owner) =>
    server.call('POST', '/api/company/bar/menu-setup', { headers, body })

  it('solo acepta fotos de nuestro almacén de imágenes', () => {
    expect(menuSetupModule.cleanMenuSetupPhotos([
      photo('a'), photo('a'), 'https://evil.example/x.jpg', 'javascript:alert(1)', `${photo('b')}"><script>`, 42, photo('c'),
    ])).toEqual([photo('a'), photo('c')])
    expect(menuSetupModule.cleanMenuSetupPhotos(Array.from({ length: 20 }, (_, index) => photo(`p${index}`)))).toHaveLength(8)
    expect(menuSetupModule.cleanMenuSetupPhotos('no-es-lista')).toEqual([])
  })

  it('sin fotos válidas no se manda; con fotos llega al buzón y se guarda', async () => {
    expect((await send({ photos: ['https://evil.example/x.jpg'] })).status).toBe(400)
    expect((await send({ photos: [photo('carta')] }, { 'x-owner': 'otro' })).status).toBe(403)
    const ok = await send({ photos: [photo('carta')], note: 'Los postres van aparte' })
    expect(ok.status).toBe(200)
    expect(fake.store.get('menuSetupRequests/bar')).toMatchObject({ companyId: 'bar', status: 'pending', photos: [photo('carta')], contactEmail: 'dueno@bar.es' })
    expect(supportEmails).toHaveLength(1)
    expect(supportEmails[0].subject).toContain('Bar Laurel')
    expect(supportEmails[0].message).toBe('Los postres van aparte')
  })

  it('una petición al día como mucho mientras esté pendiente', async () => {
    await send({ photos: [photo('carta')] })
    expect((await send({ photos: [photo('otra')] })).status).toBe(429)
    vi.setSystemTime(new Date(NOW.getTime() + 25 * 60 * 60_000))
    expect((await send({ photos: [photo('otra')] })).status).toBe(200)
    expect(supportEmails).toHaveLength(2)
  })

  it('el dueño ve en qué punto está su petición', async () => {
    expect((await server.call('GET', '/api/company/bar/menu-setup', { headers: owner })).data.request).toBeNull()
    await send({ photos: [photo('a'), photo('b')] })
    const read = await server.call('GET', '/api/company/bar/menu-setup', { headers: owner })
    expect(read.data.request).toMatchObject({ status: 'pending', photos: 2 })
  })
})
