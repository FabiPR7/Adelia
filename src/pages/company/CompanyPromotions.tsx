import { useCallback, useEffect, useMemo, useState, type CSSProperties, type InputHTMLAttributes, type ReactNode } from 'react'
import {
  Check,
  Download,
  Euro,
  Eye,
  Gift,
  Info,
  KeyRound,
  Layers,
  Pause,
  Pencil,
  Percent,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Shuffle,
  Sparkles,
  Tag,
  Tags,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react'
import { createPortal } from 'react-dom'
import ConfirmDialog from '../../components/ConfirmDialog'
import { PROMOTION_TYPE_ORDER, PROMOTION_TYPE_STYLE } from '../../utils/promotionTypeStyle'
import { takeNewPromotionFormRequest } from './promotionFormRequest'
import ImageUploader from '../../components/ImageUploader'
import PromotionPhotoCollage from '../../components/promotions/PromotionPhotoCollage'
import PromotionProductPicker from '../../components/promotions/PromotionProductPicker'
import PromotionScanLanding from '../../components/promotions/PromotionScanLanding'
import { useAuth } from '../../context/AuthContext'
import { useCompanyDemo } from '../../context/CompanyDemoContext'
import { getCompanyPlan, parseCompanyPlanId } from '../../data/companyPlans'
import {
  planAllowsPromotions,
  planAllowsPromotionType,
  planMaxPromosOfType,
  planRequiredForPromoCount,
  promotionTypeCapability,
  requiredPlanName,
} from '../../data/companyPlanLimits'
import { LockedControl } from '../../components/PlanLockHint'
import { getCompanyMenuNodes } from '../../services/companyMenu'
import {
  createCompanyPromotion,
  deleteCompanyPromotion,
  getCompanyPromotions,
  setCompanyPromotionActive,
  updateCompanyPromotion,
} from '../../services/promotions'
import { getPromotionPinSettings, savePromotionPinSettings } from '../../services/promotionPin'
import { getFirestoreErrorMessage } from '../../services/firestore'
import type {
  CompanyPromotion,
  MenuNode,
  PromotionInput,
  PromotionOfferKind,
  PromotionPinRotation,
  PromotionType,
} from '../../types'
import {
  defaultPromotionInput,
  defaultPromotionOffer,
  PROMOTION_OFFER_KIND_HINTS,
  PROMOTION_OFFER_KIND_LABELS,
  PROMOTION_TYPE_HINTS,
  PROMOTION_TYPE_LABELS,
  validatePromotionInput,
} from '../../types/company'
import { buildBrandedQrDataUrl } from '../../utils/bookingQr'
import { getPublicPromotionLandingUrl, withQrMark } from '../../utils/helpers'
import {
  buildPromotionProductRefs,
  formatPromotionOfferSummary,
  formatReservationOrConsumptionCount,
  suggestPromotionTitle,
} from '../../utils/promotionOffer'
import { buildPromotionScanPreview } from '../../utils/promotionScanPreview'
import { describePromotionRules } from '../../utils/promotionRules'
import {
  formatPromotionPinRotationHint,
  generatePromotionPinCode,
  normalizePromotionPinCode,
  PROMOTION_PIN_ROTATION_LABELS,
  validatePromotionPinCode,
} from '../../utils/promotionPin'
import { defaultQrBrandingConfig, resolveBrandedQrOptions } from '../../utils/qrBranding'
import styles from './CompanyPromotions.module.css'
import { useQrScanCounts } from '../../hooks/useQrScanCounts'
import QrScanBadge from '../../components/QrScanBadge'
import QrCardDesignerModal from '../../components/QrCardDesignerModal'

interface CompanyPromotionsProps {
  companyId: string
}

const PROMOTION_TYPES: PromotionType[] = PROMOTION_TYPE_ORDER
const PROMOTION_OFFER_KINDS = Object.keys(PROMOTION_OFFER_KIND_LABELS) as PromotionOfferKind[]
const PIN_ROTATIONS: PromotionPinRotation[] = ['daily', 'weekly', 'monthly', 'manual']

function promotionToInput(promotion: CompanyPromotion): PromotionInput {
  return {
    type: promotion.type,
    title: promotion.title,
    description: promotion.description,
    photoUrl: promotion.photoUrl,
    offer: { ...promotion.offer },
    productIds: promotion.productRefs.map((ref) => ref.nodeId),
    active: promotion.active,
    requiresReservation: promotion.requiresReservation,
    requiredReservations: promotion.requiredReservations,
    minimumSpendEnabled: promotion.minimumSpendEnabled,
    minimumSpendCents: promotion.minimumSpendCents,
    activeFromTime: promotion.activeFromTime,
    activeToTime: promotion.activeToTime,
    maxRedemptions: promotion.maxRedemptions,
    arrivalWindowMinutes: promotion.arrivalWindowMinutes,
    maxClaimsPerCustomer: promotion.maxClaimsPerCustomer,
    claimWindowEnabled: promotion.claimWindowEnabled,
  }
}

function promotionSummary(promotion: CompanyPromotion): string {
  const offerSummary = formatPromotionOfferSummary(promotion.offer)
  const productCount = promotion.productRefs.length
  const minSpendLabel = promotion.minimumSpendEnabled && promotion.minimumSpendCents != null && promotion.minimumSpendCents > 0
    ? `mín. ${(promotion.minimumSpendCents / 100).toFixed(2).replace('.', ',')} €`
    : null

  if (promotion.type === 'reservation_ladder') {
    const parts: string[] = [offerSummary]

    if (promotion.requiresReservation && promotion.requiredReservations != null && promotion.requiredReservations > 0) {
      parts.unshift(formatReservationOrConsumptionCount(promotion.requiredReservations))
    }

    if (minSpendLabel) {
      parts.push(minSpendLabel)
    }

    return parts.join(' · ')
  }

  if (promotion.type === 'attendance') {
    const parts = [`${promotion.activeFromTime}-${promotion.activeToTime}`, offerSummary]
    if (minSpendLabel) {
      parts.push(minSpendLabel)
    }
    return parts.join(' · ')
  }

  const productLabel = productCount > 0 ? ` · ${productCount} producto${productCount === 1 ? '' : 's'}` : ''
  // La promo «Normal» no tiene horas: sin esto salía un guion suelto.
  const parts = [promotion.activeFromTime ? `${promotion.activeFromTime}-${promotion.activeToTime}` : '', offerSummary].filter(Boolean)
  if (minSpendLabel) {
    parts.push(minSpendLabel)
  }
  return `${parts.join(' · ')}${productLabel}`
}

function CompanyPromotions({ companyId }: CompanyPromotionsProps) {
  const { user, profile, company } = useAuth()
  const demo = useCompanyDemo()
  const planId = parseCompanyPlanId(company?.planId)
  const [promotions, setPromotions] = useState<CompanyPromotion[]>([])
  const [menuNodes, setMenuNodes] = useState<MenuNode[]>([])
  const [selectedType, setSelectedType] = useState<PromotionType>('reservation_ladder')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<PromotionInput>(defaultPromotionInput('reservation_ladder'))
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [createdNotice, setCreatedNotice] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<CompanyPromotion | null>(null)
  const [pinCode, setPinCode] = useState('')
  const [pinRotation, setPinRotation] = useState<PromotionPinRotation>('manual')
  const [pinNextRotationAt, setPinNextRotationAt] = useState<Date | null>(null)
  const [pinLoading, setPinLoading] = useState(true)
  const [pinSaving, setPinSaving] = useState(false)
  const [pinError, setPinError] = useState<string | null>(null)
  const [pinSavedMessage, setPinSavedMessage] = useState<string | null>(null)
  const [scanPreviewOpen, setScanPreviewOpen] = useState(false)
  const [couponsOpen, setCouponsOpen] = useState(false)
  const [qrPreviewUrl, setQrPreviewUrl] = useState<string | null>(null)
  const qrScanCounts = useQrScanCounts(companyId)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'paused' | 'soldout'>('all')
  // Una sola lista: «Todas» o un tipo concreto (cada tipo con su color).
  const [typeFilter, setTypeFilter] = useState<'all' | PromotionType>('all')
  const [typePickerOpen, setTypePickerOpen] = useState(false)
  const [pickerError, setPickerError] = useState<string | null>(null)
  const [pinOpen, setPinOpen] = useState(false)
  // Cómo estaba el formulario al abrirlo: si cambió, se pregunta antes de cerrar sin guardar.
  const [formSnapshot, setFormSnapshot] = useState('')
  const [confirmDiscard, setConfirmDiscard] = useState(false)

  // Escape cierra el panel lateral (salvo que haya otra ventana encima).
  useEffect(() => {
    if (!drawerOpen || scanPreviewOpen) {
      return
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') requestCloseDrawer()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawerOpen, scanPreviewOpen, form, formSnapshot, confirmDiscard])

  const loadPromotions = useCallback(async (fresh = false) => {
    setLoading(true)
    setError(null)

    try {
      const data = await getCompanyPromotions(companyId, { fresh })
      setPromotions(data)
    } catch (err) {
      const message = getFirestoreErrorMessage(err)
      const errorCode = typeof err === 'object' && err !== null && 'code' in err
        ? String(err.code)
        : 'unknown'

      // Nada de instrucciones técnicas para el restaurante: el código ayuda a soporte.
      // El código técnico va a la consola (para soporte), no al restaurante.
      console.error('Promociones: no se pudieron cargar.', errorCode, err)
      setError(
        errorCode === 'permission-denied'
          ? 'No se pudieron cargar tus promociones. Recarga la página y, si sigue igual, escríbenos.'
          : message,
      )
    } finally {
      setLoading(false)
    }
  }, [companyId])

  const menuProducts = useMemo(
    () => menuNodes.filter((node) => node.nodeType === 'product'),
    [menuNodes],
  )

  const previewProductRefs = useMemo(
    () => buildPromotionProductRefs(form.productIds, menuProducts),
    [form.productIds, menuProducts],
  )

  const promotionLandingUrl = company && editingId
    ? getPublicPromotionLandingUrl(company.slug, editingId)
    : ''

  const scanPreviewPromotion = useMemo(() => {
    if (!company) {
      return null
    }

    return buildPromotionScanPreview(
      company,
      form,
      previewProductRefs,
      editingId ?? 'preview',
    )
  }, [company, form, previewProductRefs, editingId])

  const qrBrandingContext = useMemo(
    () => ({
      companyName: company?.name ?? '',
      companyLogoUrl: company?.logoUrl ?? '',
      promotionTitle: form.title.trim() || company?.name || '',
    }),
    [company?.name, company?.logoUrl, form.title],
  )

  useEffect(() => {
    if (!promotionLandingUrl || !company) {
      setQrPreviewUrl(null)
      return
    }

    let cancelled = false
    // Mismo diseño para todos los locales (ya no se personaliza).
    const renderOptions = resolveBrandedQrOptions(
      defaultQrBrandingConfig(),
      'promotion',
      qrBrandingContext,
    )

    void buildBrandedQrDataUrl(withQrMark(promotionLandingUrl, 'promo'), renderOptions)
      .then((dataUrl) => {
        if (!cancelled) {
          setQrPreviewUrl(dataUrl)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrPreviewUrl(null)
        }
      })

    return () => {
      cancelled = true
    }
  }, [company, promotionLandingUrl, qrBrandingContext])

  useEffect(() => {
    if (!scanPreviewOpen) {
      return
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setScanPreviewOpen(false)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [scanPreviewOpen])

  const loadMenuProducts = useCallback(async () => {
    try {
      const nodes = await getCompanyMenuNodes(companyId)
      setMenuNodes(nodes)
    } catch {
      setMenuNodes([])
    }
  }, [companyId])

  const loadPromotionPin = useCallback(async () => {
    setPinLoading(true)
    setPinError(null)

    try {
      const settings = await getPromotionPinSettings(companyId)
      setPinCode(settings.code)
      setPinRotation(settings.rotation)
      setPinNextRotationAt(settings.nextRotationAt)
    } catch (err) {
      setPinError(getFirestoreErrorMessage(err, 'load'))
    } finally {
      setPinLoading(false)
    }
  }, [companyId])

  useEffect(() => {
    if (!user || profile?.companyId !== companyId) {
      return
    }

    void loadMenuProducts()
  }, [user, profile?.companyId, companyId, loadMenuProducts])

  useEffect(() => {
    if (!user || profile?.companyId !== companyId) {
      return
    }

    void loadPromotions()
  }, [user, profile?.companyId, companyId, loadPromotions])

  useEffect(() => {
    if (!user || profile?.companyId !== companyId) {
      return
    }

    void loadPromotionPin()
  }, [user, profile?.companyId, companyId, loadPromotionPin])

  const filteredPromotions = useMemo(
    () => promotions
      .filter((promotion) => typeFilter === 'all' || promotion.type === typeFilter)
      .sort((left, right) => {
        // Primero las activas; luego por tipo; las de visitas, de menos a más visitas.
        if (left.active !== right.active) return left.active ? -1 : 1
        const byType = PROMOTION_TYPES.indexOf(left.type) - PROMOTION_TYPES.indexOf(right.type)
        if (byType !== 0) return byType
        if (left.type === 'reservation_ladder') {
          return (left.requiredReservations ?? 0) - (right.requiredReservations ?? 0)
        }
        return right.updatedAt.getTime() - left.updatedAt.getTime()
      }),
    [promotions, typeFilter],
  )

  const selectedTypeCount = promotions.filter((promotion) => promotion.type === selectedType).length
  const selectedTypeMax = planMaxPromosOfType(planId, selectedType)
  const selectedTypeAllowed = planAllowsPromotionType(planId, selectedType)
  const canCreatePromo = selectedTypeAllowed && (selectedTypeMax == null || selectedTypeCount < selectedTypeMax)

  const promoCapMessage = (type: PromotionType = selectedType) => {
    const typeLabel = PROMOTION_TYPE_LABELS[type].toLowerCase()
    const planName = getCompanyPlan(planId).name
    const typeMax = planMaxPromosOfType(planId, type)
    const typeCount = promotions.filter((promotion) => promotion.type === type).length
    const nextPlan = planRequiredForPromoCount(type, typeCount + 1)
    if (typeMax == null) {
      return `No puedes crear más promociones de ${typeLabel}.`
    }
    if (nextPlan === planId || planMaxPromosOfType(nextPlan, type) === typeMax) {
      return `En ${planName} el máximo es ${typeMax} promociones de ${typeLabel}.`
    }
    return `En ${planName} puedes tener ${typeMax} promociones de ${typeLabel}. Pasa a ${requiredPlanName(promotionTypeCapability(type), nextPlan)} para crear más.`
  }

  /** ¿Se puede crear una más de este tipo con el plan? null = sí; si no, el motivo. */
  const createBlockedReason = (type: PromotionType): string | null => {
    if (!planAllowsPromotionType(planId, type)) {
      return `Este tipo de promoción está en el plan ${requiredPlanName(promotionTypeCapability(type))}.`
    }
    const typeMax = planMaxPromosOfType(planId, type)
    const typeCount = promotions.filter((promotion) => promotion.type === type).length
    return typeMax != null && typeCount >= typeMax ? promoCapMessage(type) : null
  }

  useEffect(() => {
    if (selectedTypeAllowed) {
      return
    }

    const fallback = PROMOTION_TYPES.find((type) => planAllowsPromotionType(planId, type))
    if (fallback) {
      setSelectedType(fallback)
      setForm(defaultPromotionInput(fallback))
    }
  }, [planId, selectedType, selectedTypeAllowed])

  const startEdit = (promotion: CompanyPromotion) => {
    setSelectedType(promotion.type)
    setEditingId(promotion.id)
    const current = promotionToInput(promotion)
    setForm(current)
    setFormSnapshot(JSON.stringify(current))
    setFormError(null)
  }

  const handleSave = async () => {
    setCreatedNotice(null)
    if (!planAllowsPromotionType(planId, selectedType)) {
      setFormError(`Este tipo de promoción está en el plan ${requiredPlanName(promotionTypeCapability(selectedType))}.`)
      return
    }

    if (!editingId && !canCreatePromo) {
      setFormError(promoCapMessage())
      return
    }

    const payload: PromotionInput = {
      ...form,
      type: selectedType,
      maxRedemptions: form.maxRedemptions,
      maxClaimsPerCustomer: form.maxClaimsPerCustomer,
      minimumSpendCents: form.minimumSpendEnabled ? form.minimumSpendCents : null,
    }
    const validationError = validatePromotionInput(payload, promotions, editingId)
    if (validationError) {
      setFormError(validationError)
      return
    }

    setSaving(true)
    setFormError(null)

    try {
      if (editingId) {
        await updateCompanyPromotion(companyId, editingId, payload, menuProducts)
        await loadPromotions()
        // Editar: se guarda y se cierra (antes se quedaba abierta sin avisar).
        closeDrawer()
        return
      }
      const newId = await createCompanyPromotion(companyId, payload, menuProducts)
      setEditingId(newId)
      setFormSnapshot(JSON.stringify(form))
      // Crear: se queda abierta para descargar su QR, con el aviso de que ya está.
      setCreatedNotice(payload.active
        ? 'Promoción creada y activa. Ya tiene su QR.'
        : 'Promoción creada, pero pausada: nadie la ve. Enciende «Visible para tus clientes» y guarda. Ya tiene su QR.')
      await loadPromotions()
    } catch (err) {
      setFormError(getFirestoreErrorMessage(err, 'save'))
    } finally {
      setSaving(false)
    }
  }

  const handleSavePin = async (regenerate = false) => {
    if (!regenerate) {
      const validationError = validatePromotionPinCode(pinCode)
      if (validationError) {
        setPinError(validationError)
        return
      }
    }

    setPinSaving(true)
    setPinError(null)
    setPinSavedMessage(null)

    try {
      const settings = await savePromotionPinSettings(
        companyId,
        { code: pinCode, rotation: pinRotation },
        { regenerate },
      )
      setPinCode(settings.code)
      setPinRotation(settings.rotation)
      setPinNextRotationAt(settings.nextRotationAt)
      setPinSavedMessage(regenerate ? 'Código aleatorio guardado.' : 'Código guardado.')
    } catch (err) {
      setPinError(err instanceof Error ? err.message : getFirestoreErrorMessage(err, 'save'))
    } finally {
      setPinSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) {
      return
    }

    setSaving(true)
    try {
      await deleteCompanyPromotion(companyId, deleteTarget.id)
      if (editingId === deleteTarget.id) {
        setEditingId(null)
        setForm(defaultPromotionInput(selectedType))
        setDrawerOpen(false)
      }
      setDeleteTarget(null)
      await loadPromotions()
    } catch (err) {
      // Se cierra la confirmación para que se vea el motivo (p. ej. reservas por venir).
      setDeleteTarget(null)
      setFormError(getFirestoreErrorMessage(err, 'save'))
    } finally {
      setSaving(false)
    }
  }

  // «Nueva promoción»: primero se elige el tipo (cada uno con su color).
  const openCreate = () => {
    setPickerError(null)
    setTypePickerOpen(true)
  }

  const chooseCreateType = (type: PromotionType) => {
    const blocked = createBlockedReason(type)
    if (blocked) {
      setPickerError(blocked)
      return
    }
    setSelectedType(type)
    setEditingId(null)
    const fresh = defaultPromotionInput(type)
    setForm(fresh)
    setFormSnapshot(JSON.stringify(fresh))
    setFormError(null)
    setCreatedNotice(null)
    setTypePickerOpen(false)
    setDrawerOpen(true)
  }

  const openEdit = (promotion: CompanyPromotion) => {
    startEdit(promotion)
    setCreatedNotice(null)
    setDrawerOpen(true)
  }

  // Venimos de «Crear una promo» (Arena): se abre el formulario nada más cargar.
  useEffect(() => {
    if (!loading && takeNewPromotionFormRequest()) openCreate()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading])

  const closeDrawer = () => {
    setDrawerOpen(false)
    setConfirmDiscard(false)
    setCreatedNotice(null)
    setEditingId(null)
    setFormError(null)
  }

  // Cerrar (Esc, fondo, «Cancelar» o la X): si hay cambios sin guardar, se pregunta
  // (antes un clic fuera del panel borraba todo lo escrito sin avisar).
  const requestCloseDrawer = () => {
    if (confirmDiscard) return
    if (!demo && JSON.stringify(form) !== formSnapshot) {
      setConfirmDiscard(true)
      return
    }
    closeDrawer()
  }

  const handleToggleActive = async (promotion: CompanyPromotion) => {
    const nextActive = !promotion.active

    if (nextActive) {
      const validationError = validatePromotionInput(
        { ...promotionToInput(promotion), active: true },
        promotions,
        promotion.id,
      )
      if (validationError) {
        setError(validationError)
        return
      }
    }

    setTogglingId(promotion.id)
    setError(null)

    try {
      await setCompanyPromotionActive(companyId, promotion.id, nextActive)
      await loadPromotions()
    } catch (err) {
      setError(getFirestoreErrorMessage(err, 'save'))
    } finally {
      setTogglingId(null)
    }
  }

  const typeCounts = PROMOTION_TYPES.reduce<Record<PromotionType, number>>((counts, type) => {
    counts[type] = promotions.filter((promotion) => promotion.type === type).length
    return counts
  }, { reservation_ladder: 0, time_limited: 0, attendance: 0, standard: 0 })

  const promotionStatus = (promotion: CompanyPromotion): 'active' | 'paused' | 'soldout' => {
    if (!promotion.active) {
      return 'paused'
    }
    const max = promotion.maxRedemptions
    return max != null && max > 0 && (promotion.currentRedemptions ?? 0) >= max ? 'soldout' : 'active'
  }

  const normalizedSearch = searchQuery.trim().toLowerCase()
  const visiblePromotions = filteredPromotions.filter((promotion) => {
    if (normalizedSearch && !promotion.title.toLowerCase().includes(normalizedSearch)) {
      return false
    }
    return statusFilter === 'all' || promotionStatus(promotion) === statusFilter
  })

  const activeCount = promotions.filter((promotion) => promotionStatus(promotion) === 'active').length
  const pausedCount = promotions.filter((promotion) => promotionStatus(promotion) === 'paused').length
  const soldOutCount = promotions.filter((promotion) => promotionStatus(promotion) === 'soldout').length
  const limitedPromotions = promotions.filter((promotion) => promotion.maxRedemptions != null && promotion.maxRedemptions > 0)
  const spotsUsed = limitedPromotions.reduce((sum, promotion) => sum + (promotion.currentRedemptions ?? 0), 0)
  const spotsTotal = limitedPromotions.reduce((sum, promotion) => sum + (promotion.maxRedemptions ?? 0), 0)
  const editingPromotion = editingId ? promotions.find((item) => item.id === editingId) ?? null : null
  const previewRules = describePromotionRules({ ...form, type: selectedType })

  const STATUS_FILTERS: { id: typeof statusFilter; label: string }[] = [
    { id: 'all', label: 'Todas' },
    { id: 'active', label: 'Activas' },
    { id: 'paused', label: 'Pausadas' },
    { id: 'soldout', label: 'Agotadas' },
  ]

  return (
    <div className={styles.wrapper}>
      <div className={styles.topRow}>
        <LockedControl
          locked={!planAllowsPromotions(planId)}
          feature="crear promociones"
          capabilityId="promos_offer"
        >
          <button type="button" className={styles.primaryButton} onClick={openCreate}>
            <Plus size={18} aria-hidden="true" />
            Nueva promoción
          </button>
        </LockedControl>
        <button
          type="button"
          className={styles.iconButton}
          onClick={() => void loadPromotions(true)}
          disabled={loading}
          title="Actualizar"
          aria-label="Actualizar"
        >
          <RefreshCw size={16} aria-hidden="true" className={loading ? styles.spin : undefined} />
        </button>
      </div>

      {/* Resumen en una línea: lo demás está en Informes. */}
      <p className={styles.summary}>
        <span><strong>{activeCount}</strong> {activeCount === 1 ? 'activa' : 'activas'}</span>
        <span><strong>{pausedCount}</strong> {pausedCount === 1 ? 'pausada' : 'pausadas'}</span>
        {soldOutCount > 0 ? (
          <span className={styles.summaryWarn}><strong>{soldOutCount}</strong> {soldOutCount === 1 ? 'agotada' : 'agotadas'}</span>
        ) : null}
        {spotsTotal > 0 ? <span><strong>{spotsUsed} de {spotsTotal}</strong> plazas usadas</span> : null}
      </p>

      <section className={styles.pinBar} aria-labelledby="promotion-pin-title">
        <div className={styles.pinBarRow}>
          <span className={styles.pinIcon} aria-hidden="true">
            <KeyRound size={16} />
          </span>
          <span className={styles.pinBarText}>
            <span id="promotion-pin-title" className={styles.pinBarLabel}>Código de canje</span>
            <span className={styles.pinBarHint}>
              {pinLoading ? 'Cargando…' : `Cambia: ${PROMOTION_PIN_ROTATION_LABELS[pinRotation].toLowerCase()}`}
            </span>
          </span>
          <strong className={styles.pinBarCode}>{pinLoading ? '····' : pinCode || '—'}</strong>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => setPinOpen((open) => !open)}
            aria-expanded={pinOpen}
          >
            {pinOpen ? 'Cerrar' : 'Cambiar'}
          </button>
        </div>
        {pinError && <p className={styles.inlineError}>{pinError}</p>}
        {pinSavedMessage && <p className={styles.inlineSuccess}>{pinSavedMessage}</p>}

        {pinOpen && !pinLoading ? (
          <div className={styles.pinEditor}>
            <p className={styles.pinEditorHint}>{formatPromotionPinRotationHint(pinRotation, pinNextRotationAt)}</p>
          <div className={styles.pinControls}>
            <label className={styles.pinField}>
              <span className={styles.fieldLabel}>Código</span>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                value={pinCode}
                onChange={(event) => {
                  setPinCode(normalizePromotionPinCode(event.target.value))
                  setPinSavedMessage(null)
                }}
                placeholder="0000"
              />
            </label>
            <label className={styles.pinRotationField}>
              <span className={styles.fieldLabel}>Cambio automático</span>
              <select
                value={pinRotation}
                onChange={(event) => {
                  setPinRotation(event.target.value as PromotionPinRotation)
                  setPinSavedMessage(null)
                }}
              >
                {PIN_ROTATIONS.map((rotation) => (
                  <option key={rotation} value={rotation}>
                    {PROMOTION_PIN_ROTATION_LABELS[rotation]}
                  </option>
                ))}
              </select>
            </label>
            {demo ? null : (
              <div className={styles.pinActions}>
                <button
                  type="button"
                  className={styles.iconButton}
                  onClick={() => {
                    setPinCode(generatePromotionPinCode())
                    // Antes parecía guardado y no lo estaba: el personal seguía con el viejo.
                    setPinError(null)
                    setPinSavedMessage('Código nuevo generado: pulsa «Guardar» para usarlo.')
                  }}
                  disabled={pinSaving}
                  title="Generar un código al azar"
                  aria-label="Generar un código al azar"
                >
                  <Shuffle size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => void handleSavePin(false)}
                  disabled={pinSaving}
                >
                  {pinSaving ? 'Guardando…' : 'Guardar'}
                </button>
              </div>
            )}
          </div>
          </div>
        ) : null}
      </section>

      <section className={styles.listCard}>
        <div className={styles.typeFilters} role="group" aria-label="Filtrar por tipo">
          <button
            type="button"
            className={`${styles.typeChip} ${typeFilter === 'all' ? styles.typeChipOn : ''}`}
            aria-pressed={typeFilter === 'all'}
            onClick={() => setTypeFilter('all')}
          >
            Todas
            <span className={styles.typeChipCount}>{promotions.length}</span>
          </button>
          {PROMOTION_TYPES.map((type) => {
            const look = PROMOTION_TYPE_STYLE[type]
            return (
              <button
                key={type}
                type="button"
                className={`${styles.typeChip} ${typeFilter === type ? styles.typeChipOn : ''}`}
                style={{ '--type': look.color, '--type-soft': look.soft } as CSSProperties}
                aria-pressed={typeFilter === type}
                onClick={() => setTypeFilter(type)}
              >
                <span className={styles.typeDot} aria-hidden="true" />
                {look.short}
                <span className={styles.typeChipCount}>{typeCounts[type]}</span>
              </button>
            )
          })}
        </div>

        {promotions.length > 5 || statusFilter !== 'all' || normalizedSearch ? (
        <div className={styles.listToolbar}>
          {promotions.length > 6 ? (
          <label className={styles.searchField}>
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Buscar por nombre…"
              aria-label="Buscar promoción por nombre"
            />
          </label>
          ) : null}
          <div className={styles.statusFilter} role="group" aria-label="Filtrar por estado">
            {STATUS_FILTERS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={`${styles.statusFilterButton} ${statusFilter === option.id ? styles.statusFilterButtonOn : ''}`}
                aria-pressed={statusFilter === option.id}
                onClick={() => setStatusFilter(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        ) : null}
        {typeFilter !== 'all' ? (
          <p className={`${styles.typeHint} ${styles.typeHintBar}`}>
            <Info size={14} aria-hidden="true" />
            {PROMOTION_TYPE_HINTS[typeFilter]}
          </p>
        ) : null}

        {error && <div className={styles.errorBanner} role="alert">{error}</div>}
        {formError && !drawerOpen && <div className={styles.errorBanner} role="alert">{formError}</div>}

        {loading && promotions.length === 0 ? (
          <div className={styles.stateBox}>
            <span className={styles.stateSpinner} aria-hidden="true" />
            Cargando promociones…
          </div>
        ) : visiblePromotions.length === 0 ? (
          <div className={styles.stateBox}>
            <span className={styles.stateIcon} aria-hidden="true">
              <Tag size={20} />
            </span>
            {normalizedSearch || statusFilter !== 'all' || (typeFilter !== 'all' && promotions.length > 0) ? (
              <>
                <p className={styles.stateTitle}>Nada con estos filtros</p>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => {
                    setSearchQuery('')
                    setStatusFilter('all')
                    setTypeFilter('all')
                  }}
                >
                  Quitar filtros
                </button>
              </>
            ) : (
              <>
                <p className={styles.stateTitle}>Aún no tienes promociones</p>
                <p>Crea una oferta y tus clientes la verán en tu ficha.</p>
                {demo || !planAllowsPromotions(planId) ? null : (
                  <button type="button" className={styles.primaryButton} onClick={openCreate}>
                    <Plus size={16} aria-hidden="true" />
                    Crear la primera
                  </button>
                )}
              </>
            )}
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Promoción</th>
                  <th scope="col" className={styles.colRules}>Condiciones</th>
                  <th scope="col" className={styles.colSpots}>Plazas</th>
                  <th scope="col" className={styles.colStatus}>Estado</th>
                  <th scope="col" className={styles.colActions}>
                    <span className={styles.srOnly}>Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visiblePromotions.map((promotion) => {
                  const max = promotion.maxRedemptions
                  const used = promotion.currentRedemptions ?? 0
                  const status = promotionStatus(promotion)
                  const percent = max != null && max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0
                  const rules = describePromotionRules(promotion).filter((rule) => !/plaza/i.test(rule))

                  return (
                    <tr
                      key={promotion.id}
                      className={editingId === promotion.id ? styles.rowSelected : undefined}
                      style={{
                        '--type': PROMOTION_TYPE_STYLE[promotion.type].color,
                        '--type-soft': PROMOTION_TYPE_STYLE[promotion.type].soft,
                      } as CSSProperties}
                      onClick={(event) => {
                        if ((event.target as HTMLElement).closest('button')) {
                          return
                        }
                        openEdit(promotion)
                      }}
                    >
                      <td>
                        <button
                          type="button"
                          className={styles.promoCell}
                          onClick={() => openEdit(promotion)}
                        >
                          <span className={styles.promoThumb}>
                            <PromotionPhotoCollage
                              productRefs={promotion.productRefs}
                              fallbackPhotoUrl={promotion.photoUrl}
                              alt=""
                            />
                          </span>
                          <span className={styles.promoText}>
                            <span className={styles.typeBadge}>{PROMOTION_TYPE_STYLE[promotion.type].short}</span>
                            <strong>{promotion.title}</strong>
                            <span>{promotionSummary(promotion)}</span>
                          </span>
                        </button>
                      </td>
                      <td className={styles.colRules}>
                        <span className={styles.ruleChips}>
                          {rules.slice(0, 2).map((rule) => (
                            <em key={rule}>{rule}</em>
                          ))}
                          {rules.length > 2 ? (
                            <em title={rules.slice(2).join(' · ')}>+{rules.length - 2}</em>
                          ) : null}
                        </span>
                      </td>
                      <td className={styles.colSpots}>
                        {max != null && max > 0 ? (
                          <span className={styles.spots}>
                            <span className={styles.spotsText}>
                              <strong>{used}</strong> de {max}
                              <span className={styles.spotsPercent}>{percent}%</span>
                            </span>
                            <span
                              className={`${styles.spotsBar} ${percent >= 80 ? styles.spotsBarHigh : ''}`}
                              role="progressbar"
                              aria-valuemin={0}
                              aria-valuemax={max}
                              aria-valuenow={used}
                              aria-label={`${used} de ${max} plazas usadas`}
                            >
                              <span style={{ width: `${percent}%` }} />
                            </span>
                          </span>
                        ) : (
                          <span className={styles.muted}>Sin límite</span>
                        )}
                      </td>
                      <td className={styles.colStatus}>
                        <span className={`${styles.statusChip} ${styles[`status_${status}`]}`}>
                          <span className={styles.statusDot} aria-hidden="true" />
                          {status === 'paused' ? 'Pausada' : status === 'soldout' ? 'Agotada' : 'Activa'}
                        </span>
                      </td>
                      <td className={styles.colActions}>
                        <div className={styles.rowActions}>
                          {demo ? null : (
                            <button
                              type="button"
                              className={styles.iconButton}
                              onClick={() => void handleToggleActive(promotion)}
                              disabled={togglingId === promotion.id}
                              title={promotion.active ? 'Pausar' : 'Activar'}
                              aria-label={`${promotion.active ? 'Pausar' : 'Activar'} ${promotion.title}`}
                            >
                              {promotion.active
                                ? <Pause size={15} aria-hidden="true" />
                                : <Play size={15} aria-hidden="true" />}
                            </button>
                          )}
                          <button
                            type="button"
                            className={styles.iconButton}
                            onClick={() => openEdit(promotion)}
                            title={demo ? 'Ver' : 'Editar'}
                            aria-label={`${demo ? 'Ver' : 'Editar'} ${promotion.title}`}
                          >
                            <Pencil size={15} aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <div className={styles.tableFooter}>
              {/* Creadas de las que deja el plan (antes «3 de 3» parecía un tope). */}
              {typeFilter !== 'all' && planMaxPromosOfType(planId, typeFilter) != null
                ? `${typeCounts[typeFilter]} de ${planMaxPromosOfType(planId, typeFilter)} de este tipo que permite tu plan`
                : `${promotions.length} ${promotions.length === 1 ? 'promoción' : 'promociones'}`}
              {visiblePromotions.length < (typeFilter === 'all' ? promotions.length : typeCounts[typeFilter])
                ? ` · mostrando ${visiblePromotions.length}`
                : ''}
            </div>
          </div>
        )}
      </section>

      {typePickerOpen ? createPortal(
        <div className={styles.pickerBackdrop} onClick={() => setTypePickerOpen(false)}>
          <div
            className={styles.picker}
            role="dialog"
            aria-modal="true"
            aria-labelledby="promotion-type-picker-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className={styles.pickerHead}>
              <h3 id="promotion-type-picker-title">¿Qué promoción quieres crear?</h3>
              <button type="button" className={styles.iconButton} onClick={() => setTypePickerOpen(false)} aria-label="Cerrar">
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className={styles.pickerList}>
              {PROMOTION_TYPES.map((type) => {
                const look = PROMOTION_TYPE_STYLE[type]
                const blocked = !planAllowsPromotionType(planId, type)
                return (
                  <button
                    key={type}
                    type="button"
                    className={styles.pickerOption}
                    style={{ '--type': look.color, '--type-soft': look.soft } as CSSProperties}
                    onClick={() => chooseCreateType(type)}
                  >
                    <span className={styles.pickerDot} aria-hidden="true" />
                    <span className={styles.pickerText}>
                      <strong>{PROMOTION_TYPE_LABELS[type]}</strong>
                      <span>{PROMOTION_TYPE_HINTS[type]}</span>
                    </span>
                    {blocked ? (
                      <span className={styles.pickerPlan}>Plan {requiredPlanName(promotionTypeCapability(type))}</span>
                    ) : null}
                  </button>
                )
              })}
            </div>
            {pickerError ? <p className={styles.inlineError} role="alert">{pickerError}</p> : null}
          </div>
        </div>,
        document.body,
      ) : null}

      {drawerOpen ? (
        <>
          <div className={styles.drawerBackdrop} onClick={requestCloseDrawer} aria-hidden="true" />
          <aside
            className={styles.drawer}
            role="dialog"
            aria-modal="true"
            aria-labelledby="promotion-drawer-title"
          >
            <header className={styles.drawerHeader}>
              <div className={styles.drawerHeaderText}>
                <p className={styles.drawerEyebrow}>
                  {editingId ? 'Editar promoción' : 'Nueva promoción'} · {PROMOTION_TYPE_LABELS[selectedType]}
                </p>
                <h3 id="promotion-drawer-title">
                  {form.title.trim() || (editingId ? editingPromotion?.title : '') || 'Sin título'}
                </h3>
              </div>
              <button
                type="button"
                className={styles.iconButton}
                onClick={requestCloseDrawer}
                aria-label="Cerrar"
                title="Cerrar (Esc)"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </header>

            <div className={styles.drawerMain}>
              <div className={styles.drawerBody}>
                <section className={styles.formSection}>
                  <header className={styles.formSectionHead}>
                    <span className={styles.stepNumber}>1</span>
                    <div>
                      <h4>Oferta</h4>
                      <p>Lo que gana el cliente y cómo se anuncia.</p>
                    </div>
                  </header>

                  <div className={styles.fieldStack}>
                    <div className={styles.field}>
                      <div className={styles.fieldLabelRow}>
                        <label htmlFor="promotion-title" className={styles.fieldLabel}>Título</label>
                        <button
                          type="button"
                          className={styles.linkButton}
                          onClick={() => setForm({
                            ...form,
                            title: suggestPromotionTitle(form.offer, previewProductRefs),
                          })}
                        >
                          <Sparkles size={13} aria-hidden="true" />
                          Sugerir
                        </button>
                      </div>
                      <input
                        id="promotion-title"
                        value={form.title}
                        onChange={(event) => setForm({ ...form, title: event.target.value })}
                        placeholder="Ej. 2×1 en cañas seleccionadas"
                      />
                    </div>

                    <div className={styles.field}>
                      <label htmlFor="promotion-description" className={styles.fieldLabel}>
                        Descripción
                      </label>
                      <textarea
                        id="promotion-description"
                        value={form.description}
                        onChange={(event) => setForm({ ...form, description: event.target.value })}
                        placeholder="Explica el premio y las condiciones con tus palabras"
                      />
                    </div>

                    <div className={styles.field}>
                      <span className={styles.fieldLabel} id="promotion-offer-kind-label">Tipo de oferta</span>
                      <div
                        className={styles.offerGrid}
                        role="radiogroup"
                        aria-labelledby="promotion-offer-kind-label"
                      >
                        {PROMOTION_OFFER_KINDS.map((kind) => {
                          const Icon = OFFER_KIND_ICONS[kind]
                          const selected = form.offer.kind === kind
                          return (
                            <button
                              key={kind}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              className={`${styles.offerOption} ${selected ? styles.offerOptionOn : ''}`}
                              onClick={() => {
                                if (!selected) {
                                  setForm({ ...form, offer: defaultPromotionOffer(kind) })
                                }
                              }}
                            >
                              <span className={styles.offerIcon} aria-hidden="true">
                                <Icon size={16} />
                              </span>
                              <span className={styles.offerLabel}>{PROMOTION_OFFER_KIND_LABELS[kind]}</span>
                              {selected ? (
                                <span className={styles.offerCheck} aria-hidden="true">
                                  <Check size={12} strokeWidth={3} />
                                </span>
                              ) : null}
                            </button>
                          )
                        })}
                      </div>
                      <p className={styles.fieldHelp}>{PROMOTION_OFFER_KIND_HINTS[form.offer.kind]}</p>
                    </div>

                    {form.offer.kind === 'bundle' && (
                      <div className={styles.fieldRow}>
                        <div className={styles.field}>
                          <label htmlFor="promotion-bundle-get" className={styles.fieldLabel}>Se lleva</label>
                          <NumberUnitInput
                            id="promotion-bundle-get"
                            unit="uds."
                            value={form.offer.bundleGet}
                            onValue={(value) => setForm((current) => ({ ...current, offer: { ...current.offer, bundleGet: value } }))}
                          />
                        </div>
                        <div className={styles.field}>
                          <label htmlFor="promotion-bundle-pay" className={styles.fieldLabel}>Paga</label>
                          <NumberUnitInput
                            id="promotion-bundle-pay"
                            unit="uds."
                            value={form.offer.bundlePay}
                            onValue={(value) => setForm((current) => ({ ...current, offer: { ...current.offer, bundlePay: value } }))}
                          />
                        </div>
                      </div>
                    )}

                    {(form.offer.kind === 'discount' || form.offer.kind === 'second_unit') && (
                      <div className={styles.fieldRow}>
                        <div className={styles.field}>
                          <label htmlFor="promotion-discount" className={styles.fieldLabel}>
                            {form.offer.kind === 'second_unit' ? 'Descuento en la 2ª unidad' : 'Descuento'}
                          </label>
                          <NumberUnitInput
                            id="promotion-discount"
                            unit="%"
                            value={form.offer.discountPercent}
                            onValue={(value) => setForm((current) => ({ ...current, offer: { ...current.offer, discountPercent: value } }))}
                          />
                        </div>
                      </div>
                    )}

                    {form.offer.kind === 'fixed_price' && (
                      <div className={styles.fieldRow}>
                        <div className={styles.field}>
                          <label htmlFor="promotion-fixed-price" className={styles.fieldLabel}>Precio especial</label>
                          <NumberUnitInput
                            id="promotion-fixed-price"
                            unit="€"
                            euros
                            value={form.offer.fixedPriceCents}
                            onValue={(value) => setForm((current) => ({ ...current, offer: { ...current.offer, fixedPriceCents: value } }))}
                          />
                        </div>
                      </div>
                    )}

                    {form.offer.kind === 'custom' && (
                      <div className={styles.fieldRow}>
                        <div className={styles.field}>
                          <label htmlFor="promotion-custom-label" className={styles.fieldLabel}>
                            Etiqueta destacada
                          </label>
                          <input
                            id="promotion-custom-label"
                            value={form.offer.customLabel}
                            onChange={(event) => setForm({
                              ...form,
                              offer: { ...form.offer, customLabel: event.target.value },
                            })}
                            placeholder="Ej. 2×1, -20%, GRATIS"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </section>

                <section className={styles.formSection}>
                  <header className={styles.formSectionHead}>
                    <span className={styles.stepNumber}>2</span>
                    <div>
                      <h4>Productos e imagen</h4>
                      <p>Elige productos de tu carta: si tienen foto, la imagen se crea sola.</p>
                    </div>
                  </header>
                  <div className={styles.fieldStack}>
                    <PromotionProductPicker
                      menuNodes={menuNodes}
                      selectedIds={form.productIds}
                      onChange={(productIds) => setForm({ ...form, productIds })}
                    />
                    {(form.offer.kind === 'custom' || previewProductRefs.length === 0) && (
                      <div className={styles.photoUploaderWrap}>
                        <ImageUploader
                          label="Foto propia"
                          hint="Opcional si eliges productos con foto"
                          currentImageUrl={form.photoUrl}
                          onImageUploaded={(url) => setForm({ ...form, photoUrl: url })}
                          onImageRemoved={() => setForm({ ...form, photoUrl: '' })}
                        />
                      </div>
                    )}
                  </div>
                </section>

                <section className={styles.formSection}>
                  <header className={styles.formSectionHead}>
                    <span className={styles.stepNumber}>3</span>
                    <div>
                      <h4>Condiciones</h4>
                      <p>
                        {selectedType === 'reservation_ladder' && 'Qué tiene que hacer el cliente para conseguir el premio.'}
                        {selectedType === 'time_limited' && 'La franja horaria en la que se puede usar.'}
                        {selectedType === 'attendance' && 'Horario, plazas y tiempo para llegar.'}
                        {selectedType === 'standard' && 'Sin condiciones: siempre disponible. Si quieres, limita plazas o usos.'}
                      </p>
                    </div>
                  </header>

                  <div className={styles.fieldStack}>
                    {(selectedType === 'time_limited' || selectedType === 'attendance') && (
                      <div className={styles.fieldRow}>
                        <div className={styles.field}>
                          <label htmlFor="promotion-from" className={styles.fieldLabel}>Desde</label>
                          <input
                            id="promotion-from"
                            type="time"
                            value={form.activeFromTime}
                            onChange={(event) => setForm({ ...form, activeFromTime: event.target.value })}
                          />
                        </div>
                        <div className={styles.field}>
                          <label htmlFor="promotion-to" className={styles.fieldLabel}>Hasta</label>
                          <input
                            id="promotion-to"
                            type="time"
                            value={form.activeToTime}
                            onChange={(event) => setForm({ ...form, activeToTime: event.target.value })}
                          />
                        </div>
                        {selectedType === 'attendance' && (
                          <div className={styles.field}>
                            <label htmlFor="promotion-arrival" className={styles.fieldLabel}>Tiempo para llegar</label>
                            <NumberUnitInput
                              id="promotion-arrival"
                              unit="min"
                              value={form.arrivalWindowMinutes}
                              onValue={(value) => setForm((current) => ({ ...current, arrivalWindowMinutes: value }))}
                            />
                          </div>
                        )}
                      </div>
                    )}
                    {selectedType === 'attendance' && (
                      <p className={styles.fieldHelp}>
                        Si el cliente no confirma su llegada a tiempo, la plaza se libera sola.
                      </p>
                    )}

                    <div className={styles.optionList}>
                      {selectedType === 'reservation_ladder' && (
                        <>
                          <OptionRow
                            title="Pedir reservas o consumos"
                            description="Cada reserva o consumo verificado suma para el premio."
                            checked={form.requiresReservation}
                            onChange={(checked) => setForm({ ...form, requiresReservation: checked })}
                          >
                            <div className={styles.field}>
                              <label htmlFor="promotion-reservations" className={styles.fieldLabel}>
                                Reservas o consumos necesarios
                              </label>
                              <NumberUnitInput
                                id="promotion-reservations"
                                unit="veces"
                                value={form.requiredReservations}
                                onValue={(value) => setForm((current) => ({ ...current, requiredReservations: value }))}
                                placeholder="3"
                              />
                              <p className={styles.fieldHelp}>
                                Solo puede haber una oferta activa por cada número de reservas o consumos.
                              </p>
                            </div>
                          </OptionRow>

                          <OptionRow
                            title="Canjear solo en una franja horaria"
                            description="Las visitas cuentan siempre; el premio solo se reclama en esa franja."
                            checked={form.claimWindowEnabled}
                            onChange={(checked) => setForm({ ...form, claimWindowEnabled: checked })}
                          >
                            <div className={styles.fieldRow}>
                              <div className={styles.field}>
                                <label htmlFor="promotion-claim-from" className={styles.fieldLabel}>Desde</label>
                                <input
                                  id="promotion-claim-from"
                                  type="time"
                                  value={form.activeFromTime}
                                  onChange={(event) => setForm({ ...form, activeFromTime: event.target.value })}
                                />
                              </div>
                              <div className={styles.field}>
                                <label htmlFor="promotion-claim-to" className={styles.fieldLabel}>Hasta</label>
                                <input
                                  id="promotion-claim-to"
                                  type="time"
                                  value={form.activeToTime}
                                  onChange={(event) => setForm({ ...form, activeToTime: event.target.value })}
                                />
                              </div>
                            </div>
                          </OptionRow>
                        </>
                      )}

                      <OptionRow
                        title="Limitar plazas"
                        description="Solo para los primeros clientes. Al acabarse sale como «Agotada»."
                        checked={form.maxRedemptions != null}
                        onChange={(checked) => setForm({
                          ...form,
                          maxRedemptions: checked ? (form.maxRedemptions ?? 10) : null,
                        })}
                      >
                        <div className={styles.field}>
                          <label htmlFor="promotion-max" className={styles.fieldLabel}>Plazas en total</label>
                          <NumberUnitInput
                            id="promotion-max"
                            unit="plazas"
                            value={form.maxRedemptions}
                            // Vacío mientras se escribe: 0 (si fuera null se cerraría la opción).
                            onValue={(value) => setForm((current) => ({ ...current, maxRedemptions: value ?? 0 }))}
                          />
                          {editingPromotion && editingPromotion.currentRedemptions > 0 ? (
                            <p className={styles.fieldHelp}>
                              Ya se han usado {editingPromotion.currentRedemptions}: no puedes poner menos.
                            </p>
                          ) : null}
                        </div>
                      </OptionRow>

                      <OptionRow
                        title="Limitar usos por cliente"
                        description="Por ejemplo, 1 para una promoción de primera visita."
                        checked={form.maxClaimsPerCustomer != null}
                        onChange={(checked) => setForm({
                          ...form,
                          maxClaimsPerCustomer: checked ? (form.maxClaimsPerCustomer ?? 1) : null,
                        })}
                      >
                        <div className={styles.field}>
                          <label htmlFor="promotion-per-customer" className={styles.fieldLabel}>Usos por cliente</label>
                          <NumberUnitInput
                            id="promotion-per-customer"
                            unit={form.maxClaimsPerCustomer === 1 ? 'vez' : 'veces'}
                            value={form.maxClaimsPerCustomer}
                            onValue={(value) => setForm((current) => ({ ...current, maxClaimsPerCustomer: value ?? 0 }))}
                          />
                        </div>
                      </OptionRow>

                      <OptionRow
                        title="Gasto mínimo"
                        description="El cliente tiene que gastar al menos este importe."
                        checked={form.minimumSpendEnabled}
                        onChange={(checked) => setForm({
                          ...form,
                          minimumSpendEnabled: checked,
                          minimumSpendCents: checked ? (form.minimumSpendCents ?? 1200) : null,
                        })}
                      >
                        <div className={styles.field}>
                          <label htmlFor="promotion-min-spend" className={styles.fieldLabel}>Importe mínimo</label>
                          <NumberUnitInput
                            id="promotion-min-spend"
                            unit="€"
                            euros
                            value={form.minimumSpendCents}
                            onValue={(value) => setForm((current) => ({ ...current, minimumSpendCents: value }))}
                          />
                        </div>
                      </OptionRow>
                    </div>
                  </div>
                </section>
              </div>

              <aside className={styles.previewPane} aria-label="Vista previa">
                <p className={styles.previewLabel}>Así lo verá el cliente</p>
                <div className={styles.previewCard}>
                  <div className={styles.previewMedia}>
                    <PromotionPhotoCollage
                      productRefs={previewProductRefs}
                      fallbackPhotoUrl={form.photoUrl}
                      size="preview"
                      alt={form.title}
                    />
                    <span className={styles.previewBadge}>{formatPromotionOfferSummary(form.offer)}</span>
                  </div>
                  <div className={styles.previewBody}>
                    <strong>{form.title.trim() || 'Título de la promoción'}</strong>
                    <p>{form.description.trim() || 'Aquí saldrá la descripción.'}</p>
                    <span className={styles.ruleChips}>
                      {previewRules.map((rule) => (
                        <em key={rule}>{rule}</em>
                      ))}
                    </span>
                  </div>
                </div>
                <p className={styles.previewHint}>
                  Si no puede usarla en ese momento (fuera de horario, sin plazas o sin usos), la verá con
                  un candado y el motivo.
                </p>

                <div className={styles.qrBlock}>
                  <div className={styles.qrHead}>
                    <QrCode size={16} aria-hidden="true" />
                    <span>QR de la promoción</span>
                  </div>
                  {qrPreviewUrl ? (
                    <>
                      <img src={qrPreviewUrl} alt="QR de la promoción" className={styles.promoQrPreview} />
                      {editingId && qrScanCounts ? (
                        <QrScanBadge count={qrScanCounts.byPromo[editingId] ?? 0} />
                      ) : null}
                    </>
                  ) : (
                    <p className={styles.previewHint}>
                      {editingId ? 'Generando QR…' : 'Guarda la promoción para crear su QR.'}
                    </p>
                  )}
                  <div className={styles.qrActions}>
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      onClick={() => setCouponsOpen(true)}
                      disabled={!promotionLandingUrl || !scanPreviewPromotion}
                    >
                      <Download size={15} aria-hidden="true" />
                      Descargar cupones
                    </button>
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      onClick={() => setScanPreviewOpen(true)}
                      disabled={!scanPreviewPromotion}
                    >
                      <Eye size={15} aria-hidden="true" />
                      Ver al escanear
                    </button>
                  </div>
                </div>
              </aside>
            </div>

            <footer className={styles.drawerFooter}>
              {formError && <div className={styles.errorBanner} role="alert">{formError}</div>}
              {createdNotice && !formError ? <div className={styles.savedBanner} role="status">{createdNotice}</div> : null}
              {demo ? (
                <p className={styles.demoNote}>En la demo las promociones se pueden ver, no crear ni editar.</p>
              ) : (
                <div className={styles.drawerFooterRow}>
                  <label className={styles.activeSwitch}>
                    <span className={styles.switch}>
                      <input
                        type="checkbox"
                        checked={form.active}
                        onChange={(event) => setForm({ ...form, active: event.target.checked })}
                      />
                      <span aria-hidden="true" />
                    </span>
                    <span className={styles.activeSwitchText}>
                      <strong>Visible para tus clientes</strong>
                      <small>{form.active ? 'Activa: ya pueden usarla' : 'Pausada: nadie la ve'}</small>
                    </span>
                  </label>
                  <div className={styles.drawerFooterActions}>
                    {editingId && (
                      <button
                        type="button"
                        className={styles.dangerButton}
                        onClick={() => {
                          if (editingPromotion) {
                            setDeleteTarget(editingPromotion)
                          }
                        }}
                        disabled={saving}
                      >
                        <Trash2 size={15} aria-hidden="true" />
                        Eliminar
                      </button>
                    )}
                    <button type="button" className={styles.secondaryButton} onClick={requestCloseDrawer}>
                      {createdNotice ? 'Cerrar' : 'Cancelar'}
                    </button>
                    <button
                      type="button"
                      className={styles.primaryButton}
                      onClick={() => void handleSave()}
                      disabled={saving}
                    >
                      {saving ? 'Guardando…' : editingId ? 'Guardar cambios' : 'Crear promoción'}
                    </button>
                  </div>
                </div>
              )}
            </footer>
          </aside>
        </>
      ) : null}

      <ConfirmDialog
        isOpen={confirmDiscard}
        title="Cambios sin guardar"
        message="Has cambiado la promoción y no la has guardado. ¿Salir y perder los cambios?"
        confirmLabel="Salir sin guardar"
        cancelLabel="Seguir editando"
        variant="danger"
        elevated
        onConfirm={closeDrawer}
        onCancel={() => setConfirmDiscard(false)}
      />

      <ConfirmDialog
        isOpen={deleteTarget !== null}
        title="Eliminar promoción"
        message={`¿Eliminar «${deleteTarget?.title ?? ''}»? Desaparece para siempre, también su QR. Si solo quieres que no se vea, mejor páusala.`}
        confirmLabel="Eliminar"
        variant="danger"
        isLoading={saving}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
      {couponsOpen && company && promotionLandingUrl && scanPreviewPromotion ? (
        <QrCardDesignerModal
          heading="Cupones para repartir"
          content={{
            kind: 'promo',
            restaurantName: company.name,
            description: scanPreviewPromotion.description,
            photoUrl: scanPreviewPromotion.photoUrl || scanPreviewPromotion.companyPhotoUrl,
            qrUrl: withQrMark(promotionLandingUrl, 'promo'),
          }}
          defaultTitle={scanPreviewPromotion.title}
          storageKey={`adelia-card-design-promo-${company.id}`}
          filename={`cupones-${company.slug}-${editingId ?? 'promo'}.pdf`}
          onClose={() => setCouponsOpen(false)}
        />
      ) : null}
      {scanPreviewOpen && scanPreviewPromotion ? (
        <div className={styles.scanPreviewOverlay} role="dialog" aria-modal="true" aria-label="Vista previa de la promoción">
          <PromotionScanLanding
            promotion={scanPreviewPromotion}
            variant="preview"
            onClosePreview={() => setScanPreviewOpen(false)}
          />
        </div>
      ) : null}

    </div>
  )
}

function formatNumberField(value: number | null, euros: boolean): string {
  if (value == null) return ''
  return euros ? (value / 100).toFixed(2).replace('.', ',').replace(/,00$/, '') : String(value)
}

/**
 * Campo numérico con su unidad pegada a la derecha (€, %, min, plazas…).
 * Se escribe libre (antes el número se corregía a cada tecla: borrar y escribir «10»
 * acababa en «21», y en los euros el cursor saltaba). Lo que falte o sobre lo dice
 * la validación al guardar. Con `euros`, el valor va en céntimos y admite coma.
 */
function NumberUnitInput({
  unit,
  value,
  onValue,
  euros = false,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  unit: string
  value: number | null
  onValue: (value: number | null) => void
  euros?: boolean
}) {
  const [text, setText] = useState(() => formatNumberField(value, euros))
  const [focused, setFocused] = useState(false)

  // Si el valor cambia desde fuera (otra promo, «Sugerir»…), se enseña; mientras escribes, no.
  useEffect(() => {
    if (!focused) setText(formatNumberField(value, euros))
  }, [value, euros, focused])

  return (
    <span className={styles.inputGroup}>
      <input
        {...props}
        type="text"
        inputMode={euros ? 'decimal' : 'numeric'}
        autoComplete="off"
        value={text}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(event) => {
          const raw = event.target.value.replace(/[^\d.,]/g, '')
          setText(raw)
          if (!raw.trim()) {
            onValue(null)
            return
          }
          const parsed = Number(raw.replace(',', '.'))
          if (Number.isFinite(parsed)) {
            onValue(euros ? Math.round(parsed * 100) : parsed)
          }
        }}
      />
      <span className={styles.inputUnit} aria-hidden="true">{unit}</span>
    </span>
  )
}

/** Fila de opción con interruptor; al activarla despliega sus campos. */
function OptionRow({
  title,
  description,
  checked,
  onChange,
  children,
}: {
  title: string
  description: string
  checked: boolean
  onChange: (checked: boolean) => void
  children?: ReactNode
}) {
  return (
    <div className={`${styles.optionRow} ${checked ? styles.optionRowOn : ''}`}>
      <label className={styles.switchRow}>
        <span className={styles.switchText}>
          <strong>{title}</strong>
          <small>{description}</small>
        </span>
        <span className={styles.switch}>
          <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
          <span aria-hidden="true" />
        </span>
      </label>
      {checked && children ? <div className={styles.optionDetail}>{children}</div> : null}
    </div>
  )
}

const OFFER_KIND_ICONS: Record<PromotionOfferKind, LucideIcon> = {
  bundle: Layers,
  discount: Percent,
  fixed_price: Euro,
  second_unit: Tags,
  free_item: Gift,
  custom: Sparkles,
}

export default CompanyPromotions
