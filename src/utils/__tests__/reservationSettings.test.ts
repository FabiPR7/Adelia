import { describe, expect, it } from 'vitest'
import type { CompanySchedule } from '../../types'
import { validateCompanyReservationSettings } from '../companyValidation'
import { generateSlotTimes } from '../reservationSlots'
import { defaultSchedule } from '../helpers'
import { countOutsideSchedule } from '../../../server/company/reservationsOutsideSchedule'

function scheduleWith(open: string, close: string): CompanySchedule {
  const base = defaultSchedule()
  for (const key of Object.keys(base) as Array<keyof CompanySchedule>) {
    base[key] = { active: true, open, close, periods: [{ open, close }] }
  }
  return base
}

const base = {
  reservationMode: 'optional' as const,
  timeSlotMinutes: 90,
  depositEnabled: false,
  depositMinPax: null,
  depositPerGuestCents: null,
  depositCancellationHours: null,
}

describe('Reservas y horario', () => {
  it('se puede cerrar a medianoche con 00:00 y salen horas hasta el final', () => {
    const schedule = scheduleWith('20:00', '00:00')
    expect(validateCompanyReservationSettings({ ...base, schedule })).toBeNull()
    const slots = generateSlotTimes(new Date(2026, 10, 27), schedule, 30, 90)
    expect(slots[0]).toBe('20:00')
    expect(slots.at(-1)).toBe('22:30')
  })

  it('de madrugada («20:00–03:00») vale y se puede reservar hasta medianoche', () => {
    const schedule = scheduleWith('20:00', '03:00')
    schedule.monday = { active: false, open: '', close: '', periods: [] }
    schedule.tuesday = { active: false, open: '', close: '', periods: [] }
    expect(validateCompanyReservationSettings({ ...base, schedule })).toBeNull()
    const slots = generateSlotTimes(new Date(2026, 10, 27), schedule, 30, 90)
    expect(slots.at(-1)).toBe('22:30')
  })

  it('de madrugada como mucho hasta las 08:00, y sin pisar el día siguiente', () => {
    expect(validateCompanyReservationSettings({ ...base, schedule: scheduleWith('20:00', '19:00') })).toMatch(/demasiado tarde/)
    expect(validateCompanyReservationSettings({ ...base, schedule: scheduleWith('01:00', '20:00') })).toBeNull()
    const clash = scheduleWith('20:00', '03:00')
    expect(validateCompanyReservationSettings({ ...base, schedule: { ...clash, tuesday: { active: true, open: '02:00', close: '05:00', periods: [{ open: '02:00', close: '05:00' }] } } })).toMatch(/abres antes/)
  })

  it('abrir y cerrar a la misma hora no vale', () => {
    expect(validateCompanyReservationSettings({ ...base, schedule: scheduleWith('20:00', '20:00') })).toMatch(/distinta/)
  })

  it('la duración fuera de 15-240 minutos no se guarda (ahora también lo mira el servidor)', () => {
    expect(validateCompanyReservationSettings({ ...base, timeSlotMinutes: 5, schedule: scheduleWith('13:00', '16:00') })).toMatch(/duración/)
  })

  it('fianza activada sin «a partir de cuántas personas» no se guarda (salía «Activa» sin cobrarse)', () => {
    expect(validateCompanyReservationSettings({ ...base, depositEnabled: true, schedule: scheduleWith('13:00', '16:00') })).toMatch(/cuántas personas/)
  })

  it('avisa de las reservas ya hechas que el horario nuevo deja fuera', () => {
    const schedule = scheduleWith('13:00', '16:00')
    const rows = [
      { startTime: new Date('2026-12-04T13:00:00Z'), status: 'confirmed' }, // 14:00 en España: dentro
      { startTime: new Date('2026-12-04T20:00:00Z'), status: 'confirmed' }, // 21:00: fuera
      { startTime: new Date('2026-12-04T20:30:00Z'), status: 'cancelled' }, // cancelada: no cuenta
    ]
    expect(countOutsideSchedule(rows, schedule as unknown as Record<string, { active?: boolean }>)).toBe(1)
  })

  it('una reserva a la 01:00 cabe en el tramo de madrugada de la víspera', () => {
    const schedule = scheduleWith('20:00', '03:00')
    const rows = [{ startTime: new Date('2026-12-05T00:00:00Z'), status: 'confirmed' }] // sábado 01:00 en España
    expect(countOutsideSchedule(rows, schedule as unknown as Record<string, { active?: boolean }>)).toBe(0)
  })
})
