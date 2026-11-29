import { madridWeekday } from '../utils/madridDateTime.ts'

type Period = { open?: string; close?: string }
type Day = { active?: boolean; open?: string; close?: string; periods?: Period[] }

const DAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const

function toMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

function madridMinuteOfDay(date: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0)
  return read('hour') * 60 + read('minute')
}

function periodsOf(day: Day | undefined): Period[] {
  if (!day?.active) return []
  return Array.isArray(day.periods) && day.periods.length > 0 ? day.periods : [{ open: day.open, close: day.close }]
}

/**
 * ¿Empieza esta reserva dentro del horario? «00:00» de cierre es medianoche, y un tramo
 * de madrugada («20:00–03:00») cubre también hasta las 03:00 del día siguiente.
 */
export function startsWithinSchedule(start: Date, schedule: Record<string, Day> | undefined): boolean {
  const weekday = madridWeekday(start)
  const minute = madridMinuteOfDay(start)
  const today = periodsOf(schedule?.[DAY_KEYS[weekday]]).some((period) => {
    if (!period.open || !period.close) return false
    const open = toMinutes(period.open)
    const close = period.close === '00:00' || toMinutes(period.close) < open ? 1440 : toMinutes(period.close)
    return minute >= open && minute < close
  })
  if (today) return true
  // Madrugada: el tramo de ayer que cierra hoy.
  return periodsOf(schedule?.[DAY_KEYS[(weekday + 6) % 7]]).some((period) => {
    if (!period.open || !period.close || period.close === '00:00') return false
    const close = toMinutes(period.close)
    return close < toMinutes(period.open) && minute < close
  })
}

/** Cuántas de estas reservas (próximas y sin cancelar) empiezan fuera del horario nuevo. */
export function countOutsideSchedule(
  reservations: Array<{ startTime: Date; status: string }>,
  schedule: Record<string, Day> | undefined,
): number {
  return reservations.filter((row) => row.status !== 'cancelled' && !startsWithinSchedule(row.startTime, schedule)).length
}
