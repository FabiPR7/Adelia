import type { CardFrameId } from './cardFrames'

/**
 * Temas de la ficha del restaurante: cuando un local lleva puesto un marco con
 * tema, su ficha se viste a juego (colores, bordes de metal, adornos en la foto,
 * separadores y una escena al final). Las piezas son imágenes en /public/themes.
 *
 * Se hacen de uno en uno; los marcos sin tema dejan la ficha normal.
 */
export interface ProfileTheme {
  id: string
  name: string
  /** Marcos que visten la ficha con este tema. */
  frames: CardFrameId[]
  palette: {
    /** Fondo de la página. */
    page: string
    /** Color oscuro del tema (fondo de la foto, bandas). */
    deep: string
    /** Fondo de las tarjetas. */
    surface: string
    ink: string
    muted: string
    accent: string
    accentStrong: string
    /** Metal de los bordes (oro, plata…). */
    metal: string
    metalSoft: string
  }
  art: {
    /** Adorno de esquina (arriba a la izquierda; se refleja para la derecha). */
    corner: string
    /** Pieza protagonista abajo a la derecha de la foto. */
    feature: string
    /** Separador bajo los títulos. */
    divider: string
    /** Escena panorámica del final. */
    scene: string
  }
}

export const PROFILE_THEMES: ProfileTheme[] = [
  {
    id: 'vineyard',
    name: 'Señor de las Viñas',
    frames: ['vineyard'],
    palette: {
      page: '#f6ece4',
      deep: '#3d0f1a',
      surface: '#fffaf3',
      ink: '#3b1820',
      muted: '#7d5a5f',
      accent: '#9b2335',
      accentStrong: '#7c1a2a',
      metal: '#c9a24a',
      metalSoft: '#ead18f',
    },
    art: {
      corner: '/themes/vineyard/corner.webp',
      feature: '/themes/vineyard/feature.webp',
      divider: '/themes/vineyard/divider.webp',
      scene: '/themes/vineyard/scene.webp',
    },
  },
  {
    id: 'christmas',
    name: 'Banquete de Navidad',
    frames: ['christmas'],
    palette: {
      page: '#f3eee4',
      deep: '#0f2e20',
      surface: '#fffdf8',
      ink: '#1d3a2a',
      muted: '#5f7466',
      accent: '#b3202a',
      accentStrong: '#8f1820',
      metal: '#d4af37',
      metalSoft: '#efd98c',
    },
    art: {
      corner: '/themes/christmas/corner.webp',
      feature: '/themes/christmas/feature.webp',
      divider: '/themes/christmas/divider.webp',
      scene: '/themes/christmas/scene.webp',
    },
  },
  {
    id: 'champion',
    name: 'Restaurante Ardiente',
    frames: ['champion'],
    palette: {
      page: '#f8eee2',
      deep: '#260c04',
      surface: '#fffaf2',
      ink: '#3a1a0c',
      muted: '#80604c',
      accent: '#e0582a',
      accentStrong: '#bf4316',
      metal: '#e8b04a',
      metalSoft: '#f6d78e',
    },
    art: {
      corner: '/themes/champion/corner.webp',
      feature: '/trophies/league_1.webp',
      divider: '/themes/champion/divider.webp',
      scene: '/themes/champion/scene.webp',
    },
  },
  {
    id: 'wood',
    name: 'Taberna de Roble',
    frames: ['wood'],
    palette: {
      page: '#f5ede3',
      deep: '#2a1a0f',
      surface: '#fffaf3',
      ink: '#3a2615',
      muted: '#7a6250',
      accent: '#8b5a2b',
      accentStrong: '#6e4520',
      metal: '#b8864b',
      metalSoft: '#e2c08d',
    },
    art: {
      corner: '/themes/wood/corner.webp',
      feature: '/themes/wood/feature.webp',
      divider: '/themes/wood/divider.webp',
      scene: '/themes/wood/scene.webp',
    },
  },
  {
    id: 'crown',
    name: 'Príncipe de la Comida',
    frames: ['crown'],
    palette: {
      page: '#f7f1ea',
      deep: '#2a1420',
      surface: '#fffcf7',
      ink: '#3a2230',
      muted: '#7d6470',
      accent: '#b0306a',
      accentStrong: '#8c2253',
      metal: '#d4af37',
      metalSoft: '#f0dc9a',
    },
    art: {
      corner: '/themes/crown/corner.webp',
      feature: '/themes/crown/feature.webp',
      divider: '/themes/crown/divider.webp',
      scene: '/themes/crown/scene.webp',
    },
  },
  {
    id: 'ribbon',
    name: 'Lazo de Gala',
    frames: ['ribbon'],
    palette: {
      page: '#f4f0e8',
      deep: '#121212',
      surface: '#fffdf8',
      ink: '#1f1c17',
      muted: '#6b655b',
      accent: '#1f1b16',
      accentStrong: '#000000',
      metal: '#d4af37',
      metalSoft: '#f1dc94',
    },
    art: {
      corner: '/themes/ribbon/corner.webp',
      feature: '/themes/ribbon/feature.webp',
      divider: '/themes/ribbon/divider.webp',
      scene: '/themes/ribbon/scene.webp',
    },
  },
  {
    id: 'elegant',
    name: 'Salón de Mármol',
    frames: ['elegant'],
    palette: {
      page: '#f3f1ec',
      deep: '#151515',
      surface: '#ffffff',
      ink: '#1e1e1e',
      muted: '#666159',
      accent: '#1f4d3a',
      accentStrong: '#153829',
      metal: '#c9a24a',
      metalSoft: '#ecd596',
    },
    art: {
      corner: '/themes/elegant/corner.webp',
      feature: '/themes/elegant/feature.webp',
      divider: '/themes/elegant/divider.webp',
      scene: '/themes/elegant/scene.webp',
    },
  },
  {
    id: 'chef',
    name: 'Maestro de los Fogones',
    frames: ['chef'],
    palette: {
      page: '#f1efea',
      deep: '#1f2326',
      surface: '#ffffff',
      ink: '#23272a',
      muted: '#62686c',
      accent: '#b23a2a',
      accentStrong: '#8f2c1f',
      metal: '#b8914a',
      metalSoft: '#e3c98f',
    },
    art: {
      corner: '/themes/chef/corner.webp',
      feature: '/themes/chef/feature.webp',
      divider: '/themes/chef/divider.webp',
      scene: '/themes/chef/scene.webp',
    },
  },
]

export function profileThemeForFrame(frame: CardFrameId | null | undefined): ProfileTheme | null {
  if (!frame || frame === 'none') return null
  return PROFILE_THEMES.find((theme) => theme.frames.includes(frame)) ?? null
}

/**
 * Dónde empieza de verdad cada esquina dentro de su imagen (fracción del ancho):
 * algunas tienen piezas que sobresalen (la flor de lis, la corona). Sirve para
 * que el canto de la esquina caiga justo encima del borde de la tarjeta.
 */
const CORNER_FIT: Record<string, { x: number; y: number }> = {
  vineyard: { x: 0.02, y: 0.03 },
  christmas: { x: 0.02, y: 0.045 },
  champion: { x: 0.035, y: 0.05 },
  wood: { x: 0.015, y: 0.015 },
  crown: { x: 0.045, y: 0.1 },
  ribbon: { x: 0.01, y: 0.025 },
  elegant: { x: 0.057, y: 0.101 },
  chef: { x: 0.03, y: 0.045 },
}

export function cornerFit(theme: { id: string }): { x: number; y: number } {
  return CORNER_FIT[theme.id] ?? { x: 0.03, y: 0.03 }
}
