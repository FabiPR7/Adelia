/**
 * Base de datos de mentira, en memoria, para probar rutas del servidor sin tocar
 * Firestore. Cubre lo que usan esas rutas: documentos, subcolecciones, consultas
 * simples (==, array-contains, >=, <), transacciones y los valores especiales
 * (fecha del servidor, borrar campo, sumar).
 */
type Doc = Record<string, unknown>

export class FakeTimestamp {
  constructor(readonly ms: number) {}
  static fromDate(date: Date) { return new FakeTimestamp(date.getTime()) }
  static fromMillis(ms: number) { return new FakeTimestamp(ms) }
  static now() { return new FakeTimestamp(Date.now()) }
  toMillis() { return this.ms }
  toDate() { return new Date(this.ms) }
}

const SERVER_TIME = Symbol('serverTimestamp')
const DELETE = Symbol('delete')
class Increment { constructor(readonly by: number) {} }

export const FakeFieldValue = {
  serverTimestamp: () => SERVER_TIME,
  delete: () => DELETE,
  increment: (by: number) => new Increment(by),
}

function isPlainObject(value: unknown): value is Doc {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
    && !(value instanceof FakeTimestamp) && !(value instanceof Date) && !(value instanceof Increment)
}

function resolve(value: unknown, previous: unknown): unknown {
  if (value === SERVER_TIME) return new FakeTimestamp(Date.now())
  if (value instanceof Increment) return (typeof previous === 'number' ? previous : 0) + value.by
  if (isPlainObject(value)) {
    const out: Doc = {}
    for (const [key, item] of Object.entries(value)) {
      if (item === DELETE) continue
      out[key] = resolve(item, isPlainObject(previous) ? previous[key] : undefined)
    }
    return out
  }
  return value
}

function deepMerge(base: Doc, patch: Doc): Doc {
  const out: Doc = { ...base }
  for (const [key, value] of Object.entries(patch)) {
    if (value === DELETE) { delete out[key]; continue }
    if (isPlainObject(value) && isPlainObject(out[key])) out[key] = deepMerge(out[key] as Doc, value)
    else out[key] = resolve(value, out[key])
  }
  return out
}

function applyUpdate(base: Doc, patch: Doc): Doc {
  const out: Doc = { ...base }
  for (const [key, value] of Object.entries(patch)) {
    const parts = key.split('.')
    let target = out
    for (const part of parts.slice(0, -1)) {
      target[part] = isPlainObject(target[part]) ? { ...(target[part] as Doc) } : {}
      target = target[part] as Doc
    }
    const last = parts[parts.length - 1]
    if (value === DELETE) delete target[last]
    else target[last] = resolve(value, target[last])
  }
  return out
}

/** Copia profunda que conserva las fechas (como hace Firestore al leer). */
function clone(value: unknown): unknown {
  if (value instanceof FakeTimestamp) return new FakeTimestamp(value.ms)
  if (value instanceof Date) return new Date(value.getTime())
  if (Array.isArray(value)) return value.map(clone)
  if (isPlainObject(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clone(item)]))
  return value
}

function readPath(doc: Doc, field: string): unknown {
  if (field === '__name__') return undefined
  return field.split('.').reduce<unknown>((value, part) => (isPlainObject(value) ? value[part] : undefined), doc)
}

function compare(a: unknown, b: unknown): number {
  const norm = (value: unknown) => (value instanceof FakeTimestamp ? value.ms : value instanceof Date ? value.getTime() : value)
  const x = norm(a) as number | string
  const y = norm(b) as number | string
  return x < y ? -1 : x > y ? 1 : 0
}

export function createFakeFirestore() {
  const store = new Map<string, Doc>()
  let autoId = 0

  function snapshot(path: string) {
    const data = store.get(path)
    return {
      id: path.split('/').pop() ?? '',
      exists: data !== undefined,
      data: () => (data === undefined ? undefined : clone(data) as Doc),
      ref: docRef(path),
    }
  }

  function docRef(path: string): any {
    return {
      id: path.split('/').pop(),
      path,
      get: async () => snapshot(path),
      set: async (data: Doc, options?: { merge?: boolean }) => {
        store.set(path, options?.merge ? deepMerge(store.get(path) ?? {}, data) : (resolve(data, undefined) as Doc))
      },
      update: async (data: Doc) => {
        if (!store.has(path)) throw Object.assign(new Error(`No existe ${path}`), { code: 5 })
        store.set(path, applyUpdate(store.get(path)!, data))
      },
      create: async (data: Doc) => {
        if (store.has(path)) throw Object.assign(new Error('already exists'), { code: 6 })
        store.set(path, resolve(data, undefined) as Doc)
      },
      delete: async () => { store.delete(path) },
      collection: (name: string) => collectionRef(`${path}/${name}`),
    }
  }

  type Filter = { field: string; op: string; value: unknown }
  function query(path: string, filters: Filter[] = [], max = Infinity, order: Array<[string, string]> = [], after: string | null = null): any {
    const run = () => {
      let docs = [...store.keys()]
        .filter((key) => key.startsWith(`${path}/`) && !key.slice(path.length + 1).includes('/'))
        .filter((key) => filters.every(({ field, op, value }) => {
          const current = readPath(store.get(key)!, field)
          if (op === '==') return current === value
          if (op === 'in') return Array.isArray(value) && value.includes(current)
          if (op === 'array-contains') return Array.isArray(current) && current.includes(value)
          if (op === '>=') return current !== undefined && compare(current, value) >= 0
          if (op === '>') return current !== undefined && compare(current, value) > 0
          if (op === '<=') return current !== undefined && compare(current, value) <= 0
          if (op === '!=') return current !== undefined && current !== value
          if (op === '<') return current !== undefined && compare(current, value) < 0
          throw new Error(`Operador no soportado en la prueba: ${op}`)
        }))
      docs.sort((a, b) => {
        for (const [field, direction] of order) {
          const result = field === '__name__' ? compare(a, b) : compare(readPath(store.get(a)!, field), readPath(store.get(b)!, field))
          if (result !== 0) return direction === 'desc' ? -result : result
        }
        return compare(a, b)
      })
      if (after) docs = docs.slice(docs.indexOf(after) + 1)
      return docs.slice(0, max).map((key) => snapshot(key))
    }
    return {
      where: (field: string, op: string, value: unknown) => query(path, [...filters, { field, op, value }], max, order, after),
      orderBy: (field: string, direction = 'asc') => query(path, filters, max, [...order, [field, direction]], after),
      select: () => query(path, filters, max, order, after),
      limit: (count: number) => query(path, filters, count, order, after),
      startAfter: (snap: { ref: { path: string } }) => query(path, filters, max, order, snap.ref.path),
      count: () => ({ get: async () => ({ data: () => ({ count: run().length }) }) }),
      get: async () => {
        const docs = run()
        return { docs, size: docs.length, empty: docs.length === 0 }
      },
    }
  }

  function collectionRef(path: string): any {
    return { ...query(path), doc: (id = `auto${++autoId}`) => docRef(`${path}/${id}`) }
  }

  const db = {
    collection: (name: string) => collectionRef(name),
    getAll: async (...refs: Array<{ path: string }>) => refs.map((ref) => snapshot(ref.path)),
    batch: () => {
      const writes: Array<() => Promise<void>> = []
      const batch = {
        set: (ref: any, data: Doc, options?: { merge?: boolean }) => { writes.push(() => ref.set(data, options)); return batch },
        update: (ref: any, data: Doc) => { writes.push(() => ref.update(data)); return batch },
        delete: (ref: any) => { writes.push(() => ref.delete()); return batch },
        commit: async () => { for (const write of writes) await write() },
      }
      return batch
    },
    runTransaction: async <T>(fn: (transaction: any) => Promise<T>): Promise<T> => {
      const writes: Array<() => Promise<void>> = []
      const transaction = {
        get: async (ref: { get: () => Promise<unknown> }) => ref.get(),
        set: (ref: any, data: Doc, options?: { merge?: boolean }) => { writes.push(() => ref.set(data, options)) },
        update: (ref: any, data: Doc) => { writes.push(() => ref.update(data)) },
        create: (ref: any, data: Doc) => { writes.push(() => ref.create(data)) },
        delete: (ref: any) => { writes.push(() => ref.delete()) },
      }
      const result = await fn(transaction)
      for (const write of writes) await write()
      return result
    },
  }

  return { db, store }
}
