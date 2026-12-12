import { describe, expect, it } from 'vitest'
import { applyBulkEdit, applyPriceChange, isPriceScheduleActive, normalizeBulkEdit, normalizeMenuPriceSchedule } from '../menuBulkEdit'

const dish = { priceCents: 1200, altPriceCents: null, allergens: ['Gluten'], active: true }

describe('menuBulkEdit', () => {
  it('sube, baja y pone precios', () => {
    expect(applyPriceChange(1200, 'add', 1)).toBe(1300)
    expect(applyPriceChange(1200, 'subtract', 20)).toBe(0)
    expect(applyPriceChange(1250, 'percentUp', 10)).toBe(1375)
    expect(applyPriceChange(1000, 'percentDown', 15)).toBe(850)
    expect(applyPriceChange(null, 'add', 1)).toBeNull()
    expect(applyPriceChange(null, 'set', 9.5)).toBe(950)
  })

  it('el precio de noche parte del normal si no tenía', () => {
    expect(applyBulkEdit(dish, { price: { mode: 'add', value: 1, target: 'alt' } })).toEqual({ altPriceCents: 1300 })
    expect(applyBulkEdit({ ...dish, altPriceCents: 1500 }, { price: { mode: 'add', value: 1, target: 'alt' } })).toEqual({ altPriceCents: 1600 })
    expect(applyBulkEdit({ ...dish, altPriceCents: 1500 }, { clearAltPrice: true })).toEqual({ altPriceCents: null })
  })

  it('añade y quita alérgenos sin duplicar, y no cambia lo que ya está igual', () => {
    expect(applyBulkEdit(dish, { allergensAdd: ['Gluten', 'Huevo'], allergensRemove: [] })).toEqual({ allergens: ['Gluten', 'Huevo'] })
    expect(applyBulkEdit(dish, { allergensRemove: ['Gluten'] })).toEqual({ allergens: [] })
    expect(applyBulkEdit(dish, { allergensAdd: ['Gluten'], active: true })).toEqual({})
  })

  it('limpia lo que llega de fuera', () => {
    expect(normalizeBulkEdit({ price: { mode: 'add', value: -5 }, allergensAdd: ['Veneno', 'Soja'], active: 'yes' }))
      .toEqual({ allergensAdd: ['Soja'] })
    expect(normalizeBulkEdit({ price: { mode: 'percentUp', value: 500 } })).toEqual({})
    expect(normalizeBulkEdit({ price: { mode: 'set', value: 3.5, target: 'alt' } })).toEqual({ price: { mode: 'set', value: 3.5, target: 'alt' } })
  })

  it('horario de noche que pasa de medianoche (hora de España)', () => {
    const night = normalizeMenuPriceSchedule({ enabled: true, label: 'Noche', start: '20:00', end: '02:00' })
    // 12 dic 2026: España en UTC+1.
    expect(isPriceScheduleActive(night, new Date('2026-12-12T20:30:00Z'))).toBe(true) // 21:30
    expect(isPriceScheduleActive(night, new Date('2026-12-12T00:30:00Z'))).toBe(true) // 01:30
    expect(isPriceScheduleActive(night, new Date('2026-12-12T12:00:00Z'))).toBe(false) // 13:00
    expect(isPriceScheduleActive({ ...night, enabled: false }, new Date('2026-12-12T20:30:00Z'))).toBe(false)
    expect(normalizeMenuPriceSchedule({ enabled: true, start: '10:00', end: '10:00' }).enabled).toBe(false)
  })
})
