import { Router, type Request, type Response } from 'express'
import { MAX_GROUP_MENUS, sanitizeGroupMenus } from '../../src/utils/groupMenus.ts'
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { ensureCompanyOwner } from '../auth/verifyRequest.ts'
import {
  normalizeCompanyEmailTemplates,
  normalizeCompanySettingsPayload,
  normalizeQrBrandingConfig,
  parseCompanyQrBranding,
  parseFloorPlan,
  primaryFloorPlan,
  serializeCompanyQrBranding,
  serializeFloorPlanForFirestore,
  serializeFloorPlansForFirestore,
  validateCompanyContact,
  validateCompanyProfile,
  validateCompanyReservationSettings,
  validateCompanySettingsPayload,
} from '../company/sharedRules.ts'
import { parseStoredPlanId, planAllowsDeposits, planMaxPhotos, planMaxVideos } from '../company/planLimits.ts'
import { companyCanChargeDeposits } from '../reservations/bookingRules.ts'
import { countOutsideSchedule } from '../company/reservationsOutsideSchedule.ts'
import { ensureBusinessRules, getBusinessRules } from '../config/businessRules.ts'
import {
  allLockedStatus,
  applyLockedChanges,
  changedLockedFields,
  parseChangeLog,
} from '../company/profileChangeLimits.ts'
import { slugify, slugToAuthEmail } from '../../src/utils/helpers.ts'
import type { CompanySettingsPayload } from '../../src/types/index.ts'
import type { CompanyEmailTemplates, FloorPlan, QrBrandingConfig, QrBrandingKind } from '../../src/types/company.ts'

// Ajustes del local desde el panel. Antes el panel los escribía directamente en la base
// de datos; ahora el servidor comprueba que eres el dueño y limpia/valida con las MISMAS
// reglas que la web (server/company/sharedRules.ts).

const router = Router()
type Params = Record<string, string>

const COMPANY_TABLE_LIMIT = 80
const TABLE_ID_RE = /^[A-Za-z0-9_-]{1,40}$/

/** El primer nombre repetido (sin mirar mayúsculas), o null. */
export function duplicatedName(tables: Array<{ name: string }>): string | null {
  const seen = new Set<string>()
  for (const table of tables) {
    const key = table.name.trim().toLowerCase()
    if (seen.has(key)) return table.name.trim()
    seen.add(key)
  }
  return null
}
const QR_KINDS = new Set<QrBrandingKind>(['booking', 'menu', 'promotion'])

/**
 * El nombre del restaurante es también el nombre con el que se entra al panel. Si otro
 * local ya entra con ese nombre, antes se le pisaba su entrada y se quedaba fuera.
 */
export async function loginNameTakenByOther(loginName: string, companyId: string): Promise<boolean> {
  const loginId = slugify(loginName.trim())
  if (!loginId) return false
  const [loginSnap, slugSnap] = await Promise.all([
    adminDb.collection('logins').doc(loginId).get(),
    adminDb.collection('companies').where('slug', '==', loginId).limit(2).get(),
  ])
  const loginOwner = loginSnap.exists ? loginSnap.data()?.companyId : undefined
  if (loginSnap.exists && loginOwner !== companyId) return true
  return slugSnap.docs.some((docSnap) => docSnap.id !== companyId)
}

const NAME_TAKEN_MESSAGE = 'Ya hay otro restaurante en Lunelia con ese nombre. Añade algo que lo distinga (por ejemplo, el barrio o la ciudad).'

async function writeLoginIndex(loginName: string, authEmail: string, companyId: string) {
  const loginId = slugify(loginName.trim())
  if (!loginId) return
  await adminDb.collection('logins').doc(loginId).set({
    loginName: loginName.trim(),
    authEmail,
    role: 'company',
    companyId,
  })
}

function lockedRules() {
  const rules = getBusinessRules()
  return { max: rules.profileLockedMaxChanges, windowDays: rules.profileLockedWindowDays }
}

/** Cuántas veces más se puede cambiar el nombre, el tipo de local y el municipio. */
router.get('/:companyId/settings/change-limits', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    await ensureBusinessRules()
    const snap = await adminDb.collection('companies').doc(companyId).get()
    res.json({ limits: allLockedStatus(parseChangeLog(snap.data()?.profileChanges), lockedRules()) })
  } catch (error) {
    console.error('Company change limits error:', error)
    res.status(500).json({ error: 'No se pudieron cargar los límites.' })
  }
})

/**
 * Todo lo de «Mi restaurante» (contacto, perfil, reservas y horario, mapas…).
 * Con `?section=contact` o `?section=profile` solo se comprueba y se guarda esa parte:
 * antes guardar el teléfono podía fallar por un dato de otra parte (p. ej. la descripción)
 * y reescribía también el horario o los mapas con lo que tuviera esta pestaña abierta.
 */
router.put('/:companyId/settings', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const contactOnly = req.query.section === 'contact'
    const profileOnly = req.query.section === 'profile'
    const reservationOnly = req.query.section === 'reservation-settings'

    let normalized: CompanySettingsPayload
    try {
      normalized = normalizeCompanySettingsPayload(req.body as CompanySettingsPayload)
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Datos no válidos.' })
      return
    }
    const validationError = contactOnly
      ? validateCompanyContact(normalized)
      : profileOnly
        ? validateCompanyProfile(normalized)
        : reservationOnly
          ? validateCompanyReservationSettings(normalized)
          : validateCompanySettingsPayload(normalized) ?? validateCompanyReservationSettings(normalized)
    if (validationError) {
      res.status(400).json({ error: validationError })
      return
    }

    const companyRef = adminDb.collection('companies').doc(companyId)
    const [companySnap, credentialsSnap] = await Promise.all([
      companyRef.get(),
      adminDb.collection('companyCredentials').doc(companyId).get(),
    ])
    if (!companySnap.exists) {
      res.status(404).json({ error: 'Restaurante no encontrado.' })
      return
    }

    const currentData = companySnap.data() ?? {}
    // Fotos y vídeos según el plan. Lo que ya tenía subido se respeta: puede
    // guardar con más del tope siempre que no añada nuevos.
    if (!contactOnly && !reservationOnly) {
      const storedPlan = parseStoredPlanId(currentData.planId)
      const hadPhotos = Array.isArray(currentData.photos) ? currentData.photos.length : 0
      const hadVideos = Array.isArray(currentData.videos) ? currentData.videos.length : 0
      const maxPhotos = planMaxPhotos(storedPlan)
      const maxVideos = planMaxVideos(storedPlan)
      if (normalized.photos.length > Math.max(maxPhotos, hadPhotos)) {
        res.status(400).json({ error: `Tu plan permite hasta ${maxPhotos} fotos.` })
        return
      }
      if (normalized.videos.length > Math.max(maxVideos, hadVideos)) {
        res.status(400).json({
          error: maxVideos === 0 ? 'Los vídeos van con el plan Local.' : `Tu plan permite hasta ${maxVideos} vídeos.`,
        })
        return
      }
    }
    // Fianza: solo con un plan que la incluya y Stripe listo. Si no, las reservas que
    // la necesitan no se podrían hacer (nadie podría pagarla).
    if (!contactOnly && !profileOnly && normalized.reservationMode !== 'none' && normalized.depositEnabled) {
      if (!planAllowsDeposits(parseStoredPlanId(currentData.planId))) {
        res.status(400).json({ error: 'Las fianzas no están incluidas en tu plan.' })
        return
      }
      if (!companyCanChargeDeposits(currentData)) {
        res.status(400).json({ error: 'Completa la conexión con Stripe antes de activar las fianzas.' })
        return
      }
    }
    const keepName = profileOnly || reservationOnly
    const trimmedName = keepName ? String(currentData.name ?? '').trim() : normalized.name.trim()
    const currentName = String(currentData.name ?? '').trim()
    const nameChanged = trimmedName !== currentName

    // Nombre, tipo de local y municipio: solo unas pocas veces al año.
    await ensureBusinessRules()
    const changed = changedLockedFields(currentData, {
      ...(keepName ? {} : { name: trimmedName }),
      ...(contactOnly || reservationOnly ? {} : { venueTypes: normalized.venueTypes, municipality: normalized.municipality }),
    })
    const locked = applyLockedChanges(parseChangeLog(currentData.profileChanges), changed, lockedRules())
    if ('error' in locked) {
      res.status(409).json({ error: locked.error })
      return
    }
    const changeLogPatch = changed.length > 0 ? { profileChanges: locked.log } : {}
    const ownerUid = companySnap.data()?.ownerUid as string | undefined
    const authEmail =
      (credentialsSnap.data()?.authEmail as string | undefined)
      ?? slugToAuthEmail(String(companySnap.data()?.slug ?? ''))
    if (nameChanged && await loginNameTakenByOther(trimmedName, companyId)) {
      res.status(409).json({ error: NAME_TAKEN_MESSAGE })
      return
    }

    const batch = adminDb.batch()
    batch.update(companyRef, contactOnly ? {
      name: trimmedName,
      contactEmail: normalized.contactEmail,
      phone: normalized.phone,
      website: normalized.website,
      logoUrl: normalized.logoUrl,
      ...changeLogPatch,
      updatedAt: FieldValue.serverTimestamp(),
    } : reservationOnly ? {
      timeSlotMinutes: normalized.timeSlotMinutes,
      reservationMode: normalized.reservationMode,
      depositMinPax: normalized.depositMinPax,
      depositPerGuestCents: normalized.depositPerGuestCents,
      depositEnabled: normalized.depositEnabled,
      depositCancellationHours: normalized.depositCancellationHours,
      schedule: normalized.schedule,
      turns: normalized.turns,
      updatedAt: FieldValue.serverTimestamp(),
    } : profileOnly ? {
      location: normalized.location,
      municipality: normalized.municipality,
      country: normalized.country,
      postalCode: normalized.postalCode,
      latitude: normalized.latitude,
      longitude: normalized.longitude,
      description: normalized.description,
      photos: normalized.photos,
      mainPhotoIndex: normalized.mainPhotoIndex,
      videos: normalized.videos,
      characteristics: normalized.characteristics,
      venueTypes: normalized.venueTypes,
      amenities: normalized.amenities,
      priceRange: normalized.priceRange,
      ...changeLogPatch,
      updatedAt: FieldValue.serverTimestamp(),
    } : {
      ...changeLogPatch,
      name: trimmedName,
      contactEmail: normalized.contactEmail,
      phone: normalized.phone,
      website: normalized.website,
      location: normalized.location,
      municipality: normalized.municipality,
      country: normalized.country,
      postalCode: normalized.postalCode,
      latitude: normalized.latitude,
      longitude: normalized.longitude,
      description: normalized.description,
      logoUrl: normalized.logoUrl,
      photos: normalized.photos,
      mainPhotoIndex: normalized.mainPhotoIndex,
      videos: normalized.videos,
      characteristics: normalized.characteristics,
      venueTypes: normalized.venueTypes,
      amenities: normalized.amenities,
      priceRange: normalized.priceRange,
      timeSlotMinutes: normalized.timeSlotMinutes,
      reservationMode: normalized.reservationMode,
      depositMinPax: normalized.depositMinPax,
      depositPerGuestCents: normalized.depositPerGuestCents,
      depositEnabled: normalized.depositEnabled,
      depositCancellationHours: normalized.depositCancellationHours,
      schedule: normalized.schedule,
      turns: normalized.turns,
      floorPlan: serializeFloorPlanForFirestore(normalized.floorPlan),
      floorPlans: serializeFloorPlansForFirestore(normalized.floorPlans),
      updatedAt: FieldValue.serverTimestamp(),
    })
    if (nameChanged) {
      if (credentialsSnap.exists) {
        batch.update(credentialsSnap.ref, { loginName: trimmedName, updatedAt: FieldValue.serverTimestamp() })
      }
      if (ownerUid) {
        batch.update(adminDb.collection('users').doc(ownerUid), { loginName: trimmedName })
      }
    }
    await batch.commit()
    if (nameChanged && authEmail) {
      await writeLoginIndex(trimmedName, authEmail, companyId)
    }
    // Reservas ya hechas que el horario nuevo deja fuera (no se cancelan solas: se avisa).
    let outsideSchedule = 0
    if (reservationOnly) {
      try {
        const upcoming = await adminDb.collection('reservations')
          .where('companyId', '==', companyId)
          .where('startTime', '>=', Timestamp.now())
          .orderBy('startTime', 'asc')
          .select('startTime', 'status')
          .limit(500)
          .get()
        outsideSchedule = countOutsideSchedule(
          upcoming.docs.map((docSnap) => ({
            startTime: (docSnap.get('startTime') as Timestamp).toDate(),
            status: String(docSnap.get('status') ?? ''),
          })),
          normalized.schedule as unknown as Record<string, { active?: boolean }>,
        )
      } catch (error) {
        console.error('Outside schedule check error:', error)
      }
    }
    res.json({ ok: true, outsideSchedule })
  } catch (error) {
    console.error('Company settings save error:', error)
    res.status(500).json({ error: 'No se pudieron guardar los ajustes.' })
  }
})

/** Mostrar u ocultar el local en Lunelia. */
router.patch('/:companyId/visibility', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const { deactivated } = req.body as { deactivated?: unknown }
    if (typeof deactivated !== 'boolean') {
      res.status(400).json({ error: 'Valor no válido.' })
      return
    }
    const ref = adminDb.collection('companies').doc(companyId)
    const snap = await ref.get()
    if (!deactivated && snap.data()?.deactivatedByAdmin === true) {
      res.status(403).json({ error: 'Lunelia ha desactivado este local. Escríbenos para volver a activarlo.' })
      return
    }
    await ref.update({
      deactivated,
      deactivatedAt: deactivated ? FieldValue.serverTimestamp() : null,
      updatedAt: FieldValue.serverTimestamp(),
    })
    res.json({ ok: true })
  } catch (error) {
    console.error('Company visibility error:', error)
    res.status(500).json({ error: 'No se pudo cambiar la visibilidad.' })
  }
})

/** Sustituye la lista de mesas del local. */
router.put('/:companyId/tables', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const raw = (req.body as { tables?: unknown }).tables
    if (!Array.isArray(raw) || raw.length > COMPANY_TABLE_LIMIT) {
      res.status(400).json({ error: 'Lista de mesas no válida.' })
      return
    }
    const tables = raw.map((item, index) => {
      const row = (item ?? {}) as Record<string, unknown>
      const name = typeof row.name === 'string' ? row.name.trim().slice(0, 60) : ''
      const capacity = Math.trunc(Number(row.capacity))
      // Las mesas nuevas llegan ya con su id (así no pierden su sitio en el mapa).
      const id = typeof row.id === 'string' && TABLE_ID_RE.test(row.id.trim()) ? row.id.trim() : null
      return {
        id,
        name: name || `Mesa ${index + 1}`,
        capacity,
        floorPlanId: typeof row.floorPlanId === 'string' ? row.floorPlanId.trim().slice(0, 80) : '',
      }
    })
    if (tables.some((table) => !Number.isFinite(table.capacity) || table.capacity < 1 || table.capacity > 99)) {
      res.status(400).json({ error: 'Cada mesa necesita entre 1 y 99 plazas.' })
      return
    }
    const repeated = duplicatedName(tables)
    if (repeated) {
      res.status(400).json({ error: `Hay dos mesas llamadas «${repeated}». Ponles nombres distintos.` })
      return
    }
    const ids = tables.map((table) => table.id).filter(Boolean)
    if (new Set(ids).size !== ids.length) {
      res.status(400).json({ error: 'Lista de mesas no válida.' })
      return
    }

    const existing = await adminDb.collection('tables').where('companyId', '==', companyId).limit(COMPANY_TABLE_LIMIT).get()
    const existingIds = new Set(existing.docs.map((item) => item.id))
    // Solo se puede reutilizar un id si ya era una mesa de este local.
    for (const table of tables) {
      if (table.id && !existingIds.has(table.id)) {
        const other = await adminDb.collection('tables').doc(table.id).get()
        if (other.exists) table.id = null
      }
    }

    // No se borra una mesa con reservas por venir: se quedarían sin mesa y su
    // hueco parecería libre. Primero hay que moverlas o cancelarlas.
    const keptIds = new Set(tables.map((table) => table.id).filter(Boolean))
    const removed = existing.docs.filter((item) => !keptIds.has(item.id))
    const upcoming = await adminDb.collection('reservations')
      .where('companyId', '==', companyId)
      .where('startTime', '>=', Timestamp.now())
      .select('tableId', 'status', 'pax')
      .limit(2000)
      .get()
    if (removed.length > 0) {
      const removedIds = new Set(removed.map((item) => item.id))
      const blocked = new Map<string, number>()
      for (const doc of upcoming.docs) {
        const data = doc.data()
        if (data.status === 'cancelled' || !removedIds.has(String(data.tableId ?? ''))) continue
        blocked.set(String(data.tableId), (blocked.get(String(data.tableId)) ?? 0) + 1)
      }
      if (blocked.size > 0) {
        const names = removed
          .filter((item) => blocked.has(item.id))
          .map((item) => `«${String(item.data().name ?? 'Mesa')}» (${blocked.get(item.id)} ${blocked.get(item.id) === 1 ? 'reserva' : 'reservas'})`)
        res.status(409).json({
          error: `No se puede quitar ${names.join(', ')}: tiene reservas por venir. Muévelas a otra mesa o cancélalas antes.`,
        })
        return
      }
    }

    const batch = adminDb.batch()
    existing.docs.forEach((item) => batch.delete(item.ref))
    tables.forEach((table, index) => {
      const ref = table.id ? adminDb.collection('tables').doc(table.id) : adminDb.collection('tables').doc()
      batch.set(ref, {
        companyId,
        name: table.name,
        capacity: table.capacity,
        sortOrder: index,
        floorPlanId: table.floorPlanId,
      })
    })
    await batch.commit()

    // Mesa con menos plazas que una reserva ya hecha en ella: se guarda, pero se avisa.
    const capacityById = new Map(tables.filter((table) => table.id).map((table) => [table.id as string, table]))
    const tooSmall = new Map<string, number>()
    for (const doc of upcoming.docs) {
      const data = doc.data()
      const table = capacityById.get(String(data.tableId ?? ''))
      const pax = Number(data.pax) || 0
      if (!table || data.status === 'cancelled' || pax <= table.capacity) continue
      tooSmall.set(table.name, Math.max(tooSmall.get(table.name) ?? 0, pax))
    }
    const warnings = [...tooSmall].map(([name, pax]) => `«${name}» tiene una reserva de ${pax} personas y ahora es más pequeña.`)
    res.json({ ok: true, warnings })
  } catch (error) {
    console.error('Company tables save error:', error)
    res.status(500).json({ error: 'No se pudieron guardar las mesas.' })
  }
})

/** Mapas del local (editor de mapas). */
router.put('/:companyId/floor-plans', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const raw = (req.body as { floorPlans?: unknown }).floorPlans
    if (!Array.isArray(raw) || raw.length > 40) {
      res.status(400).json({ error: 'Mapas no válidos.' })
      return
    }
    const plans: FloorPlan[] = raw.length > 0 ? raw.map((item) => parseFloorPlan(item)) : [parseFloorPlan(undefined)]
    await adminDb.collection('companies').doc(companyId).update({
      floorPlan: serializeFloorPlanForFirestore(primaryFloorPlan(plans)),
      floorPlans: serializeFloorPlansForFirestore(plans),
      updatedAt: FieldValue.serverTimestamp(),
    })
    res.json({ ok: true })
  } catch (error) {
    console.error('Company floor plans save error:', error)
    res.status(500).json({ error: 'No se pudieron guardar los mapas.' })
  }
})

/** Plantillas de los correos al cliente. */
router.put('/:companyId/email-templates', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const templates = (req.body as { templates?: unknown }).templates
    if (!templates || typeof templates !== 'object') {
      res.status(400).json({ error: 'Plantillas no válidas.' })
      return
    }
    const normalized = normalizeCompanyEmailTemplates(templates as CompanyEmailTemplates)
    await adminDb.collection('companies').doc(companyId).collection('private').doc('ops').set(
      { emailTemplates: normalized, updatedAt: FieldValue.serverTimestamp() },
      { merge: true },
    )
    res.json({ ok: true })
  } catch (error) {
    console.error('Company email templates save error:', error)
    res.status(500).json({ error: 'No se pudo guardar la plantilla.' })
  }
})

/** Diseño del QR (de reservas o de carta). */
router.put('/:companyId/qr-branding', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const { kind, config } = req.body as { kind?: unknown; config?: unknown }
    if (typeof kind !== 'string' || !QR_KINDS.has(kind as QrBrandingKind) || !config || typeof config !== 'object') {
      res.status(400).json({ error: 'Diseño de QR no válido.' })
      return
    }
    const ref = adminDb.collection('companies').doc(companyId)
    const snap = await ref.get()
    const current = parseCompanyQrBranding(snap.data()?.qrBranding)
    await ref.update({
      qrBranding: serializeCompanyQrBranding({
        ...current,
        [kind]: normalizeQrBrandingConfig(config as QrBrandingConfig),
      }),
      updatedAt: FieldValue.serverTimestamp(),
    })
    res.json({ ok: true })
  } catch (error) {
    console.error('Company QR branding save error:', error)
    res.status(500).json({ error: 'No se pudo guardar el diseño del QR.' })
  }
})

/** Menús de grupo del local (despedidas, cumpleaños, empresas). */
router.get('/:companyId/group-menus', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const snap = await adminDb.collection('companies').doc(companyId).get()
    res.json({ menus: sanitizeGroupMenus(snap.data()?.groupMenus) })
  } catch (error) {
    console.error('Company group menus read error:', error)
    res.status(500).json({ error: 'No se pudieron cargar los menús de grupo.' })
  }
})

router.put('/:companyId/group-menus', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const raw = (req.body as { menus?: unknown })?.menus
    if (!Array.isArray(raw) || raw.length > MAX_GROUP_MENUS) {
      res.status(400).json({ error: `Como mucho ${MAX_GROUP_MENUS} menús de grupo.` })
      return
    }
    const menus = sanitizeGroupMenus(raw)
    if (menus.length !== raw.length) {
      res.status(400).json({ error: 'Cada menú necesita nombre, precio por persona y desde cuántas personas.' })
      return
    }
    await adminDb.collection('companies').doc(companyId).update({ groupMenus: menus, updatedAt: FieldValue.serverTimestamp() })
    res.json({ menus })
  } catch (error) {
    console.error('Company group menus save error:', error)
    res.status(500).json({ error: 'No se pudieron guardar los menús de grupo.' })
  }
})

/** Repara el índice de inicio de sesión del local (lo usaba el panel al abrir). */
router.post('/:companyId/login-index', async (req: Request<Params>, res: Response) => {
  try {
    const { companyId } = req.params
    if (!(await ensureCompanyOwner(req, res, companyId))) return
    const [credentialsSnap, companySnap] = await Promise.all([
      adminDb.collection('companyCredentials').doc(companyId).get(),
      adminDb.collection('companies').doc(companyId).get(),
    ])
    if (!credentialsSnap.exists || !companySnap.exists) {
      res.json({ ok: true })
      return
    }
    const loginName = (credentialsSnap.data()?.loginName as string | undefined) ?? (companySnap.data()?.name as string | undefined)
    const authEmail = (credentialsSnap.data()?.authEmail as string | undefined) ?? slugToAuthEmail(String(companySnap.data()?.slug ?? ''))
    if (loginName && authEmail) {
      // Por seguridad, nunca debe quedar una contraseña guardada en claro.
      if ('loginPassword' in (credentialsSnap.data() ?? {}) || 'password' in (credentialsSnap.data() ?? {})) {
        await credentialsSnap.ref.update({ loginPassword: FieldValue.delete(), password: FieldValue.delete() })
      }
      await writeLoginIndex(loginName, authEmail, companyId)
    }
    res.json({ ok: true, at: Timestamp.now().toMillis() })
  } catch (error) {
    console.error('Company login index error:', error)
    res.status(500).json({ error: 'No se pudo actualizar el acceso.' })
  }
})

export default router
