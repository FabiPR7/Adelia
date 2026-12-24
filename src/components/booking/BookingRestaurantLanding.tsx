import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, BookOpen, CalendarCheck, Clock, Globe, Mail, MapPin, Navigation, Phone, Tag } from 'lucide-react'
import PublicRestaurantReviews from './PublicRestaurantReviews'
import { useReviewWriter } from './WriteReviewButton'
import RestaurantRouteMapModal from './RestaurantRouteMapModal'
import RestaurantPhotoCollage from './RestaurantPhotoCollage'
import AdelinaCoin from '../AdelinaCoin'
import FacilityIcon from '../FacilityIcon'
import FavoriteButton from '../FavoriteButton'
import SupportMessageModal from '../SupportMessageModal'
import { useAuth } from '../../context/AuthContext'
import type { PublicBookingCompany } from '../../services/publicApi'
import { fetchPublicPromotionsBySlug, type PublicPromotion } from '../../services/publicPromotions'
import { computeAverageReviewRating } from '../../types/review'
import { getCompanyMainPhotoUrl } from '../../utils/companyPhotos'
import { CLOUDINARY_DISPLAY, optimizeCloudinaryUrl } from '../../utils/cloudinaryUrl'
import { formatRestaurantLocation } from '../../utils/publicBooking'
import { buildPromotionOpenHref } from '../../utils/promotionBooking'
import { toGeoCoordinates } from '../../utils/mapCoordinates'
import { getDaySchedulePeriods, isOvernightPeriod, openStatusAt, weekScheduleLines } from '../../utils/schedule'
import { madridTimeInput, madridWeekday } from '../../utils/madridDateTime'
import { resolvePromotionDetail, resolvePromotionHighlight } from '../../utils/promotionOffer'
import {
  getAmenityIcon,
  getAmenityLabel,
  getPriceRangeSymbol,
  getVenueTypeLabel,
} from '../../data/companyProfileFacilities'
import type { BookingRules } from '../../types/bookingRules'
import CompiteRow from '../discovery/CompiteRow'
import RestaurantPrestige from './RestaurantPrestige'
import { useRestaurantBrowse } from './useRestaurantBrowse'
import { ThemeHeroDecor, ThemeSceneCta, profileThemeVars } from './ProfileThemeDecor'
import { themeForPrestige, useRestaurantPrestige } from '../../hooks/useRestaurantPrestige'
import { LEGAL_CONTACT_EMAIL } from '../../content/publicLegal'
import styles from './BookingRestaurantLanding.module.css'

const MAX_TEASER_PROMOTIONS = 3
const VISIBLE_AMENITIES = 12
/** Los distintivos largos («3 reservas o consumos») van en letra pequeña para caber. */
const SHORT_BADGE_LENGTH = 7

interface BookingRestaurantLandingProps {
  company: PublicBookingCompany
  menuHref: string
  promotionsHref: string
  backHref?: string | null
  backLabel?: string
  onReserve: () => void
  /** Reglas de reserva que manda el servidor (si se puede reservar y el aviso). */
  booking: BookingRules
}

/** «https://www.turestaurante.com/» → «turestaurante.com». */
function websiteLabel(url: string): string {
  try {
    const parsed = new URL(url)
    const path = parsed.pathname === '/' ? '' : parsed.pathname
    return `${parsed.hostname.replace(/^www\./, '')}${path}`
  } catch {
    return url
  }
}

const SCHEDULE_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const

/**
 * «Abierto · hasta las 23:30» / «Cerrado · abre a las 20:00» / «Hoy cerrado», con el día
 * y la hora de España (antes se usaban los del móvil y no se decía si estaba abierto).
 */
function formatOpenNow(company: PublicBookingCompany): { text: string; open: boolean } | null {
  if (!company.schedule) return null
  const now = new Date()
  const [hours, minutes] = madridTimeInput(now).split(':').map(Number)
  const status = openStatusAt(company.schedule, madridWeekday(now), hours * 60 + minutes)
  if (status.open) return { text: `Abierto · hasta las ${status.until}`, open: true }
  if (status.opensAt) return { text: `Cerrado · abre a las ${status.opensAt}`, open: false }
  return { text: status.closedToday ? 'Hoy cerrado' : 'Cerrado por hoy', open: false }
}

function formatTodaySchedule(company: PublicBookingCompany): string | null {
  if (!company.schedule) {
    return null
  }

  const today = company.schedule[SCHEDULE_KEYS[madridWeekday(new Date())]]
  if (!today) {
    return null
  }
  if (!today.active) {
    return 'Hoy cerrado'
  }

  const periods = getDaySchedulePeriods(today)
    .filter((period) => period.open && period.close)
    // «20:00–03:00 (de madrugada)»: cierra al día siguiente.
    .map((period) => `${period.open}–${period.close}${isOvernightPeriod(period) ? ' (de madrugada)' : ''}`)

  return periods.length > 0 ? `Hoy de ${periods.join(' y ')}` : null
}

export default function BookingRestaurantLanding({
  company,
  menuHref,
  promotionsHref,
  backHref = '/',
  backLabel = '← Menú principal',
  onReserve,
  booking,
}: BookingRestaurantLandingProps) {
  const [routeMapOpen, setRouteMapOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const { profile } = useAuth()
  const pageRef = useRef<HTMLDivElement>(null)
  const browseNav = useRestaurantBrowse(company.slug, pageRef)
  const { neighbors } = browseNav
  const isCustomer = profile?.role === 'customer'
  const [promotions, setPromotions] = useState<PublicPromotion[]>([])
  const [reviewsKey, setReviewsKey] = useState(0)
  const reviewWriter = useReviewWriter(company, promotions, () => setReviewsKey((key) => key + 1))
  const [showAllAmenities, setShowAllAmenities] = useState(false)
  const locationLine = formatRestaurantLocation(company)
  const restaurantCoords = toGeoCoordinates(company.latitude, company.longitude)
  const mainPhotoIndex = company.mainPhotoIndex ?? 0
  // Lo decide el servidor (por ejemplo, sin mesas no se puede reservar).
  const acceptsReservations = booking.canReserve
  // Ficha creada por Lunelia con datos públicos: sin reservas, promos ni reseñas.
  const unclaimed = company.unclaimed === true
  const claimHref = `/empresa/alta?local=${encodeURIComponent(company.name)}`
  // Local de ejemplo: completo, pero sin reseñas ni avisos de problemas (no es real).
  const showcase = company.showcase === true

  useEffect(() => {
    let cancelled = false

    if (company.unclaimed) return
    void fetchPublicPromotionsBySlug(company.slug)
      .then((items) => {
        if (!cancelled) {
          setPromotions(items)
        }
      })
      .catch(() => {
        // Sin promociones la ficha sigue igual: solo se oculta el bloque.
      })

    return () => {
      cancelled = true
    }
  }, [company.slug])

  const allPhotos = useMemo(() => {
    if (company.photos.length > 0) {
      return company.photos
    }

    return company.logoUrl ? [company.logoUrl] : []
  }, [company.photos, company.logoUrl])

  const venueLabels = useMemo(
    () => company.venueTypes.map(getVenueTypeLabel).filter(Boolean),
    [company.venueTypes],
  )
  const priceSymbol = getPriceRangeSymbol(company.priceRange)
  const venueLine = [...venueLabels, priceSymbol].filter(Boolean).join(' · ')
  const amenityItems = useMemo(
    () =>
      company.amenities.map((id) => ({
        id,
        label: getAmenityLabel(id),
        icon: getAmenityIcon(id),
      })),
    [company.amenities],
  )

  const rating = company.reviewCount > 0
    ? computeAverageReviewRating(company.reviewRatingSum, company.reviewCount)
    : 0
  const ratingLabel = rating > 0
    ? rating.toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 1 })
    : null
  const todaySchedule = formatTodaySchedule(company)
  const openNow = formatOpenNow(company)
  const weekLines = company.schedule ? weekScheduleLines(company.schedule) : []
  const todayKey = SCHEDULE_KEYS[madridWeekday(new Date())]
  const reservationNote = booking.note
  // Sin reservas: el botón se ve apagado y al pulsarlo lo explica (igual que la app).
  const [noReservationsOpen, setNoReservationsOpen] = useState(false)
  useEffect(() => {
    if (!noReservationsOpen) return
    const timer = window.setTimeout(() => setNoReservationsOpen(false), 4500)
    return () => window.clearTimeout(timer)
  }, [noReservationsOpen])
  const reserveOrExplain = acceptsReservations ? onReserve : () => setNoReservationsOpen(true)
  const reserveOffClass = acceptsReservations ? '' : ` ${styles.reserveOff}`

  const mainPhotoUrl = getCompanyMainPhotoUrl(allPhotos, mainPhotoIndex)
  const heroImage = mainPhotoUrl
    ? optimizeCloudinaryUrl(mainPhotoUrl, CLOUDINARY_DISPLAY.photoGallery)
    : null
  // Tema de la ficha: el del marco que lleva puesto el local (si tiene tema).
  const prestige = useRestaurantPrestige(company.slug)
  // ?tema=<id> en la dirección: vista previa de un tema (para enseñarlo y revisarlo).
  const profileTheme = themeForPrestige(
    prestige,
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('tema') : null,
  )
  const teaserPromotions = promotions.slice(0, MAX_TEASER_PROMOTIONS)
  const visibleAmenities = showAllAmenities ? amenityItems : amenityItems.slice(0, VISIBLE_AMENITIES)
  const hiddenAmenityCount = amenityItems.length - visibleAmenities.length

  return (
    <div
      // Al pasar de restaurante se vuelve a montar para repetir la entrada.
      key={company.slug}
      ref={pageRef}
      style={profileTheme ? profileThemeVars(profileTheme) : undefined}
      data-profile-theme={profileTheme?.id}
      className={[
        styles.page,
        unclaimed ? '' : styles.pageWithBar,
        profileTheme ? styles.themed : '',
        browseNav.enter === 'next' ? styles.enterFromRight : '',
        browseNav.enter === 'prev' ? styles.enterFromLeft : '',
      ].filter(Boolean).join(' ')}
      {...browseNav.touchHandlers}
    >
      <section className={styles.hero} aria-label="Foto principal del restaurante">
        {neighbors ? (
          <nav className={styles.browsePill} aria-label="Pasar de restaurante">
            <button
              type="button"
              className={styles.browseArrow}
              onClick={() => browseNav.goTo('prev')}
              disabled={!neighbors.prev}
              aria-label="Restaurante anterior"
            >
              ‹
            </button>
            <span className={styles.browseText}>
              {neighbors.position} de {neighbors.total}
            </span>
            <button
              type="button"
              className={styles.browseArrow}
              onClick={() => browseNav.goTo('next')}
              disabled={!neighbors.next}
              aria-label="Restaurante siguiente"
            >
              ›
            </button>
          </nav>
        ) : null}
        {backHref ? (
          <Link
            to={backHref}
            className={styles.backButton}
            data-tour="tour-restaurant-back"
            aria-label={backLabel.replace(/^←\s*/, '')}
          >
            {/* Con tema y en móvil solo se ve la flecha, para no tapar la esquina del tema. */}
            <span aria-hidden="true">←</span>
            <span className={styles.backText} aria-hidden="true">
              {backLabel.replace(/^←\s*/, '')}
            </span>
          </Link>
        ) : null}

        <FavoriteButton
          slug={company.slug}
          name={company.name}
          companyId={company.id}
          variant="overlayEnd"
        />

        {heroImage ? (
          <img src={heroImage} alt="" className={styles.heroImage} fetchPriority="high" decoding="async" />
        ) : (
          <div className={styles.heroFallback} aria-hidden="true">
            {company.logoUrl ? (
              <img
                src={optimizeCloudinaryUrl(company.logoUrl, CLOUDINARY_DISPLAY.logo)}
                alt=""
                className={styles.heroLogo}
              />
            ) : null}
          </div>
        )}

        <div className={styles.heroShade} aria-hidden="true" />
        {unclaimed && heroImage ? <span className={styles.illustrativeTag}>Foto ilustrativa</span> : null}
        {profileTheme ? <ThemeHeroDecor theme={profileTheme} /> : null}

        <div className={styles.heroContent}>
          {venueLine ? <p className={styles.venueLine}>{venueLine}</p> : null}
          <h1 className={styles.name}>{company.name}</h1>

          <ul className={styles.heroMeta}>
            {ratingLabel ? (
              <li>
                <AdelinaCoin size="sm" variant="review" alt="" />
                <strong>{ratingLabel}</strong>
                <span>
                  {company.reviewCount} {company.reviewCount === 1 ? 'reseña' : 'reseñas'}
                </span>
              </li>
            ) : null}
            {openNow ? (
              <li>
                <Clock size={15} aria-hidden="true" />
                <span className={openNow.open ? styles.openNow : undefined}>{openNow.text}</span>
                {weekLines.length > 0 ? (
                  <a href="#horario" className={styles.heroHoursLink}>Ver horario</a>
                ) : null}
              </li>
            ) : null}
            {locationLine ? (
              <li>
                <MapPin size={15} aria-hidden="true" />
                <span>{locationLine}</span>
              </li>
            ) : null}
          </ul>
        </div>
      </section>

      {company.todayOffer && !unclaimed ? (
        <div className={styles.todayOffer} role="note">
          <strong>Hoy: {company.todayOffer.text}</strong>
          <span>Hasta las {company.todayOffer.until}</span>
        </div>
      ) : null}

      <RestaurantRouteMapModal
        isOpen={routeMapOpen}
        onClose={() => setRouteMapOpen(false)}
        restaurantName={company.name}
        addressQuery={locationLine}
        restaurantCoords={restaurantCoords}
      />

      {unclaimed ? (
        <div className={styles.actionsWrap}>
          <div className={styles.claimCard}>
            <div>
              <strong>Este local aún no gestiona su ficha en Lunelia</strong>
              <span>Datos públicos de © OpenStreetMap y foto ilustrativa. Todavía no se puede reservar ni hay promociones.</span>
            </div>
            <Link to={claimHref} className={styles.claimButton}>¿Es tu local? Reclámalo gratis</Link>
            <a
              className={styles.claimRemove}
              href={`mailto:${LEGAL_CONTACT_EMAIL}?subject=${encodeURIComponent(`Quitar la ficha de ${company.name}`)}`}
            >
              ¿Prefieres que no salga en Lunelia? Pide que la quitemos
            </a>
          </div>
        </div>
      ) : (
      <div className={styles.actionsWrap}>
        <div
          className={styles.actions}
          data-tour="tour-restaurant-actions"
          data-tour-measure="children"
        >
          <button
            type="button"
            className={`${styles.actionPrimary}${reserveOffClass}`}
            onClick={reserveOrExplain}
            aria-disabled={!acceptsReservations}
          >
            <CalendarCheck size={20} aria-hidden="true" />
            Reservar mesa
          </button>
          <Link to={menuHref} className={styles.actionSecondary}>
            <BookOpen size={20} aria-hidden="true" />
            Ver la carta
          </Link>
          <Link to={promotionsHref} className={styles.actionSecondary}>
            <Tag size={20} aria-hidden="true" />
            Promociones
            {promotions.length > 0 ? <span className={styles.actionCount}>{promotions.length}</span> : null}
          </Link>
        </div>
      </div>
      )}

      {showcase ? (
        <div className={styles.showcaseWrap}>
          <div className={styles.claimCard}>
            <div>
              <strong>Local de ejemplo · así puede verse tu ficha en Lunelia</strong>
              <span>Carta con fotos, promociones, tema propio y reservas. Este local y sus promos no son reales.</span>
            </div>
            <Link to="/empresa/alta" className={styles.claimButton}>Crear la mía gratis</Link>
          </div>
        </div>
      ) : null}

      {unclaimed ? (
        <CompiteRow city={company.municipality ?? ''} zone="compite_nearby" kicker="Cerca de aquí" title="Estos sí están en Lunelia" />
      ) : null}

      {unclaimed ? null : <RestaurantPrestige slug={company.slug} themed={Boolean(profileTheme)} />}

      <div className={styles.layout}>
        <div className={styles.mainColumn}>
          {teaserPromotions.length > 0 ? (
            <section className={styles.section} aria-labelledby="restaurant-promos-title">
              <div className={styles.sectionHeader}>
                <h2 id="restaurant-promos-title">Promociones en {company.name}</h2>
                <Link to={promotionsHref} className={styles.sectionLink}>
                  Ver todas
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </div>
              <ul className={styles.promoList}>
                {teaserPromotions.map((promotion, index) => {
                  const detail = resolvePromotionDetail(promotion)
                  const highlight = resolvePromotionHighlight(promotion, index)

                  return (
                    <li key={promotion.id}>
                      <Link
                        to={buildPromotionOpenHref(promotion, isCustomer)}
                        className={styles.promoCard}
                      >
                        <span
                          className={`${styles.promoBadge} ${highlight.length > SHORT_BADGE_LENGTH ? styles.promoBadgeLong : ''}`}
                        >
                          {highlight}
                        </span>
                        <span className={styles.promoText}>
                          <strong>{promotion.title}</strong>
                          {detail ? <span>{detail}</span> : null}
                        </span>
                        <ArrowRight size={18} aria-hidden="true" className={styles.promoArrow} />
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </section>
          ) : null}

          {!unclaimed && (allPhotos.length > 0 || (company.videos?.length ?? 0) > 0) ? (
          <section className={styles.section} aria-label="Fotos del local">
            <RestaurantPhotoCollage
              photos={allPhotos}
              videos={company.videos ?? []}
              mainPhotoIndex={mainPhotoIndex}
              fallbackLabel={company.name}
              restaurantName={company.name}
            />
          </section>
          ) : null}

          {unclaimed ? null : (
          <Link to={menuHref} className={styles.menuCard}>
            <span className={styles.menuIcon}>
              <BookOpen size={26} aria-hidden="true" />
            </span>
            <span className={styles.menuText}>
              <strong>La carta</strong>
              <span>Platos, bebidas y precios antes de ir.</span>
            </span>
            <span className={styles.menuCta}>
              Ver la carta
              <ArrowRight size={16} aria-hidden="true" />
            </span>
          </Link>
          )}

          <section className={styles.section} aria-labelledby="restaurant-about-title">
            <h2 id="restaurant-about-title" className={styles.sectionTitle}>Sobre el local</h2>
            {company.description ? (
              <p className={styles.description}>{company.description}</p>
            ) : null}

            {company.characteristics.length > 0 ? (
              <ul className={styles.tagList} aria-label="Características">
                {company.characteristics.map((item, index) => (
                  <li key={`${item}-${index}`}>{item}</li>
                ))}
              </ul>
            ) : null}

            {amenityItems.length > 0 ? (
              <>
                <h3 className={styles.subTitle}>Servicios</h3>
                <ul className={styles.amenityList} aria-label="Servicios del local">
                  {visibleAmenities.map((item) => (
                    <li key={item.id}>
                      <FacilityIcon name={item.icon} />
                      <span>{item.label}</span>
                    </li>
                  ))}
                </ul>
                {hiddenAmenityCount > 0 ? (
                  <button
                    type="button"
                    className={styles.moreButton}
                    onClick={() => setShowAllAmenities(true)}
                  >
                    Ver los {amenityItems.length} servicios
                  </button>
                ) : null}
              </>
            ) : null}
          </section>
        </div>

        <aside className={styles.aside}>
          <div className={styles.asideCard}>
            {unclaimed ? (
              <h2>Información del local</h2>
            ) : (
              <>
                <h2>Reserva tu mesa</h2>
                {acceptsReservations && reservationNote ? <p>{reservationNote}</p> : null}
                <button
                  type="button"
                  className={`${styles.asideReserve}${reserveOffClass}`}
                  onClick={reserveOrExplain}
                  aria-disabled={!acceptsReservations}
                >
                  Reservar mesa
                </button>
              </>
            )}

            {todaySchedule || weekLines.length > 0 ? (
              <section id="horario" className={styles.hours} aria-label="Horario">
                <div className={styles.hoursHead}>
                  <Clock size={18} aria-hidden="true" />
                  <h3>Horario</h3>
                  {openNow ? (
                    <span className={openNow.open ? styles.hoursOpen : styles.hoursClosed}>{openNow.text}</span>
                  ) : null}
                </div>
                {weekLines.length > 0 ? (
                  <dl className={styles.hoursWeek}>
                    {weekLines.map((line) => (
                      <div key={line.key} className={line.key === todayKey ? styles.hoursToday : undefined}>
                        <dt>{line.label}{line.key === todayKey ? <span className={styles.hoursTodayTag}>hoy</span> : null}</dt>
                        <dd>{line.text}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className={styles.hoursSingle}>{todaySchedule}</p>
                )}
              </section>
            ) : null}

            <ul className={styles.contactList}>
              {locationLine ? (
                <li>
                  <MapPin size={18} aria-hidden="true" />
                  <span>{locationLine}</span>
                </li>
              ) : null}
              {company.phone ? (
                <li>
                  <Phone size={18} aria-hidden="true" />
                  <a href={`tel:${company.phone.replace(/\s/g, '')}`}>{company.phone}</a>
                </li>
              ) : null}
              {company.contactEmail ? (
                <li>
                  <Mail size={18} aria-hidden="true" />
                  <a href={`mailto:${company.contactEmail}`}>{company.contactEmail}</a>
                </li>
              ) : null}
            </ul>

            {/* Página web: botón si la tiene; si no, se dice para que nadie la busque. */}
            {company.website ? (
              <a
                className={styles.websiteButton}
                href={company.website}
                target="_blank"
                rel="noopener noreferrer nofollow"
              >
                <Globe size={17} aria-hidden="true" />
                <span>Ver página web</span>
                <small>{websiteLabel(company.website)}</small>
              </a>
            ) : (
              <p className={styles.websiteNone}>
                <Globe size={17} aria-hidden="true" />
                Este local no tiene página web
              </p>
            )}

            {locationLine ? (
              <button type="button" className={styles.routeButton} onClick={() => setRouteMapOpen(true)}>
                <Navigation size={16} aria-hidden="true" />
                Cómo llegar
              </button>
            ) : null}
          </div>
        </aside>
      </div>

      {unclaimed || showcase ? null : (
      <div className={styles.reviews}>
        <PublicRestaurantReviews
          companySlug={company.slug}
          companyName={company.name}
          refreshKey={reviewsKey}
          headerAction={reviewWriter.button}
          pinned={reviewWriter.pinned}
          hiddenReviewId={reviewWriter.hiddenReviewId}
        />
        {reviewWriter.overlays}
      </div>
      )}

      {profileTheme ? (
        <ThemeSceneCta theme={profileTheme} canReserve={acceptsReservations} onReserve={reserveOrExplain} />
      ) : null}

      {isCustomer && !unclaimed && !showcase ? (
        <div className={styles.reportRow}>
          <span>¿No te dieron la promoción o no respetaron tu reserva?</span>
          <button type="button" className={styles.reportButton} onClick={() => setReportOpen(true)}>
            Reportar un problema
          </button>
        </div>
      ) : null}

      {reportOpen ? (
        <SupportMessageModal
          kind="report"
          companyId={company.id}
          companyName={company.name}
          onClose={() => setReportOpen(false)}
        />
      ) : null}

      {noReservationsOpen ? (
        <div className={styles.noReservationsToast} role="alert">
          <strong>Sin reservas en Lunelia</strong>
          <span>Este local no cuenta con gestión de reservas en Lunelia. Puedes ver su carta y sus promos, o ir directamente.</span>
          <button type="button" onClick={() => setNoReservationsOpen(false)} aria-label="Cerrar aviso">
            ×
          </button>
        </div>
      ) : null}

      {unclaimed ? null : (
      <div className={styles.mobileBar}>
          <Link to={menuHref} className={styles.mobileBarLink}>
            <BookOpen size={18} aria-hidden="true" />
            Carta
          </Link>
          <Link to={promotionsHref} className={styles.mobileBarLink}>
            <Tag size={18} aria-hidden="true" />
            Promos
          </Link>
          <button
            type="button"
            className={`${styles.mobileBarReserve}${reserveOffClass}`}
            onClick={reserveOrExplain}
            aria-disabled={!acceptsReservations}
          >
            Reservar mesa
          </button>
        </div>
      )}
    </div>
  )
}
