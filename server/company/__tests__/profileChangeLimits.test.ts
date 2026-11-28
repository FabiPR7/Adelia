import { describe, expect, it } from 'vitest'
import {
  allLockedStatus,
  applyLockedChanges,
  changedLockedFields,
} from '../profileChangeLimits.ts'

const RULES = { max: 2, windowDays: 365 }
const NOW = Date.parse('2026-11-28T12:00:00Z')

describe('cambios limitados del local', () => {
  it('rellenar por primera vez no cuenta; cambiar sí', () => {
    expect(changedLockedFields({ name: '', venueTypes: [], municipality: '' }, { name: 'Carol', venueTypes: ['bar'], municipality: 'Logroño' })).toEqual([])
    expect(changedLockedFields(
      { name: 'Carol', venueTypes: ['restaurant'], municipality: 'Logroño' },
      { name: 'Carol', venueTypes: ['bar'], municipality: 'logroño ' },
    )).toEqual(['venueTypes'])
  })

  it('el mismo tipo en otro orden no es un cambio', () => {
    expect(changedLockedFields({ venueTypes: ['bar', 'restaurant'] }, { venueTypes: ['restaurant', 'bar'] })).toEqual([])
  })

  it('a la tercera vez en un año se bloquea y dice hasta cuándo', () => {
    const first = applyLockedChanges({}, ['municipality'], RULES, NOW - 200 * 86_400_000)
    if ('error' in first) throw new Error(first.error)
    const second = applyLockedChanges(first.log, ['municipality'], RULES, NOW - 10 * 86_400_000)
    if ('error' in second) throw new Error(second.error)
    const third = applyLockedChanges(second.log, ['municipality'], RULES, NOW)
    expect('error' in third && third.error).toMatch(/municipio 2 veces/)
    const status = allLockedStatus(second.log, RULES, NOW).municipality
    expect(status.remaining).toBe(0)
    expect(status.nextAt?.slice(0, 10)).toBe(new Date(NOW - 200 * 86_400_000 + 365 * 86_400_000).toISOString().slice(0, 10))
  })

  it('los cambios de hace más de un año ya no cuentan', () => {
    const old = { name: [new Date(NOW - 400 * 86_400_000).toISOString(), new Date(NOW - 380 * 86_400_000).toISOString()] }
    expect(allLockedStatus(old, RULES, NOW).name.remaining).toBe(2)
  })
})
