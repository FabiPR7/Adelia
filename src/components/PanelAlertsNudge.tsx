import { useState } from 'react'
import { deviceAlertsOn, deviceAlertSupport } from '../services/panelAlerts'
import account from '../pages/company/CompanyAccountSettings.module.css'
import styles from '../pages/company/CompanyAlertsSettings.module.css'

const DISMISSED_KEY = 'adelia.panel.avisos.ahora-no'

function wasDismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISSED_KEY) === '1'
  } catch {
    return false
  }
}

/** En Inicio, mientras este dispositivo no avise de las reservas. «Ahora no» la quita para siempre. */
function PanelAlertsNudge({ companyId, onOpen }: { companyId: string; onOpen: () => void }) {
  const [hidden, setHidden] = useState(() => {
    const support = deviceAlertSupport()
    return wasDismissed() || deviceAlertsOn(companyId) || (support !== 'ok' && support !== 'needs-install')
  })
  if (hidden) return null

  const dismiss = () => {
    try {
      window.localStorage.setItem(DISMISSED_KEY, '1')
    } catch {
      // Sin almacenamiento: volverá a salir al recargar.
    }
    setHidden(true)
  }

  return (
    <aside className={styles.nudge} aria-label="Avisos de reservas">
      <p><strong>Que no se te pase ninguna reserva.</strong> Te avisamos en este dispositivo.</p>
      <div className={styles.nudgeActions}>
        <button type="button" className={account.primary} onClick={onOpen}>Activar</button>
        <button type="button" className={account.secondary} onClick={dismiss}>Ahora no</button>
      </div>
    </aside>
  )
}

export default PanelAlertsNudge
