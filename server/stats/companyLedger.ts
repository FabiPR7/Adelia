/**
 * Libro de cuentas de cada restaurante: una copia compacta de sus reservas,
 * reseñas y premios canjeados, para no leer miles de documentos cada vez.
 *
 *  - `ledgerParts/{companyId}_{yyyy-mm}-{a|b}`: lo de cada quincena (a = días
 *    1-15, b = 16-fin), en mapas por id. Lo mantienen los triggers de
 *    functions/src/ledgerTriggers.ts cada vez que cambia algo, sin leer nada.
 *  - `ledgerMonths/{companyId}_{yyyy-mm}`: el resumen del mes para la liga
 *    (asistencias, faltas, premios y notas que cuentan), con los datos del
 *    local que enseña la liga. Se recalcula con las dos quincenas del mes.
 *
 * Insignias, logros y marcos se calculan con las quincenas (unas 24 al año) en
 * vez de con todo el historial, y con las mismas reglas de juego limpio de
 * server/trust/visitTrust.ts: el resultado es el mismo.
 *
 * `ledgerConfig/status.ready` lo pone el programa de puesta al día
 * (scripts/backfill-ledger.ts) cuando todos los locales tienen su libro; hasta
 * entonces se sigue leyendo como antes.
 */
import { FieldPath, FieldValue, Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { loadCustomerTrust, loadOwners, normalizeEmail, normalizePhone, trustedReservations } from '../trust/visitTrust.ts'

export const LEDGER_PARTS = 'ledgerParts'
export const LEDGER_MONTHS = 'ledgerMonths'
const LEDGER_CONFIG = adminDb.collection('ledgerConfig').doc('status')

// ---------- Fechas en hora de Madrid ----------

const MADRID_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' })

export function toMillis(value: unknown): number {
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

/** «2026-11-a» (días 1-15) o «2026-11-b» (16 al final), en hora de Madrid. */
export function ledgerHalf(ms: number): string {
  const day = MADRID_DAY.format(new Date(ms))
  return `${day.slice(0, 7)}-${Number(day.slice(8, 10)) <= 15 ? 'a' : 'b'}`
}

const partId = (companyId: string, half: string) => `${companyId}_${half}`
const monthId = (companyId: string, month: string) => `${companyId}_${month}`

// ---------- Entradas compactas ----------

type Kind = 'res' | 'rev' | 'clm'

export interface ReservationEntry { t: number; s: string; ns: 0 | 1; p: number; u: string; e: string; ph: string; src: string; n: string }
export interface ReviewEntry { t: number; r: number; u: string; rid: string; rt: number; rx: 0 | 1; ph: 0 | 1 }
export interface ClaimEntry { t: number; u: string }

export function reservationEntry(data: FirebaseFirestore.DocumentData): ReservationEntry | null {
  const t = toMillis(data.startTime)
  if (!t) return null
  return {
    t,
    s: String(data.status ?? ''),
    ns: data.noShow === true ? 1 : 0,
    p: typeof data.pax === 'number' ? data.pax : 0,
    u: typeof data.customerUid === 'string' ? data.customerUid : '',
    e: normalizeEmail(data.clientEmail),
    ph: normalizePhone(data.clientPhone),
    src: typeof data.source === 'string' ? data.source : '',
    n: typeof data.clientName === 'string' ? data.clientName.slice(0, 60) : '',
  }
}

export function reviewEntry(id: string, data: FirebaseFirestore.DocumentData): ReviewEntry | null {
  const t = toMillis(data.createdAt)
  if (!t) return null
  const reply = data.ownerReply && typeof data.ownerReply === 'object' ? data.ownerReply as Record<string, unknown> : null
  const replied = Boolean(reply && typeof reply.text === 'string' && reply.text.trim())
  return {
    t,
    r: Number(data.rating) || 0,
    u: typeof data.customerUid === 'string' && data.customerUid ? data.customerUid : id,
    rid: typeof data.reservationId === 'string' ? data.reservationId : '',
    rt: replied ? toMillis(reply?.createdAt) : 0,
    rx: replied ? 1 : 0,
    ph: data.hasPhoto === true ? 1 : 0,
  }
}

export function claimEntry(data: FirebaseFirestore.DocumentData): ClaimEntry | null {
  const t = toMillis(data.claimedAt)
  if (!t) return null
  return { t, u: typeof data.customerUid === 'string' ? data.customerUid : '' }
}

// ---------- Escribir (triggers) ----------

/**
 * Pone, cambia o quita una entrada de su quincena. Si cambió de fecha, se quita
 * de la quincena vieja. Devuelve los meses tocados (para su resumen).
 */
export async function writeLedgerEntry(
  companyId: string,
  kind: Kind,
  id: string,
  before: { t: number } | null,
  after: (ReservationEntry | ReviewEntry | ClaimEntry) | null,
): Promise<string[]> {
  if (!companyId || !id) return []
  const months = new Set<string>()
  const oldHalf = before ? ledgerHalf(before.t) : null
  const newHalf = after ? ledgerHalf(after.t) : null
  const field = new FieldPath(kind, id)
  if (oldHalf && oldHalf !== newHalf) {
    const ref = adminDb.collection(LEDGER_PARTS).doc(partId(companyId, oldHalf))
    await ref.update(field, FieldValue.delete()).catch(() => undefined)
    months.add(oldHalf.slice(0, 7))
  }
  if (after && newHalf) {
    const ref = adminDb.collection(LEDGER_PARTS).doc(partId(companyId, newHalf))
    await ref.set(
      { companyId, half: newHalf, month: newHalf.slice(0, 7), [kind]: { [id]: after } },
      { mergeFields: ['companyId', 'half', 'month', field] },
    )
    months.add(newHalf.slice(0, 7))
  }
  return [...months]
}

// ---------- Leer ----------

export interface LedgerPart {
  half: string
  res: Record<string, ReservationEntry>
  rev: Record<string, ReviewEntry>
  clm: Record<string, ClaimEntry>
}

function readPart(data: FirebaseFirestore.DocumentData | undefined): LedgerPart | null {
  if (!data) return null
  return {
    half: String(data.half ?? ''),
    res: (data.res ?? {}) as Record<string, ReservationEntry>,
    rev: (data.rev ?? {}) as Record<string, ReviewEntry>,
    clm: (data.clm ?? {}) as Record<string, ClaimEntry>,
  }
}

/** Todas las quincenas de un local (unas 24 al año). */
export async function loadLedgerParts(companyId: string): Promise<LedgerPart[]> {
  const snap = await adminDb.collection(LEDGER_PARTS).where('companyId', '==', companyId).get()
  return snap.docs.map((doc) => readPart(doc.data())).filter((part): part is LedgerPart => part !== null)
}

/** Las dos quincenas de un mes. */
async function loadMonthParts(companyId: string, month: string): Promise<LedgerPart[]> {
  const refs = ['a', 'b'].map((half) => adminDb.collection(LEDGER_PARTS).doc(partId(companyId, `${month}-${half}`)))
  const snaps = await adminDb.getAll(...refs)
  return snaps.map((snap) => readPart(snap.data())).filter((part): part is LedgerPart => part !== null)
}

/** Las reservas como documentos de Firestore (lo que esperan los filtros y las insignias). */
export function expandReservations(companyId: string, parts: LedgerPart[]): Array<FirebaseFirestore.DocumentData & { __id: string }> {
  return parts.flatMap((part) => Object.entries(part.res).map(([id, entry]) => ({
    __id: id,
    companyId,
    startTime: Timestamp.fromMillis(entry.t),
    status: entry.s,
    noShow: entry.ns === 1,
    pax: entry.p,
    ...(entry.u ? { customerUid: entry.u } : {}),
    clientEmail: entry.e,
    clientPhone: entry.ph,
    clientName: entry.n ?? '',
    ...(entry.src ? { source: entry.src } : {}),
  })))
}

export function expandReviews(parts: LedgerPart[]): Array<FirebaseFirestore.DocumentData & { __id: string }> {
  return parts.flatMap((part) => Object.entries(part.rev).map(([id, entry]) => ({
    __id: id,
    customerUid: entry.u,
    rating: entry.r,
    createdAt: Timestamp.fromMillis(entry.t),
    reservationId: entry.rid,
    hasPhoto: entry.ph === 1,
    ...(entry.rx ? { ownerReply: { text: '✓', createdAt: entry.rt ? Timestamp.fromMillis(entry.rt) : null } } : {}),
  })))
}

let readyCache: { at: number; ready: boolean } | null = null

/** Si todos los locales ya tienen su libro (lo marca la puesta al día). */
export async function ledgerReady(): Promise<boolean> {
  // Interruptor de emergencia (y para comparar): LEDGER_OFF=1 vuelve a la forma antigua.
  if (process.env.LEDGER_OFF === '1') return false
  if (readyCache && Date.now() - readyCache.at < 5 * 60_000) return readyCache.ready
  const snap = await LEDGER_CONFIG.get().catch(() => null)
  const ready = snap?.data()?.ready === true
  readyCache = { at: Date.now(), ready }
  return ready
}

export async function markLedgerReady(): Promise<void> {
  await LEDGER_CONFIG.set({ ready: true, readyAt: Timestamp.now() }, { merge: true })
  readyCache = null
}

// ---------- Resumen del mes (liga) ----------

export interface LedgerMonthSummary {
  companyId: string
  month: string
  visits: number
  noShows: number
  claims: number
  ratingSum: number
  ratingCount: number
}

/**
 * Cuenta el mes de un local con las mismas reglas que la liga: asistencias de
 * confianza y faltas, premios (sin el dueño ni cuentas falsas, 4 al mes por
 * cliente) y notas de reseñas de cuentas de confianza que no son el dueño.
 */
export async function computeMonthSummary(companyId: string, month: string, parts?: LedgerPart[]): Promise<LedgerMonthSummary> {
  const monthParts = parts ?? await loadMonthParts(companyId, month)
  const reservations = expandReservations(companyId, monthParts)
  const { kept } = await trustedReservations(reservations)
  let visits = 0
  let noShows = 0
  for (const data of kept) {
    if (data.noShow === true) noShows += 1
    else visits += 1
  }

  const claims = monthParts.flatMap((part) => Object.values(part.clm))
  const reviews = monthParts.flatMap((part) => Object.values(part.rev))
  const [owners, trust] = await Promise.all([
    loadOwners([companyId]),
    loadCustomerTrust([...claims.map((claim) => claim.u), ...reviews.map((review) => review.u)]),
  ])
  const ownerUid = owners.get(companyId)?.ownerUid ?? ''
  const counts = (uid: string) => Boolean(uid) && uid !== ownerUid && trust.get(uid)?.trusted === true

  let claimCount = 0
  const perCustomer = new Map<string, number>()
  for (const claim of [...claims].sort((a, b) => a.t - b.t)) {
    if (!counts(claim.u)) continue
    if ((perCustomer.get(claim.u) ?? 0) >= 4) continue
    perCustomer.set(claim.u, (perCustomer.get(claim.u) ?? 0) + 1)
    claimCount += 1
  }

  let ratingSum = 0
  let ratingCount = 0
  for (const review of reviews) {
    if (!Number.isFinite(review.r) || !counts(review.u)) continue
    ratingSum += review.r
    ratingCount += 1
  }

  return { companyId, month, visits, noShows, claims: claimCount, ratingSum, ratingCount }
}

/** Recalcula y guarda el resumen de un mes (2 lecturas). */
export async function refreshMonthSummary(companyId: string, month: string): Promise<LedgerMonthSummary> {
  const summary = await computeMonthSummary(companyId, month)
  await adminDb.collection(LEDGER_MONTHS).doc(monthId(companyId, month))
    .set({ ...summary, updatedAt: Timestamp.now() })
  return summary
}

/** Los resúmenes de todos los locales en un mes (uno por local con actividad). */
export async function loadMonthSummaries(month: string): Promise<LedgerMonthSummary[]> {
  const snap = await adminDb.collection(LEDGER_MONTHS).where('month', '==', month).get()
  return snap.docs.map((doc) => doc.data() as LedgerMonthSummary)
}
