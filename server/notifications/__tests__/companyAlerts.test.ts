import { beforeEach, describe, expect, it, vi } from 'vitest'

type Doc = Record<string, unknown>
const store = new Map<string, Doc>()
const pushes: Array<{ tokens: string[]; data: Record<string, string> }> = []
const emails: Array<{ to: string; kind: string; restaurantName: string }> = []
let deadTokens = new Set<string>()
let emailFails = false
let pushFails = false

function docRef(path: string): Record<string, unknown> {
  return {
    path,
    get: async () => ({ exists: store.has(path), data: () => store.get(path) }),
    set: async (data: Doc, options?: { merge?: boolean }) => {
      store.set(path, options?.merge ? { ...store.get(path), ...data } : data)
    },
    create: async (data: Doc) => {
      if (store.has(path)) throw Object.assign(new Error('already exists'), { code: 6 })
      store.set(path, data)
    },
    delete: async () => { store.delete(path) },
    collection: (name: string) => collectionRef(`${path}/${name}`),
  }
}

function collectionRef(path: string) {
  const query = (field: string, value: unknown) => ({
    limit: () => query(field, value),
    get: async () => {
      const docs = [...store.entries()]
        .filter(([key, data]) => key.startsWith(`${path}/`) && data[field] === value)
        .map(([key, data]) => ({ id: key.split('/').pop(), data: () => data, ref: docRef(key) }))
      return { docs, size: docs.length }
    },
  })
  return { doc: (id: string) => docRef(`${path}/${id}`), where: (field: string, _op: string, value: unknown) => query(field, value) }
}

vi.mock('../../firebase-admin.ts', () => ({
  adminDb: { collection: (name: string) => collectionRef(name) },
  adminAuth: { getUser: async () => ({ email: 'dueno@local.es' }) },
}))
vi.mock('firebase-admin/messaging', () => ({
  getMessaging: () => ({
    sendEachForMulticast: async (message: { tokens: string[]; data: Record<string, string> }) => {
      if (pushFails) throw new Error('sin servicio')
      pushes.push(message)
      const responses = message.tokens.map((token) => deadTokens.has(token)
        ? { success: false, error: { code: 'messaging/registration-token-not-registered' } }
        : { success: true })
      return { responses, successCount: responses.filter((item) => item.success).length }
    },
  }),
}))
vi.mock('../../email/companyReservationAlert.ts', () => ({
  sendCompanyReservationAlertEmail: async (data: { to: string; kind: string; restaurantName: string }) => {
    if (emailFails) throw new Error('correo caído')
    emails.push(data)
  },
}))
vi.mock('../service.ts', () => ({
  resolveCustomerUidForReservation: async () => null,
  cancelNotificationJobsForReservation: async () => undefined,
}))
vi.mock('../../gamification/cancellationPenalty.ts', () => ({ applyReservationCancellationPenalty: async () => null }))

const alerts = await import('../companyAlerts.ts')
const { notifyReservationReceived, notifyReservationCancelled } = await import('../reservationEvents.ts')

const token = (name: string) => name.padEnd(80, 'x')
const reservation = {
  companyId: 'bar',
  clientName: 'Ana',
  clientPhone: '600000000',
  pax: 4,
  startTime: { toDate: () => new Date('2026-12-17T20:00:00Z') },
}

describe('avisos de reserva al restaurante', () => {
  beforeEach(() => {
    store.clear()
    pushes.length = 0
    emails.length = 0
    deadTokens = new Set()
    emailFails = false
    pushFails = false
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    store.set('companies/bar', { name: 'Bar Pepe', ownerUid: 'u1', contactEmail: 'bar@pepe.es' })
  })

  it('una reserva nueva llega por correo y al móvil, una sola vez', async () => {
    await alerts.registerAlertDevice('bar', 'u1', token('movil'))
    await notifyReservationReceived('r1', reservation)
    await notifyReservationReceived('r1', reservation)
    expect(emails).toHaveLength(1)
    expect(emails[0]).toMatchObject({ to: 'bar@pepe.es', kind: 'new', restaurantName: 'Bar Pepe' })
    expect(pushes).toHaveLength(1)
    expect(pushes[0].data.title).toBe('Nueva reserva')
    expect(pushes[0].data.body).toContain('Ana')
  })

  it('no avisa de las que apunta el propio local en el panel', async () => {
    await notifyReservationReceived('r1', { ...reservation, source: 'panel' })
    expect(emails).toHaveLength(0)
  })

  it('avisa si cancela el cliente, no si cancela el local', async () => {
    await notifyReservationCancelled('r1', reservation, 'restaurant')
    expect(emails).toHaveLength(0)
    await notifyReservationCancelled('r1', reservation, 'client')
    expect(emails[0]).toMatchObject({ kind: 'cancelled' })
  })

  it('con el correo apagado solo llega al móvil', async () => {
    await alerts.saveCompanyAlertSettings('bar', { emailEnabled: false })
    await alerts.registerAlertDevice('bar', 'u1', token('movil'))
    await notifyReservationReceived('r1', reservation)
    expect(emails).toHaveLength(0)
    expect(pushes).toHaveLength(1)
  })

  it('si el local no tiene correo, usa el de acceso; las fichas sin dueño no escriben a nadie', async () => {
    store.set('companies/bar', { name: 'Bar Pepe', ownerUid: 'u1' })
    await notifyReservationReceived('r1', reservation)
    expect(emails[0].to).toBe('dueno@local.es')
    store.set('companies/ejemplo', { name: 'La Barrica', contactEmail: 'x@y.es' })
    await notifyReservationReceived('r2', { ...reservation, companyId: 'ejemplo' })
    expect(emails).toHaveLength(1)
  })

  it('si falla uno, el otro sale igual', async () => {
    await alerts.registerAlertDevice('bar', 'u1', token('movil'))
    emailFails = true
    await notifyReservationReceived('r1', reservation)
    expect(pushes).toHaveLength(1)
    emailFails = false
    pushFails = true
    await notifyReservationReceived('r2', reservation)
    expect(emails).toHaveLength(1)
  })

  it('un móvil solo avisa de un local y los que ya no existen se borran', async () => {
    store.set('companies/otro', { name: 'Otro', ownerUid: 'u2', contactEmail: 'o@o.es' })
    await alerts.registerAlertDevice('bar', 'u1', token('movil'))
    await alerts.registerAlertDevice('otro', 'u2', token('movil'))
    expect(await alerts.isAlertDeviceRegistered('bar', token('movil'))).toBe(false)
    // Otro local no puede quitar un móvil que no es suyo.
    await alerts.removeAlertDevice('bar', token('movil'))
    expect(await alerts.isAlertDeviceRegistered('otro', token('movil'))).toBe(true)
    deadTokens.add(token('movil'))
    await notifyReservationReceived('r3', { ...reservation, companyId: 'otro' })
    expect(await alerts.isAlertDeviceRegistered('otro', token('movil'))).toBe(false)
  })
})
