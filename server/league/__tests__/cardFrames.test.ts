import { describe, expect, it } from 'vitest'
import { publicCardFrame, unlockedCardFrames } from '../cardFrames.ts'

describe('marcos de colección', () => {
  it('se desbloquean con nivel, insignias, podio y campeón', () => {
    expect(unlockedCardFrames({ level: 1, badgeIds: [], podium: false, champion: false })).toEqual([])
    const frames = unlockedCardFrames({ level: 5, badgeIds: ['impecable', 'leyenda'], podium: true, champion: true })
    expect(frames).toEqual(expect.arrayContaining(['bronze', 'silver', 'wood', 'crown', 'chef', 'wreath', 'laurel_trophy', 'champion']))
    expect(frames).not.toContain('gold')
    expect(frames).not.toContain('vineyard')
  })

  it('el de campeón solo se ve mientras lo es', () => {
    expect(publicCardFrame('champion', true)).toBe('champion')
    expect(publicCardFrame('champion', false)).toBeNull()
    expect(publicCardFrame('vineyard', false)).toBe('vineyard')
    expect(publicCardFrame('inventado', true)).toBeNull()
  })
})
