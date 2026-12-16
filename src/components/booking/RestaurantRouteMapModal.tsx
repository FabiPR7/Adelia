import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { addCleanBaseMap } from '../../utils/cleanBaseMap'
import { geocodePlace } from '../../services/geocoding'
import {
  buildGoogleMapsDirectionsUrl,
  estimateTravelMinutes,
  formatDistanceKm,
  formatTravelMinutes,
  haversineDistanceKm,
  type GeoCoordinates,
} from '../../utils/geo'
import { getLocationErrorMessage, requestUserLocation } from '../../utils/requestUserLocation'
import styles from './RestaurantRouteMapModal.module.css'
import 'leaflet/dist/leaflet.css'

interface RestaurantRouteMapModalProps {
  isOpen: boolean
  onClose: () => void
  restaurantName: string
  addressQuery: string
  restaurantCoords: GeoCoordinates | null
  cityFallback?: string
}

function createDotIcon(color: string, label: string): L.DivIcon {
  return L.divIcon({
    className: '',
    html: `<span aria-hidden="true" style="
      display:flex;align-items:center;justify-content:center;
      width:18px;height:18px;border-radius:999px;
      background:${color};border:2px solid #fff;
      box-shadow:0 4px 12px rgba(0,0,0,0.28);
    " title="${label}"></span>`,
    iconSize: [18, 18],
    iconAnchor: [9, 9],
  })
}

export default function RestaurantRouteMapModal({
  isOpen,
  onClose,
  restaurantName,
  addressQuery,
  restaurantCoords,
  cityFallback = '',
}: RestaurantRouteMapModalProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const redrawRef = useRef<() => void>(() => undefined)
  const layerGroupRef = useRef<L.LayerGroup | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [userCoords, setUserCoords] = useState<GeoCoordinates | null>(null)
  const [destinationCoords, setDestinationCoords] = useState<GeoCoordinates | null>(restaurantCoords)
  const [distanceKm, setDistanceKm] = useState<number | null>(null)

  // Coordenadas como números: el objeto cambia en cada pintado y volvía a pedir la ubicación.
  const restaurantLat = restaurantCoords?.lat ?? null
  const restaurantLng = restaurantCoords?.lng ?? null

  useEffect(() => {
    if (!isOpen) {
      return
    }

    let cancelled = false

    const load = async () => {
      setIsLoading(true)
      setError(null)
      setDistanceKm(null)
      setUserCoords(null)

      // Primero, dónde está el local: se enseña aunque no sepamos dónde estás tú.
      let destination: GeoCoordinates | null = restaurantLat != null && restaurantLng != null
        ? { lat: restaurantLat, lng: restaurantLng }
        : null
      if (!destination && addressQuery.trim()) {
        destination = await geocodePlace(addressQuery.trim()).catch(() => null)
      }
      if (cancelled) {
        return
      }
      setDestinationCoords(destination)

      try {
        const location = await requestUserLocation(cityFallback)
        if (cancelled) {
          return
        }
        setUserCoords(location.coords)
        if (destination) {
          setDistanceKm(haversineDistanceKm(location.coords, destination))
        } else {
          setError('No encontramos la ubicación del restaurante.')
        }
      } catch (locationError) {
        if (!cancelled) {
          setError(destination
            ? 'No sabemos dónde estás: te enseñamos dónde está el local. Activa la ubicación para ver la distancia.'
            : getLocationErrorMessage(locationError, Boolean(cityFallback.trim())))
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void load()

    return () => {
      cancelled = true
    }
  }, [addressQuery, cityFallback, isOpen, restaurantLat, restaurantLng])

  useEffect(() => {
    if (!isOpen || !mapContainerRef.current) {
      return undefined
    }

    if (!mapRef.current) {
      const map = L.map(mapContainerRef.current, {
        scrollWheelZoom: true,
        zoomControl: true,
      })

      // Mapa limpio: solo nuestros restaurantes, sin tiendas ni negocios.
      redrawRef.current = addCleanBaseMap(map)

      layerGroupRef.current = L.layerGroup().addTo(map)
      mapRef.current = map
    }

    return () => {
      if (mapRef.current) {
        mapRef.current.remove()
        mapRef.current = null
        layerGroupRef.current = null
      }
    }
  }, [isOpen])

  useEffect(() => {
    const map = mapRef.current
    const layerGroup = layerGroupRef.current

    if (!isOpen || !map || !layerGroup || !destinationCoords) {
      return
    }

    layerGroup.clearLayers()

    if (!userCoords) {
      // Sin tu ubicación: solo el local, centrado.
      layerGroup.addLayer(L.marker([destinationCoords.lat, destinationCoords.lng], {
        icon: createDotIcon('#c45c3e', restaurantName),
      }).bindTooltip(restaurantName, { permanent: false, direction: 'top' }))
      map.setView([destinationCoords.lat, destinationCoords.lng], 16)
      window.setTimeout(() => {
        redrawRef.current()
        map.invalidateSize()
      }, 80)
      return
    }

    const userMarker = L.marker([userCoords.lat, userCoords.lng], {
      icon: createDotIcon('#2563eb', 'Tu ubicación'),
    }).bindTooltip('Tú', { permanent: false, direction: 'top' })

    const destinationMarker = L.marker([destinationCoords.lat, destinationCoords.lng], {
      icon: createDotIcon('#c45c3e', restaurantName),
    }).bindTooltip(restaurantName, { permanent: false, direction: 'top' })

    const routeLine = L.polyline(
      [
        [userCoords.lat, userCoords.lng],
        [destinationCoords.lat, destinationCoords.lng],
      ],
      {
        color: '#2563eb',
        weight: 4,
        opacity: 0.75,
        dashArray: '8 8',
      },
    )

    layerGroup.addLayer(routeLine)
    layerGroup.addLayer(userMarker)
    layerGroup.addLayer(destinationMarker)

    const bounds = L.latLngBounds([
      [userCoords.lat, userCoords.lng],
      [destinationCoords.lat, destinationCoords.lng],
    ])

    window.setTimeout(() => {
      // También el dibujo del mapa: en una ventana que se abre puede quedarse en gris.
      redrawRef.current()
      map.fitBounds(bounds.pad(0.22), { maxZoom: 15 })
    }, 80)
  }, [destinationCoords, isOpen, restaurantName, userCoords])

  if (!isOpen) {
    return null
  }

  const drivingMinutes = distanceKm != null ? estimateTravelMinutes(distanceKm, 'driving') : null
  const walkingMinutes = distanceKm != null ? estimateTravelMinutes(distanceKm, 'walking') : null
  const mapsUrl = !destinationCoords
    ? null
    : userCoords
      ? buildGoogleMapsDirectionsUrl(userCoords, destinationCoords, 'driving')
      // Sin tu ubicación, Google Maps calcula la ruta desde donde estés.
      : `https://www.google.com/maps/dir/?api=1&destination=${destinationCoords.lat},${destinationCoords.lng}`

  return (
    <div className={styles.page} onClick={onClose} role="presentation">
      <div
        className={styles.dialog}
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="route-map-title"
      >
        <div className={styles.header}>
          <div className={styles.headerCopy}>
            <h2 id="route-map-title">Cómo llegar</h2>
            <p>{restaurantName}</p>
          </div>
          <button type="button" className={styles.closeButton} onClick={onClose} aria-label="Cerrar">
            ×
          </button>
        </div>

        <div className={styles.mapWrap}>
          <div ref={mapContainerRef} className={styles.map} aria-label="Mapa con tu ubicación y el restaurante" />
          {isLoading ? <div className={styles.loadingOverlay}>Calculando ruta…</div> : null}
        </div>

        {distanceKm != null && drivingMinutes != null && walkingMinutes != null ? (
          <div className={styles.stats}>
            <div className={styles.stat}>
              <strong>{formatDistanceKm(distanceKm)}</strong>
              <span>Distancia</span>
            </div>
            <div className={styles.stat}>
              <strong>{formatTravelMinutes(drivingMinutes)}</strong>
              <span>En coche</span>
            </div>
            <div className={styles.stat}>
              <strong>{formatTravelMinutes(walkingMinutes)}</strong>
              <span>A pie</span>
            </div>
          </div>
        ) : null}

        <div className={styles.legend}>
          {userCoords ? (
            <span className={styles.legendItem}>
              <span className={`${styles.legendDot} ${styles.legendYou}`} />
              Tú
            </span>
          ) : null}
          <span className={styles.legendItem}>
            <span className={`${styles.legendDot} ${styles.legendDest}`} />
            Restaurante
          </span>
        </div>

        {error ? (
          <p className={destinationCoords && !userCoords ? styles.infoMessage : styles.errorMessage}>{error}</p>
        ) : null}

        <div className={styles.actions}>
          {mapsUrl ? (
            <a
              href={mapsUrl}
              target="_blank"
              rel="noreferrer"
              className={styles.primaryAction}
            >
              Abrir en Google Maps
            </a>
          ) : null}
          <button type="button" className={styles.secondaryAction} onClick={onClose}>
            Cerrar
          </button>
        </div>
      </div>
    </div>
  )
}
