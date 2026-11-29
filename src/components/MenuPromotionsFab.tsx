import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchPublicPromotionsBySlug } from '../services/publicPromotions'
import styles from './MenuPromotionsFab.module.css'

interface MenuPromotionsFabProps {
  slug: string
}

function GiftIcon() {
  return (
    <svg viewBox="0 0 24 24" className={styles.giftSvg} aria-hidden="true">
      <path
        d="M20 12v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8M4 7h16M12 7v15M12 7H8.5a2.5 2.5 0 1 1 0-5C11 2 12 7 12 7Zm0 0h3.5a2.5 2.5 0 1 0 0-5C13 2 12 7 12 7ZM7 7h10v5H7V7Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function TagIcon() {
  return (
    <svg viewBox="0 0 24 24" className={styles.tagSvg} aria-hidden="true">
      <path
        d="M20.59 13.41 12 22 2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82ZM7 7h.01"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/**
 * Solo sale si el local tiene promos, y dice cuántas. Antes salía siempre (también sin
 * ninguna) y a quien no tenía cuenta le pedía registrarse solo para verlas.
 */
function MenuPromotionsFab({ slug }: MenuPromotionsFabProps) {
  const [count, setCount] = useState(0)

  useEffect(() => {
    let cancelled = false
    void fetchPublicPromotionsBySlug(slug)
      .then((items) => {
        if (!cancelled) setCount(items.length)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [slug])

  if (count === 0) return null
  const promotionsHref = `/reservar/${encodeURIComponent(slug)}/promociones`

  return (
    <>
      <Link
        to={promotionsHref}
        className={styles.fab}
        aria-label={`Ver las ${count} ofertas del restaurante`}
      >
        <span className={styles.fabGlow} aria-hidden="true" />
        <span className={styles.iconCluster} aria-hidden="true">
          <span className={styles.mainIconWrap}>
            <GiftIcon />
          </span>
          <span className={`${styles.miniBadge} ${styles.miniBadgeDiscount}`}>
            <TagIcon />
            <span>%</span>
          </span>
          <span className={`${styles.miniBadge} ${styles.miniBadgeFree}`}>2×1</span>
        </span>
        <span className={styles.fabCopy}>
          <strong>Ofertas</strong>
          <small>{count === 1 ? '1 activa' : `${count} activas`}</small>
        </span>
      </Link>
    </>
  )
}

export default MenuPromotionsFab
