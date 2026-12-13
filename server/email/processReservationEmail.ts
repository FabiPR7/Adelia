import { FieldValue } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { parseCompanyEmailTemplates, type CompanyEmailTemplates } from './emailTemplateDefaults.ts'
import { isValidClientEmail } from './config.ts'
import type { ReservationEmailBuildData } from './buildReservationEmail.ts'
import { sendReservationConfirmationEmail } from './reservationConfirmation.ts'
import { sendReservationReceivedEmail } from './reservationReceived.ts'
import { sendReservationCancelledEmail } from './reservationCancelled.ts'
import { readCompanyOps } from '../data/companyOps.ts'
import { buildMarketingOptOutUrl, isMarketingOptedOut } from './marketingOptOut.ts'

async function loadReservationEmailPayload(
  reservationId: string,
  data: FirebaseFirestore.DocumentData,
): Promise<(Omit<ReservationEmailBuildData, 'kind' | 'template'> & { templates: CompanyEmailTemplates }) | null> {
  const email = typeof data.clientEmail === 'string' ? data.clientEmail.trim() : ''

  if (!isValidClientEmail(email)) {
    return null
  }

  const companyId = data.companyId as string | undefined
  const tableId = data.tableId as string | undefined
  const startTime = data.startTime?.toDate?.() as Date | undefined

  if (!companyId || !tableId || !startTime) {
    return null
  }

  const company = await readCompanyOps(companyId)
  const tableSnap = await adminDb.collection('tables').doc(tableId).get()

  if (!company) {
    console.warn(`Reservation ${reservationId}: company ${companyId} not found`)
    return null
  }

  const cancelToken = typeof data.cancelToken === 'string' ? data.cancelToken : ''
  // Sin ofertas si el cliente lo pidió al reservar o se dio de baja antes.
  const promotionsBlocked = data.marketingOptOut === true || await isMarketingOptedOut(email)

  const tableName = tableSnap.exists ? ((tableSnap.data()?.name as string) ?? 'Mesa') : 'Mesa'
  const emailTemplates = parseCompanyEmailTemplates(company.emailTemplates)

  return {
    to: email,
    clientName: (data.clientName as string) ?? 'Cliente',
    restaurantName: (company.name as string) ?? 'Restaurante',
    restaurantSlug: (company.slug as string) ?? '',
    restaurantLogoUrl: (company.logoUrl as string) ?? '',
    restaurantPhone: (company.phone as string) ?? '',
    restaurantLocation: (company.location as string) ?? '',
    restaurantWebsite: (company.website as string) ?? '',
    restaurantContactEmail: (company.contactEmail as string) ?? '',
    date: startTime,
    pax: Number(data.pax) || 1,
    tableName,
    notes: typeof data.notes === 'string' ? data.notes : '',
    cancelToken,
    promotionsBlocked,
    marketingOptOutUrl: buildMarketingOptOutUrl(reservationId, cancelToken),
    depositAmountCents: typeof data.depositAmountCents === 'number' ? data.depositAmountCents : null,
    depositPerGuestCents: typeof company.depositPerGuestCents === 'number'
      ? company.depositPerGuestCents
      : null,
    depositCancellationHours: typeof company.depositCancellationHours === 'number'
      ? company.depositCancellationHours
      : null,
    templates: emailTemplates,
  }
}

export async function processReservationReceivedEmail(
  reservationId: string,
  data: FirebaseFirestore.DocumentData,
  apiKey?: string,
): Promise<boolean> {
  if (data.receivedEmailSentAt) {
    return false
  }

  if (data.status === 'cancelled' || data.status === 'confirmed') {
    return false
  }

  const payload = await loadReservationEmailPayload(reservationId, data)

  if (!payload) {
    return false
  }

  const { templates, ...basePayload } = payload

  await sendReservationReceivedEmail(
    {
      ...basePayload,
      kind: 'received',
      template: templates.received,
      to: basePayload.to ?? '',
    },
    apiKey,
  )

  await adminDb.collection('reservations').doc(reservationId).update({
    receivedEmailSentAt: FieldValue.serverTimestamp(),
  })

  return true
}

/** Avisa al cliente de que su reserva se ha cancelado (por él o por el restaurante). Una sola vez. */
export async function processReservationCancelledEmail(
  reservationId: string,
  data: FirebaseFirestore.DocumentData,
  apiKey?: string,
): Promise<boolean> {
  if (data.cancelledEmailSentAt || data.status !== 'cancelled') {
    return false
  }

  // «No vino» se guarda como cancelada con noShow: no es que el restaurante la
  // cancelara. El cliente ya recibe en la app «No acudiste a tu reserva».
  if (data.noShow === true) {
    return false
  }

  const payload = await loadReservationEmailPayload(reservationId, data)

  if (!payload || !payload.to) {
    return false
  }

  const depositStatus = data.depositStatus === 'captured' || data.depositStatus === 'released'
    ? data.depositStatus
    : null

  await sendReservationCancelledEmail(
    {
      to: payload.to,
      clientName: payload.clientName,
      restaurantName: payload.restaurantName,
      restaurantSlug: payload.restaurantSlug,
      restaurantPhone: payload.restaurantPhone,
      date: payload.date,
      pax: payload.pax,
      cancelledBy: data.cancelledBy === 'client' ? 'client' : 'restaurant',
      depositOutcome: depositStatus,
      depositAmountCents: payload.depositAmountCents ?? null,
    },
    apiKey,
  )

  await adminDb.collection('reservations').doc(reservationId).update({
    cancelledEmailSentAt: FieldValue.serverTimestamp(),
  })

  return true
}

export async function processReservationConfirmationEmail(
  reservationId: string,
  data: FirebaseFirestore.DocumentData,
  apiKey?: string,
): Promise<boolean> {
  if (data.confirmationEmailSentAt) {
    return false
  }

  if (data.status !== 'confirmed') {
    return false
  }

  const payload = await loadReservationEmailPayload(reservationId, data)

  if (!payload) {
    return false
  }

  const { templates, ...basePayload } = payload

  await sendReservationConfirmationEmail(
    {
      ...basePayload,
      kind: 'confirmation',
      template: templates.confirmation,
      to: basePayload.to ?? '',
    },
    apiKey,
  )

  await adminDb.collection('reservations').doc(reservationId).update({
    confirmationEmailSentAt: FieldValue.serverTimestamp(),
  })

  return true
}

export function shouldSendReceivedOnCreate(
  data: FirebaseFirestore.DocumentData | undefined,
): boolean {
  if (!data) {
    return false
  }

  if (data.receivedEmailSentAt) {
    return false
  }

  if (data.status === 'cancelled' || data.status === 'confirmed') {
    return false
  }

  const email = typeof data.clientEmail === 'string' ? data.clientEmail.trim() : ''
  return isValidClientEmail(email)
}

export function shouldSendConfirmationOnUpdate(
  before: FirebaseFirestore.DocumentData | undefined,
  after: FirebaseFirestore.DocumentData | undefined,
): boolean {
  if (!before || !after) {
    return false
  }

  if (after.confirmationEmailSentAt) {
    return false
  }

  if (after.status !== 'confirmed') {
    return false
  }

  const afterEmail = typeof after.clientEmail === 'string' ? after.clientEmail.trim() : ''

  if (!isValidClientEmail(afterEmail)) {
    return false
  }

  return before.status !== 'confirmed' && after.status === 'confirmed'
}
