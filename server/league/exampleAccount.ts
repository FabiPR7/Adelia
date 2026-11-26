/**
 * Local de ejemplo (Carolina): lo enseñamos en demos y capturas, así que lleva
 * todo desbloqueado: todas las insignias en oro y todos los marcos.
 * Se activa con `exampleAccount: true` en companyGamification/{id}.
 */
import type { CompanyBadge } from './companyBadges.ts'
import { CARD_FRAME_IDS, type CardFrameId } from './cardFrames.ts'
import type { FrameCollection } from './frameCollection.ts'

export function isExampleAccount(stats: FirebaseFirestore.DocumentData | undefined): boolean {
  return stats?.exampleAccount === true
}

/** Todas las insignias en oro. */
export function allGoldBadges(badges: CompanyBadge[]): CompanyBadge[] {
  return badges.map((badge) => ({
    ...badge,
    value: Math.max(badge.value, badge.thresholds[2]),
    tier: 'gold',
    next: null,
  }))
}

const AUTO = new Set<CardFrameId>(['bronze', 'silver', 'gold', 'diamond', 'champion'])

/** Todos los marcos de colección, ya reclamados. */
export function fullFrameCollection(): FrameCollection {
  const out: FrameCollection = {}
  for (const id of CARD_FRAME_IDS) {
    // Como ganados con su reto: así cada uno enseña cómo se consigue.
    if (!AUTO.has(id)) out[id] = { earnedAt: 1, claimedAt: 1, source: 'challenge' }
  }
  return out
}

export const ALL_FRAME_IDS: CardFrameId[] = [...CARD_FRAME_IDS]
