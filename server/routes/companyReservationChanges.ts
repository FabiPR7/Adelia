import { Router, type Request, type Response } from 'express'
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { ensureCompanyOwner } from '../auth/verifyRequest.ts'
import { isValidClientEmail } from '../email/config.ts'
import {
  assertReservationSlotValid,
  combineDateAndTime,
  parseBookingDate,
} from '../reservationSlots.ts'
import { defaultSchedule } from '../utils.ts'
import { SlotUnavailableError, updateReservationWithOccupiedSlot } from '../reservations/bookReservation.ts'
import {
  attendanceChangeBlock,
  editReservationBlock,
  promotionVisitStatusFor,
  restaurantCancelBlock,
  type StoredReservationState,
} from '../reservations/panelReservationRules.ts'
import { ensureBusinessRules, getBusinessRules } from '../config/businessRules.ts'
import { DepositExpiredError, syncReservationDepositForStatus } from '../stripe/deposits.ts'

// Cambios del panel del restaurante sobre sus reservas. Antes el panel escribía
// directamente en la base de datos; ahora pasa por aquí y el servidor comprueba
// que la reserva es de ese restaurante y que los datos son válidos.

const router = Router()

const stripTags = (input: string) => input.replace(/<[^>]*>/g, '').replace(/[<>]/g, '').trim()

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

type Params = Record<string, string>

function storedState(data: FirebaseFirestore.DocumentData): StoredReservationState {
  return {
    status: String(data.status ?? ''),
    noShow: data.noShow === true,
    startMs: data.startTime instanceof Timestamp ? data.startTime.toMillis() : 0,
  }
}

/** Comprueba dueño + que la reserva es de ese local. Devuelve el documento o null (ya respondido). */
async function loadOwnedReservation(req: Request<Params>, res: Response) {
  const { companyId, reservationId } = req.params
  if (!(await ensureCompanyOwner(req, res, companyId))) return null
  if (!reservationId?.trim()) {
    res.status(400).json({ error: 'Reserva no válida.' })
    return null
  }
  const ref = adminDb.collection('reservations').doc(reservationId)
  const snap = await ref.get()
  if (!snap.exists || snap.data()?.companyId !== companyId) {
    res.status(404).json({ error: 'Reserva no encontrada.' })
    return null
  }
  return { ref, data: snap.data()!, companyId }
}

function hasAuthorizedDeposit(data: FirebaseFirestore.DocumentData): boolean {
  return data.depositStatus === 'authorized' && typeof data.depositPaymentIntentId === 'string'
}

/**
 * La fianza se cobra o se devuelve aquí mismo, según lo que ha quedado guardado
 * (antes lo pedía el navegador después, y si se cerraba la pestaña se quedaba sin hacer).
 * Devuelve un aviso si falló: la reserva ya está cambiada igualmente.
 */
async function settleDeposit(
  data: FirebaseFirestore.DocumentData,
  reservationId: string,
  companyId: string,
  status: 'confirmed' | 'cancelled',
): Promise<string | undefined> {
  if (!hasAuthorizedDeposit(data)) return undefined
  try {
    await syncReservationDepositForStatus({ reservationId, companyId, status })
    return undefined
  } catch (error) {
    if (error instanceof DepositExpiredError) return `La reserva se ha guardado. ${error.message}`
    console.error('Reservation deposit settle error:', reservationId, error)
    return 'La reserva se ha guardado, pero no se pudo gestionar la fianza. Revísala en Stripe.'
  }
}

/** Pasar lista: asistió (confirmed) o no vino (cancelled = ausencia del cliente). */
router.patch('/:companyId/reservations/:reservationId/status', async (req: Request<Params>, res: Response) => {
  try {
    const owned = await loadOwnedReservation(req, res)
    if (!owned) return
    const { status } = req.body as Record<string, unknown>
    if (status !== 'confirmed' && status !== 'cancelled') {
      res.status(400).json({ error: 'Estado no válido.' })
      return
    }
    await ensureBusinessRules()
    const rules = getBusinessRules()
    const blocked = attendanceChangeBlock(storedState(owned.data), Date.now(), {
      earlyMinutes: rules.attendanceEarlyMinutes,
      maxDays: rules.attendanceMaxDays,
    })
    if (blocked) {
      res.status(blocked.httpStatus).json({ error: blocked.error })
      return
    }
    if (owned.data.status === status) {
      res.json({ ok: true })
      return
    }
    const update: Record<string, unknown> = { status }
    if (status === 'cancelled') {
      update.cancelledBy = 'restaurant'
      update.noShow = true
      update.cancelShieldRequested = true
    } else if (owned.data.noShow === true) {
      // Corrige un «No vino» marcado por error: deja de contar como falta (lo que
      // perdió el cliente se le devuelve en el disparador de avisos).
      update.noShow = false
      update.cancelledBy = FieldValue.delete()
      update.cancelShieldRequested = FieldValue.delete()
    }
    // Si la visita cuenta para la promo lo decide el servidor: con gasto mínimo,
    // solo lo verificado con el PIN (antes el panel podía mandar «eligible»).
    update.promotionVisitStatus = promotionVisitStatusFor(owned.data, status)
    update.updatedAt = Timestamp.now()
    update.updatedBy = 'restaurant'
    await owned.ref.update(update)
    const depositWarning = await settleDeposit(owned.data, owned.ref.id, owned.companyId, status)
    // Ya cobrada al marcar «No vino»: eso no se deshace solo al corregir.
    const capturedWarning = status === 'confirmed' && owned.data.depositStatus === 'captured'
      ? 'La fianza ya se cobró al marcar «No vino». Si fue un error, devuélvesela al cliente desde Stripe.'
      : undefined
    res.json({ ok: true, ...(depositWarning || capturedWarning ? { warning: depositWarning ?? capturedWarning } : {}) })
  } catch (error) {
    console.error('Company reservation status error:', error)
    res.status(500).json({ error: 'No se pudo cambiar el estado de la reserva.' })
  }
})

// Sin ruta para cambiar a mano si la visita cuenta para la promo: lo decide el
// servidor al pasar lista y, con gasto mínimo, la verificación con el PIN.

/** Cancelar desde el restaurante (no es culpa del cliente: noShow = false). */
router.post('/:companyId/reservations/:reservationId/cancel', async (req: Request<Params>, res: Response) => {
  try {
    const owned = await loadOwnedReservation(req, res)
    if (!owned) return
    const blocked = restaurantCancelBlock(storedState(owned.data), Date.now())
    if (blocked) {
      res.status(blocked.httpStatus).json({ error: blocked.error })
      return
    }
    await owned.ref.update({
      status: 'cancelled',
      cancelledBy: 'restaurant',
      noShow: false,
      promotionVisitStatus: 'n/a',
      updatedAt: Timestamp.now(),
      updatedBy: 'restaurant',
    })
    // La cancela el local: la fianza vuelve entera al cliente.
    const warning = await settleDeposit(owned.data, owned.ref.id, owned.companyId, 'cancelled')
    res.json({ ok: true, ...(warning ? { warning } : {}) })
  } catch (error) {
    console.error('Company reservation cancel error:', error)
    res.status(500).json({ error: 'No se pudo cancelar la reserva.' })
  }
})

/** Editar una reserva (mesa, hora, cliente, personas; o cancelarla). */
router.put('/:companyId/reservations/:reservationId', async (req: Request<Params>, res: Response) => {
  try {
    const owned = await loadOwnedReservation(req, res)
    if (!owned) return
    const { companyId } = owned
    const current = storedState(owned.data)
    // Antes de leer nada más: cancelada o pasada no se edita.
    const earlyBlock = editReservationBlock(current, { status: 'completed', startMs: Infinity, slotChanged: false }, Date.now())
    if (earlyBlock) {
      res.status(earlyBlock.httpStatus).json({ error: earlyBlock.error })
      return
    }
    const body = req.body as Record<string, unknown>
    const tableId = typeof body.tableId === 'string' ? body.tableId : ''
    const time = typeof body.time === 'string' ? body.time.trim() : ''
    const clientName = typeof body.clientName === 'string' ? stripTags(body.clientName).slice(0, 120) : ''
    const clientPhone = typeof body.clientPhone === 'string' ? stripTags(body.clientPhone).slice(0, 30) : ''
    const pax = Math.trunc(Number(body.pax))
    const status = typeof body.status === 'string' ? body.status : 'completed'
    const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(body.date ?? '').trim())
    // Reserva hecha con cuenta de Adelia: el correo es el de su cuenta (cambiarlo
    // mandaría sus avisos y correos a otra persona).
    const hasAccount = typeof owned.data.customerUid === 'string' && owned.data.customerUid.length > 0
    const clientEmail = hasAccount
      ? String(owned.data.clientEmail ?? '')
      : typeof body.clientEmail === 'string' ? body.clientEmail.trim().toLowerCase().slice(0, 120) : ''

    if (!clientName) {
      res.status(400).json({ error: 'Indica el nombre del cliente.' })
      return
    }
    if (!tableId || !TIME_PATTERN.test(time) || !dateMatch) {
      res.status(400).json({ error: 'Indica mesa, día y hora.' })
      return
    }
    if (!Number.isFinite(pax) || pax < 1 || pax > 500) {
      res.status(400).json({ error: 'Indica el número de invitados.' })
      return
    }
    if (clientEmail && !isValidClientEmail(clientEmail)) {
      res.status(400).json({ error: 'El correo del cliente no es válido.' })
      return
    }
    // La fianza se pagó por esas personas: cambiar el número la dejaría mal.
    const storedPax = Number(owned.data.pax) || 0
    if (status !== 'cancelled' && pax !== storedPax && Number(owned.data.depositAmountCents) > 0) {
      res.status(400).json({
        error: `Esta reserva tiene fianza para ${storedPax} ${storedPax === 1 ? 'persona' : 'personas'}: no se puede cambiar el número.`,
      })
      return
    }

    const companySnap = await adminDb.collection('companies').doc(companyId).get()
    const companyData = companySnap.data() ?? {}
    const schedule = companyData.schedule ?? defaultSchedule()
    const durationMinutes = Number(companyData.timeSlotMinutes) > 0 ? Number(companyData.timeSlotMinutes) : 120
    const date = parseBookingDate(`${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`)
    const startTime = combineDateAndTime(date, time)
    if (Number.isNaN(startTime.getTime())) {
      res.status(400).json({ error: 'Indica mesa, día y hora.' })
      return
    }

    const previousStart = (owned.data.startTime as Timestamp | undefined)?.toDate?.()
    const slotChanged =
      tableId !== owned.data.tableId || !previousStart || previousStart.getTime() !== startTime.getTime()
    // Si no se mueve, conserva su duración (cambiar el turno del local no alarga las ya hechas).
    const previousEnd = (owned.data.endTime as Timestamp | undefined)?.toDate?.()
    const endTime = !slotChanged && previousEnd
      ? previousEnd
      : new Date(startTime.getTime() + durationMinutes * 60000)

    const editBlock = editReservationBlock(current, { status, startMs: startTime.getTime(), slotChanged }, Date.now())
    if (editBlock) {
      res.status(editBlock.httpStatus).json({ error: editBlock.error })
      return
    }

    // Con fianza retenida: Stripe guarda la retención unos 7 días desde que se
    // reservó. Más tarde no se podría cobrar si no viene, así que no se mueve tanto.
    if (slotChanged && status !== 'cancelled' && hasAuthorizedDeposit(owned.data)) {
      await ensureBusinessRules()
      const authorizedAt = (owned.data.createdAt as Timestamp | undefined)?.toDate?.() ?? new Date()
      const limit = new Date(authorizedAt.getTime() + getBusinessRules().depositMaxDaysAhead * 86_400_000)
      if (startTime.getTime() > limit.getTime()) {
        const limitLabel = limit.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', timeZone: 'Europe/Madrid' })
        res.status(409).json({
          error: `Esta reserva tiene fianza y la tarjeta solo queda retenida unos días: puedes moverla como mucho hasta el ${limitLabel}. Para otra fecha, cancélala y que el cliente reserve de nuevo.`,
        })
        return
      }
    }

    // Una sola lectura de la mesa: que sea de este local y que quepan.
    if (status !== 'cancelled' || tableId !== owned.data.tableId) {
      const tableSnap = await adminDb.collection('tables').doc(tableId).get()
      if (!tableSnap.exists || tableSnap.data()?.companyId !== companyId) {
        res.status(400).json({ error: 'Mesa no válida.' })
        return
      }
      const capacity = Number(tableSnap.data()?.capacity) || 0
      if (status !== 'cancelled' && capacity > 0 && pax > capacity) {
        res.status(400).json({ error: `En esta mesa caben ${capacity} personas. Elige una mesa más grande.` })
        return
      }
    }

    // Mesa u hora nuevas: que sea una hora del horario. Que esté libre se mira
    // después, dentro de la transacción (antes se leía el día entero dos veces).
    if (slotChanged && status !== 'cancelled') {
      try {
        assertReservationSlotValid(tableId, time, date, schedule, durationMinutes, durationMinutes, [])
      } catch (validationError) {
        res.status(409).json({
          error: validationError instanceof Error ? validationError.message : 'Horario no disponible.',
        })
        return
      }
    }

    const update = {
      tableId,
      clientName,
      clientEmail,
      clientPhone,
      pax,
      startTime: Timestamp.fromDate(startTime),
      endTime: Timestamp.fromDate(endTime),
      status,
      // Cancelada desde Editar: la cancela el local (sin castigo para el cliente).
      ...(status === 'cancelled' ? { cancelledBy: 'restaurant', noShow: false, promotionVisitStatus: 'n/a' } : {}),
      updatedAt: Timestamp.now(),
      updatedBy: 'restaurant',
    }
    if (slotChanged && status !== 'cancelled') {
      // Mesa u hora nuevas: se mira el hueco dentro de la transacción.
      try {
        await updateReservationWithOccupiedSlot({
          reservationRef: owned.ref,
          update,
          companyId,
          tableId,
          startTime,
          endTime,
        })
      } catch (slotError) {
        if (slotError instanceof SlotUnavailableError) {
          res.status(409).json({ error: slotError.message })
          return
        }
        throw slotError
      }
    } else {
      await owned.ref.update(update)
    }
    const warning = status === 'cancelled'
      ? await settleDeposit(owned.data, owned.ref.id, companyId, 'cancelled')
      : undefined
    res.json({
      ok: true,
      startTime: startTime.toISOString(),
      endTime: endTime.toISOString(),
      clientEmail,
      ...(warning ? { warning } : {}),
    })
  } catch (error) {
    console.error('Company reservation update error:', error)
    res.status(500).json({ error: 'No se pudo guardar la reserva.' })
  }
})

// No hay ruta para borrar reservas: se cancelan. Borrarlas quitaba del historial
// las faltas («No vino») y los datos de la liga.

export default router
