import { useEffect, useState } from 'react'
import type { ShowcaseItem } from '../data/showcase'
import { cardFrameFor } from '../data/cardFrames'
import { PROFILE_THEMES, profileThemeForFrame, type ProfileTheme } from '../data/profileThemes'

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
// Lo ya recibido, para pintarlo en el primer fotograma (sin parpadeo).
const resolved = new Map<string, RestaurantPrestigeData | null>()

export function loadPrestige(slug: string): Promise<RestaurantPrestigeData | null> {
  let promise = cache.get(slug)
  if (!promise) {
    promise = fetch(`${API_BASE}/api/public/discovery/prestige/${encodeURIComponent(slug)}`)
      .then((response) => (response.ok ? (response.json() as Promise<RestaurantPrestigeData>) : null))
      .catch(() => null)
      .then((value) => {
        resolved.set(slug, value)
        return value
      })
    cache.set(slug, promise)
    // Caduca a los 5 minutos (por si cambia de marco).
    setTimeout(() => {
      cache.delete(slug)
      resolved.delete(slug)
    }, 5 * 60_000)
  }
  return promise
}

export function prestigeReady(slug: string): boolean {
  return resolved.has(slug)
}

/** Tema de la ficha: el de ?tema= (para probarlos) o el del marco que lleva el local. */
export function themeForPrestige(data: RestaurantPrestigeData | null, previewId?: string | null): ProfileTheme | null {
  const preview = previewId ? PROFILE_THEMES.find((theme) => theme.id === previewId) : null
  if (preview) return preview
  if (!data) return null
  return profileThemeForFrame(cardFrameFor({ prestigeLevel: data.level, leagueChampion: data.champion, cardFrame: data.cardFrame }))
}

const loadedImages = new Map<string, Promise<void>>()
function preloadImage(src: string): Promise<void> {
  let promise = loadedImages.get(src)
  if (!promise) {
    promise = new Promise<void>((resolve) => {
      const image = new Image()
      image.onload = () => resolve()
      image.onerror = () => resolve()
      image.src = src
    })
    loadedImages.set(src, promise)
  }
  return promise
}

/**
 * Prepara la ficha para que se vea entera desde el primer momento: el marco
 * del local y las imágenes de la foto (esquinas y pieza). Como mucho espera
 * `maxWaitMs`; si la red va lenta, la ficha sale igual.
 */
export async function prepareRestaurantTheme(slug: string, previewId?: string | null, maxWaitMs = 2500): Promise<void> {
  const work = (async () => {
    const data = await loadPrestige(slug)
    const theme = themeForPrestige(data, previewId)
    // Los trofeos de la vitrina también llegan ya cargados.
    const trophies = (data?.showcaseItems ?? []).slice(0, 5).map((item) => preloadImage(item.art))
    if (!theme) {
      await Promise.all(trophies)
      return
    }
    // La escena del final se pide ya (sin esperarla): cuando bajes, estará cargada.
    void preloadImage(theme.art.scene)
    await Promise.all([preloadImage(theme.art.corner), preloadImage(theme.art.feature), preloadImage(theme.art.divider), ...trophies])
  })()
  await Promise.race([work, new Promise((resolve) => setTimeout(resolve, maxWaitMs))])
}

export function useRestaurantPrestige(slug: string | undefined): RestaurantPrestigeData | null {
  const [data, setData] = useState<RestaurantPrestigeData | null>(() => (slug ? resolved.get(slug) ?? null : null))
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
