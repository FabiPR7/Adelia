import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { CompiteZone } from '../../data/compiteZones'
import { trackAppEvent } from '../../utils/appEvents'
import { CLOUDINARY_DISPLAY, optimizeCloudinaryUrl } from '../../utils/cloudinaryUrl'
import row from './FriendsVisitedRow.module.css'
import styles from './CompiteRow.module.css'

const API_BASE = import.meta.env.VITE_API_URL ?? ''

interface CompiteRestaurant {
  companyId: string
  name: string
  slug: string
  municipality: string
  photoUrl: string
  level: number
  badge: string
}

function CompiteCard({ item, zone }: { item: CompiteRestaurant; zone: CompiteZone }) {
  const ref = useRef<HTMLAnchorElement>(null)

  // Cuenta como vista solo si la tarjeta entra de verdad en la pantalla.
  useEffect(() => {
    const element = ref.current
    if (!element || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      observer.disconnect()
      trackAppEvent('search_impression', { companyId: item.companyId, entityKind: zone, source: zone })
    }, { threshold: 0.5 })
    observer.observe(element)
    return () => observer.disconnect()
  }, [item.companyId, zone])

  const photo = item.photoUrl ? optimizeCloudinaryUrl(item.photoUrl, CLOUDINARY_DISPLAY.photoPreview) : ''
  return (
    <Link
      ref={ref}
      to={`/reservar/${item.slug}`}
      className={row.card}
      onClick={() => trackAppEvent('search_click', { companyId: item.companyId, entityKind: zone, source: zone })}
    >
      <span className={`${row.media} ${styles.media}`}>
        {photo ? (
          <img src={photo} alt="" loading="lazy" decoding="async" />
        ) : (
          <span className={row.fallback} aria-hidden="true">{item.name.charAt(0)}</span>
        )}
        <span className={styles.sponsored}>Patrocinado</span>
      </span>
      <span className={row.body}>
        <strong className={row.name}>{item.name}</strong>
        <span className={row.place}>{item.badge || item.municipality}</span>
      </span>
    </Link>
  )
}

interface CompiteRowProps {
  city: string
  zone: CompiteZone
  kicker: string
  title: string
  /** Locales que ya salen en la página (no se repiten). */
  exclude?: string[]
}

/** Locales con Compite de la ciudad. Sin ninguno, no se enseña nada. */
export default function CompiteRow({ city, zone, kicker, title, exclude = [] }: CompiteRowProps) {
  const [items, setItems] = useState<CompiteRestaurant[]>([])
  const cityName = city.trim()

  useEffect(() => {
    setItems([])
    if (!cityName) return
    let cancelled = false
    fetch(`${API_BASE}/api/public/discovery/compite?city=${encodeURIComponent(cityName)}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((json: { restaurants?: CompiteRestaurant[] } | null) => {
        if (!cancelled) setItems(json?.restaurants ?? [])
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [cityName])

  const shown = items.filter((item) => !exclude.includes(item.companyId))
  if (shown.length === 0) return null
  const titleId = `${zone}-title`

  return (
    <section className={`${row.section} ${styles.section}`} aria-labelledby={titleId}>
      <div className={row.heading}>
        <span className={row.kicker}>{kicker}</span>
        <h2 id={titleId}>{title}</h2>
      </div>
      <ul className={row.row}>
        {shown.map((item) => <li key={item.companyId}><CompiteCard item={item} zone={zone} /></li>)}
      </ul>
    </section>
  )
}
