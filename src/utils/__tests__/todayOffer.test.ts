import { describe, expect, it } from 'vitest'
import { activeTodayOffer, cleanTodayOfferText, madridToday } from '../todayOffer'

describe('mesas libres hoy', () => {
  const now = new Date('2026-12-22T18:30:00Z') // 19:30 en España

  it('vale solo hoy y hasta la hora indicada', () => {
    expect(madridToday(now)).toEqual({ day: '2026-12-22', time: '19:30' })
    expect(activeTodayOffer({ text: '20 % hoy', day: '2026-12-22', until: '22:00' }, now)?.text).toBe('20 % hoy')
    expect(activeTodayOffer({ text: '20 % hoy', day: '2026-12-22', until: '19:00' }, now)).toBeNull()
    expect(activeTodayOffer({ text: '20 % hoy', day: '2026-12-21', until: '23:00' }, now)).toBeNull()
  })

  it('limpia el texto', () => {
    expect(cleanTodayOfferText('  <b>2x1</b>   en  cañas ')).toBe('2x1 en cañas')
  })
})
