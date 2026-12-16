import L from 'leaflet'
import { setWorkerUrl } from 'maplibre-gl'
// MapLibre 6 dibuja con una pieza aparte (worker): hay que decirle dónde está para
// que Vite la incluya al publicar la web.
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import '@maplibre/maplibre-gl-leaflet'
import { CLEAN_MAP_ATTRIBUTION, CLEAN_MAP_STYLE_URL } from '../constants/mapConfig'

setWorkerUrl(maplibreWorkerUrl)

interface GlMap {
  resize: () => void
  jumpTo: (options: { center: L.LatLng | [number, number]; zoom: number }) => void
  once: (event: string, handler: () => void) => void
  _actualCanvas: HTMLElement
}

type CleanBaseLayer = L.Layer & {
  getMaplibreMap?: () => GlMap | undefined
  _map?: L.Map | null
  _glMap?: GlMap | null
  _transitionEnd?: (event?: unknown) => void
  _zoomEnd?: () => void
  _resizeContainer?: () => void
}

/**
 * La capa redibuja en el siguiente fotograma tras un cambio de tamaño. Si el mapa
 * se quitaba antes (sales de «Perfil» o se cierra el mapa), ese fotograma fallaba con
 * «Cannot read properties of null (reading 'getZoom')». Es el mismo paso de la capa
 * (@maplibre/maplibre-gl-leaflet 0.1.4), pero sin hacer nada si ya no hay mapa.
 */
function guardRemovedMap(layer: CleanBaseLayer): void {
  const zoomEnd = layer._zoomEnd
  if (typeof zoomEnd === 'function') {
    layer._zoomEnd = function guardedZoomEnd(this: CleanBaseLayer) {
      if (this._map && this._glMap) zoomEnd.call(this)
    }
  }
  if (typeof layer._transitionEnd !== 'function') return
  layer._transitionEnd = function guardedTransitionEnd(this: CleanBaseLayer) {
    L.Util.requestAnimFrame(() => {
      const map = this._map
      const gl = this._glMap
      if (!map || !gl) return
      const zoom = map.getZoom()
      const center = map.getCenter()
      const offset = map.latLngToContainerPoint(map.getBounds().getNorthWest())
      this._resizeContainer?.()
      L.DomUtil.setTransform(gl._actualCanvas, offset, 1)
      gl.once('moveend', () => this._zoomEnd?.())
      gl.jumpTo({ center, zoom: zoom - 1 })
    })
  }
}

/**
 * Pone el mapa base limpio (sin negocios) en un mapa de Leaflet. Devuelve una función
 * para redibujarlo cuando cambia de tamaño o aparece: si el mapa nace escondido (p. ej.
 * «Perfil» se monta mientras ves «Contacto»), el dibujo se queda en gris hasta entonces.
 */
export function addCleanBaseMap(map: L.Map): () => void {
  const layer = (L as unknown as {
    maplibreGL: (options: { style: string; attribution: string }) => CleanBaseLayer
  }).maplibreGL({ style: CLEAN_MAP_STYLE_URL, attribution: CLEAN_MAP_ATTRIBUTION })
  guardRemovedMap(layer)
  layer.addTo(map)
  return () => {
    // Mapa ya quitado: nada que redibujar.
    if (!layer._map) return
    map.invalidateSize()
    // La capa ajusta su caja en el siguiente fotograma; después se redibuja el mapa.
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => layer.getMaplibreMap?.()?.resize())
    })
  }
}
