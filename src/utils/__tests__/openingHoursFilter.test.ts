import { describe, expect, it } from 'vitest'
import {
  matchesOpenHoursFilter,
  minutesUntilOpen,
  openHoursCaption,
  openHoursTitle,
  openingSoonList,
  sortByOpeningSoon,
  targetMoment,
  type DiscoveryWeekSchedule,
} from '../openingHoursFilter'

const day = (...periods: Array<[string, string]>) => ({
  active: true,
  open: periods[0][0],
  close: periods[periods.length - 1][1],
  periods: periods.map(([open, close]) => ({ open, close })),
})

// Comidas y cenas de lunes a sábado; el viernes y el sábado la cena acaba de madrugada; domingo cerrado.
const bar: DiscoveryWeekSchedule = {
  monday: day(['13:00', '16:00'], ['20:00', '23:30']),
  tuesday: day(['13:00', '16:00'], ['20:00', '23:30']),
  wednesday: day(['13:00', '16:00'], ['20:00', '23:30']),
  thursday: day(['13:00', '16:00'], ['20:00', '23:30']),
  friday: day(['13:00', '16:00'], ['20:00', '02:30']),
  saturday: day(['13:00', '16:00'], ['20:00', '02:30']),
}

// En invierno España va con UTC+1: las 14:00 en España son las 13:00 UTC.
const madrid = (iso: string) => new Date(`${iso}+01:00`)
// 2026-12-07 es lunes; 2026-12-11 viernes; 2026-12-12 sábado; 2026-12-13 domingo.

describe('filtro de Buscar por horario', () => {
  it('abierto ahora, con la hora de España', () => {
    expect(matchesOpenHoursFilter(bar, { kind: 'now' }, madrid('2026-12-07T14:00:00'))).toBe(true)
    expect(matchesOpenHoursFilter(bar, { kind: 'now' }, madrid('2026-12-07T17:00:00'))).toBe(false)
    expect(matchesOpenHoursFilter(bar, { kind: 'now' }, madrid('2026-12-13T14:00:00'))).toBe(false)
  })

  it('la madrugada del sábado al domingo cuenta como abierto (cena del sábado)', () => {
    expect(matchesOpenHoursFilter(bar, { kind: 'now' }, madrid('2026-12-13T01:30:00'))).toBe(true)
    expect(matchesOpenHoursFilter(bar, { kind: 'now' }, madrid('2026-12-13T03:00:00'))).toBe(false)
  })

  it('«a las 01:00» siendo de noche es esta misma noche (el día siguiente)', () => {
    const fridayNight = madrid('2026-12-11T22:00:00')
    expect(targetMoment('01:00', fridayNight)).toEqual({ weekday: 6, minutes: 60, nextDay: true })
    expect(matchesOpenHoursFilter(bar, { kind: 'at', time: '01:00' }, fridayNight)).toBe(true)
    // Un lunes la cena acaba a las 23:30: a la 01:00 está cerrado.
    expect(matchesOpenHoursFilter(bar, { kind: 'at', time: '01:00' }, madrid('2026-12-07T22:00:00'))).toBe(false)
    expect(openHoursTitle({ kind: 'at', time: '01:00' }, fridayNight)).toBe('Abiertos a las 01:00 (esta noche)')
  })

  it('«a las 18:30» por la mañana es hoy', () => {
    const morning = madrid('2026-12-07T10:00:00')
    expect(matchesOpenHoursFilter(bar, { kind: 'at', time: '18:30' }, morning)).toBe(false)
    expect(matchesOpenHoursFilter(bar, { kind: 'at', time: '21:00' }, morning)).toBe(true)
    expect(openHoursTitle({ kind: 'at', time: '21:00' }, morning)).toBe('Abiertos a las 21:00')
  })

  it('abre pronto: en la próxima hora y media, contando mañana', () => {
    expect(matchesOpenHoursFilter(bar, { kind: 'soon' }, madrid('2026-12-07T19:00:00'))).toBe(true)
    expect(matchesOpenHoursFilter(bar, { kind: 'soon' }, madrid('2026-12-07T17:00:00'))).toBe(false)
    expect(matchesOpenHoursFilter(bar, { kind: 'soon' }, madrid('2026-12-07T14:00:00'))).toBe(false)
    expect(minutesUntilOpen(bar, 1, 23 * 60 + 45)).toBe(13 * 60 + 15)
  })

  it('sin horario no sale en los filtros', () => {
    expect(matchesOpenHoursFilter(undefined, { kind: 'now' }, madrid('2026-12-07T14:00:00'))).toBe(false)
    expect(openHoursCaption(undefined, { kind: 'now' })).toBe('')
  })

  it('texto de la tarjeta y orden de «abre pronto»', () => {
    const at = madrid('2026-12-07T19:00:00')
    expect(openHoursCaption(bar, { kind: 'soon' }, at)).toBe('Abre a las 20:00')
    expect(openHoursCaption(bar, { kind: 'now' }, madrid('2026-12-07T21:00:00'))).toBe('Abierto · hasta las 23:30')
    const early = { slug: 'a', schedule: { monday: day(['19:15', '23:00']) } }
    const late = { slug: 'b', schedule: { monday: day(['20:30', '23:00']) } }
    expect(sortByOpeningSoon([late, early], at).map((item) => item.slug)).toEqual(['a', 'b'])
  })

  it('si nada abre pronto, sale lo próximo en abrir (mañana)', () => {
    const sundayNight = madrid('2026-12-13T21:40:00')
    const early = { slug: 'a', schedule: { monday: day(['08:00', '12:00']) } }
    const late = { slug: 'b', schedule: bar }
    const result = openingSoonList([late, early], sundayNight)
    expect(result.withinWindow).toBe(false)
    expect(result.items.map((item) => item.slug)).toEqual(['a', 'b'])
    expect(openHoursCaption(early.schedule, { kind: 'soon' }, sundayNight)).toBe('Abre mañana a las 08:00')
  })
})
