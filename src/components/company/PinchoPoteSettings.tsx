import { useEffect, useState } from 'react'
import { callCompanyApi } from '../../services/companyApi'
import { buildBrandedQrDataUrl } from '../../utils/bookingQr'
import { friendlyErrorMessage } from '../../utils/friendlyError'
import { DAY_LABELS, type PinchoPote } from '../../utils/pinchoRoutes'
import styles from './GroupMenusEditor.module.css'

interface PinchoState {
  settings: PinchoPote
  token: string
  hasLocation?: boolean
  routeThisWeek?: { bars: string[] } | null
}

const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]

export function pinchoCheckinUrl(companyId: string, token: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://adeliareservas.com'
  return `${origin}/pincho/${encodeURIComponent(companyId)}?t=${encodeURIComponent(token)}`
}

/**
 * Pincho pote: el local dice si lo da, qué incluye y qué días. Entra en las rutas
 * de la semana y pone en la barra el QR que escanean los clientes de la ruta.
 */
export function PinchoPoteSettings({ companyId, companyName, demo }: { companyId: string; companyName: string; demo: boolean }) {
  const [state, setState] = useState<PinchoState | null>(null)
  const [draft, setDraft] = useState<PinchoPote>({ enabled: false, description: '', days: [] })
  const [qr, setQr] = useState('')
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    if (demo) {
      const demoState = { settings: { enabled: true, description: 'Caña + pincho, 2,50 €', days: [4, 5, 6] }, token: 'demo', hasLocation: true, routeThisWeek: null }
      setState(demoState)
      setDraft(demoState.settings)
      return
    }
    let cancelled = false
    callCompanyApi<PinchoState>(`/${encodeURIComponent(companyId)}/pincho-pote`, 'GET', undefined, 'No se pudo cargar el pincho pote.')
      .then((data) => { if (!cancelled) { setState(data); setDraft(data.settings) } })
      .catch(() => { if (!cancelled) setState({ settings: { enabled: false, description: '', days: [] }, token: '' }) })
    return () => { cancelled = true }
  }, [companyId, demo])

  useEffect(() => {
    if (!state?.token || demo) { setQr(''); return }
    let cancelled = false
    buildBrandedQrDataUrl(pinchoCheckinUrl(companyId, state.token), { title: 'Ruta de pincho pote', subtitle: companyName })
      .then((url) => { if (!cancelled) setQr(url) })
      .catch(() => { if (!cancelled) setQr('') })
    return () => { cancelled = true }
  }, [companyId, companyName, state?.token, demo])

  if (!state) return <div className={styles.body}><p className={styles.status}>Cargando…</p></div>

  const toggleDay = (day: number) => {
    setStatus(null)
    setDraft((current) => {
      const days = current.days.length === 0 ? [0, 1, 2, 3, 4, 5, 6] : current.days
      const next = days.includes(day) ? days.filter((item) => item !== day) : [...days, day]
      return { ...current, days: next.length === 7 ? [] : next.sort() }
    })
  }

  const save = async () => {
    if (demo) return
    setSaving(true)
    setStatus(null)
    try {
      const data = await callCompanyApi<{ settings: PinchoPote; token: string }>(
        `/${encodeURIComponent(companyId)}/pincho-pote`,
        'PUT',
        draft,
        'No se pudo guardar el pincho pote.',
      )
      setState((current) => ({ ...(current ?? { settings: data.settings, token: '' }), settings: data.settings, token: data.token }))
      setDraft(data.settings)
      setStatus({ ok: true, text: data.settings.enabled ? 'Guardado. Entras en las rutas de pincho pote.' : 'Guardado.' })
    } catch (error) {
      setStatus({ ok: false, text: friendlyErrorMessage(error, 'No se pudo guardar el pincho pote.') })
    } finally {
      setSaving(false)
    }
  }

  const renewQr = async () => {
    if (demo) return
    if (!window.confirm('¿Cambiar el QR? El de antes dejará de valer: tendrás que imprimir el nuevo.')) return
    setSaving(true)
    setStatus(null)
    try {
      const data = await callCompanyApi<{ token: string }>(
        `/${encodeURIComponent(companyId)}/pincho-pote/new-qr`,
        'POST',
        {},
        'No se pudo cambiar el QR.',
      )
      setState((current) => (current ? { ...current, token: data.token } : current))
      setStatus({ ok: true, text: 'QR cambiado. Imprime el nuevo.' })
    } catch (error) {
      setStatus({ ok: false, text: friendlyErrorMessage(error, 'No se pudo cambiar el QR.') })
    } finally {
      setSaving(false)
    }
  }

  const activeDays = draft.days.length === 0 ? WEEK_ORDER : draft.days

  return (
    <div className={styles.body}>
      <label className={styles.switchRow}>
        <input
          type="checkbox"
          role="switch"
          checked={draft.enabled}
          disabled={demo}
          onChange={(event) => { setStatus(null); setDraft({ ...draft, enabled: event.target.checked }) }}
        />
        <strong>Doy pincho pote</strong>
      </label>
      {draft.enabled ? (
        <>
          <label className={styles.field}>
            Qué incluye y precio
            <input
              value={draft.description}
              maxLength={80}
              placeholder="Caña + pincho, 2,50 €"
              onChange={(event) => { setStatus(null); setDraft({ ...draft, description: event.target.value }) }}
            />
          </label>
          <div className={styles.field}>
            Qué días
            <div className={styles.actions} style={{ justifyContent: 'flex-start' }}>
              {WEEK_ORDER.map((day) => (
                <button
                  key={day}
                  type="button"
                  className={activeDays.includes(day) ? styles.primary : styles.button}
                  aria-pressed={activeDays.includes(day)}
                  onClick={() => toggleDay(day)}
                  disabled={demo}
                >
                  {DAY_LABELS[day].slice(0, 3)}
                </button>
              ))}
            </div>
          </div>
          {state.hasLocation === false ? (
            <p className={styles.error}>Falta la ubicación de tu local (Ajustes → Ubicación): sin ella no entras en las rutas.</p>
          ) : null}
          {state.routeThisWeek ? (
            <p className={styles.status}>Esta semana estás en la ruta con: {state.routeThisWeek.bars.join(', ')}.</p>
          ) : state.settings.enabled ? (
            <p className={styles.status}>Esta semana no te toca ruta. Las zonas cambian cada lunes.</p>
          ) : null}
          {qr ? (
            <div className={styles.actions} style={{ justifyContent: 'flex-start', alignItems: 'center', gap: '1rem' }}>
              <img src={qr} alt="QR de la ruta para la barra" width={120} height={120} style={{ borderRadius: 8 }} />
              <span className={styles.status} style={{ maxWidth: '22rem' }}>
                Ponlo en la barra: quien hace la ruta lo escanea al tomar tu pincho pote.
                <br />
                <a href={qr} download={`QR-pincho-pote-${companyName || 'local'}.png`}>Descargar QR</a>
                {' · '}
                <button type="button" className={styles.linkButton} onClick={() => void renewQr()} disabled={saving}>
                  Cambiar QR
                </button>
              </span>
            </div>
          ) : null}
        </>
      ) : (
        <p className={styles.empty}>Actívalo para entrar en las rutas por zonas de cada semana.</p>
      )}
      {status ? <p className={status.ok ? styles.status : styles.error} role="status">{status.text}</p> : null}
      <div className={styles.actions} style={{ justifyContent: 'flex-end' }}>
        <button type="button" className={styles.primary} onClick={() => void save()} disabled={saving || demo}>
          {saving ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </div>
  )
}
