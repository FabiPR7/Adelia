import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { getCompanyReviews } from '../services/companyReviews'
import { getCompanyPromotions } from '../services/promotions'
import { getReservationsByCompany } from '../services/firestore'
import { GAMIFICATION_RESERVATION_DAYS, recentDaysBounds } from '../services/firestoreQuery'
import { syncCompanyGamification, type CompanyMissionProgressPayload } from '../services/companyGamification'
import { defaultCompanyGamificationState } from '../types/companyGamification'
import type { CompanyGamificationState } from '../types/companyGamification'
import type { Reservation } from '../types'
import type { CompanyReview } from '../types/review'
import type { MissionProgress } from '../types/gamification'
import {
  buildCompanyMissionProgress,
  rotateCompanyMonthlyMissions,
  rotateCompanyWeeklyMissions,
} from '../utils/companyGamificationProgress'
import {
  COMPANY_HISTORICAL_MISSIONS,
  COMPANY_LEVELS,
  COMPANY_WEEKLY_BONUS_TARGET,
  COMPANY_WEEKLY_BONUS_XP,
  getCompanyLevelForXp,
  getCompanyLevelProgress,
  getCompanyXpToNext,
} from '../data/companyGamificationCatalog'
import { friendlyErrorMessage } from '../utils/friendlyError'

function toProgress(rows: CompanyMissionProgressPayload['weekly']): MissionProgress[] {
  return rows.map((row) => ({ mission: row.mission, current: row.current, completed: row.completed, progress: row.progress }))
}

/**
 * Retos y nivel del local en Compite. El progreso de cada reto lo calcula el servidor
 * (el mismo que da los XP, sin las reservas que no cuentan y con la hora de España).
 * Antes la pantalla lo recalculaba con todas sus reservas y la hora del móvil, y un reto
 * podía salir «hecho» sin haberlo dado; además se bajaba reservas y reseñas para ello.
 * Solo si el servidor no lo manda (panel de demostración) se calcula aquí.
 */
export function useCompanyGamification(enabled: boolean) {
  const { company } = useAuth()
  const companyId = company?.id ?? ''
  const [state, setState] = useState<CompanyGamificationState>(defaultCompanyGamificationState)
  const [serverProgress, setServerProgress] = useState<CompanyMissionProgressPayload | null>(null)
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [reviews, setReviews] = useState<CompanyReview[]>([])
  const [activePromotionCount, setActivePromotionCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!companyId || !enabled) {
      setLoading(false)
      return
    }

    setLoading(true)
    setError(null)
    try {
      const synced = await syncCompanyGamification()
      setState(synced.state)
      if (synced.missionProgress) {
        setServerProgress(synced.missionProgress)
        return
      }
      setServerProgress(null)
      const range = recentDaysBounds(GAMIFICATION_RESERVATION_DAYS)
      const [nextReservations, nextReviews, promotions] = await Promise.all([
        getReservationsByCompany(companyId, { from: range.start, to: range.end }),
        getCompanyReviews(companyId),
        getCompanyPromotions(companyId).catch(() => []),
      ])
      setReservations(nextReservations)
      setReviews(nextReviews)
      setActivePromotionCount(promotions.filter((item) => item.active).length)
    } catch (err) {
      setError(friendlyErrorMessage(err, 'No se pudo cargar Compite.'))
    } finally {
      setLoading(false)
    }
  }, [companyId, enabled])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const snapshot = useMemo(() => {
    const level = getCompanyLevelForXp(state.xp)
    const levelInfo = {
      state,
      level,
      xpToNext: getCompanyXpToNext(state.xp, level),
      levelProgress: getCompanyLevelProgress(state.xp, level),
      nextLevel: COMPANY_LEVELS.find((item) => item.level === level.level + 1) ?? null,
    }

    if (serverProgress) {
      return {
        ...levelInfo,
        weeklyProgress: toProgress(serverProgress.weekly),
        monthlyProgress: toProgress(serverProgress.monthly),
        historicalProgress: toProgress(serverProgress.historical),
        weeklyBonus: {
          completedCount: serverProgress.weeklyBonus.completedCount,
          bonusEarned: serverProgress.weeklyBonus.bonusEarned,
          bonusXp: serverProgress.weeklyBonus.bonusXp,
          target: serverProgress.weeklyBonus.target,
        },
      }
    }

    const context = {
      reservations,
      reviews,
      activePromotionCount,
      reviewAdelinas: company?.reviewAdelinas ?? 0,
      reviewCount: company?.reviewCount ?? reviews.length,
      reviewRatingSum: company?.reviewRatingSum ?? reviews.reduce((sum, review) => sum + review.rating, 0),
    }
    const weeklyProgress = buildCompanyMissionProgress(
      rotateCompanyWeeklyMissions(),
      context,
      new Set(state.weeklyCompleted),
      state.xp,
    )
    const monthlyProgress = buildCompanyMissionProgress(
      rotateCompanyMonthlyMissions(),
      context,
      new Set(state.monthlyCompleted),
      state.xp,
    )
    const historicalProgress = buildCompanyMissionProgress(
      COMPANY_HISTORICAL_MISSIONS,
      context,
      new Set(state.completedMissions),
      state.xp,
    )
    const completedCount = weeklyProgress.filter((item) => item.completed).length
    return {
      ...levelInfo,
      weeklyProgress,
      monthlyProgress,
      historicalProgress,
      weeklyBonus: {
        completedCount,
        bonusEarned: completedCount >= COMPANY_WEEKLY_BONUS_TARGET || state.weeklyCompleted.includes('weekly_bonus'),
        bonusXp: COMPANY_WEEKLY_BONUS_XP,
        target: COMPANY_WEEKLY_BONUS_TARGET,
      },
    }
  }, [activePromotionCount, company?.reviewAdelinas, company?.reviewCount, company?.reviewRatingSum, reservations, reviews, serverProgress, state])

  return {
    ...snapshot,
    loading,
    error,
    refresh,
  }
}
