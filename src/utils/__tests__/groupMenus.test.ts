import { describe, expect, it } from 'vitest'
import { groupMenuNoteLine, groupMenusForPax, sanitizeGroupMenus } from '../groupMenus'

describe('menús de grupo', () => {
  it('limpia lo que llega y descarta menús incompletos', () => {
    const menus = sanitizeGroupMenus([
      { id: 'despedida', name: ' Menú <b>despedida</b> ', pricePerPersonCents: 3500, minPax: 8, description: 'Entrantes y principal' },
      { name: 'Sin precio', minPax: 6 },
      { name: 'Grupo', pricePerPersonCents: 2500, minPax: 1 },
      { id: 'despedida', name: 'Otro', pricePerPersonCents: 2000.4, minPax: 6 },
    ])
    expect(menus).toHaveLength(2)
    expect(menus[0]).toMatchObject({ id: 'despedida', name: 'Menú despedida', pricePerPersonCents: 3500, minPax: 8 })
    expect(menus[1].id).not.toBe('despedida')
    expect(menus[1].pricePerPersonCents).toBe(2000)
  })

  it('solo se ofrecen si van suficientes personas', () => {
    const menus = sanitizeGroupMenus([{ id: 'a', name: 'A', pricePerPersonCents: 3000, minPax: 8 }])
    expect(groupMenusForPax(menus, 7)).toHaveLength(0)
    expect(groupMenusForPax(menus, 8)).toHaveLength(1)
  })

  it('la nota dice el menú y el total', () => {
    const [menu] = sanitizeGroupMenus([{ id: 'a', name: 'Despedida', pricePerPersonCents: 3550, minPax: 8 }])
    expect(groupMenuNoteLine(menu, 10)).toBe('Menú de grupo: Despedida · 35,50 €/persona (10 personas, 355 €)')
  })
})

describe('menús de grupo: datos raros o con mala intención', () => {
  it('no acepta precios absurdos, negativos ni de texto', () => {
    expect(sanitizeGroupMenus([
      { name: 'Gratis', pricePerPersonCents: 0, minPax: 4 },
      { name: 'Negativo', pricePerPersonCents: -500, minPax: 4 },
      { name: 'Carísimo', pricePerPersonCents: 100_001, minPax: 4 },
      { name: 'Texto', pricePerPersonCents: 'mucho', minPax: 4 },
      { name: 'Infinito', pricePerPersonCents: Infinity, minPax: 4 },
      { name: 'Grupo enorme', pricePerPersonCents: 3000, minPax: 500 },
    ])).toEqual([])
  })

  it('ignora lo que no es una lista o no son menús', () => {
    expect(sanitizeGroupMenus('menú')).toEqual([])
    expect(sanitizeGroupMenus({ 0: { name: 'x' } })).toEqual([])
    expect(sanitizeGroupMenus([null, 3, 'x'])).toEqual([])
  })

  it('un id con caracteres raros se cambia por uno seguro', () => {
    const [menu] = sanitizeGroupMenus([{ id: '../../users', name: 'Cena', pricePerPersonCents: 3000, minPax: 4 }])
    expect(menu.id).toMatch(/^[a-z0-9-]+$/)
    expect(menu.id).not.toContain('/')
  })

  it('como mucho 6 menús', () => {
    const many = Array.from({ length: 10 }, (_, index) => ({ name: `Menú ${index}`, pricePerPersonCents: 3000, minPax: 4 }))
    expect(sanitizeGroupMenus(many).length).toBeLessThanOrEqual(6)
  })
})
