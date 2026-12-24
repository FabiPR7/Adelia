/**
 * Repaso nocturno de los retos de marcos: así el aviso de «has ganado un marco»
 * llega aunque el local no abra Compite.
 */
import { Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { LEDGER_MONTHS, ledgerReady, refreshMonthSummary } from '../stats/companyLedger.ts'
import { dateInSeason, SEASON_FRAME_IDS } from './cardFrames.ts'
import { COLLECTIONS } from '../data/collections.ts'
import { getCompanyLevelForXp } from '../gamification/companyCatalog.ts'
import { loadCompanyHistory } from './companyBadges.ts'
import { computePrestigeSnapshot } from './prestigeSnapshot.ts'
import { closedMonthResults, currentMonthKey, previousMonthKey, trophiesForCompany } from './monthlyLeague.ts'
import { frameHistoryFrom } from './frameChallenges.ts'
import { evaluateCardFrames } from './frameCollection.ts'
import { activeFraudBan, computeFraudSignals, saveFraudSignals } from '../trust/fraudSignals.ts'

/**
 * Qué locales repasar esta noche. Con el libro de cuentas listo, solo los que
 * han tenido movimiento (reservas, reseñas o premios en las últimas ~26 h); y
 * todos los lunes, el día 1 (podios del mes) y el primer día de cada temporada
 * (regalos de temporada). Sin el libro, todos (como antes).
 */
async function companiesToEvaluate(now: Date): Promise<FirebaseFirestore.QueryDocumentSnapshot[]> {
  const madrid = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', weekday: 'short', day: '2-digit' }).formatToParts(now)
  const weekday = madrid.find((part) => part.type === 'weekday')?.value ?? ''
  const day = madrid.find((part) => part.type === 'day')?.value ?? ''
  const yesterday = new Date(now.getTime() - 86_400_000)
  const seasonStarts = SEASON_FRAME_IDS.some((id) => dateInSeason(id, now) && !dateInSeason(id, yesterday))
  const everyone = !(await ledgerReady()) || weekday === 'Mon' || day === '01' || seasonStarts
  if (everyone) return readAllDocs(adminDb.collection(COLLECTIONS.companyGamification))
  // Solo los que han tenido movimiento: se leen por id (antes se leían todos los
  // locales para quedarse con unos pocos).
  const since = Timestamp.fromMillis(now.getTime() - 26 * 60 * 60_000)
  const active = await adminDb.collection(LEDGER_MONTHS).where('updatedAt', '>=', since).select('companyId').get()
  const ids = [...new Set(active.docs.map((doc) => String(doc.data().companyId ?? '')).filter(Boolean))].sort()
  const docs: FirebaseFirestore.QueryDocumentSnapshot[] = []
  for (let i = 0; i < ids.length; i += 300) {
    const refs = ids.slice(i, i + 300).map((id) => adminDb.collection(COLLECTIONS.companyGamification).doc(id))
    const snaps = await adminDb.getAll(...refs)
    docs.push(...snaps.filter((snap) => snap.exists) as FirebaseFirestore.QueryDocumentSnapshot[])
  }
  return docs
}

/**
 * La tarea tiene 9 minutos. Con miles de locales no da tiempo a todos: se para a los
 * ~7,5 min, apunta por dónde iba y la noche siguiente empieza desde ahí. Antes se
 * cortaba a medias y siempre se quedaban sin repasar los mismos (los últimos por id).
 */
const TIME_BUDGET_MS = 450_000
const RESUME_REF = () => adminDb.collection('jobState').doc('cardFramesNightly')

/** Pone primero los locales que van después del último repasado (y luego el resto). */
export function rotateFromCursor<T extends { id: string }>(docs: T[], cursor: string): T[] {
  if (!cursor) return docs
  const start = docs.findIndex((doc) => doc.id > cursor)
  return start <= 0 ? docs : [...docs.slice(start), ...docs.slice(0, start)]
}

/** Todos los documentos de una colección, de 1.000 en 1.000 (sin tope). */
async function readAllDocs(query: FirebaseFirestore.Query): Promise<FirebaseFirestore.QueryDocumentSnapshot[]> {
  const docs: FirebaseFirestore.QueryDocumentSnapshot[] = []
  let cursor: FirebaseFirestore.QueryDocumentSnapshot | null = null
  for (;;) {
    let page = query.orderBy('__name__').limit(1000)
    if (cursor) page = page.startAfter(cursor)
    const snap = await page.get()
    docs.push(...snap.docs)
    if (snap.size < 1000) return docs
    cursor = snap.docs[snap.docs.length - 1]
  }
}

export async function evaluateAllCompanyFrames(): Promise<number> {
  const now = new Date()
  const startedAt = Date.now()
  // Primero, cerrar el mes anterior y repartir sus premios (si ya está cerrado, solo se lee).
  await closedMonthResults(previousMonthKey(currentMonthKey(now)), { closeNow: true })
    .catch((error) => console.error('league month close failed:', error))
  const cursor = String((await RESUME_REF().get()).data()?.lastId ?? '')
  const docs = rotateFromCursor(await companiesToEvaluate(now), cursor)
  let evaluated = 0
  let lastId = ''
  // De 8 en 8: con miles de locales tiene que caber en el tiempo de la tarea.
  const evaluate = async (doc: FirebaseFirestore.QueryDocumentSnapshot): Promise<void> => {
    try {
      const data = doc.data()
      // El local de ejemplo ya lo tiene todo: sin retos ni avisos.
      if (data.exampleAccount === true) return
      // Resumen del mes para la liga al día (cuentas que ya son de confianza,
      // reservas que ya han pasado). El día 1, también el del mes que cierra.
      if (await ledgerReady()) {
        const month = currentMonthKey(now)
        await refreshMonthSummary(doc.id, month).catch(() => undefined)
        if (now.getUTCDate() <= 2) await refreshMonthSummary(doc.id, previousMonthKey(month)).catch(() => undefined)
      }
      const history = await loadCompanyHistory(doc.id, { fresh: true })
      // Juego limpio: señales para el admin (no castigan solas).
      await saveFraudSignals(doc.id, { name: String(data.name ?? ''), slug: String(data.slug ?? '') }, computeFraudSignals(history.trust, history.reservations))
        .catch((alertError) => console.error(`fraud signals failed for ${doc.id}:`, alertError))
      // Con Compite en pausa no gana marcos nuevos.
      if (activeFraudBan(data)) return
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
  let finished = true
  for (let i = 0; i < docs.length; i += 8) {
    if (Date.now() - startedAt > TIME_BUDGET_MS) {
      finished = false
      console.warn(`card frames nightly: sin tiempo, quedan ${docs.length - i} locales para mañana`)
      break
    }
    const slice = docs.slice(i, i + 8)
    await Promise.all(slice.map(evaluate))
    lastId = slice[slice.length - 1].id
  }
  await RESUME_REF().set({ lastId: finished ? '' : lastId, updatedAt: Timestamp.now() })
  return evaluated
}
