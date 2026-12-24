import { createHmac } from 'node:crypto'
import { Router, type Request, type Response } from 'express'
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { verifyCustomerUid } from '../auth/verifyRequest.ts'
import { isCompiteZone } from '../../src/data/compiteZones.ts'
import { madridYmd } from '../utils/madridDateTime.ts'

/** Documentos por mes en los que se reparten los contadores de analítica. */
export const METRIC_SHARDS = 10

const router = Router()

const RAW_EVENT_TTL_MS = 120 * 24 * 60 * 60 * 1000
const MAX_EVENTS_PER_BATCH = 25
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/

/**
 * Día del evento en hora de España. Antes era el día de Londres: lo que pasaba entre
 * las 00:00 y las 01:00/02:00 se apuntaba el día anterior (y el día 1, en el mes anterior).
 */
function businessDayKey(now = new Date()): string {
  return madridYmd(now)
}

function monthKey(dayKey: string): string {
  return dayKey.slice(0, 7)
}

/**
 * Cada tipo de evento indica qué contadores sube en el doc mensual del
 * restaurante (`companies/{id}/metrics/{yyyy-mm}`). `__DAY__` se sustituye por
 * la fecha ISO del evento para la serie diaria del informe.
 */
const EVENT_INCREMENTS: Record<string, (entityId: string, entityKind: string) => string[]> = {
  restaurant_view: () => ['views.profile', 'daily.__DAY__.views'],
  menu_zone_view: () => ['views.menuZone'],
  menu_board_view: (id) => ['views.menuBoardOpens', ...(id ? [`menuBoards.${id}`] : [])],
  promo_zone_view: () => ['views.promoZone', 'daily.__DAY__.promoViews'],
  promo_view: (id) => ['promo.views', ...(id ? [`promos.${id}.views`] : [])],
  promo_claim: (id) => ['promo.claims', 'daily.__DAY__.claims', ...(id ? [`promos.${id}.claims`] : [])],
  promo_reserve_click: (id) => ['promo.reserveClicks', ...(id ? [`promos.${id}.reserveClicks`] : [])],
  // Con zona de Compite, también en su cuenta aparte (lo que gana por competir).
  search_impression: (_id, kind) => ['search.impressions', ...(kind ? ['compite.impressions', `compite.zones.${kind}.impressions`] : [])],
  search_click: (_id, kind) => ['search.clicks', ...(kind ? ['compite.clicks', `compite.zones.${kind}.clicks`] : [])],
  favorite_add: () => ['favorites.add'],
  favorite_remove: () => ['favorites.remove'],
  reservation_from_promo: (id) => ['reservations.fromPromo', ...(id ? [`promos.${id}.reservations`] : [])],
  reservation_from_profile: () => ['reservations.fromProfile'],
  // Alguien abre un QR impreso del local (reservas, carta o promoción).
  qr_scan: (id, kind) => [
    'qr.total',
    `qr.${kind}`,
    'daily.__DAY__.qrScans',
    ...(kind === 'promo' && id ? [`promos.${id}.qrScans`] : []),
    ...(kind === 'carta' && id ? [`qrMenuBoards.${id}`] : []),
  ],
  reservation_from_qr: () => ['reservations.fromQr'],
  // Alguien entra por el enlace que el local puso en Google, Instagram…
  link_visit: (_id, kind) => ['links.total', `links.${kind}`],
  reservation_from_link: (_id, kind) => ['reservations.fromLink', `reservations.fromLinks.${kind}`],
}

/** Tipos de QR que imprime el local (el valor de `?qr=` en el enlace). */
export const QR_KINDS = new Set(['reservas', 'carta', 'promo'])

/** Sitios donde el local pone su enlace (el valor de `?via=`). */
export const LINK_KINDS = new Set(['google', 'instagram', 'facebook', 'whatsapp', 'web'])

const ALLOWED_TYPES = new Set(Object.keys(EVENT_INCREMENTS))

interface ParsedEvent {
  type: string
  companyId: string
  entityId: string
  entityKind: string
  source: string
  day: string
}

export function parseEvent(raw: unknown): ParsedEvent | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const value = raw as Record<string, unknown>
  const type = String(value.type ?? '')
  const companyId = String(value.companyId ?? '')
  if (!ALLOWED_TYPES.has(type) || !ID_RE.test(companyId)) {
    return null
  }
  const entityIdRaw = typeof value.entityId === 'string' ? value.entityId : ''
  const entityKindRaw = typeof value.entityKind === 'string' ? value.entityKind.slice(0, 32) : ''
  if (type === 'qr_scan' && !QR_KINDS.has(entityKindRaw)) {
    return null
  }
  if ((type === 'link_visit' || type === 'reservation_from_link') && !LINK_KINDS.has(entityKindRaw)) {
    return null
  }
  // La zona acaba en el nombre de un contador: solo valen las conocidas.
  const isSearch = type === 'search_impression' || type === 'search_click'
  const entityKind = isSearch && !isCompiteZone(entityKindRaw) ? '' : entityKindRaw
  return {
    type,
    companyId,
    entityId: ID_RE.test(entityIdRaw) ? entityIdRaw : '',
    entityKind,
    source: typeof value.source === 'string' ? value.source.slice(0, 32) : '',
    day: businessDayKey(),
  }
}

/** Eventos cuyo entityId es una promoción o una carta del propio restaurante. */
const PROMO_ENTITY_TYPES = new Set(['promo_view', 'promo_claim', 'promo_reserve_click', 'reservation_from_promo'])
const MAX_COMPANIES_PER_BATCH = 5

/** Colección donde tiene que existir el id del evento (o null si no usa id). */
function entityCollection(event: ParsedEvent): 'promotions' | 'menuBoards' | null {
  if (PROMO_ENTITY_TYPES.has(event.type)) return 'promotions'
  if (event.type === 'menu_board_view') return 'menuBoards'
  if (event.type === 'qr_scan') {
    if (event.entityKind === 'promo') return 'promotions'
    if (event.entityKind === 'carta') return 'menuBoards'
  }
  return null
}

/**
 * Solo cuenta eventos de restaurantes que existen, y solo guarda el id de una
 * promoción o carta si es de ese restaurante. Si no, cualquiera podía llenar
 * las métricas de un local (o crear locales fantasma) con ids inventados.
 */
async function keepRealEntities(events: ParsedEvent[]): Promise<ParsedEvent[]> {
  const companyIds = [...new Set(events.map((event) => event.companyId))].slice(0, MAX_COMPANIES_PER_BATCH)
  if (companyIds.length === 0) {
    return []
  }
  const companySnaps = await adminDb.getAll(...companyIds.map((id) => adminDb.collection('companies').doc(id)))
  const realCompanies = new Set(companySnaps.filter((snap) => snap.exists).map((snap) => snap.id))

  const kept = events.filter((event) => realCompanies.has(event.companyId))
  const entityRefs = new Map<string, FirebaseFirestore.DocumentReference>()
  for (const event of kept) {
    if (!event.entityId) {
      continue
    }
    const collection = entityCollection(event)
    if (collection) {
      entityRefs.set(`${event.companyId}/${collection}/${event.entityId}`, adminDb.collection('companies').doc(event.companyId).collection(collection).doc(event.entityId))
    }
  }
  const entitySnaps = entityRefs.size > 0 ? await adminDb.getAll(...entityRefs.values()) : []
  const realEntities = new Set([...entityRefs.keys()].filter((_key, index) => entitySnaps[index]?.exists))

  return kept.map((event) => {
    if (!event.entityId) {
      return event
    }
    const collection = entityCollection(event)
    if (!collection) {
      // Estos eventos no usan el id: no se guarda.
      return { ...event, entityId: '' }
    }
    return realEntities.has(`${event.companyId}/${collection}/${event.entityId}`) ? event : { ...event, entityId: '' }
  })
}

type CounterTree = { [key: string]: number | CounterTree }

/** Suma `amount` al contador en la ruta con puntos `path` (números planos). */
function addCounter(tree: CounterTree, path: string, amount: number): void {
  const parts = path.split('.')
  let node = tree
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i]
    const next = node[key]
    if (typeof next !== 'object') {
      node[key] = {}
    }
    node = node[key] as CounterTree
  }
  const leaf = parts[parts.length - 1]
  node[leaf] = (typeof node[leaf] === 'number' ? (node[leaf] as number) : 0) + amount
}

/** Convierte el árbol de números planos en un patch con `FieldValue.increment`. */
function toIncrementPatch(tree: CounterTree): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(tree)) {
    out[key] = typeof value === 'number' ? FieldValue.increment(value) : toIncrementPatch(value)
  }
  return out
}

async function softUid(req: Request): Promise<string | null> {
  try {
    const user = await verifyCustomerUid(req)
    return user.uid
  } catch {
    return null
  }
}

/**
 * Escaneos de QR, visitas a la ficha y favoritos cuentan 1 vez al día por
 * dispositivo y local (para que nadie infle los suyos escaneando su QR mil
 * veces). Sin cookies ni guardar nada que identifique: una huella cifrada con
 * una clave secreta (red + navegador + local + día) que se borra a los 2 días.
 */
const ONCE_PER_DEVICE = new Set(['qr_scan', 'restaurant_view', 'favorite_add', 'reservation_from_qr'])
const DEDUPE_TTL_MS = 2 * 24 * 60 * 60 * 1000

function dedupeSecret(): string {
  return process.env.EVENT_DEDUPE_SECRET || process.env.RECAPTCHA_SECRET_KEY || 'adelia-eventos'
}

async function keepOncePerDevice(req: Request, events: ParsedEvent[]): Promise<ParsedEvent[]> {
  const ip = String(req.ip || req.socket?.remoteAddress || '')
  const agent = String(req.headers['user-agent'] || '').slice(0, 200)
  const expireAt = Timestamp.fromMillis(Date.now() + DEDUPE_TTL_MS)
  const seenInBatch = new Set<string>()
  const results = await Promise.all(events.map(async (event) => {
    if (!ONCE_PER_DEVICE.has(event.type)) return true
    const hash = createHmac('sha256', dedupeSecret())
      .update([ip, agent, event.companyId, event.type, event.entityKind, event.day].join('|'))
      .digest('hex')
      .slice(0, 40)
    if (seenInBatch.has(hash)) return false
    seenInBatch.add(hash)
    try {
      await adminDb.collection('eventDedupe').doc(hash).create({ expireAt })
      return true
    } catch {
      // Ya contado hoy desde este dispositivo (o fallo puntual): no se suma otra vez.
      return false
    }
  }))
  return events.filter((_, index) => results[index])
}

router.post('/', async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>
    const rawList = Array.isArray(body.events) ? body.events.slice(0, MAX_EVENTS_PER_BATCH) : []
    const anonIdRaw = typeof body.anonId === 'string' ? body.anonId : ''
    const anonId = /^[A-Za-z0-9_-]{8,64}$/.test(anonIdRaw) ? anonIdRaw : ''

    const parsed = rawList.map(parseEvent).filter((event): event is ParsedEvent => event !== null)
    if (parsed.length === 0) {
      res.json({ received: true, stored: 0 })
      return
    }

    // Sin permiso de analítica (cookies rechazadas, o la app móvil) solo se
    // suman los contadores del local: no se guarda el evento suelto ni quién
    // lo hizo (ni cuenta ni identificador del dispositivo).
    const analyticsConsent = body.analyticsConsent === true

    const events = await keepOncePerDevice(req, await keepRealEntities(parsed))
    if (events.length === 0) {
      res.json({ received: true, stored: 0 })
      return
    }
    const uid = analyticsConsent ? await softUid(req) : null

    const now = FieldValue.serverTimestamp()
    const expireAt = Timestamp.fromMillis(Date.now() + RAW_EVENT_TTL_MS)

    const companyCounters = new Map<string, CounterTree>() // key: `${companyId}/${month}`
    const batch = adminDb.batch()

    for (const event of events) {
      const month = monthKey(event.day)

      if (analyticsConsent) batch.set(adminDb.collection('appEvents').doc(), {
        type: event.type,
        companyId: event.companyId,
        entityId: event.entityId || null,
        entityKind: event.entityKind || null,
        source: event.source || null,
        uid,
        anonId: anonId || null,
        day: event.day,
        month,
        ts: now,
        expireAt,
      })

      const patchKey = `${event.companyId}/${month}`
      let counters = companyCounters.get(patchKey)
      if (!counters) {
        counters = {}
        companyCounters.set(patchKey, counters)
      }
      for (const target of EVENT_INCREMENTS[event.type](event.entityId, event.entityKind)) {
        addCounter(counters, target.replace('__DAY__', event.day), 1)
      }
    }

    for (const [key, counters] of companyCounters) {
      const [companyId, month] = key.split('/')
      // Contador repartido: Firestore aguanta ~1 escritura/s por documento, así
      // que cada lote suma en uno de METRIC_SHARDS documentos del mes al azar.
      // El panel los suma al leer (src/services/companyMetrics.ts).
      const shard = Math.floor(Math.random() * METRIC_SHARDS)
      batch.set(
        adminDb.collection('companies').doc(companyId).collection('metrics').doc(`${month}_${shard}`),
        { companyId, month, updatedAt: now, ...toIncrementPatch(counters) },
        { merge: true },
      )
    }

    await batch.commit()
    res.json({ received: true, stored: events.length })
  } catch (error) {
    console.error('App events ingest error:', error)
    res.status(500).json({ error: 'No se pudieron registrar los eventos.' })
  }
})

export default router
