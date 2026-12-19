import { describe, expect, it } from 'vitest'
import { isMenuCategoryAvailable, normalizeMenuCategoryAvailability } from '../menuCategoryAvailability'
import { ownMediaUrl, serializeMenuBoard, serializeMenuNode } from '../menuSerialize'
import { buildMenuImportNodes, MAX_MENU_EXCEL_BYTES, readMenuExcelFile, type MenuExcelRow } from '../menuExcelImport'
import { buildMenuTree } from '../menuTree'
import type { MenuNode } from '../../types/company'

function node(changes: Partial<MenuNode>): MenuNode {
  return { id: 'n1', companyId: 'c1', boardId: 'b1', nodeType: 'product', parentId: null, sortOrder: 0, name: 'Croquetas', description: '', allergens: [], priceCents: 800, priceCurrency: 'EUR', photoUrl: 'https://res.cloudinary.com/x/a.png', active: false, availability: { enabled: false, start: '', end: '' }, createdAt: new Date(), updatedAt: new Date(), ...changes } as MenuNode
}

function row(changes: Partial<MenuExcelRow>): MenuExcelRow {
  return { rowNumber: 2, family: 'Entrantes', name: 'Croquetas', description: 'Caseras', priceInput: '9,50', priceCents: 950, allergens: [], warnings: [], ...changes }
}

describe('Carta', () => {
  it('fotos, fondo y PDF: solo archivos subidos a Lunelia', () => {
    expect(ownMediaUrl('https://evil.example/pixel.png')).toBe('')
    expect(ownMediaUrl('http://res.cloudinary.com/x/a.png')).toBe('')
    expect(ownMediaUrl('https://res.cloudinary.com/x/image/upload/a.png')).toBe('https://res.cloudinary.com/x/image/upload/a.png')
    const node = serializeMenuNode('c1', { boardId: 'b1', nodeType: 'product', parentId: null, sortOrder: 0, name: 'Croquetas', description: '', allergens: [], priceCents: 950, priceCurrency: 'EUR', photoUrl: 'https://otra.web/foto.jpg', active: true, availability: { enabled: false, start: '', end: '' } })
    expect(node.photoUrl).toBe('')
    const board = serializeMenuBoard('c1', { name: 'Cena', active: true, sortOrder: 0, template: { backgroundImageUrl: 'https://otra.web/fondo.jpg' } as never, pdfUrl: 'https://otra.web/carta.pdf' })
    expect(board.template.backgroundImageUrl).toBe('')
    expect(board.pdfUrl).toBe('')
  })

  it('el horario de una familia va con la hora de España, no la del móvil', () => {
    const breakfast = { enabled: true, start: '08:00', end: '12:00' }
    // 10:30 en España (09:30 UTC en invierno).
    expect(isMenuCategoryAvailable(breakfast, new Date('2026-11-28T09:30:00Z'))).toBe(true)
    // 12:30 en España.
    expect(isMenuCategoryAvailable(breakfast, new Date('2026-11-28T11:30:00Z'))).toBe(false)
  })

  it('un horario que no es «HH:MM» no se guarda tal cual', () => {
    expect(normalizeMenuCategoryAvailability({ enabled: true, start: 'mañana', end: '25:00' })).toMatchObject({ start: '13:00', end: '16:00' })
  })

  it('volver a importar el Excel actualiza el producto (antes lo duplicaba) y conserva foto y si estaba oculto', () => {
    const existing = [node({ id: 'fam', nodeType: 'family', name: 'Entrantes', priceCents: null, photoUrl: '' }), node({ id: 'cro', parentId: 'fam' })]
    const result = buildMenuImportNodes([row({}), row({ name: 'Bravas', priceCents: 600 })], 'b1', existing)
    const updated = result.find((item) => item.id === 'cro')
    expect(updated).toMatchObject({ priceCents: 950, description: 'Caseras', active: false, photoUrl: 'https://res.cloudinary.com/x/a.png' })
    expect(result.filter((item) => item.nodeType === 'family')).toHaveLength(0)
    expect(result.filter((item) => item.nodeType === 'product')).toHaveLength(2)
  })

  it('un producto cuya familia ya no está sale suelto en vez de desaparecer', () => {
    const tree = buildMenuTree([node({ id: 'huerfano', parentId: 'familia-borrada' })])
    expect(tree.map((item) => item.id)).toEqual(['huerfano'])
  })

  it('un Excel demasiado grande no se intenta leer', async () => {
    const big = { size: MAX_MENU_EXCEL_BYTES + 1, arrayBuffer: () => Promise.reject(new Error('no debería leerse')) } as unknown as File
    const result = await readMenuExcelFile(big)
    expect(result.errors[0]).toMatch(/5 MB/)
  })
})
