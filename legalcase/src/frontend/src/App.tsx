import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Bookmark,
  Calculator,
  CalendarClock,
  Check,
  Download,
  FileSpreadsheet,
  Filter,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { api } from '@/lib/api'
import { hostConfirm, hostToast, initHostBridge } from '@/lib/dootask'
import { I18nProvider, formatMoney, useI18n, type Lang } from '@/lib/i18n'
import type {
  CaseItem,
  DashboardData,
  DeadlineItem,
  HolidayItem,
  OutboxItem,
  RoleBindingItem,
  SavedViewItem,
  UserProfile,
} from '@/lib/types'
import { AppSelect } from '@/components/AppSelect'
import {
  AppLogoMark,
  CountBadge,
  PrimaryButton,
  SecondaryButton,
  StatusPill,
  caseStatusTone,
  deadlineStatusTone,
  privilegeTone,
} from '@/components/CommonUI'

const CaseIntakeDrawer = lazy(() => import('@/components/CaseIntakeDrawer'))
const CaseDetailDrawer = lazy(() => import('@/components/CaseDetailDrawer'))
const ExternalPortalPage = lazy(() => import('@/pages/ExternalPortalPage'))
const CsvImportModal = lazy(() =>
  import('@/components/UtilityModals').then((m) => ({ default: m.CsvImportModal })),
)
const DeadlineCalcModal = lazy(() =>
  import('@/components/UtilityModals').then((m) => ({ default: m.DeadlineCalcModal })),
)

type MainTab = 'overview' | 'cases' | 'deadlines' | 'governance'

function WorkspaceApp({ theme }: { theme: 'light' | 'dark' }) {
  const { t, lang } = useI18n()
  const [tab, setTab] = useState<MainTab>('overview')
  const [user, setUser] = useState<UserProfile | null>(null)
  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [cases, setCases] = useState<CaseItem[]>([])
  const [deadlines, setDeadlines] = useState<DeadlineItem[]>([])
  const [views, setViews] = useState<SavedViewItem[]>([])
  const [outbox, setOutbox] = useState<OutboxItem[]>([])
  const [holidays, setHolidays] = useState<HolidayItem[]>([])
  const [roleBindings, setRoleBindings] = useState<RoleBindingItem[]>([])
  const [hasLoaded, setHasLoaded] = useState(false)
  const [authError, setAuthError] = useState('')

  // Structured authorized case filters (NO global search:)
  const [caseNoFilter, setCaseNoFilter] = useState('')
  const [jurisdictionFilter, setJurisdictionFilter] = useState('all')
  const [stageFilter, setStageFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [dlStatusFilter, setDlStatusFilter] = useState('all')
  const [showMobileFilters, setShowMobileFilters] = useState(false)
  const [savingView, setSavingView] = useState(false)
  const [newViewName, setNewViewName] = useState('')

  // Drawers & modals (each lazy component has its own independent <Suspense>)
  const [intakeOpen, setIntakeOpen] = useState(false)
  const [detailCaseId, setDetailCaseId] = useState<string | null>(null)
  const [detailInitialTab, setDetailInitialTab] = useState<string>('overview')
  const [detailOpen, setDetailOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [calcOpen, setCalcOpen] = useState(false)

  // Governance role binding quick form
  const [rbUid, setRbUid] = useState('')
  const [rbName, setRbName] = useState('')
  const [rbRole, setRbRole] = useState('counsel')
  const [rbExportPriv, setRbExportPriv] = useState(false)
  const [rbShareExt, setRbShareExt] = useState(false)

  const filterInputRef = useRef<HTMLInputElement | null>(null)
  const deepLinkConsumed = useRef(false)

  const loadWorkspace = useCallback(async () => {
    try {
      const [meRes, dashRes, casesRes, dlRes, viewRes] = await Promise.all([
        api.getMe(),
        api.getDashboard(),
        api.listCases({
          caseNo: caseNoFilter,
          jurisdiction: jurisdictionFilter,
          stage: stageFilter,
          status: statusFilter,
        }),
        api.listDeadlines({ status: dlStatusFilter }),
        api.listViews(),
      ])
      setUser(meRes.user)
      setDashboard(dashRes)
      setCases(casesRes.items)
      setDeadlines(dlRes.items)
      setViews(viewRes.items)
      setAuthError('')
      setHasLoaded(true)
    } catch (err) {
      setHasLoaded(true)
      const msg = err instanceof Error ? err.message : '加载失败'
      setAuthError(msg)
    }
  }, [caseNoFilter, jurisdictionFilter, stageFilter, statusFilter, dlStatusFilter])

  const loadGovernance = useCallback(async () => {
    try {
      const [obRes, holRes] = await Promise.all([
        api.listOutbox(),
        api.listHolidays(),
      ])
      setOutbox(obRes.items)
      setHolidays(holRes.items)
      if (user?.isAdmin || user?.isLegalHead || user?.isAuditor || user?.isCompliance) {
        const rbRes = await api.listRoleBindings().catch(() => ({ items: [] }))
        setRoleBindings(rbRes.items)
      }
    } catch {
      // ignore
    }
  }, [user])

  useEffect(() => {
    void loadWorkspace()
  }, [loadWorkspace])

  useEffect(() => {
    if (tab === 'governance') {
      void loadGovernance()
    }
  }, [tab, loadGovernance])

  // Consume deep-link ?case_id=... (or ?caseId=...) & optional ?detail_tab=... from unified search
  useEffect(() => {
    if (!hasLoaded || authError || deepLinkConsumed.current) return
    const sp = new URLSearchParams(window.location.search)
    const cid = sp.get('case_id') || sp.get('caseId')
    if (!cid) return
    deepLinkConsumed.current = true
    const targetTab = sp.get('detail_tab') || 'overview'
    sp.delete('case_id')
    sp.delete('caseId')
    sp.delete('detail_tab')
    const nextUrl = `${window.location.pathname}${sp.toString() ? `?${sp.toString()}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    setDetailCaseId(cid)
    setDetailInitialTab(targetTab)
    setDetailOpen(true)
  }, [hasLoaded, authError])

  // Bare `/` shortcut focuses authorized caseNo filter when not typing in an input (never hijacks host shortcuts)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return
      e.preventDefault()
      setTab('cases')
      window.setTimeout(() => filterInputRef.current?.focus(), 40)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const activeFilterCount =
    (caseNoFilter.trim() ? 1 : 0) +
    (jurisdictionFilter !== 'all' ? 1 : 0) +
    (stageFilter !== 'all' ? 1 : 0) +
    (statusFilter !== 'all' ? 1 : 0)

  const resetFilters = () => {
    setCaseNoFilter('')
    setJurisdictionFilter('all')
    setStageFilter('all')
    setStatusFilter('all')
  }

  const applySavedView = (v: SavedViewItem) => {
    setCaseNoFilter(v.filters.caseNo || '')
    setJurisdictionFilter(v.filters.jurisdiction || 'all')
    setStageFilter(v.filters.stage || 'all')
    setStatusFilter(v.filters.status || 'all')
    setTab('cases')
  }

  const handleSaveView = async () => {
    if (!newViewName.trim()) return
    try {
      await api.createView({
        name: newViewName.trim(),
        filters: {
          caseNo: caseNoFilter.trim(),
          jurisdiction: jurisdictionFilter === 'all' ? '' : jurisdictionFilter,
          stage: stageFilter === 'all' ? '' : stageFilter,
          status: statusFilter === 'all' ? '' : statusFilter,
        },
        isShared: Boolean(user?.isAdmin || user?.isLegalHead),
      })
      setNewViewName('')
      setSavingView(false)
      await hostToast('success', lang === 'zh' ? '筛选视图已保存' : 'View saved')
      await loadWorkspace()
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '保存失败')
    }
  }

  const handleOpenCaseDetail = (id: string) => {
    setDetailCaseId(id)
    setDetailInitialTab('overview')
    setDetailOpen(true)
  }

  const handleExport = async (includePrivileged: boolean) => {
    if (includePrivileged) {
      const ok = await hostConfirm({
        title: lang === 'zh' ? '确认含特权字段导出' : 'Export Privileged Fields',
        content:
          lang === 'zh'
            ? '即将导出包含内部策略笔记等特权字段的当前筛选案件 CSV（冲突冻结案件仍保持脱敏），操作将按授权口径校验。是否继续？'
            : 'Export current filtered matters including privileged strategy fields (conflict holds remain redacted)?',
      })
      if (!ok) return
    }
    try {
      await api.exportCasesCsv(
        {
          caseNo: caseNoFilter.trim() || undefined,
          jurisdiction: jurisdictionFilter === 'all' ? undefined : jurisdictionFilter,
          stage: stageFilter === 'all' ? undefined : stageFilter,
          status: statusFilter === 'all' ? undefined : statusFilter,
        },
        includePrivileged,
      )
      await hostToast('success', lang === 'zh' ? '已导出当前筛选口径 CSV' : 'CSV exported')
    } catch (err) {
      await hostToast('error', err instanceof Error ? err.message : '导出失败')
    }
  }

  const navItems: Array<{ id: MainTab; label: string; badge?: number; tone?: 'danger' | 'neutral' }> = [
    { id: 'overview', label: t('tabOverview') },
    { id: 'cases', label: t('tabCases'), badge: dashboard?.totalCases },
    {
      id: 'deadlines',
      label: t('tabDeadlines'),
      badge: dashboard?.overdueDeadlines || dashboard?.pendingDeadlines,
      tone: (dashboard?.overdueDeadlines ?? 0) > 0 ? 'danger' : 'neutral',
    },
    {
      id: 'governance',
      label: t('tabGovernance'),
      badge: dashboard?.conflictHoldCases,
      tone: (dashboard?.conflictHoldCases ?? 0) > 0 ? 'danger' : 'neutral',
    },
  ]

  const conflictHoldCases = cases.filter((c) => c.status === 'conflict_hold')

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      <Toaster theme={theme} position="top-center" richColors />

      {/* Top Transparent Header aligned with host capsule */}
      <header className="lc-app-header justify-between">
        <div className="flex min-w-0 items-center gap-2.5 md:gap-4">
          <div className="flex min-w-0 items-center gap-2">
            <AppLogoMark size={28} />
            <span className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
              {t('appTitle')}
            </span>
          </div>

          {/* Desktop segmented tabs: exact rounded-[12px] p-0.5 + rounded-[10px] h-[28px] */}
          <nav
            aria-label="Primary"
            className="hidden items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
          >
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-[13px] font-medium whitespace-nowrap transition-colors select-none ${
                  tab === item.id
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={
                  tab === item.id
                    ? { boxShadow: 'var(--segment-shadow)' }
                    : undefined
                }
              >
                <span className="leading-none">{item.label}</span>
                {item.badge ? (
                  <CountBadge count={item.badge} tone={item.tone} />
                ) : null}
              </button>
            ))}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setCalcOpen(true)}
            title={t('calcDeadline')}
            aria-label={t('calcDeadline')}
            className="hidden h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] transition-colors md:inline-flex"
          >
            <Calculator className="h-3.5 w-3.5" />
            <span>{t('calcDeadline')}</span>
          </button>
          <button
            type="button"
            onClick={() => setIntakeOpen(true)}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 md:px-3 text-xs font-medium text-white whitespace-nowrap select-none hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] transition-colors"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="md:hidden">{t('newCaseShort')}</span>
            <span className="hidden md:inline">{t('newCase')}</span>
          </button>
        </div>
      </header>

      {/* Mobile Primary Segmented Tab Bar */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="grid grid-cols-4 gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex h-[28px] items-center justify-center gap-1 rounded-[10px] px-1 text-xs font-medium whitespace-nowrap transition-colors select-none ${
                tab === item.id
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)]'
              }`}
              style={
                tab === item.id
                  ? { boxShadow: 'var(--segment-shadow)' }
                  : undefined
              }
            >
              <span className="leading-none">{item.label}</span>
              {item.badge ? (
                <CountBadge count={item.badge} tone={item.tone} />
              ) : null}
            </button>
          ))}
        </div>
      </div>

      {/* Main Scrollable Workspace: desktop pt-4 (16px exact gap below header), mobile pt-0 */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {authError && !dashboard ? (
          <div className="rounded-2xl bg-[var(--block)] p-6 text-center space-y-2">
            <ShieldAlert className="mx-auto h-7 w-7 text-[var(--danger-text)]" />
            <div className="text-sm font-semibold">{authError}</div>
            <SecondaryButton onClick={() => void loadWorkspace()}>
              <RefreshCw className="h-3.5 w-3.5" />
              {lang === 'zh' ? '重试加载' : 'Retry'}
            </SecondaryButton>
          </div>
        ) : !hasLoaded ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 rounded-2xl bg-[var(--block)] animate-pulse" />
            ))}
          </div>
        ) : (
          <>
            {/* TAB 1: OVERVIEW DASHBOARD */}
            {tab === 'overview' && dashboard && (
              <div className="space-y-4">
                {/* Conflict hold alert banner if any */}
                {dashboard.conflictHoldCases > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--danger-soft)] px-4 py-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--danger-text)]" />
                      <span className="text-[13px] font-medium text-[var(--danger-text)]">
                        {lang === 'zh'
                          ? `当前有 ${dashboard.conflictHoldCases} 件立项申请因利益冲突命中处于冻结状态，需合规审查官处理后方可立项。`
                          : `${dashboard.conflictHoldCases} matter(s) frozen on conflict hold pending compliance review.`}
                      </span>
                    </div>
                    <SecondaryButton
                      size="sm"
                      danger
                      onClick={() => {
                        setStatusFilter('conflict_hold')
                        setTab('cases')
                      }}
                    >
                      {lang === 'zh' ? '立即查看' : 'Review Now'}
                    </SecondaryButton>
                  </div>
                )}

                {/* 4-column KPI Grid */}
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter('active')
                      setTab('cases')
                    }}
                    className="lc-card-hover rounded-2xl bg-[var(--block)] p-4 text-left"
                  >
                    <div className="text-xs text-[var(--text-3)]">{t('kpiActiveCases')}</div>
                    <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--text)]">
                      {dashboard.activeCases}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                      {lang === 'zh'
                        ? `待结案 ${dashboard.pendingCloseCases} · 中止 ${dashboard.stayedCases} · 归档 ${dashboard.closedCases}`
                        : `Pending ${dashboard.pendingCloseCases} · Stayed ${dashboard.stayedCases} · Closed ${dashboard.closedCases}`}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter('conflict_hold')
                      setTab('cases')
                    }}
                    className="lc-card-hover rounded-2xl bg-[var(--block)] p-4 text-left"
                  >
                    <div className="text-xs text-[var(--text-3)]">{t('kpiConflictHold')}</div>
                    <div
                      className={`mt-1.5 text-2xl font-bold tabular-nums ${
                        dashboard.conflictHoldCases > 0
                          ? 'text-[var(--danger-text)]'
                          : 'text-[var(--primary-text)]'
                      }`}
                    >
                      {dashboard.conflictHoldCases}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-3)]">
                      {lang === 'zh' ? '命中未决禁止开放特权策略' : 'Privileged strategy locked'}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setTab('deadlines')}
                    className="lc-card-hover rounded-2xl bg-[var(--block)] p-4 text-left"
                  >
                    <div className="text-xs text-[var(--text-3)]">{t('kpiUpcomingDeadlines')}</div>
                    <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
                      <span className="text-2xl font-bold text-[var(--text)]">
                        {dashboard.pendingDeadlines}
                      </span>
                      {dashboard.overdueDeadlines > 0 ? (
                        <span className="text-xs font-semibold text-[var(--danger-text)]">
                          ({dashboard.overdueDeadlines} {lang === 'zh' ? '逾期' : 'overdue'})
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-3)]">
                      {lang === 'zh' ? '支持 CN/HK/US 法定日历顺延' : 'Statutory holiday roll-forward'}
                    </div>
                  </button>

                  <div className="rounded-2xl bg-[var(--block)] p-4 text-left">
                    <div className="text-xs text-[var(--text-3)]">{t('kpiExposureCny')}</div>
                    <div className="mt-1.5 truncate text-xl font-bold tabular-nums text-[var(--text)] md:text-2xl">
                      {formatMoney(dashboard.totalExposureCnyCents, 'CNY')}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                      {t('kpiEvidence')} {dashboard.evidenceTotal} · {t('kpiExternalGrants')}{' '}
                      {dashboard.activeExternalGrants}
                    </div>
                  </div>
                </div>

                {/* Two-column Workspace Panels */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  {/* Upcoming Statutory Deadlines */}
                  <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 lg:col-span-7 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <CalendarClock className="h-4 w-4 text-[var(--primary-text)]" />
                        <h2 className="text-sm font-semibold">{t('upcomingDeadlinesTitle')}</h2>
                      </div>
                      <SecondaryButton size="sm" onClick={() => setTab('deadlines')}>
                        {lang === 'zh' ? '全部期限' : 'All Deadlines'}
                      </SecondaryButton>
                    </div>
                    {dashboard.upcomingDeadlines.length === 0 ? (
                      <div className="py-8 text-center text-xs text-[var(--text-3)]">
                        {t('emptyDeadlines')}
                      </div>
                    ) : (
                      <div className="divide-y divide-[var(--separator)] -mx-4 md:-mx-5">
                        {dashboard.upcomingDeadlines.map((dl) => (
                          <div
                            key={dl.id}
                            className="lc-hover-block flex flex-wrap items-center justify-between gap-2 px-4 py-3 md:px-5 transition-colors"
                          >
                            <button
                              type="button"
                              onClick={() => handleOpenCaseDetail(dl.caseId)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-xs text-[var(--text-3)]">
                                  {dl.caseNo}
                                </span>
                                <span className="truncate text-[13px] font-medium text-[var(--text)]">
                                  {dl.title}
                                </span>
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--text-3)] tabular-nums">
                                <span>{dl.effectiveDueDate}</span>
                                <span>{dl.calendarCode}</span>
                                <span>{dl.assignedName}</span>
                              </div>
                            </button>
                            <div className="flex shrink-0 items-center gap-2">
                              <StatusPill
                                label={t(`dl_${dl.status}`)}
                                tone={deadlineStatusTone(dl.status)}
                              />
                              {!dl.acknowledgedAt ? (
                                <SecondaryButton
                                  size="sm"
                                  onClick={async () => {
                                    await api.updateDeadline(dl.id, {
                                      action: 'acknowledge',
                                      expectedVersion: dl.version,
                                    })
                                    await hostToast('success', lang === 'zh' ? '已确认收到期限' : 'Acknowledged')
                                    await loadWorkspace()
                                  }}
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  {t('acknowledge')}
                                </SecondaryButton>
                              ) : null}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Recent Audit Events & Breakdown */}
                  <div className="space-y-4 lg:col-span-5">
                    <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-3">
                      <div className="flex items-center gap-2">
                        <Scale className="h-4 w-4 text-[var(--info-text)]" />
                        <h2 className="text-sm font-semibold">{t('jurisdictionDist')}</h2>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {dashboard.byJurisdiction.map((j) => (
                          <button
                            key={j.jurisdiction}
                            type="button"
                            onClick={() => {
                              setJurisdictionFilter(j.jurisdiction)
                              setTab('cases')
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--fill)] px-3 py-1.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)] transition-colors"
                          >
                            <span>{j.jurisdiction}</span>
                            <CountBadge count={j.count} />
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-3">
                      <h2 className="text-sm font-semibold">{t('recentEventsTitle')}</h2>
                      <div className="space-y-2.5">
                        {dashboard.recentEvents.slice(0, 6).map((ev) => (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => handleOpenCaseDetail(ev.caseId)}
                            className="block w-full rounded-xl bg-[var(--block-2)] px-3 py-2 text-left text-xs hover:bg-[var(--fill)] transition-colors"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-[var(--text)] truncate">
                                {ev.actorName || 'System'}
                              </span>
                              <span className="shrink-0 text-[11px] text-[var(--text-3)] tabular-nums">
                                {ev.createdAt.slice(0, 10)}
                              </span>
                            </div>
                            <div className="mt-0.5 line-clamp-2 text-[var(--text-2)]">
                              {ev.summary}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: CASES LIST (Wide Table + Mobile Cards + Saved Views + Authorized Filters) */}
            {tab === 'cases' && (
              <div className="space-y-3">
                {/* Saved Views strip */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={resetFilters}
                    className={`inline-flex h-7 items-center gap-1 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                      activeFilterCount === 0
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--block)] text-[var(--text-2)] lc-hover-block'
                    }`}
                  >
                    {lang === 'zh' ? '全部授权案件' : 'All Matters'}
                  </button>
                  {views.map((v) => (
                    <div
                      key={v.id}
                      className="inline-flex h-7 items-center rounded-full bg-[var(--block)] pl-3 pr-1.5 text-xs text-[var(--text-2)]"
                    >
                      <button
                        type="button"
                        onClick={() => applySavedView(v)}
                        className="inline-flex items-center gap-1 hover:text-[var(--text)] whitespace-nowrap"
                      >
                        <Bookmark className="h-3 w-3 text-[var(--primary-text)]" />
                        <span>{v.name}</span>
                      </button>
                      {(user?.isAdmin || v.userid === user?.userid) && v.userid !== 0 ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await api.deleteView(v.id)
                            await loadWorkspace()
                          }}
                          className="ml-1 rounded-full p-0.5 text-[var(--text-3)] hover:text-[var(--danger-text)]"
                          aria-label="Delete view"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      ) : null}
                    </div>
                  ))}
                  {!savingView ? (
                    <button
                      type="button"
                      onClick={() => setSavingView(true)}
                      className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] hover:text-[var(--text)]"
                    >
                      <Plus className="h-3 w-3" />
                      {t('saveView')}
                    </button>
                  ) : (
                    <div className="inline-flex items-center gap-1">
                      <input
                        className="lc-input !h-7 !w-36 !text-xs"
                        value={newViewName}
                        onChange={(e) => setNewViewName(e.target.value)}
                        placeholder={lang === 'zh' ? '视图名称' : 'View name'}
                      />
                      <PrimaryButton size="sm" onClick={() => void handleSaveView()}>
                        {t('save')}
                      </PrimaryButton>
                      <SecondaryButton size="sm" onClick={() => setSavingView(false)}>
                        {t('cancel')}
                      </SecondaryButton>
                    </div>
                  )}
                </div>

                {/* Filter & Export Toolbar */}
                <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:justify-between">
                  <div className="flex flex-1 flex-wrap items-center gap-2">
                    <div className="relative min-w-0 flex-1 md:max-w-xs">
                      <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                      <input
                        ref={filterInputRef}
                        className="lc-input with-icon"
                        value={caseNoFilter}
                        onChange={(e) => setCaseNoFilter(e.target.value)}
                        placeholder={t('filterCaseNoPlaceholder')}
                      />
                    </div>

                    {/* Mobile Filter Toggle */}
                    <button
                      type="button"
                      onClick={() => setShowMobileFilters((v) => !v)}
                      className="inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] md:hidden"
                    >
                      <Filter className="h-3.5 w-3.5" />
                      <span>{lang === 'zh' ? '筛选' : 'Filters'}</span>
                      {activeFilterCount > 0 ? (
                        <CountBadge count={activeFilterCount} tone="primary" />
                      ) : null}
                    </button>

                    {/* Desktop inline pills */}
                    <div className="hidden items-center gap-2 md:flex">
                      <AppSelect
                        variant="pill"
                        value={jurisdictionFilter}
                        onValueChange={setJurisdictionFilter}
                        options={[
                          { value: 'all', label: t('allJurisdictions') },
                          { value: '中国大陆', label: '中国大陆' },
                          { value: '香港', label: '香港' },
                          { value: '新加坡', label: '新加坡' },
                          { value: '美国加州', label: '美国加州' },
                        ]}
                      />
                      <AppSelect
                        variant="pill"
                        value={statusFilter}
                        onValueChange={setStatusFilter}
                        options={[
                          { value: 'all', label: t('allStatuses') },
                          { value: 'conflict_hold', label: t('status_conflict_hold') },
                          { value: 'intake', label: t('status_intake') },
                          { value: 'opened', label: t('status_opened') },
                          { value: 'active', label: t('status_active') },
                          { value: 'stayed', label: t('status_stayed') },
                          { value: 'pending_close', label: t('status_pending_close') },
                          { value: 'closed', label: t('status_closed') },
                        ]}
                      />
                      <AppSelect
                        variant="pill"
                        value={stageFilter}
                        onValueChange={setStageFilter}
                        options={[
                          { value: 'all', label: t('allStages') },
                          { value: 'conflict_review', label: t('stage_conflict_review') },
                          { value: 'pleading', label: t('stage_pleading') },
                          { value: 'discovery', label: t('stage_discovery') },
                          { value: 'hearing', label: t('stage_hearing') },
                          { value: 'judgment', label: t('stage_judgment') },
                          { value: 'archive', label: t('stage_archive') },
                        ]}
                      />
                      {activeFilterCount > 0 && (
                        <SecondaryButton size="sm" onClick={resetFilters}>
                          <RotateCcw className="h-3.5 w-3.5" />
                          {t('resetFilters')}
                        </SecondaryButton>
                      )}
                    </div>
                  </div>

                  {/* Export & Import Actions */}
                  <div className="flex flex-wrap items-center gap-2">
                    <SecondaryButton size="sm" onClick={() => setImportOpen(true)}>
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      {t('importCsv')}
                    </SecondaryButton>
                    <SecondaryButton size="sm" onClick={() => void handleExport(false)}>
                      <Download className="h-3.5 w-3.5" />
                      {t('exportCsv')}
                    </SecondaryButton>
                    {(user?.isAdmin || user?.canExportPrivileged) && (
                      <SecondaryButton size="sm" onClick={() => void handleExport(true)}>
                        <Lock className="h-3.5 w-3.5" />
                        {t('exportPrivileged')}
                      </SecondaryButton>
                    )}
                  </div>
                </div>

                {/* Mobile expandable filter panel */}
                {showMobileFilters && (
                  <div className="grid grid-cols-1 gap-2 rounded-2xl bg-[var(--block)] p-3 md:hidden">
                    <AppSelect
                      value={jurisdictionFilter}
                      onValueChange={setJurisdictionFilter}
                      options={[
                        { value: 'all', label: t('allJurisdictions') },
                        { value: '中国大陆', label: '中国大陆' },
                        { value: '香港', label: '香港' },
                        { value: '新加坡', label: '新加坡' },
                      ]}
                    />
                    <AppSelect
                      value={statusFilter}
                      onValueChange={setStatusFilter}
                      options={[
                        { value: 'all', label: t('allStatuses') },
                        { value: 'conflict_hold', label: t('status_conflict_hold') },
                        { value: 'active', label: t('status_active') },
                        { value: 'opened', label: t('status_opened') },
                        { value: 'pending_close', label: t('status_pending_close') },
                        { value: 'stayed', label: t('status_stayed') },
                        { value: 'closed', label: t('status_closed') },
                      ]}
                    />
                    {activeFilterCount > 0 && (
                      <SecondaryButton onClick={resetFilters}>
                        {t('resetFilters')}
                      </SecondaryButton>
                    )}
                  </div>
                )}

                {/* Empty State */}
                {cases.length === 0 ? (
                  <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-sm text-[var(--text-3)]">
                    {t('emptyCases')}
                  </div>
                ) : (
                  <>
                    {/* Desktop Table (>= 768px) */}
                    <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                      <div className="min-w-0 overflow-x-auto">
                        <table className="w-full border-collapse text-left text-[13px]">
                          <thead>
                            <tr className="border-b border-[var(--separator)] text-xs text-[var(--text-3)]">
                              <th className="py-3 pr-3 pl-4 font-medium whitespace-nowrap">
                                {lang === 'zh' ? '内部/外部案号' : 'Case / Docket No.'}
                              </th>
                              <th className="px-3 py-3 font-medium whitespace-nowrap">
                                {lang === 'zh' ? '案件名称与机构' : 'Matter & Forum'}
                              </th>
                              <th className="px-3 py-3 font-medium whitespace-nowrap">
                                {lang === 'zh' ? '法域' : 'Jurisdiction'}
                              </th>
                              <th className="px-3 py-3 font-medium whitespace-nowrap">
                                {lang === 'zh' ? '状态 / 阶段' : 'Status / Stage'}
                              </th>
                              <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                                {lang === 'zh' ? '争议金额' : 'Exposure'}
                              </th>
                              <th className="px-3 py-3 font-medium whitespace-nowrap">
                                {lang === 'zh' ? '主办与开庭日' : 'Owner & Hearing'}
                              </th>
                              <th className="py-3 pr-4 pl-3 text-right font-medium whitespace-nowrap">
                                {lang === 'zh' ? '特权级别' : 'Privilege'}
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--separator)]">
                            {cases.map((c) => (
                              <tr
                                key={c.id}
                                onClick={() => handleOpenCaseDetail(c.id)}
                                className="lc-hover-block cursor-pointer transition-colors"
                              >
                                <td className="py-3.5 pr-3 pl-4 align-top whitespace-nowrap">
                                  <div className="font-mono text-xs font-semibold text-[var(--text)]">
                                    {c.caseNo}
                                  </div>
                                  {c.externalDocketNo ? (
                                    <div className="mt-0.5 max-w-[170px] truncate text-[11px] text-[var(--text-3)]">
                                      {c.externalDocketNo}
                                    </div>
                                  ) : null}
                                </td>
                                <td className="max-w-[320px] px-3 py-3.5 align-top">
                                  <div className="font-medium text-[var(--text)] line-clamp-1">
                                    {c.title}
                                  </div>
                                  <div className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                                    {c.forum || t(`type_${c.caseType}`)}
                                  </div>
                                </td>
                                <td className="px-3 py-3.5 align-top whitespace-nowrap text-xs text-[var(--text-2)]">
                                  {c.jurisdiction}
                                </td>
                                <td className="px-3 py-3.5 align-top whitespace-nowrap">
                                  <div className="flex items-center gap-1.5">
                                    <StatusPill
                                      label={t(`status_${c.status}`)}
                                      tone={caseStatusTone(c.status)}
                                    />
                                    <span className="text-xs text-[var(--text-3)]">
                                      {t(`stage_${c.stage}`)}
                                    </span>
                                  </div>
                                </td>
                                <td className="px-3 py-3.5 text-right align-top font-medium tabular-nums whitespace-nowrap">
                                  {formatMoney(c.disputeAmountCents, c.currency)}
                                </td>
                                <td className="px-3 py-3.5 align-top whitespace-nowrap text-xs">
                                  <div className="text-[var(--text)]">{c.ownerName}</div>
                                  <div className="mt-0.5 text-[var(--text-3)] tabular-nums">
                                    {c.hearingDate || '-'}
                                  </div>
                                </td>
                                <td className="py-3.5 pr-4 pl-3 text-right align-top whitespace-nowrap">
                                  <StatusPill
                                    label={t(`priv_${c.privilegeLevel}`)}
                                    tone={privilegeTone(c.privilegeLevel)}
                                  />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Mobile Cards (< 768px) */}
                    <div className="space-y-2.5 md:hidden">
                      {cases.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => handleOpenCaseDetail(c.id)}
                          className="block w-full rounded-2xl bg-[var(--block)] p-4 text-left space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-mono text-xs font-semibold text-[var(--text-2)]">
                              {c.caseNo}
                            </span>
                            <StatusPill
                              label={t(`status_${c.status}`)}
                              tone={caseStatusTone(c.status)}
                            />
                          </div>
                          <div className="text-sm font-semibold leading-snug text-[var(--text)]">
                            {c.title}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                            <span>{c.jurisdiction}</span>
                            <span>{t(`stage_${c.stage}`)}</span>
                            <span>{c.ownerName}</span>
                            {c.hearingDate ? (
                              <span className="tabular-nums">
                                {lang === 'zh' ? '开庭' : 'Hearing'} {c.hearingDate}
                              </span>
                            ) : null}
                          </div>
                          <div className="flex items-center justify-between pt-1">
                            <span className="text-xs font-semibold tabular-nums text-[var(--text)]">
                              {formatMoney(c.disputeAmountCents, c.currency)}
                            </span>
                            <StatusPill
                              label={t(`priv_${c.privilegeLevel}`)}
                              tone={privilegeTone(c.privilegeLevel)}
                            />
                          </div>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* TAB 3: DEADLINES TRACKER */}
            {tab === 'deadlines' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <AppSelect
                      variant="pill"
                      value={dlStatusFilter}
                      onValueChange={setDlStatusFilter}
                      options={[
                        { value: 'all', label: t('allStatuses') },
                        { value: 'pending', label: t('dl_pending') },
                        { value: 'escalated', label: t('dl_escalated') },
                        { value: 'paused', label: t('dl_paused') },
                        { value: 'completed', label: t('dl_completed') },
                      ]}
                    />
                  </div>
                  <SecondaryButton size="sm" onClick={() => setCalcOpen(true)}>
                    <Calculator className="h-3.5 w-3.5" />
                    {t('calcDeadline')}
                  </SecondaryButton>
                </div>

                {deadlines.length === 0 ? (
                  <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-sm text-[var(--text-3)]">
                    {t('emptyDeadlines')}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {deadlines.map((dl) => (
                      <div
                        key={dl.id}
                        className="rounded-2xl bg-[var(--block)] p-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
                      >
                        <button
                          type="button"
                          onClick={() => handleOpenCaseDetail(dl.caseId)}
                          className="min-w-0 flex-1 text-left space-y-1"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-[var(--primary-text)]">
                              {dl.caseNo}
                            </span>
                            <span className="text-sm font-semibold text-[var(--text)]">
                              {dl.title}
                            </span>
                            <StatusPill
                              label={t(`dl_${dl.status}`)}
                              tone={deadlineStatusTone(dl.status)}
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)] tabular-nums">
                            <span>
                              {lang === 'zh' ? '法定日' : 'Due'}: <b className="text-[var(--text)]">{dl.dueDate}</b>
                            </span>
                            {dl.graceDays > 0 ? (
                              <span>
                                {lang === 'zh' ? '含宽限' : 'Effective'}: <b>{dl.effectiveDueDate}</b>
                              </span>
                            ) : null}
                            <span>{dl.calendarCode}</span>
                            <span>v{dl.versionNo}</span>
                            <span>{dl.assignedName}</span>
                          </div>
                          {dl.previousDueDate ? (
                            <div className="text-xs text-[var(--warning-text)]">
                              {lang === 'zh' ? '历史变更：' : 'Previous: '}
                              {dl.previousDueDate} → {dl.dueDate}（{dl.changeReason}）
                            </div>
                          ) : null}
                        </button>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {!dl.acknowledgedAt && dl.status !== 'completed' ? (
                            <PrimaryButton
                              size="sm"
                              onClick={async () => {
                                await api.updateDeadline(dl.id, {
                                  action: 'acknowledge',
                                  expectedVersion: dl.version,
                                })
                                await hostToast('success', lang === 'zh' ? '期限已确认收到' : 'Acknowledged')
                                await loadWorkspace()
                              }}
                            >
                              <Check className="h-3.5 w-3.5" />
                              {t('acknowledge')}
                            </PrimaryButton>
                          ) : dl.acknowledgedAt ? (
                            <StatusPill label={t('acknowledged')} tone="success" />
                          ) : null}
                          <SecondaryButton
                            size="sm"
                            onClick={() => handleOpenCaseDetail(dl.caseId)}
                          >
                            {lang === 'zh' ? '进入案件' : 'Open Matter'}
                          </SecondaryButton>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: GOVERNANCE, COMPLIANCE & OUTBOX */}
            {tab === 'governance' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {/* Conflict Hold Compliance Queue */}
                  <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="h-4 w-4 text-[var(--danger-text)]" />
                        <h2 className="text-sm font-semibold">
                          {lang === 'zh' ? '利益冲突冻结审查队列' : 'Conflict Hold Queue'}
                        </h2>
                      </div>
                      <CountBadge count={conflictHoldCases.length} tone="danger" />
                    </div>
                    {conflictHoldCases.length === 0 ? (
                      <p className="py-4 text-xs text-[var(--text-3)]">
                        {lang === 'zh' ? '当前无利益冲突冻结案件' : 'No active conflict holds'}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {conflictHoldCases.map((c) => (
                          <div
                            key={c.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--danger-soft)] p-3"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold text-[var(--danger-text)]">
                                {c.caseNo} · {c.title}
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--text-2)]">
                                {c.jurisdiction} · {c.ownerName}
                              </div>
                            </div>
                            <PrimaryButton
                              size="sm"
                              onClick={() => handleOpenCaseDetail(c.id)}
                            >
                              {lang === 'zh' ? '合规审查' : 'Review'}
                            </PrimaryButton>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Notification Outbox */}
                  <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold">
                        {lang === 'zh' ? '通知 Outbox（防重与失败重试）' : 'Notification Outbox'}
                      </h2>
                      <SecondaryButton size="sm" onClick={() => void loadGovernance()}>
                        <RefreshCw className="h-3.5 w-3.5" />
                      </SecondaryButton>
                    </div>
                    <div className="space-y-2">
                      {outbox.slice(0, 8).map((ob) => (
                        <div
                          key={ob.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-[var(--text)] truncate">
                              {ob.title}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[var(--text-3)] truncate">
                              {ob.dedupKey} · {lang === 'zh' ? '重试' : 'Tries'}: {ob.attempts}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <StatusPill
                              label={ob.status}
                              tone={
                                ob.status === 'sent'
                                  ? 'success'
                                  : ob.status === 'failed'
                                    ? 'danger'
                                    : 'warning'
                              }
                            />
                            {ob.status === 'failed' && (
                              <SecondaryButton
                                size="sm"
                                onClick={async () => {
                                  await api.retryOutbox(ob.id)
                                  await hostToast('success', lang === 'zh' ? '已重新入队发送' : 'Re-queued')
                                  await loadGovernance()
                                }}
                              >
                                {lang === 'zh' ? '重试' : 'Retry'}
                              </SecondaryButton>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Role & Privileged Export/Share Authorizations + Holiday Calendar */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-3">
                    <h2 className="text-sm font-semibold">
                      {lang === 'zh'
                        ? '特权导出与外部分享分级授权'
                        : 'Privilege Export & External Share Grants'}
                    </h2>
                    {user?.isAdmin && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault()
                          if (!rbUid) return
                          try {
                            await api.upsertRoleBinding({
                              userid: Number(rbUid),
                              userName: rbName.trim() || `成员#${rbUid}`,
                              role: rbRole,
                              canExportPrivileged: rbExportPriv,
                              canShareExternal: rbShareExt,
                              isActive: true,
                            })
                            setRbUid('')
                            setRbName('')
                            await hostToast('success', lang === 'zh' ? '权限已保存' : 'Role binding saved')
                            await loadGovernance()
                          } catch (err) {
                            await hostToast('error', err instanceof Error ? err.message : '保存失败')
                          }
                        }}
                        className="space-y-2 rounded-xl bg-[var(--block-2)] p-3"
                      >
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <input
                            type="number"
                            className="lc-input"
                            value={rbUid}
                            onChange={(e) => setRbUid(e.target.value)}
                            placeholder="User ID"
                          />
                          <input
                            className="lc-input"
                            value={rbName}
                            onChange={(e) => setRbName(e.target.value)}
                            placeholder={lang === 'zh' ? '姓名' : 'Name'}
                          />
                          <AppSelect
                            value={rbRole}
                            onValueChange={setRbRole}
                            options={[
                              { value: 'legal_head', label: lang === 'zh' ? '法务负责人' : 'Legal Head' },
                              { value: 'compliance', label: lang === 'zh' ? '合规审查官' : 'Compliance' },
                              { value: 'counsel', label: lang === 'zh' ? '办案律师' : 'Counsel' },
                              { value: 'auditor', label: lang === 'zh' ? '独立审计员' : 'Auditor' },
                            ]}
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-3">
                            <label className="inline-flex items-center gap-1.5 text-[var(--text-2)]">
                              <input
                                type="checkbox"
                                checked={rbExportPriv}
                                onChange={(e) => setRbExportPriv(e.target.checked)}
                                className="accent-[var(--brand)]"
                              />
                              {lang === 'zh' ? '允许导出特权字段' : 'Export Privileged'}
                            </label>
                            <label className="inline-flex items-center gap-1.5 text-[var(--text-2)]">
                              <input
                                type="checkbox"
                                checked={rbShareExt}
                                onChange={(e) => setRbShareExt(e.target.checked)}
                                className="accent-[var(--brand)]"
                              />
                              {lang === 'zh' ? '允许签发外聘链接' : 'Share External'}
                            </label>
                          </div>
                          <PrimaryButton type="submit" size="sm">
                            {t('save')}
                          </PrimaryButton>
                        </div>
                      </form>
                    )}
                    <div className="space-y-1.5 text-xs">
                      {roleBindings.length === 0 ? (
                        <p className="text-[var(--text-3)]">
                          {lang === 'zh'
                            ? '当前采用系统管理员与环境变量默认角色配置，可按需追加细粒度特权导出授权。'
                            : 'Using default workspace administrator roles.'}
                        </p>
                      ) : (
                        roleBindings.map((rb) => (
                          <div
                            key={rb.id}
                            className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2"
                          >
                            <span>
                              <b>{rb.userName}</b> (#{rb.userid}) · {rb.role}
                            </span>
                            <div className="flex items-center gap-1">
                              {rb.canExportPrivileged && <StatusPill label="特权导出" tone="warning" />}
                              {rb.canShareExternal && <StatusPill label="外聘分享" tone="info" />}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {/* Statutory Holiday Calendar Preview */}
                  <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-3">
                    <h2 className="text-sm font-semibold">
                      {lang === 'zh'
                        ? '已配置法定节假日日历（2026–2027）'
                        : 'Configured Statutory Holidays (2026–2027)'}
                    </h2>
                    <div className="max-h-56 overflow-y-auto space-y-1.5 text-xs">
                      {holidays.slice(0, 18).map((h, i) => (
                        <div
                          key={`${h.calendarCode}-${h.holidayDate}-${i}`}
                          className="flex items-center justify-between rounded-lg bg-[var(--block-2)] px-3 py-1.5 tabular-nums"
                        >
                          <span className="font-medium text-[var(--text)]">{h.holidayDate}</span>
                          <span className="text-[var(--text-2)]">{h.name}</span>
                          <StatusPill label={h.calendarCode} tone="neutral" />
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </main>

      {/* Independent <Suspense> for each lazy drawer / modal (UI_GUIDELINES §4.3) */}
      <Suspense fallback={null}>
        <CaseIntakeDrawer
          open={intakeOpen}
          onClose={() => setIntakeOpen(false)}
          onCreated={(created) => {
            void loadWorkspace()
            handleOpenCaseDetail(created.id)
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CaseDetailDrawer
          open={detailOpen}
          caseId={detailCaseId}
          initialTab={detailInitialTab}
          user={user}
          onClose={() => setDetailOpen(false)}
          onMutated={() => {
            void loadWorkspace()
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CsvImportModal
          open={importOpen}
          onClose={() => setImportOpen(false)}
          onImported={() => {
            void loadWorkspace()
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <DeadlineCalcModal open={calcOpen} onClose={() => setCalcOpen(false)} />
      </Suspense>
    </div>
  )
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  )
  const [lang, setLang] = useState<Lang>(() => {
    const sp = new URLSearchParams(window.location.search)
    return sp.get('lang')?.toLowerCase().startsWith('en') ? 'en' : 'zh'
  })

  useEffect(() => {
    return initHostBridge({
      onTheme: (next) => setTheme(next),
      onLang: (next) => setLang(next),
    })
  }, [])

  const externalToken = new URLSearchParams(window.location.search).get(
    'externalToken',
  )

  return (
    <I18nProvider lang={lang}>
      {externalToken ? (
        <Suspense fallback={null}>
          <ExternalPortalPage token={externalToken} />
        </Suspense>
      ) : (
        <WorkspaceApp theme={theme} />
      )}
    </I18nProvider>
  )
}
