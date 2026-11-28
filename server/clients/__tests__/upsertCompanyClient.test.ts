import { Timestamp } from 'firebase-admin/firestore'
import { describe, expect, it } from 'vitest'
import { upsertCompanyClientFromReservation } from '../upsertCompanyClient.ts'

/** Base de datos de mentira: una reserva y, si se pasa, una ficha ya creada. */
function fakeDb(client: Record<string, unknown> | null) {
  const writes: { kind: string; path: string; data: Record<string, unknown> }[] = []
  const ref = (path: string) => ({ path, collection: (name: string) => ({ doc: (id: string) => ref(`${path}/${name}/${id}`) }) })
  const db = {
    collection: (name: string) => ({ doc: (id: string) => ref(`${name}/${id}`) }),
    runTransaction: async (fn: (tx: unknown) => Promise<void>) => fn({
      get: async (target: { path: string }) => target.path.startsWith('reservations/')
        ? { exists: true, data: () => ({}) }
        : { exists: Boolean(client), data: () => client },
      update: (target: { path: string }, data: Record<string, unknown>) => writes.push({ kind: 'update', path: target.path, data }),
      set: (target: { path: string }, data: Record<string, unknown>) => writes.push({ kind: 'set', path: target.path, data }),
    }),
  }
  return { db: db as never, writes }
}

const reservation = (extra: Record<string, unknown> = {}) => ({
  companyId: 'c1',
  clientEmail: 'Ana@Correo.es',
  clientName: 'Ana',
  clientPhone: '',
  createdAt: Timestamp.fromMillis(Date.UTC(2026, 0, 10)),
  ...extra,
})

describe('ficha del cliente en Clientes', () => {
  it('una reserva sin teléfono no borra el que ya tenía la ficha', async () => {
    const { db, writes } = fakeDb({ name: 'Ana', phone: '+34 600 000 000', lastReservationDate: Timestamp.fromMillis(Date.UTC(2026, 0, 1)) })
    await upsertCompanyClientFromReservation(db, 'r1', reservation())
    const update = writes.find((write) => write.path === 'companies/c1/clients/ana@correo.es')!
    expect(update.data.phone).toBe('+34 600 000 000')
  })

  it('una reserva antigua que se sincroniza tarde no retrasa la última fecha', async () => {
    const newer = Timestamp.fromMillis(Date.UTC(2026, 5, 1))
    const { db, writes } = fakeDb({ name: 'Ana', phone: '', lastReservationDate: newer })
    await upsertCompanyClientFromReservation(db, 'r1', reservation())
    const update = writes.find((write) => write.path.startsWith('companies/'))!
    expect(update.data.lastReservationDate).toBe(newer)
  })

  it('sin correo válido no crea ficha', async () => {
    const { db, writes } = fakeDb(null)
    expect(await upsertCompanyClientFromReservation(db, 'r1', reservation({ clientEmail: 'sin-correo' }))).toBe(false)
    expect(writes).toHaveLength(0)
  })
})
