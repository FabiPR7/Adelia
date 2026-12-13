/**
 * Fotos y vídeos por plan (Mesa 3 fotos, Sala 5, Local 10 y 2 vídeos) en la
 * base de datos: solo toca esas líneas de los planes, nada más.
 *
 *   npx tsx scripts/update-plan-media.ts           # enseña lo que cambiaría
 *   npx tsx scripts/update-plan-media.ts --write   # lo escribe en Firestore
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

const PHOTOS: Record<string, number> = { free: 3, basic: 5, premium: 10, premium_plus: 10 }
const VIDEOS: Record<string, boolean> = { free: false, basic: false, premium: true, premium_plus: true }

function newFeatures(planId: string, features: string[]): string[] {
  const list = [...features]
  if (planId === 'free') {
    return list.map((line) => line.replace(/hasta \d+ fotos/i, 'hasta 3 fotos'))
  }
  if (planId === 'basic') {
    const withoutOld = list.filter((line) => !/^Hasta \d+ fotos en tu perfil/i.test(line))
    return ['Hasta 5 fotos en tu perfil público', ...withoutOld]
  }
  if (planId === 'premium') {
    const withoutOld = list.filter((line) => !/^Vídeos en el perfil público$/i.test(line)
      && !/^Hasta \d+ fotos y \d+ vídeos/i.test(line))
    return [...withoutOld, 'Hasta 10 fotos y 2 vídeos en tu perfil público']
  }
  return list
}

const batch = db.batch()
for (const planId of Object.keys(PHOTOS)) {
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
  console.log(`\n${planId} (${String(data.name ?? '')}): fotos ${PHOTOS[planId]}, vídeos ${VIDEOS[planId] ? 'sí' : 'no'}`)
  if (changed) {
    features.filter((line) => !next.includes(line)).forEach((line) => console.log(`  - ${line}`))
    next.filter((line) => !features.includes(line)).forEach((line) => console.log(`  + ${line}`))
  }
  batch.set(ref, {
    ...(changed ? { features: next } : {}),
    caps: { photos: PHOTOS[planId], videos: VIDEOS[planId] },
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true })
}

const capsRef = db.collection('appConfig').doc('planCapabilities')
const capsSnap = await capsRef.get()
const items = Array.isArray(capsSnap.data()?.items)
  ? (capsSnap.data()?.items as Array<{ id: string; label: string }>)
  : []
if (items.length > 0) {
  const nextItems = items.map((item) => (item.id === 'videos' ? { ...item, label: 'Vídeos en el perfil público (hasta 2)' } : item))
  if (!nextItems.some((item) => item.id === 'photos')) {
    const at = Math.max(0, nextItems.findIndex((item) => item.id === 'profile') + 1)
    nextItems.splice(at, 0, { id: 'photos', label: 'Fotos en el perfil público' })
  }
  console.log(`\nTabla de planes: ${nextItems.length} filas (antes ${items.length})`)
  batch.set(capsRef, { items: nextItems, updatedAt: FieldValue.serverTimestamp() }, { merge: true })
}

if (!write) {
  console.log('\nNo se ha escrito nada. Repite con --write para aplicarlo.')
  process.exit(0)
}
await batch.commit()
console.log('\nListo.')
