import type { Plugin } from 'vite'

/**
 * Página /ensayo: entrar como cualquier cuenta de prueba sin contraseña y ver los correos.
 * Es una pieza del servidor de desarrollo: no entra en la web ni en el servidor publicados.
 * Además solo responde con el simulador local de Firebase (`npm run ensayo`).
 */
const PAGE = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ensayo · Lunelia</title><style>
body{font-family:Inter,system-ui,sans-serif;background:#faf7f2;color:#2d2520;margin:0;padding:32px 20px}
main{max-width:760px;margin:auto}h1{font-size:26px;margin:0 0 4px}h2{font-size:16px;margin:28px 0 10px}p{color:#6b5d52;margin:0}
.list{display:grid;gap:8px;grid-template-columns:repeat(auto-fill,minmax(220px,1fr))}
button{font:inherit;text-align:left;background:#fff;border:1px solid #e4d9cb;border-radius:12px;padding:12px 14px;cursor:pointer;min-height:44px}
button:hover{border-color:#b5533a}button:focus-visible{outline:2px solid #b5533a;outline-offset:2px}small{display:block;color:#6b5d52}
details{background:#fff;border:1px solid #e4d9cb;border-radius:12px;padding:10px 14px;margin-bottom:8px}iframe{width:100%;height:520px;border:0;margin-top:8px}
</style></head><body><main><h1>Ensayo</h1><p>Todo es inventado y vive en este ordenador. Toca una cuenta para entrar.</p>
<div id="accounts">Cargando…</div><h2>Correos que se habrían enviado</h2><div id="mails"></div></main>
<script type="module">
import { auth } from '/src/config/firebase.ts'
import { signInWithCustomToken, signOut } from 'firebase/auth'
const api = (path, body) => fetch('/__ensayo/' + path, body ? { method: 'POST', body: JSON.stringify(body) } : undefined).then((r) => r.json())
const GROUPS = { customer: ['Clientes', '/app/explorar'], company: ['Restaurantes', '/panel'], admin: ['Administración', '/admin'] }
window.entrar = async (uid, role) => {
  await signOut(auth)
  const { token } = await api('token', { uid })
  const { user } = await signInWithCustomToken(auth, token)
  if (role === 'admin') {
    const result = await user.getIdTokenResult()
    await api('admin', { uid, authTime: Math.floor(Date.parse(result.authTime) / 1000) })
    await user.getIdToken(true)
  }
  location.href = GROUPS[role][1]
}
const box = document.getElementById('accounts'); box.textContent = ''
const accounts = await api('accounts')
for (const [role, [title]] of Object.entries(GROUPS)) {
  const h = document.createElement('h2'); h.textContent = title
  const list = document.createElement('div'); list.className = 'list'
  for (const item of accounts.filter((a) => a.role === role)) {
    const b = document.createElement('button'); b.textContent = item.name; b.dataset.uid = item.uid
    const s = document.createElement('small'); s.textContent = item.detail; b.append(s)
    b.onclick = () => window.entrar(item.uid, role); list.append(b)
  }
  box.append(h, list)
}
const mails = await api('mails'); const mailBox = document.getElementById('mails')
if (!mails.length) mailBox.textContent = 'Todavía ninguno.'
for (const mail of mails.reverse()) {
  const d = document.createElement('details'), s = document.createElement('summary'), f = document.createElement('iframe')
  s.textContent = [].concat(mail.to).join(', ') + ' · ' + mail.subject; f.setAttribute('sandbox', ''); f.srcdoc = mail.html || ''; d.append(s, f); mailBox.append(d)
}
</script></body></html>`

export function isRehearsal(): boolean {
  return process.env.ADELIA_ENTORNO === 'ensayo'
    && process.env.VITE_FIREBASE_PROJECT_ID === 'adeliadev'
    && Boolean(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST)
}

export function luneliaEnsayoPlugin(): Plugin {
  return {
    name: 'lunelia-ensayo',
    apply: 'serve',
    configureServer(server) {
      if (!isRehearsal()) return
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0]
        const json = (body: unknown) => {
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify(body))
        }
        const handle = async () => {
          if (url === '/ensayo') {
            res.setHeader('Content-Type', 'text/html; charset=utf-8')
            res.end(await server.transformIndexHtml('/ensayo', PAGE))
            return
          }
          const { adminAuth, adminDb } = await server.ssrLoadModule('/server/firebase-admin.ts') as typeof import('./firebase-admin.ts')
          let raw = ''
          for await (const chunk of req) raw += chunk
          const body = raw ? JSON.parse(raw) as { uid: string; authTime: number } : { uid: '', authTime: 0 }
          if (url === '/__ensayo/token') return json({ token: await adminAuth.createCustomToken(body.uid) })
          if (url === '/__ensayo/admin') {
            await adminAuth.setCustomUserClaims(body.uid, { admin2fa: body.authTime })
            return json({ ok: true })
          }
          if (url === '/__ensayo/mails') return json(await fetch(process.env.RESEND_BASE_URL!).then((r) => r.json()))
          const [users, companies] = await Promise.all([adminDb.collection('users').get(), adminDb.collection('companies').get()])
          const plans = new Map(companies.docs.map((doc) => [doc.id, String(doc.data().planId ?? 'free')]))
          const planNames: Record<string, string> = { free: 'Gratis', basic: 'Sala', premium: 'Local' }
          json(users.docs.map((doc) => {
            const data = doc.data()
            return {
              uid: doc.id,
              role: data.role,
              name: data.displayName || data.loginName || data.email,
              detail: data.role === 'company' ? `Plan ${planNames[plans.get(data.companyId) ?? 'free'] ?? ''}` : data.email,
            }
          }))
        }
        if (url === '/ensayo' || url?.startsWith('/__ensayo/')) {
          handle().catch((error: unknown) => {
            res.statusCode = 500
            json({ error: error instanceof Error ? error.message : 'Error' })
          })
          return
        }
        next()
      })
    },
  }
}
