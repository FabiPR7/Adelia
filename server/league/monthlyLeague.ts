/**
 * Liga Lunelia: cada mes los restaurantes compiten en cuatro clasificaciones
 * (por ciudad y en toda España). Se calcula a partir de los datos reales del
 * mes y se guarda un rato en memoria; los meses cerrados se guardan en
 * `leagueResults/{AAAA-MM}` para los trofeos.
 */
import { Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { getCompanyLevelForXp } from '../gamification/companyCatalog.ts'
import { CHAMPION_MIN_RESTAURANTS, championRewardMessage, grantLeaguePlanReward, planDiscountForRank, type PlanDiscountTier } from './championRewards.ts'
import { publicCardFrame, type CardFrameId } from './cardFrames.ts'
import { loadCustomerTrust, loadOwners, trustedReservations } from '../trust/visitTrust.ts'
import { activeFraudBan } from '../trust/fraudSignals.ts'
import { ledgerReady, loadMonthSummaries, refreshMonthSummary } from '../stats/companyLedger.ts'
import { ensureBusinessRules, getBusinessRules } from '../config/businessRules.ts'

export type LeagueId = 'reservations' | 'promotions' | 'rating' | 'rising'

export const LEAGUES: Array<{ id: LeagueId; name: string; rule: string; unit: string }> = [
  { id: 'reservations', name: 'Más reservas', rule: 'Reservas marcadas como «asistió» este mes', unit: 'asistencias' },
  { id: 'promotions', name: 'Más promos', rule: 'Premios canjeados con PIN este mes', unit: 'premios' },
  { id: 'rating', name: 'Mejor valorado', rule: 'Media de las reseñas del mes por cuántas hay (mínimo 5)', unit: 'puntos' },
  { id: 'rising', name: 'Revelación', rule: 'Lo que más crece frente al mes anterior, o el mejor local nuevo', unit: 'asistencias' },
]

/** Para que nadie infle la liga con reservas de una misma cuenta. */
const MIN_REVIEWS_FOR_RATING = 5
const MIN_VISITS_FOR_RISING = 5
// La liga del mes en curso se recalcula como mucho cada 30 min.
const CACHE_MS = 30 * 60 * 1000
const TIME_ZONE = 'Europe/Madrid'

export interface LeagueRestaurant {
  companyId: string
  name: string
  slug: string
  municipality: string
  municipalityKey: string
  photoUrl: string
  level: number
  levelTitle: string
  isNew: boolean
  /** Marco de colección que eligió el local (sin validar el de campeón). */
  cardFrame?: string
}

export interface LeagueEntry extends LeagueRestaurant {
  rank: number
  score: number
  /** Texto corto del valor: «94», «4,6 ★ · 12». */
  display: string
  /** Desempate: menos faltas mejor. */
  noShows: number
}

export interface LeagueBoard {
  id: LeagueId
  name: string
  rule: string
  unit: string
  entries: LeagueEntry[]
}

interface MonthData {
  month: string
  restaurants: Map<string, LeagueRestaurant>
  visits: Map<string, number>
  previousVisits: Map<string, number>
  noShows: Map<string, number>
  promotions: Map<string, number>
  ratings: Map<string, { sum: number; count: number }>
}

export function currentMonthKey(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit' }).formatToParts(now)
  const year = parts.find((part) => part.type === 'year')?.value ?? '1970'
  const month = parts.find((part) => part.type === 'month')?.value ?? '01'
  return `${year}-${month}`
}

export function isMonthKey(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
}

function shiftMonth(month: string, delta: number): string {
  const [year, mon] = month.split('-').map(Number)
  const date = new Date(Date.UTC(year, mon - 1 + delta, 1))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

/** Inicio del mes en Madrid (aprox. con el desfase del día 1, suficiente para agrupar). */
function monthStart(month: string): Date {
  const [year, mon] = month.split('-').map(Number)
  const utc = new Date(Date.UTC(year, mon - 1, 1, 0, 0, 0))
  const offsetPart = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, timeZoneName: 'shortOffset' })
    .formatToParts(utc).find((part) => part.type === 'timeZoneName')?.value ?? 'GMT+1'
  const hours = Number(offsetPart.replace('GMT', '') || 0)
  return new Date(utc.getTime() - hours * 60 * 60 * 1000)
}

function toMillis(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis()
  if (value && typeof value === 'object' && 'toMillis' in value && typeof (value as { toMillis: () => number }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis()
  }
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'string' || typeof value === 'number') {
    const ms = new Date(value).getTime()
    return Number.isNaN(ms) ? 0 : ms
  }
  return 0
}

function bump(map: Map<string, number>, key: string, by = 1) {
  map.set(key, (map.get(key) ?? 0) + by)
}

/**
 * Asistencias por local y faltas, pasadas por el filtro de confianza
 * (server/trust/visitTrust.ts): sin el dueño, sin cuentas falsas recién
 * creadas, con topes por persona y por reservas metidas a mano.
 */
async function countVisits(from: Date, to: Date) {
  const snap = await adminDb.collection('reservations')
    .where('startTime', '>=', Timestamp.fromDate(from))
    .where('startTime', '<', Timestamp.fromDate(to))
    .limit(20000)
    .get()
  const { kept } = await trustedReservations(snap.docs.map((doc) => ({ ...doc.data(), __id: doc.id })))
  const visits = new Map<string, number>()
  const noShows = new Map<string, number>()
  for (const data of kept) {
    const companyId = typeof data.companyId === 'string' ? data.companyId : ''
    if (!companyId) continue
    if (data.noShow === true) bump(noShows, companyId)
    else bump(visits, companyId)
  }
  return { visits, noShows }
}

/**
 * Datos de los locales para la liga (nombre, ciudad, nivel, marco, si es nuevo
 * o está en pausa). Cambian despacio: se leen como mucho cada hora.
 */
const META_CACHE_MS = 60 * 60_000
const LEAGUE_INDEX_FIELDS = ['companyId', 'deactivated', 'unclaimed', 'showcase', 'name', 'slug', 'municipality', 'municipalityKey', 'photoUrl', 'logoUrl']
let metaCache: { at: number; promise: Promise<LeagueMeta> } | null = null

interface LeagueMeta {
  index: FirebaseFirestore.QueryDocumentSnapshot[]
  xpByCompany: Map<string, number>
  frameByCompany: Map<string, string>
  paused: Set<string>
  companyMeta: Map<string, FirebaseFirestore.DocumentData>
}

function leagueMeta(): Promise<LeagueMeta> {
  if (metaCache && Date.now() - metaCache.at < META_CACHE_MS) return metaCache.promise
  const promise = (async () => {
    const [indexSnap, gamificationSnap, companiesSnap] = await Promise.all([
      // Solo los campos de la liga: cada ficha lleva cientos de palabras de búsqueda y,
      // leídas enteras, miles de locales no cabían en la memoria del servidor.
      adminDb.collection('restaurantIndex').select(...LEAGUE_INDEX_FIELDS).limit(20000).get(),
      adminDb.collection('companyGamification').select('xp', 'cardFrame', 'fraudBan').limit(20000).get(),
      adminDb.collection('companies').select('createdAt', 'deactivated').limit(20000).get(),
    ])
    const xpByCompany = new Map<string, number>()
    const frameByCompany = new Map<string, string>()
    const paused = new Set<string>()
    for (const doc of gamificationSnap.docs) {
      if (activeFraudBan(doc.data())) paused.add(doc.id)
      const xp = Number(doc.data().xp)
      xpByCompany.set(doc.id, Number.isFinite(xp) ? xp : 0)
      const frame = doc.data().cardFrame
      if (typeof frame === 'string' && frame) frameByCompany.set(doc.id, frame)
    }
    return {
      index: indexSnap.docs,
      xpByCompany,
      frameByCompany,
      paused,
      companyMeta: new Map(companiesSnap.docs.map((doc) => [doc.id, doc.data()])),
    }
  })()
  metaCache = { at: Date.now(), promise }
  promise.catch(() => { metaCache = null })
  return promise
}

/**
 * Con el libro de cuentas listo, la liga se cuenta con un resumen por local y
 * mes (server/stats/companyLedger.ts) en vez de leer todas las reservas, premios
 * y reseñas del mes de todos los locales.
 */
async function loadMonthDataFromLedger(month: string): Promise<MonthData> {
  const to = monthStart(shiftMonth(month, 1))
  const [meta, current, previous] = await Promise.all([
    leagueMeta(),
    loadMonthSummaries(month),
    loadMonthSummaries(shiftMonth(month, -1)),
  ])
  const newSince = to.getTime() - 75 * 24 * 60 * 60 * 1000
  const restaurants = new Map<string, LeagueRestaurant>()
  for (const doc of meta.index) {
    const data = doc.data()
    const companyId = String(data.companyId || doc.id)
    const companyData = meta.companyMeta.get(companyId)
    if (data.deactivated === true || data.unclaimed === true || data.showcase === true || companyData?.deactivated === true || !data.name) continue
    if (meta.paused.has(companyId)) continue
    const level = getCompanyLevelForXp(meta.xpByCompany.get(companyId) ?? 0)
    restaurants.set(companyId, {
      companyId,
      name: String(data.name),
      slug: String(data.slug ?? ''),
      municipality: String(data.municipality ?? ''),
      municipalityKey: String(data.municipalityKey ?? data.municipality ?? '').toLowerCase(),
      photoUrl: String(data.photoUrl ?? data.logoUrl ?? ''),
      level: level.level,
      levelTitle: level.title,
      isNew: toMillis(companyData?.createdAt) >= newSince,
      ...(meta.frameByCompany.has(companyId) ? { cardFrame: meta.frameByCompany.get(companyId) } : {}),
    })
  }
  const visits = new Map<string, number>()
  const noShows = new Map<string, number>()
  const promotions = new Map<string, number>()
  const ratings = new Map<string, { sum: number; count: number }>()
  for (const row of current) {
    if (row.visits) visits.set(row.companyId, row.visits)
    if (row.noShows) noShows.set(row.companyId, row.noShows)
    if (row.claims) promotions.set(row.companyId, row.claims)
    if (row.ratingCount) ratings.set(row.companyId, { sum: row.ratingSum, count: row.ratingCount })
  }
  const previousVisits = new Map<string, number>()
  for (const row of previous) if (row.visits) previousVisits.set(row.companyId, row.visits)
  return { month, restaurants, visits, previousVisits, noShows, promotions, ratings }
}

async function loadMonthData(month: string): Promise<MonthData> {
  if (await ledgerReady()) return loadMonthDataFromLedger(month)
  return loadMonthDataFromReservations(month)
}

async function loadMonthDataFromReservations(month: string): Promise<MonthData> {
  const from = monthStart(month)
  const to = monthStart(shiftMonth(month, 1))
  const previousFrom = monthStart(shiftMonth(month, -1))

  const [indexSnap, gamificationSnap, companiesSnap, current, previous, claimsSnap, reviewsSnap] = await Promise.all([
    adminDb.collection('restaurantIndex').select(...LEAGUE_INDEX_FIELDS).limit(5000).get(),
    adminDb.collection('companyGamification').select('xp', 'cardFrame', 'fraudBan').limit(5000).get(),
    adminDb.collection('companies').select('createdAt', 'deactivated').limit(5000).get(),
    countVisits(from, to),
    countVisits(previousFrom, from),
    // claimedAt se guarda como texto ISO: el rango se compara como texto.
    adminDb.collection('promotionClaims')
      .where('claimedAt', '>=', from.toISOString())
      .where('claimedAt', '<', to.toISOString())
      .limit(20000)
      .get(),
    adminDb.collection('reviewIndex')
      .where('createdAt', '>=', Timestamp.fromDate(from))
      .where('createdAt', '<', Timestamp.fromDate(to))
      .limit(20000)
      .get(),
  ])

  const xpByCompany = new Map<string, number>()
  const frameByCompany = new Map<string, string>()
  const paused = new Set<string>()
  for (const doc of gamificationSnap.docs) {
    if (activeFraudBan(doc.data())) paused.add(doc.id)
    const xp = Number(doc.data().xp)
    xpByCompany.set(doc.id, Number.isFinite(xp) ? xp : 0)
    const frame = doc.data().cardFrame
    if (typeof frame === 'string' && frame) frameByCompany.set(doc.id, frame)
  }
  const companyMeta = new Map(companiesSnap.docs.map((doc) => [doc.id, doc.data()]))
  const newSince = to.getTime() - 75 * 24 * 60 * 60 * 1000

  const restaurants = new Map<string, LeagueRestaurant>()
  for (const doc of indexSnap.docs) {
    const data = doc.data()
    const companyId = String(data.companyId || doc.id)
    const meta = companyMeta.get(companyId)
    if (data.deactivated === true || data.unclaimed === true || data.showcase === true || meta?.deactivated === true || !data.name) continue
    // Compite en pausa por trampa: fuera de la liga mientras dure.
    if (paused.has(companyId)) continue
    const level = getCompanyLevelForXp(xpByCompany.get(companyId) ?? 0)
    restaurants.set(companyId, {
      companyId,
      name: String(data.name),
      slug: String(data.slug ?? ''),
      municipality: String(data.municipality ?? ''),
      municipalityKey: String(data.municipalityKey ?? data.municipality ?? '').toLowerCase(),
      photoUrl: String(data.photoUrl ?? data.logoUrl ?? ''),
      level: level.level,
      levelTitle: level.title,
      isNew: toMillis(meta?.createdAt) >= newSince,
      ...(frameByCompany.has(companyId) ? { cardFrame: frameByCompany.get(companyId) } : {}),
    })
  }

  // Premios canjeados y reseñas: sin el dueño ni cuentas falsas, y como mucho
  // 4 premios al mes por cliente en el mismo local (server/trust/visitTrust.ts).
  const reviewAuthor = (doc: FirebaseFirestore.QueryDocumentSnapshot) =>
    String(doc.data().customerUid || doc.id.split('_').slice(1).join('_') || '')
  const [owners, trust] = await Promise.all([
    loadOwners([...claimsSnap.docs, ...reviewsSnap.docs].map((doc) => String(doc.data().companyId ?? ''))),
    loadCustomerTrust([
      ...claimsSnap.docs.map((doc) => String(doc.data().customerUid ?? '')),
      ...reviewsSnap.docs.map(reviewAuthor),
    ]),
  ])
  const countsFor = (companyId: string, uid: string) =>
    Boolean(uid) && owners.get(companyId)?.ownerUid !== uid && trust.get(uid)?.trusted === true

  const promotions = new Map<string, number>()
  const claimsPerCustomer = new Map<string, number>()
  for (const doc of claimsSnap.docs) {
    const companyId = String(doc.data().companyId ?? '')
    const uid = String(doc.data().customerUid ?? '')
    if (!companyId || !countsFor(companyId, uid)) continue
    const key = `${companyId}|${uid}`
    if ((claimsPerCustomer.get(key) ?? 0) >= 4) continue
    claimsPerCustomer.set(key, (claimsPerCustomer.get(key) ?? 0) + 1)
    bump(promotions, companyId)
  }

  const ratings = new Map<string, { sum: number; count: number }>()
  for (const doc of reviewsSnap.docs) {
    const data = doc.data()
    const companyId = String(data.companyId ?? '')
    const rating = Number(data.rating)
    if (!companyId || !Number.isFinite(rating)) continue
    if (!countsFor(companyId, reviewAuthor(doc))) continue
    const current = ratings.get(companyId) ?? { sum: 0, count: 0 }
    current.sum += rating
    current.count += 1
    ratings.set(companyId, current)
  }

  return {
    month,
    restaurants,
    visits: current.visits,
    previousVisits: previous.visits,
    noShows: current.noShows,
    promotions,
    ratings,
  }
}

const cache = new Map<string, { at: number; promise: Promise<MonthData> }>()

/**
 * El mes se cierra de madrugada, no a las 00:00: así entran las cenas del último día.
 * Lo cierra la tarea de las 4:00; si fallara, la primera visita a partir de las 6:00.
 */
const CLOSE_GRACE_MS = 6 * 60 * 60 * 1000

/** Desde cuándo los datos de un mes ya no cambian. */
function monthFinalAt(month: string): number {
  return monthStart(shiftMonth(month, 1)).getTime() + CLOSE_GRACE_MS
}

function monthData(month: string): Promise<MonthData> {
  const hit = cache.get(month)
  // Solo es definitiva una copia leída con el mes ya cerrado: antes valía cualquiera, y el
  // día 1 se repartían los premios con lo que hubiera en memoria del último día del mes.
  const isFinal = hit !== undefined && hit.at >= monthFinalAt(month)
  if (hit && (isFinal || Date.now() - hit.at < CACHE_MS)) return hit.promise
  const promise = loadMonthData(month)
  cache.set(month, { at: Date.now(), promise })
  promise.catch(() => cache.delete(month))
  return promise
}

function formatNumber(value: number, decimals = 0): string {
  return value.toLocaleString('es-ES', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
}

function rankEntries(rows: Array<{ restaurant: LeagueRestaurant; score: number; display: string; noShows: number }>): LeagueEntry[] {
  return rows
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || a.noShows - b.noShows || a.restaurant.name.localeCompare(b.restaurant.name, 'es'))
    .map((row, index) => ({ ...row.restaurant, rank: index + 1, score: row.score, display: row.display, noShows: row.noShows }))
}

/** Las cuatro clasificaciones de un mes, para una ciudad (clave normalizada) o para toda España (null). */
export async function computeLeague(month: string, municipalityKey: string | null): Promise<LeagueBoard[]> {
  const data = await monthData(month)
  const inScope = [...data.restaurants.values()].filter(
    (restaurant) => !municipalityKey || restaurant.municipalityKey === municipalityKey,
  )
  const noShows = (id: string) => data.noShows.get(id) ?? 0

  const boards: Record<LeagueId, LeagueEntry[]> = {
    reservations: rankEntries(inScope.map((restaurant) => {
      const visits = data.visits.get(restaurant.companyId) ?? 0
      return { restaurant, score: visits, display: formatNumber(visits), noShows: noShows(restaurant.companyId) }
    })),
    promotions: rankEntries(inScope.map((restaurant) => {
      const claims = data.promotions.get(restaurant.companyId) ?? 0
      return { restaurant, score: claims, display: formatNumber(claims), noShows: noShows(restaurant.companyId) }
    })),
    rating: rankEntries(inScope.map((restaurant) => {
      const rating = data.ratings.get(restaurant.companyId)
      if (!rating || rating.count < MIN_REVIEWS_FOR_RATING) {
        return { restaurant, score: 0, display: '', noShows: 0 }
      }
      const average = rating.sum / rating.count
      // La media pesa más, pero con más reseñas se gana confianza (log suave).
      const score = Math.round(average * Math.log2(rating.count + 1) * 100) / 100
      return { restaurant, score, display: `${formatNumber(average, 1)} ★ · ${rating.count}`, noShows: noShows(restaurant.companyId) }
    })),
    rising: rankEntries(inScope.map((restaurant) => {
      const now = data.visits.get(restaurant.companyId) ?? 0
      const before = data.previousVisits.get(restaurant.companyId) ?? 0
      if (now < MIN_VISITS_FOR_RISING) return { restaurant, score: 0, display: '', noShows: 0 }
      if (restaurant.isNew || before === 0) {
        return { restaurant, score: now, display: `${formatNumber(now)} · nuevo`, noShows: noShows(restaurant.companyId) }
      }
      const growth = now - before
      if (growth <= 0) return { restaurant, score: 0, display: '', noShows: 0 }
      const percent = Math.round((growth / before) * 100)
      return { restaurant, score: growth, display: `+${formatNumber(percent)} %`, noShows: noShows(restaurant.companyId) }
    })),
  }

  return LEAGUES.map((league) => ({ ...league, entries: boards[league.id] }))
}

/** Niveles agrupados en rangos de prestigio (se ven en la ficha y en Compite). */
export function prestigeForLevel(level: number): { id: 'bronze' | 'silver' | 'gold' | 'diamond'; label: string } {
  if (level >= 9) return { id: 'diamond', label: 'Diamante' }
  if (level >= 7) return { id: 'gold', label: 'Oro' }
  if (level >= 4) return { id: 'silver', label: 'Plata' }
  return { id: 'bronze', label: 'Bronce' }
}

export function previousMonthKey(month: string): string {
  return shiftMonth(month, -1)
}

/**
 * Podio de un mes ya cerrado, guardado una vez para los trofeos. Si aún no
 * existe, se calcula y se guarda (por ciudad y en España, top 3 de cada liga).
 */
/** Los resultados de un mes cerrado ya no cambian: se leen una vez por servidor. */
const closedResultsCache = new Map<string, Record<string, unknown>>()

const closing = new Map<string, Promise<Record<string, unknown> | null>>()

/** Resultados de un mes cerrado. `closeNow`: ciérralo ya, sin esperar a las 6:00 (tarea nocturna). */
export async function closedMonthResults(month: string, options: { closeNow?: boolean } = {}): Promise<Record<string, unknown> | null> {
  if (!isMonthKey(month) || month >= currentMonthKey()) return null
  const cached = closedResultsCache.get(month)
  if (cached) return cached
  const ref = adminDb.collection('leagueResults').doc(month)
  const existing = await ref.get()
  if (existing.exists) {
    const saved = existing.data() ?? null
    if (saved) closedResultsCache.set(month, saved)
    return saved
  }
  if (!options.closeNow && Date.now() < monthFinalAt(month)) return null
  // Varias visitas a la vez esperan al mismo cierre.
  let running = closing.get(month)
  if (!running) {
    running = closeMonth(month, ref).finally(() => closing.delete(month))
    closing.set(month, running)
  }
  return running
}

/** Pone al día el resumen de cada local con movimiento ese mes (reservas ya pasadas incluidas). */
async function refreshSummaries(month: string): Promise<void> {
  if (!(await ledgerReady())) return
  const ids = [...new Set((await loadMonthSummaries(month)).map((row) => row.companyId).filter(Boolean))]
  for (let i = 0; i < ids.length; i += 25) {
    await Promise.all(ids.slice(i, i + 25).map((id) => refreshMonthSummary(id, month)))
  }
}

async function closeMonth(month: string, ref: FirebaseFirestore.DocumentReference): Promise<Record<string, unknown> | null> {
  // El mes que acaba de cerrar da premios: se cuenta de nuevo, nunca con lo guardado en memoria.
  if (month === previousMonthKey(currentMonthKey())) await refreshSummaries(month)
  cache.delete(month)
  const data = await monthData(month)
  const cities = [...new Set([...data.restaurants.values()].map((restaurant) => restaurant.municipalityKey).filter(Boolean))]
  const podium = (boards: LeagueBoard[]) => Object.fromEntries(
    boards.map((board) => [board.id, board.entries.slice(0, 3).map((entry) => ({
      companyId: entry.companyId, name: entry.name, rank: entry.rank, display: entry.display,
      // Cuántos locales había en esa liga: con muy pocos, el podio no da trofeo.
      total: board.entries.length,
    }))]),
  )
  const byCity: Record<string, unknown> = {}
  const cityBoards: LeagueBoard[][] = []
  for (const city of cities) {
    const boards = await computeLeague(month, city)
    cityBoards.push(boards)
    byCity[city] = podium(boards)
  }
  const result = { month, spain: podium(await computeLeague(month, null)), byCity, savedAt: Timestamp.now() }
  try {
    // create() falla si otro proceso ya lo guardó: así los premios se dan una sola vez.
    await ref.create(result)
  } catch {
    const again = await ref.get()
    return again.data() ?? result
  }
  // Solo el mes que acaba de cerrar da premios: un mes antiguo que se guarda tarde
  // (por ejemplo al consultarlo por primera vez) solo deja trofeos.
  if (month === previousMonthKey(currentMonthKey())) {
    await awardLeaguePrizes(month, cityBoards).catch((error) => console.error('league prizes error:', error))
  }
  return result
}

/**
 * ¿Cuenta este puesto del podio guardado? Una liga con menos locales que el mínimo de
 * premios (el mismo que para los XP) no da trofeo: antes un local solo en su ciudad
 * era 1.º cada mes y se llevaba trofeos, marcos e insignias de podio sin competir.
 * Los meses guardados antes de apuntar el total se quedan como estaban.
 */
export function podiumRowCounts(row: unknown, minRestaurants: number): boolean {
  if (!row || typeof row !== 'object') return false
  const total = (row as { total?: unknown }).total
  return typeof total !== 'number' || total >= minRestaurants
}

/**
 * Trofeos de un local en los últimos 12 meses cerrados (los guardados). Antes eran 6:
 * un trofeo puesto en la vitrina desaparecía solo a los seis meses.
 */
export async function trophiesForCompany(companyId: string, months = 12): Promise<Array<{ month: string; league: LeagueId; rank: number; scope: 'city' | 'spain' }>> {
  const current = currentMonthKey()
  const { minRestaurants } = await leaguePrizeRules()
  const keys = Array.from({ length: months }, (_, index) => shiftMonth(current, -(index + 1)))
  const trophies: Array<{ month: string; league: LeagueId; rank: number; scope: 'city' | 'spain' }> = []
  for (const month of keys) {
    const result = await closedMonthResults(month).catch(() => null)
    if (!result) continue
    const scan = (podium: unknown, scope: 'city' | 'spain') => {
      if (!podium || typeof podium !== 'object') return
      for (const [league, rows] of Object.entries(podium as Record<string, unknown>)) {
        for (const row of Array.isArray(rows) ? rows : []) {
          if (podiumRowCounts(row, minRestaurants) && (row as { companyId?: string }).companyId === companyId) {
            trophies.push({ month, league: league as LeagueId, rank: Number((row as { rank?: number }).rank) || 0, scope })
          }
        }
      }
    }
    scan(result.spain, 'spain')
    for (const podium of Object.values((result.byCity as Record<string, unknown>) ?? {})) scan(podium, 'city')
  }
  return trophies
}

/** Todos los locales activos con su nivel (para «Casas ilustres», tengan o no actividad este mes). */
export async function leagueRestaurants(month: string, municipalityKey: string | null): Promise<LeagueRestaurant[]> {
  const data = await monthData(month)
  return [...data.restaurants.values()].filter(
    (restaurant) => !municipalityKey || restaurant.municipalityKey === municipalityKey,
  )
}

/** Premios de la liga (en la base de datos: appConfig/businessRules). */
export async function leaguePrizeRules(): Promise<{ xp: number[]; top10Xp: number; minRestaurants: number; championMinRestaurants: number; planDiscountTiers: PlanDiscountTier[] }> {
  await ensureBusinessRules()
  const rules = getBusinessRules()
  return {
    xp: rules.leaguePrizeXp,
    top10Xp: rules.leagueTop10Xp,
    minRestaurants: rules.leaguePrizeMinRestaurants,
    championMinRestaurants: CHAMPION_MIN_RESTAURANTS,
    planDiscountTiers: rules.leaguePlanDiscountTiers,
  }
}

/**
 * XP de premio por la liga de su ciudad y aviso al restaurante (solo al guardar el mes).
 * Una liga con menos locales que el mínimo no da XP: antes un local solo en su ciudad
 * era 1.º en todas cada mes (+500 XP en cada una) sin competir con nadie.
 */
async function awardLeaguePrizes(month: string, cityBoards: LeagueBoard[][]): Promise<void> {
  const prizes = await leaguePrizeRules()
  const totals = new Map<string, { xp: number; lines: string[] }>()
  for (const boards of cityBoards) {
    for (const board of boards) {
      if (board.entries.length < prizes.minRestaurants) continue
      for (const entry of board.entries.slice(0, 10)) {
        const xp = prizes.xp[entry.rank - 1] ?? prizes.top10Xp
        const current = totals.get(entry.companyId) ?? { xp: 0, lines: [] }
        current.xp += xp
        current.lines.push(`${entry.rank}.º en «${board.name}»`)
        totals.set(entry.companyId, current)
      }
    }
  }
  // Campeón de cada ciudad (1.º en reservas con rivales suficientes): borde de fuego y prioridad.
  // Premio en el plan por puesto en «Más reservas» (1-3: mes gratis, 4-8: 50 %, 9-18: 25 %).
  const champions = new Map<string, string>()
  const planPrizes = new Map<string, { city: string; rank: number; percent: number }>()
  for (const boards of cityBoards) {
    const main = boards.find((board) => board.id === 'reservations')
    if (!main) continue
    const winner = main.entries[0]
    if (winner && winner.rank === 1 && main.entries.length >= CHAMPION_MIN_RESTAURANTS) {
      champions.set(winner.companyId, winner.municipality)
    }
    for (const entry of main.entries) {
      const percent = planDiscountForRank(entry.rank, main.entries.length, prizes.planDiscountTiers)
      if (percent > 0 && !planPrizes.has(entry.companyId)) {
        planPrizes.set(entry.companyId, { city: entry.municipality, rank: entry.rank, percent })
      }
    }
  }
  // Quien gana descuento sin estar en ningún Top 10 con XP también recibe el aviso.
  for (const [companyId, planPrize] of planPrizes) {
    if (!totals.has(companyId)) totals.set(companyId, { xp: 0, lines: [`${planPrize.rank}.º en «Más reservas»`] })
  }
  const { createCompanyNotification } = await import('../notifications/companyNotifications.ts')
  const [year, mon] = month.split('-').map(Number)
  const monthName = new Date(Date.UTC(year, mon - 1, 15)).toLocaleDateString('es-ES', { month: 'long', timeZone: TIME_ZONE })
  for (const [companyId, prize] of totals) {
    const ref = adminDb.collection('companyGamification').doc(companyId)
    if (prize.xp > 0) await adminDb.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref)
      const data = snap.data() ?? {}
      const state = (data.state && typeof data.state === 'object' ? data.state : {}) as Record<string, unknown>
      const stateXp = Number(state.xp) || 0
      transaction.set(ref, {
        xp: (Number(data.xp) || stateXp) + prize.xp,
        state: { ...state, xp: stateXp + prize.xp },
        updatedAt: Timestamp.now(),
      }, { merge: true })
    })
    const championCity = champions.get(companyId)
    let championText = ''
    if (championCity !== undefined) {
      championText = ` ¡Eres el campeón de ${championCity || 'tu ciudad'}! Tu tarjeta lleva este mes el borde de Campeón.`
    }
    const planPrize = planPrizes.get(companyId)
    if (planPrize) {
      const result = await grantLeaguePlanReward(companyId, month, planPrize.city, planPrize.rank, planPrize.percent)
        .catch(() => ({ status: 'error' as const, percent: planPrize.percent }))
      const message = championRewardMessage(result)
      if (message) championText += ` ${message}`
    }
    await createCompanyNotification(companyId, {
      type: 'league_result',
      title: championCity !== undefined
        ? `¡Campeón de ${monthName}! +${prize.xp} XP`
        : prize.xp > 0 ? `Liga de ${monthName}: +${prize.xp} XP` : `Liga de ${monthName}: premio en tu plan`,
      body: `${prize.lines.join(' · ')}.${prize.xp > 0 ? ' Tus trofeos ya se ven en tu ficha.' : ''}${championText}`,
      icon: '🏆',
      actionTab: 'compite-ranking',
      actionLabel: 'Ver la liga',
      dedupeKey: `league-${month}`,
    }).catch(() => undefined)
  }
}

export interface DiscoveryBoost {
  level: number
  /** En el Top 10 de su ciudad en alguna liga, este mes o el anterior. */
  top10: boolean
  /** 1.º de su ciudad en alguna liga el mes pasado: lleva el borde de Campeón todo este mes. */
  champion: boolean
  /** Marco que eligió el local (ya validado: el de campeón solo si lo es). */
  cardFrame: CardFrameId | null
  /** Asistencias que cuentan (las de la liga «Más reservas») este mes y el anterior: para «Lo más pedido». */
  bookings: number
}

let boostCache: { at: number; promise: Promise<Map<string, DiscoveryBoost>> } | null = null

async function loadDiscoveryBoosts(): Promise<Map<string, DiscoveryBoost>> {
  const month = currentMonthKey()
  const data = await monthData(month)
  const boosts = new Map<string, DiscoveryBoost>()
  const cities = new Set<string>()
  for (const restaurant of data.restaurants.values()) {
    boosts.set(restaurant.companyId, { level: restaurant.level, top10: false, champion: false, cardFrame: null, bookings: 0 })
    if (restaurant.municipalityKey) cities.add(restaurant.municipalityKey)
  }
  const previous = previousMonthKey(month)
  for (const key of [month, previous]) {
    for (const city of cities) {
      const boards = await computeLeague(key, city)
      for (const board of boards) {
        // Campeón: 1.º en «Más reservas» de su ciudad el mes pasado con rivales de verdad
        // (como el mes gratis). Antes bastaba ser 1.º en cualquier liga, aunque fuera solo.
        if (key === previous && board.id === 'reservations' && board.entries.length >= CHAMPION_MIN_RESTAURANTS) {
          const boost = boosts.get(board.entries[0].companyId)
          if (boost) boost.champion = true
        }
        if (board.id === 'reservations') {
          for (const entry of board.entries) {
            const boost = boosts.get(entry.companyId)
            if (boost) boost.bookings += entry.score
          }
        }
        for (const entry of board.entries) {
          if (entry.rank > 10) break
          const boost = boosts.get(entry.companyId)
          if (boost) boost.top10 = true
        }
      }
    }
  }
  for (const restaurant of data.restaurants.values()) {
    const boost = boosts.get(restaurant.companyId)
    if (boost) boost.cardFrame = publicCardFrame(restaurant.cardFrame, boost.champion)
  }
  return boosts
}

/** Nivel y Top 10 de cada restaurante, para dar ventaja en las búsquedas. Caché de 10 min. */
export function discoveryBoosts(): Promise<Map<string, DiscoveryBoost>> {
  if (!boostCache || Date.now() - boostCache.at > CACHE_MS) {
    const promise = loadDiscoveryBoosts()
    boostCache = { at: Date.now(), promise }
    promise.catch(() => { boostCache = null })
  }
  return boostCache.promise
}

/**
 * Ventaja en las búsquedas (va después de los patrocinados, que siempre se
 * marcan): 3 Diamante (cabeza de Explorar), 2 Oro (prioridad), 1 Plata o Top 10
 * de su ciudad (más arriba), 0 el resto.
 */
export function discoveryBoostTier(boost: DiscoveryBoost | undefined): number {
  if (!boost) return 0
  if (boost.level >= 9) return 3
  // El campeón del mes pasado sale con prioridad durante su mes.
  if (boost.champion) return 2
  if (boost.level >= 7) return 2
  return boost.level >= 4 || boost.top10 ? 1 : 0
}
