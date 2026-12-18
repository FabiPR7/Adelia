/**
 * Copia completa de producción, pensada para hacerse sola cada noche:
 *   1. datos de la base `adelia`  (scripts/copia-seguridad.mjs)
 *   2. cuentas de usuario          (cuentas-usuarios.json)
 *   3. fotos subidas a Cloudinary  (carpeta compartida fotos/, solo baja las nuevas)
 *   4. comprueba la copia          (scripts/comprobar-copia.mjs)
 *   5. borra las copias de datos más antiguas y deja las 30 últimas
 *
 *   node scripts/copia-completa.mjs
 *
 * Solo LEE producción. Todo se guarda en ../Adelia-copias (fuera del repositorio:
 * lleva datos personales y nunca debe subirse a GitHub).
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cert, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'

const KEEP = 30
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')
const base = path.resolve(process.env.ADELIA_COPIAS ?? path.join(root, '..', 'Adelia-copias'))
const stamp = new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '-')
const outDir = path.join(base, stamp)
const photosDir = path.join(base, 'fotos')
mkdirSync(outDir, { recursive: true })
mkdirSync(photosDir, { recursive: true })

const log = (msg) => console.log(`[${new Date().toISOString()}] ${msg}`)
const node = process.execPath

// 1. Datos
log('Datos…')
execFileSync(node, [path.join(__dirname, 'copia-seguridad.mjs'), outDir], { cwd: root, stdio: 'inherit' })

// 2. Cuentas de usuario
log('Cuentas…')
const keyFile = process.env.FIREBASE_SERVICE_ACCOUNT_PATH ?? path.join(root, 'serviceAccountKey.json')
const auth = getAuth(initializeApp({ credential: cert(JSON.parse(readFileSync(keyFile, 'utf8'))) }, 'cuentas'))
const users = []
let pageToken
do {
  const page = await auth.listUsers(1000, pageToken)
  for (const user of page.users) users.push(user.toJSON())
  pageToken = page.pageToken
} while (pageToken)
writeFileSync(path.join(outDir, 'cuentas-usuarios.json'), JSON.stringify({ users }, null, 1))
log(`Cuentas: ${users.length}`)

// 3. Fotos (Cloudinary): se buscan en los datos y se bajan las que falten.
log('Fotos…')
const urls = new Set()
for (const name of readdirSync(outDir).filter((n) => n.endsWith('.jsonl'))) {
  const text = readFileSync(path.join(outDir, name), 'utf8')
  for (const match of text.matchAll(/https:\/\/res\.cloudinary\.com\/[^"\\\s]+/g)) urls.add(match[0])
}
const index = existsSync(path.join(photosDir, 'indice.json'))
  ? JSON.parse(readFileSync(path.join(photosDir, 'indice.json'), 'utf8'))
  : {}
let downloaded = 0
let failed = 0
for (const url of urls) {
  if (index[url] && existsSync(path.join(photosDir, index[url]))) continue
  try {
    const res = await fetch(url)
    if (!res.ok) throw new Error(String(res.status))
    const ext = path.extname(new URL(url).pathname).slice(0, 6) || '.bin'
    const file = createHash('sha1').update(url).digest('hex').slice(0, 16) + ext
    writeFileSync(path.join(photosDir, file), Buffer.from(await res.arrayBuffer()))
    index[url] = file
    downloaded += 1
  } catch (error) {
    failed += 1
    log(`Foto no disponible (${error.message}): ${url}`)
  }
}
writeFileSync(path.join(photosDir, 'indice.json'), JSON.stringify(index, null, 1))
writeFileSync(path.join(outDir, 'fotos-usadas.json'), JSON.stringify([...urls].map((url) => ({ url, archivo: index[url] ?? null })), null, 1))
log(`Fotos: ${urls.size} en uso, ${downloaded} nuevas bajadas, ${failed} sin poder bajar`)

// 4. Comprobar
log('Comprobando…')
const check = execFileSync(node, [path.join(__dirname, 'comprobar-copia.mjs'), outDir], { cwd: root, encoding: 'utf8' })
console.log(check.trim())
if (!/fallos: 0\b/.test(check) || !/repetidos: 0\b/.test(check)) {
  log('LA COPIA TIENE FALLOS: no se borra ninguna copia antigua.')
  process.exit(1)
}

// 5. Dejar solo las últimas copias de datos (las fotos se guardan siempre).
const dated = readdirSync(base, { withFileTypes: true })
  .filter((e) => e.isDirectory() && /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}$/.test(e.name))
  .map((e) => e.name)
  .sort()
for (const old of dated.slice(0, Math.max(0, dated.length - KEEP))) {
  rmSync(path.join(base, old), { recursive: true, force: true })
  log(`Borrada copia antigua ${old}`)
}
log(`Copia completa lista en ${outDir}`)
