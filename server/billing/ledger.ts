import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import type Stripe from 'stripe'
import { adminDb } from '../firebase-admin.ts'

/**
 * Libro de cobros de los planes: una fila por factura (cuota) o pago único (de
 * por vida). Es lo que lee el panel de administración para los ingresos. Los
 * importes van en céntimos. Las filas antiguas de Lemon Squeezy siguen aquí
 * (`source: 'lemonsqueezy'`) como historial.
 */
export const BILLING_LEDGER = 'billingLedger'

type LedgerStatus = 'paid' | 'refunded' | 'failed'

function text(value: unknown, max = 200): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function cents(value: unknown): number {
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(number) ? Math.round(number) : 0
}

function fromUnix(seconds: unknown): Timestamp {
  return typeof seconds === 'number' && seconds > 0
    ? Timestamp.fromMillis(seconds * 1000)
    : Timestamp.now()
}

async function companyFields(companyId: string) {
  if (!companyId) {
    return { companyId: '', companyName: '', planId: '', municipality: '' }
  }
  const data = (await adminDb.collection('companies').doc(companyId).get()).data() ?? {}
  return {
    companyId,
    companyName: text(data.name, 160),
    planId: text(data.planId, 40),
    municipality: text(data.municipality, 120),
  }
}

/** Impuestos de la factura (API nueva: `total_taxes`; antigua: `tax`). */
function invoiceTaxCents(invoice: Stripe.Invoice): number {
  const raw = invoice as unknown as Record<string, unknown>
  if (Array.isArray(raw.total_taxes)) {
    return (raw.total_taxes as Array<{ amount?: unknown }>).reduce((sum, tax) => sum + cents(tax?.amount), 0)
  }
  return cents(raw.tax)
}

/**
 * Cuota de un plan cobrada (o fallida). Las facturas sin cobro real (pagadas
 * con saldo a favor) no se apuntan. Nunca rompe el webhook.
 */
export async function recordStripePlanInvoice(
  invoice: Stripe.Invoice,
  status: Extract<LedgerStatus, 'paid' | 'failed'>,
  companyId: string,
  livemode: boolean,
): Promise<void> {
  const totalCents = status === 'paid' ? cents(invoice.amount_paid) : cents(invoice.amount_due)
  if (!invoice.id || totalCents <= 0) {
    return
  }
  const taxCents = invoiceTaxCents(invoice)
  const paidAt = status === 'paid'
    ? fromUnix(invoice.status_transitions?.paid_at ?? invoice.created)
    : fromUnix(invoice.created)
  try {
    const docRef = adminDb.collection(BILLING_LEDGER).doc(`inv_${invoice.id}`)
    // Si ya se devolvió, no se pisa la devolución con un «pagado» repetido.
    const existing = (await docRef.get()).data()
    if (existing?.status === 'refunded') {
      return
    }
    await docRef.set({
      source: 'stripe',
      kind: 'subscription',
      externalId: invoice.id,
      status,
      currency: text(invoice.currency, 8).toUpperCase() || 'EUR',
      totalCents,
      taxCents,
      subtotalCents: Math.max(0, totalCents - taxCents),
      refundedCents: 0,
      netCents: status === 'failed' ? 0 : totalCents,
      billingReason: text(invoice.billing_reason, 40),
      productName: text(invoice.lines?.data?.[0]?.description, 120),
      variantName: '',
      customerEmail: text(invoice.customer_email, 160).toLowerCase(),
      customerName: text(invoice.customer_name, 160),
      subscriptionId: '',
      invoiceUrl: text(invoice.hosted_invoice_url, 500),
      cardBrand: '',
      testMode: !livemode,
      paidAt,
      ...(await companyFields(companyId)),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true })
  } catch (error) {
    console.error('Billing ledger (factura) error:', invoice.id, error)
  }
}

/** Pago único del plan de por vida. Nunca rompe el webhook. */
export async function recordStripeLifetimePayment(
  session: Stripe.Checkout.Session,
  companyId: string,
): Promise<void> {
  const paymentIntentId = typeof session.payment_intent === 'string'
    ? session.payment_intent
    : session.payment_intent?.id ?? ''
  const totalCents = cents(session.amount_total)
  if (!paymentIntentId || totalCents <= 0 || session.payment_status !== 'paid') {
    return
  }
  const taxCents = cents(session.total_details?.amount_tax)
  try {
    const docRef = adminDb.collection(BILLING_LEDGER).doc(`ord_${paymentIntentId}`)
    const existing = (await docRef.get()).data()
    if (existing?.status === 'refunded') {
      return
    }
    await docRef.set({
      source: 'stripe',
      kind: 'order',
      externalId: paymentIntentId,
      status: 'paid',
      currency: text(session.currency, 8).toUpperCase() || 'EUR',
      totalCents,
      taxCents,
      subtotalCents: Math.max(0, totalCents - taxCents),
      refundedCents: 0,
      netCents: totalCents,
      billingReason: 'lifetime',
      productName: 'Plan de por vida',
      variantName: '',
      customerEmail: text(session.customer_details?.email, 160).toLowerCase(),
      customerName: text(session.customer_details?.name, 160),
      subscriptionId: '',
      invoiceUrl: '',
      cardBrand: '',
      testMode: session.livemode !== true,
      paidAt: fromUnix(session.created),
      ...(await companyFields(companyId)),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true })
  } catch (error) {
    console.error('Billing ledger (de por vida) error:', paymentIntentId, error)
  }
}

/**
 * Devolución de un cobro del plan: resta lo devuelto en su fila (la de la
 * factura o la del pago único). Si el cobro no es de un plan, no hay fila y no
 * se hace nada.
 */
export async function recordStripePlanRefund(
  charge: Stripe.Charge,
  invoiceId: string,
): Promise<void> {
  const paymentIntentId = typeof charge.payment_intent === 'string'
    ? charge.payment_intent
    : charge.payment_intent?.id ?? ''
  const docIds = [invoiceId ? `inv_${invoiceId}` : '', paymentIntentId ? `ord_${paymentIntentId}` : ''].filter(Boolean)
  try {
    for (const docId of docIds) {
      const docRef = adminDb.collection(BILLING_LEDGER).doc(docId)
      const row = (await docRef.get()).data()
      if (!row) {
        continue
      }
      const refundedCents = cents(charge.amount_refunded)
      const totalCents = cents(row.totalCents)
      await docRef.set({
        status: 'refunded',
        refundedCents,
        netCents: Math.max(0, totalCents - refundedCents),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true })
      return
    }
  } catch (error) {
    console.error('Billing ledger (devolución) error:', charge.id, error)
  }
}
