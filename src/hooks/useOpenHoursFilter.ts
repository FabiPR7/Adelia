import { useEffect, useMemo, useState } from 'react'
import type { PublicDiscoveryRestaurant } from '../utils/publicDiscovery'
import {
  matchesOpenHoursFilter,
  openHoursCaption,
  openHoursTitle,
  openingSoonList,
  type OpenHoursFilter,
} from '../utils/openingHoursFilter'

/**
 * Filtro de Buscar por horario. Con el filtro puesto, la hora se revisa cada minuto:
 * «Abierto ahora» a las 23:59 no puede seguir enseñando lo que cerró a las 23:30.
 */
export function useOpenHoursFilter() {
  const [filter, setFilter] = useState<OpenHoursFilter | null>(null)
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    if (!filter) return
    setNow(new Date())
    const timer = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [filter])

  return useMemo(() => {
    // «Abre pronto» sin nada en la próxima hora y media: el título pasa a «Lo próximo en abrir».
    let soonWithinWindow = true
    const apply = <T extends PublicDiscoveryRestaurant>(items: T[]): T[] => {
      if (!filter) return items
      if (filter.kind === 'soon') {
        const soon = openingSoonList(items, now)
        soonWithinWindow = soon.withinWindow
        return soon.items
      }
      return items.filter((item) => matchesOpenHoursFilter(item.schedule, filter, now))
    }
    const captions = (items: readonly PublicDiscoveryRestaurant[]): Record<string, string> | undefined => {
      if (!filter) return undefined
      const out: Record<string, string> = {}
      for (const item of items) {
        const text = openHoursCaption(item.schedule, filter, now)
        if (text) out[item.slug] = text
      }
      return out
    }
    const emptyMessage = !filter
      ? ''
      : filter.kind === 'now'
        ? 'Ahora mismo no hay ninguno abierto por aquí.'
        : filter.kind === 'soon'
          ? 'No hay ninguno que abra más tarde con horario puesto.'
          : `Ninguno abierto a las ${filter.time}. Prueba otra hora.`
    return {
      filter,
      setFilter,
      apply,
      captions,
      get title() {
        if (!filter) return ''
        return filter.kind === 'soon' && !soonWithinWindow ? 'Lo próximo en abrir' : openHoursTitle(filter, now)
      },
      emptyMessage,
    }
  }, [filter, now])
}
