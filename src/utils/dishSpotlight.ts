// Pancarta de platos de Buscar (web y app): elige platos con foto al azar,
// repartidos entre restaurantes distintos. Si hay pocos locales con fotos,
// se repiten locales hasta llenar la lista.

export interface SpotlightDishInput {
  name: string
  description: string
  photoUrl: string
  priceCents: number | null
  priceCurrency: string
}

export interface SpotlightRestaurantInput {
  id: string
  name: string
  slug: string
  photoDishes?: SpotlightDishInput[]
}

export interface SpotlightDish<R extends SpotlightRestaurantInput = SpotlightRestaurantInput> {
  key: string
  dish: SpotlightDishInput
  restaurant: R
}

/** Cuántos platos va pasando la pancarta. */
export const SPOTLIGHT_MAX = 10
/** Cada cuánto cambia de plato (ms). */
export const SPOTLIGHT_INTERVAL_MS = 5500

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items]
  for (let index = out.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1))
    ;[out[index], out[other]] = [out[other], out[index]]
  }
  return out
}

/**
 * Hasta `max` platos al azar: primero uno de cada restaurante (en orden al azar),
 * luego un segundo de cada uno, y así. Nunca el mismo plato dos veces.
 */
export function pickSpotlightDishes<R extends SpotlightRestaurantInput>(
  restaurants: readonly R[],
  max = SPOTLIGHT_MAX,
  random: () => number = Math.random,
): SpotlightDish<R>[] {
  const seen = new Set<string>()
  const queues = shuffled(
    restaurants.filter((restaurant) => restaurant.photoDishes && restaurant.photoDishes.length > 0),
    random,
  ).map((restaurant) => ({
    restaurant,
    dishes: shuffled(restaurant.photoDishes ?? [], random),
  }))

  const picked: SpotlightDish<R>[] = []
  let progressed = true
  while (picked.length < max && progressed) {
    progressed = false
    for (const queue of queues) {
      if (picked.length >= max) break
      const dish = queue.dishes.shift()
      if (!dish) continue
      progressed = true
      const key = `${queue.restaurant.id}:${dish.name.toLowerCase()}`
      if (seen.has(key)) continue
      seen.add(key)
      picked.push({ key, dish, restaurant: queue.restaurant })
    }
  }
  return picked
}

/** Precio como en la carta: «12,50 €». Vacío si el plato no tiene precio. */
export function formatSpotlightPrice(priceCents: number | null, currency = 'EUR'): string {
  if (priceCents == null) return ''
  try {
    return new Intl.NumberFormat('es-ES', { style: 'currency', currency }).format(priceCents / 100)
  } catch {
    return `${(priceCents / 100).toFixed(2).replace('.', ',')} ${currency}`
  }
}
