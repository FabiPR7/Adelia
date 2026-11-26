import { useEffect, useState } from 'react'
import type { ShowcaseItem } from '../data/showcase'

const API_BASE = import.meta.env.VITE_API_URL ?? ''

/** Prestigio público de un local (nivel, campeón, marco, vitrina). Mismo API que la ficha. */
export interface RestaurantPrestigeData {
  level: number
  levelTitle: string
  prestige: { id: 'bronze' | 'silver' | 'gold' | 'diamond'; label: string }
  trophies: Array<{ month: string; league: 'reservations' | 'promotions' | 'rating' | 'rising'; rank: number }>
  badges: Array<{ id: string; name: string; tier: 'bronze' | 'silver' | 'gold' }>
  showcase?: string[]
  showcaseItems?: ShowcaseItem[]
  champion?: boolean
  cardFrame?: string | null
}

// Una sola petición por local aunque lo usen la vitrina y el tema de la ficha.
const cache = new Map<string, Promise<RestaurantPrestigeData | null>>()

function loadPrestige(slug: string): Promise<RestaurantPrestigeData | null> {
  let promise = cache.get(slug)
  if (!promise) {
    promise = fetch(`${API_BASE}/api/public/discovery/prestige/${encodeURIComponent(slug)}`)
      .then((response) => (response.ok ? (response.json() as Promise<RestaurantPrestigeData>) : null))
      .catch(() => null)
    cache.set(slug, promise)
    // Caduca a los 5 minutos (por si cambia de marco).
    setTimeout(() => cache.delete(slug), 5 * 60_000)
  }
  return promise
}

export function useRestaurantPrestige(slug: string | undefined): RestaurantPrestigeData | null {
  const [data, setData] = useState<RestaurantPrestigeData | null>(null)
  useEffect(() => {
    if (!slug) return
    let cancelled = false
    void loadPrestige(slug).then((value) => {
      if (!cancelled) setData(value)
    })
    return () => {
      cancelled = true
    }
  }, [slug])
  return data
}
