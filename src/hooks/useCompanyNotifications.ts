import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import type { CompanyNotification } from '../types/companyNotifications'
import {
  fetchCompanyNotifications,
  markAllCompanyNotificationsRead,
  markCompanyNotificationRead,
  subscribeCompanyNotifications,
} from '../services/companyGamification'

/**
 * Una sola conexión en directo a los avisos del local, compartida por todo el
 * panel (campana, Inicio, Arena, Notificaciones). Antes cada pieza abría la suya
 * y cada una volvía a leer los 50 últimos avisos.
 */
interface SharedFeed {
  companyId: string
  rows: CompanyNotification[]
  loaded: boolean
  listeners: Set<() => void>
  unsubscribe: () => void
}

let feed: SharedFeed | null = null

function notify() {
  for (const listener of feed?.listeners ?? []) listener()
}

function subscribe(companyId: string, listener: () => void): () => void {
  if (!feed || feed.companyId !== companyId) {
    feed?.unsubscribe()
    const next: SharedFeed = { companyId, rows: [], loaded: false, listeners: new Set(), unsubscribe: () => undefined }
    feed = next
    next.unsubscribe = subscribeCompanyNotifications(
      companyId,
      (rows) => {
        if (feed !== next) return
        next.rows = rows
        next.loaded = true
        notify()
      },
      () => {
        void fetchCompanyNotifications()
          .then((payload) => {
            if (feed !== next) return
            next.rows = payload.notifications
          })
          .finally(() => {
            if (feed !== next) return
            next.loaded = true
            notify()
          })
      },
    )
  }
  const current = feed
  current.listeners.add(listener)
  return () => {
    current.listeners.delete(listener)
    // Sin nadie escuchando, se cierra (al salir del panel o cambiar de local).
    if (current.listeners.size === 0 && feed === current) {
      current.unsubscribe()
      feed = null
    }
  }
}

function updateRows(update: (rows: CompanyNotification[]) => CompanyNotification[]) {
  if (!feed) return
  feed.rows = update(feed.rows)
  notify()
}

export function useCompanyNotifications() {
  const { profile, company } = useAuth()
  const companyId = company?.id ?? profile?.companyId ?? ''
  const enabled = Boolean(companyId) && profile?.role === 'company'
  const [, setVersion] = useState(0)

  useEffect(() => {
    if (!enabled) return
    return subscribe(companyId, () => setVersion((value) => value + 1))
  }, [companyId, enabled])

  const shared = enabled && feed?.companyId === companyId ? feed : null
  const notifications = useMemo(() => shared?.rows ?? [], [shared, shared?.rows])
  const loading = enabled ? !shared?.loaded : false

  const markRead = useCallback(async (notificationId: string) => {
    updateRows((rows) => rows.map((item) =>
      item.id === notificationId ? { ...item, read: true, readAt: new Date().toISOString() } : item,
    ))
    await markCompanyNotificationRead(notificationId)
  }, [])

  const markAllRead = useCallback(async () => {
    updateRows((rows) => rows.map((item) => ({ ...item, read: true, readAt: new Date().toISOString() })))
    await markAllCompanyNotificationsRead()
  }, [])

  const unreadCount = useMemo(
    () => notifications.filter((item) => !item.read).length,
    [notifications],
  )

  return {
    notifications,
    unreadCount,
    loading,
    markRead,
    markAllRead,
  }
}
