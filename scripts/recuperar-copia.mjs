/**
 * Recupera una copia hecha con scripts/copia-seguridad.mjs.
 *
 *   node scripts/recuperar-copia.mjs <carpeta-de-la-copia> --clave <clave.json> --proyecto <id> [--base adelia]
 *
 * Por seguridad NO escribe en producción (adelia-ccdaf) salvo que se añada
 * --si-produccion. Escribe documento a documento (los que ya existan se pisan).
 */
import { createReadStream, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { cert, initializeApp } from 'firebase-admin/app'
import { GeoPoint, Timestamp, getFirestore } from 'firebase-admin/firestore'

const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const dir = args[0]
const keyFile = flag('--clave')
const projectId = flag('--proyecto')
const databaseId = flag('--base') ?? 'adelia'

if (!dir || !keyFile || !projectId) {
  console.error('Uso: node scripts/recuperar-copia.mjs <carpeta> --clave <clave.json> --proyecto <id> [--base adelia]')
  process.exit(1)
}
const key = JSON.parse(readFileSync(keyFile, 'utf8'))
if (projectId === 'adelia-ccdaf' && !args.includes('--si-produccion')) {
  console.error('Esto escribiría en PRODUCCIÓN. Si de verdad es lo que quieres, añade --si-produccion.')
  process.exit(1)
}

const app = initializeApp({ credential: cert(key), projectId })
const db = getFirestore(app, databaseId)

function decode(value) {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(decode)
  switch (value.__t) {
    case 'ts':
      return new Timestamp(value.s, value.n)
    case 'geo':
      return new GeoPoint(value.lat, value.lng)
    case 'ref':
      return db.doc(value.path)
    case 'bytes':
      return Buffer.from(value.b64, 'base64')
    case 'vector':
      return value.v
    case 'unknown':
      return JSON.parse(value.json)
    default:
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, decode(v)]))
  }
}

const files = readdirSync(dir).filter((name) => name.endsWith('.jsonl'))
let total = 0
const started = Date.now()
for (const name of files) {
  let writer = db.bulkWriter()
  writer.onWriteError((error) => error.failedAttempts < 5)
  let count = 0
  const lines = readline.createInterface({ input: createReadStream(path.join(dir, name), { encoding: 'utf8' }) })
  for await (const line of lines) {
    if (!line.trim()) continue
    const { path: docPath, data } = JSON.parse(line)
    void writer.set(db.doc(docPath), decode(data))
    count += 1
  }
  await writer.close()
  total += count
  console.log(`${name.replace('.jsonl', '')}: ${count}`)
}
console.log(`\nRecuperados ${total} documentos en ${projectId}/${databaseId} en ${((Date.now() - started) / 1000).toFixed(0)} s`)
