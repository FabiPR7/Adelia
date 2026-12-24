/**
 * Prueba de carga con k6, solo contra `npm run ensayo`:  k6 run -e DIA=2027-01-21 scripts/ensayo-carga.js (un día distinto cada vez)
 * Mide si algo se rompe con mucha gente; los tiempos son de este ordenador, no de producción.
 */
import http from 'k6/http'
import { check, sleep } from 'k6'
import exec from 'k6/execution'
import { Counter } from 'k6/metrics'

const BASE = 'http://[::1]:5199/api/public'
const booked = new Counter('reservas_hechas')
const rejected = new Counter('reservas_rechazadas_bien')
const broken = new Counter('errores_del_servidor')
http.setResponseCallback(http.expectedStatuses(200, 201, 409))

export const options = {
  scenarios: {
    mirar: {
      executor: 'ramping-vus', exec: 'mirar', startVUs: 0, gracefulRampDown: '3s',
      stages: [{ duration: '10s', target: 50 }, { duration: '15s', target: 200 }, { duration: '15s', target: 200 }, { duration: '3s', target: 0 }],
    },
    mismaMesa: { executor: 'per-vu-iterations', exec: 'mismaMesa', vus: 60, iterations: 2, startTime: '12s', maxDuration: '35s' },
  },
  thresholds: { errores_del_servidor: ['count==0'], http_req_failed: ['rate<0.01'], reservas_hechas: ['count<=6'] },
}

const ip = () => `10.${20 + (exec.vu.idInTest % 200)}.${exec.vu.iterationInScenario % 250}.${1 + (exec.vu.idInTest % 250)}`
const seen = (response) => { if (response.status >= 500 || response.status === 0) broken.add(1); return response }

export function mirar() {
  const params = (name) => ({ headers: { 'X-Forwarded-For': ip() }, tags: { name } })
  const slug = ['barra-uno', 'barra-dos', 'barra-tres', 'mesa-cuatro'][exec.vu.idInTest % 4]
  const date = `2027-01-${String(12 + (exec.vu.iterationInScenario % 6)).padStart(2, '0')}`
  check(seen(http.get(`${BASE}/discovery?city=Logro%C3%B1o`, params('buscar'))), { 'buscar responde': (r) => r.status === 200 })
  check(seen(http.get(`${BASE}/booking/${slug}`, params('ficha'))), { 'ficha responde': (r) => r.status === 200 })
  check(seen(http.get(`${BASE}/booking/${slug}/availability?date=${date}&pax=2`, params('horas'))), { 'horas libres responde': (r) => r.status === 200 })
  check(seen(http.get(`${BASE}/promotions`, params('promos'))), { 'promos responde': (r) => r.status === 200 })
  sleep(1 + Math.random())
}

// 120 intentos sobre 6 huecos: como mucho puede haber 6 reservas.
export function mismaMesa() {
  const attempt = exec.scenario.iterationInTest
  const body = JSON.stringify({
    date: __ENV.DIA || '2027-01-20', time: ['21:00', '22:00'][attempt % 2], tableId: `barra-tres-mesa-${1 + (attempt % 3)}`, pax: 2,
    clientName: 'Cliente Carga', clientEmail: `carga${attempt}@example.com`, clientPhone: '600000002', recaptchaToken: 'dev_mode_no_captcha',
  })
  const response = seen(http.post(`${BASE}/booking/barra-tres/reservations`, body, {
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.250.${attempt % 250}.7` }, tags: { name: 'reservar' },
  }))
  if (response.status === 201) booked.add(1)
  else if (response.status === 409) rejected.add(1)
  else console.log(`${response.status} ${String(response.body).slice(0, 200)}`)
}
