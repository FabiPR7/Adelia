import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeFirestore, FakeFieldValue, FakeTimestamp } from '../../testUtils/fakeFirestore.ts'

const fake = createFakeFirestore()
vi.mock('firebase-admin/firestore', () => ({ Timestamp: FakeTimestamp, FieldValue: FakeFieldValue }))
vi.mock('../../firebase-admin.ts', () => ({ adminDb: fake.db }))
const { createReservationWithOccupiedSlot, updateReservationWithOccupiedSlot, SlotUnavailableError } = await import('../bookReservation.ts')

const at = (hour: number) => new Date(Date.UTC(2027, 0, 20, hour))
const slot = (hour: number) => ({ companyId: 'c', tableId: 'm', startTime: at(hour), endTime: at(hour + 1) })
const book = (id: string, hour: number) => createReservationWithOccupiedSlot({
  ...slot(hour),
  reservationRef: fake.db.collection('reservations').doc(id) as never,
  reservationData: {
    companyId: 'c', tableId: 'm', status: 'completed',
    startTime: FakeTimestamp.fromDate(at(hour)), endTime: FakeTimestamp.fromDate(at(hour + 1)),
  },
})

describe('una mesa, una reserva', () => {
  beforeEach(async () => {
    vi.restoreAllMocks()
    await Promise.all(['a', 'b'].map((id) => fake.db.collection('reservations').doc(id).delete()))
  })

  it('si ya está ocupada responde al momento, sin entrar en la transacción', async () => {
    await book('a', 20)
    const transaction = vi.spyOn(fake.db, 'runTransaction')
    await expect(book('b', 20)).rejects.toBeInstanceOf(SlotUnavailableError)
    expect(transaction).not.toHaveBeenCalled()
  })

  it('un atasco se cuenta como «inténtalo de nuevo», no como error del servidor', async () => {
    vi.spyOn(fake.db, 'runTransaction').mockRejectedValueOnce(Object.assign(new Error('10 ABORTED'), { code: 10 }))
    await expect(book('a', 20)).rejects.toThrow('Inténtalo de nuevo')
  })

  it('otros fallos no se disfrazan de mesa ocupada', async () => {
    vi.spyOn(fake.db, 'runTransaction').mockRejectedValueOnce(Object.assign(new Error('sin permiso'), { code: 7 }))
    await expect(book('a', 20)).rejects.toThrow('sin permiso')
  })

  it('al mover una reserva no choca consigo misma, pero sí con otra', async () => {
    await book('a', 20)
    await book('b', 21)
    const move = (hour: number) => updateReservationWithOccupiedSlot({
      ...slot(hour), reservationRef: fake.db.collection('reservations').doc('a') as never, update: { pax: 3 },
    })
    await expect(move(20)).resolves.toBeUndefined()
    await expect(move(21)).rejects.toBeInstanceOf(SlotUnavailableError)
  })
})
