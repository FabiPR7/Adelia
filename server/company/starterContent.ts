import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { serializeMenuBoard, serializeMenuNode } from '../../src/utils/menuSerialize.ts'
import { serializePromotion } from '../../src/utils/promotionSerialize.ts'
import { getMenuTemplatePreset, defaultMenuTemplate } from '../../src/data/menuTemplates.ts'
import { parseStoredPlanId, planMaxPromosOfType } from './planLimits.ts'
import type { PromotionInput, PromotionOfferConfig } from '../../src/types/company.ts'

/**
 * Carta y promos «de arranque» según el tipo de local. Al darse de alta, el local
 * las recibe en borrador (sin publicar): solo cambia precios y las activa. El local
 * de ejemplo usa las mismas, ya publicadas y con fotos.
 */

export type StarterKind = 'tapas' | 'cafe' | 'restaurante' | 'pizza' | 'burger' | 'asiatico' | 'copas'

interface StarterProduct {
  name: string
  description: string
  price: number
}

interface StarterPromo {
  type: 'time_limited' | 'reservation_ladder'
  title: string
  description: string
  offer: PromotionOfferConfig
  products: string[]
  from: string
  to: string
  minimumSpend?: number
  requiredReservations?: number
}

interface StarterTemplate {
  boardName: string
  templateId: string
  families: Array<{ name: string; products: StarterProduct[] }>
  promos: StarterPromo[]
}

const offer = (partial: Partial<PromotionOfferConfig> & Pick<PromotionOfferConfig, 'kind'>): PromotionOfferConfig => ({
  bundleGet: null,
  bundlePay: null,
  discountPercent: null,
  fixedPriceCents: null,
  customLabel: '',
  ...partial,
})

export const STARTER_TEMPLATES: Record<StarterKind, StarterTemplate> = {
  tapas: {
    boardName: 'Carta',
    templateId: 'terracotta-warm',
    families: [
      { name: 'Pinchos', products: [
        { name: 'Pincho de tortilla', description: 'Tortilla de patata jugosa, recién hecha.', price: 2.5 },
        { name: 'Champiñón a la plancha', description: 'Con gamba y alioli, como en la calle Laurel.', price: 2.8 },
        { name: 'Matrimonio', description: 'Anchoa y boquerón sobre pan con pimiento.', price: 2.5 },
        { name: 'Croquetas caseras', description: 'De jamón ibérico, media ración.', price: 6 },
      ] },
      { name: 'Raciones', products: [
        { name: 'Patatas bravas', description: 'Con nuestra salsa brava picante y alioli.', price: 6.5 },
        { name: 'Jamón ibérico', description: 'Cortado a cuchillo, con pan con tomate.', price: 16 },
        { name: 'Calamares a la romana', description: 'Con limón.', price: 11 },
      ] },
      { name: 'Bebidas', products: [
        { name: 'Caña', description: '', price: 2 },
        { name: 'Vino de Rioja (copa)', description: 'Crianza de la casa.', price: 2.5 },
        { name: 'Vermut de grifo', description: 'Con su naranja y aceituna.', price: 3 },
      ] },
    ],
    promos: [
      { type: 'time_limited', title: 'Caña + pincho de tortilla', description: 'La caña y el pincho de tortilla por un precio especial a mediodía.', offer: offer({ kind: 'fixed_price', fixedPriceCents: 350 }), products: ['Pincho de tortilla', 'Caña'], from: '12:00', to: '15:00' },
      { type: 'reservation_ladder', title: 'Ración de bravas gratis', description: 'Ven 3 veces y la cuarta te invitamos a unas bravas.', offer: offer({ kind: 'free_item' }), products: ['Patatas bravas'], from: '12:00', to: '23:00', requiredReservations: 3 },
    ],
  },
  cafe: {
    boardName: 'Carta',
    templateId: 'classic-cream',
    families: [
      { name: 'Cafés', products: [
        { name: 'Café con leche', description: '', price: 1.6 },
        { name: 'Cappuccino', description: 'Con espuma cremosa y cacao.', price: 2.2 },
        { name: 'Latte', description: 'Suave y con dibujo.', price: 2.5 },
        { name: 'Chocolate caliente', description: 'Espeso, con nata si quieres.', price: 2.5 },
      ] },
      { name: 'Desayunos', products: [
        { name: 'Tostada con tomate', description: 'Pan de pueblo, tomate rallado y aceite de oliva.', price: 2.2 },
        { name: 'Croissant', description: 'De mantequilla, recién horneado.', price: 1.8 },
        { name: 'Tostada con aguacate', description: 'Con huevo poché y semillas.', price: 4.5 },
      ] },
      { name: 'Dulces', products: [
        { name: 'Tarta de queso', description: 'Casera, cremosa por dentro.', price: 4 },
        { name: 'Bizcocho del día', description: '', price: 2.5 },
      ] },
    ],
    promos: [
      { type: 'time_limited', title: 'Desayuno completo', description: 'Café con leche y tostada con tomate a precio de desayuno.', offer: offer({ kind: 'fixed_price', fixedPriceCents: 300 }), products: ['Café con leche', 'Tostada con tomate'], from: '08:00', to: '11:30' },
      { type: 'reservation_ladder', title: 'El quinto café, gratis', description: 'Ven 4 veces y el quinto café corre de nuestra cuenta.', offer: offer({ kind: 'free_item' }), products: ['Café con leche'], from: '08:00', to: '20:00', requiredReservations: 4 },
    ],
  },
  restaurante: {
    boardName: 'Carta',
    templateId: 'minimal-white',
    families: [
      { name: 'Entrantes', products: [
        { name: 'Ensalada de la huerta', description: 'Tomate, cebolleta y bonito.', price: 9 },
        { name: 'Pimientos del piquillo rellenos', description: 'De bacalao, con su salsa.', price: 11 },
        { name: 'Croquetas caseras', description: 'De jamón ibérico (8 unidades).', price: 9.5 },
      ] },
      { name: 'Principales', products: [
        { name: 'Patatas a la riojana', description: 'Con chorizo, como las de casa.', price: 10 },
        { name: 'Chuletillas al sarmiento', description: 'De cordero lechal, asadas con sarmiento.', price: 19 },
        { name: 'Merluza a la plancha', description: 'Con refrito de ajos.', price: 17 },
        { name: 'Entrecot de ternera', description: 'Con patatas y pimientos.', price: 21 },
      ] },
      { name: 'Postres', products: [
        { name: 'Tarta de queso', description: 'Casera, al horno.', price: 5.5 },
        { name: 'Peras al vino', description: 'Al vino tinto de Rioja.', price: 5 },
      ] },
    ],
    promos: [
      { type: 'time_limited', title: 'Postre gratis con tu comida', description: 'Comiendo de carta a mediodía, el postre te lo regalamos.', offer: offer({ kind: 'free_item' }), products: ['Tarta de queso'], from: '13:00', to: '16:00', minimumSpend: 25 },
      { type: 'reservation_ladder', title: '15 % en tu tercera visita', description: 'Reserva 2 veces y en la tercera te hacemos un 15 % de descuento.', offer: offer({ kind: 'discount', discountPercent: 15 }), products: ['Entrecot de ternera', 'Chuletillas al sarmiento'], from: '13:00', to: '23:30', requiredReservations: 2 },
    ],
  },
  pizza: {
    boardName: 'Carta',
    templateId: 'bistro-red',
    families: [
      { name: 'Pizzas', products: [
        { name: 'Margarita', description: 'Tomate, mozzarella y albahaca.', price: 9 },
        { name: 'Barbacoa', description: 'Carne, bacon, cebolla y salsa barbacoa.', price: 12 },
        { name: 'Cuatro quesos', description: '', price: 11.5 },
        { name: 'Diavola', description: 'Con salami picante.', price: 11.5 },
      ] },
      { name: 'Para picar', products: [
        { name: 'Pan de ajo', description: 'Con mozzarella gratinada.', price: 5 },
        { name: 'Ensalada César', description: '', price: 8 },
      ] },
      { name: 'Bebidas', products: [
        { name: 'Refresco', description: '', price: 2.5 },
        { name: 'Cerveza', description: '', price: 2.8 },
      ] },
    ],
    promos: [
      { type: 'time_limited', title: '2×1 en pizzas', description: 'Pide dos pizzas y paga solo una.', offer: offer({ kind: 'bundle', bundleGet: 2, bundlePay: 1 }), products: ['Margarita', 'Barbacoa', 'Cuatro quesos', 'Diavola'], from: '20:00', to: '23:00' },
      { type: 'reservation_ladder', title: 'Pan de ajo de regalo', description: 'Ven 2 veces y a la tercera te invitamos al pan de ajo.', offer: offer({ kind: 'free_item' }), products: ['Pan de ajo'], from: '13:00', to: '23:30', requiredReservations: 2 },
    ],
  },
  burger: {
    boardName: 'Carta',
    templateId: 'modern-dark',
    families: [
      { name: 'Hamburguesas', products: [
        { name: 'Clásica', description: 'Ternera, queso cheddar, lechuga y tomate.', price: 10 },
        { name: 'Bacon cheese', description: 'Doble queso y bacon crujiente.', price: 12 },
        { name: 'Smash doble', description: 'Dos carnes aplastadas y cebolla caramelizada.', price: 13 },
      ] },
      { name: 'Para acompañar', products: [
        { name: 'Patatas fritas', description: 'Caseras.', price: 3.5 },
        { name: 'Aros de cebolla', description: '', price: 4.5 },
      ] },
      { name: 'Bebidas', products: [
        { name: 'Refresco', description: '', price: 2.5 },
        { name: 'Batido', description: 'De vainilla o chocolate.', price: 4.5 },
      ] },
    ],
    promos: [
      { type: 'time_limited', title: 'Menú burger', description: 'Hamburguesa clásica, patatas y refresco a precio cerrado.', offer: offer({ kind: 'fixed_price', fixedPriceCents: 1300 }), products: ['Clásica', 'Patatas fritas', 'Refresco'], from: '13:00', to: '16:00' },
      { type: 'reservation_ladder', title: 'Batido gratis', description: 'A la tercera visita, el batido es nuestro.', offer: offer({ kind: 'free_item' }), products: ['Batido'], from: '13:00', to: '23:30', requiredReservations: 2 },
    ],
  },
  asiatico: {
    boardName: 'Carta',
    templateId: 'sakura-blush',
    families: [
      { name: 'Entrantes', products: [
        { name: 'Gyozas', description: 'De pollo y verduras (6 unidades).', price: 6.5 },
        { name: 'Rollitos de primavera', description: '', price: 5 },
      ] },
      { name: 'Principales', products: [
        { name: 'Wok de fideos', description: 'Con verduras y pollo o ternera.', price: 10 },
        { name: 'Arroz tres delicias', description: '', price: 7 },
        { name: 'Pollo al curry', description: 'Con arroz blanco.', price: 10.5 },
      ] },
      { name: 'Sushi', products: [
        { name: 'Nigiri de salmón', description: '2 unidades.', price: 4 },
        { name: 'Uramaki California', description: '8 piezas.', price: 9 },
      ] },
    ],
    promos: [
      { type: 'time_limited', title: 'Gyozas gratis', description: 'Con tu comida de mediodía, las gyozas van de regalo.', offer: offer({ kind: 'free_item' }), products: ['Gyozas'], from: '13:00', to: '16:00', minimumSpend: 15 },
      { type: 'reservation_ladder', title: '2×1 en sushi', description: 'Ven 2 veces y a la tercera el sushi es 2×1.', offer: offer({ kind: 'bundle', bundleGet: 2, bundlePay: 1 }), products: ['Nigiri de salmón', 'Uramaki California'], from: '13:00', to: '23:30', requiredReservations: 2 },
    ],
  },
  copas: {
    boardName: 'Carta',
    templateId: 'night-luxe',
    families: [
      { name: 'Cócteles', products: [
        { name: 'Mojito', description: 'Ron, lima, hierbabuena y soda.', price: 8 },
        { name: 'Gin tonic', description: 'Con la ginebra que elijas.', price: 9 },
        { name: 'Spritz', description: '', price: 7.5 },
      ] },
      { name: 'Cervezas y vinos', products: [
        { name: 'Cerveza de grifo', description: '', price: 2.8 },
        { name: 'Copa de vino', description: 'Tinto, blanco o rosado.', price: 3 },
      ] },
      { name: 'Para picar', products: [
        { name: 'Nachos', description: 'Con guacamole y queso.', price: 7 },
        { name: 'Tabla de quesos', description: '', price: 12 },
      ] },
    ],
    promos: [
      { type: 'time_limited', title: 'Happy hour: 2×1 en cócteles', description: 'De 19 a 21 h, dos cócteles por el precio de uno.', offer: offer({ kind: 'bundle', bundleGet: 2, bundlePay: 1 }), products: ['Mojito', 'Gin tonic', 'Spritz'], from: '19:00', to: '21:00' },
      { type: 'reservation_ladder', title: 'Nachos de regalo', description: 'Ven 2 veces y a la tercera te invitamos a los nachos.', offer: offer({ kind: 'free_item' }), products: ['Nachos'], from: '18:00', to: '02:00', requiredReservations: 2 },
    ],
  },
}

/** La plantilla que mejor encaja con lo que el local dijo de sí mismo al darse de alta. */
export function starterKindFor(venueTypes: string[] = [], characteristics: string[] = []): StarterKind {
  const traits = characteristics.map((item) => item.toLowerCase())
  const has = (...words: string[]) => traits.some((trait) => words.some((word) => trait.includes(word)))
  if (has('pizza')) return 'pizza'
  if (has('hamburgues')) return 'burger'
  if (has('asiát', 'sushi', 'wok', 'china', 'japonesa', 'ramen', 'tailandesa')) return 'asiatico'
  if (venueTypes.includes('cafe') || venueTypes.includes('bakery')) return 'cafe'
  if (venueTypes.some((type) => ['pub', 'cocktail_bar'].includes(type)) || has('coctel')) return 'copas'
  if (venueTypes.some((type) => ['bar', 'tapas_bar', 'gastrobar', 'cerveceria', 'vermuteria', 'wine_bar'].includes(type)) || has('tapas', 'pincho')) return 'tapas'
  return 'restaurante'
}

export interface StarterOptions {
  kind: StarterKind
  /** Publicada (local de ejemplo) o en borrador (local nuevo). */
  publish: boolean
  planId?: unknown
  /** Fotos por nombre de producto (deben ser de nuestro almacén de imágenes). */
  productPhotos?: Record<string, string>
  /** Foto por título de promo. */
  promoPhotos?: Record<string, string>
}

/** Crea la carta y las promos de arranque. Devuelve cuántos productos y promos ha creado. */
export async function createStarterContent(companyId: string, options: StarterOptions) {
  const template = STARTER_TEMPLATES[options.kind]
  const company = adminDb.collection('companies').doc(companyId)
  const now = FieldValue.serverTimestamp()
  const batch = adminDb.batch()

  const boardRef = company.collection('menuBoards').doc()
  const preset = getMenuTemplatePreset(template.templateId)
  batch.set(boardRef, {
    ...serializeMenuBoard(companyId, {
      name: template.boardName,
      active: options.publish,
      sortOrder: 0,
      template: preset?.config ?? defaultMenuTemplate(),
    }),
    starter: true,
    createdAt: now,
    updatedAt: now,
  })

  const productIds = new Map<string, { id: string; photoUrl: string }>()
  template.families.forEach((family, familyIndex) => {
    const familyRef = company.collection('menuNodes').doc()
    batch.set(familyRef, {
      ...serializeMenuNode(companyId, {
        boardId: boardRef.id, nodeType: 'family', parentId: null, sortOrder: familyIndex, name: family.name,
        description: '', allergens: [], priceCents: null, priceCurrency: 'EUR', photoUrl: '', active: true,
        availability: { enabled: false, start: '', end: '' },
      }),
      createdAt: now,
      updatedAt: now,
    })
    family.products.forEach((product, productIndex) => {
      const productRef = company.collection('menuNodes').doc()
      const photoUrl = options.productPhotos?.[product.name] ?? ''
      productIds.set(product.name, { id: productRef.id, photoUrl })
      batch.set(productRef, {
        ...serializeMenuNode(companyId, {
          boardId: boardRef.id, nodeType: 'product', parentId: familyRef.id, sortOrder: productIndex, name: product.name,
          description: product.description, allergens: [], priceCents: Math.round(product.price * 100), priceCurrency: 'EUR',
          photoUrl, active: true, availability: { enabled: false, start: '', end: '' },
        }),
        createdAt: now,
        updatedAt: now,
      })
    })
  })

  // Promos: solo las que permite su plan (en borrador cuentan igual al crearlas).
  const planId = parseStoredPlanId(options.planId)
  const perType = new Map<string, number>()
  let promos = 0
  for (const promo of template.promos) {
    const max = planMaxPromosOfType(planId, promo.type)
    const used = perType.get(promo.type) ?? 0
    if (max != null && used >= max) continue
    perType.set(promo.type, used + 1)
    const refs = promo.products
      .map((name) => productIds.get(name) ? { nodeId: productIds.get(name)!.id, name, photoUrl: productIds.get(name)!.photoUrl } : null)
      .filter((ref): ref is { nodeId: string; name: string; photoUrl: string } => ref !== null)
    const input: PromotionInput = {
      type: promo.type,
      title: promo.title,
      description: promo.description,
      photoUrl: options.promoPhotos?.[promo.title] ?? '',
      offer: promo.offer,
      productIds: refs.map((ref) => ref.nodeId),
      active: options.publish,
      requiresReservation: promo.type === 'reservation_ladder',
      requiredReservations: promo.requiredReservations ?? null,
      minimumSpendEnabled: promo.minimumSpend != null,
      minimumSpendCents: promo.minimumSpend != null ? Math.round(promo.minimumSpend * 100) : null,
      activeFromTime: promo.from,
      activeToTime: promo.to,
      maxRedemptions: null,
      arrivalWindowMinutes: null,
      maxClaimsPerCustomer: null,
      claimWindowEnabled: false,
    }
    batch.set(company.collection('promotions').doc(), {
      ...serializePromotion(companyId, input, refs),
      starter: true,
      currentRedemptions: 0,
      createdAt: now,
      updatedAt: now,
    })
    promos += 1
  }

  await batch.commit()
  return { products: productIds.size, promos }
}
