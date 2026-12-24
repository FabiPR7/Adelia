import { describe, expect, it } from 'vitest'
import { GAMIFICATION_LEVELS } from '../../data/gamificationLevels'
import { readableHeroColor } from '../levelHeroGradient'

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

describe('readableHeroColor', () => {
  it('el texto blanco se lee en la cabecera de todos los niveles (el 1 es blanco)', () => {
    for (const level of GAMIFICATION_LEVELS) {
      const contrast = 1.05 / (luminance(readableHeroColor(level.colors[0])) + 0.05)
      expect(contrast, `nivel ${level.level}`).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('no toca los colores ya oscuros y aguanta valores raros', () => {
    expect(readableHeroColor('#2a1238')).toBe('#2a1238')
    expect(readableHeroColor('white')).toMatch(/^#[0-9a-f]{6}$/)
  })
})
