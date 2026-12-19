import type { Company } from '../types'
import type { PublicBookingCompany } from '../services/publicApi'
import { ADELINA_RATING_SLOTS, computeAverageReviewRating, getAdelinaSlotStates, type AdelinaSlotState } from '../types/review'
import { haversineDistanceKm } from './geo'
import { isValidMapCoordinates } from './mapCoordinates'
import { ensureHttpsUrl } from './cloudinaryUrl'
import {
  companyFacilitySearchTerms,
  venueTypesIncludeKind,
  type DiscoveryVenueKind,
} from '../data/companyProfileFacilities'
import { parseCompanyReservationMode } from '../data/companyReservationMode'

export interface PublicDiscoveryRestaurant {
  /** Ficha sin reclamar (datos públicos, foto ilustrativa): siempre después de los locales de Lunelia. */
  unclaimed?: boolean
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
  priceRange: import('../data/companyProfileFacilities').CompanyPriceRange
  searchText: string
  reviewCount: number
  reviewRatingSum: number
  reviewAdelinas: number
  discoveryFeatured: boolean
  /** Nivel de la Liga Lunelia (1-10). */
  prestigeLevel?: number
  /** Top 10 de su ciudad en alguna liga este mes o el anterior. */
  leagueTop10?: boolean
  /** 1.º de su ciudad el mes pasado: borde de Campeón en su tarjeta. */
  leagueChampion?: boolean
  /** Marco de la tarjeta que eligió el local en Compite. */
  cardFrame?: string
  /** Asistencias de este mes y el anterior (para «Lo más pedido»). */
  monthBookings?: number
  reservationMode: import('../data/companyReservationMode').CompanyReservationMode
  /** Se puede reservar ahora por Lunelia (lo decide el servidor: modo del local y mesas). */
  canReserve: boolean
  /** Horario de la semana: para «Abierto ahora», «Abre pronto» y «A las…». */
  schedule?: import('./openingHoursFilter').DiscoveryWeekSchedule
  /** Al buscar un plato: los de su carta que coinciden (lo dice el servidor). */
  matchedDishes?: string[]
  /** Platos con foto de su carta (pancarta de platos de Buscar). */
  photoDishes?: DiscoveryPhotoDish[]
}

/** Plato con foto de la carta de un local (lo manda el servidor). */
export interface DiscoveryPhotoDish {
  name: string
  description: string
  photoUrl: string
  priceCents: number | null
  priceCurrency: string
}

export function getDiscoveryAverageRating(
  restaurant: Pick<PublicDiscoveryRestaurant, 'reviewCount' | 'reviewRatingSum'>,
): number {
  return computeAverageReviewRating(restaurant.reviewRatingSum, restaurant.reviewCount)
}

export function getDiscoveryAdelinaSlotStates(
  restaurant: Pick<PublicDiscoveryRestaurant, 'reviewCount' | 'reviewRatingSum'>,
): AdelinaSlotState[] {
  if (restaurant.reviewCount <= 0) {
    return Array.from({ length: ADELINA_RATING_SLOTS }, () => 'empty')
  }

  return getAdelinaSlotStates(getDiscoveryAverageRating(restaurant), restaurant.reviewCount)
}

export function getDiscoveryReviewAdelinas(
  restaurant: Pick<PublicDiscoveryRestaurant, 'reviewAdelinas'>,
): number {
  return Math.max(0, restaurant.reviewAdelinas)
}

export function formatDiscoveryRatingBadge(
  restaurant: Pick<PublicDiscoveryRestaurant, 'reviewCount' | 'reviewRatingSum'>,
): string | null {
  if (restaurant.reviewCount <= 0) {
    return null
  }

  return getDiscoveryAverageRating(restaurant).toLocaleString('es-ES', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  })
}

export function mapCompanyToPublicBooking(company: Company): PublicBookingCompany {
  return {
    id: company.id,
    name: company.name,
    slug: company.slug,
    planId: company.planId,
    phone: company.phone,
    contactEmail: company.contactEmail,
    location: company.location,
    municipality: company.municipality,
    country: company.country,
    postalCode: company.postalCode,
    description: company.description,
    logoUrl: company.logoUrl,
    photos: company.photos ?? [],
    mainPhotoIndex: company.mainPhotoIndex ?? 0,
    videos: company.videos ?? [],
    characteristics: company.characteristics ?? [],
    venueTypes: company.venueTypes ?? [],
    amenities: company.amenities ?? [],
    priceRange: company.priceRange ?? '',
    latitude: company.latitude,
    longitude: company.longitude,
    timeSlotMinutes: company.timeSlotMinutes,
    reservationMode: parseCompanyReservationMode(company.reservationMode),
    schedule: company.schedule,
    floorPlan: company.floorPlan,
    floorPlans: company.floorPlans?.length ? company.floorPlans : [company.floorPlan],
    reviewCount: company.reviewCount ?? 0,
    reviewRatingSum: company.reviewRatingSum ?? 0,
    reviewAdelinas: company.reviewAdelinas ?? 0,
    depositMinPax: company.depositMinPax ?? null,
    depositPerGuestCents: company.depositPerGuestCents ?? null,
    depositEnabled: company.depositEnabled ?? false,
    depositCancellationHours: company.depositCancellationHours ?? null,
    stripeAccountId: company.stripeAccountId ?? null,
    stripeChargesEnabled: company.stripeChargesEnabled ?? false,
    stripeDetailsSubmitted: company.stripeDetailsSubmitted ?? false,
  }
}

export function mapCompanyToDiscoveryRestaurant(company: Company): PublicDiscoveryRestaurant {
  const photoUrl = ensureHttpsUrl(company.photos?.[0] ?? company.logoUrl ?? '')
  const hasPin = isValidMapCoordinates(company.latitude, company.longitude)

  return {
    id: company.id,
    name: company.name,
    slug: company.slug,
    location: company.location,
    municipality: company.municipality,
    country: company.country,
    latitude: hasPin ? (company.latitude as number) : null,
    longitude: hasPin ? (company.longitude as number) : null,
    photoUrl,
    characteristics: company.characteristics ?? [],
    venueTypes: company.venueTypes ?? [],
    amenities: company.amenities ?? [],
    priceRange: company.priceRange ?? '',
    searchText: [
      company.name,
      company.location,
      company.municipality,
      company.country,
      company.description,
      ...(company.characteristics ?? []),
      ...companyFacilitySearchTerms(
        company.venueTypes ?? [],
        company.amenities ?? [],
        company.priceRange ?? '',
      ),
    ]
      .join(' ')
      .toLowerCase(),
    reviewCount: company.reviewCount ?? 0,
    reviewRatingSum: company.reviewRatingSum ?? 0,
    reviewAdelinas: company.reviewAdelinas ?? 0,
    discoveryFeatured: company.discoveryFeatured === true,
    reservationMode: parseCompanyReservationMode(company.reservationMode),
    canReserve: parseCompanyReservationMode(company.reservationMode) !== 'none',
    ...(company.schedule ? { schedule: company.schedule } : {}),
  }
}

export function restaurantHasMapPin(restaurant: Pick<PublicDiscoveryRestaurant, 'latitude' | 'longitude'>): boolean {
  return isValidMapCoordinates(restaurant.latitude, restaurant.longitude)
}

export function pickNearbyRestaurants(
  restaurants: PublicDiscoveryRestaurant[],
  origin: { lat: number; lng: number },
  maxKm: number,
  fallbackCount = 12,
): Array<PublicDiscoveryRestaurant & { distanceKm: number }> {
  const withDistance = restaurants
    .filter(restaurantHasMapPin)
    .map((restaurant) => ({
      ...restaurant,
      distanceKm: haversineDistanceKm(origin, {
        lat: restaurant.latitude as number,
        lng: restaurant.longitude as number,
      }),
    }))
    .sort((left, right) => left.distanceKm - right.distanceKm)

  const within = withDistance.filter((restaurant) => restaurant.distanceKm <= maxKm)
  if (within.length > 0) {
    return within.slice(0, Math.max(40, fallbackCount))
  }

  return withDistance.slice(0, fallbackCount)
}

function normalizeSearch(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

export function restaurantMatchesVenueKind(
  restaurant: Pick<PublicDiscoveryRestaurant, 'venueTypes'>,
  kind: DiscoveryVenueKind | '',
): boolean {
  if (!kind) {
    return true
  }

  if (restaurant.venueTypes.length === 0) {
    return kind === 'restaurant'
  }

  // Un local que es bar y restaurante sale en los dos filtros (antes solo contaba el primero).
  return venueTypesIncludeKind(restaurant.venueTypes, kind)
}

export function filterDiscoveryRestaurants(
  restaurants: PublicDiscoveryRestaurant[],
  query: string,
  zone: string,
): PublicDiscoveryRestaurant[] {
  const normalizedQuery = normalizeSearch(query)
  const normalizedZone = normalizeSearch(zone)

  return restaurants.filter((restaurant) => {
    const matchesZone = !normalizedZone
      || normalizeSearch(restaurant.municipality) === normalizedZone
      || normalizeSearch(restaurant.location).includes(normalizedZone)
      || normalizeSearch(restaurant.municipality).includes(normalizedZone)

    if (!matchesZone) {
      return false
    }

    if (!normalizedQuery) {
      return true
    }

    // Sin tildes en los dos lados («logrono» encuentra «Logroño») y cada palabra
    // en cualquier orden («ginza sushi» encuentra «Sushi Ginza»).
    const haystack = normalizeSearch(`${restaurant.searchText} ${restaurant.name} ${restaurant.municipality} ${restaurant.location}`)
    return normalizedQuery.split(/\s+/).every((word) => haystack.includes(word))
  })
}

export function restaurantsForDiscoveryMap(
  restaurants: PublicDiscoveryRestaurant[],
  origin: { lat: number; lng: number } | null,
  limit = 40,
): Array<PublicDiscoveryRestaurant & { distanceKm?: number }> {
  if (!origin) {
    return restaurants.filter(restaurantHasMapPin).slice(0, limit)
  }

  return pickNearbyRestaurants(restaurants, origin, Number.POSITIVE_INFINITY, limit)
}

export function splitRestaurantsForCarousels(restaurants: PublicDiscoveryRestaurant[]) {
  if (restaurants.length <= 1) {
    return {
      primary: restaurants,
      secondary: [],
    }
  }

  const midpoint = Math.ceil(restaurants.length / 2)

  return {
    primary: restaurants.slice(0, midpoint),
    secondary: [...restaurants.slice(midpoint)].reverse(),
  }
}

/** Con pocos locales cada fila lleva todos (la segunda desplazada) para no repetir tres tarjetas en bucle. */
export const MIN_RESTAURANTS_TO_SPLIT_CAROUSELS = 12

export function restaurantsForCarouselRows(restaurants: PublicDiscoveryRestaurant[]) {
  if (restaurants.length >= MIN_RESTAURANTS_TO_SPLIT_CAROUSELS) {
    return splitRestaurantsForCarousels(restaurants)
  }

  if (restaurants.length <= 1) {
    return { primary: restaurants, secondary: [] }
  }

  const half = Math.ceil(restaurants.length / 2)

  return {
    primary: restaurants,
    secondary: [...restaurants.slice(half), ...restaurants.slice(0, half)],
  }
}

export function buildRestaurantGeocodeQuery(restaurant: PublicDiscoveryRestaurant): string {
  const parts = [restaurant.location, restaurant.municipality, restaurant.country]
    .map((value) => value.trim())
    .filter(Boolean)

  return parts.join(', ') || restaurant.name
}

/** Igual que en el servidor: 3 Diamante, 2 Oro, 1 Plata o Top 10, 0 el resto. */
export function discoveryBoostTier(restaurant: Pick<PublicDiscoveryRestaurant, 'prestigeLevel' | 'leagueTop10' | 'leagueChampion'>): number {
  const level = restaurant.prestigeLevel ?? 0
  if (level >= 9) return 3
  if (level >= 7 || restaurant.leagueChampion === true) return 2
  return level >= 4 || restaurant.leagueTop10 === true ? 1 : 0
}

/** Cada escalón de prestigio cuenta como 1 km menos al ordenar por cercanía. */
const BOOST_KM = 1

export function sortRestaurantsByDistance(
  restaurants: PublicDiscoveryRestaurant[],
  distancesKm: Record<string, number>,
): PublicDiscoveryRestaurant[] {
  return [...restaurants].sort((left, right) => {
    // Los locales de Lunelia siempre antes que las fichas sin reclamar.
    if (Boolean(left.unclaimed) !== Boolean(right.unclaimed)) return left.unclaimed ? 1 : -1
    const leftDistance = (distancesKm[left.slug] ?? Number.POSITIVE_INFINITY) - discoveryBoostTier(left) * BOOST_KM
    const rightDistance = (distancesKm[right.slug] ?? Number.POSITIVE_INFINITY) - discoveryBoostTier(right) * BOOST_KM
    return leftDistance - rightDistance
  })
}

export function collectDiscoveryZones(restaurants: PublicDiscoveryRestaurant[]): string[] {
  const zones = new Set<string>()

  for (const restaurant of restaurants) {
    if (restaurant.municipality.trim()) {
      zones.add(restaurant.municipality.trim())
    } else if (restaurant.location.trim()) {
      zones.add(restaurant.location.trim())
    }
  }

  return [...zones].sort((left, right) => left.localeCompare(right, 'es'))
}

/**
 * «Lo más pedido»: los que más asistencias tienen este mes y el anterior (las que cuentan
 * en la liga). Antes se ordenaba por Lunis de reseñas y solía salir lo mismo que en
 * «Mejor valorados». Solo los que tienen alguna.
 */
export function sortRestaurantsByBookings(
  restaurants: PublicDiscoveryRestaurant[],
): PublicDiscoveryRestaurant[] {
  return restaurants
    .filter((restaurant) => (restaurant.monthBookings ?? 0) > 0)
    .sort((left, right) => (right.monthBookings ?? 0) - (left.monthBookings ?? 0)
      || getDiscoveryAverageRating(right) - getDiscoveryAverageRating(left))
}

/** «Mejor valorados»: con al menos 3 reseñas (un 5 con una sola reseña no es «el mejor»). */
export const TOP_RATED_MIN_REVIEWS = 3

export function sortRestaurantsByReviewRating(
  restaurants: PublicDiscoveryRestaurant[],
): PublicDiscoveryRestaurant[] {
  return [...restaurants].sort(
    (left, right) => getDiscoveryAverageRating(right) - getDiscoveryAverageRating(left)
      || getDiscoveryReviewAdelinas(right) - getDiscoveryReviewAdelinas(left),
  )
}
