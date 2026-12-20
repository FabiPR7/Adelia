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
