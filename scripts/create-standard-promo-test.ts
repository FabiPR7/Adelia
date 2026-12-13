/**
 * Crea una promo «Normal» de prueba en el local de Carolina (slug carol), con las
 * mismas reglas que el panel. Sin --write solo enseña lo que haría.
 *
 *   npx tsx scripts/create-standard-promo-test.ts [--write]
 */
import { readFileSync } from 'node:fs'
import { cert, initializeApp } from 'firebase-admin/app'
import { FieldValue, getFirestore } from 'firebase-admin/firestore'
import { mapPromotion, serializePromotion } from '../src/utils/promotionSerialize.ts'
import { validatePromotionInput, type PromotionInput } from '../src/types/company.ts'

const write = process.argv.includes('--write')
const key = JSON.parse(readFileSync(process.env.FIREBASE_SERVICE_ACCOUNT_PATH ?? 'serviceAccountKey.json', 'utf8'))
const db = getFirestore(initializeApp({ credential: cert(key) }), process.env.VITE_FIREBASE_DATABASE_ID || 'adelia')

const companies = await db.collection('companies').where('slug', '==', 'carol').limit(1).get()
if (companies.empty) throw new Error('No encuentro el local carol')
const company = companies.docs[0]
console.log('Local:', company.data().name, '· plan:', company.data().planId)
const promos = await company.ref.collection('promotions').get()
const existing = promos.docs.map((d) => mapPromotion(d.id, company.id, d.data() as Record<string, unknown>))
console.log('Promos ahora:', existing.map((p) => `${p.type}${p.active ? '' : ' (pausada)'} «${p.title}»`))
if (existing.some((p) => p.type === 'standard')) {
  console.log('Ya hay una «Normal»; no creo otra.')
  process.exit(0)
}

const input: PromotionInput = {
  type: 'standard',
  title: 'Patatas al 50 %',
  description: 'Tu ración de patatas a mitad de precio, cualquier día.',
  photoUrl: '',
  offer: { kind: 'discount', bundleGet: null, bundlePay: null, discountPercent: 50, fixedPriceCents: null, customLabel: '' },
  productIds: [],
  active: true,
  requiresReservation: false,
  requiredReservations: null,
  minimumSpendEnabled: false,
  minimumSpendCents: null,
  activeFromTime: '',
  activeToTime: '',
  maxRedemptions: null,
  arrivalWindowMinutes: null,
  maxClaimsPerCustomer: null,
  claimWindowEnabled: false,
}
const error = validatePromotionInput(input, existing, null)
if (error) throw new Error('No pasa la validación del panel: ' + error)
const doc = serializePromotion(company.id, input, [])
console.log('Se guardaría:', doc)
if (!write) {
  console.log('Simulación. Usa --write para crearla.')
  process.exit(0)
}
const ref = await company.ref.collection('promotions').add({
  ...doc,
  currentRedemptions: 0,
  createdAt: FieldValue.serverTimestamp(),
  updatedAt: FieldValue.serverTimestamp(),
})
console.log('Creada:', ref.id)
