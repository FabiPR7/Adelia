import { describe, expect, it } from 'vitest'
import {
  attendanceChangeBlock,
  editReservationBlock,
  promotionVisitStatusFor,
  restaurantCancelBlock,
} from '../panelReservationRules.ts'

const NOW = Date.UTC(2026, 10, 28, 20, 0)
const MIN = 60_000
const DAY = 24 * 60 * MIN
const WINDOW = { earlyMinutes: 15, maxDays: 7 }

describe('attendanceChangeBlock', () => {
  it('deja pasar lista desde 15 min antes de la hora', () => {
    expect(attendanceChangeBlock({ status: 'completed', noShow: false, startMs: NOW + 10 * MIN }, NOW, WINDOW)).toBeNull()
    expect(attendanceChangeBlock({ status: 'completed', noShow: false, startMs: NOW - 60 * MIN }, NOW, WINDOW)).toBeNull()
  })

  it('no deja marcar una reserva que aún no ha llegado', () => {
    expect(attendanceChangeBlock({ status: 'completed', noShow: false, startMs: NOW + 60 * MIN }, NOW, WINDOW)?.httpStatus).toBe(400)
  })

  it('el margen de antes de la hora sale de las reglas', () => {
    const early = { earlyMinutes: 90, maxDays: 7 }
    expect(attendanceChangeBlock({ status: 'completed', noShow: false, startMs: NOW + 60 * MIN }, NOW, early)).toBeNull()
  })

  it('pasados los días del plazo ya no se marca ni se cambia', () => {
    expect(attendanceChangeBlock({ status: 'completed', noShow: false, startMs: NOW - 6 * DAY }, NOW, WINDOW)).toBeNull()
    const late = attendanceChangeBlock({ status: 'confirmed', noShow: false, startMs: NOW - 8 * DAY }, NOW, WINDOW)
    expect(late?.httpStatus).toBe(400)
    expect(late?.error).toMatch(/7 días/)
  })

  it('no deja marcar una reserva cancelada, salvo corregir un «No vino»', () => {
    expect(attendanceChangeBlock({ status: 'cancelled', noShow: false, startMs: NOW - 60 * MIN }, NOW, WINDOW)?.httpStatus).toBe(409)
    expect(attendanceChangeBlock({ status: 'cancelled', noShow: true, startMs: NOW - 60 * MIN }, NOW, WINDOW)).toBeNull()
  })
})

describe('restaurantCancelBlock', () => {
  it('deja cancelar una reserva futura', () => {
    expect(restaurantCancelBlock({ status: 'completed', noShow: false, startMs: NOW + 60 * MIN }, NOW)).toBeNull()
  })

  it('no deja cancelar una ya cancelada ni una que ya pasó (eso es «No vino»)', () => {
    expect(restaurantCancelBlock({ status: 'cancelled', noShow: false, startMs: NOW + 60 * MIN }, NOW)?.httpStatus).toBe(409)
    expect(restaurantCancelBlock({ status: 'confirmed', noShow: false, startMs: NOW - 60 * MIN }, NOW)?.httpStatus).toBe(400)
    expect(restaurantCancelBlock({ status: 'completed', noShow: false, startMs: NOW - MIN }, NOW)?.error).toMatch(/asistencia/)
  })
})

describe('editReservationBlock', () => {
  const future = { status: 'completed', noShow: false, startMs: NOW + 120 * MIN }

  it('deja editar una reserva futura o cancelarla', () => {
    expect(editReservationBlock(future, { status: 'completed', startMs: NOW + 180 * MIN, slotChanged: true }, NOW)).toBeNull()
    expect(editReservationBlock(future, { status: 'cancelled', startMs: NOW + 120 * MIN, slotChanged: false }, NOW)).toBeNull()
  })

  it('no deja editar una cancelada ni una pasada', () => {
    expect(editReservationBlock({ ...future, status: 'cancelled' }, { status: 'completed', startMs: NOW + 120 * MIN, slotChanged: false }, NOW)?.httpStatus).toBe(409)
    expect(editReservationBlock({ ...future, startMs: NOW - MIN }, { status: 'completed', startMs: NOW + 120 * MIN, slotChanged: true }, NOW)?.httpStatus).toBe(400)
  })

  it('no deja moverla al pasado ni marcar «Asistió» al editar', () => {
    expect(editReservationBlock(future, { status: 'completed', startMs: NOW - 30 * MIN, slotChanged: true }, NOW)?.error).toMatch(/ya ha pasado/)
    expect(editReservationBlock(future, { status: 'confirmed', startMs: NOW + 120 * MIN, slotChanged: false }, NOW)?.error).toMatch(/control de asistencia/)
    expect(editReservationBlock(future, { status: 'lo-que-sea', startMs: NOW + 120 * MIN, slotChanged: false }, NOW)?.httpStatus).toBe(400)
  })

  it('una hora que no se puede leer cuenta como pasada', () => {
    expect(editReservationBlock(future, { status: 'completed', startMs: Number.NaN, slotChanged: true }, NOW)?.httpStatus).toBe(400)
  })
})

describe('promotionVisitStatusFor', () => {
  it('con gasto mínimo solo vale lo verificado con el PIN', () => {
    expect(promotionVisitStatusFor({ minimumSpendCents: 2000, promotionId: 'p1' }, 'confirmed')).toBe('pending')
    expect(promotionVisitStatusFor({ minimumSpendCents: 2000, promotionId: 'p1', minSpendVerification: { meetsMinimumSpend: false } }, 'confirmed')).toBe('pending')
    expect(promotionVisitStatusFor({ minimumSpendCents: 2000, promotionId: 'p1', minSpendVerification: { meetsMinimumSpend: true } }, 'confirmed')).toBe('eligible')
  })

  it('corregir un «No vino» no borra lo ya verificado con el PIN', () => {
    // Al marcar «No vino» el estado de la promo pasa a «n/a», pero la verificación queda guardada.
    const reservation = { minimumSpendCents: 2000, promotionId: 'p1', promotionVisitStatus: 'n/a', minSpendVerification: { meetsMinimumSpend: true } }
    expect(promotionVisitStatusFor(reservation, 'confirmed')).toBe('eligible')
  })

  it('promo sin mínimo cuenta al asistir; sin promo o si no vino, no aplica', () => {
    expect(promotionVisitStatusFor({ promotionId: 'p1' }, 'confirmed')).toBe('eligible')
    expect(promotionVisitStatusFor({}, 'confirmed')).toBe('n/a')
    expect(promotionVisitStatusFor({ promotionId: 'p1', minSpendVerification: { meetsMinimumSpend: true } }, 'cancelled')).toBe('n/a')
  })
})
