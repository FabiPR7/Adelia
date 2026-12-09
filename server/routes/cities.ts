import { Router } from 'express'
import { allowPublicCache } from '../security/httpCache.ts'

const router = Router()

interface PhotonFeature {
  properties?: {
    name?: string
    city?: string
    state?: string
    country?: string
    countrycode?: string
    osm_id?: number
    osm_type?: string
  }
}

function buildCityLabel(name: string, region: string, country: string): string {
  const parts = [name]

  if (region && region !== name) {
    parts.push(region)
  }

  if (country) {
    parts.push(country)
  }

  return parts.join(', ')
}

function parsePhotonFeatures(features: PhotonFeature[] | undefined) {
  const seen = new Set<string>()
  const suggestions: Array<{
    id: string
    name: string
    region: string
    country: string
    label: string
  }> = []

  for (const feature of features ?? []) {
    const properties = feature.properties ?? {}
    const name = (properties.name ?? properties.city ?? '').trim()
    const region = (properties.state ?? '').trim()
    const country = (properties.country ?? '').trim()
    const countryCode = (properties.countrycode ?? '').trim().toUpperCase()

    if (!name) {
      continue
    }

    const dedupeKey = `${name.toLowerCase()}|${countryCode || country.toLowerCase()}`

    if (seen.has(dedupeKey)) {
      continue
    }

    seen.add(dedupeKey)

    suggestions.push({
      id: `${properties.osm_type ?? 'place'}-${properties.osm_id ?? dedupeKey}`,
      name,
      region,
      country,
      label: buildCityLabel(name, region, country),
    })
  }

  return suggestions
}

interface OpenMeteoPlace {
  id?: number
  name?: string
  admin1?: string
  country?: string
  country_code?: string
}

// Open-Meteo (gratis, sin clave) va primero: Photon se cayó el 9-dic-2026 y
// dejó la app y la web sin poder elegir ciudad. Photon queda de respaldo.
async function searchOpenMeteo(query: string) {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search')
  url.searchParams.set('name', query)
  url.searchParams.set('count', '10')
  url.searchParams.set('language', 'es')
  url.searchParams.set('format', 'json')

  const response = await fetch(url.toString(), { signal: AbortSignal.timeout(4000) })
  if (!response.ok) throw new Error(`open-meteo ${response.status}`)

  const payload = (await response.json()) as { results?: OpenMeteoPlace[] }
  const seen = new Set<string>()
  const suggestions: Array<{ id: string; name: string; region: string; country: string; label: string }> = []

  for (const place of payload.results ?? []) {
    const name = (place.name ?? '').trim()
    if (!name) continue
    const region = (place.admin1 ?? '').replace(/^Comunidad Autónoma (de|del) /i, '').trim()
    const country = (place.country ?? '').trim()
    const dedupeKey = `${name.toLowerCase()}|${region.toLowerCase()}|${(place.country_code ?? country).toLowerCase()}`
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)
    suggestions.push({
      id: `om-${place.id ?? dedupeKey}`,
      name,
      region,
      country,
      label: buildCityLabel(name, region, country),
    })
  }

  return suggestions
}

async function searchPhoton(query: string) {
  const url = new URL('https://photon.komoot.io/api/')
  url.searchParams.set('q', query)
  url.searchParams.set('limit', '10')
  url.searchParams.set('layer', 'city')

  const response = await fetch(url.toString(), { signal: AbortSignal.timeout(4000) })
  if (!response.ok) throw new Error(`photon ${response.status}`)

  const payload = (await response.json()) as { features?: PhotonFeature[] }
  return parsePhotonFeatures(payload.features)
}

router.get('/search', async (req, res) => {
  try {
    const query = String(req.query.q ?? '').trim().slice(0, 80)

    if (query.length < 2) {
      res.json({ suggestions: [] })
      return
    }

    let suggestions
    try {
      suggestions = await searchOpenMeteo(query)
    } catch (error) {
      console.warn('City search (open-meteo) failed, trying photon:', error)
      suggestions = await searchPhoton(query)
    }

    // Resultados de geocodificación de ciudades: prácticamente estáticos.
    allowPublicCache(res, 3600)
    res.json({ suggestions })
  } catch (error) {
    console.error('City search error:', error)
    res.status(502).json({ error: 'No se pudieron cargar ciudades.' })
  }
})

export default router
