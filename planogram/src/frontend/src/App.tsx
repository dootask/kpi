import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  BarChart3,
  Building2,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  CloudOff,
  Download,
  LayoutGrid,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Wrench,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { AppSelect } from '@/components/AppSelect'
import {
  ApiError,
  api,
  clearSyncedOfflineDrafts,
  loadOfflineDrafts,
} from '@/lib/api'
import { confirmAction, showToast, useHost } from '@/lib/host'
import { useI18n } from '@/lib/i18n'
import type {
  DisplayIssue,
  DisplayItem,
  MePayload,
  OfflineCheckDraft,
  PlanVersion,
  PlanogramMetrics,
  Store,
  Visit,
  VisitExemption,
} from '@/lib/types'

const StoreFixtureDrawer = lazy(() => import('@/components/StoreFixtureDrawer'))
const NewPlanDrawer = lazy(() => import('@/components/NewPlanDrawer'))
const PlanEditorDrawer = lazy(() => import('@/components/PlanEditorDrawer'))
const VisitCaptureDrawer = lazy(() => import('@/components/VisitCaptureDrawer'))
const IssueVerifyDrawer = lazy(() => import('@/components/IssueVerifyDrawer'))

type TabKey = 'plans' | 'tasks' | 'capture' | 'remediation' | 'board'

function StatusPill({
  label,
  tone,
}: {
  label: string
  tone: 'brand' | 'warning' | 'danger' | 'info' | 'neutral'
}) {
  const cls =
    tone === 'brand'
      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
      : tone === 'warning'
        ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
        : tone === 'danger'
          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
          : tone === 'info'
            ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
            : 'bg-[var(--fill)] text-[var(--text-2)]'
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${cls}`}
    >
      {label}
    </span>
  )
}

function CountBadge({
  count,
  tone = 'neutral',
}: {
  count: number
  tone?: 'neutral' | 'danger' | 'brand'
}) {
  if (count <= 0) return null
  const cls =
    tone === 'danger'
      ? 'bg-[var(--danger)] text-white'
      : tone === 'brand'
        ? 'bg-[var(--brand)] text-white'
        : 'bg-[var(--fill-button)] text-[var(--text-2)]'
  return (
    <span
      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${cls}`}
    >
      <span>{count}</span>
    </span>
  )
}

export default function App() {
  const { status: hostStatus, hosted, theme } = useHost()
  const { t } = useI18n()

  const [tab, setTab] = useState<TabKey>('plans')
  const [me, setMe] = useState<MePayload | null>(null)
  const [stores, setStores] = useState<Store[]>([])
  const [items, setItems] = useState<DisplayItem[]>([])
  const [plans, setPlans] = useState<PlanVersion[]>([])
  const [visits, setVisits] = useState<Visit[]>([])
  const [issues, setIssues] = useState<DisplayIssue[]>([])
  const [exemptions, setExemptions] = useState<VisitExemption[]>([])
  const [metrics, setMetrics] = useState<PlanogramMetrics | null>(null)
  const [offlineDrafts, setOfflineDrafts] = useState<
    Record<string, OfflineCheckDraft>
  >({})

  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState<string | null>(null)

  // Filters
  const [searchQ, setSearchQ] = useState('')
  const [regionFilter, setRegionFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  // Drawers
  const [storeDrawerOpen, setStoreDrawerOpen] = useState(false)
  const [newPlanOpen, setNewPlanOpen] = useState(false)
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null)
  const [captureVisitId, setCaptureVisitId] = useState<string | null>(null)
  const [activeIssue, setActiveIssue] = useState<DisplayIssue | null>(null)

  // Bind bare '/' to focus search without ever hijacking Cmd/Ctrl+K
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (document.activeElement?.tagName || '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return
      e.preventDefault()
      searchInputRef.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const loadAll = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true)
      try {
        const [meRes, stRes, itRes, plRes, vsRes, isRes, exRes, mtRes] =
          await Promise.all([
            api.getMe(),
            api.listStores({ regionId: regionFilter || undefined }),
            api.listItems(),
            api.listPlans(),
            api.listVisits({ regionId: regionFilter || undefined }),
            api.listIssues({ regionId: regionFilter || undefined }),
            api.listExemptions(),
            api.getMetrics(regionFilter || undefined),
          ])
        setMe(meRes)
        setStores(stRes.items || [])
        setItems(itRes.items || [])
        setPlans(plRes.items || [])
        setVisits(vsRes.items || [])
        setIssues(isRes.items || [])
        setExemptions(exRes.items || [])
        setMetrics(mtRes)
        setOfflineDrafts(loadOfflineDrafts(meRes.user.id))
        setAuthError(null)
        setHasLoaded(true)
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          setAuthError(t('authRequired'))
        } else {
          void showToast('error', (e as Error).message)
        }
        setHasLoaded(true)
      } finally {
        setLoading(false)
      }
    },
    [regionFilter, t],
  )

  useEffect(() => {
    if (hostStatus === 'loading') return
    void loadAll(hasLoaded)
  }, [hostStatus, regionFilter])

  const planStatusMeta = (s: PlanVersion['status']) => {
    switch (s) {
      case 'active':
        return { label: t('statusActive'), tone: 'brand' as const }
      case 'approved':
        return { label: t('statusApproved'), tone: 'info' as const }
      case 'in_review':
        return { label: t('statusInReview'), tone: 'warning' as const }
      case 'withdrawn':
        return { label: t('statusWithdrawn'), tone: 'danger' as const }
      case 'superseded':
        return { label: t('statusSuperseded'), tone: 'neutral' as const }
      default:
        return { label: t('statusDraft'), tone: 'neutral' as const }
    }
  }

  const visitStatusMeta = (s: Visit['status']) => {
    switch (s) {
      case 'completed':
        return { label: t('statusCompleted'), tone: 'brand' as const }
      case 'submitted':
      case 'reviewing':
        return { label: t('statusSubmitted'), tone: 'info' as const }
      case 'in_progress':
        return { label: t('statusInProgress'), tone: 'warning' as const }
      case 'paused':
        return { label: t('statusPaused'), tone: 'danger' as const }
      case 'reassigned':
        return { label: t('statusReassigned'), tone: 'neutral' as const }
      default:
        return { label: t('statusAssigned'), tone: 'neutral' as const }
    }
  }

  const issueStatusMeta = (s: DisplayIssue['status']) => {
    switch (s) {
      case 'verified':
        return { label: t('issueVerified'), tone: 'brand' as const }
      case 'pending_verify':
        return { label: t('issuePendingVerify'), tone: 'info' as const }
      case 'fixing':
        return { label: t('issueFixing'), tone: 'warning' as const }
      default:
        return { label: t('issueOpen'), tone: 'danger' as const }
    }
  }

  const reasonLabel = (r: DisplayIssue['reason']) => {
    switch (r) {
      case 'out_of_stock':
        return t('reasonOutOfStock')
      case 'misplaced':
        return t('reasonMisplaced')
      case 'insufficient_facings':
        return t('reasonInsufficientFacings')
      case 'damaged_material':
        return t('reasonDamagedMaterial')
      case 'missing_photo':
        return t('reasonMissingPhoto')
      default:
        return t('reasonOther')
    }
  }

  const filteredPlans = useMemo(() => {
    const q = searchQ.trim().toLowerCase()
    return plans.filter((p) => {
      if (statusFilter && p.status !== statusFilter) return false
      if (!q) return true
      return `${p.code} ${p.name} ${p.store_type}`.toLowerCase().includes(q)
    })
  }, [plans, searchQ, statusFilter])

  const filteredVisits = useMemo(() => {
    const q = searchQ.trim().toLowerCase()
    return visits.filter((v) => {
      if (statusFilter && v.status !== statusFilter) return false
      if (!q) return true
      return `${v.store_code} ${v.store_name} ${v.plan_code} ${v.fixture_code}`
        .toLowerCase()
        .includes(q)
    })
  }, [visits, searchQ, statusFilter])

  const filteredIssues = useMemo(() => {
    const q = searchQ.trim().toLowerCase()
    return issues.filter((i) => {
      if (statusFilter && i.status !== statusFilter) return false
      if (!q) return true
      return `${i.store_name} ${i.slot_key} ${i.item_name} ${i.reason}`
        .toLowerCase()
        .includes(q)
    })
  }, [issues, searchQ, statusFilter])

  const openIssueCount = useMemo(
    () => issues.filter((i) => i.status !== 'verified').length,
    [issues],
  )
  const pendingExemptionCount = useMemo(
    () => exemptions.filter((e) => e.status === 'pending').length,
    [exemptions],
  )
  const activePlans = useMemo(
    () => plans.filter((p) => p.status === 'active'),
    [plans],
  )
  const offlineList = useMemo(
    () => Object.values(offlineDrafts),
    [offlineDrafts],
  )
  const offlineBytes = useMemo(
    () => offlineList.reduce((acc, d) => acc + (d.bytes_estimate || 0), 0),
    [offlineList],
  )

  const handleStartVisit = async (v: Visit) => {
    try {
      await api.startVisit(v.id, v.version)
      void showToast('success', '已开始巡店，可逐槽拍照取证')
      await loadAll(true)
      setCaptureVisitId(v.id)
    } catch (e) {
      void showToast('error', (e as Error).message)
    }
  }

  const handleReviewExemption = async (
    ex: VisitExemption,
    decision: 'approve' | 'reject',
  ) => {
    const ok = await confirmAction({
      title: decision === 'approve' ? t('approveExemption') : t('rejectExemption'),
      content:
        decision === 'approve'
          ? `确认批准槽位 ${ex.slot_key} 不适用豁免？系统将剔除该槽分母并永久保留豁免前原始合规率。`
          : `确认驳回槽位 ${ex.slot_key} 的豁免申请？`,
      okType: decision === 'approve' ? 'primary' : 'danger',
    })
    if (!ok) return
    try {
      await api.reviewExemption(ex.id, decision, decision === 'approve' ? '总部核实批准' : '不符合豁免条件')
      void showToast(
        'success',
        decision === 'approve'
          ? '总部已批准豁免，适用分母已重算并保留原基线'
          : '已驳回豁免申请',
      )
      await loadAll(true)
    } catch (e) {
      void showToast('error', (e as Error).message)
    }
  }

  const handleExport = async (
    kind: 'planogram_book' | 'visit_report_zip' | 'issue_list_csv',
  ) => {
    try {
      const job = await api.createExport({
        kind,
        region_id: regionFilter || undefined,
      })
      void showToast('info', '正在后台生成导出文件（图片已自动剥离 EXIF）…')
      for (let i = 0; i < 12; i += 1) {
        await new Promise((r) => setTimeout(r, 400))
        const st = await api.getJob(job.id)
        if (st.status === 'completed' && st.download_url) {
          void showToast('success', '导出文件已就绪')
          window.open(st.download_url, '_blank', 'noopener,noreferrer')
          return
        }
        if (st.status === 'failed') {
          void showToast('error', st.last_error || '导出失败')
          return
        }
      }
    } catch (e) {
      void showToast('error', (e as Error).message)
    }
  }

  const tabs: Array<{
    key: TabKey
    label: string
    icon: React.ComponentType<{ className?: string }>
    badge?: number
    badgeTone?: 'neutral' | 'danger'
  }> = [
    { key: 'plans', label: t('tabPlans'), icon: LayoutGrid },
    {
      key: 'tasks',
      label: t('tabTasks'),
      icon: ClipboardCheck,
      badge: visits.filter((v) => v.status === 'paused').length,
      badgeTone: 'danger',
    },
    { key: 'capture', label: t('tabCapture'), icon: Camera },
    {
      key: 'remediation',
      label: t('tabRemediation'),
      icon: Wrench,
      badge: openIssueCount + pendingExemptionCount,
      badgeTone: openIssueCount > 0 ? 'danger' : 'neutral',
    },
    { key: 'board', label: t('tabBoard'), icon: BarChart3 },
  ]

  const hasFilters = Boolean(searchQ || regionFilter || statusFilter)

  return (
    <div className="flex h-full min-h-0 flex-col bg-transparent text-[var(--text)]">
      {!hosted ? <Toaster position="top-center" theme={theme} richColors /> : null}

      {/* Top Header (transparent, capsule-aligned, no user avatar or theme switcher) */}
      <header className="pg-app-header">
        <div className="flex min-w-0 items-center gap-2.5">
          {/* Flat solid-color 28x28 brand mark */}
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0F766E]">
            <svg viewBox="0 0 24 24" className="h-4 w-4 text-white" fill="none">
              <rect
                x="3.5"
                y="3.5"
                width="17"
                height="17"
                rx="2.5"
                stroke="currentColor"
                strokeWidth="2"
              />
              <line
                x1="4.5"
                y1="12"
                x2="19.5"
                y2="12"
                stroke="currentColor"
                strokeWidth="1.8"
              />
              <rect x="6.5" y="6.5" width="3.2" height="3.8" rx="0.8" fill="currentColor" />
              <rect x="11" y="6.5" width="3.2" height="3.8" rx="0.8" fill="currentColor" />
              <path
                d="M13 16.2L15 18L18.2 14.5"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <span className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
            {t('appTitle')}
          </span>
        </div>

        {/* Desktop segmented tabs with exact concentric radius rounded-[12px] p-0.5 / rounded-[10px] h-[28px] */}
        <nav
          className="hidden items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none md:inline-flex"
          aria-label="Workspace sections"
        >
          {tabs.map((tb) => {
            const Icon = tb.icon
            const active = tab === tb.key
            return (
              <button
                key={tb.key}
                type="button"
                onClick={() => {
                  setTab(tb.key)
                  setStatusFilter('')
                }}
                className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="leading-none">{tb.label}</span>
                {tb.badge ? (
                  <CountBadge count={tb.badge} tone={tb.badgeTone} />
                ) : null}
              </button>
            )
          })}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setStoreDrawerOpen(true)}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text-2)] transition-colors pg-hover-block hover:text-[var(--text)]"
          >
            <Building2 className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden leading-none sm:inline">
              {t('storesAndFixtures')}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setNewPlanOpen(true)}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors pg-hover-primary"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="leading-none">{t('newPlan')}</span>
          </button>
        </div>
      </header>

      {/* Mobile primary tabs bar */}
      <div className="pg-no-scrollbar shrink-0 overflow-x-auto bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          {tabs.map((tb) => {
            const active = tab === tb.key
            return (
              <button
                key={tb.key}
                type="button"
                onClick={() => {
                  setTab(tb.key)
                  setStatusFilter('')
                }}
                className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <span className="leading-none">{tb.label}</span>
                {tb.badge ? (
                  <CountBadge count={tb.badge} tone={tb.badgeTone} />
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main full-width scrollable canvas */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {authError ? (
          <div className="rounded-2xl bg-[var(--block)] p-6 text-center">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-[var(--warning-soft)] text-[var(--warning-text)]">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <p className="mt-3 text-sm font-medium text-[var(--text)]">
              {authError}
            </p>
            <p className="mt-1 text-xs text-[var(--text-3)]">
              {t('standaloneNotice')}
            </p>
          </div>
        ) : !hasLoaded && loading ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-24 animate-pulse rounded-2xl bg-[var(--block)]"
                />
              ))}
            </div>
            <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
          </div>
        ) : (
          <div className="space-y-4">
            {/* Shared filter toolbar */}
            {tab !== 'board' ? (
              <div className="flex flex-col gap-2 md:flex-row md:items-center">
                <div className="relative min-w-0 flex-1 md:max-w-sm">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                  <input
                    ref={searchInputRef}
                    className="pg-input with-icon"
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    placeholder={t('searchPlaceholder')}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <AppSelect
                    variant="pill"
                    value={regionFilter}
                    onValueChange={setRegionFilter}
                    options={[
                      { value: '', label: t('allRegions') },
                      { value: 'east-china', label: '华东区' },
                      { value: 'south-china', label: '华南区' },
                    ]}
                  />
                  {tab === 'plans' ? (
                    <AppSelect
                      variant="pill"
                      value={statusFilter}
                      onValueChange={setStatusFilter}
                      options={[
                        { value: '', label: t('allStatuses') },
                        { value: 'active', label: t('statusActive') },
                        { value: 'draft', label: t('statusDraft') },
                        { value: 'in_review', label: t('statusInReview') },
                        { value: 'withdrawn', label: t('statusWithdrawn') },
                      ]}
                    />
                  ) : null}
                  {tab === 'tasks' ? (
                    <AppSelect
                      variant="pill"
                      value={statusFilter}
                      onValueChange={setStatusFilter}
                      options={[
                        { value: '', label: t('allStatuses') },
                        { value: 'assigned', label: t('statusAssigned') },
                        { value: 'in_progress', label: t('statusInProgress') },
                        { value: 'submitted', label: t('statusSubmitted') },
                        { value: 'completed', label: t('statusCompleted') },
                        { value: 'paused', label: t('statusPaused') },
                      ]}
                    />
                  ) : null}
                  {hasFilters ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQ('')
                        setRegionFilter('')
                        setStatusFilter('')
                      }}
                      className="inline-flex h-10 md:h-8 items-center rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text-2)] pg-hover-fill"
                    >
                      {t('resetFilters')}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void loadAll(true)}
                    className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] pg-hover-block hover:text-[var(--text)]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>{t('refresh')}</span>
                  </button>
                </div>
              </div>
            ) : null}

            {/* TAB 1: Planograms (陈列方案) */}
            {tab === 'plans' ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs text-[var(--text-2)]">
                    共 {filteredPlans.length} 个陈列方案版本 · 点击任意方案打开本地 SVG 货架图、容量校验与门店分配
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleExport('planogram_book')}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] pg-hover-block hover:text-[var(--text)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>导出陈列册 CSV</span>
                  </button>
                </div>

                {/* Desktop Table */}
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-[13px]">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-xs text-[var(--text-3)]">
                          <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">方案编码 / 名称</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">版本</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">店型</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">槽位 / 必查</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">尺寸核验</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">状态</th>
                          <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">操作</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {filteredPlans.map((p) => {
                          const sm = planStatusMeta(p.status)
                          return (
                            <tr
                              key={p.id}
                              onClick={() => setEditingPlanId(p.id)}
                              className="cursor-pointer transition-colors pg-hover-block"
                            >
                              <td className="py-3 pl-4 pr-3">
                                <div className="font-semibold text-[var(--text)]">
                                  {p.code} · {p.name}
                                </div>
                                <div className="text-xs text-[var(--text-3)]">
                                  作者：{p.author_name || '—'}
                                  {p.effective_from ? ` · ${p.effective_from.slice(0, 10)} ~ ${p.effective_to.slice(0, 10)}` : ''}
                                </div>
                              </td>
                              <td className="px-3 py-3 font-semibold tabular-nums whitespace-nowrap">
                                v{p.version_no}
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap text-[var(--text-2)]">
                                {p.store_type}
                              </td>
                              <td className="px-3 py-3 tabular-nums whitespace-nowrap text-[var(--text-2)]">
                                {p.placement_count} / {p.required_count}
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap">
                                <StatusPill
                                  label={
                                    p.dimension_verified
                                      ? t('dimensionVerified')
                                      : t('dimensionUnverified')
                                  }
                                  tone={p.dimension_verified ? 'brand' : 'warning'}
                                />
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap">
                                <StatusPill label={sm.label} tone={sm.tone} />
                              </td>
                              <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setEditingPlanId(p.id)
                                  }}
                                  className="inline-flex h-7 items-center rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] pg-hover-fill"
                                >
                                  货架图与分配
                                </button>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Mobile Cards */}
                <div className="space-y-2.5 md:hidden">
                  {filteredPlans.map((p) => {
                    const sm = planStatusMeta(p.status)
                    return (
                      <div
                        key={p.id}
                        onClick={() => setEditingPlanId(p.id)}
                        className="pg-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-[var(--text)]">
                              {p.code} v{p.version_no}
                            </div>
                            <div className="truncate text-xs text-[var(--text-2)]">
                              {p.name}
                            </div>
                          </div>
                          <StatusPill label={sm.label} tone={sm.tone} />
                        </div>
                        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                          <span>{p.store_type}</span>
                          <span className="tabular-nums">
                            {p.placement_count} 槽 / {p.required_count} 必查
                          </span>
                          <StatusPill
                            label={
                              p.dimension_verified
                                ? t('dimensionVerified')
                                : t('dimensionUnverified')
                            }
                            tone={p.dimension_verified ? 'brand' : 'warning'}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            ) : null}

            {/* TAB 2: Store Tasks (门店任务) */}
            {tab === 'tasks' ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs text-[var(--text-2)]">
                    共 {filteredVisits.length} 个巡店任务 · 原始合规率与整改后合规率永久分列展示
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleExport('visit_report_zip')}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] pg-hover-block hover:text-[var(--text)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>导出巡店报告 ZIP</span>
                  </button>
                </div>

                {/* Desktop Table */}
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-[13px]">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-xs text-[var(--text-3)]">
                          <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">门店 / 货架</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">冻结陈列版</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">执行 / 督导</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">原始合规率</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">整改后合规率</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">状态</th>
                          <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">操作</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {filteredVisits.map((v) => {
                          const sm = visitStatusMeta(v.status)
                          return (
                            <tr
                              key={v.id}
                              onClick={() => setCaptureVisitId(v.id)}
                              className="cursor-pointer transition-colors pg-hover-block"
                            >
                              <td className="py-3 pl-4 pr-3">
                                <div className="font-semibold text-[var(--text)]">
                                  {v.store_name} · {v.fixture_code}
                                </div>
                                <div className="text-xs text-[var(--text-3)]">
                                  {v.region_name} · 截止 {v.due_at.slice(0, 10)}
                                </div>
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap text-[var(--text-2)]">
                                {v.plan_code} v{v.plan_version_no}
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap text-xs text-[var(--text-2)]">
                                {v.executor_name || '—'} / {v.reviewer_name || '—'}
                              </td>
                              <td className="px-3 py-3 tabular-nums whitespace-nowrap">
                                <span className="font-semibold text-[var(--text)]">
                                  {v.raw_applicable_slots > 0
                                    ? `${v.raw_compliance_pct.toFixed(2)}%`
                                    : '—'}
                                </span>
                                {v.raw_applicable_slots > 0 ? (
                                  <span className="ml-1.5 text-xs text-[var(--text-3)]">
                                    ({v.raw_passed_slots}/{v.raw_applicable_slots})
                                  </span>
                                ) : null}
                              </td>
                              <td className="px-3 py-3 tabular-nums whitespace-nowrap">
                                <span className="font-semibold text-[var(--primary-text)]">
                                  {v.raw_applicable_slots > 0
                                    ? `${v.post_fix_compliance_pct.toFixed(2)}%`
                                    : '—'}
                                </span>
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap">
                                <StatusPill label={sm.label} tone={sm.tone} />
                              </td>
                              <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                                {v.status === 'assigned' ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      void handleStartVisit(v)
                                    }}
                                    className="inline-flex h-7 items-center rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white pg-hover-primary"
                                  >
                                    {t('startVisit')}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setCaptureVisitId(v.id)
                                    }}
                                    className="inline-flex h-7 items-center rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] pg-hover-fill"
                                  >
                                    {v.status === 'paused' ? t('reassignVisit') : t('openCapture')}
                                  </button>
                                )}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Mobile Cards */}
                <div className="space-y-2.5 md:hidden">
                  {filteredVisits.map((v) => {
                    const sm = visitStatusMeta(v.status)
                    return (
                      <div
                        key={v.id}
                        onClick={() => setCaptureVisitId(v.id)}
                        className="pg-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-[var(--text)]">
                              {v.store_name} · {v.fixture_code}
                            </div>
                            <div className="text-xs text-[var(--text-3)]">
                              {v.plan_code} v{v.plan_version_no}
                            </div>
                          </div>
                          <StatusPill label={sm.label} tone={sm.tone} />
                        </div>
                        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)] tabular-nums">
                          <span>
                            原始：
                            {v.raw_applicable_slots > 0
                              ? `${v.raw_compliance_pct.toFixed(2)}%`
                              : '—'}
                          </span>
                          <span className="text-[var(--primary-text)]">
                            整改后：
                            {v.raw_applicable_slots > 0
                              ? `${v.post_fix_compliance_pct.toFixed(2)}%`
                              : '—'}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            ) : null}

            {/* TAB 3: Visit Capture & Local Offline Queue (巡店拍照) */}
            {tab === 'capture' ? (
              <div className="space-y-4">
                {/* Offline queue card */}
                <div className="rounded-2xl bg-[var(--block)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CloudOff className="h-4 w-4 text-[var(--info-text)]" />
                      <span className="text-sm font-semibold text-[var(--text)]">
                        {t('offlineQueueTitle')}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-[var(--text-2)] tabular-nums">
                      <span>
                        已占用 {(offlineBytes / 1024).toFixed(1)} KB / 100 MB
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (!me) return
                          clearSyncedOfflineDrafts(me.user.id)
                          setOfflineDrafts(loadOfflineDrafts(me.user.id))
                          void showToast('success', '已清理已同步的本机草稿缓存')
                        }}
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] pg-hover-fill"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>{t('clearSyncedCache')}</span>
                      </button>
                    </div>
                  </div>
                  {offlineList.length === 0 ? (
                    <p className="mt-2 text-xs text-[var(--text-3)]">
                      当前账号本机无待传草稿。进入下方任意巡店任务拍照或点击「暂存本机草稿」即可在弱网环境下离线保存。
                    </p>
                  ) : (
                    <div className="mt-3 divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                      {offlineList.map((d) => (
                        <div
                          key={d.visit_id}
                          onClick={() => setCaptureVisitId(d.visit_id)}
                          className="flex cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-xs pg-hover-block"
                        >
                          <div>
                            <span className="font-semibold text-[var(--text)]">
                              任务 {d.visit_id}
                            </span>
                            <span className="ml-2 text-[var(--text-3)]">
                              {d.checks.length} 个槽位 · {d.saved_at.slice(0, 19).replace('T', ' ')}
                            </span>
                            {d.conflict_message ? (
                              <div className="mt-0.5 text-[var(--danger-text)]">
                                409 冲突：{d.conflict_message}
                              </div>
                            ) : null}
                          </div>
                          <StatusPill
                            label={d.synced ? '已同步' : '未同步'}
                            tone={d.synced ? 'brand' : 'warning'}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Ready-to-capture visit cards */}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {filteredVisits.map((v) => {
                    const sm = visitStatusMeta(v.status)
                    return (
                      <div
                        key={v.id}
                        onClick={() => setCaptureVisitId(v.id)}
                        className="pg-card-hover flex cursor-pointer flex-col justify-between rounded-2xl bg-[var(--block)] p-4"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold text-[var(--text)]">
                                {v.store_name}
                              </div>
                              <div className="mt-0.5 text-xs text-[var(--text-2)]">
                                {v.fixture_code} · {v.plan_code} v{v.plan_version_no}
                              </div>
                            </div>
                            <StatusPill label={sm.label} tone={sm.tone} />
                          </div>
                          {v.pause_reason ? (
                            <div className="mt-2 rounded-lg bg-[var(--danger-soft)] px-2.5 py-1.5 text-[11px] text-[var(--danger-text)]">
                              {v.pause_reason}
                            </div>
                          ) : null}
                        </div>
                        <div className="mt-4 flex items-center justify-between text-xs text-[var(--text-3)]">
                          <span>执行人：{v.executor_name || '—'}</span>
                          <span className="font-medium text-[var(--primary-text)]">
                            {t('openCapture')} →
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            ) : null}

            {/* TAB 4: Remediation & Verification (整改复验) */}
            {tab === 'remediation' ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs text-[var(--text-2)]">
                    整改问题 {filteredIssues.length} 项 · 总部待审豁免 {pendingExemptionCount} 项
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleExport('issue_list_csv')}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] pg-hover-block hover:text-[var(--text)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>导出问题清单 CSV</span>
                  </button>
                </div>

                {/* Pending HQ Exemptions */}
                {exemptions.length > 0 ? (
                  <div className="rounded-2xl bg-[var(--block)] p-4">
                    <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                      <ShieldCheck className="h-4 w-4 text-[var(--primary-text)]" />
                      <span>不适用槽位豁免审批（仅总部批准才剔除适用分母，保留豁免前原基线）</span>
                    </div>
                    <div className="divide-y divide-[var(--separator)]">
                      {exemptions.map((ex) => (
                        <div
                          key={ex.id}
                          className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 text-xs">
                            <div className="font-semibold text-[var(--text)]">
                              {ex.store_name || ex.visit_id} · 槽位 {ex.slot_key}
                            </div>
                            <div className="mt-0.5 text-[var(--text-2)]">
                              申请人：{ex.requester_name} · 理由：{ex.reason}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {ex.status === 'pending' && me?.user.is_admin ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleReviewExemption(ex, 'reject')}
                                  className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] pg-hover-fill"
                                >
                                  {t('rejectExemption')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleReviewExemption(ex, 'approve')}
                                  className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white pg-hover-primary"
                                >
                                  {t('approveExemption')}
                                </button>
                              </>
                            ) : (
                              <StatusPill
                                label={
                                  ex.status === 'approved'
                                    ? '总部已批准'
                                    : ex.status === 'rejected'
                                      ? '已驳回'
                                      : '待总部审批'
                                }
                                tone={
                                  ex.status === 'approved'
                                    ? 'brand'
                                    : ex.status === 'rejected'
                                      ? 'danger'
                                      : 'warning'
                                }
                              />
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {/* Display Issues Table (Desktop) */}
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-[13px]">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-xs text-[var(--text-3)]">
                          <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">门店 / 槽位 / 商品</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">缺陷原因</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">责任人 / 提交人</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">截止日</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">状态</th>
                          <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">操作</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {filteredIssues.map((iss) => {
                          const sm = issueStatusMeta(iss.status)
                          return (
                            <tr
                              key={iss.id}
                              onClick={() => setActiveIssue(iss)}
                              className="cursor-pointer transition-colors pg-hover-block"
                            >
                              <td className="py-3 pl-4 pr-3">
                                <div className="font-semibold text-[var(--text)]">
                                  {iss.store_name} · {iss.fixture_code} / {iss.slot_key}
                                </div>
                                <div className="text-xs text-[var(--text-3)]">
                                  {iss.item_name}
                                </div>
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap">
                                <StatusPill label={reasonLabel(iss.reason)} tone="warning" />
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap text-xs text-[var(--text-2)]">
                                {iss.owner_name || '—'} / {iss.fix_submitter_name || '待补图'}
                              </td>
                              <td className="px-3 py-3 tabular-nums whitespace-nowrap text-xs text-[var(--text-2)]">
                                {iss.due_at.slice(0, 10)}
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap">
                                <StatusPill label={sm.label} tone={sm.tone} />
                              </td>
                              <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setActiveIssue(iss)
                                  }}
                                  className="inline-flex h-7 items-center rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] pg-hover-fill"
                                >
                                  {iss.status === 'pending_verify'
                                    ? '对比与复验'
                                    : iss.status === 'verified'
                                      ? '查看记录'
                                      : '提交整改'}
                                </button>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Mobile Issue Cards */}
                <div className="space-y-2.5 md:hidden">
                  {filteredIssues.map((iss) => {
                    const sm = issueStatusMeta(iss.status)
                    return (
                      <div
                        key={iss.id}
                        onClick={() => setActiveIssue(iss)}
                        className="pg-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-[var(--text)]">
                              {iss.store_name} · {iss.slot_key}
                            </div>
                            <div className="truncate text-xs text-[var(--text-2)]">
                              {iss.item_name}
                            </div>
                          </div>
                          <StatusPill label={sm.label} tone={sm.tone} />
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                          <span>{reasonLabel(iss.reason)}</span>
                          <span className="tabular-nums">截止 {iss.due_at.slice(0, 10)}</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            ) : null}

            {/* TAB 5: Regional Board (区域看板) */}
            {tab === 'board' && metrics ? (
              <div className="space-y-4">
                {/* KPI Grid: Raw vs Post-Fix strictly separated */}
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <div className="pg-card-hover rounded-2xl bg-[var(--block)] p-4">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('rawCompliance')}
                    </div>
                    <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--text)]">
                      {metrics.applicable_slots > 0
                        ? `${metrics.raw_compliance_pct.toFixed(2)}%`
                        : '—'}
                    </div>
                    <div className="mt-1 text-xs tabular-nums text-[var(--text-2)]">
                      首次巡店通过 {metrics.raw_passed_slots} / 适用 {metrics.applicable_slots} 槽
                    </div>
                  </div>
                  <div className="pg-card-hover rounded-2xl bg-[var(--block)] p-4">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('postFixCompliance')}
                    </div>
                    <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--primary-text)]">
                      {metrics.applicable_slots > 0
                        ? `${metrics.post_fix_compliance_pct.toFixed(2)}%`
                        : '—'}
                    </div>
                    <div className="mt-1 text-xs tabular-nums text-[var(--text-2)]">
                      独立复验后通过 {metrics.post_fix_passed_slots} / {metrics.applicable_slots} 槽
                    </div>
                  </div>
                  <div className="pg-card-hover rounded-2xl bg-[var(--block)] p-4">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('unverifiedSlots')} / {t('missingMustHave')}
                    </div>
                    <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--warning-text)]">
                      {metrics.unverified_slots} / {metrics.missing_must_have_slots}
                    </div>
                    <div className="mt-1 text-xs text-[var(--text-2)]">
                      缺图槽位不计合格，单独追踪
                    </div>
                  </div>
                  <div className="pg-card-hover rounded-2xl bg-[var(--block)] p-4">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('incompleteVisits')} / {t('pausedVisits')}
                    </div>
                    <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--info-text)]">
                      {metrics.incomplete_visits} / {metrics.paused_visits}
                    </div>
                    <div className="mt-1 text-xs text-[var(--text-2)]">
                      未到店/暂停任务另列，不混入分母
                    </div>
                  </div>
                </div>

                {/* Store breakdown table */}
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="flex items-center justify-between border-b border-[var(--separator)] px-4 py-3">
                    <div className="text-sm font-semibold text-[var(--text)]">
                      门店合规率双口径排行（区域范围受控）
                    </div>
                    <AppSelect
                      variant="pill"
                      value={regionFilter}
                      onValueChange={setRegionFilter}
                      options={[
                        { value: '', label: t('allRegions') },
                        { value: 'east-china', label: '华东区' },
                        { value: 'south-china', label: '华南区' },
                      ]}
                    />
                  </div>
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-[13px]">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-xs text-[var(--text-3)]">
                          <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">门店</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">区域</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">已提交 / 未完成 / 暂停</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">原始合规率</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">整改后合规率</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">不可核验</th>
                          <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">未闭环问题</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {metrics.stores.map((row) => (
                          <tr key={row.store_id} className="pg-hover-block">
                            <td className="py-3 pl-4 pr-3">
                              <div className="font-semibold text-[var(--text)]">
                                {row.store_name}
                              </div>
                              <div className="text-xs text-[var(--text-3)]">
                                {row.store_code}
                              </div>
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap text-[var(--text-2)]">
                              {row.region_name}
                            </td>
                            <td className="px-3 py-3 tabular-nums whitespace-nowrap text-[var(--text-2)]">
                              {row.submitted_visits} / {row.incomplete_visits} / {row.paused_visits}
                            </td>
                            <td className="px-3 py-3 font-semibold tabular-nums whitespace-nowrap text-[var(--text)]">
                              {row.applicable_slots > 0
                                ? `${row.raw_compliance_pct.toFixed(2)}%`
                                : '—'}
                            </td>
                            <td className="px-3 py-3 font-semibold tabular-nums whitespace-nowrap text-[var(--primary-text)]">
                              {row.applicable_slots > 0
                                ? `${row.post_fix_compliance_pct.toFixed(2)}%`
                                : '—'}
                            </td>
                            <td className="px-3 py-3 tabular-nums whitespace-nowrap text-[var(--warning-text)]">
                              {row.unverified_slots}
                            </td>
                            <td className="py-3 pl-3 pr-4 text-right tabular-nums whitespace-nowrap">
                              {row.open_issues > 0 ? (
                                <CountBadge count={row.open_issues} tone="danger" />
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs text-[var(--primary-text)]">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>0</span>
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </main>

      {/* Independent <Suspense> boundary per React.lazy drawer */}
      <Suspense fallback={null}>
        <StoreFixtureDrawer
          open={storeDrawerOpen}
          onClose={() => setStoreDrawerOpen(false)}
          stores={stores}
          items={items}
          onChanged={() => void loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <NewPlanDrawer
          open={newPlanOpen}
          stores={stores}
          onClose={() => setNewPlanOpen(false)}
          onCreated={(planId) => {
            setNewPlanOpen(false)
            void loadAll(true)
            setEditingPlanId(planId)
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <PlanEditorDrawer
          open={editingPlanId !== null}
          planId={editingPlanId}
          stores={stores}
          items={items}
          onClose={() => setEditingPlanId(null)}
          onChanged={() => void loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <VisitCaptureDrawer
          open={captureVisitId !== null}
          visitId={captureVisitId}
          userId={me?.user.id || 0}
          activePlans={activePlans}
          items={items}
          onClose={() => {
            setCaptureVisitId(null)
            if (me) setOfflineDrafts(loadOfflineDrafts(me.user.id))
          }}
          onChanged={() => void loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <IssueVerifyDrawer
          open={activeIssue !== null}
          issue={activeIssue}
          currentUserId={me?.user.id || 0}
          onClose={() => setActiveIssue(null)}
          onChanged={() => void loadAll(true)}
        />
      </Suspense>
    </div>
  )
}
