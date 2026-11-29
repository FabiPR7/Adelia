import { describe, expect, it, vi } from 'vitest'
import { parseFloorPlan, syncFloorPlanWithTables } from '../../../src/types/company.ts'

vi.mock('../../firebase-admin.ts', () => ({ adminDb: {} }))
vi.mock('../../auth/verifyRequest.ts', () => ({ ensureCompanyOwner: vi.fn() }))

const { duplicatedName } = await import('../companySettings.ts')

describe('Mesas', () => {
  it('dos mesas con el mismo nombre (sin mirar mayúsculas) no se guardan', () => {
    expect(duplicatedName([{ name: 'Mesa 1' }, { name: 'terraza' }, { name: 'MESA 1 ' }])).toBe('MESA 1')
    expect(duplicatedName([{ name: 'Mesa 1' }, { name: 'Mesa 2' }])).toBeNull()
  })

  it('una mesa nueva con id fijo conserva su sitio en el mapa al guardar', () => {
    const plan = parseFloorPlan({
      id: 'p1',
      tablePositions: [{ tableKey: 'NuevaMesaId', x: 40, y: 60, width: 12, height: 12 }],
    })
    const synced = syncFloorPlanWithTables(plan, [{ id: 'NuevaMesaId', name: 'Mesa 9', capacity: 4, floorPlanId: 'p1' }])
    expect(synced.tablePositions[0]).toMatchObject({ tableKey: 'NuevaMesaId', x: 40, y: 60 })
  })

  it('el fondo del mapa solo acepta imágenes de nuestro almacén', () => {
    expect(parseFloorPlan({ backgroundImageUrl: 'https://evil.example/pixel.png' }).backgroundImageUrl).toBe('')
    expect(parseFloorPlan({ backgroundImageUrl: 'https://res.cloudinary.com/x/image/upload/a.png' }).backgroundImageUrl)
      .toBe('https://res.cloudinary.com/x/image/upload/a.png')
  })
})
