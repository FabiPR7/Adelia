import { useEffect, useState } from 'react'
import { callCompanyApi } from '../../services/companyApi'
import { friendlyErrorMessage } from '../../utils/friendlyError'
import { madridToday, TODAY_OFFER_MAX_TEXT, type TodayOffer } from '../../utils/todayOffer'
import styles from './MenuSetupRequest.module.css'

const SUGGESTIONS = ['20 % en la cena', '2x1 en cañas', 'Postre gratis por mesa']

function defaultUntil(): string {
  const { time } = madridToday()
  const hour = Number(time.slice(0, 2))
  return hour < 16 ? '16:00' : hour < 23 ? '23:30' : '23:59'
}

/**
 * «Mesas libres hoy»: en un día flojo, el local lanza un aviso que sale en su ficha
 * hasta la hora que elija y llega a quienes lo tienen en favoritos.
 */
export function TodayOfferCard({ companyId, demo }: { companyId: string; demo: boolean }) {
  const [offer, setOffer] = useState<TodayOffer | null | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [until, setUntil] = useState(defaultUntil)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    if (demo) {
      setOffer(null)
      return
    }
    let cancelled = false
    callCompanyApi<{ offer: TodayOffer | null }>(`/${encodeURIComponent(companyId)}/today-offer`, 'GET', undefined, '')
      .then((data) => { if (!cancelled) setOffer(data.offer) })
      .catch(() => { if (!cancelled) setOffer(null) })
    return () => { cancelled = true }
  }, [companyId, demo])

  if (offer === undefined) return null

  const publish = async () => {
    if (demo) return
    setBusy(true)
    setMessage(null)
    try {
      const data = await callCompanyApi<{ offer: TodayOffer; notified: number }>(
        `/${encodeURIComponent(companyId)}/today-offer`,
        'PUT',
        { text, until },
        'No se pudo publicar el aviso.',
      )
      setOffer(data.offer)
      setOpen(false)
      setMessage({
        ok: true,
        text: data.notified > 0
          ? `Publicado. Se lo hemos contado a ${data.notified} ${data.notified === 1 ? 'persona que te tiene' : 'personas que te tienen'} en favoritos.`
          : 'Publicado en tu ficha.',
      })
    } catch (error) {
      setMessage({ ok: false, text: friendlyErrorMessage(error, 'No se pudo publicar el aviso.') })
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    setBusy(true)
    setMessage(null)
    try {
      await callCompanyApi(`/${encodeURIComponent(companyId)}/today-offer`, 'DELETE', undefined, 'No se pudo quitar el aviso.')
      setOffer(null)
    } catch (error) {
      setMessage({ ok: false, text: friendlyErrorMessage(error, 'No se pudo quitar el aviso.') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={styles.card} aria-labelledby="today-offer-title">
      <div className={styles.row}>
        <span className={styles.text}>
          <strong id="today-offer-title">{offer ? `Hoy: ${offer.text}` : '¿Mesas libres hoy?'}</strong>
          <span>
            {offer
              ? `Sale en tu ficha hasta las ${offer.until}.`
              : 'Lanza una oferta para hoy: sale en tu ficha y avisa a quien te tiene en favoritos.'}
          </span>
        </span>
        {offer ? (
          <button type="button" className={styles.button} onClick={() => void remove()} disabled={busy}>Quitar</button>
        ) : open ? null : (
          <button type="button" className={styles.primary} onClick={() => setOpen(true)} disabled={demo}>Lanzar oferta</button>
        )}
      </div>

      {open && !offer ? (
        <>
          <div className={styles.photos}>
            {SUGGESTIONS.map((suggestion) => (
              <button key={suggestion} type="button" className={styles.button} onClick={() => setText(suggestion)}>
                {suggestion}
              </button>
            ))}
          </div>
          <input
            className={styles.note}
            style={{ minHeight: '2.5rem' }}
            value={text}
            maxLength={TODAY_OFFER_MAX_TEXT}
            placeholder="Qué ofreces hoy"
            onChange={(event) => setText(event.target.value)}
            aria-label="Qué ofreces hoy"
          />
          <div className={styles.row}>
            <label className={styles.hint}>
              Hasta las{' '}
              <input type="time" value={until} onChange={(event) => setUntil(event.target.value)} aria-label="Hasta qué hora" />
            </label>
            <span style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="button" className={styles.button} onClick={() => setOpen(false)} disabled={busy}>Cancelar</button>
              <button type="button" className={styles.primary} onClick={() => void publish()} disabled={busy || text.trim().length < 4}>
                {busy ? 'Publicando…' : 'Publicar'}
              </button>
            </span>
          </div>
        </>
      ) : null}
      {message ? <p className={message.ok ? styles.done : styles.error} role="status">{message.text}</p> : null}
    </section>
  )
}
