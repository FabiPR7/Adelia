import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Request, Response } from 'express'
import { createFakeFirestore, FakeFieldValue, FakeTimestamp } from '../../testUtils/fakeFirestore.ts'
import { startTestServer } from '../../testUtils/testServer.ts'

const fake = createFakeFirestore()
const notifications: Array<{ uid: string; dedupeKey?: string }> = []

vi.mock('../../firebase-admin.ts', () => ({ adminDb: fake.db }))
vi.mock('firebase-admin/firestore', () => ({ FieldValue: FakeFieldValue, Timestamp: FakeTimestamp }))
vi.mock('../../notifications/service.ts', () => ({
  createCustomerNotification: async (uid: string, payload: { dedupeKey?: string }) => {
    notifications.push({ uid, dedupeKey: payload.dedupeKey })
    return true
  },
}))
vi.mock('../../auth/verifyRequest.ts', () => ({
  // Dueño: cabecera x-owner con el id del local. Cliente: cabecera x-uid.
  ensureCompanyOwner: async (req: Request, res: Response, companyId: string) => {
    if (req.headers['x-owner'] === companyId) return true
    res.status(403).json({ error: 'No tienes acceso a este restaurante.' })
    return false
  },
  verifyCustomerUid: async (req: Request) => {
    const uid = req.headers['x-uid']
    if (typeof uid !== 'string') throw new Error('Debes iniciar sesión como cliente.')
    return { uid, email: `${uid}@test.es`, data: { role: 'customer' } }
  },
}))

const { companyPinchoRouter, customerPinchoRouter, publicPinchoRouter } = await import('../pincho.ts')
const { forgetPinchoRoutes } = await import('../../pincho/pinchoService.ts')

let server: Awaited<ReturnType<typeof startTestServer>>
beforeAll(async () => {
  server = await startTestServer((app) => {
    app.use('/api/company', companyPinchoRouter)
    app.use('/api/public/pincho', publicPinchoRouter)
    app.use('/api/customer/pincho', customerPinchoRouter)
  })
})
afterAll(async () => { await server.close(); vi.useRealTimers() })

// Calle Laurel (Logroño): bares a pocos metros unos de otros.
const LAUREL: Array<[string, number, number]> = [
  ['bar-a', 42.4656, -2.4462],
  ['bar-b', 42.4658, -2.4458],
  ['bar-c', 42.4660, -2.4455],
]

function addCompany(id: string, lat: number, lng: number, extra: Record<string, unknown> = {}) {
  fake.store.set(`companies/${id}`, {
    name: id.toUpperCase(), slug: id, latitude: lat, longitude: lng, municipality: 'Logroño', ownerUid: `owner-${id}`, ...extra,
  })
}

async function enable(id: string) {
  return server.call('PUT', `/api/company/${id}/pincho-pote`, {
    headers: { 'x-owner': id },
    body: { enabled: true, description: 'Caña + pincho, 2,50 €', days: [4, 5, 6] },
  })
}

const MONDAY = new Date('2026-12-21T18:00:00+01:00')

beforeEach(() => {
  fake.store.clear()
  notifications.length = 0
  forgetPinchoRoutes()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(MONDAY)
})

describe('pincho pote en el panel', () => {
  it('solo el dueño puede activarlo y tiene que decir qué incluye', async () => {
    addCompany('bar-a', 42.4656, -2.4462)
    const intruso = await server.call('PUT', '/api/company/bar-a/pincho-pote', { headers: { 'x-owner': 'otro' }, body: { enabled: true, description: 'x' } })
    expect(intruso.status).toBe(403)
    const vacio = await server.call('PUT', '/api/company/bar-a/pincho-pote', { headers: { 'x-owner': 'bar-a' }, body: { enabled: true, description: '' } })
    expect(vacio.status).toBe(400)
    const ok = await enable('bar-a')
    expect(ok.status).toBe(200)
    expect(ok.data.token).toMatch(/^[A-Za-z0-9_-]{16}$/)
    expect(fake.store.get('companies/bar-a')?.pinchoPote).toEqual({ enabled: true, description: 'Caña + pincho, 2,50 €', days: [4, 5, 6] })
    // La clave del QR no se guarda en la ficha pública, sino aparte.
    expect(JSON.stringify(fake.store.get('companies/bar-a'))).not.toContain(ok.data.token)
  })

  it('limpia lo que manda el local (etiquetas, días raros)', async () => {
    addCompany('bar-a', 42.4656, -2.4462)
    await server.call('PUT', '/api/company/bar-a/pincho-pote', {
      headers: { 'x-owner': 'bar-a' },
      body: { enabled: true, description: '<script>alert(1)</script>Caña', days: [9, -1, 'x', 2] },
    })
    expect(fake.store.get('companies/bar-a')?.pinchoPote).toEqual({ enabled: true, description: 'alert(1)Caña', days: [2] })
  })
})

describe('rutas de la semana', () => {
  it('junta los bares cercanos y deja fuera las fichas sin reclamar', async () => {
    for (const [id, lat, lng] of LAUREL) { addCompany(id, lat, lng); await enable(id) }
    addCompany('sin-dueno', 42.4657, -2.4460, { unclaimed: true, pinchoPote: { enabled: true, description: 'x', days: [] } })
    const { status, data } = await server.call('GET', '/api/public/pincho/routes')
    expect(status).toBe(200)
    expect(data.routes).toHaveLength(1)
    expect(data.routes[0].bars.map((bar: { companyId: string }) => bar.companyId).sort()).toEqual(['bar-a', 'bar-b', 'bar-c'])
    expect(data.rewardLunis).toBe(100)
    // Nada privado en la respuesta pública.
    expect(JSON.stringify(data)).not.toMatch(/ownerUid|token/)
  })

  it('la ruta no cambia a mitad de semana aunque se apunten bares nuevos', async () => {
    for (const [id, lat, lng] of LAUREL) { addCompany(id, lat, lng); await enable(id) }
    const before = (await server.call('GET', '/api/public/pincho/routes')).data.routes
    addCompany('bar-d', 42.4657, -2.4459)
    await enable('bar-d')
    const after = (await server.call('GET', '/api/public/pincho/routes')).data.routes
    expect(after).toHaveLength(1)
    expect(after[0].id).toBe(before[0].id)
    expect(after[0].bars).toHaveLength(3)
    // El lunes siguiente ya entra.
    vi.setSystemTime(new Date('2026-12-28T12:00:00+01:00'))
    forgetPinchoRoutes()
    const next = (await server.call('GET', '/api/public/pincho/routes')).data.routes
    expect(next[0].bars).toHaveLength(4)
  })

  it('con bares nuevos en otra zona se crea otra ruta esa misma semana', async () => {
    for (const [id, lat, lng] of LAUREL) { addCompany(id, lat, lng); await enable(id) }
    await server.call('GET', '/api/public/pincho/routes')
    for (const [id, lat, lng] of [['far-a', 42.4500, -2.4700], ['far-b', 42.4501, -2.4702], ['far-c', 42.4503, -2.4704]] as const) {
      addCompany(id, lat, lng)
      await enable(id)
    }
    const routes = (await server.call('GET', '/api/public/pincho/routes')).data.routes
    expect(routes).toHaveLength(2)
  })
})

describe('apuntar visitas con el QR de la barra', () => {
  async function setup() {
    const tokens: Record<string, string> = {}
    for (const [id, lat, lng] of LAUREL) {
      addCompany(id, lat, lng)
      tokens[id] = (await enable(id)).data.token
    }
    fake.store.set('users/ana', { role: 'customer', adelinas: 50, xp: 0 })
    fake.store.set('userGamification/ana', { uid: 'ana', adelinas: 50, xp: 0, state: { adelinas: 50, xp: 0, inventory: { cafe: 1 } } })
    return tokens
  }
  const checkin = (companyId: string, token: string, uid: string | null = 'ana') =>
    server.call('POST', '/api/customer/pincho/checkin', { headers: uid ? { 'x-uid': uid } : {}, body: { companyId, token } })

  it('sin cuenta o con un QR falso no se apunta nada', async () => {
    const tokens = await setup()
    expect((await checkin('bar-a', tokens['bar-a'], null)).status).toBe(401)
    expect((await checkin('bar-a', 'clave-inventada-1234')).status).toBe(400)
    expect((await checkin('bar-a', tokens['bar-b'])).status).toBe(400)
    expect((await checkin('../users/ana', tokens['bar-a'])).status).toBe(400)
    expect([...fake.store.keys()].some((key) => key.startsWith('pinchoProgress/'))).toBe(false)
  })

  it('pide 10 minutos entre bar y bar y da 100 Lunis una sola vez al completar', async () => {
    const tokens = await setup()
    const first = await checkin('bar-a', tokens['bar-a'])
    expect(first.status).toBe(200)
    expect(first.data).toMatchObject({ visited: ['bar-a'], total: 3, completed: false })
    // Repetir el mismo bar no cuenta doble ni bloquea.
    expect((await checkin('bar-a', tokens['bar-a'])).data.visited).toEqual(['bar-a'])
    // El siguiente bar enseguida: hay que esperar.
    const tooSoon = await checkin('bar-b', tokens['bar-b'])
    expect(tooSoon.status).toBe(429)
    vi.setSystemTime(new Date(MONDAY.getTime() + 11 * 60_000))
    expect((await checkin('bar-b', tokens['bar-b'])).data.visited).toHaveLength(2)
    vi.setSystemTime(new Date(MONDAY.getTime() + 22 * 60_000))
    const done = await checkin('bar-c', tokens['bar-c'])
    expect(done.data).toMatchObject({ completed: true, completedNow: true, rewardLunis: 100 })
    expect(fake.store.get('users/ana')?.adelinas).toBe(150)
    expect((fake.store.get('userGamification/ana')?.state as Record<string, unknown>)).toMatchObject({ adelinas: 150, inventory: { cafe: 1 } })
    expect(notifications.filter((item) => item.uid === 'ana')).toHaveLength(1)
    // Volver a escanear no da más Lunis.
    vi.setSystemTime(new Date(MONDAY.getTime() + 40 * 60_000))
    const again = await checkin('bar-c', tokens['bar-c'])
    expect(again.data).toMatchObject({ completed: true, completedNow: false })
    expect(fake.store.get('users/ana')?.adelinas).toBe(150)
    // Y el progreso se puede consultar.
    const progress = await server.call('GET', '/api/customer/pincho/progress', { headers: { 'x-uid': 'ana' } })
    expect(progress.data.progress[0]).toMatchObject({ completed: true })
  })

  it('un bar que no está en la ruta de esta semana no cuenta', async () => {
    const tokens = await setup()
    addCompany('lejos', 42.4000, -2.5000)
    const lejos = (await enable('lejos')).data.token
    expect((await checkin('lejos', lejos)).status).toBe(404)
    expect(tokens['bar-a']).toBeTruthy()
  })

  it('al cambiar el QR, el viejo deja de valer', async () => {
    const tokens = await setup()
    const renewed = await server.call('POST', '/api/company/bar-a/pincho-pote/new-qr', { headers: { 'x-owner': 'bar-a' } })
    expect(renewed.data.token).not.toBe(tokens['bar-a'])
    expect((await checkin('bar-a', tokens['bar-a'])).status).toBe(400)
    expect((await checkin('bar-a', renewed.data.token)).status).toBe(200)
    // Otro local no puede cambiarle el QR.
    expect((await server.call('POST', '/api/company/bar-a/pincho-pote/new-qr', { headers: { 'x-owner': 'bar-b' } })).status).toBe(403)
  })
})
