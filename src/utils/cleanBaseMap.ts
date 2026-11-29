import L from 'leaflet'
import { setWorkerUrl } from 'maplibre-gl'
// MapLibre 6 dibuja con una pieza aparte (worker): hay que decirle dónde está para
// que Vite la incluya al publicar la web.
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import '@maplibre/maplibre-gl-leaflet'
import { CLEAN_MAP_ATTRIBUTION, CLEAN_MAP_STYLE_URL } from '../constants/mapConfig'

setWorkerUrl(maplibreWorkerUrl)

type CleanBaseLayer = L.Layer & { getMaplibreMap?: () => { resize: () => void } | undefined }

/**
 * Pone el mapa base limpio (sin negocios) en un mapa de Leaflet. Devuelve una función
 * para redibujarlo cuando cambia de tamaño o aparece: si el mapa nace escondido (p. ej.
 * «Perfil» se monta mientras ves «Contacto»), el dibujo se queda en gris hasta entonces.
 */
export function addCleanBaseMap(map: L.Map): () => void {
  const layer = (L as unknown as {
    maplibreGL: (options: { style: string; attribution: string }) => CleanBaseLayer
  }).maplibreGL({ style: CLEAN_MAP_STYLE_URL, attribution: CLEAN_MAP_ATTRIBUTION })
  layer.addTo(map)
  return () => {
    map.invalidateSize()
    // La capa ajusta su caja en el siguiente fotograma; después se redibuja el mapa.
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => layer.getMaplibreMap?.()?.resize())
    })
  }
}
