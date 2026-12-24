/**
 * Llena adeliadev con locales y cuentas inventados y prueba la ruta de pincho pote entera.
 * Nunca copia datos reales y se niega a funcionar con cualquier proyecto que no sea adeliadev.
 *
 *   node scripts/datos-pruebas.mjs            → crea los datos
 *   node scripts/datos-pruebas.mjs --ruta     → recorre la ruta contra `npm run dev:pruebas`
 *   (--url http://localhost:5173 para otro puerto)
 *
 * La contraseña de las cuentas se inventa la primera vez y queda en .env.pruebas (no se sube).
 */
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { parse } from 'dotenv'
import { cert, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { Timestamp, getFirestore } from 'firebase-admin/firestore'

const PROJECT = 'adeliadev'
const KEY_FILE = 'serviceAccountKey.dev.json'
// Con `npm run ensayo` va contra el simulador local y no hace falta clave.
const local = Boolean(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST)
if (!local && !existsSync(KEY_FILE)) throw new Error(`Falta ${KEY_FILE} (la clave de adeliadev).`)
const key = local ? null : JSON.parse(readFileSync(KEY_FILE, 'utf8'))
if (key && key.project_id !== PROJECT) throw new Error(`La clave es de ${key.project_id}, no de ${PROJECT}. No hago nada.`)

const env = parse(readFileSync('.env.pruebas'))
let password = env.PRUEBAS_PASSWORD
if (!password) {
  password = `Px1-${randomBytes(12).toString('base64url')}`
  appendFileSync('.env.pruebas', `\nPRUEBAS_PASSWORD=${password}\n`)
}

initializeApp({ ...(key ? { credential: cert(key) } : {}), projectId: PROJECT })
const auth = getAuth()
const db = getFirestore('adelia')
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : fallback
}
const BASE = arg('--url', 'http://localhost:5173')

const BARS = [
  ['barra-uno', 'Barra Uno (prueba)', 42.4661, -2.4487, 'premium', 24],
  ['barra-dos', 'Barra Dos (prueba)', 42.4664, -2.4479, 'premium', 19],
  ['barra-tres', 'Barra Tres (prueba)', 42.4668, -2.4470, 'premium', 12],
  ['mesa-cuatro', 'Mesa Cuatro (prueba)', 42.4672, -2.4452, 'premium', 9],
  ['mesa-cinco', 'Mesa Cinco (prueba)', 42.4679, -2.4440, 'free', 15],
]

// Comidas y noches hasta las dos; los lunes, cerrado.
const SCHEDULE = Object.fromEntries(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((day) => [day, {
  active: day !== 'monday', open: '13:00', close: '02:00', periods: [{ open: '13:00', close: '16:00' }, { open: '20:00', close: '02:00' }],
}]))
const CUSTOMERS = [['cliente-prueba', 'cliente@example.com', 'Cliente de prueba'], ['cliente-ana', 'ana@example.com', 'Ana de prueba'], ['cliente-leo', 'leo@example.com', 'Leo de prueba']]

async function account(uid, email, displayName) {
  const data = { email, displayName, password, emailVerified: true }
  await auth.updateUser(uid, data).catch(() => auth.createUser({ uid, ...data }))
}

async function seed() {
  const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit' }).format(new Date())
  const { encodeGeohash } = await import('../server/utils/geohash.ts').catch(() => ({ encodeGeohash: () => 'ezrs' }))
  const base = (slug, name, lat, lng) => ({
    name, slug, latitude: lat, longitude: lng, location: 'Calle de prueba', municipality: 'Logroño', country: 'España',
    photos: [], logoUrl: '', createdAt: Timestamp.now(), phone: '600000000', timeSlotMinutes: 60, reservationMode: 'optional', schedule: SCHEDULE,
  })
  const index = (id, data, unclaimed) => db.doc(`restaurantIndex/${id}`).set({
    ...data, companyId: id, photoUrl: '', reviewCount: 0, unclaimed, searchText: data.name.toLowerCase(), searchWords: [],
    ...(unclaimed
      ? { unclaimedCityKey: 'logrono', unclaimedGeohash: encodeGeohash(data.latitude, data.longitude) }
      : { municipalityKey: 'logrono', geohash: encodeGeohash(data.latitude, data.longitude) }),
  })
  for (const [slug, name, lat, lng, planId, visits] of BARS) {
    const uid = `dueno-${slug}`
    await account(uid, `${slug}@example.com`, name)
    await db.doc(`users/${uid}`).set({ role: 'company', companyId: slug, email: `${slug}@example.com`, displayName: name })
    await db.doc(`companies/${slug}`).set({ ...base(slug, name, lat, lng), ownerUid: uid, planId, planStatus: 'active' })
    // Sin esta ficha el administrador no lo cuenta como local con acceso propio.
    await db.doc(`companyCredentials/${slug}`).set({ companyId: slug, loginName: name, updatedAt: Timestamp.now() })
    await db.doc(`companyGamification/${slug}`).set({ name, slug, municipality: 'Logroño', xp: visits * 20 })
    await db.doc(`ledgerMonths/${slug}_${month}`).set({ companyId: slug, month, visits, noShows: 0, claims: 0, ratingSum: 0, ratingCount: 0, updatedAt: Timestamp.now() })
    await index(slug, base(slug, name, lat, lng), false)
  }
  await db.doc('companies/sin-reclamar').set({ ...base('sin-reclamar', 'Local sin reclamar (prueba)', 42.4666, -2.4460), unclaimed: true, planId: 'free' })
  await index('sin-reclamar', base('sin-reclamar', 'Local sin reclamar (prueba)', 42.4666, -2.4460), true)
  await db.doc('ledgerConfig/status').set({ ready: true, readyAt: Timestamp.now() })
  for (const [slug] of BARS) {
    for (const [index, capacity] of [2, 4, 6].entries()) {
      await db.doc(`tables/${slug}-mesa-${index + 1}`).set({ companyId: slug, name: `Mesa ${index + 1}`, capacity, sortOrder: index })
    }
    const promo = (id, title, type, from, to) => db.doc(`companies/${slug}/promotions/${id}`).set({
      type, title, description: 'Promo de prueba', photoUrl: '', offer: { kind: 'discount', discountPercent: 20, bundleGet: null, bundlePay: null, fixedPriceCents: null, customLabel: '' },
      productRefs: [], active: true, requiresReservation: false, requiredReservations: null, minimumSpendEnabled: false, minimumSpendCents: null,
      activeFromTime: from, activeToTime: to, maxRedemptions: null, currentRedemptions: 0, arrivalWindowMinutes: null, maxClaimsPerCustomer: null, claimWindowEnabled: false, createdAt: Timestamp.now(),
    })
    await promo('noche', '20 % de noche', 'time_limited', '22:00', '02:00')
    await promo('comida', '20 % en la comida', 'time_limited', '13:00', '16:00')
  }
  for (const [uid, email, displayName] of CUSTOMERS) {
    await account(uid, email, displayName)
    await db.doc(`users/${uid}`).set({
      role: 'customer', companyId: null, email, displayName, authProvider: 'password', mustChangePassword: false, onboardingCompleted: true,
      phone: '600000001', phoneVerified: false, photoUrl: '', favoriteSlugs: [], foodPreferences: [], gamification: {}, createdAt: Timestamp.now(),
    })
  }
  await account('admin-prueba', 'admin@example.com', 'Administración')
  await db.doc('users/admin-prueba').set({ role: 'admin', email: 'admin@example.com', displayName: 'Administración' })
  console.log(`Datos de prueba listos en ${PROJECT}: ${BARS.length} locales, 1 ficha sin reclamar, ${CUSTOMERS.length} clientes y 1 administrador.`)
}

async function login(email) {
  const response = await fetch(`${local ? `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com` : 'https://identitytoolkit.googleapis.com'}/v1/accounts:signInWithPassword?key=${env.VITE_FIREBASE_API_KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }),
  })
  if (!response.ok) throw new Error(`No entra ${email}: ${response.status}`)
  return (await response.json()).idToken
}

async function call(method, path, token, body) {
  const response = await fetch(`${BASE}/api${path}`, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined,
  })
  return { status: response.status, body: await response.json().catch(() => ({})) }
}

let failed = 0
function check(label, ok, detail = '') {
  if (!ok) failed += 1
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${label}${ok ? '' : ` ${detail}`}`)
}

async function walkRoute() {
  const bars = BARS.slice(0, 3).map(([slug]) => slug)
  // Se empieza de cero para poder repetir la prueba.
  for (const name of ['pinchoProgress', 'pinchoWeeks']) {
    const snap = await db.collection(name).get()
    await Promise.all(snap.docs.map((doc) => doc.ref.delete()))
  }
  const customer = await login('cliente@example.com')
  const tokens = {}
  for (const slug of bars) {
    const owner = await login(`${slug}@example.com`)
    const saved = await call('PUT', `/company/${slug}/pincho-pote`, owner, { enabled: true, description: 'Caña y pincho, 2,50 €', days: [] })
    check(`${slug} activa el pincho pote`, saved.status === 200, JSON.stringify(saved))
    tokens[slug] = (await db.doc(`companies/${slug}/private/pincho`).get()).data()?.token
    const other = bars.find((item) => item !== slug)
    check(`${slug} no puede tocar ${other}`, (await call('PUT', `/company/${other}/pincho-pote`, owner, { enabled: false })).status === 403)
  }
  let routes = await call('GET', '/public/pincho/routes')
  for (let i = 0; i < 3 && !routes.body.routes?.length; i += 1) routes = await call('GET', '/public/pincho/routes')
  const route = routes.body.routes?.find((item) => bars.every((slug) => item.bars.some((bar) => bar.companyId === slug)))
  check('sale la ruta con los 3 bares', Boolean(route), JSON.stringify(routes.body))
  check('la ruta no enseña las claves de los QR', !JSON.stringify(routes.body).includes(tokens[bars[0]]))
  if (!route) return

  const lunis = async () => Number((await db.doc('userGamification/cliente-prueba').get()).data()?.state?.adelinas ?? 0)
  const before = await lunis()
  const scan = (slug, token = tokens[slug]) => call('POST', '/customer/pincho/checkin', customer, { companyId: slug, token })
  check('un QR falso no vale', (await scan(bars[0], 'inventado')).status >= 400)
  check('primer bar', (await scan(bars[0])).status === 200)
  check('el segundo, sin esperar 10 minutos, no vale', (await scan(bars[1])).status === 429)
  const progress = db.doc(`pinchoProgress/cliente-prueba_${route.id}`)
  // Se adelanta el reloj de la visita anterior en vez de esperar de verdad.
  const skip = () => progress.update({ lastCheckinMs: Date.now() - 11 * 60_000 })
  await skip()
  check('segundo bar', (await scan(bars[1])).status === 200)
  await skip()
  const end = await scan(bars[2])
  check('tercer bar: ruta completada', end.status === 200 && end.body.completedNow === true, JSON.stringify(end))
  check('suma 100 Lunis', (await lunis()) === before + 100, `${before} → ${await lunis()}`)
  await skip()
  await scan(bars[2])
  check('repetir no vuelve a dar Lunis', (await lunis()) === before + 100)
  const mine = await call('GET', '/customer/pincho/progress', customer)
  check('el cliente la ve completada', JSON.stringify(mine.body).includes('"completed":true'), JSON.stringify(mine.body))

  const spot = await call('GET', '/public/discovery/compite?city=Logro%C3%B1o')
  const ids = (spot.body.restaurants ?? []).map((item) => item.companyId)
  check('zonas de Compite: salen los del plan Local y no los gratis', ids.includes('barra-uno') && !ids.includes('mesa-cinco'), JSON.stringify(ids))
}

if (process.argv.includes('--ruta')) await walkRoute()
else await seed()
process.exit(failed ? 1 : 0)
