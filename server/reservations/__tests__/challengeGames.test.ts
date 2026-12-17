import { beforeEach, describe, expect, it, vi } from 'vitest'

// Los 5 juegos de los retos: reglas, turnos, quién gana y que ningún jugador
// reciba datos con los que pueda hacer trampa.

vi.mock('../../firebase-admin.ts', () => ({ adminDb: {}, adminAuth: {} }))

const { setMinigameRulesForTests } = await import('../../config/minigameRules.ts')
const stopwatch = await import('../stopwatchGame.ts')
const hotCold = await import('../hotColdGame.ts')
const oddsEvens = await import('../oddsEvensGame.ts')
const maze = await import('../mazeGame.ts')
const cards = await import('../threeCardsGame.ts')

const A = 'ana'
const B = 'beto'
const T0 = Date.parse('2031-01-01T12:00:00Z')

beforeEach(() => setMinigameRulesForTests(undefined))

describe('cronómetro', () => {
  /** Juega un turno: inicia en `at`, para a los `realHundredths` y dice haber tardado `reported`. */
  function play(game: ReturnType<typeof stopwatch.createStopwatchGame>, at: number, realHundredths: number, reported = realHundredths) {
    const uid = stopwatch.turnUidForIndex(game, game.turnIndex)
    const running = stopwatch.startStopwatch(game, uid, at)
    return stopwatch.stopStopwatch(running, uid, reported, at + realHundredths * 10)
  }

  it('los turnos se alternan y quien empieza cambia cada ronda', () => {
    const game = stopwatch.createStopwatchGame(A, B)
    expect([0, 1, 2, 3, 4, 5].map((index) => stopwatch.turnUidForIndex(game, index))).toEqual([A, B, B, A, A, B])
  })

  it('no deja iniciar a quien no le toca ni parar sin iniciar', () => {
    const game = stopwatch.createStopwatchGame(A, B)
    expect(() => stopwatch.startStopwatch(game, B, T0)).toThrow('Le toca al otro.')
    expect(() => stopwatch.stopStopwatch(game, A, 500, T0)).toThrow('Primero tienes que iniciar.')
  })

  it('un tiempo honrado (con algo de retraso de la conexión) se respeta', () => {
    const game = stopwatch.createStopwatchGame(A, B)
    const after = play(game, T0, 500, 470)
    expect(after.challengerTimes).toEqual([470])
  })

  it('TRAMPA: mandar justo el objetivo sin haberlo cronometrado no cuela', () => {
    const game = stopwatch.createStopwatchGame(A, B)
    const target = game.targetHundredths
    // Para a los 20 segundos pero dice que tardó exactamente el objetivo.
    const after = play(game, T0, 2_000, target)
    expect(after.challengerTimes[0]).toBe(2_000 - stopwatch.STOPWATCH_LATENCY_HUNDREDTHS)
    expect(after.challengerTimes[0]).not.toBe(target)
  })

  it('TRAMPA: decir que tardó más de lo que pasó tampoco cuela', () => {
    const game = stopwatch.createStopwatchGame(A, B)
    const after = play(game, T0, 100, 1_000)
    expect(after.challengerTimes[0]).toBe(100 + stopwatch.STOPWATCH_LATENCY_HUNDREDTHS)
  })

  it('tras 3 rondas gana quien se acerca más en total', () => {
    let game = stopwatch.createStopwatchGame(A, B)
    let at = T0
    while (game.phase !== 'done' && game.turnIndex < 20) {
      const uid = stopwatch.turnUidForIndex(game, game.turnIndex)
      const target = game.targetHundredths
      game = play(game, at, uid === A ? target : target + 50)
      at += 60_000
    }
    expect(game.phase).toBe('done')
    expect(game.winnerUid).toBe(A)
    expect(game.challengerTimes.length).toBe(3)
  })

  it('si alguien no para, al acabar el tiempo se apunta solo', () => {
    const game = stopwatch.createStopwatchGame(A, B)
    const running = stopwatch.startStopwatch(game, A, T0)
    const { game: after, changed } = stopwatch.tickStopwatch(running, T0 + 20_000)
    expect(changed).toBe(true)
    expect(after.challengerTimes).toEqual([2_000])
    expect(after.phase).toBe('idle')
  })

  it('rendirse da la victoria al otro; uno ajeno no puede', () => {
    const game = stopwatch.createStopwatchGame(A, B)
    expect(stopwatch.forfeitStopwatch(game, A).winnerUid).toBe(B)
    expect(() => stopwatch.forfeitStopwatch(game, 'intruso')).toThrow()
  })
})

describe('frío o caliente', () => {
  function toGuess() {
    let game = hotCold.createHotColdGame(A, B)
    game = hotCold.pickHotColdNumber(game, A, game.challengerSecretOptions[0]!, T0)
    game = hotCold.pickHotColdNumber(game, B, game.challengedSecretOptions[0]!, T0)
    expect(game.phase).toBe('probe')
    game = hotCold.pickHotColdNumber(game, A, game.challengerProbe1Options[0]!, T0)
    game = hotCold.pickHotColdNumber(game, B, game.challengedProbe1Options[0]!, T0)
    expect(game.round).toBe(2)
    game = hotCold.pickHotColdNumber(game, A, game.challengerProbe2Options[0]!, T0)
    game = hotCold.pickHotColdNumber(game, B, game.challengedProbe2Options[0]!, T0)
    expect(game.phase).toBe('guess')
    return game
  }

  it('solo deja elegir uno de los tres números ofrecidos', () => {
    const game = hotCold.createHotColdGame(A, B)
    const fuera = [1, 2, 3, 4, 5].find((value) => !game.challengerSecretOptions.includes(value))!
    expect(() => hotCold.pickHotColdNumber(game, A, fuera, T0)).toThrow('Ese número no está en tus burbujas.')
    expect(() => hotCold.pickHotColdNumber(game, 'intruso', game.challengerSecretOptions[0]!, T0)).toThrow()
  })

  it('TRAMPA: las pistas no dicen la distancia exacta ni el secreto del rival', () => {
    let game = hotCold.createHotColdGame(A, B)
    game = hotCold.pickHotColdNumber(game, A, game.challengerSecretOptions[0]!, T0)
    game = hotCold.pickHotColdNumber(game, B, game.challengedSecretOptions[0]!, T0)
    game = hotCold.pickHotColdNumber(game, A, game.challengerProbe1Options[0]!, T0)
    const view = hotCold.sanitizeHotColdForUser(game, A)
    expect(view.clues).toHaveLength(1)
    expect(view.clues[0]).not.toHaveProperty('distance')
    expect(view.rivalSecret).toBeNull()
    expect(JSON.stringify(view)).not.toContain('"distance"')
  })

  it('en la ronda final, entre las tres burbujas está el secreto del rival', () => {
    const game = toGuess()
    expect(game.challengerGuessOptions).toContain(game.challengedSecret)
    expect(game.challengedGuessOptions).toContain(game.challengerSecret)
  })

  it('no se puede adivinar antes de la cuenta atrás', () => {
    const game = toGuess()
    const early = hotCold.pickHotColdNumber(game, A, game.challengedSecret!, T0)
    expect(early.challengerGuess).toBeNull()
  })

  it('el primero que acierta gana', () => {
    const game = toGuess()
    const after = hotCold.pickHotColdNumber(game, B, game.challengerSecret!, game.guessStartAt + 10)
    expect(after.phase).toBe('done')
    expect(after.winnerUid).toBe(B)
  })

  it('si los dos fallan, se repite la ronda final', () => {
    const game = toGuess()
    const wrongA = game.challengerGuessOptions.find((value) => value !== game.challengedSecret)!
    const wrongB = game.challengedGuessOptions.find((value) => value !== game.challengerSecret)!
    let after = hotCold.pickHotColdNumber(game, A, wrongA, game.guessStartAt + 10)
    after = hotCold.pickHotColdNumber(after, B, wrongB, game.guessStartAt + 20)
    expect(after.phase).toBe('guess')
    expect(after.lastGuessOutcome).toBe('both_miss')
    expect(after.guessAttempt).toBe(game.guessAttempt + 1)
  })
})

describe('pares o nones', () => {
  function sides() {
    const game = oddsEvens.createOddsEvensGame(A, B)
    return oddsEvens.pickOddsEvensSide(game, game.chooserUid, 'even', T0)
  }

  it('solo elige pares o nones a quien le toca; el otro se queda con lo contrario', () => {
    const game = oddsEvens.createOddsEvensGame(A, B)
    const other = game.chooserUid === A ? B : A
    expect(() => oddsEvens.pickOddsEvensSide(game, other, 'even', T0)).toThrow('Le toca elegir al otro.')
    const after = oddsEvens.pickOddsEvensSide(game, game.chooserUid, 'odd', T0)
    const chooserSide = game.chooserUid === A ? after.challengerSide : after.challengedSide
    const otherSide = game.chooserUid === A ? after.challengedSide : after.challengerSide
    expect([chooserSide, otherSide]).toEqual(['odd', 'even'])
  })

  it('números fuera del 1 al 9 no valen', () => {
    const game = sides()
    expect(() => oddsEvens.pickOddsEvensNumber(game, A, 0, T0)).toThrow()
    expect(() => oddsEvens.pickOddsEvensNumber(game, A, 10, T0)).toThrow()
  })

  it('TRAMPA: el número del rival no se ve hasta que eligen los dos', () => {
    const game = oddsEvens.pickOddsEvensNumber(sides(), A, 4, T0)
    const view = oddsEvens.sanitizeOddsEvensForUser(game, B)
    expect(view.rivalPicked).toBe(true)
    expect(view.rivalPick).toBeNull()
    expect(JSON.stringify(view)).not.toContain('"rivalPick":4')
  })

  it('gana la ronda quien tiene la paridad de la suma; al mejor de tres', () => {
    let game = sides()
    const evenUid = game.challengerSide === 'even' ? A : B
    let at = T0
    for (let round = 0; round < 2; round += 1) {
      game = oddsEvens.pickOddsEvensNumber(game, A, 2, at)
      game = oddsEvens.pickOddsEvensNumber(game, B, 4, at)
      expect(game.lastRoundWinnerUid).toBe(evenUid)
      at += 10_000
      game = oddsEvens.tickOddsEvens(game, at).game
    }
    expect(game.phase).toBe('done')
    expect(game.winnerUid).toBe(evenUid)
  })

  it('si alguien no elige a tiempo, se elige un número por él', () => {
    let game = oddsEvens.pickOddsEvensNumber(sides(), A, 3, T0)
    game = oddsEvens.tickOddsEvens(game, T0 + 60_000).game
    expect(game.phase).toBe('reveal')
    expect(game.challengedPick).toBeGreaterThanOrEqual(1)
  })
})

describe('laberinto', () => {
  it('nadie se mueve antes de la salida', () => {
    const game = maze.createMazeGame(A, B)
    const open = (['up', 'down', 'left', 'right'] as const).find((dir) => maze.canMove(game.walls, game.size, game.startX, game.startY, dir))!
    expect(maze.moveMaze(game, A, open).challengerMoves).toBe(0)
  })

  it('las paredes no se atraviesan y los pasos libres sí', () => {
    const game = { ...maze.createMazeGame(A, B), startAt: 0 }
    const dirs = ['up', 'down', 'left', 'right'] as const
    for (const dir of dirs) {
      const after = maze.moveMaze(game, A, dir)
      const free = maze.canMove(game.walls, game.size, game.challengerX, game.challengerY, dir)
      expect(after.challengerMoves).toBe(free ? 1 : 0)
    }
  })

  it('hay camino a la meta y el primero en llegar gana', () => {
    let game = { ...maze.createMazeGame(A, B), startAt: 0 }
    // Busca el camino (anchura) y lo recorre con A.
    const key = (x: number, y: number) => `${x},${y}`
    const deltas = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as const
    const prev = new Map<string, { from: string; dir: keyof typeof deltas }>()
    const queue = [[game.startX, game.startY]]
    const seen = new Set([key(game.startX, game.startY)])
    while (queue.length) {
      const [x, y] = queue.shift()!
      for (const dir of Object.keys(deltas) as Array<keyof typeof deltas>) {
        if (!maze.canMove(game.walls, game.size, x!, y!, dir)) continue
        const nx = x! + deltas[dir][0]
        const ny = y! + deltas[dir][1]
        if (seen.has(key(nx, ny))) continue
        seen.add(key(nx, ny))
        prev.set(key(nx, ny), { from: key(x!, y!), dir })
        queue.push([nx, ny])
      }
    }
    expect(seen.has(key(game.goalX, game.goalY))).toBe(true)
    const path: Array<keyof typeof deltas> = []
    for (let at = key(game.goalX, game.goalY); at !== key(game.startX, game.startY);) {
      const step = prev.get(at)!
      path.unshift(step.dir)
      at = step.from
    }
    for (const dir of path) game = maze.moveMaze(game, A, dir)
    expect(game.phase).toBe('done')
    expect(game.winnerUid).toBe(A)
    expect(maze.moveMaze(game, B, path[0]!).challengedMoves).toBe(0)
  })
})

describe('tres cartas', () => {
  it('TRAMPA: no se ven las cartas del rival ni las de los mazos sin coger', () => {
    let game = cards.createThreeCardsGame(A, B)
    game = cards.pickThreeCardsDeck(game, A, 'd0', T0)
    game = cards.pickThreeCardsDeck(game, B, 'd1', T0)
    const view = cards.sanitizeThreeCardsForUser(game, A)
    expect(view.myCards.every((card) => typeof card.rank === 'number')).toBe(true)
    expect(view.rivalCards.length).toBeGreaterThan(0)
    expect(view.rivalCards.every((card) => card.rank === null)).toBe(true)
    expect(view.decks.every((deck) => !('cards' in deck))).toBe(true)
  })

  it('un mazo ya cogido no se puede elegir y no se elige dos veces', () => {
    let game = cards.createThreeCardsGame(A, B)
    game = cards.pickThreeCardsDeck(game, A, 'd0', T0)
    expect(() => cards.pickThreeCardsDeck(game, B, 'd0', T0)).toThrow('Ese mazo no está disponible.')
    expect(() => cards.pickThreeCardsDeck(game, A, 'd2', T0)).toThrow('Ya elegiste mazo.')
  })

  it('rendirse da la victoria al rival', () => {
    const game = cards.createThreeCardsGame(A, B)
    expect(cards.forfeitThreeCards(game, B).winnerUid).toBe(A)
  })
})

describe('nadie puede dejar la partida parada', () => {
  it('cronómetro: si no pulsas «Iniciar» a tiempo, arranca solo y se apunta tu tiempo', () => {
    const game = stopwatch.createStopwatchGame(A, B)
    const deadline = Date.parse(game.turnDeadlineAt!)
    expect(stopwatch.tickStopwatch(game, deadline - 1).changed).toBe(false)
    const started = stopwatch.tickStopwatch(game, deadline).game
    expect(started.phase).toBe('running')
    const runEnd = Date.parse(started.turnDeadlineAt!)
    const recorded = stopwatch.tickStopwatch(started, runEnd).game
    expect(recorded.turnIndex).toBe(1)
    expect(recorded.challengerTimes).toHaveLength(1)
    expect(recorded.phase).toBe('idle')
    expect(recorded.turnDeadlineAt).not.toBeNull()
  })

  it('tres cartas: si alguien no elige mazo a tiempo, se le da uno al azar', () => {
    let game = cards.createThreeCardsGame(A, B)
    game = cards.pickThreeCardsDeck(game, A, 'd0', T0)
    const deadline = Date.parse(game.turnDeadlineAt!)
    expect(cards.tickThreeCards(game, deadline - 1).game.phase).toBe('pick_deck')
    const next = cards.tickThreeCards(game, deadline).game
    expect(next.phase).toBe('remove')
    expect(next.picks[A]).toBe('d0')
    expect(next.picks[B]).toMatch(/^d[1-4]$/)
  })

  it('frío o caliente: quien no elige a tiempo elige al azar en cada fase, y el juego acaba', () => {
    let game = hotCold.createHotColdGame(A, B)
    game = hotCold.pickHotColdNumber(game, A, game.challengerSecretOptions[0]!, T0)
    expect(hotCold.tickHotCold(game, game.phaseDeadlineAt - 1).changed).toBe(false)
    game = hotCold.tickHotCold(game, game.phaseDeadlineAt).game
    expect(game.phase).toBe('probe')
    expect(game.challengedSecret).not.toBeNull()
    for (let step = 0; step < 20 && game.phase !== 'done'; step += 1) {
      game = hotCold.tickHotCold(game, game.phaseDeadlineAt).game
    }
    expect(game.phase).toBe('done')
    expect([A, B]).toContain(game.winnerUid)
  })
})
