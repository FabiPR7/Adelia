import type { ReportStatusKind, StatusDistributionData } from '../../utils/reservationReports'
import shared from './reportCharts.module.css'
import styles from './ReservationStatusDonut.module.css'

interface ReservationStatusDonutProps {
  data: StatusDistributionData
}

// Antes eran 3 trozos y «Reservadas» mezclaba las próximas con las de hace semanas
// sin marcar; «No vino» iba dentro de «Canceladas».
const SLICES: { key: ReportStatusKind; label: string; color: string }[] = [
  { key: 'attended', label: 'Asistieron', color: '#3f9a6b' },
  { key: 'pending', label: 'Por marcar', color: '#b7791f' },
  { key: 'upcoming', label: 'Próximas', color: '#2b4c8c' },
  { key: 'cancelled', label: 'Canceladas', color: '#c2553b' },
  { key: 'noShow', label: 'No vino', color: '#7a2e1d' },
]

function describeArc(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number,
): string {
  const startOuter = {
    x: cx + outerR * Math.cos(startAngle),
    y: cy + outerR * Math.sin(startAngle),
  }
  const endOuter = {
    x: cx + outerR * Math.cos(endAngle),
    y: cy + outerR * Math.sin(endAngle),
  }
  const startInner = {
    x: cx + innerR * Math.cos(endAngle),
    y: cy + innerR * Math.sin(endAngle),
  }
  const endInner = {
    x: cx + innerR * Math.cos(startAngle),
    y: cy + innerR * Math.sin(startAngle),
  }
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0

  return [
    `M ${startOuter.x} ${startOuter.y}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${endOuter.x} ${endOuter.y}`,
    `L ${startInner.x} ${startInner.y}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${endInner.x} ${endInner.y}`,
    'Z',
  ].join(' ')
}

function ReservationStatusDonut({ data }: ReservationStatusDonutProps) {
  const total = SLICES.reduce((sum, slice) => sum + data[slice.key], 0)
  const cx = 90
  const cy = 90
  const outerR = 72
  const innerR = 48

  if (total === 0) {
    return <div className={shared.empty}>Sin reservas en este periodo</div>
  }

  let angle = -Math.PI / 2
  const arcs = SLICES.map((slice) => {
    const value = data[slice.key]
    const sliceAngle = (value / total) * Math.PI * 2
    const startAngle = angle
    const endAngle = angle + sliceAngle
    angle = endAngle

    return {
      ...slice,
      value,
      percent: Math.round((value / total) * 100),
      // Un solo estado ocupa el círculo entero: un arco de 360° no se puede dibujar.
      path: value <= 0 ? '' : value === total
        ? describeArc(cx, cy, outerR, innerR, -Math.PI / 2, (3 * Math.PI) / 2 - 0.0001)
        : describeArc(cx, cy, outerR, innerR, startAngle, endAngle - 0.001),
    }
  })

  return (
    <div className={styles.wrap}>
      <svg
        className={styles.donut}
        viewBox="0 0 180 180"
        role="img"
        aria-label={`Estados: ${arcs.filter((arc) => arc.value > 0).map((arc) => `${arc.label} ${arc.value}`).join(', ')}`}
      >
        {arcs.map((arc) => (
          arc.path ? (
            <path
              key={arc.key}
              d={arc.path}
              fill={arc.color}
              stroke="#fff"
              strokeWidth="2"
            />
          ) : null
        ))}
        <text x={cx} y={cy - 4} textAnchor="middle" fontSize="22" fontWeight="700" fill="#1c1917">
          {total}
        </text>
        <text x={cx} y={cy + 14} textAnchor="middle" fontSize="10" fill="#a29a91">
          {total === 1 ? 'reserva' : 'reservas'}
        </text>
      </svg>

      <ul className={styles.legend}>
        {/* Solo los estados que hay (cinco filas a cero solo estorban). */}
        {arcs.filter((arc) => arc.value > 0).map((arc) => (
          <li key={arc.key}>
            <span className={styles.legendDot} style={{ background: arc.color }} />
            <span className={styles.legendLabel}>{arc.label}</span>
            <span className={styles.legendValue}>
              {arc.value}
              <em>{arc.percent}%</em>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default ReservationStatusDonut
