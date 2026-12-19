import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { addCleanBaseMap } from '../utils/cleanBaseMap'
import { densestClusterPoints } from '../utils/geo'
import { adelinaCoinUrl } from '../constants/adelina'
import { DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM } from '../constants/mapConfig'
import {
  formatDistanceKm,
  type GeoCoordinates,
} from '../utils/geo'
import { CLOUDINARY_DISPLAY, optimizeCloudinaryUrl } from '../utils/cloudinaryUrl'
import {
  formatDiscoveryRatingBadge,
  restaurantsForDiscoveryMap,
  type PublicDiscoveryRestaurant,
} from '../utils/publicDiscovery'
import { clusterScreenPoints, type MapPromotionSummary } from '../utils/mapMarkerLayout'
import { cardHoursCaption, openHoursCaption, type CardHoursTone } from '../utils/openingHoursFilter'
import { getPriceRangeSymbol, getVenueTypeLabel } from '../data/companyProfileFacilities'
import { cardFrameFor, frameRarity, type FrameRarity } from '../data/cardFrames'
import styles from './NearbyRestaurantsMap.module.css'
import 'leaflet/dist/leaflet.css'

type MapRestaurant = PublicDiscoveryRestaurant & { distanceKm?: number }

/** Tamaño del pin redondo (todos iguales). */
const PIN_SIZE = 44
/** Pines a menos de esto en pantalla se juntan en una burbuja con número. */
const CLUSTER_RADIUS_PX = 50
/** Con este zoom ya no se agrupa: se ven todos aunque se toquen. */
const NO_CLUSTER_ZOOM = 17

/** Color del borde fino según la rareza del marco que lleva el local. */
const FRAME_RING: Record<FrameRarity, string> = {
  common: '#b8875a',
  rare: '#5b8fd6',
  epic: '#9b5de5',
  legendary: '#e0a81e',
}

const TONE_CLASS: Record<CardHoursTone, string> = {
  open: styles.toneOpen,
  soon: styles.toneSoon,
  closed: styles.toneClosed,
}

/** Icono «utensils-crossed» de lucide, en texto porque los marcadores de Leaflet son HTML. */
const UTENSILS_ICON_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 2-2.3 2.3a3 3 0 0 0 0 4.2l1.8 1.8a3 3 0 0 0 4.2 0L22 8"/><path d="M15 15 3.3 3.3a4.2 4.2 0 0 0 0 6l7.3 7.3c.7.7 2 .7 2.8 0L15 15Zm0 0 7 7"/><path d="m2.1 21.8 6.4-6.3"/><path d="m19 5-7 7"/></svg>'

interface NearbyRestaurantsMapProps {
  restaurants: PublicDiscoveryRestaurant[]
  userCoords: GeoCoordinates | null
  homeCoords: GeoCoordinates | null
  locating: boolean
  locationError: string | null
  /** Local resaltado (por ejemplo, el de la ficha abierta). */
  selectedSlug?: string | null
  /** Solo el mapa: quien lo usa pone su propia cabecera y controles. */
  bare?: boolean
  /** Promociones por id de restaurante: número en el pin y la más canjeada en la tarjeta. */
  promotions?: Record<string, MapPromotionSummary>
  onRequestGps: () => void
  onOpenRestaurant: (restaurant: PublicDiscoveryRestaurant) => void
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function photoFor(restaurant: PublicDiscoveryRestaurant): string {
  return restaurant.photoUrl.trim()
    ? optimizeCloudinaryUrl(restaurant.photoUrl, CLOUDINARY_DISPLAY.photoThumb)
    : ''
}

function frameRingFor(restaurant: PublicDiscoveryRestaurant): string | null {
  const frame = cardFrameFor(restaurant)
  return frame === 'none' ? null : FRAME_RING[frameRarity(frame)]
}

function createYouIcon(): L.DivIcon {
  return L.divIcon({
    className: styles.youMarker,
    html: `<span class="${styles.youPulse}" aria-hidden="true"></span><span class="${styles.youDot}" aria-hidden="true"></span>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  })
}

function createPinIcon(restaurant: MapRestaurant, active: boolean, promoCount: number): L.DivIcon {
  const photo = photoFor(restaurant)
  const ring = frameRingFor(restaurant)
  const hours = cardHoursCaption(restaurant.schedule)
  const photoHtml = photo
    ? `<img src="${escapeHtml(photo)}" alt="" draggable="false" />`
    : `<span class="${styles.pinFallback}">${UTENSILS_ICON_SVG}</span>`
  const dotHtml = hours
    ? `<span class="${styles.pinStatus} ${TONE_CLASS[hours.tone]}" aria-hidden="true"></span>`
    : ''
  const promoHtml = promoCount > 0
    ? `<span class="${styles.pinPromo}" title="${promoCount} ${promoCount === 1 ? 'promoción' : 'promociones'}">${promoCount}</span>`
    : ''

  return L.divIcon({
    className: [styles.pin, active ? styles.pinActive : ''].filter(Boolean).join(' '),
    html: `<span class="${styles.pinPhoto}"${ring ? ` style="--pin-ring:${ring}"` : ''} data-framed="${ring ? 'true' : 'false'}">${photoHtml}</span>${dotHtml}${promoHtml}`,
    iconSize: [PIN_SIZE, PIN_SIZE],
    iconAnchor: [PIN_SIZE / 2, PIN_SIZE / 2],
  })
}

function createClusterIcon(count: number): L.DivIcon {
  const size = count >= 10 ? 52 : 46
  return L.divIcon({
    className: styles.cluster,
    html: `<span class="${styles.clusterBubble}">${count}</span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  })
}

function venueLine(restaurant: PublicDiscoveryRestaurant): string {
  const types = restaurant.venueTypes.slice(0, 2).map(getVenueTypeLabel).filter(Boolean)
  const price = getPriceRangeSymbol(restaurant.priceRange)
  return [...types, price].filter(Boolean).join(' · ')
}

function MapRestaurantCard({
  restaurant,
  active,
  promotion,
  onFocus,
  onOpen,
  onClose,
}: {
  restaurant: MapRestaurant
  active: boolean
  promotion?: MapPromotionSummary
  onFocus: () => void
  onOpen: () => void
  onClose: () => void
}) {
  const photo = restaurant.photoUrl.trim()
    ? optimizeCloudinaryUrl(restaurant.photoUrl, CLOUDINARY_DISPLAY.photoPreview)
    : ''
  const rating = formatDiscoveryRatingBadge(restaurant)
  const tone = cardHoursCaption(restaurant.schedule)?.tone
  const hours = openHoursCaption(restaurant.schedule, { kind: 'now' })
  const distance = typeof restaurant.distanceKm === 'number' ? formatDistanceKm(restaurant.distanceKm) : ''
  const meta = venueLine(restaurant)

  return (
    <article
      className={`${styles.card} ${active ? styles.cardActive : ''}`}
      data-slug={restaurant.slug}
      onClick={active ? undefined : onFocus}
    >
      <div className={styles.cardPhoto}>
        {photo ? (
          <img src={photo} alt="" loading="lazy" draggable={false} />
        ) : (
          <span className={styles.pinFallback} dangerouslySetInnerHTML={{ __html: UTENSILS_ICON_SVG }} />
        )}
        {rating ? (
          <span className={styles.cardRating}>
            <img src={adelinaCoinUrl} alt="" draggable={false} />
            {rating}
          </span>
        ) : null}
        <button
          type="button"
          className={styles.cardClose}
          onClick={(event) => {
            event.stopPropagation()
            onClose()
          }}
          aria-label="Cerrar"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className={styles.cardBody}>
        <p className={styles.cardName}>{restaurant.name}</p>
        {meta ? <p className={styles.cardMeta}>{meta}</p> : null}
        {hours || distance ? (
          <p className={`${styles.cardHours} ${tone ? TONE_CLASS[tone] : ''}`}>
            {hours ? <span className={styles.cardHoursText}>{hours}</span> : null}
            {hours && distance ? <span aria-hidden="true">·</span> : null}
            {distance ? <span>{distance}</span> : null}
          </p>
        ) : null}
        {promotion ? (
          <p className={styles.cardPromo}>
            <span className={styles.cardPromoTitle}>{promotion.title}</span>
            {promotion.count > 1 ? <span className={styles.cardPromoMore}>+{promotion.count - 1} más</span> : null}
          </p>
        ) : null}
        <button
          type="button"
          className={styles.cardCta}
          onClick={(event) => {
            event.stopPropagation()
            onOpen()
          }}
        >
          {restaurant.canReserve ? 'Reservar' : 'Ver local'}
        </button>
      </div>
    </article>
  )
}

function NearbyRestaurantsMap({
  restaurants,
  userCoords,
  homeCoords,
  locating,
  locationError,
  selectedSlug = null,
  bare = false,
  promotions,
  onRequestGps,
  onOpenRestaurant,
}: NearbyRestaurantsMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const baseLayerRef = useRef<L.LayerGroup | null>(null)
  const pinLayerRef = useRef<L.LayerGroup | null>(null)
  const lastFitKeyRef = useRef('')
  const redrawPinsRef = useRef<() => void>(() => {})
  const [activeSlug, setActiveSlug] = useState<string | null>(null)

  const origin = userCoords ?? homeCoords
  const originKind = userCoords ? 'gps' : homeCoords ? 'home' : null

  // Locales de Lunelia: pin con foto (hasta 40). Fichas «sin reclamar»: puntito sin foto
  // (un círculo del mapa, casi no pesa), para que se vean todos sin que vaya lento.
  const nearby = useMemo(
    () => restaurantsForDiscoveryMap(restaurants.filter((item) => !item.unclaimed), origin),
    [origin, restaurants],
  )
  const dots = useMemo(
    () => restaurantsForDiscoveryMap(restaurants.filter((item) => item.unclaimed), origin, 200),
    [origin, restaurants],
  )
  const dotLayerRef = useRef<L.LayerGroup | null>(null)
  const openRestaurantRef = useRef(onOpenRestaurant)
  openRestaurantRef.current = onOpenRestaurant

  const active = activeSlug ? nearby.find((item) => item.slug === activeSlug) ?? null : null

  // Si el local de la tarjeta deja de estar en el mapa (por un filtro), se cierra.
  useEffect(() => {
    if (activeSlug && !nearby.some((item) => item.slug === activeSlug)) {
      setActiveSlug(null)
    }
  }, [activeSlug, nearby])

  const carouselRef = useRef<HTMLDivElement>(null)
  const scrollTimerRef = useRef(0)
  const activeSlugRef = useRef<string | null>(null)
  activeSlugRef.current = activeSlug
  // Si la elección vino de deslizar, el carrusel ya está en su sitio: solo se mueve el mapa.
  const pickedByScrollRef = useRef(false)
  const wasOpenRef = useRef(false)
  const viewBeforeCardsRef = useRef<{ center: L.LatLng; zoom: number } | null>(null)

  const scrollToCard = useCallback((slug: string, smooth: boolean) => {
    const carousel = carouselRef.current
    const card = carousel?.querySelector<HTMLElement>(`[data-slug="${CSS.escape(slug)}"]`)
    if (!carousel || !card) return
    carousel.scrollTo({
      left: card.offsetLeft - (carousel.clientWidth - card.offsetWidth) / 2,
      behavior: smooth ? 'smooth' : 'auto',
    })
  }, [])

  // Al elegir un local: el carrusel va a su tarjeta y el mapa enseña su pin por encima de ella.
  useEffect(() => {
    const map = mapRef.current
    const wasOpen = wasOpenRef.current
    wasOpenRef.current = Boolean(active)
    if (!map) return
    if (!wasOpen && active) viewBeforeCardsRef.current = { center: map.getCenter(), zoom: map.getZoom() }
    if (wasOpen !== Boolean(active)) {
      // Con la tarjeta abierta el mapa es más alto.
      map.invalidateSize({ pan: false })
    }
    if (!active) {
      // Al cerrar, el mapa vuelve a la vista de antes de abrir las tarjetas.
      const saved = viewBeforeCardsRef.current
      viewBeforeCardsRef.current = null
      if (saved) map.setView(saved.center, saved.zoom, { animate: true })
      return
    }
    if (!pickedByScrollRef.current) {
      scrollToCard(active.slug, wasOpen)
    }
    pickedByScrollRef.current = false
    const cardsHeight = carouselRef.current?.offsetHeight ?? 0
    map.panInside([active.latitude as number, active.longitude as number], {
      paddingTopLeft: [50, 50],
      paddingBottomRight: [50, cardsHeight + 40],
    })
  }, [active, scrollToCard])

  useEffect(() => () => window.clearTimeout(scrollTimerRef.current), [])

  const handleCarouselScroll = () => {
    window.clearTimeout(scrollTimerRef.current)
    scrollTimerRef.current = window.setTimeout(() => {
      const carousel = carouselRef.current
      if (!carousel) return
      const center = carousel.scrollLeft + carousel.clientWidth / 2
      let best: string | null = null
      let bestDistance = Number.POSITIVE_INFINITY
      carousel.querySelectorAll<HTMLElement>('[data-slug]').forEach((card) => {
        const distance = Math.abs(card.offsetLeft + card.offsetWidth / 2 - center)
        if (distance < bestDistance) {
          bestDistance = distance
          best = card.dataset.slug ?? null
        }
      })
      if (best && best !== activeSlugRef.current) {
        pickedByScrollRef.current = true
        setActiveSlug(best)
      }
    }, 120)
  }

  const activeIndex = active ? nearby.findIndex((item) => item.slug === active.slug) : -1
  const goTo = (offset: number) => {
    const next = nearby[activeIndex + offset]
    if (next) setActiveSlug(next.slug)
  }

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) {
      return
    }

    const map = L.map(mapContainerRef.current, {
      center: [DEFAULT_MAP_CENTER.lat, DEFAULT_MAP_CENTER.lng],
      zoom: DEFAULT_MAP_ZOOM,
      // La rueda del ratón no hace zoom hasta pulsar el mapa: si no, al bajar
      // por la página el mapa atrapa la rueda y se aleja hasta verse el mundo.
      scrollWheelZoom: false,
      zoomControl: true,
    })
    map.on('click focus', () => map.scrollWheelZoom.enable())
    map.on('mouseout blur', () => map.scrollWheelZoom.disable())
    // Tocar el fondo del mapa cierra la tarjeta.
    map.on('click', () => setActiveSlug(null))

    // Mapa limpio: solo nuestros restaurantes, sin tiendas ni negocios.
    const redrawBaseMap = addCleanBaseMap(map)

    baseLayerRef.current = L.layerGroup().addTo(map)
    dotLayerRef.current = L.layerGroup().addTo(map)
    pinLayerRef.current = L.layerGroup().addTo(map)
    mapRef.current = map
    // Al cambiar el zoom cambia lo que se pisa: se vuelven a agrupar los pines.
    map.on('zoomend', () => redrawPinsRef.current())

    // También el dibujo del mapa (si no, puede quedarse en gris como pasaba en «Perfil»).
    const resize = window.setTimeout(redrawBaseMap, 80)

    return () => {
      window.clearTimeout(resize)
      map.remove()
      mapRef.current = null
      baseLayerRef.current = null
      pinLayerRef.current = null
    }
  }, [])

  // Tu posición y el encuadre: solo cuando cambian los locales o tu zona.
  // Puntitos de las fichas sin reclamar: nombre al pasar por encima, y al tocar, su ficha.
  useEffect(() => {
    const layer = dotLayerRef.current
    if (!layer) return
    layer.clearLayers()
    for (const item of dots) {
      L.circleMarker([item.latitude as number, item.longitude as number], {
        radius: 5,
        color: '#ffffff',
        weight: 2,
        fillColor: '#8a7f74',
        fillOpacity: 1,
      })
        .bindTooltip(`${item.name} · aún no está en Lunelia`, { direction: 'top', offset: [0, -6] })
        .on('click', (event) => {
          L.DomEvent.stopPropagation(event)
          openRestaurantRef.current(item)
        })
        .addTo(layer)
    }
  }, [dots])

  useEffect(() => {
    const map = mapRef.current
    const baseLayer = baseLayerRef.current
    if (!map || !baseLayer) {
      return
    }

    baseLayer.clearLayers()

    if (!origin && nearby.length === 0) {
      lastFitKeyRef.current = ''
      const idleTimer = window.setTimeout(() => {
        map.setView([DEFAULT_MAP_CENTER.lat, DEFAULT_MAP_CENTER.lng], DEFAULT_MAP_ZOOM)
        map.invalidateSize()
      }, 60)
      return () => window.clearTimeout(idleTimer)
    }

    if (origin) {
      L.marker([origin.lat, origin.lng], {
        icon: createYouIcon(),
        interactive: false,
        zIndexOffset: 1200,
      }).bindTooltip(originKind === 'gps' ? 'Estás aquí' : 'Tu zona', {
        direction: 'top',
        offset: [0, -10],
      }).addTo(baseLayer)

      L.circle([origin.lat, origin.lng], {
        radius: 900,
        color: '#2563eb',
        weight: 1,
        opacity: 0.35,
        fillColor: '#2563eb',
        fillOpacity: 0.08,
        interactive: false,
      }).addTo(baseLayer)
    }

    const points: L.LatLngTuple[] = origin ? [[origin.lat, origin.lng]] : []
    nearby.forEach((item) => points.push([item.latitude as number, item.longitude as number]))

    const fitKey = `${origin ? `${origin.lat},${origin.lng}` : 'no-origin'}|${nearby.map((item) => item.slug).join(',')}`
    const shouldFit = lastFitKeyRef.current !== fitKey

    const frameTimer = window.setTimeout(() => {
      map.invalidateSize()
      if (!shouldFit || points.length === 0) {
        redrawPinsRef.current()
        return
      }
      // Se marca al encuadrar, no antes: si el efecto se repite y cancela
      // este temporizador, la siguiente pasada tiene que volver a intentarlo.
      lastFitKeyRef.current = fitKey
      if (points.length === 1) {
        map.setView(points[0], 14)
        return
      }
      // Sin zona elegida se encuadra donde hay más locales: un local suelto en
      // otra ciudad no obliga a alejar el mapa (sigue saliendo si se aleja a mano).
      const fitPoints = origin
        ? points
        : densestClusterPoints(
            nearby.map((item) => ({ lat: item.latitude as number, lng: item.longitude as number })),
          ).map((item) => [item.lat, item.lng] as L.LatLngTuple)
      if (fitPoints.length === 1) {
        map.setView(fitPoints[0], 14)
        return
      }
      map.fitBounds(L.latLngBounds(fitPoints), {
        padding: [36, 36],
        maxZoom: 15,
        animate: true,
      })
    }, 80)

    return () => window.clearTimeout(frameTimer)
  }, [nearby, origin, originKind])

  // Pines y burbujas: se rehacen al cambiar el zoom, los locales o el elegido.
  useEffect(() => {
    const map = mapRef.current
    const pinLayer = pinLayerRef.current
    if (!map || !pinLayer) {
      return
    }

    redrawPinsRef.current = () => {
      pinLayer.clearLayers()
      if (nearby.length === 0) {
        return
      }

      // El elegido y el resaltado nunca se meten en una burbuja.
      const loose = nearby.filter((item) => item.slug !== activeSlug && item.slug !== selectedSlug)
      const radius = map.getZoom() >= NO_CLUSTER_ZOOM ? 0 : CLUSTER_RADIUS_PX
      const groups = clusterScreenPoints(
        loose.map((item) => map.latLngToLayerPoint([item.latitude as number, item.longitude as number])),
        radius,
      )

      const addPin = (item: MapRestaurant, highlighted: boolean) => {
        const marker = L.marker([item.latitude as number, item.longitude as number], {
          icon: createPinIcon(item, highlighted, promotions?.[item.id]?.count ?? 0),
          riseOnHover: true,
          title: item.name,
          zIndexOffset: highlighted ? 1000 : 200,
        })
        marker.on('click', (event) => {
          L.DomEvent.stopPropagation(event)
          setActiveSlug(item.slug)
        })
        pinLayer.addLayer(marker)
      }

      groups.forEach((group) => {
        if (group.length === 1) {
          addPin(loose[group[0]], false)
          return
        }
        const members = group.map((index) => loose[index])
        const bounds = L.latLngBounds(
          members.map((item) => [item.latitude as number, item.longitude as number] as L.LatLngTuple),
        )
        const marker = L.marker(bounds.getCenter(), {
          icon: createClusterIcon(members.length),
          title: `${members.length} locales`,
          zIndexOffset: 400,
        })
        marker.on('click', (event) => {
          L.DomEvent.stopPropagation(event)
          // Acercar hasta que se separen (o al zoom donde ya no se agrupa).
          map.fitBounds(bounds, { padding: [60, 60], maxZoom: NO_CLUSTER_ZOOM, animate: true })
        })
        pinLayer.addLayer(marker)
      })

      for (const slug of [selectedSlug, activeSlug]) {
        const item = slug ? nearby.find((entry) => entry.slug === slug) : null
        if (item) {
          addPin(item, true)
        }
      }
    }

    redrawPinsRef.current()
  }, [nearby, activeSlug, selectedSlug, promotions])

  const hasOrigin = Boolean(origin)
  const subtitle = nearby.length === 0
    ? hasOrigin
      ? 'Con estos filtros no hay locales con ubicación cerca.'
      : 'Activa la ubicación para verte en el mapa, o mira los locales con pin.'
    : hasOrigin
      ? originKind === 'gps'
        ? `${nearby.length} ${nearby.length === 1 ? 'local' : 'locales'} cerca de ti.`
        : `${nearby.length} ${nearby.length === 1 ? 'local' : 'locales'} cerca de tu zona.`
      : `${nearby.length} ${nearby.length === 1 ? 'local' : 'locales'} en el mapa.`

  const mapCard = (
    <div className={`${styles.mapCard} ${bare ? styles.mapCardFill : ''} ${active ? styles.mapCardOpen : ''}`}>
      <div
        ref={mapContainerRef}
        className={`${styles.map} ${bare ? styles.mapFill : ''}`}
        aria-label="Mapa con tu ubicación y restaurantes cercanos"
      />

      {active ? (
        <div className={styles.cardsWrap}>
          <div
            ref={carouselRef}
            className={styles.cards}
            onScroll={handleCarouselScroll}
            role="region"
            aria-label="Locales del mapa: desliza para ver más"
          >
            {nearby.map((item) => (
              <MapRestaurantCard
                key={item.slug}
                restaurant={item}
                active={item.slug === active.slug}
                promotion={promotions?.[item.id]}
                onFocus={() => setActiveSlug(item.slug)}
                onOpen={() => onOpenRestaurant(item)}
                onClose={() => setActiveSlug(null)}
              />
            ))}
          </div>
          {activeIndex > 0 ? (
            <button type="button" className={`${styles.cardsArrow} ${styles.cardsArrowPrev}`} onClick={() => goTo(-1)} aria-label="Local anterior">
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
          ) : null}
          {activeIndex >= 0 && activeIndex < nearby.length - 1 ? (
            <button type="button" className={`${styles.cardsArrow} ${styles.cardsArrowNext}`} onClick={() => goTo(1)} aria-label="Local siguiente">
              <ChevronRight size={20} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}

      {!bare && !hasOrigin && nearby.length === 0 ? (
        <div className={styles.overlay}>
          <p>Para ver dónde estás y qué hay cerca, permite tu ubicación o completa tu zona en el perfil.</p>
          <button type="button" className={styles.overlayButton} onClick={onRequestGps} disabled={locating}>
            {locating ? 'Buscando…' : 'Mostrar cerca de mí'}
          </button>
        </div>
      ) : null}

      {locating ? <div className={styles.loading}>Obteniendo tu ubicación…</div> : null}
    </div>
  )

  if (bare) {
    return mapCard
  }

  return (
    <section className={styles.section} aria-labelledby="nearby-map-title">
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Cerca de ti</p>
          <h2 id="nearby-map-title">Mapa de tu alrededor</h2>
          <p className={styles.lead}>{subtitle}</p>
        </div>
        <button
          type="button"
          className={styles.gpsButton}
          onClick={onRequestGps}
          disabled={locating}
        >
          {locating ? 'Ubicando…' : userCoords ? 'Actualizar GPS' : 'Usar mi ubicación'}
        </button>
      </header>

      {mapCard}

      {locationError ? <p className={styles.error}>{locationError}</p> : null}
    </section>
  )
}

export default NearbyRestaurantsMap
