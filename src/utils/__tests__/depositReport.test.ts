import { describe, expect, it } from 'vitest'
import type { Reservation } from '../../types'
import { formatEuros, summarizeDeposits } from '../depositReport'

const res = (id: string, extra: Partial<Reservation>): Reservation => ({
  id,
  clientName: id,
  startTime: new Date(`2027-02-${id.padStart(2, '0')}T20:00:00Z`),
  status: 'completed',
  ...extra,
}) as Reservation

describe('informe de fianzas', () => {
  const report = summarizeDeposits([
    res('1', { depositStatus: 'captured', depositAmountCents: 1000, noShow: true, status: 'cancelled' }),
    res('2', { depositStatus: 'captured', depositAmountCents: 1500, status: 'cancelled', cancelledBy: 'client' }),
    res('3', { depositStatus: 'released', depositAmountCents: 1000, status: 'confirmed' }),
    res('4', { depositStatus: 'authorized', depositAmountCents: 2000 }),
    res('5', { depositStatus: 'failed', depositAmountCents: 1000 }),
    res('6', { depositStatus: null, depositAmountCents: null }),
  ])

  it('suma cada tipo por separado', () => {
    expect(report.captured).toEqual({ count: 2, cents: 2500 })
    expect(report.released).toEqual({ count: 1, cents: 1000 })
    expect(report.held).toEqual({ count: 1, cents: 2000 })
    expect(report.failed).toEqual({ count: 1, cents: 1000 })
  })

  it('dice por qué se cobró y deja fuera las reservas sin fianza', () => {
    expect(report.rows).toHaveLength(5)
    expect(report.rows.find((row) => row.reservation.id === '1')?.reason).toBe('No vino')
    expect(report.rows.find((row) => row.reservation.id === '2')?.reason).toBe('Canceló tarde')
    expect(report.rows.find((row) => row.reservation.id === '3')?.reason).toBe('Vino a la reserva')
    expect(report.rows[0].reservation.id).toBe('5')
  })

  it('euros sin decimales si son redondos', () => {
    expect(formatEuros(2500)).toMatch(/^25\s?€$/)
    expect(formatEuros(1250)).toMatch(/^12,50\s?€$/)
  })
})
