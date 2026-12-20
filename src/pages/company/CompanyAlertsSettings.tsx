import { useEffect, useState, useSyncExternalStore } from 'react'
import { useAuth } from '../../context/AuthContext'
import { useCompanyDemo } from '../../context/CompanyDemoContext'
import {
  deviceAlertsOn,
  deviceAlertSupport,
  disableDeviceAlerts,
  enableDeviceAlerts,
  fetchAlertSettings,
  saveEmailAlerts,
  saveMonthlySummary,
  sendTestAlert,
  type CompanyAlertSettings,
} from '../../services/panelAlerts'
import type { CompanyTab } from '../../types'
import { friendlyErrorMessage } from '../../utils/friendlyError'
import { canInstallPanel, installPanel, isAppleMobile, isInstalledApp, subscribeInstall } from '../../utils/panelInstall'
import account from './CompanyAccountSettings.module.css'
import styles from './CompanyAlertsSettings.module.css'

interface CompanyAlertsSettingsProps {
  onOpenTab: (tab: CompanyTab) => void
}

type Message = { ok: boolean; text: string } | null

const DEMO_SETTINGS: CompanyAlertSettings = { emailEnabled: true, monthlySummaryEnabled: true, emailTo: 'hola@laterraza.demo' }

/** Ajustes → Avisos: cómo se entera el local de cada reserva sin tener el panel abierto. */
function CompanyAlertsSettings({ onOpenTab }: CompanyAlertsSettingsProps) {
  const { company } = useAuth()
  const demo = useCompanyDemo()
  const companyId = company?.id ?? ''
  const [settings, setSettings] = useState<CompanyAlertSettings | null>(demo ? DEMO_SETTINGS : null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [savingEmail, setSavingEmail] = useState(false)
  const [emailMessage, setEmailMessage] = useState<Message>(null)
  // En el panel de ejemplo se enseña activado, sin mirar el navegador de la visita.
  const [support, setSupport] = useState(() => (demo ? 'ok' : deviceAlertSupport()))
  const [deviceOn, setDeviceOn] = useState(() => (demo ? true : deviceAlertsOn(companyId)))
  const [deviceBusy, setDeviceBusy] = useState(false)
  const [deviceMessage, setDeviceMessage] = useState<Message>(null)
  const installReady = useSyncExternalStore(subscribeInstall, canInstallPanel)
  const installed = isInstalledApp()

  useEffect(() => {
    if (demo) return
    let cancelled = false
    setLoadFailed(false)
    fetchAlertSettings()
      .then((next) => { if (!cancelled) setSettings(next) })
      .catch(() => { if (!cancelled) setLoadFailed(true) })
    return () => { cancelled = true }
  }, [demo, attempt])

  const toggleEmail = async (field: 'emailEnabled' | 'monthlySummaryEnabled', value: boolean) => {
    if (!settings || demo) return
    const previous = settings
    setEmailMessage(null)
    setSettings({ ...settings, [field]: value })
    setSavingEmail(true)
    try {
      if (field === 'emailEnabled') await saveEmailAlerts(value)
      else await saveMonthlySummary(value)
    } catch (error) {
      setSettings(previous)
      setEmailMessage({ ok: false, text: friendlyErrorMessage(error, 'No se pudo guardar.') })
    } finally {
      setSavingEmail(false)
    }
  }

  const toggleDevice = async (on: boolean) => {
    if (demo) return
    setDeviceMessage(null)
    setDeviceBusy(true)
    try {
      if (on) {
        const result = await enableDeviceAlerts(companyId)
        setDeviceOn(result === 'on')
        if (result === 'denied') setDeviceMessage({ ok: false, text: 'No has dado permiso, así que no podemos avisarte aquí.' })
      } else {
        await disableDeviceAlerts()
        setDeviceOn(false)
      }
    } catch (error) {
      setDeviceMessage({ ok: false, text: friendlyErrorMessage(error, on ? 'No se pudieron activar los avisos.' : 'No se pudieron apagar los avisos.') })
    } finally {
      setSupport(deviceAlertSupport())
      setDeviceBusy(false)
    }
  }

  const testDevice = async () => {
    setDeviceMessage(null)
    setDeviceBusy(true)
    try {
      await sendTestAlert()
      setDeviceMessage({ ok: true, text: 'Enviado. Debería salir en unos segundos.' })
    } catch (error) {
      setDeviceMessage({ ok: false, text: friendlyErrorMessage(error, 'No se pudo enviar el aviso de prueba.') })
    } finally {
      setDeviceBusy(false)
    }
  }

  return (
    <div className={account.page}>
      <header className={account.header}>
        <h2>Avisos</h2>
        <p>Entérate de cada reserva y cancelación sin tener el panel abierto.</p>
      </header>

      <section className={account.card} aria-labelledby="alerts-device">
        <h3 id="alerts-device">En este dispositivo</h3>
        {support === 'needs-install' ? (
          <p className={account.hint}>En el iPhone, primero añade el panel a la pantalla de inicio (abajo te decimos cómo).</p>
        ) : support === 'unsupported' ? (
          <p className={account.hint}>Este navegador no admite avisos. Prueba con Chrome.</p>
        ) : support === 'blocked' ? (
          <p className={account.hint}>Los avisos están bloqueados: permítelos para Lunelia en los ajustes del navegador.</p>
        ) : (
          <label className={styles.row}>
            <span>
              <strong>Avisarme aquí</strong>
              <span className={account.hint}>Actívalo en cada móvil que quieras que avise.</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className={styles.switch}
              checked={deviceOn}
              disabled={deviceBusy || Boolean(demo)}
              onChange={(event) => void toggleDevice(event.target.checked)}
            />
          </label>
        )}
        {deviceOn && support === 'ok' && !demo ? (
          <button type="button" className={account.secondary} disabled={deviceBusy} onClick={() => void testDevice()}>
            Enviar aviso de prueba
          </button>
        ) : null}
        {deviceMessage ? (
          <p className={deviceMessage.ok ? account.ok : account.error} role="status">{deviceMessage.text}</p>
        ) : null}
      </section>

      <section className={account.card} aria-labelledby="alerts-email">
        <h3 id="alerts-email">Por correo</h3>
        {settings ? (
          <>
            <label className={styles.row}>
              <span>
                <strong>Un correo por cada reserva</strong>
                <span className={account.hint}>{settings.emailTo ? `Llega a ${settings.emailTo}` : 'Falta el correo del local.'}</span>
              </span>
              <input
                type="checkbox"
                role="switch"
                className={styles.switch}
                checked={settings.emailEnabled}
                disabled={savingEmail || Boolean(demo)}
                onChange={(event) => void toggleEmail('emailEnabled', event.target.checked)}
              />
            </label>
            <label className={styles.row}>
              <span>
                <strong>Resumen de cada mes</strong>
                <span className={account.hint}>El día 1: reservas, comensales y visitas que te trajo Lunelia.</span>
              </span>
              <input
                type="checkbox"
                role="switch"
                className={styles.switch}
                checked={settings.monthlySummaryEnabled}
                disabled={savingEmail || Boolean(demo)}
                onChange={(event) => void toggleEmail('monthlySummaryEnabled', event.target.checked)}
              />
            </label>
            <button type="button" className={account.secondary} onClick={() => onOpenTab('contact')}>
              Cambiar el correo del local
            </button>
          </>
        ) : loadFailed ? (
          <>
            <p className={account.error} role="alert">No se pudieron cargar los avisos.</p>
            <button type="button" className={account.secondary} onClick={() => setAttempt((value) => value + 1)}>Reintentar</button>
          </>
        ) : (
          <p className={account.hint}>Cargando…</p>
        )}
        {emailMessage ? <p className={account.error} role="status">{emailMessage.text}</p> : null}
      </section>

      {demo || installed ? null : (
        <section className={account.card} aria-labelledby="alerts-install">
          <h3 id="alerts-install">El panel en tu pantalla de inicio</h3>
          {installReady ? (
            <>
              <p className={account.hint}>Se abre con su icono, como una app.</p>
              <button type="button" className={account.primary} onClick={() => void installPanel()}>Instalar</button>
            </>
          ) : isAppleMobile() ? (
            <ol className={styles.steps}>
              <li>En Safari, pulsa el botón de compartir.</li>
              <li>Elige «Añadir a pantalla de inicio».</li>
              <li>Abre Lunelia desde el icono nuevo, entra y activa los avisos.</li>
            </ol>
          ) : (
            <p className={account.hint}>En Chrome, abre el menú ⋮ y elige «Instalar» o «Añadir a pantalla de inicio».</p>
          )}
        </section>
      )}
    </div>
  )
}

export default CompanyAlertsSettings
