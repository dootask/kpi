import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  MapPin,
  Plus,
  Search,
  Stamp,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  DocTypeTag,
  ModeBadge,
  OverdueBadge,
  ProofStatusBadge,
  RequestStatusBadge,
  UsageNoBadge,
  UserChip,
} from '@/components/SealBadges'
import {
  createExportApi,
  fetchMe,
  fetchRequests,
  fetchSeals,
} from '@/lib/api'
import {
  ALL_DOC_TYPES,
  formatDateTimeShort,
  formatMoney,
  todayIsoDate,
} from '@/lib/domain'
import {
  downloadDooTaskFile,
  getAppTokenSafe,
  seedUserProfiles,
  showToast,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  DashboardKpi,
  MeResponse,
  SealRecord,
  SealRequestRecord,
} from '@/lib/types'

// 按需懒加载非首屏页签、详情抽屉与申请弹窗，优化冷启动 bundle
const RequestDetailDrawer = lazy(() =>
  import('@/components/RequestDetailDrawer').then((m) => ({
    default: m.RequestDetailDrawer,
  })),
)
const RequestFormModal = lazy(() =>
  import('@/components/RequestFormModal').then((m) => ({
    default: m.RequestFormModal,
  })),
)
const OutingsView = lazy(() =>
  import('@/components/OutingsView').then((m) => ({ default: m.OutingsView })),
)
const SealsView = lazy(() =>
  import('@/components/SealsView').then((m) => ({ default: m.SealsView })),
)
const AuditSettingsView = lazy(() =>
  import('@/components/AuditSettingsView').then((m) => ({
    default: m.AuditSettingsView,
  })),
)

type ActiveTab = 'requests' | 'outings' | 'seals' | 'audit'
type KpiFocus = 'none' | 'to_approve' | 'approved' | 'checked_out' | 'archived'

const EMPTY_KPI: DashboardKpi = {
  pendingMyApprovalCount: 0,
  pendingStampCount: 0,
  checkedOutCount: 0,
  overdueOutingCount: 0,
  pendingProofCount: 0,
  monthArchivedCount: 0,
  totalRequests: 0,
  totalSeals: 0,
  inStockSeals: 0,
  disabledSeals: 0,
  badgeCount: 0,
}

export function SealsWorkbench() {
  const { t } = useLocale()

  const [tab, setTab] = useState<ActiveTab>('requests')
  const [me, setMe] = useState<MeResponse | null>(null)
  const [seals, setSeals] = useState<Array<SealRecord>>([])
  const [requests, setRequests] = useState<Array<SealRequestRecord>>([])
  const [kpi, setKpi] = useState<DashboardKpi>(EMPTY_KPI)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)

  // Filters
  const [scope, setScope] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [modeFilter, setModeFilter] = useState('all')
  const [docTypeFilter, setDocTypeFilter] = useState('all')
  const [keyword, setKeyword] = useState('')

  // Lazy-mounted drawer & form modal (kept mounted after first open to preserve exit animation)
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(
    null,
  )
  const [drawerMounted, setDrawerMounted] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [formMounted, setFormMounted] = useState(false)
  const [initialSealId, setInitialSealId] = useState<string | null>(null)
  const [highlightedSealId, setHighlightedSealId] = useState<string | null>(
    null,
  )

  const clearHighlightedSeal = useCallback(() => {
    setHighlightedSealId(null)
  }, [])

  const openDetailDrawer = useCallback((id: string) => {
    setDrawerMounted(true)
    setSelectedRequestId(id)
  }, [])

  const openRequestForm = useCallback((sealId: string | null = null) => {
    setFormMounted(true)
    setInitialSealId(sealId)
    setFormOpen(true)
  }, [])

  // Deep-link params (?requestId=...&sealId=...&tab=...)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    const deepId =
      url.searchParams.get('requestId') || url.searchParams.get('request_id')
    const deepSealId =
      url.searchParams.get('sealId') || url.searchParams.get('seal_id')
    const deepTab = url.searchParams.get('tab')
    let changed = false
    if (deepId) {
      openDetailDrawer(deepId)
      url.searchParams.delete('requestId')
      url.searchParams.delete('request_id')
      changed = true
    }
    if (deepSealId) {
      setTab('seals')
      setHighlightedSealId(deepSealId)
      url.searchParams.delete('sealId')
      url.searchParams.delete('seal_id')
      changed = true
    }
    if (
      deepTab === 'requests' ||
      deepTab === 'outings' ||
      deepTab === 'seals' ||
      deepTab === 'audit'
    ) {
      setTab(deepTab)
      url.searchParams.delete('tab')
      changed = true
    }
    if (changed) {
      window.history.replaceState({}, '', url.pathname + url.search + url.hash)
    }
  }, [openDetailDrawer])

  const reqSeqRef = useRef(0)

  // First-screen parallel bootstrap: single-flight getAppToken() -> Promise.all(/api/me, /api/requests, /api/seals)
  useEffect(() => {
    let cancelled = false
    const reqSeq = ++reqSeqRef.current
    async function bootstrap() {
      const token = await getAppTokenSafe()
      if (cancelled) return
      const [meRes, reqRes, sealsRes] = await Promise.all([
        fetchMe({ token }).catch(() => null),
        fetchRequests(
          {
            scope: 'all',
            status: 'all',
            mode: 'all',
            docType: 'all',
            keyword: '',
          },
          { token },
        ).catch((err: Error) => ({ __error: err }) as const),
        fetchSeals({ token }).catch(() => ({ items: [] })),
      ])
      if (cancelled) return
      if (meRes) {
        setMe(meRes)
        if (meRes.user?.userid > 0) {
          seedUserProfiles([meRes.user])
        }
      }
      setSeals(sealsRes.items ?? [])
      if (reqSeq !== reqSeqRef.current) return
      if ('__error' in reqRes) {
        setHasLoaded(true)
        await showToast('error', reqRes.__error.message)
      } else {
        setRequests(reqRes.items ?? [])
        setKpi(reqRes.kpi ?? EMPTY_KPI)
        setHasLoaded(true)
      }
    }
    void bootstrap()
    return () => {
      cancelled = true
    }
  }, [])

  // SWR silent refresh on filter/mutation (never flashes skeleton after initial load)
  const loadRequests = useCallback(async () => {
    const reqSeq = ++reqSeqRef.current
    try {
      const [reqRes, sealsRes] = await Promise.all([
        fetchRequests({
          scope,
          status: statusFilter,
          mode: modeFilter,
          docType: docTypeFilter,
          keyword,
        }),
        fetchSeals().catch(() => null),
      ])
      if (reqSeq !== reqSeqRef.current) return
      setRequests(reqRes.items ?? [])
      setKpi(reqRes.kpi ?? EMPTY_KPI)
      if (sealsRes) setSeals(sealsRes.items ?? [])
      setHasLoaded(true)
    } catch (err) {
      if (reqSeq !== reqSeqRef.current) return
      setHasLoaded(true)
      await showToast('error', (err as Error).message)
    }
  }, [scope, statusFilter, modeFilter, docTypeFilter, keyword])

  const skipFirstRef = useRef(true)
  useEffect(() => {
    if (skipFirstRef.current) {
      skipFirstRef.current = false
      return
    }
    void loadRequests()
  }, [loadRequests, refreshKey])

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1)
    void fetchMe()
      .then((m) => setMe(m))
      .catch(() => {})
  }, [])

  const kpiFocus: KpiFocus =
    scope === 'to_approve'
      ? 'to_approve'
      : statusFilter === 'approved'
        ? 'approved'
        : statusFilter === 'checked_out'
          ? 'checked_out'
          : statusFilter === 'archived'
            ? 'archived'
            : 'none'

  function handleKpiClick(kind: KpiFocus) {
    if (kpiFocus === kind) {
      setScope('all')
      setStatusFilter('all')
      return
    }
    if (kind === 'to_approve') {
      setScope('to_approve')
      setStatusFilter('all')
    } else if (kind === 'approved') {
      setScope('all')
      setStatusFilter('approved')
    } else if (kind === 'checked_out') {
      setScope('all')
      setStatusFilter('checked_out')
    } else if (kind === 'archived') {
      setScope('all')
      setStatusFilter('archived')
    }
  }

  function resetFilters() {
    setScope('all')
    setStatusFilter('all')
    setModeFilter('all')
    setDocTypeFilter('all')
    setKeyword('')
  }

  const hasFilters =
    scope !== 'all' ||
    statusFilter !== 'all' ||
    modeFilter !== 'all' ||
    docTypeFilter !== 'all' ||
    keyword.trim() !== ''

  // Dynamic import SheetJS xlsx -> build dual-sheet workbook -> POST /api/exports 60s one-time link
  async function handleExportXlsx() {
    setExporting(true)
    try {
      const [reqRes, sealsRes, { buildSealsXlsxBase64 }] = await Promise.all([
        fetchRequests({
          scope,
          status: statusFilter,
          mode: modeFilter,
          docType: docTypeFilter,
          keyword,
        }),
        fetchSeals(),
        import('@/lib/export'),
      ])
      const reqList = reqRes.items ?? []
      const sealList = sealsRes.items ?? []
      const contentBase64 = await buildSealsXlsxBase64(reqList, sealList)
      const filename = `seals-compliance-ledger-${todayIsoDate()}.xlsx`
      const signed = await createExportApi({
        filename,
        contentBase64,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      await downloadDooTaskFile(signed.url, signed.filename)
      await showToast(
        'success',
        `已导出 ${reqList.length} 条用印流水与 ${sealList.length} 枚印章汇总 (.xlsx)`,
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setExporting(false)
    }
  }

  const tabs: Array<{
    id: ActiveTab
    label: string
    badge?: number
    dangerBadge?: boolean
  }> = [
    {
      id: 'requests',
      label: t('tabRequests'),
      badge: kpi.pendingMyApprovalCount + kpi.pendingStampCount,
    },
    {
      id: 'outings',
      label: t('tabOutings'),
      badge:
        kpi.overdueOutingCount > 0
          ? kpi.overdueOutingCount
          : kpi.checkedOutCount,
      dangerBadge: kpi.overdueOutingCount > 0,
    },
    { id: 'seals', label: t('tabSeals') },
    { id: 'audit', label: t('tabAudit') },
  ]

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--canvas)]">
      {/* 通透无底边沉浸式顶栏（28x28 #84c56a 图标盒） */}
      <header className="sl-app-header">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white" style={{ backgroundColor: '#D65454' }}>
              <Stamp className="h-4 w-4" />
            </span>
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
              {t('appTitle')}
            </h1>
          </div>

          {/* 桌面端统一分段胶囊轨 */}
          <nav className="hidden items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 select-none md:inline-flex">
            {tabs.map((item) => {
              const active = tab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex h-[28px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-[13px] transition-all duration-150 ${
                    active
                      ? 'bg-[var(--segment)] font-semibold text-foreground shadow-[var(--segment-shadow)]'
                      : 'font-medium text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span className="leading-none">{item.label}</span>
                  {(item.badge ?? 0) > 0 && (
                    <span
                      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                        item.dangerBadge
                          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                          : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      }`}
                    >
                      <span>{item.badge}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        {/* 右侧操作：移动端隐藏次要导出按钮，主按钮精简文案 */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportXlsx()}
            className="hidden h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] transition sl-hover-block disabled:opacity-50 md:inline-flex"
          >
            <Download className="h-3.5 w-3.5 text-[var(--primary-text)]" />
            <span className="leading-none">{exporting ? t('exporting') : t('exportExcel')}</span>
          </button>

          <button
            type="button"
            onClick={() => openRequestForm(null)}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1 rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition sl-hover-primary"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden leading-none sm:inline">{t('newRequest')}</span>
            <span className="leading-none sm:hidden">{t('newRequestShort')}</span>
          </button>
        </div>
      </header>

      {/* 移动端一级页签（通透无底边，0 溢出，px-4 pt-0 pb-3 md:hidden） */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="sl-no-scrollbar flex items-center justify-between gap-0.5 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          {tabs.map((item) => {
            const active = tab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex h-[28px] flex-auto shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-[10px] px-1.5 text-xs transition-all duration-150 ${
                  active
                    ? 'bg-[var(--segment)] font-semibold text-foreground shadow-[var(--segment-shadow)]'
                    : 'font-medium text-muted-foreground'
                }`}
              >
                <span className="leading-none">{item.label}</span>
                {(item.badge ?? 0) > 0 && (
                  <span
                    className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                      item.dangerBadge
                        ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                        : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    }`}
                  >
                    <span>{item.badge}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* 主滚动容器：桌面全宽 px-6，headerBottom -> content = 16px (md:pt-4) */}
      <main className="sl-safe-bottom min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 md:px-6 md:pt-4">
        {tab === 'requests' && (
          <div className="space-y-4">
            {/* 4 KPI Cards (独立白卡片 .sl-card-hover + ring-inset 选中态) */}
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
              <button
                type="button"
                onClick={() => handleKpiClick('to_approve')}
                className={`rounded-2xl bg-[var(--block)] p-3.5 text-left transition sl-card-hover ${
                  kpiFocus === 'to_approve'
                    ? 'sl-card-selected ring-2 ring-inset ring-[var(--brand)]'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiPendingApprove')}</span>
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--warning)]" />
                </div>
                <div className="mt-1.5 truncate text-lg font-bold tabular-nums text-[var(--text)] sm:text-xl">
                  {kpi.pendingMyApprovalCount}
                </div>
                <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                  {t('kpiPendingApproveSub', { n: kpi.totalRequests })}
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleKpiClick('approved')}
                className={`rounded-2xl bg-[var(--block)] p-3.5 text-left transition sl-card-hover ${
                  kpiFocus === 'approved'
                    ? 'sl-card-selected ring-2 ring-inset ring-[var(--brand)]'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiPendingStamp')}</span>
                  <Stamp className="h-3.5 w-3.5 shrink-0 text-[var(--info)]" />
                </div>
                <div className="mt-1.5 truncate text-lg font-bold tabular-nums text-[var(--info-text)] sm:text-xl">
                  {kpi.pendingStampCount}
                </div>
                <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                  {t('kpiPendingStampSub', { n: kpi.pendingProofCount })}
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleKpiClick('checked_out')}
                className={`rounded-2xl bg-[var(--block)] p-3.5 text-left transition sl-card-hover ${
                  kpiFocus === 'checked_out'
                    ? kpi.overdueOutingCount > 0
                      ? 'sl-card-selected-danger ring-2 ring-inset ring-[var(--danger)]'
                      : 'sl-card-selected ring-2 ring-inset ring-[var(--brand)]'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiOutingActive')}</span>
                  {kpi.overdueOutingCount > 0 ? (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--danger)]" />
                  ) : (
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--warning)]" />
                  )}
                </div>
                <div
                  className={`mt-1.5 truncate text-lg font-bold tabular-nums sm:text-xl ${
                    kpi.overdueOutingCount > 0
                      ? 'text-[var(--danger-text)]'
                      : 'text-[var(--text)]'
                  }`}
                >
                  {kpi.checkedOutCount}
                </div>
                <div
                  className={`mt-1 truncate text-[11px] ${
                    kpi.overdueOutingCount > 0
                      ? 'font-medium text-[var(--danger-text)]'
                      : 'text-[var(--text-3)]'
                  }`}
                >
                  {kpi.overdueOutingCount > 0
                    ? t('kpiOutingOverdueSub', { n: kpi.overdueOutingCount })
                    : t('kpiOutingOkSub')}
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleKpiClick('archived')}
                className={`rounded-2xl bg-[var(--block)] p-3.5 text-left transition sl-card-hover ${
                  kpiFocus === 'archived'
                    ? 'sl-card-selected ring-2 ring-inset ring-[var(--brand)]'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiMonthArchived')}</span>
                  <Archive className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                </div>
                <div className="mt-1.5 truncate text-lg font-bold tabular-nums text-[var(--primary-text)] sm:text-xl">
                  {kpi.monthArchivedCount}
                </div>
                <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                  {t('kpiMonthArchivedSub', {
                    a: kpi.inStockSeals,
                    b: kpi.totalSeals,
                  })}
                </div>
              </button>
            </div>

            {/* Filter & Search Toolbar (自适应筛选胶囊 AppSelect + gap-2，严禁定宽包裹) */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder={t('searchPlaceholder')}
                  className="sl-input with-icon bg-[var(--block)]"
                />
                {keyword && (
                  <button
                    type="button"
                    onClick={() => setKeyword('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-3)] hover:text-[var(--text)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <AppSelect
                variant="pill"
                value={scope}
                onValueChange={setScope}
                options={[
                  { value: 'all', label: t('scopeAll') },
                  { value: 'mine', label: t('scopeMine') },
                  { value: 'to_approve', label: t('scopeToApprove') },
                  { value: 'to_execute', label: t('scopeToExecute') },
                ]}
              />

              <AppSelect
                variant="pill"
                value={statusFilter}
                onValueChange={setStatusFilter}
                options={[
                  { value: 'all', label: t('status_all') },
                  { value: 'pending', label: t('status_pending') },
                  { value: 'approved', label: t('status_approved') },
                  { value: 'stamped', label: t('status_stamped') },
                  { value: 'checked_out', label: t('status_checked_out') },
                  { value: 'overdue', label: t('status_overdue') },
                  { value: 'archived', label: t('status_archived') },
                  { value: 'rejected', label: t('status_rejected') },
                ]}
              />

              <AppSelect
                variant="pill"
                value={modeFilter}
                onValueChange={setModeFilter}
                options={[
                  { value: 'all', label: t('mode_all') },
                  { value: 'onsite', label: t('mode_onsite') },
                  { value: 'outing', label: t('mode_outing') },
                ]}
              />

              <AppSelect
                variant="pill"
                value={docTypeFilter}
                onValueChange={setDocTypeFilter}
                options={[
                  { value: 'all', label: t('doc_all') },
                  ...ALL_DOC_TYPES.map((dt) => ({
                    value: dt,
                    label: t(`doc_${dt}`),
                  })),
                ]}
              />

              {hasFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex h-10 md:h-8 shrink-0 items-center rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text-2)] sl-hover-fill"
                >
                  {t('resetFilters')}
                </button>
              )}
            </div>

            {/* Requests Ledger List */}
            {!hasLoaded ? (
              <div className="space-y-2.5 rounded-2xl bg-[var(--block)] p-4">
                <div className="h-14 animate-pulse rounded-xl bg-[var(--fill)]" />
                <div className="h-14 animate-pulse rounded-xl bg-[var(--fill)]" />
                <div className="h-14 animate-pulse rounded-xl bg-[var(--fill)]" />
              </div>
            ) : requests.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
                <Stamp className="mx-auto h-9 w-9 text-[var(--text-4)]" />
                <div className="mt-2.5 text-sm font-semibold text-[var(--text-2)]">
                  {t('emptyRequests')}
                </div>
                <div className="mt-1 text-xs text-[var(--text-3)]">
                  {t('emptyRequestsHint')}
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                {requests.map((r) => (
                  <div
                    key={r.id}
                    onClick={() => openDetailDrawer(r.id)}
                    className={`cursor-pointer rounded-2xl bg-[var(--block)] px-4 py-3.5 sl-card-hover ${
                      r.isOverdue
                        ? 'sl-card-selected-danger ring-1 ring-inset ring-[var(--danger)]/45'
                        : ''
                    }`}
                  >
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        {/* Title + Badges */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-[var(--text)]">
                            {r.docTitle}
                          </span>
                          <UsageNoBadge usageNo={r.usageNo} />
                          <RequestStatusBadge status={r.status} />
                          {r.isOverdue && (
                            <OverdueBadge hours={r.overdueHours} />
                          )}
                        </div>

                        {/* Metadata line */}
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--text-2)]">
                          <ModeBadge mode={r.mode} />
                          <DocTypeTag docType={r.docType} />
                          <span className="truncate font-medium text-[var(--text)]">
                            {r.seals
                              .map((s) => `${s.name}(${s.sealCode})`)
                              .join(' + ')}
                          </span>
                          {r.counterparty && (
                            <span className="truncate text-[var(--text-3)]">
                              {r.counterparty}
                            </span>
                          )}
                        </div>

                        {/* Bottom info row */}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)]">
                          <span className="font-mono">{r.requestNo}</span>
                          <UserChip
                            userid={r.applicantId}
                            name={r.applicantName}
                            avatar={r.applicantAvatar}
                            size="xs"
                          />
                          <span>
                            {t('copiesUnit', { n: r.copies })} ·{' '}
                            {t(`method_${r.stampMethod}`)}
                          </span>
                          {r.status === 'stamped' && (
                            <ProofStatusBadge
                              requireProof={r.requireProof}
                              proofCount={r.proofFileIds.length}
                            />
                          )}
                          {r.status === 'pending' && r.currentApproverName && (
                            <span className="text-[var(--warning-text)]">
                              待审：{r.currentApproverName}
                            </span>
                          )}
                          <span>{formatDateTimeShort(r.createdAt)}</span>
                        </div>
                      </div>

                      {/* Right numeric column */}
                      <div className="flex shrink-0 items-center justify-between gap-2 sm:flex-col sm:items-end">
                        <div className="font-mono text-sm font-semibold text-[var(--text)]">
                          {formatMoney(r.amount)}
                        </div>
                        {r.status === 'archived' && r.proofFileIds.length > 0 && (
                          <ProofStatusBadge
                            requireProof={r.requireProof}
                            proofCount={r.proofFileIds.length}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'outings' && (
          <Suspense
            fallback={
              <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
            }
          >
            <OutingsView
              me={me}
              refreshKey={refreshKey}
              onSelectRequest={openDetailDrawer}
              onMutated={triggerRefresh}
            />
          </Suspense>
        )}

        {tab === 'seals' && (
          <Suspense
            fallback={
              <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
            }
          >
            <SealsView
              seals={seals}
              me={me}
              highlightedSealId={highlightedSealId}
              onClearHighlight={clearHighlightedSeal}
              onApplyWithSeal={(sealId) => openRequestForm(sealId)}
              onMutated={triggerRefresh}
            />
          </Suspense>
        )}

        {tab === 'audit' && (
          <Suspense
            fallback={
              <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
            }
          >
            <AuditSettingsView
              me={me}
              refreshKey={refreshKey}
              exporting={exporting}
              onExportXlsx={() => void handleExportXlsx()}
              onSelectRequest={openDetailDrawer}
              onMutated={triggerRefresh}
            />
          </Suspense>
        )}
      </main>

      {/* Lazy-loaded Detail Drawer */}
      {drawerMounted && (
        <Suspense fallback={null}>
          <RequestDetailDrawer
            requestId={selectedRequestId}
            me={me}
            onClose={() => setSelectedRequestId(null)}
            onMutated={triggerRefresh}
          />
        </Suspense>
      )}

      {/* Lazy-loaded Create Request Modal */}
      {formMounted && (
        <Suspense fallback={null}>
          <RequestFormModal
            open={formOpen}
            seals={seals}
            initialSealId={initialSealId}
            settings={me?.settings ?? null}
            onClose={() => setFormOpen(false)}
            onCreated={(newId) => {
              triggerRefresh()
              openDetailDrawer(newId)
            }}
          />
        </Suspense>
      )}
    </div>
  )
}
