import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { GitBranch, Plus, RefreshCw } from 'lucide-react'
import { Toaster } from 'sonner'
import { CountBadge } from '@/components/Badges'
import { FallbackConfirmModal } from '@/components/FallbackConfirmModal'
import { GenealogyTab } from '@/components/GenealogyTab'
import { LotsTab, type LotFilters } from '@/components/LotsTab'
import type { OperationMode } from '@/components/OperationDrawer'
import { OperationsTab } from '@/components/OperationsTab'
import { RecallsTab } from '@/components/RecallsTab'
import { SourcesTab } from '@/components/SourcesTab'
import { ApiError, api } from '@/lib/api'
import { HostProvider, useHost } from '@/lib/dootask'
import { I18nProvider, useI18n } from '@/lib/i18n'
import type {
  DashboardResponse,
  Lot,
  MeResponse,
  OutboxEvent,
  RecallCase,
  RoleBinding,
  Serial,
  Shipment,
  SourceRecord,
  Transformation,
} from '@/lib/types'

// Independent React.lazy drawers (each wrapped in its OWN <Suspense> per UI_GUIDELINES §4.3)
const LotCreateDrawer = lazy(() => import('@/components/LotCreateDrawer'))
const LotDetailDrawer = lazy(() => import('@/components/LotDetailDrawer'))
const CsvImportDrawer = lazy(() => import('@/components/CsvImportDrawer'))
const OperationDrawer = lazy(() => import('@/components/OperationDrawer'))
const RecallDrawer = lazy(() => import('@/components/RecallDrawer'))

type MainTab = 'lots' | 'genealogy' | 'operations' | 'recalls' | 'sources'

function TraceWorkbench() {
  const { status: hostStatus, theme } = useHost()
  const { t } = useI18n()

  const [tab, setTab] = useState<MainTab>('lots')
  const [me, setMe] = useState<MeResponse | null>(null)
  const [authError, setAuthError] = useState(false)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null)
  const [lots, setLots] = useState<Lot[]>([])
  const [transformations, setTransformations] = useState<Transformation[]>([])
  const [shipments, setShipments] = useState<Shipment[]>([])
  const [serials, setSerials] = useState<Serial[]>([])
  const [recalls, setRecalls] = useState<RecallCase[]>([])
  const [sources, setSources] = useState<SourceRecord[]>([])
  const [outbox, setOutbox] = useState<OutboxEvent[]>([])
  const [roles, setRoles] = useState<RoleBinding[]>([])

  const [filters, setFilters] = useState<LotFilters>({
    lot_no: '',
    lot_type: 'all',
    status: 'all',
    data_quality: 'all',
    source_system: 'all',
  })

  // Genealogy focus state
  const [traceTarget, setTraceTarget] = useState('LOT-AL-260401-08')
  const [traceDirection, setTraceDirection] = useState<'downstream' | 'upstream'>('downstream')
  const [traceSnapshotId, setTraceSnapshotId] = useState<string | null>(null)
  const [operationsSub, setOperationsSub] = useState<'transforms' | 'shipments' | 'serials'>('transforms')
  const deepLinkConsumed = useRef(false)

  // Independent drawer states
  const [createLotOpen, setCreateLotOpen] = useState(false)
  const [selectedLotId, setSelectedLotId] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [opMode, setOpMode] = useState<OperationMode | null>(null)
  const [recallDrawerOpen, setRecallDrawerOpen] = useState(false)
  const [selectedRecallId, setSelectedRecallId] = useState<string | null>(null)

  const loadCore = useCallback(async () => {
    setRefreshing(true)
    try {
      const [meRes, dashRes, lotsRes] = await Promise.all([
        api.getMe(),
        api.getDashboard(),
        api.listLots({
          lot_no: filters.lot_no,
          lot_type: filters.lot_type,
          status: filters.status,
          data_quality: filters.data_quality,
          source_system: filters.source_system,
        }),
      ])
      setMe(meRes)
      setDashboard(dashRes)
      setLots(lotsRes.lots)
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

  const loadSecondary = useCallback(
    async (activeTab: MainTab) => {
      if (authError) return
      try {
        if (activeTab === 'operations') {
          const [trRes, shRes, srRes] = await Promise.all([
            api.listTransformations(),
            api.listShipments(),
            api.listSerials(),
          ])
          setTransformations(trRes.transformations)
          setShipments(shRes.shipments)
          setSerials(srRes.serials)
        } else if (activeTab === 'recalls') {
          const rcRes = await api.listRecalls()
          setRecalls(rcRes.recalls)
        } else if (activeTab === 'sources') {
          const [sRes, oRes, rRes] = await Promise.all([
            api.listSources(),
            api.listOutbox().catch(() => ({ events: [] })),
            api.listRoles().catch(() => ({ roles: [] })),
          ])
          setSources(sRes.sources)
          setOutbox(oRes.events)
          setRoles(rRes.roles)
        }
      } catch {
        // ignore secondary load errors
      }
    },
    [authError],
  )

  useEffect(() => {
    if (hostStatus === 'loading') return
    void loadCore()
  }, [hostStatus, loadCore])

  useEffect(() => {
    if (!hasLoaded || authError) return
    void loadSecondary(tab)
  }, [hasLoaded, authError, tab, loadSecondary])

  // Consume deep-link query params from unified search (tab, sub, lot_id, recall_id, snapshot_id, trace_target, trace_dir)
  useEffect(() => {
    if (!hasLoaded || authError || deepLinkConsumed.current) return
    const sp = new URLSearchParams(window.location.search)
    const qpTab = sp.get('tab')
    const qpSub = sp.get('sub')
    const qpLotId = sp.get('lot_id')
    const qpRecallId = sp.get('recall_id')
    const qpSnapshotId = sp.get('snapshot_id')
    const qpTraceTarget = sp.get('trace_target')
    const qpTraceDir = sp.get('trace_dir')

    if (!qpTab && !qpSub && !qpLotId && !qpRecallId && !qpSnapshotId && !qpTraceTarget) {
      return
    }
    deepLinkConsumed.current = true

    if (qpSub === 'transforms' || qpSub === 'shipments' || qpSub === 'serials') {
      setOperationsSub(qpSub)
    }

    if (qpRecallId) {
      setTab('recalls')
      setSelectedRecallId(qpRecallId)
      setRecallDrawerOpen(true)
    } else if (qpSnapshotId) {
      if (qpTraceTarget) setTraceTarget(qpTraceTarget)
      if (qpTraceDir === 'upstream' || qpTraceDir === 'downstream') {
        setTraceDirection(qpTraceDir)
      }
      setTraceSnapshotId(qpSnapshotId)
      setTab('genealogy')
    } else if (qpTraceTarget) {
      setTraceSnapshotId(null)
      setTraceTarget(qpTraceTarget)
      setTraceDirection(qpTraceDir === 'upstream' ? 'upstream' : 'downstream')
      setTab('genealogy')
    } else if (qpLotId) {
      setTab(qpTab === 'genealogy' || qpTab === 'operations' || qpTab === 'recalls' || qpTab === 'sources' ? qpTab : 'lots')
      setSelectedLotId(qpLotId)
    } else if (
      qpTab === 'lots' ||
      qpTab === 'genealogy' ||
      qpTab === 'operations' ||
      qpTab === 'recalls' ||
      qpTab === 'sources'
    ) {
      setTab(qpTab)
    }

    for (const key of ['tab', 'sub', 'lot_id', 'recall_id', 'snapshot_id', 'trace_target', 'trace_dir']) {
      sp.delete(key)
    }
    const nextUrl = `${window.location.pathname}${sp.toString() ? `?${sp.toString()}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)
  }, [hasLoaded, authError])

  const refreshAll = () => {
    void loadCore()
    void loadSecondary(tab)
  }

  const jumpToTrace = (lotOrSerial: string, dir: 'downstream' | 'upstream') => {
    setTraceSnapshotId(null)
    setTraceTarget(lotOrSerial)
    setTraceDirection(dir)
    setTab('genealogy')
  }

  const navTabs: Array<{ key: MainTab; label: string; count?: number; tone?: 'brand' | 'warning' | 'neutral' }> = [
    { key: 'lots', label: t.tabs.lots, count: dashboard?.kpi.total_lots },
    { key: 'genealogy', label: t.tabs.genealogy },
    { key: 'operations', label: t.tabs.operations },
    { key: 'recalls', label: t.tabs.recalls, count: dashboard?.kpi.active_recalls },
    {
      key: 'sources',
      label: t.tabs.sources,
      count: dashboard?.kpi.conflict_sources,
      tone: (dashboard?.kpi.conflict_sources ?? 0) > 0 ? 'warning' : 'neutral',
    },
  ]

  return (
    <div className="flex min-h-[100dvh] flex-col bg-transparent text-[var(--text)]">
      {/* Immersive Transparent Header aligned with host capsule */}
      <header className="trace-header flex shrink-0 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2563EB] text-white">
            <GitBranch className="h-4 w-4" />
          </div>
          <h1 className="truncate text-[15px] font-semibold leading-none text-[var(--text)]">
            {t.app.title}
          </h1>

          {/* Desktop Primary Segmented Tabs (concentric 12px/10px) */}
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
                    <CountBadge
                      count={item.count}
                      tone={item.tone ?? (active ? 'brand' : 'neutral')}
                    />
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
              onClick={() => setCreateLotOpen(true)}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">{t.app.newLot}</span>
              <span className="sm:hidden">{t.app.newLotShort}</span>
            </button>
          ) : null}
        </div>
      </header>

      {/* Mobile Primary Tabs Strip (<768px) */}
      <div className="shrink-0 overflow-x-auto bg-transparent px-4 pt-0 pb-3 md:hidden trace-no-scrollbar">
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
                  <CountBadge
                    count={item.count}
                    tone={item.tone ?? (active ? 'brand' : 'neutral')}
                  />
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
            <GitBranch className="mx-auto h-10 w-10 text-[#2563EB]" />
            <div className="mt-3 text-base font-semibold text-[var(--text)]">{t.app.title}</div>
            <div className="mt-1 text-sm text-[var(--text-2)]">{t.app.authHint}</div>
          </div>
        ) : (
          <>
            {tab === 'lots' ? (
              <LotsTab
                lots={lots}
                dashboard={dashboard}
                filters={filters}
                onChangeFilters={setFilters}
                onSelectLot={(id) => setSelectedLotId(id)}
                onTraceLot={jumpToTrace}
                onOpenImport={() => setImportOpen(true)}
              />
            ) : null}
            {tab === 'genealogy' ? (
              <GenealogyTab
                initialTarget={traceTarget}
                initialDirection={traceDirection}
                initialSnapshotId={traceSnapshotId}
                onSelectLot={(id) => setSelectedLotId(id)}
                onChanged={refreshAll}
              />
            ) : null}
            {tab === 'operations' ? (
              <OperationsTab
                initialSub={operationsSub}
                transformations={transformations}
                shipments={shipments}
                serials={serials}
                onOpenOperation={(m) => setOpMode(m)}
                onTraceSerial={(sn) => jumpToTrace(sn, 'upstream')}
              />
            ) : null}
            {tab === 'recalls' ? (
              <RecallsTab
                recalls={recalls}
                onCreateRecall={() => {
                  setSelectedRecallId(null)
                  setRecallDrawerOpen(true)
                }}
                onSelectRecall={(id) => {
                  setSelectedRecallId(id)
                  setRecallDrawerOpen(true)
                }}
              />
            ) : null}
            {tab === 'sources' ? (
              <SourcesTab
                me={me}
                sources={sources}
                outbox={outbox}
                roles={roles}
                onChanged={refreshAll}
              />
            ) : null}
          </>
        )}
      </main>

      {/* Independent <Suspense> per lazy drawer (UI_GUIDELINES §4.3) */}
      <Suspense fallback={null}>
        <LotCreateDrawer
          open={createLotOpen}
          onClose={() => setCreateLotOpen(false)}
          onCreated={refreshAll}
        />
      </Suspense>

      <Suspense fallback={null}>
        <LotDetailDrawer
          lotId={selectedLotId}
          me={me}
          onClose={() => setSelectedLotId(null)}
          onChanged={refreshAll}
          onTraceLot={jumpToTrace}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CsvImportDrawer
          open={importOpen}
          onClose={() => setImportOpen(false)}
          onImported={refreshAll}
        />
      </Suspense>

      <Suspense fallback={null}>
        <OperationDrawer
          mode={opMode}
          lots={lots}
          onClose={() => setOpMode(null)}
          onDone={refreshAll}
        />
      </Suspense>

      <Suspense fallback={null}>
        <RecallDrawer
          open={recallDrawerOpen}
          recallId={selectedRecallId}
          lots={lots}
          me={me}
          onClose={() => setRecallDrawerOpen(false)}
          onChanged={refreshAll}
          onSelectLot={(id) => setSelectedLotId(id)}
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
        <TraceWorkbench />
      </HostProvider>
    </I18nProvider>
  )
}
