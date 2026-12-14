import { describe, expect, it } from 'vitest'
import { madridDateTime } from '../madridDateTime.ts'

describe('madridDateTime en cambios de hora', () => {
  it('invierno y verano normales', () => {
    expect(madridDateTime('2027-01-15', '21:00').toISOString()).toBe('2027-01-15T20:00:00.000Z')
    expect(madridDateTime('2027-07-15', '21:00').toISOString()).toBe('2027-07-15T19:00:00.000Z')
  })

  it('domingo de marzo (se adelanta la hora a las 2:00)', () => {
    expect(madridDateTime('2027-03-28', '01:30').toISOString()).toBe('2027-03-28T00:30:00.000Z')
    expect(madridDateTime('2027-03-28', '03:30').toISOString()).toBe('2027-03-28T01:30:00.000Z')
    expect(madridDateTime('2027-03-28', '21:00').toISOString()).toBe('2027-03-28T19:00:00.000Z')
  })

  it('domingo de octubre (se atrasa la hora a las 3:00)', () => {
    expect(madridDateTime('2027-10-31', '01:30').toISOString()).toBe('2027-10-30T23:30:00.000Z')
    expect(madridDateTime('2027-10-31', '04:00').toISOString()).toBe('2027-10-31T03:00:00.000Z')
    expect(madridDateTime('2027-10-31', '21:00').toISOString()).toBe('2027-10-31T20:00:00.000Z')
  })
})
