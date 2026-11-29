import { describe, expect, it } from 'vitest'
import { resolveArenaTab } from '../arenaLinks'

describe('a dónde lleva cada aviso', () => {
  it('las secciones que existen se abren tal cual', () => {
    expect(resolveArenaTab('clients-reviews')).toBe('clients-reviews')
    expect(resolveArenaTab('compite-missions')).toBe('compite-missions')
    expect(resolveArenaTab('tables')).toBe('tables')
  })
  it('«Premios» ahora es Perfil competidor y lo desconocido va a Arena', () => {
    expect(resolveArenaTab('compite-rewards')).toBe('compite-profile')
    expect(resolveArenaTab('seccion-vieja')).toBe('compite-ranking')
  })
})
