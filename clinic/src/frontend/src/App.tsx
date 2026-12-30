import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  BarChart3,
  CalendarDays,
  Plus,
  RefreshCw,
  Stethoscope,
  Users,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { AppSelect } from '@/components/AppSelect'
import { ScheduleTab } from '@/pages/ScheduleTab'
import { QueueTab } from '@/pages/QueueTab'
import { EncountersTab } from '@/pages/EncountersTab'
import { MetricsTab } from '@/pages/MetricsTab'
import { PublicScreenPage } from '@/pages/PublicScreenPage'
import {
  clinicApi,
  ApiError,
  setPreviewRoleHeader,
} from '@/lib/api'
import { HostProvider, useHost, showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type {
  Appointment,
  AuditEvent,
  Checkin,
  ClinicConfig,
  CurrentUser,
  Encounter,
  Followup,
  OperationsMetrics,
  OutboxEvent,
  Patient,
  Provider,
  SavedView,
  Slot,
} from '@/lib/types'

// Independent React.lazy drawers/modals (each MUST have its own <Suspense>)
const AppointmentDrawer = lazy(() => import('@/components/AppointmentDrawer'))
const EncounterDrawer = lazy(() => import('@/components/EncounterDrawer'))
const PatientDrawer = lazy(() => import('@/components/PatientDrawer'))
const SlotProviderDrawer = lazy(() => import('@/components/SlotProviderDrawer'))
const CsvImportDrawer = lazy(() => import('@/components/CsvImportDrawer'))
const WaitingScreenModal = lazy(() => import('@/components/WaitingScreenModal'))

type MainTab = 'schedule' | 'queue' | 'encounters' | 'metrics'

const DEEP_LINK_KEYS = [
  'tab',
  'appointment_id',
  'appointment_no',
  'patient_id',
  'patient_code',
  'encounter_id',
  'department',
  'provider_id',
] as const

interface DeepLinkParams {
  tab: MainTab | null
  appointmentId: string
  appointmentNo: string
  patientId: string
  patientCode: string
  encounterId: string
  department: string
  providerId: string
}

function parseDeepLinkParams(): DeepLinkParams {
  if (typeof window === 'undefined') {
    return {
      tab: null,
      appointmentId: '',
      appointmentNo: '',
      patientId: '',
      patientCode: '',
      encounterId: '',
      department: '',
      providerId: '',
    }
  }
  const sp = new URLSearchParams(window.location.search)
  const rawTab = sp.get('tab')
  const tab: MainTab | null =
    rawTab === 'schedule' || rawTab === 'queue' || rawTab === 'encounters' || rawTab === 'metrics'
      ? rawTab
      : null
  return {
    tab,
    appointmentId: (sp.get('appointment_id') || '').trim(),
    appointmentNo: (sp.get('appointment_no') || '').trim(),
    patientId: (sp.get('patient_id') || '').trim(),
    patientCode: (sp.get('patient_code') || '').trim(),
    encounterId: (sp.get('encounter_id') || '').trim(),
    department: (sp.get('department') || '').trim(),
    providerId: (sp.get('provider_id') || '').trim(),
  }
}

function ClinicLogoMark() {
  return (
    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0D9488]">
      <svg
        viewBox="0 0 128 128"
        className="h-5 w-5"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M52 24h24a6 6 0 0 1 6 6v22h22a6 6 0 0 1 6 6v12a6 6 0 0 1-6 6H82v22a6 6 0 0 1-6 6H52a6 6 0 0 1-6-6V76H24a6 6 0 0 1-6-6V58a6 6 0 0 1 6-6h22V30a6 6 0 0 1 6-6z"
          fill="#FFFFFF"
        />
        <path
          d="M32 64h14l6-11 9 22 8-16 5 5h22"
          stroke="#0D9488"
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  )
}

function ClinicWorkbench() {
  const { status: hostStatus, hosted, theme } = useHost()
  const { t } = useT()

  const initialDeepLinkRef = useRef<DeepLinkParams | null>(null)
  if (initialDeepLinkRef.current === null) {
    initialDeepLinkRef.current = parseDeepLinkParams()
  }
  const initialDeepLink = initialDeepLinkRef.current
  const deepLinkConsumedRef = useRef(false)

  const [tab, setTab] = useState<MainTab>(() => {
    if (initialDeepLink.encounterId) return 'encounters'
    if (initialDeepLink.tab) return initialDeepLink.tab
    return 'schedule'
  })
  const [user, setUser] = useState<CurrentUser | null>(null)
  const [clinicCfg, setClinicCfg] = useState<ClinicConfig | null>(null)
  const [rolePreview, setRolePreview] = useState('default')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [authError, setAuthError] = useState('')

  // Data state
  const [providers, setProviders] = useState<Provider[]>([])
  const [slots, setSlots] = useState<Slot[]>([])
  const [patients, setPatients] = useState<Patient[]>([])
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [queue, setQueue] = useState<Checkin[]>([])
  const [encounters, setEncounters] = useState<Encounter[]>([])
  const [clinicalAccess, setClinicalAccess] = useState(true)
  const [metrics, setMetrics] = useState<OperationsMetrics | null>(null)
  const [followups, setFollowups] = useState<Followup[]>([])
  const [outbox, setOutbox] = useState<OutboxEvent[]>([])
  const [audit, setAudit] = useState<AuditEvent[]>([])
  const [savedViews, setSavedViews] = useState<SavedView[]>([])

  // Filter states
  const [schedFilters, setSchedFilters] = useState(() => ({
    date: '',
    department:
      (!initialDeepLink.tab || initialDeepLink.tab === 'schedule') && initialDeepLink.department
        ? initialDeepLink.department
        : 'all',
    status: 'all',
    q: initialDeepLink.appointmentNo || initialDeepLink.patientCode || '',
  }))
  const [queueDept, setQueueDept] = useState(() =>
    initialDeepLink.tab === 'queue' && initialDeepLink.department
      ? initialDeepLink.department
      : 'all',
  )
  const [encFilters, setEncFilters] = useState(() => ({
    department:
      initialDeepLink.tab === 'encounters' && initialDeepLink.department
        ? initialDeepLink.department
        : 'all',
    status: 'all',
  }))

  // Drawers & Modals state
  const [bookDrawerOpen, setBookDrawerOpen] = useState(false)
  const [rescheduleTarget, setRescheduleTarget] = useState<Appointment | null>(null)
  const [encounterDrawerOpen, setEncounterDrawerOpen] = useState(false)
  const [activeEncounterId, setActiveEncounterId] = useState<string | null>(null)
  const [patientDrawerOpen, setPatientDrawerOpen] = useState(false)
  const [patientDrawerMode, setPatientDrawerMode] = useState<'create' | 'consents'>('create')
  const [focusedPatientId, setFocusedPatientId] = useState<string | null>(null)
  const [slotDrawerOpen, setSlotDrawerOpen] = useState(false)
  const [csvDrawerOpen, setCsvDrawerOpen] = useState(false)
  const [waitingModalOpen, setWaitingModalOpen] = useState(false)

  const departments = useMemo(() => {
    const set = new Set<string>()
    for (const p of providers) {
      if (p.department) set.add(p.department)
    }
    return Array.from(set)
  }, [providers])

  const loadAll = useCallback(
    async (silent = false) => {
      if (hostStatus === 'loading') return
      if (!silent) setLoading(true)
      try {
        const me = await clinicApi.getMe()
        setUser(me.user)
        setClinicCfg(me.config)
        setAuthError('')

        const [
          provRes,
          slotRes,
          patRes,
          apptRes,
          queueRes,
          encRes,
          metRes,
          fupRes,
          obxRes,
          audRes,
          svRes,
        ] = await Promise.all([
          clinicApi.listProviders({ status: 'active' }),
          clinicApi.listSlots({
            date: schedFilters.date,
            department: schedFilters.department,
          }),
          clinicApi.listPatients(),
          clinicApi.listAppointments(schedFilters),
          clinicApi.listQueue({ department: queueDept }),
          clinicApi.listEncounters(encFilters),
          clinicApi.getMetrics(),
          clinicApi.listFollowups(),
          clinicApi.listOutbox(),
          clinicApi.listAudit(),
          clinicApi.listSavedViews('schedule'),
        ])

        setProviders(provRes.items || [])
        setSlots(slotRes.items || [])
        setPatients(patRes.items || [])
        setAppointments(apptRes.items || [])
        setQueue(queueRes.items || [])
        setEncounters(encRes.items || [])
        setClinicalAccess(encRes.clinical_access)
        setMetrics(metRes)
        setFollowups(fupRes.items || [])
        setOutbox(obxRes.items || [])
        setAudit(audRes.items || [])
        setSavedViews(svRes.items || [])
        setHasLoaded(true)
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setAuthError(t('standaloneNotice'))
        } else {
          void showToast('error', err instanceof ApiError ? err.message : String(err))
        }
      } finally {
        setLoading(false)
      }
    },
    [hostStatus, schedFilters, queueDept, encFilters, t],
  )

  useEffect(() => {
    void loadAll(hasLoaded)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostStatus, schedFilters, queueDept, encFilters, rolePreview])

  // Consume deep-link query params from global unified search while preserving theme/lang
  useEffect(() => {
    if (!hasLoaded || authError || deepLinkConsumedRef.current) return
    deepLinkConsumedRef.current = true
    const dl = initialDeepLinkRef.current
    if (!dl) return

    const hasDeepLink = Boolean(
      dl.tab ||
        dl.appointmentId ||
        dl.appointmentNo ||
        dl.patientId ||
        dl.patientCode ||
        dl.encounterId ||
        dl.department ||
        dl.providerId,
    )
    if (!hasDeepLink) return

    if (dl.encounterId) {
      setTab('encounters')
      setActiveEncounterId(dl.encounterId)
      setEncounterDrawerOpen(true)
    } else if (dl.patientId) {
      setTab('schedule')
      setFocusedPatientId(dl.patientId)
      setPatientDrawerMode('consents')
      setPatientDrawerOpen(true)
    }

    // Remove consumed deep-link keys while strictly preserving theme, lang, and host params
    const sp = new URLSearchParams(window.location.search)
    for (const k of DEEP_LINK_KEYS) {
      sp.delete(k)
    }
    const nextSearch = sp.toString()
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)
  }, [hasLoaded, authError])

  const handleRolePreviewChange = (next: string) => {
    setRolePreview(next)
    setPreviewRoleHeader(next === 'default' ? '' : next)
  }

  const activeQueueCount = useMemo(
    () =>
      queue.filter(
        (q) =>
          q.queue_status === 'waiting' ||
          q.queue_status === 'called' ||
          q.queue_status === 'passed',
      ).length,
    [queue],
  )

  const navItems: Array<{
    key: MainTab
    label: string
    icon: typeof CalendarDays
    badge?: number
  }> = [
    { key: 'schedule', label: t('tabSchedule'), icon: CalendarDays },
    { key: 'queue', label: t('tabQueue'), icon: Users, badge: activeQueueCount },
    { key: 'encounters', label: t('tabEncounters'), icon: Stethoscope },
    { key: 'metrics', label: t('tabMetrics'), icon: BarChart3 },
  ]

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      {/* Transparent App Header (respects host capsule & safe area) */}
      <header className="cl-app-header">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex shrink-0 items-center gap-2">
            <ClinicLogoMark />
            <span className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
              {t('appTitle')}
            </span>
          </div>

          {/* Desktop Segmented Navigation (concentric rounded-[12px] p-0.5 + rounded-[10px]) */}
          <nav
            aria-label="Main navigation"
            className="hidden md:inline-flex shrink-0 items-center rounded-[12px] bg-[var(--fill)] p-0.5"
          >
            {navItems.map((item) => {
              const Icon = item.icon
              const active = tab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors select-none ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="leading-none">{item.label}</span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                      <span>{item.badge}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        {/* Right Header Actions (aligned to --capsule-height 30px) */}
        <div className="flex shrink-0 items-center gap-2">
          {user?.is_admin && (
            <div className="hidden lg:block">
              <AppSelect
                variant="pill"
                value={rolePreview}
                onValueChange={handleRolePreviewChange}
                className="h-[var(--capsule-height,30px)] max-w-[180px]"
                options={[
                  { value: 'default', label: `${t('rolePreview')}: ${t('roleAdmin')}` },
                  { value: 'doctor', label: `${t('rolePreview')}: ${t('roleDoctor')}` },
                  { value: 'nurse', label: `${t('rolePreview')}: ${t('roleNurse')}` },
                  { value: 'frontdesk', label: `${t('rolePreview')}: ${t('roleFrontdesk')}` },
                ]}
              />
            </div>
          )}
          <button
            type="button"
            onClick={() => void loadAll(true)}
            className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] transition-colors cl-hover-fill hover:text-[var(--text)]"
            aria-label={t('refresh')}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          {user?.permissions.operational_write && (
            <button
              type="button"
              onClick={() => {
                setRescheduleTarget(null)
                setBookDrawerOpen(true)
              }}
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white whitespace-nowrap transition-colors cl-hover-primary select-none"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{t('newAppointment')}</span>
            </button>
          )}
        </div>
      </header>

      {/* Mobile Dedicated Tab Strip (<768px) */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="flex w-full items-center gap-0.5 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5 cl-no-scrollbar">
          {navItems.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] flex-1 shrink-0 items-center justify-center gap-1 rounded-[10px] px-2 text-xs font-medium whitespace-nowrap transition-colors select-none ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                <span className="leading-none">{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                    <span>{item.badge}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Fluid Scrollable Content (desktop top gap 16px, mobile 0px) */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {authError ? (
          <div className="rounded-2xl bg-[var(--block)] p-6 text-center space-y-2">
            <Activity className="mx-auto h-7 w-7 text-[var(--primary-text)]" />
            <div className="text-sm font-semibold text-[var(--text)]">{t('appTitle')}</div>
            <p className="text-xs text-[var(--text-2)]">{authError}</p>
          </div>
        ) : !hasLoaded && loading ? (
          <div className="space-y-3">
            <div className="h-24 animate-pulse rounded-2xl bg-[var(--block)]" />
            <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
          </div>
        ) : (
          <>
            {tab === 'schedule' && (
              <ScheduleTab
                user={user}
                today={clinicCfg?.today || ''}
                departments={departments}
                providers={providers}
                slots={slots}
                appointments={appointments}
                savedViews={savedViews}
                filters={schedFilters}
                onFiltersChange={setSchedFilters}
                onRefresh={() => void loadAll(true)}
                onOpenBook={() => {
                  setRescheduleTarget(null)
                  setBookDrawerOpen(true)
                }}
                onOpenReschedule={(a) => {
                  setRescheduleTarget(a)
                  setBookDrawerOpen(true)
                }}
                onOpenPatient={() => {
                  setFocusedPatientId(null)
                  setPatientDrawerMode('create')
                  setPatientDrawerOpen(true)
                }}
                onOpenSlot={() => setSlotDrawerOpen(true)}
                onOpenCsv={() => setCsvDrawerOpen(true)}
                onOpenEncounter={(id) => {
                  setActiveEncounterId(id)
                  setEncounterDrawerOpen(true)
                }}
              />
            )}
            {tab === 'queue' && (
              <QueueTab
                user={user}
                departments={departments}
                queue={queue}
                departmentFilter={queueDept}
                onDepartmentFilterChange={setQueueDept}
                onRefresh={() => void loadAll(true)}
                onOpenWaitingScreen={() => setWaitingModalOpen(true)}
                onOpenEncounter={(id) => {
                  setActiveEncounterId(id)
                  setEncounterDrawerOpen(true)
                }}
              />
            )}
            {tab === 'encounters' && (
              <EncountersTab
                departments={departments}
                encounters={encounters}
                clinicalAccess={clinicalAccess}
                filters={encFilters}
                onFiltersChange={setEncFilters}
                onOpenEncounter={(id) => {
                  setActiveEncounterId(id)
                  setEncounterDrawerOpen(true)
                }}
              />
            )}
            {tab === 'metrics' && (
              <MetricsTab
                user={user}
                metrics={metrics}
                followups={followups}
                outbox={outbox}
                audit={audit}
                onRefresh={() => void loadAll(true)}
              />
            )}
          </>
        )}
      </main>

      {/* Independent <Suspense> for EACH React.lazy drawer/modal */}
      <Suspense fallback={null}>
        <AppointmentDrawer
          open={bookDrawerOpen}
          onOpenChange={setBookDrawerOpen}
          rescheduleTarget={rescheduleTarget}
          patients={patients}
          slots={slots}
          onSuccess={() => void loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <EncounterDrawer
          open={encounterDrawerOpen}
          onOpenChange={setEncounterDrawerOpen}
          encounterId={activeEncounterId}
          user={user}
          onUpdated={() => void loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <PatientDrawer
          open={patientDrawerOpen}
          onOpenChange={setPatientDrawerOpen}
          patients={patients}
          user={user}
          initialMode={patientDrawerMode}
          initialPatientId={focusedPatientId}
          onChanged={() => void loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <SlotProviderDrawer
          open={slotDrawerOpen}
          onOpenChange={setSlotDrawerOpen}
          providers={providers}
          today={clinicCfg?.today || ''}
          user={user}
          onCreated={() => void loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CsvImportDrawer
          open={csvDrawerOpen}
          onOpenChange={setCsvDrawerOpen}
          onImported={() => void loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <WaitingScreenModal
          open={waitingModalOpen}
          onOpenChange={setWaitingModalOpen}
          departments={departments}
        />
      </Suspense>

      {!hosted && (
        <Toaster
          position="top-center"
          theme={theme}
          richColors
          closeButton
        />
      )}
    </div>
  )
}

export default function App() {
  const pathname = typeof window !== 'undefined' ? window.location.pathname : ''
  const screenMatch = pathname.match(/\/screen\/([^/]+)\/?$/)

  return (
    <HostProvider>
      {screenMatch ? (
        <PublicScreenPage token={decodeURIComponent(screenMatch[1])} />
      ) : (
        <ClinicWorkbench />
      )}
    </HostProvider>
  )
}
