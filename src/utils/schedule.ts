import type { CompanySchedule, DaySchedule } from '../types'
import { SCHEDULE_DAY_KEYS, SCHEDULE_DAY_LABELS } from '../types/company'

export const MAX_SCHEDULE_PERIODS = 3

export interface SchedulePeriod {
  open: string
  close: string
}

export function defaultDaySchedule(
  active: boolean,
  open = '13:00',
  close = '23:00',
): DaySchedule {
  return syncDayScheduleFields({
    active,
    periods: active ? [{ open, close }] : [{ open: '', close: '' }],
  })
}

export function syncDayScheduleFields(day: {
  active: boolean
  periods: SchedulePeriod[]
}): DaySchedule {
  const periods = day.periods.slice(0, MAX_SCHEDULE_PERIODS).map((period) => ({
    open: period.open ?? '',
    close: period.close ?? '',
  }))

  if (periods.length === 0) {
    periods.push({ open: '', close: '' })
  }

  return {
    active: day.active,
    periods,
    open: periods[0]?.open ?? '',
    close: periods[periods.length - 1]?.close ?? '',
  }
}

export function normalizeDaySchedule(raw: Partial<DaySchedule> | Record<string, unknown>): DaySchedule {
  const active = Boolean(raw.active)

  if (Array.isArray(raw.periods) && raw.periods.length > 0) {
    const periods = raw.periods.slice(0, MAX_SCHEDULE_PERIODS).map((period) => {
      const entry = period as Partial<SchedulePeriod>
      return {
        open: typeof entry.open === 'string' ? entry.open : '',
        close: typeof entry.close === 'string' ? entry.close : '',
      }
    })

    return syncDayScheduleFields({ active, periods })
  }

  const open = typeof raw.open === 'string' ? raw.open : ''
  const close = typeof raw.close === 'string' ? raw.close : ''

  return syncDayScheduleFields({
    active,
    periods: [{ open, close }],
  })
}

export function normalizeCompanySchedule(schedule: Partial<CompanySchedule> | Record<string, unknown>): CompanySchedule {
  const normalized = {} as CompanySchedule

  for (const dayKey of SCHEDULE_DAY_KEYS) {
    const rawDay = schedule[dayKey]
    normalized[dayKey] = normalizeDaySchedule(
      rawDay && typeof rawDay === 'object' ? (rawDay as Partial<DaySchedule>) : {},
    )
  }

  return normalized
}

export function getDaySchedulePeriods(day: DaySchedule): SchedulePeriod[] {
  if (Array.isArray(day.periods) && day.periods.length > 0) {
    return day.periods
  }

  return [{ open: day.open, close: day.close }]
}

export function getDaySchedulePeriodCount(day: DaySchedule): number {
  return getDaySchedulePeriods(day).length
}

export function resizeDaySchedulePeriods(day: DaySchedule, count: number): DaySchedule {
  const targetCount = Math.min(MAX_SCHEDULE_PERIODS, Math.max(1, count))
  const current = getDaySchedulePeriods(day)
  const next = current.slice(0, targetCount)

  while (next.length < targetCount) {
    if (next.length === 0) {
      next.push({ open: '13:00', close: '16:00' })
      continue
    }

    const previous = next[next.length - 1]
    const previousClose = previous.close || '16:00'
    const nextOpen = previousClose > '20:00' ? previousClose : '20:00'
    const nextClose = nextOpen >= '23:00' ? '23:59' : '23:00'
    next.push({ open: nextOpen, close: nextClose })
  }

  return syncDayScheduleFields({ active: day.active, periods: next })
}

function timeToMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

/** Hasta qué hora de la mañana siguiente se puede cerrar un tramo «de madrugada». */
export const LATEST_OVERNIGHT_CLOSE = '08:00'

/** El tramo cierra al día siguiente («20:00–03:00»). «00:00» es medianoche, no madrugada. */
export function isOvernightPeriod(period: SchedulePeriod): boolean {
  return Boolean(period.open && period.close) && period.close !== '00:00'
    && timeToMinutes(period.close) < timeToMinutes(period.open)
}

/**
 * Minuto en que cierra un tramo, contado desde las 00:00 del día en que abre:
 * «00:00» es medianoche (1440) y un cierre de madrugada («03:00» tras abrir a las 20:00)
 * es del día siguiente (1440 + 180). Antes no se podía guardar ninguno de los dos.
 */
export function scheduleCloseMinutes(close: string, open?: string): number {
  if (close === '00:00') return 1440
  const minutes = timeToMinutes(close)
  return open && minutes < timeToMinutes(open) ? minutes + 1440 : minutes
}

/** Última hora (minuto del día) a la que puede acabar una reserva: como mucho, medianoche. */
export function reservationCloseMinutes(period: SchedulePeriod): number {
  return Math.min(1440, scheduleCloseMinutes(period.close, period.open))
}

function schedulePeriodsOverlap(first: SchedulePeriod, second: SchedulePeriod): boolean {
  if (!first.open || !first.close || !second.open || !second.close) {
    return false
  }

  const firstStart = timeToMinutes(first.open)
  const firstEnd = scheduleCloseMinutes(first.close, first.open)
  const secondStart = timeToMinutes(second.open)
  const secondEnd = scheduleCloseMinutes(second.close, second.open)

  return firstStart < secondEnd && secondStart < firstEnd
}

export function updateDaySchedulePeriod(
  day: DaySchedule,
  periodIndex: number,
  field: keyof SchedulePeriod,
  value: string,
): DaySchedule {
  const periods = getDaySchedulePeriods(day).map((period, index) =>
    index === periodIndex ? { ...period, [field]: value } : period,
  )

  return syncDayScheduleFields({ active: day.active, periods })
}

export function validateDaySchedule(day: DaySchedule, dayLabel: string): string | null {
  if (!day.active) {
    return null
  }

  const periods = getDaySchedulePeriods(day)

  for (let index = 0; index < periods.length; index += 1) {
    const period = periods[index]
    const label = periods.length > 1 ? `${dayLabel}, tramo ${index + 1}` : dayLabel

    if (!period.open || !period.close) {
      return `Completa el horario de ${label}.`
    }

    if (period.open === period.close) {
      return `El horario de ${label} debe cerrar a otra hora distinta de la de abrir.`
    }

    if (isOvernightPeriod(period) && period.close > LATEST_OVERNIGHT_CLOSE) {
      return `El horario de ${label} cierra demasiado tarde: de madrugada, como mucho a las ${LATEST_OVERNIGHT_CLOSE}.`
    }
  }

  for (let firstIndex = 0; firstIndex < periods.length; firstIndex += 1) {
    for (let secondIndex = firstIndex + 1; secondIndex < periods.length; secondIndex += 1) {
      if (schedulePeriodsOverlap(periods[firstIndex], periods[secondIndex])) {
        if (periods.length === 2) {
          return `En ${dayLabel}, los dos tramos no pueden cruzarse (por ejemplo, 12:00–16:00 y 20:00–02:00).`
        }

        return `En ${dayLabel}, los tramos ${firstIndex + 1} y ${secondIndex + 1} se cruzan.`
      }
    }
  }

  return null
}

export function validateCompanyScheduleDetailed(schedule: CompanySchedule): string | null {
  for (const dayKey of SCHEDULE_DAY_KEYS) {
    const error = validateDaySchedule(schedule[dayKey], SCHEDULE_DAY_LABELS[dayKey])

    if (error) {
      return error
    }
  }

  // Un tramo de madrugada no puede pisar el primer tramo del día siguiente.
  for (let index = 0; index < SCHEDULE_DAY_KEYS.length; index += 1) {
    const dayKey = SCHEDULE_DAY_KEYS[index]
    const nextKey = SCHEDULE_DAY_KEYS[(index + 1) % SCHEDULE_DAY_KEYS.length]
    const day = schedule[dayKey]
    const nextDay = schedule[nextKey]
    if (!day?.active || !nextDay?.active) continue
    const overnight = getDaySchedulePeriods(day).find(isOvernightPeriod)
    if (!overnight) continue
    const clash = getDaySchedulePeriods(nextDay).some((period) => period.open && period.open < overnight.close)
    if (clash) {
      return `El ${SCHEDULE_DAY_LABELS[dayKey].toLowerCase()} cierras a las ${overnight.close} de madrugada, pero el ${SCHEDULE_DAY_LABELS[nextKey].toLowerCase()} abres antes.`
    }
  }

  return null
}

/** Del domingo (0) al sábado (6), como Date.getDay(). */
const WEEKDAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const
type DayKey = (typeof WEEKDAY_KEYS)[number]

function validPeriods(day: DaySchedule | undefined): SchedulePeriod[] {
  if (!day?.active) return []
  return getDaySchedulePeriods(day).filter((period) => /^\d{2}:\d{2}$/.test(period.open ?? '') && /^\d{2}:\d{2}$/.test(period.close ?? ''))
}

/**
 * ¿Abierto ahora? Con el día y la hora de España (no los del móvil) y contando los tramos
 * de la noche anterior que acaban de madrugada. `weekday` 0 = domingo; `minutes` desde las 00:00.
 */
export function openStatusAt(
  schedule: Partial<Record<DayKey, DaySchedule>>,
  weekday: number,
  minutes: number,
): { open: true; until: string } | { open: false; opensAt: string | null; closedToday: boolean } {
  const today = schedule[WEEKDAY_KEYS[weekday]]
  const yesterday = schedule[WEEKDAY_KEYS[(weekday + 6) % 7]]
  for (const period of validPeriods(yesterday)) {
    if (isOvernightPeriod(period) && minutes < timeToMinutes(period.close)) return { open: true, until: period.close }
  }
  const periods = validPeriods(today)
  for (const period of periods) {
    const start = timeToMinutes(period.open)
    const end = scheduleCloseMinutes(period.close, period.open)
    if (minutes >= start && minutes < end) return { open: true, until: period.close }
  }
  const next = periods
    .map((period) => period.open)
    .filter((open) => timeToMinutes(open) > minutes)
    .sort()[0] ?? null
  return { open: false, opensAt: next, closedToday: periods.length === 0 }
}

/** El horario de cada día, de lunes a domingo, para enseñarlo entero. */
export function weekScheduleLines(
  schedule: Partial<Record<DayKey, DaySchedule>>,
): Array<{ key: string; label: string; text: string }> {
  return SCHEDULE_DAY_KEYS.map((key) => {
    const periods = validPeriods(schedule[key])
    return {
      key,
      label: SCHEDULE_DAY_LABELS[key],
      text: periods.length === 0
        ? 'Cerrado'
        : periods.map((period) => `${period.open}–${period.close}${isOvernightPeriod(period) ? ' (madrugada)' : ''}`).join(' y '),
    }
  })
}
