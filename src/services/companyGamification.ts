import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore'
import { db } from '../config/firebase'
import { getIdToken } from './auth'
import type { CompanyNotification } from '../types/companyNotifications'
import type { CompiteVisibility } from '../data/compiteZones'
import { CARD_FRAMES, cardFrameName, type CardFrameId } from '../data/cardFrames'
import { DESIGN_UNLOCKS, designGoalLabel } from '../data/designUnlocks'
import type { CompanyGamificationState, CompanyRankingEntry } from '../types/companyGamification'
import type { GamificationLevel } from '../types/gamification'
import {
  getDemoGamificationSync,
  getDemoNotifications,
  getDemoRanking,
  isCompanyDemoSession,
  isDemoCompanyId,
} from '../data/companyPanelDemo'

const API_BASE = import.meta.env.VITE_API_URL ?? ''

async function companyApi<T>(path: string, method: 'GET' | 'POST' = 'GET', body?: unknown): Promise<T> {
  const token = await getIdToken()
  if (!token) {
    throw new Error('Debes iniciar sesión como restaurante.')
  }
  const response = await fetch(`${API_BASE}/api/company${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
  const data = await response.json().catch(() => ({})) as T & { error?: string }
  if (!response.ok) {
    throw new Error(data.error ?? 'No se pudo completar la acción.')
  }
  return data
}

function mapNotification(id: string, data: Record<string, unknown>): CompanyNotification {
  const createdAt = data.createdAt && typeof data.createdAt === 'object' && 'toDate' in data.createdAt
    ? (data.createdAt as { toDate: () => Date }).toDate().toISOString()
    : typeof data.createdAt === 'string'
      ? data.createdAt
      : new Date().toISOString()
  const readAt = data.readAt && typeof data.readAt === 'object' && 'toDate' in data.readAt
    ? (data.readAt as { toDate: () => Date }).toDate().toISOString()
    : typeof data.readAt === 'string'
      ? data.readAt
      : null

  const type = data.type as CompanyNotification['type']
  const extra = (data.data as Record<string, unknown>) ?? {}
  return {
    id,
    type,
    ...frameNoticeText(type, extra, String(data.title ?? ''), String(data.body ?? '')),
    icon: String(data.icon ?? '🔔'),
    read: data.read === true,
    readAt,
    createdAt,
    actionTab: typeof data.actionTab === 'string' ? data.actionTab : 'compite-missions',
    actionLabel: typeof data.actionLabel === 'string'
      ? data.actionLabel.replace('Ver misiones', 'Ver retos').replace('Ver insignias', 'Ver logros')
      : null,
    data: extra,
    dedupeKey: String(data.dedupeKey ?? id),
  }
}

/**
 * Avisos de marcos guardados antes de que cambiaran los nombres de los marcos
 * y de que «Premios» pasara a «Perfil competidor»: se enseñan al día.
 */
function frameNoticeText(
  type: string,
  extra: Record<string, unknown>,
  title: string,
  body: string,
): { title: string; body: string } {
  if (type === 'mission_completed' || type === 'badge_unlocked') {
    return {
      title: title
        .replace('Misión completada', 'Reto completado')
        .replace('Insignia desbloqueada', 'Logro conseguido')
        .replace('Bonus de la semana', '¡Cofre semanal abierto!'),
      body: body
        .replace('la insignia «', 'el logro «')
        .replace('Has completado el cupo de misiones semanales. Suma extra de XP para tu casa.', 'Has completado los retos de la semana: XP extra para tu casa.'),
    }
  }
  if (type !== 'frame_earned' && type !== 'frame_gift') return { title, body }
  const frameId = typeof extra.frameId === 'string' ? extra.frameId : ''
  const known = CARD_FRAMES.some((frame) => frame.id === frameId)
  const name = known ? cardFrameName(frameId as CardFrameId) : null
  return {
    title: name ? title.replace(/«[^»]*»/, `«${name}»`) : title,
    body: body.replace('Compite › Premios', 'Compite › Perfil competidor'),
  }
}

export function subscribeCompanyNotifications(
  companyId: string,
  onChange: (notifications: CompanyNotification[]) => void,
  onError?: (error: Error) => void,
): () => void {
  if (isDemoCompanyId(companyId) || isCompanyDemoSession()) {
    onChange(getDemoNotifications())
    return () => undefined
  }

  const notificationsQuery = query(
    collection(db, 'companies', companyId, 'notifications'),
    orderBy('createdAt', 'desc'),
    limit(50),
  )

  return onSnapshot(
    notificationsQuery,
    (snapshot) => {
      onChange(snapshot.docs.map((docSnap) => mapNotification(docSnap.id, docSnap.data() as Record<string, unknown>)))
    },
    (error) => {
      onError?.(error)
    },
  )
}

export async function fetchCompanyNotifications(): Promise<{
  notifications: CompanyNotification[]
  unreadCount: number
}> {
  if (isCompanyDemoSession()) {
    const notifications = getDemoNotifications()
    return {
      notifications,
      unreadCount: notifications.filter((item) => !item.read).length,
    }
  }
  return companyApi('/notifications')
}

export async function markCompanyNotificationRead(notificationId: string): Promise<void> {
  if (isCompanyDemoSession()) {
    return
  }
  await companyApi(`/notifications/${encodeURIComponent(notificationId)}/read`, 'POST')
}

export async function markAllCompanyNotificationsRead(): Promise<void> {
  if (isCompanyDemoSession()) {
    return
  }
  await companyApi('/notifications/read-all', 'POST')
}

/** Cómo va cada reto, calculado por el servidor (el mismo que da los XP). */
export interface CompanyMissionProgressPayload {
  weekly: Array<{ mission: import('../types/gamification').MissionDefinition; current: number; completed: boolean; progress: number }>
  monthly: CompanyMissionProgressPayload['weekly']
  historical: CompanyMissionProgressPayload['weekly']
  weeklyBonus: { completedCount: number; bonusEarned: boolean; bonusXp: number; target: number }
}

export async function syncCompanyGamification(options: { fresh?: boolean } = {}): Promise<{
  state: CompanyGamificationState
  level: GamificationLevel
  xpToNext: number | null
  missionProgress?: CompanyMissionProgressPayload | null
}> {
  if (isCompanyDemoSession()) {
    return getDemoGamificationSync()
  }
  // Varias piezas del panel la piden a la vez al entrar en Compite (y cada una
  // lee en el servidor reservas, reseñas y promos): se comparte la que está en
  // marcha y se reutiliza unos segundos. Tras un cambio (reserva confirmada,
  // reseña respondida) se pide siempre de nuevo con `fresh`.
  const now = Date.now()
  if (!options.fresh && syncInFlight && now - syncStartedAt < SYNC_REUSE_MS) {
    return syncInFlight
  }
  syncStartedAt = now
  const request = companyApi<Awaited<ReturnType<typeof syncCompanyGamification>>>(
    '/gamification/sync',
    'POST',
    options.fresh ? { fresh: true } : undefined,
  )
  syncInFlight = request
  request.catch(() => {
    if (syncInFlight === request) syncInFlight = null
  })
  return request
}

const SYNC_REUSE_MS = 10_000
let syncInFlight: ReturnType<typeof syncCompanyGamification> | null = null
let syncStartedAt = 0

export function pingCompanyGamification(): void {
  void syncCompanyGamification({ fresh: true }).catch(() => undefined)
}

export async function fetchCompanyRanking(): Promise<{
  local: CompanyRankingEntry[]
  world: CompanyRankingEntry[]
  localRank: number
  worldRank: number
  municipality: string
  country: string
  needsIndex?: boolean
}> {
  if (isCompanyDemoSession()) {
    return getDemoRanking()
  }
  return companyApi('/gamification/ranking')
}

/* ── Liga Lunelia (clasificaciones del mes) ───────────────────────────── */

export type LeagueId = 'reservations' | 'promotions' | 'rating' | 'rising'

export interface LeagueRow {
  companyId: string
  name: string
  slug: string
  municipality: string
  photoUrl: string
  level: number
  levelTitle: string
  rank: number
  score: number
  display: string
  isMe: boolean
}

export interface LeagueBoardView {
  id: LeagueId
  name: string
  rule: string
  unit: string
  total: number
  top: LeagueRow[]
  me: { rank: number; display: string; score: number } | null
  ahead: LeagueRival | null
  /** El que va justo detrás de ti. */
  behind?: LeagueRival | null
  /** Tu puesto en esta liga el mes anterior. */
  previousRank?: number | null
}

export interface LeagueRival {
  name: string
  rank: number
  gap: number
  level?: number
  score?: number
  display?: string
}

export interface CompanyLeagueView {
  month: string
  currentMonth: string
  city: { name: string; boards: LeagueBoardView[] | null } | null
  spain: { boards: LeagueBoardView[] | null }
  level: { level: number; title: string; xp: number; prestige: { id: 'bronze' | 'silver' | 'gold' | 'diamond'; label: string } }
  trophies: Array<{ month: string; league: LeagueId; rank: number; scope: 'city' | 'spain' }>
  badges?: CompanyBadgeView[]
  /** Vitrina de su ficha: hasta 5 claves «badge:…» o «trophy:…». */
  showcase?: string[]
  /** 1.º de su ciudad el mes pasado: lleva el borde de Campeón. */
  champion?: boolean
  /** Marcos que puede ponerse. */
  unlockedFrames?: string[]
  /** Trofeos con ilustración (logros, cocina y liga) y su progreso. */
  achievements?: AchievementStatusView[]
  /** Estado de cada marco de colección: suyo, por reclamar o por ganar (con su reto). */
  frames?: FrameStatusView[]
  /** Compite en pausa por trampa (lo pone el admin). */
  fraudBan?: { until: number; reason: string; at: number } | null
  /** Juego limpio: asistencias que cuentan para premios y las que no (y por qué). */
  trust?: {
    counted: number
    excluded: Partial<Record<'owner' | 'untrusted' | 'perDay' | 'perMonth' | 'guestCap' | 'panelCap' | 'future', number>>
    byKind: { customer: number; guest: number; panel: number }
  } | null
  /** Marco elegido (null = automático por nivel). */
  cardFrame?: string | null
  /** Premios del mes: XP del podio y del top 10, y cuántos locales hacen falta. */
  prizes?: { xp: number[]; top10Xp: number; minRestaurants: number; championMinRestaurants: number }
  /** Cuánta gente le ha visto este mes en las zonas de Compite. */
  visibility?: CompiteVisibility
}

export interface AchievementStatusView {
  id: string
  earned: boolean
  value: number
  target: number
  times?: number
  hasDish?: boolean
}

export interface FrameGoalView {
  label: string
  value: number
  target: number
  /** value y target son estrellas ×10 (45 = 4,5★). */
  stars?: boolean
}

export interface FrameStatusView {
  id: string
  status: 'owned' | 'claimable' | 'locked'
  source: 'challenge' | 'gift' | null
  note: string | null
  goals: FrameGoalView[]
  season: string | null
  /** De temporada: si ahora es su temporada (para ganarlo y para lucirlo). */
  inSeason: boolean
  giftOnly: boolean
}

export interface CompanyBadgeView {
  id: string
  name: string
  description: string
  unit: string
  thresholds: [number, number, number]
  value: number
  tier: 'bronze' | 'silver' | 'gold' | null
  next: number | null
}

/** Mes en curso y el anterior («2026-12», «2026-11»): el ejemplo va siempre al día. */
function demoMonths(): { current: string; previous: string } {
  const now = new Date()
  const key = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
  return { current: key(now), previous: key(new Date(now.getFullYear(), now.getMonth() - 1, 1)) }
}

function demoLeague(): CompanyLeagueView {
  const months = demoMonths()
  const row = (rank: number, name: string, display: string, level: number, isMe = false): LeagueRow => ({
    companyId: name, name, slug: '', municipality: 'Madrid', photoUrl: '', level, levelTitle: '', rank, score: Number(display) || 0, display, isMe,
  })
  const board = (id: LeagueId, name: string, unit: string, rule: string, rows: LeagueRow[], meRank: number): LeagueBoardView => ({
    id, name, unit, rule, total: rows.length, top: rows,
    me: { rank: meRank, display: rows[meRank - 1]?.display ?? '', score: rows[meRank - 1]?.score ?? 0 },
    ahead: meRank > 1
      ? { name: rows[meRank - 2].name, rank: meRank - 1, gap: 6, level: rows[meRank - 2].level, score: rows[meRank - 2].score, display: rows[meRank - 2].display }
      : null,
    behind: rows[meRank]
      ? { name: rows[meRank].name, rank: meRank + 1, gap: 6, level: rows[meRank].level, score: rows[meRank].score, display: rows[meRank].display }
      : null,
    previousRank: meRank > 0 ? meRank + 1 : null,
  })
  const boards = [
    board('reservations', 'Más reservas', 'asistencias', 'Reservas marcadas como «asistió» este mes', [row(1, 'Sushi Ginza', '100', 7), row(2, 'Tu restaurante', '94', 6, true), row(3, 'Megami Ramen', '88', 5)], 2),
    board('promotions', 'Más promos', 'premios', 'Premios canjeados con PIN este mes', [row(1, 'Open Café', '31', 5), row(2, 'Logic', '25', 3), row(3, 'Tu restaurante', '18', 6, true)], 3),
    board('rating', 'Mejor valorado', 'puntos', 'Media de las reseñas del mes por cuántas hay (mínimo 5)', [row(1, 'La Cumbre', '4,8 ★ · 21', 9), row(2, 'Tu restaurante', '4,6 ★ · 12', 6, true)], 2),
    board('rising', 'Revelación', 'asistencias', 'Lo que más crece frente al mes anterior, o el mejor local nuevo', [row(1, 'Wok Premium', '+240 %', 2)], 0),
  ]
  boards[3].me = null
  return {
    month: months.current, currentMonth: months.current,
    city: { name: 'Madrid', boards }, spain: { boards },
    level: { level: 6, title: 'Estrella de la Villa', xp: 3926, prestige: { id: 'silver', label: 'Plata' } },
    trophies: [{ month: months.previous, league: 'reservations', rank: 1, scope: 'city' }],
    badges: DEMO_BADGES,
    achievements: DEMO_ACHIEVEMENTS,
    showcase: [`trophy:${months.previous}:reservations`, 'ach:visits_1000', 'ach:wine', 'ach:five_stars_50', 'ach:regulars_50'],
    champion: true,
    visibility: {
      impressions: 1240,
      clicks: 96,
      zones: [
        { id: 'compite_city', impressions: 860, clicks: 61 },
        { id: 'compite_nearby', impressions: 290, clicks: 27 },
        { id: 'compite_pincho', impressions: 90, clicks: 8 },
      ],
    },
    unlockedFrames: ['bronze', 'silver', 'champion', ...DEMO_FRAMES.filter((frame) => frame.status === 'owned').map((frame) => frame.id)],
    frames: DEMO_FRAMES,
    cardFrame: 'laurel_trophy',
  }
}

/** Colección de ejemplo: unos ganados, dos por reclamar y el resto con su reto a medias. */
const demoFrame = (
  id: string,
  status: FrameStatusView['status'],
  goals: FrameGoalView[],
  extra: Partial<FrameStatusView> = {},
): FrameStatusView => ({ id, status, source: status === 'locked' ? null : 'challenge', note: null, goals, season: null, inSeason: true, giftOnly: false, ...extra })
const goal = (label: string, value: number, target: number, stars = false): FrameGoalView => ({ label, value, target, ...(stars ? { stars } : {}) })
const DEMO_FRAMES: FrameStatusView[] = [
  demoFrame('wood', 'owned', [], { source: 'gift', note: 'Regalo de bienvenida a Compite', giftOnly: true }),
  demoFrame('crown', 'owned', [goal('Nivel', 5, 5)]),
  demoFrame('elegant', 'claimable', [], { source: 'gift', note: 'Por ser de los primeros restaurantes de Lunelia' }),
  demoFrame('ribbon', 'locked', [goal('Nivel', 6, 7)]),
  demoFrame('chef', 'owned', [goal('Insignia «Impecable»', 1, 1)]),
  demoFrame('vineyard', 'owned', [goal('Insignia «Favorito»', 1, 1)]),
  demoFrame('confetti', 'locked', [goal('Insignia «Imán de clientes»', 0, 1)]),
  demoFrame('star', 'owned', [goal('Insignia «Respuesta rápida»', 1, 1)]),
  demoFrame('laurel_trophy', 'owned', [goal('Sé 1.º de tu ciudad en una liga', 1, 1)]),
  demoFrame('place_1', 'owned', [goal('Queda 1.º en tu ciudad', 1, 1)]),
  demoFrame('place_2', 'locked', [goal('Queda 2.º en tu ciudad', 0, 1)]),
  demoFrame('place_3', 'locked', [goal('Queda 3.º en tu ciudad', 0, 1)]),
  demoFrame('wreath', 'owned', [goal('Sube al podio de tu ciudad', 1, 1)]),
  demoFrame('grand_trophy', 'locked', [goal('Insignia «Rey del podio»', 0, 1)]),
  demoFrame('halloween', 'owned', [], { season: 'halloween', inSeason: false, source: 'gift', note: 'Regalo de Halloween de Lunelia' }),
  demoFrame('christmas', 'locked', [], { season: 'christmas', inSeason: false }),
  demoFrame('new_year', 'locked', [], { season: 'new_year', inSeason: false }),
  demoFrame('valentine', 'locked', [], { season: 'valentine', inSeason: false }),
  demoFrame('summer', 'locked', [], { season: 'summer', inSeason: false }),
  demoFrame('spicy', 'owned', [goal('Reseñas en un solo día', 5, 5)]),
  demoFrame('tacos', 'claimable', [goal('Asistencias en una semana', 20, 20)]),
  demoFrame('sushi', 'locked', [goal('Reseñas de 5★', 7, 10)]),
  demoFrame('pizza', 'locked', [goal('Asistencias en un solo día', 11, 15)]),
  demoFrame('burger', 'owned', [goal('Asistencias en total', 100, 100)]),
  demoFrame('coffee', 'locked', [goal('Reservas antes de las 13:00', 4, 10)]),
  demoFrame('tapas', 'locked', [goal('Reseñas respondidas', 12, 20)]),
  demoFrame('seafood', 'locked', [goal('Clientes que repiten', 9, 15)]),
  demoFrame('garden', 'locked', [goal('Un mes con 10+ asistencias y sin «no vino»', 0, 1)]),
  demoFrame('dessert', 'locked', [goal('Reseñas', 12, 15), goal('Media de tus últimas 15 reseñas', 0, 48, true)]),
  demoFrame('cocktails', 'locked', [goal('Mesas de 6 o más', 6, 15)]),
  demoFrame('beer', 'locked', [goal('Cenas desde las 21:00', 18, 25)]),
]

/** Trofeos de ejemplo: unos ganados y otros a medias. */
const DEMO_ACHIEVEMENTS: AchievementStatusView[] = [
  ['visits_100', 1240, 100], ['visits_500', 1240, 500], ['visits_1000', 1240, 1000], ['visits_5000', 1240, 5000],
  ['reviews_10', 186, 10], ['reviews_50', 186, 50], ['reviews_200', 186, 200], ['five_stars_50', 61, 50],
  ['replies_100', 74, 100], ['customers_100', 830, 100], ['customers_500', 830, 500], ['customers_1000', 830, 1000],
  ['regulars_50', 92, 50], ['groups_50', 38, 50], ['qr_100', 412, 100], ['qr_1000', 412, 1000],
  ['views_1000', 6200, 1000], ['views_10000', 6200, 10000], ['favorites_100', 133, 100], ['promos_100', 88, 100],
].map(([id, value, target]): AchievementStatusView => ({ id: id as string, value: value as number, target: target as number, earned: (value as number) >= (target as number) }))
  .concat(
    ['kebab', 'pizza', 'burger', 'sushi', 'tacos', 'wine', 'beer', 'coffee', 'cocktails', 'tapas', 'paella', 'seafood', 'steak', 'pasta', 'dessert', 'veggie']
      .map((id): AchievementStatusView => {
        const hasDish = ['wine', 'tapas', 'paella', 'dessert', 'coffee', 'seafood'].includes(id)
        return { id, value: 50, target: 50, hasDish, earned: hasDish }
      }),
    [
      { id: 'league_1', value: 1, target: 1, times: 1, earned: true },
      { id: 'league_2', value: 0, target: 1, times: 0, earned: false },
      { id: 'league_3', value: 0, target: 1, times: 0, earned: false },
    ],
  )

const DEMO_BADGES: CompanyBadgeView[] = [
  { id: 'centenario', name: 'Centenario', description: 'Asistencias en un solo mes', unit: 'asistencias en un mes', thresholds: [50, 100, 200], value: 94, tier: 'bronze', next: 100 },
  { id: 'impecable', name: 'Impecable', description: 'Reseñas seguidas de 4★ o más', unit: 'reseñas seguidas', thresholds: [10, 30, 60], value: 34, tier: 'silver', next: 60 },
  { id: 'iman', name: 'Imán de clientes', description: 'Clientes nuevos en un solo mes', unit: 'clientes nuevos en un mes', thresholds: [20, 50, 100], value: 27, tier: 'bronze', next: 50 },
  { id: 'sin_faltas', name: 'Sin faltas', description: 'Meses seguidos sin ningún «no vino» (con 10 asistencias o más)', unit: 'meses seguidos', thresholds: [3, 6, 12], value: 2, tier: null, next: 3 },
  { id: 'podio', name: 'Rey del podio', description: 'Meses seguidos en el Top 3 de tu ciudad', unit: 'meses seguidos', thresholds: [2, 3, 6], value: 2, tier: 'bronze', next: 3 },
  { id: 'leyenda', name: 'Leyenda local', description: 'Veces 1.º de tu ciudad en una liga', unit: 'victorias', thresholds: [1, 3, 6], value: 1, tier: 'bronze', next: 3 },
  { id: 'respuesta', name: 'Respuesta rápida', description: 'Reseñas respondidas en menos de 48 h', unit: 'respuestas rápidas', thresholds: [10, 50, 150], value: 58, tier: 'silver', next: 150 },
  { id: 'favorito', name: 'Favorito', description: 'Clientes que te guardan en favoritos', unit: 'clientes', thresholds: [25, 100, 300], value: 310, tier: 'gold', next: null },
]

/** Guarda el marco que lleva el local en su tarjeta (null = el automático). */
export async function saveCompanyCardFrame(frameId: string | null): Promise<string | null> {
  if (isCompanyDemoSession()) {
    throw new Error('Esta vista de ejemplo es de solo lectura.')
  }
  const result = await companyApi<{ cardFrame: string | null }>('/gamification/card-frame', 'POST', { frameId })
  return result.cardFrame
}

/** Reclama un marco ganado o regalado: desde ahora es del local. */
export async function claimCompanyCardFrame(frameId: string): Promise<void> {
  if (isCompanyDemoSession()) {
    throw new Error('Esta vista de ejemplo es de solo lectura.')
  }
  await companyApi<{ claimed: boolean }>('/gamification/card-frame/claim', 'POST', { frameId })
}

/** Guarda la vitrina de la ficha: hasta 5 insignias o trofeos («badge:…», «trophy:…»). */
export async function saveCompanyShowcase(items: string[]): Promise<string[]> {
  if (isCompanyDemoSession()) {
    throw new Error('Esta vista de ejemplo es de solo lectura.')
  }
  const result = await companyApi<{ showcase: string[] }>('/gamification/showcase', 'POST', { items })
  return result.showcase
}

export async function fetchCompanyLeague(month?: string): Promise<CompanyLeagueView> {
  if (isCompanyDemoSession()) {
    return demoLeague()
  }
  return companyApi(`/league${month ? `?month=${encodeURIComponent(month)}` : ''}`)
}

// ---------- Diseños que se ganan en Compite ----------

export interface DesignProgressItem {
  id: string
  label: string
  value: number
  target: number
  owned: boolean
}

export interface CompanyDesignsView {
  /** Diseños ganados (ids de src/data/designUnlocks). */
  owned: string[]
  progress: DesignProgressItem[]
  /** Marcos que tiene: sus adornos sirven para cupones y QR. */
  frames: string[]
  everything: boolean
}

function demoDesigns(): CompanyDesignsView {
  // El panel de ejemplo enseña unos ganados y otros con candado.
  const progress: DesignProgressItem[] = DESIGN_UNLOCKS.map((unlock, index) => {
    const owned = index % 3 !== 2
    const value = owned ? unlock.target : Math.floor(unlock.target * 0.6)
    return { id: unlock.id, label: designGoalLabel(unlock), value, target: unlock.target, owned }
  })
  return {
    owned: progress.filter((item) => item.owned).map((item) => item.id),
    progress,
    frames: DEMO_FRAMES.filter((frame) => frame.status === 'owned').map((frame) => frame.id),
    everything: false,
  }
}

export async function fetchCompanyDesigns(): Promise<CompanyDesignsView> {
  if (isCompanyDemoSession()) return demoDesigns()
  return companyApi<CompanyDesignsView>('/gamification/designs')
}
