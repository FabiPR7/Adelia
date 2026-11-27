/**
 * Comprueba que el libro de cuentas da lo mismo que el historial completo:
 * insignias, logros, retos de marcos y las cifras de la liga de cada mes.
 * Solo lee (no escribe nada).
 *   npx tsx scripts/compare-ledger.ts <companyId>
 */
import { adminDb } from '../server/firebase-admin.ts'
import { trustedReservations, filterTrustedReviews, loadOwners, loadCustomerTrust } from '../server/trust/visitTrust.ts'
import { computeCompanyBadges, type CompanyHistoryDocs } from '../server/league/companyBadges.ts'
import { computeAchievements, loadAchievementInputs } from '../server/league/achievements.ts'
import { frameChallengeProgress, frameHistoryFrom } from '../server/league/frameChallenges.ts'
import {
  claimEntry, computeMonthSummary, expandReservations, expandReviews, ledgerHalf, reservationEntry, reviewEntry, toMillis,
  type LedgerPart,
} from '../server/stats/companyLedger.ts'

const companyId = process.argv[2]
if (!companyId) {
  console.log('Uso: npx tsx scripts/compare-ledger.ts <companyId>')
  process.exit(1)
}

const companyRef = adminDb.collection('companies').doc(companyId)
const [resSnap, revSnap, clmSnap, companySnap, reviewIndexSnap] = await Promise.all([
  adminDb.collection('reservations').where('companyId', '==', companyId).get(),
  companyRef.collection('reviews').get(),
  adminDb.collection('promotionClaims').where('companyId', '==', companyId).get(),
  companyRef.get(),
  adminDb.collection('reviewIndex').where('companyId', '==', companyId).get(),
])
const slug = String(companySnap.data()?.slug ?? '')

async function historyFrom(raw: Array<FirebaseFirestore.DocumentData & { __id: string }>, reviews: Array<FirebaseFirestore.DocumentData & { __id: string }>): Promise<CompanyHistoryDocs> {
  const { kept, reports, owners } = await trustedReservations(raw)
  return {
    reservations: kept,
    reviews: filterTrustedReviews(reviews, kept, owners.get(companyId)),
    slug,
    trust: reports.get(companyId),
    allReviews: reviews.length,
  }
}

// Forma antigua: los documentos tal cual.
const oldHistory = await historyFrom(
  resSnap.docs.map((doc) => ({ ...doc.data(), __id: doc.id })),
  revSnap.docs.map((doc) => ({ ...doc.data(), __id: doc.id })),
)

// Forma nueva: el libro de cuentas (construido en memoria, sin escribir).
const parts = new Map<string, LedgerPart>()
const part = (ms: number) => {
  const half = ledgerHalf(ms)
  if (!parts.has(half)) parts.set(half, { half, res: {}, rev: {}, clm: {} })
  return parts.get(half)!
}
for (const doc of resSnap.docs) { const e = reservationEntry(doc.data()); if (e) part(e.t).res[doc.id] = e }
for (const doc of revSnap.docs) { const e = reviewEntry(doc.id, doc.data()); if (e) part(e.t).rev[doc.id] = e }
for (const doc of clmSnap.docs) { const e = claimEntry(doc.data()); if (e) part(e.t).clm[doc.id] = e }
const ledgerParts = [...parts.values()]
const newHistory = await historyFrom(expandReservations(companyId, ledgerParts), expandReviews(ledgerParts))

let differences = 0
function compare(label: string, a: unknown, b: unknown) {
  const same = JSON.stringify(a) === JSON.stringify(b)
  if (!same) differences += 1
  console.log(`${same ? 'IGUAL   ' : 'DISTINTO'} ${label}${same ? '' : `\n  antes: ${JSON.stringify(a).slice(0, 400)}\n  ahora: ${JSON.stringify(b).slice(0, 400)}`}`)
}

compare('asistencias que cuentan', oldHistory.reservations.length, newHistory.reservations.length)
compare('reseñas que cuentan', oldHistory.reviews.length, newHistory.reviews.length)
compare('informe de juego limpio', oldHistory.trust, newHistory.trust)

const strip = (badges: Awaited<ReturnType<typeof computeCompanyBadges>>) => badges.map((b) => ({ id: b.id, value: b.value, tier: b.tier }))
compare('insignias', strip(await computeCompanyBadges(companyId, oldHistory)), strip(await computeCompanyBadges(companyId, newHistory)))

const podium = [1]
const [oldInputs, newInputs] = await Promise.all([
  loadAchievementInputs(companyId, oldHistory, podium),
  loadAchievementInputs(companyId, newHistory, podium),
])
compare('logros (datos)', oldInputs.metrics, newInputs.metrics)
compare('logros', computeAchievements(oldInputs), computeAchievements(newInputs))

const now = new Date()
const ctx = { now, level: 6, badgeIds: new Set<string>(), podiumRanks: new Set([1]) }
const goals = (h: CompanyHistoryDocs) => frameChallengeProgress(frameHistoryFrom(h, now), ctx).map((f) => ({ id: f.id, goals: f.goals.map((g) => g.value) }))
compare('retos de marcos', goals(oldHistory), goals(newHistory))

// Liga: cifras de cada mes con la forma antigua (como monthlyLeague) y con el resumen.
const months = [...new Set(ledgerParts.map((p) => p.half.slice(0, 7)))].sort()
const owners = await loadOwners([companyId])
const ownerUid = owners.get(companyId)?.ownerUid ?? ''
const reviewAuthor = (doc: FirebaseFirestore.QueryDocumentSnapshot) => String(doc.data().customerUid || doc.id.split('_').slice(1).join('_') || '')
const trust = await loadCustomerTrust([...clmSnap.docs.map((d) => String(d.data().customerUid ?? '')), ...reviewIndexSnap.docs.map(reviewAuthor)])
const counts = (uid: string) => Boolean(uid) && uid !== ownerUid && trust.get(uid)?.trusted === true
const monthOf = (ms: number) => ledgerHalf(ms).slice(0, 7)
for (const month of months) {
  const visits = oldHistory.reservations.filter((d) => monthOf(toMillis(d.startTime)) === month && d.noShow !== true).length
  const noShows = oldHistory.reservations.filter((d) => monthOf(toMillis(d.startTime)) === month && d.noShow === true).length
  const perCustomer = new Map<string, number>()
  let claims = 0
  for (const doc of [...clmSnap.docs].sort((a, b) => toMillis(a.data().claimedAt) - toMillis(b.data().claimedAt))) {
    const uid = String(doc.data().customerUid ?? '')
    if (monthOf(toMillis(doc.data().claimedAt)) !== month || !counts(uid)) continue
    if ((perCustomer.get(uid) ?? 0) >= 4) continue
    perCustomer.set(uid, (perCustomer.get(uid) ?? 0) + 1)
    claims += 1
  }
  let ratingSum = 0
  let ratingCount = 0
  for (const doc of reviewIndexSnap.docs) {
    if (monthOf(toMillis(doc.data().createdAt)) !== month || !counts(reviewAuthor(doc))) continue
    ratingSum += Number(doc.data().rating) || 0
    ratingCount += 1
  }
  const summary = await computeMonthSummary(companyId, month, ledgerParts.filter((p) => p.half.startsWith(month)))
  compare(`liga ${month}`, { visits, noShows, claims, ratingSum, ratingCount },
    { visits: summary.visits, noShows: summary.noShows, claims: summary.claims, ratingSum: summary.ratingSum, ratingCount: summary.ratingCount })
}

console.log(differences === 0 ? '\nTODO IGUAL' : `\n${differences} diferencias`)
process.exit(0)
