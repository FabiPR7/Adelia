import type { WeekdayChartData } from '../../utils/reservationReports'
import shared from './reportCharts.module.css'
import styles from './ReservationWeekdayChart.module.css'

interface ReservationWeekdayChartProps {
  data: WeekdayChartData
  emptyLabel?: string
  /** Qué enseña el gráfico, para el lector de pantalla. */
  ariaLabel?: string
}

/**
 * Columnas hechas con cajas normales (no un dibujo escalado). Antes era un dibujo de
 * 360 px de ancho: en el móvil se encogía y los números quedaban de 8 px, y en el
 * ordenador se agrandaba. Lo usan los informes de reservas, clientes y reseñas.
 */
function ReservationWeekdayChart({
  data,
  emptyLabel = 'Sin reservas en este periodo',
  ariaLabel = 'Reservas por día de la semana',
}: ReservationWeekdayChartProps) {
  const hasData = data.values.some((value) => value > 0)
  // Con muchas columnas (los 30 días de un mes) solo se rotulan algunas y solo el
  // número del pico, para que no se amontonen.
  const many = data.labels.length > 12
  const labelStep = many ? Math.ceil(data.labels.length / 8) : 1
  const max = Math.max(1, data.max)

  if (!hasData) {
    return <div className={shared.empty}>{emptyLabel}</div>
  }

  return (
    <div
      className={`${styles.chart} ${many ? styles.dense : ''}`}
      style={{ gridTemplateColumns: `repeat(${data.values.length}, minmax(0, 1fr))` }}
      role="img"
      aria-label={`${ariaLabel}: ${data.labels.map((label, index) => `${label}, ${data.values[index]}`).join('; ')}`}
    >
      {data.values.map((value, index) => {
        const isPeak = value === max && value > 0
        const height = value > 0 ? Math.max(3, (value / max) * 100) : 0
        // El último día se rotula si no queda pegado al anterior («29 30» se pisaban).
        const isLast = index === data.labels.length - 1
        const showLabel = index % labelStep === 0 || (isLast && index % labelStep >= labelStep / 2)
        return (
          <div key={`${data.labels[index]}-${index}`} className={styles.column} aria-hidden="true">
            <div className={styles.track}>
              {value > 0 && (!many || isPeak) ? (
                <span className={styles.value} style={{ bottom: `calc(${height}% + 4px)` }}>{value}</span>
              ) : null}
              <span
                className={`${styles.bar} ${isPeak ? styles.peak : ''}`}
                style={{ height: `${height}%` }}
                title={`${data.labels[index]}: ${value}`}
              />
            </div>
            <span className={styles.label}>{showLabel ? data.labels[index] : ''}</span>
          </div>
        )
      })}
    </div>
  )
}

export default ReservationWeekdayChart
