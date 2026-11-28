import type { HourSlotChartData } from '../../utils/reservationReports'
import shared from './reportCharts.module.css'
import styles from './ReservationHourSlotsChart.module.css'

interface ReservationHourSlotsChartProps {
  data: HourSlotChartData
  /** Cómo se escribe cada cifra (por defecto, tal cual). */
  formatValue?: (value: number) => string
  emptyText?: string
  /** Qué se cuenta, para el lector de pantalla. */
  what?: string
}

/**
 * Barras hechas con cajas normales (no un dibujo escalado): en el móvil el dibujo
 * se encogía a la mitad y los números quedaban de 5 px, imposibles de leer.
 */
function ReservationHourSlotsChart({
  data,
  formatValue = String,
  emptyText = 'Sin reservas en este periodo',
  what = 'Reservas',
}: ReservationHourSlotsChartProps) {
  const hasData = data.values.some((value) => value > 0)
  const total = data.values.reduce((sum, value) => sum + value, 0)

  if (!hasData) {
    return <div className={shared.empty}>{emptyText}</div>
  }

  return (
    <div
      className={styles.chart}
      style={{ gridTemplateColumns: `repeat(${data.values.length}, minmax(0, 1fr))` }}
      role="img"
      aria-label={`${what} por franja horaria: ${data.labels.map((label, index) => `${label}, ${formatValue(data.values[index])}`).join('; ')}`}
    >
      {data.values.map((value, index) => {
        const isPeak = value === data.max && value > 0
        const height = value > 0 ? Math.max(3, (value / data.max) * 100) : 0
        return (
          <div key={data.labels[index]} className={styles.column} aria-hidden="true">
            <div className={styles.track}>
              {value > 0 ? <span className={styles.value} style={{ bottom: `calc(${height}% + 4px)` }}>{formatValue(value)}</span> : null}
              <span
                className={`${styles.bar} ${isPeak ? styles.peak : ''}`}
                style={{ height: `${height}%` }}
                title={`${data.labels[index]}: ${formatValue(value)} (${Math.round((value / total) * 100)} %)`}
              />
            </div>
            <span className={styles.label}>{data.labels[index]}</span>
          </div>
        )
      })}
    </div>
  )
}

export default ReservationHourSlotsChart
