import type { DaySchedule } from '../types'
import { openStatusAt } from './schedule'
import { madridTimeInput, madridWeekday } from './madridDateTime'

/**
 * Filtro de Buscar por hora: «Abierto ahora», «Abre pronto» y «Abierto a las…».
 * Todo con el día y la hora de España, y contando los tramos que acaban de madrugada.
 */

const WEEKDAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const
export type WeekdayKey = (typeof WEEKDAY_KEYS)[number]
export type DiscoveryWeekSchedule = Partial<Record<WeekdayKey, DaySchedule>>

export type OpenHoursFilter =
  | { kind: 'now' }
  | { kind: 'soon' }
  /** Un día (0 = domingo) y/o una hora. Sin día: hoy (o esta noche si la hora ya pasó). Sin hora: abre ese día. */
  | { kind: 'at'; time: string; day?: number | null }

const DAY_NAMES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

/** «hoy», «mañana» o «el martes», visto desde ahora. */
export function relativeDayName(day: number, now = new Date()): string {
  const today = madridClock(now).weekday
  if (day === today) return 'hoy'
  if (day === (today + 1) % 7) return 'mañana'
  return `el ${DAY_NAMES[day]}`
}

function hasDay(filter: { day?: number | null }): filter is { day: number } {
  return typeof filter.day === 'number' && filter.day >= 0 && filter.day <= 6
}

/** «Abre pronto»: abre en la próxima hora y media. */
export const OPENS_SOON_MINUTES = 90

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

function toMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

export function isValidTime(time: string): boolean {
  return HHMM.test(time)
}

/** Día (0 = domingo) y minuto del día en España ahora mismo. */
export function madridClock(now = new Date()): { weekday: number; minutes: number } {
  return { weekday: madridWeekday(now), minutes: toMinutes(madridTimeInput(now)) }
}

/**
 * Para «a las 01:00» siendo las 22:00: es esta noche, o sea, el día siguiente.
 * Una hora que ya ha pasado hoy se entiende como la próxima vez que llegue.
 */
export function targetMoment(time: string, now = new Date()): { weekday: number; minutes: number; nextDay: boolean } {
  const clock = madridClock(now)
  const minutes = toMinutes(time)
  const nextDay = minutes < clock.minutes
  return { weekday: nextDay ? (clock.weekday + 1) % 7 : clock.weekday, minutes, nextDay }
}

function periodsOf(day: DaySchedule | undefined): Array<{ open: string; close: string }> {
  if (!day?.active) return []
  const list = Array.isArray(day.periods) && day.periods.length > 0 ? day.periods : [{ open: day.open, close: day.close }]
  return list.filter((period) => isValidTime(period.open ?? '') && isValidTime(period.close ?? ''))
}

export function hasSchedule(schedule: DiscoveryWeekSchedule | undefined | null): schedule is DiscoveryWeekSchedule {
  return Boolean(schedule) && WEEKDAY_KEYS.some((key) => periodsOf(schedule?.[key]).length > 0)
}

export function isOpenAt(schedule: DiscoveryWeekSchedule | undefined | null, weekday: number, minutes: number): boolean {
  if (!hasSchedule(schedule)) return false
  return openStatusAt(schedule, weekday, minutes).open
}

/** Minutos que faltan para que abra (desde ese momento, mirando hoy y mañana), o null. */
export function minutesUntilOpen(
  schedule: DiscoveryWeekSchedule | undefined | null,
  weekday: number,
  minutes: number,
): number | null {
  if (!hasSchedule(schedule)) return null
  if (isOpenAt(schedule, weekday, minutes)) return 0
  const today = periodsOf(schedule[WEEKDAY_KEYS[weekday]])
    .map((period) => toMinutes(period.open) - minutes)
    .filter((wait) => wait > 0)
  const tomorrow = periodsOf(schedule[WEEKDAY_KEYS[(weekday + 1) % 7]])
    .map((period) => toMinutes(period.open) + 1440 - minutes)
  const waits = [...today, ...tomorrow].sort((a, b) => a - b)
  return waits[0] ?? null
}

/** ¿Pasa el filtro? Los locales sin horario no salen (no sabemos si están abiertos). */
export function matchesOpenHoursFilter(
  schedule: DiscoveryWeekSchedule | undefined | null,
  filter: OpenHoursFilter,
  now = new Date(),
): boolean {
  if (filter.kind === 'at') {
    if (hasDay(filter)) {
      return isValidTime(filter.time)
        ? isOpenAt(schedule, filter.day, toMinutes(filter.time))
        : hasSchedule(schedule) && periodsOf(schedule[WEEKDAY_KEYS[filter.day]]).length > 0
    }
    if (!isValidTime(filter.time)) return true
    const target = targetMoment(filter.time, now)
    return isOpenAt(schedule, target.weekday, target.minutes)
  }
  const clock = madridClock(now)
  if (filter.kind === 'now') return isOpenAt(schedule, clock.weekday, clock.minutes)
  const wait = minutesUntilOpen(schedule, clock.weekday, clock.minutes)
  return wait !== null && wait > 0 && wait <= OPENS_SOON_MINUTES
}

/**
 * «Abre pronto»: los que abren en la próxima hora y media, primero el que abre antes.
 * Si no abre ninguno tan pronto (un domingo por la noche), lo próximo en abrir.
 */
export function openingSoonList<T extends { schedule?: DiscoveryWeekSchedule }>(
  items: T[],
  now = new Date(),
): { items: T[]; withinWindow: boolean } {
  const clock = madridClock(now)
  const closed = items.filter((item) => {
    const wait = minutesUntilOpen(item.schedule, clock.weekday, clock.minutes)
    return wait !== null && wait > 0
  })
  const sorted = sortByOpeningSoon(closed, now)
  const within = sorted.filter((item) => (minutesUntilOpen(item.schedule, clock.weekday, clock.minutes) ?? Infinity) <= OPENS_SOON_MINUTES)
  return within.length > 0 ? { items: within, withinWindow: true } : { items: sorted, withinWindow: false }
}

/** «Abre pronto»: primero el que abre antes. */
export function sortByOpeningSoon<T extends { schedule?: DiscoveryWeekSchedule }>(items: T[], now = new Date()): T[] {
  const clock = madridClock(now)
  const wait = (item: T) => minutesUntilOpen(item.schedule, clock.weekday, clock.minutes) ?? Number.MAX_SAFE_INTEGER
  return [...items].sort((left, right) => wait(left) - wait(right))
}

/** Hasta qué hora sigue abierto en ese momento («hasta las 02:00»), o null. */
export function openUntilAt(schedule: DiscoveryWeekSchedule | undefined | null, weekday: number, minutes: number): string | null {
  if (!hasSchedule(schedule)) return null
  const status = openStatusAt(schedule, weekday, minutes)
  return status.open ? status.until : null
}

/** A qué hora abre (hoy o mañana) desde ese momento, o null. */
export function nextOpeningAt(schedule: DiscoveryWeekSchedule | undefined | null, weekday: number, minutes: number): string | null {
  const wait = minutesUntilOpen(schedule, weekday, minutes)
  if (wait === null || wait === 0) return null
  const at = (minutes + wait) % 1440
  return `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`
}

/** Cierra en menos de esto: «Cierra pronto». */
export const CLOSES_SOON_MINUTES = 60

export type CardHoursTone = 'open' | 'soon' | 'closed'

/**
 * Pastilla pequeña de la tarjeta de Buscar, siempre (sin filtro):
 * «Abierto · 23:00», «Cierra pronto · 23:00», «Abre pronto · 20:00»,
 * «Abre 20:00», «Mañana 08:00» o «Cerrado». Corto para que quepa junto a «Patrocinado».
 */
export function cardHoursCaption(
  schedule: DiscoveryWeekSchedule | undefined | null,
  now = new Date(),
): { text: string; tone: CardHoursTone } | null {
  if (!hasSchedule(schedule)) return null
  const { weekday, minutes } = madridClock(now)
  const until = openUntilAt(schedule, weekday, minutes)
  if (until) {
    const close = until === '00:00' ? 1440 : toMinutes(until)
    const left = close > minutes ? close - minutes : close + 1440 - minutes
    return left <= CLOSES_SOON_MINUTES
      ? { text: `Cierra pronto · ${until}`, tone: 'soon' }
      : { text: `Abierto · ${until}`, tone: 'open' }
  }
  const wait = minutesUntilOpen(schedule, weekday, minutes)
  const opens = nextOpeningAt(schedule, weekday, minutes)
  if (wait === null || !opens) return { text: 'Cerrado', tone: 'closed' }
  if (wait <= OPENS_SOON_MINUTES) return { text: `Abre pronto · ${opens}`, tone: 'soon' }
  if (minutes + wait >= 1440) return { text: `Mañana ${opens}`, tone: 'closed' }
  return { text: `Abre ${opens}`, tone: 'closed' }
}

/** Texto corto para la tarjeta según el filtro: «Abierto · hasta 23:30», «Abre a las 20:00». */
export function openHoursCaption(
  schedule: DiscoveryWeekSchedule | undefined | null,
  filter: OpenHoursFilter,
  now = new Date(),
): string {
  if (!hasSchedule(schedule)) return ''
  if (filter.kind === 'at' && hasDay(filter) && !isValidTime(filter.time)) {
    const periods = periodsOf(schedule[WEEKDAY_KEYS[filter.day]])
    return periods.length > 0 ? periods.map((period) => `${period.open}–${period.close}`).join(' y ') : 'Cerrado ese día'
  }
  const moment = filter.kind === 'at' && hasDay(filter) && isValidTime(filter.time)
    ? { weekday: filter.day, minutes: toMinutes(filter.time) }
    : filter.kind === 'at' && isValidTime(filter.time) ? targetMoment(filter.time, now) : madridClock(now)
  const until = openUntilAt(schedule, moment.weekday, moment.minutes)
  if (until) return `Abierto · hasta las ${until}`
  const opens = nextOpeningAt(schedule, moment.weekday, moment.minutes)
  if (!opens) return 'Cerrado'
  const tomorrow = (minutesUntilOpen(schedule, moment.weekday, moment.minutes) ?? 0) + moment.minutes >= 1440
  return tomorrow ? `Abre mañana a las ${opens}` : `Abre a las ${opens}`
}

/** Título de la sección con el filtro puesto. */
export function openHoursTitle(filter: OpenHoursFilter, now = new Date()): string {
  if (filter.kind === 'now') return 'Abiertos ahora'
  if (filter.kind === 'soon') return 'Abren pronto'
  if (hasDay(filter)) {
    const day = relativeDayName(filter.day, now)
    return isValidTime(filter.time) ? `Abiertos ${day} a las ${filter.time}` : `Abiertos ${day}`
  }
  if (!isValidTime(filter.time)) return 'Abiertos'
  const target = targetMoment(filter.time, now)
  const minutes = toMinutes(filter.time)
  const when = target.nextDay ? (minutes < 8 * 60 ? ' (esta noche)' : ' (mañana)') : ''
  return `Abiertos a las ${filter.time}${when}`
}
