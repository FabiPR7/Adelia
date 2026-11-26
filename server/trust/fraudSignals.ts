/**
 * Juego limpio en Compite: señales de posibles trampas de un local (para avisar
 * al admin) y la «pausa» de Compite que puede poner el admin si confirma trampa.
 *
 * Las señales salen del filtro de confianza (visitTrust.ts): no castigan solas,
 * solo avisan para revisar. Las visitas dudosas ya no cuentan para premios.
 */
import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { companyGamificationRef, createCompanyNotification } from '../notifications/companyNotifications.ts'
import type { TrustReport } from './visitTrust.ts'

export interface FraudSignal {
  kind: 'owner' | 'untrusted' | 'repeat' | 'overCap' | 'spike'
  count: number
  text: string
}

export interface FraudBan {
  until: number
  reason: string
  at: number
}

/** ¿Tiene Compite en pausa ahora mismo? */
export function activeFraudBan(stats: FirebaseFirestore.DocumentData | undefined, now = Date.now()): FraudBan | null {
  const ban = stats?.fraudBan as Partial<FraudBan> | undefined
  if (!ban || typeof ban.until !== 'number' || ban.until <= now) return null
  return { until: ban.until, reason: String(ban.reason ?? ''), at: Number(ban.at) || 0 }
}

const MONTH = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit' })

function toMillis(value: unknown): number {
  if (value && typeof value === 'object' && 'toMillis' in value) return (value as { toMillis: () => number }).toMillis()
  if (value instanceof Date) return value.getTime()
  return 0
}

/** Señales a partir del informe de confianza y de las asistencias que cuentan. */
export function computeFraudSignals(
  report: TrustReport | undefined,
  keptReservations: FirebaseFirestore.DocumentData[],
  now = Date.now(),
): { signals: FraudSignal[]; score: number } {
  const signals: FraudSignal[] = []
  const excluded = report?.excluded ?? {}
  const owner = excluded.owner ?? 0
  const untrusted = excluded.untrusted ?? 0
  const repeat = (excluded.perDay ?? 0) + (excluded.perMonth ?? 0)
  const overCap = (excluded.guestCap ?? 0) + (excluded.panelCap ?? 0)
  if (owner >= 1) signals.push({ kind: 'owner', count: owner, text: `${owner} asistencias a nombre del dueño o con su correo o teléfono` })
  if (untrusted >= 5) signals.push({ kind: 'untrusted', count: untrusted, text: `${untrusted} asistencias de cuentas nuevas o sin verificar` })
  if (repeat >= 5) signals.push({ kind: 'repeat', count: repeat, text: `${repeat} asistencias repetidas de las mismas personas por encima del tope` })
  if (overCap >= 3) signals.push({ kind: 'overCap', count: overCap, text: `${overCap} reservas sin cuenta o metidas a mano por encima del tope` })

  // Subidón: este mes el triple (o más) que la media de los 3 anteriores.
  const byMonth = new Map<string, number>()
  for (const data of keptReservations) {
    if (data.noShow === true) continue
    const ms = toMillis(data.startTime)
    if (!ms) continue
    const month = MONTH.format(new Date(ms))
    byMonth.set(month, (byMonth.get(month) ?? 0) + 1)
  }
  const current = MONTH.format(new Date(now))
  const [year, mon] = current.split('-').map(Number)
  const previous = [1, 2, 3].map((back) => {
    const date = new Date(Date.UTC(year, mon - 1 - back, 15))
    return byMonth.get(MONTH.format(date)) ?? 0
  })
  const average = previous.reduce((sum, value) => sum + value, 0) / 3
  const thisMonth = byMonth.get(current) ?? 0
  if (thisMonth >= 20 && thisMonth >= Math.max(1, average) * 3) {
    signals.push({ kind: 'spike', count: thisMonth, text: `${thisMonth} asistencias este mes frente a ${Math.round(average)} de media` })
  }

  const weights: Record<FraudSignal['kind'], number> = { owner: 3, untrusted: 1, repeat: 2, overCap: 2, spike: 2 }
  const score = signals.reduce((sum, signal) => sum + weights[signal.kind] * Math.min(10, Math.ceil(signal.count / 5)), 0)
  return { signals, score }
}

/** Guarda (o borra) las señales de un local para el panel de admin. */
export async function saveFraudSignals(
  companyId: string,
  info: { name: string; slug: string },
  result: { signals: FraudSignal[]; score: number },
): Promise<void> {
  const ref = adminDb.collection('fraudAlerts').doc(companyId)
  if (result.signals.length === 0) {
    await ref.delete().catch(() => undefined)
    return
  }
  await ref.set({
    companyId,
    name: info.name,
    slug: info.slug,
    signals: result.signals,
    score: result.score,
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true })
}

/**
 * Pausa Compite a un local por trampa confirmada: deja de salir en la liga, sin
 * marco ni vitrina en público. Con `removeRewards`, además pierde los marcos de
 * su colección y la vitrina elegida. Le llega un aviso con el motivo.
 */
export async function setFraudBan(
  companyId: string,
  input: { days: number; reason: string; removeRewards: boolean },
): Promise<FraudBan> {
  const now = Date.now()
  const ban: FraudBan = {
    until: now + Math.max(1, Math.min(365, Math.round(input.days))) * 86_400_000,
    reason: input.reason.trim().slice(0, 300) || 'Actividad sospechosa en Compite',
    at: now,
  }
  const patch: Record<string, unknown> = { fraudBan: ban }
  if (input.removeRewards) {
    patch.frameCollection = FieldValue.delete()
    patch.cardFrame = null
    patch.showcaseBadgeIds = []
  }
  await companyGamificationRef(companyId).set(patch, { merge: true })
  const untilText = new Date(ban.until).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Madrid' })
  await createCompanyNotification(companyId, {
    type: 'league_result',
    title: 'Compite en pausa',
    body: `${ban.reason}. Hasta el ${untilText} no sales en la liga ni se ven tus premios. Si crees que es un error, escríbenos.`,
    icon: '⚠️',
    actionTab: 'compite-ranking',
    actionLabel: 'Ver Compite',
    dedupeKey: `fraud_ban:${ban.at}`,
  }).catch(() => undefined)
  return ban
}

export async function liftFraudBan(companyId: string): Promise<void> {
  await companyGamificationRef(companyId).set({ fraudBan: FieldValue.delete() }, { merge: true })
}
