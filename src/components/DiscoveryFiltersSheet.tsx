import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { SlidersHorizontal, X } from 'lucide-react'
import { FOOD_CATEGORIES } from '../data/foodCategories'
import { COMPANY_AMENITIES, COMPANY_PRICE_RANGES } from '../data/companyProfileFacilities'
import { countActiveFilters, EMPTY_DISCOVERY_FILTERS, TOP_RATED_MIN, type DiscoveryFilters } from '../utils/discoveryFilters'
import { madridClock, type OpenHoursFilter } from '../utils/openingHoursFilter'
import styles from './DiscoveryFiltersSheet.module.css'

const WEEKDAY_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
const AMENITIES_PREVIEW = 12

interface FiltersButtonProps {
  count: number
  onOpen: () => void
  onClear: () => void
}

/** El único botón de filtros del buscador: «Filtros · 3» y, con alguno puesto, «Quitar». */
export function DiscoveryFiltersButton({ count, onOpen, onClear }: FiltersButtonProps) {
  return (
    <span className={styles.buttonWrap}>
      <button
        type="button"
        className={count > 0 ? styles.openButtonActive : styles.openButton}
        onClick={onOpen}
        aria-haspopup="dialog"
      >
        <SlidersHorizontal size={15} aria-hidden="true" />
        Filtros
        {count > 0 ? <span className={styles.badge}>{count}</span> : null}
      </button>
      {count > 0 ? (
        <button type="button" className={styles.clearLink} onClick={onClear}>
          Quitar filtros
        </button>
      ) : null}
    </span>
  )
}

interface SheetProps {
  open: boolean
  value: DiscoveryFilters
  onClose: () => void
  onApply: (filters: DiscoveryFilters) => void
  /** Cuántos locales salen con estos filtros (para «Ver 12 locales»). */
  countFor: (filters: DiscoveryFilters) => number
}

type HoursMode = 'any' | 'now' | 'soon' | 'pick'

function hoursMode(hours: OpenHoursFilter | null): HoursMode {
  if (!hours) return 'any'
  return hours.kind === 'at' ? 'pick' : hours.kind
}

function toggleIn(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((item) => item !== id) : [...list, id]
}

/** Ventana con todos los filtros. Se aplican al pulsar «Ver N locales». */
export function DiscoveryFiltersSheet({ open, value, onClose, onApply, countFor }: SheetProps) {
  const [draft, setDraft] = useState<DiscoveryFilters>(value)
  const [showAllAmenities, setShowAllAmenities] = useState(false)
  const titleId = useId()
  const timeId = useId()
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    setDraft(value)
    const previous = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panelRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = overflow
      window.removeEventListener('keydown', onKey)
      previous?.focus?.()
    }
    // Solo al abrir: mientras está abierta se edita la copia.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const resultCount = useMemo(() => (open ? countFor(draft) : 0), [open, draft, countFor])

  // Hoy y mañana primero; luego el resto de la semana en orden.
  const dayOptions = useMemo(() => {
    const today = madridClock().weekday
    return Array.from({ length: 7 }, (_, offset) => {
      const day = (today + offset) % 7
      return { day, label: offset === 0 ? 'Hoy' : offset === 1 ? 'Mañana' : WEEKDAY_SHORT[day] }
    })
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null

  const mode = hoursMode(draft.hours)
  const picked = draft.hours?.kind === 'at' ? draft.hours : null
  const set = (patch: Partial<DiscoveryFilters>) => setDraft((current) => ({ ...current, ...patch }))
  const setMode = (next: HoursMode) => {
    if (next === 'any') set({ hours: null })
    else if (next === 'pick') set({ hours: picked ?? { kind: 'at', time: '', day: madridClock().weekday } })
    else set({ hours: { kind: next } })
  }
  const setPicked = (patch: { time?: string; day?: number | null }) =>
    set({ hours: { kind: 'at', time: picked?.time ?? '', day: picked?.day ?? null, ...patch } })
  const amenities = showAllAmenities ? COMPANY_AMENITIES : COMPANY_AMENITIES.slice(0, AMENITIES_PREVIEW)

  const chip = (on: boolean) => (on ? styles.chipOn : styles.chip)

  return createPortal(
    <div className={styles.backdrop} onClick={onClose} role="presentation">
      <div
        ref={panelRef}
        className={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <header className={styles.head}>
          <h2 id={titleId}>Filtros</h2>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Cerrar filtros">
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className={styles.body}>
          <section className={styles.section}>
            <h3>Horario</h3>
            <div className={styles.chips}>
              {([
                ['any', 'Cualquier momento'],
                ['now', 'Abierto ahora'],
                ['soon', 'Abre pronto'],
                ['pick', 'Elegir día y hora'],
              ] as const).map(([id, label]) => (
                <button key={id} type="button" className={chip(mode === id)} aria-pressed={mode === id} onClick={() => setMode(id)}>
                  {label}
                </button>
              ))}
            </div>
            {mode === 'pick' ? (
              <div className={styles.pick}>
                <div className={styles.chips} role="group" aria-label="Día">
                  {dayOptions.map((option) => (
                    <button
                      key={option.day}
                      type="button"
                      className={chip(picked?.day === option.day)}
                      aria-pressed={picked?.day === option.day}
                      onClick={() => setPicked({ day: option.day })}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <div className={styles.timeRow}>
                  <label htmlFor={timeId}>A las</label>
                  <input
                    id={timeId}
                    type="time"
                    step={900}
                    value={picked?.time ?? ''}
                    onChange={(event) => setPicked({ time: event.target.value })}
                  />
                  {picked?.time ? (
                    <button type="button" className={styles.textButton} onClick={() => setPicked({ time: '' })}>
                      A cualquier hora
                    </button>
                  ) : (
                    <span className={styles.hint}>Sin hora: que abra ese día</span>
                  )}
                </div>
              </div>
            ) : null}
          </section>

          <section className={styles.section}>
            <h3>Precio</h3>
            <div className={styles.chips}>
              {COMPANY_PRICE_RANGES.map((range) => {
                const on = draft.prices.includes(range.id)
                return (
                  <button key={range.id} type="button" className={chip(on)} aria-pressed={on} onClick={() => set({ prices: toggleIn(draft.prices, range.id) })}>
                    <span className={styles.price}>{range.label}</span> {range.hint}
                  </button>
                )
              })}
            </div>
          </section>

          <section className={styles.section}>
            <h3>Tipo de local</h3>
            <div className={styles.chips}>
              {([['restaurant', 'Restaurantes'], ['bar', 'Bares']] as const).map(([id, label]) => (
                <button key={id} type="button" className={chip(draft.venue === id)} aria-pressed={draft.venue === id} onClick={() => set({ venue: draft.venue === id ? '' : id })}>
                  {label}
                </button>
              ))}
            </div>
          </section>

          <section className={styles.section}>
            <h3>Comida</h3>
            <div className={styles.chips}>
              {FOOD_CATEGORIES.map((category) => {
                const on = draft.foods.includes(category.id)
                return (
                  <button key={category.id} type="button" className={chip(on)} aria-pressed={on} onClick={() => set({ foods: toggleIn(draft.foods, category.id) })}>
                    {category.label}
                  </button>
                )
              })}
            </div>
          </section>

          <section className={styles.section}>
            <h3>Servicios</h3>
            <div className={styles.chips}>
              {amenities.map((amenity) => {
                const on = draft.amenities.includes(amenity.id)
                return (
                  <button key={amenity.id} type="button" className={chip(on)} aria-pressed={on} onClick={() => set({ amenities: toggleIn(draft.amenities, amenity.id) })}>
                    {amenity.label}
                  </button>
                )
              })}
            </div>
            {COMPANY_AMENITIES.length > AMENITIES_PREVIEW ? (
              <button type="button" className={styles.textButton} onClick={() => setShowAllAmenities((current) => !current)}>
                {showAllAmenities ? 'Ver menos' : `Ver los ${COMPANY_AMENITIES.length}`}
              </button>
            ) : null}
          </section>

          <section className={styles.section}>
            <h3>Más</h3>
            <div className={styles.chips}>
              <button type="button" className={chip(draft.bookable)} aria-pressed={draft.bookable} onClick={() => set({ bookable: !draft.bookable })}>
                Se puede reservar en Adelia
              </button>
              <button type="button" className={chip(draft.topRated)} aria-pressed={draft.topRated} onClick={() => set({ topRated: !draft.topRated })}>
                Bien valorados ({TOP_RATED_MIN} o más)
              </button>
            </div>
          </section>
        </div>

        <footer className={styles.foot}>
          <button
            type="button"
            className={styles.reset}
            onClick={() => setDraft(EMPTY_DISCOVERY_FILTERS)}
            disabled={countActiveFilters(draft) === 0}
          >
            Quitar filtros
          </button>
          <button
            type="button"
            className={styles.apply}
            onClick={() => {
              onApply(draft)
              onClose()
            }}
          >
            {resultCount === 1 ? 'Ver 1 local' : `Ver ${resultCount} locales`}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}
