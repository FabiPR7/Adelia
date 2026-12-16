import { describe, expect, it } from 'vitest'
import { MAX_ACTIVE_BOOKINGS_PER_DAY, bookingLimitMessage, countActiveBookingsHere, reachedBookingLimit } from '../bookingLimit.ts'

// Tope por persona: como mucho 2 reservas activas en el mismo local el mismo día.
describe('tope de reservas por persona y día', () => {
  const here = (status = 'completed') => ({ companyId: 'carol', status })

  it('el tope es 2', () => {
    expect(MAX_ACTIVE_BOOKINGS_PER_DAY).toBe(2)
  })

  it.each([
    ['ninguna', [], false],
    ['una', [here()], false],
    ['dos', [here(), here('confirmed')], true],
    ['tres', [here(), here(), here()], true],
  ])('%s reserva(s) activa(s) en el local', (_name, rows, blocked) => {
    expect(reachedBookingLimit(rows, 'carol')).toBe(blocked)
  })

  it('las canceladas no cuentan', () => {
    expect(reachedBookingLimit([here(), here('cancelled'), here('cancelled')], 'carol')).toBe(false)
  })

  it('las de otros locales no cuentan', () => {
    const rows = [here(), { companyId: 'otro', status: 'completed' }, { companyId: 'otro', status: 'completed' }]
    expect(countActiveBookingsHere(rows, 'carol')).toBe(1)
    expect(reachedBookingLimit(rows, 'carol')).toBe(false)
  })

  it('las que ya se fueron (asistió o no vino) siguen contando ese día', () => {
    expect(reachedBookingLimit([here('attended'), here('no_show')], 'carol')).toBe(true)
  })

  it('el mensaje explica qué hacer', () => {
    expect(bookingLimitMessage()).toContain('2 reservas')
    expect(bookingLimitMessage()).toContain('mesa más grande')
  })
})
