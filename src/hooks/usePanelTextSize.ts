import { useSyncExternalStore } from 'react'

/**
 * Tamaño de letra del panel del restaurante (Ajustes → Apariencia): normal,
 * grande o muy grande. Es de este dispositivo, como el modo claro u oscuro.
 */
export type PanelTextSize = 'normal' | 'large' | 'xlarge'

const STORAGE_KEY = 'adelia.panelTextSize'
const listeners = new Set<() => void>()

function readSize(): PanelTextSize {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY)
    return value === 'large' || value === 'xlarge' ? value : 'normal'
  } catch {
    return 'normal'
  }
}

let current: PanelTextSize = typeof window === 'undefined' ? 'normal' : readSize()

export function setPanelTextSize(size: PanelTextSize): void {
  current = size
  try {
    window.localStorage.setItem(STORAGE_KEY, size)
  } catch {
    // Sin almacenamiento (modo privado): dura hasta recargar.
  }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function usePanelTextSize(): PanelTextSize {
  return useSyncExternalStore(subscribe, () => current, () => 'normal')
}
