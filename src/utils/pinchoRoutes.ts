/**
 * Ruta de pincho pote: cada semana se juntan bares cercanos que dan pincho pote
 * (como mucho 5, a pocos minutos andando) y quien los visita todos, escaneando el
 * QR de cada barra, gana Lunis. La zona cambia cada semana para que todos tengan
 * su turno. Las mismas reglas en servidor, web y app.
 */
export interface PinchoPote {
  enabled: boolean
  /** Qué incluye, p. ej. «Caña + pincho, 2,50 €». */
  description: string
  /** Días que lo da (0 = domingo … 6 = sábado). Vacío = todos. */
  days: number[]
}

export interface PinchoBar {
  companyId: string
  slug: string
  name: string
  latitude: number
  longitude: number
  photo: string
  address: string
  description: string
  days: number[]
}

export interface PinchoRoute {
  id: string
  weekKey: string
  municipality: string
  bars: PinchoBar[]
  /** Metros andando aproximados (en línea recta) recorriendo los bares en orden. */
  walkMeters: number
}

export const PINCHO_ROUTE_MAX_BARS = 5
export const PINCHO_ROUTE_MIN_BARS = 3
/** Radio máximo desde el primer bar: unos 8-10 minutos andando. */
export const PINCHO_ROUTE_RADIUS_M = 700
/** Lunis por completar la ruta. */
export const PINCHO_ROUTE_REWARD_LUNIS = 100

export const DAY_LABELS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']

export function sanitizePinchoPote(value: unknown): PinchoPote {
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const days = Array.isArray(raw.days)
    ? [...new Set(raw.days.map((day) => Math.trunc(Number(day))).filter((day) => day >= 0 && day <= 6))].sort()
    : []
  return {
    enabled: raw.enabled === true,
    description: typeof raw.description === 'string'
      ? raw.description.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 80)
      : '',
    days: days.length === 7 ? [] : days,
  }
}

export function daysLabel(days: number[]): string {
  if (days.length === 0) return 'Todos los días'
  return days.map((day) => DAY_LABELS[day].slice(0, 3)).join(', ')
}

/** Lunes de la semana en España, como AAAA-MM-DD: la clave de la ruta de esa semana. */
export function pinchoWeekKey(now = new Date()): string {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  const [year, month, day] = ymd.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  const weekday = (date.getUTCDay() + 6) % 7 // lunes = 0
  date.setUTCDate(date.getUTCDate() - weekday)
  return date.toISOString().slice(0, 10)
}

export function distanceMeters(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const rad = Math.PI / 180
  const dLat = (b.latitude - a.latitude) * rad
  const dLon = (b.longitude - a.longitude) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)))
}

function hash(value: string): number {
  let h = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    h ^= value.charCodeAt(index)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Ordena los bares para andar poco: siempre al más cercano que quede. */
function walkOrder(bars: PinchoBar[]): { bars: PinchoBar[]; meters: number } {
  if (bars.length <= 1) return { bars, meters: 0 }
  const rest = [...bars]
  const ordered = [rest.shift()!]
  let meters = 0
  while (rest.length > 0) {
    const last = ordered[ordered.length - 1]
    let best = 0
    for (let index = 1; index < rest.length; index += 1) {
      if (distanceMeters(last, rest[index]) < distanceMeters(last, rest[best])) best = index
    }
    meters += distanceMeters(last, rest[best])
    ordered.push(rest.splice(best, 1)[0])
  }
  return { bars: ordered, meters: Math.round(meters) }
}

/**
 * Rutas de la semana: por cada ciudad, se elige un bar de salida distinto cada
 * semana y se le juntan los más cercanos (dentro del radio). Con los que sobran se
 * intentan más rutas. Cada bar sale en una sola ruta a la semana.
 */
export function buildPinchoRoutes(bars: PinchoBar[], weekKey: string, municipalityOf: (bar: PinchoBar) => string): PinchoRoute[] {
  const byCity = new Map<string, PinchoBar[]>()
  for (const bar of bars) {
    if (!Number.isFinite(bar.latitude) || !Number.isFinite(bar.longitude)) continue
    const city = municipalityOf(bar) || 'Sin ciudad'
    byCity.set(city, [...(byCity.get(city) ?? []), bar])
  }
  const routes: PinchoRoute[] = []
  for (const [municipality, cityBars] of byCity) {
    // Orden distinto cada semana: así la zona de salida va rotando.
    const pool = [...cityBars].sort((a, b) => hash(`${weekKey}:${a.companyId}`) - hash(`${weekKey}:${b.companyId}`))
    const used = new Set<string>()
    for (const seed of pool) {
      if (used.has(seed.companyId)) continue
      const near = pool
        .filter((bar) => !used.has(bar.companyId) && distanceMeters(seed, bar) <= PINCHO_ROUTE_RADIUS_M)
        .sort((a, b) => distanceMeters(seed, a) - distanceMeters(seed, b))
        .slice(0, PINCHO_ROUTE_MAX_BARS)
      if (near.length < PINCHO_ROUTE_MIN_BARS) continue
      for (const bar of near) used.add(bar.companyId)
      const walk = walkOrder(near)
      routes.push({ id: `${weekKey}_${seed.companyId}`, weekKey, municipality, bars: walk.bars, walkMeters: walk.meters })
    }
  }
  return routes
}
