import { describe, expect, it } from 'vitest'
import { publicCardFrame, seasonFrameActive } from '../cardFrames.ts'
import { frameChallengeProgress, type FrameContext, type FrameHistory } from '../frameChallenges.ts'
import { frameStatusViews, wearableFrames } from '../frameCollection.ts'

const NOVEMBER = new Date('2026-11-25T12:00:00Z')
const CHRISTMAS = new Date('2026-12-28T12:00:00Z')

const ctx = (over: Partial<FrameContext> = {}): FrameContext => ({
  now: NOVEMBER,
  level: 1,
  badgeIds: new Set(),
  podiumRanks: new Set(),
  ...over,
})
const empty: FrameHistory = { visits: [], noShows: [], reviews: [] }
const progressOf = (history: FrameHistory, context: FrameContext) =>
  Object.fromEntries(frameChallengeProgress(history, context).map((item) => [item.id, item]))

describe('retos de marcos', () => {
  it('sin actividad no se gana ninguno (ni de golpe por nivel)', () => {
    const progress = progressOf(empty, ctx({ level: 3 }))
    expect(Object.values(progress).filter((item) => item.done)).toEqual([])
    expect(progress.wood.giftOnly).toBe(true)
  })

  it('5 reseñas en un mismo día dan el marco picante', () => {
    const day = Date.parse('2026-11-20T13:00:00Z')
    const reviews = Array.from({ length: 5 }, (_, index) => ({ ms: day + index * 60_000, rating: 4, replyMs: null }))
    expect(progressOf({ ...empty, reviews }, ctx()).spicy.done).toBe(true)
    expect(progressOf({ ...empty, reviews: reviews.slice(0, 4) }, ctx()).spicy.goals[0]).toMatchObject({ value: 4, target: 5 })
  })

  it('Navidad: solo en sus fechas y con asistencias y reseñas de la temporada', () => {
    const inSeason = Date.parse('2026-12-20T20:00:00Z')
    const visits = Array.from({ length: 10 }, (_, index) => ({ ms: inSeason + index * 3_600_000, pax: 4, who: `c${index}` }))
    const reviews = Array.from({ length: 3 }, (_, index) => ({ ms: inSeason + index * 3_600_000, rating: 5, replyMs: null }))
    expect(progressOf({ visits, noShows: [], reviews }, ctx({ now: CHRISTMAS })).christmas.done).toBe(true)
    expect(progressOf({ visits, noShows: [], reviews: [] }, ctx({ now: CHRISTMAS })).christmas.done).toBe(false)
    // Fuera de temporada no se puede ganar.
    const november = progressOf({ visits, noShows: [], reviews }, ctx())
    expect(november.christmas).toMatchObject({ done: false, available: false })
  })

  it('podio e insignias dan sus marcos', () => {
    const progress = progressOf(empty, ctx({ podiumRanks: new Set([2]), badgeIds: new Set(['impecable']) }))
    expect(progress.place_2.done).toBe(true)
    expect(progress.wreath.done).toBe(true)
    expect(progress.place_1.done).toBe(false)
    expect(progress.chef.done).toBe(true)
  })

  it('solo se pueden poner los reclamados (y los de nivel y campeón)', () => {
    const collection = {
      wood: { earnedAt: 1, claimedAt: 2, source: 'gift' as const },
      spicy: { earnedAt: 1, claimedAt: null, source: 'challenge' as const },
    }
    expect(wearableFrames({ level: 4, champion: false, collection })).toEqual(['bronze', 'silver', 'wood'])
    const views = Object.fromEntries(frameStatusViews(frameChallengeProgress(empty, ctx()), collection).map((view) => [view.id, view]))
    expect(views.wood.status).toBe('owned')
    expect(views.spicy.status).toBe('claimable')
    expect(views.tacos.status).toBe('locked')
  })
})

describe('temporadas y marco público', () => {
  it('las temporadas tienen sus fechas', () => {
    expect(seasonFrameActive('christmas', CHRISTMAS)).toBe(true)
    expect(seasonFrameActive('christmas', NOVEMBER)).toBe(false)
    expect(seasonFrameActive('new_year', new Date('2027-01-05T12:00:00Z'))).toBe(true)
  })

  it('el de campeón y los de temporada solo se ven mientras valen', () => {
    expect(publicCardFrame('champion', true)).toBe('champion')
    expect(publicCardFrame('champion', false)).toBeNull()
    expect(publicCardFrame('vineyard', false)).toBe('vineyard')
    expect(publicCardFrame('christmas', false, NOVEMBER)).toBeNull()
    expect(publicCardFrame('christmas', false, CHRISTMAS)).toBe('christmas')
    expect(publicCardFrame('inventado', true)).toBeNull()
  })
})
