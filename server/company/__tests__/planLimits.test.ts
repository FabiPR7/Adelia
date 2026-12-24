import { describe, expect, it } from 'vitest'
import {
  clampPromotionsToPlan,
  planAllowsDeposits,
  planAllowsMenuGrid,
  planAllowsMenuPdf,
  planMaxActiveMaps,
  planMaxMenus,
  planMaxPhotos,
  planMaxPromosOfType,
  planMaxTables,
  planMaxVideos,
} from '../planLimits.ts'
import { COMPANY_PLAN_CAPABILITIES, COMPANY_PLAN_IDS } from '../../../src/data/companyPlans.ts'

const promos = (type: string, count: number) =>
  Array.from({ length: count }, (_, index) => ({ id: `${type}-${index}`, type }))

const clamp = (items: { type: string }[], planId: 'free' | 'basic' | 'premium') =>
  clampPromotionsToPlan(items, planId, (item) => item.type)

describe('clampPromotionsToPlan', () => {
  it('publishes nothing on the free plan', () => {
    expect(clamp(promos('reservation_ladder', 2), 'free')).toEqual([])
  })

  it('limits Sala to 3 ladder promotions and no other types', () => {
    const result = clamp([...promos('reservation_ladder', 5), ...promos('time_limited', 2)], 'basic')

    expect(result).toHaveLength(3)
    expect(result.every((item) => item.type === 'reservation_ladder')).toBe(true)
  })

  it('limits Local to 10 of each type', () => {
    const result = clamp([...promos('reservation_ladder', 12), ...promos('attendance', 12)], 'premium')

    expect(result).toHaveLength(20)
  })
})

describe('respaldo si la lista de planes no se puede leer', () => {
  it('da lo mismo que los planes que se enseñan (también las mesas)', () => {
    const shown = (id: string, planId: (typeof COMPANY_PLAN_IDS)[number]) =>
      COMPANY_PLAN_CAPABILITIES.find((item) => item.id === id)!.values[planId]
    for (const planId of COMPANY_PLAN_IDS) {
      expect(planMaxTables(planId)).toBe(shown('tables', planId))
      expect(planMaxPhotos(planId)).toBe(shown('photos', planId))
      expect(planMaxMenus(planId)).toBe(shown('menus', planId))
      expect(planMaxActiveMaps(planId)).toBe(shown('active_maps', planId) || 0)
      expect(planMaxVideos(planId) > 0).toBe(shown('videos', planId))
      expect(planAllowsMenuGrid(planId)).toBe(shown('menu_photos', planId))
      expect(planAllowsMenuPdf(planId)).toBe(shown('menu_pdf', planId))
      expect(planAllowsDeposits(planId)).toBe(shown('deposits', planId))
      expect(planMaxPromosOfType(planId, 'time_limited')).toBe(shown('promos_limited', planId) || 0)
      expect(planMaxPromosOfType(planId, 'attendance')).toBe(shown('promos_attendance', planId) || 0)
      expect(planMaxPromosOfType(planId, 'standard')).toBe(shown('promos_standard', planId) || 0)
      expect(planMaxPromosOfType(planId, 'reservation_ladder')).toBe(shown('promos_offer', planId) || 0)
    }
  })
})
