import { describe, expect, it } from 'vitest'
import { planMaxPhotos, planMaxVideos, planRequiredForPhotos } from '../companyPlanLimits'
import { applyPlanCatalog, COMPANY_PLAN_CAPABILITIES } from '../companyPlans'

describe('fotos y vídeos por plan', () => {
  it('Mesa 3 fotos, Sala 5, Local 10; vídeos solo en Local', () => {
    expect(planMaxPhotos('free')).toBe(3)
    expect(planMaxPhotos('basic')).toBe(5)
    expect(planMaxPhotos('premium')).toBe(10)
    expect(planMaxVideos('free')).toBe(0)
    expect(planMaxVideos('basic')).toBe(0)
    expect(planMaxVideos('premium')).toBe(2)
  })

  it('dice qué plan hace falta para más fotos', () => {
    expect(planRequiredForPhotos(4)).toBe('basic')
    expect(planRequiredForPhotos(6)).toBe('premium')
  })

  it('no pierde la capacidad de fotos si la base de datos aún no la tiene', () => {
    const labels = COMPANY_PLAN_CAPABILITIES.filter((entry) => entry.id !== 'photos')
      .map(({ id, label }) => ({ id, label }))
    applyPlanCatalog([], labels)
    expect(COMPANY_PLAN_CAPABILITIES.some((entry) => entry.id === 'photos')).toBe(true)
    expect(planMaxPhotos('basic')).toBe(5)
  })
})
