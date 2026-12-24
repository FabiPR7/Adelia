import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { COLLECTIONS } from './collections.ts'
import { parseCompanyReservationMode } from '../utils.ts'
import { cityKey, distanceKm, encodeGeohash, geohashPrefixesForRadius } from '../utils/geohash.ts'
import { discoveryBoosts, discoveryBoostTier, type DiscoveryBoost } from '../league/monthlyLeague.ts'
import { countBookableTables } from './companyTables.ts'
import { ensureRemoteCatalog } from './remoteCatalog.ts'
import { listStoredPublicCompanyMenu } from './publicMenu.ts'
import { companyMainPhoto } from '../utils/companyMainPhoto.ts'
import { buildBookingRules } from '../reservations/bookingRules.ts'

/** Cap duro de lecturas por request de discovery (Admin SDK). */
export const PUBLIC_DISCOVERY_LIMIT = 80

const SCHEDULE_DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const
type ScheduleDayKey = (typeof SCHEDULE_DAYS)[number]
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

/** Horario de la semana para Buscar: solo los días abiertos y sus tramos (como en la ficha). */
export type DiscoverySchedule = Partial<Record<ScheduleDayKey, { active: true; open: string; close: string; periods: Array<{ open: string; close: string }> }>>

/** Saca del horario del local solo lo que hace falta para filtrar por hora (o null si no tiene). */
export function compactDiscoverySchedule(value: unknown): DiscoverySchedule | null {
  if (!value || typeof value !== 'object') return null
  const out: DiscoverySchedule = {}
  for (const key of SCHEDULE_DAYS) {
    const day = (value as Record<string, unknown>)[key]
    if (!day || typeof day !== 'object') continue
    const raw = day as { active?: unknown; open?: unknown; close?: unknown; periods?: unknown }
    if (raw.active !== true) continue
    const list = Array.isArray(raw.periods) && raw.periods.length > 0 ? raw.periods : [{ open: raw.open, close: raw.close }]
    const periods = list
      .map((period) => (period && typeof period === 'object' ? period as { open?: unknown; close?: unknown } : {}))
      .filter((period): period is { open: string; close: string } => (
        typeof period.open === 'string' && HHMM.test(period.open) && typeof period.close === 'string' && HHMM.test(period.close)
      ))
      .slice(0, 3)
      .map((period) => ({ open: period.open, close: period.close }))
    if (periods.length === 0) continue
    out[key] = { active: true, open: periods[0].open, close: periods[periods.length - 1].close, periods }
  }
  // Un local con el horario sin rellenar (todo cerrado) no cuenta como «cerrado siempre».
  return Object.keys(out).length > 0 ? out : null
}

function asDiscoverySchedule(value: unknown): DiscoverySchedule | undefined {
  return compactDiscoverySchedule(value) ?? undefined
}

export interface RestaurantIndexDoc {
  companyId: string
  name: string
  slug: string
  location: string
  municipality: string
  country: string
  postalCode: string
  latitude: number | null
  longitude: number | null
  photoUrl: string
  logoUrl: string
  characteristics: string[]
  venueTypes: string[]
  amenities: string[]
  priceRange: string
  searchText: string
  /** Palabras para buscar por nombre en el servidor (array-contains): ver searchWordsFor. */
  searchWords?: string[]
  /** Platos de las cartas publicadas (para decir en Buscar qué plato tiene). */
  dishNames?: string[]
  /** Unos pocos platos con foto, para la pancarta de platos de Buscar. */
  photoDishes?: PhotoDish[]
  /** Para "cerca de ti": consultas por rango sin leer toda la colección. */
  geohash?: string
  /** Ciudad normalizada (sin tildes ni mayúsculas) para buscar por igualdad. */
  municipalityKey?: string
  reviewCount: number
  reviewRatingSum: number
  reviewAdelinas: number
  reservationMode?: 'required' | 'optional' | 'none'
  deactivated?: boolean
  /** Ficha creada por Lunelia con datos públicos; el local aún no la gestiona. */
  unclaimed?: boolean
  unclaimedGeohash?: string
  /** Local de ejemplo: fuera de Buscar y de la liga. */
  showcase?: boolean
  unclaimedCityKey?: string
  /** Se puede reservar ahora por Lunelia (modo del local y mesas): lo decide el servidor. */
  canReserve?: boolean
  hasProfile: boolean
  discoveryFeatured?: boolean
  /** Horario de la semana (para «Abierto ahora» / «A las…» en Buscar). */
  schedule?: DiscoverySchedule | null
  updatedAt: FirebaseFirestore.FieldValue | FirebaseFirestore.Timestamp
}

/** Plato con foto de la carta (pancarta de Buscar). */
export interface PhotoDish {
  name: string
  description: string
  photoUrl: string
  priceCents: number | null
  priceCurrency: string
}

/** Cuántos platos con foto guarda cada local en el índice. */
export const PHOTO_DISHES_MAX = 5

function asPhotoDishes(value: unknown): PhotoDish[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((raw) => {
    if (!raw || typeof raw !== 'object') return []
    const row = raw as Record<string, unknown>
    const name = asString(row.name).trim().slice(0, 80)
    const photoUrl = asString(row.photoUrl).trim().replace(/^http:\/\//, 'https://')
    if (!name || !photoUrl.startsWith('https://')) return []
    return [{
      name,
      description: asString(row.description).trim().slice(0, 140),
      photoUrl,
      priceCents: asNumber(row.priceCents),
      priceCurrency: asString(row.priceCurrency) || 'EUR',
    }]
  }).slice(0, PHOTO_DISHES_MAX)
}

export interface PublicDiscoveryRestaurantPayload {
  id: string
  name: string
  slug: string
  location: string
  municipality: string
  country: string
  latitude: number | null
  longitude: number | null
  photoUrl: string
  characteristics: string[]
  venueTypes: string[]
  amenities: string[]
  priceRange: string
  searchText: string
  reviewCount: number
  reviewRatingSum: number
  reviewAdelinas: number
  discoveryFeatured: boolean
  /** Nivel de la Liga Lunelia (1-10). */
  prestigeLevel?: number
  /** Top 10 de su ciudad en alguna liga, este mes o el anterior. */
  leagueTop10?: boolean
  /** 1.º de su ciudad el mes pasado: borde de Campeón en su tarjeta. */
  leagueChampion?: boolean
  /** Marco de la tarjeta que eligió el local en Compite. */
  cardFrame?: string
  /** Asistencias de este mes y el anterior (para «Lo más pedido»). */
  monthBookings?: number
  reservationMode: 'required' | 'optional' | 'none'
  /** Se puede reservar ahora por Lunelia (lo decide el servidor: modo del local y mesas). */
  canReserve: boolean
  /** Horario de la semana (sin él, no sale en los filtros por hora). */
  schedule?: DiscoverySchedule
  /** Al buscar: los platos de su carta que coinciden con lo buscado. */
  matchedDishes?: string[]
  /** Platos con foto de su carta (pancarta de platos de Buscar). */
  photoDishes?: PhotoDish[]
  /** Sin reclamar: sin reservas, promos ni reseñas, con foto ilustrativa. */
  unclaimed?: boolean
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function asStringArray(value: unknown, max = 40): string[] {
  if (!Array.isArray(value)) {
    return []
  }
  return value
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim().slice(0, 80))
    .slice(0, max)
}

export function mapRestaurantIndexDoc(
  id: string,
  data: FirebaseFirestore.DocumentData,
): PublicDiscoveryRestaurantPayload | null {
  // El local de ejemplo no sale en Buscar (solo por su enlace).
  if (data.hasProfile === false || data.deactivated === true || data.showcase === true) {
    return null
  }

  const name = asString(data.name).trim()
  const slug = asString(data.slug).trim()
  if (!name || !slug) {
    return null
  }

  const photoUrl = asString(data.photoUrl).replace(/^http:\/\//, 'https://')

  return {
    id,
    name,
    slug,
    location: asString(data.location),
    municipality: asString(data.municipality),
    country: asString(data.country),
    latitude: asNumber(data.latitude),
    longitude: asNumber(data.longitude),
    photoUrl,
    characteristics: asStringArray(data.characteristics),
    venueTypes: asStringArray(data.venueTypes),
    amenities: asStringArray(data.amenities),
    priceRange: asString(data.priceRange).slice(0, 40),
    searchText: asString(data.searchText),
    reviewCount: typeof data.reviewCount === 'number' ? data.reviewCount : 0,
    reviewRatingSum: typeof data.reviewRatingSum === 'number' ? data.reviewRatingSum : 0,
    reviewAdelinas: typeof data.reviewAdelinas === 'number' ? data.reviewAdelinas : 0,
    discoveryFeatured: data.discoveryFeatured === true,
    reservationMode: parseCompanyReservationMode(data.reservationMode),
    canReserve: typeof data.canReserve === 'boolean'
      ? data.canReserve
      : parseCompanyReservationMode(data.reservationMode) !== 'none',
    ...(asDiscoverySchedule(data.schedule) ? { schedule: asDiscoverySchedule(data.schedule) } : {}),
    ...(asPhotoDishes(data.photoDishes).length > 0 ? { photoDishes: asPhotoDishes(data.photoDishes) } : {}),
    ...(data.unclaimed === true ? { unclaimed: true } : {}),
  }
}

/**
 * "Mayor visibilidad" va incluida en estos planes: se lee del plan actual para
 * que empiece y termine con la suscripción, sin tocar `discoveryFeatured`, que
 * es la marca manual del administrador. Se guarda 10 min en memoria: antes se
 * leían todas las empresas de pago en cada visita.
 */
const FEATURED_CACHE_MS = 10 * 60_000
let featuredCache: { ids: Set<string>; at: number } | null = null

export async function loadCompanyIdsWithFeaturedPlan(): Promise<Set<string>> {
  if (featuredCache && Date.now() - featuredCache.at < FEATURED_CACHE_MS) {
    return featuredCache.ids
  }
  try {
    const snapshot = await adminDb
      .collection(COLLECTIONS.companies)
      .where('planId', 'in', ['premium', 'premium_plus'])
      .select()
      .limit(2000)
      .get()
    featuredCache = { ids: new Set(snapshot.docs.map((docSnap) => docSnap.id)), at: Date.now() }
    return featuredCache.ids
  } catch (error) {
    console.error('Discovery featured plans error:', error)
    return featuredCache?.ids ?? new Set()
  }
}

/** Minúsculas, sin tildes y solo letras y números («Logroño» → «logrono»). */
export function normalizeSearchWords(value: string): string[] {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

const SEARCH_MIN = 3
const SEARCH_MAX = 20
const SEARCH_WORDS_MAX = 900
/** De los platos vale desde la 4.ª letra («croq» encuentra «Croquetas»). */
const DISH_PREFIX_MIN = 4
const DISH_NAMES_MAX = 150

/**
 * Palabras con las que se encuentra un local al buscar (una consulta array-contains, sin
 * leer la colección): del nombre, el municipio y el tipo de local también el principio de
 * cada palabra («sus», «sush», «sushi»), para que valga lo que vas escribiendo; de las
 * características, las palabras enteras; de los platos, desde la 4.ª letra («croq»). Antes solo se buscaba entre los
 * locales que ya tenía cargados la página: con muchos locales, uno lejano no salía.
 */
export function searchWordsFor(input: { prefixed: string[]; whole: string[]; dishes?: string[] }): string[] {
  const out = new Set<string>()
  for (const word of input.prefixed.flatMap(normalizeSearchWords)) {
    for (let size = SEARCH_MIN; size <= Math.min(word.length, SEARCH_MAX); size += 1) out.add(word.slice(0, size))
  }
  for (const word of input.whole.flatMap(normalizeSearchWords)) {
    if (word.length >= SEARCH_MIN) out.add(word.slice(0, SEARCH_MAX))
  }
  for (const word of (input.dishes ?? []).flatMap(normalizeSearchWords)) {
    if (word.length < SEARCH_MIN) continue
    if (word.length < DISH_PREFIX_MIN) {
      out.add(word)
      continue
    }
    for (let size = DISH_PREFIX_MIN; size <= Math.min(word.length, SEARCH_MAX); size += 1) out.add(word.slice(0, size))
  }
  return [...out].slice(0, SEARCH_WORDS_MAX)
}

/**
 * Los platos que coinciden con lo buscado (máx. 2), los que más palabras aciertan primero.
 * Si la búsqueda ya es el nombre del local, no se dice ningún plato.
 */
export function matchingDishes(dishNames: string[], query: string, restaurantName = ''): string[] {
  const words = normalizeSearchWords(query).filter((word) => word.length >= SEARCH_MIN)
  if (words.length === 0) return []
  const nameWords = normalizeSearchWords(restaurantName)
  if (words.every((word) => nameWords.some((nameWord) => nameWord.startsWith(word)))) return []
  return dishNames
    .map((dish) => {
      const dishWords = normalizeSearchWords(dish)
      const hits = words.filter((word) => dishWords.some((dishWord) => dishWord.startsWith(word))).length
      return { dish, hits }
    })
    .filter((item) => item.hits > 0)
    .sort((a, b) => b.hits - a.hits || a.dish.length - b.dish.length)
    .slice(0, 2)
    .map((item) => item.dish)
}

/** La palabra más larga de la búsqueda, para pedirla al servidor (o null si son muy cortas). */
export function searchKeyFor(query: string): string | null {
  const words = normalizeSearchWords(query).filter((word) => word.length >= SEARCH_MIN)
  if (words.length === 0) return null
  return words.sort((a, b) => b.length - a.length)[0].slice(0, SEARCH_MAX)
}

export interface DiscoveryQuery {
  /** Por nombre, tipo, ciudad o plato (todas las palabras). */
  q?: string
  /** Cerca de este punto (radio en km). */
  near?: { lat: number; lng: number; radiusKm: number }
  /** Solo esta ciudad. */
  city?: string
  /** Id del último restaurante de la página anterior (listado general o de una ciudad). */
  cursor?: string
  limit?: number
}

export interface DiscoveryPage {
  restaurants: PublicDiscoveryRestaurantPayload[]
  nextCursor: string | null
}

const BOOST_KM = 1

function boostTier(item: PublicDiscoveryRestaurantPayload): number {
  return discoveryBoostTier(item.prestigeLevel ? { level: item.prestigeLevel, top10: item.leagueTop10 === true, champion: item.leagueChampion === true, cardFrame: null, bookings: 0 } : undefined)
}

function sortDiscovery(
  items: PublicDiscoveryRestaurantPayload[],
  near?: { lat: number; lng: number },
): PublicDiscoveryRestaurantPayload[] {
  return items.sort((left, right) => {
    // Los locales de Lunelia siempre antes que las fichas sin reclamar.
    if (Boolean(left.unclaimed) !== Boolean(right.unclaimed)) {
      return left.unclaimed ? 1 : -1
    }
    if (left.discoveryFeatured !== right.discoveryFeatured) {
      return left.discoveryFeatured ? -1 : 1
    }
    const leftTier = boostTier(left)
    const rightTier = boostTier(right)
    if (near && left.latitude != null && left.longitude != null && right.latitude != null && right.longitude != null) {
      // Cerca de ti manda la distancia; cada escalón de prestigio cuenta como 1 km menos.
      return (distanceKm(near, { lat: left.latitude, lng: left.longitude }) - leftTier * BOOST_KM)
        - (distanceKm(near, { lat: right.latitude, lng: right.longitude }) - rightTier * BOOST_KM)
    }
    return rightTier - leftTier
      || right.reviewCount - left.reviewCount || left.name.localeCompare(right.name, 'es')
  })
}

/**
 * Listado público, pensado para miles de restaurantes: nunca lee la colección
 * entera. Tres modos: cerca de un punto (celdas geohash), por ciudad, o los más
 * valorados de toda España por páginas.
 */
export async function listPublicDiscoveryRestaurants(query: DiscoveryQuery = {}): Promise<DiscoveryPage> {
  const capped = Math.min(Math.max(1, Math.floor(query.limit ?? PUBLIC_DISCOVERY_LIMIT)), PUBLIC_DISCOVERY_LIMIT)
  const indexed = adminDb.collection(COLLECTIONS.restaurantIndex)
  const [featuredByPlan, boosts] = await Promise.all([
    loadCompanyIdsWithFeaturedPlan(),
    discoveryBoosts().catch((error) => {
      console.error('Discovery boosts error:', error)
      return new Map<string, DiscoveryBoost>()
    }),
  ])
  const toPayload = (docs: FirebaseFirestore.QueryDocumentSnapshot[]) => docs
    .map((docSnap) => mapRestaurantIndexDoc(docSnap.id, docSnap.data()))
    .filter((item): item is PublicDiscoveryRestaurantPayload => item !== null)
    .map((item) => {
      const boost = boosts.get(item.id)
      return {
        ...item,
        ...(featuredByPlan.has(item.id) ? { discoveryFeatured: true } : {}),
        ...(boost ? { prestigeLevel: boost.level, leagueTop10: boost.top10, ...(boost.champion ? { leagueChampion: true } : {}), ...(boost.cardFrame ? { cardFrame: boost.cardFrame } : {}), ...(boost.bookings > 0 ? { monthBookings: boost.bookings } : {}) } : {}),
      }
    })

  if (query.near) {
    const { lat, lng, radiusKm } = query.near
    const prefixes = geohashPrefixesForRadius(lat, lng, radiusKm)
    const perCell = Math.max(10, Math.ceil(capped * 1.5 / prefixes.length))
    // Primero los locales de Lunelia; las fichas sin reclamar solo rellenan los huecos.
    const nearby = async (field: 'geohash' | 'unclaimedGeohash', cellLimit = perCell) => {
    const snapshots = await Promise.all(prefixes.map((prefix) => indexed
      .orderBy(field)
      .startAt(prefix)
      .endAt(`${prefix}`)
      .limit(cellLimit)
      .get()))
    const unique = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>()
    for (const snap of snapshots) {
      for (const docSnap of snap.docs) unique.set(docSnap.id, docSnap)
    }
    return toPayload([...unique.values()]).filter((item) => (
      item.latitude != null
      && item.longitude != null
      && distanceKm({ lat, lng }, { lat: item.latitude, lng: item.longitude }) <= radiusKm
    ))
    }
    const inRadius = await nearby('geohash')
    const seen = new Set(inRadius.map((item) => item.id))
    const fill = inRadius.length < capped
      // Cada zona puede traer todos los huecos libres: suelen estar juntas en una o dos zonas.
      ? (await nearby('unclaimedGeohash', capped - inRadius.length)).filter((item) => !seen.has(item.id))
      : []
    return { restaurants: sortDiscovery([...inRadius, ...fill], { lat, lng }).slice(0, capped), nextCursor: null }
  }

  if (query.q) {
    const key = searchKeyFor(query.q)
    if (!key) return { restaurants: [], nextCursor: null }
    const words = normalizeSearchWords(query.q)
    const snapshot = await indexed.where('searchWords', 'array-contains', key).limit(capped).get()
    // Las demás palabras, en cualquier orden y sin tildes, como en la pantalla.
    const dishesById = new Map(snapshot.docs.map((docSnap) => [docSnap.id, asStringArray(docSnap.get('dishNames'), DISH_NAMES_MAX)]))
    const matches = toPayload(snapshot.docs)
      .filter((item) => {
        const haystack = normalizeSearchWords(`${item.name} ${item.municipality} ${item.location} ${item.searchText}`).join(' ')
        return words.every((word) => haystack.includes(word))
      })
      .map((item) => {
        const dishes = matchingDishes(dishesById.get(item.id) ?? [], query.q ?? '', item.name)
        return dishes.length > 0 ? { ...item, matchedDishes: dishes } : item
      })
    return { restaurants: sortDiscovery(matches), nextCursor: null }
  }

  if (query.city) {
    // Por páginas: primero todos los locales de Lunelia de la ciudad y luego las fichas sin
    // reclamar. El cursor (última ficha vista) dice por cuál de las dos listas se iba.
    const city = cityKey(query.city)
    const cursorSnap = query.cursor && /^[A-Za-z0-9_-]{1,128}$/.test(query.cursor) ? await indexed.doc(query.cursor).get() : null
    const inFill = cursorSnap?.exists === true && cursorSnap.get('unclaimedCityKey') === city
    const cityPage = async (field: 'municipalityKey' | 'unclaimedCityKey', size: number, after: FirebaseFirestore.DocumentSnapshot | null) => {
      const ordered = indexed.where(field, '==', city).orderBy('__name__').limit(size)
      return (await (after ? ordered.startAfter(after) : ordered).get()).docs
    }
    const own = inFill ? [] : await cityPage('municipalityKey', capped, cursorSnap?.exists ? cursorSnap : null)
    const fill = own.length < capped
      ? await cityPage('unclaimedCityKey', capped - own.length, inFill ? cursorSnap : null)
      : []
    const docs = [...own, ...fill]
    return { restaurants: sortDiscovery(toPayload(docs)), nextCursor: docs.length === capped ? docs[docs.length - 1].id : null }
  }

  // General, por páginas: primero los locales de Lunelia y luego las fichas sin reclamar;
  // dentro, los más valorados. El desempate por id es obligatorio: sin él la base no
  // ordena igual dos veces los que tienen las mismas reseñas, y entre páginas unos
  // locales salían repetidos y más de la mitad no salían nunca.
  // `unclaimed` tiene que existir en todas las fichas del índice (lo pone
  // buildRestaurantIndexPayload; las antiguas, scripts/backfill-unclaimed-flag.mjs).
  let ranked = indexed
    .orderBy('unclaimed', 'asc')
    .orderBy('reviewCount', 'desc')
    .orderBy('__name__', 'desc')
    .limit(capped)
  if (query.cursor && /^[A-Za-z0-9_-]{1,128}$/.test(query.cursor)) {
    const cursorSnap = await indexed.doc(query.cursor).get()
    if (cursorSnap.exists) {
      ranked = ranked.startAfter(cursorSnap)
    }
  }
  const snapshot = await ranked.get()
  const nextCursor = snapshot.size === capped ? snapshot.docs[snapshot.docs.length - 1].id : null
  return { restaurants: sortDiscovery(toPayload(snapshot.docs)), nextCursor }
}

/** Datos que no están en el documento del local: mesas y platos de la carta. */
export interface RestaurantIndexExtras {
  bookableTables: number
  /** Nombres de los platos de las cartas publicadas (para buscar por plato). */
  dishNames: string[]
  /** Unos pocos platos con foto (pancarta de platos de Buscar). */
  photoDishes?: PhotoDish[]
}

export function buildRestaurantIndexPayload(
  companyId: string,
  data: FirebaseFirestore.DocumentData,
  extras?: RestaurantIndexExtras,
): RestaurantIndexDoc {
  const name = asString(data.name)
  const location = asString(data.location)
  const municipality = asString(data.municipality)
  const country = asString(data.country)
  const postalCode = asString(data.postalCode)
  const description = asString(data.description)
  const photos = Array.isArray(data.photos) ? data.photos.filter((p): p is string => typeof p === 'string') : []
  const videos = Array.isArray(data.videos) ? data.videos.filter((p): p is string => typeof p === 'string') : []
  const characteristics = asStringArray(data.characteristics)
  const venueTypes = asStringArray(data.venueTypes)
  const amenities = asStringArray(data.amenities)
  const priceRange = asString(data.priceRange)
  const logoUrl = asString(data.logoUrl)
  // La foto que el local marca como principal (★), no siempre la primera que subió.
  const photoUrl = companyMainPhoto(data) || logoUrl
  const latitude = asNumber(data.latitude)
  const longitude = asNumber(data.longitude)

  return {
    companyId,
    name,
    slug: asString(data.slug),
    location,
    municipality,
    country,
    postalCode,
    latitude,
    longitude,
    // Sin reclamar: campos de zona y ciudad aparte, para que solo rellenen huecos en Buscar
    // y nunca quiten sitio a los locales que sí están en Lunelia.
    ...(latitude != null && longitude != null
      ? data.unclaimed === true
        ? { unclaimedGeohash: encodeGeohash(latitude, longitude) }
        : { geohash: encodeGeohash(latitude, longitude) }
      : {}),
    ...(data.unclaimed === true
      ? { unclaimedCityKey: cityKey(municipality) }
      : { municipalityKey: cityKey(municipality) }),
    photoUrl,
    logoUrl,
    characteristics,
    venueTypes,
    amenities,
    priceRange,
    searchText: [name, location, municipality, country, description, priceRange, ...characteristics, ...venueTypes, ...amenities, ...(extras?.dishNames ?? [])]
      .join(' ')
      .toLowerCase()
      .slice(0, 20000),
    searchWords: searchWordsFor({
      prefixed: [name, municipality, ...venueTypes],
      whole: [location, ...characteristics, ...amenities],
      dishes: extras?.dishNames ?? [],
    }),
    ...(extras ? { dishNames: extras.dishNames.map((dish) => dish.slice(0, 80)).slice(0, DISH_NAMES_MAX) } : {}),
    ...(extras ? { photoDishes: asPhotoDishes(extras.photoDishes ?? []) } : {}),
    ...(extras ? { canReserve: buildBookingRules(data, extras.bookableTables).canReserve } : {}),
    reviewCount: typeof data.reviewCount === 'number' ? data.reviewCount : 0,
    reviewRatingSum: typeof data.reviewRatingSum === 'number' ? data.reviewRatingSum : 0,
    reviewAdelinas: typeof data.reviewAdelinas === 'number' ? data.reviewAdelinas : 0,
    reservationMode: data.reservationMode === 'required' || data.reservationMode === 'none'
      ? data.reservationMode
      : 'optional',
    unclaimed: data.unclaimed === true,
    showcase: data.showcase === true,
    // Desactivado por el dueño o por el admin: fuera de Buscar.
    deactivated: data.deactivated === true || data.deactivatedByAdmin === true,
    hasProfile: Boolean(
      description
      || municipality
      || postalCode
      || country
      || characteristics.length
      || venueTypes.length
      || amenities.length
      || photos.length
      || videos.length,
    ),
    ...(typeof data.discoveryFeatured === 'boolean'
      ? { discoveryFeatured: data.discoveryFeatured === true }
      : {}),
    schedule: compactDiscoverySchedule(data.schedule),
    updatedAt: FieldValue.serverTimestamp(),
  }
}

export async function syncRestaurantIndex(
  companyId: string,
  data?: FirebaseFirestore.DocumentData | null,
): Promise<void> {
  const indexRef = adminDb.collection(COLLECTIONS.restaurantIndex).doc(companyId)
  if (!data) {
    await indexRef.delete().catch(() => undefined)
    return
  }
  const extras = await loadRestaurantIndexExtras(companyId, data).catch((error) => {
    console.error('Restaurant index extras error:', error)
    return undefined
  })
  await indexRef.set(buildRestaurantIndexPayload(companyId, data, extras), { merge: true })
}

/** Mesas reservables y platos de las cartas publicadas del local. */
export async function loadRestaurantIndexExtras(
  companyId: string,
  data: FirebaseFirestore.DocumentData,
): Promise<RestaurantIndexExtras> {
  // Los límites del plan (mesas, cartas) vienen del catálogo: en los disparadores no está cargado.
  await ensureRemoteCatalog()
  const [bookableTables, menu] = await Promise.all([
    countBookableTables(companyId, data.planId),
    listStoredPublicCompanyMenu(companyId).catch(() => ({ boards: [], nodes: [] })),
  ])
  const dishNames = [...new Set(
    menu.nodes
      .filter((node) => node.nodeType === 'product' && node.name.trim())
      .map((node) => node.name.trim()),
  )].slice(0, 400)
  // Platos con foto (los primeros de la carta), uno por nombre.
  const seen = new Set<string>()
  const photoDishes = menu.nodes
    .filter((node) => node.nodeType === 'product' && node.name.trim() && node.photoUrl.trim())
    .filter((node) => {
      const key = node.name.trim().toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .map((node) => ({
      name: node.name,
      description: node.description,
      photoUrl: node.photoUrl,
      priceCents: node.priceCents,
      priceCurrency: node.priceCurrency,
    }))
  return { bookableTables, dishNames, photoDishes: asPhotoDishes(photoDishes) }
}
