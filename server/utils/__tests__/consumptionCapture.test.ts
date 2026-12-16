import { describe, expect, it } from 'vitest'
import { CONSUMPTION_TOO_HIGH_MESSAGE, MAX_CONSUMPTION_TOTAL_CENTS, resolveConsumptionCapture } from '../consumptionCapture.ts'

// Lo que el cliente dice que consumió (con el PIN del local): total a mano o platos de la carta.

const menu = [
  { id: 'vino', nodeType: 'product', name: 'Vino', priceCents: 350 },
  { id: 'tosta', nodeType: 'product', name: 'Tosta', priceCents: 500 },
  { id: 'sinprecio', nodeType: 'product', name: 'Sin precio' },
  { id: 'seccion', nodeType: 'section', name: 'Bebidas' },
]
const companyRef = {
  collection: () => ({
    where: () => ({ limit: () => ({ get: async () => ({ docs: menu.map((item) => ({ id: item.id, data: () => item })) }) }) }),
  }),
} as unknown as FirebaseFirestore.DocumentReference

const run = (fields: { mode?: unknown; declaredTotalCents?: unknown; productSelections?: unknown; requireDetails?: boolean }) =>
  resolveConsumptionCapture({ companyRef, mode: fields.mode, declaredTotalCents: fields.declaredTotalCents, productSelections: fields.productSelections, requireDetails: fields.requireDetails ?? false })

describe('consumo declarado', () => {
  it('total a mano: se redondea a céntimos', async () => {
    expect(await run({ mode: 'total', declaredTotalCents: 2599.6 })).toEqual({ mode: 'total', totalCents: 2600, lineItems: [] })
  })

  it('total disparatado: se rechaza', async () => {
    expect(await run({ mode: 'total', declaredTotalCents: MAX_CONSUMPTION_TOTAL_CENTS + 1 })).toEqual({ error: CONSUMPTION_TOO_HIGH_MESSAGE })
  })

  it('total negativo o raro: si la oferta pide gasto mínimo, da error; si no, se salta', async () => {
    expect(await run({ mode: 'total', declaredTotalCents: -5, requireDetails: true })).toHaveProperty('error')
    expect(await run({ mode: 'total', declaredTotalCents: 'mucho' })).toMatchObject({ mode: 'skip', totalCents: 0 })
  })

  it('platos: suma con los precios de la carta, no con los que mande el móvil', async () => {
    const result = await run({ mode: 'products', productSelections: [{ nodeId: 'vino', quantity: 2, unitPriceCents: 1 }, { nodeId: 'tosta', quantity: 1 }] })
    expect(result).toMatchObject({ mode: 'products', totalCents: 1200 })
  })

  it('platos: cantidad disparatada se rechaza', async () => {
    expect(await run({ mode: 'products', productSelections: [{ nodeId: 'vino', quantity: 1_000_000 }] })).toEqual({ error: CONSUMPTION_TOO_HIGH_MESSAGE })
  })

  it('platos: cantidades a cero o negativas se ignoran', async () => {
    expect(await run({ mode: 'products', productSelections: [{ nodeId: 'vino', quantity: -3 }], requireDetails: true })).toHaveProperty('error')
  })

  it('platos que no están en la carta, sin precio o que son secciones: error', async () => {
    expect(await run({ mode: 'products', productSelections: [{ nodeId: 'inventado', quantity: 1 }] })).toHaveProperty('error')
    expect(await run({ mode: 'products', productSelections: [{ nodeId: 'sinprecio', quantity: 1 }] })).toHaveProperty('error')
    expect(await run({ mode: 'products', productSelections: [{ nodeId: 'seccion', quantity: 1 }] })).toHaveProperty('error')
  })

  it('sin indicar nada: vale solo si la oferta no pide gasto mínimo', async () => {
    expect(await run({ mode: 'skip' })).toMatchObject({ mode: 'skip' })
    expect(await run({ mode: 'skip', requireDetails: true })).toHaveProperty('error')
    expect(await run({ mode: 'raro', requireDetails: true })).toHaveProperty('error')
  })
})
