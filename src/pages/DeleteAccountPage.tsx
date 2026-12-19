import { Link } from 'react-router-dom'
import LegalLinks from '../components/LegalLinks'
import { ADELIA_LOGO_URL } from '../constants/brand'
import { LEGAL_CONTACT_EMAIL } from '../content/publicLegal'
import styles from './PublicLegalPage.module.css'

/**
 * Página pública para pedir que se borre una cuenta sin tener la app (lo piden Google
 * Play y la App Store). Explica qué se borra, qué se guarda y cuánto tiempo.
 */
const MAILTO = `mailto:${LEGAL_CONTACT_EMAIL}?subject=${encodeURIComponent('Eliminar mi cuenta de Lunelia')}&body=${encodeURIComponent('Hola, quiero eliminar mi cuenta de Lunelia asociada a este correo.')}`

function DeleteAccountPage() {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link to="/" className={styles.brand}>
          <img src={ADELIA_LOGO_URL} alt="" className={styles.brandLogo} />
          <span>Lunelia</span>
        </Link>
      </header>

      <main className={styles.main}>
        <article className={styles.card}>
          <h1>Eliminar tu cuenta de Lunelia</h1>
          <p className={styles.summary}>
            Puedes borrar tu cuenta de Lunelia (web y app) y sus datos cuando quieras. Es gratis.
          </p>

          <section className={styles.section}>
            <h2>Desde la app o la web</h2>
            <p>En la app: Perfil → Ajustes de cuenta → «Eliminar cuenta».</p>
            <p>
              En la web: entra en tu cuenta, abre <Link to="/app/perfil">Perfil</Link> y pulsa «Eliminar cuenta».
              Se borra al momento.
            </p>
          </section>

          <section className={styles.section}>
            <h2>Sin la app o si no puedes entrar</h2>
            <p>
              Escríbenos desde el correo de tu cuenta y la eliminamos en un plazo máximo de un mes. Te avisaremos
              cuando esté hecho.
            </p>
            <a className={styles.prefsButton} href={MAILTO}>
              Pedir que borren mi cuenta
            </a>
            <p>O escribe a {LEGAL_CONTACT_EMAIL} con el asunto «Eliminar mi cuenta de Lunelia».</p>
          </section>

          <section className={styles.section}>
            <h2>Qué se borra</h2>
            <p>
              Tu perfil (nombre, correo, teléfono, foto, cumpleaños y preferencias), tu progreso de Compite
              (experiencia, misiones, Lunis e inventario), tus amigos, retos e invitaciones, tus favoritos, tus
              avisos y tu ficha de cliente en los restaurantes. De tus reseñas se borran tu nombre, el texto, las fotos
              y los vídeos: solo queda la nota, sin saber de quién es.
            </p>
          </section>

          <section className={styles.section}>
            <h2>Qué se conserva</h2>
            <p>
              Las reservas y consumos pasados se quedan sin tu nombre, correo ni teléfono, para que el local cuadre
              sus cuentas. Si pagaste una fianza, Stripe guarda el registro del pago el tiempo que le obliga la ley.
              Las copias de seguridad se borran solas a los 14 días.
            </p>
          </section>

          <section className={styles.section}>
            <h2>Solo dejar de recibir ofertas</h2>
            <p>
              Si solo quieres que tus correos de reserva no lleven ofertas, no hace falta borrar la cuenta: pulsa
              «Darte de baja» en cualquiera de esos correos.
            </p>
          </section>

          <p>
            Más información en la <Link to="/legal/privacidad">política de privacidad</Link>.
          </p>
        </article>
      </main>

      <footer className={styles.footer}>
        <LegalLinks />
        <p>© {new Date().getFullYear()} Lunelia</p>
      </footer>
    </div>
  )
}

export default DeleteAccountPage
