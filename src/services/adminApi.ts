import { getIdToken } from './auth'

/** Llamadas al servidor del panel de administración (`/api/admin/*`). */
const API_BASE = import.meta.env.VITE_API_URL ?? ''

async function request<T>(path: string, method: 'GET' | 'POST' = 'GET', body?: unknown): Promise<T> {
  const token = await getIdToken()
  if (!token) {
    throw new Error('Tu sesión ha caducado. Vuelve a entrar.')
  }
  const response = await fetch(`${API_BASE}/api/admin${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (response.status === 204) {
    return undefined as T
  }
  const data = await response.json().catch(() => ({})) as T & { error?: string }
  if (!response.ok) {
    throw new Error(data.error ?? 'No se pudo completar la acción.')
  }
  return data
}

export interface AdminDayStats {
  day: string
  reservations: number
  pax: number
  confirmed: number
  completed: number
  cancelled: number
  fromCustomers: number
  withPromotion: number
  newCustomers: number
  newCompanies: number
  byHour: number[]
  weekday: number
  topCompanies: Record<string, number>
}

export interface AdminPlanStats {
  planId: string
  name: string
  total: number
  monthly: number
  annual: number
  perpetual: number
  mrr: number
}

export interface AdminStats {
  generatedAt: string
  totals: {
    customers: number
    blockedCustomers: number
    phoneVerified: number
    companies: number
    activeCompanies: number
    deactivatedCompanies: number
    featuredCompanies: number
    paidCompanies: number
    reservations: number
    confirmed: number
    completed: number
    cancelled: number
    upcoming: number
    promotionClaims: number
    reviews: number
  }
  revenue: { mrr: number; perpetual: number; conversion: number }
  plans: AdminPlanStats[]
  series: AdminDayStats[]
  topCompanies: Array<{ id: string; name: string; municipality: string; planId: string; reservations: number }>
}

export interface AdminCustomerDetail {
  uid: string
  displayName: string
  email: string
  loginName: string
  phone: string
  phoneVerified: boolean
  blocked: boolean
  municipality: string
  createdAt: string | null
  onboardingCompleted: boolean
  xp: number
  level: number | null
  adelinas: number
  cancellationStrikes: number
  inventory: Array<{ itemId: string; quantity: number }>
  reservations: Array<{ id: string; companyId: string; status: string; pax: number; startTime: string | null; createdAt: string | null }>
}

export interface AdminCompanySummary {
  id: string
  reservations: { total: number; confirmed: number; completed: number; cancelled: number; upcoming: number }
  promotionClaims: number
  reviews: { count: number; average: number | null }
  billing: {
    planId: string
    planBilling: string | null
    planStartedAt: string | null
    planLastPaidAt: string | null
    pendingPlanId: string | null
    /** Cobra el plan con una suscripción de Stripe. */
    stripeSubscription: boolean
  }
  slug: string
  deactivated: boolean
  recent: Array<{ id: string; clientName: string; pax: number; status: string; startTime: string | null }>
}

export interface AdminAuditEntry {
  id: string
  action: string
  target: string
  detail: Record<string, unknown>
  createdAt: string | null
}

export type BroadcastTarget = 'customer' | 'company' | 'allCustomers' | 'allCompanies'

export interface AdminAnalyticsBucket {
  key: string
  reservations: number
  cancelled: number
  noShows: number
  pax: number
  newCustomers: number
  newCompanies: number
  revenueCents: number
  claims: number
}

export interface AdminInvoiceRow {
  id: string
  paidAt: string | null
  companyId: string
  companyName: string
  customerEmail: string
  planId: string
  kind: string
  status: string
  currency: string
  totalCents: number
  taxCents: number
  refundedCents: number
  netCents: number
  invoiceUrl: string
  testMode: boolean
}

export interface AdminAnalytics {
  generatedAt: string
  range: { from: string; to: string; days: number; granularity: 'day' | 'month' }
  previous: { from: string; to: string }
  includeTest: boolean
  truncated: boolean
  kpis: {
    revenueNetCents: number
    revenueGrossCents: number
    taxCents: number
    refundsCents: number
    invoices: number
    failedPayments: number
    avgTicketCents: number
    newCustomers: number
    newCompanies: number
    reservations: number
    pax: number
    attended: number
    pending: number
    cancelledByClient: number
    cancelledByRestaurant: number
    noShows: number
    withPromotion: number
    withAccount: number
    claims: number
    reviews: number
    avgRating: number | null
    prev: { revenueNetCents: number; newCustomers: number; reservations: number }
  }
  series: AdminAnalyticsBucket[]
  byHour: number[]
  byWeekday: number[]
  revenueByMonth: Array<{ month: string; invoices: number; grossCents: number; taxCents: number; refundsCents: number; netCents: number }>
  revenueByPlan: Array<{ planId: string; invoices: number; netCents: number }>
  invoices: AdminInvoiceRow[]
  topCompanies: Array<{
    id: string; name: string; municipality: string; planId: string
    reservations: number; pax: number; cancelled: number; noShows: number; attended: number
    claims: number; reviews: number; avgRating: number | null; revenueCents: number
  }>
  reservationsByCity: Array<{ city: string; reservations: number; pax: number }>
  newCustomersByCountry: Array<{ name: string; count: number }>
  newCustomersByCity: Array<{ name: string; count: number }>
}

export interface AdminGeography {
  generatedAt: string
  totalCustomers: number
  totalCompanies: number
  customersByCountry: Array<{ country: string; customers: number; cities: Array<{ city: string; customers: number }> }>
  companiesByCity: Array<{ city: string; companies: number; paid: number; active: number; country: string }>
}

export type AdminReportStatus = 'open' | 'reviewing' | 'resolved' | 'dismissed'

export interface AdminRestaurantReport {
  id: string
  companyId: string
  companyName: string
  companySlug: string
  customerUid: string
  customerName: string
  customerEmail: string
  reason: string
  reasonLabel: string
  message: string
  reservationId: string | null
  reservationStart: string | null
  promotionTitle: string | null
  /** Qué se reporta: un restaurante (lo de siempre), una reseña o un usuario. */
  targetType?: 'restaurant' | 'review' | 'user'
  targetUid?: string | null
  targetName?: string | null
  reviewId?: string | null
  contentExcerpt?: string | null
  status: AdminReportStatus
  adminNote: string
  createdAt: string | null
}

export type AdminSuggestionStatus = 'new' | 'read' | 'done'

export interface AdminMenuSetupRequest {
  id: string
  companyId: string
  companyName: string
  contactEmail: string
  note: string
  photos: string[]
  status: 'pending' | 'done'
  createdAt: string | null
}

export interface AdminSuggestion {
  id: string
  customerUid: string
  customerName: string
  customerEmail: string
  topic: string
  topicLabel: string
  message: string
  status: AdminSuggestionStatus
  adminNote: string
  createdAt: string | null
}

/** Juego limpio: local con señales de posibles trampas. */
export interface AdminFraudAlert {
  companyId: string
  name: string
  slug: string
  score: number
  signals: Array<{ kind: string; count: number; text: string }>
  updatedAt: string | null
  ban: { until: number; reason: string; at: number } | null
}

export const adminApi = {
  reports: () => request<{ reports: AdminRestaurantReport[] }>('/reports'),
  setReportStatus: (id: string, status: AdminReportStatus, adminNote = '') =>
    request<{ ok: true }>(`/reports/${encodeURIComponent(id)}`, 'POST', { status, adminNote }),
  suggestions: () => request<{ suggestions: AdminSuggestion[] }>('/suggestions'),
  menuSetupRequests: () => request<{ requests: AdminMenuSetupRequest[] }>('/menu-setup'),
  setMenuSetupStatus: (id: string, status: 'pending' | 'done') =>
    request<{ ok: true }>(`/menu-setup/${encodeURIComponent(id)}`, 'POST', { status }),
  setSuggestionStatus: (id: string, status: AdminSuggestionStatus, adminNote = '') =>
    request<{ ok: true }>(`/suggestions/${encodeURIComponent(id)}`, 'POST', { status, adminNote }),
  stats: (days: number) => request<AdminStats>(`/stats?days=${days}`),
  analytics: (from: string, to: string, includeTest = false) =>
    request<AdminAnalytics>(`/analytics?from=${from}&to=${to}${includeTest ? '&test=1' : ''}`),
  geography: () => request<AdminGeography>('/geography'),
  customer: (uid: string) => request<AdminCustomerDetail>(`/customers/${encodeURIComponent(uid)}`),
  adjustCustomer: (uid: string, body: {
    xpDelta?: number
    adelinasDelta?: number
    items?: Array<{ itemId: string; quantity: number }>
    reason: string
  }) => request<{ ok: true; xp: number; adelinas: number }>(`/customers/${encodeURIComponent(uid)}/adjust`, 'POST', body),
  blockCustomer: (uid: string, blocked: boolean, reason = '') =>
    request<{ ok: true; blocked: boolean }>(`/customers/${encodeURIComponent(uid)}/block`, 'POST', { blocked, reason }),
  companySummary: (id: string) => request<AdminCompanySummary>(`/companies/${encodeURIComponent(id)}/summary`),
  setCompanyActive: (id: string, active: boolean, reason = '') =>
    request<{ ok: true; deactivated: boolean }>(`/companies/${encodeURIComponent(id)}/status`, 'POST', { deactivated: !active, reason }),
  notify: (body: { target: BroadcastTarget; id?: string; title: string; body: string; actionUrl?: string }) =>
    request<{ ok: true; sent: number; capped: boolean }>('/notify', 'POST', body),
  audit: (limit = 80) => request<{ entries: AdminAuditEntry[] }>(`/audit?limit=${limit}`),
  logChange: (action: string, target: string, detail: Record<string, unknown> = {}) =>
    request<void>('/audit', 'POST', { action, target, detail }).catch(() => undefined),
  /** Guarda catálogos (planes, ítems, juego…): el servidor solo deja tocar esos documentos. */
  catalogBatch: (ops: AdminCatalogOp[]) => request<{ ok: true }>('/catalog/batch', 'POST', { ops }),
  deleteReview: (companyId: string, customerUid: string, indexId: string) =>
    request<{ ok: true; deleted: boolean }>('/reviews/delete', 'POST', { companyId, customerUid, indexId }),
  markMustChangePassword: (companyId: string, ownerUid: string) =>
    request<{ ok: true }>(`/companies/${encodeURIComponent(companyId)}/must-change-password`, 'POST', { ownerUid }),
  giftCardFrame: (input: { frameId: string; note: string; companyId?: string; all?: boolean }) =>
    request<{ ok: true; gifted: number; total: number }>('/card-frames/gift', 'POST', input),
  fraudAlerts: () => request<{ alerts: AdminFraudAlert[] }>('/fraud-alerts'),
  fraudBan: (companyId: string, input: { days: number; reason: string; removeRewards: boolean }) =>
    request<{ ok: true }>(`/companies/${encodeURIComponent(companyId)}/fraud-ban`, 'POST', input),
  liftFraudBan: (companyId: string) =>
    request<{ ok: true }>(`/companies/${encodeURIComponent(companyId)}/fraud-ban/lift`, 'POST', {}),
  syncLoginIndexes: () => request<{ ok: true; synced: number; cleaned: number }>('/login-index/sync', 'POST', {}),
}

export type AdminCatalogOp =
  | { type: 'set'; path: string; data: Record<string, unknown>; merge?: boolean }
  | { type: 'delete'; path: string }
