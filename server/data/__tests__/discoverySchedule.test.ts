import { describe, expect, it } from 'vitest'
import { compactDiscoverySchedule } from '../restaurantIndex.ts'

describe('horario para Buscar', () => {
  it('guarda solo los días abiertos con tramos válidos', () => {
    const schedule = compactDiscoverySchedule({
      monday: { active: true, open: '13:00', close: '23:30', periods: [{ open: '13:00', close: '16:00' }, { open: '20:00', close: '23:30' }] },
      tuesday: { active: false, open: '13:00', close: '23:30', periods: [] },
      friday: { active: true, open: '20:00', close: '02:30' },
      sunday: { active: true, periods: [{ open: '25:00', close: 'x' }] },
    })
    expect(schedule).toEqual({
      monday: { active: true, open: '13:00', close: '23:30', periods: [{ open: '13:00', close: '16:00' }, { open: '20:00', close: '23:30' }] },
      friday: { active: true, open: '20:00', close: '02:30', periods: [{ open: '20:00', close: '02:30' }] },
    })
  })

  it('sin horario, o todo cerrado, no guarda nada', () => {
    expect(compactDiscoverySchedule(undefined)).toBeNull()
    expect(compactDiscoverySchedule({ monday: { active: false, open: '13:00', close: '16:00' } })).toBeNull()
  })
})
