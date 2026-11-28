import { describe, expect, it, vi } from 'vitest'
import { forgetPanelCache, panelCached } from '../panelCache'

describe('caché del panel', () => {
  it('«Actualizar» lee de verdad: olvidar la entrada obliga a volver a cargar', async () => {
    const loader = vi.fn(async () => Math.random())
    const first = await panelCached('prueba:a', loader)
    expect(await panelCached('prueba:a', loader)).toBe(first)
    expect(loader).toHaveBeenCalledTimes(1)
    forgetPanelCache('prueba:a')
    await panelCached('prueba:a', loader)
    expect(loader).toHaveBeenCalledTimes(2)
  })
})
