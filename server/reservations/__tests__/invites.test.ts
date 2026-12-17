import { Timestamp } from 'firebase-admin/firestore'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Invitar amigos a una reserva y responder a la invitación.

const { docs, notify } = vi.hoisted(() => ({
  docs: {} as Record<string, Record<string, unknown>>,
  notify: vi.fn(),
}))

function ref(path: string) {
  return {
    id: path.split('/').pop()!,
    get: async () => ({ id: path.split('/').pop()!, exists: Boolean(docs[path]), data: () => docs[path] }),
    set: async (data: Record<string, unknown>) => { docs[path] = { ...data } },
    update: async (data: Record<string, unknown>) => { docs[path] = { ...(docs[path] ?? {}), ...data } },
    collection: (name: string) => collection(`${path}/${name}`),
  }
}
function collection(name: string) {
  return {
    doc: (id: string) => ref(`${name}/${id}`),
    where: (field: string, _op: string, value: unknown) => {
      const get = async () => ({
        empty: false,
        docs: name === 'reservationInvites'
          ? Object.entries(docs)
            .filter(([path, data]) => path.startsWith(`${name}/`) && data[field] === value)
            .map(([path, data]) => ({ id: path.split('/').pop()!, ref: ref(path), data: () => data }))
          : [],
      })
      const query = { limit: () => ({ get }), orderBy: () => query, get }
      return query
    },
  }
}

vi.mock('../../firebase-admin.ts', () => ({ adminDb: { collection } }))
vi.mock('../../notifications/service.ts', () => ({ createCustomerNotification: notify }))

const { createReservationInvites, respondToReservationInvite, listInvitesForUser, MAX_RESERVATION_INVITEES } = await import('../invites.ts')
const { friendshipId, reservationInviteId } = await import('../../data/collections.ts')

const HOUR = 3_600_000
const later = new Date(Date.now() + 5 * HOUR)

function invite(fields: Record<string, unknown> = {}) {
  return createReservationInvites({
    reservationId: 'r1', startTime: later, pax: 4, companyId: 'local', companyName: 'Carolina',
    companySlug: 'carol', companyPhotoUrl: '', fromUid: 'ana', fromDisplayName: 'Ana', fromPhotoUrl: '',
    inviteeUids: ['luis'], ...fields,
  })
}
const inviteDoc = (to = 'luis') => docs[`reservationInvites/${reservationInviteId('r1', to)}`]

beforeEach(() => {
  for (const key of Object.keys(docs)) delete docs[key]
  notify.mockReset()
  docs['users/luis'] = { role: 'customer', displayName: 'Luis' }
  docs[`friendships/${friendshipId('ana', 'luis')}`] = { since: 1 }
  docs['reservations/r1'] = { status: 'confirmed', startTime: Timestamp.fromDate(later) }
})

describe('invitar', () => {
  it('a un amigo: crea la invitación y le avisa', async () => {
    expect(await invite()).toBe(1)
    expect(inviteDoc()).toMatchObject({ status: 'pending', fromUid: 'ana', toUid: 'luis' })
    expect(notify).toHaveBeenCalledWith('luis', expect.objectContaining({ type: 'reservation_invite_received' }))
  })

  it('a quien no es tu amigo, no', async () => {
    docs['users/eva'] = { role: 'customer' }
    expect(await invite({ inviteeUids: ['eva'] })).toBe(0)
    expect(notify).not.toHaveBeenCalled()
  })

  it('a una cuenta de restaurante, no', async () => {
    docs['users/luis'] = { role: 'company' }
    expect(await invite()).toBe(0)
  })

  it('a uno mismo, no', async () => {
    expect(await invite({ inviteeUids: ['ana'] })).toBe(0)
  })

  it('una invitación pendiente no se vuelve a mandar (no se repite el aviso)', async () => {
    await invite()
    expect(await invite()).toBe(0)
    expect(notify).toHaveBeenCalledTimes(1)
  })

  it('si la rechazó, se le puede volver a invitar', async () => {
    await invite()
    docs[`reservationInvites/${reservationInviteId('r1', 'luis')}`]!.status = 'rejected'
    expect(await invite()).toBe(1)
  })

  it(`como mucho ${MAX_RESERVATION_INVITEES} invitados de golpe`, async () => {
    const many = Array.from({ length: MAX_RESERVATION_INVITEES + 5 }, (_, i) => `amigo${i}`)
    for (const uid of many) {
      docs[`users/${uid}`] = { role: 'customer' }
      docs[`friendships/${friendshipId('ana', uid)}`] = { since: 1 }
    }
    expect(await invite({ inviteeUids: many })).toBe(MAX_RESERVATION_INVITEES)
  })

  it('lo que no es una lista no invita a nadie', async () => {
    expect(await invite({ inviteeUids: 'luis' })).toBe(0)
  })
})

describe('responder', () => {
  const id = () => reservationInviteId('r1', 'luis')

  it('aceptar avisa a quien invitó', async () => {
    await invite()
    notify.mockReset()
    const result = await respondToReservationInvite(id(), 'luis', 'accepted')
    expect(result.status).toBe('accepted')
    expect(notify).toHaveBeenCalledWith('ana', expect.objectContaining({ type: 'reservation_invite_accepted' }))
  })

  it('otra persona no puede responder por ti', async () => {
    await invite()
    await expect(respondToReservationInvite(id(), 'eva', 'accepted')).rejects.toThrow('no es tuya')
  })

  it('no se responde dos veces', async () => {
    await invite()
    await respondToReservationInvite(id(), 'luis', 'accepted')
    await expect(respondToReservationInvite(id(), 'luis', 'rejected')).rejects.toThrow('Ya aceptaste')
  })

  it('si la reserva se canceló, la invitación queda cancelada', async () => {
    await invite()
    docs['reservations/r1']!.status = 'cancelled'
    await expect(respondToReservationInvite(id(), 'luis', 'accepted')).rejects.toThrow('cancelada')
    expect(inviteDoc()).toMatchObject({ status: 'cancelled' })
  })

  it('no se acepta una reserva que ya ha empezado', async () => {
    await invite()
    docs['reservations/r1']!.startTime = Timestamp.fromMillis(Date.now() - HOUR)
    await expect(respondToReservationInvite(id(), 'luis', 'accepted')).rejects.toThrow('ya ha empezado')
    expect(inviteDoc()).toMatchObject({ status: 'pending' })
  })

  it('rechazar sí se puede aunque haya empezado', async () => {
    await invite()
    docs['reservations/r1']!.startTime = Timestamp.fromMillis(Date.now() - HOUR)
    expect((await respondToReservationInvite(id(), 'luis', 'rejected')).status).toBe('rejected')
  })

  it('una invitación que no existe', async () => {
    await expect(respondToReservationInvite('nada', 'luis', 'accepted')).rejects.toThrow('no encontrada')
  })
})

describe('lista de invitaciones', () => {
  it('una invitación a una reserva que ya empezó no sale como pendiente', async () => {
    await invite()
    expect((await listInvitesForUser('luis')).pending).toHaveLength(1)
    inviteDoc()!.startTime = Timestamp.fromDate(new Date(Date.now() - HOUR))
    const list = await listInvitesForUser('luis')
    expect(list.pending).toHaveLength(0)
    expect((await listInvitesForUser('ana')).sent).toHaveLength(1)
  })
})
