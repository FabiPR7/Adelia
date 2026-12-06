import { useEffect } from 'react'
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
import { getAmenityLabel, getVenueTypeLabel } from '../data/companyProfileFacilities'
import { trackAppEvent } from '../utils/appEvents'
import styles from './RestaurantDiscoveryCard.module.css'
import frameStyles from './cardFrames.module.css'
import { cardFrameFor, frameHasOrnaments } from '../data/cardFrames'
import { cardFrameArt, frameStandsOut } from '../data/cardFrameArt'
import FrameOrnaments from './FrameOrnaments'

interface RestaurantDiscoveryCardProps {
  restaurant: PublicDiscoveryRestaurant
  distanceKm?: number
  /** Con el filtro de horario: «Abierto · hasta las 02:00», «Abre a las 20:00». */
  hoursCaption?: string
  onOpen: (restaurant: PublicDiscoveryRestaurant) => void
}

/** Solo desde Plata (nivel 4): un «Nv. 1 · Bronce» en cada tarjeta no aporta nada. */
function cardPrestige(level: number | undefined): { id: 'silver' | 'gold' | 'diamond'; label: string } | null {
  if (!level || level < 4) return null
  if (level >= 9) return { id: 'diamond', label: 'Diamante' }
  if (level >= 7) return { id: 'gold', label: 'Oro' }
  return { id: 'silver', label: 'Plata' }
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
  // Sin repetir (un tipo y una característica iguales salían dos veces).
  const visibleTags = [...new Set([
    ...restaurant.venueTypes.slice(0, 1).map(getVenueTypeLabel),
    ...restaurant.amenities.slice(0, 2).map(getAmenityLabel),
    ...restaurant.characteristics,
  ].filter(Boolean))].slice(0, 3)
  const ratingBadge = formatDiscoveryRatingBadge(restaurant)
  const prestige = cardPrestige(restaurant.prestigeLevel)
  const frame = cardFrameFor(restaurant)
  // Con ilustración, el marco es la imagen (sin el borde dibujado debajo).
  const hasArt = Boolean(cardFrameArt(frame))
  const standsOut = frameStandsOut(frame, frameHasOrnaments)

  useEffect(() => {
    if (restaurant.id) {
      trackAppEvent('search_impression', { companyId: restaurant.id, source: 'discovery' })
    }
  }, [restaurant.id])

  return (
    <article className={`${styles.card} ${standsOut ? styles.cardOrnate : ''}`.trim()}>
      {standsOut ? <FrameOrnaments frame={frame} /> : null}
      <div
        className={`${styles.imageWrap} ${frame !== 'none' && !hasArt ? `${frameStyles.frame} ${frameStyles[`frame_${frame}`]}` : ''}`.trim()}
        style={imageUrl ? { backgroundImage: `url(${imageUrl})` } : undefined}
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
            <span className={frameStyles.championRibbon} title="1.º de su ciudad el mes pasado en la Liga Adelia">
              🔥 Campeón
            </span>
          ) : null}
          {restaurant.discoveryFeatured ? (
            // Obligatorio indicar que el orden se ve influido por un pago (Ley de Competencia Desleal, art. 26.2).
            <span
              className={styles.sponsored}
              title="Aparece antes porque el restaurante tiene un plan de pago. Más información en los Términos."
            >
              Patrocinado
            </span>
          ) : null}
          {prestige && frame !== 'champion' ? (
            <span
              className={`${styles.prestige} ${styles[`prestige_${prestige.id}`]}`}
              title="Nivel en la Liga Adelia: sube con reservas, premios y valoraciones. Los niveles altos salen antes en las búsquedas."
            >
              Nv. {restaurant.prestigeLevel} · {prestige.label}
            </span>
          ) : null}
          {hoursCaption ? (
            <span className={`${styles.hours} ${hoursCaption.startsWith('Abierto') ? styles.hoursOpen : ''}`.trim()}>
              {hoursCaption}
            </span>
          ) : null}
          {visibleTags.length > 0 ? (
            <div className={styles.tags}>
              {visibleTags.map((tag) => (
                <span key={tag} className={styles.tag}>
                  {tag}
                </span>
              ))}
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
