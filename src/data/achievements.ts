/**
 * Trofeos de Compite: logros con ilustración propia (generada con IA) que el
 * restaurante gana con su actividad real y luce en la vitrina de su ficha.
 *
 * - De hitos: reservas, reseñas, clientes, QR, visitas, favoritos…
 * - De cocina: si su carta tiene ese plato (kebab, pizza…) y ya ha servido mesas.
 * - De la liga: 1.º, 2.º y 3.º de su ciudad en un mes.
 *
 * El servidor (server/league/achievements.ts) calcula cuáles tiene.
 */

export type AchievementRarity = 'common' | 'rare' | 'epic' | 'legendary'

export type AchievementMetric =
  | 'visits'
  | 'reviews'
  | 'fiveStars'
  | 'replies'
  | 'customers'
  | 'regulars'
  | 'groups'
  | 'qrScans'
  | 'profileViews'
  | 'favorites'
  | 'promoClaims'

export type AchievementGroup = 'milestone' | 'cuisine' | 'league'

export interface AchievementDef {
  id: string
  name: string
  /** Cómo se consigue, en una línea. */
  unlock: string
  group: AchievementGroup
  rarity: AchievementRarity
  /** Hito: qué se mide y cuánto hace falta. */
  metric?: AchievementMetric
  target?: number
  /** Cocina: palabras de la carta (o tipos de local) que lo activan. */
  dishes?: string[]
  venueTypes?: string[]
}

/** Asistencias que hacen falta para un trofeo de cocina (además del plato en la carta). */
export const CUISINE_VISITS = 50

const m = (
  id: string,
  name: string,
  unlock: string,
  rarity: AchievementRarity,
  metric: AchievementMetric,
  target: number,
): AchievementDef => ({ id, name, unlock, group: 'milestone', rarity, metric, target })

const c = (
  id: string,
  name: string,
  dish: string,
  rarity: AchievementRarity,
  dishes: string[],
  venueTypes: string[] = [],
): AchievementDef => ({
  id,
  name,
  unlock: `Ten ${dish} en tu carta y llega a ${CUISINE_VISITS} asistencias`,
  group: 'cuisine',
  rarity,
  dishes,
  venueTypes,
})

export const ACHIEVEMENTS: AchievementDef[] = [
  // Reservas (asistencias)
  m('visits_100', 'Primeras 100 mesas', '100 asistencias', 'common', 'visits', 100),
  m('visits_500', '500 mesas servidas', '500 asistencias', 'rare', 'visits', 500),
  m('visits_1000', 'Mil reservas', '1.000 asistencias', 'epic', 'visits', 1000),
  m('visits_5000', 'Leyenda de las 5.000', '5.000 asistencias', 'legendary', 'visits', 5000),
  // Reseñas
  m('reviews_10', 'Primeras reseñas', '10 reseñas', 'common', 'reviews', 10),
  m('reviews_50', 'Voz de los clientes', '50 reseñas', 'rare', 'reviews', 50),
  m('reviews_200', 'Muy comentado', '200 reseñas', 'epic', 'reviews', 200),
  m('five_stars_50', 'Cinco estrellas', '50 reseñas de 5★', 'legendary', 'fiveStars', 50),
  m('replies_100', 'Pluma de oro', '100 reseñas respondidas', 'rare', 'replies', 100),
  // Clientes
  m('customers_100', '100 clientes', '100 clientes distintos', 'common', 'customers', 100),
  m('customers_500', '500 clientes', '500 clientes distintos', 'rare', 'customers', 500),
  m('customers_1000', 'Mil clientes', '1.000 clientes distintos', 'epic', 'customers', 1000),
  m('regulars_50', 'Clientes de la casa', '50 clientes que repiten', 'epic', 'regulars', 50),
  m('groups_50', 'Mesa de banquete', '50 mesas de 6 o más', 'rare', 'groups', 50),
  // App y QR
  m('qr_100', 'Escaneado', '100 escaneos de tus QR', 'common', 'qrScans', 100),
  m('qr_1000', 'Rey del QR', '1.000 escaneos de tus QR', 'epic', 'qrScans', 1000),
  m('views_1000', 'Mil miradas', '1.000 visitas a tu ficha', 'rare', 'profileViews', 1000),
  m('views_10000', 'Famoso en Lunelia', '10.000 visitas a tu ficha', 'legendary', 'profileViews', 10000),
  m('favorites_100', 'El favorito', '100 veces guardado en favoritos', 'epic', 'favorites', 100),
  m('promos_100', 'Lluvia de premios', '100 premios canjeados', 'rare', 'promoClaims', 100),
  // De cocina
  c('kebab', 'Maestro del kebab', 'kebab', 'rare', ['kebab', 'doner', 'döner', 'shawarma', 'durum', 'dürüm']),
  c('pizza', 'Pizzaiolo', 'pizza', 'rare', ['pizza']),
  c('burger', 'Rey de la burger', 'hamburguesas', 'rare', ['hamburguesa', 'burger']),
  c('sushi', 'Maestro del sushi', 'sushi', 'rare', ['sushi', 'nigiri', 'maki', 'sashimi', 'uramaki']),
  c('tacos', 'Taquería de oro', 'tacos', 'rare', ['taco', 'tacos', 'quesadilla', 'burrito', 'nacho']),
  c('wine', 'Gran bodega', 'vinos', 'epic', ['vino', 'rioja', 'ribera', 'albariño', 'verdejo', 'crianza', 'tinto'], ['wine_bar', 'vermuteria']),
  c('beer', 'Maestro cervecero', 'cervezas', 'rare', ['cerveza', 'caña', 'ipa', 'lager', 'pinta'], ['cerveceria', 'pub']),
  c('coffee', 'Barista', 'cafés', 'common', ['café', 'cafe', 'capuchino', 'cappuccino', 'cortado', 'latte', 'espresso'], ['cafe']),
  c('cocktails', 'Coctelero', 'cócteles', 'rare', ['cóctel', 'coctel', 'mojito', 'gin tonic', 'margarita', 'spritz'], ['cocktail_bar']),
  c('tapas', 'Rey de las tapas', 'tapas', 'common', ['tapa', 'tapas', 'pincho', 'pintxo', 'ración', 'croqueta'], ['tapas_bar']),
  c('paella', 'Arrocero mayor', 'arroces', 'epic', ['paella', 'arroz']),
  c('seafood', 'Lonja de oro', 'marisco', 'epic', ['marisco', 'gamba', 'langostino', 'pulpo', 'mejillón', 'almeja', 'ostra']),
  c('steak', 'Señor de la brasa', 'carnes a la brasa', 'epic', ['chuletón', 'entrecot', 'solomillo', 'brasa', 'parrilla', 'costillas'], ['asador']),
  c('pasta', 'Mamma mia', 'pasta', 'common', ['pasta', 'espagueti', 'spaghetti', 'lasaña', 'ravioli', 'tagliatelle', 'carbonara']),
  c('dessert', 'Dulce maestro', 'postres', 'common', ['tarta', 'postre', 'helado', 'brownie', 'tiramisú', 'coulant', 'flan'], ['bakery', 'ice_cream']),
  c('veggie', 'Verde que te quiero', 'platos veganos', 'rare', ['vegano', 'vegana', 'vegetariano', 'tofu', 'seitán', 'falafel']),
  // Liga (se ganan al cerrar el mes)
  { id: 'league_1', name: 'Campeón de la ciudad', unlock: 'Queda 1.º de tu ciudad en una liga del mes', group: 'league', rarity: 'legendary' },
  { id: 'league_2', name: 'Subcampeón', unlock: 'Queda 2.º de tu ciudad en una liga del mes', group: 'league', rarity: 'epic' },
  { id: 'league_3', name: 'Podio', unlock: 'Queda 3.º de tu ciudad en una liga del mes', group: 'league', rarity: 'rare' },
]

export const ACHIEVEMENT_BY_ID = new Map(ACHIEVEMENTS.map((item) => [item.id, item]))

/** Imagen del trofeo (en /public/trophies). */
export function achievementArt(id: string): string {
  return `/trophies/${id}.webp`
}

export const ACHIEVEMENT_RARITY_LABEL: Record<AchievementRarity, string> = {
  common: 'Común',
  rare: 'Raro',
  epic: 'Épico',
  legendary: 'Legendario',
}

/** ¿La carta (nombres de platos) o el tipo de local activan este trofeo de cocina? */
export function cuisineMatches(def: AchievementDef, dishNames: string[], venueTypes: string[]): boolean {
  if (def.venueTypes?.some((type) => venueTypes.includes(type))) return true
  const words = (def.dishes ?? []).map(normalize)
  return dishNames.some((name) => {
    const text = ` ${normalize(name)} `
    return words.some((word) => text.includes(` ${word}`) || text.includes(`${word} `) || text.includes(` ${word}s `))
  })
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
