import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useLocation } from 'react-router-dom'
import LevelUpCelebrationModal from '../components/LevelUpCelebrationModal'
import GamificationCelebrationToast from '../components/GamificationCelebrationToast'
import ItemReceiveCelebration from '../components/ItemReceiveCelebration'
import { useAuth } from './AuthContext'
import { useFavoriteRestaurants } from './FavoriteRestaurantsContext'
import { listPromotionClaims } from '../services/promotionClaims'
import { fetchRestaurantIndexByIds } from '../services/restaurantIndex'
import {
  acknowledgeCelebrations,
  getCustomerReservationLists,
  recordPromotionClaim,
  recordTimeLimitedPromotionClaim,
  recordStandardPromotionClaim,
  applyInventoryReservationToken,
  useInventoryItem,
  claimSeasonInventoryPack,
  registerPromotionConsumption,
  fetchCustomerConsumptions,
  type RegisterConsumptionInput,
} from '../services/firestore'
import { fetchPublicPromotions, type PublicPromotion } from '../services/publicPromotions'
import { useCustomerGamification } from '../hooks/useCustomerGamification'
import { useLevelUpCelebration } from '../hooks/useLevelUpCelebration'
import { useGamificationCelebrations } from '../hooks/useGamificationCelebrations'
import { useItemReceiveCelebration } from '../hooks/useItemReceiveCelebration'
import { useCustomerNotifications } from '../hooks/useCustomerNotifications'
import { getGamificationLevelByNumber } from '../data/gamificationLevels'
import type { Reservation } from '../types'
import type { ClaimedPromotionRecord } from '../types/gamification'
import type { PublicDiscoveryRestaurant } from '../utils/publicDiscovery'
import { buildVerifiedReservationCounts, getMonthKey, getWeekKey } from '../utils/gamificationProgress'
import { mergeTokenCredits, seasonPackGrantKey, type InventoryGrant } from '../data/inventoryItems'
import { buildPendingReservationCounts } from '../utils/promotionReservationProgress'
import { resolvePromotionHighlight } from '../utils/promotionOffer'
import { isCustomerPromoLocked, PROMO_LOCK_CLAIM_MESSAGE } from '../data/cancellationPenalties'
import { mergeDemoReservationCounts } from '../data/demoNearbyPromotions'
import type { CompanyLadderRuntime } from '../utils/promotionReservationProgress'
import type { CustomerGamificationView } from '../hooks/useCustomerGamification'
import type { LevelUpStep } from '../hooks/useLevelUpCelebration'
import type { CustomerVerifiedConsumption } from '../types/verifiedConsumption'
import {
  mergeCelebrationReceipts,
  missionReceiptsForProgress,
  missionReceiptsToMigrate,
  readCelebrationReceipts,
  writeCelebrationReceipts,
  type CelebrationEvent,
} from '../utils/gamificationCelebration'

interface CustomerGamificationContextValue extends CustomerGamificationView {
  previewLevelUpCelebration: () => void
  loading: boolean
  /** Las que cuentan para misiones y XP. */
  reservations: Reservation[]
  /** Las que se muestran en "Mis reservas". */
  displayReservations: Reservation[]
  consumptions: CustomerVerifiedConsumption[]
  restaurants: PublicDiscoveryRestaurant[]
  verifiedReservationCounts: Record<string, number>
  pendingReservationCounts: Record<string, number>
  ladderRuntime: CompanyLadderRuntime
  claimedPromotions: ClaimedPromotionRecord[]
  celebrations: {
    activeEvent: CelebrationEvent | null
    dismissActive: () => void
    rankJustImproved: boolean
    levelJustUp: boolean
  }
  claimPromotion: (
    promotion: PublicPromotion,
    companyLadderPromotions: PublicPromotion[],
    pin: string,
  ) => Promise<void>
  claimTimeLimitedPromotion: (
    promotion: PublicPromotion,
    reservationId: string,
  ) => Promise<void>
  claimStandardPromotion: (promotion: PublicPromotion, pin: string) => Promise<void>
  applyReservationToken: (itemId: string, companyId: string) => Promise<{
    visits: number
    coverCents: number
    remainderCents: number
    requiredCents: number
  }>
  registerPromotionConsumption: (
    companyId: string,
    payload: RegisterConsumptionInput,
    promotionId?: string,
  ) => Promise<void>
  useOwnedInventoryItem: (itemId: string) => Promise<string>
  claimSeasonPack: (pack: 'weekly_bonus' | 'weekly_clear' | 'monthly_clear') => Promise<void>
  enqueueItemGrants: (grants: InventoryGrant[], grantKey: string) => void
  refreshGamificationData: (options?: { silent?: boolean; maxAgeMs?: number }) => Promise<void>
}

const CustomerGamificationContext = createContext<CustomerGamificationContextValue | null>(null)

export function CustomerGamificationProvider({ children }: { children: ReactNode }) {
  const { user, profile, refreshProfile, patchProfileGamification, catalogReady } = useAuth()
  const { pathname } = useLocation()
  const isCustomer = profile?.role === 'customer'
  const inCustomerApp = pathname.startsWith('/app')
  const [restaurants, setRestaurants] = useState<PublicDiscoveryRestaurant[]>([])
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [displayReservations, setDisplayReservations] = useState<Reservation[]>([])
  const [consumptions, setConsumptions] = useState<CustomerVerifiedConsumption[]>([])
  const [promotionCompanyIds, setPromotionCompanyIds] = useState<Set<string>>(new Set())
  const [storedClaims, setStoredClaims] = useState<ClaimedPromotionRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [previewStep, setPreviewStep] = useState<LevelUpStep | null>(null)
  const [celebrationReady, setCelebrationReady] = useState(false)
  const lastRewardNotificationRef = useRef('')
  const catchUpKeyRef = useRef('')
  const evaluatedTickAtLoadRef = useRef<number | null>(null)
  const enqueueItemGrantBatchesRef = useRef<
    ((batches: Array<{ grantKey: string; grants: InventoryGrant[] }>) => void) | null
  >(null)

  // Momento de la última carga completa (reservas, consumos, premios, promos).
  const lastGamificationFetchRef = useRef(0)

  const refreshGamificationData = useCallback(async (options?: {
    silent?: boolean
    /** Si los datos tienen menos de esto (ms), no se vuelven a pedir (ahorra lecturas). */
    maxAgeMs?: number
  }) => {
    if (!isCustomer || !inCustomerApp || !profile?.email) {
      setLoading(false)
      return
    }

    if (options?.maxAgeMs && Date.now() - lastGamificationFetchRef.current < options.maxAgeMs) {
      return
    }
    lastGamificationFetchRef.current = Date.now()

    if (!options?.silent) {
      setLoading(true)
    }

    try {
      const [reservationLists, consumptionData, claims, publicPromotions] = await Promise.all([
        getCustomerReservationLists(profile.email, user?.uid),
        fetchCustomerConsumptions().catch(() => [] as CustomerVerifiedConsumption[]),
        user?.uid ? listPromotionClaims(user.uid) : Promise.resolve([]),
        fetchPublicPromotions().catch(() => [] as PublicPromotion[]),
      ])
      const restaurantData = await fetchRestaurantIndexByIds(
        [
          ...reservationLists.all.map((reservation) => reservation.companyId),
          ...consumptionData.map((consumption) => consumption.companyId),
        ],
      )

      setRestaurants(restaurantData)
      setReservations(reservationLists.forMissions)
      setDisplayReservations(reservationLists.all)
      setConsumptions(consumptionData)
      setPromotionCompanyIds(new Set(publicPromotions.map((promotion) => promotion.companyId).filter(Boolean)))
      setStoredClaims(claims)
    } catch (error) {
      console.error('No se pudieron cargar los datos del cliente:', error)
    } finally {
      if (!options?.silent) {
        setLoading(false)
      }
    }
  }, [inCustomerApp, isCustomer, profile?.email, user?.uid])

  useEffect(() => {
    void refreshGamificationData()
  }, [refreshGamificationData])

  const { favoriteSlugs } = useFavoriteRestaurants()

  const gamification = useCustomerGamification({
    reservations,
    consumptions,
    favoriteSlugs,
    restaurants,
    promotionCompanyIds,
    enabled: isCustomer && inCustomerApp && !loading,
    onNewItemGrantBatches: (batches) => {
      enqueueItemGrantBatchesRef.current?.(batches)
    },
  })

  const hydrated = Boolean(isCustomer && inCustomerApp && user?.uid && profile)
  const weekKey = gamification.state.weekKey || getWeekKey()
  const monthKey = gamification.state.monthKey || getMonthKey()

  useEffect(() => {
    if (!hydrated || !user?.uid || !profile) {
      setCelebrationReady(false)
      catchUpKeyRef.current = ''
      evaluatedTickAtLoadRef.current = null
      return
    }

    if (loading) {
      if (evaluatedTickAtLoadRef.current === null) {
        evaluatedTickAtLoadRef.current = gamification.evaluatedTick
      }
      return
    }

    if (!catalogReady) {
      return
    }

    if (evaluatedTickAtLoadRef.current === null) {
      evaluatedTickAtLoadRef.current = gamification.evaluatedTick
    }

    if (gamification.evaluatedTick <= evaluatedTickAtLoadRef.current) {
      return
    }

    if (celebrationReady) {
      return
    }

    const progress = {
      weeklyCompleted: gamification.state.weeklyCompleted,
      monthlyCompleted: gamification.state.monthlyCompleted,
      completedMissions: gamification.state.completedMissions,
    }
    const receipts = missionReceiptsForProgress(progress, weekKey, monthKey)
    const migrateKeys = missionReceiptsToMigrate(
      progress,
      gamification.state.celebratedMissionIds,
      weekKey,
      monthKey,
    )
    const lastLevel = Math.max(
      gamification.state.lastCelebratedLevel ?? 0,
      user?.uid ? readCelebrationReceipts(user.uid).lastCelebratedLevel : 0,
    )
    const celebrated = gamification.state.celebratedMissionIds
    const currentLevel = gamification.level.level
    const needsLevelCatchUp = lastLevel < currentLevel
    const needsMissionBootstrap = !gamification.state.celebrationsBootstrapped
      || (celebrated.length === 0 && receipts.length > 0)
    const missionIds = [...new Set([
      ...celebrated,
      ...migrateKeys,
      ...(needsMissionBootstrap ? receipts : []),
    ])]
    const needsCatchUp = needsLevelCatchUp || needsMissionBootstrap || migrateKeys.length > 0

    if (needsCatchUp) {
      const level = Math.max(lastLevel, currentLevel)
      const catchUpKey = `${user.uid}:${level}:${missionIds.join(',')}`
      if (catchUpKeyRef.current !== catchUpKey) {
        catchUpKeyRef.current = catchUpKey
        patchProfileGamification({
          lastCelebratedLevel: level,
          celebratedMissionIds: missionIds,
          celebrationsBootstrapped: true,
        })
        writeCelebrationReceipts(user.uid, mergeCelebrationReceipts(readCelebrationReceipts(user.uid), {
          bootstrapped: true,
          lastCelebratedLevel: level,
          missionIds,
        }))
        void acknowledgeCelebrations({
          level,
          missionIds,
          bootstrapped: true,
        })
      }
      return
    }

    setCelebrationReady(true)
  }, [
    catalogReady,
    celebrationReady,
    gamification.evaluatedTick,
    gamification.level.level,
    gamification.state.celebratedMissionIds,
    gamification.state.celebrationsBootstrapped,
    gamification.state.completedMissions,
    gamification.state.lastCelebratedLevel,
    gamification.state.monthlyCompleted,
    gamification.state.weeklyCompleted,
    hydrated,
    loading,
    monthKey,
    patchProfileGamification,
    profile,
    user?.uid,
    weekKey,
  ])

  const persistMissionReceipts = useCallback((payload: {
    missionIds: string[]
    bootstrapped: boolean
  }) => {
    const missionIds = [...new Set([
      ...gamification.state.celebratedMissionIds,
      ...payload.missionIds,
    ])]
    patchProfileGamification({
      celebratedMissionIds: missionIds,
      celebrationsBootstrapped: payload.bootstrapped,
    })
    void acknowledgeCelebrations({
      missionIds,
      bootstrapped: payload.bootstrapped,
    })
  }, [gamification.state.celebratedMissionIds, patchProfileGamification])

  const persistLevelReceipt = useCallback((level: number, missionIds: string[]) => {
    patchProfileGamification({
      lastCelebratedLevel: level,
      celebratedMissionIds: missionIds,
      celebrationsBootstrapped: true,
    })
    if (user?.uid) {
      writeCelebrationReceipts(user.uid, mergeCelebrationReceipts(readCelebrationReceipts(user.uid), {
        bootstrapped: true,
        lastCelebratedLevel: level,
        missionIds,
      }))
    }
    void acknowledgeCelebrations({
      level,
      missionIds,
      bootstrapped: true,
    })
  }, [patchProfileGamification, user?.uid])

  const levelUpCelebration = useLevelUpCelebration({
    userId: user?.uid,
    gamification: gamification.state,
    currentLevel: gamification.level.level,
    enabled: isCustomer && inCustomerApp,
    ready: celebrationReady,
    refreshProfile,
    onAcknowledgedLevel: persistLevelReceipt,
  })

  const activeLevelUpStep = previewStep ?? levelUpCelebration.activeStep

  const itemReceiveCelebration = useItemReceiveCelebration({
    userId: user?.uid,
    enabled: isCustomer && inCustomerApp,
    ready: celebrationReady,
    paused: Boolean(activeLevelUpStep),
    grantedItemKeys: gamification.state.grantedItemKeys,
  })

  enqueueItemGrantBatchesRef.current = itemReceiveCelebration.enqueueGrantBatch

  const celebrations = useGamificationCelebrations({
    userId: user?.uid,
    weeklyCompleted: gamification.state.weeklyCompleted,
    monthlyCompleted: gamification.state.monthlyCompleted,
    completedMissions: gamification.state.completedMissions,
    celebratedMissionIds: gamification.state.celebratedMissionIds,
    weekKey,
    monthKey,
    enabled: isCustomer && inCustomerApp,
    ready: celebrationReady,
    paused: Boolean(activeLevelUpStep) || itemReceiveCelebration.hasItemReceiveCelebration,
    onPersistReceipts: persistMissionReceipts,
  })

  const { unreadNotifications } = useCustomerNotifications(inCustomerApp && isCustomer)

  useEffect(() => {
    if (!isCustomer) {
      return
    }

    const trigger = unreadNotifications.find((notification) => (
      notification.type === 'reservation_confirmed'
      || notification.type === 'reservation_received'
      || notification.type === 'promotion_claimed'
    ))

    if (!trigger || lastRewardNotificationRef.current === trigger.id) {
      return
    }

    lastRewardNotificationRef.current = trigger.id
    void refreshProfile().then(() => refreshGamificationData({ silent: true }))
  }, [isCustomer, refreshGamificationData, refreshProfile, unreadNotifications])

  const previewLevelUpCelebration = useCallback(() => {
    const current = Math.min(12, Math.max(1, gamification.level.level))
    setPreviewStep({
      fromLevel: Math.max(1, current - 1),
      toLevel: current,
    })
  }, [gamification.level.level])

  const cyclePreviewLevel = useCallback((delta: -1 | 1) => {
    setPreviewStep((current) => {
      const base = current?.toLevel ?? Math.min(12, Math.max(1, gamification.level.level))
      const next = ((base - 1 + delta + 12) % 12) + 1
      return {
        fromLevel: Math.max(1, next - 1),
        toLevel: next,
      }
    })
  }, [gamification.level.level])

  useEffect(() => {
    if (profile?.role !== 'customer') {
      return
    }

    const params = new URLSearchParams(window.location.search)
    if (params.get('previewLevelUp') !== '1') {
      return
    }

    previewLevelUpCelebration()

    params.delete('previewLevelUp')
    const nextSearch = params.toString()
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`
    window.history.replaceState({}, '', nextUrl)
  }, [previewLevelUpCelebration, profile?.role])

  const handleLevelUpDismiss = useCallback(async () => {
    if (previewStep) {
      setPreviewStep(null)
      return
    }

    await levelUpCelebration.dismissActive()
  }, [levelUpCelebration, previewStep])

  // El mapa de premios cuenta todas las reservas del cliente (cuenta y correo),
  // igual que el servidor al canjear. Las misiones siguen usando `reservations`.
  const verifiedReservationCounts = useMemo(() => {
    const counts = buildVerifiedReservationCounts(displayReservations)
    const withCredits = mergeTokenCredits(
      counts,
      gamification.state.tokenCreditsByCompany,
    )
    return import.meta.env.DEV ? mergeDemoReservationCounts(withCredits) : withCredits
  }, [displayReservations, gamification.state.tokenCreditsByCompany])

  const pendingReservationCounts = useMemo(
    () => buildPendingReservationCounts(displayReservations),
    [displayReservations],
  )

  const claimedPromotions = storedClaims.length > 0
    ? storedClaims
    : profile?.gamification.claimedPromotions ?? []

  const ladderRuntime = useMemo(
    (): CompanyLadderRuntime => ({
      ladderBaselinesByCompany: profile?.gamification.ladderBaselinesByCompany ?? {},
      activeLadderPromotionByCompany: profile?.gamification.activeLadderPromotionByCompany ?? {},
      ladderCompletionsByCompany: profile?.gamification.ladderCompletionsByCompany ?? {},
    }),
    [
      profile?.gamification.ladderBaselinesByCompany,
      profile?.gamification.activeLadderPromotionByCompany,
      profile?.gamification.ladderCompletionsByCompany,
    ],
  )

  const claimPromotion = useCallback(async (
    promotion: PublicPromotion,
    companyLadderPromotions: PublicPromotion[],
    pin: string,
  ) => {
    if (!user || !profile) {
      return
    }

    if (isCustomerPromoLocked(profile)) {
      throw new Error(PROMO_LOCK_CLAIM_MESSAGE)
    }

    const confirmedCountAtCompany = verifiedReservationCounts[promotion.companyId] ?? 0

    const claim: ClaimedPromotionRecord = {
      promotionId: promotion.id,
      companyId: promotion.companyId,
      companyName: promotion.companyName,
      companySlug: promotion.companySlug,
      title: promotion.title,
      prizeLabel: resolvePromotionHighlight(promotion, 0),
      claimedAt: new Date().toISOString(),
      description: promotion.description,
      detail: promotion.detail,
      photoUrl: promotion.photoUrl,
      companyPhotoUrl: promotion.companyPhotoUrl,
      promotionType: 'reservation_ladder',
    }

    await recordPromotionClaim(
      user.uid,
      claim,
      profile.gamification,
      confirmedCountAtCompany,
      companyLadderPromotions,
      pin,
    )
    await refreshProfile()
    void refreshGamificationData({ silent: true })
  }, [profile, refreshGamificationData, refreshProfile, user, verifiedReservationCounts])

  const claimTimeLimitedPromotion = useCallback(async (
    promotion: PublicPromotion,
    reservationId: string,
  ) => {
    if (!user || !profile) {
      return
    }

    if (isCustomerPromoLocked(profile)) {
      throw new Error(PROMO_LOCK_CLAIM_MESSAGE)
    }

    const alreadyClaimed = claimedPromotions.some(
      (record) => record.reservationId === reservationId,
    )
    if (alreadyClaimed) {
      return
    }

    const claim: ClaimedPromotionRecord = {
      promotionId: promotion.id,
      companyId: promotion.companyId,
      companyName: promotion.companyName,
      companySlug: promotion.companySlug,
      title: promotion.title,
      prizeLabel: resolvePromotionHighlight(promotion, 0),
      claimedAt: new Date().toISOString(),
      description: promotion.description,
      detail: promotion.detail,
      photoUrl: promotion.photoUrl,
      companyPhotoUrl: promotion.companyPhotoUrl,
      promotionType: 'time_limited',
      reservationId,
    }

    await recordTimeLimitedPromotionClaim(user.uid, claim, profile.gamification)
    await refreshProfile()
    void refreshGamificationData({ silent: true })
  }, [claimedPromotions, profile, refreshGamificationData, refreshProfile, user])

  const claimStandardPromotion = useCallback(async (promotion: PublicPromotion, pin: string) => {
    if (!user || !profile) {
      return
    }
    if (isCustomerPromoLocked(profile)) {
      throw new Error(PROMO_LOCK_CLAIM_MESSAGE)
    }
    await recordStandardPromotionClaim(promotion.companyId, promotion.id, pin)
    await refreshProfile()
    void refreshGamificationData({ silent: true })
  }, [profile, refreshGamificationData, refreshProfile, user])

  const applyReservationToken = useCallback(async (itemId: string, companyId: string) => {
    if (!user || !profile) {
      throw new Error('Debes iniciar sesión como cliente.')
    }
    if (isCustomerPromoLocked(profile)) {
      throw new Error(PROMO_LOCK_CLAIM_MESSAGE)
    }
    const result = await applyInventoryReservationToken(itemId, companyId)
    patchProfileGamification({
      inventory: result.inventory,
      tokenCreditsByCompany: result.tokenCreditsByCompany,
      pendingTokenSpend: result.pendingTokenSpend,
    })
    await refreshProfile()
    void refreshGamificationData({ silent: true })
    return result
  }, [patchProfileGamification, profile, refreshGamificationData, refreshProfile, user])

  const registerPromotionConsumptionVisit = useCallback(async (
    companyId: string,
    payload: RegisterConsumptionInput,
    promotionId?: string,
  ) => {
    if (!user || !profile) {
      throw new Error('Debes iniciar sesión como cliente.')
    }
    const result = await registerPromotionConsumption(companyId, payload, promotionId)
    patchProfileGamification({
      tokenCreditsByCompany: result.tokenCreditsByCompany,
    })
    await refreshProfile()
    await refreshGamificationData({ silent: true })
  }, [patchProfileGamification, profile, refreshGamificationData, refreshProfile, user])

  const useOwnedInventoryItem = useCallback(async (itemId: string) => {
    if (!user || !profile) {
      throw new Error('Debes iniciar sesión como cliente.')
    }
    const result = await useInventoryItem(itemId)
    patchProfileGamification({
      inventory: result.inventory,
      xp: result.xp,
      cancellationStrikeCount: result.cancellationStrikeCount,
      promoLocked: result.promoLocked,
    })
    await refreshProfile()
    void refreshGamificationData({ silent: true })
    return result.message
  }, [patchProfileGamification, profile, refreshGamificationData, refreshProfile, user])

  const claimSeasonPack = useCallback(async (pack: 'weekly_bonus' | 'weekly_clear' | 'monthly_clear') => {
    if (!user || !profile) {
      throw new Error('Debes iniciar sesión como cliente.')
    }
    const result = await claimSeasonInventoryPack(pack)
    patchProfileGamification({
      inventory: result.inventory,
      grantedItemKeys: result.grantedItemKeys,
    })
    const grantKey = seasonPackGrantKey(
      pack,
      gamification.state.weekKey || getWeekKey(),
      gamification.state.monthKey || getMonthKey(),
    )
    itemReceiveCelebration.enqueueGrants(result.grants, grantKey)
    await refreshProfile()
    void refreshGamificationData({ silent: true })
  }, [
    gamification.state.monthKey,
    gamification.state.weekKey,
    itemReceiveCelebration.enqueueGrants,
    patchProfileGamification,
    profile,
    refreshGamificationData,
    refreshProfile,
    user,
  ])

  const value = useMemo(
    (): CustomerGamificationContextValue => ({
      ...gamification,
      loading,
      reservations,
      displayReservations,
      consumptions,
      restaurants,
      verifiedReservationCounts,
      pendingReservationCounts,
      ladderRuntime,
      claimedPromotions,
      claimPromotion,
      claimTimeLimitedPromotion,
      claimStandardPromotion,
      applyReservationToken,
      registerPromotionConsumption: registerPromotionConsumptionVisit,
      useOwnedInventoryItem,
      claimSeasonPack,
      enqueueItemGrants: itemReceiveCelebration.enqueueGrants,
      refreshGamificationData,
      previewLevelUpCelebration,
      celebrations: {
        activeEvent: celebrations.activeEvent,
        dismissActive: celebrations.dismissActive,
        rankJustImproved: celebrations.rankJustImproved,
        levelJustUp: celebrations.levelJustUp,
      },
    }),
    [
      gamification,
      loading,
      reservations,
      displayReservations,
      consumptions,
      restaurants,
      verifiedReservationCounts,
      pendingReservationCounts,
      ladderRuntime,
      claimedPromotions,
      claimPromotion,
      claimTimeLimitedPromotion,
      claimStandardPromotion,
      applyReservationToken,
      registerPromotionConsumptionVisit,
      useOwnedInventoryItem,
      claimSeasonPack,
      itemReceiveCelebration.enqueueGrants,
      refreshGamificationData,
      previewLevelUpCelebration,
      celebrations.activeEvent,
      celebrations.dismissActive,
      celebrations.rankJustImproved,
      celebrations.levelJustUp,
    ],
  )

  return (
    <CustomerGamificationContext.Provider value={value}>
      <LevelUpCelebrationModal
        step={activeLevelUpStep}
        displayName={profile?.displayName ?? 'Tu perfil'}
        handle={profile?.username ? `@${profile.username}` : undefined}
        photoUrl={profile?.photoUrl || undefined}
        xp={
          previewStep
            ? Math.max(
              gamification.state.xp,
              getGamificationLevelByNumber(previewStep.toLevel).minXp,
            )
            : gamification.state.xp
        }
        preview={Boolean(previewStep)}
        onPreviewCycle={cyclePreviewLevel}
        onDismiss={() => void handleLevelUpDismiss()}
        dismissing={!previewStep && levelUpCelebration.acknowledging}
      />
      <ItemReceiveCelebration
        open={Boolean(itemReceiveCelebration.activePlay)}
        itemId={itemReceiveCelebration.activePlay?.itemId ?? 'mesa_1'}
        quantity={1}
        title="¡Nueva carta!"
        onDismiss={itemReceiveCelebration.dismissActive}
      />
      <GamificationCelebrationToast
        event={
          activeLevelUpStep || itemReceiveCelebration.hasItemReceiveCelebration
            ? null
            : celebrations.activeEvent
        }
        onDismiss={celebrations.dismissActive}
      />
      {children}
    </CustomerGamificationContext.Provider>
  )
}

export function useCustomerGamificationContext(): CustomerGamificationContextValue {
  const context = useContext(CustomerGamificationContext)

  if (!context) {
    throw new Error('useCustomerGamificationContext must be used within CustomerGamificationProvider')
  }

  return context
}
