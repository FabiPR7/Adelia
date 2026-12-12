import { describe, expect, it, vi } from 'vitest'

vi.mock('../../firebase-admin.ts', () => ({ adminDb: {} }))

const { withCurrentPrices } = await import('../publicMenu.ts')

const board = (id: string, enabled: boolean) => ({
  id, companyId: 'c', name: id, active: true, sortOrder: 0, template: {}, pdfUrl: '', pdfFileName: '', pdfPages: 0,
  priceSchedule: { enabled, label: 'Noche', start: '20:00', end: '02:00' },
})
const dish = (id: string, boardId: string, altPriceCents: number | null) => ({
  id, companyId: 'c', boardId, nodeType: 'product' as const, parentId: null, sortOrder: 0, name: id, description: '',
  allergens: [], priceCents: 1000, altPriceCents, priceCurrency: 'EUR', photoUrl: '', active: true, availability: null,
})

describe('withCurrentPrices', () => {
  const menu = {
    boards: [board('carta', true), board('vinos', false)],
    nodes: [dish('chuleta', 'carta', 1300), dish('ensalada', 'carta', null), dish('rioja', 'vinos', 2000)],
  } as unknown as Parameters<typeof withCurrentPrices>[0]

  it('de noche cobra el precio de noche solo en la carta con horario', () => {
    const night = withCurrentPrices(menu, new Date('2026-12-12T21:00:00Z')) // 22:00 en España
    expect(night.boards.map((b) => b.priceScheduleActive)).toEqual([true, false])
    expect(night.nodes.map((n) => n.priceCents)).toEqual([1300, 1000, 1000])
  })

  it('de día deja el precio normal', () => {
    const day = withCurrentPrices(menu, new Date('2026-12-12T12:00:00Z'))
    expect(day.boards.every((b) => !b.priceScheduleActive)).toBe(true)
    expect(day.nodes.map((n) => n.priceCents)).toEqual([1000, 1000, 1000])
  })
})
