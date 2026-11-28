import type { TrendChartData } from '../../utils/reservationReports'
import shared from './reportCharts.module.css'
import styles from './ReservationTrendChart.module.css'

interface ReservationTrendChartProps {
  data: TrendChartData
}

const WIDTH = 640
const HEIGHT = 180
const PADDING = { top: 14, right: 12, bottom: 28, left: 32 }

export const TREND_SERIES = [
  { key: 'attended' as const, label: 'Asistieron', color: '#3f9a6b' },
  { key: 'pending' as const, label: 'Por marcar', color: '#b7791f' },
  { key: 'upcoming' as const, label: 'Próximas', color: '#2b4c8c' },
  { key: 'cancelled' as const, label: 'Canceladas', color: '#c2553b' },
]

export function buildAreaPath(
  bottomValues: number[],
  topValues: number[],
  maxValue: number,
  plotWidth: number,
  plotHeight: number,
): string {
  if (bottomValues.length === 0) {
    return ''
  }

  const xAt = (index: number) => {
    if (bottomValues.length === 1) {
      return PADDING.left + plotWidth / 2
    }
    return PADDING.left + (index / (bottomValues.length - 1)) * plotWidth
  }

  const yAt = (value: number) => PADDING.top + plotHeight - (value / maxValue) * plotHeight

  const topPoints = topValues.map((value, index) => `${xAt(index)},${yAt(value)}`).join(' L ')
  // El borde de abajo se recorre de derecha a izquierda: x y valor del mismo día.
  // (Antes se tomaba el valor del día opuesto y cada pico salía repetido en espejo.)
  const bottomPoints = bottomValues
    .map((_value, index) => {
      const day = bottomValues.length - 1 - index
      return `${xAt(day)},${yAt(bottomValues[day])}`
    })
    .join(' L ')

  return `M ${xAt(0)},${yAt(topValues[0])} L ${topPoints} L ${bottomPoints} Z`
}

export interface StackedSeries {
  key: string
  label: string
  color: string
  values: number[]
}

interface StackedAreaChartProps {
  labels: string[]
  series: StackedSeries[]
  emptyText: string
  ariaLabel: string
  /** Cómo se escriben los números del eje (por defecto, tal cual). */
  formatTick?: (value: number) => string
}

/**
 * Áreas apiladas. El dibujo se estira a lo ancho de la tarjeta; los números de los
 * ejes van fuera del dibujo como texto normal. Antes iban dentro y en el móvil
 * salían aplastados. Lo usan los informes de reservas y de clientes.
 */
export function StackedAreaChart({ labels, series, emptyText, ariaLabel, formatTick }: StackedAreaChartProps) {
  const plotWidth = WIDTH - PADDING.left - PADDING.right
  const plotHeight = HEIGHT - PADDING.top - PADDING.bottom
  const data = { labels }

  const zeros = labels.map(() => 0)
  let running = zeros
  const stacks = series.map((item) => {
    const values = item.values
    const bottom = running
    const top = running.map((value, index) => value + values[index])
    running = top
    return { ...item, values, bottom, top }
  })

  const maxValue = Math.max(1, ...running)
  const hasData = running.some((value) => value > 0)
  const yTicks = [...new Set([0, Math.ceil(maxValue / 2), maxValue])]
  const visibleSeries = stacks.filter((stack) => stack.values.some((value) => value > 0))
  const labelStep = data.labels.length > 16 ? 3 : data.labels.length > 8 ? 2 : 1
  const xPercent = (index: number) => {
    const x = data.labels.length === 1
      ? PADDING.left + plotWidth / 2
      : PADDING.left + (index / (data.labels.length - 1)) * plotWidth
    return (x / WIDTH) * 100
  }

  return (
    <div className={shared.chartBody}>
      <div className={shared.legend} aria-hidden="true">
        {(visibleSeries.length > 0 ? visibleSeries : stacks).map((series) => (
          <span key={series.key} className={shared.legendItem}>
            <span className={shared.legendSwatch} style={{ background: series.color }} />
            {series.label}
          </span>
        ))}
      </div>

      {!hasData ? (
        <div className={shared.empty}>{emptyText}</div>
      ) : (
        <div className={styles.frame}>
          <svg
            className={`${shared.plot} ${styles.plot}`}
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={ariaLabel}
          >
            <defs>
              {series.map((series) => (
                <linearGradient key={series.key} id={`grad-${series.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={series.color} stopOpacity="0.45" />
                  <stop offset="100%" stopColor={series.color} stopOpacity="0.08" />
                </linearGradient>
              ))}
            </defs>

            {yTicks.map((tick) => {
              const y = PADDING.top + plotHeight - (tick / maxValue) * plotHeight
              return (
                <line
                  key={tick}
                  x1={PADDING.left}
                  y1={y}
                  x2={WIDTH - PADDING.right}
                  y2={y}
                  stroke="rgba(28, 25, 23, 0.07)"
                  vectorEffect="non-scaling-stroke"
                />
              )
            })}

            {/* Una capa sin datos no se dibuja: su borde pintaba encima de la de abajo. */}
            {visibleSeries.map((stack) => (
              <path
                key={stack.key}
                d={buildAreaPath(stack.bottom, stack.top, maxValue, plotWidth, plotHeight)}
                fill={`url(#grad-${stack.key})`}
                stroke={stack.color}
                strokeWidth="1.5"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>

          {yTicks.map((tick) => (
            <span
              key={`y-${tick}`}
              // Con euros («150 €») no cabe a la izquierda: va encima de su línea.
              className={formatTick ? styles.yTickAbove : styles.yTick}
              style={{
                top: `${PADDING.top + plotHeight - (tick / maxValue) * plotHeight}px`,
                left: formatTick ? `${(PADDING.left / WIDTH) * 100}%` : undefined,
              }}
              aria-hidden="true"
            >
              {formatTick ? formatTick(tick) : tick}
            </span>
          ))}

          {data.labels.map((label, index) => (
            index % labelStep === 0 ? (
              <span
                key={`x-${label}-${index}`}
                className={styles.xTick}
                style={{ left: `${xPercent(index)}%` }}
                aria-hidden="true"
              >
                {label}
              </span>
            ) : null
          ))}
        </div>
      )}
    </div>
  )
}

function ReservationTrendChart({ data }: ReservationTrendChartProps) {
  return (
    <StackedAreaChart
      labels={data.labels}
      series={TREND_SERIES.map((series) => ({ ...series, values: data[series.key] }))}
      emptyText="Sin reservas en este periodo"
      ariaLabel={`Reservas por ${data.labels.length === 12 ? 'mes' : 'día o semana'}, por estado`}
    />
  )
}

export default ReservationTrendChart
