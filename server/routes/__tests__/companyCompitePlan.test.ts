import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeFirestore, FakeFieldValue, FakeTimestamp } from '../../testUtils/fakeFirestore.ts'
import { startTestServer } from '../../testUtils/testServer.ts'

const fake = createFakeFirestore()
vi.mock('../../firebase-admin.ts', () => ({ adminDb: fake.db, adminAuth: {}, canUseAdminSdk: true }))
vi.mock('firebase-admin/firestore', () => ({ FieldValue: FakeFieldValue, Timestamp: FakeTimestamp, FieldPath: class {} }))
vi.mock('../../auth/verifyRequest.ts', () => ({
  verifyCompanyAccount: async () => ({ uid: 'u', companyId: 'bar' }),
  authErrorStatus: () => 500,
}))

const router = (await import('../companyGamification.ts')).default
let server: Awaited<ReturnType<typeof startTestServer>>
beforeAll(async () => { server = await startTestServer((app) => { app.use('/api/company', router) }) })
afterAll(async () => { await server.close() })
beforeEach(() => {
  fake.store.clear()
  fake.store.set('companyGamification/bar', { xp: 0 })
})

const setFrame = () => server.call('POST', '/api/company/gamification/card-frame', { body: { frameId: null } })

describe('Compite solo con el plan Local, también en el servidor', () => {
  it('sin plan Local no se cambia el marco, ni se reclama, ni se toca la vitrina', async () => {
    for (const planId of ['free', 'basic', undefined]) {
      fake.store.set('companies/bar', planId ? { planId } : {})
      expect((await setFrame()).status).toBe(403)
      expect((await server.call('POST', '/api/company/gamification/card-frame/claim', { body: { frameId: 'laurel_trophy' } })).status).toBe(403)
      expect((await server.call('POST', '/api/company/gamification/showcase', { body: { items: [] } })).status).toBe(403)
    }
    expect(fake.store.get('companyGamification/bar')).toEqual({ xp: 0 })
  })

  it('con el plan Local funciona', async () => {
    fake.store.set('companies/bar', { planId: 'premium' })
    expect((await setFrame()).status).toBe(200)
  })
})
