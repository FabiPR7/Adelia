import { Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { COMPITE_ZONES, type CompiteVisibility } from '../../src/data/compiteZones.ts'
import { madridDateTime } from '../utils/madridDateTime.ts'

/**
 * «Lo que Lunelia te ha traído»: las cifras de un mes que le enseñamos al local
 * (tarjeta del panel y correo del día 1). Solo cuenta lo que llega por Lunelia:
 * las reservas que el local apunta a mano en el panel (`source: 'panel'`) no.
 */
export interface MonthlyImpact {
  month: string
  reservations: number
  pax: number
  /** Comensales × gasto medio según el nivel de precios del local. Es una estimación. */
  estimatedRevenueCents: number
  ticketCents: number
  /** Reservas que no vinieron o cancelaron tarde y pagaron la fianza. */
  depositsKept: number
  depositsKeptCents: number
  profileViews: number
  menuViews: number
  qrScans: number
  /** Visitas que entraron por el enlace del local en Google, Instagram… */
  linkVisits: number
  promoClaims: number
  favorites: number
}

/** Gasto medio por persona según «€», «€€», «€€€» o «€€€€». Sin nivel puesto: 25 €. */
const TICKET_CENTS_BY_PRICE_RANGE: Record<string, number> = { 1: 1500, 2: 2500, 3: 4000, 4: 6000 }
const DEFAULT_TICKET_CENTS = 2500
const PAGE_SIZE = 1000
const MAX_ROWS = 10_000

export function ticketCentsForPriceRange(priceRange: unknown): number {
  return TICKET_CENTS_BY_PRICE_RANGE[String(priceRange ?? '')] ?? DEFAULT_TICKET_CENTS
}

export function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`
}

/** El mes anterior al de `now`, en hora de España. */
export function previousMadridMonth(now = new Date()): { year: number; month: number } {
  const [year, month] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit' })
    .format(now).split('-').map(Number)
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 }
}

export function currentMadridMonth(now = new Date()): { year: number; month: number } {
  const [year, month] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit' })
    .format(now).split('-').map(Number)
  return { year, month }
}

function monthRange(year: number, month: number): { start: Timestamp; end: Timestamp } {
  const next = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 }
  return {
    start: Timestamp.fromDate(madridDateTime(`${monthKey(year, month)}-01`, '00:00')),
    end: Timestamp.fromDate(madridDateTime(`${monthKey(next.year, next.month)}-01`, '00:00')),
  }
}

function num(value: unknown): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function path(tree: Record<string, unknown>, keys: string[]): number {
  let node: unknown = tree
  for (const key of keys) {
    if (!node || typeof node !== 'object') return 0
    node = (node as Record<string, unknown>)[key]
  }
  return num(node)
}

export interface ImpactReservationRow {
  pax?: unknown
  status?: unknown
  source?: unknown
  depositStatus?: unknown
  depositAmountCents?: unknown
}

/** Las cuentas, sin leer nada: así se pueden probar. */
export function summarizeImpact(
  month: string,
  rows: ImpactReservationRow[],
  metrics: Record<string, unknown>,
  ticketCents: number,
): MonthlyImpact {
  let reservations = 0
  let pax = 0
  let depositsKept = 0
  let depositsKeptCents = 0
  for (const row of rows) {
    if (row.source === 'panel') continue
    if (row.depositStatus === 'captured') {
      depositsKept += 1
      depositsKeptCents += Math.max(0, Math.round(num(row.depositAmountCents)))
    }
    if (row.status === 'cancelled') continue
    reservations += 1
    pax += Math.max(0, Math.round(num(row.pax)))
  }
  return {
    month,
    reservations,
    pax,
    estimatedRevenueCents: pax * ticketCents,
    ticketCents,
    depositsKept,
    depositsKeptCents,
    profileViews: path(metrics, ['views', 'profile']),
    menuViews: path(metrics, ['views', 'menuBoardOpens']) + path(metrics, ['views', 'menuZone']),
    qrScans: path(metrics, ['qr', 'total']),
    linkVisits: path(metrics, ['links', 'total']),
    promoClaims: path(metrics, ['promo', 'claims']),
    favorites: Math.max(0, path(metrics, ['favorites', 'add']) - path(metrics, ['favorites', 'remove'])),
  }
}

/** Suma los contadores de las partes del mes (`metrics/{yyyy-mm}_{n}`). */
function sumTrees(target: Record<string, unknown>, source: Record<string, unknown>): Record<string, unknown> {
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === 'number') target[key] = num(target[key]) + value
    else if (value && typeof value === 'object' && !(value instanceof Timestamp)) {
      const current = target[key] && typeof target[key] === 'object' ? target[key] as Record<string, unknown> : {}
      target[key] = sumTrees(current, value as Record<string, unknown>)
    }
  }
  return target
}

/** Contadores de un local en un mes, ya sumados. */
export async function loadMonthMetrics(companyId: string, key: string): Promise<Record<string, unknown>> {
  const snap = await adminDb.collection('companies').doc(companyId).collection('metrics')
    .where('month', '==', key)
    .limit(20)
    .get()
  const metrics: Record<string, unknown> = {}
  for (const docSnap of snap.docs) sumTrees(metrics, docSnap.data())
  return metrics
}

/** Cuánta gente le ha visto por competir, por zona. */
export function compiteVisibility(metrics: Record<string, unknown>): CompiteVisibility {
  return {
    impressions: path(metrics, ['compite', 'impressions']),
    clicks: path(metrics, ['compite', 'clicks']),
    zones: COMPITE_ZONES.map((id) => ({
      id,
      impressions: path(metrics, ['compite', 'zones', id, 'impressions']),
      clicks: path(metrics, ['compite', 'zones', id, 'clicks']),
    })),
  }
}

export async function computeMonthlyImpact(
  companyId: string,
  year: number,
  month: number,
  company?: FirebaseFirestore.DocumentData,
): Promise<MonthlyImpact> {
  const key = monthKey(year, month)
  const { start, end } = monthRange(year, month)
  const companyData = company ?? (await adminDb.collection('companies').doc(companyId).get()).data() ?? {}

  const rows: ImpactReservationRow[] = []
  let last: FirebaseFirestore.QueryDocumentSnapshot | null = null
  for (;;) {
    let query = adminDb.collection('reservations')
      .where('companyId', '==', companyId)
      .where('startTime', '>=', start)
      .where('startTime', '<', end)
      .orderBy('startTime', 'asc')
      .orderBy('__name__', 'asc')
      .select('pax', 'status', 'source', 'depositStatus', 'depositAmountCents')
      .limit(PAGE_SIZE)
    if (last) query = query.startAfter(last)
    const snap = await query.get()
    for (const docSnap of snap.docs) rows.push(docSnap.data())
    if (snap.size < PAGE_SIZE || rows.length >= MAX_ROWS) break
    last = snap.docs[snap.docs.length - 1]
  }

  const metrics = await loadMonthMetrics(companyId, key)

  return summarizeImpact(key, rows, metrics, ticketCentsForPriceRange(companyData.priceRange))
}

/** Si no ha pasado nada en el mes, no se manda correo (un correo de ceros desanima). */
export function hasAnyImpact(impact: MonthlyImpact): boolean {
  return impact.reservations > 0 || impact.profileViews > 0 || impact.qrScans > 0
    || impact.promoClaims > 0 || impact.menuViews > 0 || impact.depositsKept > 0 || impact.linkVisits > 0
}
