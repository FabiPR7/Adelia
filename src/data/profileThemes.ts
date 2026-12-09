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
  {
    id: 'new_year',
    name: 'Brindis de Medianoche',
    frames: ['new_year'],
    palette: {
      page: '#f4efe6',
      deep: '#0e1424',
      surface: '#fffcf6',
      ink: '#1d2233',
      muted: '#646a7a',
      accent: '#b8902f',
      accentStrong: '#94721f',
      metal: '#d8b45a',
      metalSoft: '#f0dc9c',
    },
    art: {
      corner: '/themes/new_year/corner.webp',
      feature: '/themes/new_year/feature.webp',
      divider: '/themes/new_year/divider.webp',
      scene: '/themes/new_year/scene.webp',
    },
  },
  {
    id: 'bronze',
    name: 'Bronce del Fogón',
    frames: ['bronze'],
    palette: {
      page: '#f6ece2',
      deep: '#2b170c',
      surface: '#fffaf4',
      ink: '#3a2414',
      muted: '#7c6250',
      accent: '#b0652e',
      accentStrong: '#8f4f21',
      metal: '#b87b45',
      metalSoft: '#e2b98c',
    },
    art: {
      corner: '/themes/bronze/corner.webp',
      feature: '/themes/bronze/feature.webp',
      divider: '/themes/bronze/divider.webp',
      scene: '/themes/bronze/scene.webp',
    },
  },
  {
    id: 'silver',
    name: 'Plata del Maître',
    frames: ['silver'],
    palette: {
      page: '#f1f1ef',
      deep: '#1d2226',
      surface: '#ffffff',
      ink: '#24292d',
      muted: '#646b70',
      accent: '#4d5f6e',
      accentStrong: '#3a4a57',
      metal: '#aab3ba',
      metalSoft: '#dde2e6',
    },
    art: {
      corner: '/themes/silver/corner.webp',
      feature: '/themes/silver/feature.webp',
      divider: '/themes/silver/divider.webp',
      scene: '/themes/silver/scene.webp',
    },
  },
  {
    id: 'gold',
    name: 'Local Dorado',
    frames: ['gold'],
    palette: {
      page: '#f7f0e1',
      deep: '#2a1d07',
      surface: '#fffbf2',
      ink: '#36280e',
      muted: '#7d6a48',
      accent: '#c4961f',
      accentStrong: '#a17a14',
      metal: '#d9ae3c',
      metalSoft: '#f2db94',
    },
    art: {
      corner: '/themes/gold/corner.webp',
      feature: '/themes/gold/feature.webp',
      divider: '/themes/gold/divider.webp',
      scene: '/themes/gold/scene.webp',
    },
  },
  {
    id: 'diamond',
    name: 'Diamante de la Ciudad',
    frames: ['diamond'],
    palette: {
      page: '#eff2f6',
      deep: '#0f1626',
      surface: '#ffffff',
      ink: '#1b2233',
      muted: '#5d6678',
      accent: '#5b6fd8',
      accentStrong: '#4556b8',
      metal: '#b9c4d6',
      metalSoft: '#e3e9f3',
    },
    art: {
      corner: '/themes/diamond/corner.webp',
      feature: '/themes/diamond/feature.webp',
      divider: '/themes/diamond/divider.webp',
      scene: '/themes/diamond/scene.webp',
    },
  },
  {
    id: 'place_1',
    name: 'Oro del Trono',
    frames: ['place_1'],
    palette: {
      page: '#f6eee4',
      deep: '#2a0d0f',
      surface: '#fffaf3',
      ink: '#3a1a1c',
      muted: '#7d5c5c',
      accent: '#a8232b',
      accentStrong: '#861a21',
      metal: '#d4a83a',
      metalSoft: '#efd58c',
    },
    art: {
      corner: '/themes/place_1/corner.webp',
      feature: '/themes/place_1/feature.webp',
      divider: '/themes/place_1/divider.webp',
      scene: '/themes/place_1/scene.webp',
    },
  },
  {
    id: 'place_2',
    name: 'Filo de Plata',
    frames: ['place_2'],
    palette: {
      page: '#eff1f4',
      deep: '#141b26',
      surface: '#ffffff',
      ink: '#1f2733',
      muted: '#5f6876',
      accent: '#2f5d9b',
      accentStrong: '#244a7d',
      metal: '#b3bcc7',
      metalSoft: '#e0e5eb',
    },
    art: {
      corner: '/themes/place_2/corner.webp',
      feature: '/themes/place_2/feature.webp',
      divider: '/themes/place_2/divider.webp',
      scene: '/themes/place_2/scene.webp',
    },
  },
  {
    id: 'place_3',
    name: 'Bronce Guerrero',
    frames: ['place_3'],
    palette: {
      page: '#f5ebe0',
      deep: '#2a160b',
      surface: '#fffaf3',
      ink: '#3a2312',
      muted: '#7d624d',
      accent: '#9c5a2a',
      accentStrong: '#7e461f',
      metal: '#b47a44',
      metalSoft: '#deb78b',
    },
    art: {
      corner: '/themes/place_3/corner.webp',
      feature: '/themes/place_3/feature.webp',
      divider: '/themes/place_3/divider.webp',
      scene: '/themes/place_3/scene.webp',
    },
  },
  {
    id: 'wreath',
    name: 'Gloria del Podio',
    frames: ['wreath'],
    palette: {
      page: '#f6f0e3',
      deep: '#1d1a0c',
      surface: '#fffcf3',
      ink: '#2f2a14',
      muted: '#736b4c',
      accent: '#b2862a',
      accentStrong: '#916c1d',
      metal: '#d1ab48',
      metalSoft: '#eedb9a',
    },
    art: {
      corner: '/themes/wreath/corner.webp',
      feature: '/themes/wreath/feature.webp',
      divider: '/themes/wreath/divider.webp',
      scene: '/themes/wreath/scene.webp',
    },
  },
  {
    id: 'grand_trophy',
    name: 'Copa de los Reyes',
    frames: ['grand_trophy'],
    palette: {
      page: '#f6eee5',
      deep: '#2b0c12',
      surface: '#fffaf4',
      ink: '#3a1a20',
      muted: '#7c5a60',
      accent: '#9e1f33',
      accentStrong: '#7f1828',
      metal: '#d6aa3d',
      metalSoft: '#f0d68e',
    },
    art: {
      corner: '/themes/grand_trophy/corner.webp',
      feature: '/themes/grand_trophy/feature.webp',
      divider: '/themes/grand_trophy/divider.webp',
      scene: '/themes/grand_trophy/scene.webp',
    },
  },
  {
    id: 'confetti',
    name: 'Fiesta sin Fin',
    frames: ['confetti'],
    palette: {
      page: '#f7f1f6',
      deep: '#24123a',
      surface: '#ffffff',
      ink: '#2d1f3d',
      muted: '#6e6280',
      accent: '#d6407e',
      accentStrong: '#b52f66',
      metal: '#e0b04a',
      metalSoft: '#f5dc95',
    },
    art: {
      corner: '/themes/confetti/corner.webp',
      feature: '/themes/confetti/feature.webp',
      divider: '/themes/confetti/divider.webp',
      scene: '/themes/confetti/scene.webp',
    },
  },
  {
    id: 'valentine',
    name: 'Cena de Enamorados',
    frames: ['valentine'],
    palette: {
      page: '#f9eef0',
      deep: '#3a0d1a',
      surface: '#fffafb',
      ink: '#3d1a24',
      muted: '#7f5f67',
      accent: '#c4234a',
      accentStrong: '#a11b3c',
      metal: '#d4a74a',
      metalSoft: '#efd49a',
    },
    art: {
      corner: '/themes/valentine/corner.webp',
      feature: '/themes/valentine/feature.webp',
      divider: '/themes/valentine/divider.webp',
      scene: '/themes/valentine/scene.webp',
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
  new_year: { x: 0.017, y: 0.093 },
  bronze: { x: 0, y: 0.001 },
  silver: { x: 0.009, y: 0.023 },
  gold: { x: 0.004, y: 0.064 },
  diamond: { x: 0.011, y: 0.008 },
  place_1: { x: 0.023, y: 0.069 },
  place_2: { x: 0.026, y: 0.034 },
  place_3: { x: 0.02, y: 0.113 },
  wreath: { x: 0.019, y: 0.032 },
  grand_trophy: { x: 0.026, y: 0.067 },
  confetti: { x: 0.007, y: 0.038 },
  valentine: { x: 0.001, y: 0.018 },
}

export function cornerFit(theme: { id: string }): { x: number; y: number } {
  return CORNER_FIT[theme.id] ?? { x: 0.03, y: 0.03 }
}
