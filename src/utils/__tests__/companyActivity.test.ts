import { describe, expect, it } from 'vitest'
import { activityDayLabel, parseActivity } from '../companyActivity'

const at = new Date('2026-12-07T12:00:00')

describe('parseActivity', () => {
  it('reserva nueva', () => {
    const entry = parseActivity('1', 'reservation_new', at, 'Fabi Padilla ha reservado para el 7 de diciembre a las 15:00 · 1 persona.')
    expect(entry).toMatchObject({ name: 'Fabi Padilla', forDate: '7 dic', forTime: '15:00', people: 1 })
  })

  it('cancelación (también con coma en la hora)', () => {
    const entry = parseActivity('2', 'reservation_cancelled_by_client', at,
      'Stan Georgiana Valentina ha cancelado su reserva del 10 de diciembre, 20:00 · 4 personas. La mesa vuelve a estar libre.')
    expect(entry).toMatchObject({ name: 'Stan Georgiana Valentina', forDate: '10 dic', forTime: '20:00', people: 4 })
  })

  it('reseña y frase desconocida', () => {
    expect(parseActivity('3', 'review_received', at, 'Ana te ha dejado 4 estrellas.')).toMatchObject({ name: 'Ana', rating: 4 })
    expect(parseActivity('4', 'reservation_new', at, 'Algo distinto')).toMatchObject({ name: null, text: 'Algo distinto' })
  })

  it('día', () => {
    const now = new Date('2026-12-08T09:00:00')
    expect(activityDayLabel(new Date('2026-12-08T01:00:00'), now)).toBe('Hoy')
    expect(activityDayLabel(at, now)).toBe('Ayer')
  })
})
