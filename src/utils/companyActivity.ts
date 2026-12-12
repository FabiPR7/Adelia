// «Actividad reciente» del Inicio del panel: cada aviso (reserva nueva, cancelada,
// reseña) se parte en quién, qué y para cuándo, para pintarlo como una ficha clara.
// Los avisos se guardan como frase; si alguna no encaja, se enseña la frase tal cual.

export type ActivityKind = 'reservation_new' | 'reservation_cancelled_by_client' | 'review_received'

export interface ActivityEntry {
  id: string
  kind: ActivityKind
  at: Date
  /** Frase original, por si no se puede partir. */
  text: string
  name: string | null
  /** «10 dic» y «20:00» de la reserva. */
  forDate: string | null
  forTime: string | null
  people: number | null
  rating: number | null
}

const NEW_RE = /^(.+?) ha reservado para el (.+?)(?: · (\d+) personas?)?\.?$/
const CANCEL_RE = /^(.+?) ha cancelado su reserva del (.+?)(?: · (\d+) personas?)?\.(?: .*)?$/
const REVIEW_RE = /^(.+?) te ha dejado (\d) estrellas?\.?$/
const WHEN_RE = /^(\d{1,2}) de ([a-záéíóú]+)(?: de \d{4})?(?:,? a las|,) ?(\d{1,2}:\d{2})?/i

function splitWhen(raw: string): { forDate: string | null; forTime: string | null } {
  const match = WHEN_RE.exec(raw.trim())
  if (!match) return { forDate: raw.trim() || null, forTime: null }
  return { forDate: `${match[1]} ${match[2].slice(0, 3).toLowerCase()}`, forTime: match[3] ?? null }
}

export function parseActivity(id: string, kind: ActivityKind, at: Date, text: string): ActivityEntry {
  const base: ActivityEntry = { id, kind, at, text, name: null, forDate: null, forTime: null, people: null, rating: null }
  const clean = text.trim()
  if (kind === 'review_received') {
    const match = REVIEW_RE.exec(clean)
    return match ? { ...base, name: match[1], rating: Number(match[2]) } : base
  }
  const match = (kind === 'reservation_new' ? NEW_RE : CANCEL_RE).exec(clean)
  if (!match) return base
  return { ...base, name: match[1], ...splitWhen(match[2]), people: match[3] ? Number(match[3]) : null }
}

/** «Hoy», «Ayer» o «lun 7 dic». */
export function activityDayLabel(at: Date, now: Date): string {
  const day = new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const diff = Math.round((today - day) / 86_400_000)
  if (diff === 0) return 'Hoy'
  if (diff === 1) return 'Ayer'
  return at.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '')
}
