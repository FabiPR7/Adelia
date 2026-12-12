import { createPortal } from 'react-dom'
import { useEffect, useId, useState } from 'react'
import { Download, X } from 'lucide-react'
import { QR_PRINT_STYLES, canvasToA4Pdf, downloadBlob, type QrPrintStyle } from '../utils/qrPrintSheets'
import styles from './QrPrintStyleModal.module.css'

const STORAGE_KEY = 'adelia-qr-print-style'

function savedStyle(): QrPrintStyle {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY)
    if (QR_PRINT_STYLES.some((item) => item.id === value)) return value as QrPrintStyle
  } catch {
    // Sin acceso al almacenamiento: estilo por defecto.
  }
  return 'crema'
}

interface QrPrintStyleModalProps {
  title: string
  hint: string
  /** Dibuja la hoja con el estilo dado; `scale` < 1 para la vista previa. */
  build: (style: QrPrintStyle, scale?: number) => Promise<HTMLCanvasElement>
  filename: string
  onClose: () => void
}

/** Ventana para elegir uno de los 3 estilos del cartel o la hoja de QR y descargarlo en PDF. */
function QrPrintStyleModal({ title, hint, build, filename, onClose }: QrPrintStyleModalProps) {
  const titleId = useId()
  const [selected, setSelected] = useState<QrPrintStyle>(savedStyle)
  const [previews, setPreviews] = useState<Partial<Record<QrPrintStyle, string>>>({})
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      for (const item of QR_PRINT_STYLES) {
        try {
          const canvas = await build(item.id, 0.2)
          if (cancelled) return
          const url = canvas.toDataURL('image/jpeg', 0.85)
          setPreviews((current) => ({ ...current, [item.id]: url }))
        } catch {
          // Si una vista previa falla, se puede descargar igual.
        }
      }
    })()
    return () => {
      cancelled = true
    }
    // La vista previa se hace una vez al abrir.
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !downloading) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [downloading, onClose])

  const handleDownload = async () => {
    setDownloading(true)
    setError(null)
    try {
      try {
        window.localStorage.setItem(STORAGE_KEY, selected)
      } catch {
        // No pasa nada si no se puede recordar.
      }
      const canvas = await build(selected)
      downloadBlob(await canvasToA4Pdf(canvas), filename)
      onClose()
    } catch {
      setError('No se pudo generar el PDF. Inténtalo de nuevo.')
    } finally {
      setDownloading(false)
    }
  }

  // Directo en <body>: así sale por encima de paneles y ventanas abiertas.
  return createPortal(
    <div className={styles.overlay} onClick={() => !downloading && onClose()}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <button type="button" className={styles.close} onClick={onClose} aria-label="Cerrar" disabled={downloading}>
          <X size={18} />
        </button>
        <h2 id={titleId} className={styles.title}>{title}</h2>
        <p className={styles.hint}>{hint}</p>

        <div className={styles.options} role="radiogroup" aria-label="Estilo">
          {QR_PRINT_STYLES.map((item) => (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={selected === item.id}
              className={`${styles.option} ${selected === item.id ? styles.optionActive : ''}`}
              onClick={() => setSelected(item.id)}
            >
              <span className={styles.thumb}>
                {previews[item.id] ? <img src={previews[item.id]} alt="" /> : <span className={styles.thumbLoading} />}
              </span>
              <span className={styles.optionLabel}>{item.label}</span>
            </button>
          ))}
        </div>

        {error ? <p className={styles.error}>{error}</p> : null}

        <button type="button" className={styles.download} onClick={handleDownload} disabled={downloading}>
          <Download size={16} aria-hidden="true" />
          {downloading ? 'Generando…' : 'Descargar PDF'}
        </button>
      </div>
    </div>,
    document.body,
  )
}

export default QrPrintStyleModal
