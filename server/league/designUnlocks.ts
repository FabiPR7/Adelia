/**
 * Diseños que se ganan en Compite (plantillas y letras de carta, estilos de
 * cupones y QR). La lista y los retos están en src/data/designUnlocks.ts.
 *
 * Se guardan en companyGamification/{id}.designCollection:
 *   { [designId]: { earnedAt } }
 * Al ganarlo ya se puede usar (no hace falta reclamarlo) y llega un aviso.
 *
 * Las visitas al panel (para «entra 7 días seguidos») van en
 * companyGamification/{id}.panelVisits: { last, streak, best, days, first }.
 */
import { Timestamp } from 'firebase-admin/firestore'
import { companyGamificationRef, createCompanyNotification } from '../notifications/companyNotifications.ts'
import { madridYmd } from '../utils/madridDateTime.ts'
import { DESIGN_UNLOCKS, designGoalLabel, type DesignMetric, type DesignUnlock } from '../../src/data/designUnlocks.ts'

export interface DesignRecord {
  earnedAt: number
}

export type DesignCollection = Record<string, DesignRecord>

export interface PanelVisits {
  /** Último día que entró (AAAA-MM-DD, hora de Madrid). */
  last: string
  /** Días seguidos hasta `last`. */
  streak: number
  /** Su mejor racha. */
  best: number
  /** Días distintos que ha entrado. */
  days: number
  /** Primer día que contamos. */
  first: string
}

export interface DesignProgressItem {
  id: string
  label: string
  value: number
  target: number
  owned: boolean
}

const BY_ID = new Set(DESIGN_UNLOCKS.map((unlock) => unlock.id))

export function readDesignCollection(raw: unknown): DesignCollection {
  if (!raw || typeof raw !== 'object') return {}
  const out: DesignCollection = {}
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!BY_ID.has(id) || !value || typeof value !== 'object') continue
    out[id] = { earnedAt: Number((value as Record<string, unknown>).earnedAt) || 0 }
  }
  return out
}

export function readPanelVisits(raw: unknown): PanelVisits | null {
  if (!raw || typeof raw !== 'object') return null
  const data = raw as Record<string, unknown>
  if (typeof data.last !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data.last)) return null
  const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0)
  return {
    last: data.last,
    streak: Math.max(1, num(data.streak)),
    best: Math.max(1, num(data.best), num(data.streak)),
    days: Math.max(1, num(data.days)),
    first: typeof data.first === 'string' ? data.first : data.last,
  }
}

function dayNumber(ymd: string): number {
  const [year, month, day] = ymd.split('-').map(Number)
  return Math.round(Date.UTC(year, month - 1, day) / 86_400_000)
}

/** Apunta que hoy ha entrado al panel. Devuelve null si hoy ya estaba apuntado. */
export function nextPanelVisits(current: PanelVisits | null, today: string): PanelVisits | null {
  if (!current) return { last: today, streak: 1, best: 1, days: 1, first: today }
  if (current.last === today) return null
  const gap = dayNumber(today) - dayNumber(current.last)
  if (gap < 0) return null
  const streak = gap === 1 ? current.streak + 1 : 1
  return { ...current, last: today, streak, best: Math.max(current.best, streak), days: current.days + 1 }
}

/** Se llama al abrir el panel: una escritura al día como mucho. */
export async function recordPanelVisit(companyId: string, now = new Date()): Promise<void> {
  const ref = companyGamificationRef(companyId)
  const snap = await ref.get()
  const next = nextPanelVisits(readPanelVisits(snap.data()?.panelVisits), madridYmd(now))
  if (next) await ref.set({ panelVisits: next }, { merge: true })
}

export interface DesignInputs {
  now: Date
  /** Cuándo se dio de alta el local (ms) o null si no se sabe. */
  createdAtMs: number | null
  level: number
  panel: PanelVisits | null
  /** Recuentos del prestigio guardado (asistencias, reseñas, escaneos…). */
  counts: Partial<Record<string, number>>
}

export function designMetricValue(metric: DesignMetric, inputs: DesignInputs): number {
  switch (metric) {
    case 'daysOnAdelia': {
      const start = inputs.createdAtMs ?? (inputs.panel ? Date.UTC(...ymdParts(inputs.panel.first)) : null)
      return start ? Math.max(0, Math.floor((inputs.now.getTime() - start) / 86_400_000)) : 0
    }
    case 'panelStreak':
      // Cuenta su mejor racha: si ya la hizo, no la pierde.
      return inputs.panel?.best ?? 0
    case 'panelDays':
      return inputs.panel?.days ?? 0
    case 'level':
      return inputs.level
    default:
      return Math.max(0, Math.floor(Number(inputs.counts[metric]) || 0))
  }
}

function ymdParts(ymd: string): [number, number, number] {
  const [year, month, day] = ymd.split('-').map(Number)
  return [year, month - 1, day]
}

export function designProgress(inputs: DesignInputs, collection: DesignCollection, everything = false): DesignProgressItem[] {
  return DESIGN_UNLOCKS.map((unlock) => {
    const value = designMetricValue(unlock.metric, inputs)
    return {
      id: unlock.id,
      label: designGoalLabel(unlock),
      value: everything ? Math.max(value, unlock.target) : Math.min(value, unlock.target),
      target: unlock.target,
      owned: everything || Boolean(collection[unlock.id]) || value >= unlock.target,
    }
  })
}

async function notifyDesigns(companyId: string, won: DesignUnlock[], now: number): Promise<void> {
  if (won.length === 0) return
  const first = won[0]
  const title = won.length === 1
    ? `¡Has ganado «${first.name}»!`
    : `¡Has ganado ${won.length} diseños nuevos!`
  const body = won.length === 1
    ? 'Ya puedes usarlo: está desbloqueado en tu carta y en tus cupones y QR.'
    : `${won.map((unlock) => unlock.name).join(', ')}. Ya puedes usarlos en tu carta y en tus cupones y QR.`
  await createCompanyNotification(companyId, {
    type: 'design_earned',
    title,
    body,
    icon: '🎨',
    actionTab: 'compite-profile',
    actionLabel: 'Ver diseños',
    dedupeKey: `design:${won.map((unlock) => unlock.id).join(',')}:${now}`.slice(0, 200),
    data: { designIds: won.map((unlock) => unlock.id) },
  }).catch(() => undefined)
}

/** Guarda los diseños recién ganados y avisa. Devuelve la colección al día. */
export async function evaluateDesignUnlocks(
  companyId: string,
  inputs: DesignInputs,
  rawCollection: unknown,
): Promise<{ collection: DesignCollection; progress: DesignProgressItem[] }> {
  const collection = readDesignCollection(rawCollection)
  const progress = designProgress(inputs, collection)
  const now = inputs.now.getTime()
  const fresh = DESIGN_UNLOCKS.filter((unlock) => !collection[unlock.id] && progress.find((item) => item.id === unlock.id)?.owned)
  if (fresh.length > 0) {
    for (const unlock of fresh) collection[unlock.id] = { earnedAt: now }
    await companyGamificationRef(companyId).set({
      designCollection: Object.fromEntries(fresh.map((unlock) => [unlock.id, { earnedAt: now }])),
    }, { merge: true })
    await notifyDesigns(companyId, fresh, now)
  }
  return { collection, progress }
}

/** Fecha de alta del local en ms (Timestamp, Date o número). */
export function createdAtMillis(value: unknown): number | null {
  if (value instanceof Timestamp) return value.toMillis()
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number' && value > 0) return value
  if (value && typeof value === 'object' && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis()
  }
  return null
}
