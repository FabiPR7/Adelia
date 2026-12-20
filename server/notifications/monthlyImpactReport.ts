import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { COLLECTIONS } from '../data/collections.ts'
import { sendMonthlyImpactEmail } from '../email/monthlyImpactEmail.ts'
import { computeMonthlyImpact, hasAnyImpact, monthKey, previousMadridMonth } from '../stats/monthlyImpact.ts'
import { resolveAlertEmail } from './companyAlerts.ts'

/**
 * El día 1 de cada mes, a cada local con dueño le llega «Tu mes en Lunelia».
 * Se apunta el mes enviado en `companies/{id}/private/alerts` para no repetirlo
 * si la tarea se vuelve a lanzar; las fichas sin reclamar no reciben nada.
 */
const PAGE_SIZE = 300

export async function sendMonthlyImpactReports(now = new Date()): Promise<{ sent: number; skipped: number; failed: number }> {
  const { year, month } = previousMadridMonth(now)
  const key = monthKey(year, month)
  let sent = 0
  let skipped = 0
  let failed = 0
  let last: FirebaseFirestore.QueryDocumentSnapshot | null = null

  for (;;) {
    let query = adminDb.collection(COLLECTIONS.companies)
      .orderBy('__name__', 'asc')
      .select('name', 'unclaimed', 'ownerUid', 'contactEmail', 'priceRange')
      .limit(PAGE_SIZE)
    if (last) query = query.startAfter(last)
    const snap = await query.get()

    for (const companySnap of snap.docs) {
      const company = companySnap.data()
      if (company.unclaimed === true || typeof company.ownerUid !== 'string' || !company.ownerUid) {
        skipped += 1
        continue
      }
      const settingsRef = companySnap.ref.collection('private').doc('alerts')
      try {
        const settings = (await settingsRef.get()).data() ?? {}
        if (settings.monthlySummaryEnabled === false || settings.monthlySummarySentFor === key) {
          skipped += 1
          continue
        }
        const impact = await computeMonthlyImpact(companySnap.id, year, month, company)
        const to = await resolveAlertEmail(company)
        if (!to || !hasAnyImpact(impact)) {
          await settingsRef.set({ monthlySummarySentFor: key, monthlySummarySkipped: true }, { merge: true })
          skipped += 1
          continue
        }
        await sendMonthlyImpactEmail({ to, restaurantName: String(company.name || 'Tu local'), impact })
        await settingsRef.set({
          monthlySummarySentFor: key,
          monthlySummarySkipped: FieldValue.delete(),
          monthlySummarySentAt: FieldValue.serverTimestamp(),
        }, { merge: true })
        sent += 1
      } catch (error) {
        failed += 1
        console.error(`monthly impact ${companySnap.id} failed:`, error)
      }
    }

    if (snap.size < PAGE_SIZE) break
    last = snap.docs[snap.docs.length - 1]
  }
  return { sent, skipped, failed }
}
