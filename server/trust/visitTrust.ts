/**
 * Filtro de confianza: qué visitas y reseñas cuentan para premios (trofeos,
 * marcos, insignias, liga) y para el XP de los clientes. Evita que un local se
 * infle a sí mismo (reservas inventadas, su propia cuenta, cuentas falsas) sin
 * castigar a los clientes de verdad:
 *
 *  - Solo cuentan reservas a las que el cliente vino (pasada la hora, «asistió»).
 *  - Nunca cuentan el dueño ni su correo o teléfono.
 *  - Cuentas nuevas sin verificar quedan «en espera»: cuentan solas en cuanto
 *    la cuenta es de confianza (unos días y correo verificado o Google/Apple).
 *  - Topes por persona: 1 visita al día y 4 al mes en el mismo local.
 *  - Reservas metidas a mano desde el panel o sin cuenta (llamadas, invitados)
 *    cuentan, pero con tope frente a las de clientes con cuenta: un local que
 *    trabaja por teléfono no sale perjudicado, pero no se puede inflar sin límite.
 *  - Reseñas: solo de clientes con una visita comprobada en el local.
 */
import { adminAuth, adminDb } from '../firebase-admin.ts'

export const TRUST_RULES = {
  /** Días que tiene que tener la cuenta para que cuenten sus visitas. */
  minAccountDays: 3,
  maxPerDay: 1,
  maxPerMonth: 4,
  /** Visitas sin cuenta (invitados) al mes: como mucho esto o el doble de las de clientes con cuenta. */
  guestFloor: 10,
  guestRatio: 2,
  /** Reservas del panel al mes: como mucho esto o la mitad del resto. */
  panelFloor: 5,
  panelRatio: 0.5,
} as const

export type VisitKind = 'customer' | 'guest' | 'panel'
export type ExclusionReason = 'owner' | 'untrusted' | 'perDay' | 'perMonth' | 'guestCap' | 'panelCap' | 'future'

export interface OwnerInfo {
  ownerUid: string
  emails: Set<string>
  phones: Set<string>
}

export interface CustomerTrust {
  trusted: boolean
  /** Por qué no (para las alarmas del admin). */
  reason?: 'new' | 'unverified' | 'disabled' | 'missing'
}

export interface TrustReport {
  counted: number
  excluded: Partial<Record<ExclusionReason, number>>
  byKind: Record<VisitKind, number>
}

const DAY_MS = 86_400_000

const MADRID = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' })

function madridDay(ms: number): string {
  return MADRID.format(new Date(ms))
}

function toMillis(value: unknown): number {
  if (value && typeof value === 'object' && 'toMillis' in value) return (value as { toMillis: () => number }).toMillis()
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'string' || typeof value === 'number') {
    const ms = new Date(value).getTime()
    return Number.isNaN(ms) ? 0 : ms
  }
  return 0
}

export function normalizeEmail(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

export function normalizePhone(value: unknown): string {
  const digits = typeof value === 'string' ? value.replace(/\D+/g, '') : ''
  // Últimos 9 dígitos: «+34 600…» y «600…» son el mismo teléfono.
  return digits.length >= 9 ? digits.slice(-9) : ''
}

export function visitKind(data: FirebaseFirestore.DocumentData): VisitKind {
  if (typeof data.customerUid === 'string' && data.customerUid) return 'customer'
  if (data.source === 'panel') return 'panel'
  return 'guest'
}

/** Quién es la persona (para los topes): cuenta, correo o teléfono. */
export function visitIdentity(data: FirebaseFirestore.DocumentData, fallback: string): string {
  if (typeof data.customerUid === 'string' && data.customerUid) return `u:${data.customerUid}`
  const email = normalizeEmail(data.clientEmail)
  if (email) return `e:${email}`
  const phone = normalizePhone(data.clientPhone)
  if (phone) return `p:${phone}`
  return `r:${fallback}`
}

export function isOwnerVisit(data: FirebaseFirestore.DocumentData, owner: OwnerInfo | undefined): boolean {
  if (!owner) return false
  if (owner.ownerUid && data.customerUid === owner.ownerUid) return true
  const email = normalizeEmail(data.clientEmail)
  if (email && owner.emails.has(email)) return true
  const phone = normalizePhone(data.clientPhone)
  return Boolean(phone && owner.phones.has(phone))
}

/**
 * Decide qué reservas cuentan. Devuelve las que cuentan (asistencias de
 * confianza) más todas las de «no vino» (cuentan como faltas), y un informe.
 */
export function filterTrustedReservations(
  reservations: Array<FirebaseFirestore.DocumentData & { __id?: string }>,
  context: {
    owners: Map<string, OwnerInfo>
    trust: Map<string, CustomerTrust>
    now?: number
  },
): { kept: FirebaseFirestore.DocumentData[]; reports: Map<string, TrustReport> } {
  const now = context.now ?? Date.now()
  const reports = new Map<string, TrustReport>()
  const report = (companyId: string) => {
    let item = reports.get(companyId)
    if (!item) {
      item = { counted: 0, excluded: {}, byKind: { customer: 0, guest: 0, panel: 0 } }
      reports.set(companyId, item)
    }
    return item
  }
  const exclude = (companyId: string, reason: ExclusionReason) => {
    const item = report(companyId)
    item.excluded[reason] = (item.excluded[reason] ?? 0) + 1
  }

  const kept: FirebaseFirestore.DocumentData[] = []
  // Candidatas por local y mes, en orden de fecha (las primeras de cada persona cuentan).
  const candidates = [...reservations]
    .map((data, index) => ({ data, ms: toMillis(data.startTime), index }))
    .filter((item) => item.ms > 0)
    .sort((a, b) => a.ms - b.ms || a.index - b.index)

  const perDay = new Map<string, number>()
  const perMonth = new Map<string, number>()
  // Para los topes de invitados y panel: por local y mes.
  const monthly = new Map<string, { customer: FirebaseFirestore.DocumentData[]; guest: FirebaseFirestore.DocumentData[]; panel: FirebaseFirestore.DocumentData[] }>()

  for (const { data, ms, index } of candidates) {
    const companyId = typeof data.companyId === 'string' ? data.companyId : ''
    if (!companyId) continue
    if (data.noShow === true) {
      kept.push(data)
      continue
    }
    if (data.status !== 'confirmed') continue
    if (ms > now) {
      exclude(companyId, 'future')
      continue
    }
    if (isOwnerVisit(data, context.owners.get(companyId))) {
      exclude(companyId, 'owner')
      continue
    }
    const kind = visitKind(data)
    if (kind === 'customer') {
      const trust = context.trust.get(String(data.customerUid))
      if (!trust?.trusted) {
        exclude(companyId, 'untrusted')
        continue
      }
    }
    const who = visitIdentity(data, String(data.__id ?? index))
    const day = madridDay(ms)
    const month = day.slice(0, 7)
    const dayKey = `${companyId}|${who}|${day}`
    const monthKey = `${companyId}|${who}|${month}`
    if ((perDay.get(dayKey) ?? 0) >= TRUST_RULES.maxPerDay) {
      exclude(companyId, 'perDay')
      continue
    }
    if ((perMonth.get(monthKey) ?? 0) >= TRUST_RULES.maxPerMonth) {
      exclude(companyId, 'perMonth')
      continue
    }
    perDay.set(dayKey, (perDay.get(dayKey) ?? 0) + 1)
    perMonth.set(monthKey, (perMonth.get(monthKey) ?? 0) + 1)
    const bucketKey = `${companyId}|${month}`
    let bucket = monthly.get(bucketKey)
    if (!bucket) {
      bucket = { customer: [], guest: [], panel: [] }
      monthly.set(bucketKey, bucket)
    }
    bucket[kind].push(data)
  }

  // Topes de invitados y de reservas del panel, frente a las de clientes con cuenta.
  for (const [bucketKey, bucket] of monthly) {
    const companyId = bucketKey.split('|')[0]
    const item = report(companyId)
    const customers = bucket.customer.length
    const guestLimit = Math.max(TRUST_RULES.guestFloor, customers * TRUST_RULES.guestRatio)
    const guests = bucket.guest.slice(0, guestLimit)
    for (let i = guestLimit; i < bucket.guest.length; i += 1) exclude(companyId, 'guestCap')
    const panelLimit = Math.max(TRUST_RULES.panelFloor, Math.floor((customers + guests.length) * TRUST_RULES.panelRatio))
    const panel = bucket.panel.slice(0, panelLimit)
    for (let i = panelLimit; i < bucket.panel.length; i += 1) exclude(companyId, 'panelCap')
    for (const [kind, list] of [['customer', bucket.customer], ['guest', guests], ['panel', panel]] as const) {
      item.byKind[kind] += list.length
      item.counted += list.length
      kept.push(...list)
    }
  }

  return { kept, reports }
}

/**
 * Reseñas que cuentan: de clientes con una visita comprobada en el local y que
 * no son el dueño. Las demás se siguen viendo en la ficha, pero no dan premios.
 */
export function filterTrustedReviews(
  reviews: Array<FirebaseFirestore.DocumentData & { __id?: string }>,
  keptReservations: FirebaseFirestore.DocumentData[],
  owner: OwnerInfo | undefined,
): FirebaseFirestore.DocumentData[] {
  const visitors = new Set(
    keptReservations
      .filter((data) => data.noShow !== true && typeof data.customerUid === 'string' && data.customerUid)
      .map((data) => String(data.customerUid)),
  )
  return reviews.filter((review) => {
    const author = String(review.customerUid || review.__id || '')
    if (!author) return false
    if (owner?.ownerUid && author === owner.ownerUid) return false
    // Vino con reserva comprobada, o su consumo lo validó el local con el PIN.
    return visitors.has(author) || String(review.reservationId ?? '').startsWith('consumo:')
  })
}

// ---------- Lecturas (con caché corta) ----------

const trustCache = new Map<string, { value: CustomerTrust; at: number }>()
const ownerCache = new Map<string, { value: OwnerInfo; at: number }>()
const CACHE_MS = 10 * 60_000

/** Confianza de las cuentas de clientes (Firebase Auth), de 100 en 100. */
export async function loadCustomerTrust(uids: Iterable<string>, now = Date.now()): Promise<Map<string, CustomerTrust>> {
  const out = new Map<string, CustomerTrust>()
  const missing: string[] = []
  for (const uid of new Set(uids)) {
    if (!uid) continue
    const cached = trustCache.get(uid)
    if (cached && now - cached.at < CACHE_MS) out.set(uid, cached.value)
    else missing.push(uid)
  }
  for (let i = 0; i < missing.length; i += 100) {
    const chunk = missing.slice(i, i + 100)
    const result = await adminAuth.getUsers(chunk.map((uid) => ({ uid }))).catch(() => null)
    const found = new Map((result?.users ?? []).map((user) => [user.uid, user]))
    for (const uid of chunk) {
      const user = found.get(uid)
      let value: CustomerTrust
      if (!result) {
        // Sin poder comprobarlo (fallo puntual): no se castiga al cliente.
        value = { trusted: true }
      } else if (!user) {
        value = { trusted: false, reason: 'missing' }
      } else if (user.disabled) {
        value = { trusted: false, reason: 'disabled' }
      } else {
        const providers = new Set(user.providerData.map((item) => item.providerId))
        const verified = user.emailVerified || providers.has('google.com') || providers.has('apple.com') || providers.has('phone')
        const ageDays = (now - Date.parse(user.metadata.creationTime)) / DAY_MS
        value = !verified
          ? { trusted: false, reason: 'unverified' }
          : ageDays < TRUST_RULES.minAccountDays
            ? { trusted: false, reason: 'new' }
            : { trusted: true }
      }
      trustCache.set(uid, { value, at: now })
      out.set(uid, value)
    }
  }
  return out
}

/** Dueño de cada local: su cuenta, correos y teléfonos (para no contarse a sí mismo). */
export async function loadOwners(companyIds: Iterable<string>, now = Date.now()): Promise<Map<string, OwnerInfo>> {
  const out = new Map<string, OwnerInfo>()
  const missing: string[] = []
  for (const id of new Set(companyIds)) {
    if (!id) continue
    const cached = ownerCache.get(id)
    if (cached && now - cached.at < CACHE_MS) out.set(id, cached.value)
    else missing.push(id)
  }
  for (let i = 0; i < missing.length; i += 200) {
    const refs = missing.slice(i, i + 200).map((id) => adminDb.collection('companies').doc(id))
    const snaps = refs.length ? await adminDb.getAll(...refs) : []
    const ownerUids = snaps.map((snap) => String(snap.data()?.ownerUid ?? '')).filter(Boolean)
    const authUsers = ownerUids.length
      ? await adminAuth.getUsers(ownerUids.slice(0, 100).map((uid) => ({ uid }))).catch(() => null)
      : null
    const authByUid = new Map((authUsers?.users ?? []).map((user) => [user.uid, user]))
    for (const snap of snaps) {
      const data = snap.data() ?? {}
      const ownerUid = String(data.ownerUid ?? '')
      const emails = new Set(
        [data.contactEmail, data.email, data.ownerEmail, authByUid.get(ownerUid)?.email].map(normalizeEmail).filter(Boolean),
      )
      const phones = new Set(
        [data.phone, data.contactPhone, data.whatsapp, authByUid.get(ownerUid)?.phoneNumber].map(normalizePhone).filter(Boolean),
      )
      const value = { ownerUid, emails, phones }
      ownerCache.set(snap.id, { value, at: now })
      out.set(snap.id, value)
    }
  }
  return out
}

/** Atajo: filtra las reservas de uno o varios locales leyendo lo que haga falta. */
export async function trustedReservations(
  reservations: Array<FirebaseFirestore.DocumentData & { __id?: string }>,
  now = Date.now(),
) {
  const companyIds = reservations.map((data) => String(data.companyId ?? '')).filter(Boolean)
  const customerUids = reservations
    .filter((data) => data.status === 'confirmed' && typeof data.customerUid === 'string' && data.customerUid)
    .map((data) => String(data.customerUid))
  const [owners, trust] = await Promise.all([loadOwners(companyIds, now), loadCustomerTrust(customerUids, now)])
  return { ...filterTrustedReservations(reservations, { owners, trust, now }), owners }
}
