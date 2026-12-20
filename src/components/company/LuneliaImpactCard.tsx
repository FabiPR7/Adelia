import { useEffect, useState } from 'react'
import { fetchLuneliaImpact, type LuneliaImpact } from '../../services/companyReports'
import styles from './LuneliaImpactCard.module.css'

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

function euros(cents: number): string {
  return `${Math.round(cents / 100).toLocaleString('es-ES')} €`
}

function n(value: number): string {
  return value.toLocaleString('es-ES')
}

/**
 * «Este mes Lunelia te ha traído…»: lo que el local gana por estar en Lunelia,
 * a la vista en la portada (el mismo cálculo que el correo del día 1).
 */
export function LuneliaImpactCard({ companyId }: { companyId: string }) {
  const [impact, setImpact] = useState<LuneliaImpact | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    setImpact(null)
    setFailed(false)
    fetchLuneliaImpact(companyId)
      .then((next) => { if (!cancelled) setImpact(next) })
      .catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true }
  }, [companyId])

  // Si falla, no molesta: es un extra de la portada.
  if (failed) return null
  if (!impact) return <div className={styles.skeleton} aria-hidden="true" />

  const monthName = MONTHS[Number(impact.month.slice(5, 7)) - 1] ?? ''
  const stats: Array<[string, string]> = [
    ['Visitas a tu ficha', n(impact.profileViews)],
    ['Miraron tu carta', n(impact.menuViews)],
    ['QR escaneados', n(impact.qrScans)],
    ['Promos conseguidas', n(impact.promoClaims)],
  ]
  if (impact.linkVisits > 0) stats.push(['Por tu enlace de Google o Instagram', n(impact.linkVisits)])
  if (impact.depositsKept > 0) stats.push(['Fianzas cobradas', `${n(impact.depositsKept)} · ${euros(impact.depositsKeptCents)}`])
  if (impact.favorites > 0) stats.push(['Nuevos favoritos', n(impact.favorites)])

  return (
    <section className={styles.card} aria-labelledby="impact-title">
      <div className={styles.head}>
        <h2 id="impact-title" className={styles.title}>Lo que Lunelia te ha traído</h2>
        <span className={styles.month}>En {monthName}, hasta hoy</span>
      </div>
      <p className={styles.lead}>
        {impact.reservations > 0 ? (
          <>
            <strong>{n(impact.reservations)} {impact.reservations === 1 ? 'reserva' : 'reservas'}</strong> con{' '}
            <strong>{n(impact.pax)} {impact.pax === 1 ? 'comensal' : 'comensales'}</strong>: unos{' '}
            <strong>{euros(impact.estimatedRevenueCents)}</strong> en mesas.
          </>
        ) : (
          <>Aún no hay reservas por Lunelia este mes. Comparte tu enlace para que lleguen.</>
        )}
      </p>
      <dl className={styles.grid}>
        {stats.map(([label, value]) => (
          <div key={label} className={styles.stat}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className={styles.note}>
        Estimación: comensales × {euros(impact.ticketCents)} por persona, según tu nivel de precios. No cuenta las reservas que apuntas tú. El día 1 te llega el resumen por correo.
      </p>
    </section>
  )
}
