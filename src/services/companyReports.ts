import type { Reservation, ReservationStatus } from '../types'
import type { VerifiedConsumptionRecord } from '../types/verifiedConsumption'
import { getDemoReviews, getDemoVerifiedConsumptions, isDemoCompanyId } from '../data/companyPanelDemo'
import { mapVerifiedConsumptionDoc } from '../utils/productReports'
import type { CompanyReview } from '../types/review'
import { mapReviewDoc } from './companyReviews'
import { callCompanyApi } from './companyApi'
import { getReservationsByCompany, mapMinSpendVerification } from './firestore'
import { yearBounds } from './firestoreQuery'

/** Un periodo de informe: el año entero, o un mes (1-12) o un trimestre (1-4) de ese año. */
export interface ReportPeriodQuery {
  year: number
  month?: number
  quarter?: number
}

export interface ReservationPeriodSummary {
  total: number
  attended: number
  cancelled: number
  noShows: number
  pax: number
}

function periodBounds(period: ReportPeriodQuery): { start: Date; end: Date } {
  if (period.month) return { start: new Date(period.year, period.month - 1, 1), end: new Date(period.year, period.month, 1) }
  if (period.quarter) {
    const first = (period.quarter - 1) * 3
    return { start: new Date(period.year, first, 1), end: new Date(period.year, first + 3, 1) }
  }
  return yearBounds(period.year)
}

function periodSearch(period: ReportPeriodQuery, fresh?: boolean): string {
  const params = new URLSearchParams({ year: String(period.year) })
  if (period.month) params.set('month', String(period.month))
  if (period.quarter) params.set('quarter', String(period.quarter))
  if (fresh) params.set('fresh', '1')
  return params.toString()
}

/**
 * Las reservas de un periodo para los informes. Las lee el servidor por páginas (sin
 * el tope de 800) y las guarda 5 minutos; `fresh` es el botón «Actualizar».
 */
export async function fetchReservationsForReports(
  companyId: string,
  period: ReportPeriodQuery,
  options?: { fresh?: boolean },
): Promise<{ reservations: Reservation[]; truncated: boolean }> {
  const range = periodBounds(period)
  if (isDemoCompanyId(companyId)) {
    return { reservations: await getReservationsByCompany(companyId, { from: range.start, to: range.end }), truncated: false }
  }
  const data = await callCompanyApi<{ reservations?: Array<Record<string, unknown>>; truncated?: boolean }>(
    `/${encodeURIComponent(companyId)}/reports/reservations?${periodSearch(period, options?.fresh)}`,
    'GET',
    undefined,
    'No se pudo cargar el informe.',
  )
  const reservations = (data.reservations ?? [])
    .map(toReservation)
    // El servidor corta a las 00:00 de España; aquí, a las del navegador.
    .filter((row) => row.startTime >= range.start && row.startTime < range.end)
  return { reservations, truncated: data.truncated === true }
}

/** Año entero (informes de clientes y productos). */
export async function fetchYearReservationsForReports(
  companyId: string,
  year: number,
  options?: { fresh?: boolean },
): Promise<{ reservations: Reservation[]; truncated: boolean }> {
  return fetchReservationsForReports(companyId, { year }, options)
}

/**
 * Consumos verificados del año y de su último trimestre anterior (para comparar enero
 * y el 1.er trimestre). Los lee el servidor y los guarda 5 minutos.
 */
export async function fetchProductConsumptionsForReports(
  companyId: string,
  year: number,
  options?: { fresh?: boolean },
): Promise<{ records: VerifiedConsumptionRecord[]; truncated: boolean }> {
  const start = new Date(year - 1, 9, 1)
  const end = new Date(year + 1, 0, 1)
  if (isDemoCompanyId(companyId)) {
    const records = getDemoVerifiedConsumptions()
      .filter((row) => row.reservationStartTime >= start && row.reservationStartTime < end)
    return { records, truncated: false }
  }
  const data = await callCompanyApi<{ consumptions?: Array<Record<string, unknown>>; truncated?: boolean }>(
    `/${encodeURIComponent(companyId)}/reports/products?${periodSearch({ year }, options?.fresh)}`,
    'GET',
    undefined,
    'No se pudo cargar el informe de productos.',
  )
  const records = (data.consumptions ?? [])
    .map((row) => mapVerifiedConsumptionDoc(String(row.id ?? ''), row))
    .filter((row): row is VerifiedConsumptionRecord => row !== null)
    .filter((row) => row.reservationStartTime >= start && row.reservationStartTime < end)
  return { records, truncated: data.truncated === true }
}

/** Reseñas de un periodo. Las lee el servidor y las guarda 5 minutos; `fresh` es «Actualizar». */
export async function fetchReviewsForReports(
  companyId: string,
  period: ReportPeriodQuery,
  options?: { fresh?: boolean },
): Promise<{ reviews: CompanyReview[]; truncated: boolean }> {
  const range = periodBounds(period)
  if (isDemoCompanyId(companyId)) {
    const reviews = getDemoReviews().filter((review) => review.createdAt >= range.start && review.createdAt < range.end)
    return { reviews, truncated: false }
  }
  const data = await callCompanyApi<{ reviews?: Array<Record<string, unknown>>; truncated?: boolean }>(
    `/${encodeURIComponent(companyId)}/reports/reviews?${periodSearch(period, options?.fresh)}`,
    'GET',
    undefined,
    'No se pudo cargar el informe de reseñas.',
  )
  const reviews = (data.reviews ?? [])
    .map((row) => mapReviewDoc(String(row.id ?? ''), row))
    .filter((review): review is CompanyReview => review !== null)
    .filter((review) => review.createdAt >= range.start && review.createdAt < range.end)
  return { reviews, truncated: data.truncated === true }
}

/**
 * Primera y última visita de los clientes que ya venían antes de ese año (del libro
 * de cuentas del local). `ready` es false si el local aún no tiene libro: entonces
 * el informe solo puede mirar el año elegido.
 */
export async function fetchClientHistoryForReports(
  companyId: string,
  year: number,
  options?: { fresh?: boolean },
): Promise<{ ready: boolean; clients: Map<string, { first: number; last: number }> }> {
  if (isDemoCompanyId(companyId)) return { ready: true, clients: new Map() }
  const data = await callCompanyApi<{ ready?: boolean; clients?: Record<string, [number, number]> }>(
    `/${encodeURIComponent(companyId)}/reports/clients/history?${periodSearch({ year }, options?.fresh)}`,
    'GET',
    undefined,
    'No se pudo cargar el historial de clientes.',
  )
  const clients = new Map<string, { first: number; last: number }>()
  for (const [key, value] of Object.entries(data.clients ?? {})) {
    if (Array.isArray(value) && typeof value[0] === 'number' && typeof value[1] === 'number') {
      clients.set(key, { first: value[0], last: value[1] })
    }
  }
  return { ready: data.ready === true, clients }
}

/**
 * Cifras de un periodo para compararlo con el actual, sin leer sus reservas (recuentos
 * en el servidor). Si no se pueden sacar, devuelve null y el informe sale sin comparación.
 */
export async function fetchReservationSummaryForReports(
  companyId: string,
  period: ReportPeriodQuery,
  options?: { fresh?: boolean },
): Promise<ReservationPeriodSummary | null> {
  if (isDemoCompanyId(companyId)) {
    const range = periodBounds(period)
    const rows = await getReservationsByCompany(companyId, { from: range.start, to: range.end })
    const cancelled = rows.filter((row) => row.status === 'cancelled')
    return {
      total: rows.length,
      attended: rows.filter((row) => row.status === 'confirmed').length,
      cancelled: cancelled.length,
      noShows: rows.filter((row) => row.noShow).length,
      pax: rows.filter((row) => row.status !== 'cancelled').reduce((sum, row) => sum + (row.pax || 0), 0),
    }
  }
  try {
    const data = await callCompanyApi<{ summary?: ReservationPeriodSummary }>(
      `/${encodeURIComponent(companyId)}/reports/reservations/summary?${periodSearch(period, options?.fresh)}`,
      'GET',
      undefined,
      'No se pudo cargar la comparación.',
    )
    return data.summary ?? null
  } catch {
    return null
  }
}

function date(value: unknown, fallback?: Date): Date {
  const parsed = typeof value === 'string' ? new Date(value) : null
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed : fallback ?? new Date(0)
}

function toReservation(row: Record<string, unknown>): Reservation {
  const startTime = date(row.startTime)
  return {
    id: String(row.id ?? ''),
    companyId: String(row.companyId ?? ''),
    tableId: String(row.tableId ?? ''),
    clientName: String(row.clientName ?? ''),
    clientEmail: String(row.clientEmail ?? ''),
    clientPhone: String(row.clientPhone ?? ''),
    pax: typeof row.pax === 'number' ? row.pax : 0,
    notes: typeof row.notes === 'string' ? row.notes : '',
    startTime,
    endTime: date(row.endTime, startTime),
    status: row.status as ReservationStatus,
    cancelToken: '',
    // Sin fecha de creación se usa la de la reserva (antes salía «hoy»).
    createdAt: date(row.createdAt, startTime),
    customerUid: typeof row.customerUid === 'string' ? row.customerUid : null,
    promotionId: typeof row.promotionId === 'string' ? row.promotionId : null,
    minimumSpendCents: typeof row.minimumSpendCents === 'number' ? row.minimumSpendCents : null,
    promotionVisitStatus: row.promotionVisitStatus as Reservation['promotionVisitStatus'],
    minSpendVerification: mapMinSpendVerification(row.minSpendVerification),
    depositAmountCents: typeof row.depositAmountCents === 'number' ? row.depositAmountCents : null,
    cancelledBy: row.cancelledBy === 'client' || row.cancelledBy === 'restaurant' ? row.cancelledBy : null,
    noShow: row.noShow === true,
    depositPaymentIntentId: null,
    depositStatus: typeof row.depositStatus === 'string' ? row.depositStatus as Reservation['depositStatus'] : null,
  }
}

/** «Lo que Lunelia te ha traído» en un mes (por defecto, el que va en curso). */
export interface LuneliaImpact {
  month: string
  reservations: number
  pax: number
  estimatedRevenueCents: number
  ticketCents: number
  depositsKept: number
  depositsKeptCents: number
  profileViews: number
  menuViews: number
  qrScans: number
  linkVisits: number
  promoClaims: number
  favorites: number
}

const DEMO_IMPACT: Omit<LuneliaImpact, 'month'> = {
  reservations: 34, pax: 112, estimatedRevenueCents: 280000, ticketCents: 2500, depositsKept: 3, depositsKeptCents: 9000,
  profileViews: 1240, menuViews: 410, qrScans: 86, linkVisits: 154, promoClaims: 27, favorites: 19,
}

export async function fetchLuneliaImpact(companyId: string): Promise<LuneliaImpact> {
  if (isDemoCompanyId(companyId)) {
    const now = new Date()
    return { month: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`, ...DEMO_IMPACT }
  }
  const data = await callCompanyApi<{ impact: LuneliaImpact }>(
    `/${encodeURIComponent(companyId)}/reports/impact`,
    'GET',
    undefined,
    'No se pudo cargar el resumen del mes.',
  )
  return data.impact
}
