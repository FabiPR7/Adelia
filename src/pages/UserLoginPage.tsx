import { useState, type FormEvent, useEffect } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { auth } from '../config/firebase'
import { ADELIA_LOGO_URL } from '../constants/brand'
import { EmailNotVerifiedError, loginCustomer, signInCustomerWithGoogle } from '../services/customerAuth'
import { getUserProfile } from '../services/firestore'
import { getAuthErrorMessage } from '../services/auth'
import { forgetAfterLogin, getPostLoginPath, rememberedAfterLogin, resolveSafeRedirect } from '../utils/authProfile'
import { LEGAL_CONTACT_EMAIL } from '../content/publicLegal'
import { executeRecaptcha, loadRecaptchaScript } from '../services/recaptcha'
import RecaptchaNotice from '../components/RecaptchaNotice'
import { LEGAL_ACCEPTANCE_VERSION } from '../content/publicLegal'
import GoogleSignInButton from '../components/GoogleSignInButton'
import CustomerAuthShell from '../components/CustomerAuthShell'
import LegalLinks from '../components/LegalLinks'
import styles from './UserCustomerAuth.module.css'

function UserLoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const emailVerified = searchParams.get('verified') === '1'
  const passwordResetSuccess = (location.state as { passwordReset?: boolean } | null)?.passwordReset === true
  const redirectTo = resolveSafeRedirect(searchParams.get('redirect')) ?? rememberedAfterLogin()
  const { user, profile, refreshProfile } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(() => {
    // Si la sesión se cerró por bloqueo, se explica aquí.
    try {
      if (sessionStorage.getItem('adelia:blocked-notice') === '1') {
        sessionStorage.removeItem('adelia:blocked-notice')
        return `Tu cuenta está bloqueada. Si crees que es un error, escríbenos a ${LEGAL_CONTACT_EMAIL}.`
      }
    } catch {
      // sin almacenamiento
    }
    return null
  })

  useEffect(() => {
    loadRecaptchaScript().catch(() => undefined)
  }, [])

  if (user && profile) {
    if (profile.role !== 'customer') {
      return <Navigate to={getPostLoginPath(profile, user)} replace />
    }
    return <Navigate to={redirectTo ?? getPostLoginPath(profile, user)} replace />
  }

  const finishLogin = async () => {
    await refreshProfile()
    const currentUser = auth.currentUser
    const nextProfile = currentUser ? await getUserProfile(currentUser.uid) : null

    if (!nextProfile) {
      setError('No se pudo leer tu perfil. Vuelve a intentarlo.')
      return
    }

    if (nextProfile.role !== 'customer') {
      navigate(getPostLoginPath(nextProfile, currentUser), { replace: true })
      return
    }

    forgetAfterLogin()
    navigate(redirectTo ?? getPostLoginPath(nextProfile, currentUser), { replace: true })
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    setIsLoading(true)

    try {
      await loginCustomer(email, password)
      await finishLogin()
    } catch (err) {
      if (err instanceof EmailNotVerifiedError) {
        navigate(`/cuenta/verificar-email?email=${encodeURIComponent(err.email)}${redirectTo ? `&redirect=${encodeURIComponent(redirectTo)}` : ''}`)
        return
      }
      setError(getAuthErrorMessage(err))
    } finally {
      setIsLoading(false)
    }
  }

  const handleGoogle = async () => {
    setError(null)
    setIsLoading(true)

    try {
      let recaptchaToken = ''
      try {
        recaptchaToken = await executeRecaptcha('register_google')
      } catch {
        recaptchaToken = ''
      }
      // Si la cuenta de Google es nueva se crea aquí mismo, con el aviso legal junto al botón.
      await signInCustomerWithGoogle({
        recaptchaToken: recaptchaToken || undefined,
        acceptedLegalVersion: LEGAL_ACCEPTANCE_VERSION,
      })
      await finishLogin()
    } catch (err) {
      setError(getAuthErrorMessage(err))
    } finally {
      setIsLoading(false)
    }
  }

  const redirectQuery = redirectTo ? `?redirect=${encodeURIComponent(redirectTo)}` : ''

  return (
    <CustomerAuthShell variant="login">
      <main className={styles.card}>
        {/* Volver a donde estabas (p. ej. la ficha), no siempre a la portada. */}
        <Link to={redirectTo ?? '/'} className={styles.backLink}>
          ← Volver
        </Link>

        <div className={styles.brandRow}>
          <img src={ADELIA_LOGO_URL} alt="" className={styles.logo} />
          <div>
            <p className={styles.eyebrow}>Tu cuenta Lunelia</p>
            <h1>Inicia sesión</h1>
          </div>
        </div>

        <p className={styles.lead}>
          Accede a tus reservas, favoritos, promociones y misiones.
        </p>

        {passwordResetSuccess && (
          <p className={styles.successBanner} role="status">
            Contraseña actualizada. Ya puedes iniciar sesión.
          </p>
        )}

        {emailVerified && (
          <p className={styles.successBanner} role="status">
            Correo confirmado. Ya puedes iniciar sesión.
          </p>
        )}

        <GoogleSignInButton
          disabled={isLoading}
          onClick={() => void handleGoogle()}
        />
        <p className={styles.googleNote}>
          ¿Primera vez? Al continuar con Google creas tu cuenta: confirmas que tienes 14 años o más
          y aceptas el <Link to="/legal/aviso-legal?from=/cuenta/entrar">aviso legal</Link> y los{' '}
          <Link to="/legal/terminos?from=/cuenta/entrar">términos de uso</Link>. Consulta la{' '}
          <Link to="/legal/privacidad?from=/cuenta/entrar">política de privacidad</Link>.
        </p>

        <div className={styles.divider}>o con email</div>

        <form className={styles.form} onSubmit={handleSubmit}>
          <label>
            Email
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              required
            />
          </label>

          <label>
            Contraseña
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </label>

          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}

          <button type="submit" className={styles.submitButton} disabled={isLoading}>
            {isLoading ? 'Entrando…' : 'Entrar'}
          </button>
        </form>
        <RecaptchaNotice />

        <p className={styles.forgotRow}>
          <Link to="/cuenta/olvide-contrasena" className={styles.forgotLink}>
            ¿Olvidaste tu contraseña?
          </Link>
        </p>

        <p className={styles.switchText}>
          ¿No tienes cuenta?{' '}
          <Link to={`/cuenta/registro${redirectQuery}`} className={styles.switchLink}>
            Regístrate gratis
          </Link>
        </p>

        <Link to="/empresa" className={styles.businessLink}>
          ¿Eres restaurante? Acceso empresas
        </Link>
        <div className={styles.legalRow}>
          <LegalLinks from="/cuenta/entrar" />
        </div>
      </main>
    </CustomerAuthShell>
  )
}

export default UserLoginPage
