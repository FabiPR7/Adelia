import { describe, expect, it } from 'vitest'
import {
  buildCompanyReservationAlertHtml,
  buildCompanyReservationAlertSubject,
  buildCompanyReservationAlertText,
} from '../companyReservationAlert.ts'

const data = {
  kind: 'new' as const,
  to: 'bar@pepe.es',
  restaurantName: 'Bar Pepe',
  clientName: 'Ana\r\nBcc: x',
  clientPhone: '600 000 000',
  date: new Date('2026-12-17T20:00:00Z'),
  pax: 4,
  notes: '<script>alert(1)</script>',
}

describe('correo de reserva al restaurante', () => {
  it('el asunto lo dice todo en hora de España y en una línea', () => {
    const subject = buildCompanyReservationAlertSubject(data)
    expect(subject).toContain('Nueva reserva: Ana')
    expect(subject).toContain('21:00')
    expect(subject).toContain('4 personas')
    expect(subject).not.toMatch(/[\r\n]/)
  })

  it('lo que escribe el cliente no se cuela como código', () => {
    expect(buildCompanyReservationAlertHtml(data, { logoMode: 'remote' })).not.toContain('<script>')
  })

  it('una cancelación dice que la mesa queda libre', () => {
    expect(buildCompanyReservationAlertText({ ...data, kind: 'cancelled' })).toContain('vuelve a estar libre')
  })
})
