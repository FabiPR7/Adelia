import { describe, expect, it } from 'vitest'
import {
  activePriceRule,
  applyBulkEdit,
  applyPriceChange,
  describePriceRule,
  isPriceRuleActive,
  normalizeBulkEdit,
  normalizeMenuPriceRules,
} from '../menuBulkEdit'

const dish = { priceCents: 1200, altPrices: {}, allergens: ['Gluten'], active: true }

describe('menuBulkEdit', () => {
  it('sube, baja y pone precios', () => {
    expect(applyPriceChange(1200, 'add', 1)).toBe(1300)
    expect(applyPriceChange(1200, 'subtract', 20)).toBe(0)
    expect(applyPriceChange(1250, 'percentUp', 10)).toBe(1375)
    expect(applyPriceChange(1000, 'percentDown', 15)).toBe(850)
    expect(applyPriceChange(null, 'add', 1)).toBeNull()
    expect(applyPriceChange(null, 'set', 9.5)).toBe(950)
  })

  it('el precio de una tarifa parte del normal si no tenía', () => {
    expect(applyBulkEdit(dish, { price: { mode: 'add', value: 1, target: 'finde' } })).toEqual({ altPrices: { finde: 1300 } })
    expect(applyBulkEdit({ ...dish, altPrices: { finde: 1500, noche: 1400 } }, { price: { mode: 'add', value: 1, target: 'finde' } }))
      .toEqual({ altPrices: { finde: 1600, noche: 1400 } })
    expect(applyBulkEdit({ ...dish, altPrices: { finde: 1500 } }, { clearRuleId: 'finde' })).toEqual({ altPrices: {} })
  })

  it('añade y quita alérgenos sin duplicar, y no cambia lo que ya está igual', () => {
    expect(applyBulkEdit(dish, { allergensAdd: ['Gluten', 'Huevo'] })).toEqual({ allergens: ['Gluten', 'Huevo'] })
    expect(applyBulkEdit(dish, { allergensRemove: ['Gluten'] })).toEqual({ allergens: [] })
    expect(applyBulkEdit(dish, { allergensAdd: ['Gluten'], active: true })).toEqual({})
  })

  it('limpia lo que llega de fuera', () => {
    expect(normalizeBulkEdit({ price: { mode: 'add', value: -5 }, allergensAdd: ['Veneno', 'Soja'], active: 'yes' }))
      .toEqual({ allergensAdd: ['Soja'] })
    expect(normalizeBulkEdit({ price: { mode: 'percentUp', value: 500 } })).toEqual({})
    expect(normalizeBulkEdit({ price: { mode: 'set', value: 3.5, target: '../x' } })).toEqual({})
    expect(normalizeBulkEdit({ price: { mode: 'set', value: 3.5, target: 'finde' } })).toEqual({ price: { mode: 'set', value: 3.5, target: 'finde' } })
  })
})

describe('tarifas por día, hora y fecha (hora de España)', () => {
  // Diciembre 2026: España en UTC+1. El 11 es viernes, el 12 sábado, el 14 lunes.
  const [finde, noche, festivo] = normalizeMenuPriceRules([
    { id: 'finde', label: 'Fin de semana', days: [6, 7], allDay: true },
    { id: 'noche', label: 'Noche viernes', days: [5], allDay: false, start: '20:00', end: '02:00' },
    { id: 'festivo', label: 'Festivos', days: [], dates: ['2026-12-08', 'mal'], allDay: true },
  ])

  it('fin de semana todo el día', () => {
    expect(isPriceRuleActive(finde, new Date('2026-12-12T10:00:00Z'))).toBe(true)
    expect(isPriceRuleActive(finde, new Date('2026-12-14T10:00:00Z'))).toBe(false)
  })

  it('una noche que pasa de medianoche cuenta para el día en que empieza', () => {
    expect(isPriceRuleActive(noche, new Date('2026-12-11T20:30:00Z'))).toBe(true) // vie 21:30
    expect(isPriceRuleActive(noche, new Date('2026-12-12T00:30:00Z'))).toBe(true) // sáb 01:30
    expect(isPriceRuleActive(noche, new Date('2026-12-12T20:30:00Z'))).toBe(false) // sáb 21:30
    expect(isPriceRuleActive(noche, new Date('2026-12-11T12:00:00Z'))).toBe(false) // vie 13:00
  })

  it('festivos por fecha, y si coinciden dos manda la primera', () => {
    expect(festivo.dates).toEqual(['2026-12-08'])
    expect(isPriceRuleActive(festivo, new Date('2026-12-08T09:00:00Z'))).toBe(true)
    expect(activePriceRule([finde, noche], new Date('2026-12-12T00:30:00Z'))?.id).toBe('finde')
    expect(activePriceRule([noche, finde], new Date('2026-12-12T00:30:00Z'))?.id).toBe('noche')
    expect(activePriceRule([finde, noche, festivo], new Date('2026-12-14T10:00:00Z'))).toBeNull()
  })

  it('resumen legible', () => {
    expect(describePriceRule(finde)).toBe('S D · todo el día')
    expect(describePriceRule(noche)).toBe('V · 20:00–02:00')
  })
})
