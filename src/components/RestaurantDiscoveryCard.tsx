import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { UtensilsCrossed } from 'lucide-react'
import DiscoveryRatingBadge from './DiscoveryRatingBadge'
import { formatDistanceKm } from '../utils/geo'
import { CLOUDINARY_DISPLAY, optimizeCloudinaryUrl } from '../utils/cloudinaryUrl'
import {
  formatDiscoveryRatingBadge,
  type PublicDiscoveryRestaurant,
} from '../utils/publicDiscovery'
import FavoriteButton from './FavoriteButton'
import { trackAppEvent } from '../utils/appEvents'
import styles from './RestaurantDiscoveryCard.module.css'
import frameStyles from './cardFrames.module.css'
import { cardFrameFor, frameHasOrnaments } from '../data/cardFrames'
import { cardFrameArt, frameStandsOut, frameTopInset } from '../data/cardFrameArt'
import FrameOrnaments from './FrameOrnaments'
import { cardHoursCaption } from '../utils/openingHoursFilter'

interface RestaurantDiscoveryCardProps {
  restaurant: PublicDiscoveryRestaurant
  distanceKm?: number
  /** Con el filtro de horario: «Abierto · hasta las 02:00», «Abre a las 20:00». */
  hoursCaption?: string
  onOpen: (restaurant: PublicDiscoveryRestaurant) => void
}

function RestaurantDiscoveryCard({
  restaurant,
  distanceKm,
  hoursCaption,
  onOpen,
}: RestaurantDiscoveryCardProps) {
  const imageUrl = restaurant.photoUrl
    ? optimizeCloudinaryUrl(restaurant.photoUrl, CLOUDINARY_DISPLAY.photoThumb)
    : ''
  const ratingBadge = formatDiscoveryRatingBadge(restaurant)
  const frame = cardFrameFor(restaurant)
  const ownHours = hoursCaption ? null : cardHoursCaption(restaurant.schedule)
  // Sin horas: Abierto, Cierra pronto, Abre pronto o Cerrado (con filtro, lo que diga el filtro).
  const filterOpen = hoursCaption?.startsWith('Abierto') ?? false
  const matchedDish = restaurant.matchedDishes?.[0] ?? ''
  const hoursText = hoursCaption ? (filterOpen ? 'Abierto' : 'Cerrado') : ownHours?.text ?? ''
  const hoursTone = hoursCaption ? (filterOpen ? 'open' : 'closed') : ownHours?.tone ?? 'closed'
  // Con ilustración, el marco es la imagen (sin el borde dibujado debajo).
  const hasArt = Boolean(cardFrameArt(frame))
  // Con los adornos del podio el nombre ya queda por debajo del corazón: no le deja hueco.
  const nameUnderHeart = (cardFrameArt(frame)?.inset ?? 0) > 0.2
  const standsOut = frameStandsOut(frame, frameHasOrnaments)

  // La foto se pide solo cuando la tarjeta se acerca a la pantalla: en carruseles con
  // muchos locales, se van cargando según se desliza (no todas de golpe).
  const imageRef = useRef<HTMLDivElement>(null)
  const [nearView, setNearView] = useState(false)
  useEffect(() => {
    const node = imageRef.current
    if (!node || nearView) return
    if (typeof IntersectionObserver === 'undefined') {
      setNearView(true)
      return
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setNearView(true)
        observer.disconnect()
      }
    }, { rootMargin: '300px' })
    observer.observe(node)
    return () => observer.disconnect()
  }, [nearView])

  useEffect(() => {
    if (restaurant.id) {
      if (!restaurant.unclaimed) trackAppEvent('search_impression', { companyId: restaurant.id, source: 'discovery' })
    }
  }, [restaurant.id])

  return (
    <article
      className={`${styles.card} ${standsOut ? styles.cardOrnate : ''}`.trim()}
      style={{ '--frame-inset': frameTopInset(frame), ...(nameUnderHeart ? { '--frame-name-left': '0.9rem' } : {}) } as CSSProperties}
    >
      {standsOut ? <FrameOrnaments frame={frame} /> : null}
      <div
        ref={imageRef}
        className={`${styles.imageWrap} ${frame !== 'none' && !hasArt ? `${frameStyles.frame} ${frameStyles[`frame_${frame}`]}` : ''}`.trim()}
        style={imageUrl && nearView ? { backgroundImage: `url(${imageUrl})` } : undefined}
      >
        <button
          type="button"
          className={styles.openButton}
          onClick={() => {
            if (restaurant.id) {
              trackAppEvent('search_click', { companyId: restaurant.id, source: 'discovery' })
            }
            onOpen(restaurant)
          }}
          aria-label={`Ver ${restaurant.name}`}
        />

        <FavoriteButton
          slug={restaurant.slug}
          name={restaurant.name}
          companyId={restaurant.id}
          variant="overlay"
        />

        {!imageUrl && (
          <span className={styles.imageFallback} aria-hidden="true">
            <UtensilsCrossed size={44} strokeWidth={1.5} />
          </span>
        )}

        {ratingBadge ? (
          <DiscoveryRatingBadge rating={ratingBadge} className={styles.reviewBadge} />
        ) : null}

        {typeof distanceKm === 'number' && (
          <span className={styles.distanceBadge}>{formatDistanceKm(distanceKm)}</span>
        )}

        <div className={`${styles.topOverlay} ${ratingBadge || typeof distanceKm === 'number' ? styles.topOverlayWithBadge : ''}`.trim()}>
          <h3>{restaurant.name}</h3>
        </div>

        <div className={styles.footerOverlay}>
          {frame === 'champion' ? (
            <span className={frameStyles.championRibbon} title="1.º de su ciudad el mes pasado en la Liga Lunelia">
              🔥 Campeón
            </span>
          ) : null}
          {matchedDish ? (
            <span className={styles.dish} title={`En su carta: ${matchedDish}`}>
              <UtensilsCrossed size={11} aria-hidden="true" />
              <span>{matchedDish}</span>
            </span>
          ) : null}
          {restaurant.discoveryFeatured || hoursText ? (
            <div className={styles.pills}>
              {restaurant.discoveryFeatured ? (
                // Obligatorio indicar que el orden se ve influido por un pago (Ley de Competencia Desleal, art. 26.2).
                <span
                  className={styles.sponsored}
                  title="Patrocinado: aparece antes porque el restaurante tiene un plan de pago. Más información en los Términos."
                >
                  Patrocinado
                </span>
              ) : null}
              {hoursText ? (
                <span className={`${styles.hours} ${hoursTone === 'open' ? styles.hoursOpen : hoursTone === 'soon' ? styles.hoursSoon : ''}`.trim()}>
                  {hoursText}
                </span>
              ) : null}
            </div>
          ) : null}

          <Link
            to={`/reservar/${restaurant.slug}`}
            className={styles.reserveButton}
            onClick={(event) => {
              event.stopPropagation()
              // Clic normal: mismo camino que la tarjeta (lleva la lista para deslizar).
              // Con Ctrl/Cmd se abre en otra pestaña como cualquier enlace.
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
              event.preventDefault()
              onOpen(restaurant)
            }}
          >
            {restaurant.canReserve ? 'Reservar mesa' : 'Ver restaurante'}
          </Link>
        </div>
      </div>
    </article>
  )
}

export default RestaurantDiscoveryCard
