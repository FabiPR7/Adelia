/**
 * Partidas enteras de los cinco minijuegos con `npm run ensayo` encendido (solo simulador local).
 * Dos clientes inventados se retan por la misma reserva y juegan hasta el final, por las mismas
 * direcciones que usan la web y la app. Comprueba que hay un solo ganador y que se queda la reserva.
 *
 *   node scripts/ensayo-juegos.mjs
 *   node scripts/ensayo-juegos.mjs --rival cliente-prueba   (Ana acepta y juega sola: para jugar tú a mano)
 */
import { initializeApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8085'
const BASE = 'http://localhost:5199'
const db = getFirestore(initializeApp({ projectId: 'adeliadev' }), 'adelia')
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const DIRS = { up: [0, -1, 1], right: [1, 0, 2], down: [0, 1, 4], left: [-1, 0, 8] }
const ALL = ['three_cards', 'odds_evens', 'stopwatch', 'maze', 'hot_cold']

let failed = 0
const check = (label, ok, detail) => {
  if (!ok) failed += 1
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${label}${ok ? '' : ` → ${JSON.stringify(detail)?.slice(0, 500)}`}`)
}
let home = Date.now() % 60_000
async function call(method, path, token, body) {
  home += 1
  const response = await fetch(`${BASE}/api${path}`, {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Forwarded-For': `10.9.${(home >> 8) & 255}.${home & 255}` },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: response.status, body: await response.json().catch(() => ({})) }
}
async function login(uid) {
  const { token } = await fetch(`${BASE}/__ensayo/token`, { method: 'POST', body: JSON.stringify({ uid }) }).then((r) => r.json())
  const session = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=ensayo', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, returnSecureToken: true }),
  }).then((r) => r.json())
  return { uid, token: session.idToken }
}

/** Camino más corto del laberinto. */
function mazePath(m) {
  const queue = [[m.myX, m.myY, []]]
  const seen = new Set([`${m.myX},${m.myY}`])
  while (queue.length) {
    const [x, y, path] = queue.shift()
    if (x === m.goalX && y === m.goalY) return path
    for (const [name, [dx, dy, wall]] of Object.entries(DIRS)) {
      const nx = x + dx; const ny = y + dy; const key = `${nx},${ny}`
      if (m.walls[y * m.size + x] & wall || nx < 0 || ny < 0 || nx >= m.size || ny >= m.size || seen.has(key)) continue
      seen.add(key); queue.push([nx, ny, [...path, name]])
    }
  }
  return []
}

/** Los dos cierran el resultado, como al tocar «Continuar». */
const settle = (id) => Promise.all(players.map((p) => call('POST', `/customer/reservation-challenges/${id}/ack-result`, p.token)))
const any = (list) => list[Math.floor(Math.random() * list.length)]
/** La siguiente jugada legal de este jugador, o null si le toca esperar. */
function nextMove(c, uid) {
  if (c.minigameId === 'three_cards') {
    const g = c.threeCards
    if (g.phase === 'pick_deck' && !g.myDeckId) return ['pick-deck', { deckId: any(g.decks.filter((d) => !d.takenBy)).id }]
    if (g.phase === 'remove' && g.turnUid === uid) return ['remove', { cardId: any(g.rivalCards.filter((k) => !k.removed)).id }]
    if (g.phase === 'final_pick' && !g.finalCards.some((k) => k.takenBy === uid)) return ['pick-card', { cardId: any(g.finalCards.filter((k) => !k.takenBy)).id }]
  }
  if (c.minigameId === 'odds_evens') {
    const g = c.oddsEvens
    if (g.phase === 'choose_side' && g.chooserUid === uid) return ['pick-side', { side: any(['even', 'odd']) }]
    if (g.phase === 'pick_number' && g.myPick == null) return ['pick-number', { number: any([1, 2, 3, 4, 5]) }]
  }
  if (c.minigameId === 'stopwatch') {
    const g = c.stopwatch
    if (g.canStop) return ['stopwatch-stop', { hundredths: Math.max(1, Math.round((Date.now() - Date.parse(g.startedAt)) / 10)) }]
    if (g.canStart) return ['stopwatch-start', {}]
  }
  if (c.minigameId === 'maze' && c.maze.canMove) {
    const step = mazePath(c.maze)[0]
    return step ? ['maze-move', { direction: step }] : null
  }
  if (c.minigameId === 'hot_cold' && c.hotCold.canPick) {
    const g = c.hotCold
    // Al adivinar se usa solo lo que dicen las pistas, como haría una persona.
    const fits = g.phase === 'guess' ? g.options.filter((n) => g.clues.every((k) => k.direction === 'exact' ? n === k.pick : k.direction === 'higher' ? n > k.pick : n < k.pick)) : g.options
    return ['hot-cold-pick', { number: any(fits.length ? fits : g.options) }]
  }
  return null
}

if (process.argv.includes('--rival')) {
  const human = process.argv[process.argv.indexOf('--rival') + 1]
  const ana = await login('cliente-ana')
  await db.doc(`friendships/${['cliente-ana', human].sort().join('_')}`).delete()
  await call('POST', `/customer/friends/requests/${human}`, ana.token)
  const me = await login(human)
  await call('POST', '/customer/friends/requests/cliente-ana/accept', me.token)
  const at = Timestamp.fromMillis(Date.now() + 2 * 86_400_000)
  const id = `ensayo-rival-${human}`
  const old = await db.collection('reservationChallenges').where('reservationId', '==', id).get()
  await Promise.all(old.docs.map((doc) => doc.ref.delete()))
  await db.doc(`reservations/${id}`).set({
    companyId: 'barra-tres', companyName: 'Barra Tres (prueba)', customerUid: 'cliente-ana', clientName: 'Ana de prueba', clientEmail: 'ana@example.com',
    pax: 2, status: 'reserved', source: 'web', startTime: at, endTime: Timestamp.fromMillis(at.toMillis() + 3_600_000), createdAt: Timestamp.now(),
  })
  const sent = await call('POST', `/customer/reservation-invites/reservation/${id}/invite`, ana.token, { inviteeUids: [human] })
  const yes = await call('POST', `/customer/reservation-invites/${sent.body.invites?.[0]?.id}/accept`, me.token)
  check(`Ana espera el reto de ${human} por su reserva en Barra Tres`, yes.status === 200, { sent, yes })
  const until = Date.now() + 9 * 60_000
  while (Date.now() < until) {
    for (const c of (await call('GET', '/customer/reservation-challenges/live', ana.token)).body.challenges ?? []) {
      if (c.status === 'ringing' && c.challengedUid === 'cliente-ana') { await wait(1500); await call('POST', `/customer/reservation-challenges/${c.id}/accept`, ana.token); continue }
      if (c.status === 'resolved') { console.log(`${c.minigameId}: gana ${c.winnerUid}`); await call('POST', `/customer/reservation-challenges/${c.id}/ack-result`, ana.token); continue }
      const move = c.status === 'active' ? nextMove(c, 'cliente-ana') : null
      if (move) { await wait(1200); await call('POST', `/customer/reservation-challenges/${c.id}/game/${move[0]}`, ana.token, move[1]) }
    }
    await wait(800)
  }
  process.exit(0)
}

const players = await Promise.all(['cliente-ana', 'cliente-leo'].map(login))
const other = (p) => players.find((x) => x !== p)
const start = Timestamp.fromMillis(Date.now() + 3 * 86_400_000)
const reservationId = `ensayo-juegos-${Date.now()}`
await db.doc(`reservations/${reservationId}`).set({
  companyId: 'barra-uno', companyName: 'Barra Uno (prueba)', customerUid: 'cliente-ana', customerName: 'Ana de prueba', customerEmail: 'ana@example.com',
  clientName: 'Ana de prueba', clientEmail: 'ana@example.com', pax: 2, status: 'reserved', source: 'web', startTime: start, endTime: Timestamp.fromMillis(start.toMillis() + 3_600_000), createdAt: Timestamp.now(),
})
const invite = await call('POST', `/customer/reservation-invites/reservation/${reservationId}/invite`, players[0].token, { inviteeUids: ['cliente-leo'] })
const joined = await call('POST', `/customer/reservation-invites/${invite.body.invites?.[0]?.id}/accept`, players[1].token)
check('invitación aceptada', joined.status === 200, { invite, joined })

const played = new Map()
const limit = Date.now() + 8 * 60_000
for (let duel = 1; duel <= 30 && played.size < ALL.length && Date.now() < limit; duel += 1) {
  const holderUid = (await db.doc(`reservations/${reservationId}`).get()).data().customerUid
  const owner = players.find((p) => p.uid === holderUid)
  const rival = other(owner)
  const created = await call('POST', '/customer/reservation-challenges', rival.token, { reservationId })
  const id = created.body.challenge?.id
  if (!id) { check(`reto ${duel}`, false, created); break }
  const accepted = await call('POST', `/customer/reservation-challenges/${id}/accept`, owner.token)
  const game = accepted.body.challenge?.minigameId
  if (played.has(game)) {
    await call('POST', `/customer/reservation-challenges/${id}/game/forfeit`, rival.token)
    await settle(id)
    continue
  }
  const errors = []
  let result = null
  const began = Date.now()
  let moves = 0
  while (!result && Date.now() - began < 150_000) {
    for (const player of players) {
      const live = await call('GET', '/customer/reservation-challenges/live', player.token)
      const challenge = live.body.challenges?.find((c) => c.id === id)
      if (live.status !== 200 || !challenge) { errors.push(live); continue }
      if (challenge.status === 'resolved') { result = challenge; break }
      const move = nextMove(challenge, player.uid)
      if (!move) continue
      const done = await call('POST', `/customer/reservation-challenges/${id}/game/${move[0]}`, player.token, move[1])
      moves += 1
      if (done.status !== 200) errors.push({ move, ...done })
    }
    await wait(250)
  }
  const views = await Promise.all(players.map((p) => call('GET', '/customer/reservation-challenges/live', p.token).then((r) => r.body.challenges?.find((c) => c.id === id))))
  const state = { three_cards: 'threeCards', odds_evens: 'oddsEvens', stopwatch: 'stopwatch', maze: 'maze', hot_cold: 'hotCold' }[game]
  const wins = views.map((v) => v?.[state]?.iWon)
  const saved = (await db.doc(`reservations/${reservationId}`).get()).data()
  check(`${game}: partida entera (${moves} jugadas, ${Math.round((Date.now() - began) / 1000)} s)`, Boolean(result?.winnerUid) && errors.length === 0, { errors: errors.slice(0, 3), ultimo: views[0]?.[state] })
  check(`${game}: uno gana y el otro pierde`, wins.filter((w) => w === true).length === 1 && wins.filter((w) => w === false).length === 1, wins)
  check(`${game}: la reserva es de quien gana`, saved.customerUid === result?.winnerUid, { reserva: saved.customerUid, gana: result?.winnerUid })
  played.set(game, true)
  await settle(id)
}
check('se han jugado los cinco juegos', played.size === ALL.length, [...played.keys()])
await db.doc(`reservations/${reservationId}`).delete()
console.log(failed ? `\n${failed} fallos` : '\nTodo bien')
process.exit(failed ? 1 : 0)
