import {
  companyConfirmedXp,
  companyMissions,
  companyMonthlySlotCount,
  companyReplyXp,
  companyReviewXp,
  companyWeeklyBonusTarget,
  companyWeeklyBonusXp,
  companyWeeklySlotCount,
  getCompanyLevelForXp,
  type CompanyMissionDef,
} from './companyCatalog.ts'
import { madridDateTime, madridHour, madridWeekday, madridYmd } from '../utils/madridDateTime.ts'

export interface CompanyVisit {
  id: string
  status: string
  startTime: Date
  pax: number
  clientEmail: string
  clientPhone: string
  clientName: string
}

export interface CompanyReviewRow {
  id: string
  rating: number
  hasPhoto: boolean
  createdAt: Date
  replyText: string
  replyAt: Date | null
}

export interface CompanyGamificationState {
  xp: number
  weekKey: string
  monthKey: string
  weeklyCompleted: string[]
  monthlyCompleted: string[]
  completedMissions: string[]
  awardedReservationXpIds: string[]
  awardedReviewXpIds: string[]
  awardedReplyXpIds: string[]
  lastCelebratedLevel: number | null
}

export interface CompanyMissionContext {
  reservations: CompanyVisit[]
  reviews: CompanyReviewRow[]
  activePromotionCount: number
  reviewAdelinas: number
  reviewCount: number
  reviewRatingSum: number
  lifetimeConfirmedCount?: number
  now?: Date
}

export function defaultCompanyGamificationState(): CompanyGamificationState {
  return {
    xp: 0,
    weekKey: '',
    monthKey: '',
    weeklyCompleted: [],
    monthlyCompleted: [],
    completedMissions: [],
    awardedReservationXpIds: [],
    awardedReviewXpIds: [],
    awardedReplyXpIds: [],
    lastCelebratedLevel: null,
  }
}

/**
 * Semana y mes se cuentan con la hora de España. Antes se usaba la del servidor (la de
 * Londres): una visita del lunes a las 00:30 caía en la semana anterior y los retos
 * cambiaban una o dos horas tarde.
 */
function madridDay(date: Date): Date {
  const [year, month, day] = madridYmd(date).split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day))
}

function ymdOf(day: Date): string {
  return day.toISOString().slice(0, 10)
}

export function getWeekKey(date = new Date()): string {
  const start = madridDay(date)
  start.setUTCDate(start.getUTCDate() + 4 - (start.getUTCDay() || 7))
  const yearStart = new Date(Date.UTC(start.getUTCFullYear(), 0, 1))
  const week = Math.ceil((((start.getTime() - yearStart.getTime()) / 86400000) + 1) / 7)
  return `${start.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

function getMonthKey(date = new Date()): string {
  return madridYmd(date).slice(0, 7)
}

/** Lunes a las 00:00 (España) de la semana de `date`, y el lunes siguiente. */
function madridWeekRange(date: Date): { start: Date; end: Date } {
  const monday = madridDay(date)
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() || 7) - 1))
  const next = new Date(monday)
  next.setUTCDate(next.getUTCDate() + 7)
  return { start: madridDateTime(ymdOf(monday), '00:00'), end: madridDateTime(ymdOf(next), '00:00') }
}

/** Día 1 a las 00:00 (España) del mes de `date`, y el del mes siguiente. */
function madridMonthRange(date: Date): { start: Date; end: Date } {
  const [year, month] = madridYmd(date).split('-').map(Number)
  const next = new Date(Date.UTC(year, month, 1))
  return {
    start: madridDateTime(`${year}-${String(month).padStart(2, '0')}-01`, '00:00'),
    end: madridDateTime(ymdOf(next), '00:00'),
  }
}

export { getMonthKey }

function hashKey(key: string): number {
  return key.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0)
}

function inRange(date: Date, start: Date, end: Date): boolean {
  const time = date.getTime()
  return time >= start.getTime() && time < end.getTime()
}

function confirmed(reservations: CompanyVisit[]): CompanyVisit[] {
  return reservations.filter((item) => item.status === 'confirmed')
}

function isWeekday(date: Date): boolean {
  const day = madridWeekday(date)
  return day >= 1 && day <= 4
}

function isWeekend(date: Date): boolean {
  const day = madridWeekday(date)
  return day === 0 || day === 5 || day === 6
}

function guestKey(reservation: CompanyVisit): string {
  const email = reservation.clientEmail.trim().toLowerCase()
  if (email) return `email:${email}`
  const phone = reservation.clientPhone.trim().toLowerCase()
  if (phone) return `phone:${phone}`
  return `name:${reservation.clientName.trim().toLowerCase()}`
}

function firstVisitIds(reservations: CompanyVisit[]): Set<string> {
  const first = new Map<string, string>()
  const ordered = [...confirmed(reservations)].sort(
    (left, right) => left.startTime.getTime() - right.startTime.getTime(),
  )
  for (const reservation of ordered) {
    const key = guestKey(reservation)
    if (!first.has(key)) first.set(key, reservation.id)
  }
  return new Set(first.values())
}

export function rotateWeekly(date = new Date()): CompanyMissionDef[] {
  const seed = hashKey(getWeekKey(date))
  return companyMissions()
    .filter((item) => item.cadence === 'weekly')
    .sort((left, right) => (left.id.charCodeAt(0) + seed) % 97 - (right.id.charCodeAt(0) + seed) % 97)
    .slice(0, companyWeeklySlotCount())
}

export function rotateMonthly(date = new Date()): CompanyMissionDef[] {
  const seed = hashKey(getMonthKey(date))
  return companyMissions()
    .filter((item) => item.cadence === 'monthly')
    .sort((left, right) => (left.id.charCodeAt(0) + seed) % 97 - (right.id.charCodeAt(0) + seed) % 97)
    .slice(0, companyMonthlySlotCount())
}

function missionCurrent(mission: CompanyMissionDef, context: CompanyMissionContext, level: number): number {
  const now = context.now ?? new Date()
  const { start: weekStart, end: weekEnd } = madridWeekRange(now)
  const { start: monthStart, end: monthEnd } = madridMonthRange(now)
  const visits = confirmed(context.reservations)
  const weekVisits = visits.filter((item) => inRange(item.startTime, weekStart, weekEnd))
  const monthVisits = visits.filter((item) => inRange(item.startTime, monthStart, monthEnd))
  const firstIds = firstVisitIds(context.reservations)
  const weekReplies = context.reviews.filter((review) => review.replyAt && inRange(review.replyAt, weekStart, weekEnd))
  const monthReplies = context.reviews.filter((review) => review.replyAt && inRange(review.replyAt, monthStart, monthEnd))
  const monthReviews = context.reviews.filter((review) => inRange(review.createdAt, monthStart, monthEnd))
  const repliesTotal = context.reviews.filter((review) => review.replyText.trim())
  const average = context.reviewCount > 0 ? context.reviewRatingSum / context.reviewCount : 0
  const monthAverage = monthReviews.length >= 2
    ? monthReviews.reduce((sum, review) => sum + review.rating, 0) / monthReviews.length
    : 0

  switch (mission.id) {
    case 'servicio_semana':
    case 'ritmo_semana':
      return weekVisits.length
    case 'valle_semana':
      return weekVisits.filter((item) => isWeekday(item.startTime)).length
    case 'finde_semana':
      return weekVisits.filter((item) => isWeekend(item.startTime)).length
    case 'respuesta_semana':
      return weekReplies.length
    case 'mesa_llena_semana':
      return weekVisits.filter((item) => item.pax >= 4).length
    case 'oferta_viva':
      return context.activePromotionCount > 0 ? 1 : 0
    case 'comida_semana':
      return weekVisits.filter((item) => madridHour(item.startTime) >= 12 && madridHour(item.startTime) < 17).length
    case 'cena_semana':
      return weekVisits.filter((item) => madridHour(item.startTime) >= 19 && madridHour(item.startTime) <= 23).length
    case 'grupo_semana':
      return weekVisits.filter((item) => item.pax >= 8).length
    case 'dias_semana':
      return new Set(weekVisits.map((item) => madridYmd(item.startTime))).size
    case 'bienvenida_semana':
      return weekVisits.filter((item) => firstIds.has(item.id)).length
    case 'volumen_mes':
    case 'ritmo_mes':
      return monthVisits.length
    case 'respuestas_mes':
      return monthReplies.length
    case 'valle_mes':
      return monthVisits.filter((item) => isWeekday(item.startTime)).length
    case 'nuevos_mes':
      return monthVisits.filter((item) => firstIds.has(item.id)).length
    case 'nota_casa_mes':
      return monthAverage
    case 'mesas_grandes_mes':
      return monthVisits.filter((item) => item.pax >= 4).length
    case 'finde_mes':
      return monthVisits.filter((item) => isWeekend(item.startTime)).length
    case 'cubiertos_mes':
      return monthVisits.reduce((sum, item) => sum + item.pax, 0)
    case 'fotos_mes':
      return monthReviews.filter((review) => review.hasPhoto).length
    case 'primera_mesa':
    case 'diez_servicios':
    case 'cincuenta_mesas':
    case 'cien_reservas':
    case 'doscientas_mesas':
    case 'veterano_adelia':
      return context.lifetimeConfirmedCount ?? visits.length
    case 'primera_opinion':
    case 'diez_opiniones':
    case 'cincuenta_voces':
      return context.reviewCount
    case 'anfitrion_responde':
    case 'maestro_respuesta':
      return repliesTotal.length
    case 'media_cuatro':
      return context.reviewCount >= 5 && average >= 4 ? 4 : 0
    case 'media_brillante':
      return context.reviewCount >= 10 && average >= 4.5 ? 5 : 0
    case 'adelinas_100':
    case 'adelinas_500':
      return context.reviewAdelinas
    case 'foto_casa':
      return context.reviews.filter((review) => review.hasPhoto).length
    case 'grupo_festejo':
      return visits.some((item) => item.pax >= 10) ? 1 : 0
    case 'casa_del_barrio':
    case 'casa_ilustre':
    case 'emblema_fogon':
      return level
    default:
      return 0
  }
}

function missionCompleted(mission: CompanyMissionDef, current: number, context: CompanyMissionContext, level: number): boolean {
  if (mission.id === 'nota_casa_mes') return current >= 4
  if (mission.id === 'media_cuatro') {
    const average = context.reviewCount > 0 ? context.reviewRatingSum / context.reviewCount : 0
    return context.reviewCount >= 5 && average >= 4
  }
  if (mission.id === 'media_brillante') {
    const average = context.reviewCount > 0 ? context.reviewRatingSum / context.reviewCount : 0
    return context.reviewCount >= 10 && average >= 4.5
  }
  if (mission.id === 'casa_del_barrio' || mission.id === 'casa_ilustre' || mission.id === 'emblema_fogon') {
    return level >= mission.target
  }
  return current >= mission.target
}

function readState(value: Record<string, unknown> | undefined): CompanyGamificationState {
  const fallback = defaultCompanyGamificationState()
  if (!value) return fallback
  const strings = (input: unknown) => Array.isArray(input)
    ? input.filter((item): item is string => typeof item === 'string')
    : []
  return {
    xp: typeof value.xp === 'number' && Number.isFinite(value.xp) ? Math.max(0, Math.trunc(value.xp)) : 0,
    weekKey: typeof value.weekKey === 'string' ? value.weekKey : '',
    monthKey: typeof value.monthKey === 'string' ? value.monthKey : '',
    weeklyCompleted: strings(value.weeklyCompleted),
    monthlyCompleted: strings(value.monthlyCompleted),
    completedMissions: strings(value.completedMissions),
    awardedReservationXpIds: strings(value.awardedReservationXpIds).slice(-400),
    awardedReviewXpIds: strings(value.awardedReviewXpIds).slice(-400),
    awardedReplyXpIds: strings(value.awardedReplyXpIds).slice(-400),
    lastCelebratedLevel: typeof value.lastCelebratedLevel === 'number' ? value.lastCelebratedLevel : null,
  }
}

function awardIds(
  state: CompanyGamificationState,
  ids: string[],
  key: 'awardedReservationXpIds' | 'awardedReviewXpIds' | 'awardedReplyXpIds',
  xpEach: number,
): CompanyGamificationState {
  const awarded = new Set(state[key])
  const next = [...state[key]]
  let gain = 0
  for (const id of ids) {
    if (awarded.has(id)) continue
    awarded.add(id)
    next.push(id)
    gain += xpEach
  }
  if (gain === 0) return state
  return { ...state, xp: state.xp + gain, [key]: next.slice(-400) }
}

export function processCompanyGamification(
  raw: Record<string, unknown> | undefined,
  context: CompanyMissionContext,
): CompanyGamificationState {
  const now = context.now ?? new Date()
  const weekKey = getWeekKey(now)
  const monthKey = getMonthKey(now)
  let next = readState(raw)
  next = {
    ...next,
    weekKey,
    monthKey,
    weeklyCompleted: next.weekKey === weekKey ? next.weeklyCompleted : [],
    monthlyCompleted: next.monthKey === monthKey ? next.monthlyCompleted : [],
  }
  next = awardIds(next, confirmed(context.reservations).map((item) => item.id), 'awardedReservationXpIds', companyConfirmedXp())
  next = awardIds(next, context.reviews.map((item) => item.id), 'awardedReviewXpIds', companyReviewXp())
  next = awardIds(
    next,
    context.reviews.filter((item) => item.replyText.trim()).map((item) => item.id),
    'awardedReplyXpIds',
    companyReplyXp(),
  )

  const weeklyDone = new Set(next.weeklyCompleted)
  const monthlyDone = new Set(next.monthlyCompleted)
  const historicalDone = new Set(next.completedMissions)
  let xpGain = 0
  const levelNow = () => getCompanyLevelForXp(next.xp).level

  for (const mission of rotateWeekly(now)) {
    const current = missionCurrent(mission, context, levelNow())
    if (missionCompleted(mission, current, context, levelNow()) && !weeklyDone.has(mission.id)) {
      weeklyDone.add(mission.id)
      xpGain += mission.xp
    }
  }
  const weeklyCompleteCount = rotateWeekly(now).filter((mission) => {
    const current = missionCurrent(mission, context, levelNow())
    return weeklyDone.has(mission.id) || missionCompleted(mission, current, context, levelNow())
  }).length
  if (weeklyCompleteCount >= companyWeeklyBonusTarget() && !weeklyDone.has('weekly_bonus')) {
    weeklyDone.add('weekly_bonus')
    xpGain += companyWeeklyBonusXp()
  }
  for (const mission of rotateMonthly(now)) {
    const current = missionCurrent(mission, context, levelNow())
    if (missionCompleted(mission, current, context, levelNow()) && !monthlyDone.has(mission.id)) {
      monthlyDone.add(mission.id)
      xpGain += mission.xp
    }
  }
  next = {
    ...next,
    xp: next.xp + xpGain,
    weeklyCompleted: [...weeklyDone],
    monthlyCompleted: [...monthlyDone],
  }

  let historicalXp = 0
  for (const mission of companyMissions().filter((item) => item.cadence === 'historical')) {
    const current = missionCurrent(mission, context, getCompanyLevelForXp(next.xp).level)
    if (missionCompleted(mission, current, context, getCompanyLevelForXp(next.xp).level) && !historicalDone.has(mission.id)) {
      historicalDone.add(mission.id)
      historicalXp += mission.xp
    }
  }

  const xp = next.xp + historicalXp
  return {
    ...next,
    xp,
    completedMissions: [...historicalDone],
    lastCelebratedLevel: next.lastCelebratedLevel ?? getCompanyLevelForXp(xp).level,
  }
}

export { readState as readCompanyGamificationState }

export interface CompanyMissionProgressRow {
  mission: CompanyMissionDef
  current: number
  completed: boolean
  progress: number
}

export interface CompanyMissionProgressView {
  weekly: CompanyMissionProgressRow[]
  monthly: CompanyMissionProgressRow[]
  historical: CompanyMissionProgressRow[]
  weeklyBonus: { completedCount: number; bonusEarned: boolean; bonusXp: number; target: number }
  weekKey: string
  monthKey: string
}

/**
 * Cómo va cada reto, con los mismos datos y reglas que dan los XP (sin las reservas
 * del dueño ni las que no cuentan). Antes la pantalla lo calculaba aparte con todas las
 * reservas y la hora del móvil, y un reto podía salir «hecho» sin haberlo dado.
 */
export function companyMissionProgress(
  state: CompanyGamificationState,
  context: CompanyMissionContext,
): CompanyMissionProgressView {
  const now = context.now ?? new Date()
  const level = getCompanyLevelForXp(state.xp).level
  const row = (mission: CompanyMissionDef, done: Set<string>): CompanyMissionProgressRow => {
    const current = missionCurrent(mission, context, level)
    const completed = done.has(mission.id) || missionCompleted(mission, current, context, level)
    const shown = Math.round(Math.min(current, mission.target) * 10) / 10
    return {
      mission,
      current: completed ? mission.target : shown,
      completed,
      progress: completed ? 1 : mission.target > 0 ? Math.min(1, current / mission.target) : 0,
    }
  }
  const weekly = rotateWeekly(now).map((mission) => row(mission, new Set(state.weeklyCompleted)))
  const monthly = rotateMonthly(now).map((mission) => row(mission, new Set(state.monthlyCompleted)))
  const historical = companyMissions()
    .filter((item) => item.cadence === 'historical')
    .map((mission) => row(mission, new Set(state.completedMissions)))
  const completedCount = weekly.filter((item) => item.completed).length
  return {
    weekly,
    monthly,
    historical,
    weeklyBonus: {
      completedCount,
      bonusEarned: state.weeklyCompleted.includes('weekly_bonus') || completedCount >= companyWeeklyBonusTarget(),
      bonusXp: companyWeeklyBonusXp(),
      target: companyWeeklyBonusTarget(),
    },
    weekKey: getWeekKey(now),
    monthKey: getMonthKey(now),
  }
}
