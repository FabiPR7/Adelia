/**
 * Cambio de nombre en la base de datos: «Adelia» → «Lunelia» y «Adelinas» → «Lunis»
 * en los textos que ve la gente (misiones, niveles, planes, objetos, regalos y avisos).
 * Solo cambia palabras sueltas en textos; nunca ids, claves ni campos como `adelinas`.
 *
 *   node scripts/renombrar-lunelia-bd.mjs             # simulación: solo enseña qué cambiaría
 *   node scripts/renombrar-lunelia-bd.mjs --aplicar   # escribe en la base
 *
 * Hacerlo el mismo día que se publique el cambio de nombre en web y app, no antes.
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cert, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const aplicar = process.argv.includes('--aplicar')
const keyFile = process.env.FIREBASE_SERVICE_ACCOUNT_PATH ?? path.join(root, 'serviceAccountKey.json')
const databaseId = process.env.VITE_FIREBASE_DATABASE_ID || 'adelia'

const COLECCIONES = [
  'missionCatalog',
  'companyMissionCatalog',
  'levelCatalog',
  'companyLevelCatalog',
  'planCatalog',
  'inventoryItems',
  'appConfig',
  'gameConfig',
  'companyGamification',
]
// Avisos de cada persona y local (subcolecciones «notifications»).
const GRUPOS = ['notifications']

const REGLAS = [
  [/(?<![\/\\\w])Adelia(?![\w@\-\/\\])/g, 'Lunelia'],
  [/(?<![\/\\\w])ADELIA(?![\w@])/g, 'LUNELIA'],
  [/(?<!\w)Adelinas(?!\w)/g, 'Lunis'],
  [/(?<!\w)Adelinás(?!\w)/g, 'Lunis'],
  [/(?<!\w)Adelina(?!\w)/g, 'Luni'],
]

export function renombrarTexto(texto) {
  let salida = texto
  for (const [re, nuevo] of REGLAS) salida = salida.replace(re, nuevo)
  return salida
}

/** Devuelve los campos cambiados como { 'a.b.c': nuevoValor } (solo textos). */
function cambios(valor, ruta, salida) {
  if (typeof valor === 'string') {
    const nuevo = renombrarTexto(valor)
    if (nuevo !== valor) salida[ruta] = { antes: valor, despues: nuevo }
  } else if (Array.isArray(valor)) {
    // Firestore no deja actualizar un elemento suelto de una lista: si cambia algo, se reescribe la lista.
    const nueva = JSON.parse(JSON.stringify(valor), (_k, v) => (typeof v === 'string' ? renombrarTexto(v) : v))
    if (JSON.stringify(nueva) !== JSON.stringify(valor)) salida[ruta] = { antes: '(lista)', despues: nueva }
  } else if (valor && typeof valor === 'object' && !(typeof valor.toDate === 'function')) {
    for (const [clave, hijo] of Object.entries(valor)) {
      if (/[.~*/\[\]`]/.test(clave)) continue
      cambios(hijo, ruta ? `${ruta}.${clave}` : clave, salida)
    }
  }
  return salida
}

if (!existsSync(keyFile)) {
  console.error('Falta serviceAccountKey.json')
  process.exit(1)
}
initializeApp({ credential: cert(JSON.parse(readFileSync(keyFile, 'utf8'))) })
const db = getFirestore(undefined, databaseId)

console.log(`${aplicar ? 'APLICANDO' : 'SIMULACIÓN'} en la base "${databaseId}"`)
let docsCambiados = 0
let camposCambiados = 0
for (const nombre of [...COLECCIONES, ...GRUPOS]) {
  const snap = GRUPOS.includes(nombre) ? await db.collectionGroup(nombre).get() : await db.collection(nombre).get()
  let enEsta = 0
  let lote = db.batch()
  let enLote = 0
  for (const doc of snap.docs) {
    const campos = cambios(doc.data(), '', {})
    const rutas = Object.keys(campos)
    if (!rutas.length) continue
    enEsta++
    docsCambiados++
    camposCambiados += rutas.length
    if (enEsta <= 3) {
      for (const ruta of rutas) {
        const { antes, despues } = campos[ruta]
        console.log(`  ${nombre}/${doc.id} · ${ruta}: «${antes}» → «${typeof despues === 'string' ? despues : '(lista)'}»`)
      }
    }
    if (aplicar) {
      lote.update(doc.ref, Object.fromEntries(rutas.map((r) => [r, campos[r].despues])))
      if (++enLote === 400) {
        await lote.commit()
        lote = db.batch()
        enLote = 0
      }
    }
  }
  if (aplicar && enLote) await lote.commit()
  console.log(`${nombre}: ${enEsta} de ${snap.size} documentos ${aplicar ? 'cambiados' : 'cambiarían'}`)
}
console.log(`Total: ${docsCambiados} documentos y ${camposCambiados} textos ${aplicar ? 'cambiados' : 'cambiarían'}.`)
