import { Link } from 'react-router-dom'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import CustomerReservationCard from '../../components/CustomerReservationCard'
import MissionNudgeCard from '../../components/MissionNudgeCard'
import CustomerConsumptionCard from '../../components/CustomerConsumptionCard'
import CustomerReviewModal, { type CustomerReviewSubmitInput } from '../../components/CustomerReviewModal'
import MinimumSpendVerificationModal from '../../components/reservations/MinimumSpendVerificationModal'
import ReservationInvitesModal from '../../components/ReservationInvitesModal'
import PromoVisitCompleteModal from '../../components/promotions/PromoVisitCompleteModal'
import SupportMessageModal from '../../components/SupportMessageModal'
import InviteFriendsModal from '../../components/booking/InviteFriendsModal'
import { canCustomerVerifyMinimumSpend } from '../../utils/minimumSpendVerification'
import { pendingTokenSpendForCompany, REVIEW_BOOST_ITEM_ID, inventoryQuantity } from '../../data/inventoryItems'
import { useAuth } from '../../context/AuthContext'
import { useCustomerProductTourOptional } from '../../context/CustomerProductTourContext'
import { useCustomerGamificationContext } from '../../context/CustomerGamificationContext'
import { useReservationChallengeContext } from '../../context/ReservationChallengeContext'
import { getPublicCompanyMenuNodes } from '../../services/companyMenu'
import { fetchPublicPromotions, fetchPublicPromotionsBySlug, type PublicPromotion } from '../../services/publicPromotions'
import { listMyReviews } from '../../services/userReviews'
import { fetchPublicDiscoveryRestaurants, mergeDiscoveryRestaurants } from '../../services/publicDiscovery'
import { companyAllowsWalkInConsumption } from '../../data/companyReservationMode'
import {
  deleteCustomerReview,
  getCustomerReviewForCompany,
  submitCustomerReview,
  updateCustomerReview,
} from '../../services/companyReviews'
import {
  acceptReservationInvite,
  fetchReservationInvitesState,
  rejectReservationInvite,
} from '../../services/customerReservationInvites'
import type { Reservation } from '../../types'
import type { ReservationInvite } from '../../types/reservationInvites'
import type { CompanyReview } from '../../types/review'
import type { MenuNode } from '../../types/company'
import type { VerifyMinimumSpendResult } from '../../services/minimumSpendApi'
import type { PublicDiscoveryRestaurant } from '../../utils/publicDiscovery'
import type { RegisterConsumptionInput } from '../../services/firestore'
import styles from './CustomerReservationsTab.module.css'
import { friendlyErrorMessage } from '../../utils/friendlyError'

type ReservationTab = 'upcoming' | 'past'
type PageSection = 'reservations' | 'consumption'

type PlanItem =
  | { kind: 'owned'; reservation: Reservation; startTime: Date }
  | { kind: 'guest'; invite: ReservationInvite; reservation: Reservation; startTime: Date }

function reservationFromInvite(invite: ReservationInvite): Reservation {
  const startTime = new Date(invite.startTime)
  return {
    id: `guest-${invite.id}`,
    companyId: invite.companyId,
    tableId: '',
    clientName: invite.fromDisplayName,
    clientEmail: '',
    clientPhone: '',
    pax: invite.pax,
    notes: '',
    startTime,
    endTime: startTime,
    status: invite.reservationStatus,
    cancelToken: '',
    createdAt: new Date(invite.createdAt),
  }
}

function restaurantFromInvite(
  invite: ReservationInvite,
  restaurantById: Record<string, PublicDiscoveryRestaurant>,
): PublicDiscoveryRestaurant {
  return restaurantById[invite.companyId] ?? {
    id: invite.companyId,
    name: invite.companyName,
    slug: invite.companySlug,
    location: '',
    municipality: '',
    country: '',
    latitude: null,
    longitude: null,
    photoUrl: invite.companyPhotoUrl,
    characteristics: [],
    venueTypes: [],
    amenities: [],
    priceRange: '',
    searchText: invite.companyName,
    reviewCount: 0,
    reviewRatingSum: 0,
    reviewAdelinas: 0,
  }
}

/** Invitaciones: no traen la hora de fin; se cuenta como la duración habitual. */
const INVITE_ASSUMED_MINUTES = 120

function normalizeSearch(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

/**
 * «Por ir» hasta que la reserva acaba (antes, en cuanto empezaba pasaba a «Pasadas»
 * aunque estuvieras sentado a la mesa).
 */
function splitPlanItems(owned: Reservation[], accepted: ReservationInvite[]) {
  const now = Date.now()
  const upcoming: PlanItem[] = []
  const past: PlanItem[] = []

  for (const reservation of owned) {
    const item: PlanItem = { kind: 'owned', reservation, startTime: reservation.startTime }
    const endsAt = Math.max(reservation.endTime?.getTime?.() ?? 0, reservation.startTime.getTime())
    if (reservation.status !== 'cancelled' && reservation.noShow !== true && endsAt > now) {
      upcoming.push(item)
    } else {
      past.push(item)
    }
  }

  for (const invite of accepted) {
    const reservation = reservationFromInvite(invite)
    const item: PlanItem = { kind: 'guest', invite, reservation, startTime: reservation.startTime }
    if (invite.reservationStatus !== 'cancelled' && reservation.startTime.getTime() + INVITE_ASSUMED_MINUTES * 60_000 > now) {
      upcoming.push(item)
    } else {
      past.push(item)
    }
  }

  upcoming.sort((a, b) => a.startTime.getTime() - b.startTime.getTime())
  past.sort((a, b) => b.startTime.getTime() - a.startTime.getTime())
  return { upcoming, past }
}

function CustomerReservationsTab() {
  const { user, profile, refreshProfile, patchProfileGamification } = useAuth()
  const productTour = useCustomerProductTourOptional()
  const {
    refreshGamificationData,
    state: gamificationState,
    displayReservations: loadedReservations,
    consumptions,
    restaurants: loadedRestaurants,
    loading: gamificationLoading,
    registerPromotionConsumption,
  } = useCustomerGamificationContext()
  const { challengeReservation, visibleChallenge, error: challengeError } = useReservationChallengeContext()
  const restaurants = loadedRestaurants
  const reservations = loadedReservations
  // Reseñas completas: solo se leen al abrir una (como la app). Para saber dónde ya
  // opinaste basta una petición al servidor (listMyReviews).
  const [reviewsByCompanyId, setReviewsByCompanyId] = useState<Record<string, CompanyReview>>({})
  const [reviewedCompanyIds, setReviewedCompanyIds] = useState<Set<string>>(() => new Set())
  const [tab, setTab] = useState<ReservationTab>('upcoming')
  const [loading, setLoading] = useState(true)
  const [verifyReservation, setVerifyReservation] = useState<Reservation | null>(null)
  const [reviewReservation, setReviewReservation] = useState<Reservation | null>(null)
  const [reportReservation, setReportReservation] = useState<Reservation | null>(null)
  const [inviteReservation, setInviteReservation] = useState<Reservation | null>(null)
  const [verifyMenuNodes, setVerifyMenuNodes] = useState<MenuNode[]>([])
  const [verifyMenuLoading, setVerifyMenuLoading] = useState(false)
  const [reviewMenuNodes, setReviewMenuNodes] = useState<MenuNode[]>([])
  const [reviewPromotions, setReviewPromotions] = useState<PublicPromotion[]>([])
  const [reviewCatalogLoading, setReviewCatalogLoading] = useState(false)
  const [promotionsById, setPromotionsById] = useState<Record<string, PublicPromotion>>({})
  const [pendingInvites, setPendingInvites] = useState<ReservationInvite[]>([])
  const [acceptedInvites, setAcceptedInvites] = useState<ReservationInvite[]>([])
  const [sentInvites, setSentInvites] = useState<ReservationInvite[]>([])
  const [inviteModalReservationId, setInviteModalReservationId] = useState<string | null>(null)
  const [inviteActionId, setInviteActionId] = useState<string | null>(null)
  const [inviteError, setInviteError] = useState<string | null>(null)
  const [reloadNonce, setReloadNonce] = useState(0)
  const [section, setSection] = useState<PageSection>('reservations')
  const consumptionsLoading = gamificationLoading
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerQuery, setPickerQuery] = useState('')
  const [catalogRestaurants, setCatalogRestaurants] = useState<PublicDiscoveryRestaurant[]>([])
  const [pickerError, setPickerError] = useState<string | null>(null)
  const [walkInRestaurant, setWalkInRestaurant] = useState<PublicDiscoveryRestaurant | null>(null)
  const [walkInPromotion, setWalkInPromotion] = useState<PublicPromotion | null>(null)
  const [walkInMenuNodes, setWalkInMenuNodes] = useState<MenuNode[]>([])
  const [walkInMenuLoading, setWalkInMenuLoading] = useState(false)
  const resolvedChallengeRef = useRef('')

  useEffect(() => {
    if (productTour?.stepId === 'reservas-tabs') {
      setSection('reservations')
      setPickerOpen(false)
      return
    }
    if (productTour?.stepId === 'reservas-consumo') {
      setSection('consumption')
      setPickerOpen(true)
    }
  }, [productTour?.stepId])

  const loadCustomerReviews = useCallback(async (
    _reservationRows: Reservation[],
    _customerUid: string,
  ) => {
    const rows = await listMyReviews()
    setReviewedCompanyIds(new Set(rows.map((row) => row.companyId)))
    // Se olvidan las reseñas abiertas: si cambiaste una, se vuelve a leer al abrirla.
    setReviewsByCompanyId({})
  }, [])

  // Solo se vuelve a pedir al servidor si cambian de verdad tus reservas (no cada
  // vez que el perfil o las listas se recrean con lo mismo).
  const reservationsDataKey = useMemo(() => JSON.stringify({
    reservations: loadedReservations.map((row) => `${row.id}:${row.status}:${row.promotionId ?? ''}:${row.companyId}`).sort(),
    restaurants: loadedRestaurants.map((item) => `${item.id}:${item.slug}`).sort(),
  }), [loadedReservations, loadedRestaurants])
  const latestRowsRef = useRef({ loadedReservations, loadedRestaurants })
  latestRowsRef.current = { loadedReservations, loadedRestaurants }
  const hasProfile = Boolean(profile)

  useEffect(() => {
    if (!hasProfile || !user) {
      return
    }

    let cancelled = false
    const { loadedReservations } = latestRowsRef.current

    void Promise.all([
      fetchReservationInvitesState().catch(() => ({
        pending: [] as ReservationInvite[],
        accepted: [] as ReservationInvite[],
        sent: [] as ReservationInvite[],
      })),
      // Una sola petición (la misma lista que usa Promos, guardada 1 minuto).
      loadedReservations.some((row) => row.promotionId)
        ? fetchPublicPromotions().catch(() => [] as PublicPromotion[])
        : Promise.resolve([] as PublicPromotion[]),
    ])
      .then(async ([inviteData, promotionGroups]) => {
        if (cancelled) {
          return
        }

        // Promos que no están en la lista general: se piden las de su local.
        const knownIds = new Set(promotionGroups.map((promotion) => promotion.id))
        const missingSlugs = [...new Set(
          loadedReservations
            .filter((row) => row.promotionId && !knownIds.has(row.promotionId))
            .map((row) => latestRowsRef.current.loadedRestaurants.find((item) => item.id === row.companyId)?.slug)
            .filter((slug): slug is string => Boolean(slug)),
        )].slice(0, 6)
        const extra = (await Promise.all(
          missingSlugs.map((slug) => fetchPublicPromotionsBySlug(slug).catch(() => [] as PublicPromotion[])),
        )).flat()
        if (cancelled) return
        setPromotionsById(Object.fromEntries(
          [...promotionGroups, ...extra].map((promotion) => [promotion.id, promotion]),
        ))
        setPendingInvites(inviteData.pending)
        setAcceptedInvites(inviteData.accepted)
        setSentInvites(inviteData.sent)
        await loadCustomerReviews(loadedReservations, user.uid)
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [hasProfile, user, loadCustomerReviews, reloadNonce, reservationsDataKey])

  useEffect(() => {
    if (!pickerOpen) {
      return
    }

    let cancelled = false
    void fetchPublicDiscoveryRestaurants()
      .then((items) => {
        if (!cancelled) {
          setCatalogRestaurants(items)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCatalogRestaurants([])
        }
      })

    return () => {
      cancelled = true
    }
  }, [pickerOpen])

  // Al escribir, se busca también en el servidor: el local puede no estar entre los cargados.
  useEffect(() => {
    const text = pickerQuery.trim()
    if (!pickerOpen || text.length < 3) {
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      void fetchPublicDiscoveryRestaurants({ q: text })
        .then((found) => {
          if (!cancelled) setCatalogRestaurants((current) => mergeDiscoveryRestaurants(current, found))
        })
        .catch(() => undefined)
    }, 350)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [pickerOpen, pickerQuery])

  useEffect(() => {
    if (visibleChallenge?.status !== 'resolved' || !visibleChallenge.id) {
      return
    }
    if (resolvedChallengeRef.current === visibleChallenge.id) {
      return
    }
    resolvedChallengeRef.current = visibleChallenge.id
    setReloadNonce((value) => value + 1)
    void refreshGamificationData({ silent: true })
  }, [refreshGamificationData, visibleChallenge?.id, visibleChallenge?.status])

  const handleChallenge = useCallback((invite: ReservationInvite) => {
    if (!invite.reservationId.trim()) {
      return
    }
    void challengeReservation(invite.reservationId).catch(() => undefined)
  }, [challengeReservation])

  const restaurantById = useMemo(
    () => Object.fromEntries(restaurants.map((restaurant) => [restaurant.id, restaurant])),
    [restaurants],
  )

  const pickerRestaurants = useMemo(() => {
    const byId = new Map<string, PublicDiscoveryRestaurant>()
    for (const restaurant of [...loadedRestaurants, ...catalogRestaurants]) {
      byId.set(restaurant.id, restaurant)
    }
    // Sin tildes: «logrono» encuentra «Logroño».
    const query = normalizeSearch(pickerQuery.trim())
    return [...byId.values()]
      // Las fichas sin reclamar no tienen panel ni PIN: ahí no se puede registrar nada.
      .filter((restaurant) => !restaurant.unclaimed)
      .filter((restaurant) => {
        if (!query) {
          return true
        }
        return normalizeSearch(restaurant.name).includes(query)
          || normalizeSearch(restaurant.searchText).includes(query)
      })
      .sort((left, right) => left.name.localeCompare(right.name, 'es'))
  }, [catalogRestaurants, loadedRestaurants, pickerQuery])

  const { upcoming, past } = useMemo(
    () => splitPlanItems(reservations, acceptedInvites),
    [reservations, acceptedInvites],
  )

  const sentInvitesByReservation = useMemo(() => {
    const grouped: Record<string, ReservationInvite[]> = {}
    for (const invite of sentInvites) {
      const list = grouped[invite.reservationId] ?? []
      list.push(invite)
      grouped[invite.reservationId] = list
    }
    return grouped
  }, [sentInvites])

  const visible = tab === 'upcoming' ? upcoming : past
  const nextItem = upcoming[0]
  const modalInvites = inviteModalReservationId
    ? sentInvitesByReservation[inviteModalReservationId] ?? []
    : []

  const handleInviteDecision = async (inviteId: string, decision: 'accept' | 'reject') => {
    setInviteActionId(inviteId)
    setInviteError(null)
    try {
      const invite = decision === 'accept'
        ? await acceptReservationInvite(inviteId)
        : await rejectReservationInvite(inviteId)
      setPendingInvites((current) => current.filter((item) => item.id !== inviteId))
      if (decision === 'accept') {
        setAcceptedInvites((current) => [invite, ...current.filter((item) => item.id !== invite.id)])
      }
    } catch (error) {
      setInviteError(friendlyErrorMessage(error, 'No se pudo responder a la invitación.'))
    } finally {
      setInviteActionId(null)
    }
  }

  useEffect(() => {
    if (!verifyReservation) {
      setVerifyMenuNodes([])
      return
    }

    let cancelled = false
    setVerifyMenuLoading(true)

    void getPublicCompanyMenuNodes(verifyReservation.companyId)
      .then((nodes) => {
        if (!cancelled) {
          setVerifyMenuNodes(nodes)
        }
      })
      .finally(() => {
        if (!cancelled) {
          setVerifyMenuLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [verifyReservation])

  useEffect(() => {
    if (!reviewReservation) {
      setReviewMenuNodes([])
      setReviewPromotions([])
      return
    }

    const restaurant = restaurantById[reviewReservation.companyId]
    if (!restaurant?.slug) {
      setReviewMenuNodes([])
      setReviewPromotions([])
      return
    }

    let cancelled = false
    setReviewCatalogLoading(true)

    void Promise.all([
      getPublicCompanyMenuNodes(reviewReservation.companyId),
      fetchPublicPromotionsBySlug(restaurant.slug).catch(() => []),
    ])
      .then(([nodes, promotions]) => {
        if (!cancelled) {
          setReviewMenuNodes(nodes)
          setReviewPromotions(promotions)
        }
      })
      .finally(() => {
        if (!cancelled) {
          setReviewCatalogLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [reviewReservation, restaurantById])

  const refreshReviewsState = useCallback(async () => {
    if (!user) {
      return
    }

    await loadCustomerReviews(reservations, user.uid)
    await refreshProfile()
    void refreshGamificationData({ silent: true })
  }, [loadCustomerReviews, refreshGamificationData, refreshProfile, reservations, user])

  const handleSubmitReview = async (input: CustomerReviewSubmitInput) => {
    if (!user || !profile?.gamification) {
      throw new Error('Debes iniciar sesión como cliente.')
    }

    const nextGamification = await submitCustomerReview(profile.gamification, {
      reservationId: input.reservationId,
      companyId: input.companyId,
      customerUid: user.uid,
      customerName: profile.displayName
        || reservations.find((item) => item.id === input.reservationId)?.clientName
        || 'Cliente',
      rating: input.rating,
      comment: input.comment,
      mediaItems: input.mediaItems,
      taggedProducts: input.taggedProducts,
      taggedPromotions: input.taggedPromotions,
    })
    patchProfileGamification({
      inventory: nextGamification.inventory,
      xp: nextGamification.xp,
      adelinas: nextGamification.adelinas,
    })
    await refreshReviewsState()
  }

  const handleUpdateReview = async (input: CustomerReviewSubmitInput) => {
    if (!user || !profile?.gamification) {
      throw new Error('Debes iniciar sesión como cliente.')
    }

    await updateCustomerReview(profile.gamification, {
      companyId: input.companyId,
      customerUid: user.uid,
      customerName: profile.displayName
        || reservations.find((item) => item.id === input.reservationId)?.clientName
        || 'Cliente',
      reservationId: input.reservationId,
      rating: input.rating,
      comment: input.comment,
      mediaItems: input.mediaItems,
      taggedProducts: input.taggedProducts,
      taggedPromotions: input.taggedPromotions,
    })
    await refreshReviewsState()
  }

  const handleDeleteReview = async (companyId: string) => {
    if (!user || !profile?.gamification) {
      throw new Error('Debes iniciar sesión como cliente.')
    }

    await deleteCustomerReview(profile.gamification, companyId, user.uid)
    await refreshReviewsState()
  }

  const handleVerifiedMinimumSpend = (
    _reservationId: string,
    _result: VerifyMinimumSpendResult,
  ) => {
    void refreshGamificationData({ silent: true })
    void refreshProfile()
  }

  const handleOpenPicker = () => {
    setPickerError(null)
    setPickerQuery('')
    setPickerOpen(true)
  }

  const handleSelectWalkInRestaurant = async (restaurant: PublicDiscoveryRestaurant) => {
    setPickerError(null)
    if (!companyAllowsWalkInConsumption(restaurant.reservationMode)) {
      setPickerError('Este restaurante solo admite reservas. Reserva mesa para registrar la visita.')
      return
    }

    setWalkInRestaurant(restaurant)
    setPickerOpen(false)
    setWalkInMenuLoading(true)
    setWalkInMenuNodes([])
    setWalkInPromotion(null)

    try {
      const [nodes, promotions] = await Promise.all([
        getPublicCompanyMenuNodes(restaurant.id),
        restaurant.slug
          ? fetchPublicPromotionsBySlug(restaurant.slug).catch(() => [] as PublicPromotion[])
          : Promise.resolve([] as PublicPromotion[]),
      ])
      const ladder = promotions
        .filter((promotion) => promotion.type === 'reservation_ladder')
        .sort((left, right) => (left.requiredReservations ?? 0) - (right.requiredReservations ?? 0))
      setWalkInMenuNodes(nodes)
      setWalkInPromotion(ladder[0] ?? null)
    } catch {
      setWalkInMenuNodes([])
      setWalkInPromotion(null)
    } finally {
      setWalkInMenuLoading(false)
    }
  }

  const handleRegisterWalkIn = async (payload: RegisterConsumptionInput) => {
    if (!walkInRestaurant) {
      return
    }
    await registerPromotionConsumption(walkInRestaurant.id, payload, walkInPromotion?.id)
  }

  const activeReview = reviewReservation
    ? reviewsByCompanyId[reviewReservation.companyId] ?? null
    : null

  const reviewCompanyToLoad = reviewReservation
    && reviewedCompanyIds.has(reviewReservation.companyId)
    && !reviewsByCompanyId[reviewReservation.companyId]
    ? reviewReservation.companyId
    : null
  useEffect(() => {
    if (!reviewCompanyToLoad || !user) return
    let cancelled = false
    void getCustomerReviewForCompany(reviewCompanyToLoad, user.uid)
      .then((review) => {
        if (!cancelled && review) setReviewsByCompanyId((current) => ({ ...current, [reviewCompanyToLoad]: review }))
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [reviewCompanyToLoad, user])

  if (!profile || loading || gamificationLoading) {
    return <div className={styles.loading}>Cargando reservas y consumo…</div>
  }

  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <div className={styles.heroGlow} aria-hidden="true" />
        <p className={styles.eyebrow}>Tus planes</p>
        <h1>Reservas y consumo</h1>
        <p className={styles.lead}>
          Reservas por ir y pasadas, y el consumo que el restaurante ya validó con PIN.
        </p>
        {challengeError ? <p className={styles.inviteError}>{challengeError}</p> : null}

        <div className={styles.heroStats}>
          <div>
            <strong>{upcoming.length}</strong>
            <span>Por ir</span>
          </div>
          <div>
            <strong>{past.length}</strong>
            <span>Pasadas</span>
          </div>
          <div>
            <strong>{consumptions.length}</strong>
            <span>Consumos</span>
          </div>
        </div>
      </header>

      <div className={styles.nudge}>
        <MissionNudgeCard upcomingReservations={upcoming.length} />
      </div>

      <div className={styles.tabs} role="tablist" aria-label="Reservas o consumo" data-tour="tour-reservas-tabs">
        <button
          type="button"
          role="tab"
          aria-selected={section === 'reservations'}
          className={section === 'reservations' ? styles.tabActive : styles.tab}
          onClick={() => setSection('reservations')}
        >
          Reservas
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'consumption'}
          className={section === 'consumption' ? styles.tabActive : styles.tab}
          onClick={() => setSection('consumption')}
        >
          Consumo
          <span>{consumptions.length}</span>
        </button>
      </div>

      {section === 'reservations' ? (
        <>
      <div className={styles.subTabs} role="tablist" aria-label="Tipo de reservas">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'upcoming'}
          className={tab === 'upcoming' ? styles.tabActive : styles.tab}
          onClick={() => setTab('upcoming')}
        >
          Por ir
          <span>{upcoming.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'past'}
          className={tab === 'past' ? styles.tabActive : styles.tab}
          onClick={() => setTab('past')}
        >
          Pasadas
          <span>{past.length}</span>
        </button>
      </div>

      {pendingInvites.length > 0 ? (
        <section className={styles.pendingInvites} aria-label="Invitaciones pendientes">
          <h2>Te han invitado</h2>
          {inviteError ? <p className={styles.inviteError}>{inviteError}</p> : null}
          <ul>
            {pendingInvites.map((invite) => (
              <li key={invite.id} className={styles.pendingInvite}>
                <div>
                  <strong>{invite.companyName}</strong>
                  <span>
                    {invite.fromDisplayName} te invita ·{' '}
                    {new Date(invite.startTime).toLocaleString('es-ES', {
                      weekday: 'short',
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: 'Europe/Madrid',
                    })}
                  </span>
                </div>
                <div className={styles.pendingActions}>
                  <button
                    type="button"
                    className={styles.acceptInvite}
                    disabled={inviteActionId === invite.id}
                    onClick={() => void handleInviteDecision(invite.id, 'accept')}
                  >
                    Aceptar
                  </button>
                  <button
                    type="button"
                    className={styles.rejectInvite}
                    disabled={inviteActionId === invite.id}
                    onClick={() => void handleInviteDecision(invite.id, 'reject')}
                  >
                    Rechazar
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {visible.length === 0 ? (
        <div className={styles.empty}>
          <div className={styles.emptyIcon} aria-hidden="true">
            {tab === 'upcoming' ? '🍽️' : '📅'}
          </div>
          <h2>
            {tab === 'upcoming'
              ? 'Ninguna reserva pendiente'
              : 'Tu historial está vacío'}
          </h2>
          <p>
            {tab === 'upcoming'
              ? 'Explora restaurantes y reserva tu próxima experiencia.'
              : 'Cuando completes visitas, aparecerán aquí.'}
          </p>
          <Link to="/app/explorar" className={styles.emptyCta}>
            Buscar restaurante
          </Link>
        </div>
      ) : (
        <div className={styles.list}>
          {visible.map((item) => {
            if (item.kind === 'guest') {
              return (
                <CustomerReservationCard
                  key={item.reservation.id}
                  reservation={item.reservation}
                  restaurant={restaurantFromInvite(item.invite, restaurantById)}
                  bucket={tab}
                  variant="guest"
                  hostName={item.invite.fromDisplayName}
                  onChallenge={tab === 'upcoming' ? () => handleChallenge(item.invite) : undefined}
                />
              )
            }

            return (
              <CustomerReservationCard
                key={item.reservation.id}
                reservation={item.reservation}
                restaurant={restaurantById[item.reservation.companyId]}
                promotion={
                  item.reservation.promotionId
                    ? promotionsById[item.reservation.promotionId] ?? null
                    : null
                }
                bucket={tab}
                isNext={tab === 'upcoming' && item.reservation.id === nextItem?.reservation.id && nextItem.kind === 'owned'}
                invites={sentInvitesByReservation[item.reservation.id] ?? []}
                onOpenInvites={() => setInviteModalReservationId(item.reservation.id)}
                onVerifyMinimumSpend={(reservation) => {
                  if (canCustomerVerifyMinimumSpend(reservation)) {
                    setVerifyReservation(reservation)
                  }
                }}
                onLeaveReview={setReviewReservation}
                hasReviewForRestaurant={reviewedCompanyIds.has(item.reservation.companyId)}
                onReport={setReportReservation}
                onInviteFriends={setInviteReservation}
              />
            )
          })}
        </div>
      )}
        </>
      ) : (
        <section
          className={styles.consumptionSection}
          aria-label="Consumo verificado"
          data-tour="tour-reservas-consumo"
        >
          <div className={styles.registerBar}>
            <div>
              <h2>Historial verificado</h2>
              <p>Solo entra lo que el restaurante valida con su PIN. No puedes apuntar un ticket a mano.</p>
            </div>
            <button type="button" className={styles.registerCta} onClick={handleOpenPicker}>
              Registrar consumo
            </button>
          </div>

          {pickerOpen ? (
            <div className={styles.picker}>
              <label className={styles.pickerSearch}>
                <span>Restaurante</span>
                <input
                  type="search"
                  value={pickerQuery}
                  onChange={(event) => setPickerQuery(event.target.value)}
                  placeholder="Busca un local publicado…"
                />
              </label>
              {pickerError ? <p className={styles.inviteError}>{pickerError}</p> : null}
              <ul className={styles.pickerList}>
                {pickerRestaurants.slice(0, 12).map((restaurant) => (
                  <li key={restaurant.id}>
                    <button
                      type="button"
                      className={styles.pickerRow}
                      onClick={() => void handleSelectWalkInRestaurant(restaurant)}
                    >
                      <strong>{restaurant.name}</strong>
                      <span>{restaurant.municipality || restaurant.location}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {pickerRestaurants.length === 0 ? (
                <p className={styles.pickerEmpty}>No hay locales con ese nombre.</p>
              ) : null}
              <button type="button" className={styles.pickerCancel} onClick={() => setPickerOpen(false)}>
                Cancelar
              </button>
            </div>
          ) : null}

          {consumptionsLoading ? (
            <p className={styles.consumptionStatus}>Cargando consumo…</p>
          ) : consumptions.length === 0 ? (
            <div className={styles.empty}>
              <div className={styles.emptyIcon} aria-hidden="true">🧾</div>
              <h2>Aún no hay consumo verificado</h2>
              <p>Cuando el restaurante valide tu visita con PIN, aparecerá aquí.</p>
            </div>
          ) : (
            <div className={styles.list}>
              {consumptions.map((consumption) => (
                <CustomerConsumptionCard key={consumption.id} consumption={consumption} />
              ))}
            </div>
          )}
        </section>
      )}

      {inviteReservation && user ? (
        <InviteFriendsModal
          uid={user.uid}
          reservationId={inviteReservation.id}
          restaurantName={restaurantById[inviteReservation.companyId]?.name ?? 'el restaurante'}
          alreadyInvitedIds={(sentInvitesByReservation[inviteReservation.id] ?? []).filter((invite) => invite.status !== 'rejected').map((invite) => invite.toUid)}
          onClose={() => {
            setInviteReservation(null)
            // Al cerrar, refresca los invitados para que se vean en la tarjeta.
            void fetchReservationInvitesState().then((data) => setSentInvites(data.sent)).catch(() => undefined)
          }}
        />
      ) : null}

      {reportReservation ? (
        <SupportMessageModal
          kind="report"
          companyId={reportReservation.companyId}
          companyName={restaurantById[reportReservation.companyId]?.name ?? 'este restaurante'}
          reservationId={reportReservation.id}
          promotionId={reportReservation.promotionId ?? undefined}
          onClose={() => setReportReservation(null)}
        />
      ) : null}

      <CustomerReviewModal
        reservation={reviewReservation}
        restaurantName={reviewReservation ? (restaurantById[reviewReservation.companyId]?.name ?? 'Restaurante') : ''}
        restaurantSlug={reviewReservation ? (restaurantById[reviewReservation.companyId]?.slug ?? '') : ''}
        existingReview={activeReview}
        menuProducts={reviewMenuNodes}
        promotions={reviewPromotions}
        catalogLoading={reviewCatalogLoading}
        onClose={() => setReviewReservation(null)}
        onSubmit={handleSubmitReview}
        onUpdate={handleUpdateReview}
        onDelete={handleDeleteReview}
        reviewBoostPending={inventoryQuantity(gamificationState.inventory, REVIEW_BOOST_ITEM_ID) > 0}
      />

      <MinimumSpendVerificationModal
        reservation={verifyReservation}
        restaurantName={verifyReservation ? (restaurantById[verifyReservation.companyId]?.name ?? 'Restaurante') : ''}
        promotion={
          verifyReservation?.promotionId
            ? promotionsById[verifyReservation.promotionId] ?? null
            : null
        }
        menuNodes={verifyMenuNodes}
        menuLoading={verifyMenuLoading}
        tokenCover={
          verifyReservation
            ? pendingTokenSpendForCompany(gamificationState.pendingTokenSpend, verifyReservation.companyId)
            : null
        }
        onClose={() => setVerifyReservation(null)}
        onVerified={handleVerifiedMinimumSpend}
      />

      <ReservationInvitesModal
        open={Boolean(inviteModalReservationId)}
        invites={modalInvites}
        onClose={() => setInviteModalReservationId(null)}
      />

      <PromoVisitCompleteModal
        open={Boolean(walkInRestaurant)}
        companyName={walkInRestaurant?.name ?? ''}
        path="consume"
        promotion={walkInPromotion}
        menuNodes={walkInMenuNodes}
        menuLoading={walkInMenuLoading}
        onClose={() => {
          setWalkInRestaurant(null)
          setWalkInPromotion(null)
          setWalkInMenuNodes([])
        }}
        onReserve={() => {
          setWalkInRestaurant(null)
        }}
        onRegisterConsumption={handleRegisterWalkIn}
      />
    </div>
  )
}

export default CustomerReservationsTab
