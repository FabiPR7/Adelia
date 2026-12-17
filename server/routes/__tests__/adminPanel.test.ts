import express from 'express'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// Panel de administración: avisos, borrar reseñas y reparar accesos.

const { docs, sync } = vi.hoisted(() => ({
  docs: {} as Record<string, Record<string, unknown>>,
  sync: vi.fn(async () => undefined),
}))

function ref(path: string): Record<string, unknown> {
  return {
    id: path.split('/').pop()!,
    path,
    get: async () => ({ id: path.split('/').pop()!, exists: Boolean(docs[path]), data: () => docs[path], get: (k: string) => docs[path]?.[k] }),
    set: async (data: Record<string, unknown>) => { docs[path] = { ...(docs[path] ?? {}), ...data } },
    update: async (data: Record<string, unknown>) => { docs[path] = { ...(docs[path] ?? {}), ...data } },
    delete: async () => { delete docs[path] },
    collection: (name: string) => collection(`${path}/${name}`),
  }
}
function collection(name: string) {
  const list = () => Object.entries(docs)
    .filter(([path]) => path.startsWith(`${name}/`) && !path.slice(name.length + 1).includes('/'))
    .map(([path, data]) => ({ id: path.split('/').pop()!, ref: ref(path), data: () => data, get: (k: string) => data[k] }))
  const query = { limit: () => query, select: () => query, where: () => query, orderBy: () => query, get: async () => ({ docs: list(), empty: list().length === 0 }) }
  return { doc: (id: string) => ref(`${name}/${id}`), add: async () => undefined, ...query }
}
type Ref = { set: (d: Record<string, unknown>) => Promise<void>; update: (d: Record<string, unknown>) => Promise<void>; delete: () => Promise<void>; get: () => Promise<unknown> }
vi.mock('../../firebase-admin.ts', () => ({
  adminDb: {
    collection,
    doc: (path: string) => ref(path),
    batch: () => {
      const ops: (() => Promise<void>)[] = []
      return {
        set: (r: Ref, d: Record<string, unknown>) => { ops.push(() => r.set(d)) },
        delete: (r: Ref) => { ops.push(() => r.delete()) },
        commit: async () => { for (const op of ops) await op() },
      }
    },
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({
      get: (r: Ref) => r.get(),
      delete: (r: Ref) => { void r.delete() },
      update: (r: Ref, d: Record<string, unknown>) => { void r.update(d) },
      set: (r: Ref, d: Record<string, unknown>) => { void r.set(d) },
    }),
    recursiveDelete: async () => undefined,
  },
}))
vi.mock('../../auth/verifyRequest.ts', () => ({ verifySignedInUser: async () => ({ uid: 'admin' }) }))
vi.mock('../../gamification/syncCompany.ts', () => ({ syncCompanyGamificationDoc: sync }))
vi.mock('../../trust/fraudSignals.ts', () => ({ activeFraudBan: vi.fn(), liftFraudBan: vi.fn(), setFraudBan: vi.fn() }))
vi.mock('../../league/frameCollection.ts', () => ({ giftCardFrame: vi.fn() }))
vi.mock('../../admin/dailyStats.ts', () => ({ loadDailyStats: vi.fn() }))
vi.mock('../../admin/analytics.ts', () => ({ computeAdminAnalytics: vi.fn(), computeAdminGeography: vi.fn(), parseAnalyticsRange: vi.fn() }))

const { default: adminRouter } = await import('../admin.ts')
const { default: writesRouter } = await import('../adminWrites.ts')

let base = ''
let server: ReturnType<ReturnType<typeof express>['listen']>
beforeAll(async () => {
  const app = express()
  app.use(express.json())
  app.use('/api/admin', adminRouter, writesRouter)
  server = app.listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/admin`
})
afterAll(() => { server.close() })
beforeEach(() => {
  for (const key of Object.keys(docs)) delete docs[key]
  sync.mockClear()
})

const post = (path: string, body: unknown) => fetch(`${base}${path}`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})

describe('avisos', () => {
  it('a un cliente que no existe: no crea una ficha vacía', async () => {
    const res = await post('/notify', { target: 'customer', id: 'no-existe', title: 'Hola', body: 'Texto' })
    expect(res.status).toBe(404)
    expect(Object.keys(docs)).toEqual([])
  })

  it('a un local que no existe: tampoco', async () => {
    const res = await post('/notify', { target: 'company', id: 'no-existe', title: 'Hola', body: 'Texto' })
    expect(res.status).toBe(404)
    expect(Object.keys(docs)).toEqual([])
  })

  it('a un cliente que existe: le llega', async () => {
    docs['users/ana'] = { role: 'customer' }
    const res = await post('/notify', { target: 'customer', id: 'ana', title: 'Hola', body: 'Texto' })
    expect(res.status).toBe(200)
    expect(Object.keys(docs).some((path) => path.startsWith('users/ana/notifications/'))).toBe(true)
  })
})

describe('borrar reseña', () => {
  beforeEach(() => {
    docs['companies/local'] = { reviewCount: 1, reviewRatingSum: 4, reviewAdelinas: 2 }
    docs['companies/local/reviews/ana'] = { rating: 5, adelinasEarned: 3 }
    docs['reviewIndex/local_ana'] = { companyId: 'local' }
  })

  it('la quita de la lista general aunque no se diga su ficha, y nada queda por debajo de cero', async () => {
    const res = await post('/reviews/delete', { companyId: 'local', customerUid: 'ana' })
    expect(await res.json()).toMatchObject({ deleted: true })
    expect(docs['companies/local/reviews/ana']).toBeUndefined()
    expect(docs['reviewIndex/local_ana']).toBeUndefined()
    expect(docs['companies/local']).toMatchObject({ reviewCount: 0, reviewRatingSum: 0, reviewAdelinas: 0 })
    expect(sync).toHaveBeenCalledWith('local', { fresh: true })
  })

  it('datos raros: no hace nada', async () => {
    const res = await post('/reviews/delete', { companyId: '../x', customerUid: 'ana' })
    expect(res.status).toBe(400)
    expect(docs['companies/local/reviews/ana']).toBeDefined()
  })
})

describe('reparar accesos', () => {
  it('no pisa el acceso de otro local con el mismo nombre ni crea uno para el local de ejemplo', async () => {
    docs['companies/a'] = { name: 'Casa Pepe', slug: 'casa-pepe' }
    docs['companyCredentials/a'] = { loginName: 'Casa Pepe', authEmail: 'a@x' }
    docs['companies/b'] = { name: 'Casa Pepe', slug: 'casa-pepe-2' }
    docs['companyCredentials/b'] = { loginName: 'Casa Pepe', authEmail: 'b@x' }
    docs['companies/ejemplo'] = { name: 'La Barrica', slug: 'la-barrica' }
    docs['logins/casa-pepe'] = { role: 'company', companyId: 'a', authEmail: 'a@x' }
    const res = await post('/login-index/sync', {})
    expect(await res.json()).toMatchObject({ synced: 1, skipped: 1 })
    expect(docs['logins/casa-pepe']).toMatchObject({ companyId: 'a', authEmail: 'a@x' })
    expect(docs['logins/la-barrica']).toBeUndefined()
  })

  it('no toca la entrada del administrador', async () => {
    docs['companies/c'] = { name: 'Admin' }
    docs['companyCredentials/c'] = { loginName: 'Admin', authEmail: 'c@x' }
    docs['logins/admin'] = { role: 'admin', authEmail: 'yo@x' }
    await post('/login-index/sync', {})
    expect(docs['logins/admin']).toEqual({ role: 'admin', authEmail: 'yo@x' })
  })
})
