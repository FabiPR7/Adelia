import { useEffect, useState } from 'react'
import { fetchPublicPromotions } from '../services/publicPromotions'
import { summarizePromotionsByCompany, type MapPromotionSummary } from '../utils/mapMarkerLayout'

/** Promociones activas por restaurante (cuántas y la más canjeada), para el mapa. */
export function useMapPromotions(): Record<string, MapPromotionSummary> | undefined {
  const [summary, setSummary] = useState<Record<string, MapPromotionSummary>>()

  useEffect(() => {
    let cancelled = false

    void fetchPublicPromotions()
      .then((promotions) => {
        if (!cancelled) {
          setSummary(summarizePromotionsByCompany(promotions))
        }
      })
      .catch(() => {
        // Sin promociones el mapa se ve igual, solo sin la franja de la promo.
      })

    return () => {
      cancelled = true
    }
  }, [])

  return summary
}
