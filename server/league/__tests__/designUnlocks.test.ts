import { describe, expect, it, vi } from 'vitest'

vi.mock('../../notifications/companyNotifications.ts', () => ({
  companyGamificationRef: vi.fn(),
  createCompanyNotification: vi.fn(),
}))

import { designProgress, nextPanelVisits, readDesignCollection, type DesignInputs } from '../designUnlocks.ts'
import { DESIGN_UNLOCKS, designNeedsUnlock } from '../../../src/data/designUnlocks.ts'

const base: DesignInputs = {
  now: new Date('2026-12-12T12:00:00Z'),
  createdAtMs: null,
  level: 1,
  panel: null,
  counts: {},
}

describe('días seguidos en el panel', () => {
  it('suma un día si entra al día siguiente y empieza de nuevo si se salta uno', () => {
    let visits = nextPanelVisits(null, '2026-12-01')!
    visits = nextPanelVisits(visits, '2026-12-02')!
    visits = nextPanelVisits(visits, '2026-12-03')!
    expect(visits).toMatchObject({ streak: 3, best: 3, days: 3 })
    expect(nextPanelVisits(visits, '2026-12-03')).toBeNull()
    visits = nextPanelVisits(visits, '2026-12-05')!
    expect(visits).toMatchObject({ streak: 1, best: 3, days: 4 })
  })

  it('cruza el fin de mes', () => {
    const visits = nextPanelVisits({ last: '2026-11-30', streak: 6, best: 6, days: 6, first: '2026-11-25' }, '2026-12-01')!
    expect(visits.streak).toBe(7)
  })
})

describe('progreso de los diseños', () => {
  it('cuenta los días en Lunelia, la mejor racha y los escaneos de la carta', () => {
    const progress = designProgress({
      ...base,
      createdAtMs: Date.parse('2026-11-01T10:00:00Z'),
      panel: { last: '2026-12-12', streak: 2, best: 7, days: 20, first: '2026-11-01' },
      counts: { menuScans: 60 },
    }, {})
    const byId = new Map(progress.map((item) => [item.id, item]))
    expect(byId.get('menuTemplate:lavender-dream')).toMatchObject({ value: 30, owned: true })
    expect(byId.get('menuTemplate:night-luxe')).toMatchObject({ value: 7, owned: true })
    expect(byId.get('menuTemplate:mediterranean-blue')).toMatchObject({ value: 50, owned: true })
    expect(byId.get('menuTemplate:charcoal-copper')).toMatchObject({ value: 60, owned: false })
    expect(byId.get('cardColors:vino')?.owned).toBe(false)
  })

  it('lo ya ganado se queda aunque baje el recuento', () => {
    const collection = readDesignCollection({ 'menuFont:bebas': { earnedAt: 1 }, 'otra:cosa': { earnedAt: 1 } })
    expect(Object.keys(collection)).toEqual(['menuFont:bebas'])
    const item = designProgress(base, collection).find((entry) => entry.id === 'menuFont:bebas')
    expect(item?.owned).toBe(true)
  })

  it('las plantillas, letras y colores de entrada son gratis', () => {
    expect(designNeedsUnlock('menuTemplate', 'classic-cream')).toBe(false)
    expect(designNeedsUnlock('menuFont', 'inter')).toBe(false)
    expect(designNeedsUnlock('cardLayout', 'foto')).toBe(false)
    expect(designNeedsUnlock('cardLayout', 'elegante')).toBe(false)
    expect(designNeedsUnlock('cardColors', 'crema')).toBe(false)
    expect(new Set(DESIGN_UNLOCKS.map((unlock) => unlock.id)).size).toBe(DESIGN_UNLOCKS.length)
  })
})
