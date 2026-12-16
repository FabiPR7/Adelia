// Pone `unclaimed: false` en las fichas del índice que aún no llevan ese campo (las de
// antes del 10-dic). Sin él no salen en el listado general de Buscar.
//   node scripts/backfill-unclaimed-flag.mjs           → solo cuenta, no toca nada
//   node scripts/backfill-unclaimed-flag.mjs --aplicar → lo guarda
import { readFileSync } from 'node:fs'
import { cert, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'

const apply = process.argv.includes('--aplicar')
const key = JSON.parse(readFileSync(new URL('../serviceAccountKey.json', import.meta.url), 'utf8'))
const db = getFirestore(initializeApp({ credential: cert(key) }), 'adelia')

const snap = await db.collection('restaurantIndex').select('unclaimed', 'name').get()
const missing = snap.docs.filter((doc) => typeof doc.get('unclaimed') !== 'boolean')
console.log(`${snap.size} fichas, ${missing.length} sin el campo:`)
for (const doc of missing) console.log(' ·', doc.get('name') ?? doc.id)
if (apply && missing.length > 0) {
  const batch = db.batch()
  for (const doc of missing) batch.update(doc.ref, { unclaimed: false })
  await batch.commit()
  console.log('Guardado.')
} else if (missing.length > 0) {
  console.log('Solo lectura. Para guardarlo: --aplicar')
}
process.exit(0)
