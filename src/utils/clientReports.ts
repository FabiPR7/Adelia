import type { Reservation } from '../types'
import { normalizeClientEmail, isValidClientEmail } from '../utils/clientIdentity'
import { reportClientKey } from './clientReportKey'
import {
  filterReservationsInRange,
  formatReportPeriodLabel,
  getReportDateRange,
  type DateRange,
  type ReportGranularity,
  type ReportPeriodConfig,
} from './reservationReports'

export type { ReportGranularity, ReportPeriodConfig }
export { filterReservationsInRange, formatReportPeriodLabel, getReportDateRange }

const MONTH_NAMES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Primera y última visita de cada cliente ANTES del año del informe (lo da el
 * servidor). Con eso, un cliente de toda la vida no sale como «nuevo» en enero.
 */
export type ClientHistory = Map<string, { first: number; last: number }>

export interface ClientKpis {
  total: number
  newClients: number
  recurring: number
}

export interface ClientTrendData {
  labels: string[]
  newClients: number[]
  returning: number[]
}

export interface BarChartData {
  labels: string[]
  values: number[]
  max: number
}

export interface RetentionChartData {
  labels: string[]
  acquired: number[]
  returnedNextMonth: number[]
}

export interface ClientDirectoryRow {
  key: string
  name: string
  email: string
  phone: string
  /** Visitas del año (sin canceladas ni las que están por venir). */
  visits: number
  totalPax: number
  /** Primera visita de siempre (también de años anteriores). */
  firstVisit: Date
  lastVisit: Date
}

const FREQUENCY_BUCKETS = [
  { min: 1, max: 1, label: '1 visita' },
  { min: 2, max: 2, label: '2 visitas' },
  { min: 3, max: 5, label: '3-5' },
  { min: 6, max: Infinity, label: '6+' },
] as const

const RECENCY_BUCKETS = [
  { maxDays: 30, label: '<30 días' },
  { maxDays: 60, label: '30-60 días' },
  { maxDays: 90, label: '60-90 días' },
  { maxDays: Infinity, label: '90+ días' },
] as const

export function getClientKey(reservation: Reservation): string {
  return reportClientKey(reservation.clientEmail, reservation.clientPhone, reservation.clientName, reservation.id)
}

/**
 * Una visita es una reserva que no se canceló y cuya hora ya pasó. Antes contaban
 * también las canceladas y las futuras: un cliente que solo había cancelado salía
 * como cliente del mes, y la «última visita» podía ser la semana que viene.
 */
export function isVisit(reservation: Reservation, nowMs: number): boolean {
  return reservation.status !== 'cancelled' && reservation.startTime.getTime() <= nowMs
}

function isDateInRange(time: number, range: DateRange): boolean {
  return time >= range.start.getTime() && time <= range.end.getTime()
}

/** Primera visita de cada cliente: la del año o, si es anterior, la del historial. */
export function buildFirstVisitMap(visits: Reservation[], history?: ClientHistory): Map<string, number> {
  const firstVisit = new Map<string, number>()
  for (const [key, entry] of history ?? []) firstVisit.set(key, entry.first)
  for (const reservation of visits) {
    const key = getClientKey(reservation)
    const time = reservation.startTime.getTime()
    const current = firstVisit.get(key)
    if (current === undefined || time < current) firstVisit.set(key, time)
  }
  return firstVisit
}

export function computeClientKpis(
  periodVisits: Reservation[],
  firstVisitMap: Map<string, number>,
  periodConfig: ReportPeriodConfig,
): ClientKpis {
  const range = getReportDateRange(periodConfig)
  const keys = new Set(periodVisits.map(getClientKey))
  let newClients = 0
  let recurring = 0
  for (const key of keys) {
    const first = firstVisitMap.get(key)
    if (first === undefined) continue
    if (first < range.start.getTime()) recurring += 1
    else newClients += 1
  }
  return { total: keys.size, newClients, recurring }
}

function createTrendBuckets(config: ReportPeriodConfig) {
  const range = getReportDateRange(config)

  if (config.granularity === 'monthly') {
    const daysInMonth = range.end.getDate()
    return {
      labels: Array.from({ length: daysInMonth }, (_, index) => String(index + 1)),
      bucketStart: (index: number) => new Date(config.year, config.month - 1, index + 1),
      bucketEnd: (index: number) => new Date(config.year, config.month - 1, index + 1, 23, 59, 59, 999),
    }
  }

  if (config.granularity === 'quarterly') {
    const startMonth = (config.quarter - 1) * 3
    return {
      labels: [MONTH_NAMES[startMonth], MONTH_NAMES[startMonth + 1], MONTH_NAMES[startMonth + 2]],
      bucketStart: (index: number) => new Date(config.year, startMonth + index, 1),
      bucketEnd: (index: number) => new Date(config.year, startMonth + index + 1, 0, 23, 59, 59, 999),
    }
  }

  return {
    labels: MONTH_NAMES,
    bucketStart: (index: number) => new Date(config.year, index, 1),
    bucketEnd: (index: number) => new Date(config.year, index + 1, 0, 23, 59, 59, 999),
  }
}

/**
 * Por cada día (o mes): cuántos clientes vinieron por primera vez y cuántos ya
 * habían venido antes. (Antes, quien venía por primera vez el día 3 y repetía el
 * 20 desaparecía del gráfico ese día 20.)
 */
export function computeClientTrendData(
  periodVisits: Reservation[],
  firstVisitMap: Map<string, number>,
  config: ReportPeriodConfig,
): ClientTrendData {
  const buckets = createTrendBuckets(config)
  const newClients = buckets.labels.map(() => 0)
  const returning = buckets.labels.map(() => 0)

  buckets.labels.forEach((_label, index) => {
    const range: DateRange = { start: buckets.bucketStart(index), end: buckets.bucketEnd(index) }
    const seenNew = new Set<string>()
    const seenReturning = new Set<string>()
    for (const reservation of periodVisits) {
      if (!isDateInRange(reservation.startTime.getTime(), range)) continue
      const key = getClientKey(reservation)
      const first = firstVisitMap.get(key) ?? reservation.startTime.getTime()
      if (first >= range.start.getTime()) seenNew.add(key)
      else seenReturning.add(key)
    }
    newClients[index] = seenNew.size
    returning[index] = seenReturning.size
  })

  return { labels: buckets.labels, newClients, returning }
}

export function computeVisitFrequencyData(periodVisits: Reservation[]): BarChartData {
  const visitCounts = new Map<string, number>()
  for (const reservation of periodVisits) {
    const key = getClientKey(reservation)
    visitCounts.set(key, (visitCounts.get(key) ?? 0) + 1)
  }

  const values = FREQUENCY_BUCKETS.map(() => 0)
  for (const count of visitCounts.values()) {
    const bucketIndex = FREQUENCY_BUCKETS.findIndex((bucket) => count >= bucket.min && count <= bucket.max)
    if (bucketIndex !== -1) values[bucketIndex] += 1
  }

  return {
    labels: FREQUENCY_BUCKETS.map((bucket) => bucket.label),
    values,
    max: Math.max(1, ...values),
  }
}

function monthRange(year: number, monthIndex: number): DateRange {
  return { start: new Date(year, monthIndex, 1), end: new Date(year, monthIndex + 1, 0, 23, 59, 59, 999) }
}

/**
 * Clientes captados un mes (primera visita de siempre) y cuántos volvieron el mes
 * siguiente. Enero mira a diciembre del año anterior gracias al historial. Los
 * meses cuyo «mes siguiente» aún no ha empezado no se enseñan (saldrían a cero).
 */
export function computeRetentionData(
  yearVisits: Reservation[],
  firstVisitMap: Map<string, number>,
  config: ReportPeriodConfig,
  nowMs = Date.now(),
): RetentionChartData {
  const labels: string[] = []
  const acquired: number[] = []
  const returnedNextMonth: number[] = []

  const pairs: Array<{ acquiredYear: number; acquiredMonth: number; returnYear: number; returnMonth: number }> = []
  if (config.granularity === 'monthly') {
    const returnMonth = config.month - 1
    const acquiredMonth = returnMonth === 0 ? 11 : returnMonth - 1
    pairs.push({
      acquiredYear: returnMonth === 0 ? config.year - 1 : config.year,
      acquiredMonth,
      returnYear: config.year,
      returnMonth,
    })
  } else {
    const startMonth = config.granularity === 'quarterly' ? (config.quarter - 1) * 3 : 0
    const monthCount = config.granularity === 'quarterly' ? 3 : 12
    for (let offset = 0; offset < monthCount - 1; offset += 1) {
      pairs.push({
        acquiredYear: config.year,
        acquiredMonth: startMonth + offset,
        returnYear: config.year,
        returnMonth: startMonth + offset + 1,
      })
    }
  }

  for (const pair of pairs) {
    const returnRange = monthRange(pair.returnYear, pair.returnMonth)
    if (returnRange.start.getTime() > nowMs) continue
    const acquiredRange = monthRange(pair.acquiredYear, pair.acquiredMonth)
    const acquiredKeys = new Set<string>()
    for (const [key, first] of firstVisitMap) {
      if (isDateInRange(first, acquiredRange)) acquiredKeys.add(key)
    }
    const returned = new Set<string>()
    for (const reservation of yearVisits) {
      const key = getClientKey(reservation)
      if (acquiredKeys.has(key) && isDateInRange(reservation.startTime.getTime(), returnRange)) returned.add(key)
    }
    labels.push(`${MONTH_NAMES[pair.acquiredMonth]} → ${MONTH_NAMES[pair.returnMonth]}`)
    acquired.push(acquiredKeys.size)
    returnedNextMonth.push(returned.size)
  }

  return { labels, acquired, returnedNextMonth }
}

/**
 * Cuánto hace que vino por última vez cada cliente que ya te conocía (su primera
 * visita es de antes del mes de referencia). La referencia es el final del periodo
 * o hoy, lo que llegue antes: antes se medía desde el último día del mes aunque
 * todavía no hubiera llegado. Incluye a los de años anteriores que no han vuelto.
 */
export function computeRecencyData(
  yearVisits: Reservation[],
  history: ClientHistory | undefined,
  firstVisitMap: Map<string, number>,
  referenceDate: Date,
): BarChartData {
  const referenceMs = referenceDate.getTime()
  const monthStart = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), 1).getTime()
  const lastVisit = new Map<string, number>()
  for (const [key, entry] of history ?? []) lastVisit.set(key, entry.last)
  for (const reservation of yearVisits) {
    const time = reservation.startTime.getTime()
    if (time > referenceMs) continue
    const key = getClientKey(reservation)
    lastVisit.set(key, Math.max(lastVisit.get(key) ?? 0, time))
  }

  const values = RECENCY_BUCKETS.map(() => 0)
  for (const [key, last] of lastVisit) {
    const first = firstVisitMap.get(key)
    if (first === undefined || first >= monthStart) continue
    const days = Math.floor((referenceMs - last) / DAY_MS)
    const bucketIndex = RECENCY_BUCKETS.findIndex((bucket) => days < bucket.maxDays)
    if (bucketIndex !== -1) values[bucketIndex] += 1
  }

  return {
    labels: RECENCY_BUCKETS.map((bucket) => bucket.label),
    values,
    max: Math.max(1, ...values),
  }
}

export function computeClientsDirectory(
  yearVisits: Reservation[],
  firstVisitMap: Map<string, number>,
): ClientDirectoryRow[] {
  const clients = new Map<string, ClientDirectoryRow>()

  for (const reservation of yearVisits) {
    const key = getClientKey(reservation)
    const email = normalizeClientEmail(reservation.clientEmail)
    const existing = clients.get(key)
    if (!existing) {
      clients.set(key, {
        key,
        name: reservation.clientName.trim() || 'Cliente',
        email: isValidClientEmail(email) ? email : '',
        phone: reservation.clientPhone.trim(),
        visits: 1,
        totalPax: reservation.pax,
        firstVisit: new Date(firstVisitMap.get(key) ?? reservation.startTime.getTime()),
        lastVisit: reservation.startTime,
      })
      continue
    }
    existing.visits += 1
    existing.totalPax += reservation.pax
    if (reservation.startTime.getTime() > existing.lastVisit.getTime()) {
      existing.lastVisit = reservation.startTime
      existing.name = reservation.clientName.trim() || existing.name
      existing.phone = reservation.clientPhone.trim() || existing.phone
    }
  }

  return [...clients.values()].sort((left, right) => right.lastVisit.getTime() - left.lastVisit.getTime())
}
