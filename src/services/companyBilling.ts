import { getIdToken } from './auth'
import type { CompanyPlanId } from '../data/companyPlans'
import {
  getDemoBillingStatus,
  isCompanyDemoSession,
  rejectIfDemoCompanyWrite,
} from '../data/companyPanelDemo'

const API_BASE = import.meta.env.VITE_API_URL ?? ''

export interface CompanyBillingStatus {
  configured: boolean
  planId: CompanyPlanId
  pendingPlanId: CompanyPlanId | null
  pendingPlanAt: string | null
  currentPeriodEnd: string | null
  hasSubscription: boolean
  planBilling: 'monthly' | 'annual' | 'perpetual' | null
  paymentState?: 'past_due' | 'unpaid' | null
  paymentFailedAt?: string | null
  /** Portal de Lemon Squeezy (solo planes antiguos que aún se cobran allí). */
  portalUrl?: string | null
  /** Tiene cliente en Stripe: «Gestionar mi plan» abre el portal de Stripe. */
  stripePortal?: boolean
  /** Ya usó la prueba gratis de Local. */
  trialUsed?: boolean
  /** Fin de la prueba gratis, si está en ella. */
  trialEndsAt?: string | null
}

/** Periodo que se paga: mensual, anual o pago único (Local de por vida). */
export type PlanCheckoutPeriod = 'monthly' | 'annual' | 'lifetime'

export interface CompanyPlanChangeResult {
  action: 'unchanged' | 'checkout' | 'upgraded' | 'scheduled' | 'canceled_at_period_end'
  url?: string
  testMode?: boolean
  chargeNowCents?: number
  periodEnd?: string
  planId: CompanyPlanId
  pendingPlanId: CompanyPlanId | null
}

async function companyBillingFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await getIdToken()
  if (!token) {
    throw new Error('Debes iniciar sesión como restaurante.')
  }

  const response = await fetch(`${API_BASE}/api/company${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  })

  const payload = (await response.json().catch(() => ({}))) as T & { error?: string }
  if (!response.ok) {
    throw new Error(payload.error ?? 'No se pudo completar la operación.')
  }
  return payload
}

export async function fetchCompanyBillingStatus(): Promise<CompanyBillingStatus> {
  if (isCompanyDemoSession()) {
    return getDemoBillingStatus()
  }
  return companyBillingFetch<CompanyBillingStatus>('/billing/status')
}

export async function changeCompanyPlan(planId: CompanyPlanId): Promise<CompanyPlanChangeResult> {
  rejectIfDemoCompanyWrite()
  return companyBillingFetch<CompanyPlanChangeResult>('/billing/change', {
    method: 'POST',
    body: JSON.stringify({ planId }),
  })
}

export async function cancelPendingCompanyPlanChange(): Promise<{ planId: CompanyPlanId; pendingPlanId: null }> {
  rejectIfDemoCompanyWrite()
  return companyBillingFetch('/billing/cancel-pending', { method: 'POST' })
}

export async function deleteCompanyAccount(confirmName: string): Promise<void> {
  rejectIfDemoCompanyWrite()
  await companyBillingFetch('/account/delete', {
    method: 'POST',
    body: JSON.stringify({ confirmName }),
  })
}

/** Abre el pago de Stripe del plan elegido. Devuelve la URL a la que ir. */
export async function startPlanCheckout(
  planId: 'basic' | 'premium',
  period: PlanCheckoutPeriod,
  returnTo: 'panel' | 'plans' = 'panel',
): Promise<string> {
  rejectIfDemoCompanyWrite()
  const result = await companyBillingFetch<{ url: string }>('/billing/checkout', {
    method: 'POST',
    body: JSON.stringify({ planId, period, returnTo }),
  })
  return result.url
}

/** Al volver de Stripe: confirma el pago y activa el plan. */
export async function confirmPlanCheckout(sessionId: string): Promise<{
  granted: boolean
  planId: 'basic' | 'premium' | null
  billing: 'monthly' | 'annual' | 'perpetual' | null
}> {
  return companyBillingFetch('/billing/confirm', {
    method: 'POST',
    body: JSON.stringify({ sessionId }),
  })
}

/** Portal de Stripe: cambiar plan o periodo, tarjeta, facturas y baja. */
export async function openPlanBillingPortal(): Promise<string> {
  rejectIfDemoCompanyWrite()
  const result = await companyBillingFetch<{ url: string }>('/billing/portal', { method: 'POST' })
  return result.url
}

/** Lee el periodo del enlace (`?periodo=anual`, `vida`…). */
export function parsePlanCheckoutPeriod(value: string | null): PlanCheckoutPeriod {
  if (value === 'anual' || value === 'annual') return 'annual'
  if (value === 'vida' || value === 'lifetime') return 'lifetime'
  return 'monthly'
}
