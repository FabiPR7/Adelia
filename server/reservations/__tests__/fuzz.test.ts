import { describe, expect, it, vi } from 'vitest'
import { combineDateAndTime, generateSlotTimes } from '../../reservationSlots.ts'
import { utcNoonFromYmd } from '../../utils/madridDateTime.ts'
import { closesAtIfOpen } from '../nowAvailability.ts'
import { openStatusAt, validateCompanyScheduleDetailed } from '../../../src/utils/schedule.ts'
import { generateSlotTimes as webSlotTimes } from '../../../src/utils/reservationSlots.ts'
import type { CompanySchedule } from '../../../src/types/index.ts'

// Miles de casos al azar (siempre los mismos): horarios que admite el panel y partidas
// jugadas sin orden. Buscan que dos partes de Lunelia no digan cosas distintas.
vi.mock('../../firebase-admin.ts', () => ({ adminDb: {}, adminAuth: {} }))
const { setMinigameRulesForTests } = await import('../../config/minigameRules.ts')
const stopwatch = await import('../stopwatchGame.ts')
const hotCold = await import('../hotColdGame.ts')
const oddsEvens = await import('../oddsEvensGame.ts')
const maze = await import('../mazeGame.ts')
const cards = await import('../threeCardsGame.ts')
setMinigameRulesForTests(undefined)

vi.setConfig({ testTimeout: 30_000 })

let seed = 20261224
const random = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const

function randomSchedule(): CompanySchedule {
  const shapes = [
    [['13:00', '16:00']], [['13:00', '16:00'], ['20:00', '00:00']], [['12:30', '16:15'], ['20:00', '02:00']],
    [['20:00', '03:00']], [['08:00', '23:30']], [['18:00', '01:30']], [['09:00', '12:00'], ['13:00', '17:00'], ['20:30', '23:59']],
  ]
  return Object.fromEntries(DAYS.map((day) => {
    const periods = pick(shapes).map(([open, close]) => ({ open: open!, close: close! }))
    return [day, { active: random() > 0.25, open: periods[0]!.open, close: periods.at(-1)!.close, periods }]
  })) as unknown as CompanySchedule
}

describe('horarios al azar', () => {
  it('«abierto», «cierra a las…» y las horas para reservar dicen lo mismo en todas partes', () => {
    for (let round = 0; round < 120; round += 1) {
      const schedule = randomSchedule()
      if (validateCompanyScheduleDetailed(schedule)) continue
      // Días normales y los dos cambios de hora de 2027.
      const ymd = pick(['2027-01-13', '2027-06-18', '2027-03-28', '2027-10-31', '2027-12-31'])
      const date = utcNoonFromYmd(ymd)
      const duration = pick([30, 45, 60, 90, 120])
      const slots = generateSlotTimes(date, schedule, duration, duration)
      const [year, month, day] = ymd.split('-').map(Number)
      expect(webSlotTimes(new Date(year!, month! - 1, day!), schedule, duration, duration)).toEqual(slots)

      for (const time of slots) {
        const [hours, minutes] = time.split(':').map(Number)
        const status = openStatusAt(schedule, date.getUTCDay(), hours! * 60 + minutes!)
        const now = closesAtIfOpen(schedule, combineDateAndTime(date, time).getTime())
        expect({ ymd, time, open: status.open }).toEqual({ ymd, time, open: true })
        expect({ ymd, time, until: now?.time }).toEqual({ ymd, time, until: status.open ? status.until : null })
      }
    }
  })

  it('a cualquier hora del día, web y servidor coinciden en si está abierto', () => {
    for (let round = 0; round < 600; round += 1) {
      const schedule = randomSchedule()
      if (validateCompanyScheduleDetailed(schedule)) continue
      const ymd = pick(['2027-01-13', '2027-06-18', '2027-12-31', '2027-03-28', '2027-10-31'])
      const date = utcNoonFromYmd(ymd)
      const minute = Math.floor(random() * 1440)
      // De 02:00 a 03:00 la noche del cambio esa hora no existe o se repite.
      if ((ymd === '2027-03-28' || ymd === '2027-10-31') && minute >= 120 && minute < 180) continue
      const time = `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
      const status = openStatusAt(schedule, date.getUTCDay(), minute)
      const now = closesAtIfOpen(schedule, combineDateAndTime(date, time).getTime())
      expect({ ymd, time, until: now?.time ?? null }).toEqual({ ymd, time, until: status.open ? status.until : null })
    }
  })
})

describe('partidas al azar', () => {
  const A = 'ana'
  const B = 'beto'
  const attempt = <T,>(game: T, move: () => T): T => { try { return move() } catch { return game } }
  const wins = (results: string[]) => results.filter((uid) => uid === A).length / results.length

  function finish<T extends { phase: string; winnerUid: string | null }>(start: T, step: (game: T, now: number) => T): string {
    let game = start
    let now = Date.now()
    for (let index = 0; index < 4000 && game.phase !== 'done'; index += 1) {
      now += Math.floor(random() * 9000)
      game = step(game, now)
    }
    expect(game.phase).toBe('done')
    expect([A, B]).toContain(game.winnerUid)
    return game.winnerUid!
  }

  it('las cartas siempre acaban y no favorecen a nadie', () => {
    const results = Array.from({ length: 400 }, () => finish(cards.createThreeCardsGame(A, B), (game, now) => {
      const uid = pick([A, B])
      const view = cards.sanitizeThreeCardsForUser(game, uid) as any
      const ids = [...view.decks, ...view.myCards, ...view.rivalCards].map((item: any) => item.id)
      const id = pick(ids)
      let next = attempt(game, () => cards.pickThreeCardsDeck(game, uid, id, now))
      next = attempt(next, () => cards.removeThreeCardsCard(next, uid, id, now))
      next = attempt(next, () => cards.pickThreeCardsFinalCard(next, uid, id, now))
      return cards.parseThreeCardsGame(JSON.parse(JSON.stringify(cards.tickThreeCards(next, now).game)))!
    }))
    expect(wins(results)).toBeGreaterThan(0.38)
    expect(wins(results)).toBeLessThan(0.62)
  })

  it('pares y nones siempre acaba y no favorece a nadie', () => {
    const results = Array.from({ length: 400 }, () => finish(oddsEvens.createOddsEvensGame(A, B), (game, now) => {
      const uid = pick([A, B])
      let next = attempt(game, () => oddsEvens.pickOddsEvensSide(game, uid, pick(['even', 'odd'] as const), now))
      next = attempt(next, () => oddsEvens.pickOddsEvensNumber(next, uid, 1 + Math.floor(random() * 9), now))
      return oddsEvens.parseOddsEvensGame(oddsEvens.serializeOddsEvensGame(oddsEvens.tickOddsEvens(next, now).game))!
    }))
    expect(wins(results)).toBeGreaterThan(0.38)
    expect(wins(results)).toBeLessThan(0.62)
  })

  it('frío o caliente siempre acaba y no favorece a nadie', () => {
    const results = Array.from({ length: 400 }, () => finish(hotCold.createHotColdGame(A, B), (game, now) => {
      let next = game
      for (const uid of random() > 0.5 ? [A, B] : [B, A]) {
        const text = JSON.stringify(hotCold.sanitizeHotColdForUser(next, uid))
        const numbers = (text.match(/\d+/g) ?? []).map(Number).filter((value) => value >= 1 && value <= 99)
        next = attempt(next, () => hotCold.pickHotColdNumber(next, uid, pick(numbers), now))
      }
      return hotCold.parseHotColdGame(hotCold.serializeHotColdGame(hotCold.tickHotCold(next, now).game))!
    }))
    expect(wins(results)).toBeGreaterThan(0.38)
    expect(wins(results)).toBeLessThan(0.62)
  })

  it('el cronómetro siempre acaba y no favorece a nadie', () => {
    const results = Array.from({ length: 400 }, () => finish(stopwatch.createStopwatchGame(A, B), (game, now) => {
      const uid = stopwatch.turnUidForIndex(game, game.turnIndex)
      let next = attempt(game, () => stopwatch.startStopwatch(game, uid, now))
      const elapsed = 300 + Math.floor(random() * 900)
      next = attempt(next, () => stopwatch.stopStopwatch(next, uid, elapsed, now + elapsed * 10))
      return stopwatch.parseStopwatchGame(stopwatch.serializeStopwatchGame(stopwatch.tickStopwatch(next, now + elapsed * 10).game))!
    }))
    expect(wins(results)).toBeGreaterThan(0.38)
    expect(wins(results)).toBeLessThan(0.62)
  })

  it('todos los laberintos tienen salida, también tras guardarlos', () => {
    for (let round = 0; round < 150; round += 1) {
      const game = maze.parseMazeGame(maze.serializeMazeGame(maze.createMazeGame(A, B)))!
      const deltas = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as const
      const seen = new Set([`${game.startX},${game.startY}`])
      const queue: Array<[number, number]> = [[game.startX, game.startY]]
      while (queue.length) {
        const [x, y] = queue.shift()!
        for (const dir of Object.keys(deltas) as Array<keyof typeof deltas>) {
          if (!maze.canMove(game.walls, game.size, x, y, dir)) continue
          const next: [number, number] = [x + deltas[dir][0], y + deltas[dir][1]]
          if (seen.has(next.join())) continue
          seen.add(next.join())
          queue.push(next)
        }
      }
      expect(seen.has(`${game.goalX},${game.goalY}`)).toBe(true)
    }
  })
})
