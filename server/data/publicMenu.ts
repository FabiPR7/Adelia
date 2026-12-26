import { adminDb } from '../firebase-admin.ts'
import { activePriceRule, normalizeAltPrices, normalizeMenuPriceRules } from '../../src/utils/menuBulkEdit.ts'
import type { MenuPriceRule } from '../../src/types/company.ts'
import {
  parseStoredPlanId,
  planAllowsMenuGrid,
  planAllowsMenuPdf,
  planMaxMenus,
  type StoredPlanId,
} from '../company/planLimits.ts'

const BOARD_LIMIT = 12
// Antes 200: en una carta grande se perdían productos (y no siempre los mismos).
// Es el mismo tope que deja guardar el panel.
const NODE_LIMIT = 1000

export interface PublicMenuBoardPayload {
  id: string
  companyId: string
  name: string
  active: boolean
  sortOrder: number
  template: Record<string, unknown>
  pdfUrl: string
  pdfFileName: string
  pdfPages: number
  priceRules: MenuPriceRule[]
  /** Tarifa que se está cobrando ahora (p. ej. «Fin de semana»), o null si la normal. */
  activePriceRule?: { id: string; label: string } | null
}

export interface PublicMenuNodePayload {
  id: string
  companyId: string
  boardId: string
  nodeType: 'product' | 'family'
  parentId: string | null
  sortOrder: number
  name: string
  description: string
  allergens: string[]
  priceCents: number | null
  altPrices: Record<string, number>
  priceCurrency: string
  photoUrl: string
  active: boolean
  availability: unknown
}

function clampBoardForPlan(board: PublicMenuBoardPayload, planId: StoredPlanId): PublicMenuBoardPayload {
  const template = { ...board.template }
  if (!planAllowsMenuGrid(planId) && template.layout === 'grid') {
    template.layout = 'list'
  }
  return {
    ...board,
    pdfUrl: planAllowsMenuPdf(planId) ? board.pdfUrl : '',
    pdfFileName: planAllowsMenuPdf(planId) ? board.pdfFileName : '',
    pdfPages: planAllowsMenuPdf(planId) ? board.pdfPages : 0,
    template,
  }
}

function mapBoard(id: string, companyId: string, data: FirebaseFirestore.DocumentData): PublicMenuBoardPayload {
  const template = data.template && typeof data.template === 'object'
    ? { ...(data.template as Record<string, unknown>) }
    : {}
  return {
    id,
    companyId,
    name: typeof data.name === 'string' ? data.name : '',
    active: data.active !== false,
    sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 0,
    template,
    pdfUrl: typeof data.pdfUrl === 'string' ? data.pdfUrl : '',
    pdfFileName: typeof data.pdfFileName === 'string' ? data.pdfFileName : '',
    pdfPages: typeof data.pdfPages === 'number' && data.pdfPages > 0 ? data.pdfPages : 0,
    priceRules: normalizeMenuPriceRules(data.priceRules),
  }
}

function mapNode(id: string, companyId: string, data: FirebaseFirestore.DocumentData): PublicMenuNodePayload {
  return {
    id,
    companyId,
    boardId: typeof data.boardId === 'string' ? data.boardId : '',
    nodeType: data.nodeType === 'product' ? 'product' : 'family',
    parentId: typeof data.parentId === 'string' ? data.parentId : null,
    sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 0,
    name: typeof data.name === 'string' ? data.name : '',
    description: typeof data.description === 'string' ? data.description : '',
    allergens: Array.isArray(data.allergens)
      ? data.allergens.filter((item): item is string => typeof item === 'string').slice(0, 40)
      : [],
    priceCents: typeof data.priceCents === 'number' ? data.priceCents : null,
    altPrices: normalizeAltPrices(data.altPrices),
    priceCurrency: typeof data.priceCurrency === 'string' && data.priceCurrency.trim()
      ? data.priceCurrency.trim().toUpperCase()
      : 'EUR',
    photoUrl: typeof data.photoUrl === 'string' ? data.photoUrl : '',
    active: data.active !== false,
    availability: data.availability ?? null,
  }
}

type PublicMenu = { boards: PublicMenuBoardPayload[]; nodes: PublicMenuNodePayload[] }

/**
 * Una carta son hasta ~200 lecturas. Se guarda 60 s en memoria por restaurante
 * (la CDN no comparte caché entre nodos) y una carta concreta se sirve desde la
 * completa si ya está guardada. Las peticiones simultáneas comparten la lectura.
 */
const MENU_MEMO_MS = 60_000
const MENU_MEMO_MAX = 200
const menuMemo = new Map<string, { at: number; menu: Promise<PublicMenu> }>()

function memoGet(key: string): Promise<PublicMenu> | null {
  const hit = menuMemo.get(key)
  return hit && Date.now() - hit.at < MENU_MEMO_MS ? hit.menu : null
}

function memoSet(key: string, menu: Promise<PublicMenu>): Promise<PublicMenu> {
  menu.catch(() => menuMemo.delete(key))
  if (menuMemo.size >= MENU_MEMO_MAX) {
    const oldest = menuMemo.keys().next().value
    if (oldest !== undefined) menuMemo.delete(oldest)
  }
  menuMemo.set(key, { at: Date.now(), menu })
  return menu
}

/** El dueño ha cambiado su carta: que la vea al momento en esta instancia. */
export function forgetPublicCompanyMenu(companyId: string): void {
  for (const key of [...menuMemo.keys()]) {
    if (key.startsWith(companyId + '|')) menuMemo.delete(key)
  }
}

/**
 * Carta con el precio que toca ahora: si una tarifa de la carta está activa (fin de
 * semana, noche, festivo…), cada plato lleva su precio de esa tarifa (o el normal si no
 * tiene). Así la web y la app enseñan el precio correcto sin saber nada de tarifas.
 */
export function withCurrentPrices(menu: PublicMenu, at: Date = new Date()): PublicMenu {
  const activeByBoard = new Map<string, MenuPriceRule>()
  for (const board of menu.boards) {
    const rule = activePriceRule(board.priceRules, at)
    if (rule) activeByBoard.set(board.id, rule)
  }
  return {
    boards: menu.boards.map((board) => {
      const rule = activeByBoard.get(board.id)
      return { ...board, activePriceRule: rule ? { id: rule.id, label: rule.label } : null }
    }),
    nodes: activeByBoard.size === 0
      ? menu.nodes
      : menu.nodes.map((node) => {
        const ruleId = activeByBoard.get(node.boardId)?.id
        const price = ruleId ? node.altPrices?.[ruleId] : undefined
        return price === undefined ? node : { ...node, priceCents: price }
      }),
  }
}

export async function listPublicCompanyMenu(
  companyId: string,
  boardId?: string,
  options: { boardsOnly?: boolean } = {},
): Promise<PublicMenu> {
  return withCurrentPrices(await listStoredPublicCompanyMenu(companyId, boardId, options))
}

/** Carta guardada con el precio normal (la búsqueda guarda este, no el de la hora en que se lee). */
export async function listStoredPublicCompanyMenu(
  companyId: string,
  boardId?: string,
  options: { boardsOnly?: boolean } = {},
): Promise<PublicMenu> {
  const full = memoGet(companyId + '|')
  if (full) {
    const menu = await full
    if (options.boardsOnly) return { boards: menu.boards, nodes: [] }
    if (!boardId) return menu
    if (!menu.boards.some((board) => board.id === boardId)) return { boards: menu.boards, nodes: [] }
    return { boards: menu.boards, nodes: menu.nodes.filter((node) => node.boardId === boardId) }
  }
  const key = companyId + '|' + (options.boardsOnly ? '#boards' : boardId ?? '')
  return memoGet(key) ?? memoSet(key, readPublicCompanyMenu(companyId, boardId, options.boardsOnly === true))
}

async function readPublicCompanyMenu(
  companyId: string,
  boardId: string | undefined,
  boardsOnly: boolean,
): Promise<PublicMenu> {
  const companySnap = await adminDb.collection('companies').doc(companyId).get()
  if (!companySnap.exists || companySnap.data()?.deactivated === true) {
    return { boards: [], nodes: [] }
  }

  const planId = parseStoredPlanId(companySnap.data()?.planId)
  const maxMenus = planMaxMenus(planId)

  const boardsSnap = await adminDb
    .collection('companies')
    .doc(companyId)
    .collection('menuBoards')
    .where('active', '==', true)
    .limit(BOARD_LIMIT)
    .get()

  let boards = boardsSnap.docs
    .map((docSnap) => clampBoardForPlan(mapBoard(docSnap.id, companyId, docSnap.data()), planId))
    .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name, 'es'))

  if (maxMenus != null) {
    boards = boards.slice(0, maxMenus)
  }

  // Una carta sin ningún plato no se enseña al cliente (antes salía «Vinos» y
  // al abrirla: «Esta carta aún no tiene platos»). Una lectura por carta.
  // Si tiene PDF sí se enseña: el PDF es la carta.
  const nodesRef = adminDb.collection('companies').doc(companyId).collection('menuNodes')
  const hasProducts = await Promise.all(boards.map(async (board) => {
    if (board.pdfUrl.trim()) return true
    try {
      const snap = await nodesRef
        .where('boardId', '==', board.id)
        .where('active', '==', true)
        .where('nodeType', '==', 'product')
        .limit(1)
        .get()
      return !snap.empty
    } catch {
      return true
    }
  }))
  boards = boards.filter((_, index) => hasProducts[index])

  if (boardsOnly) return { boards, nodes: [] }

  const allowedBoardIds = new Set(boards.map((board) => board.id))
  // Una carta que no existe o está oculta: antes se leían todos los platos para nada.
  if (boardId && !allowedBoardIds.has(boardId)) return { boards, nodes: [] }
  let nodesQuery: FirebaseFirestore.Query = nodesRef.where('active', '==', true)
  if (boardId && allowedBoardIds.has(boardId)) {
    nodesQuery = nodesQuery.where('boardId', '==', boardId)
  }
  const nodesSnap = await nodesQuery.limit(NODE_LIMIT).get()

  const nodes = withoutHiddenSections(
    nodesSnap.docs
      .map((docSnap) => mapNode(docSnap.id, companyId, docSnap.data()))
      .filter((node) => allowedBoardIds.has(node.boardId) && (!boardId || node.boardId === boardId)),
  ).sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name, 'es'))

  return { boards, nodes }
}

/**
 * Si el local oculta una sección («Postres»), sus platos y subsecciones tampoco se ven.
 * Antes, como la sección no llegaba, sus platos salían sueltos al final de la carta.
 */
export function withoutHiddenSections(nodes: PublicMenuNodePayload[]): PublicMenuNodePayload[] {
  let kept = nodes
  for (;;) {
    const ids = new Set(kept.map((node) => node.id))
    const next = kept.filter((node) => !node.parentId || ids.has(node.parentId))
    if (next.length === kept.length) return next
    kept = next
  }
}
