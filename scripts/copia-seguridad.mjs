/**
 * Copia de seguridad de la base de datos `adelia` a archivos.
 *
 *   node scripts/copia-seguridad.mjs            → guarda en ../Adelia-copias/<fecha>/
 *   node scripts/copia-seguridad.mjs <carpeta>  → guarda en esa carpeta
 *
 * Solo LEE producción. Guarda cada tipo de colección (esté donde esté) en un
 * archivo .jsonl: una línea por documento, con su ruta completa y sus datos.
 * Las cuentas de usuario se sacan aparte: firebase auth:export.
 * Las fechas, posiciones y referencias se guardan marcadas para poder
 * devolverlas tal cual con scripts/recuperar-copia.mjs.
 */
import { createWriteStream, mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cert, initializeApp } from 'firebase-admin/app'
import { DocumentReference, GeoPoint, Timestamp, getFirestore } from 'firebase-admin/firestore'
import { readFileSync } from 'node:fs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')
const keyFile = process.env.FIREBASE_SERVICE_ACCOUNT_PATH ?? path.join(root, 'serviceAccountKey.json')
const databaseId = process.env.DATABASE_ID ?? 'adelia'

const stamp = new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '-')
const outDir = path.resolve(process.argv[2] ?? path.join(root, '..', 'Adelia-copias', stamp))
mkdirSync(outDir, { recursive: true })

const app = initializeApp({ credential: cert(JSON.parse(readFileSync(keyFile, 'utf8'))) })
const db = getFirestore(app, databaseId)

export function encode(value) {
  if (value === null || value === undefined) return value ?? null
  if (value instanceof Timestamp) return { __t: 'ts', s: value.seconds, n: value.nanoseconds }
  if (value instanceof GeoPoint) return { __t: 'geo', lat: value.latitude, lng: value.longitude }
  if (value instanceof DocumentReference) return { __t: 'ref', path: value.path }
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return { __t: 'bytes', b64: Buffer.from(value).toString('base64') }
  if (Array.isArray(value)) return value.map(encode)
  if (typeof value === 'object') {
    // Vectores u otros tipos raros: se guardan como texto para no perderlos.
    if (value.constructor && value.constructor.name !== 'Object') {
      if (typeof value.toArray === 'function') return { __t: 'vector', v: value.toArray() }
      return { __t: 'unknown', kind: value.constructor.name, json: JSON.stringify(value) }
    }
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)]))
  }
  return value
}

const PAGE = 1000

/**
 * Nombres de colección: los de primer nivel, los que usa el código y los que
 * aparezcan al mirar unos cuantos documentos de cada colección.
 * Luego se lee cada nombre de golpe en toda la base (collectionGroup), así no
 * hay que preguntar documento a documento qué tiene dentro.
 */
function namesFromCode() {
  const names = new Set()
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/\.(ts|tsx|mjs|js)$/.test(entry.name)) {
        const text = readFileSync(full, 'utf8')
        for (const m of text.matchAll(/collection(?:Group)?\([^)]*?'([A-Za-z_][\w-]*)'\s*\)/g)) names.add(m[1])
        if (full.endsWith(path.join('data', 'collections.ts'))) {
          for (const m of text.matchAll(/:\s*'([A-Za-z_][\w-]*)'/g)) names.add(m[1])
        }
      }
    }
  }
  for (const dir of ['server', 'src', path.join('functions', 'src')]) {
    try { walk(path.join(root, dir)) } catch { /* carpeta que no existe */ }
  }
  return names
}

async function discoverNames(topLevel) {
  const names = new Set([...topLevel.map((c) => c.id), ...namesFromCode()])
  const queue = topLevel.map((c) => c)
  const seenGroups = new Set()
  while (queue.length) {
    const col = queue.shift()
    const key = col.path.replace(/\/[^/]+\//g, '/*/')
    if (seenGroups.has(key)) continue
    seenGroups.add(key)
    const sample = await col.limit(25).get()
    const refs = sample.docs.map((d) => d.ref)
    const subs = (await Promise.all(refs.map((r) => r.listCollections()))).flat()
    for (const sub of subs) {
      names.add(sub.id)
      queue.push(sub)
    }
  }
  return [...names].sort()
}

const counts = {}
const seenPaths = new Set()
let total = 0

async function dumpGroup(name, file) {
  let last = null
  let n = 0
  for (;;) {
    let q = db.collectionGroup(name).orderBy('__name__').limit(PAGE)
    if (last) q = q.startAfter(last)
    const snap = await q.get()
    if (snap.empty) break
    for (const doc of snap.docs) {
      if (seenPaths.has(doc.ref.path)) continue
      seenPaths.add(doc.ref.path)
      file.write(JSON.stringify({ path: doc.ref.path, data: encode(doc.data()) }) + '\n')
      n += 1
    }
    last = snap.docs[snap.docs.length - 1]
    if (snap.size < PAGE) break
  }
  counts[name] = n
  total += n
  return n
}

const started = Date.now()
const names = await discoverNames(await db.listCollections())
for (const name of names) {
  const file = createWriteStream(path.join(outDir, `${name}.jsonl`), { encoding: 'utf8' })
  const n = await dumpGroup(name, file)
  await new Promise((resolve) => file.end(resolve))
  if (n === 0) unlinkSync(path.join(outDir, `${name}.jsonl`))
  else console.log(`${name}: ${n}`)
}

writeFileSync(
  path.join(outDir, 'resumen.json'),
  JSON.stringify({ proyecto: 'adelia-ccdaf', baseDeDatos: databaseId, fecha: new Date().toISOString(), documentos: total, porColeccion: counts }, null, 2),
)
console.log(`\nTotal: ${total} documentos en ${((Date.now() - started) / 1000).toFixed(0)} s`)
console.log(`Guardado en: ${outDir}`)
