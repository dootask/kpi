import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { ShieldCheck, Upload } from 'lucide-react'
import { Toaster } from 'sonner'
import { CountPill } from '@/components/Badges'
import { api } from '@/lib/api'
import { HostProvider, showToast, useHost } from '@/lib/dootask'
import { I18nProvider, useI18n } from '@/lib/i18n'
import type {
  AuditEvent,
  DashboardSummary,
  ExceptionRecord,
  RemediationPlan,
  ScanRun,
  Settings,
  TemplateItem,
  UserProfile,
  VulnInstance,
  VulnMetrics,
  VulnSystem,
} from '@/lib/types'
import { ImportsTab } from '@/pages/ImportsTab'
import { InstancesTab } from '@/pages/InstancesTab'
import { RemediationTab } from '@/pages/RemediationTab'
import { RetestsExceptionsTab } from '@/pages/RetestsExceptionsTab'
import { TrendsSettingsTab } from '@/pages/TrendsSettingsTab'

// Each lazy drawer is wrapped in its own independent <Suspense> boundary
const InstanceDetailDrawer = lazy(() => import('@/components/InstanceDetailDrawer'))
const ImportScanDrawer = lazy(() => import('@/components/ImportScanDrawer'))
const RemediationPlanDrawer = lazy(() => import('@/components/RemediationPlanDrawer'))
const SystemFormDrawer = lazy(() => import('@/components/SystemFormDrawer'))
const MergeInstancesDrawer = lazy(() => import('@/components/MergeInstancesDrawer'))

type TabKey = 'instances' | 'imports' | 'remediation' | 'retests' | 'trends'

function VulnWorkbench() {
  const host = useHost()
  const { t } = useI18n()

  const [tab, setTab] = useState<TabKey>('instances')
  const [user, setUser] = useState<UserProfile | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null)
  const [metrics, setMetrics] = useState<VulnMetrics | null>(null)
  const [systems, setSystems] = useState<Array<VulnSystem>>([])
  const [instances, setInstances] = useState<Array<VulnInstance>>([])
  const [scans, setScans] = useState<Array<ScanRun>>([])
  const [templates, setTemplates] = useState<Array<TemplateItem>>([])
  const [plans, setPlans] = useState<Array<RemediationPlan>>([])
  const [exceptions, setExceptions] = useState<Array<ExceptionRecord>>([])
  const [audits, setAudits] = useState<Array<AuditEvent>>([])
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(true)

  const [filters, setFilters] = useState({
    system_id: 'all',
    status: 'all',
    priority: 'all',
    overdue: '',
    cycle_min: '',
    keyword: '',
  })

  // Independent drawer states
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [importTplId, setImportTplId] = useState<string | null>(null)
  const [planOpen, setPlanOpen] = useState(false)
  const [planInstanceIds, setPlanInstanceIds] = useState<Array<string>>([])
  const [systemOpen, setSystemOpen] = useState(false)
  const [mergeOpen, setMergeOpen] = useState(false)
  const [mergeTargets, setMergeTargets] = useState<Array<VulnInstance>>([])
  const deepLinkConsumed = useRef(false)

  const loadAll = useCallback(async () => {
    if (host.status === 'loading') return
    if (!hasLoaded) setLoading(true)
    try {
      const me = await api.getMe()
      setUser(me.user)
      setSettings(me.settings)

      const [dashRes, sysRes, instRes, scanRes, tplRes, planRes, excRes, metRes] =
        await Promise.all([
          api.getDashboard(),
          api.listSystems(),
          api.listInstances({
            system_id: filters.system_id,
            status: filters.status,
            priority: filters.priority,
            overdue: filters.overdue,
            cycle_min: filters.cycle_min,
            keyword: filters.keyword,
          }),
          api.listScanRuns(),
          api.listTemplates(),
          api.listPlans(),
          api.listExceptions(),
          api.getMetrics(),
        ])

      setDashboard(dashRes)
      setSystems(sysRes.items)
      setInstances(instRes.items)
      setScans(scanRes.items)
      setTemplates(tplRes.items)
      setPlans(planRes.items)
      setExceptions(excRes.items)
      setMetrics(metRes)

      if (me.user.permissions.can_view_audit) {
        api
          .listAuditEvents(30)
          .then((a) => setAudits(a.items))
          .catch(() => {})
      }
      setHasLoaded(true)
    } catch (err) {
      if (host.hosted) {
        void showToast('error', String((err as Error).message))
      }
    } finally {
      setLoading(false)
    }
  }, [host.status, host.hosted, hasLoaded, filters])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  // Consume deep-link ?instance_id=... or ?system_id=... from federated search
  useEffect(() => {
    if (!hasLoaded || !user || deepLinkConsumed.current) return
    const sp = new URLSearchParams(window.location.search)
    const targetInstanceId = sp.get('instance_id')?.trim() || ''
    const targetSystemId = sp.get('system_id')?.trim() || ''
    if (!targetInstanceId && !targetSystemId) return

    deepLinkConsumed.current = true
    if (targetInstanceId) sp.delete('instance_id')
    if (targetSystemId) sp.delete('system_id')
    const nextUrl = `${window.location.pathname}${sp.toString() ? `?${sp.toString()}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    if (targetInstanceId) {
      api
        .getInstance(targetInstanceId)
        .then(() => {
          setTab('instances')
          setDetailId(targetInstanceId)
          setDetailOpen(true)
        })
        .catch(() => {})
    } else if (targetSystemId) {
      setTab('instances')
      setFilters((prev) => ({ ...prev, system_id: targetSystemId }))
    }
  }, [hasLoaded, user])

  const tabs: Array<{ key: TabKey; label: string; badge?: number; tone?: 'neutral' | 'danger' | 'primary' }> = [
    { key: 'imports', label: t('tabImports') },
    { key: 'instances', label: t('tabInstances'), badge: dashboard?.total_active },
    { key: 'remediation', label: t('tabRemediation') },
    {
      key: 'retests',
      label: t('tabRetests'),
      badge: (dashboard?.pending_retest_count ?? 0) + (dashboard?.pending_exceptions ?? 0),
      tone: 'primary',
    },
    { key: 'trends', label: t('tabTrends') },
  ]

  const openDetail = (id: string) => {
    setDetailId(id)
    setDetailOpen(true)
  }

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      {/* Transparent Header aligned to host capsule */}
      <header className="vn-app-header">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2563EB] text-white">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <h1 className="truncate text-[15px] font-semibold leading-none text-[var(--text)]">
            {t('appTitle')}
          </h1>
        </div>

        {/* Desktop Concentric Segmented Tabs (rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
        <nav
          aria-label="Primary"
          className="ml-2 hidden shrink-0 items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
        >
          {tabs.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium leading-none whitespace-nowrap transition-colors select-none ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <span className="leading-none">{item.label}</span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <CountPill count={item.badge} tone={item.tone} />
                )}
              </button>
            )
          })}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          {user?.permissions.can_import_scans && (
            <button
              type="button"
              onClick={() => {
                setImportTplId(null)
                setImportOpen(true)
              }}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium whitespace-nowrap text-white vn-hover-primary"
            >
              <Upload className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">{t('importScan')}</span>
            </button>
          )}
        </div>
      </header>

      {/* Mobile Primary Tabs Strip (px-4 pt-0 pb-3 md:hidden) */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="vn-no-scrollbar flex items-center gap-1 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium leading-none whitespace-nowrap select-none ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <span className="leading-none">{item.label}</span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <CountPill count={item.badge} tone={item.tone} />
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Content Area (full-width fluid layout) */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {host.status === 'standalone' && !user && (
          <div className="mb-4 rounded-2xl bg-[var(--warning-soft)] px-4 py-3 text-xs text-[var(--warning-text)]">
            {t('standaloneBanner')}
          </div>
        )}

        {tab === 'instances' && (
          <InstancesTab
            user={user}
            dashboard={dashboard}
            systems={systems}
            instances={instances}
            loading={loading && !hasLoaded}
            filters={filters}
            onFiltersChange={setFilters}
            onSelectInstance={openDetail}
            onOpenImport={() => {
              setImportTplId(null)
              setImportOpen(true)
            }}
            onOpenMerge={(items) => {
              setMergeTargets(items)
              setMergeOpen(true)
            }}
            onOpenPlan={(ids) => {
              setPlanInstanceIds(ids)
              setPlanOpen(true)
            }}
          />
        )}

        {tab === 'imports' && (
          <ImportsTab
            user={user}
            scans={scans}
            templates={templates}
            onOpenImport={(tplId) => {
              setImportTplId(tplId ?? null)
              setImportOpen(true)
            }}
          />
        )}

        {tab === 'remediation' && (
          <RemediationTab
            user={user}
            plans={plans}
            instances={instances}
            onOpenPlan={() => {
              setPlanInstanceIds([])
              setPlanOpen(true)
            }}
            onSelectInstance={openDetail}
            onRefresh={() => void loadAll()}
          />
        )}

        {tab === 'retests' && (
          <RetestsExceptionsTab
            user={user}
            instances={instances}
            exceptions={exceptions}
            onSelectInstance={openDetail}
            onRefresh={() => void loadAll()}
          />
        )}

        {tab === 'trends' && (
          <TrendsSettingsTab
            user={user}
            metrics={metrics}
            systems={systems}
            settings={settings}
            audits={audits}
            onOpenNewSystem={() => setSystemOpen(true)}
            onRefresh={() => void loadAll()}
          />
        )}
      </main>

      {/* Independent <Suspense> boundaries for every lazy Drawer */}
      <Suspense fallback={null}>
        <InstanceDetailDrawer
          open={detailOpen}
          instanceId={detailId}
          user={user}
          onOpenChange={setDetailOpen}
          onChanged={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ImportScanDrawer
          open={importOpen}
          systems={systems}
          templates={templates}
          initialTemplateId={importTplId}
          onOpenChange={setImportOpen}
          onCommitted={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <RemediationPlanDrawer
          open={planOpen}
          instances={instances}
          preselectedIds={planInstanceIds}
          onOpenChange={setPlanOpen}
          onCreated={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <SystemFormDrawer
          open={systemOpen}
          onOpenChange={setSystemOpen}
          onCreated={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <MergeInstancesDrawer
          open={mergeOpen}
          selectedInstances={mergeTargets}
          onOpenChange={setMergeOpen}
          onMerged={() => void loadAll()}
        />
      </Suspense>

      <Toaster position="top-center" theme={host.theme} richColors />
    </div>
  )
}

export default function App() {
  return (
    <HostProvider>
      <I18nProvider>
        <VulnWorkbench />
      </I18nProvider>
    </HostProvider>
  )
}
