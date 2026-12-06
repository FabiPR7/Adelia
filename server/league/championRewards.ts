/**
 * Premio en el plan por la liga «Más reservas» de cada ciudad (Compite).
 *
 * Por puesto, según los tramos de appConfig/businessRules (por defecto):
 *   1.º a 3.º → 100 % de un mes de su plan · 4.º a 8.º → 50 % · 9.º a 18.º → 25 %.
 * Solo cuenta si compiten al menos CHAMPION_MIN_RESTAURANTS locales y el puesto está
 * en la mitad de arriba de la liga (con 6 locales, premian 1.º a 3.º): sin rivales de
 * verdad, quedar 2.º de 3 sería regalar el plan.
 *
 * Con Stripe se da como saldo a favor del cliente (lo que vale un mes de su plan, IVA
 * incluido, por el porcentaje): Stripe lo resta solo de su próximo cobro, sea mensual o
 * anual. Las suscripciones viejas de Lemon Squeezy (hasta el 31 de diciembre) solo
 * pueden recibir el mes entero, pausándolas en modo «free».
 *
 * Cada premio se apunta una sola vez en `championRewards/{mes}_{local}`.
 */
import { Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { COLLECTIONS } from '../data/collections.ts'
import { getLemonSqueezyApiKey } from '../lemonsqueezy/config.ts'
import { isPerpetualCompany } from '../lemonsqueezy/syncCompany.ts'
import { createStripeClient, isStripeConfigured } from '../stripe/config.ts'
import { saasPlanFromLookupKey, saasPriceAmountCents } from '../stripe/saasCatalog.ts'

/** Con menos locales en la liga no hay premio en dinero (ganar sin rivales sería regalarlo). */
export const CHAMPION_MIN_RESTAURANTS = 5

/** Tramo de premio: del puesto `fromRank` al `toRank`, `percent` % de un mes del plan. */
export interface PlanDiscountTier {
  fromRank: number
  toRank: number
  percent: number
}

export const DEFAULT_PLAN_DISCOUNT_TIERS: PlanDiscountTier[] = [
  { fromRank: 1, toRank: 3, percent: 100 },
  { fromRank: 4, toRank: 8, percent: 50 },
  { fromRank: 9, toRank: 18, percent: 25 },
]

/**
 * Porcentaje de un mes de plan que gana un puesto (0 = nada). Hace falta un mínimo de
 * locales y estar en la mitad de arriba de la liga.
 */
export function planDiscountForRank(
  rank: number,
  restaurantsInLeague: number,
  tiers: PlanDiscountTier[] = DEFAULT_PLAN_DISCOUNT_TIERS,
  minRestaurants = CHAMPION_MIN_RESTAURANTS,
): number {
  if (!Number.isInteger(rank) || rank < 1) return 0
  if (restaurantsInLeague < minRestaurants || rank * 2 > restaurantsInLeague) return 0
  const tier = tiers.find((row) => rank >= row.fromRank && rank <= row.toRank)
  return tier ? tier.percent : 0
}

export type ChampionRewardStatus =
  | 'applied'
  | 'pending_api_key'
  | 'pending_manual'
  | 'no_paid_plan'
  | 'lifetime'
  | 'error'

export interface PlanRewardResult {
  status: ChampionRewardStatus | 'already'
  percent: number
  /** Saldo a favor dado en Stripe (céntimos, IVA incluido). */
  amountCents?: number
}

const DAY_MS = 24 * 60 * 60 * 1000
const LIVE_STRIPE_STATUSES = new Set(['active', 'trialing', 'past_due'])

/** Fecha en la que la suscripción vuelve a cobrar: un mes después de hoy. */
export function championResumeDate(now = new Date()): Date {
  const resume = new Date(now.getTime())
  resume.setUTCMonth(resume.getUTCMonth() + 1)
  // Si el mes siguiente es más corto (31 → 30), setUTCMonth se pasa de día: lo dejamos en 31 días.
  return resume.getTime() - now.getTime() > 31 * DAY_MS ? new Date(now.getTime() + 31 * DAY_MS) : resume
}

/** Lo que vale un mes de plan con IVA, por el porcentaje (en céntimos). */
export function monthlyRewardCents(monthlyNetCents: number, taxPercent: number, percent: number): number {
  const gross = Math.round(monthlyNetCents * (1 + Math.max(0, taxPercent) / 100))
  return Math.round((gross * percent) / 100)
}

async function pauseLemonSubscriptionFree(subscriptionId: string, apiKey: string, resumesAt: Date): Promise<void> {
  const response = await fetch(`https://api.lemonsqueezy.com/v1/subscriptions/${encodeURIComponent(subscriptionId)}`, {
    method: 'PATCH',
    headers: {
      Accept: 'application/vnd.api+json',
      'Content-Type': 'application/vnd.api+json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      data: {
        type: 'subscriptions',
        id: subscriptionId,
        attributes: { pause: { mode: 'free', resumes_at: resumesAt.toISOString() } },
      },
    }),
  })
  if (!response.ok) {
    throw new Error(`Lemon Squeezy respondió ${response.status} al pausar la suscripción.`)
  }
}

/** Da el premio como saldo a favor en Stripe. Devuelve los céntimos dados, o null si no hay plan de pago vivo. */
async function creditStripeReward(
  subscriptionId: string,
  companyId: string,
  month: string,
  rank: number,
  cityName: string,
  percent: number,
): Promise<number | null> {
  const stripe = createStripeClient()
  const subscription = await stripe.subscriptions.retrieve(subscriptionId)
  if (!LIVE_STRIPE_STATUSES.has(subscription.status)) return null
  const item = subscription.items.data[0]
  const price = item?.price
  const plan = saasPlanFromLookupKey(price?.lookup_key) ?? (
    price?.metadata?.planId === 'basic' || price?.metadata?.planId === 'premium'
      ? { planId: price.metadata.planId as 'basic' | 'premium', period: 'monthly' as const }
      : null
  )
  if (!plan || !price) return null
  const monthlyNet = price.recurring?.interval === 'month' && price.unit_amount
    ? price.unit_amount
    : saasPriceAmountCents(plan.planId, 'monthly')
  const taxRates = [...(subscription.default_tax_rates ?? []), ...(item.tax_rates ?? [])]
  const taxPercent = taxRates.reduce((sum, rate) => sum + (rate.inclusive ? 0 : rate.percentage), 0)
  const amount = monthlyRewardCents(monthlyNet, taxPercent, percent)
  if (amount <= 0) return null
  const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id
  await stripe.customers.createBalanceTransaction(
    customerId,
    {
      amount: -amount,
      currency: price.currency || 'eur',
      description: `Premio Compite ${month}: ${rank}.º en ${cityName || 'tu ciudad'} (${percent} % de un mes)`,
      metadata: { adelia: 'compite', companyId, month, rank: String(rank), percent: String(percent) },
    },
    { idempotencyKey: `adelia-compite-${month}-${companyId}` },
  )
  return amount
}

/**
 * Da el premio en el plan a un puesto de la liga. Devuelve qué pasó, para el aviso al
 * local y para el panel de administración (los «pending_*» se aplican a mano).
 */
export async function grantLeaguePlanReward(
  companyId: string,
  month: string,
  cityName: string,
  rank: number,
  percent: number,
): Promise<PlanRewardResult> {
  const rewardRef = adminDb.collection('championRewards').doc(`${month}_${companyId}`)
  try {
    // create() falla si ya existe: el premio se da una sola vez aunque se repita el cierre.
    await rewardRef.create({ companyId, month, cityName, rank, percent, status: 'processing', createdAt: Timestamp.now() })
  } catch {
    return { status: 'already', percent }
  }

  let status: ChampionRewardStatus = 'error'
  let resumesAt: Date | null = null
  let amountCents: number | undefined
  let provider = ''
  let detail = ''
  try {
    const companySnap = await adminDb.collection(COLLECTIONS.companies).doc(companyId).get()
    const company = companySnap.data() ?? {}
    const stripeSubscriptionId = typeof company.stripeSubscriptionId === 'string' ? company.stripeSubscriptionId : ''
    const lemonSubscriptionId = typeof company.lemonSqueezySubscriptionId === 'string' ? company.lemonSqueezySubscriptionId : ''
    if (isPerpetualCompany(company)) {
      status = 'lifetime'
    } else if (stripeSubscriptionId) {
      provider = 'stripe'
      if (!isStripeConfigured()) {
        status = 'pending_api_key'
      } else {
        const given = await creditStripeReward(stripeSubscriptionId, companyId, month, rank, cityName, percent)
        if (given === null) {
          status = 'no_paid_plan'
        } else {
          amountCents = given
          status = 'applied'
        }
      }
    } else if (lemonSubscriptionId) {
      provider = 'lemonsqueezy'
      const apiKey = getLemonSqueezyApiKey()
      if (percent < 100) {
        // Lemon Squeezy no deja descontar parte de un cobro ya programado: a mano.
        status = 'pending_manual'
      } else if (!apiKey) {
        status = 'pending_api_key'
      } else {
        resumesAt = championResumeDate()
        await pauseLemonSubscriptionFree(lemonSubscriptionId, apiKey, resumesAt)
        status = 'applied'
      }
    } else {
      status = 'no_paid_plan'
    }
  } catch (error) {
    status = 'error'
    detail = error instanceof Error ? error.message : String(error)
    console.error('league plan reward error:', companyId, month, error)
  }

  await rewardRef.set(
    {
      status,
      ...(provider ? { provider } : {}),
      ...(amountCents !== undefined ? { amountCents } : {}),
      ...(resumesAt ? { resumesAt: Timestamp.fromDate(resumesAt) } : {}),
      ...(detail ? { detail: detail.slice(0, 300) } : {}),
      updatedAt: Timestamp.now(),
    },
    { merge: true },
  )
  return { status, percent, amountCents }
}

function euros(cents: number): string {
  return (cents / 100).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })
}

/** Texto para el aviso al restaurante según lo que pasó con su premio en el plan. */
export function championRewardMessage(result: PlanRewardResult): string {
  const { status, percent, amountCents } = result
  const prize = percent >= 100 ? 'un mes gratis de tu plan' : `un ${percent} % de descuento en un mes de tu plan`
  switch (status) {
    case 'applied':
      return amountCents
        ? `Has ganado ${prize}: te descontamos ${euros(amountCents)} de tu próximo cobro.`
        : `Has ganado ${prize}: el próximo mes no te cobraremos nada.`
    case 'pending_api_key':
    case 'pending_manual':
    case 'error':
      return `Has ganado ${prize}: lo aplicamos en los próximos días.`
    case 'no_paid_plan':
      return `Con un plan Sala o Local, este puesto te daría ${prize}.`
    default:
      return ''
  }
}
