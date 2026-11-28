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

/** ¿Empieza esta reserva dentro del horario (día abierto y algún tramo)? «00:00» de cierre es medianoche. */
export function startsWithinSchedule(start: Date, schedule: Record<string, Day> | undefined): boolean {
  const day = schedule?.[DAY_KEYS[madridWeekday(start)]]
  if (!day?.active) return false
  const periods = Array.isArray(day.periods) && day.periods.length > 0
    ? day.periods
    : [{ open: day.open, close: day.close }]
  const minute = madridMinuteOfDay(start)
  return periods.some((period) => {
    if (!period.open || !period.close) return false
    const close = period.close === '00:00' ? 1440 : toMinutes(period.close)
    return minute >= toMinutes(period.open) && minute < close
  })
}

/** Cuántas de estas reservas (próximas y sin cancelar) empiezan fuera del horario nuevo. */
export function countOutsideSchedule(
  reservations: Array<{ startTime: Date; status: string }>,
  schedule: Record<string, Day> | undefined,
): number {
  return reservations.filter((row) => row.status !== 'cancelled' && !startsWithinSchedule(row.startTime, schedule)).length
}
