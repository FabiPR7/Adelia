/**
 * Modo ensayo: Lunelia entera dentro de este ordenador, con datos inventados.
 *
 *   npm run ensayo      → http://localhost:5199/ensayo  (entrar como cualquiera, sin contraseñas)
 *
 * Arranca el simulador de Firebase (base de datos, cuentas y avisos automáticos), un
 * buzón que guarda los correos en vez de enviarlos y la web. No toca internet ni
 * producción: el proyecto es siempre adeliadev y no se usa ninguna clave.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { parse } from 'dotenv'

const PROJECT = 'adeliadev'
const PORT = process.env.PORT || '5199'
const pruebas = parse(readFileSync('.env.pruebas'))
if (pruebas.VITE_FIREBASE_PROJECT_ID !== PROJECT) throw new Error('.env.pruebas no es de adeliadev. No arranco.')

const studioJava = 'C:/Program Files/Android/Android Studio/jbr'
const javaHome = process.env.JAVA_HOME || (existsSync(studioJava) ? studioJava : '')
const separator = process.platform === 'win32' ? ';' : ':'
const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === 'path') ?? 'PATH'

// Las herramientas de Firebase pueden estar en el proyecto o instaladas para todo el ordenador.
const firebaseCli = ['node_modules', `${process.env.APPDATA ?? ''}/npm/node_modules`]
  .map((folder) => `${folder}/firebase-tools/lib/bin/firebase.js`).find((file) => existsSync(file))
if (!firebaseCli) throw new Error('Faltan las herramientas de Firebase: npm install -g firebase-tools')

const env = {
  ...process.env,
  ...pruebas,
  [pathKey]: `${javaHome}/bin${separator}${process.env[pathKey]}`,
  JAVA_HOME: javaHome,
  GCLOUD_PROJECT: PROJECT,
  ADELIA_ENTORNO: 'ensayo',
  FIREBASE_SERVICE_ACCOUNT_PATH: 'no-hay-clave-en-ensayo.json',
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:8085',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
  VITE_USE_EMULATORS: 'true',
  VITE_FIREBASE_MEASUREMENT_ID: '',
  APP_URL: `http://localhost:${PORT}`,
  RESEND_API_KEY: 're_ensayo',
  RESEND_BASE_URL: 'http://127.0.0.1:4025',
  // Sin claves reales de imágenes: en ensayo no se sube nada a ningún sitio.
  CLOUDINARY_API_KEY: '',
  CLOUDINARY_API_SECRET: '',
}

// Buzón: se comporta como el servicio de correo y guarda lo que le llega.
const mails = []
createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json')
  if (req.method === 'GET') { res.end(JSON.stringify(mails)); return }
  let raw = ''
  req.on('data', (chunk) => { raw += chunk })
  req.on('end', () => {
    const { attachments, ...mail } = JSON.parse(raw || '{}')
    mails.push({ ...mail, at: new Date().toISOString(), attachments: attachments?.length ?? 0 })
    res.end(JSON.stringify({ id: `ensayo-${mails.length}` }))
  })
}).listen(4025, '127.0.0.1')

const children = []
const run = (name, args) => {
  const child = spawn(process.execPath, args, { env, stdio: ['ignore', 'inherit', 'inherit'] })
  children.push(child)
  child.on('exit', (code) => { console.log(`${name} se ha cerrado (${code})`); stop() })
  return child
}
let stopping = false
function stop() {
  if (stopping) return
  stopping = true
  children.forEach((child) => child.kill('SIGINT'))
  setTimeout(() => process.exit(0), 4000)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)

const built = spawnSync(process.execPath, ['functions/scripts/build.mjs'], { env, stdio: 'inherit' })
if (built.status !== 0) throw new Error('No se pudieron preparar los avisos automáticos.')
writeFileSync('functions/.env.local', 'RESEND_API_KEY=re_ensayo\nRESEND_BASE_URL=http://127.0.0.1:4025\n')
writeFileSync('functions/.secret.local', 'RESEND_API_KEY=re_ensayo\n')

run('Simulador', [firebaseCli, 'emulators:start', '--config', 'firebase.ensayo.json', '--project', PROJECT])

const ready = async (url) => fetch(url).then(() => true, () => false)
for (let i = 0; i < 90 && !(await ready('http://127.0.0.1:8085/') && await ready('http://127.0.0.1:9099/')); i += 1) {
  await new Promise((done) => setTimeout(done, 1000))
}
// Los mismos planes, misiones, niveles y reglas que en producción.
const tsx = 'node_modules/tsx/dist/cli.mjs'
for (const args of [['scripts/seed-remote-catalog.ts', '--write'], ['scripts/seed-game-catalog.ts'], ['scripts/seed-business-rules.ts', '--apply']]) {
  if (spawnSync(process.execPath, [tsx, ...args], { env, stdio: 'inherit' }).status !== 0) console.error(`No se pudo cargar ${args[0]}`)
}
const seeded = spawnSync(process.execPath, ['scripts/datos-pruebas.mjs'], { env, stdio: 'inherit' })
if (seeded.status !== 0) console.error('No se pudieron crear los datos de prueba.')
run('Web', ['node_modules/vite/bin/vite.js', '--port', PORT, '--strictPort'])
console.log(`\nEnsayo listo: http://localhost:${PORT}/ensayo\n`)
