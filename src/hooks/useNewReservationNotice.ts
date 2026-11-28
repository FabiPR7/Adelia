import { useEffect, useRef } from 'react'
import { useCompanyNotifications } from './useCompanyNotifications'

/** Avisos que cambian las reservas del local: al llegar uno, la pantalla se recarga. */
const RESERVATION_NOTICE_TYPES = new Set(['reservation_new', 'reservation_cancelled_by_client'])

/**
 * Llama a `onNotice` cuando llega un aviso nuevo de reserva hecha o cancelada por
 * un cliente. Usa la conexión de avisos que ya comparte todo el panel: no añade
 * lecturas propias. Los que ya estaban al entrar no cuentan.
 */
export function useNewReservationNotice(onNotice: () => void): void {
  const { notifications, loading } = useCompanyNotifications()
  const latest = notifications.find((item) => RESERVATION_NOTICE_TYPES.has(item.type))?.id ?? ''
  const seen = useRef<string | null>(null)
  const callback = useRef(onNotice)
  callback.current = onNotice

  useEffect(() => {
    // Hasta que llega la primera tanda de avisos no se sabe qué es «nuevo».
    if (loading) return
    if (seen.current !== null && seen.current !== latest && latest) callback.current()
    seen.current = latest
  }, [latest, loading])
}
