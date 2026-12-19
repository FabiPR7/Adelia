import { lazy, Suspense, useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { DemoCompanyAuthProvider } from '../context/CompanyDemoContext'
import LazySection from './LazySection'
import styles from './CompanyDemoSection.module.css'

const CompanyDashboard = lazy(() => import('../pages/CompanyDashboard'))

export const COMPANY_DEMO_ANCHOR = 'demo-panel'

/**
 * «Prueba el panel»: el panel real con un local de ejemplo. Pesa bastante,
 * así que se descarga al acercarse (o al llegar con el enlace #demo-panel).
 */
function CompanyDemoSection() {
  const { hash } = useLocation()
  const fromLink = hash === `#${COMPANY_DEMO_ANCHOR}`

  useEffect(() => {
    if (!fromLink) return
    const timer = window.setTimeout(() => {
      document.getElementById(COMPANY_DEMO_ANCHOR)?.scrollIntoView({ block: 'start' })
    }, 60)
    return () => window.clearTimeout(timer)
  }, [fromLink])

  return (
    <section className={styles.band} id={COMPANY_DEMO_ANCHOR} aria-labelledby="demo-panel-title">
      <div className={styles.inner}>
        <header className={styles.intro}>
          <p className={styles.eyebrow}>Prueba el panel</p>
          <h2 id="demo-panel-title">Así se trabaja un restaurante en Lunelia</h2>
          <p>
            Entra en reservas, carta, clientes, informes y Compite. Es el panel real, con un local de
            ejemplo: puedes navegar, no se guarda nada y no hay alta, edición ni borrado.
          </p>
        </header>
        <LazySection minHeight={640} rootMargin={fromLink ? '4000px 0px' : '500px 0px'}>
          <Suspense fallback={<p className={styles.fallback}>Cargando el panel de ejemplo…</p>}>
            <DemoCompanyAuthProvider>
              <CompanyDashboard demo />
            </DemoCompanyAuthProvider>
          </Suspense>
        </LazySection>
      </div>
    </section>
  )
}

export default CompanyDemoSection
