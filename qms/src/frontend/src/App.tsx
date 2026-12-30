import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { Plus, RefreshCw, ShieldCheck } from 'lucide-react'
import { Toaster } from 'sonner'
import { CountBadge } from '@/components/Badges'
import { CapaBoardTab } from '@/components/CapaBoardTab'
import { CasesTab } from '@/components/CasesTab'
import type { CaseDetailTab } from '@/components/CaseDetailDrawer'
import { FallbackConfirmModal } from '@/components/FallbackConfirmModal'
import { MetricsTab } from '@/components/MetricsTab'
import { PoliciesTab } from '@/components/PoliciesTab'
import { ApiError, api } from '@/lib/api'
import { HostProvider, useHost } from '@/lib/dootask'
import { I18nProvider, useI18n } from '@/lib/i18n'
import type {
  CAPAAction,
  Containment,
  DashboardResponse,
  MeResponse,
  MetricsResponse,
  OutboxEvent,
  QCase,
  SLAPolicy,
} from '@/lib/types'

// Independent React.lazy drawers (each mounted inside its own <Suspense>)
const CaseCreateDrawer = lazy(() => import('@/components/CaseCreateDrawer'))
const CaseDetailDrawer = lazy(() => import('@/components/CaseDetailDrawer'))
const CsvImportDrawer = lazy(() => import('@/components/CsvImportDrawer'))

type MainTab = 'cases' | 'capa' | 'metrics' | 'policies'

const VALID_MAIN_TABS = new Set<MainTab>(['cases', 'capa', 'metrics', 'policies'])
const VALID_DETAIL_TABS = new Set<CaseDetailTab>([
  'overview',
  'containment',
  'root_cause',
  'capa',
  'verification',
  'audit',
])

function QMSWorkbench() {
  const { status: hostStatus, theme } = useHost()
  const { t } = useI18n()

  const [tab, setTab] = useState<MainTab>('cases')
  const [me, setMe] = useState<MeResponse | null>(null)
  const [authError, setAuthError] = useState(false)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null)
  const [cases, setCases] = useState<QCase[]>([])
  const [containments, setContainments] = useState<Containment[]>([])
  const [actions, setActions] = useState<CAPAAction[]>([])
  const [metrics, setMetrics] = useState<MetricsResponse | null>(null)
  const [policies, setPolicies] = useState<SLAPolicy[]>([])
  const [outbox, setOutbox] = useState<OutboxEvent[]>([])

  const [filters, setFilters] = useState({
    status: 'all',
    severity: 'all',
    source: 'all',
    keyword: '',
  })

  // Drawers
  const [createOpen, setCreateOpen] = useState(false)
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null)
  const [selectedDetailTab, setSelectedDetailTab] = useState<CaseDetailTab>('overview')
  const [highlightActionId, setHighlightActionId] = useState<string | null>(null)
  const [highlightRcaId, setHighlightRcaId] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const deepLinkConsumed = useRef(false)

  const openCaseDrawer = useCallback(
    (
      id: string,
      opts?: { detailTab?: CaseDetailTab; actionId?: string | null; rcaId?: string | null },
    ) => {
      setSelectedCaseId(id)
      setSelectedDetailTab(opts?.detailTab ?? 'overview')
      setHighlightActionId(opts?.actionId ?? null)
      setHighlightRcaId(opts?.rcaId ?? null)
    },
    [],
  )

  const loadCore = useCallback(async () => {
    setRefreshing(true)
    try {
      const [meRes, dashRes, casesRes] = await Promise.all([
        api.getMe(),
        api.getDashboard(),
        api.listCases(filters),
      ])
      setMe(meRes)
      setDashboard(dashRes)
      setCases(casesRes.cases)
      setAuthError(false)
      setHasLoaded(true)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthError(true)
      }
      setHasLoaded(true)
    } finally {
      setRefreshing(false)
    }
  }, [filters])

  const loadSecondary = useCallback(async (activeTab: MainTab) => {
    if (authError) return
    try {
      if (activeTab === 'capa') {
        const [ctRes, actRes] = await Promise.all([
          api.listContainments(),
          api.listActions(),
        ])
        setContainments(ctRes.containments)
        setActions(actRes.actions)
      } else if (activeTab === 'metrics') {
        const mRes = await api.getMetrics()
        setMetrics(mRes)
      } else if (activeTab === 'policies') {
        const [pRes, oRes] = await Promise.all([
          api.listSLAPolicies(),
          api.listOutbox().catch(() => ({ events: [] })),
        ])
        setPolicies(pRes.policies)
        setOutbox(oRes.events)
      }
    } catch {
      // ignore background tab load errors
    }
  }, [authError])

  useEffect(() => {
    if (hostStatus === 'loading') return
    void loadCore()
  }, [hostStatus, loadCore])

  useEffect(() => {
    if (!hasLoaded || authError) return
    void loadSecondary(tab)
  }, [hasLoaded, authError, tab, loadSecondary])

  // Consume deep-link query parameters (e.g. from global search open.query)
  useEffect(() => {
    if (!hasLoaded || authError || deepLinkConsumed.current) return
    const sp = new URLSearchParams(window.location.search)
    const rawMainTab = sp.get('tab') as MainTab | null
    const rawCaseId = sp.get('case_id') || sp.get('case_no') || sp.get('id')
    const rawDetailTab = sp.get('detail_tab') as CaseDetailTab | null
    const rawActionId = sp.get('action_id')
    const rawRcaId = sp.get('rca_id')

    if (!rawMainTab && !rawCaseId && !rawDetailTab && !rawActionId && !rawRcaId) {
      return
    }
    deepLinkConsumed.current = true

    if (rawMainTab && VALID_MAIN_TABS.has(rawMainTab)) {
      setTab(rawMainTab)
    }

    if (rawCaseId) {
      let detailTab: CaseDetailTab = 'overview'
      if (rawDetailTab && VALID_DETAIL_TABS.has(rawDetailTab)) {
        detailTab = rawDetailTab
      } else if (rawActionId) {
        detailTab = 'capa'
      } else if (rawRcaId) {
        detailTab = 'root_cause'
      }
      openCaseDrawer(rawCaseId, {
        detailTab,
        actionId: rawActionId,
        rcaId: rawRcaId,
      })
    }

    for (const key of ['tab', 'case_id', 'case_no', 'id', 'detail_tab', 'action_id', 'rca_id']) {
      sp.delete(key)
    }
    const nextSearch = sp.toString()
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)
  }, [hasLoaded, authError, openCaseDrawer])

  const refreshAll = () => {
    void loadCore()
    void loadSecondary(tab)
  }

  const navTabs: Array<{ key: MainTab; label: string; count?: number }> = [
    { key: 'cases', label: t.tabs.cases, count: dashboard?.kpi.open_cases },
    { key: 'capa', label: t.tabs.capa, count: dashboard?.kpi.open_capa_actions },
    { key: 'metrics', label: t.tabs.metrics },
    { key: 'policies', label: t.tabs.policies },
  ]

  return (
    <div className="flex min-h-[100dvh] flex-col bg-transparent text-[var(--text)]">
      {/* Immersive Transparent Header aligned with host capsule */}
      <header className="qms-header flex shrink-0 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0F9D8A] text-white">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <h1 className="truncate text-[15px] font-semibold leading-none text-[var(--text)]">
            {t.app.title}
          </h1>

          {/* Desktop Primary Segmented Tabs */}
          <nav
            aria-label="Primary"
            className="ml-2 hidden items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
          >
            {navTabs.map((item) => {
              const active = tab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors select-none ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  <span className="leading-none">{item.label}</span>
                  {item.count !== undefined && item.count > 0 ? (
                    <CountBadge count={item.count} tone={active ? 'brand' : 'neutral'} />
                  ) : null}
                </button>
              )
            })}
          </nav>
        </div>

        {/* Header Actions aligned with capsule height */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={refreshAll}
            aria-label={t.app.refresh}
            className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] transition-colors hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          {!authError ? (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">{t.app.newCase}</span>
              <span className="sm:hidden">{t.app.newCaseShort}</span>
            </button>
          ) : null}
        </div>
      </header>

      {/* Mobile Primary Tabs Strip (<768px) */}
      <div className="shrink-0 overflow-x-auto bg-transparent px-4 pt-0 pb-3 md:hidden qms-no-scrollbar">
        <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5">
          {navTabs.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors select-none ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <span className="leading-none">{item.label}</span>
                {item.count !== undefined && item.count > 0 ? (
                  <CountBadge count={item.count} tone={active ? 'brand' : 'neutral'} />
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Content Area (exact desktop/mobile spacing contract) */}
      <main className="min-h-0 flex-1 px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {!hasLoaded ? (
          <div className="rounded-2xl bg-[var(--block)] py-16 text-center text-sm text-[var(--text-3)]">
            {t.app.loading}
          </div>
        ) : authError ? (
          <div className="rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
            <ShieldCheck className="mx-auto h-10 w-10 text-[#0F9D8A]" />
            <div className="mt-3 text-base font-semibold text-[var(--text)]">{t.app.title}</div>
            <div className="mt-1 text-sm text-[var(--text-2)]">{t.app.authHint}</div>
          </div>
        ) : (
          <>
            {tab === 'cases' ? (
              <CasesTab
                cases={cases}
                dashboard={dashboard}
                filters={filters}
                onChangeFilters={setFilters}
                onSelectCase={(id) => openCaseDrawer(id)}
              />
            ) : null}
            {tab === 'capa' ? (
              <CapaBoardTab
                containments={containments}
                actions={actions}
                onOpenCase={(id) => openCaseDrawer(id, { detailTab: 'capa' })}
                onChanged={refreshAll}
              />
            ) : null}
            {tab === 'metrics' ? <MetricsTab metrics={metrics} /> : null}
            {tab === 'policies' ? (
              <PoliciesTab
                policies={policies}
                outbox={outbox}
                canManage={Boolean(me?.permissions.can_manage_config)}
                onOpenImport={() => setImportOpen(true)}
                onChanged={refreshAll}
              />
            ) : null}
          </>
        )}
      </main>

      {/* Independent <Suspense> per lazy drawer (UI_GUIDELINES §4.3) */}
      <Suspense fallback={null}>
        <CaseCreateDrawer
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          onCreated={(id) => {
            refreshAll()
            openCaseDrawer(id)
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CaseDetailDrawer
          caseId={selectedCaseId}
          initialTab={selectedDetailTab}
          highlightActionId={highlightActionId}
          highlightRcaId={highlightRcaId}
          me={me}
          onClose={() => {
            setSelectedCaseId(null)
            setHighlightActionId(null)
            setHighlightRcaId(null)
          }}
          onChanged={refreshAll}
          onOpenOtherCase={(id) => openCaseDrawer(id)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CsvImportDrawer
          open={importOpen}
          onClose={() => setImportOpen(false)}
          onImported={refreshAll}
        />
      </Suspense>

      <FallbackConfirmModal />
      <Toaster theme={theme} position="top-center" richColors />
    </div>
  )
}

export default function App() {
  return (
    <I18nProvider>
      <HostProvider>
        <QMSWorkbench />
      </HostProvider>
    </I18nProvider>
  )
}
