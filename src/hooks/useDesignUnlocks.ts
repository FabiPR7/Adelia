import { useEffect, useState } from 'react'
import { designGoalLabel, designNeedsUnlock, designUnlockId, findDesignUnlock, FREE_CARD_ORNAMENTS, type DesignKind } from '../data/designUnlocks'
import { PROFILE_THEMES } from '../data/profileThemes'
import { fetchCompanyDesigns, type CompanyDesignsView, type DesignProgressItem } from '../services/companyGamification'

/** Lo cargado se reutiliza un minuto entre pantallas (carta, cupones, Compite). */
let cache: { at: number; view: CompanyDesignsView | null; failed: boolean } | null = null
let inFlight: Promise<void> | null = null
const listeners = new Set<() => void>()

function load(force = false): Promise<void> {
  if (!force && cache && Date.now() - cache.at < 60_000) return Promise.resolve()
  if (inFlight) return inFlight
  inFlight = fetchCompanyDesigns()
    .then((view) => {
      cache = { at: Date.now(), view, failed: false }
    })
    .catch(() => {
      // Si no se puede comprobar, no se bloquea nada: mejor que dejarle sin diseños.
      cache = { at: Date.now(), view: null, failed: true }
    })
    .finally(() => {
      inFlight = null
      listeners.forEach((listener) => listener())
    })
  return inFlight
}

/** Marcos con los que se gana cada juego de adornos de cupones y QR. */
function ornamentFrames(themeId: string): string[] {
  const theme = PROFILE_THEMES.find((item) => item.id === themeId)
  return theme ? [...theme.frames, theme.id] : [themeId]
}

export interface DesignLockInfo {
  name: string
  label: string
  value: number
  target: number
}

export interface DesignUnlocks {
  loading: boolean
  /** ¿Puede usarlo? (lo gratis siempre). */
  has: (kind: DesignKind, refId: string) => boolean
  /** ¿Puede usar estos adornos de cupones y QR? (van con los marcos). */
  hasOrnament: (themeId: string) => boolean
  /** Reto que falta para un diseño bloqueado. */
  lockInfo: (kind: DesignKind, refId: string) => DesignLockInfo | null
  /** Marco de Compite que da estos adornos (el primero de la lista). */
  ornamentFrame: (themeId: string) => string
  progress: DesignProgressItem[]
  owned: string[]
}

export function useDesignUnlocks(enabled = true): DesignUnlocks {
  const [, setTick] = useState(0)

  useEffect(() => {
    if (!enabled) return
    const listener = () => setTick((value) => value + 1)
    listeners.add(listener)
    void load()
    return () => {
      listeners.delete(listener)
    }
  }, [enabled])

  const view = cache?.view ?? null
  const open = !enabled || cache?.failed === true || view?.everything === true
  const loading = enabled && !cache
  const owned = new Set(view?.owned ?? [])
  const frames = new Set(view?.frames ?? [])

  return {
    loading,
    has: (kind, refId) => open || !designNeedsUnlock(kind, refId) || owned.has(designUnlockId(kind, refId)),
    hasOrnament: (themeId) =>
      open || FREE_CARD_ORNAMENTS.has(themeId) || ornamentFrames(themeId).some((frame) => frames.has(frame)),
    lockInfo: (kind, refId) => {
      const unlock = findDesignUnlock(designUnlockId(kind, refId))
      if (!unlock) return null
      const item = view?.progress.find((entry) => entry.id === unlock.id)
      return { name: unlock.name, label: item?.label ?? designGoalLabel(unlock), value: item?.value ?? 0, target: unlock.target }
    },
    ornamentFrame: (themeId) => ornamentFrames(themeId)[0],
    progress: view?.progress ?? [],
    owned: view?.owned ?? [],
  }
}

/** Para volver a pedirlos (por ejemplo, al entrar en Compite). */
export function refreshDesignUnlocks(): Promise<void> {
  return load(true)
}
