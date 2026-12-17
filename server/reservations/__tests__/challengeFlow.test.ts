import { Timestamp } from 'firebase-admin/firestore'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// El reto por una reserva: aceptar, jugar, pasar la reserva al ganador y anular el reto
// cuando la reserva ya no se puede pasar (cancelada o empezada).

const { docs, notify } = vi.hoisted(() => ({
  docs: {} as Record<string, Record<string, unknown>>,
  notify: vi.fn(async () => undefined),
}))

function ref(path: string): any {
  return {
    id: path.split('/').pop()!,
    path,
    get: async () => ({ id: path.split('/').pop()!, exists: Boolean(docs[path]), data: () => docs[path] }),
    set: async (data: Record<string, unknown>) => { docs[path] = { ...data } },
    update: async (data: Record<string, unknown>) => { docs[path] = { ...(docs[path] ?? {}), ...data } },
    collection: (name: string) => collection(`${path}/${name}`),
  }
}
function collection(name: string): any {
  let auto = 0
  return {
    doc: (id?: string) => ref(`${name}/${id ?? `auto${++auto}`}`),
    where: (field: string, _op: string, value: unknown) => {
      const get = async () => {
        const rows = Object.entries(docs)
          .filter(([path, data]) => path.startsWith(`${name}/`) && path.split('/').length === 2 && data[field] === value)
          .map(([path, data]) => ({ id: path.split('/').pop()!, ref: ref(path), data: () => data }))
        return { empty: rows.length === 0, docs: rows }
      }
      const query: any = { limit: () => query, orderBy: () => query, get }
      return query
    },
  }
}
const adminDb = {
  collection,
  runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({
    get: (target: any) => target.get(),
    set: (target: any, data: Record<string, unknown>) => { docs[target.path] = { ...data } },
    update: (target: any, data: Record<string, unknown>) => { docs[target.path] = { ...(docs[target.path] ?? {}), ...data } },
  }),
  batch: () => {
    const ops: Array<() => void> = []
    return {
      set: (target: any, data: Record<string, unknown>) => ops.push(() => { docs[target.path] = { ...data } }),
      update: (target: any, data: Record<string, unknown>) => ops.push(() => { docs[target.path] = { ...(docs[target.path] ?? {}), ...data } }),
      commit: async () => ops.forEach((op) => op()),
    }
  },
}

vi.mock('../../firebase-admin.ts', () => ({ adminDb, adminAuth: {} }))
vi.mock('../../notifications/service.ts', () => ({ createCustomerNotification: notify }))

const challenges = await import('../challenges.ts')
const { reservationInviteId } = await import('../../data/collections.ts')

const HOUR = 3_600_000
const CH = 'reservationChallenges/c1'

function seedChallenge(fields: Record<string, unknown> = {}) {
  docs[CH] = {
    reservationId: 'r1', companyId: 'local', companyName: 'Carolina', companySlug: 'carol', companyPhotoUrl: '',
    startTime: Timestamp.fromDate(new Date(Date.now() + 5 * HOUR)), pax: 2,
    challengerUid: 'luis', challengerDisplayName: 'Luis', challengerPhotoUrl: '',
    challengedUid: 'ana', challengedDisplayName: 'Ana', challengedPhotoUrl: '',
    minigameId: 'three_cards', status: 'ringing', winnerUid: null, resultAckedUids: [],
    createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
    ...fields,
  }
}

beforeEach(() => {
  for (const key of Object.keys(docs)) delete docs[key]
  notify.mockClear()
  docs['users/ana'] = { role: 'customer', displayName: 'Ana', email: 'ana@x.es' }
  docs['users/luis'] = { role: 'customer', displayName: 'Luis', email: 'luis@x.es' }
  docs['reservations/r1'] = {
    status: 'confirmed', customerUid: 'ana', clientName: 'Ana', clientEmail: 'ana@x.es',
    startTime: Timestamp.fromDate(new Date(Date.now() + 5 * HOUR)),
  }
  docs[`reservationInvites/${reservationInviteId('r1', 'luis')}`] = {
    reservationId: 'r1', toUid: 'luis', fromUid: 'ana', status: 'accepted',
  }
})

describe('aceptar el reto', () => {
  it('empieza la partida', async () => {
    seedChallenge()
    const result = await challenges.acceptReservationChallenge('c1', 'ana')
    expect(result.status).toBe('active')
    expect(docs[CH]?.status).toBe('active')
  })

  it('no se puede aceptar dos veces', async () => {
    seedChallenge()
    await challenges.acceptReservationChallenge('c1', 'ana')
    await expect(challenges.acceptReservationChallenge('c1', 'ana')).rejects.toThrow('ya no está pendiente')
  })

  it('si la reserva se ha cancelado, el reto se anula y se avisa a los dos', async () => {
    seedChallenge()
    docs['reservations/r1']!.status = 'cancelled'
    await expect(challenges.acceptReservationChallenge('c1', 'ana')).rejects.toThrow('la reserva se ha cancelado')
    expect(docs[CH]?.status).toBe('cancelled')
    expect(notify).toHaveBeenCalledWith('luis', expect.objectContaining({ title: 'Reto anulado' }))
    expect(notify).toHaveBeenCalledWith('ana', expect.objectContaining({ title: 'Reto anulado' }))
  })
})

describe('retos de reservas que ya han empezado', () => {
  it('desaparecen de la lista y quedan anulados', async () => {
    seedChallenge({ status: 'active', startTime: Timestamp.fromDate(new Date(Date.now() - HOUR)) })
    const live = await challenges.listLiveChallengesForUser('ana')
    expect(live).toHaveLength(0)
    expect(docs[CH]?.status).toBe('cancelled')
  })

  it('no se pueden seguir jugando', async () => {
    seedChallenge({ status: 'active', startTime: Timestamp.fromDate(new Date(Date.now() - HOUR)) })
    await expect(challenges.pickChallengeDeck('c1', 'ana', 'd0')).rejects.toThrow('ya ha empezado')
  })
})

describe('al acabar la partida', () => {
  it('quien gana se queda la reserva y el otro pasa a invitado', async () => {
    seedChallenge({ status: 'active' })
    const result = await challenges.settleReservationChallenge('c1', 'luis')
    expect(result.status).toBe('resolved')
    expect(docs['reservations/r1']).toMatchObject({ customerUid: 'luis', clientEmail: 'luis@x.es' })
    expect(docs[`reservationInvites/${reservationInviteId('r1', 'ana')}`]).toMatchObject({ toUid: 'ana', status: 'accepted', fromUid: 'luis' })
  })

  it('si la reserva se canceló durante la partida, el reto se anula en vez de quedarse atascado', async () => {
    seedChallenge({ status: 'active' })
    docs['reservations/r1']!.status = 'cancelled'
    const result = await challenges.settleReservationChallenge('c1', 'luis')
    expect(result.status).toBe('cancelled')
    expect(docs[CH]?.status).toBe('cancelled')
    expect(docs['reservations/r1']?.customerUid).toBe('ana')
  })
})
