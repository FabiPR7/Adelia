import { FOOD_CATEGORIES, restaurantMatchesFoodCategory } from '../data/foodCategories'
import { getDiscoveryAverageRating, restaurantMatchesVenueKind, type PublicDiscoveryRestaurant } from './publicDiscovery'
import {
  matchesOpenHoursFilter,
  openingSoonList,
  type OpenHoursFilter,
} from './openingHoursFilter'
import type { DiscoveryVenueKind } from '../data/companyProfileFacilities'

/**
 * Los filtros de Buscar en una sola ventana («Filtros»): horario y día, precio,
 * comida, tipo de local, servicios, reservable y bien valorados.
 */
export interface DiscoveryFilters {
  hours: OpenHoursFilter | null
  /** Rangos de precio «1» a «4» (€ a €€€€): vale cualquiera de los marcados. */
  prices: string[]
  /** Tipos de comida (ids de foodCategories): vale cualquiera. */
  foods: string[]
  venue: DiscoveryVenueKind | ''
  /** Servicios (ids de COMPANY_AMENITIES): tiene que tenerlos todos. */
  amenities: string[]
  /** Solo los que se pueden reservar por Adelia. */
  bookable: boolean
  /** Solo los de 4 Adelinas o más. */
  topRated: boolean
}

export const EMPTY_DISCOVERY_FILTERS: DiscoveryFilters = {
  hours: null,
  prices: [],
  foods: [],
  venue: '',
  amenities: [],
  bookable: false,
  topRated: false,
}

export const TOP_RATED_MIN = 4

/** Cuántos filtros hay puestos (para el número del botón). */
export function countActiveFilters(filters: DiscoveryFilters): number {
  return (filters.hours ? 1 : 0)
    + filters.prices.length
    + filters.foods.length
    + (filters.venue ? 1 : 0)
    + filters.amenities.length
    + (filters.bookable ? 1 : 0)
    + (filters.topRated ? 1 : 0)
}

/** Aplica todos los filtros. Con «Abre pronto» devuelve la lista en el orden en que abren. */
export function applyDiscoveryFilters<T extends PublicDiscoveryRestaurant>(
  items: T[],
  filters: DiscoveryFilters,
  now = new Date(),
): { items: T[]; soonWithinWindow: boolean } {
  const foods = FOOD_CATEGORIES.filter((category) => filters.foods.includes(category.id))
  const prices = new Set(filters.prices)
  let result = items.filter((item) => {
    if (prices.size > 0 && !prices.has(item.priceRange)) return false
    if (foods.length > 0 && !foods.some((category) => restaurantMatchesFoodCategory(item, category))) return false
    if (!restaurantMatchesVenueKind(item, filters.venue)) return false
    if (filters.amenities.length > 0 && !filters.amenities.every((id) => item.amenities.includes(id))) return false
    if (filters.bookable && !item.canReserve) return false
    if (filters.topRated && (item.reviewCount === 0 || getDiscoveryAverageRating(item) < TOP_RATED_MIN)) return false
    return true
  })
  let soonWithinWindow = true
  if (filters.hours?.kind === 'soon') {
    const soon = openingSoonList(result, now)
    result = soon.items
    soonWithinWindow = soon.withinWindow
  } else if (filters.hours) {
    const hours = filters.hours
    result = result.filter((item) => matchesOpenHoursFilter(item.schedule, hours, now))
  }
  return { items: result, soonWithinWindow }
}
