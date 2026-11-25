/**
 * Marca un local como «de ejemplo» (lo tiene todo desbloqueado en Compite:
 * insignias en oro y todos los marcos). Por defecto, Carolina (slug carol).
 *   npx tsx scripts/set-example-account.ts [slug]           (simulación)
 *   npx tsx scripts/set-example-account.ts [slug] --apply   (escribe)
 *   npx tsx scripts/set-example-account.ts [slug] --off --apply  (lo quita)
 */
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cert, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const serviceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH ?? path.join(root, 'serviceAccountKey.json')
const args = process.argv.slice(2)
const apply = args.includes('--apply')
const off = args.includes('--off')
const slug = args.find((arg) => !arg.startsWith('--')) ?? 'carol'

if (!existsSync(serviceAccountPath)) {
  console.error('Falta serviceAccountKey.json')
  process.exit(1)
}
initializeApp({ credential: cert(JSON.parse(readFileSync(serviceAccountPath, 'utf8'))) })
const db = getFirestore(process.env.VITE_FIREBASE_DATABASE_ID || 'adelia')

const index = await db.collection('restaurantIndex').where('slug', '==', slug).limit(1).get()
const companyId = String(index.docs[0]?.data().companyId ?? index.docs[0]?.id ?? '')
if (!companyId) {
  console.error(`No encuentro el local «${slug}».`)
  process.exit(1)
}
const ref = db.collection('companyGamification').doc(companyId)
const before = (await ref.get()).data()?.exampleAccount === true
console.log(`${slug} (${companyId}): ahora ${before ? 'es' : 'no es'} de ejemplo → ${off ? 'no será' : 'será'} de ejemplo`)
if (!apply) {
  console.log('Simulación: añade --apply para guardarlo.')
  process.exit(0)
}
await ref.set({ exampleAccount: !off }, { merge: true })
console.log('Guardado.')
