import RestaurantDiscoveryCard from './RestaurantDiscoveryCard'
import type { PublicDiscoveryRestaurant } from '../utils/publicDiscovery'
import styles from './FavoriteRestaurantsRow.module.css'
import { cardFrameFor, frameHasOrnaments } from '../data/cardFrames'
import { frameStandsOut } from '../data/cardFrameArt'

interface FavoriteRestaurantsRowProps {
  restaurants: PublicDiscoveryRestaurant[]
  distancesKm?: Record<string, number>
  onOpenRestaurant: (restaurant: PublicDiscoveryRestaurant) => void
}

function FavoriteRestaurantsRow({
  restaurants,
  distancesKm,
  onOpenRestaurant,
}: FavoriteRestaurantsRowProps) {
  if (restaurants.length === 0) {
    return null
  }

  return (
    <section className={styles.section} aria-label="Tus restaurantes favoritos">
      <div className={styles.header}>
        <h2>Tus favoritos</h2>
        <span>{restaurants.length}</span>
      </div>
      <div
        className={styles.scroller}
        // Hueco arriba si algún favorito lleva un marco con adornos que sobresalen.
        style={restaurants.some((restaurant) => frameStandsOut(cardFrameFor(restaurant), frameHasOrnaments)) ? { paddingTop: '4.5rem', paddingBottom: '1rem' } : undefined}
      >
        {restaurants.map((restaurant) => (
          <RestaurantDiscoveryCard
            key={restaurant.id}
            restaurant={restaurant}
            onOpen={onOpenRestaurant}
            distanceKm={distancesKm?.[restaurant.slug]}
          />
        ))}
      </div>
    </section>
  )
}

export default FavoriteRestaurantsRow
