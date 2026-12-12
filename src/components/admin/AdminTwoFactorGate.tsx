import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { auth } from '../../config/firebase'
import { getIdToken, logout } from '../../services/auth'
import styles from './AdminTwoFactorGate.module.css'

const API_BASE = import.meta.env.VITE_API_URL ?? ''

async function call<T>(path: string, body?: unknown): Promise<T> {
  const token = await getIdToken()
  if (!token) throw new Error('Tu sesión ha caducado. Vuelve a entrar.')
  const response = await fetch(`${API_BASE}/api/auth/admin-2fa${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const data = await response.json().catch(() => ({})) as T & { error?: string }
  if (!response.ok) throw new Error(data.error ?? 'No se pudo completar. Inténtalo otra vez.')
  return data
}

type Step = 'loading' | 'enroll' | 'code' | 'ready' | 'error'

/**
 * Antes del panel de administración: código de 6 cifras de la app del móvil.
 * La primera vez enseña un QR para vincular la app. Sin el código, el servidor y la
 * base de datos no dejan hacer nada de admin aunque se sepa la contraseña.
 */
function AdminTwoFactorGate({ children }: { children: ReactNode }) {
  const [step, setStep] = useState<Step>('loading')
  const [qr, setQr] = useState('')
  const [secret, setSecret] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const status = await call<{ enrolled: boolean; verified: boolean }>('/status')
      if (status.verified) {
        setStep('ready')
        return
      }
      if (status.enrolled) {
        setStep('code')
        return
      }
      const started = await call<{ secret: string; uri: string }>('/enroll/start', {})
      const { default: QRCode } = await import('qrcode')
      setQr(await QRCode.toDataURL(started.uri, { margin: 1, width: 220 }))
      setSecret(started.secret)
      setStep('enroll')
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'No se pudo cargar.')
      setStep('error')
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await call(step === 'enroll' ? '/enroll/confirm' : '/verify', { code })
      // El servidor ha marcado la sesión: se pide un token nuevo que ya lleve la marca.
      await auth.currentUser?.getIdToken(true)
      setStep('ready')
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'El código no es correcto.')
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  if (step === 'ready') return <>{children}</>

  return (
    <div className={styles.page}>
      <section className={styles.card}>
        <p className={styles.eyebrow}>Administración</p>
        <h1 className={styles.title}>
          {step === 'enroll' ? 'Vincula tu móvil' : 'Código de seguridad'}
        </h1>

        {step === 'loading' && <p className={styles.text}>Cargando…</p>}

        {step === 'enroll' && (
          <>
            <p className={styles.text}>
              Abre Google Authenticator (o Microsoft Authenticator), pulsa «+» y escanea este código.
            </p>
            {qr && <img src={qr} alt="Código QR para vincular la app" className={styles.qr} width={220} height={220} />}
            <p className={styles.small}>
              ¿No puedes escanear? Escribe esta clave en la app: <code className={styles.secret}>{secret}</code>
            </p>
          </>
        )}

        {step === 'code' && (
          <p className={styles.text}>Escribe el código de 6 cifras que sale ahora en la app de tu móvil.</p>
        )}

        {(step === 'enroll' || step === 'code') && (
          <form className={styles.form} onSubmit={submit}>
            <label htmlFor="admin-code" className={styles.label}>Código de 6 cifras</label>
            <input
              id="admin-code"
              className={styles.input}
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              autoFocus
              required
            />
            {error && <p className={styles.error} role="alert">{error}</p>}
            <button type="submit" className={styles.button} disabled={busy || code.length !== 6}>
              {busy ? 'Comprobando…' : 'Entrar al admin'}
            </button>
          </form>
        )}

        {step === 'error' && (
          <>
            <p className={styles.error} role="alert">{error}</p>
            <button type="button" className={styles.button} onClick={() => void load()}>Reintentar</button>
          </>
        )}

        <button type="button" className={styles.linkButton} onClick={() => void logout()}>
          Salir
        </button>
      </section>
    </div>
  )
}

export default AdminTwoFactorGate
