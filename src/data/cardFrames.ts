/**
 * Marcos de la tarjeta del restaurante: premios de Compite que ven los clientes
 * en Explorar, en el mapa y en la ficha. Se ganan con el nivel de la Liga y el
 * de Campeón, siendo 1.º de tu ciudad en un mes.
 */

export type CardFrameId = 'none' | 'bronze' | 'silver' | 'gold' | 'diamond' | 'champion'

export interface CardFrameDef {
  id: Exclude<CardFrameId, 'none'>
  name: string
  /** Cómo se consigue, en una línea. */
  unlock: string
  /** Nivel mínimo (los de nivel); el de campeón no depende del nivel. */
  minLevel: number | null
}

export const CARD_FRAMES: CardFrameDef[] = [
  { id: 'bronze', name: 'Bronce', unlock: 'Desde el nivel 2', minLevel: 2 },
  { id: 'silver', name: 'Plata', unlock: 'Desde el nivel 4: con brillo', minLevel: 4 },
  { id: 'gold', name: 'Oro', unlock: 'Desde el nivel 7: dorado con destellos', minLevel: 7 },
  { id: 'diamond', name: 'Diamante', unlock: 'Niveles 9 y 10: tornasolado', minLevel: 9 },
  { id: 'champion', name: 'Campeón', unlock: '1.º de tu ciudad en una liga: borde de fuego todo el mes siguiente', minLevel: null },
]

export function cardFrameFor(input: { prestigeLevel?: number | null; leagueChampion?: boolean | null }): CardFrameId {
  if (input.leagueChampion) return 'champion'
  const level = input.prestigeLevel ?? 0
  if (level >= 9) return 'diamond'
  if (level >= 7) return 'gold'
  if (level >= 4) return 'silver'
  if (level >= 2) return 'bronze'
  return 'none'
}

export function cardFrameName(id: CardFrameId): string {
  return CARD_FRAMES.find((frame) => frame.id === id)?.name ?? ''
}
