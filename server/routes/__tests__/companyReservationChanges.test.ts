import express from 'express'
import type { AddressInfo } from 'node:net'
import { Timestamp } from 'firebase-admin/firestore'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// La ruta de verdad con una base de datos de mentira: pasar lista («Asistió» /
// «No vino»), corregir un «No vino» y cancelar desde el local.

const HOUR = 3_600_000
const docs: Record<string, Record<string, unknown>> = {}
const { update, settle, ownerOk } = vi.hoisted(() => ({ update: vi.fn(), settle: vi.fn(), ownerOk: { value: true } }))

vi.mock('../../firebase-admin.ts', () => ({
  adminDb: {
    collection: (name: string) => ({
      doc: (id: string) => ({
        id,
        get: async () => ({ exists: Boolean(docs[`${name}/${id}`]), data: () => docs[`${name}/${id}`] }),
        update: async (data: Record<string, unknown>) => update(`${name}/${id}`, data),
      }),
    }),
  },
  adminAuth: {},
}))
vi.mock('../../auth/verifyRequest.ts', () => ({
  ensureCompanyOwner: async (_req: unknown, res: { status: (code: number) => { json: (body: unknown) => void } }) => {
    if (!ownerOk.value) res.status(403).json({ error: 'No es tu local.' })
    return ownerOk.value
  },
}))
vi.mock('../../stripe/deposits.ts', () => ({
  DepositExpiredError: class extends Error {},
  syncReservationDepositForStatus: settle,
}))
vi.mock('../../reservations/bookReservation.ts', () => ({
  SlotUnavailableError: class extends Error {},
  updateReservationWithOccupiedSlot: vi.fn(),
}))
vi.mock('../../config/businessRules.ts', () => ({
  ensureBusinessRules: async () => undefined,
  getBusinessRules: () => ({ attendanceEarlyMinutes: 30, attendanceMaxDays: 7, depositMaxDaysAhead: 6 }),
}))

const { default: router } = await import('../companyReservationChanges.ts')
let server: ReturnType<ReturnType<typeof express>['listen']>
let base = ''

beforeAll(async () => {
  server = express().use(express.json()).use('/api/company', router).listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/company/local/reservations`
})
afterAll(() => { server.close() })
beforeEach(() => {
  update.mockReset()
  settle.mockReset()
  ownerOk.value = true
  for (const key of Object.keys(docs)) delete docs[key]
})

function reservation(id: string, fields: Record<string, unknown>) {
  docs[`reservations/${id}`] = { companyId: 'local', status: 'completed', tableId: 'm1', pax: 2, ...fields }
}
const ago = (ms: number) => Timestamp.fromMillis(Date.now() - ms)
const call = async (method: string, path: string, body: object = {}) => {
  const response = await fetch(`${base}/${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return { status: response.status, data: await response.json() as Record<string, unknown> }
}

describe('pasar lista', () => {
  it('«No vino» la deja cancelada como falta del cliente', async () => {
    reservation('r1', { startTime: ago(2 * HOUR) })
    expect((await call('PATCH', 'r1/status', { status: 'cancelled' })).status).toBe(200)
    expect(update).toHaveBeenCalledWith('reservations/r1', expect.objectContaining({
      status: 'cancelled', noShow: true, cancelledBy: 'restaurant', promotionVisitStatus: 'n/a',
    }))
  })

  it('corregir un «No vino» quita la falta', async () => {
    reservation('r1', { startTime: ago(2 * HOUR), status: 'cancelled', noShow: true })
    expect((await call('PATCH', 'r1/status', { status: 'confirmed' })).status).toBe(200)
    const data = update.mock.calls[0]![1] as Record<string, unknown>
    expect(data).toMatchObject({ status: 'confirmed', noShow: false })
  })

  it('con gasto mínimo sin verificar con el PIN, la visita no cuenta todavía para la promo', async () => {
    reservation('r1', { startTime: ago(2 * HOUR), promotionId: 'p', minimumSpendCents: 2000 })
    await call('PATCH', 'r1/status', { status: 'confirmed' })
    expect(update.mock.calls[0]![1]).toMatchObject({ promotionVisitStatus: 'pending' })
  })

  it.each([
    ['antes de la hora', { startTime: Timestamp.fromMillis(Date.now() + 3 * HOUR) }, 400],
    ['más de 7 días después', { startTime: ago(8 * 24 * HOUR) }, 400],
    ['cancelada por el cliente', { startTime: ago(2 * HOUR), status: 'cancelled', noShow: false }, 409],
  ])('no deja marcarla %s', async (_name, fields, status) => {
    reservation('r1', fields)
    expect((await call('PATCH', 'r1/status', { status: 'confirmed' })).status).toBe(status)
    expect(update).not.toHaveBeenCalled()
  })

  it('un estado inventado no vale', async () => {
    reservation('r1', { startTime: ago(2 * HOUR) })
    expect((await call('PATCH', 'r1/status', { status: 'pagada' })).status).toBe(400)
  })

  it('con fianza retenida, «No vino» la cobra en el momento', async () => {
    reservation('r1', { startTime: ago(2 * HOUR), depositStatus: 'authorized', depositPaymentIntentId: 'pi_1' })
    await call('PATCH', 'r1/status', { status: 'cancelled' })
    expect(settle).toHaveBeenCalledWith({ reservationId: 'r1', companyId: 'local', status: 'cancelled' })
  })

  it('corregir tras cobrar la fianza avisa de que hay que devolverla a mano', async () => {
    reservation('r1', { startTime: ago(2 * HOUR), status: 'cancelled', noShow: true, depositStatus: 'captured' })
    const { data } = await call('PATCH', 'r1/status', { status: 'confirmed' })
    expect(String(data.warning)).toContain('devuélvesela')
  })
})

describe('cancelar desde el local', () => {
  it('no cuenta como falta del cliente', async () => {
    reservation('r1', { startTime: Timestamp.fromMillis(Date.now() + 24 * HOUR) })
    expect((await call('POST', 'r1/cancel')).status).toBe(200)
    expect(update.mock.calls[0]![1]).toMatchObject({ status: 'cancelled', cancelledBy: 'restaurant', noShow: false })
  })

  it('una ya pasada no se cancela (se pasa lista)', async () => {
    reservation('r1', { startTime: ago(HOUR) })
    expect((await call('POST', 'r1/cancel')).status).toBe(400)
  })

  it('una ya cancelada no se vuelve a cancelar', async () => {
    reservation('r1', { startTime: Timestamp.fromMillis(Date.now() + 24 * HOUR), status: 'cancelled' })
    expect((await call('POST', 'r1/cancel')).status).toBe(409)
  })
})

describe('seguridad', () => {
  it('la reserva de otro local no se toca', async () => {
    docs['reservations/ajena'] = { companyId: 'otro', status: 'completed', startTime: ago(HOUR) }
    expect((await call('PATCH', 'ajena/status', { status: 'cancelled' })).status).toBe(404)
    expect((await call('POST', 'ajena/cancel')).status).toBe(404)
    expect(update).not.toHaveBeenCalled()
  })

  it('sin ser el dueño no se cambia nada', async () => {
    ownerOk.value = false
    reservation('r1', { startTime: ago(2 * HOUR) })
    expect((await call('PATCH', 'r1/status', { status: 'cancelled' })).status).toBe(403)
    expect(update).not.toHaveBeenCalled()
  })
})

describe('editar', () => {
  it('no deja cambiar las personas de una reserva con fianza', async () => {
    reservation('r1', { startTime: Timestamp.fromMillis(Date.now() + 24 * HOUR), pax: 4, depositAmountCents: 2000 })
    const when = new Date(Date.now() + 24 * HOUR)
    const date = when.toISOString().slice(0, 10)
    const { status, data } = await call('PUT', 'r1', { tableId: 'm1', time: '21:00', date, clientName: 'Ana', pax: 6 })
    expect(status).toBe(400)
    expect(String(data.error)).toContain('fianza')
  })

  it('pide nombre, mesa, día y hora', async () => {
    reservation('r1', { startTime: Timestamp.fromMillis(Date.now() + 24 * HOUR) })
    expect((await call('PUT', 'r1', { tableId: 'm1', time: '21:00', date: '2031-01-01', clientName: '', pax: 2 })).status).toBe(400)
    expect((await call('PUT', 'r1', { tableId: 'm1', time: '25:00', date: '2031-01-01', clientName: 'Ana', pax: 2 })).status).toBe(400)
  })

  it('a una reserva hecha con cuenta no se le cambia el correo', async () => {
    reservation('r1', {
      startTime: Timestamp.fromMillis(Date.parse('2031-01-01T20:00:00Z')),
      endTime: Timestamp.fromMillis(Date.parse('2031-01-01T22:00:00Z')),
      customerUid: 'u1', clientEmail: 'ana@correo.es',
    })
    docs['companies/local'] = { timeSlotMinutes: 120 }
    docs['tables/m1'] = { companyId: 'local', capacity: 4 }
    const { status, data } = await call('PUT', 'r1', {
      tableId: 'm1', time: '21:00', date: '2031-01-01', clientName: 'Ana', pax: 3, clientEmail: 'otra@correo.es',
    })
    expect(status).toBe(200)
    expect(data.clientEmail).toBe('ana@correo.es')
  })
})
