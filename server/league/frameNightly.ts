/**
 * Repaso nocturno de los retos de marcos: así el aviso de «has ganado un marco»
 * llega aunque el local no abra Compite.
 */
import { adminDb } from '../firebase-admin.ts'
import { COLLECTIONS } from '../data/collections.ts'
import { getCompanyLevelForXp } from '../gamification/companyCatalog.ts'
import { loadCompanyHistory } from './companyBadges.ts'
import { computePrestigeSnapshot } from './prestigeSnapshot.ts'
import { trophiesForCompany } from './monthlyLeague.ts'
import { frameHistoryFrom } from './frameChallenges.ts'
import { evaluateCardFrames } from './frameCollection.ts'
import { activeFraudBan, computeFraudSignals, saveFraudSignals } from '../trust/fraudSignals.ts'

export async function evaluateAllCompanyFrames(maxCompanies = 400): Promise<number> {
  const snap = await adminDb.collection(COLLECTIONS.companyGamification).limit(maxCompanies).get()
  const now = new Date()
  let evaluated = 0
  // Uno detrás de otro: son pocas lecturas por local y no hay prisa.
  for (const doc of snap.docs) {
    try {
      const data = doc.data()
      // El local de ejemplo ya lo tiene todo: sin retos ni avisos.
      if (data.exampleAccount === true) continue
      const history = await loadCompanyHistory(doc.id, { fresh: true })
      // Juego limpio: señales para el admin (no castigan solas).
      await saveFraudSignals(doc.id, { name: String(data.name ?? ''), slug: String(data.slug ?? '') }, computeFraudSignals(history.trust, history.reservations))
        .catch((alertError) => console.error(`fraud signals failed for ${doc.id}:`, alertError))
      // Con Compite en pausa no gana marcos nuevos.
      if (activeFraudBan(data)) continue
      const trophies = await trophiesForCompany(doc.id).catch(() => [])
      // Insignias y logros del día, guardados para la ficha pública.
      const { badges } = await computePrestigeSnapshot(doc.id, trophies, { history })
      await evaluateCardFrames(doc.id, frameHistoryFrom(history, now), {
        now,
        level: getCompanyLevelForXp(Number(data.xp) || 0).level,
        badgeIds: new Set(badges.filter((badge) => badge.tier).map((badge) => badge.id)),
        podiumRanks: new Set(trophies.filter((trophy) => trophy.scope === 'city' && trophy.rank <= 3).map((trophy) => trophy.rank)),
      }, data.frameCollection ?? null)
      evaluated += 1
    } catch (error) {
      console.error(`card frames nightly failed for ${doc.id}:`, error)
    }
  }
  return evaluated
}
