/**
 * Recorrido completo con `npm run ensayo` encendido (solo funciona contra el simulador local):
 * reservas, correos, amigos, invitaciones, retos, promos, reseñas y permisos.
 *
 *   node scripts/ensayo-recorrido.mjs
 */
import { initializeApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8085'
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099'
const BASE = 'http://localhost:5199'
const db = getFirestore(initializeApp({ projectId: 'adeliadev' }), 'adelia')

let failed = 0
const check = (label, ok, detail) => {
  if (!ok) failed += 1
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${label}${ok ? '' : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`)
}
const json = (response) => response.json().catch(() => ({}))
// Cada petición llega como desde una casa distinta; el freno contra abusos se prueba aparte.
let home = Math.floor(Date.now() / 1000) % 60_000
const call = async (method, path, token, body, ip = `10.1.${(home += 1) >> 8 & 255}.${home & 255}`) => {
  const response = await fetch(`${BASE}/api${path}`, {
    method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined,
  })
  return { status: response.status, body: await json(response) }
}
async function login(uid) {
  const { token } = await fetch(`${BASE}/__ensayo/token`, { method: 'POST', body: JSON.stringify({ uid }) }).then(json)
  const session = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=ensayo', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, returnSecureToken: true }),
  }).then(json)
  return session.idToken
}
const mails = () => fetch('http://127.0.0.1:4025').then(json)
/** Espera a que los avisos automáticos terminen (como mucho 45 s). */
async function until(read, ok) {
  let value
  for (let i = 0; i < 90; i += 1) {
    value = await read()
    if (ok(value)) return value
    await new Promise((done) => setTimeout(done, 500))
  }
  return value
}
const mailFor = (since, to, pattern) => until(mails, (list) => list.slice(since).some((mail) => [].concat(mail.to).includes(to) && pattern.test(mail.subject)))
  .then((list) => list.slice(since).find((mail) => [].concat(mail.to).includes(to) && pattern.test(mail.subject)))

// Día abierto (no lunes) dentro de 5 a 12 días, distinto en cada pasada para poder repetir.
const day = new Date(Date.now() + 5 * 86_400_000)
while (day.getUTCDay() === 1 || (await db.collection('reservations').where('ensayoDay', '==', day.toISOString().slice(0, 10)).limit(1).get()).size) day.setUTCDate(day.getUTCDate() + 1)
const ymd = day.toISOString().slice(0, 10)
const company = 'barra-uno'
const table = (n) => `${company}-mesa-${n}`

const [ana, leo, prueba, dueno, otro] = await Promise.all(['cliente-ana', 'cliente-leo', 'cliente-prueba', 'dueno-barra-uno', 'dueno-barra-dos'].map(login))
check('entran las cinco cuentas', [ana, leo, prueba, dueno, otro].every(Boolean))

const book = (token, body, ip) => call('POST', `/public/booking/${company}/reservations`, token, { date: ymd, pax: 2, notes: '', ...body }, ip)
const mark = (id) => db.doc(`reservations/${id}`).update({ ensayoDay: ymd })
const reservation = async (id) => (await db.doc(`reservations/${id}`).get()).data()

console.log('\n— Reservar —')
let since = (await mails()).length
const night = await book(ana, { time: '23:00', tableId: table(1), promotionId: 'noche' })
check('reserva de noche con promo que cruza la medianoche', night.status === 201, night)
if (!night.body.id) process.exit(1)
await mark(night.body.id)
check('misma mesa y hora: rechazada', (await book(leo, { time: '23:00', tableId: table(1) })).status === 409)
const race = await Promise.all([ana, leo, prueba].map((token) => book(token, { time: '14:00', tableId: table(2) })))
check('tres a la vez por la misma mesa: solo entra una', race.filter((r) => r.status === 201).length === 1, race)
await Promise.all(race.filter((r) => r.body.id).map((r) => mark(r.body.id)))
check('más gente de la que cabe: rechazada', (await book(ana, { time: '21:00', tableId: table(1), pax: 9 })).status === 400)
check('hora con el local cerrado: rechazada', [400, 409].includes((await book(ana, { time: '18:00', tableId: table(3) })).status))
check('promo de noche a mediodía: rechazada', (await book(ana, { time: '13:00', tableId: table(3), promotionId: 'noche' })).status >= 400)
const received = await mailFor(since, 'ana@example.com', /./)
check('correo de reserva al cliente', Boolean(received), await mails())
check('el correo dice la hora y el local', /23:00/.test(received?.html ?? '') && /Barra Uno/.test(received?.html ?? ''), received?.subject)
check('el correo no tiene huecos sin rellenar', !/\{\{|undefined|NaN|\[object/.test(received?.html ?? ''), received?.subject)

console.log('\n— Amigos, invitación y reto —')
await db.doc('friendships/cliente-ana_cliente-leo').delete()
await db.doc('friendRequests/cliente-ana_cliente-leo').delete()
const asked = await call('POST', '/customer/friends/requests/cliente-leo', ana)
check('solicitud de amistad', asked.status === 200, asked)
const accepted = await call('POST', '/customer/friends/requests/cliente-ana/accept', leo)
check('solicitud aceptada', accepted.status === 200, accepted)
const invited = await call('POST', `/customer/reservation-invites/reservation/${night.body.id}/invite`, ana, { inviteeUids: ['cliente-leo'] })
const inviteId = invited.body.invites?.[0]?.id
check('Ana invita a Leo', invited.status === 200 && Boolean(inviteId), invited)
check('un tercero no puede aceptar por Leo', (await call('POST', `/customer/reservation-invites/${inviteId}/accept`, prueba)).status === 403)
check('Leo acepta', (await call('POST', `/customer/reservation-invites/${inviteId}/accept`, leo)).status === 200)
const duel = await call('POST', '/customer/reservation-challenges', leo, { reservationId: night.body.id })
const duelId = duel.body.challenge?.id
check('Leo reta por la reserva', Boolean(duelId), duel)
if (duelId) {
  const on = await call('POST', `/customer/reservation-challenges/${duelId}/accept`, ana)
  check('Ana acepta el reto', on.status === 200, on)
  const lost = await call('POST', `/customer/reservation-challenges/${duelId}/game/forfeit`, ana)
  check('Ana se rinde y gana Leo', lost.status === 200 && lost.body.challenge?.winnerUid === 'cliente-leo', lost)
  const moved = await reservation(night.body.id)
  check('la reserva pasa a nombre de Leo', moved.customerUid === 'cliente-leo', { uid: moved.customerUid })
}

console.log('\n— Permisos —')
check('otro local no puede cancelarla', [401, 403, 404].includes((await call('POST', `/company/${company}/reservations/${night.body.id}/cancel`, otro)).status))
check('un cliente no entra en el administrador', [401, 403].includes((await call('GET', '/admin/overview', ana)).status))
check('sin sesión no se ven reservas', (await call('GET', '/customer/reservations')).status === 401)

console.log('\n— Cancelar —')
since = (await mails()).length
const early = await book(ana, { time: '21:00', tableId: table(3) })
check('otra reserva para cancelar', early.status === 201, early)
if (!early.body.id) process.exit(1)
await mark(early.body.id)
const token = (await until(() => reservation(early.body.id), (r) => Boolean(r?.cancelToken)))?.cancelToken
const cancels = await Promise.all([1, 2].map(() => call('POST', '/public/booking/cancel', null, { token })))
check('dos cancelaciones a la vez: solo cuenta una', cancels.filter((r) => r.status === 200).length === 1, cancels)
check('correo de cancelación', Boolean(await mailFor(since, 'ana@example.com', /cancel/i)), (await mails()).slice(since).map((m) => m.subject))
const again = await book(leo, { time: '21:00', tableId: table(3) })
check('la mesa vuelve a quedar libre', again.status === 201, again)
since = (await mails()).length
const byBar = await call('POST', `/company/${company}/reservations/${again.body.id}/cancel`, dueno)
check('el local cancela', byBar.status === 200, byBar)
check('y el cliente recibe el correo', Boolean(await mailFor(since, 'leo@example.com', /cancel/i)), (await mails()).slice(since).map((m) => m.subject))

console.log('\n— Visita, promo y reseña —')
check('aún no se puede pasar lista', (await call('PATCH', `/company/${company}/reservations/${night.body.id}/status`, dueno, { status: 'confirmed' })).status === 400)
await call('DELETE', `/customer/reviews/${company}`, leo)
check('sin haber ido no se puede reseñar', (await call('POST', '/customer/reviews', prueba, { companyId: company, rating: 5, comment: 'No he ido nunca a este sitio.' })).status === 403)
// Solo se premia una visita al día por local: se quitan las de pasadas anteriores.
const olderVisits = await db.collection('reservations').where('customerUid', '==', 'cliente-leo').where('status', '==', 'confirmed').get()
await Promise.all(olderVisits.docs.map((doc) => doc.ref.delete()))
// Se adelanta el reloj de la reserva en vez de esperar de verdad.
const past = Date.now() - 2 * 3_600_000
await db.doc(`reservations/${night.body.id}`).update({ startTime: Timestamp.fromMillis(past), endTime: Timestamp.fromMillis(past + 3_600_000) })
const xp = async () => Number((await db.doc('userGamification/cliente-leo').get()).data()?.state?.xp ?? 0)
const before = await xp()
const came = await call('PATCH', `/company/${company}/reservations/${night.body.id}/status`, dueno, { status: 'confirmed' })
check('el local marca que vino', came.status === 200, came)
await call('POST', '/customer/gamification/evaluate', leo, {})
const after = await until(xp, (value) => value > before)
check('Leo suma experiencia', after > before, { before, after })
await call('POST', '/customer/gamification/claim', leo, { reservationId: night.body.id, companyId: company, promotionId: 'noche' })
const claims = await db.collection('promotionClaims').where('reservationId', '==', night.body.id).get()
check('la promo se cuenta una sola vez', claims.size === 1, claims.size)
const review = await call('POST', '/customer/reviews', leo, { companyId: company, reservationId: night.body.id, rating: 5, comment: 'Muy rico todo, volveremos.' })
check('Leo deja su reseña', review.status === 201, review)
check('no puede dejar otra', (await call('POST', '/customer/reviews', leo, { companyId: company, rating: 1, comment: 'Otra reseña distinta más.' })).status >= 400)
const reply = await call('PUT', `/company/${company}/reviews/cliente-leo/reply`, dueno, { text: 'Gracias, Leo.', reply: 'Gracias, Leo.' })
check('el local responde', reply.status === 200, reply)

const lost = race.find((r) => r.status === 201)
const lostData = await reservation(lost.body.id)
await db.doc(`reservations/${lost.body.id}`).update({ startTime: Timestamp.fromMillis(past), endTime: Timestamp.fromMillis(past + 3_600_000) })
const absent = await call('PATCH', `/company/${company}/reservations/${lost.body.id}/status`, dueno, { status: 'cancelled' })
check('el local marca «No vino»', absent.status === 200 && (await reservation(lost.body.id)).noShow === true, { absent, uid: lostData.customerUid })

console.log('\n— Freno contra abusos —')
const burst = []
for (let i = 0; i < 10; i += 1) burst.push((await book(prueba, { time: '03:00', tableId: table(1) }, `10.2.0.${home & 255}`)).status)
check('reservar sin parar se frena', burst.at(-1) === 429, burst)

console.log(`\n${(await mails()).length} correos guardados en el buzón. ${failed ? `${failed} fallos.` : 'Todo bien.'}`)
process.exit(failed ? 1 : 0)
