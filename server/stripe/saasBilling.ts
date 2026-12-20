import { FieldValue } from 'firebase-admin/firestore'
import type Stripe from 'stripe'
import { adminDb } from '../firebase-admin.ts'
import { COLLECTIONS } from '../data/collections.ts'
import { createStripeClient, getAppBaseUrl, getStripeSecretKey, isStripeConfigured } from './config.ts'
import {
  parseSaasCheckoutPlanId,
  SAAS_CHECKOUT_META,
  SAAS_CHECKOUT_PLANS,
  SAAS_TRIAL_DAYS,
  saasPlanFromLookupKey,
  type SaasBillingPeriod,
  type SaasCheckoutPlanId,
} from './saasCatalog.ts'
import { getOrCreateSaasPrice, getOrCreateSpainVatRate } from './saasPrices.ts'
import { recordStripeLifetimePayment, recordStripePlanInvoice, recordStripePlanRefund } from '../billing/ledger.ts'
import { syncCompanyFromStripeSubscription } from './saasPlanChanges.ts'
import { applyPlanFeatureLimits } from '../company/enforcePlanLimits.ts'
import { sendPlanPaymentFailedEmail, sendPlanPaymentReceiptEmail } from '../email/planPaymentConfirmation.ts'
import { isValidClientEmail } from '../email/config.ts'

export function isStripeTestMode(): boolean {
  return (getStripeSecretKey() ?? '').startsWith('sk_test_')
}

export function saasBillingStatus() {
  return {
    configured: isStripeConfigured(),
    testMode: isStripeTestMode(),
  }
}

function customText(session: Stripe.Checkout.Session, key: string): string {
  const field = session.custom_fields?.find((item) => item.key === key)
  const value = field?.text?.value
  return typeof value === 'string' ? value.trim() : ''
}

/** El restaurante no puede pagar ahora (ya tiene un plan que lo impide). */
export class SaasCheckoutBlockedError extends Error {}

const LIVE_SUBSCRIPTION_STATUSES = new Set(['active', 'trialing', 'past_due', 'incomplete'])

async function hasLiveStripeSubscription(stripe: Stripe, subscriptionId: string): Promise<boolean> {
  if (!subscriptionId) {
    return false
  }
  try {
    const subscription = await stripe.subscriptions.retrieve(subscriptionId)
    return LIVE_SUBSCRIPTION_STATUSES.has(subscription.status)
  } catch {
    return false
  }
}

/**
 * El cliente de Stripe guardado en el local, si sigue existiendo con la clave actual.
 * Un cliente creado en modo prueba no existe en modo real (y al revés): entonces se
 * paga como si fuera la primera vez, con el correo del local.
 */
async function existingStripeCustomerId(stripe: Stripe, customerId: string): Promise<string> {
  if (!customerId) {
    return ''
  }
  try {
    const customer = await stripe.customers.retrieve(customerId)
    return customer.deleted ? '' : customer.id
  } catch (error) {
    if ((error as { code?: unknown })?.code === 'resource_missing') {
      return ''
    }
    throw error
  }
}

/**
 * Abre el pago de Stripe para un restaurante ya dado de alta: Sala o Local,
 * mensual o anual (suscripción) o Local de por vida (pago único). El plan lo
 * concede el aviso de Stripe (webhook) o la confirmación al volver del pago,
 * nunca la URL.
 */
export async function createSaasCheckoutSession(input: {
  planId: SaasCheckoutPlanId
  period?: SaasBillingPeriod
  companyId: string
  appUrl?: string
  returnTo?: 'panel' | 'plans'
}): Promise<{ url: string; testMode: boolean }> {
  if (!isStripeConfigured()) {
    throw new Error('Stripe no está configurado en el servidor.')
  }
  const period = input.period ?? 'monthly'
  // La oferta de por vida termina el 1/1/2028 (hora de España).
  // Stripe exige que el pago siga abierto al menos 30 minutos.
  if (period === 'lifetime' && Date.now() >= LIFETIME_OFFER_END_MS - 30 * 60_000) {
    throw new SaasCheckoutBlockedError('La oferta de por vida ya ha terminado.')
  }
  if (period === 'lifetime' && input.planId !== 'premium') {
    throw new SaasCheckoutBlockedError('El pago único solo existe para el plan Local.')
  }

  const companySnap = await adminDb.collection(COLLECTIONS.companies).doc(input.companyId).get()
  if (!companySnap.exists) {
    throw new Error('Restaurante no encontrado.')
  }
  const company = companySnap.data() ?? {}
  if (company.planBilling === 'perpetual' && company.planId !== 'free') {
    throw new SaasCheckoutBlockedError('Ya tienes el plan Local de por vida: no hace falta pagar nada más.')
  }

  const stripe = createStripeClient()
  const currentSubscriptionId = typeof company.stripeSubscriptionId === 'string' ? company.stripeSubscriptionId : ''
  if (period !== 'lifetime' && await hasLiveStripeSubscription(stripe, currentSubscriptionId)) {
    throw new SaasCheckoutBlockedError('Ya tienes un plan de pago. Para cambiarlo usa «Gestionar mi plan».')
  }

  const [priceId, taxRateId] = await Promise.all([
    getOrCreateSaasPrice(stripe, input.planId, period),
    getOrCreateSpainVatRate(stripe),
  ])
  const spec = SAAS_CHECKOUT_PLANS[input.planId]
  const appUrl = (input.appUrl || getAppBaseUrl()).replace(/\/$/, '')
  const metadata: Record<string, string> = {
    type: SAAS_CHECKOUT_META,
    planId: input.planId,
    planName: spec.name,
    billing: period === 'lifetime' ? 'perpetual' : period,
    companyId: input.companyId,
  }

  const customerId = await existingStripeCustomerId(
    stripe,
    typeof company.stripeBillingCustomerId === 'string' ? company.stripeBillingCustomerId : '',
  )
  const contactEmail = typeof company.contactEmail === 'string' ? company.contactEmail.trim() : ''
  const trialDays = period !== 'lifetime' && !company.planTrialUsedAt ? SAAS_TRIAL_DAYS[input.planId] : 0
  const cancelUrl = input.returnTo === 'plans'
    ? `${appUrl}/empresa/planes?cancelado=1`
    : `${appUrl}/panel?tab=plan&pago=cancelado`

  const common = {
    locale: 'es' as const,
    client_reference_id: input.companyId,
    billing_address_collection: 'required' as const,
    tax_id_collection: { enabled: true },
    allow_promotion_codes: true,
    payment_method_types: ['card' as const],
    success_url: `${appUrl}/panel?tab=plan&pago=ok&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: cancelUrl,
    metadata,
    ...(customerId
      ? { customer: customerId, customer_update: { name: 'auto' as const, address: 'auto' as const } }
      : contactEmail ? { customer_email: contactEmail } : {}),
  }

  const session = period === 'lifetime'
    ? await stripe.checkout.sessions.create({
        ...common,
        mode: 'payment',
        // La página de pago caduca cuando acaba la oferta (si no, duraba 24 h más).
        expires_at: Math.floor(Math.min(Date.now() + 23 * 3_600_000, LIFETIME_OFFER_END_MS) / 1000),
        line_items: [{ price: priceId, quantity: 1, tax_rates: [taxRateId] }],
        ...(customerId ? {} : { customer_creation: 'always' as const }),
        invoice_creation: {
          enabled: true,
          invoice_data: { description: `Lunelia ${spec.name} · de por vida`, metadata },
        },
        payment_intent_data: { description: `Lunelia ${spec.name} · de por vida`, metadata },
      })
    : await stripe.checkout.sessions.create({
        ...common,
        mode: 'subscription',
        line_items: [{ price: priceId, quantity: 1 }],
        subscription_data: {
          metadata,
          // IVA de toda la suscripción: se mantiene si cambia de plan o de periodo en el portal.
          default_tax_rates: [taxRateId],
          description: `Lunelia ${spec.name} · ${period === 'annual' ? 'anual' : 'mensual'}`,
          ...(trialDays > 0 ? { trial_period_days: trialDays } : {}),
        },
      })

  if (!session.url) {
    throw new Error('Stripe no devolvió la URL de pago.')
  }
  return { url: session.url, testMode: isStripeTestMode() }
}

/** La oferta de por vida termina el 1/1/2028 a las 0:00 (hora de España). */
const LIFETIME_OFFER_END_MS = Date.parse('2028-01-01T00:00:00+01:00')

let cachedPortalConfigurationId: string | null = null

/**
 * Al subir de plan desde el portal se cobra la diferencia en el momento. Con
 * «create_prorations» se cobraba en la siguiente renovación, y si se daba de baja
 * antes disfrutaba del plan caro sin pagarlo.
 */
const PORTAL_PRORATION = 'always_invoice' as const

/**
 * Configuración del portal de Lunelia (metadata adelia=planes): deja cambiar
 * entre Sala y Local y entre mensual y anual, además de tarjeta, facturas y
 * baja a fin de periodo. Sin ella, Stripe usa la suya por defecto.
 */
async function adeliaPortalConfigurationId(stripe: Stripe): Promise<string | null> {
  if (cachedPortalConfigurationId) {
    return cachedPortalConfigurationId
  }
  try {
    const list = await stripe.billingPortal.configurations.list({ active: true, limit: 50 })
    const existing = list.data.find((item) => item.metadata?.adelia === 'planes')
    if (existing && existing.features.subscription_update.proration_behavior !== PORTAL_PRORATION) {
      await stripe.billingPortal.configurations.update(existing.id, {
        features: { subscription_update: { proration_behavior: PORTAL_PRORATION } },
      })
    }
    cachedPortalConfigurationId = existing?.id ?? await createAdeliaPortalConfiguration(stripe)
  } catch (error) {
    console.warn('portal de Stripe:', error instanceof Error ? error.message : error)
    cachedPortalConfigurationId = null
  }
  return cachedPortalConfigurationId
}

/** La primera vez en cada modo (prueba o real) se crea sola, con los precios de los planes. */
async function createAdeliaPortalConfiguration(stripe: Stripe): Promise<string> {
  const priceIds = await Promise.all([
    getOrCreateSaasPrice(stripe, 'basic', 'monthly'),
    getOrCreateSaasPrice(stripe, 'basic', 'annual'),
    getOrCreateSaasPrice(stripe, 'premium', 'monthly'),
    getOrCreateSaasPrice(stripe, 'premium', 'annual'),
  ])
  const byProduct = new Map<string, string[]>()
  for (const priceId of priceIds) {
    const price = await stripe.prices.retrieve(priceId)
    const product = typeof price.product === 'string' ? price.product : price.product.id
    byProduct.set(product, [...(byProduct.get(product) ?? []), price.id])
  }
  const base = getAppBaseUrl().replace(/\/$/, '')
  const configuration = await stripe.billingPortal.configurations.create({
    business_profile: {
      headline: 'Lunelia · gestiona tu plan',
      privacy_policy_url: `${base}/legal/privacidad`,
      terms_of_service_url: `${base}/legal/terminos`,
    },
    default_return_url: `${base}/panel?tab=plan`,
    features: {
      customer_update: { enabled: true, allowed_updates: ['email', 'address', 'name', 'tax_id'] },
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      subscription_cancel: {
        enabled: true,
        mode: 'at_period_end',
        cancellation_reason: {
          enabled: true,
          options: ['too_expensive', 'missing_features', 'switched_service', 'unused', 'other'],
        },
      },
      subscription_update: {
        enabled: true,
        default_allowed_updates: ['price'],
        proration_behavior: PORTAL_PRORATION,
        products: [...byProduct].map(([product, prices]) => ({ product, prices })),
      },
    },
    metadata: { adelia: 'planes' },
  })
  return configuration.id
}

/** Portal de Stripe: cambiar de plan o de periodo, tarjeta, facturas y baja. */
export async function createSaasBillingPortalSession(companyId: string, appUrl?: string): Promise<string> {
  const companySnap = await adminDb.collection(COLLECTIONS.companies).doc(companyId).get()
  const stripe = createStripeClient()
  const customerId = await existingStripeCustomerId(
    stripe,
    typeof companySnap.data()?.stripeBillingCustomerId === 'string'
      ? companySnap.data()!.stripeBillingCustomerId as string
      : '',
  )
  if (!customerId) {
    throw new SaasCheckoutBlockedError('Todavía no tienes pagos con Stripe.')
  }
  const base = (appUrl || getAppBaseUrl()).replace(/\/$/, '')
  const configuration = await adeliaPortalConfigurationId(stripe)
  const portal = await stripe.billingPortal.sessions.create({
    customer: customerId,
    ...(configuration ? { configuration } : {}),
    locale: 'es',
    return_url: `${base}/panel?tab=plan`,
  })
  return portal.url
}

export async function readPublicSaasCheckoutSession(sessionId: string): Promise<{
  planId: string
  planName: string
  email: string
  phone: string
  restaurantName: string
  city: string
  paid: boolean
  testMode: boolean
  amountLabel: string
  companyId: string
} | null> {
  if (!isStripeConfigured()) {
    return null
  }

  const stripe = createStripeClient()
  const session = await stripe.checkout.sessions.retrieve(sessionId)

  if (session.metadata?.type !== SAAS_CHECKOUT_META) {
    return null
  }

  const planId = parseSaasCheckoutPlanId(session.metadata.planId)
  const spec = planId ? SAAS_CHECKOUT_PLANS[planId] : null
  const paid = session.payment_status === 'paid' || session.status === 'complete'

  // Solo lectura: el aprovisionamiento de plan/empresa vive en el webhook.
  // Un GET no debe escribir en Firestore (auditoría / abuso de refresh).

  const amount = session.amount_total
  const amountLabel =
    typeof amount === 'number'
      ? new Intl.NumberFormat('es-ES', { style: 'currency', currency: (session.currency ?? 'eur').toUpperCase() }).format(amount / 100)
      : spec
        ? `${spec.amountCents / 100} €`
        : ''

  const leadSnap = await adminDb.collection(COLLECTIONS.saasSubscriptions).doc(sessionId).get()
  const companyId = session.metadata?.companyId?.trim()
    || (typeof leadSnap.data()?.companyId === 'string' ? leadSnap.data()?.companyId as string : '')

  return {
    planId: planId ?? '',
    planName: spec?.name ?? session.metadata.planName ?? '',
    email: session.customer_details?.email ?? session.customer_email ?? '',
    phone: session.customer_details?.phone ?? '',
    restaurantName: customText(session, 'restaurant_name'),
    city: customText(session, 'city'),
    paid,
    testMode: session.livemode !== true,
    amountLabel,
    companyId,
  }
}

async function claimPlanReceipt(receiptId: string): Promise<boolean> {
  const ref = adminDb.collection(COLLECTIONS.saasReceipts).doc(receiptId)
  try {
    return await adminDb.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref)
      if (snap.exists) {
        return false
      }
      transaction.set(ref, { sentAt: FieldValue.serverTimestamp() })
      return true
    })
  } catch (error) {
    console.error('Plan receipt claim error:', error)
    return false
  }
}

async function releasePlanReceipt(receiptId: string): Promise<void> {
  await adminDb.collection(COLLECTIONS.saasReceipts).doc(receiptId).delete().catch(() => undefined)
}

async function loadInvoice(invoiceRef: Stripe.Checkout.Session['invoice']): Promise<Stripe.Invoice | null> {
  if (!invoiceRef) {
    return null
  }
  if (typeof invoiceRef !== 'string') {
    return invoiceRef
  }
  try {
    return await createStripeClient().invoices.retrieve(invoiceRef)
  } catch {
    return null
  }
}

async function sendPaidPlanReceiptFromCheckout(session: Stripe.Checkout.Session): Promise<void> {
  // Con prueba gratis no hay cobro todavía: el recibo llega con la primera factura.
  if (!session.amount_total) {
    return
  }
  if (session.payment_status !== 'paid' && session.status !== 'complete') {
    return
  }
  const planId = parseSaasCheckoutPlanId(session.metadata?.planId)
  if (!planId) {
    return
  }

  const invoice = await loadInvoice(session.invoice)
    ?? await loadInvoice(
      await createStripeClient().checkout.sessions.retrieve(session.id, { expand: ['invoice'] })
        .then((full) => full.invoice)
        .catch(() => null),
    )
  const receiptId = invoice?.id || session.id
  if (!(await claimPlanReceipt(receiptId))) {
    return
  }

  const companyId = session.metadata?.companyId?.trim() || ''
  let restaurantName = customText(session, 'restaurant_name')
  let contactEmail = ''
  if (companyId) {
    const companySnap = await adminDb.collection(COLLECTIONS.companies).doc(companyId).get()
    const data = companySnap.data()
    restaurantName = restaurantName || (typeof data?.name === 'string' ? data.name : '')
    contactEmail = typeof data?.contactEmail === 'string' ? data.contactEmail : ''
  }

  const to = (session.customer_details?.email || session.customer_email || contactEmail || '').trim()
  if (!isValidClientEmail(to)) {
    await releasePlanReceipt(receiptId)
    return
  }

  try {
    await sendPlanPaymentReceiptEmail({
      to,
      restaurantName,
      planId,
      amountCents: session.amount_total ?? SAAS_CHECKOUT_PLANS[planId].amountCents,
      paidAt: session.created ? new Date(session.created * 1000) : new Date(),
      currency: session.currency ?? 'eur',
      invoiceNumber: invoice?.number ?? undefined,
      invoiceUrl: invoice?.hosted_invoice_url ?? undefined,
      invoicePdfUrl: invoice?.invoice_pdf ?? undefined,
      renewal: false,
      period: sessionPeriod(session),
    })
  } catch (error) {
    await releasePlanReceipt(receiptId)
    throw error
  }
}

async function sendPaidPlanReceiptFromInvoice(invoice: Stripe.Invoice): Promise<void> {
  if (invoice.status !== 'paid') {
    return
  }
  if (invoice.billing_reason === 'subscription_create') {
    return
  }
  // Sin cobro real (abono por bajar de plan, o pagado con saldo a favor): no hay recibo.
  if (!invoice.amount_paid || invoice.amount_paid <= 0) {
    return
  }

  const receiptId = invoice.id
  if (!(await claimPlanReceipt(receiptId))) {
    return
  }

  const companyId = invoiceCompanyId(invoice)
  let restaurantName = ''
  let contactEmail = ''
  const rawInvoice = invoice as unknown as Record<string, unknown>
  const subscriptionDetails = rawInvoice.subscription_details as { metadata?: Record<string, string> } | undefined
  let planId = parseSaasCheckoutPlanId(subscriptionDetails?.metadata?.planId)
    ?? parseSaasCheckoutPlanId(invoice.lines?.data?.[0]?.metadata?.planId)
    ?? parseSaasCheckoutPlanId(invoice.metadata?.planId)

  if (companyId) {
    const companySnap = await adminDb.collection(COLLECTIONS.companies).doc(companyId).get()
    const data = companySnap.data()
    restaurantName = typeof data?.name === 'string' ? data.name : ''
    contactEmail = typeof data?.contactEmail === 'string' ? data.contactEmail : ''
    if (!planId) {
      planId = parseSaasCheckoutPlanId(data?.planId)
    }
  }

  if (!planId) {
    await releasePlanReceipt(receiptId)
    return
  }

  const to = (invoice.customer_email || contactEmail || '').trim()
  if (!isValidClientEmail(to)) {
    await releasePlanReceipt(receiptId)
    return
  }

  try {
    await sendPlanPaymentReceiptEmail({
      to,
      restaurantName,
      planId,
      amountCents: invoice.amount_paid || invoice.total || SAAS_CHECKOUT_PLANS[planId].amountCents,
      paidAt: invoice.status_transitions?.paid_at
        ? new Date(invoice.status_transitions.paid_at * 1000)
        : new Date(),
      currency: invoice.currency ?? 'eur',
      invoiceNumber: invoice.number ?? undefined,
      invoiceUrl: invoice.hosted_invoice_url ?? undefined,
      invoicePdfUrl: invoice.invoice_pdf ?? undefined,
      // Renovación o cambio de plan: «Pago recibido» (la bienvenida va con el primer pago).
      renewal: true,
      period: invoicePeriod(invoice),
    })
  } catch (error) {
    await releasePlanReceipt(receiptId)
    throw error
  }
}

function sessionPeriod(session: Stripe.Checkout.Session): 'monthly' | 'annual' | 'perpetual' {
  const billing = session.metadata?.billing
  if (billing === 'perpetual' || session.mode === 'payment') return 'perpetual'
  return billing === 'annual' ? 'annual' : 'monthly'
}

/**
 * Devuelve la parte no usada del último periodo pagado de una suscripción. true
 * si se devolvió (o no había nada que devolver); false si falló y conviene prorratear.
 */
async function refundUnusedSubscriptionTime(subscriptionId: string): Promise<boolean> {
  if (!subscriptionId) return true
  try {
    const stripe = createStripeClient()
    const subscription = await stripe.subscriptions.retrieve(subscriptionId, { expand: ['latest_invoice'] })
    if (!['active', 'past_due'].includes(subscription.status)) return true
    const raw = subscription as unknown as { current_period_start?: number; current_period_end?: number }
    const item = subscription.items.data[0] as unknown as { current_period_start?: number; current_period_end?: number } | undefined
    const start = item?.current_period_start ?? raw.current_period_start ?? 0
    const end = item?.current_period_end ?? raw.current_period_end ?? 0
    const invoice = subscription.latest_invoice as Stripe.Invoice | null
    if (!start || end <= start || !invoice || typeof invoice === 'string' || invoice.status !== 'paid' || !invoice.amount_paid) {
      return true
    }
    const unusedFraction = Math.min(1, Math.max(0, (end - Date.now() / 1000) / (end - start)))
    const amount = Math.floor(invoice.amount_paid * unusedFraction)
    if (amount < 50) return true
    const payments = await stripe.invoicePayments.list({ invoice: invoice.id, limit: 1 })
    const paymentIntentId = stripeObjectId(payments.data[0]?.payment?.payment_intent)
    if (!paymentIntentId) return false
    await stripe.refunds.create(
      { payment_intent: paymentIntentId, amount, metadata: { adelia: 'lifetime_upgrade', subscriptionId } },
      { idempotencyKey: `lifetime-refund-${subscriptionId}` },
    )
    return true
  } catch (error) {
    console.error('No se pudo devolver lo no usado de la suscripción', subscriptionId, error)
    return false
  }
}

/** Cancela en Stripe una suscripción que ya no se usa (cambio a otra o a «de por vida»). */
async function cancelReplacedStripeSubscription(
  subscriptionId: string,
  keepId: string,
  options: { prorate?: boolean } = {},
): Promise<void> {
  if (!subscriptionId || subscriptionId === keepId) {
    return
  }
  try {
    // Con prorrateo, lo no usado queda como saldo a favor en Stripe.
    await createStripeClient().subscriptions.cancel(subscriptionId, { prorate: options.prorate ?? true })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (!message.includes('No such subscription') && !message.includes('canceled')) {
      console.error('No se pudo cancelar la suscripción anterior', subscriptionId, error)
    }
  }
}

/**
 * Da el plan pagado a partir de un Checkout de Stripe completado. Se llama desde
 * el webhook y al volver del pago (confirmación); es idempotente.
 */
/** true si el pago único ya se devolvió entero (como al quitar el plan por devolución). */
async function isPaymentRefunded(paymentIntentId: string): Promise<boolean> {
  const intent = await createStripeClient().paymentIntents.retrieve(paymentIntentId, { expand: ['latest_charge'] })
  const charge = intent.latest_charge
  return Boolean(charge && typeof charge === 'object' && charge.refunded)
}

async function upsertSaasSubscriptionFromCheckout(
  session: Stripe.Checkout.Session,
  options: { sendReceipt?: boolean } = {},
): Promise<{ granted: boolean; planId: SaasCheckoutPlanId | null }> {
  const { sendReceipt = true } = options
  if (session.metadata?.type !== SAAS_CHECKOUT_META) {
    return { granted: false, planId: null }
  }
  const planId = parseSaasCheckoutPlanId(session.metadata.planId)
  if (!planId) {
    return { granted: false, planId: null }
  }
  // Pagado, o suscripción con prueba gratis (no hay cobro hasta que acabe).
  const settled = session.status === 'complete'
    && (session.payment_status === 'paid' || session.payment_status === 'no_payment_required')
  const period = sessionPeriod(session)
  const companyId = session.metadata.companyId?.trim() || session.client_reference_id?.trim() || ''
  const customerId = stripeObjectId(session.customer)
  const subscriptionId = stripeObjectId(session.subscription)
  const paymentIntentId = stripeObjectId(session.payment_intent)
  const receiptRef = adminDb.collection(COLLECTIONS.saasSubscriptions).doc(session.id)
  const alreadyApplied = Boolean((await receiptRef.get()).data()?.grantedAt)

  await receiptRef.set(
    {
      type: SAAS_CHECKOUT_META,
      planId,
      planName: SAAS_CHECKOUT_PLANS[planId].name,
      billing: period,
      status: settled ? 'paid' : (session.status ?? 'open'),
      customerEmail: session.customer_details?.email ?? session.customer_email ?? '',
      customerName: session.customer_details?.name ?? '',
      companyId: companyId || null,
      stripeCustomerId: customerId || null,
      stripeSubscriptionId: subscriptionId || null,
      stripePaymentIntentId: paymentIntentId || null,
      amountTotal: session.amount_total ?? null,
      currency: session.currency ?? 'eur',
      livemode: session.livemode === true,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  )

  if (!settled || !companyId) {
    return { granted: false, planId }
  }

  const companyRef = adminDb.collection(COLLECTIONS.companies).doc(companyId)
  const companySnap = await companyRef.get()
  if (!companySnap.exists) {
    return { granted: false, planId }
  }
  const company = companySnap.data() ?? {}
  const previousSubscriptionId = typeof company.stripeSubscriptionId === 'string' ? company.stripeSubscriptionId : ''

  // Cada pago da el plan una sola vez. Volver a mandar un pago antiguo (de una
  // suscripción ya cancelada o un pago único devuelto) no lo reactiva ni cancela
  // la suscripción que el local tiene ahora.
  if (alreadyApplied) {
    const current = company.planId === planId && (period === 'perpetual'
      ? company.lifetimeOrderId === (paymentIntentId || session.id)
      : company.stripeSubscriptionId === subscriptionId)
    return { granted: current, planId }
  }

  if (period === 'perpetual') {
    // Pago único: plan Local para siempre. Lo que pagaba antes se cancela.
    if (company.lifetimeOrderId === paymentIntentId && company.planBilling === 'perpetual') {
      return { granted: true, planId }
    }
    if (paymentIntentId && await isPaymentRefunded(paymentIntentId)) {
      return { granted: false, planId }
    }
    await companyRef.set(
      {
        planId,
        planBilling: 'perpetual',
        planStartedAt: FieldValue.serverTimestamp(),
        planLastPaidAt: FieldValue.serverTimestamp(),
        planPaymentState: FieldValue.delete(),
        planPaymentFailedAt: FieldValue.delete(),
        pendingPlanId: FieldValue.delete(),
        pendingPlanAt: FieldValue.delete(),
        lifetimeOrderId: paymentIntentId || session.id,
        lifetimeProvider: 'stripe',
        stripeBillingCustomerId: customerId || company.stripeBillingCustomerId || null,
        stripeSubscriptionId: FieldValue.delete(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    )
    // Lo pagado y no usado de la suscripción anterior se devuelve a la tarjeta:
    // como saldo a favor no serviría, porque el plan de por vida no tiene más facturas.
    const refunded = await refundUnusedSubscriptionTime(previousSubscriptionId)
    await cancelReplacedStripeSubscription(previousSubscriptionId, '', { prorate: !refunded })
  } else {
    let trialing = false
    if (subscriptionId) {
      // Si falla la lectura, el error sube: el aviso de Stripe se reintentará.
      const subscription = await createStripeClient().subscriptions.retrieve(subscriptionId)
      if (!LIVE_SUBSCRIPTION_STATUSES.has(subscription.status)) {
        return { granted: false, planId }
      }
      trialing = subscription.status === 'trialing'
    }
    await companyRef.set(
      {
        planId,
        planBilling: period,
        planStartedAt: previousSubscriptionId === subscriptionId && company.planStartedAt
          ? company.planStartedAt
          : FieldValue.serverTimestamp(),
        ...(trialing ? {} : { planLastPaidAt: FieldValue.serverTimestamp() }),
        ...(trialing || company.planTrialUsedAt ? { planTrialUsedAt: company.planTrialUsedAt ?? FieldValue.serverTimestamp() } : {}),
        planPaymentState: FieldValue.delete(),
        planPaymentFailedAt: FieldValue.delete(),
        stripeBillingCustomerId: customerId || null,
        stripeSubscriptionId: subscriptionId || null,
        pendingPlanId: FieldValue.delete(),
        pendingPlanAt: FieldValue.delete(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    )
    await cancelReplacedStripeSubscription(previousSubscriptionId, subscriptionId)
  }
  await applyPlanFeatureLimits(companyId, planId)
  await receiptRef.set({ grantedAt: FieldValue.serverTimestamp() }, { merge: true })

  if (sendReceipt) {
    await sendPaidPlanReceiptFromCheckout(session).catch((error) => {
      console.error('Plan payment receipt error:', error)
    })
  }
  return { granted: true, planId }
}

/**
 * Al volver del pago: el restaurante pide confirmar su Checkout. Se lee de
 * Stripe (no de la URL) y solo vale si el pago es de ese mismo restaurante.
 */
export async function confirmSaasCheckoutForCompany(companyId: string, sessionId: string): Promise<{
  granted: boolean
  planId: SaasCheckoutPlanId | null
  billing: 'monthly' | 'annual' | 'perpetual' | null
}> {
  if (!isStripeConfigured() || !/^cs_[A-Za-z0-9_]+$/.test(sessionId)) {
    return { granted: false, planId: null, billing: null }
  }
  const session = await createStripeClient().checkout.sessions.retrieve(sessionId)
  const owner = session.metadata?.companyId?.trim() || session.client_reference_id?.trim() || ''
  if (session.metadata?.type !== SAAS_CHECKOUT_META || owner !== companyId) {
    return { granted: false, planId: null, billing: null }
  }
  const result = await upsertSaasSubscriptionFromCheckout(session)
  return { ...result, billing: sessionPeriod(session) }
}

/**
 * Devolución completa de una cuota (mensual o anual) de la suscripción actual:
 * ese periodo ya no está pagado, así que se da de baja la suscripción (no se
 * vuelve a cobrar) y el restaurante pasa a Mesa.
 * Una devolución de una suscripción antigua o de una fianza no toca el plan.
 */
/** Factura a la que pertenece un cobro (vacío si no es de una factura). */
async function invoiceIdForPaymentIntent(paymentIntentId: string): Promise<string> {
  if (!paymentIntentId) {
    return ''
  }
  try {
    const payments = await createStripeClient().invoicePayments.list({
      payment: { type: 'payment_intent', payment_intent: paymentIntentId },
      limit: 1,
    })
    return stripeObjectId(payments.data[0]?.invoice)
  } catch {
    return ''
  }
}

async function cancelSubscriptionOnFullRefund(paymentIntentId: string): Promise<void> {
  const invoiceId = await invoiceIdForPaymentIntent(paymentIntentId)
  if (!invoiceId) {
    return
  }
  const invoice = await createStripeClient().invoices.retrieve(invoiceId)
  const subscriptionId = invoiceSubscriptionId(invoice)
  if (!subscriptionId) {
    return
  }
  const matches = await adminDb
    .collection(COLLECTIONS.companies)
    .where('stripeSubscriptionId', '==', subscriptionId)
    .limit(1)
    .get()
  if (matches.empty) {
    return
  }
  // Solo la factura del periodo en curso quita el plan: devolver un mes antiguo o
  // un ajuste pequeño no debe dar de baja una suscripción que sigue pagada.
  const subscription = await createStripeClient().subscriptions.retrieve(subscriptionId)
  if (stripeObjectId(subscription.latest_invoice) !== invoiceId) {
    return
  }
  const companyRef = matches.docs[0].ref
  // Sin prorrateo: el dinero ya se ha devuelto, no debe quedar además saldo a favor.
  await cancelReplacedStripeSubscription(subscriptionId, '', { prorate: false })
  await companyRef.set(
    {
      planId: 'free',
      planBilling: null,
      planPaymentState: 'refunded',
      planRefundedAt: FieldValue.serverTimestamp(),
      planStartedAt: FieldValue.delete(),
      stripeSubscriptionId: FieldValue.delete(),
      pendingPlanId: FieldValue.delete(),
      pendingPlanAt: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  )
  await applyPlanFeatureLimits(companyRef.id, 'free')
}

/** Devolución completa del pago único: se retira el plan de por vida. */
async function revokeLifetimeOnRefund(charge: Stripe.Charge): Promise<void> {
  const paymentIntentId = stripeObjectId(charge.payment_intent)
  if (!paymentIntentId || !charge.refunded) {
    return
  }
  const matches = await adminDb
    .collection(COLLECTIONS.companies)
    .where('lifetimeOrderId', '==', paymentIntentId)
    .limit(1)
    .get()
  if (matches.empty) {
    await cancelSubscriptionOnFullRefund(paymentIntentId)
    return
  }
  const companyRef = matches.docs[0].ref
  await companyRef.set(
    {
      planId: 'free',
      planBilling: null,
      lifetimeOrderId: FieldValue.delete(),
      lifetimeRefundedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  )
  await applyPlanFeatureLimits(companyRef.id, 'free')
}

function stripeObjectId(value: unknown): string {
  if (typeof value === 'string' && value) {
    return value
  }
  if (value && typeof value === 'object' && 'id' in value) {
    const id = (value as { id?: unknown }).id
    return typeof id === 'string' ? id : ''
  }
  return ''
}

function invoiceSubscriptionId(invoice: Stripe.Invoice): string {
  const raw = invoice as unknown as Record<string, unknown>
  const direct = stripeObjectId(raw.subscription)
  if (direct) {
    return direct
  }
  const parent = raw.parent as Record<string, unknown> | undefined
  const details = parent?.subscription_details as Record<string, unknown> | undefined
  return stripeObjectId(details?.subscription)
}

function invoiceCompanyId(invoice: Stripe.Invoice): string {
  const raw = invoice as unknown as Record<string, unknown>
  const details = raw.subscription_details as { metadata?: Record<string, string> } | undefined
  if (details?.metadata?.companyId) {
    return details.metadata.companyId
  }
  const parent = raw.parent as Record<string, unknown> | undefined
  const parentDetails = parent?.subscription_details as { metadata?: Record<string, string> } | undefined
  return parentDetails?.metadata?.companyId ?? invoice.lines?.data?.[0]?.metadata?.companyId ?? ''
}

async function markCompanyPaidFromInvoice(invoice: Stripe.Invoice): Promise<void> {
  const subscriptionId = invoiceSubscriptionId(invoice)

  if (!subscriptionId || invoice.status !== 'paid') {
    return
  }

  const resolvedCompanyId = invoiceCompanyId(invoice)

  if (!resolvedCompanyId) {
    const matches = await adminDb
      .collection(COLLECTIONS.saasSubscriptions)
      .where('stripeSubscriptionId', '==', subscriptionId)
      .limit(1)
      .get()

    if (!matches.empty) {
      await matches.docs[0].ref.set(
        {
          status: 'paid',
          lastInvoicePaidAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      )
    }
    return
  }

  const paidCompany = (await adminDb.collection(COLLECTIONS.companies).doc(resolvedCompanyId).get()).data()
  if (paidCompany && isStaleSubscription(paidCompany, subscriptionId)) {
    return
  }
  await adminDb.collection(COLLECTIONS.companies).doc(resolvedCompanyId).set(
    {
      planLastPaidAt: FieldValue.serverTimestamp(),
      // Un cobro correcto sale del estado de impago.
      planPaymentState: FieldValue.delete(),
      planPaymentFailedAt: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  )
  await sendPaidPlanReceiptFromInvoice(invoice).catch((error) => {
    console.error('Plan invoice receipt error:', error)
  })
}

function invoicePeriod(invoice: Stripe.Invoice): 'monthly' | 'annual' {
  const line = invoice.lines?.data?.[0] as unknown as { price?: { recurring?: { interval?: string }; lookup_key?: string | null } } | undefined
  const fromKey = saasPlanFromLookupKey(line?.price?.lookup_key)
  if (fromKey?.period === 'annual' || line?.price?.recurring?.interval === 'year') return 'annual'
  const raw = invoice as unknown as Record<string, unknown>
  const details = raw.subscription_details as { metadata?: Record<string, string> } | undefined
  return details?.metadata?.billing === 'annual' ? 'annual' : 'monthly'
}

function invoicePlanId(invoice: Stripe.Invoice): SaasCheckoutPlanId | null {
  const raw = invoice as unknown as Record<string, unknown>
  const subDetails = raw.subscription_details as { metadata?: Record<string, string> } | undefined
  return parseSaasCheckoutPlanId(subDetails?.metadata?.planId)
    ?? parseSaasCheckoutPlanId(invoice.lines?.data?.[0]?.metadata?.planId)
    ?? parseSaasCheckoutPlanId(invoice.metadata?.planId)
}

/**
 * Marca a la empresa como "en impago" cuando falla un cobro mensual y avisa por
 * correo (una sola vez por factura). No baja el plan todavía: Stripe reintenta
 * varios días; si acaba en `unpaid`/`canceled`, `syncCompanyFromStripeSubscription`
 * lo baja a `free`.
 */
async function flagCompanyPaymentFailed(invoice: Stripe.Invoice): Promise<void> {
  const subscriptionId = invoiceSubscriptionId(invoice)
  if (!subscriptionId) {
    return
  }

  let companyId = invoiceCompanyId(invoice)
  if (!companyId) {
    const matches = await adminDb
      .collection(COLLECTIONS.companies)
      .where('stripeSubscriptionId', '==', subscriptionId)
      .limit(1)
      .get()
    companyId = matches.empty ? '' : matches.docs[0].id
  }
  if (!companyId) {
    return
  }

  const companyRef = adminDb.collection(COLLECTIONS.companies).doc(companyId)
  const companySnap = await companyRef.get()
  const data = companySnap.data() ?? {}
  if (!companySnap.exists || isStaleSubscription(data, subscriptionId)) {
    return
  }

  await companyRef.set(
    {
      planPaymentState: 'past_due',
      planPaymentFailedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  )

  // Un aviso por factura, no en cada reintento.
  if (!(await claimPlanReceipt(`failed:${invoice.id}`))) {
    return
  }

  const planId = invoicePlanId(invoice)
    ?? parseSaasCheckoutPlanId(data.planId)
  if (!planId) {
    return
  }

  const to = (
    invoice.customer_email
    || (typeof data.contactEmail === 'string' ? data.contactEmail : '')
    || ''
  ).trim()
  if (!isValidClientEmail(to)) {
    await releasePlanReceipt(`failed:${invoice.id}`)
    return
  }

  let updateUrl: string | undefined
  const customerId = typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id
  if (customerId) {
    try {
      const portal = await createStripeClient().billingPortal.sessions.create({
        customer: customerId,
        return_url: `${getAppBaseUrl().replace(/\/$/, '')}/panel?tab=plan`,
      })
      updateUrl = portal.url
    } catch {
      // El portal de facturación puede no estar configurado; usamos la factura.
    }
  }

  try {
    await sendPlanPaymentFailedEmail({
      to,
      restaurantName: typeof data.name === 'string' ? data.name : '',
      planId,
      amountCents: invoice.amount_due || SAAS_CHECKOUT_PLANS[planId].amountCents,
      period: data.planBilling === 'annual' ? 'annual' : 'monthly',
      currency: invoice.currency ?? 'eur',
      updateUrl,
      invoiceUrl: invoice.hosted_invoice_url ?? undefined,
    })
  } catch (error) {
    await releasePlanReceipt(`failed:${invoice.id}`)
    console.error('Plan payment failed email error:', error)
  }
}

/** Local de una factura: por sus datos o, si no los trae, por su suscripción. */
async function resolveInvoiceCompanyId(invoice: Stripe.Invoice): Promise<string> {
  const direct = invoiceCompanyId(invoice)
  if (direct) {
    return direct
  }
  const subscriptionId = invoiceSubscriptionId(invoice)
  if (!subscriptionId) {
    return ''
  }
  const matches = await adminDb
    .collection(COLLECTIONS.companies)
    .where('stripeSubscriptionId', '==', subscriptionId)
    .limit(1)
    .get()
  return matches.empty ? '' : matches.docs[0].id
}

/** Solo las facturas de los planes (no otras cosas de la cuenta de Stripe). */
async function isPlanInvoice(invoice: Stripe.Invoice, companyId: string): Promise<boolean> {
  if (!companyId) {
    return false
  }
  const raw = invoice as unknown as Record<string, unknown>
  const subscriptionDetails = raw.subscription_details as { metadata?: Record<string, string> } | undefined
  const parent = raw.parent as { subscription_details?: { metadata?: Record<string, string> } } | undefined
  const planId = parseSaasCheckoutPlanId(subscriptionDetails?.metadata?.planId)
    ?? parseSaasCheckoutPlanId(parent?.subscription_details?.metadata?.planId)
    ?? parseSaasCheckoutPlanId(invoice.lines?.data?.[0]?.metadata?.planId)
    ?? parseSaasCheckoutPlanId(invoice.metadata?.planId)
  const subscriptionId = invoiceSubscriptionId(invoice)
  // La factura del pago único (de por vida) ya se apunta como pago en el libro
  // (fila «ord_»): contarla también como factura duplicaba los ingresos.
  if (!subscriptionId && invoice.metadata?.billing === 'perpetual') {
    return false
  }
  return Boolean(planId) || Boolean(subscriptionId)
}

/**
 * Un aviso de cobro de una suscripción que el local ya no tiene (la cambió o pasó
 * al plan de por vida) no toca su estado de pago: ni lo marca en impago ni lo quita.
 */
function isStaleSubscription(company: FirebaseFirestore.DocumentData, subscriptionId: string): boolean {
  if (company.planBilling === 'perpetual' && company.planId !== 'free') return true
  const stored = typeof company.stripeSubscriptionId === 'string' ? company.stripeSubscriptionId : ''
  return Boolean(stored) && stored !== subscriptionId
}

export async function handleSaasStripeEvent(event: Stripe.Event): Promise<void> {
  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    const session = event.data.object as Stripe.Checkout.Session
    await upsertSaasSubscriptionFromCheckout(session)
    // El pago único (de por vida) no tiene factura: se apunta aquí en el libro de cobros.
    if (session.mode === 'payment' && session.metadata?.type === SAAS_CHECKOUT_META) {
      const companyId = session.metadata.companyId?.trim() || session.client_reference_id?.trim() || ''
      await recordStripeLifetimePayment(session, companyId)
    }
    return
  }

  if (event.type === 'charge.refunded') {
    const charge = event.data.object as Stripe.Charge
    await revokeLifetimeOnRefund(charge)
    await recordStripePlanRefund(charge, await invoiceIdForPaymentIntent(stripeObjectId(charge.payment_intent)))
    return
  }

  if (event.type === 'invoice.paid') {
    const invoice = event.data.object as Stripe.Invoice
    await markCompanyPaidFromInvoice(invoice)
    const companyId = await resolveInvoiceCompanyId(invoice)
    if (await isPlanInvoice(invoice, companyId)) {
      await recordStripePlanInvoice(invoice, 'paid', companyId, event.livemode)
    }
    return
  }

  if (event.type === 'invoice.payment_failed') {
    const invoice = event.data.object as Stripe.Invoice
    await flagCompanyPaymentFailed(invoice)
    const companyId = await resolveInvoiceCompanyId(invoice)
    if (await isPlanInvoice(invoice, companyId)) {
      await recordStripePlanInvoice(invoice, 'failed', companyId, event.livemode)
    }
    return
  }

  if (
    event.type === 'customer.subscription.updated'
    || event.type === 'customer.subscription.deleted'
    || event.type === 'customer.subscription.created'
  ) {
    await syncCompanyFromStripeSubscription(event.data.object as Stripe.Subscription)
  }
}
