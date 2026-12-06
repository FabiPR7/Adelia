import { useCallback, useEffect, useMemo, useState } from 'react'
import type { PublicDiscoveryRestaurant } from '../utils/publicDiscovery'
import { openHoursCaption, openHoursTitle } from '../utils/openingHoursFilter'
import {
  applyDiscoveryFilters,
  countActiveFilters,
  EMPTY_DISCOVERY_FILTERS,
  type DiscoveryFilters,
} from '../utils/discoveryFilters'

/**
 * Estado del botón «Filtros» de Buscar. Con un filtro de horario puesto, la hora se
 * revisa cada minuto: «Abierto ahora» a las 23:59 no puede enseñar lo que cerró a las 23:30.
 */
export function useDiscoveryFilters() {
  const [filters, setFilters] = useState<DiscoveryFilters>(EMPTY_DISCOVERY_FILTERS)
  const [now, setNow] = useState(() => new Date())
  const hours = filters.hours

  useEffect(() => {
    if (!hours) return
    setNow(new Date())
    const timer = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [hours])

  const clear = useCallback(() => setFilters(EMPTY_DISCOVERY_FILTERS), [])

  return useMemo(() => {
    let soonWithinWindow = true
    const apply = <T extends PublicDiscoveryRestaurant>(items: T[]): T[] => {
      const result = applyDiscoveryFilters(items, filters, now)
      soonWithinWindow = result.soonWithinWindow
      return result.items
    }
    const captions = (items: readonly PublicDiscoveryRestaurant[]): Record<string, string> | undefined => {
      if (!hours) return undefined
      const out: Record<string, string> = {}
      for (const item of items) {
        const text = openHoursCaption(item.schedule, hours, now)
        if (text) out[item.slug] = text
      }
      return out
    }
    const activeCount = countActiveFilters(filters)
    return {
      filters,
      setFilters,
      clear,
      apply,
      captions,
      activeCount,
      /** «Abre pronto» sin nada en hora y media: la lista ya viene en el orden en que abren. */
      keepOrder: hours?.kind === 'soon',
      get title() {
        if (!hours) return ''
        return hours.kind === 'soon' && !soonWithinWindow ? 'Lo próximo en abrir' : openHoursTitle(hours, now)
      },
      emptyMessage: activeCount > 0 ? 'Ningún local cumple estos filtros. Prueba a quitar alguno.' : '',
      now,
    }
  }, [filters, hours, now, clear])
}
