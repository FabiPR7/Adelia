import { useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ADELIA_LOGO_URL } from '../constants/brand'
import LegalLinks from '../components/LegalLinks'
import LifetimeOfferHero from '../components/LifetimeOfferHero'
import { useAuth } from '../context/AuthContext'
import { isLifetimeOfferActive } from '../data/lifetimeOffer'
import {
  COMPANY_PLANS,
  annualDiscountPercent,
  annualMonthlyEquivalent,
  formatPlanAmount,
  getCompanyPlan,
  isPaidCompanyPlan,
} from '../data/companyPlans'
import { PLAN_SIGNUP_SLUG, type BillingPeriod } from '../data/lemonSqueezyCheckout'
import { startPlanCheckout, type PlanCheckoutPeriod } from '../services/companyBilling'
import { friendlyErrorMessage } from '../utils/friendlyError'
import styles from './CompanyPlansPage.module.css'


function CheckIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className={styles.check}>
      <path
        d="M4.5 10.4 8.2 14l7.3-8.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function CompanyPlansPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const cancelled = searchParams.get('cancelado') === '1'
  const [busyPlanId, setBusyPlanId] = useState<string | null>(null)
  const [checkoutError, setCheckoutError] = useState<string | null>(null)
  const [period, setPeriod] = useState<BillingPeriod>('monthly')
  const annualSave = annualDiscountPercent(getCompanyPlan('premium'))
  const { profile } = useAuth()
  // Si el restaurante ha iniciado sesión, su id viaja en el pago: así el plan no depende del correo.
  const companyId = profile?.role === 'company' ? profile.companyId ?? null : null
  const showLifetimeOffer = isLifetimeOfferActive()
  const plansRef = useRef<HTMLDivElement | null>(null)

  const scrollToPlans = () => {
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    plansRef.current?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' })
  }

  // Con cuenta de restaurante: pago de Stripe. Sin cuenta: primero el alta
  // (gratis) y al terminarla se abre el pago del plan elegido.
  const startCheckout = async (planId: string, checkoutPeriod: PlanCheckoutPeriod = period) => {
    if (planId !== 'basic' && planId !== 'premium') {
      setCheckoutError('Ese plan todavía no se puede contratar online. Escríbenos y lo activamos.')
      return
    }
    setCheckoutError(null)
    if (!companyId) {
      const periodo = checkoutPeriod === 'lifetime' ? 'vida' : checkoutPeriod === 'annual' ? 'anual' : 'mensual'
      navigate(`/empresa/alta?plan=${PLAN_SIGNUP_SLUG[planId]}&periodo=${periodo}`)
      return
    }
    setBusyPlanId(checkoutPeriod === 'lifetime' ? 'lifetime' : planId)
    try {
      window.location.assign(await startPlanCheckout(planId, checkoutPeriod, 'plans'))
    } catch (caught) {
      setCheckoutError(friendlyErrorMessage(caught, 'No se pudo abrir el pago. Inténtalo de nuevo.'))
      setBusyPlanId(null)
    }
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link to="/empresa" className={styles.brand} aria-label="Adelia empresas">
            <img src={ADELIA_LOGO_URL} alt="" className={styles.logo} />
            <span>Adelia</span>
          </Link>

          <div className={styles.headerActions}>
            <Link to="/login" className={styles.headerGhost}>
              Iniciar sesión
            </Link>
            <Link to="/" className={styles.headerUserLink}>
              ¿Eres usuario?
            </Link>
          </div>
        </div>
      </header>

      <main className={styles.main}>
        {showLifetimeOffer ? (
          <LifetimeOfferHero
            busy={busyPlanId === 'lifetime'}
            onBuy={() => void startCheckout('premium', 'lifetime')}
            onSeePlans={scrollToPlans}
          />
        ) : null}

        <div ref={plansRef} id="planes" className={styles.plansAnchor} />
        <header className={styles.intro}>
          <p className={styles.eyebrow}>Planes para restaurantes</p>
          <h1>Tres planes. Sin comisión por reserva.</h1>
          <p className={styles.demoJump}>
            <Link to="/empresa#demo-panel">Prueba el panel con datos de ejemplo</Link>
          </p>
        </header>

        {cancelled ? (
          <p className={styles.notice} role="status">
            Has cancelado el pago. Puedes elegir otro plan cuando quieras.
          </p>
        ) : null}

        {checkoutError ? (
          <p className={styles.error} role="alert">
            {checkoutError}
          </p>
        ) : null}

        <div className={styles.periodToggle} role="group" aria-label="Periodo de facturación">
          <button
            type="button"
            className={period === 'monthly' ? styles.periodOn : styles.periodOff}
            aria-pressed={period === 'monthly'}
            onClick={() => setPeriod('monthly')}
          >
            Mensual
          </button>
          <button
            type="button"
            className={period === 'annual' ? styles.periodOn : styles.periodOff}
            aria-pressed={period === 'annual'}
            onClick={() => setPeriod('annual')}
          >
            Anual
            <span className={styles.periodSave}>−{annualSave} %</span>
          </button>
        </div>
        {period === 'annual' ? (
          <p className={styles.periodHint}>Pago anual: ahorras un {annualSave} % frente a pagar mes a mes.</p>
        ) : null}

        <section className={styles.grid} aria-label="Planes Adelia">
          {COMPANY_PLANS.map((plan) => {
            const paid = isPaidCompanyPlan(plan)
            const busy = busyPlanId === plan.id

            return (
              <article
                key={plan.id}
                className={`${styles.card} ${styles[`card_${plan.id}`]} ${plan.highlighted ? styles.cardHighlight : ''}`}
              >
                {plan.badge ? <p className={styles.ribbon}>{plan.badge}</p> : null}

                <div className={styles.cardHead}>
                  <p className={styles.planName}>{plan.name}</p>
                  <p className={styles.audience}>{plan.audience}</p>
                </div>

                {plan.priceMonthly === 0 ? (
                  <p className={styles.price}>
                    <span className={styles.gratis}>Gratis</span>
                  </p>
                ) : period === 'annual' && plan.priceAnnual ? (
                  <>
                    <p className={styles.price}>
                      <span className={styles.amount}>{formatPlanAmount(plan.priceAnnual)}</span>
                      <span className={styles.currency}>€</span>
                      <span className={styles.period}>/año</span>
                    </p>
                    <p className={styles.annualNote}>
                      <span className={styles.saveBadge}>−{annualDiscountPercent(plan)} %</span>
                      equivale a {formatPlanAmount(annualMonthlyEquivalent(plan) ?? 0)} €/mes
                    </p>
                  </>
                ) : (
                  <p className={styles.price}>
                    <span className={styles.amount}>{formatPlanAmount(plan.priceMonthly)}</span>
                    <span className={styles.currency}>€</span>
                    <span className={styles.period}>{plan.period}</span>
                  </p>
                )}
                <p className={styles.vat}>{plan.vatNote}</p>
                {plan.trialLabel ? (
                  <p className={styles.trialPill}>{plan.trialLabel}</p>
                ) : null}

                <ul className={styles.specs} aria-label={`Límites de ${plan.name}`}>
                  {plan.specs.map((spec) => (
                    <li key={spec.label}>
                      <strong>{spec.value}</strong>
                      <span>{spec.label}</span>
                    </li>
                  ))}
                </ul>

                <ul className={styles.chips} aria-label={`Incluye en ${plan.name}`}>
                  {plan.chips.map((chip) => (
                    <li key={chip}>{chip}</li>
                  ))}
                </ul>

                <ul className={styles.features}>
                  {plan.includesPrevious ? (
                    <li className={styles.includes}>
                      <CheckIcon />
                      {plan.includesPrevious}
                    </li>
                  ) : null}
                  {plan.features.map((feature) => (
                    <li key={feature}>
                      <CheckIcon />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>

                {paid ? (
                  <button
                    type="button"
                    className={styles.cta}
                    disabled={busy}
                    onClick={() => void startCheckout(plan.id)}
                  >
                    {busy ? 'Abriendo el pago…' : plan.ctaLabel}
                  </button>
                ) : (
                  <Link to="/empresa/alta?plan=mesa" className={`${styles.cta} ${styles.ctaGhost}`}>
                    {plan.ctaLabel}
                  </Link>
                )}

                {paid ? (
                  <p className={styles.ctaHint}>
                    {plan.trialLabel ? `${plan.trialLabel}. ` : ''}
                    Pago seguro con Stripe. Si aún no tienes cuenta, primero creas la del restaurante.
                  </p>
                ) : (
                  <p className={styles.ctaHint}>
                    Alta ahora, sin tarjeta. Reservas, 1 carta en lista y QR.
                  </p>
                )}
              </article>
            )
          })}
        </section>

        <section className={styles.compare} aria-label="Comparar planes">
          <h2>Comparativa</h2>
          <div className={styles.compareWrap}>
            <table className={styles.compareTable}>
              <thead>
                <tr>
                  <th scope="col"> </th>
                  {COMPANY_PLANS.map((plan) => (
                    <th key={plan.id} scope="col">
                      {plan.name}
                      <span>
                        {plan.priceMonthly === 0
                          ? 'Gratis'
                          : period === 'annual' && plan.priceAnnual
                            ? `${formatPlanAmount(plan.priceAnnual)} €/año`
                            : `${formatPlanAmount(plan.priceMonthly)} €/mes`}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[
                  ['Cartas', '1 en lista', '3 con fotos', '5 digital o PDF'],
                  ['Excel de productos', '—', 'Incluido', 'Incluido'],
                  ['Carta PDF', '—', '—', 'Incluido'],
                  ['Mesas', '8', '15', '50'],
                  ['Mapas activos', '—', '1', '5'],
                  ['Promociones', '—', '3 Oferta', '10 de cada tipo'],
                  ['Informes', '—', 'Reservas y clientes', 'Todos'],
                  ['Compite', '—', '—', 'Premios y descuentos'],
                  ['Fianzas', '—', 'Incluido', 'Incluido'],
                  ['Visibilidad', 'Ficha pública', 'Ficha pública', 'Mayor visibilidad'],
                ].map(([label, mesa, sala, local]) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    <td>{mesa}</td>
                    <td>{sala}</td>
                    <td>{local}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <ul className={styles.trust}>
          <li>
            <strong>Cobro a Adelia</strong>
            Pagas con tarjeta en la página segura de Stripe y lo gestionas desde tu panel.
          </li>
          <li>
            <strong>Métodos de pago</strong>
            Tarjeta. Recibes la factura con IVA por correo en cada cobro.
          </li>
          <li>
            <strong>Fianzas aparte</strong>
            Cuando las actives, van al Stripe Connect de cada local.
          </li>
          <li>
            <strong>Sin comisión</strong>
            Ni por cubierto ni por reserva. Solo el plan mensual.
          </li>
        </ul>
      </main>

      <footer className={styles.siteFooter}>
        <LegalLinks from="/empresa/planes" />
        <p>© {new Date().getFullYear()} Adelia · Reservas para restaurantes</p>
      </footer>
    </div>
  )
}

export default CompanyPlansPage
