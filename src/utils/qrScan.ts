import { useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { QrKind } from './helpers'

/**
 * Escaneos de los QR impresos del local. Se cuentan aunque se rechacen las
 * cookies: solo se suma 1 al contador del restaurante, sin identificador del
 * dispositivo ni de la cuenta, y sin guardar nada en el móvil.
 */

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? ''
const ENDPOINT = `${API_BASE}/api/public/events`
const QR_KINDS: QrKind[] = ['reservas', 'carta', 'promo']

const counted = new Set<string>()
/** Locales a los que se llegó por un QR en esta visita (solo en memoria). */
const qrCompanies = new Set<string>()

export function parseQrKind(value: string | null): QrKind | null {
  return QR_KINDS.includes(value as QrKind) ? (value as QrKind) : null
}

export function cameFromQr(companyId: string): boolean {
  return qrCompanies.has(companyId)
}

function send(event: Record<string, string>): void {
  try {
    void fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ analyticsConsent: false, events: [event] }),
      keepalive: true,
    }).catch(() => undefined)
  } catch {
    // Nunca rompe la página.
  }
}

export function trackQrScan(companyId: string, kind: QrKind, entityId?: string): void {
  const key = `${kind}:${companyId}:${entityId ?? ''}`
  if (!companyId || counted.has(key)) return
  counted.add(key)
  qrCompanies.add(companyId)
  send({ type: 'qr_scan', companyId, entityKind: kind, ...(entityId ? { entityId } : {}) })
}

/** Sitios donde el local pone su enlace de reservas (`?via=`). */
export type LinkKind = 'google' | 'instagram' | 'facebook' | 'whatsapp' | 'web'
const LINK_KINDS: LinkKind[] = ['google', 'instagram', 'facebook', 'whatsapp', 'web']
/** Por dónde se llegó a cada local en esta visita (solo en memoria). */
const linkCompanies = new Map<string, LinkKind>()

export function parseLinkKind(value: string | null): LinkKind | null {
  return LINK_KINDS.includes(value as LinkKind) ? (value as LinkKind) : null
}

export function withLinkMark(url: string, kind: LinkKind): string {
  if (!url) return url
  return `${url}${url.includes('?') ? '&' : '?'}via=${kind}`
}

function trackLinkVisit(companyId: string, kind: LinkKind): void {
  const key = `via:${kind}:${companyId}`
  if (!companyId || counted.has(key)) return
  counted.add(key)
  linkCompanies.set(companyId, kind)
  send({ type: 'link_visit', companyId, entityKind: kind })
}

/** Reserva hecha después de llegar por un QR del local. */
export function trackReservationFromQr(companyId: string): void {
  const via = linkCompanies.get(companyId)
  if (via) send({ type: 'reservation_from_link', companyId, entityKind: via })
  if (!cameFromQr(companyId)) return
  send({ type: 'reservation_from_qr', companyId })
}

/**
 * En las páginas a las que lleva un QR: si el enlace trae `?qr=`, cuenta el
 * escaneo una vez y quita la marca (así recargar o compartir no suma otro).
 */
export function useQrScan(companyId: string | undefined | null, entityId?: string | null): void {
  const [searchParams, setSearchParams] = useSearchParams()
  const kind = parseQrKind(searchParams.get('qr'))
  const via = parseLinkKind(searchParams.get('via'))

  useEffect(() => {
    if ((!kind && !via) || !companyId) return
    if (kind) trackQrScan(companyId, kind, entityId ?? undefined)
    if (via) trackLinkVisit(companyId, via)
    const next = new URLSearchParams(searchParams)
    next.delete('qr')
    next.delete('via')
    setSearchParams(next, { replace: true })
  }, [kind, via, companyId, entityId, searchParams, setSearchParams])
}
