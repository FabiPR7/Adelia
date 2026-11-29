import { describe, expect, it } from 'vitest'
import { profileTownName } from '../profileTown'

describe('ciudad del perfil', () => {
  it('usa la ciudad elegida y no la provincia', () => {
    expect(profileTownName({ homeCity: 'Logroño', homeMunicipality: 'La Rioja' })).toBe('Logroño')
    expect(profileTownName({ homeCity: '', homeMunicipality: 'Haro' })).toBe('Haro')
    expect(profileTownName(null)).toBe('')
  })
})
