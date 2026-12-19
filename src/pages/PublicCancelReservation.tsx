import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import PublicBookingShell from '../components/PublicBookingShell'
import {
  cancelPublicReservation,
  fetchPublicBookingPage,
  fetchPublicCancelPreview,
  type PublicBookingCompany,
  type PublicCancelPreview,
  type PublicCancelXpPenalty,
} from '../services/publicApi'
import { buildPublicDepositCancelWarningMessage } from '../utils/reservationDeposit'
import {
  formatCancelPenaltyPreview,
  formatCancelPenaltyResult,
  PROMO_LOCK_STRIKES,
} from '../data/cancellationPenalties'
import styles from './PublicCancelReservation.module.css'
import { friendlyErrorMessage } from '../utils/friendlyError'

function formatReservationWhen(startTime: string | null): string | null {
  if (!startTime) {
    return null
  }

  const date = new Date(startTime)
  if (Number.isNaN(date.getTime())) {
    return null
  }

  return new Intl.DateTimeFormat('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function PublicCancelReservation() {
  const { slug = '' } = useParams()
  const [searchParams] = useSearchParams()
  const token = searchParams.get('token') ?? ''
  const [company, setCompany] = useState<PublicBookingCompany | null>(null)
  const [canReserve, setCanReserve] = useState(false)
  const [cancelPreview, setCancelPreview] = useState<PublicCancelPreview | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [resultMessage, setResultMessage] = useState<string | null>(null)
  const [resultPenalty, setResultPenalty] = useState<PublicCancelXpPenalty | null>(null)
  const [useShield, setUseShield] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    void (async () => {
      if (!slug || !token) {
        setLoadError(
          !slug
            ? 'Enlace no válido.'
            : 'Este enlace está incompleto. Abre el enlace «Cancelar reserva» del correo que te enviamos al reservar.',
        )
        setIsLoading(false)
        return
      }

      try {
        const [bookingPage, preview] = await Promise.all([
          // Si el local está dado de baja, su ficha ya no carga, pero la reserva se puede cancelar igual.
          fetchPublicBookingPage(slug).catch(() => null),
          fetchPublicCancelPreview(token),
        ])

        if (!cancelled) {
          setCompany(bookingPage?.company ?? null)
          setCanReserve(bookingPage?.booking.canReserve === true)
          setCancelPreview(preview)
          setUseShield((preview.cancelShieldCount ?? 0) > 0)
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(friendlyErrorMessage(err, 'No se pudo cargar la cancelación.'))
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [slug, token])

  const depositWarning = useMemo(() => {
    if (
      !cancelPreview?.hasAuthorizedDeposit
      || !cancelPreview.depositAmountCents
    ) {
      return null
    }

    return buildPublicDepositCancelWarningMessage(
      cancelPreview.depositAmountCents,
      cancelPreview.willChargeDeposit,
      cancelPreview.depositCancellationHours,
    )
  }, [cancelPreview])

  const reservationWhen = formatReservationWhen(cancelPreview?.startTime ?? null)

  const handleCancel = async () => {
    if (!token) {
      setError('Este enlace está incompleto. Abre el enlace del correo de tu reserva.')
      return
    }

    setIsSubmitting(true)
    setError(null)

    try {
      const result = await cancelPublicReservation(token, { useCancelShield: useShield })
      setResultMessage(result.message)
      setResultPenalty(result.xpPenalty ?? null)
    } catch (err) {
      setError(friendlyErrorMessage(err, 'No se pudo cancelar la reserva.'))
    } finally {
      setIsSubmitting(false)
    }
  }

  if (isLoading) {
    return (
      <div className={styles.pageLoading}>
        <p>Cargando…</p>
      </div>
    )
  }

  if (loadError || (!company && !cancelPreview)) {
    return (
      <div className={styles.pageLoading}>
        <p>{loadError ?? 'Restaurante no encontrado.'}</p>
      </div>
    )
  }

  const displayCompanyName = cancelPreview?.companyName || company?.name || 'el restaurante'

  const content = (
      <main className={styles.main}>
        <section className={styles.card}>
          <h1>Cancelar reserva</h1>

          {!token ? (
            <p className={styles.error}>Este enlace no es válido. Revisa el correo de confirmación.</p>
          ) : cancelPreview?.alreadyCancelled ? (
            <>
              <p className={styles.error}>Esta reserva ya estaba cancelada.</p>
              <Link to={`/reservar/${slug}`} className={styles.primaryLink}>
                Volver a reservar
              </Link>
            </>
          ) : !resultMessage && cancelPreview && cancelPreview.canCancel === false ? (
            <>
              <p className={styles.error}>
                {cancelPreview.cancelBlockedReason ?? 'Esta reserva ya no se puede cancelar.'}
              </p>
              <Link to={`/reservar/${slug}`} className={styles.primaryLink}>
                Volver a reservar
              </Link>
            </>
          ) : resultMessage ? (
            <>
              <p className={styles.success}>{resultMessage}</p>
              {resultPenalty?.free ? (
                <div className={styles.xpPenaltyHint}>
                  <p className={styles.xpPenaltyLoss}>Cancelación gratis</p>
                  <p>{resultPenalty.warning}</p>
                </div>
              ) : resultPenalty?.shielded ? (
                <div className={styles.xpPenaltyHint}>
                  <p className={styles.xpPenaltyLoss}>Escudo de Mesa usado</p>
                  <p>{resultPenalty.warning}</p>
                </div>
              ) : resultPenalty ? (
                <div className={styles.xpPenaltyResult}>
                  <p className={styles.xpPenaltyLoss}>
                    {resultPenalty.xpLost > 0
                      ? `−${resultPenalty.xpLost} XP (−${resultPenalty.percent}%)`
                      : 'Aviso registrado'}
                  </p>
                  <p>{formatCancelPenaltyResult(resultPenalty)}</p>
                  <p className={styles.xpPenaltyCount}>
                    Cancelación {resultPenalty.strikeCount} de {PROMO_LOCK_STRIKES}
                  </p>
                </div>
              ) : null}
              <Link to={`/reservar/${slug}`} className={styles.primaryLink}>
                Volver a reservar
              </Link>
            </>
          ) : (
            <>
              <p>
                ¿Seguro que quieres cancelar tu reserva en <strong>{displayCompanyName}</strong>?
              </p>
              {reservationWhen ? (
                <p className={styles.reservationMeta}>
                  {reservationWhen}
                  {cancelPreview?.pax ? ` · ${cancelPreview.pax} ${cancelPreview.pax === 1 ? 'comensal' : 'comensales'}` : ''}
                </p>
              ) : null}
              {depositWarning ? (
                <p
                  className={
                    cancelPreview?.willChargeDeposit
                      ? styles.depositWarningCharge
                      : styles.depositWarningSafe
                  }
                >
                  {depositWarning}
                </p>
              ) : null}
              {cancelPreview?.xpPenalty?.free ? (
                <p className={styles.xpPenaltyHint}>
                  Cancelas con {cancelPreview?.freeCancelHours ?? 24} h o más de antelación: es gratis. No pierdes puntos, no cuenta como
                  aviso y las cartas que usaste (Invitación extra o Salvoconducto) te las devolvemos.
                </p>
              ) : cancelPreview?.xpPenalty && !useShield ? (
                <p className={styles.xpPenaltyWarning}>
                  {formatCancelPenaltyPreview(cancelPreview.xpPenalty)}
                  {' '}
                  Será tu cancelación {cancelPreview.xpPenalty.strikeCount} de 5.
                </p>
              ) : cancelPreview?.xpPenalty && useShield ? (
                <p className={styles.xpPenaltyHint}>
                  El Escudo de Mesa cubrirá esta cancelación: no perderás XP ni sumarás aviso.
                </p>
              ) : (
                <p className={styles.xpPenaltyHint}>
                  Cancelar con {cancelPreview?.freeCancelHours ?? 24} h o más de antelación es gratis. Con menos, si la reserva está
                  vinculada a una cuenta Lunelia, te restará puntos de experiencia (12% la primera
                  vez, y cada vez más).
                </p>
              )}
              {(cancelPreview?.cancelShieldCount ?? 0) > 0 && !cancelPreview?.xpPenalty?.free ? (
                <label className={styles.shieldToggle}>
                  <input
                    type="checkbox"
                    checked={useShield}
                    onChange={(event) => setUseShield(event.target.checked)}
                  />
                  Usar Escudo de Mesa ({cancelPreview?.cancelShieldCount})
                </label>
              ) : null}
              <button
                type="button"
                className={styles.dangerButton}
                onClick={() => void handleCancel()}
                disabled={isSubmitting}
              >
                {isSubmitting ? 'Cancelando…' : 'Confirmar cancelación'}
              </button>
              {error && <p className={styles.error}>{error}</p>}
            </>
          )}
        </section>
      </main>
  )

  if (!company) {
    return <div className={styles.pageLoading}>{content}</div>
  }

  return (
    <PublicBookingShell
      company={company}
      legalFrom={`/reservar/${slug}/cancelar`}
      reserveHref={canReserve ? `/reservar/${slug}` : null}
    >
      {content}
    </PublicBookingShell>
  )
}

export default PublicCancelReservation
