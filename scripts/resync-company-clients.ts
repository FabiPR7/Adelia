/**
 * Vuelve a calcular la lista de clientes de cada local (companies/{id}/clients)
 * con todas sus reservas: número de reservas, primera y última. Desde que existe
 * se mantiene sola reserva a reserva, pero las anteriores no se contaron.
 *   npx tsx scripts/resync-company-clients.ts          (simulación, no escribe)
 *   npx tsx scripts/resync-company-clients.ts --apply  (escribe)
 */
import { Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '../server/firebase-admin.ts'

const apply = process.argv.includes('--apply')
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

const ms = (value: unknown): number =>
  value && typeof value === 'object' && 'toMillis' in value ? (value as Timestamp).toMillis() : 0

const companies = await adminDb.collection('companies').select().get()
let changed = 0
for (const company of companies.docs) {
  const reservations = await adminDb.collection('reservations').where('companyId', '==', company.id).get()
  const byEmail = new Map<string, { name: string; phone: string; count: number; first: number; last: number }>()
  for (const doc of reservations.docs) {
    const data = doc.data()
    const email = typeof data.clientEmail === 'string' ? data.clientEmail.trim().toLowerCase() : ''
    if (!EMAIL.test(email)) continue
    // Igual que al guardarse reserva a reserva: la fecha en que se hizo (o la de la reserva).
    const when = ms(data.createdAt) || ms(data.startTime)
    const item = byEmail.get(email) ?? { name: '', phone: '', count: 0, first: Infinity, last: 0 }
    item.count += 1
    item.first = Math.min(item.first, when, ms(data.startTime) || Infinity)
    if (when >= item.last) {
      item.last = when
      item.name = String(data.clientName ?? '').trim() || item.name || 'Cliente'
      item.phone = String(data.clientPhone ?? '').trim() || item.phone
    }
    byEmail.set(email, item)
  }
  const existing = await adminDb.collection('companies').doc(company.id).collection('clients').get()
  const saved = new Map(existing.docs.map((doc) => [doc.id, doc.data()]))
  for (const [email, item] of byEmail) {
    const before = saved.get(email)
    const same = before
      && before.reservationCount === item.count
      && ms(before.firstReservationDate) === item.first
      && ms(before.lastReservationDate) === item.last
    if (same) continue
    changed += 1
    console.log(`${company.id} ${email}: ${before?.reservationCount ?? 0} → ${item.count} reservas, desde ${new Date(item.first).toISOString().slice(0, 10)}`)
    if (apply) {
      await adminDb.collection('companies').doc(company.id).collection('clients').doc(email).set({
        email,
        name: item.name,
        phone: item.phone,
        reservationCount: item.count,
        firstReservationDate: Timestamp.fromMillis(item.first),
        lastReservationDate: Timestamp.fromMillis(item.last),
        updatedAt: Timestamp.now(),
        ...(before ? {} : { createdAt: Timestamp.now() }),
      }, { merge: true })
    }
  }
}
console.log(apply ? `\nCorregidos ${changed} clientes.` : `\nSimulación: ${changed} clientes cambiarían. Nada escrito (usa --apply).`)
process.exit(0)
