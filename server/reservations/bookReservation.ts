import { Timestamp, type DocumentReference, type Transaction } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { occupyingReservation } from '../reservationSlots.ts'

export class SlotUnavailableError extends Error {
  constructor(message = 'Esa mesa ya está reservada a esa hora.') {
    super(message)
    this.name = 'SlotUnavailableError'
  }
}

/** Ninguna reserva dura más que esto: así basta mirar las que empiezan en esa franja. */
const MAX_RESERVATION_MS = 12 * 60 * 60 * 1000

/**
 * Reservas de esa mesa que pueden pisar el hueco: las que empiezan antes de que
 * acabe y no más de 12 h antes de que empiece. Antes se miraba el día entero y
 * no se veían las de la noche anterior que pasaban de medianoche.
 */
function overlapCandidates(companyId: string, tableId: string, startTime: Date, endTime: Date) {
  return adminDb
    .collection('reservations')
    .where('companyId', '==', companyId)
    .where('tableId', '==', tableId)
    .where('startTime', '>', Timestamp.fromMillis(startTime.getTime() - MAX_RESERVATION_MS))
    .where('startTime', '<', Timestamp.fromDate(endTime))
    .limit(200)
}

function asDate(value: unknown): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value
  }
  if (value instanceof Timestamp) {
    return value.toDate()
  }
  if (value && typeof value === 'object' && typeof (value as { toDate?: () => Date }).toDate === 'function') {
    const date = (value as { toDate: () => Date }).toDate()
    if (date instanceof Date && !Number.isNaN(date.getTime())) {
      return date
    }
  }
  return null
}

function tableOccupiedInSnapshot(
  docs: FirebaseFirestore.QueryDocumentSnapshot[],
  tableId: string,
  startTime: Date,
  endTime: Date,
  excludeId?: string,
) {
  return docs.some((docSnap) => {
    const data = docSnap.data()
    const start = asDate(data.startTime)
    const end = asDate(data.endTime)
    if (!start || !end) {
      return false
    }
    return occupyingReservation(
      {
        id: docSnap.id,
        tableId: String(data.tableId ?? ''),
        startTime: start,
        endTime: end,
        status: String(data.status ?? ''),
      },
      tableId,
      startTime,
      endTime,
      excludeId,
    )
  })
}

interface TableSlot {
  companyId: string
  tableId: string
  startTime: Date
  endTime: Date
}

/**
 * Escribe solo si la mesa está libre a esa hora, comprobándolo DENTRO de la transacción:
 * si dos piden el mismo hueco, Firestore reintenta y el segundo recibe 409.
 * La contención es por mesa y franja, no global.
 */
async function writeIfSlotFree<T>(
  slot: TableSlot,
  write: (transaction: Transaction) => Promise<T>,
  excludeId?: string,
): Promise<T> {
  const overlapQuery = overlapCandidates(slot.companyId, slot.tableId, slot.startTime, slot.endTime)
  const assertFree = (snap: FirebaseFirestore.QuerySnapshot) => {
    if (tableOccupiedInSnapshot(snap.docs, slot.tableId, slot.startTime, slot.endTime, excludeId)) {
      throw new SlotUnavailableError()
    }
  }

  // Sin bloqueo: si ya está ocupada se responde al momento. Con mucha gente a la vez,
  // esperar turno en la transacción tardaba segundos y acababa en error.
  assertFree(await overlapQuery.get())

  try {
    return await adminDb.runTransaction(async (transaction) => {
      assertFree(await transaction.get(overlapQuery))
      return write(transaction)
    })
  } catch (error) {
    if (isContentionError(error)) {
      throw new SlotUnavailableError('Hay varias personas reservando esa mesa ahora mismo. Inténtalo de nuevo en unos segundos.')
    }
    throw error
  }
}

/** Demasiadas escrituras a la vez sobre lo mismo (código 10, ABORTED). */
function isContentionError(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 10
}

export async function createReservationWithOccupiedSlot<T = void>(options: TableSlot & {
  reservationRef: DocumentReference
  reservationData: Record<string, unknown>
  prepare?: (transaction: Transaction) => Promise<T>
  apply?: (transaction: Transaction, prepared: T) => void
  /** Documento que solo puede existir una vez (p. ej. la fianza): si ya existe, falla todo. */
  claimRef?: DocumentReference
}): Promise<T | undefined> {
  return writeIfSlotFree(options, async (transaction) => {
    const prepared = options.prepare
      ? await options.prepare(transaction)
      : undefined as T

    if (options.apply && prepared !== undefined) {
      options.apply(transaction, prepared)
    }
    if (options.claimRef) {
      transaction.create(options.claimRef, {
        reservationId: options.reservationRef.id,
        createdAt: new Date(),
      })
    }
    transaction.set(options.reservationRef, options.reservationData)
    return prepared
  })
}

/** Firestore no deja crear un documento que ya existe (código 6). */
export function isAlreadyExistsError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code
  return code === 6 || code === 'already-exists' || code === 'ALREADY_EXISTS'
}

/** Una fianza (PaymentIntent) respalda una sola reserva: se apunta aquí dentro de la transacción. */
export function depositClaimRef(paymentIntentId: string): DocumentReference {
  return adminDb.collection('depositClaims').doc(paymentIntentId)
}

/** Cambia mesa u hora de una reserva con la misma comprobación que al crearla. */
export async function updateReservationWithOccupiedSlot(options: TableSlot & {
  reservationRef: DocumentReference
  update: Record<string, unknown>
}): Promise<void> {
  await writeIfSlotFree(options, async (transaction) => {
    transaction.update(options.reservationRef, options.update)
  }, options.reservationRef.id)
}
