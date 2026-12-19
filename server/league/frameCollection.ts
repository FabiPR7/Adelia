/**
 * Colección de marcos de cada local: los que ha ganado (con su reto) o le hemos
 * regalado. Al ganarlo o recibirlo queda «por reclamar» y le llega un aviso;
 * cuando lo reclama, es suyo para siempre y puede ponérselo.
 *
 * Se guarda en companyGamification/{id}.frameCollection:
 *   { [frameId]: { earnedAt, claimedAt, source: 'challenge' | 'gift', note? } }
 */
import { companyGamificationRef, createCompanyNotification } from '../notifications/companyNotifications.ts'
import { isCardFrameId, isSeasonFrame, seasonFrameActive, type CardFrameId } from './cardFrames.ts'
import { frameChallengeProgress, type FrameContext, type FrameHistory, type FrameProgress } from './frameChallenges.ts'

export interface FrameRecord {
  earnedAt: number
  claimedAt: number | null
  source: 'challenge' | 'gift'
  note?: string
}

export type FrameCollection = Partial<Record<CardFrameId, FrameRecord>>

/** Marcos automáticos (no se coleccionan): los de nivel y el de campeón. */
const AUTO_FRAMES = new Set<CardFrameId>(['bronze', 'silver', 'gold', 'diamond', 'champion'])

/** Regalo de bienvenida: todos los locales lo reciben para estrenar la colección. */
export const WELCOME_GIFT: CardFrameId = 'wood'
const WELCOME_NOTE = 'Regalo de bienvenida a Compite'

export function readFrameCollection(raw: unknown): FrameCollection {
  if (!raw || typeof raw !== 'object') return {}
  const out: FrameCollection = {}
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!isCardFrameId(id) || AUTO_FRAMES.has(id) || !value || typeof value !== 'object') continue
    const record = value as Record<string, unknown>
    out[id] = {
      earnedAt: Number(record.earnedAt) || 0,
      claimedAt: typeof record.claimedAt === 'number' ? record.claimedAt : null,
      source: record.source === 'gift' ? 'gift' : 'challenge',
      ...(typeof record.note === 'string' && record.note ? { note: record.note } : {}),
    }
  }
  return out
}

/** Marcos que puede ponerse: los de nivel por su nivel, el de campeón si lo es y los reclamados. */
export function wearableFrames(input: { level: number; champion: boolean; collection: FrameCollection }): CardFrameId[] {
  const out: CardFrameId[] = []
  if (input.level >= 2) out.push('bronze')
  if (input.level >= 4) out.push('silver')
  if (input.level >= 7) out.push('gold')
  if (input.level >= 9) out.push('diamond')
  if (input.champion) out.push('champion')
  for (const [id, record] of Object.entries(input.collection) as Array<[CardFrameId, FrameRecord]>) {
    if (record.claimedAt) out.push(id)
  }
  return out
}

/** Lo que ve el local en «Premios» por cada marco de colección. */
export interface FrameStatusView {
  id: CardFrameId
  status: 'owned' | 'claimable' | 'locked'
  source: 'challenge' | 'gift' | null
  note: string | null
  goals: FrameProgress['goals']
  season: string | null
  /** De temporada: si ahora es su temporada (para ganarlo y para lucirlo). */
  inSeason: boolean
  giftOnly: boolean
}

export function frameStatusViews(progress: FrameProgress[], collection: FrameCollection, now = new Date()): FrameStatusView[] {
  return progress.map((item) => {
    const record = collection[item.id]
    return {
      id: item.id,
      status: record ? (record.claimedAt ? 'owned' : 'claimable') : 'locked',
      source: record?.source ?? null,
      note: record?.note ?? null,
      goals: item.goals,
      season: item.season,
      inSeason: isSeasonFrame(item.id) ? seasonFrameActive(item.id, now) : true,
      giftOnly: item.giftOnly,
    }
  })
}

function frameName(id: CardFrameId): string {
  const names: Partial<Record<CardFrameId, string>> = {
    wood: 'Taberna de Roble',
    crown: 'Príncipe de la Comida',
    elegant: 'Salón de Mármol',
    ribbon: 'Lazo de Gala',
    chef: 'Maestro de los Fogones',
    vineyard: 'Señor de las Viñas',
    confetti: 'Fiesta sin Fin',
    star: 'Estrella Fugaz',
    laurel_trophy: 'Laurel de Leyenda',
    place_1: 'Oro del Trono',
    place_2: 'Filo de Plata',
    place_3: 'Bronce Guerrero',
    wreath: 'Gloria del Podio',
    grand_trophy: 'Copa de los Reyes',
    halloween: 'Noche de Calabazas',
    christmas: 'Banquete de Navidad',
    new_year: 'Brindis de Medianoche',
    valentine: 'Cena de Enamorados',
    summer: 'Terraza de Verano',
    spicy: 'Dragón Picante',
    tacos: 'Fiesta del Taco',
    sushi: 'Maestro del Sushi',
    pizza: 'Horno de Leña',
    burger: 'Rey de la Brasa',
    coffee: 'Alquimista del Café',
    tapas: 'Señor de las Tapas',
    seafood: 'Tesoro del Mar',
    garden: 'Huerto Secreto',
    dessert: 'Reino del Dulce',
    cocktails: 'Coctelería de Medianoche',
    beer: 'Espuma Dorada',
  }
  return names[id] ?? 'nuevo'
}

async function notifyFrame(companyId: string, id: CardFrameId, record: FrameRecord): Promise<void> {
  const gift = record.source === 'gift'
  await createCompanyNotification(companyId, {
    type: gift ? 'frame_gift' : 'frame_earned',
    title: gift ? `Te regalamos el marco «${frameName(id)}»` : `¡Has ganado el marco «${frameName(id)}»!`,
    body: gift
      ? `${record.note ?? 'Un regalo de Lunelia'}. Reclámalo en Compite › Perfil competidor y póntelo en tu tarjeta.`
      : 'Has completado su reto. Reclámalo en Compite › Perfil competidor y luce el marco en tu tarjeta.',
    icon: gift ? '🎁' : '🖼️',
    actionTab: 'compite-profile',
    actionLabel: 'Reclamar',
    dedupeKey: `frame:${id}:${record.earnedAt}`,
    data: { frameId: id, source: record.source },
  }).catch(() => undefined)
}

/**
 * Comprueba los retos y guarda los marcos recién ganados (por reclamar), con su
 * aviso. También da el regalo de bienvenida la primera vez.
 */
export async function evaluateCardFrames(
  companyId: string,
  history: FrameHistory,
  ctx: FrameContext,
  rawCollection?: unknown,
): Promise<{ collection: FrameCollection; progress: FrameProgress[] }> {
  const ref = companyGamificationRef(companyId)
  const collection = readFrameCollection(rawCollection !== undefined ? rawCollection : (await ref.get()).data()?.frameCollection)
  const progress = frameChallengeProgress(history, ctx)
  const now = ctx.now.getTime()
  const fresh: Array<[CardFrameId, FrameRecord]> = []
  if (!collection[WELCOME_GIFT]) {
    fresh.push([WELCOME_GIFT, { earnedAt: now, claimedAt: null, source: 'gift', note: WELCOME_NOTE }])
  }
  for (const item of progress) {
    if (!item.done || collection[item.id]) continue
    fresh.push([
      item.id,
      item.seasonGift
        ? { earnedAt: now, claimedAt: null, source: 'gift', note: item.seasonGift }
        : { earnedAt: now, claimedAt: null, source: 'challenge' },
    ])
  }
  if (fresh.length > 0) {
    for (const [id, record] of fresh) collection[id] = record
    await ref.set({ frameCollection: Object.fromEntries(fresh) }, { merge: true })
    await Promise.all(fresh.map(([id, record]) => notifyFrame(companyId, id, record)))
  }
  return { collection, progress }
}

/** Reclamar un marco ganado o regalado: desde ahora es suyo. */
export async function claimCardFrame(companyId: string, frameId: CardFrameId): Promise<FrameCollection> {
  const ref = companyGamificationRef(companyId)
  const collection = readFrameCollection((await ref.get()).data()?.frameCollection)
  const record = collection[frameId]
  if (!record) throw new Error('Todavía no has conseguido ese marco.')
  if (!record.claimedAt) {
    record.claimedAt = Date.now()
    await ref.update({ [`frameCollection.${frameId}.claimedAt`]: record.claimedAt })
  }
  return collection
}

/** Regalar un marco a un local (desde administración). No hace nada si ya lo tiene. */
export async function giftCardFrame(companyId: string, frameId: CardFrameId, note: string): Promise<boolean> {
  if (AUTO_FRAMES.has(frameId)) throw new Error('Ese marco se pone solo, no se regala.')
  const ref = companyGamificationRef(companyId)
  const collection = readFrameCollection((await ref.get()).data()?.frameCollection)
  if (collection[frameId]) return false
  const record: FrameRecord = { earnedAt: Date.now(), claimedAt: null, source: 'gift', note: note.trim().slice(0, 120) || 'Un regalo de Lunelia' }
  await ref.set({ frameCollection: { [frameId]: record } }, { merge: true })
  await notifyFrame(companyId, frameId, record)
  return true
}
