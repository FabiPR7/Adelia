import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Reservation } from '../../types'
import AttendanceCheckModal from '../AttendanceCheckModal'

const start = new Date(2026, 10, 28, 13, 0)

function row(id: string, clientName: string, extra: Partial<Reservation> = {}): Reservation {
  return {
    id,
    companyId: 'c1',
    tableId: 't1',
    clientName,
    clientEmail: '',
    clientPhone: '',
    pax: 2,
    notes: '',
    startTime: start,
    endTime: new Date(start.getTime() + 90 * 60_000),
    status: 'completed',
    cancelToken: '',
    createdAt: start,
    ...extra,
  }
}

function setup(reservations: Reservation[]) {
  const onMark = vi.fn(async () => undefined)
  render(
    <AttendanceCheckModal
      isOpen
      hour="13:00"
      reservations={reservations}
      tableMeta={{ t1: { name: 'Mesa 1', capacity: 4 } }}
      isSavingId={null}
      onDismiss={() => undefined}
      onMarkAttendance={onMark}
    />,
  )
  return onMark
}

describe('AttendanceCheckModal', () => {
  it('marca «Asistió» y «No vino» sin decidir la promo en el navegador', () => {
    const onMark = setup([row('r1', 'Ana')])
    fireEvent.click(screen.getByRole('button', { name: 'Ana: asistió' }))
    expect(onMark).toHaveBeenCalledWith('r1', 'confirmed')
    fireEvent.click(screen.getByRole('button', { name: 'Ana: no vino' }))
    expect(onMark).toHaveBeenCalledWith('r1', 'cancelled')
  })

  it('con todo marcado se puede corregir (antes no había forma)', () => {
    const onMark = setup([
      row('r1', 'Ana', { status: 'confirmed' }),
      row('r2', 'Luis', { status: 'cancelled', noShow: true, cancelledBy: 'restaurant' }),
    ])
    expect(screen.getByText(/todas marcadas/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Listo' })).toBeTruthy()

    // «No vino» → «Asistió»: directo.
    fireEvent.click(screen.getByRole('button', { name: 'Luis: cambiar a «Asistió»' }))
    expect(onMark).toHaveBeenCalledWith('r2', 'confirmed')

    // «Asistió» → «No vino»: pide confirmación (le quita lo ganado al cliente).
    fireEvent.click(screen.getByRole('button', { name: 'Ana: cambiar a «No vino»' }))
    expect(onMark).not.toHaveBeenCalledWith('r1', 'cancelled')
    fireEvent.click(screen.getByRole('button', { name: 'Sí, no vino' }))
    expect(onMark).toHaveBeenCalledWith('r1', 'cancelled')
  })

  it('con fianza avisa de que se cobrará si no vino', () => {
    const onMark = setup([row('r1', 'Ana', { depositStatus: 'authorized', depositAmountCents: 2000 })])
    fireEvent.click(screen.getByRole('button', { name: 'Ana: no vino' }))
    expect(screen.getByText(/se le cobrará esa fianza/)).toBeTruthy()
    expect(onMark).not.toHaveBeenCalled()
  })

  it('una cancelada por el cliente no se puede marcar', () => {
    setup([row('r1', 'Ana', { status: 'cancelled', cancelledBy: 'client' })])
    expect(screen.queryByRole('button', { name: /Ana:/ })).toBeNull()
    expect(screen.getByText('Cancelada')).toBeTruthy()
  })
})
