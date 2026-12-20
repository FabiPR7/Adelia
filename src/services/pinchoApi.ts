import { getIdToken } from './auth'
import type { PinchoRoute } from '../utils/pinchoRoutes'

const API_BASE = import.meta.env.VITE_API_URL ?? ''

export interface PinchoProgressItem {
  routeId: string
  visited: string[]
  completed: boolean
}

export interface PinchoCheckinResult {
  barName: string
  visited: string[]
  total: number
  completed: boolean
  completedNow: boolean
  rewardLunis: number
  routeId: string
}

async function readError(response: Response, fallback: string): Promise<never> {
  const data = await response.json().catch(() => ({})) as { error?: string }
  throw new Error(data.error || fallback)
}

export async function fetchPinchoRoutes(): Promise<{ routes: PinchoRoute[]; rewardLunis: number }> {
  const response = await fetch(`${API_BASE}/api/public/pincho/routes`)
  if (!response.ok) return readError(response, 'No se pudo cargar la ruta de esta semana.')
  return response.json()
}

export async function fetchPinchoProgress(): Promise<PinchoProgressItem[]> {
  const token = await getIdToken().catch(() => null)
  if (!token) return []
  const response = await fetch(`${API_BASE}/api/customer/pincho/progress`, { headers: { Authorization: `Bearer ${token}` } })
  if (!response.ok) return []
  const data = await response.json() as { progress?: PinchoProgressItem[] }
  return data.progress ?? []
}

export async function checkInPincho(companyId: string, token: string): Promise<PinchoCheckinResult> {
  const idToken = await getIdToken().catch(() => null)
  if (!idToken) throw new Error('Entra con tu cuenta para apuntar la visita.')
  const response = await fetch(`${API_BASE}/api/customer/pincho/checkin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
    body: JSON.stringify({ companyId, token }),
  })
  if (!response.ok) return readError(response, 'No se pudo apuntar la visita.')
  return response.json()
}
