import { describe, expect, it } from 'vitest'
import { openStatusAt, weekScheduleLines } from '../schedule'

const day = (periods: Array<[string, string]>, active = true) => ({
  active,
  open: periods[0]?.[0] ?? '13:00',
  close: periods[0]?.[1] ?? '16:00',
  periods: periods.map(([open, close]) => ({ open, close })),
})

const schedule = {
  monday: day([['13:00', '16:00'], ['20:00', '23:30']]),
  tuesday: day([], false),
  wednesday: day([['13:00', '16:00']]),
  thursday: day([['13:00', '16:00']]),
  friday: day([['20:00', '03:00']]),
  saturday: day([['13:00', '16:00']]),
  sunday: day([], false),
}

describe('abierto ahora (hora de España)', () => {
  it('dentro de un tramo: abierto hasta su cierre', () => {
    expect(openStatusAt(schedule, 1, 14 * 60)).toEqual({ open: true, until: '16:00' })
  })
  it('entre tramos: cerrado y a qué hora abre', () => {
    expect(openStatusAt(schedule, 1, 17 * 60)).toEqual({ open: false, opensAt: '20:00', closedToday: false })
  })
  it('el viernes que cierra a las 3, el sábado a la 1 sigue abierto', () => {
    expect(openStatusAt(schedule, 6, 60)).toEqual({ open: true, until: '03:00' })
  })
  it('día de cierre', () => {
    expect(openStatusAt(schedule, 2, 14 * 60)).toEqual({ open: false, opensAt: null, closedToday: true })
  })
  it('horario de la semana de lunes a domingo', () => {
    const lines = weekScheduleLines(schedule)
    expect(lines[0]).toMatchObject({ label: 'Lunes', text: '13:00–16:00 y 20:00–23:30' })
    expect(lines[1].text).toBe('Cerrado')
    expect(lines[4].text).toBe('20:00–03:00 (madrugada)')
  })
})
