import { useCallback, useEffect, useState } from 'react'
import { adminApi, type AdminFraudAlert } from '../../services/adminApi'
import styles from './AdminCompaniesWorkspace.module.css'

/**
 * Juego limpio: locales con señales de posibles trampas en Compite (las
 * calcula el repaso de cada noche). Las visitas dudosas ya no cuentan para
 * premios; esto es para revisar y, si se confirma, pausar Compite al local.
 */
export default function AdminFraudBoard() {
  const [alerts, setAlerts] = useState<AdminFraudAlert[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      setAlerts((await adminApi.fraudAlerts()).alerts)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'No se pudieron cargar las alertas.')
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const ban = async (alert: AdminFraudAlert, removeRewards: boolean) => {
    const reason = window.prompt(
      removeRewards
        ? `Motivo para pausar Compite 30 días a «${alert.name}» y quitarle sus premios (lo verá el local):`
        : `Motivo para pausar Compite 30 días a «${alert.name}» (lo verá el local):`,
      'Actividad sospechosa en Compite',
    )
    if (reason == null) return
    setBusy(alert.companyId)
    try {
      await adminApi.fraudBan(alert.companyId, { days: 30, reason, removeRewards })
      await load()
    } catch (banError) {
      setError(banError instanceof Error ? banError.message : 'No se pudo pausar.')
    } finally {
      setBusy(null)
    }
  }

  const lift = async (alert: AdminFraudAlert) => {
    if (!window.confirm(`¿Quitar la pausa de Compite a «${alert.name}»?`)) return
    setBusy(alert.companyId)
    try {
      await adminApi.liftFraudBan(alert.companyId)
      await load()
    } catch (liftError) {
      setError(liftError instanceof Error ? liftError.message : 'No se pudo quitar la pausa.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <fieldset className={styles.fieldset}>
      <legend>Juego limpio en Compite</legend>
      <p className={styles.hint}>
        Señales de posibles trampas (reservas del propio dueño, cuentas recién creadas, muchas visitas de las mismas
        personas, subidones raros). Esas visitas ya no cuentan para premios: revisa y, si es trampa, pausa su Compite.
      </p>
      {error ? <p className={styles.hint} role="alert">{error}</p> : null}
      {alerts == null ? (
        <p className={styles.hint}>Cargando…</p>
      ) : alerts.length === 0 ? (
        <p className={styles.hint}>No hay señales ahora mismo. 👌</p>
      ) : (
        alerts.map((alert) => (
          <div key={alert.companyId} className={styles.fieldset}>
            <strong>
              {alert.name || alert.companyId} · nivel de sospecha {alert.score}
              {alert.ban ? ` · en pausa hasta el ${new Date(alert.ban.until).toLocaleDateString('es-ES')}` : ''}
            </strong>
            <ul className={styles.hint}>
              {alert.signals.map((signal) => <li key={signal.kind}>{signal.text}</li>)}
            </ul>
            <div className={styles.billing}>
              {alert.ban ? (
                <button type="button" className={styles.primary} disabled={busy !== null} onClick={() => void lift(alert)}>
                  Quitar la pausa
                </button>
              ) : (
                <>
                  <button type="button" className={styles.primary} disabled={busy !== null} onClick={() => void ban(alert, false)}>
                    Pausar Compite 30 días
                  </button>
                  <button type="button" className={styles.danger} disabled={busy !== null} onClick={() => void ban(alert, true)}>
                    Pausar y quitar premios
                  </button>
                </>
              )}
              {alert.slug ? (
                <a className={styles.hint} href={`/reservar/${alert.slug}`} target="_blank" rel="noreferrer">Ver ficha</a>
              ) : null}
            </div>
          </div>
        ))
      )}
    </fieldset>
  )
}
