import type { PublicDiscoveryRestaurant } from './publicDiscovery'

/**
 * Orden de arriba en Buscar: los patrocinados primero, pero no siempre los mismos ni en el
 * mismo orden, y de vez en cuando uno sin patrocinar entre ellos.
 *
 * Las cifras vienen del servidor (appConfig/businessRules) con cada lista; esto son solo
 * las de emergencia por si no llegan. El orden cambia cada `minutes` minutos y es distinto
 * para cada persona (una semilla por visita), pero no salta mientras miras la página.
 */
export interface DiscoveryRotation {
  /** Cuántos patrocinados van arriba. */
  sponsoredTop: number
  /** Cada cuántas tarjetas de arriba va una sin patrocinar (0 = ninguna). */
  openSlotEvery: number
  minutes: number
  /** Tramo de tiempo actual (cambia cada `minutes` minutos). */
  window: number
}

/** Entre los primeros sin patrocinar, cuántos se van turnando arriba. */
const OPEN_POOL = 6

let rotation: DiscoveryRotation = {
  sponsoredTop: 6,
  openSlotEvery: 3,
  minutes: 30,
  window: Math.floor(Date.now() / (30 * 60_000)),
}

export function applyDiscoveryRotation(raw: unknown): void {
  if (!raw || typeof raw !== 'object') return
  const data = raw as Record<string, unknown>
  const int = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : fallback)
  rotation = {
    sponsoredTop: int(data.sponsoredTop, rotation.sponsoredTop),
    openSlotEvery: int(data.openSlotEvery, rotation.openSlotEvery),
    minutes: Math.max(1, int(data.minutes, rotation.minutes)),
    window: int(data.window, rotation.window),
  }
}

export function currentDiscoveryRotation(): DiscoveryRotation {
  return rotation
}

/** Semilla de esta visita: así cada persona ve un orden distinto. */
let visitSalt: number | null = null
function visitSeed(): number {
  if (visitSalt != null) return visitSalt
  try {
    const stored = Number(window.sessionStorage.getItem('adelia.discoverySeed'))
    if (Number.isFinite(stored) && stored > 0) {
      visitSalt = stored
      return stored
    }
    visitSalt = Math.floor(Math.random() * 2_147_483_646) + 1
    window.sessionStorage.setItem('adelia.discoverySeed', String(visitSalt))
  } catch {
    visitSalt = Math.floor(Math.random() * 2_147_483_646) + 1
  }
  return visitSalt
}

/** Números pseudoaleatorios repetibles a partir de una semilla (mulberry32). */
function randomFrom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

function shuffled<T>(items: T[], random: () => number): T[] {
  const out = items.slice()
  for (let index = out.length - 1; index > 0; index -= 1) {
    const pick = Math.floor(random() * (index + 1))
    ;[out[index], out[pick]] = [out[pick], out[index]]
  }
  return out
}

/**
 * Coloca los locales: arriba los patrocinados en orden aleatorio, con uno sin patrocinar
 * cada `openSlotEvery` (elegido entre los primeros de la lista, también por turnos) y
 * después el resto en el orden que traían (cercanía, valoraciones…).
 */
export function arrangeDiscovery<T extends Pick<PublicDiscoveryRestaurant, 'id' | 'discoveryFeatured'>>(
  list: T[],
  options: { rotation?: DiscoveryRotation; seed?: number } = {},
): T[] {
  if (list.length <= 1) return list
  const rules = options.rotation ?? rotation
  const random = randomFrom((options.seed ?? visitSeed()) ^ Math.imul(rules.window + 1, 2_654_435_761))
  const order = new Map(list.map((item, index) => [item.id, index]))

  const sponsored = shuffled(list.filter((item) => item.discoveryFeatured), random)
  const others = list.filter((item) => !item.discoveryFeatured)
  // Los primeros sin patrocinar se turnan: no siempre sale el mismo arriba.
  const pool = shuffled(others.slice(0, OPEN_POOL), random)
  const othersTurned = [...pool, ...others.slice(OPEN_POOL)]

  const top = sponsored.slice(0, rules.sponsoredTop)
  const every = rules.openSlotEvery
  // Dónde cae el primer hueco libre también cambia (no siempre en el mismo sitio).
  const offset = every > 1 ? Math.floor(random() * every) : 0
  const result: T[] = []
  const used = new Set<string>()
  let nextOther = 0
  for (const item of top) {
    while (every > 0 && (result.length + offset) % every === every - 1 && nextOther < othersTurned.length) {
      const open = othersTurned[nextOther]
      nextOther += 1
      result.push(open)
      used.add(open.id)
    }
    result.push(item)
    used.add(item.id)
  }
  // El resto, en el orden en que venían.
  const rest = list
    .filter((item) => !used.has(item.id))
    .sort((left, right) => (order.get(left.id) ?? 0) - (order.get(right.id) ?? 0))
  // Sin patrocinados, los primeros también se turnan.
  if (top.length === 0) return [...othersTurned.slice(0, OPEN_POOL), ...rest.filter((item) => !pool.includes(item))]
  return [...result, ...rest]
}
