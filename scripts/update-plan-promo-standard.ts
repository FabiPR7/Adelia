/**
 * Promo «Normal» (sin condiciones, siempre disponible) en los planes de la base
 * de datos: Sala hasta 3 y Local hasta 10. Solo toca esas líneas y la fila de la tabla.
 *
 *   npx tsx scripts/update-plan-promo-standard.ts           # enseña lo que cambiaría
 *   npx tsx scripts/update-plan-promo-standard.ts --write   # lo escribe en Firestore
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cert, initializeApp } from 'firebase-admin/app'
import { FieldValue, getFirestore } from 'firebase-admin/firestore'

const write = process.argv.includes('--write')
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const serviceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH
  ?? path.join(root, 'serviceAccountKey.json')
const databaseId = process.env.VITE_FIREBASE_DATABASE_ID || 'adelia'

if (!existsSync(serviceAccountPath)) {
  console.error('Falta serviceAccountKey.json')
  process.exit(1)
}

initializeApp({ credential: cert(JSON.parse(readFileSync(serviceAccountPath, 'utf8'))) })
const db = getFirestore(undefined, databaseId)

const STANDARD: Record<string, number | false> = { free: false, basic: 3, premium: 10, premium_plus: 10 }

function newFeatures(planId: string, features: string[]): string[] {
  if (planId === 'basic') {
    return features.map((line) => (
      /^Hasta 3 promociones Oferta/i.test(line) && !/normales/i.test(line)
        ? 'Hasta 3 promociones Oferta (premio por número de reservas) y 3 normales'
        : line
    ))
  }
  if (planId === 'premium') {
    return features.map((line) => (
      /^Hasta 10 promociones de cada tipo/i.test(line) && !/normal/i.test(line)
        ? 'Hasta 10 promociones de cada tipo: Oferta, normal, tiempo limitado y asistencia'
        : line
    ))
  }
  return features
}

const batch = db.batch()
for (const planId of Object.keys(STANDARD)) {
  const ref = db.collection('planCatalog').doc(planId)
  const snap = await ref.get()
  if (!snap.exists) {
    console.log(`${planId}: no existe en la base de datos, se usa el del código`)
    continue
  }
  const data = snap.data() ?? {}
  const features = Array.isArray(data.features) ? (data.features as string[]) : []
  const next = newFeatures(planId, features)
  const changed = JSON.stringify(next) !== JSON.stringify(features)
  console.log(`\n${planId} (${String(data.name ?? '')}): promos normales ${STANDARD[planId] === false ? 'no' : STANDARD[planId]}`)
  if (changed) {
    features.filter((line) => !next.includes(line)).forEach((line) => console.log(`  - ${line}`))
    next.filter((line) => !features.includes(line)).forEach((line) => console.log(`  + ${line}`))
  }
  batch.set(ref, {
    ...(changed ? { features: next } : {}),
    caps: { promos_standard: STANDARD[planId] },
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true })
}

const capsRef = db.collection('appConfig').doc('planCapabilities')
const capsSnap = await capsRef.get()
const items = Array.isArray(capsSnap.data()?.items)
  ? (capsSnap.data()?.items as Array<{ id: string; label: string }>)
  : []
if (items.length > 0 && !items.some((item) => item.id === 'promos_standard')) {
  const nextItems = [...items]
  const at = nextItems.findIndex((item) => item.id === 'promos_offer') + 1
  nextItems.splice(at > 0 ? at : nextItems.length, 0, { id: 'promos_standard', label: 'Promos normales (sin condiciones, siempre)' })
  console.log(`\nTabla de planes: ${nextItems.length} filas (antes ${items.length})`)
  batch.set(capsRef, { items: nextItems, updatedAt: FieldValue.serverTimestamp() }, { merge: true })
}

if (!write) {
  console.log('\nNo se ha escrito nada. Repite con --write para aplicarlo.')
  process.exit(0)
}
await batch.commit()
console.log('\nListo.')
