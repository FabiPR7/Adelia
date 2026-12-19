import { useState } from 'react'
import { CARD_FRAMES } from '../../data/cardFrames'
import { adminApi } from '../../services/adminApi'
import styles from './AdminCompaniesWorkspace.module.css'

const GIFTABLE = CARD_FRAMES.filter((frame) => frame.kind === 'collection')

/**
 * Regalar un marco de tarjeta: al local le llega un aviso y lo reclama en
 * Compite › Perfil competidor. Se puede regalar a este local o a todos.
 */
export default function AdminFrameGift({ companyId }: { companyId: string }) {
  const [frameId, setFrameId] = useState<string>(GIFTABLE[0]?.id ?? '')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const gift = async (all: boolean) => {
    const name = GIFTABLE.find((frame) => frame.id === frameId)?.name ?? frameId
    if (all && !window.confirm(`¿Regalar el marco «${name}» a todos los restaurantes? A cada uno le llegará un aviso.`)) return
    setBusy(true)
    setMessage(null)
    try {
      const result = await adminApi.giftCardFrame({ frameId, note, ...(all ? { all: true } : { companyId }) })
      setMessage(
        result.gifted > 0
          ? `Regalado a ${result.gifted} ${result.gifted === 1 ? 'restaurante' : 'restaurantes'}.`
          : 'Ya lo tenían: no se ha regalado a nadie nuevo.',
      )
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo regalar el marco.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <fieldset className={styles.fieldset}>
      <legend>Regalar un marco</legend>
      <div className={styles.row2}>
        <label>
          Marco
          <select value={frameId} onChange={(event) => setFrameId(event.target.value)}>
            {GIFTABLE.map((frame) => (
              <option key={frame.id} value={frame.id}>{frame.name}</option>
            ))}
          </select>
        </label>
        <label>
          Motivo (lo verá el local)
          <input
            value={note}
            maxLength={120}
            placeholder="Por ser de los primeros en Lunelia"
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
      </div>
      <div className={styles.billing}>
        <button type="button" className={styles.primary} disabled={busy || !frameId} onClick={() => void gift(false)}>
          {busy ? 'Regalando…' : 'Regalar a este local'}
        </button>
        <button type="button" className={styles.danger} disabled={busy || !frameId} onClick={() => void gift(true)}>
          Regalar a todos
        </button>
      </div>
      {message ? <p className={styles.hint} role="status">{message}</p> : <p className={styles.hint}>Le llega un aviso para reclamarlo en Compite › Perfil competidor.</p>}
    </fieldset>
  )
}
