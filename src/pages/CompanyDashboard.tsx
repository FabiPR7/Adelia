import { Suspense, lazy, useRef, useState, useEffect, type CSSProperties, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Armchair,
  Bell,
  BellRing,
  BookOpen,
  CalendarDays,
  ChartColumn,
  Clock,
  Contact,
  CreditCard,
  KeyRound,
  Palette,
  Inbox,
  LayoutDashboard,
  LifeBuoy,
  MailCheck,
  Medal,
  Crown,
  MessageSquareText,
  ShoppingBasket,
  Smartphone,
  Star,
  Store,
  Tag,
  Trophy,
  Users,
  UsersRound,
  type LucideIcon,
  Menu,
} from 'lucide-react'
import ConfirmDialog from '../components/ConfirmDialog'
import UnsavedChangesDialog from '../components/UnsavedChangesDialog'
import { useAuth } from '../context/AuthContext'
import { logout } from '../services/auth'
import {
  ACCOUNT_SECTIONS,
  CLIENTS_SECTIONS,
  COMPITE_SECTIONS,
  isAccountTab,
  isClientsTab,
  isCompiteTab,
  isReportsTab,
  isSettingsTab,
  isSettingsEditorTab,
  REPORTS_SECTIONS,
  SETTINGS_SECTIONS,
  type CompanyTab,
  type CompanySettingsSection,
} from '../types'
import type { CompanySettingsHandle } from './company/CompanySettings'
import { ADELIA_LOGO_URL } from '../constants/brand'
import { CLOUDINARY_DISPLAY, optimizeCloudinaryUrl } from '../utils/cloudinaryUrl'
import CompanyNotificationsBell from '../components/CompanyNotificationsBell'
import { LockedControl, PlanLockedPanel } from '../components/PlanLockHint'
import LegalLinks from '../components/LegalLinks'
import { parseCompanyPlanId } from '../data/companyPlans'
import { companyAcceptsReservations } from '../data/companyReservationMode'
import {
  lockedCapabilityForTab,
  lockedTabFeatureLabel,
  planAllowsCompite,
} from '../data/companyPlanLimits'
import { syncCompanyGamification } from '../services/companyGamification'
import { forgetDeviceOnLogout, refreshDeviceAlerts } from '../services/panelAlerts'
import PanelAlertsNudge from '../components/PanelAlertsNudge'
import { useResolvedPanelTheme } from '../hooks/usePanelTheme'
import { usePanelTextSize } from '../hooks/usePanelTextSize'
import { zoneForTab, zoneStyle } from '../utils/panelZones'
import styles from './CompanyDashboard.module.css'

const CompanyHome = lazy(() => import('./company/CompanyHome'))
const CompanyReservations = lazy(() => import('./company/CompanyReservations'))
const CompanyClients = lazy(() => import('./company/CompanyClients'))
const CompanyReportsReservations = lazy(() => import('./company/CompanyReportsReservations'))
const CompanyReportsClients = lazy(() => import('./company/CompanyReportsClients'))
const CompanyReportsProducts = lazy(() => import('./company/CompanyReportsProducts'))
const CompanyReportsReviews = lazy(() => import('./company/CompanyReportsReviews'))
const CompanyReportsApp = lazy(() => import('./company/CompanyReportsApp'))
const CompanyCompiteNotifications = lazy(() => import('./company/CompanyCompiteNotifications'))
const CompanyAccountSettings = lazy(() => import('./company/CompanyAccountSettings'))
const CompanyAppearanceSettings = lazy(() => import('./company/CompanyAppearanceSettings'))
const CompanyAlertsSettings = lazy(() => import('./company/CompanyAlertsSettings'))
const CompiteArena = lazy(() => import('./company/arena/CompiteArena'))
const CompanyPromotions = lazy(() => import('./company/CompanyPromotions'))
const CompanyReviews = lazy(() => import('./company/CompanyReviews'))
const CompanyEmailTemplate = lazy(() => import('./company/CompanyEmailTemplate'))
const CompanyHelp = lazy(() => import('./company/CompanyHelp'))
const CompanyMenu = lazy(() => import('./company/CompanyMenu'))
const CompanySettings = lazy(() => import('./company/CompanySettings'))
const CompanyPlan = lazy(() => import('./company/CompanyPlan'))

function settingsSectionLabel(tab: CompanyTab): string {
  if (tab === 'home') {
    return 'Inicio'
  }

  if (tab === 'reservations') {
    return 'Reservas'
  }

  if (isClientsTab(tab)) {
    return CLIENTS_SECTIONS.find((section) => section.id === tab)?.label ?? 'Clientes'
  }

  if (isCompiteTab(tab)) {
    return COMPITE_SECTIONS.find((section) => section.id === tab)?.label ?? 'Compite'
  }

  if (isReportsTab(tab)) {
    return REPORTS_SECTIONS.find((section) => section.id === tab)?.label ?? 'Informes'
  }

  if (tab === 'help') {
    return 'Ayuda'
  }

  if (isAccountTab(tab)) {
    return ACCOUNT_SECTIONS.find((section) => section.id === tab)?.label ?? 'Ajustes'
  }

  return SETTINGS_SECTIONS.find((section) => section.id === tab)?.label ?? 'Mi restaurante'
}

/** Grupo del menú al que pertenece la sección (se muestra encima del título). */
function groupLabelForTab(tab: CompanyTab): string {
  if (tab === 'home' || tab === 'reservations') return 'Tu día'
  if (isClientsTab(tab)) return 'Clientes'
  if (isReportsTab(tab)) return 'Informes'
  if (isCompiteTab(tab)) return 'Compite'
  if (tab === 'help') return 'Soporte'
  if (isAccountTab(tab)) return 'Ajustes'
  return 'Mi restaurante'
}

const KNOWN_TABS = new Set<string>([
  'home',
  'reservations',
  'help',
  'reservation-settings',
  'plan',
  ...CLIENTS_SECTIONS.map((section) => section.id),
  ...COMPITE_SECTIONS.map((section) => section.id),
  ...REPORTS_SECTIONS.map((section) => section.id),
  ...SETTINGS_SECTIONS.map((section) => section.id),
  ...ACCOUNT_SECTIONS.map((section) => section.id),
])

/* Icono de cada sección del menú (también en Favoritos). */
const TAB_ICONS: Partial<Record<CompanyTab, LucideIcon>> = {
  home: LayoutDashboard,
  reservations: CalendarDays,
  'clients-reservations': Users,
  'clients-promotions': Tag,
  'clients-reviews': MessageSquareText,
  'clients-email-received': Inbox,
  'clients-email-confirmation': MailCheck,
  'reports-reservations': ChartColumn,
  'reports-clients': UsersRound,
  'reports-products': ShoppingBasket,
  'reports-reviews': Star,
  'reports-app': Smartphone,
  contact: Contact,
  profile: Store,
  'reservation-settings': Clock,
  tables: Armchair,
  menu: BookOpen,
  plan: CreditCard,
  account: KeyRound,
  alerts: BellRing,
  appearance: Palette,
  'compite-notifications': Bell,
  'compite-missions': Trophy,
  'compite-ranking': Medal,
  'compite-profile': Crown,
  help: LifeBuoy,
}

/** Icono de la sección en su cuadradito del color de su zona. */
function NavIcon({ tab, size = 18 }: { tab: CompanyTab; size?: number }) {
  const theme = useResolvedPanelTheme()
  const Icon = TAB_ICONS[tab]
  return Icon ? (
    <span className={styles.navIcon} style={zoneStyle(zoneForTab(tab), theme) as CSSProperties} aria-hidden="true">
      <Icon size={size} strokeWidth={2} />
    </span>
  ) : null
}

/** Barra de abajo en el móvil: lo que más se usa, a un toque. */
const BOTTOM_TABS: Array<{ tab: CompanyTab; label: string }> = [
  { tab: 'home', label: 'Inicio' },
  { tab: 'reservations', label: 'Reservas' },
  { tab: 'clients-reservations', label: 'Clientes' },
  { tab: 'clients-promotions', label: 'Promos' },
]

/* Favoritos del menú: se guardan en este navegador, uno por local. */
const MAX_FAVORITES = 8

function favoritesStorageKey(companyId: string, demo: boolean): string {
  return `adelia.panel.favoritos.${demo ? 'demo' : companyId}`
}

function readFavorites(key: string): CompanyTab[] {
  try {
    const raw = window.localStorage.getItem(key)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed)
      ? parsed.filter((tab): tab is CompanyTab => typeof tab === 'string' && KNOWN_TABS.has(tab)).slice(0, MAX_FAVORITES)
      : []
  } catch {
    return []
  }
}

function writeFavorites(key: string, favorites: CompanyTab[]) {
  try {
    window.localStorage.setItem(key, JSON.stringify(favorites))
  } catch {
    // Sin almacenamiento (modo privado): los favoritos duran hasta recargar.
  }
}

type SidebarGroupId = 'clients' | 'reports' | 'settings' | 'compite' | 'account'

function sidebarGroupForTab(tab: CompanyTab): SidebarGroupId | null {
  if (isClientsTab(tab)) return 'clients'
  if (isReportsTab(tab)) return 'reports'
  if (isAccountTab(tab)) return 'account'
  if (isSettingsTab(tab)) return 'settings'
  if (isCompiteTab(tab)) return 'compite'
  return null
}

// Todo abierto de entrada: que nadie tenga que adivinar dónde está cada cosa.
const CLOSED_GROUPS: Record<SidebarGroupId, boolean> = {
  clients: true,
  reports: true,
  settings: true,
  compite: true,
  account: true,
}

interface SidebarNavGroupProps {
  label: string
  hint: string
  open: boolean
  active: boolean
  onToggle: () => void
  children: ReactNode
}

function SidebarNavGroup({ label, hint, open, active, onToggle, children }: SidebarNavGroupProps) {
  return (
    <div className={styles.navGroup}>
      <button
        type="button"
        className={`${styles.navGroupToggle} ${active ? styles.navGroupTitleActive : ''}`}
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className={styles.navLabel}>{label}</span>
        <span className={styles.navHint}>{hint}</span>
      </button>
      <div
        className={`${styles.navSubmenuWrap} ${open ? styles.navSubmenuWrapOpen : ''}`}
        inert={!open ? true : undefined}
      >
        <div className={styles.navSubmenuInner}>
          <div className={styles.navSubmenu}>{children}</div>
        </div>
      </div>
    </div>
  )
}

function CompanyDashboard({ demo = false }: { demo?: boolean }) {
  const { company } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const [activeTab, setActiveTab] = useState<CompanyTab>('home')
  const [lastSettingsSection, setLastSettingsSection] = useState<CompanySettingsSection>('contact')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false)
  const [pendingTab, setPendingTab] = useState<CompanyTab | null>(null)
  const [unsavedSection, setUnsavedSection] = useState<CompanySettingsSection | null>(null)
  const [unsavedDialogOpen, setUnsavedDialogOpen] = useState(false)
  const [isSavingUnsaved, setIsSavingUnsaved] = useState(false)
  const [openGroups, setOpenGroups] = useState<Record<SidebarGroupId, boolean>>(CLOSED_GROUPS)
  const [reservationCreateSignal, setReservationCreateSignal] = useState(0)
  // Día que abre Reservas al venir de «Marcar asistencia» en Inicio (la más antigua sin marcar).
  const [reservationFocus, setReservationFocus] = useState<{ date: Date; key: number } | null>(null)
  const settingsRef = useRef<CompanySettingsHandle>(null)
  const navRef = useRef<HTMLElement>(null)
  const favoritesKey = company?.id ? favoritesStorageKey(company.id, demo) : null
  const [favorites, setFavorites] = useState<CompanyTab[]>([])

  useEffect(() => {
    setFavorites(favoritesKey ? readFavorites(favoritesKey) : [])
  }, [favoritesKey])

  const toggleFavorite = (tab: CompanyTab) => {
    setFavorites((current) => {
      const next = current.includes(tab)
        ? current.filter((item) => item !== tab)
        : [...current, tab].slice(-MAX_FAVORITES)
      if (favoritesKey) {
        writeFavorites(favoritesKey, next)
      }
      return next
    })
  }

  // Que la opción en la que estás se vea siempre en el menú (sin bajar a buscarla).
  useEffect(() => {
    const active = navRef.current?.querySelector(`.${styles.navItemActive}, .${styles.navSubItemActive}`)
    if (active instanceof HTMLElement && navRef.current) {
      const nav = navRef.current
      const top = active.getBoundingClientRect().top - nav.getBoundingClientRect().top + nav.scrollTop
      if (top < nav.scrollTop || top + active.offsetHeight > nav.scrollTop + nav.clientHeight) {
        nav.scrollTop = Math.max(0, top - nav.clientHeight / 3)
      }
    }
  }, [activeTab])

  useEffect(() => {
    if (demo || !company?.id) return
    void refreshDeviceAlerts(company.id).catch(() => undefined)
  }, [demo, company?.id])

  useEffect(() => {
    if (demo || !company?.id || !isCompiteTab(activeTab)) {
      return
    }
    void syncCompanyGamification().catch(() => undefined)
  }, [activeTab, company?.id, demo])

  useEffect(() => {
    if (demo) {
      return
    }
    const tab = searchParams.get('tab')

    if (tab && KNOWN_TABS.has(tab)) {
      const nextTab = tab as CompanyTab
      setActiveTab(nextTab)
      // En móvil, «Ver planes» desde un candado del menú lateral: cerrar el menú para ver la página.
      setSidebarOpen(false)
      if (isSettingsEditorTab(nextTab)) {
        setLastSettingsSection(nextTab)
      }
      if (isCompiteTab(nextTab) || isClientsTab(nextTab) || isReportsTab(nextTab) || isSettingsTab(nextTab)) {
        const group = sidebarGroupForTab(nextTab)
        if (group) {
          setOpenGroups((current) => ({ ...current, [group]: true }))
        }
      }
    }

    if (searchParams.get('stripe')) {
      const next = new URLSearchParams(searchParams)
      next.delete('stripe')
      setSearchParams(next, { replace: true })
    }
  }, [demo, searchParams, setSearchParams])

  const handleLogout = async () => {
    await forgetDeviceOnLogout()
    await logout()
  }

  const completeNavigation = (tab: CompanyTab) => {
    if (isSettingsEditorTab(tab)) {
      setLastSettingsSection(tab)
    }

    setActiveTab(tab)
    const group = sidebarGroupForTab(tab)
    if (group) {
      setOpenGroups((current) => ({ ...current, [group]: true }))
    }
    setSidebarOpen(false)
    setPendingTab(null)
    setUnsavedSection(null)
    setUnsavedDialogOpen(false)
    setIsSavingUnsaved(false)
  }

  const attemptNavigate = (tab: CompanyTab) => {
    if (tab === activeTab) {
      setSidebarOpen(false)
      return
    }

    if (!demo && isSettingsEditorTab(activeTab) && settingsRef.current?.isSectionDirty(activeTab)) {
      setPendingTab(tab)
      setUnsavedSection(activeTab)
      setUnsavedDialogOpen(true)
      return
    }

    completeNavigation(tab)
  }

  // Tocar un aviso del móvil con el panel ya abierto: lleva a la sección.
  const navigateRef = useRef(attemptNavigate)
  navigateRef.current = attemptNavigate
  useEffect(() => {
    if (demo || !('serviceWorker' in navigator)) return undefined
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; tab?: unknown } | null
      if (data?.type === 'adelia-open-tab' && typeof data.tab === 'string' && KNOWN_TABS.has(data.tab)) {
        navigateRef.current(data.tab as CompanyTab)
      }
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [demo])

  const toggleGroup = (group: SidebarGroupId) => {
    setOpenGroups((current) => ({ ...current, [group]: !current[group] }))
  }

  const handleStayEditing = () => {
    setPendingTab(null)
    setUnsavedSection(null)
    setUnsavedDialogOpen(false)
    setIsSavingUnsaved(false)
  }

  const handleDiscardChanges = () => {
    if (unsavedSection) {
      settingsRef.current?.discardSection(unsavedSection)
    }

    if (pendingTab) {
      completeNavigation(pendingTab)
    }
  }

  const handleSaveUnsavedChanges = async () => {
    if (!unsavedSection || !pendingTab) {
      return
    }

    setIsSavingUnsaved(true)

    const saved = await settingsRef.current?.saveSection(unsavedSection)

    if (!saved) {
      setIsSavingUnsaved(false)
      return
    }

    completeNavigation(pendingTab)
  }

  if (!company) {
    return (
      <div className={styles.pageLoading}>
        <p>Cargando datos de la empresa…</p>
      </div>
    )
  }

  const logoSrc = company.logoUrl
    ? optimizeCloudinaryUrl(company.logoUrl, CLOUDINARY_DISPLAY.logo)
    : ADELIA_LOGO_URL
  const planId = parseCompanyPlanId(company.planId)
  const goToPlan = () => attemptNavigate('plan')
  const inMenu = activeTab === 'menu'
  const inPlan = activeTab === 'plan'
  const inAccount = isAccountTab(activeTab)
  const panelTheme = useResolvedPanelTheme()
  const textSize = usePanelTextSize()
  const activeZone = zoneForTab(activeTab)
  const inSettingsEditor = isSettingsEditorTab(activeTab)
  const inClients = isClientsTab(activeTab)
  const inCompite = isCompiteTab(activeTab)
  const inReports = isReportsTab(activeTab)
  const settingsSection = inSettingsEditor ? activeTab : lastSettingsSection
  const unsavedSectionLabel =
    SETTINGS_SECTIONS.find((section) => section.id === unsavedSection)?.label ?? 'Ajustes'
  const lockedTabCap = lockedCapabilityForTab(activeTab, planId)
  const compiteLocked = !planAllowsCompite(planId)

  const renderFavStar = (tab: CompanyTab, variant: 'nav' | 'top' = 'nav') => {
    const isFavorite = favorites.includes(tab)
    const label = settingsSectionLabel(tab)
    const action = isFavorite ? `Quitar «${label}» de favoritos` : `Añadir «${label}» a favoritos`
    return (
      <button
        type="button"
        className={`${variant === 'top' ? styles.favStarTop : styles.favStar} ${isFavorite ? styles.favStarOn : ''}`}
        aria-pressed={isFavorite}
        aria-label={action}
        title={action}
        onClick={(event) => {
          event.stopPropagation()
          toggleFavorite(tab)
        }}
      >
        <Star size={variant === 'top' ? 16 : 14} aria-hidden="true" />
      </button>
    )
  }

  /** Fila del menú: la opción y, a su derecha, la estrella de favoritos. */
  const navRow = (tab: CompanyTab, content: ReactNode, key: string = tab) => (
    <div key={key} className={styles.navRow}>
      {content}
      {renderFavStar(tab)}
    </div>
  )

  const renderSubNav = (section: { id: CompanyTab; label: string; hint: string }) => {
    const lockCap = lockedCapabilityForTab(section.id, planId)
    const button = (
      <button
        key={section.id}
        type="button"
        className={`${styles.navSubItem} ${activeTab === section.id ? styles.navSubItemActive : ''}`}
        onClick={() => attemptNavigate(section.id)}
      >
        <NavIcon tab={section.id} />
        <span className={styles.navSubLabel}>{section.label}</span>
        <span className={styles.navHint}>{section.hint}</span>
      </button>
    )

    if (!lockCap) {
      return navRow(section.id, button)
    }

    return (
      <LockedControl
        key={section.id}
        locked
        variant="nav"
        feature={lockedTabFeatureLabel(section.id)}
        capabilityId={lockCap}
        onUpgrade={goToPlan}
      >
        {button}
      </LockedControl>
    )
  }

  const renderCompiteBell = () =>
    compiteLocked ? (
      <LockedControl
        locked
        feature="Compite"
        capabilityId="compite"
        onUpgrade={goToPlan}
      >
        <span>
          <span style={{ pointerEvents: 'none' }}>
            <CompanyNotificationsBell onOpen={() => undefined} />
          </span>
        </span>
      </LockedControl>
    ) : (
      <CompanyNotificationsBell onOpen={() => attemptNavigate('compite-notifications')} />
    )

  return (
    <div
      className={`${styles.page} ${demo ? styles.pageDemo : ''}`}
      data-panel-theme={panelTheme}
      data-text-size={textSize}
      style={zoneStyle(activeZone, panelTheme) as CSSProperties}
    >
      {demo ? (
        <p className={styles.demoRibbon}>Vista de ejemplo · puedes navegar, no se guarda nada</p>
      ) : null}
      {sidebarOpen && (
        <button
          type="button"
          className={styles.sidebarBackdrop}
          aria-label="Cerrar menú"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside className={`${styles.sidebar} ${sidebarOpen ? styles.sidebarOpen : ''}`}>
        <div className={styles.sidebarBrand}>
          <img src={logoSrc} alt={company.name} className={styles.sidebarLogo} />
          <div className={styles.sidebarBrandText}>
            <h1>{company.name}</h1>
            <p>{company.location || 'Sin dirección'}</p>
          </div>
          <button
            type="button"
            className={styles.sidebarClose}
            aria-label="Cerrar menú"
            onClick={() => setSidebarOpen(false)}
          >
            ✕
          </button>
        </div>

        <nav ref={navRef} className={styles.nav} aria-label="Panel principal">
          {/* Favoritos: solo cuando hay alguno (se añaden con la estrella de cada opción). */}
          {favorites.length === 0 ? null : (
          <div className={styles.favorites} aria-label="Favoritos">
            <p className={styles.favoritesTitle}>
              <Star size={12} aria-hidden="true" />
              Favoritos
            </p>
            {favorites.map((tab) => navRow(
                tab,
                <button
                  type="button"
                  className={`${styles.navItem} ${activeTab === tab ? styles.navItemActive : ''}`}
                  onClick={() => attemptNavigate(tab)}
                >
                  <NavIcon tab={tab} />
                  <span className={styles.navLabel}>{settingsSectionLabel(tab)}</span>
                  <span className={styles.navHint}>{groupLabelForTab(tab)}</span>
                </button>,
                `fav-${tab}`,
              ))}
          </div>
          )}

          {navRow('home', (
            <button
              type="button"
              className={`${styles.navItem} ${activeTab === 'home' ? styles.navItemActive : ''}`}
              onClick={() => attemptNavigate('home')}
            >
              <NavIcon tab="home" />
              <span className={styles.navLabel}>Inicio</span>
              <span className={styles.navHint}>Resumen del día</span>
            </button>
          ))}

          {navRow('reservations', (
            <button
              type="button"
              className={`${styles.navItem} ${activeTab === 'reservations' ? styles.navItemActive : ''}`}
              onClick={() => attemptNavigate('reservations')}
            >
              <NavIcon tab="reservations" />
              <span className={styles.navLabel}>Reservas</span>
              <span className={styles.navHint}>Calendario del día</span>
            </button>
          ))}

          <SidebarNavGroup
            label="Clientes"
            hint="Clientes, promos y reseñas"
            open={openGroups.clients}
            active={inClients}
            onToggle={() => toggleGroup('clients')}
          >
            {CLIENTS_SECTIONS.map((section) => renderSubNav(section))}
          </SidebarNavGroup>

          <SidebarNavGroup
            label="Informes"
            hint="Reservas, clientes, productos y reseñas"
            open={openGroups.reports}
            active={inReports}
            onToggle={() => toggleGroup('reports')}
          >
            {REPORTS_SECTIONS.map((section) => renderSubNav(section))}
          </SidebarNavGroup>

          <SidebarNavGroup
            label="Mi restaurante"
            hint="Perfil, mesas y carta"
            open={openGroups.settings}
            active={inSettingsEditor || inMenu}
            onToggle={() => toggleGroup('settings')}
          >
            {SETTINGS_SECTIONS.map((section) => navRow(section.id, (
              <button
                type="button"
                className={`${styles.navSubItem} ${
                  activeTab === section.id ? styles.navSubItemActive : ''
                }`}
                onClick={() => attemptNavigate(section.id)}
              >
                <NavIcon tab={section.id} />
                <span className={styles.navSubLabel}>{section.label}</span>
                <span className={styles.navHint}>{section.hint}</span>
              </button>
            )))}
          </SidebarNavGroup>

          <SidebarNavGroup
            label="Compite"
            hint="Misiones, ranking y avisos"
            open={openGroups.compite}
            active={inCompite}
            onToggle={() => toggleGroup('compite')}
          >
            {COMPITE_SECTIONS.map((section) => renderSubNav(section))}
          </SidebarNavGroup>

          <SidebarNavGroup
            label="Ajustes"
            hint="Cuenta, avisos, plan y pagos"
            open={openGroups.account}
            active={inAccount}
            onToggle={() => toggleGroup('account')}
          >
            {ACCOUNT_SECTIONS.map((section) => renderSubNav(section))}
          </SidebarNavGroup>

          {navRow('help', (
            <button
              type="button"
              className={`${styles.navItem} ${activeTab === 'help' ? styles.navItemActive : ''}`}
              onClick={() => attemptNavigate('help')}
            >
              <NavIcon tab="help" />
              <span className={styles.navLabel}>Ayuda</span>
              <span className={styles.navHint}>Vídeos y preguntas</span>
            </button>
          ))}
        </nav>

        <div className={styles.sidebarFooter}>
          <LegalLinks variant="sidebar" from={demo ? '/empresa' : '/panel'} />
          <div className={styles.meta}>
            <span>{company.phone || '—'}</span>
            <span>{company.contactEmail || company.website || '—'}</span>
          </div>
          {demo ? null : (
            <button type="button" className={styles.logoutButton} onClick={() => setLogoutConfirmOpen(true)}>
              Cerrar sesión
            </button>
          )}
        </div>
      </aside>

      <div className={styles.contentArea}>
        <header className={styles.topBar}>
          <button
            type="button"
            className={styles.menuButton}
            aria-label="Abrir menú"
            aria-expanded={sidebarOpen}
            onClick={() => setSidebarOpen(true)}
          >
            <span className={styles.menuButtonBar} aria-hidden="true" />
            <span className={styles.menuButtonBar} aria-hidden="true" />
            <span className={styles.menuButtonBar} aria-hidden="true" />
          </button>
          <NavIcon tab={activeTab} size={20} />
          <div className={styles.topBarTitle}>
            <span className={styles.topBarGroup}>{groupLabelForTab(activeTab)}</span>
            <strong>{settingsSectionLabel(activeTab)}</strong>
          </div>
          {renderFavStar(activeTab, 'top')}
          <div className={styles.topBarActions}>
            {renderCompiteBell()}
            {demo || activeTab === 'reservations' || !companyAcceptsReservations(company.reservationMode) ? null : (
              <button
                type="button"
                className={styles.topBarPrimary}
                onClick={() => {
                  attemptNavigate('reservations')
                  setReservationCreateSignal((value) => value + 1)
                }}
              >
                <span aria-hidden="true">+</span>
                <span className={styles.topBarPrimaryLabel}>Nueva reserva</span>
              </button>
            )}
          </div>
        </header>

        <main
          className={`${styles.main} ${demo ? styles.demoReadOnly : ''} ${
            !lockedTabCap && (activeTab === 'compite-ranking' || activeTab === 'compite-missions' || activeTab === 'compite-profile') ? styles.mainArena : ''
          }`}
        >
          {company.deactivated ? (
            <div className={styles.deactivatedBanner} role="status">
              <div className={styles.deactivatedBannerText}>
                <strong>Tu restaurante está desactivado</strong>
                <span>
                  {company.deactivatedByAdmin
                    ? 'Lo ha desactivado Lunelia. Escríbenos a soporte para volver a activarlo.'
                    : 'Los clientes no pueden encontrarte, ver tu carta ni reservar.'}
                </span>
              </div>
              {company.deactivatedByAdmin ? null : (
                <button
                  type="button"
                  className={styles.deactivatedBannerButton}
                  onClick={() => attemptNavigate('profile')}
                >
                  Reactivar
                </button>
              )}
            </div>
          ) : null}
          <Suspense
            fallback={
              <div className={styles.pageLoading}>
                <p>Cargando…</p>
              </div>
            }
          >
            {lockedTabCap ? (
              <PlanLockedPanel
                feature={lockedTabFeatureLabel(activeTab)}
                capabilityId={lockedTabCap}
                onUpgrade={goToPlan}
              />
            ) : (
              <>
                {activeTab === 'home' && !demo && companyAcceptsReservations(company.reservationMode) ? (
                  <PanelAlertsNudge companyId={company.id} onOpen={() => attemptNavigate('alerts')} />
                ) : null}
                {activeTab === 'home' ? (
                  <CompanyHome
                    companyId={company.id}
                    onOpenTab={attemptNavigate}
                    onOpenReservationsDay={(date) => {
                      setReservationFocus({ date, key: Date.now() })
                      attemptNavigate('reservations')
                    }}
                    onNewReservation={demo || !companyAcceptsReservations(company.reservationMode) ? undefined : () => {
                      attemptNavigate('reservations')
                      setReservationCreateSignal((value) => value + 1)
                    }}
                  />
                ) : null}
                {activeTab === 'reservations' ? (
                  <CompanyReservations companyId={company.id} createSignal={reservationCreateSignal} focus={reservationFocus} />
                ) : null}
                {activeTab === 'clients-reservations' ? <CompanyClients companyId={company.id} /> : null}
                {activeTab === 'clients-promotions' ? <CompanyPromotions companyId={company.id} /> : null}
                {activeTab === 'clients-reviews' ? <CompanyReviews companyId={company.id} /> : null}
                {activeTab === 'clients-email-received' ? <CompanyEmailTemplate kind="received" /> : null}
                {activeTab === 'clients-email-confirmation' ? <CompanyEmailTemplate kind="confirmation" /> : null}
                {activeTab === 'reports-reservations' ? <CompanyReportsReservations companyId={company.id} /> : null}
                {activeTab === 'reports-clients' ? <CompanyReportsClients companyId={company.id} /> : null}
                {activeTab === 'reports-products' ? <CompanyReportsProducts companyId={company.id} /> : null}
                {activeTab === 'reports-reviews' ? <CompanyReportsReviews companyId={company.id} /> : null}
                {activeTab === 'reports-app' ? <CompanyReportsApp companyId={company.id} /> : null}
                {activeTab === 'compite-notifications' ? (
                  <CompanyCompiteNotifications onOpenTab={attemptNavigate} />
                ) : null}
                {activeTab === 'compite-ranking' || activeTab === 'compite-missions' || activeTab === 'compite-profile' ? (
                  <CompiteArena
                    initialView={activeTab === 'compite-missions' ? 'challenges' : activeTab === 'compite-profile' ? 'profile' : 'arena'}
                    onOpenTab={attemptNavigate}
                  />
                ) : null}
                {activeTab === 'help' ? <CompanyHelp /> : null}
                {inMenu ? <CompanyMenu companyId={company.id} /> : null}
                {inPlan ? <CompanyPlan /> : null}
                {activeTab === 'account' ? <CompanyAccountSettings onOpenTab={attemptNavigate} /> : null}
                {activeTab === 'alerts' ? <CompanyAlertsSettings onOpenTab={attemptNavigate} /> : null}
                {activeTab === 'appearance' ? <CompanyAppearanceSettings /> : null}
                {inSettingsEditor ? (
                  <CompanySettings ref={settingsRef} activeSection={settingsSection} onNavigate={attemptNavigate} />
                ) : null}
              </>
            )}
          </Suspense>
        </main>

        <nav className={styles.bottomBar} aria-label="Accesos rápidos">
          {BOTTOM_TABS.map((item) => {
            const on = activeTab === item.tab
            return (
              <button
                key={item.tab}
                type="button"
                className={`${styles.bottomItem} ${on ? styles.bottomItemOn : ''}`}
                style={zoneStyle(zoneForTab(item.tab), panelTheme) as CSSProperties}
                aria-current={on ? 'page' : undefined}
                onClick={() => attemptNavigate(item.tab)}
              >
                <NavIcon tab={item.tab} size={20} />
                <span>{item.label}</span>
              </button>
            )
          })}
          <button
            type="button"
            className={styles.bottomItem}
            aria-expanded={sidebarOpen}
            onClick={() => setSidebarOpen(true)}
          >
            <span className={`${styles.navIcon} ${styles.moreIcon}`} aria-hidden="true">
              <Menu size={20} strokeWidth={2} />
            </span>
            <span>Más</span>
          </button>
        </nav>
      </div>

      <UnsavedChangesDialog
        isOpen={unsavedDialogOpen}
        sectionLabel={unsavedSectionLabel}
        isSaving={isSavingUnsaved}
        onStay={handleStayEditing}
        onDiscard={handleDiscardChanges}
        onSave={() => void handleSaveUnsavedChanges()}
      />

      {demo ? null : (
      <ConfirmDialog
        isOpen={logoutConfirmOpen}
        title="Cerrar sesión"
        message="¿Estás seguro de que quieres cerrar sesión?"
        confirmLabel="Cerrar sesión"
        onConfirm={() => void handleLogout()}
        onCancel={() => setLogoutConfirmOpen(false)}
      />
      )}
    </div>
  )
}

export default CompanyDashboard
