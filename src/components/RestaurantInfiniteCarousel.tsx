import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import RestaurantDiscoveryCard from './RestaurantDiscoveryCard'
import type { PublicDiscoveryRestaurant } from '../utils/publicDiscovery'
import { restaurantCarouselItemKey, wrapCarouselOffset } from '../utils/restaurantCarousel'
import styles from './RestaurantInfiniteCarousel.module.css'
import { cardFrameFor, frameHasOrnaments } from '../data/cardFrames'
import { frameStandsOut } from '../data/cardFrameArt'

interface RestaurantInfiniteCarouselProps {
  restaurants: PublicDiscoveryRestaurant[]
  direction: 'left' | 'right'
  distancesKm?: Record<string, number>
  /** Texto de horario por local (slug), con el filtro de horario puesto. */
  hoursCaptions?: Record<string, string>
  onOpenRestaurant: (restaurant: PublicDiscoveryRestaurant) => void
}

const SCROLL_SPEED_PX_PER_SECOND = 28
const RESUME_DELAY_MS = 1100
const DRAG_THRESHOLD_PX = 8
/** Tarjetas que se pintan de cada vez: al acercarse al final de las pintadas, 8 más. */
const RENDER_STEP = 8
/** Cuánto antes del final se piden las siguientes (px). */
const GROW_MARGIN_PX = 500

function duplicateUntilMinimum(
  restaurants: PublicDiscoveryRestaurant[],
  minimum = 8,
): PublicDiscoveryRestaurant[] {
  if (restaurants.length === 0 || restaurants.length >= minimum) {
    return restaurants
  }

  const duplicated: PublicDiscoveryRestaurant[] = []

  while (duplicated.length < minimum) {
    duplicated.push(...restaurants)
  }

  // Copias enteras: si se recortara (p. ej. 7 → 8), el primero saldría dos
  // veces seguidas al dar la vuelta el carrusel.
  return duplicated
}

function RestaurantInfiniteCarousel({
  restaurants,
  direction,
  distancesKm,
  hoursCaptions,
  onOpenRestaurant,
}: RestaurantInfiniteCarouselProps) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const groupRef = useRef<HTMLDivElement>(null)

  // Con muchos locales no se pintan todos (ni sus copias del bucle) de golpe: 8, y al
  // acercarse al final de los pintados, otros 8. El bucle mantiene su posición al crecer.
  const [renderCount, setRenderCount] = useState(RENDER_STEP)
  const restaurantsKey = restaurants.map((restaurant) => restaurant.id).join('|')
  useEffect(() => setRenderCount(RENDER_STEP), [restaurantsKey])
  const shown = useMemo(() => restaurants.slice(0, renderCount), [restaurants, renderCount])
  const hasMoreRef = useRef(false)
  hasMoreRef.current = renderCount < restaurants.length
  const growingRef = useRef(false)
  useEffect(() => {
    growingRef.current = false
  }, [renderCount])
  const growRef = useRef(() => {})
  growRef.current = () => {
    if (growingRef.current || !hasMoreRef.current) return
    growingRef.current = true
    setRenderCount((count) => Math.min(restaurants.length, count + RENDER_STEP))
  }

  useEffect(() => {
    const viewport = viewportRef.current
    const track = trackRef.current
    const group = groupRef.current

    if (!viewport || !track || !group || restaurants.length === 0) {
      return
    }

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const periodRef = { current: 0 }
    const offsetRef = { current: 0 }
    const pausedRef = { current: prefersReducedMotion }
    const suppressClickRef = { current: false }
    const activePointers = new Set<number>()
    let frameId = 0
    let resumeTimer = 0
    let lastTimestamp = performance.now()
    let dragPointerId: number | null = null
    let dragStartX = 0
    let dragStartOffset = 0
    let dragging = false

    const measurePeriod = () => {
      const groupWidth = group.getBoundingClientRect().width
      const trackGap = Number.parseFloat(getComputedStyle(track).gap || '0') || 0
      periodRef.current = groupWidth + trackGap
    }

    const render = () => {
      const period = periodRef.current
      if (period > 0) {
        offsetRef.current = wrapCarouselOffset(offsetRef.current, period)
      }
      track.style.transform = `translate3d(${-offsetRef.current}px, 0, 0)`
      // Se ve ya el final de las tarjetas pintadas: que se pinten las siguientes.
      if (hasMoreRef.current && period > 0) {
        const position = ((offsetRef.current % period) + period) % period
        if (position + viewport.clientWidth > period - GROW_MARGIN_PX) growRef.current()
      }
    }

    const pauseAutoplay = (scheduleResume: boolean) => {
      pausedRef.current = true
      window.clearTimeout(resumeTimer)

      if (prefersReducedMotion || !scheduleResume) {
        return
      }

      resumeTimer = window.setTimeout(() => {
        if (activePointers.size > 0) {
          return
        }

        pausedRef.current = false
        lastTimestamp = performance.now()
      }, RESUME_DELAY_MS)
    }

    measurePeriod()
    offsetRef.current = periodRef.current
    render()

    const resizeObserver = new ResizeObserver(() => {
      const previousPeriod = periodRef.current
      const previousOffset = offsetRef.current
      measurePeriod()

      if (periodRef.current <= 0) {
        return
      }

      if (previousPeriod > 0) {
        const relative = previousOffset - previousPeriod
        offsetRef.current = periodRef.current + relative
      } else {
        offsetRef.current = periodRef.current
      }
      render()
    })

    resizeObserver.observe(group)
    resizeObserver.observe(viewport)

    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary) {
        return
      }
      if (event.pointerType === 'mouse' && event.button !== 0) {
        return
      }

      activePointers.add(event.pointerId)
      pauseAutoplay(false)
      dragPointerId = event.pointerId
      dragStartX = event.clientX
      dragStartOffset = offsetRef.current
      dragging = false
    }

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerId !== dragPointerId) {
        return
      }

      const deltaX = event.clientX - dragStartX

      if (!dragging) {
        if (Math.abs(deltaX) < DRAG_THRESHOLD_PX) {
          return
        }

        dragging = true
        suppressClickRef.current = true
        viewport.classList.add(styles.dragging)
        viewport.setPointerCapture(event.pointerId)
      }

      offsetRef.current = dragStartOffset - deltaX
      render()
    }

    const releasePointer = (event: PointerEvent) => {
      if (!activePointers.delete(event.pointerId) && event.pointerId !== dragPointerId) {
        return
      }

      if (event.pointerId === dragPointerId) {
        if (viewport.hasPointerCapture(event.pointerId)) {
          viewport.releasePointerCapture(event.pointerId)
        }

        dragPointerId = null
        dragging = false
        viewport.classList.remove(styles.dragging)
      }

      pauseAutoplay(activePointers.size === 0)
    }

    const onClickCapture = (event: MouseEvent) => {
      if (!suppressClickRef.current) {
        return
      }

      event.preventDefault()
      event.stopPropagation()
      suppressClickRef.current = false
    }

    const step = (timestamp: number) => {
      const elapsedSeconds = Math.min((timestamp - lastTimestamp) / 1000, 0.05)
      lastTimestamp = timestamp

      if (!pausedRef.current && periodRef.current > 0) {
        const signedDelta =
          (direction === 'left' ? 1 : -1) * SCROLL_SPEED_PX_PER_SECOND * elapsedSeconds
        offsetRef.current += signedDelta
        render()
      }

      frameId = window.requestAnimationFrame(step)
    }

    viewport.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', releasePointer)
    window.addEventListener('pointercancel', releasePointer)
    viewport.addEventListener('click', onClickCapture, true)

    if (!prefersReducedMotion) {
      frameId = window.requestAnimationFrame(step)
    }

    return () => {
      window.cancelAnimationFrame(frameId)
      window.clearTimeout(resumeTimer)
      resizeObserver.disconnect()
      viewport.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', releasePointer)
      window.removeEventListener('pointercancel', releasePointer)
      viewport.removeEventListener('click', onClickCapture, true)
      viewport.classList.remove(styles.dragging)
      track.style.transform = ''
    }
  }, [restaurants, direction])

  const carouselRestaurants = duplicateUntilMinimum(shown)
  // Si algún local lleva un marco con adornos (copa, corona…), hueco arriba para que se vean.
  const hasOrnate = shown.some((restaurant) => frameStandsOut(cardFrameFor(restaurant), frameHasOrnaments))

  // El hueco de arriba se ajusta a lo que sobresale de verdad el marco más alto
  // de este carrusel (no al peor marco posible), para no dejar espacio vacío.
  useLayoutEffect(() => {
    const viewport = viewportRef.current
    const track = trackRef.current
    const group = groupRef.current
    if (!viewport || !track || !group) return
    if (!hasOrnate) {
      viewport.style.paddingTop = ''
      viewport.style.marginTop = ''
      return
    }
    const measure = () => {
      viewport.style.marginTop = ''
      const trackTop = track.getBoundingClientRect().top
      let overhang = 0
      group.querySelectorAll('img, span, i, div').forEach((element) => {
        const rect = element.getBoundingClientRect()
        if (rect.width > 0 && trackTop - rect.top > overhang) overhang = trackTop - rect.top
      })
      const pad = Math.ceil(overhang) + 10
      viewport.style.paddingTop = `${pad}px`
      // El adorno puede subir hasta la fila del título (que queda por encima),
      // así no queda una franja vacía entre «N restaurantes» y las tarjetas.
      const header = viewport.previousElementSibling
      if (header) {
        const headerTop = header.getBoundingClientRect().top
        let room = viewport.getBoundingClientRect().top - headerTop
        // …y también el margen vacío que queda encima del título.
        const above = viewport.parentElement?.previousElementSibling
        if (above) room += Math.max(0, headerTop - above.getBoundingClientRect().bottom - 6)
        const borrow = Math.max(0, Math.min(pad - 10, Math.floor(room)))
        viewport.style.marginTop = borrow > 0 ? `${-borrow}px` : ''
        // El título (y sus botones) siempre por encima del adorno, para verse y poder pulsarse.
        if (header instanceof HTMLElement && borrow > 0) {
          if (getComputedStyle(header).position === 'static') header.style.position = 'relative'
          header.style.zIndex = '2'
        }
      }
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(group)
    return () => observer.disconnect()
  }, [hasOrnate, restaurants])

  if (restaurants.length === 0) {
    return null
  }

  const renderGroup = (prefix: string) =>
    carouselRestaurants.map((restaurant, index) => (
      <RestaurantDiscoveryCard
        key={restaurantCarouselItemKey(prefix, restaurant.id, index)}
        restaurant={restaurant}
        onOpen={onOpenRestaurant}
        distanceKm={distancesKm?.[restaurant.slug]}
        hoursCaption={hoursCaptions?.[restaurant.slug]}
      />
    ))

  return (
    <div
      ref={viewportRef}
      className={`${styles.viewport} ${hasOrnate ? styles.viewportOrnate : ''}`.trim()}
      aria-label="Carrusel de restaurantes"
    >
      <div className={styles.track} ref={trackRef}>
        <div className={styles.group} ref={groupRef}>
          {renderGroup('a')}
        </div>
        {/* Copias para dar la vuelta: se pueden pulsar (casi siempre se ve una copia),
            pero el lector de pantalla y el tabulador no entran en ellas. Antes eran
            `inert` y por eso al pulsar una tarjeta del carrusel no pasaba nada. */}
        <div className={styles.group} aria-hidden="true" ref={skipTabInClone}>
          {renderGroup('b')}
        </div>
        <div className={styles.group} aria-hidden="true" ref={skipTabInClone}>
          {renderGroup('c')}
        </div>
      </div>
    </div>
  )
}

/** Las copias del carrusel no entran en el tabulador (sí se pueden pulsar). */
function skipTabInClone(node: HTMLDivElement | null): (() => void) | void {
  if (!node) return
  const apply = () => {
    node.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]').forEach((element) => {
      element.setAttribute('tabindex', '-1')
    })
  }
  apply()
  // Las tarjetas cambian (favoritos, marcos…): se vuelve a aplicar.
  const observer = new MutationObserver(apply)
  observer.observe(node, { childList: true, subtree: true })
  return () => observer.disconnect()
}

export default RestaurantInfiniteCarousel
