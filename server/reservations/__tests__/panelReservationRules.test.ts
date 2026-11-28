import { describe, expect, it } from 'vitest'
import { attendanceChangeBlock, editReservationBlock, promotionVisitStatusFor } from '../panelReservationRules.ts'

const NOW = Date.UTC(2026, 10, 28, 20, 0)
const MIN = 60_000

describe('attendanceChangeBlock', () => {
  it('deja pasar lista desde 15 min antes de la hora', () => {
    expect(attendanceChangeBlock({ status: 'completed', noShow: false, startMs: NOW + 10 * MIN }, NOW)).toBeNull()
    expect(attendanceChangeBlock({ status: 'completed', noShow: false, startMs: NOW - 60 * MIN }, NOW)).toBeNull()
  })

  it('no deja marcar una reserva que aún no ha llegado', () => {
    expect(attendanceChangeBlock({ status: 'completed', noShow: false, startMs: NOW + 60 * MIN }, NOW)?.httpStatus).toBe(400)
  })

  it('no deja marcar una reserva cancelada, salvo corregir un «No vino»', () => {
    expect(attendanceChangeBlock({ status: 'cancelled', noShow: false, startMs: NOW - 60 * MIN }, NOW)?.httpStatus).toBe(409)
    expect(attendanceChangeBlock({ status: 'cancelled', noShow: true, startMs: NOW - 60 * MIN }, NOW)).toBeNull()
  })
})

describe('editReservationBlock', () => {
  const future = { status: 'completed', noShow: false, startMs: NOW + 120 * MIN }

  it('deja editar una reserva futura', () => {
    expect(editReservationBlock(future, { status: 'completed', startMs: NOW + 180 * MIN, slotChanged: true }, NOW)).toBeNull()
    expect(editReservationBlock(future, { status: 'cancelled', startMs: NOW + 120 * MIN, slotChanged: false }, NOW)).toBeNull()
  })

  it('no deja editar una cancelada ni una pasada', () => {
    expect(editReservationBlock({ ...future, status: 'cancelled' }, { status: 'completed', startMs: NOW + 120 * MIN, slotChanged: false }, NOW)?.httpStatus).toBe(409)
    expect(editReservationBlock({ ...future, startMs: NOW - MIN }, { status: 'completed', startMs: NOW + 120 * MIN, slotChanged: true }, NOW)?.httpStatus).toBe(400)
  })

  it('no deja moverla al pasado ni marcar «Asistió» antes de la hora', () => {
    expect(editReservationBlock(future, { status: 'completed', startMs: NOW - 30 * MIN, slotChanged: true }, NOW)?.error).toMatch(/ya ha pasado/)
    expect(editReservationBlock(future, { status: 'confirmed', startMs: NOW + 120 * MIN, slotChanged: false }, NOW)?.error).toMatch(/Asistió/)
  })
})

describe('promotionVisitStatusFor', () => {
  it('con gasto mínimo solo vale lo verificado con el PIN', () => {
    expect(promotionVisitStatusFor({ minimumSpendCents: 2000, promotionId: 'p1' }, 'confirmed')).toBe('pending')
    expect(promotionVisitStatusFor({ minimumSpendCents: 2000, promotionId: 'p1', promotionVisitStatus: 'eligible' }, 'confirmed')).toBe('eligible')
  })

  it('promo sin mínimo cuenta al asistir; sin promo o si no vino, no aplica', () => {
    expect(promotionVisitStatusFor({ promotionId: 'p1' }, 'confirmed')).toBe('eligible')
    expect(promotionVisitStatusFor({}, 'confirmed')).toBe('n/a')
    expect(promotionVisitStatusFor({ promotionId: 'p1', promotionVisitStatus: 'eligible' }, 'cancelled')).toBe('n/a')
  })
})
