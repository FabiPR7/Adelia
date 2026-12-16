import express from 'express'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// La ruta de verdad con una base de datos de mentira: crear una reserva a mano
// desde el panel llegó a fallar siempre y ninguna prueba lo veía.

const day = { active: true, open: '13:00', close: '23:00', periods: [{ open: '13:00', close: '23:00' }] }
const docs: Record<string, Record<string, unknown>> = {
  'companies/local': {
    reservationMode: 'optional',
    timeSlotMinutes: 60,
    schedule: { monday: day, tuesday: day, wednesday: day, thursday: day, friday: day, saturday: day, sunday: day },
  },
  'tables/mesa1': { companyId: 'local', capacity: 4 },
  'tables/ajena': { companyId: 'otro', capacity: 4 },
}
const { create } = vi.hoisted(() => ({ create: vi.fn() }))

vi.mock('../../firebase-admin.ts', () => ({
  adminDb: {
    collection: (name: string) => ({
      doc: (id = 'nueva') => ({
        id,
        get: async () => ({ exists: Boolean(docs[`${name}/${id}`]), data: () => docs[`${name}/${id}`] }),
      }),
    }),
  },
  adminAuth: {},
}))
vi.mock('../../auth/verifyRequest.ts', () => ({ ensureCompanyOwner: async () => true }))
vi.mock('../../reservations/bookReservation.ts', () => ({
  createReservationWithOccupiedSlot: create,
  SlotUnavailableError: class extends Error {},
}))

const { default: router } = await import('../companyReservations.ts')
let server: ReturnType<ReturnType<typeof express>['listen']>
let url = ''

beforeAll(async () => {
  server = express().use(express.json()).use('/api/company', router).listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/company/local/reservations`
})
afterAll(() => { server.close() })
beforeEach(() => { create.mockReset() })

const good = { date: '2031-06-12', time: '21:00', tableId: 'mesa1', clientName: 'Ana', clientPhone: '600000000', pax: 3 }
const send = async (body: object) => {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return { status: response.status, data: await response.json() as { id?: string; error?: string } }
}

describe('crear una reserva a mano desde el panel', () => {
  it('con datos correctos la guarda como reservada', async () => {
    expect(await send(good)).toMatchObject({ status: 201, data: { id: 'nueva' } })
    expect(create).toHaveBeenCalledTimes(1)
    expect(create.mock.calls[0][0].reservationData).toMatchObject({ status: 'completed', pax: 3, clientName: 'Ana', source: 'panel' })
  })

  it.each([
    ['hora mal escrita', { time: '25:00' }, 400],
    ['mesa de otro local', { tableId: 'ajena' }, 400],
    ['más gente de la que cabe', { pax: 5 }, 400],
    ['sin nombre', { clientName: '<b></b>' }, 400],
    ['fuera del horario', { time: '09:00' }, 409],
    ['en el pasado', { date: '2020-01-10' }, 409],
  ])('no la guarda: %s', async (_name, change, status) => {
    expect((await send({ ...good, ...change })).status).toBe(status)
    expect(create).not.toHaveBeenCalled()
  })
})
