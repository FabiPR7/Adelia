/**
 * Diseños que se ganan en Compite: plantillas y letras de la carta, y estilos de
 * los cupones y QR. Lo que no está en esta lista es gratis para todos.
 *
 * Los adornos de cupones y QR van con los marcos: quien tiene el marco
 * «Hamburguesería» (o el tema de ficha de ese marco) tiene también sus adornos.
 * Esta lista es la misma en el panel y en el servidor.
 */

export type DesignKind = 'menuTemplate' | 'menuFont' | 'cardLayout' | 'cardColors'

export type DesignMetric =
  | 'daysOnAdelia'
  | 'panelStreak'
  | 'panelDays'
  | 'menuScans'
  | 'promoScans'
  | 'qrScans'
  | 'visits'
  | 'reviews'
  | 'fiveStars'
  | 'replies'
  | 'regulars'
  | 'level'

export interface DesignUnlock {
  /** «menuTemplate:night-luxe». */
  id: string
  kind: DesignKind
  /** Id del diseño en su lista (plantilla, letra, disposición o colores). */
  refId: string
  name: string
  metric: DesignMetric
  target: number
}

/** Cómo se cuenta cada reto (para «Lleva 30 días en Lunelia»). */
export const DESIGN_METRIC_LABELS: Record<DesignMetric, (target: number) => string> = {
  daysOnAdelia: (target) => `Lleva ${target} días en Lunelia`,
  panelStreak: (target) => `Entra al panel ${target} días seguidos`,
  panelDays: (target) => `Entra al panel ${target} días distintos`,
  menuScans: (target) => `${target} escaneos del QR de tu carta`,
  promoScans: (target) => `${target} escaneos de los QR de tus promociones`,
  qrScans: (target) => `${target} escaneos de tus QR`,
  visits: (target) => `${target} clientes que vienen a su reserva`,
  reviews: (target) => `${target} reseñas`,
  fiveStars: (target) => `${target} reseñas de 5 estrellas`,
  replies: (target) => `Responde ${target} reseñas`,
  regulars: (target) => `${target} clientes que repiten`,
  level: (target) => `Llega al nivel ${target}`,
}

export const DESIGN_KIND_LABELS: Record<DesignKind, string> = {
  menuTemplate: 'Plantillas de carta',
  menuFont: 'Letras de carta',
  cardLayout: 'Diseños de cupones y QR',
  cardColors: 'Colores de cupones y QR',
}

function item(kind: DesignKind, refId: string, name: string, metric: DesignMetric, target: number): DesignUnlock {
  return { id: `${kind}:${refId}`, kind, refId, name, metric, target }
}

/** De más fácil a más difícil dentro de cada grupo. */
export const DESIGN_UNLOCKS: DesignUnlock[] = [
  // Plantillas de carta (gratis: Clásica crema, Moderna oscura, Fresca verde y Minimal blanca)
  item('menuTemplate', 'bistro-red', 'Bistro rojo', 'daysOnAdelia', 7),
  item('menuTemplate', 'terracotta-warm', 'Terracota cálida', 'panelStreak', 3),
  item('menuTemplate', 'mediterranean-blue', 'Azul mediterráneo', 'menuScans', 50),
  item('menuTemplate', 'sakura-blush', 'Sakura rosa', 'reviews', 10),
  item('menuTemplate', 'night-luxe', 'Noche lujo', 'panelStreak', 7),
  item('menuTemplate', 'lavender-dream', 'Lavanda suave', 'daysOnAdelia', 30),
  item('menuTemplate', 'charcoal-copper', 'Carbón & cobre', 'menuScans', 250),
  item('menuTemplate', 'olive-wine', 'Oliva & vino', 'visits', 100),

  // Letras de carta (gratis: Inter, Cormorant y Georgia)
  item('menuFont', 'playfair', 'Playfair (editorial)', 'panelDays', 3),
  item('menuFont', 'lora', 'Lora (serif suave)', 'menuScans', 25),
  item('menuFont', 'montserrat', 'Montserrat (contemporánea)', 'replies', 5),
  item('menuFont', 'raleway', 'Raleway (ligera)', 'daysOnAdelia', 14),
  item('menuFont', 'oswald', 'Oswald (títulos)', 'visits', 25),
  item('menuFont', 'bebas', 'Bebas (impacto)', 'level', 3),

  // Cupones y QR: diseños (gratis: Con foto y Elegante, los de entrada)
  item('cardLayout', 'moderno', 'Moderno', 'promoScans', 10),

  // Cupones y QR: colores (gratis: Crema, Noche y Amarillo; el selector libre sigue abierto)
  item('cardColors', 'terracota', 'Terracota', 'daysOnAdelia', 3),
  item('cardColors', 'rosa', 'Rosa', 'panelStreak', 5),
  item('cardColors', 'oliva', 'Oliva', 'qrScans', 20),
  item('cardColors', 'mar', 'Mar', 'regulars', 5),
  item('cardColors', 'vino', 'Vino', 'daysOnAdelia', 60),
]

const BY_ID = new Map(DESIGN_UNLOCKS.map((unlock) => [unlock.id, unlock]))

export function designUnlockId(kind: DesignKind, refId: string): string {
  return `${kind}:${refId}`
}

export function findDesignUnlock(id: string): DesignUnlock | undefined {
  return BY_ID.get(id)
}

export function isDesignUnlockId(value: unknown): value is string {
  return typeof value === 'string' && BY_ID.has(value)
}

/** ¿Hay que ganarlo? (lo que no está en la lista es gratis). */
export function designNeedsUnlock(kind: DesignKind, refId: string): boolean {
  return BY_ID.has(designUnlockId(kind, refId))
}

export function designGoalLabel(unlock: DesignUnlock): string {
  return DESIGN_METRIC_LABELS[unlock.metric](unlock.target)
}

/** Adornos de cupones y QR que son gratis aunque no se tenga su marco. */
export const FREE_CARD_ORNAMENTS = new Set(['wood', 'coffee', 'garden'])
