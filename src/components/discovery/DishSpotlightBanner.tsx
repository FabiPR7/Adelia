import { useEffect, useMemo, useRef, useState } from 'react'
import type { PublicDiscoveryRestaurant } from '../../utils/publicDiscovery'
import {
  formatSpotlightPrice,
  pickSpotlightDishes,
  SPOTLIGHT_INTERVAL_MS,
} from '../../utils/dishSpotlight'
import { optimizeCloudinaryUrl } from '../../utils/cloudinaryUrl'
import styles from './DishSpotlightBanner.module.css'

/**
 * Pancarta grande de Buscar: un plato con foto de la carta de un local, que va
 * cambiando solo a otros platos (de restaurantes distintos si los hay). Al
 * pulsar, se abre ese restaurante. Sin platos con foto, no sale.
 */
function DishSpotlightBanner({
  restaurants,
  onOpenRestaurant,
}: {
  restaurants: PublicDiscoveryRestaurant[]
  onOpenRestaurant: (restaurant: PublicDiscoveryRestaurant) => void
}) {
  // Se elige una vez por lista (no en cada render) para que no salte.
  const signature = restaurants.map((restaurant) => restaurant.id).join(',')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const slides = useMemo(() => pickSpotlightDishes(restaurants), [signature])
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    setIndex(0)
  }, [slides])

  useEffect(() => {
    if (slides.length < 2 || paused) return
    timerRef.current = window.setTimeout(() => {
      setIndex((current) => (current + 1) % slides.length)
    }, SPOTLIGHT_INTERVAL_MS)
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
    }
  }, [index, paused, slides.length])

  if (slides.length === 0) return null

  const current = slides[Math.min(index, slides.length - 1)]
  const next = slides.length > 1 ? slides[(index + 1) % slides.length] : null

  return (
    <section
      className={styles.section}
      aria-roledescription="carrusel"
      aria-label="Platos de la zona"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      <div className={styles.heading}>
        <h2>Para abrir boca</h2>
        <span>Platos de las cartas de la zona</span>
      </div>

      <button
        type="button"
        className={styles.banner}
        onClick={() => onOpenRestaurant(current.restaurant)}
        aria-label={`${current.dish.name}, en ${current.restaurant.name}. Ver restaurante`}
      >
        {slides.map((slide, slideIndex) => {
          const active = slideIndex === index
          // Solo se cargan la foto que se ve y la siguiente.
          const load = active || slide.key === next?.key
          return (
            <span
              key={slide.key}
              className={`${styles.slide} ${active ? styles.slideActive : ''}`}
              aria-hidden={!active}
            >
              {load ? (
                <img
                  src={optimizeCloudinaryUrl(slide.dish.photoUrl, { width: 1200 })}
                  alt=""
                  className={styles.photo}
                  decoding="async"
                />
              ) : null}
            </span>
          )
        })}
        <span className={styles.shade} aria-hidden="true" />
        <span key={current.key} className={styles.caption}>
          <span className={styles.place}>{current.restaurant.name}</span>
          <span className={styles.name}>{current.dish.name}</span>
          {current.dish.description ? <span className={styles.description}>{current.dish.description}</span> : null}
          <span className={styles.footer}>
            {current.dish.priceCents != null ? (
              <span className={styles.price}>{formatSpotlightPrice(current.dish.priceCents, current.dish.priceCurrency)}</span>
            ) : null}
            <span className={styles.cta}>Ver restaurante →</span>
          </span>
        </span>
      </button>

      {slides.length > 1 ? (
        <div className={styles.dots}>
          {slides.map((slide, slideIndex) => (
            <button
              key={slide.key}
              type="button"
              className={`${styles.dot} ${slideIndex === index ? styles.dotActive : ''}`}
              onClick={() => setIndex(slideIndex)}
              aria-label={`Ver ${slide.dish.name}`}
              aria-current={slideIndex === index ? 'true' : undefined}
            />
          ))}
        </div>
      ) : null}
    </section>
  )
}

export default DishSpotlightBanner
