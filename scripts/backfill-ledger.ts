/**
 * Puesta al día del libro de cuentas de los locales (server/stats/companyLedger.ts)
 * con su historial: reservas, reseñas y premios canjeados que ya existían. Desde
 * que estén publicados los triggers (functions/src/ledgerTriggers.ts) se mantiene solo.
 *
 *   npx tsx scripts/backfill-ledger.ts --company <id>          (simulación de un local)
 *   npx tsx scripts/backfill-ledger.ts --company <id> --apply  (escribe ese local)
 *   npx tsx scripts/backfill-ledger.ts --all --apply           (todos los locales)
 *   npx tsx scripts/backfill-ledger.ts --mark-ready            (activa el libro para todos)
 *
 * Se puede repetir sin miedo: deja cada entrada igual que su documento original.
 */
import { Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '../server/firebase-admin.ts'
import {
  claimEntry,
  computeMonthSummary,
  LEDGER_MONTHS,
  LEDGER_PARTS,
  ledgerHalf,
  markLedgerReady,
  reservationEntry,
  reviewEntry,
  type LedgerPart,
} from '../server/stats/companyLedger.ts'

const args = process.argv.slice(2)
const apply = args.includes('--apply')
const companyArg = args.includes('--company') ? args[args.indexOf('--company') + 1] : ''

async function readAll(query: FirebaseFirestore.Query): Promise<FirebaseFirestore.QueryDocumentSnapshot[]> {
  const docs: FirebaseFirestore.QueryDocumentSnapshot[] = []
  let cursor: FirebaseFirestore.QueryDocumentSnapshot | null = null
  for (;;) {
    let page = query.orderBy('__name__').limit(1000)
    if (cursor) page = page.startAfter(cursor)
    const snap = await page.get()
    docs.push(...snap.docs)
    if (snap.size < 1000) break
    cursor = snap.docs[snap.docs.length - 1]
  }
  return docs
}

async function backfillCompany(companyId: string): Promise<string> {
  const [reservations, reviews, claims] = await Promise.all([
    readAll(adminDb.collection('reservations').where('companyId', '==', companyId)),
    readAll(adminDb.collection('companies').doc(companyId).collection('reviews')),
    readAll(adminDb.collection('promotionClaims').where('companyId', '==', companyId)),
  ])
  const parts = new Map<string, LedgerPart>()
  const part = (ms: number) => {
    const half = ledgerHalf(ms)
    let item = parts.get(half)
    if (!item) {
      item = { half, res: {}, rev: {}, clm: {} }
      parts.set(half, item)
    }
    return item
  }
  for (const doc of reservations) {
    const entry = reservationEntry(doc.data())
    if (entry) part(entry.t).res[doc.id] = entry
  }
  for (const doc of reviews) {
    const entry = reviewEntry(doc.id, doc.data())
    if (entry) part(entry.t).rev[doc.id] = entry
  }
  for (const doc of claims) {
    const entry = claimEntry(doc.data())
    if (entry) part(entry.t).clm[doc.id] = entry
  }

  const months = [...new Set([...parts.keys()].map((half) => half.slice(0, 7)))].sort()
  let visits = 0
  for (const month of months) {
    const monthParts = [...parts.values()].filter((item) => item.half.startsWith(month))
    const summary = await computeMonthSummary(companyId, month, monthParts)
    visits += summary.visits
    if (apply) {
      await adminDb.collection(LEDGER_MONTHS).doc(`${companyId}_${month}`).set({ ...summary, updatedAt: Timestamp.now() })
    }
  }
  if (apply) {
    for (const item of parts.values()) {
      // merge: si un trigger escribió algo mientras tanto, no se pisa.
      await adminDb.collection(LEDGER_PARTS).doc(`${companyId}_${item.half}`).set({
        companyId,
        half: item.half,
        month: item.half.slice(0, 7),
        res: item.res,
        rev: item.rev,
        clm: item.clm,
      }, { merge: true })
    }
  }
  return `${reservations.length} reservas, ${reviews.length} reseñas, ${claims.length} premios → ${parts.size} quincenas, ${months.length} meses, ${visits} asistencias que cuentan`
}

if (args.includes('--mark-ready')) {
  await markLedgerReady()
  console.log('Libro de cuentas activado para todos los locales.')
  process.exit(0)
}

const ids = companyArg
  ? [companyArg]
  : args.includes('--all')
    ? (await readAll(adminDb.collection('companies').select())).map((doc) => doc.id)
    : []
if (ids.length === 0) {
  console.log('Indica --company <id> o --all (y --apply para escribir).')
  process.exit(1)
}

for (const id of ids) {
  try {
    console.log(`${id}: ${await backfillCompany(id)}`)
  } catch (error) {
    console.error(`${id}: error`, error)
  }
}
console.log(apply ? `\nListo: ${ids.length} locales.` : `\nSimulación de ${ids.length} locales. Nada escrito (usa --apply).`)
process.exit(0)
