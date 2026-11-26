import frameStyles from '../cardFrames.module.css'
import { cardFrameFor, cardFrameName, frameHasOrnaments } from '../../data/cardFrames'
import FrameOrnaments from '../FrameOrnaments'
import ShowcaseShelf from '../showcase/ShowcaseShelf'
import { useRestaurantPrestige } from '../../hooks/useRestaurantPrestige'
import { resolveShowcase, showcaseCandidates } from '../../data/showcase'
import styles from './RestaurantPrestige.module.css'



/**
 * Vitrina del local en su ficha: su marco de Compite, el nivel, si es el
 * campeón del mes, sus trofeos y las insignias que ha elegido lucir.
 */
function RestaurantPrestige({ slug }: { slug: string }) {
  const data = useRestaurantPrestige(slug)

  if (!data) return null
  // El servidor ya manda la vitrina resuelta; si es una versión anterior, se calcula aquí.
  const items = data.showcaseItems ?? resolveShowcase(data.showcase, showcaseCandidates([], data.trophies))
  const frame = cardFrameFor({ prestigeLevel: data.level, leagueChampion: data.champion, cardFrame: data.cardFrame })
  const frameClass = frame !== 'none' ? `${frameStyles.frame} ${frameStyles[`frame_${frame}`]}` : ''

  return (
    <section className={`${styles.showcase} ${frameClass} ${frameHasOrnaments(frame) ? styles.showcaseOrnate : ''}`} aria-label="Prestigio del restaurante">
      {frameHasOrnaments(frame) ? <FrameOrnaments frame={frame} allowArt={false} /> : null}
      <div className={styles.head}>
        <span className={styles.kicker}>Liga Adelia</span>
        <strong className={styles.levelLine}>
          Nivel {data.level} · {data.levelTitle}
        </strong>
        <span className={styles.frameName}>
          {data.champion ? (
            <span className={frameStyles.championRibbon}>🔥 Campeón del mes</span>
          ) : frame !== 'none' ? (
            `Tarjeta de ${cardFrameName(frame).toLowerCase()}`
          ) : null}
        </span>
      </div>

      {items.length > 0 ? (
        <div className={styles.vitrina}>
          <span className={styles.vitrinaTitle}>Su vitrina</span>
          <ShowcaseShelf items={items} />
        </div>
      ) : null}
    </section>
  )
}

export default RestaurantPrestige
