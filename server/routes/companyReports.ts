import { Router, type Request, type Response } from 'express'
import { AggregateField, Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { ensureCompanyOwner } from '../auth/verifyRequest.ts'
import { madridDateTime } from '../utils/madridDateTime.ts'
import { ledgerReady, loadLedgerParts } from '../stats/companyLedger.ts'
import { reportClientKey } from '../../src/utils/clientReportKey.ts'
import { computeMonthlyImpact, currentMadridMonth } from '../stats/monthlyImpact.ts'

/**
 * Informes: las reservas de un periodo (mes, trimestre o año) leídas por el servidor
 * por páginas (hasta 10.000) y guardadas 5 minutos por local y periodo.
 *
 * Antes el informe de un mes leía directo con un tope de 800 (y si se pasaba, se
 * perdía el final del mes), y el de un trimestre se bajaba el año entero. Ahora se
 * lee solo el periodo que se enseña; para comparar con el anterior basta con
 * recuentos (`/summary`), que cuestan una lectura por cada 1.000 reservas.
 */
const router = Router()

const PAGE_SIZE = 1000
const MAX_ROWS = 10_000
const CACHE_MS = 5 * 60_000
const MAX_CACHE_ENTRIES = 300

type Row = Record<string, unknown>
const cache = new Map<string, { at: number; rows: Row[]; truncated: boolean }>()

export interface ReservationPeriodSummary {
  total: number
  attended: number
  cancelled: number
  noShows: number
  pax: number
}
const summaryCache = new Map<string, { at: number; summary: ReservationPeriodSummary }>()

// Solo lo que usan los informes (nunca el enlace de cancelar).
const FIELDS = [
  'companyId', 'tableId', 'clientName', 'clientEmail', 'clientPhone', 'pax', 'notes',
  'startTime', 'endTime', 'status', 'createdAt', 'customerUid', 'promotionId',
  'minimumSpendCents', 'promotionVisitStatus', 'minSpendVerification',
  'depositAmountCents', 'cancelledBy', 'noShow', 'depositStatus',
] as const

function serialize(value: unknown): unknown {
  if (value instanceof Timestamp) return value.toDate().toISOString()
  if (Array.isArray(value)) return value.map(serialize)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, serialize(item)]))
  }
  return value
}

interface Period {
  key: string
  start: Timestamp
  end: Timestamp
}

function madridMonthStart(year: number, monthIndex: number): Date {
  const date = new Date(Date.UTC(year, monthIndex, 1))
  const ymd = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-01`
  return madridDateTime(ymd, '00:00')
}

/** Lee año, y si vienen, mes o trimestre. Los límites son las 00:00 de España. */
export function parsePeriod(query: Request['query'], now = new Date()): Period | null {
  const year = Number(query.year)
  if (!Number.isInteger(year) || year < 2020 || year > now.getFullYear() + 1) return null
  const month = query.month === undefined ? null : Number(query.month)
  const quarter = query.quarter === undefined ? null : Number(query.quarter)
  if (month !== null && (!Number.isInteger(month) || month < 1 || month > 12)) return null
  if (quarter !== null && (!Number.isInteger(quarter) || quarter < 1 || quarter > 4)) return null
  if (month !== null && quarter !== null) return null

  const firstMonth = month !== null ? month - 1 : quarter !== null ? (quarter - 1) * 3 : 0
  const months = month !== null ? 1 : quarter !== null ? 3 : 12
  const key = month !== null ? `${year}-m${month}` : quarter !== null ? `${year}-q${quarter}` : `${year}`
  return {
    key,
    start: Timestamp.fromDate(madridMonthStart(year, firstMonth)),
    end: Timestamp.fromDate(madridMonthStart(year, firstMonth + months)),
  }
}

function periodQuery(companyId: string, period: Period) {
  return adminDb.collection('reservations')
    .where('companyId', '==', companyId)
    .where('startTime', '>=', period.start)
    .where('startTime', '<', period.end)
}

async function loadPeriod(companyId: string, period: Period): Promise<{ rows: Row[]; truncated: boolean }> {
  const rows: Row[] = []
  let last: FirebaseFirestore.QueryDocumentSnapshot | null = null
  for (;;) {
    let query = periodQuery(companyId, period)
      .orderBy('startTime', 'asc')
      .orderBy('__name__', 'asc')
      .select(...FIELDS)
      .limit(PAGE_SIZE)
    if (last) query = query.startAfter(last)
    const snap = await query.get()
    for (const docSnap of snap.docs) {
      rows.push({ id: docSnap.id, ...(serialize(docSnap.data()) as Row) })
    }
    if (snap.size < PAGE_SIZE || rows.length >= MAX_ROWS) {
      return { rows: rows.slice(0, MAX_ROWS), truncated: rows.length >= MAX_ROWS && snap.size === PAGE_SIZE }
    }
    last = snap.docs[snap.docs.length - 1]
  }
}

/** Cifras del periodo sin leer las reservas: recuentos y suma de comensales. */
async function summarizePeriod(companyId: string, period: Period): Promise<ReservationPeriodSummary> {
  const base = periodQuery(companyId, period)
  const [all, cancelled, attended, noShows] = await Promise.all([
    base.aggregate({ count: AggregateField.count(), pax: AggregateField.sum('pax') }).get(),
    base.where('status', '==', 'cancelled').aggregate({ count: AggregateField.count(), pax: AggregateField.sum('pax') }).get(),
    base.where('status', '==', 'confirmed').count().get(),
    base.where('noShow', '==', true).count().get(),
  ])
  const allData = all.data()
  const cancelledData = cancelled.data()
  return {
    total: allData.count,
    attended: attended.data().count,
    cancelled: cancelledData.count,
    noShows: noShows.data().count,
    pax: Math.max(0, Number(allData.pax ?? 0) - Number(cancelledData.pax ?? 0)),
  }
}

function remember<T>(map: Map<string, T>, key: string, value: T) {
  if (map.size >= MAX_CACHE_ENTRIES) map.delete(map.keys().next().value as string)
  map.set(key, value)
}

router.get('/:companyId/reports/reservations', async (req: Request<Record<string, string>>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const period = parsePeriod(req.query)
    if (!period) {
      res.status(400).json({ error: 'Periodo no válido.' })
      return
    }
    const key = `${companyId}:${period.key}`
    const hit = cache.get(key)
    if (hit && Date.now() - hit.at < CACHE_MS && req.query.fresh !== '1') {
      res.json({ reservations: hit.rows, truncated: hit.truncated })
      return
    }
    const { rows, truncated } = await loadPeriod(companyId, period)
    remember(cache, key, { at: Date.now(), rows, truncated })
    res.json({ reservations: rows, truncated })
  } catch (error) {
    console.error('company reports error:', error)
    res.status(500).json({ error: 'No se pudo cargar el informe.' })
  }
})

const historyCache = new Map<string, { at: number; ready: boolean; clients: Record<string, [number, number]> }>()

/**
 * Clientes que ya habían venido antes del año del informe: primera y última visita
 * de cada uno. Sale del libro de cuentas del local (unas 24 lecturas por año), no de
 * todas sus reservas. Antes el informe solo veía el año elegido y en enero todos los
 * clientes salían como «nuevos», aunque llevaran años viniendo.
 */
router.get('/:companyId/reports/clients/history', async (req: Request<Record<string, string>>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const period = parsePeriod({ year: req.query.year })
    if (!period) {
      res.status(400).json({ error: 'Periodo no válido.' })
      return
    }
    const key = `${companyId}:${period.key}`
    const hit = historyCache.get(key)
    if (hit && Date.now() - hit.at < CACHE_MS && req.query.fresh !== '1') {
      res.json({ ready: hit.ready, clients: hit.clients })
      return
    }
    if (!(await ledgerReady())) {
      res.json({ ready: false, clients: {} })
      return
    }
    const before = period.start.toMillis()
    const clients: Record<string, [number, number]> = {}
    for (const part of await loadLedgerParts(companyId)) {
      for (const [id, entry] of Object.entries(part.res)) {
        // Solo visitas: ni canceladas ni «no vino».
        if (!entry || entry.t >= before || entry.s === 'cancelled' || entry.ns === 1) continue
        const clientKey = reportClientKey(entry.e, entry.ph, entry.n ?? '', id)
        const current = clients[clientKey]
        clients[clientKey] = current
          ? [Math.min(current[0], entry.t), Math.max(current[1], entry.t)]
          : [entry.t, entry.t]
      }
    }
    remember(historyCache, key, { at: Date.now(), ready: true, clients })
    res.json({ ready: true, clients })
  } catch (error) {
    console.error('company reports history error:', error)
    res.status(500).json({ error: 'No se pudo cargar el historial de clientes.' })
  }
})

/**
 * Consumos verificados para el informe de productos: los del año elegido y los del
 * último trimestre del anterior (para comparar enero y el 1.er trimestre).
 *
 * Antes la web leía directo las 100 últimas verificaciones de cualquier año, y además
 * el año entero de reservas solo para sacar de ellas las verificaciones. Ahora se leen
 * solo las verificaciones (una lectura por cada una), guardadas 5 minutos.
 */
const PRODUCT_FIELDS = [
  'reservationId', 'clientName', 'pax', 'reservationStartTime', 'promotionId', 'minimumSpendCents',
  'mode', 'totalCents', 'lineItems', 'verifiedAt', 'meetsMinimumSpend', 'source',
] as const
const productCache = new Map<string, { at: number; rows: Row[]; truncated: boolean }>()

export function productReportRange(year: number): { start: Timestamp; end: Timestamp } {
  return {
    start: Timestamp.fromDate(madridMonthStart(year - 1, 9)),
    end: Timestamp.fromDate(madridMonthStart(year + 1, 0)),
  }
}

async function loadProductRows(companyId: string, year: number): Promise<{ rows: Row[]; truncated: boolean }> {
  const { start, end } = productReportRange(year)
  const rows: Row[] = []
  let last: FirebaseFirestore.QueryDocumentSnapshot | null = null
  for (;;) {
    let query = adminDb.collection('companies').doc(companyId).collection('verifiedConsumptions')
      .where('reservationStartTime', '>=', start)
      .where('reservationStartTime', '<', end)
      .orderBy('reservationStartTime', 'asc')
      .orderBy('__name__', 'asc')
      .select(...PRODUCT_FIELDS)
      .limit(PAGE_SIZE)
    if (last) query = query.startAfter(last)
    const snap = await query.get()
    for (const docSnap of snap.docs) {
      rows.push({ id: docSnap.id, ...(serialize(docSnap.data()) as Row) })
    }
    if (snap.size < PAGE_SIZE || rows.length >= MAX_ROWS) {
      return { rows: rows.slice(0, MAX_ROWS), truncated: rows.length >= MAX_ROWS && snap.size === PAGE_SIZE }
    }
    last = snap.docs[snap.docs.length - 1]
  }
}

router.get('/:companyId/reports/products', async (req: Request<Record<string, string>>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const period = parsePeriod({ year: req.query.year })
    if (!period) {
      res.status(400).json({ error: 'Año no válido.' })
      return
    }
    const year = Number(req.query.year)
    const key = `${companyId}:${year}`
    const hit = productCache.get(key)
    if (hit && Date.now() - hit.at < CACHE_MS && req.query.fresh !== '1') {
      res.json({ consumptions: hit.rows, truncated: hit.truncated })
      return
    }
    const { rows, truncated } = await loadProductRows(companyId, year)
    remember(productCache, key, { at: Date.now(), rows, truncated })
    res.json({ consumptions: rows, truncated })
  } catch (error) {
    console.error('company reports products error:', error)
    res.status(500).json({ error: 'No se pudo cargar el informe de productos.' })
  }
})

/**
 * Reseñas de un periodo para el informe. Antes la web las leía directo (con su
 * propia copia guardada, así que «Actualizar» no traía las nuevas).
 */
const REVIEW_FIELDS = [
  'customerName', 'rating', 'comment', 'hasPhoto', 'mediaItems', 'adelinasEarned', 'createdAt', 'ownerReply', 'reservationId',
] as const
const reviewCache = new Map<string, { at: number; rows: Row[]; truncated: boolean }>()

async function loadReviewRows(companyId: string, period: Period): Promise<{ rows: Row[]; truncated: boolean }> {
  const rows: Row[] = []
  let last: FirebaseFirestore.QueryDocumentSnapshot | null = null
  for (;;) {
    let query = adminDb.collection('companies').doc(companyId).collection('reviews')
      .where('createdAt', '>=', period.start)
      .where('createdAt', '<', period.end)
      .orderBy('createdAt', 'asc')
      .orderBy('__name__', 'asc')
      .select(...REVIEW_FIELDS)
      .limit(PAGE_SIZE)
    if (last) query = query.startAfter(last)
    const snap = await query.get()
    for (const docSnap of snap.docs) {
      rows.push({ id: docSnap.id, ...(serialize(docSnap.data()) as Row) })
    }
    if (snap.size < PAGE_SIZE || rows.length >= MAX_ROWS) {
      return { rows: rows.slice(0, MAX_ROWS), truncated: rows.length >= MAX_ROWS && snap.size === PAGE_SIZE }
    }
    last = snap.docs[snap.docs.length - 1]
  }
}

router.get('/:companyId/reports/reviews', async (req: Request<Record<string, string>>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const period = parsePeriod(req.query)
    if (!period) {
      res.status(400).json({ error: 'Periodo no válido.' })
      return
    }
    const key = `${companyId}:${period.key}`
    const hit = reviewCache.get(key)
    if (hit && Date.now() - hit.at < CACHE_MS && req.query.fresh !== '1') {
      res.json({ reviews: hit.rows, truncated: hit.truncated })
      return
    }
    const { rows, truncated } = await loadReviewRows(companyId, period)
    remember(reviewCache, key, { at: Date.now(), rows, truncated })
    res.json({ reviews: rows, truncated })
  } catch (error) {
    console.error('company reports reviews error:', error)
    res.status(500).json({ error: 'No se pudo cargar el informe de reseñas.' })
  }
})

/**
 * Contadores de la app (visitas, carta, promos, QR…) de unos meses. Cada mes son
 * hasta 11 documentos (el del mes y los 10 repartidos); aquí se suman y se guardan
 * 5 minutos. Antes la web los leía directo.
 */
const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const appCache = new Map<string, { at: number; months: Record<string, Record<string, unknown>> }>()

/** Suma árboles de contadores: solo números y grupos (fuera fechas y textos). */
export function sumCounterTrees(target: Record<string, unknown>, source: Record<string, unknown>): Record<string, unknown> {
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      target[key] = (typeof target[key] === 'number' ? target[key] as number : 0) + value
    } else if (value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Timestamp)) {
      const current = target[key] && typeof target[key] === 'object' ? target[key] as Record<string, unknown> : {}
      target[key] = sumCounterTrees(current, value as Record<string, unknown>)
    }
  }
  return target
}

router.get('/:companyId/reports/app', async (req: Request<Record<string, string>>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const months = [...new Set(String(req.query.months ?? '').split(',').filter((month) => MONTH_KEY_RE.test(month)))]
    if (months.length === 0 || months.length > 12) {
      res.status(400).json({ error: 'Meses no válidos.' })
      return
    }
    const key = `${companyId}:${months.join(',')}`
    const hit = appCache.get(key)
    if (hit && Date.now() - hit.at < CACHE_MS && req.query.fresh !== '1') {
      res.json({ months: hit.months })
      return
    }
    const snap = await adminDb.collection('companies').doc(companyId).collection('metrics')
      .where('month', 'in', months)
      .limit(months.length * 12)
      .get()
    const byMonth: Record<string, Record<string, unknown>> = {}
    for (const docSnap of snap.docs) {
      const data = docSnap.data()
      const month = typeof data.month === 'string' ? data.month : docSnap.id.split('_')[0]
      if (!months.includes(month)) continue
      byMonth[month] = sumCounterTrees(byMonth[month] ?? {}, data)
    }
    remember(appCache, key, { at: Date.now(), months: byMonth })
    res.json({ months: byMonth })
  } catch (error) {
    console.error('company reports app error:', error)
    res.status(500).json({ error: 'No se pudo cargar el informe de la app.' })
  }
})

router.get('/:companyId/reports/reservations/summary', async (req: Request<Record<string, string>>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const period = parsePeriod(req.query)
    if (!period) {
      res.status(400).json({ error: 'Periodo no válido.' })
      return
    }
    const key = `${companyId}:${period.key}`
    const hit = summaryCache.get(key)
    if (hit && Date.now() - hit.at < CACHE_MS && req.query.fresh !== '1') {
      res.json({ summary: hit.summary })
      return
    }
    const summary = await summarizePeriod(companyId, period)
    remember(summaryCache, key, { at: Date.now(), summary })
    res.json({ summary })
  } catch (error) {
    console.error('company reports summary error:', error)
    res.status(500).json({ error: 'No se pudo cargar la comparación.' })
  }
})

/** «Lo que Lunelia te ha traído» del mes (por defecto, el que va en curso). */
const impactCache = new Map<string, { at: number; impact: unknown }>()
router.get('/:companyId/reports/impact', async (req: Request<Record<string, string>>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const current = currentMadridMonth()
    const year = req.query.year === undefined ? current.year : Number(req.query.year)
    const month = req.query.month === undefined ? current.month : Number(req.query.month)
    if (!Number.isInteger(year) || year < 2020 || year > current.year + 1 || !Number.isInteger(month) || month < 1 || month > 12) {
      res.status(400).json({ error: 'Mes no válido.' })
      return
    }
    const key = `${companyId}:${year}-${month}`
    const hit = impactCache.get(key)
    if (hit && Date.now() - hit.at < CACHE_MS) {
      res.json({ impact: hit.impact })
      return
    }
    const impact = await computeMonthlyImpact(companyId, year, month)
    remember(impactCache, key, { at: Date.now(), impact })
    res.json({ impact })
  } catch (error) {
    console.error('company reports impact error:', error)
    res.status(500).json({ error: 'No se pudo cargar el resumen del mes.' })
  }
})

export default router
