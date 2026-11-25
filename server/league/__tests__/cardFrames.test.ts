import { describe, expect, it } from 'vitest'
import { publicCardFrame, seasonFrameActive, unlockedCardFrames } from '../cardFrames.ts'

const NOVEMBER = new Date('2026-11-25T12:00:00Z')
const CHRISTMAS = new Date('2026-12-28T12:00:00Z')

describe('marcos de colección', () => {
  it('se desbloquean con nivel, insignias, podio y campeón', () => {
    expect(unlockedCardFrames({ level: 1, badgeIds: [], podium: false, champion: false, now: NOVEMBER })).toEqual([])
    const frames = unlockedCardFrames({
      level: 5,
      badgeIds: ['impecable', 'leyenda'],
      podium: true,
      podiumRanks: [2],
      champion: true,
      now: NOVEMBER,
    })
    expect(frames).toEqual(expect.arrayContaining(['bronze', 'silver', 'wood', 'crown', 'chef', 'wreath', 'laurel_trophy', 'champion', 'place_2', 'sushi', 'tacos']))
    expect(frames).not.toContain('gold')
    expect(frames).not.toContain('vineyard')
    expect(frames).not.toContain('place_1')
    expect(frames).not.toContain('christmas')
  })

  it('los de temporada solo en sus fechas y para todos', () => {
    expect(seasonFrameActive('christmas', CHRISTMAS)).toBe(true)
    expect(seasonFrameActive('christmas', NOVEMBER)).toBe(false)
    expect(seasonFrameActive('new_year', new Date('2027-01-05T12:00:00Z'))).toBe(true)
    expect(unlockedCardFrames({ level: 1, badgeIds: [], podium: false, champion: false, now: CHRISTMAS })).toEqual(
      expect.arrayContaining(['christmas', 'new_year']),
    )
  })

  it('el de campeón y los de temporada solo se ven mientras valen', () => {
    expect(publicCardFrame('champion', true)).toBe('champion')
    expect(publicCardFrame('champion', false)).toBeNull()
    expect(publicCardFrame('vineyard', false)).toBe('vineyard')
    expect(publicCardFrame('christmas', false, NOVEMBER)).toBeNull()
    expect(publicCardFrame('christmas', false, CHRISTMAS)).toBe('christmas')
    expect(publicCardFrame('inventado', true)).toBeNull()
  })
})
