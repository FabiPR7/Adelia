/**
 * Revisión completa de premios: cada marco y cada trofeo tiene su reto (o es
 * regalo), su imagen, y se gana justo al llegar a la meta (ni uno antes).
 */
import { existsSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { CARD_FRAMES } from '../../../src/data/cardFrames.ts'
import { cardFrameArt } from '../../../src/data/cardFrameArt.ts'
import { ACHIEVEMENTS, CUISINE_VISITS, type AchievementMetric } from '../../../src/data/achievements.ts'
import { CARD_FRAME_IDS, SEASON_FRAME_IDS } from '../cardFrames.ts'
import { FRAME_CHALLENGES, frameChallengeProgress, type FrameContext, type FrameHistory } from '../frameChallenges.ts'
import { computeAchievements, type AchievementInputs } from '../achievements.ts'

const ROOT = path.resolve(__dirname, '../../..')
const AUTO_FRAMES = new Set(['bronze', 'silver', 'gold', 'diamond', 'champion'])

const NOVEMBER = new Date('2026-11-25T12:00:00Z')
const CHRISTMAS = new Date('2026-12-28T12:00:00Z')
const empty: FrameHistory = { visits: [], noShows: [], reviews: [] }
const ctx = (over: Partial<FrameContext> = {}): FrameContext => ({
  now: NOVEMBER,
  level: 1,
  badgeIds: new Set(),
  podiumRanks: new Set(),
  ...over,
})
const progressOf = (history: FrameHistory, context: FrameContext) =>
  Object.fromEntries(frameChallengeProgress(history, context).map((item) => [item.id, item]))

// Ayudas para fabricar historiales.
const at = (iso: string) => Date.parse(iso)
const visits = (count: number, opts: { start?: string; stepMs?: number; pax?: number; who?: (i: number) => string } = {}) =>
  Array.from({ length: count }, (_, i) => ({
    ms: at(opts.start ?? '2026-10-01T19:00:00Z') + i * (opts.stepMs ?? 3_600_000),
    pax: opts.pax ?? 2,
    who: opts.who ? opts.who(i) : `cliente${i}`,
  }))
const reviews = (count: number, opts: { start?: string; stepMs?: number; rating?: number; replied?: boolean } = {}) =>
  Array.from({ length: count }, (_, i) => ({
    ms: at(opts.start ?? '2026-10-01T13:00:00Z') + i * (opts.stepMs ?? 86_400_000),
    rating: opts.rating ?? 5,
    replyMs: opts.replied ? at('2026-10-20T10:00:00Z') : null,
  }))

describe('todos los marcos están completos', () => {
  it('la lista del servidor y la de la web son la misma', () => {
    expect(new Set(CARD_FRAMES.map((frame) => frame.id))).toEqual(new Set(CARD_FRAME_IDS))
  })

  it('cada marco de colección tiene reto (o es regalo) e imagen', () => {
    for (const frame of CARD_FRAMES) {
      if (AUTO_FRAMES.has(frame.id)) continue
      expect(FRAME_CHALLENGES[frame.id], `reto de ${frame.id}`).toBeTruthy()
      expect(cardFrameArt(frame.id), `ilustración de ${frame.id}`).toBeTruthy()
      expect(existsSync(path.join(ROOT, 'public/frames', `${frame.id}.webp`)), `imagen de ${frame.id}`).toBe(true)
    }
    expect(existsSync(path.join(ROOT, 'public/frames/champion.webp'))).toBe(true)
  })
})

describe('cada reto de marco se gana justo en su meta', () => {
  // [marco, historial que justo llega, historial que se queda a uno, contexto]
  const cases: Array<[string, FrameHistory, FrameHistory, Partial<FrameContext>?]> = [
    ['spicy', { ...empty, reviews: reviews(5, { stepMs: 60_000 }) }, { ...empty, reviews: reviews(4, { stepMs: 60_000 }) }],
    ['tacos', { ...empty, visits: visits(20, { start: '2026-10-05T10:00:00Z', stepMs: 3_600_000 * 4 }) }, { ...empty, visits: visits(19, { start: '2026-10-05T10:00:00Z', stepMs: 3_600_000 * 4 }) }],
    ['sushi', { ...empty, reviews: reviews(10, { rating: 5 }) }, { ...empty, reviews: [...reviews(9, { rating: 5 }), ...reviews(5, { rating: 4 })] }],
    ['pizza', { ...empty, visits: visits(15, { start: '2026-10-03T09:00:00Z', stepMs: 600_000 }) }, { ...empty, visits: visits(14, { start: '2026-10-03T09:00:00Z', stepMs: 600_000 }) }],
    ['burger', { ...empty, visits: visits(100) }, { ...empty, visits: visits(99) }],
    ['coffee', { ...empty, visits: visits(10, { start: '2026-10-01T07:00:00Z', stepMs: 86_400_000 }) }, { ...empty, visits: visits(9, { start: '2026-10-01T07:00:00Z', stepMs: 86_400_000 }) }],
    ['tapas', { ...empty, reviews: reviews(20, { replied: true }) }, { ...empty, reviews: [...reviews(19, { replied: true }), ...reviews(5)] }],
    ['seafood', { ...empty, visits: [...visits(15, { who: (i) => `fiel${i}` }), ...visits(15, { start: '2026-10-10T19:00:00Z', who: (i) => `fiel${i}` })] }, { ...empty, visits: [...visits(15, { who: (i) => `fiel${i}` }), ...visits(14, { start: '2026-10-10T19:00:00Z', who: (i) => `fiel${i}` })] }],
    ['garden', { ...empty, visits: visits(10, { start: '2026-10-02T19:00:00Z', stepMs: 86_400_000 }) }, { visits: visits(10, { start: '2026-10-02T19:00:00Z', stepMs: 86_400_000 }), noShows: [at('2026-10-15T19:00:00Z')], reviews: [] }],
    ['dessert', { ...empty, reviews: reviews(15, { rating: 5 }) }, { ...empty, reviews: [...reviews(12, { rating: 5 }), ...reviews(3, { rating: 3, start: '2026-11-01T13:00:00Z' })] }],
    ['cocktails', { ...empty, visits: visits(15, { pax: 6 }) }, { ...empty, visits: [...visits(14, { pax: 6 }), ...visits(5, { pax: 5 })] }],
    ['beer', { ...empty, visits: visits(25, { start: '2026-10-01T20:30:00Z', stepMs: 86_400_000 }) }, { ...empty, visits: visits(24, { start: '2026-10-01T20:30:00Z', stepMs: 86_400_000 }) }],
    ['elegant', { ...empty, reviews: reviews(20, { rating: 5 }) }, { ...empty, reviews: [...reviews(10, { rating: 5 }), ...reviews(10, { rating: 3, start: '2026-11-01T13:00:00Z' })] }],
    ['crown', empty, empty, { level: 5 }],
    ['ribbon', empty, empty, { level: 7 }],
  ]

  for (const [id, enough, short, extra] of cases) {
    it(id, () => {
      expect(progressOf(enough, ctx(extra))[id].done).toBe(true)
      if (id === 'crown' || id === 'ribbon') {
        // Nivel: uno por debajo no vale.
        const below = { level: (extra?.level ?? 1) - 1 }
        expect(progressOf(short, ctx(below))[id].done).toBe(false)
      } else {
        expect(progressOf(short, ctx(extra))[id].done).toBe(false)
      }
    })
  }

  it('los de insignias y podio', () => {
    const withAll = progressOf(empty, ctx({
      badgeIds: new Set(['impecable', 'favorito', 'iman', 'respuesta', 'leyenda', 'podio']),
      podiumRanks: new Set([1, 2, 3]),
    }))
    for (const id of ['chef', 'vineyard', 'confetti', 'star', 'laurel_trophy', 'grand_trophy', 'place_1', 'place_2', 'place_3', 'wreath']) {
      expect(withAll[id].done, id).toBe(true)
    }
    const none = progressOf(empty, ctx())
    for (const id of ['chef', 'vineyard', 'confetti', 'star', 'laurel_trophy', 'grand_trophy', 'place_1', 'place_2', 'place_3', 'wreath']) {
      expect(none[id].done, id).toBe(false)
    }
    // Solo 2.º: medalla de plata y corona de laurel, pero no oro ni bronce.
    const second = progressOf(empty, ctx({ podiumRanks: new Set([2]) }))
    expect([second.place_1.done, second.place_2.done, second.place_3.done, second.wreath.done]).toEqual([false, true, false, true])
  })

  it('madera es solo regalo (nunca por reto)', () => {
    expect(progressOf({ ...empty, visits: visits(500) }, ctx({ level: 10 })).wood).toMatchObject({ done: false, giftOnly: true })
  })
})

describe('marcos de temporada: regalo en sus fechas', () => {
  it('fuera de temporada no se dan; en temporada, a todos y sin reto', () => {
    const november = progressOf(empty, ctx())
    for (const id of SEASON_FRAME_IDS) expect(november[id].done, `${id} en noviembre`).toBe(false)
    const christmas = progressOf(empty, ctx({ now: CHRISTMAS }))
    expect(christmas.christmas).toMatchObject({ done: true, seasonGift: 'Regalo de Navidad de Lunelia' })
    expect(christmas.new_year.done).toBe(true)
    expect(christmas.halloween.done).toBe(false)
    expect(progressOf(empty, ctx({ now: new Date('2026-10-20T12:00:00Z') })).halloween.done).toBe(true)
    expect(progressOf(empty, ctx({ now: new Date('2027-02-10T12:00:00Z') })).valentine.done).toBe(true)
    expect(progressOf(empty, ctx({ now: new Date('2027-07-15T12:00:00Z') })).summer.done).toBe(true)
  })
})

describe('trofeos', () => {
  const baseMetrics: Record<AchievementMetric, number> = {
    visits: 0, reviews: 0, fiveStars: 0, replies: 0, customers: 0, regulars: 0, groups: 0,
    qrScans: 0, profileViews: 0, favorites: 0, promoClaims: 0,
  }
  const inputs = (over: Partial<AchievementInputs> = {}): AchievementInputs => ({
    metrics: { ...baseMetrics },
    dishNames: [],
    venueTypes: [],
    podiumRanks: [],
    ...over,
  })
  const statusOf = (input: AchievementInputs) => Object.fromEntries(computeAchievements(input).map((item) => [item.id, item]))

  it('cada trofeo tiene su imagen', () => {
    for (const def of ACHIEVEMENTS) {
      expect(existsSync(path.join(ROOT, 'public/trophies', `${def.id}.webp`)), `imagen de ${def.id}`).toBe(true)
    }
  })

  it('cada trofeo de hitos se gana justo en su meta', () => {
    for (const def of ACHIEVEMENTS.filter((item) => item.group === 'milestone')) {
      const metric = def.metric!
      const target = def.target!
      expect(statusOf(inputs({ metrics: { ...baseMetrics, [metric]: target } }))[def.id].earned, `${def.id} en ${target}`).toBe(true)
      expect(statusOf(inputs({ metrics: { ...baseMetrics, [metric]: target - 1 } }))[def.id].earned, `${def.id} en ${target - 1}`).toBe(false)
    }
  })

  it('los de cocina: plato en la carta y asistencias', () => {
    const withDish = (dish: string, count: number) => statusOf(inputs({ metrics: { ...baseMetrics, visits: count }, dishNames: [dish] }))
    expect(withDish('Döner kebab', CUISINE_VISITS).kebab.earned).toBe(true)
    expect(withDish('Döner kebab', CUISINE_VISITS - 1).kebab.earned).toBe(false)
    expect(withDish('Ensalada', CUISINE_VISITS).kebab.earned).toBe(false)
    const samples: Record<string, string> = {
      pizza: 'Pizza barbacoa', burger: 'Hamburguesa doble', sushi: 'Uramaki de salmón', tacos: 'Tacos al pastor',
      wine: 'Copa de vino tinto', beer: 'Caña de cerveza', coffee: 'Café con leche', cocktails: 'Mojito',
      tapas: 'Croquetas caseras', paella: 'Paella valenciana', seafood: 'Pulpo a la gallega', steak: 'Chuletón de buey',
      pasta: 'Espaguetis carbonara', dessert: 'Tarta de queso', veggie: 'Hamburguesa vegana',
    }
    for (const [id, dish] of Object.entries(samples)) {
      expect(withDish(dish, CUISINE_VISITS)[id].earned, `${id} con «${dish}»`).toBe(true)
    }
    // También por tipo de local.
    expect(statusOf(inputs({ metrics: { ...baseMetrics, visits: CUISINE_VISITS }, venueTypes: ['wine_bar'] })).wine.earned).toBe(true)
  })

  it('los de la liga, por puesto', () => {
    const status = statusOf(inputs({ podiumRanks: [1, 1, 3] }))
    expect([status.league_1.earned, status.league_2.earned, status.league_3.earned]).toEqual([true, false, true])
    expect(status.league_1.times).toBe(2)
  })

  it('el local de ejemplo los tiene todos', () => {
    expect(computeAchievements(inputs(), true).every((item) => item.earned)).toBe(true)
  })
})
