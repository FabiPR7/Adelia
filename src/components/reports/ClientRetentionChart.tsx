import type { RetentionChartData } from '../../utils/clientReports'
import shared from './reportCharts.module.css'
import styles from './ClientRetentionChart.module.css'

interface ClientRetentionChartProps {
  data: RetentionChartData
}

/**
 * Barras dobles hechas con cajas normales (no un dibujo escalado): en el móvil el
 * dibujo se encogía a la mitad y los números y meses quedaban de 4-5 px.
 */
function ClientRetentionChart({ data }: ClientRetentionChartProps) {
  const hasData = data.acquired.some((value) => value > 0) || data.returnedNextMonth.some((value) => value > 0)
  const maxValue = Math.max(1, ...data.acquired, ...data.returnedNextMonth)
  const height = (value: number) => (value > 0 ? Math.max(3, (value / maxValue) * 100) : 0)

  return (
    <div className={shared.chartBody}>
      <div className={shared.legend} aria-hidden="true">
        <span className={shared.legendItem}>
          <span className={shared.legendSwatch} style={{ background: '#3f9a6b' }} />
          Nuevos del mes
        </span>
        <span className={shared.legendItem}>
          <span className={shared.legendSwatch} style={{ background: 'var(--color-accent-strong, #8a3f1c)' }} />
          Volvieron al mes siguiente
        </span>
      </div>

      {!hasData ? (
        <div className={shared.empty}>
          {data.labels.length === 0 ? 'El mes siguiente aún no ha empezado' : 'No hubo clientes nuevos en estos meses'}
        </div>
      ) : (
        <div className={styles.scroller}>
          <div
            className={styles.chart}
            style={{ gridTemplateColumns: `repeat(${data.labels.length}, minmax(4rem, 1fr))` }}
            role="img"
            aria-label={`Retención: ${data.labels.map((label, index) => `${label}, ${data.acquired[index]} nuevos y ${data.returnedNextMonth[index]} volvieron`).join('; ')}`}
          >
            {data.labels.map((label, index) => {
              const acquired = data.acquired[index]
              const returned = data.returnedNextMonth[index]
              return (
                <div key={label} className={styles.group} aria-hidden="true">
                  <div className={styles.track}>
                    {[
                      { value: acquired, className: styles.acquired },
                      { value: returned, className: styles.returned },
                    ].map((bar, barIndex) => (
                      <div key={barIndex} className={styles.slot}>
                        {bar.value > 0 ? (
                          <span className={styles.value} style={{ bottom: `calc(${height(bar.value)}% + 3px)` }}>{bar.value}</span>
                        ) : null}
                        <span className={`${styles.bar} ${bar.className}`} style={{ height: `${height(bar.value)}%` }} />
                      </div>
                    ))}
                  </div>
                  <span className={styles.label}>{label}</span>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

export default ClientRetentionChart
