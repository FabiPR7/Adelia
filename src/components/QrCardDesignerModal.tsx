import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Download, Lock, X } from 'lucide-react'
import { cardFrameName, type CardFrameId } from '../data/cardFrames'
import { useDesignUnlocks } from '../hooks/useDesignUnlocks'
import {
  CARD_COLOR_PRESETS,
  CARD_LAYOUTS,
  CARD_THEMES,
  CARDS_PER_PAGE,
  buildCardPreview,
  buildCardSheet,
  defaultCardDesign,
  type CardColors,
  type CardContent,
  type CardDesign,
} from '../utils/qrCardDesigner'
import { canvasToA4Pdf, downloadBlob } from '../utils/qrPrintSheets'
import styles from './QrCardDesignerModal.module.css'

interface QrCardDesignerModalProps {
  /** Título de la ventana. */
  heading: string
  content: CardContent
  /** Título grande que sale de entrada (el de la promo, o «Mira nuestra carta»). */
  defaultTitle: string
  /** Para recordar el diseño de este local (y tipo de tarjeta). */
  storageKey: string
  filename: string
  onClose: () => void
}

function loadSavedDesign(key: string, fallback: CardDesign): CardDesign {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return fallback
    const saved = JSON.parse(raw) as Partial<CardDesign>
    // El título es de cada promo: se guarda el estilo, no el texto del premio.
    return { ...fallback, ...saved, title: fallback.title }
  } catch {
    return fallback
  }
}

const COLOR_FIELDS: { key: keyof CardColors; label: string }[] = [
  { key: 'background', label: 'Fondo' },
  { key: 'text', label: 'Texto' },
  { key: 'accent', label: 'Detalles' },
]

/**
 * Editor de las tarjetitas con QR: el local elige diseño, adornos, colores,
 * textos y cuántas caben en el A4, lo ve al momento y lo descarga en PDF.
 */
function QrCardDesignerModal({ heading, content, defaultTitle, storageKey, filename, onClose }: QrCardDesignerModalProps) {
  const titleId = useId()
  const [design, setDesign] = useState<CardDesign>(() =>
    loadSavedDesign(storageKey, defaultCardDesign(content.kind, defaultTitle)),
  )
  const [preview, setPreview] = useState<string | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const renderId = useRef(0)
  const unlocks = useDesignUnlocks()
  // Lo que ya tenía puesto al abrir se queda aunque ahora esté bloqueado.
  const initial = useRef(design)
  const [lockNote, setLockNote] = useState<{ group: string; text: string } | null>(null)

  useEffect(() => {
    const id = ++renderId.current
    const timer = window.setTimeout(() => {
      void buildCardPreview(design, content, 460)
        .then((canvas) => {
          if (id === renderId.current) setPreview(canvas.toDataURL('image/jpeg', 0.9))
        })
        .catch(() => {
          if (id === renderId.current) setError('No se pudo dibujar la vista previa.')
        })
    }, 180)
    return () => window.clearTimeout(timer)
  }, [design, content])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !downloading) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [downloading, onClose])

  const update = (patch: Partial<CardDesign>) => {
    setError(null)
    setLockNote(null)
    setDesign((current) => ({ ...current, ...patch }))
  }

  const handleDownload = async () => {
    setDownloading(true)
    setError(null)
    try {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(design))
      } catch {
        // No pasa nada si no se puede recordar.
      }
      const canvas = await buildCardSheet(design, content)
      downloadBlob(await canvasToA4Pdf(canvas), filename)
      onClose()
    } catch {
      setError('No se pudo generar el PDF. Inténtalo de nuevo.')
    } finally {
      setDownloading(false)
    }
  }

  const layoutLocked = (id: string) => id !== initial.current.layout && !unlocks.has('cardLayout', id)
  const colorsLocked = (id: string, colors: CardColors) =>
    JSON.stringify(colors) !== JSON.stringify(initial.current.colors) && !unlocks.has('cardColors', id)
  const themeLocked = (id: string) => id !== initial.current.themeId && !unlocks.hasOrnament(id)
  const showGoal = (group: string, kind: 'cardLayout' | 'cardColors', id: string) => {
    const info = unlocks.lockInfo(kind, id)
    if (!info) return
    setLockNote({ group, text: `«${info.name}» se gana en Compite: ${info.label.charAt(0).toLowerCase()}${info.label.slice(1)} (${Math.min(info.value, info.target)}/${info.target}).` })
  }
  const showFrameGoal = (themeName: string, themeId: string) => {
    const frame = cardFrameName(unlocks.ornamentFrame(themeId) as CardFrameId)
    setLockNote({
      group: 'themes',
      text: frame
        ? `Los adornos «${themeName}» vienen con el marco «${frame}». Gánalo en Compite › Perfil competidor.`
        : `Los adornos «${themeName}» se ganan en Compite.`,
    })
  }
  const note = (group: string) =>
    lockNote?.group === group ? <p className={styles.lockNote} role="status"><Lock size={13} aria-hidden="true" /> {lockNote.text}</p> : null

  const activePreset = CARD_COLOR_PRESETS.find(
    (preset) => JSON.stringify(preset.colors) === JSON.stringify(design.colors),
  )?.id

  // Directo en <body>: dentro del editor de promociones quedaba por debajo y no se veía.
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
        <h2 id={titleId} className={styles.title}>{heading}</h2>
        <p className={styles.hint}>
          Hoja A4 con {design.perPage} tarjetas iguales para recortar. Cámbiala a tu gusto.
        </p>

        <div className={styles.body}>
          <div className={styles.previewCol}>
            <div className={styles.previewBox}>
              {preview ? <img src={preview} alt="Vista previa de la tarjeta" /> : <span className={styles.previewLoading} />}
            </div>
          </div>

          <div className={styles.controls}>
            <fieldset className={styles.group}>
              <legend>Diseño</legend>
              <div className={styles.segmented}>
                {CARD_LAYOUTS.map((item) => {
                  const locked = layoutLocked(item.id)
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={design.layout === item.id}
                      className={design.layout === item.id ? styles.segActive : locked ? styles.segLocked : undefined}
                      onClick={() => (locked ? showGoal('layout', 'cardLayout', item.id) : update({ layout: item.id }))}
                    >
                      {locked ? <Lock size={13} aria-label="Bloqueado" /> : null}
                      {item.label}
                    </button>
                  )
                })}
              </div>
              {note('layout')}
            </fieldset>

            <fieldset className={styles.group}>
              <legend>Tarjetas por hoja</legend>
              <div className={styles.segmented}>
                {CARDS_PER_PAGE.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    aria-pressed={design.perPage === item.value}
                    className={design.perPage === item.value ? styles.segActive : undefined}
                    onClick={() => update({ perPage: item.value })}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className={styles.group}>
              <legend>Adornos</legend>
              <div className={styles.themes}>
                <button
                  type="button"
                  className={`${styles.theme} ${design.themeId === null ? styles.themeActive : ''}`}
                  aria-pressed={design.themeId === null}
                  onClick={() => update({ themeId: null })}
                >
                  <span className={styles.themeNone}>Sin adornos</span>
                </button>
                {CARD_THEMES.map((theme) => {
                  const locked = themeLocked(theme.id)
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      title={locked ? `${theme.name} (bloqueado)` : theme.name}
                      aria-label={locked ? `${theme.name}, bloqueado` : theme.name}
                      aria-pressed={design.themeId === theme.id}
                      className={`${styles.theme} ${design.themeId === theme.id ? styles.themeActive : ''} ${locked ? styles.themeLocked : ''}`}
                      style={{ background: theme.colors.background }}
                      onClick={() => (locked ? showFrameGoal(theme.name, theme.id) : update({ themeId: theme.id, colors: theme.colors }))}
                    >
                      <img src={theme.feature} alt="" loading="lazy" />
                      <span style={{ color: theme.colors.text }}>{theme.name}</span>
                      {locked ? <span className={styles.lockBadge} aria-hidden="true"><Lock size={12} /></span> : null}
                    </button>
                  )
                })}
              </div>
              {note('themes')}
            </fieldset>

            <fieldset className={styles.group}>
              <legend>Colores</legend>
              <div className={styles.swatches}>
                {CARD_COLOR_PRESETS.map((preset) => {
                  const locked = colorsLocked(preset.id, preset.colors)
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      title={locked ? `${preset.label} (bloqueado)` : preset.label}
                      aria-label={locked ? `${preset.label}, bloqueado` : preset.label}
                      aria-pressed={activePreset === preset.id}
                      className={`${styles.swatch} ${activePreset === preset.id ? styles.swatchActive : ''} ${locked ? styles.swatchLocked : ''}`}
                      style={{ background: preset.colors.background, color: preset.colors.accent }}
                      onClick={() => (locked ? showGoal('colors', 'cardColors', preset.id) : update({ colors: preset.colors }))}
                    >
                      {locked ? <Lock size={12} aria-hidden="true" /> : <span style={{ background: preset.colors.accent }} />}
                    </button>
                  )
                })}
              </div>
              {note('colors')}
              <div className={styles.pickers}>
                {COLOR_FIELDS.map((field) => (
                  <label key={field.key} className={styles.picker}>
                    <input
                      type="color"
                      value={design.colors[field.key]}
                      onChange={(event) => update({ colors: { ...design.colors, [field.key]: event.target.value } })}
                    />
                    <span>{field.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className={styles.group}>
              <legend>Textos</legend>
              <label className={styles.field}>
                <span>Frase de arriba</span>
                <input value={design.kicker} maxLength={40} onChange={(event) => update({ kicker: event.target.value })} />
              </label>
              <label className={styles.field}>
                <span>Título</span>
                <input value={design.title} maxLength={70} onChange={(event) => update({ title: event.target.value })} />
              </label>
              <label className={styles.field}>
                <span>Bajo el QR</span>
                <input value={design.cta} maxLength={40} onChange={(event) => update({ cta: event.target.value })} />
              </label>
              {content.description ? (
                <label className={styles.check}>
                  <input
                    type="checkbox"
                    checked={design.showDescription}
                    onChange={(event) => update({ showDescription: event.target.checked })}
                  />
                  <span>Poner la descripción</span>
                </label>
              ) : null}
            </fieldset>
          </div>
        </div>

        {error ? <p className={styles.error}>{error}</p> : null}

        <button type="button" className={styles.download} onClick={handleDownload} disabled={downloading}>
          <Download size={16} aria-hidden="true" />
          {downloading ? 'Generando…' : 'Descargar PDF (A4)'}
        </button>
      </div>
    </div>,
    document.body,
  )
}

export default QrCardDesignerModal
