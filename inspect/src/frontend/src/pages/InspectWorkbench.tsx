import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Plus,
  Printer,
  QrCode,
  ScanLine,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  FrequencyBadge,
  PointStatusBadge,
  UserChip,
  formatDateTimeShort,
} from '@/components/InspectBadges'
import {
  buildPrintLabelsUrl,
  buildPublicScanUrl,
  createExportLinkApi,
  fetchMe,
  fetchPoints,
  fetchRecords,
  fetchTemplates,
  fetchTicketDetail,
  fetchTickets,
} from '@/lib/api'
import {
  downloadDooTaskFile,
  getAppTokenSafe,
  showToast,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  AbnormalTicket,
  AlertSettings,
  ChecklistTemplate,
  DashboardSummary,
  InspectionPoint,
  MeResponse,
} from '@/lib/types'

const RecordsView = lazy(() =>
  import('@/components/RecordsView').then((m) => ({ default: m.RecordsView })),
)
const TicketsView = lazy(() =>
  import('@/components/TicketsView').then((m) => ({ default: m.TicketsView })),
)
const TemplatesSettingsView = lazy(() =>
  import('@/components/TemplatesSettingsView').then((m) => ({
    default: m.TemplatesSettingsView,
  })),
)
const PointDetailDrawer = lazy(() =>
  import('@/components/PointDetailDrawer').then((m) => ({
    default: m.PointDetailDrawer,
  })),
)
const PointFormModal = lazy(() =>
  import('@/components/PointFormModal').then((m) => ({
    default: m.PointFormModal,
  })),
)
const QrStickerModal = lazy(() =>
  import('@/components/QrStickerModal').then((m) => ({
    default: m.QrStickerModal,
  })),
)
const TicketDetailDrawer = lazy(() =>
  import('@/components/TicketDetailDrawer').then((m) => ({
    default: m.TicketDetailDrawer,
  })),
)
const TemplateFormModal = lazy(() =>
  import('@/components/TemplateFormModal').then((m) => ({
    default: m.TemplateFormModal,
  })),
)

type ActiveTab = 'points' | 'records' | 'tickets' | 'settings'

const EMPTY_SUMMARY: DashboardSummary = {
  totalPoints: 0,
  activePoints: 0,
  overduePoints: 0,
  normalPoints: 0,
  abnormalPoints: 0,
  passRate: 100,
  todayRecords: 0,
  openTickets: 0,
  pendingTickets: 0,
  inProgressTickets: 0,
  pendingReviewTickets: 0,
  closedTickets: 0,
  badgeCount: 0,
  trend7d: [],
}

const DEFAULT_ALERT_SETTINGS: AlertSettings = {
  defaultAlertDialogId: 0,
  defaultAlertDialogName: '',
  missedAlertEnabled: true,
  abnormalAlertEnabled: true,
  notifyOwnerOnAbnormal: true,
  notifyGroupOnAbnormal: true,
  notifyGroupOnMissed: true,
}

function TabSuspenseFallback() {
  return (
    <div className="space-y-3">
      <div className="h-28 animate-pulse rounded-2xl bg-[var(--block)]" />
      <div className="h-28 animate-pulse rounded-2xl bg-[var(--block)]" />
    </div>
  )
}

export function InspectWorkbench() {
  const { t } = useLocale()

  const [tab, setTab] = useState<ActiveTab>('points')
  const [me, setMe] = useState<MeResponse | null>(null)
  const [points, setPoints] = useState<Array<InspectionPoint>>([])
  const [areas, setAreas] = useState<Array<string>>([])
  const [templates, setTemplates] = useState<Array<ChecklistTemplate>>([])
  const [summary, setSummary] = useState<DashboardSummary>(EMPTY_SUMMARY)
  const [alertSettings, setAlertSettings] = useState<AlertSettings>(
    DEFAULT_ALERT_SETTINGS,
  )
  const [hasLoaded, setHasLoaded] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [exporting, setExporting] = useState(false)

  // Secondary tab lazy mount tracking (SWR: once visited, stays mounted hidden)
  const [visitedRecords, setVisitedRecords] = useState(false)
  const [visitedTickets, setVisitedTickets] = useState(false)
  const [visitedSettings, setVisitedSettings] = useState(false)

  // Filters
  const [areaFilter, setAreaFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [freqFilter, setFreqFilter] = useState('all')
  const [keyword, setKeyword] = useState('')

  // Multi-select for batch A4 sticker printing
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())

  // Modals & Drawers
  const [detailPointId, setDetailPointId] = useState<string | null>(null)
  const [mountedPointDetail, setMountedPointDetail] = useState(false)

  const [pointModalOpen, setPointModalOpen] = useState(false)
  const [editingPoint, setEditingPoint] = useState<InspectionPoint | null>(null)
  const [mountedPointModal, setMountedPointModal] = useState(false)

  const [qrPoint, setQrPoint] = useState<InspectionPoint | null>(null)
  const [mountedQrModal, setMountedQrModal] = useState(false)

  const [activeTicket, setActiveTicket] = useState<AbnormalTicket | null>(null)
  const [mountedTicketDrawer, setMountedTicketDrawer] = useState(false)

  const [templateModalOpen, setTemplateModalOpen] = useState(false)
  const [editingTemplate, setEditingTemplate] =
    useState<ChecklistTemplate | null>(null)
  const [mountedTemplateModal, setMountedTemplateModal] = useState(false)

  // Deep-link focus targets (records & templates wait for data load)
  const [focusRecordId, setFocusRecordId] = useState<string | null>(null)
  const [pendingTemplateId, setPendingTemplateId] = useState<string | null>(
    null,
  )

  // Consume deep-link query params from federated search open.query or bot notification cards
  useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    const deepTab = url.searchParams.get('tab')
    const deepPointId =
      url.searchParams.get('pointId') ?? url.searchParams.get('point_id')
    const deepTicketId =
      url.searchParams.get('ticketId') ?? url.searchParams.get('ticket_id')
    const deepRecordId =
      url.searchParams.get('recordId') ?? url.searchParams.get('record_id')
    const deepTemplateId =
      url.searchParams.get('templateId') ?? url.searchParams.get('template_id')
    let changed = false

    if (
      deepTab === 'points' ||
      deepTab === 'records' ||
      deepTab === 'tickets' ||
      deepTab === 'settings'
    ) {
      setTab(deepTab)
      url.searchParams.delete('tab')
      changed = true
    }
    if (deepPointId) {
      setTab('points')
      setDetailPointId(deepPointId)
      url.searchParams.delete('pointId')
      url.searchParams.delete('point_id')
      changed = true
    }
    if (deepTicketId) {
      setTab('tickets')
      url.searchParams.delete('ticketId')
      url.searchParams.delete('ticket_id')
      changed = true
      void fetchTicketDetail(deepTicketId)
        .then((res) => {
          if (res.ticket) setActiveTicket(res.ticket)
        })
        .catch(() => {
          // fallback: silently ignore if ticket not found
        })
    }
    if (deepRecordId) {
      setTab('records')
      setFocusRecordId(deepRecordId)
      url.searchParams.delete('recordId')
      url.searchParams.delete('record_id')
      changed = true
    }
    if (deepTemplateId) {
      setTab('settings')
      setPendingTemplateId(deepTemplateId)
      url.searchParams.delete('templateId')
      url.searchParams.delete('template_id')
      changed = true
    }
    if (changed) {
      window.history.replaceState({}, '', url.pathname + url.search + url.hash)
    }
  }, [])

  // Open target template detail once initial templates are loaded
  useEffect(() => {
    if (!pendingTemplateId || !hasLoaded) return
    const hit = templates.find((tpl) => tpl.id === pendingTemplateId)
    if (hit) {
      setEditingTemplate(hit)
      setTemplateModalOpen(true)
    }
    setPendingTemplateId(null)
  }, [pendingTemplateId, hasLoaded, templates])

  useEffect(() => {
    if (tab === 'records') setVisitedRecords(true)
    if (tab === 'tickets') setVisitedTickets(true)
    if (tab === 'settings') setVisitedSettings(true)
  }, [tab])

  useEffect(() => {
    if (detailPointId) setMountedPointDetail(true)
  }, [detailPointId])

  useEffect(() => {
    if (pointModalOpen) setMountedPointModal(true)
  }, [pointModalOpen])

  useEffect(() => {
    if (qrPoint) setMountedQrModal(true)
  }, [qrPoint])

  useEffect(() => {
    if (activeTicket) setMountedTicketDrawer(true)
  }, [activeTicket])

  useEffect(() => {
    if (templateModalOpen) setMountedTemplateModal(true)
  }, [templateModalOpen])

  const lastQueryKeyRef = useRef<string | null>(null)
  const queryKey = `${areaFilter}|${statusFilter}|${freqFilter}|${keyword}|${refreshKey}`

  // Cold-start layer 4: single-flight getAppToken() + parallel /api/me, /api/points, /api/templates
  useEffect(() => {
    let cancelled = false
    async function bootstrap() {
      try {
        const token = await getAppTokenSafe()
        if (cancelled) return
        const [meRes, pointsRes, tplRes] = await Promise.allSettled([
          fetchMe(token),
          fetchPoints(
            { area: 'all', status: 'all', frequency: 'all', keyword: '' },
            token,
          ),
          fetchTemplates(token),
        ])
        if (cancelled) return
        if (meRes.status === 'fulfilled') {
          setMe(meRes.value)
          setSummary(meRes.value.summary)
          setAlertSettings(meRes.value.alertSettings)
        }
        if (pointsRes.status === 'fulfilled') {
          setPoints(pointsRes.value.items ?? [])
          setAreas(pointsRes.value.areas ?? [])
          if (pointsRes.value.summary) setSummary(pointsRes.value.summary)
        } else {
          await showToast('error', (pointsRes.reason as Error).message)
        }
        if (tplRes.status === 'fulfilled') {
          setTemplates(tplRes.value.items ?? [])
        }
      } finally {
        if (!cancelled) {
          if (lastQueryKeyRef.current === null) {
            lastQueryKeyRef.current = 'all|all|all||0'
          }
          setHasLoaded(true)
        }
      }
    }
    void bootstrap()
    return () => {
      cancelled = true
    }
  }, [])

  const loadPointsSilent = useCallback(async () => {
    try {
      const res = await fetchPoints({
        area: areaFilter,
        status: statusFilter,
        frequency: freqFilter,
        keyword,
      })
      setPoints(res.items ?? [])
      setAreas(res.areas ?? [])
      if (res.summary) setSummary(res.summary)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }, [areaFilter, statusFilter, freqFilter, keyword])

  useEffect(() => {
    if (lastQueryKeyRef.current === null && queryKey === 'all|all|all||0') {
      return
    }
    if (lastQueryKeyRef.current === queryKey) return
    lastQueryKeyRef.current = queryKey
    void loadPointsSilent()
  }, [queryKey, loadPointsSilent])

  const reloadTemplates = useCallback(async () => {
    try {
      const res = await fetchTemplates()
      setTemplates(res.items ?? [])
    } catch {
      // ignore
    }
  }, [])

  const triggerRefreshAll = useCallback(() => {
    setRefreshKey((k) => k + 1)
    void reloadTemplates()
  }, [reloadTemplates])

  const isAdmin = me?.user.isAdmin ?? true

  function toggleSelectPoint(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleSelectAll() {
    if (selectedIds.size === points.length && points.length > 0) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(points.map((p) => p.id)))
    }
  }

  function handleBatchPrint() {
    const ids =
      selectedIds.size > 0
        ? Array.from(selectedIds)
        : points.map((p) => p.id)
    if (ids.length === 0) {
      void showToast('warning', '请先选择要打印贴纸的巡检点位')
      return
    }
    window.open(buildPrintLabelsUrl(ids), '_blank')
  }

  async function handleExportExcel() {
    setExporting(true)
    try {
      const [recRes, tktRes, { buildInspectXlsxBase64 }] = await Promise.all([
        fetchRecords(),
        fetchTickets(),
        import('@/lib/export'),
      ])
      const b64 = await buildInspectXlsxBase64(recRes.items, tktRes.items)
      const today = new Date().toISOString().slice(0, 10)
      const link = await createExportLinkApi(`巡检维保台账-${today}.xlsx`, b64)
      await downloadDooTaskFile(link.url, link.filename)
      await showToast('success', '双工作表 Excel 导出已开始下载')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setExporting(false)
    }
  }

  const tabs: Array<{ id: ActiveTab; label: string; badge?: number }> = [
    { id: 'points', label: t('tabPoints') },
    { id: 'records', label: t('tabRecords') },
    { id: 'tickets', label: t('tabTickets'), badge: summary.openTickets },
    { id: 'settings', label: t('tabSettings') },
  ]

  function handlePrimaryCta() {
    if (tab === 'settings') {
      setEditingTemplate(null)
      setTemplateModalOpen(true)
    } else {
      setEditingPoint(null)
      setPointModalOpen(true)
    }
  }

  const maxTrendVal = Math.max(
    1,
    ...summary.trend7d.map((d) => d.total),
  )

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--canvas)]">
      {/* 通透无底边顶栏：28x28 #84c56a 图标盒 + 标题 + 桌面分段胶囊轨 + 主 CTA */}
      <header className="ins-app-header flex shrink-0 items-center gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white shadow-xs" style={{ backgroundColor: '#55B36E' }}>
              <ScanLine className="h-4 w-4" />
            </span>
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
              {t('appTitle')}
            </h1>
          </div>

          <nav className="hidden items-center gap-0.5 rounded-[12px] bg-muted/80 p-0.5 md:inline-flex">
            {tabs.map((item) => {
              const active = tab === item.id
              const badge = item.badge ?? 0
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex h-[28px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-[13px] transition-all duration-150 ${
                    active
                      ? 'bg-[var(--segment)] font-semibold text-foreground shadow-xs'
                      : 'font-medium text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span>{item.label}</span>
                  {badge > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
                      <span>{badge}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        <button
          type="button"
          onClick={handlePrimaryCta}
          className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition ins-hover-primary md:h-8"
        >
          <Plus className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">
            {tab === 'settings' ? t('newTemplate') : t('newPoint')}
          </span>
          <span className="sm:hidden">
            {tab === 'settings' ? t('newTemplateShort') : t('newPointShort')}
          </span>
        </button>
      </header>

      {/* 移动端一级页签：通透无底色无底边 */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="flex items-center gap-0.5 rounded-[12px] bg-muted/80 p-0.5">
          {tabs.map((item) => {
            const active = tab === item.id
            const badge = item.badge ?? 0
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-[10px] px-1.5 text-xs transition-all duration-150 ${
                  active
                    ? 'bg-[var(--segment)] font-semibold text-foreground shadow-xs'
                    : 'font-medium text-muted-foreground'
                }`}
              >
                <span className="truncate">{item.label}</span>
                {badge > 0 && (
                  <span className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[10px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
                    <span>{badge}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* 全宽内容区：桌面 px-6，header.bottom -> firstContent.top = 16px (md:pt-4) */}
      <main className="ins-safe-bottom flex-1 overflow-y-auto px-4 pt-0 md:px-6 md:pt-4">
        {/* TAB 1: 点位总览与统计看板 */}
        <div className={tab === 'points' ? 'space-y-4' : 'hidden'}>
          {/* 4 张 KPI 卡片 */}
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`rounded-2xl bg-[var(--block)] p-3.5 text-left transition ins-card-hover ${
                statusFilter === 'all'
                  ? 'ring-1 ring-inset ring-[var(--brand)]'
                  : ''
              }`}
            >
              <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                <span className="truncate">{t('kpiPassRate')}</span>
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-xl font-bold tabular-nums text-[var(--text)]">
                  {summary.passRate}%
                </span>
                <span className="text-[11px] text-[var(--text-3)]">
                  今日已检 {summary.todayRecords}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setStatusFilter('normal')}
              className={`rounded-2xl bg-[var(--block)] p-3.5 text-left transition ins-card-hover ${
                statusFilter === 'normal'
                  ? 'ring-1 ring-inset ring-[var(--brand)]'
                  : ''
              }`}
            >
              <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                <span className="truncate">{t('kpiPoints')}</span>
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--brand)]" />
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-xl font-bold tabular-nums text-[var(--text)]">
                  {summary.activePoints}
                </span>
                <span className="text-[11px] text-[var(--text-3)]">
                  正常 {summary.normalPoints}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setStatusFilter((prev) =>
                  prev === 'overdue' ? 'all' : 'overdue',
                )
              }
              className={`rounded-2xl bg-[var(--block)] p-3.5 text-left transition ins-card-hover ${
                statusFilter === 'overdue'
                  ? 'ring-1 ring-inset ring-[var(--danger)]'
                  : ''
              }`}
            >
              <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                <span className="truncate">{t('kpiOverdue')}</span>
                <AlertTriangle
                  className={`h-3.5 w-3.5 shrink-0 ${
                    summary.overduePoints > 0
                      ? 'text-[var(--danger-text)]'
                      : 'text-[var(--text-3)]'
                  }`}
                />
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span
                  className={`text-xl font-bold tabular-nums ${
                    summary.overduePoints > 0
                      ? 'text-[var(--danger-text)]'
                      : 'text-[var(--text)]'
                  }`}
                >
                  {summary.overduePoints}
                </span>
                <span className="text-[11px] text-[var(--text-3)]">
                  漏检标红预警
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setTab('tickets')}
              className="rounded-2xl bg-[var(--block)] p-3.5 text-left transition ins-card-hover"
            >
              <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                <span className="truncate">{t('kpiOpenTickets')}</span>
                <ShieldAlert
                  className={`h-3.5 w-3.5 shrink-0 ${
                    summary.openTickets > 0
                      ? 'text-[var(--warning-text)]'
                      : 'text-[var(--text-3)]'
                  }`}
                />
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span
                  className={`text-xl font-bold tabular-nums ${
                    summary.openTickets > 0
                      ? 'text-[var(--danger-text)]'
                      : 'text-[var(--text)]'
                  }`}
                >
                  {summary.openTickets}
                </span>
                <span className="text-[11px] text-[var(--text-3)]">
                  已销项 {summary.closedTickets}
                </span>
              </div>
            </button>
          </div>

          {/* 漏检标红提示条 + 近 7 天趋势紧凑看板 */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            <div className="rounded-2xl bg-[var(--block)] p-4 lg:col-span-2">
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text)]">
                  {t('trendTitle')}
                </span>
                <div className="flex items-center gap-3 text-[11px] text-[var(--text-2)]">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-[var(--brand)]" />
                    {t('trendNormal')}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-[var(--danger)]" />
                    {t('trendAbnormal')}
                  </span>
                </div>
              </div>
              <div className="grid h-24 grid-cols-7 items-end gap-2">
                {summary.trend7d.map((day) => {
                  const normalPct = Math.round(
                    (day.normal / maxTrendVal) * 100,
                  )
                  const abPct = Math.round((day.abnormal / maxTrendVal) * 100)
                  return (
                    <div
                      key={day.date}
                      className="flex h-full flex-col items-center justify-end gap-1"
                    >
                      <div className="text-[10px] tabular-nums text-[var(--text-3)]">
                        {day.total > 0 ? day.total : ''}
                      </div>
                      <div className="flex h-14 w-full max-w-[32px] flex-col justify-end overflow-hidden rounded-t-md bg-[var(--fill-subtle)]">
                        {day.abnormal > 0 && (
                          <div
                            className="w-full bg-[var(--danger)] transition-all"
                            style={{ height: `${Math.max(12, abPct)}%` }}
                          />
                        )}
                        {day.normal > 0 && (
                          <div
                            className="w-full bg-[var(--brand)] transition-all"
                            style={{ height: `${Math.max(12, normalPct)}%` }}
                          />
                        )}
                      </div>
                      <div className="text-[10px] tabular-nums text-[var(--text-3)]">
                        {day.date.slice(5)}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            <div className="flex flex-col justify-between gap-3 rounded-2xl bg-[var(--block)] p-4">
              <div>
                <div className="text-xs font-semibold text-[var(--text)]">
                  快捷作业与导出
                </div>
                <p className="mt-1 text-xs text-[var(--text-2)]">
                  勾选下方点位可一键排版 A4 巡检二维码贴纸（6/9 贴每页），或导出双表 Excel 台账。
                </p>
              </div>
              {summary.overduePoints > 0 && (
                <button
                  type="button"
                  onClick={() => setStatusFilter('overdue')}
                  className="flex items-center gap-2 rounded-xl bg-[var(--danger-soft)] px-3 py-2 text-left text-xs font-medium text-[var(--danger-text)]"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    {t('overdueAlertBanner', { n: summary.overduePoints })}
                  </span>
                </button>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleBatchPrint}
                  className="inline-flex h-10 md:h-8 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                >
                  <Printer className="h-3.5 w-3.5" />
                  {selectedIds.size > 0
                    ? `打印已选 (${selectedIds.size})`
                    : t('printStickers')}
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => void handleExportExcel()}
                  className="inline-flex h-10 md:h-8 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ins-hover-fill disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  {exporting ? '导出中...' : t('exportExcel')}
                </button>
              </div>
            </div>
          </div>

          {/* 筛选工具栏 */}
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex h-10 md:h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)]">
              <input
                type="checkbox"
                checked={
                  points.length > 0 && selectedIds.size === points.length
                }
                onChange={toggleSelectAll}
                className="h-3.5 w-3.5 accent-[var(--brand)]"
              />
              {selectedIds.size > 0
                ? t('selectedCount', { n: selectedIds.size })
                : t('selectAll')}
            </label>

            <div className="relative w-full basis-full sm:w-auto sm:basis-auto sm:min-w-[200px] sm:flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                className="ins-input with-icon"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={t('searchPointsPlaceholder')}
              />
            </div>

            <AppSelect
              variant="pill"
              value={areaFilter}
              onValueChange={setAreaFilter}
              className="max-w-[180px]"
              options={[
                { value: 'all', label: t('filterAllAreas') },
                ...areas.map((a) => ({ value: a, label: a })),
              ]}
            />

            <AppSelect
              variant="pill"
              value={statusFilter}
              onValueChange={setStatusFilter}
              className="max-w-[180px]"
              options={[
                { value: 'all', label: t('filterAllStatus') },
                { value: 'overdue', label: t('statusOverdue') },
                { value: 'abnormal', label: t('statusAbnormal') },
                { value: 'normal', label: t('statusNormal') },
              ]}
            />

            <AppSelect
              variant="pill"
              value={freqFilter}
              onValueChange={setFreqFilter}
              className="max-w-[180px]"
              options={[
                { value: 'all', label: t('filterAllFreq') },
                { value: 'daily', label: t('freq_daily') },
                { value: 'weekly', label: t('freq_weekly') },
                { value: 'monthly', label: t('freq_monthly') },
              ]}
            />
          </div>

          {/* 点位列表（静默 SWR 刷新无闪烁） */}
          {!hasLoaded ? (
            <div className="space-y-2.5">
              <div className="h-24 animate-pulse rounded-2xl bg-[var(--block)]" />
              <div className="h-24 animate-pulse rounded-2xl bg-[var(--block)]" />
              <div className="h-24 animate-pulse rounded-2xl bg-[var(--block)]" />
            </div>
          ) : points.length === 0 ? (
            <div className="rounded-2xl bg-[var(--block)] py-14 text-center text-sm text-[var(--text-3)]">
              {t('noPoints')}
            </div>
          ) : (
            <div className="space-y-2.5">
              {points.map((pt) => {
                const checked = selectedIds.has(pt.id)
                return (
                  <div
                    key={pt.id}
                    onClick={() => setDetailPointId(pt.id)}
                    className={`flex cursor-pointer flex-col justify-between gap-3 rounded-2xl bg-[var(--block)] px-4 py-3.5 transition ins-card-hover md:flex-row md:items-center ${
                      pt.isOverdue
                        ? 'ring-1 ring-inset ring-[var(--danger)]/40'
                        : ''
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleSelectPoint(pt.id)}
                        className="mt-1 h-4 w-4 shrink-0 accent-[var(--brand)]"
                        aria-label={`Select ${pt.name}`}
                      />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-[var(--text)]">
                            {pt.name}
                          </span>
                          <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-2)]">
                            {pt.code}
                          </span>
                          <PointStatusBadge
                            lastStatus={pt.lastStatus}
                            isOverdue={pt.isOverdue}
                            overdueHours={pt.overdueHours}
                            openTicketCount={pt.openTicketCount}
                          />
                          <FrequencyBadge frequency={pt.frequency} />
                          {pt.hasVerifyCode && (
                            <span className="rounded-md bg-[var(--warning-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--warning-text)]">
                              {t('verifyCodeOn')}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                          <span>{pt.area || '未分组'}</span>
                          {pt.location && (
                            <span className="truncate">{pt.location}</span>
                          )}
                          <span>{pt.templateName}</span>
                          <span className="tabular-nums">
                            {t('lastChecked')}：
                            {formatDateTimeShort(pt.lastCheckedAt)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div
                      className="flex shrink-0 items-center justify-between gap-2 pl-7 md:justify-end md:pl-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <UserChip
                        userid={pt.ownerId}
                        name={pt.ownerName}
                        avatar={pt.ownerAvatar}
                      />
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setQrPoint(pt)}
                          className="inline-flex h-10 md:h-8 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] ins-hover-fill"
                        >
                          <QrCode className="h-3.5 w-3.5" />
                          {t('viewQr')}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            window.open(
                              buildPublicScanUrl(pt.scanToken),
                              '_blank',
                            )
                          }
                          className="inline-flex h-10 md:h-8 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          {t('scanNow')}
                        </button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* TAB 2: 巡检记录 */}
        {visitedRecords && (
          <div className={tab === 'records' ? '' : 'hidden'}>
            <Suspense fallback={<TabSuspenseFallback />}>
              <RecordsView
                refreshKey={refreshKey}
                focusRecordId={focusRecordId}
                onFocusRecordConsumed={() => setFocusRecordId(null)}
              />
            </Suspense>
          </div>
        )}

        {/* TAB 3: 异常整改工单 */}
        {visitedTickets && (
          <div className={tab === 'tickets' ? '' : 'hidden'}>
            <Suspense fallback={<TabSuspenseFallback />}>
              <TicketsView
                refreshKey={refreshKey}
                onSelectTicket={(tk) => setActiveTicket(tk)}
              />
            </Suspense>
          </div>
        )}

        {/* TAB 4: 检查表模板与告警设置 */}
        {visitedSettings && (
          <div className={tab === 'settings' ? '' : 'hidden'}>
            <Suspense fallback={<TabSuspenseFallback />}>
              <TemplatesSettingsView
                templates={templates}
                alertSettings={alertSettings}
                isAdmin={isAdmin}
                onCreateTemplate={() => {
                  setEditingTemplate(null)
                  setTemplateModalOpen(true)
                }}
                onEditTemplate={(tpl) => {
                  setEditingTemplate(tpl)
                  setTemplateModalOpen(true)
                }}
                onTemplatesChanged={triggerRefreshAll}
                onSettingsChanged={(next) => setAlertSettings(next)}
              />
            </Suspense>
          </div>
        )}
      </main>

      {/* 懒加载抽屉与弹窗 */}
      {mountedPointDetail && (
        <Suspense fallback={null}>
          <PointDetailDrawer
            pointId={detailPointId}
            onClose={() => setDetailPointId(null)}
            onEdit={(pt) => {
              setDetailPointId(null)
              setEditingPoint(pt)
              setPointModalOpen(true)
            }}
            onOpenQr={(pt) => setQrPoint(pt)}
            onOpenTicket={(tk) => {
              setDetailPointId(null)
              setActiveTicket(tk)
            }}
            onDeleted={triggerRefreshAll}
            isAdmin={isAdmin}
          />
        </Suspense>
      )}

      {mountedPointModal && (
        <Suspense fallback={null}>
          <PointFormModal
            open={pointModalOpen}
            editingPoint={editingPoint}
            templates={templates}
            currentUser={me?.user ?? null}
            onClose={() => setPointModalOpen(false)}
            onSaved={triggerRefreshAll}
          />
        </Suspense>
      )}

      {mountedQrModal && (
        <Suspense fallback={null}>
          <QrStickerModal
            point={qrPoint}
            onClose={() => setQrPoint(null)}
            onUpdated={(updated) => {
              setQrPoint(updated)
              triggerRefreshAll()
            }}
            isAdmin={isAdmin}
          />
        </Suspense>
      )}

      {mountedTicketDrawer && (
        <Suspense fallback={null}>
          <TicketDetailDrawer
            ticket={activeTicket}
            currentUserName={me?.user.nickname ?? ''}
            isAdmin={isAdmin}
            onClose={() => setActiveTicket(null)}
            onUpdated={(updated) => {
              setActiveTicket(updated)
              triggerRefreshAll()
            }}
          />
        </Suspense>
      )}

      {mountedTemplateModal && (
        <Suspense fallback={null}>
          <TemplateFormModal
            open={templateModalOpen}
            editingTemplate={editingTemplate}
            onClose={() => setTemplateModalOpen(false)}
            onSaved={triggerRefreshAll}
          />
        </Suspense>
      )}
    </div>
  )
}
