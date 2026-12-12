// Copiar una familia (con sus subfamilias y platos) o una carta entera, para no
// empezar desde cero. Devuelve los apartados nuevos, listos para darlos de alta juntos.
import type { MenuNode, MenuNodeInput } from '../types/company'

export interface MenuCopyOptions {
  /** Carta donde quedan las copias. */
  boardId: string
  /** Familia de la que cuelgan las copias de arriba (null = en la raíz de la carta). */
  parentId: string | null
  /** Orden de la primera copia de arriba; las siguientes van detrás. */
  firstSortOrder: number
  /** Tarifas de la carta de destino: los precios de otras tarifas no se copian. */
  ruleIds: Set<string>
  /** Nombre de las copias de arriba (p. ej. «Entrantes (copia)»). Los de dentro se quedan igual. */
  rootName?: (node: MenuNode) => string
  newId: () => string
}

export type MenuNodeCopy = MenuNodeInput & { id: string }

export function copyMenuNodes(allNodes: MenuNode[], rootIds: string[], options: MenuCopyOptions): MenuNodeCopy[] {
  const byParent = new Map<string, MenuNode[]>()
  for (const node of allNodes) {
    if (!node.parentId) continue
    const siblings = byParent.get(node.parentId) ?? []
    siblings.push(node)
    byParent.set(node.parentId, siblings)
  }
  const byId = new Map(allNodes.map((node) => [node.id, node]))
  const out: MenuNodeCopy[] = []

  const copyOne = (node: MenuNode, parentId: string | null, sortOrder: number, name: string) => {
    const id = options.newId()
    out.push({
      id,
      boardId: options.boardId,
      nodeType: node.nodeType,
      parentId,
      sortOrder,
      name,
      description: node.description,
      allergens: [...node.allergens],
      priceCents: node.priceCents,
      altPrices: Object.fromEntries(Object.entries(node.altPrices ?? {}).filter(([ruleId]) => options.ruleIds.has(ruleId))),
      priceCurrency: node.priceCurrency,
      photoUrl: node.photoUrl,
      active: node.active,
      availability: { ...node.availability },
    })
    const children = [...(byParent.get(node.id) ?? [])].sort((left, right) => left.sortOrder - right.sortOrder)
    children.forEach((child) => copyOne(child, id, child.sortOrder, child.name))
  }

  rootIds
    .map((id) => byId.get(id))
    .filter((node): node is MenuNode => Boolean(node))
    .sort((left, right) => left.sortOrder - right.sortOrder)
    .forEach((node, index) => copyOne(node, options.parentId, options.firstSortOrder + index, options.rootName?.(node) ?? node.name))

  return out
}

/** «Entrantes (copia)», «Entrantes (copia 2)»… sin repetir nombres que ya existen. */
export function copyName(name: string, takenNames: Iterable<string>): string {
  const taken = new Set([...takenNames].map((item) => item.trim().toLowerCase()))
  const base = `${name.trim()} (copia)`
  if (!taken.has(base.toLowerCase())) return base
  for (let index = 2; index < 100; index += 1) {
    const candidate = `${name.trim()} (copia ${index})`
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
  return base
}
