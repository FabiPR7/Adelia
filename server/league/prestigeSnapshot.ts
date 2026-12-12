/**
 * Prestigio guardado de cada local: sus insignias y sus logros ya calculados.
 *
 * Calcularlos exige leer todo su historial (miles de reservas y reseñas), así
 * que no se hace en cada visita a su ficha: se guarda el resultado en su doc de
 * `companyGamification` (`prestigeSnapshot`) y se reutiliza mientras sea
 * reciente. El repaso nocturno lo deja al día y, si caduca, la primera visita lo
 * vuelve a calcular y guardar.
 */
import { Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { COLLECTIONS } from '../data/collections.ts'
import { computeCompanyBadges, loadCompanyHistory, type CompanyBadge, type CompanyHistoryDocs } from './companyBadges.ts'
import { achievementsAndCounts, type AchievementStatus } from './achievements.ts'

/** Vale unas horas: las insignias y los logros cambian despacio. */
export const PRESTIGE_SNAPSHOT_MAX_AGE_MS = 6 * 60 * 60_000

export interface PrestigeSnapshot {
  badges: CompanyBadge[]
  achievements: AchievementStatus[]
  /** Asistencias, reseñas, escaneos… (para los diseños de Compite). */
  counts?: Record<string, number>
}

type Trophy = { rank: number; scope: string }

function readSnapshot(raw: unknown, maxAgeMs: number): PrestigeSnapshot | null {
  if (!raw || typeof raw !== 'object') return null
  const data = raw as Record<string, unknown>
  const computedAt = data.computedAt instanceof Timestamp ? data.computedAt.toMillis() : 0
  if (!computedAt || Date.now() - computedAt > maxAgeMs) return null
  if (!Array.isArray(data.badges) || !Array.isArray(data.achievements)) return null
  // Los guardados antes de tener recuentos se rehacen.
  if (!data.counts || typeof data.counts !== 'object') return null
  return {
    badges: data.badges as CompanyBadge[],
    achievements: data.achievements as AchievementStatus[],
    counts: data.counts as Record<string, number>,
  }
}

/** Calcula insignias y logros con el historial y los guarda para las próximas visitas. */
export async function computePrestigeSnapshot(
  companyId: string,
  trophies: Trophy[],
  options: { history?: CompanyHistoryDocs; everything?: boolean } = {},
): Promise<PrestigeSnapshot> {
  const history = options.history ?? await loadCompanyHistory(companyId)
  const [badges, { achievements, counts }] = await Promise.all([
    computeCompanyBadges(companyId, history).catch(() => [] as CompanyBadge[]),
    achievementsAndCounts(companyId, { history, trophies, everything: options.everything === true })
      .catch(() => ({ achievements: [] as AchievementStatus[], counts: {} as Record<string, number> })),
  ])
  // Firestore no admite «undefined»: se guarda una copia limpia.
  const clean = JSON.parse(JSON.stringify({ badges, achievements, counts })) as PrestigeSnapshot
  await adminDb.collection(COLLECTIONS.companyGamification).doc(companyId)
    .set({ prestigeSnapshot: { ...clean, computedAt: Timestamp.now() } }, { merge: true })
    .catch((error) => console.error(`prestige snapshot save failed for ${companyId}:`, error))
  return clean
}

/**
 * Insignias y logros del local: los guardados si son recientes; si no, se
 * calculan (y se guardan). `statsData` es su doc de `companyGamification` ya leído.
 */
export async function prestigeSnapshotFor(
  companyId: string,
  statsData: Record<string, unknown> | undefined,
  trophies: Trophy[],
  options: { everything?: boolean; maxAgeMs?: number } = {},
): Promise<PrestigeSnapshot> {
  const saved = readSnapshot(statsData?.prestigeSnapshot, options.maxAgeMs ?? PRESTIGE_SNAPSHOT_MAX_AGE_MS)
  if (saved) return saved
  return computePrestigeSnapshot(companyId, trophies, { everything: options.everything })
}
