import { useEffect, useState } from 'react'
import { callCompanyApi } from '../../services/companyApi'
import { friendlyErrorMessage } from '../../utils/friendlyError'
import { MAX_GROUP_MENUS, type GroupMenu } from '../../utils/groupMenus'
import styles from './GroupMenusEditor.module.css'

interface Draft {
  id: string
  name: string
  price: string
  minPax: string
  description: string
}

function toDraft(menu: GroupMenu): Draft {
  return {
    id: menu.id,
    name: menu.name,
    price: (menu.pricePerPersonCents / 100).toString().replace('.', ','),
    minPax: String(menu.minPax),
    description: menu.description,
  }
}

function newDraft(): Draft {
  return { id: '', name: '', price: '', minPax: '8', description: '' }
}

function priceCents(value: string): number {
  return Math.round(Number(value.replace(',', '.')) * 100)
}

/**
 * Menús de grupo: el cliente los ve al reservar para suficientes personas y el
 * elegido llega en la nota de la reserva. Con la fianza de arriba, el grupo que
 * falla paga.
 */
export function GroupMenusEditor({ companyId, demo }: { companyId: string; demo: boolean }) {
  const [drafts, setDrafts] = useState<Draft[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    if (demo) {
      setDrafts([toDraft({ id: 'despedida', name: 'Menú despedida', pricePerPersonCents: 3500, minPax: 8, description: 'Entrantes para compartir, principal, postre y bebida' })])
      return
    }
    let cancelled = false
    callCompanyApi<{ menus: GroupMenu[] }>(`/${encodeURIComponent(companyId)}/group-menus`, 'GET', undefined, 'No se pudieron cargar los menús de grupo.')
      .then((data) => { if (!cancelled) setDrafts(data.menus.map(toDraft)) })
      .catch(() => { if (!cancelled) setDrafts([]) })
    return () => { cancelled = true }
  }, [companyId, demo])

  if (!drafts) return <div className={styles.body}><p className={styles.status}>Cargando…</p></div>

  const change = (index: number, patch: Partial<Draft>) => {
    setStatus(null)
    setDrafts((current) => (current ?? []).map((draft, at) => (at === index ? { ...draft, ...patch } : draft)))
  }

  const save = async () => {
    if (demo) return
    const menus = drafts.map((draft) => ({
      id: draft.id,
      name: draft.name.trim(),
      pricePerPersonCents: priceCents(draft.price),
      minPax: Math.trunc(Number(draft.minPax)),
      description: draft.description.trim(),
    }))
    const broken = menus.findIndex((menu) => !menu.name || !(menu.pricePerPersonCents > 0) || !(menu.minPax >= 2))
    if (broken >= 0) {
      setStatus({ ok: false, text: `Al menú ${broken + 1} le falta el nombre, el precio o desde cuántas personas (2 o más).` })
      return
    }
    setSaving(true)
    setStatus(null)
    try {
      const data = await callCompanyApi<{ menus: GroupMenu[] }>(
        `/${encodeURIComponent(companyId)}/group-menus`,
        'PUT',
        { menus },
        'No se pudieron guardar los menús de grupo.',
      )
      setDrafts(data.menus.map(toDraft))
      setStatus({ ok: true, text: 'Guardado. Ya salen al reservar.' })
    } catch (error) {
      setStatus({ ok: false, text: friendlyErrorMessage(error, 'No se pudieron guardar los menús de grupo.') })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={styles.body}>
      {drafts.length === 0 ? (
        <p className={styles.empty}>Aún no tienes menús de grupo.</p>
      ) : drafts.map((draft, index) => (
        <div key={draft.id || `nuevo-${index}`} className={styles.menu}>
          <label className={`${styles.field} ${styles.name}`}>
            Nombre
            <input value={draft.name} maxLength={60} placeholder="Menú despedida" onChange={(event) => change(index, { name: event.target.value })} />
          </label>
          <label className={styles.field}>
            € por persona
            <input value={draft.price} inputMode="decimal" placeholder="35" onChange={(event) => change(index, { price: event.target.value.replace(/[^\d.,]/g, '') })} />
          </label>
          <label className={styles.field}>
            Desde (personas)
            <input value={draft.minPax} inputMode="numeric" placeholder="8" onChange={(event) => change(index, { minPax: event.target.value.replace(/\D/g, '') })} />
          </label>
          <button
            type="button"
            className={styles.remove}
            aria-label={`Quitar ${draft.name || `el menú ${index + 1}`}`}
            onClick={() => { setStatus(null); setDrafts((current) => (current ?? []).filter((_, at) => at !== index)) }}
            disabled={Boolean(demo)}
          >
            Quitar
          </button>
          <label className={`${styles.field} ${styles.description}`}>
            Qué incluye (opcional)
            <input value={draft.description} maxLength={240} placeholder="Entrantes para compartir, principal, postre y bebida" onChange={(event) => change(index, { description: event.target.value })} />
          </label>
        </div>
      ))}
      {status ? <p className={status.ok ? styles.status : styles.error} role="status">{status.text}</p> : null}
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.button}
          onClick={() => { setStatus(null); setDrafts((current) => [...(current ?? []), newDraft()]) }}
          disabled={drafts.length >= MAX_GROUP_MENUS || Boolean(demo)}
        >
          Añadir menú
        </button>
        <button type="button" className={styles.primary} onClick={() => void save()} disabled={saving || Boolean(demo)}>
          {saving ? 'Guardando…' : 'Guardar menús'}
        </button>
      </div>
    </div>
  )
}
