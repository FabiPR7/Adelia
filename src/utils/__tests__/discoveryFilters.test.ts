import { describe, expect, it } from 'vitest'
import { applyDiscoveryFilters, countActiveFilters, EMPTY_DISCOVERY_FILTERS } from '../discoveryFilters'
import { matchesOpenHoursFilter, openHoursCaption, openHoursTitle } from '../openingHoursFilter'
import type { PublicDiscoveryRestaurant } from '../publicDiscovery'

const day = (open: string, close: string) => ({ active: true, open, close, periods: [{ open, close }] })

function restaurant(patch: Partial<PublicDiscoveryRestaurant>): PublicDiscoveryRestaurant {
  return {
    id: patch.slug ?? 'x', name: 'X', slug: 'x', location: '', municipality: 'Logroño', country: 'España',
    latitude: null, longitude: null, photoUrl: '', characteristics: [], venueTypes: ['restaurant'], amenities: [],
    priceRange: '', searchText: '', reviewCount: 0, reviewRatingSum: 0, reviewAdelinas: 0, discoveryFeatured: false,
    reservationMode: 'optional', canReserve: true, ...patch,
  }
}

const sushi = restaurant({ slug: 'sushi', characteristics: ['Sushi'], priceRange: '3', amenities: ['terrace', 'wifi'], reviewCount: 2, reviewRatingSum: 9, schedule: { tuesday: day('13:00', '23:00') } })
const burger = restaurant({ slug: 'burger', characteristics: ['Hamburguesas'], priceRange: '1', venueTypes: ['bar'], canReserve: false, schedule: { monday: day('12:00', '16:00') } })
const all = [sushi, burger]
const slugs = (filters: Partial<typeof EMPTY_DISCOVERY_FILTERS>) =>
  applyDiscoveryFilters(all, { ...EMPTY_DISCOVERY_FILTERS, ...filters }).items.map((item) => item.slug)

describe('botón Filtros de Buscar', () => {
  it('precio, comida, tipo, servicios, reservable y valoración', () => {
    expect(slugs({ prices: ['1', '2'] })).toEqual(['burger'])
    expect(slugs({ foods: ['sushi'] })).toEqual(['sushi'])
    expect(slugs({ foods: ['sushi', 'hamburguesas'] })).toEqual(['sushi', 'burger'])
    expect(slugs({ venue: 'bar' })).toEqual(['burger'])
    expect(slugs({ amenities: ['terrace', 'wifi'] })).toEqual(['sushi'])
    expect(slugs({ amenities: ['terrace', 'parking'] })).toEqual([])
    expect(slugs({ bookable: true })).toEqual(['sushi'])
    expect(slugs({ topRated: true })).toEqual(['sushi'])
  })

  it('cuenta los filtros puestos', () => {
    expect(countActiveFilters(EMPTY_DISCOVERY_FILTERS)).toBe(0)
    expect(countActiveFilters({ ...EMPTY_DISCOVERY_FILTERS, prices: ['1', '2'], venue: 'bar', hours: { kind: 'now' } })).toBe(4)
  })

  it('abierto un día concreto, con o sin hora', () => {
    // 2 = martes
    expect(slugs({ hours: { kind: 'at', time: '', day: 2 } })).toEqual(['sushi'])
    expect(slugs({ hours: { kind: 'at', time: '22:00', day: 2 } })).toEqual(['sushi'])
    expect(slugs({ hours: { kind: 'at', time: '23:30', day: 2 } })).toEqual([])
    expect(matchesOpenHoursFilter(burger.schedule, { kind: 'at', time: '', day: 1 })).toBe(true)
    expect(openHoursCaption(sushi.schedule, { kind: 'at', time: '', day: 2 })).toBe('13:00–23:00')
    expect(openHoursTitle({ kind: 'at', time: '21:00', day: 2 }, new Date('2026-12-07T10:00:00+01:00'))).toBe('Abiertos mañana a las 21:00')
    expect(openHoursTitle({ kind: 'at', time: '', day: 5 }, new Date('2026-12-07T10:00:00+01:00'))).toBe('Abiertos el viernes')
  })
})
