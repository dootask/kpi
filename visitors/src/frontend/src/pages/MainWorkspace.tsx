import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  BellRing,
  Calendar,
  Download,
  FileSpreadsheet,
  Filter,
  LogIn,
  LogOut,
  ParkingCircle,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Search,
  Settings,
  Share2,
  ShieldBan,
  SlidersHorizontal,
  Users,
} from 'lucide-react'
import { AnalyticsTab } from '@/components/AnalyticsTab'
import { AppSelect } from '@/components/AppSelect'
import { BadgePrintModal } from '@/components/BadgePrintModal'
import { CheckinWorkbench } from '@/components/CheckinWorkbench'
import { FrequentBlacklistTab } from '@/components/FrequentBlacklistTab'
import { InviteDrawer } from '@/components/InviteDrawer'
import { Modal } from '@/components/Modal'
import { SettingsDrawer } from '@/components/SettingsDrawer'
import { ShareDialog } from '@/components/ShareDialog'
import { NdaStatusBadge, VisitStatusBadge } from '@/components/StatusBadge'
import { UserChip } from '@/components/UserAvatar'
import { VisitDetailDrawer } from '@/components/VisitDetailDrawer'
import { ApiError, visitorsApi } from '@/lib/api'
import { confirmAction, showToast, useHost } from '@/lib/dootask'
import { exportVisitsCsv, exportVisitsExcel } from '@/lib/export'
import { useLocale } from '@/lib/i18n'
import type {
  AnalyticsReport,
  AuthUser,
  BlacklistLog,
  BlacklistRule,
  DashboardStats,
  FrequentVisitor,
  ParkingSpot,
  PublicHostItem,
  VisitRecord,
  VisitorSettings,
} from '@/lib/types'

type MainTab = 'visits' | 'checkin' | 'analytics' | 'directory'

function BrandIcon() {
  return (
    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2B8A7E] select-none">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 128 128"
        fill="none"
        className="h-5 w-5"
      >
        <rect x="49" y="16" width="30" height="10" rx="5" fill="#FFFFFF" />
        <rect x="28" y="30" width="72" height="80" rx="14" fill="#FFFFFF" />
        <rect x="52" y="37" width="24" height="5" rx="2.5" fill="#2B8A7E" />
        <circle cx="53" cy="60" r="9.5" fill="#2B8A7E" />
        <path
          d="M38 86C38 77.8 44.5 72.5 53 72.5C61.5 72.5 68 77.8 68 86"
          fill="#2B8A7E"
        />
        <rect x="73" y="54" width="16" height="16" rx="3.5" fill="#2B8A7E" />
        <rect x="77" y="58" width="8" height="8" rx="1.5" fill="#FFFFFF" />
        <rect x="73" y="75" width="7" height="7" rx="1.5" fill="#2B8A7E" />
        <rect x="82" y="75" width="7" height="7" rx="1.5" fill="#2B8A7E" />
        <rect x="73" y="84" width="16" height="5" rx="2.5" fill="#2B8A7E" />
      </svg>
    </span>
  )
}

export function MainWorkspace() {
  const { t, locale } = useLocale()
  const host = useHost()

  const [tab, setTab] = useState<MainTab>('visits')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [authError, setAuthError] = useState('')
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null)
  const [settings, setSettings] = useState<VisitorSettings | null>(null)
  const [hosts, setHosts] = useState<Array<PublicHostItem>>([])
  const [stats, setStats] = useState<DashboardStats>({
    inHouseToday: 0,
    expectedToday: 0,
    pendingApproval: 0,
    totalVisits: 0,
    checkedOutToday: 0,
    blacklistHits: 0,
    frequentCount: 0,
    blacklistRuleCount: 0,
    overstayCount: 0,
    parkingTotal: 0,
    parkingOccupied: 0,
    parkingAvailable: 0,
  })
  const [visits, setVisits] = useState<Array<VisitRecord>>([])
  const [overstayVisits, setOverstayVisits] = useState<Array<VisitRecord>>([])
  const [parkingSpots, setParkingSpots] = useState<Array<ParkingSpot>>([])
  const [analytics, setAnalytics] = useState<AnalyticsReport | null>(null)
  const [frequentVisitors, setFrequentVisitors] = useState<
    Array<FrequentVisitor>
  >([])
  const [blacklistRules, setBlacklistRules] = useState<Array<BlacklistRule>>([])
  const [blacklistLogs, setBlacklistLogs] = useState<Array<BlacklistLog>>([])

  // Filters
  const [statusFilter, setStatusFilter] = useState('all')
  const [sourceFilter, setSourceFilter] = useState('all')
  const [keyword, setKeyword] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false)

  // Drawers & modals
  const [inviteOpen, setInviteOpen] = useState(false)
  const [editingVisit, setEditingVisit] = useState<VisitRecord | null>(null)
  const [prefillFrequent, setPrefillFrequent] =
    useState<FrequentVisitor | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailVisitId, setDetailVisitId] = useState<string | null>(null)
  const [detailInitial, setDetailInitial] = useState<VisitRecord | null>(null)
  const [shareOpen, setShareOpen] = useState(false)
  const [shareMode, setShareMode] = useState<'public-register' | 'visit-pass'>(
    'public-register',
  )
  const [shareVisit, setShareVisit] = useState<VisitRecord | null>(null)
  const [badgeOpen, setBadgeOpen] = useState(false)
  const [badgeVisit, setBadgeVisit] = useState<VisitRecord | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [checkingOverstay, setCheckingOverstay] = useState(false)

  const activeFilterCount =
    (statusFilter !== 'all' ? 1 : 0) +
    (sourceFilter !== 'all' ? 1 : 0) +
    (dateFrom ? 1 : 0) +
    (dateTo ? 1 : 0)
  const hasAnyFilter = activeFilterCount > 0 || keyword.trim() !== ''

  const loadAll = useCallback(async () => {
    try {
      const [
        meRes,
        visitsRes,
        overstayRes,
        parkingRes,
        analyticsRes,
        freqRes,
        blRes,
      ] = await Promise.all([
        visitorsApi.getMe(),
        visitorsApi.listVisits({
          status: statusFilter,
          source: sourceFilter,
          keyword,
          dateFrom,
          dateTo,
        }),
        visitorsApi.listOverstays(),
        visitorsApi.listParking(),
        visitorsApi.getAnalytics(14),
        visitorsApi.listFrequent(),
        visitorsApi.listBlacklist(),
      ])
      setCurrentUser(meRes.user)
      setSettings(meRes.settings)
      setHosts(meRes.hosts)
      setVisits(visitsRes.visits)
      setStats(visitsRes.stats)
      setOverstayVisits(overstayRes.visits)
      setParkingSpots(parkingRes.spots)
      setAnalytics(analyticsRes.analytics)
      setFrequentVisitors(freqRes.frequentVisitors)
      setBlacklistRules(blRes.rules)
      setBlacklistLogs(blRes.logs)
      setAuthError('')
      setHasLoaded(true)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthError(err.message)
      } else if (!hasLoaded) {
        setAuthError(err instanceof Error ? err.message : '加载失败')
      }
      setHasLoaded(true)
    }
  }, [statusFilter, sourceFilter, keyword, dateFrom, dateTo, hasLoaded])

  useEffect(() => {
    if (host.status === 'loading') return
    void loadAll()
  }, [host.status, loadAll])

  // Deep link consumption (?visitId=... or ?tab=...)
  useEffect(() => {
    if (!hasLoaded || typeof window === 'undefined') return
    const sp = new URLSearchParams(window.location.search)
    const vid = sp.get('visitId')
    const qtab = sp.get('tab')
    let changed = false
    if (
      qtab === 'checkin' ||
      qtab === 'analytics' ||
      qtab === 'directory' ||
      qtab === 'visits'
    ) {
      setTab(qtab)
      sp.delete('tab')
      changed = true
    }
    if (vid) {
      const match = visits.find((v) => v.id === vid) ?? null
      setDetailVisitId(vid)
      setDetailInitial(match)
      setDetailOpen(true)
      sp.delete('visitId')
      changed = true
    }
    if (changed) {
      const qs = sp.toString()
      const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}`
      window.history.replaceState({}, '', nextUrl)
    }
  }, [hasLoaded, visits])

  const todayQueue = useMemo(() => {
    return visits.filter(
      (v) => v.status === 'checked_in' || v.status === 'approved',
    )
  }, [visits])

  const openDetail = (v: VisitRecord) => {
    setDetailVisitId(v.id)
    setDetailInitial(v)
    setDetailOpen(true)
  }

  const openNewInvite = (fv?: FrequentVisitor | null) => {
    setEditingVisit(null)
    setPrefillFrequent(fv ?? null)
    setInviteOpen(true)
  }

  const openPublicShare = () => {
    setShareMode('public-register')
    setShareVisit(null)
    setShareOpen(true)
  }

  const openVisitShare = (v: VisitRecord) => {
    setShareMode('visit-pass')
    setShareVisit(v)
    setShareOpen(true)
  }

  const openBadgePrint = (v: VisitRecord) => {
    setBadgeVisit(v)
    setBadgeOpen(true)
  }

  const handleCheckOverstays = async () => {
    setCheckingOverstay(true)
    try {
      const res = await visitorsApi.checkOverstays()
      void showToast(
        'success',
        `${t('toastOverstayChecked')}：${res.overstayCount} 条滞留，新推送 ${res.alertedCount} 条`,
      )
      await loadAll()
    } catch (err) {
      void showToast(
        'error',
        err instanceof ApiError ? err.message : '滞留检查失败',
      )
    } finally {
      setCheckingOverstay(false)
    }
  }

  const handleQuickApprove = async (v: VisitRecord, e: React.MouseEvent) => {
    e.stopPropagation()
    const ok = await confirmAction({
      title: t('confirmApproveTitle'),
      content: `${v.visitorName}${v.visitorCompany ? ` (${v.visitorCompany})` : ''}\n${t('confirmApproveDesc')}`,
      okType: 'primary',
    })
    if (!ok) return
    try {
      await visitorsApi.approveVisit(v.id)
      void showToast('success', t('toastApproved'))
      void loadAll()
    } catch (err) {
      void showToast(
        'error',
        err instanceof ApiError ? err.message : '审批失败',
      )
    }
  }

  const handleQuickCheckout = async (v: VisitRecord, e?: React.MouseEvent) => {
    e?.stopPropagation()
    const ok = await confirmAction({
      title: t('confirmCheckoutTitle'),
      content: `${v.visitorName}${v.parkingSpotCode ? `（将释放车位 ${v.parkingSpotCode}）` : ''}\n${t('confirmCheckoutDesc')}`,
      okType: 'primary',
    })
    if (!ok) return
    try {
      await visitorsApi.checkoutVisit(v.id)
      void showToast('success', t('toastCheckedOut'))
      void loadAll()
    } catch (err) {
      void showToast(
        'error',
        err instanceof ApiError ? err.message : '签离失败',
      )
    }
  }

  const resetFilters = () => {
    setStatusFilter('all')
    setSourceFilter('all')
    setKeyword('')
    setDateFrom('')
    setDateTo('')
  }

  const canScanOverstay = Boolean(
    currentUser?.isAdmin || currentUser?.isReception,
  )

  const tabsList: Array<{ key: MainTab; label: string; badge?: number }> = [
    {
      key: 'visits',
      label: t('tabVisits'),
      badge: stats.pendingApproval > 0 ? stats.pendingApproval : undefined,
    },
    {
      key: 'checkin',
      label: t('tabCheckin'),
      badge: stats.inHouseToday > 0 ? stats.inHouseToday : undefined,
    },
    {
      key: 'analytics',
      label: t('tabAnalytics'),
    },
    {
      key: 'directory',
      label: t('tabDirectory'),
    },
  ]

  return (
    <div className="flex h-dvh min-h-0 w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      {/* 透明无底边沉浸式顶栏：行高严格对齐宿主胶囊中心线 */}
      <header className="vs-app-header shrink-0">
        <div className="flex h-[var(--capsule-height,30px)] w-full min-w-0 items-center justify-between gap-2 md:gap-3">
          <div className="flex min-w-0 items-center gap-2.5 md:gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <BrandIcon />
              <span className="truncate text-[15px] font-semibold leading-none text-[var(--text)]">
                {t('appTitle')}
              </span>
            </div>

            {/* 桌面端一级分段 Tabs：严格同心圆角 rounded-[12px] p-0.5 + rounded-[10px] h-[28px] */}
            <nav
              aria-label="Primary"
              className="hidden md:inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none"
            >
              {tabsList.map((item) => {
                const active = tab === item.key
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setTab(item.key)}
                    className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium leading-none transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[var(--segment)] text-[var(--text)]'
                        : 'text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                    style={
                      active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                    }
                  >
                    <span className="leading-none">{item.label}</span>
                    {item.badge !== undefined ? (
                      <span
                        className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                          item.key === 'visits'
                            ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                            : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        }`}
                      >
                        <span>{item.badge}</span>
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
            <button
              type="button"
              onClick={openPublicShare}
              title={t('publicShare')}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-full bg-[var(--block)] px-2.5 md:px-3 text-xs font-medium text-[var(--text-2)] transition-colors vs-hover-block hover:text-[var(--text)] whitespace-nowrap shrink-0"
            >
              <Share2 className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline leading-none">
                {t('publicShare')}
              </span>
            </button>

            {currentUser?.isAdmin ? (
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                title={t('settings')}
                className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] items-center justify-center rounded-full bg-[var(--block)] text-[var(--text-2)] transition-colors vs-hover-block hover:text-[var(--text)] shrink-0"
                aria-label={t('settings')}
              >
                <Settings className="h-3.5 w-3.5" />
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => openNewInvite(null)}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 md:px-3.5 text-xs font-medium text-white transition-colors vs-hover-primary whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="md:hidden leading-none">{t('inviteShort')}</span>
              <span className="hidden md:inline leading-none">
                {t('inviteVisitor')}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* 移动端独立一级 Tab 条 */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="flex w-full items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          {tabsList.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] flex-1 min-w-0 items-center justify-center gap-1 rounded-[10px] px-1.5 text-[11px] font-medium leading-none transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={
                  active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                }
              >
                <span className="truncate leading-none">{item.label}</span>
                {item.badge !== undefined ? (
                  <span
                    className={`inline-flex h-[16px] min-w-[16px] shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none tabular-nums ${
                      item.key === 'visits'
                        ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                        : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    }`}
                  >
                    <span>{item.badge}</span>
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* 全宽流式主内容区：独立纵向滚动容器，桌面 px-6 pt-4 (firstContent.top - header.bottom = 16px)，移动 px-4 pt-0 */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {authError && !currentUser ? (
          <div className="rounded-2xl bg-[var(--block)] p-10 text-center space-y-2">
            <ShieldBan className="mx-auto h-8 w-8 text-[var(--danger-text)]" />
            <div className="text-sm font-semibold text-[var(--text)]">
              {authError}
            </div>
            <div className="text-xs text-[var(--text-3)]">
              请从工作台应用入口打开本应用，或访问免登录公开预约页 / 自助登记终端。
            </div>
          </div>
        ) : !hasLoaded ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-[88px] animate-pulse rounded-2xl bg-[var(--block)] p-4"
                />
              ))}
            </div>
            <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
          </div>
        ) : tab === 'visits' ? (
          <div className="space-y-4">
            {/* 置顶超时未签出告警条 */}
            {overstayVisits.length > 0 ? (
              <div className="rounded-2xl bg-[var(--danger-soft)] p-3.5 md:p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs md:text-sm font-semibold text-[var(--danger-text)]">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>
                      {t('overstayBannerTitle')}（{overstayVisits.length}）
                    </span>
                    <span className="hidden md:inline text-xs font-normal opacity-90">
                      — {t('overstayBannerDesc')}
                    </span>
                  </div>
                  {canScanOverstay ? (
                    <button
                      type="button"
                      disabled={checkingOverstay}
                      onClick={() => void handleCheckOverstays()}
                      className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--danger-text)] hover:opacity-90 disabled:opacity-50"
                    >
                      <BellRing className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('overstayCheckNowBtn')}</span>
                    </button>
                  ) : null}
                </div>
                <div className="flex flex-col gap-2">
                  {overstayVisits.map((ov) => (
                    <div
                      key={ov.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block)] px-3.5 py-2 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => openDetail(ov)}
                        className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-left"
                      >
                        <span className="font-semibold text-[var(--text)]">
                          {ov.visitorName}
                        </span>
                        <span className="font-mono text-[var(--primary-text)]">
                          {ov.passCode}
                        </span>
                        <span className="text-[var(--danger-text)]">
                          {ov.overstayReason}
                        </span>
                        {ov.parkingSpotCode ? (
                          <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--warning-text)]">
                            {ov.parkingSpotCode}
                          </span>
                        ) : null}
                        {ov.overstayAlertedAt ? (
                          <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[10px] text-[var(--text-3)]">
                            {t('overstayAlertedTag')}
                          </span>
                        ) : null}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => void handleQuickCheckout(ov, e)}
                        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[var(--danger)] px-2.5 text-xs font-medium text-white"
                      >
                        <LogOut className="h-3.5 w-3.5 shrink-0" />
                        <span>{t('actionForceCheckout')}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* 4 KPI 统计卡：无边框独立白卡 + 品牌绿悬停细环 */}
            <div className="grid grid-cols-2 gap-2.5 md:gap-3 lg:grid-cols-4">
              <button
                type="button"
                onClick={() =>
                  setStatusFilter(
                    statusFilter === 'checked_in' ? 'all' : 'checked_in',
                  )
                }
                className={`vs-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 md:p-4 text-left ${
                  statusFilter === 'checked_in'
                    ? 'ring-2 ring-[var(--brand)] ring-inset'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {t('kpiInHouse')}
                  </span>
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)]">
                    <Users className="h-4 w-4" />
                  </span>
                </div>
                <div className="mt-2 text-2xl font-bold leading-tight text-[var(--text)] tabular-nums">
                  {stats.inHouseToday}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)]">
                  {t('kpiSubInHouse')}
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  setStatusFilter(
                    statusFilter === 'approved' ? 'all' : 'approved',
                  )
                }
                className={`vs-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 md:p-4 text-left ${
                  statusFilter === 'approved'
                    ? 'ring-2 ring-[var(--brand)] ring-inset'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {t('kpiExpected')}
                  </span>
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--info-soft)] text-[var(--info-text)]">
                    <QrCode className="h-4 w-4" />
                  </span>
                </div>
                <div className="mt-2 text-2xl font-bold leading-tight text-[var(--text)] tabular-nums">
                  {stats.expectedToday}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)]">
                  {t('kpiSubExpected')}
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  setStatusFilter(
                    statusFilter === 'pending' ? 'all' : 'pending',
                  )
                }
                className={`vs-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 md:p-4 text-left ${
                  statusFilter === 'pending'
                    ? 'ring-2 ring-[var(--brand)] ring-inset'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {t('kpiPending')}
                  </span>
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--warning-soft)] text-[var(--warning-text)]">
                    <Calendar className="h-4 w-4" />
                  </span>
                </div>
                <div className="mt-2 text-2xl font-bold leading-tight text-[var(--text)] tabular-nums">
                  {stats.pendingApproval}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)]">
                  {t('kpiSubPending')}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTab('analytics')}
                className="vs-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 md:p-4 text-left"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {t('kpiParking')}
                  </span>
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--primary-text)]">
                    <ParkingCircle className="h-4 w-4" />
                  </span>
                </div>
                <div className="mt-2 text-2xl font-bold leading-tight text-[var(--text)] tabular-nums">
                  {stats.parkingOccupied} / {stats.parkingTotal}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                  {t('kpiSubParkingAvail')} {stats.parkingAvailable} ·{' '}
                  {t('kpiTotal')} {stats.totalVisits}
                </div>
              </button>
            </div>

            {/* 工具与筛选栏 */}
            <div className="flex flex-col gap-2.5 md:flex-row md:flex-wrap md:items-center md:justify-between">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <div className="relative min-w-0 flex-1 md:max-w-sm">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                  <input
                    type="text"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    placeholder={t('searchPlaceholder')}
                    className="vs-input with-icon !bg-[var(--block)]"
                  />
                </div>

                {/* 移动端筛选按钮 */}
                <button
                  type="button"
                  onClick={() => setMobileFilterOpen(true)}
                  className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium md:hidden ${
                    activeFilterCount > 0
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--block)] text-[var(--text-2)]'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('filter')}</span>
                  {activeFilterCount > 0 ? (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--brand)] px-1 text-[11px] font-semibold leading-none text-white tabular-nums">
                      <span>{activeFilterCount}</span>
                    </span>
                  ) : null}
                </button>

                {/* 桌面端平铺筛选 */}
                <div className="hidden md:flex md:flex-wrap md:items-center md:gap-2">
                  <AppSelect
                    variant="pill"
                    value={statusFilter}
                    onValueChange={setStatusFilter}
                    options={[
                      { value: 'all', label: t('statusAll') },
                      { value: 'pending', label: t('statusPending') },
                      { value: 'approved', label: t('statusApproved') },
                      { value: 'checked_in', label: t('statusCheckedIn') },
                      { value: 'checked_out', label: t('statusCheckedOut') },
                      { value: 'rejected', label: t('statusRejected') },
                      { value: 'cancelled', label: t('statusCancelled') },
                    ]}
                  />
                  <AppSelect
                    variant="pill"
                    value={sourceFilter}
                    onValueChange={setSourceFilter}
                    options={[
                      { value: 'all', label: t('sourceAll') },
                      { value: 'invite', label: t('sourceInvite') },
                      { value: 'public', label: t('sourcePublic') },
                      { value: 'kiosk', label: t('sourceKiosk') },
                    ]}
                  />
                  <div className="w-[132px] min-w-0">
                    <input
                      type="date"
                      aria-label={t('dateFrom')}
                      value={dateFrom}
                      onChange={(e) => setDateFrom(e.target.value)}
                      className="vs-input !rounded-full !bg-[var(--block)] !text-xs"
                    />
                  </div>
                  <div className="w-[132px] min-w-0">
                    <input
                      type="date"
                      aria-label={t('dateTo')}
                      value={dateTo}
                      onChange={(e) => setDateTo(e.target.value)}
                      className="vs-input !rounded-full !bg-[var(--block)] !text-xs"
                    />
                  </div>
                  {hasAnyFilter ? (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] vs-hover-fill hover:text-[var(--text)] whitespace-nowrap"
                    >
                      <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('reset')}</span>
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={visits.length === 0}
                  onClick={() => {
                    exportVisitsCsv(visits, locale)
                    void showToast('success', t('toastExported'))
                  }}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors vs-hover-block hover:text-[var(--text)] disabled:opacity-40 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('exportCsv')}</span>
                </button>
                <button
                  type="button"
                  disabled={visits.length === 0}
                  onClick={async () => {
                    await exportVisitsExcel(visits, locale)
                    void showToast('success', t('toastExported'))
                  }}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors vs-hover-block hover:text-[var(--text)] disabled:opacity-40 whitespace-nowrap"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('exportExcel')}</span>
                </button>
              </div>
            </div>

            {/* 访客列表：宽屏表格 + 窄屏色块卡片 */}
            {visits.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] px-6 py-14 text-center space-y-2">
                <QrCode className="mx-auto h-9 w-9 text-[var(--text-4)]" />
                <div className="text-sm font-semibold text-[var(--text)]">
                  {t('emptyVisitsTitle')}
                </div>
                <div className="mx-auto max-w-md text-xs text-[var(--text-3)]">
                  {t('emptyVisitsDesc')}
                </div>
              </div>
            ) : (
              <>
                {/* 宽屏表格 (>= 768px) */}
                <div className="hidden md:block overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-3 pl-5 pr-3 font-medium whitespace-nowrap">
                            {t('colVisitor')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('colHost')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('colExpectedAt')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('colPassCode')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('colNda')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('colStatus')}
                          </th>
                          <th className="py-3 pl-3 pr-5 text-right font-medium whitespace-nowrap">
                            {t('colActions')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {visits.map((v) => {
                          const canApprove =
                            currentUser &&
                            (currentUser.isAdmin ||
                              v.hostUserid === currentUser.userid)
                          const canCheck =
                            currentUser &&
                            (currentUser.isAdmin ||
                              currentUser.isReception ||
                              v.hostUserid === currentUser.userid)
                          return (
                            <tr
                              key={v.id}
                              onClick={() => openDetail(v)}
                              className="cursor-pointer transition-colors vs-hover-block"
                            >
                              <td className="py-3 pl-5 pr-3">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-semibold text-[13px] text-[var(--text)]">
                                      {v.visitorName}
                                    </span>
                                    {v.companionCount > 1 ? (
                                      <span className="rounded-full bg-[var(--fill)] px-1.5 py-0.5 text-[10px] text-[var(--text-2)] tabular-nums">
                                        {v.companionCount}
                                        {t('peopleUnit')}
                                      </span>
                                    ) : null}
                                    {v.parkingSpotCode ? (
                                      <span className="rounded-full bg-[var(--primary-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--primary-text)]">
                                        {v.parkingSpotCode}
                                      </span>
                                    ) : null}
                                    {v.isOverstay ? (
                                      <span className="rounded-full bg-[var(--danger-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--danger-text)]">
                                        {t('overstayTag')}
                                      </span>
                                    ) : null}
                                  </div>
                                  <div className="mt-0.5 flex flex-wrap gap-x-2 text-[11px] text-[var(--text-3)]">
                                    <span className="tabular-nums">
                                      {v.visitorPhone}
                                    </span>
                                    {v.visitorCompany ? (
                                      <span className="max-w-[200px] truncate">
                                        {v.visitorCompany}
                                      </span>
                                    ) : null}
                                    {v.plateNumber ? (
                                      <span>{v.plateNumber}</span>
                                    ) : null}
                                  </div>
                                </div>
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap">
                                <UserChip
                                  userid={v.hostUserid}
                                  name={v.hostName}
                                />
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap tabular-nums text-[var(--text-2)]">
                                {v.expectedAt.replace('T', ' ')}
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap">
                                {v.status === 'pending' ||
                                v.status === 'rejected' ||
                                v.status === 'cancelled' ? (
                                  <span className="text-[var(--text-4)]">—</span>
                                ) : (
                                  <span className="font-mono font-semibold text-[var(--primary-text)]">
                                    {v.passCode}
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap">
                                <NdaStatusBadge
                                  requireNda={v.requireNda}
                                  ndaSigned={v.ndaSigned}
                                />
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap">
                                <VisitStatusBadge status={v.status} />
                              </td>
                              <td
                                className="py-3 pl-3 pr-5 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  {v.status === 'pending' && canApprove ? (
                                    <button
                                      type="button"
                                      onClick={(e) =>
                                        void handleQuickApprove(v, e)
                                      }
                                      className="inline-flex h-7 items-center rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                                    >
                                      {t('actionApprove')}
                                    </button>
                                  ) : null}
                                  {v.status === 'approved' ||
                                  v.status === 'checked_in' ? (
                                    <button
                                      type="button"
                                      onClick={() => openBadgePrint(v)}
                                      title={t('actionPrintBadge')}
                                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] vs-hover-fill hover:text-[var(--text)]"
                                    >
                                      <Printer className="h-3.5 w-3.5" />
                                      <span>{t('actionPrintBadge')}</span>
                                    </button>
                                  ) : null}
                                  {v.status === 'approved' ? (
                                    <button
                                      type="button"
                                      onClick={() => openVisitShare(v)}
                                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] vs-hover-fill hover:text-[var(--text)]"
                                    >
                                      <QrCode className="h-3.5 w-3.5" />
                                      <span>{t('actionSharePass')}</span>
                                    </button>
                                  ) : null}
                                  {v.status === 'checked_in' && canCheck ? (
                                    <button
                                      type="button"
                                      onClick={(e) =>
                                        void handleQuickCheckout(v, e)
                                      }
                                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                                    >
                                      <LogOut className="h-3.5 w-3.5" />
                                      <span>{t('actionCheckout')}</span>
                                    </button>
                                  ) : null}
                                  <button
                                    type="button"
                                    onClick={() => openDetail(v)}
                                    className="inline-flex h-7 items-center rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] vs-hover-fill hover:text-[var(--text)]"
                                  >
                                    {t('actionView')}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* 窄屏卡片 (< 768px) */}
                <div className="space-y-2.5 md:hidden">
                  {visits.map((v) => {
                    const canApprove =
                      currentUser &&
                      (currentUser.isAdmin ||
                        v.hostUserid === currentUser.userid)
                    const canCheck =
                      currentUser &&
                      (currentUser.isAdmin ||
                        currentUser.isReception ||
                        v.hostUserid === currentUser.userid)
                    return (
                      <div
                        key={v.id}
                        onClick={() => openDetail(v)}
                        className="rounded-2xl bg-[var(--block)] p-4 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[15px] font-semibold text-[var(--text)]">
                                {v.visitorName}
                              </span>
                              {v.companionCount > 1 ? (
                                <span className="rounded-full bg-[var(--fill)] px-1.5 py-0.5 text-[10px] text-[var(--text-2)] tabular-nums">
                                  {v.companionCount}
                                  {t('peopleUnit')}
                                </span>
                              ) : null}
                              {v.status !== 'pending' &&
                              v.status !== 'rejected' &&
                              v.status !== 'cancelled' ? (
                                <span className="font-mono text-xs font-semibold text-[var(--primary-text)]">
                                  {v.passCode}
                                </span>
                              ) : null}
                              {v.parkingSpotCode ? (
                                <span className="rounded-full bg-[var(--primary-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--primary-text)]">
                                  {v.parkingSpotCode}
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-0.5 text-xs text-[var(--text-3)]">
                              {v.visitorCompany || v.visitorPhone}
                            </div>
                          </div>
                          <VisitStatusBadge status={v.status} />
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                          <span className="tabular-nums">
                            {v.expectedAt.replace('T', ' ')}
                          </span>
                          <span>
                            {t('fieldHost')}：{v.hostName}
                          </span>
                          <NdaStatusBadge
                            requireNda={v.requireNda}
                            ndaSigned={v.ndaSigned}
                          />
                          {v.isOverstay ? (
                            <span className="rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--danger-text)]">
                              {t('overstayTag')}
                            </span>
                          ) : null}
                        </div>

                        <div
                          className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--separator)] pt-2.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {v.status === 'pending' && canApprove ? (
                            <button
                              type="button"
                              onClick={(e) => void handleQuickApprove(v, e)}
                              className="inline-flex h-8 items-center rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                            >
                              {t('actionApprove')}
                            </button>
                          ) : null}
                          {v.status === 'approved' ||
                          v.status === 'checked_in' ? (
                            <button
                              type="button"
                              onClick={() => openBadgePrint(v)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)]"
                            >
                              <Printer className="h-3.5 w-3.5" />
                              <span>{t('actionPrintBadge')}</span>
                            </button>
                          ) : null}
                          {v.status === 'approved' && canCheck ? (
                            <button
                              type="button"
                              onClick={() => openDetail(v)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                            >
                              <LogIn className="h-3.5 w-3.5" />
                              <span>{t('actionCheckin')}</span>
                            </button>
                          ) : null}
                          {v.status === 'checked_in' && canCheck ? (
                            <button
                              type="button"
                              onClick={(e) => void handleQuickCheckout(v, e)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                            >
                              <LogOut className="h-3.5 w-3.5" />
                              <span>{t('actionCheckout')}</span>
                            </button>
                          ) : null}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </div>
        ) : tab === 'checkin' ? (
          <CheckinWorkbench
            todayQueue={todayQueue}
            overstayVisits={overstayVisits}
            parkingSpots={parkingSpots}
            onSelectVisit={openDetail}
            onPrintBadge={openBadgePrint}
            onCheckOverstays={handleCheckOverstays}
            onChanged={() => void loadAll()}
          />
        ) : tab === 'analytics' ? (
          <AnalyticsTab
            analytics={analytics}
            currentUser={currentUser}
            onReload={() => void loadAll()}
          />
        ) : (
          <FrequentBlacklistTab
            currentUser={currentUser}
            frequentVisitors={frequentVisitors}
            blacklistRules={blacklistRules}
            blacklistLogs={blacklistLogs}
            onQuickInvite={(fv) => openNewInvite(fv)}
            onReload={() => void loadAll()}
          />
        )}
      </main>

      {/* 移动端筛选弹窗 */}
      <Modal
        open={mobileFilterOpen}
        onOpenChange={setMobileFilterOpen}
        title={
          <span className="inline-flex items-center gap-1.5">
            <Filter className="h-4 w-4" />
            <span>{t('filter')}</span>
          </span>
        }
        maxWidthClassName="max-w-sm"
        footer={
          <>
            {hasAnyFilter ? (
              <button
                type="button"
                onClick={() => {
                  resetFilters()
                  setMobileFilterOpen(false)
                }}
                className="inline-flex h-9 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
              >
                {t('reset')}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setMobileFilterOpen(false)}
              className="inline-flex h-9 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white"
            >
              {t('confirm')}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('colStatus')}
            </label>
            <AppSelect
              value={statusFilter}
              onValueChange={setStatusFilter}
              options={[
                { value: 'all', label: t('statusAll') },
                { value: 'pending', label: t('statusPending') },
                { value: 'approved', label: t('statusApproved') },
                { value: 'checked_in', label: t('statusCheckedIn') },
                { value: 'checked_out', label: t('statusCheckedOut') },
                { value: 'rejected', label: t('statusRejected') },
                { value: 'cancelled', label: t('statusCancelled') },
              ]}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              来源
            </label>
            <AppSelect
              value={sourceFilter}
              onValueChange={setSourceFilter}
              options={[
                { value: 'all', label: t('sourceAll') },
                { value: 'invite', label: t('sourceInvite') },
                { value: 'public', label: t('sourcePublic') },
                { value: 'kiosk', label: t('sourceKiosk') },
              ]}
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="min-w-0 space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('dateFrom')}
              </label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="vs-input"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('dateTo')}
              </label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="vs-input"
              />
            </div>
          </div>
        </div>
      </Modal>

      {/* 邀约创建/编辑抽屉 */}
      <InviteDrawer
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        editingVisit={editingVisit}
        prefillFrequent={prefillFrequent}
        currentUser={currentUser}
        settings={settings}
        hosts={hosts}
        frequentVisitors={frequentVisitors}
        parkingSpots={parkingSpots}
        onSaved={(saved, isNew) => {
          void loadAll()
          if (isNew) {
            setDetailVisitId(saved.id)
            setDetailInitial(saved)
            setDetailOpen(true)
          }
        }}
      />

      {/* 访客详情与通行码抽屉 */}
      <VisitDetailDrawer
        open={detailOpen}
        onOpenChange={setDetailOpen}
        visitId={detailVisitId}
        initialVisit={detailInitial}
        currentUser={currentUser}
        onEdit={(v) => {
          setDetailOpen(false)
          setEditingVisit(v)
          setPrefillFrequent(null)
          setInviteOpen(true)
        }}
        onShare={(v) => openVisitShare(v)}
        onPrintBadge={(v) => openBadgePrint(v)}
        onChanged={() => void loadAll()}
      />

      {/* 胸牌打印预览弹窗 */}
      <BadgePrintModal
        open={badgeOpen}
        onOpenChange={setBadgeOpen}
        visit={badgeVisit}
      />

      {/* 分享、网页嵌入与 Kiosk 终端弹窗 */}
      <ShareDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        mode={shareMode}
        passToken={shareVisit?.passToken}
        passCode={shareVisit?.passCode}
        visitorName={shareVisit?.visitorName}
      />

      {/* 管理员设置抽屉 */}
      <SettingsDrawer
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        settings={settings}
        onSaved={(next) => {
          setSettings(next)
          void loadAll()
        }}
      />
    </div>
  )
}
