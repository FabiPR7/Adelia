import { COMPITE_ZONE_LABELS, type CompiteVisibility } from '../../../data/compiteZones'
import { formatNumber } from '../../../utils/formatNumber'
import arena from './Arena.module.css'
import styles from './CompiteVisibilityCard.module.css'

/** «Dónde te ven por competir»: las zonas extra y cuánta gente ha pasado por ellas este mes. */
export default function CompiteVisibilityCard({ visibility }: { visibility: CompiteVisibility }) {
  return (
    <section className={arena.card} aria-labelledby="compite-visibility-title">
      <div className={arena.cardHead}>
        <span id="compite-visibility-title" className={arena.kicker}>Dónde te ven por competir · este mes</span>
      </div>
      <p className={styles.total}>
        <strong>{formatNumber(visibility.impressions)}</strong> {visibility.impressions === 1 ? 'vez te han visto' : 'veces te han visto'} y{' '}
        <strong>{formatNumber(visibility.clicks)}</strong> {visibility.clicks === 1 ? 'ha entrado' : 'han entrado'} en tu ficha
      </p>
      <ul className={styles.zones}>
        {visibility.zones.map((zone) => (
          <li key={zone.id}>
            <span>{COMPITE_ZONE_LABELS[zone.id]}</span>
            <span className={styles.numbers}>{formatNumber(zone.impressions)} vistas · {formatNumber(zone.clicks)} entradas</span>
          </li>
        ))}
      </ul>
      <p className={arena.small}>Además de salir entre los primeros en Buscar. En la web solo cuenta quien acepta la analítica.</p>
    </section>
  )
}
