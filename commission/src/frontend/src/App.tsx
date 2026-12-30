import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  BarChart3,
  Calculator,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Scale,
  Search,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Upload,
  Wallet,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { AppSelect } from '@/components/AppSelect'
import {
  CountBadge,
  FormulaDisclosure,
  StatusPill,
  TierCurveChart,
  UserAvatar,
} from '@/components/CommonUI'
import {
  AppealDrawer,
  CsvImportDrawer,
  ExplainEarningDrawer,
  PayrollExportDrawer,
  PlanEditorDrawer,
  ReceiptRefundDrawer,
  SalesOrderDrawer,
} from '@/components/Drawers'
import { api } from '@/lib/api'
import {
  confirmAction,
  createAppealTaskViaHost,
  HostProvider,
  promptDialog,
  showToast,
  useHost,
} from '@/lib/dootask'
import { LocaleProvider, useLocale, type TranslationKey } from '@/lib/i18n'
import {
  formatBps,
  formatCents,
  type AnalyticsData,
  type AppealRecord,
  type AuditLog,
  type AuthUser,
  type CommissionPlan,
  type DashboardData,
  type DepartmentLite,
  type EarningEntry,
  type SalesLine,
  type SettlementStatement,
  type SimulationResult,
} from '@/lib/types'

type MainTab = 'mine' | 'sales' | 'plans' | 'settlement' | 'analytics'

const PERIOD_OPTIONS = [
  { value: '2026-12', label: '2026-12' },
  { value: '2026-11', label: '2026-11' },
  { value: '2026-10', label: '2026-10' },
  { value: '2027-01', label: '2027-01' },
]

function statementStatusTone(
  status: string,
): 'primary' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (status) {
    case 'locked':
    case 'exported':
    case 'paid':
      return 'primary'
    case 'approved':
    case 'confirmed':
      return 'info'
    case 'disputed':
      return 'danger'
    case 'pending_confirm':
      return 'warning'
    default:
      return 'neutral'
  }
}

function CommissionWorkspace() {
  const { theme } = useHost()
  const { locale, t } = useLocale()

  const [tab, setTab] = useState<MainTab>(() => {
    const qp = new URLSearchParams(window.location.search).get('tab')
    if (qp === 'sales' || qp === 'plans' || qp === 'settlement' || qp === 'analytics') {
      return qp
    }
    return 'mine'
  })
  const [period, setPeriod] = useState<string>(() => {
    const qp = new URLSearchParams(window.location.search).get('period')
    return qp && /^\d{4}-\d{2}$/.test(qp) ? qp : '2026-12'
  })

  const [hasLoaded, setHasLoaded] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [me, setMe] = useState<AuthUser | null>(null)
  const [departments, setDepartments] = useState<Array<DepartmentLite>>([])
  const [dashboard, setDashboard] = useState<DashboardData | null>(null)

  // Tab 1: My Earnings
  const [myStatement, setMyStatement] = useState<SettlementStatement | null>(null)
  const [myEntries, setMyEntries] = useState<Array<EarningEntry>>([])
  const [myStageFilter, setMyStageFilter] = useState('all')

  // Tab 2: Sales & Splits
  const [salesLines, setSalesLines] = useState<Array<SalesLine>>([])
  const [salesExceptionCount, setSalesExceptionCount] = useState(0)
  const [salesStatusFilter, setSalesStatusFilter] = useState('all')
  const [salesKeyword, setSalesKeyword] = useState('')

  // Tab 3: Plans & Simulation
  const [plans, setPlans] = useState<Array<CommissionPlan>>([])
  const [simPlanA, setSimPlanA] = useState('')
  const [simPlanB, setSimPlanB] = useState('')
  const [simResult, setSimResult] = useState<SimulationResult | null>(null)
  const [simLoading, setSimLoading] = useState(false)

  // Tab 4: Settlement & Appeals
  const [statements, setStatements] = useState<Array<SettlementStatement>>([])
  const [appeals, setAppeals] = useState<Array<AppealRecord>>([])
  const [stmtStatusFilter, setStmtStatusFilter] = useState('all')

  // Tab 5: Analytics
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null)
  const [auditLogs, setAuditLogs] = useState<Array<AuditLog>>([])

  // Drawers state
  const [explainEntry, setExplainEntry] = useState<EarningEntry | null>(null)
  const [explainOpen, setExplainOpen] = useState(false)

  const [planDrawerOpen, setPlanDrawerOpen] = useState(false)
  const [editingPlan, setEditingPlan] = useState<CommissionPlan | null>(null)

  const [salesDrawerOpen, setSalesDrawerOpen] = useState(false)
  const [editingSalesLine, setEditingSalesLine] = useState<SalesLine | null>(null)

  const [receiptDrawerOpen, setReceiptDrawerOpen] = useState(false)
  const [receiptLine, setReceiptLine] = useState<SalesLine | null>(null)

  const [csvDrawerOpen, setCsvDrawerOpen] = useState(false)

  const [appealDrawerOpen, setAppealDrawerOpen] = useState(false)
  const [appealDrawerMode, setAppealDrawerMode] = useState<'create' | 'resolve'>('create')
  const [appealEntry, setAppealEntry] = useState<EarningEntry | null>(null)
  const [appealRecord, setAppealRecord] = useState<AppealRecord | null>(null)

  const [exportDrawerOpen, setExportDrawerOpen] = useState(false)

  const loadAll = useCallback(async () => {
    setRefreshing(true)
    try {
      const [meRes, dashRes, mineRes, salesRes, plansRes, stmtsRes, appealsRes, analyticsRes] =
        await Promise.all([
          api.getMe(),
          api.getDashboard(period),
          api.getMyEarnings(period),
          api.listSales(),
          api.listPlans(),
          api.listStatements(period),
          api.listAppeals(period),
          api.getAnalytics(period),
        ])
      setMe(meRes.user)
      setDashboard(dashRes)
      setMyStatement(mineRes.statement)
      setMyEntries(mineRes.entries)
      setSalesLines(salesRes.lines)
      setSalesExceptionCount(salesRes.exceptionCount)
      setPlans(plansRes.plans)
      setStatements(stmtsRes.statements)
      setAppeals(appealsRes.appeals)
      setAnalytics(analyticsRes)

      if (plansRes.plans.length >= 2) {
        setSimPlanA((prev) => prev || plansRes.plans[0].id)
        setSimPlanB((prev) => prev || plansRes.plans[1].id)
      } else if (plansRes.plans.length === 1) {
        setSimPlanA((prev) => prev || plansRes.plans[0].id)
        setSimPlanB((prev) => prev || plansRes.plans[0].id)
      }

      if (meRes.user.canViewTeam) {
        api
          .listAuditLogs()
          .then((r) => setAuditLogs(r.logs))
          .catch(() => {})
      }
      api
        .getDepartments()
        .then((r) => setDepartments(r.departments))
        .catch(() => {})
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setHasLoaded(true)
      setRefreshing(false)
    }
  }, [period])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const openAppealsCount = useMemo(
    () => appeals.filter((a) => a.status === 'open' || a.status === 'in_review').length,
    [appeals],
  )

  const filteredMyEntries = useMemo(() => {
    if (myStageFilter === 'all') return myEntries
    if (myStageFilter === 'clawback') {
      return myEntries.filter((e) => e.entryKind === 'clawback')
    }
    return myEntries.filter((e) => e.stage === myStageFilter)
  }, [myEntries, myStageFilter])

  const filteredSales = useMemo(() => {
    const kw = salesKeyword.trim().toLowerCase()
    return salesLines.filter((l) => {
      if (salesStatusFilter !== 'all' && l.status !== salesStatusFilter) return false
      if (kw) {
        const hay = `${l.orderNo} ${l.sourceNo} ${l.customerName} ${l.department} ${l.productCategory}`.toLowerCase()
        if (!hay.includes(kw)) return false
      }
      return true
    })
  }, [salesLines, salesStatusFilter, salesKeyword])

  const filteredStatements = useMemo(() => {
    if (stmtStatusFilter === 'all') return statements
    return statements.filter((s) => s.status === stmtStatusFilter)
  }, [statements, stmtStatusFilter])

  async function handleRecalculate() {
    try {
      await api.runCalculation(period)
      await showToast('success', t('recalcDone'))
      await loadAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleConfirmMyStatement() {
    if (!myStatement) return
    const ok = await confirmAction({
      title: t('confirmStatementTitle'),
      content: t('confirmStatementBody'),
      okType: 'primary',
    })
    if (!ok) return
    try {
      await api.confirmStatement(myStatement.id)
      await showToast('success', locale === 'zh' ? '已确认本期提成对单' : 'Statement confirmed')
      await loadAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleApproveStatement(stmt: SettlementStatement) {
    const ok = await confirmAction({
      title: t('approveBtn'),
      content:
        locale === 'zh'
          ? `确认审批通过 ${stmt.userName}（${stmt.period}，实发净额 ${formatCents(stmt.netPayableCents)}）的提成结算单？`
          : `Approve ${stmt.userName}'s statement (${stmt.period}, ${formatCents(stmt.netPayableCents)})?`,
    })
    if (!ok) return
    try {
      await api.approveStatement(stmt.id)
      await showToast('success', locale === 'zh' ? '主管审批已通过' : 'Statement approved')
      await loadAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleLockStatement(stmt: SettlementStatement) {
    const ok = await confirmAction({
      title: t('lockTitle'),
      content: `${stmt.statementNo} (${stmt.userName} · ${formatCents(stmt.netPayableCents)})\n${t('lockBody')}`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.lockStatement(stmt.id)
      await showToast('success', locale === 'zh' ? '已完成财务锁单，历史快照已永久冻结' : 'Statement locked permanently')
      await loadAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleRecordPayout(stmt: SettlementStatement) {
    const refNo = await promptDialog({
      title:
        locale === 'zh'
          ? `登记发放回执（${stmt.userName} · ${stmt.statementNo}）`
          : `Record Payout Receipt (${stmt.statementNo})`,
      value: `PAY-${stmt.period.replace('-', '')}-${stmt.userId}`,
      placeholder:
        locale === 'zh'
          ? '请输入工资条发放回执号 / 银行流水号'
          : 'Enter payout receipt / bank reference',
    })
    if (!refNo || !refNo.trim()) return
    try {
      await api.recordPayout(stmt.id, refNo.trim())
      await showToast('success', locale === 'zh' ? '已登记发放回执' : 'Payout receipt recorded')
      await loadAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleClonePlan(plan: CommissionPlan) {
    const ok = await confirmAction({
      title: t('cloneVersion'),
      content:
        locale === 'zh'
          ? `基于「${plan.name} v${plan.version}」复制新草稿版本用于试算与迭代？不会影响历史已锁单据。`
          : `Clone "${plan.name} v${plan.version}" into a new draft version? Locked history will not change.`,
    })
    if (!ok) return
    try {
      await api.clonePlan(plan.id)
      await showToast('success', locale === 'zh' ? '已复制生成新版本草稿' : 'New draft version created')
      await loadAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleRunSimulation() {
    if (!simPlanA || !simPlanB) return
    setSimLoading(true)
    try {
      const res = await api.simulatePlan(period, simPlanA, simPlanB)
      setSimResult(res)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSimLoading(false)
    }
  }

  async function handleAppealToTask(ap: AppealRecord) {
    const created = await createAppealTaskViaHost({
      appealNo: ap.appealNo,
      orderNo: ap.orderNo,
      period: ap.period,
      category: ap.category,
      reason: ap.reason,
      ownerIds: [ap.userId],
    })
    if (created) {
      await api.markAppealTaskLinked(ap.id, created.taskId, created.taskTitle)
      await showToast('success', locale === 'zh' ? `已转入工作台任务 #${created.taskId}` : `Linked task #${created.taskId}`)
      await loadAll()
    }
  }

  const tabs: Array<{ id: MainTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'mine', label: t('tabMine'), icon: <Wallet className="h-3.5 w-3.5 shrink-0" /> },
    {
      id: 'sales',
      label: t('tabSales'),
      icon: <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />,
      badge: me?.canViewTeam ? salesExceptionCount : 0,
    },
    { id: 'plans', label: t('tabPlans'), icon: <Calculator className="h-3.5 w-3.5 shrink-0" /> },
    {
      id: 'settlement',
      label: t('tabSettlement'),
      icon: <Scale className="h-3.5 w-3.5 shrink-0" />,
      badge: openAppealsCount,
    },
    { id: 'analytics', label: t('tabAnalytics'), icon: <BarChart3 className="h-3.5 w-3.5 shrink-0" /> },
  ]

  const planAObj = plans.find((p) => p.id === simPlanA) ?? plans[0]
  const planBObj = plans.find((p) => p.id === simPlanB) ?? plans[1]

  return (
    <div className="flex h-full min-h-0 flex-col bg-transparent text-[var(--text)]">
      <Toaster theme={theme} position="top-center" richColors />

      {/* Top Transparent Immersive Header */}
      <header className="comm-app-header comm-no-print justify-between">
        <div className="flex min-w-0 items-center gap-2">
          {/* Pure Flat Solid App Icon 28x28 */}
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[#2F9E66] text-white">
            <TrendingUp className="h-4 w-4" strokeWidth={2.2} />
          </div>
          <h1
            title={t('appTitle')}
            className="min-w-0 truncate text-[15px] font-semibold tracking-tight text-[var(--text)] md:shrink-0"
          >
            {t('appTitle')}
          </h1>

          {/* Desktop Concentric Segmented Tabs (rounded-[12px] p-0.5 + rounded-[10px] h-[28px] = 32px) */}
          <nav
            aria-label="Primary Tabs"
            className="comm-no-scrollbar ml-1.5 hidden min-w-0 items-center overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
          >
            {tabs.map((item) => {
              const active = tab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex h-[28px] shrink-0 items-center gap-1 rounded-[10px] px-2 text-xs font-medium whitespace-nowrap select-none transition-colors xl:gap-1.5 xl:px-2.5 ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  {item.icon}
                  <span className="leading-none">{item.label}</span>
                  {item.badge ? <CountBadge count={item.badge} /> : null}
                </button>
              )
            })}
          </nav>
        </div>

        {/* Right Header Controls aligned with capsule height */}
        <div className="flex shrink-0 items-center gap-1.5">
          <AppSelect
            value={period}
            onValueChange={setPeriod}
            variant="pill"
            active={false}
            className="!h-[var(--capsule-height,30px)]"
            options={PERIOD_OPTIONS}
          />
          {me?.canManagePlans || me?.canManageSales || me?.canLockStatements ? (
            <button
              type="button"
              title={t('recalculate')}
              aria-label={t('recalculate')}
              onClick={() => void handleRecalculate()}
              disabled={refreshing}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-full bg-[var(--brand)] px-2.5 text-xs font-medium text-white whitespace-nowrap select-none comm-hover-primary disabled:opacity-50 xl:px-3"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden xl:inline leading-none">{t('recalculate')}</span>
            </button>
          ) : null}
        </div>
      </header>

      {/* Mobile Dedicated Primary Tab Strip */}
      <div className="comm-no-print shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="comm-no-scrollbar flex items-center gap-0.5 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map((item) => {
            const active = tab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap select-none transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                {item.icon}
                <span className="leading-none">{item.label}</span>
                {item.badge ? <CountBadge count={item.badge} /> : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Fluid Full-Width Content */}
      <main className="comm-no-print min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {!hasLoaded ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-24 animate-pulse rounded-2xl bg-[var(--block)] p-4" />
            ))}
          </div>
        ) : null}

        {/* ==================== TAB 1: MY EARNINGS ==================== */}
        {hasLoaded && tab === 'mine' ? (
          <div className="space-y-4">
            {/* KPI Row */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="comm-card-hover rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">{t('kpiNetPayable')}</div>
                <div className="mt-1.5 text-xl font-bold tabular-nums text-[var(--primary-text)] md:text-2xl">
                  {formatCents(dashboard?.myPayableCents ?? 0)}
                </div>
                <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[var(--text-3)]">
                  <StatusPill tone={statementStatusTone(dashboard?.myStatementStatus ?? 'draft')}>
                    {t(`st_${dashboard?.myStatementStatus ?? 'draft'}` as TranslationKey)}
                  </StatusPill>
                </div>
              </div>
              <div className="comm-card-hover rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">{t('kpiEstimated')}</div>
                <div className="mt-1.5 text-xl font-bold tabular-nums text-[var(--warning-text)] md:text-2xl">
                  {formatCents(dashboard?.myEstimatedCents ?? 0)}
                </div>
                <div className="mt-1.5 text-[11px] text-[var(--text-3)]">
                  {locale === 'zh' ? '回款后自动转可结' : 'Converts to payable upon receipt'}
                </div>
              </div>
              <div className="comm-card-hover rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">{t('kpiClawback')}</div>
                <div className="mt-1.5 text-xl font-bold tabular-nums text-[var(--danger-text)] md:text-2xl">
                  {formatCents(dashboard?.myClawbackCents ?? 0)}
                </div>
                <div className="mt-1.5 text-[11px] text-[var(--text-3)]">
                  {locale === 'zh' ? '按原单冻结规则追回' : 'Clawed back via original frozen rule'}
                </div>
              </div>
              <div className="comm-card-hover rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">{t('kpiBase')}</div>
                <div className="mt-1.5 text-xl font-bold tabular-nums text-[var(--text)] md:text-2xl">
                  {formatCents(dashboard?.myBaseCents ?? 0)}
                </div>
                <div className="mt-1.5 text-[11px] text-[var(--text-3)]">
                  {locale === 'zh' ? '仅本人可见个人佣金数据' : 'Private personal commission scope'}
                </div>
              </div>
            </div>

            {/* Personal Statement Banner & Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--block)] p-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-[var(--text)]">
                    {t('myStatement')} · {period}
                  </h2>
                  {myStatement ? (
                    <StatusPill tone={statementStatusTone(myStatement.status)}>
                      {t(`st_${myStatement.status}` as TranslationKey)}
                    </StatusPill>
                  ) : null}
                  {myStatement && myStatement.disputedHeldCents !== 0 ? (
                    <StatusPill tone="warning">
                      {locale === 'zh' ? '争议暂扣' : 'Disputed Held'}:{' '}
                      {formatCents(myStatement.disputedHeldCents)}
                    </StatusPill>
                  ) : null}
                </div>
                <p className="mt-1 text-xs text-[var(--text-3)]">
                  {myStatement
                    ? `${myStatement.statementNo} · ${locale === 'zh' ? '明细' : 'Entries'}: ${myStatement.entryCount} · ${
                        locale === 'zh' ? '上期结转' : 'Carry In'
                      }: ${formatCents(myStatement.carryInCents)} · ${
                        locale === 'zh' ? '异议调整' : 'Adj'
                      }: ${formatCents(myStatement.adjustmentCents, true)}`
                    : locale === 'zh'
                      ? '本期暂无本人提成记录'
                      : 'No personal commission entries in this period'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {myStatement &&
                (myStatement.status === 'pending_confirm' ||
                  myStatement.status === 'disputed' ||
                  myStatement.status === 'draft') ? (
                  <button
                    type="button"
                    onClick={() => void handleConfirmMyStatement()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white comm-hover-primary"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {t('confirmStatement')}
                  </button>
                ) : null}
                {myStatement ? (
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    {t('printMyStatement')}
                  </button>
                ) : null}
              </div>
            </div>

            {/* Stage Filter Pills */}
            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: 'all', label: t('filterAll') },
                { id: 'payable', label: t('stagePayable') },
                { id: 'estimated', label: t('stageEstimated') },
                { id: 'frozen', label: t('stageFrozen') },
                { id: 'clawback', label: t('kindClawback') },
              ].map((f) => {
                const active = myStageFilter === f.id
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setMyStageFilter(f.id)}
                    className={`inline-flex h-8 items-center rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--block)] text-[var(--text-2)] comm-hover-block'
                    }`}
                  >
                    {f.label}
                  </button>
                )
              })}
            </div>

            {/* Entries List: Mobile-first net amount + expandable formula; Desktop rich rows */}
            {filteredMyEntries.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-xs text-[var(--text-3)]">
                {t('noData')}
              </div>
            ) : (
              <div className="space-y-3">
                {filteredMyEntries.map((e) => (
                  <div
                    key={e.id}
                    className="rounded-2xl bg-[var(--block)] p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold text-[var(--text)]">
                            {e.orderNo || e.planName}
                          </span>
                          <StatusPill
                            tone={
                              e.entryKind === 'clawback'
                                ? 'danger'
                                : e.entryKind === 'adjustment'
                                  ? 'info'
                                  : e.stage === 'estimated'
                                    ? 'warning'
                                    : e.stage === 'frozen'
                                      ? 'neutral'
                                      : 'primary'
                            }
                          >
                            {e.entryKind === 'clawback'
                              ? t('kindClawback')
                              : e.entryKind === 'adjustment'
                                ? t('kindAdjustment')
                                : e.stage === 'estimated'
                                  ? t('stageEstimated')
                                  : e.stage === 'frozen'
                                    ? e.isLocked
                                      ? locale === 'zh'
                                        ? '已锁'
                                        : 'Locked'
                                      : t('stageFrozen')
                                    : t('stagePayable')}
                          </StatusPill>
                          {e.triggeredTierLabel ? (
                            <span className="rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                              {e.triggeredTierLabel}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-[var(--text-3)]">
                          {e.customerName ? <span>{e.customerName}</span> : null}
                          <span>
                            {e.planName} v{e.planVersion}
                          </span>
                          <span className="tabular-nums">
                            {locale === 'zh' ? '计提基数' : 'Base'}: {formatCents(e.baseCents)} (
                            {formatBps(e.splitBps)})
                          </span>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div
                          className={`text-lg font-bold tabular-nums ${
                            e.commissionCents < 0
                              ? 'text-[var(--danger-text)]'
                              : 'text-[var(--primary-text)]'
                          }`}
                        >
                          {formatCents(e.commissionCents, e.commissionCents < 0)}
                        </div>
                        <div className="mt-1 flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setExplainEntry(e)
                              setExplainOpen(true)
                            }}
                            className="text-[11px] font-medium text-[var(--link)] hover:underline"
                          >
                            {t('explainFormula')}
                          </button>
                          {!e.isLocked && e.entryKind === 'commission' ? (
                            <button
                              type="button"
                              onClick={() => {
                                setAppealEntry(e)
                                setAppealRecord(null)
                                setAppealDrawerMode('create')
                                setAppealDrawerOpen(true)
                              }}
                              className="text-[11px] font-medium text-[var(--warning-text)] hover:underline"
                            >
                              {t('submitAppeal')}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    {/* Inline Expandable Formula Disclosure (mobile-friendly priority) */}
                    <FormulaDisclosure
                      title={locale === 'zh' ? '展开核算公式与累计档位' : 'Expand Formula & Cumulative Tier'}
                      summaryRight={
                        <span className="tabular-nums text-[11px] text-[var(--text-3)]">
                          {formatCents(e.cumBeforeCents)} → {formatCents(e.cumAfterCents)}
                        </span>
                      }
                    >
                      <div className="font-mono text-xs leading-relaxed text-[var(--text)]">
                        {e.formulaText}
                      </div>
                    </FormulaDisclosure>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {/* ==================== TAB 2: SALES & SPLITS ==================== */}
        {hasLoaded && tab === 'sales' ? (
          <div className="space-y-4">
            {/* Toolbar */}
            <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full md:w-64">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                  <input
                    value={salesKeyword}
                    onChange={(e) => setSalesKeyword(e.target.value)}
                    placeholder={t('searchPlaceholder')}
                    className="comm-input with-icon"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  {[
                    { id: 'all', label: t('filterAll') },
                    { id: 'normal', label: t('normalOrders') },
                    { id: 'exception', label: `${t('exceptionQueue')} (${salesExceptionCount})` },
                  ].map((f) => {
                    const active = salesStatusFilter === f.id
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setSalesStatusFilter(f.id)}
                        className={`inline-flex h-8 items-center rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                          active
                            ? f.id === 'exception'
                              ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                              : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : 'bg-[var(--block)] text-[var(--text-2)] comm-hover-block'
                        }`}
                      >
                        {f.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              {me?.canManageSales ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCsvDrawerOpen(true)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] comm-hover-block"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {t('importCsv')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSalesLine(null)
                      setSalesDrawerOpen(true)
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white comm-hover-primary"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {t('newOrder')}
                  </button>
                </div>
              ) : null}
            </div>

            {/* Desktop Table (>= 768px) */}
            <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
              <div className="min-w-0 overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr
                      className="text-[var(--text-3)]"
                      style={{ borderBottom: '1px solid var(--separator)' }}
                    >
                      <th className="whitespace-nowrap py-3 pl-4 pr-3 font-medium">
                        {locale === 'zh' ? '订单 / 客户' : 'Order / Customer'}
                      </th>
                      <th className="whitespace-nowrap px-3 py-3 font-medium">
                        {locale === 'zh' ? '品类与部门' : 'Category / Dept'}
                      </th>
                      <th className="whitespace-nowrap px-3 py-3 text-right font-medium">
                        {locale === 'zh' ? '订单额 / 已回 / 已退' : 'Gross / Rec / Ref'}
                      </th>
                      <th className="whitespace-nowrap px-3 py-3 font-medium">
                        {locale === 'zh' ? '归属分摊 (bps)' : 'Splits (bps)'}
                      </th>
                      <th className="whitespace-nowrap px-3 py-3 font-medium">
                        {locale === 'zh' ? '状态' : 'Status'}
                      </th>
                      <th className="whitespace-nowrap py-3 pl-3 pr-4 text-right font-medium">
                        {locale === 'zh' ? '操作' : 'Actions'}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSales.map((line) => (
                      <tr
                        key={line.id}
                        className="comm-hover-block transition-colors"
                        style={{ borderTop: '1px solid var(--separator)' }}
                      >
                        <td className="py-3 pl-4 pr-3">
                          <div className="font-semibold text-[var(--text)]">{line.orderNo}</div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                            {line.customerName || '—'} · {line.dealDate}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="text-[var(--text)]">{line.productCategory}</div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                            {line.department || '—'}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                          <div className="font-semibold text-[var(--text)]">
                            {formatCents(line.grossAmountCents)}
                          </div>
                          <div className="mt-0.5 text-[11px]">
                            <span className="text-[var(--primary-text)]">
                              {formatCents(line.collectedAmountCents)}
                            </span>
                            {line.refundedAmountCents > 0 ? (
                              <span className="ml-1.5 text-[var(--danger-text)]">
                                -{formatCents(line.refundedAmountCents)}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          {line.splits.length === 0 ? (
                            <StatusPill tone="danger">{t('missingOwner')}</StatusPill>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {line.splits.map((sp, i) => (
                                <span
                                  key={i}
                                  className="inline-flex items-center gap-1 rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px]"
                                >
                                  <UserAvatar userid={sp.userId} name={sp.userName} size={16} />
                                  <span>{sp.userName}</span>
                                  <span className="tabular-nums text-[var(--text-3)]">
                                    {formatBps(sp.bps)}
                                  </span>
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          {line.status === 'exception' ? (
                            <StatusPill tone="danger">
                              {line.exceptionReason === 'missing_owner'
                                ? t('missingOwner')
                                : t('missingCost')}
                            </StatusPill>
                          ) : (
                            <StatusPill tone="primary">{t('normalOrders')}</StatusPill>
                          )}
                        </td>
                        <td className="whitespace-nowrap py-3 pl-3 pr-4 text-right">
                          {me?.canManageSales ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingSalesLine(line)
                                  setSalesDrawerOpen(true)
                                }}
                                className="rounded-lg bg-[var(--fill)] px-2.5 py-1 text-[11px] font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]"
                              >
                                {t('editSplits')}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReceiptLine(line)
                                  setReceiptDrawerOpen(true)
                                }}
                                className="rounded-lg bg-[var(--primary-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                              >
                                {t('addReceiptRefund')}
                              </button>
                            </div>
                          ) : (
                            <span className="text-[var(--text-3)]">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {filteredSales.length === 0 ? (
                <div className="p-8 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
              ) : null}
            </div>

            {/* Mobile Cards (< 768px) */}
            <div className="space-y-3 md:hidden">
              {filteredSales.map((line) => (
                <div key={line.id} className="rounded-2xl bg-[var(--block)] p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-[var(--text)]">{line.orderNo}</div>
                      <div className="text-xs text-[var(--text-3)]">
                        {line.customerName || '—'} · {line.dealDate}
                      </div>
                    </div>
                    <StatusPill tone={line.status === 'exception' ? 'danger' : 'primary'}>
                      {line.status === 'exception'
                        ? line.exceptionReason === 'missing_owner'
                          ? t('missingOwner')
                          : t('missingCost')
                        : t('normalOrders')}
                    </StatusPill>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums">
                    <span>
                      {locale === 'zh' ? '订单' : 'Gross'}: <strong>{formatCents(line.grossAmountCents)}</strong>
                    </span>
                    <span className="text-[var(--primary-text)]">
                      {locale === 'zh' ? '已回' : 'Rec'}: {formatCents(line.collectedAmountCents)}
                    </span>
                    {line.refundedAmountCents > 0 ? (
                      <span className="text-[var(--danger-text)]">
                        {locale === 'zh' ? '已退' : 'Ref'}: -{formatCents(line.refundedAmountCents)}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {line.splits.map((sp, i) => (
                      <span
                        key={i}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px]"
                      >
                        <UserAvatar userid={sp.userId} name={sp.userName} size={16} />
                        <span>{sp.userName}</span>
                        <span className="tabular-nums text-[var(--text-3)]">{formatBps(sp.bps)}</span>
                      </span>
                    ))}
                  </div>
                  {me?.canManageSales ? (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSalesLine(line)
                          setSalesDrawerOpen(true)
                        }}
                        className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                      >
                        {t('editSplits')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReceiptLine(line)
                          setReceiptDrawerOpen(true)
                        }}
                        className="inline-flex h-8 items-center rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                      >
                        {t('addReceiptRefund')}
                      </button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* ==================== TAB 3: PLANS & SIMULATION ==================== */}
        {hasLoaded && tab === 'plans' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-[var(--text-2)]">
                {locale === 'zh'
                  ? '支持阶梯累进与全额跳档对比，复制新版本模拟历史差异后再发布生效。'
                  : 'Compare progressive vs retroactive cliff plans against historical data before activating.'}
              </div>
              {me?.canManagePlans ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditingPlan(null)
                    setPlanDrawerOpen(true)
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white comm-hover-primary"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t('newPlan')}
                </button>
              ) : null}
            </div>

            {/* Plans Grid */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {plans.map((p) => (
                <div key={p.id} className="comm-card-hover rounded-2xl bg-[var(--block)] p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="text-sm font-semibold text-[var(--text)]">
                          {p.name}
                        </h3>
                        <span className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-mono text-[var(--text-2)]">
                          v{p.version}
                        </span>
                        <StatusPill
                          tone={
                            p.status === 'active'
                              ? 'primary'
                              : p.status === 'draft'
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          {p.status === 'active'
                            ? t('statusActive')
                            : p.status === 'draft'
                              ? t('statusDraft')
                              : t('statusArchived')}
                        </StatusPill>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-[11px] text-[var(--text-3)]">
                        <span>{p.code}</span>
                        <span>
                          {p.basis === 'receipt'
                            ? t('basisReceipt')
                            : p.basis === 'invoice'
                              ? t('basisInvoice')
                              : t('basisDeal')}
                        </span>
                        <span>
                          {p.calcMode === 'cliff' ? t('modeCliff') : t('modeProgressive')}
                        </span>
                        <span>
                          {p.splitMode === 'deal_pool' ? t('splitDealPool') : t('splitPersonal')}
                        </span>
                        {p.deductTax ? <span>{locale === 'zh' ? '剔税' : 'Ex-Tax'}</span> : null}
                        {p.deductCost ? <span>{locale === 'zh' ? '扣成本' : 'Net Margin'}</span> : null}
                        {p.minMarginBps > 0 ? (
                          <span>
                            {locale === 'zh' ? '毛利≥' : 'Margin≥'}
                            {formatBps(p.minMarginBps)}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    {me?.canManagePlans ? (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleClonePlan(p)}
                          title={t('cloneVersion')}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPlan(p)
                            setPlanDrawerOpen(true)
                          }}
                          title={t('editPlan')}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : null}
                  </div>

                  {/* Tiers Chips */}
                  <div className="flex flex-wrap gap-1.5">
                    {p.tiers.map((ti, i) => (
                      <span
                        key={i}
                        className="rounded-lg bg-[var(--block-2)] px-2.5 py-1 text-[11px] tabular-nums text-[var(--text-2)]"
                      >
                        {formatCents(ti.minCents).replace('.00', '')} –{' '}
                        {ti.maxCents < 0 ? '∞' : formatCents(ti.maxCents).replace('.00', '')} :{' '}
                        <strong className="text-[var(--primary-text)]">{formatBps(ti.rateBps)}</strong>
                      </span>
                    ))}
                  </div>

                  <TierCurveChart tiers={p.tiers} calcMode={p.calcMode} />
                </div>
              ))}
            </div>

            {/* Historical Simulator Card */}
            <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[var(--primary-text)]" />
                  <h2 className="text-sm font-semibold text-[var(--text)]">
                    {t('simulateTitle')} ({period})
                  </h2>
                </div>
              </div>

              <div className="grid grid-cols-1 items-end gap-3 md:grid-cols-[1fr_1fr_auto]">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">{t('planA')}</label>
                  <AppSelect
                    value={simPlanA}
                    onValueChange={setSimPlanA}
                    options={plans.map((p) => ({
                      value: p.id,
                      label: `${p.name} v${p.version} (${p.calcMode === 'cliff' ? t('modeCliff') : t('modeProgressive')})`,
                    }))}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">{t('planB')}</label>
                  <AppSelect
                    value={simPlanB}
                    onValueChange={setSimPlanB}
                    options={plans.map((p) => ({
                      value: p.id,
                      label: `${p.name} v${p.version} (${p.calcMode === 'cliff' ? t('modeCliff') : t('modeProgressive')})`,
                    }))}
                  />
                </div>
                <button
                  type="button"
                  disabled={simLoading || !simPlanA || !simPlanB}
                  onClick={() => void handleRunSimulation()}
                  className="inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white comm-hover-primary disabled:opacity-50"
                >
                  <Calculator className="h-3.5 w-3.5" />
                  {simLoading ? t('loading') : t('runSimulation')}
                </button>
              </div>

              {planAObj && planBObj ? (
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="mb-1 flex flex-wrap items-center gap-4 text-[11px] text-[var(--text-2)]">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-4 rounded-full bg-[var(--brand)]" />
                      {planAObj.name} ({planAObj.calcMode === 'cliff' ? t('modeCliff') : t('modeProgressive')})
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-4 rounded-full bg-[var(--info)]" />
                      {planBObj.name} ({planBObj.calcMode === 'cliff' ? t('modeCliff') : t('modeProgressive')})
                    </span>
                  </div>
                  <TierCurveChart
                    tiers={planAObj.tiers}
                    calcMode={planAObj.calcMode}
                    compareTiers={planBObj.tiers}
                    compareMode={planBObj.calcMode}
                  />
                </div>
              ) : null}

              {simResult ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-3 rounded-xl bg-[var(--block-2)] p-3.5 text-xs">
                    <div>
                      <div className="text-[var(--text-3)]">{simResult.planA.name}</div>
                      <div className="mt-1 text-base font-bold tabular-nums">
                        {formatCents(simResult.totalPlanACents)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--text-3)]">{simResult.planB.name}</div>
                      <div className="mt-1 text-base font-bold tabular-nums text-[var(--info-text)]">
                        {formatCents(simResult.totalPlanBCents)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--text-3)]">
                        {locale === 'zh' ? '方案差异 (B − A)' : 'Impact (B − A)'}
                      </div>
                      <div
                        className={`mt-1 text-base font-bold tabular-nums ${
                          simResult.deltaCents > 0
                            ? 'text-[var(--warning-text)]'
                            : simResult.deltaCents < 0
                              ? 'text-[var(--primary-text)]'
                              : 'text-[var(--text)]'
                        }`}
                      >
                        {formatCents(simResult.deltaCents, true)}
                      </div>
                    </div>
                  </div>
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="text-[var(--text-3)]" style={{ borderBottom: '1px solid var(--separator)' }}>
                          <th className="py-2 pl-3 pr-2 font-medium">{locale === 'zh' ? '成员' : 'Member'}</th>
                          <th className="px-2 py-2 text-right font-medium">{locale === 'zh' ? '方案 A 提成' : 'Plan A'}</th>
                          <th className="px-2 py-2 text-right font-medium">{locale === 'zh' ? '方案 B 提成' : 'Plan B'}</th>
                          <th className="py-2 pl-2 pr-3 text-right font-medium">{locale === 'zh' ? '差额' : 'Delta'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {simResult.rows.map((r) => (
                          <tr key={r.userId} style={{ borderTop: '1px solid var(--separator)' }}>
                            <td className="py-2 pl-3 pr-2 font-medium">{r.userName}</td>
                            <td className="px-2 py-2 text-right tabular-nums">{formatCents(r.planACommissionCents)}</td>
                            <td className="px-2 py-2 text-right tabular-nums text-[var(--info-text)]">
                              {formatCents(r.planBCommissionCents)}
                            </td>
                            <td className="py-2 pl-2 pr-3 text-right font-semibold tabular-nums">
                              {formatCents(r.deltaCents, true)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* ==================== TAB 4: SETTLEMENT & APPEALS ==================== */}
        {hasLoaded && tab === 'settlement' ? (
          <div className="space-y-5">
            {/* Statements Workflow Section */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-[var(--text)]">
                    {t('statementsSection')} ({period})
                  </h2>
                  <AppSelect
                    value={stmtStatusFilter}
                    onValueChange={setStmtStatusFilter}
                    variant="pill"
                    className="max-w-[180px]"
                    options={[
                      { value: 'all', label: t('filterAll') },
                      { value: 'pending_confirm', label: t('st_pending_confirm') },
                      { value: 'disputed', label: t('st_disputed') },
                      { value: 'confirmed', label: t('st_confirmed') },
                      { value: 'approved', label: t('st_approved') },
                      { value: 'locked', label: t('st_locked') },
                      { value: 'exported', label: t('st_exported') },
                      { value: 'paid', label: t('st_paid') },
                    ]}
                  />
                </div>

                {me?.canLockStatements || me?.canManagePlans ? (
                  <button
                    type="button"
                    onClick={() => setExportDrawerOpen(true)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] comm-hover-block"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t('exportPayroll')}
                  </button>
                ) : null}
              </div>

              {/* Desktop Statements Table */}
              <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                <div className="min-w-0 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="text-[var(--text-3)]" style={{ borderBottom: '1px solid var(--separator)' }}>
                        <th className="whitespace-nowrap py-3 pl-4 pr-3 font-medium">
                          {locale === 'zh' ? '成员 / 结算单号' : 'Member / Statement'}
                        </th>
                        <th className="whitespace-nowrap px-3 py-3 text-right font-medium">
                          {locale === 'zh' ? '应发 / 冲回 / 调差' : 'Gross / Clawback / Adj'}
                        </th>
                        <th className="whitespace-nowrap px-3 py-3 text-right font-medium">
                          {locale === 'zh' ? '实发净额' : 'Net Payable'}
                        </th>
                        <th className="whitespace-nowrap px-3 py-3 font-medium">
                          {locale === 'zh' ? '状态' : 'Status'}
                        </th>
                        <th className="whitespace-nowrap py-3 pl-3 pr-4 text-right font-medium">
                          {locale === 'zh' ? '流转操作' : 'Workflow'}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredStatements.map((s) => (
                        <tr
                          key={s.id}
                          className="comm-hover-block"
                          style={{ borderTop: '1px solid var(--separator)' }}
                        >
                          <td className="py-3 pl-4 pr-3">
                            <div className="flex items-center gap-2">
                              <UserAvatar userid={s.userId} name={s.userName} size={22} clickable />
                            </div>
                            <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                              {s.statementNo} {s.department ? `· ${s.department}` : ''}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-[var(--text-2)]">
                            <div>{formatCents(s.grossPayableCents)}</div>
                            <div className="mt-0.5 text-[11px]">
                              <span className="text-[var(--danger-text)]">{formatCents(s.clawbackCents)}</span>
                              {s.adjustmentCents !== 0 ? (
                                <span className="ml-1.5 text-[var(--info-text)]">
                                  {formatCents(s.adjustmentCents, true)}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                            <div className="font-bold text-[var(--primary-text)]">
                              {formatCents(s.netPayableCents)}
                            </div>
                            {s.carryOutCents < 0 ? (
                              <div className="text-[11px] text-[var(--danger-text)]">
                                {locale === 'zh' ? '结转' : 'Carry'}: {formatCents(s.carryOutCents)}
                              </div>
                            ) : null}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <StatusPill tone={statementStatusTone(s.status)}>
                              {t(`st_${s.status}` as TranslationKey)}
                            </StatusPill>
                            {s.payoutRef ? (
                              <div className="mt-0.5 text-[11px] text-[var(--text-3)]">{s.payoutRef}</div>
                            ) : null}
                          </td>
                          <td className="whitespace-nowrap py-3 pl-3 pr-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {me?.canApproveStatements &&
                              (s.status === 'confirmed' || s.status === 'pending_confirm') ? (
                                <button
                                  type="button"
                                  onClick={() => void handleApproveStatement(s)}
                                  className="rounded-lg bg-[var(--info-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--info-text)]"
                                >
                                  {t('approveBtn')}
                                </button>
                              ) : null}
                              {me?.canLockStatements &&
                              (s.status === 'approved' || s.status === 'confirmed') ? (
                                <button
                                  type="button"
                                  onClick={() => void handleLockStatement(s)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 py-1 text-[11px] font-medium text-white comm-hover-primary"
                                >
                                  <Lock className="h-3 w-3" />
                                  {t('lockBtn')}
                                </button>
                              ) : null}
                              {(me?.canLockStatements || me?.canManagePlans) &&
                              (s.status === 'locked' || s.status === 'exported') ? (
                                <button
                                  type="button"
                                  onClick={() => void handleRecordPayout(s)}
                                  className="rounded-lg bg-[var(--primary-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--primary-text)]"
                                >
                                  {t('recordPayout')}
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {filteredStatements.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
                ) : null}
              </div>

              {/* Mobile Statements Cards */}
              <div className="space-y-3 md:hidden">
                {filteredStatements.map((s) => (
                  <div key={s.id} className="rounded-2xl bg-[var(--block)] p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <UserAvatar userid={s.userId} name={s.userName} size={22} clickable />
                      <StatusPill tone={statementStatusTone(s.status)}>
                        {t(`st_${s.status}` as TranslationKey)}
                      </StatusPill>
                    </div>
                    <div className="flex items-baseline justify-between">
                      <span className="text-xs text-[var(--text-3)]">{s.statementNo}</span>
                      <span className="text-lg font-bold tabular-nums text-[var(--primary-text)]">
                        {formatCents(s.netPayableCents)}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {me?.canApproveStatements &&
                      (s.status === 'confirmed' || s.status === 'pending_confirm') ? (
                        <button
                          type="button"
                          onClick={() => void handleApproveStatement(s)}
                          className="inline-flex h-8 items-center rounded-lg bg-[var(--info-soft)] px-3 text-xs font-medium text-[var(--info-text)]"
                        >
                          {t('approveBtn')}
                        </button>
                      ) : null}
                      {me?.canLockStatements &&
                      (s.status === 'approved' || s.status === 'confirmed') ? (
                        <button
                          type="button"
                          onClick={() => void handleLockStatement(s)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          {t('lockBtn')}
                        </button>
                      ) : null}
                      {(me?.canLockStatements || me?.canManagePlans) &&
                      (s.status === 'locked' || s.status === 'exported') ? (
                        <button
                          type="button"
                          onClick={() => void handleRecordPayout(s)}
                          className="inline-flex h-8 items-center rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                        >
                          {t('recordPayout')}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Appeals & Disputes Section */}
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-[var(--text)]">
                {t('appealsSection')} ({appeals.length})
              </h2>
              {appeals.length === 0 ? (
                <div className="rounded-2xl bg-[var(--block)] p-8 text-center text-xs text-[var(--text-3)]">
                  {t('noData')}
                </div>
              ) : (
                <div className="space-y-3">
                  {appeals.map((ap) => (
                    <div key={ap.id} className="rounded-2xl bg-[var(--block)] p-4 space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-[var(--text)]">
                              {ap.appealNo}
                            </span>
                            <StatusPill
                              tone={
                                ap.status === 'open' || ap.status === 'in_review'
                                  ? 'warning'
                                  : ap.status === 'resolved_adjusted'
                                    ? 'primary'
                                    : 'neutral'
                              }
                            >
                              {ap.status === 'open' || ap.status === 'in_review'
                                ? t('appealOpen')
                                : ap.status === 'resolved_adjusted'
                                  ? t('appealResolved')
                                  : t('appealRejected')}
                            </StatusPill>
                            {ap.taskConverted ? (
                              <StatusPill tone="info">
                                {t('taskConverted')} #{ap.taskId}
                              </StatusPill>
                            ) : null}
                          </div>
                          <div className="mt-1 text-xs text-[var(--text-3)]">
                            {ap.userName} · {ap.orderNo || ap.period} ·{' '}
                            {locale === 'zh' ? '诉求补差' : 'Expected'}:{' '}
                            <span className="tabular-nums font-medium text-[var(--text)]">
                              {formatCents(ap.expectedDeltaCents, true)}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {!ap.taskConverted && me?.canViewTeam ? (
                            <button
                              type="button"
                              onClick={() => void handleAppealToTask(ap)}
                              className="inline-flex h-8 items-center rounded-lg bg-[var(--info-soft)] px-2.5 text-xs font-medium text-[var(--info-text)]"
                            >
                              {t('convertToTask')}
                            </button>
                          ) : null}
                          {(ap.status === 'open' || ap.status === 'in_review') &&
                          (me?.isAdmin || me?.isPayroll || me?.isSupervisor || me?.isFinance) ? (
                            <button
                              type="button"
                              onClick={() => {
                                setAppealRecord(ap)
                                setAppealEntry(null)
                                setAppealDrawerMode('resolve')
                                setAppealDrawerOpen(true)
                              }}
                              className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white comm-hover-primary"
                            >
                              {t('resolveAppeal')}
                            </button>
                          ) : null}
                        </div>
                      </div>
                      <p className="text-xs leading-relaxed text-[var(--text-2)]">{ap.reason}</p>
                      {ap.resolutionNote ? (
                        <div className="rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs text-[var(--text-2)]">
                          {locale === 'zh' ? '裁决结论' : 'Ruling'} ({ap.resolvedByName}):{' '}
                          {ap.resolutionNote} ·{' '}
                          <strong className="tabular-nums text-[var(--primary-text)]">
                            {formatCents(ap.resolvedDeltaCents, true)}
                          </strong>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}

        {/* ==================== TAB 5: ANALYTICS ==================== */}
        {hasLoaded && tab === 'analytics' && analytics ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">{t('effectiveRate')}</div>
                <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--primary-text)]">
                  {analytics.totalBaseCents > 0 ? formatBps(analytics.effectiveRateBps) : '—'}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)]">{analytics.sampleNote}</div>
              </div>
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">
                  {locale === 'zh' ? '统计口径计提基数' : 'Commissionable Base'}
                </div>
                <div className="mt-1.5 text-2xl font-bold tabular-nums">
                  {formatCents(analytics.totalBaseCents)}
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">
                  {locale === 'zh' ? '本期累计冲回' : 'Period Clawbacks'}
                </div>
                <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--danger-text)]">
                  {formatCents(analytics.totalClawbackCents)}
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">{t('pendingClawbacks')}</div>
                <div className="mt-1.5 text-2xl font-bold tabular-nums text-[var(--warning-text)]">
                  {formatCents(analytics.totalPendingCarryOutCents)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* By Category */}
              <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                <h3 className="text-sm font-semibold">{t('byCategory')}</h3>
                {analytics.byCategory.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
                ) : (
                  <div className="space-y-2.5">
                    {analytics.byCategory.map((b, i) => {
                      const pct = Math.min(100, Math.max(4, Math.round(b.effectiveRateBps / 25)))
                      return (
                        <div key={i} className="space-y-1 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-[var(--text)]">{b.category}</span>
                            <span className="tabular-nums text-[var(--text-2)]">
                              {formatCents(b.netCommissionCents)} / {formatCents(b.baseCents)} (
                              <strong className="text-[var(--primary-text)]">
                                {b.baseCents > 0 ? formatBps(b.effectiveRateBps) : '—'}
                              </strong>
                              )
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                            <div
                              className="h-full rounded-full bg-[var(--brand)]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* By Department */}
              <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                <h3 className="text-sm font-semibold">{t('byDepartment')}</h3>
                {analytics.byDepartment.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
                ) : (
                  <div className="space-y-2.5">
                    {analytics.byDepartment.map((b, i) => {
                      const pct = Math.min(100, Math.max(4, Math.round(b.effectiveRateBps / 25)))
                      return (
                        <div key={i} className="space-y-1 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-[var(--text)]">{b.department}</span>
                            <span className="tabular-nums text-[var(--text-2)]">
                              {formatCents(b.netCommissionCents)} / {formatCents(b.baseCents)} (
                              <strong className="text-[var(--info-text)]">
                                {b.baseCents > 0 ? formatBps(b.effectiveRateBps) : '—'}
                              </strong>
                              )
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                            <div
                              className="h-full rounded-full bg-[var(--info)]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>

            {me?.canViewTeam && auditLogs.length > 0 ? (
              <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                <h3 className="text-sm font-semibold">{t('auditTrail')}</h3>
                <div className="space-y-1.5">
                  {auditLogs.slice(0, 12).map((log) => (
                    <div
                      key={log.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-[var(--text)]">{log.actorName}</span>
                        <span className="mx-1.5 text-[var(--text-3)]">·</span>
                        <span className="text-[var(--text-2)]">{log.reason || log.action}</span>
                      </div>
                      <span className="shrink-0 tabular-nums text-[11px] text-[var(--text-3)]">
                        {log.createdAt.replace('T', ' ').slice(0, 19)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </main>

      {/* ==================== A4 SINGLE-PERSON SINGLE-PERIOD PRINT VIEW ==================== */}
      {myStatement ? (
        <section className="comm-print-area hidden print:block">
          <div className="mb-4 flex items-end justify-between border-b border-gray-300 pb-3">
            <div>
              <h1 className="text-lg font-bold">
                {locale === 'zh' ? '个人销售提成结算明细单' : 'Personal Sales Commission Statement'}
              </h1>
              <p className="mt-1 text-xs text-gray-600">
                {myStatement.statementNo} · {locale === 'zh' ? '结算期' : 'Period'}: {myStatement.period} ·{' '}
                {locale === 'zh' ? '姓名' : 'Member'}: {myStatement.userName}
              </p>
            </div>
            <div className="text-right">
              <div className="text-xs text-gray-500">{t('kpiNetPayable')}</div>
              <div className="text-xl font-bold tabular-nums">{formatCents(myStatement.netPayableCents)}</div>
            </div>
          </div>
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-gray-400">
                <th className="py-2 pr-2">订单号</th>
                <th className="py-2 pr-2">客户 / 方案</th>
                <th className="py-2 pr-2 text-right">计提基数</th>
                <th className="py-2 pr-2">触发档位与公式</th>
                <th className="py-2 text-right">提成金额</th>
              </tr>
            </thead>
            <tbody>
              {myEntries.map((e) => (
                <tr key={e.id} className="border-b border-gray-200">
                  <td className="py-2 pr-2 font-medium">{e.orderNo || '—'}</td>
                  <td className="py-2 pr-2">
                    {e.customerName} ({e.planName} v{e.planVersion})
                  </td>
                  <td className="py-2 pr-2 text-right tabular-nums">{formatCents(e.baseCents)}</td>
                  <td className="py-2 pr-2 text-[11px]">{e.formulaText}</td>
                  <td className="py-2 text-right font-semibold tabular-nums">
                    {formatCents(e.commissionCents, e.commissionCents < 0)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      {/* ==================== DRAWERS ==================== */}
      <ExplainEarningDrawer
        open={explainOpen}
        entry={explainEntry}
        onClose={() => setExplainOpen(false)}
        onRaiseAppeal={(e) => {
          setAppealEntry(e)
          setAppealRecord(null)
          setAppealDrawerMode('create')
          setAppealDrawerOpen(true)
        }}
      />

      <PlanEditorDrawer
        open={planDrawerOpen}
        plan={editingPlan}
        departments={departments}
        onClose={() => setPlanDrawerOpen(false)}
        onSaved={() => void loadAll()}
      />

      <SalesOrderDrawer
        open={salesDrawerOpen}
        editLine={editingSalesLine}
        defaultPeriod={period}
        departments={departments}
        onClose={() => setSalesDrawerOpen(false)}
        onSaved={() => void loadAll()}
      />

      <ReceiptRefundDrawer
        open={receiptDrawerOpen}
        line={receiptLine}
        defaultPeriod={period}
        onClose={() => setReceiptDrawerOpen(false)}
        onSaved={() => void loadAll()}
      />

      <CsvImportDrawer
        open={csvDrawerOpen}
        defaultPeriod={period}
        onClose={() => setCsvDrawerOpen(false)}
        onImported={() => void loadAll()}
      />

      <AppealDrawer
        open={appealDrawerOpen}
        mode={appealDrawerMode}
        targetEntry={appealEntry}
        targetAppeal={appealRecord}
        onClose={() => setAppealDrawerOpen(false)}
        onSaved={() => void loadAll()}
      />

      <PayrollExportDrawer
        open={exportDrawerOpen}
        period={period}
        onClose={() => setExportDrawerOpen(false)}
        onExported={() => void loadAll()}
      />
    </div>
  )
}

export default function App() {
  return (
    <LocaleProvider>
      <HostProvider>
        <CommissionWorkspace />
      </HostProvider>
    </LocaleProvider>
  )
}
