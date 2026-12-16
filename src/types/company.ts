import type { CompanySchedule } from './index'
import { generateUuid } from '../utils/helpers'

export interface ServiceTurn {
  name: string
  start: string
  end: string
}

export interface RestaurantTable {
  id: string
  companyId: string
  name: string
  capacity: number
  sortOrder: number
  floorPlanId: string
}

export interface CompanySettingsPayload {
  name: string
  contactEmail: string
  phone: string
  website: string
  location: string
  municipality: string
  country: string
  postalCode: string
  latitude: number | null
  longitude: number | null
  description: string
  logoUrl: string
  photos: string[]
  mainPhotoIndex: number
  videos: string[]
  characteristics: string[]
  venueTypes: string[]
  amenities: string[]
  priceRange: import('../data/companyProfileFacilities').CompanyPriceRange
  timeSlotMinutes: number
  reservationMode: import('../data/companyReservationMode').CompanyReservationMode
  /** A partir de este número de comensales se pedirá fianza (null = desactivado). */
  depositMinPax: number | null
  /** Importe de fianza por comensal en céntimos (null = desactivado). */
  depositPerGuestCents: number | null
  depositEnabled: boolean
  /** Horas antes de la reserva para cancelar sin que se cobre la fianza. */
  depositCancellationHours: number | null
  schedule: CompanySchedule
  turns: ServiceTurn[]
  floorPlan: FloorPlan
  floorPlans: FloorPlan[]
}

export interface TableInput {
  id?: string
  name: string
  capacity: number
  floorPlanId?: string
}

export interface FloorPlanTablePosition {
  tableKey: string
  x: number
  y: number
  width: number
  height: number
  rotation?: number
  variant?: string
}

export type FloorPlanElementType =
  | 'wall'
  | 'window'
  | 'door'
  | 'bar'
  | 'chair'
  | 'decor_table'
  | 'sofa'
  | 'plant'
  | 'decor'
  | 'zone'

export const FLOOR_PLAN_ELEMENT_TYPES: FloorPlanElementType[] = [
  'wall',
  'window',
  'door',
  'bar',
  'decor_table',
  'chair',
  'sofa',
  'plant',
  'decor',
  'zone',
]

export interface FloorPlanElement {
  id: string
  type: FloorPlanElementType
  variant?: string
  x: number
  y: number
  width: number
  height: number
  rotation?: number
}

export type FloorStyleId =
  | 'wine'
  | 'wood'
  | 'checker'
  | 'ceramic'
  | 'carpet'
  | 'marble'
  | 'slate'
  | 'herringbone'
  | 'deck'
  | 'terrazzo'
  | 'hydraulic'
  | 'hexagon'
  | 'diner'
  | 'concrete'
  | 'grass'

export const FLOOR_STYLE_IDS: FloorStyleId[] = [
  'wine',
  'wood',
  'checker',
  'ceramic',
  'carpet',
  'marble',
  'slate',
  'herringbone',
  'deck',
  'terrazzo',
  'hydraulic',
  'hexagon',
  'diner',
  'concrete',
  'grass',
]

export interface FloorPlan {
  id: string
  name: string
  enabled: boolean
  backgroundColor: string
  backgroundImageUrl: string
  floorStyle: FloorStyleId
  canvasWidth: number
  canvasHeight: number
  tablePositions: FloorPlanTablePosition[]
  elements: FloorPlanElement[]
}

export const MAX_FLOOR_PLANS = 20
export const MAX_FLOOR_PLAN_NAME_LENGTH = 40

export const FLOOR_STYLE_OPTIONS: { id: FloorStyleId; label: string }[] = [
  { id: 'wine', label: 'Mosaico bar' },
  { id: 'wood', label: 'Madera' },
  { id: 'checker', label: 'Cuadros' },
  { id: 'ceramic', label: 'Cerámica' },
  { id: 'carpet', label: 'Alfombra negra' },
  { id: 'marble', label: 'Mármol' },
  { id: 'slate', label: 'Pizarra' },
  { id: 'herringbone', label: 'Espiga' },
  { id: 'deck', label: 'Tarima exterior' },
  { id: 'terrazzo', label: 'Terrazo' },
  { id: 'hydraulic', label: 'Hidráulico' },
  { id: 'hexagon', label: 'Hexagonal' },
  { id: 'diner', label: 'Damero' },
  { id: 'concrete', label: 'Hormigón' },
  { id: 'grass', label: 'Césped' },
]

export const FLOOR_PLAN_ELEMENT_LABELS: Record<FloorPlanElementType, string> = {
  wall: 'Pared',
  window: 'Ventana',
  door: 'Puerta',
  bar: 'Barra',
  decor_table: 'Mesa visual',
  chair: 'Silla visual',
  sofa: 'Sofá',
  plant: 'Planta',
  decor: 'Decoración',
  zone: 'Zona',
}

const ELEMENT_DEFAULTS: Record<FloorPlanElementType, { width: number; height: number }> = {
  wall: { width: 18, height: 8 },
  window: { width: 16, height: 6 },
  door: { width: 12, height: 8 },
  bar: { width: 28, height: 12 },
  decor_table: { width: 14, height: 12 },
  chair: { width: 6, height: 6 },
  sofa: { width: 12, height: 6 },
  plant: { width: 6, height: 6 },
  decor: { width: 12, height: 12 },
  zone: { width: 18, height: 12 },
}

const DEFAULT_TABLE_SIZE = { width: 14, height: 12 }

export function createFloorPlanElement(type: FloorPlanElementType): FloorPlanElement {
  const size = ELEMENT_DEFAULTS[type]

  return {
    id: generateUuid(),
    type,
    variant: undefined,
    x: 36,
    y: 36,
    width: size.width,
    height: size.height,
  }
}

export function sanitizeFloorPlanName(value: string, fallback = 'Salón'): string {
  const name = value.trim().replace(/\s+/g, ' ').slice(0, MAX_FLOOR_PLAN_NAME_LENGTH)
  return name || fallback
}

export function defaultFloorPlan(name = 'Salón'): FloorPlan {
  return {
    id: generateUuid(),
    name: sanitizeFloorPlanName(name),
    enabled: false,
    backgroundColor: '#6b2424',
    backgroundImageUrl: '',
    floorStyle: 'wine',
    canvasWidth: 640,
    canvasHeight: 480,
    tablePositions: [],
    elements: [],
  }
}

export function createNamedFloorPlan(name: string, enabled = true): FloorPlan {
  return {
    ...defaultFloorPlan(name),
    enabled,
  }
}

export function primaryFloorPlan(plans: FloorPlan[]): FloorPlan {
  return plans.find((plan) => plan.enabled) ?? plans[0] ?? defaultFloorPlan()
}

export function areFloorPlansEnabled(plans: FloorPlan[]): boolean {
  return plans.some((plan) => plan.enabled)
}

export function enabledFloorPlans(plans: FloorPlan[]): FloorPlan[] {
  return plans.filter((plan) => plan.enabled)
}

function safeFloorImageUrl(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return ''
  try {
    const url = new URL(value.trim())
    return url.protocol === 'https:' && url.host === 'res.cloudinary.com' ? url.toString() : ''
  } catch {
    return ''
  }
}

export function getTableMapKey(table: TableInput, index: number): string {
  return table.id ?? `draft-${index}`
}

export function parseFloorPlan(value: unknown): FloorPlan {
  if (!value || typeof value !== 'object') {
    return defaultFloorPlan()
  }

  const data = value as Partial<FloorPlan> & { id?: unknown; name?: unknown }
  const parsed = parseFloorPlanFields(data)

  return {
    id: typeof data.id === 'string' && data.id.trim() ? data.id.trim() : 'default',
    name: sanitizeFloorPlanName(typeof data.name === 'string' ? data.name : 'Salón'),
    ...parsed,
  }
}

function parseFloorPlanFields(data: Partial<FloorPlan>): Omit<FloorPlan, 'id' | 'name'> {
  const tablePositions = Array.isArray(data.tablePositions)
    ? data.tablePositions
        .filter(
          (item): item is FloorPlanTablePosition =>
            typeof item === 'object'
            && item !== null
            && typeof (item as FloorPlanTablePosition).tableKey === 'string'
            && typeof (item as FloorPlanTablePosition).x === 'number'
            && typeof (item as FloorPlanTablePosition).y === 'number',
        )
        .map((item) => ({
          tableKey: item.tableKey,
          x: Math.min(96, Math.max(2, item.x)),
          y: Math.min(96, Math.max(2, item.y)),
          width: Math.min(40, Math.max(4, item.width ?? DEFAULT_TABLE_SIZE.width)),
          height: Math.min(40, Math.max(4, item.height ?? DEFAULT_TABLE_SIZE.height)),
          rotation: item.rotation ?? 0,
          variant: typeof item.variant === 'string' ? item.variant : undefined,
        }))
    : []

  const elements = Array.isArray(data.elements)
    ? data.elements
        .filter(
          (item): item is FloorPlanElement =>
            typeof item === 'object'
            && item !== null
            && typeof (item as FloorPlanElement).id === 'string'
            && typeof (item as FloorPlanElement).type === 'string'
            && FLOOR_PLAN_ELEMENT_TYPES.includes((item as FloorPlanElement).type)
            && typeof (item as FloorPlanElement).x === 'number'
            && typeof (item as FloorPlanElement).y === 'number'
            && typeof (item as FloorPlanElement).width === 'number'
            && typeof (item as FloorPlanElement).height === 'number',
        )
        .map((item) => ({
          id: item.id,
          type: item.type,
          variant: typeof item.variant === 'string' ? item.variant : undefined,
          x: Math.min(98, Math.max(0, item.x)),
          y: Math.min(98, Math.max(0, item.y)),
          width: Math.min(100, Math.max(1, item.width)),
          height: Math.min(100, Math.max(1, item.height)),
          rotation: item.rotation,
        }))
    : []

  const canvasWidth =
    typeof data.canvasWidth === 'number'
      ? Math.min(1200, Math.max(320, Math.round(data.canvasWidth)))
      : 640
  const canvasHeight =
    typeof data.canvasHeight === 'number'
      ? Math.min(900, Math.max(240, Math.round(data.canvasHeight)))
      : 480

  const floorStyle: FloorStyleId =
    typeof data.floorStyle === 'string' && FLOOR_STYLE_IDS.includes(data.floorStyle as FloorStyleId)
      ? (data.floorStyle as FloorStyleId)
      : 'wine'

  return {
    enabled: data.enabled === true,
    backgroundColor:
      typeof data.backgroundColor === 'string' ? data.backgroundColor : '#6b2424',
    // Solo imágenes de nuestro almacén: el mapa lo ven los clientes al reservar y una
    // imagen de otra web podría cambiarse o registrar quién lo abre.
    backgroundImageUrl: safeFloorImageUrl(data.backgroundImageUrl),
    floorStyle,
    canvasWidth,
    canvasHeight,
    tablePositions,
    elements,
  }
}

export function parseFloorPlans(value: unknown, legacy?: unknown): FloorPlan[] {
  if (Array.isArray(value) && value.length > 0) {
    const plans = value
      .map((item, index) => {
        const parsed = parseFloorPlan(item)
        if (typeof item === 'object' && item !== null && typeof (item as { id?: unknown }).id !== 'string') {
          return { ...parsed, id: `map-${index + 1}` }
        }
        return parsed
      })
      .slice(0, MAX_FLOOR_PLANS)

    return ensureUniqueFloorPlanIds(plans)
  }

  const legacyPlan = parseFloorPlan(legacy)
  return [{
    ...legacyPlan,
    id: legacyPlan.id || 'default',
    name: legacyPlan.name || 'Salón',
  }]
}

function ensureUniqueFloorPlanIds(plans: FloorPlan[]): FloorPlan[] {
  const used = new Set<string>()

  return plans.map((plan, index) => {
    let id = plan.id.trim() || `map-${index + 1}`
    let suffix = 2
    while (used.has(id)) {
      id = `${plan.id.trim() || 'map'}-${suffix}`
      suffix += 1
    }
    used.add(id)
    return { ...plan, id }
  })
}

export function tableBelongsToFloorPlan(
  table: TableInput,
  plan: FloorPlan,
  plans: FloorPlan[],
): boolean {
  if (table.floorPlanId) {
    return table.floorPlanId === plan.id
  }

  return plans[0]?.id === plan.id
}

export function tablesForFloorPlan(
  tables: TableInput[],
  plan: FloorPlan,
  plans: FloorPlan[],
): TableInput[] {
  return tables.filter((table) => tableBelongsToFloorPlan(table, plan, plans))
}

export function syncFloorPlanWithTables(floorPlan: FloorPlan, tables: TableInput[]): FloorPlan {
  const keys = tables.map((table, index) => getTableMapKey(table, index))
  const previous = new Map(floorPlan.tablePositions.map((item) => [item.tableKey, item]))
  const cols = Math.max(1, Math.ceil(Math.sqrt(Math.max(tables.length, 1))))

  const tablePositions = keys.map((tableKey, index) => {
    const existing = previous.get(tableKey)

    if (existing) {
      return {
        ...existing,
        width: existing.width ?? DEFAULT_TABLE_SIZE.width,
        height: existing.height ?? DEFAULT_TABLE_SIZE.height,
        rotation: existing.rotation ?? 0,
        variant: existing.variant,
      }
    }

    const row = Math.floor(index / cols)
    const col = index % cols

    return {
      tableKey,
      x: 12 + col * (76 / cols),
      y: 12 + row * (76 / cols),
      width: DEFAULT_TABLE_SIZE.width,
      height: DEFAULT_TABLE_SIZE.height,
      rotation: 0,
    }
  })

  return {
    ...floorPlan,
    tablePositions,
  }
}

export function syncAllFloorPlans(plans: FloorPlan[], tables: TableInput[]): FloorPlan[] {
  const list = plans.length > 0 ? plans : [defaultFloorPlan()]
  return list.map((plan) => syncFloorPlanWithTables(plan, tablesForFloorPlan(tables, plan, list)))
}

export function withFloorPlans(plans: FloorPlan[]): { floorPlans: FloorPlan[]; floorPlan: FloorPlan } {
  const floorPlans = plans.length > 0 ? plans : [defaultFloorPlan()]
  return {
    floorPlans,
    floorPlan: primaryFloorPlan(floorPlans),
  }
}

/** Firestore no acepta `undefined`; omitimos campos opcionales vacíos. */
export function serializeFloorPlanForFirestore(floorPlan: FloorPlan) {
  return {
    id: floorPlan.id,
    name: sanitizeFloorPlanName(floorPlan.name),
    enabled: floorPlan.enabled,
    backgroundColor: floorPlan.backgroundColor,
    backgroundImageUrl: floorPlan.backgroundImageUrl,
    floorStyle: floorPlan.floorStyle,
    canvasWidth: floorPlan.canvasWidth,
    canvasHeight: floorPlan.canvasHeight,
    tablePositions: floorPlan.tablePositions.map((item) => ({
      tableKey: item.tableKey,
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height,
      ...(item.rotation !== undefined ? { rotation: item.rotation } : {}),
      ...(item.variant ? { variant: item.variant } : {}),
    })),
    elements: floorPlan.elements.map((item) => ({
      id: item.id,
      type: item.type,
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height,
      ...(item.variant ? { variant: item.variant } : {}),
      ...(item.rotation !== undefined ? { rotation: item.rotation } : {}),
    })),
  }
}

export function serializeFloorPlansForFirestore(plans: FloorPlan[]) {
  return plans.slice(0, MAX_FLOOR_PLANS).map(serializeFloorPlanForFirestore)
}

export type EmailTemplateKind = 'received' | 'confirmation'
export type EmailHeaderStyle = 'gradient' | 'solid' | 'light'
export type EmailLayoutStyle = 'classic' | 'compact'

export interface ReservationEmailTemplate {
  subject: string
  headerEyebrow: string
  headline: string
  introMessage: string
  preDetailsMessage: string
  detailsSectionTitle: string
  closingMessage: string
  accentColor: string
  accentColorEnd: string
  headerStyle: EmailHeaderStyle
  layoutStyle: EmailLayoutStyle
  showRestaurantLogo: boolean
  showRestaurantName: boolean
  showDate: boolean
  showTime: boolean
  showPax: boolean
  showTable: boolean
  showPhone: boolean
  showLocation: boolean
  showNotes: boolean
  showWebsite: boolean
  showContactEmail: boolean
  showCancelButton: boolean
  cancelButtonLabel: string
  cancelHelpText: string
  showPromotion: boolean
  promotionTitle: string
  promotionMessage: string
  promotionCode: string
  showViewRestaurantButton: boolean
  viewRestaurantButtonLabel: string
}

export interface CompanyEmailTemplates {
  received: ReservationEmailTemplate
  confirmation: ReservationEmailTemplate
}

const SHARED_EMAIL_TEMPLATE_DEFAULTS: Omit<
  ReservationEmailTemplate,
  'headerEyebrow' | 'introMessage' | 'closingMessage'
> = {
  subject: '',
  headline: '',
  preDetailsMessage: '',
  detailsSectionTitle: 'Detalles de tu reserva',
  accentColor: '#6d28d9',
  accentColorEnd: '#9333ea',
  headerStyle: 'gradient',
  layoutStyle: 'classic',
  showRestaurantLogo: true,
  showRestaurantName: true,
  showDate: true,
  showTime: true,
  showPax: true,
  showTable: true,
  showPhone: true,
  showLocation: true,
  showNotes: true,
  showWebsite: false,
  showContactEmail: false,
  showCancelButton: false,
  cancelButtonLabel: 'Cancelar reserva',
  cancelHelpText: 'Si no puedes acudir, cancela tu reserva con el botón de abajo.',
  showPromotion: false,
  promotionTitle: 'Oferta especial',
  promotionMessage: 'Presenta este correo en el restaurante para disfrutar de nuestra promoción.',
  promotionCode: '',
  showViewRestaurantButton: false,
  viewRestaurantButtonLabel: 'Ver restaurante',
}

export const DEFAULT_RECEIVED_EMAIL_TEMPLATE: ReservationEmailTemplate = {
  ...SHARED_EMAIL_TEMPLATE_DEFAULTS,
  headerEyebrow: 'Reserva hecha',
  introMessage:
    'Hola {nombre}, tu reserva está hecha. Estos son los detalles:',
  closingMessage:
    'Te esperamos. Si al final no puedes venir, cancélala con tiempo para dejar la mesa libre.',
}

export const DEFAULT_CONFIRMATION_EMAIL_TEMPLATE: ReservationEmailTemplate = {
  ...SHARED_EMAIL_TEMPLATE_DEFAULTS,
  headerEyebrow: 'Gracias por tu visita',
  introMessage: 'Hola {nombre}, gracias por venir a {restaurante}. Estos son los datos de tu visita:',
  closingMessage: '¡Esperamos verte pronto! Si te ha gustado, deja tu reseña en Adelia.',
}

export function defaultCompanyEmailTemplates(): CompanyEmailTemplates {
  return {
    received: { ...DEFAULT_RECEIVED_EMAIL_TEMPLATE },
    confirmation: { ...DEFAULT_CONFIRMATION_EMAIL_TEMPLATE },
  }
}

export type ClientsSection =
  | 'clients-reservations'
  | 'clients-email-received'
  | 'clients-email-confirmation'
  | 'clients-promotions'
  | 'clients-reviews'

/** «standard» = Normal: sin condiciones, siempre disponible (se pide en el local). */
export type PromotionType = 'reservation_ladder' | 'time_limited' | 'attendance' | 'standard'

export type PromotionPinRotation = 'daily' | 'weekly' | 'monthly' | 'manual'

export interface PromotionPinSettings {
  code: string
  rotation: PromotionPinRotation
  nextRotationAt: Date | null
  lastRotatedAt: Date | null
  updatedAt: Date
}

export type PromotionOfferKind =
  | 'bundle'
  | 'discount'
  | 'fixed_price'
  | 'second_unit'
  | 'free_item'
  | 'custom'

export interface PromotionProductRef {
  nodeId: string
  name: string
  photoUrl: string
}

export interface PromotionOfferConfig {
  kind: PromotionOfferKind
  bundleGet: number | null
  bundlePay: number | null
  discountPercent: number | null
  fixedPriceCents: number | null
  customLabel: string
}

export interface CompanyPromotion {
  id: string
  companyId: string
  type: PromotionType
  title: string
  description: string
  photoUrl: string
  offer: PromotionOfferConfig
  productRefs: PromotionProductRef[]
  active: boolean
  requiresReservation: boolean
  requiredReservations: number | null
  minimumSpendEnabled: boolean
  minimumSpendCents: number | null
  activeFromTime: string
  activeToTime: string
  maxRedemptions: number | null
  currentRedemptions: number
  arrivalWindowMinutes: number | null
  /** Veces que cada cliente puede usarla (null = sin límite). */
  maxClaimsPerCustomer: number | null
  /** Solo en "por reservas o consumos": el premio se canjea solo dentro de activeFromTime–activeToTime. */
  claimWindowEnabled: boolean
  createdAt: Date
  updatedAt: Date
}

export interface PromotionInput {
  type: PromotionType
  title: string
  description: string
  photoUrl: string
  offer: PromotionOfferConfig
  productIds: string[]
  active: boolean
  requiresReservation: boolean
  requiredReservations: number | null
  minimumSpendEnabled: boolean
  minimumSpendCents: number | null
  activeFromTime: string
  activeToTime: string
  maxRedemptions: number | null
  arrivalWindowMinutes: number | null
  maxClaimsPerCustomer: number | null
  claimWindowEnabled: boolean
}

export const PROMOTION_TYPE_LABELS: Record<PromotionType, string> = {
  reservation_ladder: 'Por reservas o consumos',
  time_limited: 'Franja horaria',
  attendance: 'Asistencia puntual',
  standard: 'Normal',
}

export const PROMOTION_TYPE_HINTS: Record<PromotionType, string> = {
  reservation_ladder: 'Ofertas escalables: el cliente canjea primero la de menos reservas o consumos.',
  time_limited: 'Solo vale en una franja horaria: el cliente reserva dentro de ella.',
  attendance: 'El cliente debe presentarse en un plazo; si no viene, se libera el cupo.',
  standard: 'Sin condiciones: está siempre y el cliente la pide en el local.',
}

export const PROMOTION_OFFER_KIND_LABELS: Record<PromotionOfferKind, string> = {
  bundle: 'X por X (ej. 2×1)',
  discount: 'Descuento',
  fixed_price: 'Precio fijo',
  second_unit: '2ª unidad con descuento',
  free_item: 'Producto de regalo',
  custom: 'Otro / personalizado',
}

export const PROMOTION_OFFER_KIND_HINTS: Record<PromotionOfferKind, string> = {
  bundle: 'Ej.: llevas 2 y pagas 1 → se muestra como 2×1.',
  discount: 'Porcentaje de descuento sobre los productos seleccionados.',
  fixed_price: 'Precio especial total para los productos de la promo.',
  second_unit: 'Descuento en la segunda unidad (ej. 2ª al 50%).',
  free_item: 'Regalo al pedir los productos seleccionados.',
  custom: 'Título, descripción y foto libres como hasta ahora.',
}

export function defaultPromotionOffer(kind: PromotionOfferKind = 'custom'): PromotionOfferConfig {
  return {
    kind,
    bundleGet: kind === 'bundle' ? 2 : null,
    bundlePay: kind === 'bundle' ? 1 : null,
    discountPercent: kind === 'discount' || kind === 'second_unit' ? 20 : null,
    fixedPriceCents: kind === 'fixed_price' ? 1000 : null,
    customLabel: '',
  }
}

export function defaultPromotionInput(type: PromotionType): PromotionInput {
  return {
    type,
    title: '',
    description: '',
    photoUrl: '',
    offer: defaultPromotionOffer('custom'),
    productIds: [],
    active: false,
    requiresReservation: false,
    requiredReservations: null,
    minimumSpendEnabled: false,
    minimumSpendCents: null,
    // La normal no tiene franja: está siempre.
    activeFromTime: type === 'standard' ? '' : '12:00',
    activeToTime: type === 'standard' ? '' : '16:00',
    maxRedemptions: type === 'attendance' ? 10 : null,
    arrivalWindowMinutes: type === 'attendance' ? 30 : null,
    maxClaimsPerCustomer: null,
    claimWindowEnabled: false,
  }
}

export function validatePromotionInput(
  input: PromotionInput,
  existing: CompanyPromotion[],
  editingId: string | null,
): string | null {
  if (!input.title.trim()) {
    return 'El título es obligatorio.'
  }

  if (!input.description.trim()) {
    return 'La descripción es obligatoria.'
  }

  const offerError = validatePromotionOfferConfig(input.offer)
  if (offerError) {
    return offerError
  }

  if (input.type === 'reservation_ladder') {
    if (input.requiresReservation) {
      if (
        input.requiredReservations === null
        || !Number.isFinite(input.requiredReservations)
        || input.requiredReservations < 1
      ) {
        return 'Indica cuántas reservas o consumos se requieren (mínimo 1).'
      }

      if (input.active) {
        const conflict = existing.find(
          (promotion) => promotion.id !== editingId
            && promotion.active
            && promotion.type === 'reservation_ladder'
            && promotion.requiresReservation
            && promotion.requiredReservations === input.requiredReservations,
        )

        if (conflict) {
          return `Ya hay una oferta activa que requiere ${
            input.requiredReservations === 1
              ? '1 reserva o consumo'
              : `${input.requiredReservations} reservas o consumos`
          }.`
        }
      }
    } else if (
      input.requiredReservations !== null
      && Number.isFinite(input.requiredReservations)
      && input.requiredReservations < 0
    ) {
      return 'Las reservas o consumos requeridos no pueden ser negativos.'
    }
  }

  if (input.type === 'time_limited' || input.type === 'attendance' || input.claimWindowEnabled) {
    if (!input.activeFromTime || !input.activeToTime) {
      return 'Indica la franja horaria activa.'
    }
    // Antes valía cualquier texto, y «Desde» igual a «Hasta» dejaba la promo sin franja.
    if (!PROMO_TIME_PATTERN.test(input.activeFromTime) || !PROMO_TIME_PATTERN.test(input.activeToTime)) {
      return 'Indica las horas de la franja como 13:00.'
    }
    if (input.activeFromTime === input.activeToTime) {
      return 'La hora de inicio y la de fin no pueden ser la misma.'
    }
    // Asistencia puntual: las reservas se buscan dentro del mismo día.
    if (input.type === 'attendance' && input.activeFromTime > input.activeToTime) {
      return 'En asistencia puntual la franja no puede pasar de medianoche: la hora de fin tiene que ser posterior.'
    }
  }

  const wholeInRange = (value: number | null, min: number, max: number) =>
    value === null || (Number.isInteger(value) && value >= min && value <= max)
  if (!wholeInRange(input.requiredReservations, 0, 1000)) {
    return 'Las reservas o consumos necesarios tienen que ser un número entero (hasta 1.000).'
  }
  if (!wholeInRange(input.maxRedemptions, 1, 100000)) {
    return 'Las plazas tienen que ser un número entero (mínimo 1).'
  }
  if (!wholeInRange(input.maxClaimsPerCustomer, 1, 1000)) {
    return 'Los usos por cliente tienen que ser un número entero (mínimo 1).'
  }
  if (!wholeInRange(input.arrivalWindowMinutes, 1, 600)) {
    return 'El tiempo para llegar tiene que ser un número entero de minutos (hasta 600).'
  }

  if (input.type === 'attendance') {
    if (!input.maxRedemptions || input.maxRedemptions < 1) {
      return 'En asistencia puntual activa «Limitar plazas en total» e indica cuántas plazas hay (mínimo 1).'
    }

    if (!input.arrivalWindowMinutes || input.arrivalWindowMinutes < 1) {
      return 'Indica el tiempo máximo de llegada en minutos.'
    }
  }

  if (input.minimumSpendEnabled) {
    if (
      input.minimumSpendCents === null
      || !Number.isInteger(input.minimumSpendCents)
      || input.minimumSpendCents < 0
      || input.minimumSpendCents > 10_000_00
    ) {
      return 'Indica un gasto mínimo válido (entre 0 y 10.000 €).'
    }
  }

  return null
}

/** Hora de una franja de promo (HH:MM, de 00:00 a 23:59). */
export const PROMO_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

export function validatePromotionOfferConfig(offer: PromotionOfferConfig): string | null {
  switch (offer.kind) {
    case 'bundle': {
      if (!offer.bundleGet || offer.bundleGet < 2) {
        return 'Indica cuántas unidades lleva el cliente (mínimo 2).'
      }
      if (!offer.bundlePay || offer.bundlePay < 1 || offer.bundlePay >= offer.bundleGet) {
        return 'Indica cuántas unidades paga (debe ser menor que las que lleva).'
      }
      return null
    }
    case 'discount':
    case 'second_unit': {
      if (
        offer.discountPercent === null
        || !Number.isFinite(offer.discountPercent)
        || offer.discountPercent < 1
        || offer.discountPercent > 100
      ) {
        return 'Indica un descuento entre 1 y 100%.'
      }
      return null
    }
    case 'fixed_price': {
      if (!offer.fixedPriceCents || offer.fixedPriceCents < 1) {
        return 'Indica un precio fijo válido.'
      }
      return null
    }
    case 'free_item':
      return null
    case 'custom':
      // Sin etiqueta el cliente veía «Personalizada» como premio.
      if (!offer.customLabel.trim()) {
        return 'Escribe la etiqueta destacada (por ejemplo «Café gratis» o «-20%»): es lo que ve el cliente.'
      }
      if (offer.customLabel.trim().length > 40) {
        return 'La etiqueta destacada es muy larga (máximo 40 letras).'
      }
      return null
    default:
      return 'Elige el tipo de oferta.'
  }
}

export type MenuLayout = 'list' | 'grid'

export type MenuNodeType = 'family' | 'product'

export interface MenuCategoryAvailability {
  enabled: boolean
  start: string
  end: string
}

export interface MenuTemplateConfig {
  templateId: string
  backgroundColor: string
  backgroundImageUrl: string
  backgroundImageOpacity: number
  fontFamily: string
  titleColor: string
  textColor: string
  accentColor: string
  familyColor: string
  subfamilyColor: string
  priceColor: string
  layout: MenuLayout
  showPhotos: boolean
  showAllergens: boolean
  showDescriptions: boolean
  /** Texto corto bajo el nombre de la carta (p. ej. «Cocina de mercado»). */
  tagline?: string
  /** Barra fija con las categorías para saltar entre ellas. */
  showCategoryNav?: boolean
  /** Buscador y filtro «sin alérgenos» para el cliente. */
  showSearch?: boolean
  /** Aspecto de los platos: con fondo suave, solo con borde o sin caja. */
  cardStyle?: MenuCardStyle
  /** Espaciado: cómodo o compacto. */
  density?: MenuDensity
  /** Cabecera de la carta centrada o alineada a la izquierda. */
  headerAlign?: 'left' | 'center'
  /** Forma de las fotos en la vista de lista. */
  photoShape?: MenuPhotoShape
}

export type MenuCardStyle = 'soft' | 'outline' | 'plain'
export type MenuDensity = 'comfortable' | 'compact'
export type MenuPhotoShape = 'rounded' | 'square' | 'circle'

/**
 * Tarifa: misma carta con otros precios ciertos días, horas o fechas (fin de semana,
 * noche, festivos…). Si coinciden varias, manda la primera de la lista.
 */
export interface MenuPriceRule {
  id: string
  label: string
  /** 1 = lunes … 7 = domingo. */
  days: number[]
  /** Fechas sueltas «AAAA-MM-DD» (festivos, eventos). */
  dates: string[]
  allDay: boolean
  start: string
  end: string
}

export interface MenuBoard {
  id: string
  companyId: string
  name: string
  active: boolean
  sortOrder: number
  template: MenuTemplateConfig
  pdfUrl: string
  pdfFileName: string
  pdfPages: number
  priceRules: MenuPriceRule[]
  createdAt: Date
  updatedAt: Date
}

export interface MenuBoardInput {
  name: string
  active: boolean
  sortOrder: number
  template: MenuTemplateConfig
  pdfUrl?: string
  pdfFileName?: string
  pdfPages?: number
  priceRules?: MenuPriceRule[]
}

export function hasMenuPdf(board: Pick<MenuBoard, 'pdfUrl'> | null | undefined): boolean {
  return Boolean(board?.pdfUrl?.trim())
}

export interface MenuNode {
  id: string
  companyId: string
  boardId: string
  nodeType: MenuNodeType
  parentId: string | null
  sortOrder: number
  name: string
  description: string
  allergens: string[]
  priceCents: number | null
  /** Precio en cada tarifa de la carta (id de tarifa → céntimos; si falta, el normal). */
  altPrices: Record<string, number>
  priceCurrency: string
  photoUrl: string
  active: boolean
  availability: MenuCategoryAvailability
  createdAt: Date
  updatedAt: Date
}

export interface MenuNodeInput {
  boardId: string
  nodeType: MenuNodeType
  parentId: string | null
  sortOrder: number
  name: string
  description: string
  allergens: string[]
  priceCents: number | null
  altPrices?: Record<string, number>
  priceCurrency: string
  photoUrl: string
  active: boolean
  availability: MenuCategoryAvailability
}

export function defaultMenuNodeInput(
  boardId: string,
  nodeType: MenuNodeType,
  parentId: string | null,
  sortOrder: number,
): MenuNodeInput {
  return {
    boardId,
    nodeType,
    parentId,
    sortOrder,
    name: '',
    description: '',
    allergens: [],
    priceCents: null,
    priceCurrency: 'EUR',
    photoUrl: '',
    active: true,
    availability: { enabled: false, start: '13:00', end: '16:00' },
  }
}

export type SettingsSection =
  | 'contact'
  | 'profile'
  | 'reservation-settings'
  | 'tables'
  | 'menu'
  | 'plan'

export type CompanySettingsSection = Exclude<SettingsSection, 'menu' | 'plan'>

export type ReportsSection =
  | 'reports-reservations'
  | 'reports-clients'
  | 'reports-products'
  | 'reports-reviews'
  | 'reports-app'

export type CompiteSection = 'compite-notifications' | 'compite-missions' | 'compite-ranking' | 'compite-profile'

/** Ajustes del panel: cuenta, plan y pagos, y apariencia. */
export type AccountSection = 'account' | 'alerts' | 'plan' | 'appearance'

export type CompanyTab = 'home' | 'reservations' | ClientsSection | ReportsSection | CompiteSection | 'help' | SettingsSection | AccountSection

export const CLIENTS_SECTIONS: { id: ClientsSection; label: string; hint: string }[] = [
  // «Mis clientes», no «Reservas»: se confundía con la pantalla de Reservas de arriba.
  { id: 'clients-reservations', label: 'Mis clientes', hint: 'Quién viene y cuándo' },
  { id: 'clients-promotions', label: 'Promociones', hint: 'Ofertas para tus clientes' },
  { id: 'clients-reviews', label: 'Reseñas', hint: 'Lo que opinan de ti' },
  { id: 'clients-email-received', label: 'Correo al reservar', hint: 'Lo que recibe al reservar' },
  { id: 'clients-email-confirmation', label: 'Correo tras visita', hint: 'Lo que recibe después' },
]

export const REPORTS_SECTIONS: { id: ReportsSection; label: string; hint: string }[] = [
  { id: 'reports-reservations', label: 'Reservas', hint: 'KPIs, gráficos y listado' },
  { id: 'reports-clients', label: 'Clientes', hint: 'Informes de clientes' },
  { id: 'reports-products', label: 'Productos', hint: 'Consumo verificado en promos' },
  { id: 'reports-reviews', label: 'Reseñas', hint: 'Puntuación, estrellas y Adelinas' },
  { id: 'reports-app', label: 'App', hint: 'Visitas, cartas y promos' },
]

export const COMPITE_SECTIONS: { id: CompiteSection; label: string; hint: string }[] = [
  { id: 'compite-ranking', label: 'Arena', hint: 'Tu liga del mes, rivales y podio' },
  { id: 'compite-profile', label: 'Perfil competidor', hint: 'Tu marco y tu vitrina' },
  { id: 'compite-missions', label: 'Retos', hint: 'Semana, mes, cofre y logros' },
  { id: 'compite-notifications', label: 'Notificaciones', hint: 'Reservas, misiones y puntuación' },
]

export const SETTINGS_SECTIONS: { id: SettingsSection; label: string; hint: string }[] = [
  { id: 'contact', label: 'Contacto', hint: 'Datos y logo' },
  { id: 'profile', label: 'Perfil', hint: 'Ubicación, servicios y estilo' },
  { id: 'reservation-settings', label: 'Reservas y horario', hint: 'Modo, duración y días' },
  { id: 'tables', label: 'Mesas', hint: 'Capacidad y mapa' },
  { id: 'menu', label: 'Carta', hint: 'Productos, diseño y PDF' },
]

export const ACCOUNT_SECTIONS: { id: AccountSection; label: string; hint: string }[] = [
  { id: 'account', label: 'Cuenta', hint: 'Acceso, contraseña y sesiones' },
  { id: 'alerts', label: 'Avisos', hint: 'Reservas en tu móvil y correo' },
  { id: 'plan', label: 'Plan y pagos', hint: 'Plan, método de pago, facturas y baja' },
  { id: 'appearance', label: 'Apariencia', hint: 'Modo oscuro y tamaño de letra' },
]

export function isAccountTab(tab: CompanyTab): tab is AccountSection {
  return tab === 'account' || tab === 'alerts' || tab === 'plan' || tab === 'appearance'
}

export function isClientsTab(tab: CompanyTab): tab is ClientsSection {
  return tab === 'clients-reservations'
    || tab === 'clients-promotions'
    || tab === 'clients-reviews'
    || tab === 'clients-email-received'
    || tab === 'clients-email-confirmation'
}

export function isReportsTab(tab: CompanyTab): tab is ReportsSection {
  return tab === 'reports-reservations'
    || tab === 'reports-clients'
    || tab === 'reports-products'
    || tab === 'reports-reviews'
    || tab === 'reports-app'
}

export function isCompiteTab(tab: CompanyTab): tab is CompiteSection {
  return tab === 'compite-notifications'
    || tab === 'compite-missions'
    || tab === 'compite-ranking'
    || tab === 'compite-profile'
}

export function isSettingsTab(tab: CompanyTab): tab is SettingsSection {
  return tab !== 'home'
    && tab !== 'reservations'
    && !isClientsTab(tab)
    && !isReportsTab(tab)
    && !isCompiteTab(tab)
    && !isAccountTab(tab)
    && tab !== 'help'
}

export function isSettingsEditorTab(tab: CompanyTab): tab is CompanySettingsSection {
  return tab === 'contact'
    || tab === 'profile'
    || tab === 'reservation-settings'
    || tab === 'tables'
}

export const SCHEDULE_DAY_KEYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const

export const SCHEDULE_DAY_LABELS: Record<(typeof SCHEDULE_DAY_KEYS)[number], string> = {
  monday: 'Lunes',
  tuesday: 'Martes',
  wednesday: 'Miércoles',
  thursday: 'Jueves',
  friday: 'Viernes',
  saturday: 'Sábado',
  sunday: 'Domingo',
}

export function defaultTurns(): ServiceTurn[] {
  return [
    { name: 'Comida', start: '13:00', end: '16:00' },
    { name: 'Cena', start: '20:00', end: '23:00' },
  ]
}

export type QrLogoMode = 'adelia' | 'restaurant' | 'none'

export type QrBrandingKind = 'booking' | 'menu' | 'promotion'

export interface QrBrandingConfig {
  logoMode: QrLogoMode
  title: string
  subtitle: string
  showTitle: boolean
  showSubtitle: boolean
  darkColor: string
}

export interface CompanyQrBranding {
  booking: QrBrandingConfig
  menu: QrBrandingConfig
  promotion: QrBrandingConfig
}
