import { describe, expect, it } from 'vitest'
import { cardFrameFor } from '../cardFrames'

describe('marco de la tarjeta', () => {
  it('sube con el nivel y el de campeón manda sobre todo', () => {
    expect(cardFrameFor({ prestigeLevel: 1 })).toBe('none')
    expect(cardFrameFor({ prestigeLevel: 2 })).toBe('bronze')
    expect(cardFrameFor({ prestigeLevel: 5 })).toBe('silver')
    expect(cardFrameFor({ prestigeLevel: 8 })).toBe('gold')
    expect(cardFrameFor({ prestigeLevel: 10 })).toBe('diamond')
    expect(cardFrameFor({ prestigeLevel: 1, leagueChampion: true })).toBe('champion')
  })

  it('el marco elegido manda; uno desconocido se ignora', () => {
    expect(cardFrameFor({ prestigeLevel: 8, leagueChampion: true, cardFrame: 'vineyard' })).toBe('vineyard')
    expect(cardFrameFor({ prestigeLevel: 8, cardFrame: 'inventado' })).toBe('gold')
  })
})
