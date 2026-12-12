import { describe, expect, it, vi } from 'vitest'

vi.mock('../../firebase-admin.ts', () => ({ adminDb: {} }))

const { withCurrentPrices } = await import('../publicMenu.ts')

const finde = { id: 'finde', label: 'Fin de semana', days: [6, 7], dates: [], allDay: true, start: '00:00', end: '00:00' }
const board = (id: string, priceRules: unknown[]) => ({
  id, companyId: 'c', name: id, active: true, sortOrder: 0, template: {}, pdfUrl: '', pdfFileName: '', pdfPages: 0, priceRules,
})
const dish = (id: string, boardId: string, altPrices: Record<string, number>) => ({
  id, companyId: 'c', boardId, nodeType: 'product' as const, parentId: null, sortOrder: 0, name: id, description: '',
  allergens: [], priceCents: 1000, altPrices, priceCurrency: 'EUR', photoUrl: '', active: true, availability: null,
})

describe('withCurrentPrices', () => {
  const menu = {
    boards: [board('carta', [finde]), board('vinos', [])],
    nodes: [dish('chuleta', 'carta', { finde: 1300 }), dish('ensalada', 'carta', {}), dish('rioja', 'vinos', { finde: 2000 })],
  } as unknown as Parameters<typeof withCurrentPrices>[0]

  it('en fin de semana cobra la tarifa solo en la carta que la tiene', () => {
    const saturday = withCurrentPrices(menu, new Date('2026-12-12T12:00:00Z'))
    expect(saturday.boards.map((b) => b.activePriceRule?.label ?? null)).toEqual(['Fin de semana', null])
    expect(saturday.nodes.map((n) => n.priceCents)).toEqual([1300, 1000, 1000])
  })

  it('entre semana deja el precio normal', () => {
    const monday = withCurrentPrices(menu, new Date('2026-12-14T12:00:00Z'))
    expect(monday.boards.every((b) => !b.activePriceRule)).toBe(true)
    expect(monday.nodes.map((n) => n.priceCents)).toEqual([1000, 1000, 1000])
  })
})
