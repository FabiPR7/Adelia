export function formatDepositPerGuestLabel(cents: number): string {
  return `${(cents / 100).toFixed(2).replace('.', ',')} €`
}

export function formatDepositAmountLabel(cents: number): string {
  return formatDepositPerGuestLabel(cents)
}

export function reservationHasAuthorizedDeposit(
  reservation: {
    depositStatus?: string | null
    depositAmountCents?: number | null
  },
): boolean {
  return reservation.depositStatus === 'authorized'
    && typeof reservation.depositAmountCents === 'number'
    && reservation.depositAmountCents > 0
}

/**
 * El restaurante cancela una reserva con fianza: el servidor siempre se la
 * devuelve al cliente (no es culpa suya). Antes el aviso decía que se cobraba.
 */
export function buildRestaurantCancelDepositCopy(
  reservation: { depositAmountCents?: number | null },
): { title: string; message: string } {
  const amountLabel = formatDepositAmountLabel(reservation.depositAmountCents ?? 0)
  return {
    title: 'Reserva con fianza',
    message: `Esta reserva tiene una fianza de ${amountLabel} autorizada en la tarjeta del cliente. Si la cancelas tú, se le devuelve entera y no se le cobra nada.`,
  }
}

/** Marcar «No vino» en una reserva con fianza: se cobra (para eso está). */
export function buildNoShowDepositCopy(
  reservation: { depositAmountCents?: number | null },
): { title: string; message: string } {
  const amountLabel = formatDepositAmountLabel(reservation.depositAmountCents ?? 0)
  return {
    title: 'Reserva con fianza',
    message: `Esta reserva tiene una fianza de ${amountLabel} autorizada en la tarjeta del cliente. Si marcas que no vino, se le cobrará esa fianza. ¿Seguro que no vino?`,
  }
}

export function buildPublicDepositCancelWarningMessage(
  depositAmountCents: number,
  willChargeDeposit: boolean,
  depositCancellationHours: number | null | undefined,
): string {
  const amountLabel = formatDepositAmountLabel(depositAmountCents)

  if (willChargeDeposit) {
    return `Esta reserva tiene una fianza de ${amountLabel} autorizada en tu tarjeta. Si cancelas ahora, se cobrará esa fianza.`
  }

  const policy = formatDepositCancellationPolicy(depositCancellationHours)
  return policy
    ? `Esta reserva tiene una fianza de ${amountLabel} autorizada en tu tarjeta. Si cancelas ahora, la fianza se liberará y no se cobrará. ${policy}`
    : `Esta reserva tiene una fianza de ${amountLabel} autorizada en tu tarjeta. Si cancelas ahora, la fianza se liberará y no se cobrará.`
}

export function formatDepositAuthorizationSummary(
  pax: number,
  perGuestCents: number,
  cancellationHours: number | null | undefined,
): string {
  const perGuestLabel = formatDepositPerGuestLabel(perGuestCents)
  const guestLabel = pax === 1 ? '1 comensal' : `${pax} comensales`
  const hours = typeof cancellationHours === 'number' && cancellationHours > 0
    ? cancellationHours
    : DEFAULT_DEPOSIT_CANCELLATION_HOURS
  const hoursLabel = hours === 1 ? '1 hora' : `${hours} horas`

  return `Para ${guestLabel} debes asegurar una fianza de ${perGuestLabel} por comensal en tu tarjeta. No la perderás si asistes a la reserva ni si cancelas con al menos ${hoursLabel} de antelación.`
}

export const DEFAULT_DEPOSIT_CANCELLATION_HOURS = 24
export const MAX_DEPOSIT_CANCELLATION_HOURS = 720

export function shouldCaptureDepositOnCancellation(
  reservationStart: Date,
  depositCancellationHours: number | null | undefined,
  cancelledAt: Date = new Date(),
): boolean {
  const hours = typeof depositCancellationHours === 'number' && depositCancellationHours > 0
    ? depositCancellationHours
    : DEFAULT_DEPOSIT_CANCELLATION_HOURS

  const msUntilReservation = reservationStart.getTime() - cancelledAt.getTime()

  if (msUntilReservation <= 0) {
    return true
  }

  const hoursUntilReservation = msUntilReservation / (1000 * 60 * 60)
  return hoursUntilReservation < hours
}

export function formatDepositCancellationPolicy(value: number | null | undefined): string | null {
  const hours = typeof value === 'number' && value > 0 ? value : DEFAULT_DEPOSIT_CANCELLATION_HOURS

  return `Si cancelas con al menos ${hours} ${hours === 1 ? 'hora' : 'horas'} de antelación, no se cobrará la fianza.`
}
