import type Stripe from 'stripe'
import {
  SAAS_CHECKOUT_META,
  SAAS_CHECKOUT_PLANS,
  SAAS_PRICE_LOOKUP_KEYS,
  saasPriceAmountCents,
  type SaasBillingPeriod,
  type SaasCheckoutPlanId,
} from './saasCatalog.ts'

/**
 * Precio de Stripe del plan y periodo. Se busca por su clave (lookup key); si no
 * existe (p. ej. al pasar a modo real), se crea con el importe del catálogo.
 */
export async function getOrCreateSaasPrice(
  stripe: Stripe,
  planId: SaasCheckoutPlanId,
  period: SaasBillingPeriod = 'monthly',
): Promise<string> {
  const lookupKey = SAAS_PRICE_LOOKUP_KEYS[planId][period]
  if (!lookupKey) {
    throw new Error('Ese plan no se puede contratar con ese periodo.')
  }
  const existing = await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 })
  if (existing.data[0]?.id) {
    return existing.data[0].id
  }

  const spec = SAAS_CHECKOUT_PLANS[planId]
  const product = await stripe.products.create({
    name: period === 'lifetime' ? `${spec.productName} de por vida` : spec.productName,
    description: period === 'lifetime' ? `Plan ${spec.name} de Lunelia para siempre, con un único pago` : `Plan ${spec.name} de Lunelia para restaurantes`,
    metadata: { type: SAAS_CHECKOUT_META, adeliaPlanId: planId },
  })
  const price = await stripe.prices.create({
    product: product.id,
    currency: 'eur',
    unit_amount: saasPriceAmountCents(planId, period),
    tax_behavior: 'exclusive',
    ...(period === 'lifetime' ? {} : { recurring: { interval: period === 'annual' ? 'year' as const : 'month' as const } }),
    lookup_key: lookupKey,
    transfer_lookup_key: true,
    metadata: { type: SAAS_CHECKOUT_META, planId, billing: period === 'lifetime' ? 'perpetual' : period },
  })
  return price.id
}

let cachedTaxRateId: string | null = null

/** IVA 21 % (aparte del precio, como dice la web: «+ IVA»). Se crea una vez. */
export async function getOrCreateSpainVatRate(stripe: Stripe): Promise<string> {
  if (cachedTaxRateId) {
    return cachedTaxRateId
  }
  const rates = await stripe.taxRates.list({ active: true, limit: 100 })
  const found = rates.data.find((rate) => rate.metadata?.adelia === 'iva21')
  const rate = found ?? await stripe.taxRates.create({
    display_name: 'IVA',
    percentage: 21,
    inclusive: false,
    country: 'ES',
    jurisdiction: 'ES',
    description: 'IVA España 21%',
    tax_type: 'vat',
    metadata: { adelia: 'iva21' },
  })
  cachedTaxRateId = rate.id
  return rate.id
}
