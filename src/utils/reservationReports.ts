import type { Reservation } from '../types'

export type ReportGranularity = 'monthly' | 'quarterly' | 'annual'

export interface ReportPeriodConfig {
  granularity: ReportGranularity
  year: number
  month: number
  quarter: number
}

export interface DateRange {
  start: Date
  end: Date
}

/**
 * Cómo está cada reserva para el local. El servidor guarda las activas como
 * `completed`: si su hora ya pasó y nadie marcó la asistencia es «Por marcar»; si no,
 * «Próxima». Antes el informe las juntaba todas como «Reservadas» (también las de
 * hace semanas sin marcar).
 */
export type ReportStatusKind = 'attended' | 'pending' | 'upcoming' | 'cancelled' | 'noShow'

export function reportStatusKind(reservation: Reservation, nowMs: number): ReportStatusKind {
  if (reservation.status === 'cancelled') return reservation.noShow ? 'noShow' : 'cancelled'
  if (reservation.status === 'confirmed') return 'attended'
  return reservation.startTime.getTime() <= nowMs ? 'pending' : 'upcoming'
}

export interface TrendChartData {
  labels: string[]
  total: number[]
  attended: number[]
  pending: number[]
  upcoming: number[]
  /** Canceladas y «no vino». */
  cancelled: number[]
}

export type StatusDistributionData = Record<ReportStatusKind, number>

export interface WeekdayChartData {
  labels: string[]
  values: number[]
  max: number
}

export interface HourSlotChartData {
  labels: string[]
  values: number[]
  max: number
}

// Antes solo había franjas de 12 a 24 h y las reservas de la mañana (un bar que
// sirve desayunos) o de después de medianoche desaparecían del gráfico.
const HOUR_SLOTS = [
  { label: 'Antes de 12h', test: (hour: number) => hour >= 6 && hour < 12, optional: true },
  { label: '12-14h', test: (hour: number) => hour >= 12 && hour < 14, optional: false },
  { label: '14-16h', test: (hour: number) => hour >= 14 && hour < 16, optional: false },
  { label: '16-18h', test: (hour: number) => hour >= 16 && hour < 18, optional: false },
  { label: '18-20h', test: (hour: number) => hour >= 18 && hour < 20, optional: false },
  { label: '20-22h', test: (hour: number) => hour >= 20 && hour < 22, optional: false },
  { label: 'Desde 22h', test: (hour: number) => hour >= 22 || hour < 6, optional: false },
] as const

const DAY_LABELS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const MONTH_NAMES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']

function dayOfWeekIndex(date: Date): number {
  const day = date.getDay()
  return day === 0 ? 6 : day - 1
}

export function getReportDateRange(config: ReportPeriodConfig): DateRange {
  const { granularity, year, month, quarter } = config

  if (granularity === 'monthly') {
    const start = new Date(year, month - 1, 1, 0, 0, 0, 0)
    const end = new Date(year, month, 0, 23, 59, 59, 999)
    return { start, end }
  }

  if (granularity === 'quarterly') {
    const startMonth = (quarter - 1) * 3
    const start = new Date(year, startMonth, 1, 0, 0, 0, 0)
    const end = new Date(year, startMonth + 3, 0, 23, 59, 59, 999)
    return { start, end }
  }

  const start = new Date(year, 0, 1, 0, 0, 0, 0)
  const end = new Date(year, 11, 31, 23, 59, 59, 999)
  return { start, end }
}

export function filterReservationsInRange(
  reservations: Reservation[],
  range: DateRange,
): Reservation[] {
  const startMs = range.start.getTime()
  const endMs = range.end.getTime()

  return reservations.filter((reservation) => {
    const time = reservation.startTime.getTime()
    return time >= startMs && time <= endMs
  })
}

/** Índice del día de la semana dentro del trimestre, contando días de calendario (no horas). */
function quarterWeekIndex(date: Date, start: Date): number {
  const days = Math.round(
    (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
      - Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) / 86_400_000,
  )
  return Math.floor(days / 7)
}

export function computeTrendChartData(
  reservations: Reservation[],
  config: ReportPeriodConfig,
  nowMs = Date.now(),
): TrendChartData {
  const range = getReportDateRange(config)
  let labels: string[]
  let bucketOf: (reservation: Reservation) => number

  if (config.granularity === 'monthly') {
    const daysInMonth = range.end.getDate()
    labels = Array.from({ length: daysInMonth }, (_, index) => String(index + 1))
    bucketOf = (reservation) => reservation.startTime.getDate() - 1
  } else if (config.granularity === 'quarterly') {
    const numWeeks = quarterWeekIndex(range.end, range.start) + 1
    labels = Array.from({ length: numWeeks }, (_, index) => `S${index + 1}`)
    bucketOf = (reservation) => Math.min(numWeeks - 1, quarterWeekIndex(reservation.startTime, range.start))
  } else {
    labels = MONTH_NAMES
    bucketOf = (reservation) => reservation.startTime.getMonth()
  }

  const empty = () => Array(labels.length).fill(0) as number[]
  const data: TrendChartData = {
    labels,
    total: empty(),
    attended: empty(),
    pending: empty(),
    upcoming: empty(),
    cancelled: empty(),
  }

  for (const reservation of reservations) {
    const index = bucketOf(reservation)
    if (index < 0 || index >= labels.length) continue
    data.total[index] += 1
    const kind = reportStatusKind(reservation, nowMs)
    data[kind === 'noShow' ? 'cancelled' : kind][index] += 1
  }

  return data
}

export function computeStatusDistribution(reservations: Reservation[], nowMs = Date.now()): StatusDistributionData {
  const counts: StatusDistributionData = { attended: 0, pending: 0, upcoming: 0, cancelled: 0, noShow: 0 }
  for (const reservation of reservations) {
    counts[reportStatusKind(reservation, nowMs)] += 1
  }
  return counts
}

export function computeWeekdayChartData(reservations: Reservation[]): WeekdayChartData {
  const values = Array(7).fill(0)

  for (const reservation of reservations) {
    values[dayOfWeekIndex(reservation.startTime)] += 1
  }

  return {
    labels: DAY_LABELS,
    values,
    max: Math.max(1, ...values),
  }
}

export function computeHourSlotChartData(reservations: Reservation[]): HourSlotChartData {
  return buildHourSlotChart(reservations.map((reservation) => ({ hour: reservation.startTime.getHours(), amount: 1 })))
}

/** Reparte cantidades por franja horaria (reservas, euros…). */
export function buildHourSlotChart(entries: Array<{ hour: number; amount: number }>): HourSlotChartData {
  const values = HOUR_SLOTS.map(() => 0)

  for (const entry of entries) {
    const slotIndex = HOUR_SLOTS.findIndex((slot) => slot.test(entry.hour))
    if (slotIndex !== -1) {
      values[slotIndex] += entry.amount
    }
  }

  // La franja de la mañana solo sale si hay reservas en ella.
  const visible = HOUR_SLOTS.map((slot, index) => ({ slot, value: values[index] }))
    .filter(({ slot, value }) => !slot.optional || value > 0)

  return {
    labels: visible.map(({ slot }) => slot.label),
    values: visible.map(({ value }) => value),
    max: Math.max(1, ...visible.map(({ value }) => value)),
  }
}

export function formatReportPeriodLabel(config: ReportPeriodConfig): string {
  if (config.granularity === 'monthly') {
    const date = new Date(config.year, config.month - 1, 1)
    return new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' }).format(date)
  }

  if (config.granularity === 'quarterly') {
    return `T${config.quarter} ${config.year}`
  }

  return String(config.year)
}

/** ¿El periodo aún no ha terminado? (sus cifras todavía pueden cambiar). */
export function isOngoingPeriod(config: ReportPeriodConfig, now = new Date()): boolean {
  const range = getReportDateRange(config)
  return now >= range.start && now <= range.end
}
