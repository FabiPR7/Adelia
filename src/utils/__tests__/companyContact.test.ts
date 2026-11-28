import { describe, expect, it } from 'vitest'
import type { CompanySettingsPayload } from '../../types'
import {
  normalizeWebsite,
  validateCompanyContact,
  validateCompanyProfile,
} from '../companyValidation'
import { applySectionSnapshot, createSectionSnapshot, isSectionDirty } from '../settingsSnapshots'

const contact = {
  name: 'Carolina',
  contactEmail: 'hola@carolina.es',
  phone: '612 345 678',
  website: '',
  logoUrl: '',
}

describe('Mi restaurante → Contacto', () => {
  it('guardar el contacto ya no depende de la dirección (va en Perfil → Ubicación)', () => {
    expect(validateCompanyContact(contact)).toBeNull()
  })

  it('la dirección se comprueba en el perfil', () => {
    const profile = { location: 'abc', municipality: 'Logroño', country: 'España', postalCode: '26004' } as CompanySettingsPayload
    expect(validateCompanyProfile(profile)).toMatch(/dirección/)
  })

  it('una web sin https se guarda con https para que el enlace funcione', () => {
    expect(normalizeWebsite(' turestaurante.com ')).toBe('https://turestaurante.com')
    expect(normalizeWebsite('http://viejo.es')).toBe('http://viejo.es')
    expect(normalizeWebsite('')).toBe('')
  })

  it('cambiar la dirección marca «Perfil» como pendiente, no «Contacto»', () => {
    const form = { ...contact, location: 'Calle Mayor 1', municipality: 'Logroño' } as CompanySettingsPayload
    const state = { form, tables: [], timeSlotMinutesInput: '' }
    const saved = { contact: createSectionSnapshot('contact', state), profile: createSectionSnapshot('profile', state) }
    const edited = { ...state, form: { ...form, location: 'Calle Nueva 2' } }
    expect(isSectionDirty('contact', edited, saved.contact)).toBe(false)
    expect(isSectionDirty('profile', edited, saved.profile)).toBe(true)
    expect(applySectionSnapshot('profile', saved.profile, edited).form.location).toBe('Calle Mayor 1')
  })
})
