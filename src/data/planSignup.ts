/** Periodo de pago de un plan de restaurante. */
export type BillingPeriod = 'monthly' | 'annual'

/** Segmento `?plan=` del alta (`/empresa/alta`) para cada plan de pago. */
export const PLAN_SIGNUP_SLUG = {
  basic: 'sala',
  premium: 'local',
} as const

/** Traduce el `?plan=` del alta a un plan interno. */
export function planIdFromSignupSlug(
  value: string | null,
): 'free' | 'basic' | 'premium' | null {
  if (value === 'sala' || value === 'basic') return 'basic'
  if (value === 'local' || value === 'premium') return 'premium'
  if (value === 'mesa' || value === 'free') return 'free'
  return null
}
