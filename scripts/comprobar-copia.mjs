/** Comprueba una copia de scripts/copia-seguridad.mjs: cuentas, rutas y que cada documento se recupera idéntico.
 *   node scripts/comprobar-copia.mjs <carpeta-de-la-copia>
 */
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { Timestamp, GeoPoint } = require('firebase-admin/firestore')
const dir = process.argv[2]
const fakeRef = (p) => ({ __ref: p })
function decode(v){ if(v===null||typeof v!=='object')return v; if(Array.isArray(v))return v.map(decode)
  switch(v.__t){case 'ts':return new Timestamp(v.s,v.n);case 'geo':return new GeoPoint(v.lat,v.lng);case 'ref':return fakeRef(v.path);case 'bytes':return Buffer.from(v.b64,'base64');case 'vector':return v.v;case 'unknown':return JSON.parse(v.json)
  default:return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,decode(x)]))}}
function encode(v){ if(v===null||v===undefined)return v??null; if(v instanceof Timestamp)return{__t:'ts',s:v.seconds,n:v.nanoseconds}; if(v instanceof GeoPoint)return{__t:'geo',lat:v.latitude,lng:v.longitude}
  if(v&&v.__ref)return{__t:'ref',path:v.__ref}; if(Buffer.isBuffer(v))return{__t:'bytes',b64:v.toString('base64')}; if(Array.isArray(v))return v.map(encode)
  if(typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)])); return v}
const resumen = JSON.parse(readFileSync(path.join(dir,'resumen.json'),'utf8'))
let total=0, bad=0, ts=0, geo=0, refs=0, raros=0; const paths=new Set(); const dup=[]
for (const f of readdirSync(dir).filter(n=>n.endsWith('.jsonl'))) {
  const lines = readFileSync(path.join(dir,f),'utf8').split('\n').filter(Boolean)
  if (lines.length !== resumen.porColeccion[f.replace('.jsonl','')]) { console.log('CUENTA DISTINTA', f); bad++ }
  for (const line of lines) {
    const { path: p, data } = JSON.parse(line); total++
    if (paths.has(p)) dup.push(p); paths.add(p)
    if (p.split('/').length % 2) { console.log('RUTA RARA', p); bad++ }
    const s = JSON.stringify(data)
    ts += (s.match(/"__t":"ts"/g)||[]).length; geo += (s.match(/"__t":"geo"/g)||[]).length; refs += (s.match(/"__t":"ref"/g)||[]).length; raros += (s.match(/"__t":"(unknown|vector|bytes)"/g)||[]).length
    if (JSON.stringify(encode(decode(data))) !== s) { bad++; if (bad < 5) console.log('NO CUADRA', p) }
  }
}
const cuentas = JSON.parse(readFileSync(path.join(dir,'cuentas-usuarios.json'),'utf8')).users
console.log({ documentos: total, enResumen: resumen.documentos, repetidos: dup.length, fallos: bad, fechas: ts, posiciones: geo, referencias: refs, tiposRaros: raros, cuentas: cuentas.length, cuentasConCorreo: cuentas.filter(u=>u.email).length })
