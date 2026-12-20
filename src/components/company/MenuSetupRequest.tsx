import { useEffect, useRef, useState } from 'react'
import { callCompanyApi } from '../../services/companyApi'
import { uploadToCloudinary } from '../../utils/cloudinaryUpload'
import { friendlyErrorMessage } from '../../utils/friendlyError'
import styles from './MenuSetupRequest.module.css'

const MAX_PHOTOS = 8

interface SetupState {
  status: 'pending' | 'done'
  photos: number
  createdAt: string | null
}

/**
 * «¿Sin tiempo? Te montamos la carta»: el local sube fotos de su carta en papel
 * y el equipo de Lunelia se la pasa al panel.
 */
export function MenuSetupRequest({ companyId, hasBoards }: { companyId: string; hasBoards: boolean }) {
  const [state, setState] = useState<SetupState | null | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const [photos, setPhotos] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [uploading, setUploading] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let cancelled = false
    callCompanyApi<{ request: SetupState | null }>(`/${encodeURIComponent(companyId)}/menu-setup`, 'GET', undefined, '')
      .then((data) => { if (!cancelled) setState(data.request) })
      .catch(() => { if (!cancelled) setState(null) })
    return () => { cancelled = true }
  }, [companyId])

  if (state === undefined) return null
  // Con la carta ya montada, no se insiste.
  if (hasBoards && !open && state?.status !== 'pending') return null

  const addFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setError(null)
    setUploading(true)
    try {
      const room = MAX_PHOTOS - photos.length
      const picked = Array.from(files).slice(0, room)
      const urls: string[] = []
      for (const file of picked) urls.push(await uploadToCloudinary(file, 'image'))
      setPhotos((current) => [...current, ...urls].slice(0, MAX_PHOTOS))
    } catch (uploadError) {
      setError(friendlyErrorMessage(uploadError, 'No se pudo subir la foto.'))
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const send = async () => {
    setError(null)
    setSending(true)
    try {
      await callCompanyApi(`/${encodeURIComponent(companyId)}/menu-setup`, 'POST', { photos, note }, 'No se pudo enviar. Inténtalo otra vez.')
      setState({ status: 'pending', photos: photos.length, createdAt: new Date().toISOString() })
      setOpen(false)
      setPhotos([])
      setNote('')
    } catch (sendError) {
      setError(friendlyErrorMessage(sendError, 'No se pudo enviar. Inténtalo otra vez.'))
    } finally {
      setSending(false)
    }
  }

  if (state?.status === 'pending' && !open) {
    return (
      <section className={styles.card} aria-live="polite">
        <p className={styles.done}>Tenemos las fotos de tu carta. Te la montamos y te avisamos por correo.</p>
      </section>
    )
  }

  return (
    <section className={styles.card} aria-labelledby="menu-setup-title">
      <div className={styles.row}>
        <span className={styles.text}>
          <strong id="menu-setup-title">¿Sin tiempo? Te montamos la carta</strong>
          <span>Haz fotos a tu carta en papel y la pasamos nosotros, gratis.</span>
        </span>
        {open ? null : (
          <button type="button" className={styles.primary} onClick={() => setOpen(true)}>Mandar fotos</button>
        )}
      </div>

      {open ? (
        <>
          {photos.length > 0 ? (
            <ul className={styles.photos}>
              {photos.map((url, index) => (
                <li key={url} className={styles.photo}>
                  <img src={url} alt={`Foto ${index + 1} de la carta`} />
                  <button
                    type="button"
                    className={styles.remove}
                    aria-label={`Quitar la foto ${index + 1}`}
                    onClick={() => setPhotos((current) => current.filter((item) => item !== url))}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(event) => void addFiles(event.target.files)}
          />
          <div className={styles.row}>
            <button
              type="button"
              className={styles.button}
              disabled={uploading || photos.length >= MAX_PHOTOS}
              onClick={() => fileRef.current?.click()}
            >
              {uploading ? 'Subiendo…' : photos.length > 0 ? 'Añadir otra foto' : 'Elegir fotos'}
            </button>
            <span className={styles.hint}>{photos.length} de {MAX_PHOTOS} fotos</span>
          </div>
          <textarea
            className={styles.note}
            placeholder="¿Algo que debamos saber? (opcional)"
            maxLength={1000}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          {error ? <p className={styles.error} role="alert">{error}</p> : null}
          <div className={styles.row}>
            <button type="button" className={styles.button} onClick={() => { setOpen(false); setError(null) }} disabled={sending}>
              Cancelar
            </button>
            <button type="button" className={styles.primary} onClick={() => void send()} disabled={sending || uploading || photos.length === 0}>
              {sending ? 'Enviando…' : 'Enviar'}
            </button>
          </div>
        </>
      ) : null}
    </section>
  )
}
