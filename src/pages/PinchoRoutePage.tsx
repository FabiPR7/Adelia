import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import CompiteRow from '../components/discovery/CompiteRow'
import { useAuth } from '../context/AuthContext'
import { checkInPincho, fetchPinchoProgress, fetchPinchoRoutes, type PinchoCheckinResult, type PinchoProgressItem } from '../services/pinchoApi'
import { friendlyErrorMessage } from '../utils/friendlyError'
import { daysLabel, type PinchoRoute } from '../utils/pinchoRoutes'
import styles from './PinchoRoutePage.module.css'

function walkLabel(meters: number): string {
  const minutes = Math.max(1, Math.round(meters / 80))
  return `${minutes} min andando en total`
}

/** «Ruta de pincho pote»: los bares de la semana y lo que llevas. */
export function PinchoRoutePage() {
  const { user, profile } = useAuth()
  const [routes, setRoutes] = useState<PinchoRoute[] | null>(null)
  const [reward, setReward] = useState(100)
  const [progress, setProgress] = useState<PinchoProgressItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const isCustomer = Boolean(user && profile?.role === 'customer')

  useEffect(() => {
    document.title = 'Ruta de pincho pote · Lunelia'
    fetchPinchoRoutes()
      .then((data) => { setRoutes(data.routes); setReward(data.rewardLunis) })
      .catch((loadError) => setError(friendlyErrorMessage(loadError, 'No se pudo cargar la ruta.')))
  }, [])

  useEffect(() => {
    if (!isCustomer) return
    void fetchPinchoProgress().then(setProgress)
  }, [isCustomer])

  return (
    <div className={styles.page}>
      <div className={styles.inner}>
        <Link to="/" className={styles.back}>← Lunelia</Link>
        <p className={styles.eyebrow}>Esta semana</p>
        <h1 className={styles.title}>Ruta de pincho pote</h1>
        <p className={styles.lead}>
          Bares cercanos que dan pincho pote. Pide el tuyo en cada uno, escanea el QR de la barra y, al completar la ruta, ganas {reward} Lunis.
        </p>
        {error ? <p className={styles.error} role="alert">{error}</p> : null}
        {!routes && !error ? <p className={styles.note}>Cargando…</p> : null}
        {routes && routes.length === 0 ? (
          <div className={styles.card}>
            <p className={styles.lead}>Esta semana aún no hay ruta. Vuelve el lunes: cada semana cambia de zona.</p>
          </div>
        ) : null}
        {routes?.map((route) => {
          const mine = progress.find((item) => item.routeId === route.id)
          const visited = new Set(mine?.visited ?? [])
          return (
            <section key={route.id} className={styles.card} aria-label={`Ruta en ${route.municipality}`}>
              <div className={styles.cardHead}>
                <h2 className={styles.cardTitle}>{route.municipality} · {route.bars.length} bares</h2>
                <span className={styles.meta}>{walkLabel(route.walkMeters)}</span>
              </div>
              {isCustomer ? (
                <>
                  <div className={styles.progress} aria-hidden="true">
                    <span style={{ width: `${(visited.size / route.bars.length) * 100}%` }} />
                  </div>
                  <span className={styles.meta}>
                    {mine?.completed ? `¡Completada! Te hemos sumado ${reward} Lunis.` : `Llevas ${visited.size} de ${route.bars.length}`}
                  </span>
                </>
              ) : null}
              <ol className={styles.bars}>
                {route.bars.map((bar, index) => (
                  <li key={bar.companyId}>
                    <Link to={`/reservar/${bar.slug}`} className={styles.bar}>
                      <span className={`${styles.step} ${visited.has(bar.companyId) ? styles.stepDone : ''}`}>
                        {visited.has(bar.companyId) ? '✓' : index + 1}
                      </span>
                      {bar.photo ? <img src={bar.photo} alt="" className={styles.photo} loading="lazy" /> : <span className={styles.photo} />}
                      <span className={styles.barText}>
                        <strong>{bar.name}</strong>
                        <span>{bar.description || 'Pincho pote'} · {daysLabel(bar.days)}</span>
                        {bar.address ? <span>{bar.address}</span> : null}
                      </span>
                    </Link>
                  </li>
                ))}
              </ol>
            </section>
          )
        })}
        {routes?.[0] ? (
          <CompiteRow
            city={routes[0].municipality}
            zone="compite_pincho"
            kicker={routes[0].municipality}
            title="Para seguir la noche"
            exclude={routes.flatMap((route) => route.bars.map((bar) => bar.companyId))}
          />
        ) : null}
        {!isCustomer ? (
          <Link to={`/cuenta/entrar?redirect=${encodeURIComponent('/ruta-pincho')}`} className={styles.button}>Entra para apuntar tus bares</Link>
        ) : null}
        <p className={styles.note}>Bebe con cabeza: el pincho pote se puede pedir sin alcohol.</p>
      </div>
    </div>
  )
}

/** Página a la que lleva el QR de la barra: apunta la visita. */
export function PinchoCheckinPage() {
  const { companyId = '' } = useParams()
  const [searchParams] = useSearchParams()
  const token = searchParams.get('t') ?? ''
  const { user, profile, isLoading } = useAuth()
  const [result, setResult] = useState<PinchoCheckinResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const isCustomer = Boolean(user && profile?.role === 'customer')
  const here = `/pincho/${encodeURIComponent(companyId)}?t=${encodeURIComponent(token)}`

  useEffect(() => {
    document.title = 'Ruta de pincho pote · Lunelia'
    if (isLoading || !isCustomer || result || error) return
    checkInPincho(companyId, token)
      .then(setResult)
      .catch((checkError) => setError(friendlyErrorMessage(checkError, 'No se pudo apuntar la visita.')))
  }, [isLoading, isCustomer, companyId, token, result, error])

  return (
    <div className={styles.page}>
      <div className={styles.inner}>
        <p className={styles.eyebrow}>Ruta de pincho pote</p>
        {isLoading ? <p className={styles.note}>Cargando…</p> : !isCustomer ? (
          <div className={styles.card}>
            <h1 className={styles.cardTitle}>Entra para apuntar este bar</h1>
            <p className={styles.lead}>Con tu cuenta de Lunelia guardamos los bares que visitas y te damos los Lunis al terminar la ruta.</p>
            <Link to={`/cuenta/entrar?redirect=${encodeURIComponent(here)}`} className={styles.button}>Entrar</Link>
            <Link to={`/cuenta/registro?redirect=${encodeURIComponent(here)}`} className={styles.back}>Crear cuenta</Link>
          </div>
        ) : error ? (
          <div className={styles.card}>
            <p className={styles.error} role="alert">{error}</p>
            <Link to="/ruta-pincho" className={styles.button}>Ver la ruta</Link>
          </div>
        ) : result ? (
          <div className={styles.card}>
            <h1 className={styles.title}>{result.completedNow ? '¡Ruta completada!' : `${result.barName}: apuntado`}</h1>
            <p className={styles.result}>
              {result.completedNow
                ? `Has visitado los ${result.total} bares. Te hemos sumado ${result.rewardLunis} Lunis.`
                : result.completed
                  ? 'Ya tenías la ruta completada. ¡Buen provecho!'
                  : `Llevas ${result.visited.length} de ${result.total}. Te faltan ${result.total - result.visited.length}.`}
            </p>
            <Link to="/ruta-pincho" className={styles.button}>Ver la ruta</Link>
          </div>
        ) : (
          <p className={styles.note}>Apuntando tu visita…</p>
        )}
      </div>
    </div>
  )
}
