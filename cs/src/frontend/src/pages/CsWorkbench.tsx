import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  FileSpreadsheet,
  HeartPulse,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  CountBadge,
  HealthBadge,
  SegmentBadge,
  StatusPill,
  UserAvatar,
  formatMoneyMinor,
} from '@/components/CsBadges'
import { csApi } from '@/lib/api'
import { confirmAction, showToast, useHostPlatform } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  AuditEventItem,
  AuthMe,
  CustomerSummary,
  MilestoneItem,
  PortfolioMetrics,
  RenewalCycleItem,
  ScorecardItem,
  SignalItem,
  SuccessPlanItem,
} from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import { useBackLayer } from '@/lib/back-intercept'

// Each lazy drawer is wrapped in its own independent <Suspense> below (UI_GUIDELINES §4.3)
const CustomerDetailDrawer = lazy(() => import('@/components/CustomerDetailDrawer'))
const CustomerFormDrawer = lazy(() => import('@/components/CustomerFormDrawer'))
const CsvImportDrawer = lazy(() => import('@/components/CsvImportDrawer'))
const ScorecardFormDrawer = lazy(() => import('@/components/ScorecardFormDrawer'))

type NavTab = 'portfolio' | 'signals' | 'plans' | 'renewals' | 'settings'

function ActionModal({
  open,
  title,
  onClose,
  children,
  footer,
}: {
  open: boolean
  title: string
  onClose: () => void
  children: React.ReactNode
  footer: React.ReactNode
}) {
  const { rendered, state } = useAnimatedPresence(open, 160)
  useBackLayer(open, onClose)
  if (!rendered) return null
  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
      data-back-managed="true"
    >
      <div
        className="cs-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-state={state}
        data-back-managed="true"
        className="cs-modal-panel relative z-10 flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="shrink-0 border-b border-[var(--separator)] px-5 py-3.5">
          <h3 className="text-[15px] font-semibold text-[var(--text)]">{title}</h3>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        <div className="shrink-0 flex items-center justify-end gap-2 border-t border-[var(--separator)] px-5 py-3">
          {footer}
        </div>
      </div>
    </div>
  )
}

export default function CsWorkbench() {
  const { t } = useLocale()
  const { status: hostStatus } = useHostPlatform()
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  const [tab, setTab] = useState<NavTab>('portfolio')
  const [me, setMe] = useState<AuthMe | null>(null)
  const [metrics, setMetrics] = useState<PortfolioMetrics | null>(null)
  const [customers, setCustomers] = useState<Array<CustomerSummary>>([])
  const [signals, setSignals] = useState<Array<SignalItem>>([])
  const [plans, setPlans] = useState<Array<SuccessPlanItem>>([])
  const [renewals, setRenewals] = useState<Array<RenewalCycleItem>>([])
  const [scorecards, setScorecards] = useState<Array<ScorecardItem>>([])
  const [audits, setAudits] = useState<Array<AuditEventItem>>([])
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  // Filters
  const [q, setQ] = useState('')
  const [segFilter, setSegFilter] = useState('all')
  const [bandFilter, setBandFilter] = useState('all')
  const [signalFilter, setSignalFilter] = useState('all')
  const [renewalFilter, setRenewalFilter] = useState('all')

  // Drawers
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null)
  const [detailInitialTab, setDetailInitialTab] = useState<'health' | 'contacts' | 'plans' | 'governance'>('health')
  const [detailOpen, setDetailOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [scorecardOpen, setScorecardOpen] = useState(false)
  const deepLinkConsumed = useRef(false)

  // Inline action modals
  const [ackSignal, setAckSignal] = useState<SignalItem | null>(null)
  const [ackAction, setAckAction] = useState('')
  const [ackNextOn, setAckNextOn] = useState('2027-01-12')

  const [pbSignal, setPbSignal] = useState<SignalItem | null>(null)
  const [pbTitle, setPbTitle] = useState('')
  const [pbReason, setPbReason] = useState('')
  const [pbNextContact, setPbNextContact] = useState('2027-01-10')
  const [pbEscalation, setPbEscalation] = useState('')

  const [activeMs, setActiveMs] = useState<{ ms: MilestoneItem; mode: 'submit' | 'verify' | 'extend' } | null>(null)
  const [msEvidence, setMsEvidence] = useState('')
  const [msOutcome, setMsOutcome] = useState('')
  const [msTaskId, setMsTaskId] = useState('')
  const [msVerifyDecision, setMsVerifyDecision] = useState<'approve' | 'return'>('approve')
  const [msComment, setMsComment] = useState('')
  const [msNewDue, setMsNewDue] = useState('')

  const [activeRen, setActiveRen] = useState<{ ren: RenewalCycleItem; mode: 'followup' | 'outcome' } | null>(null)
  const [renIntent, setRenIntent] = useState('positive')
  const [renBlocker, setRenBlocker] = useState('')
  const [renSummary, setRenSummary] = useState('')
  const [renNextOn, setRenNextOn] = useState('2027-01-20')
  const [renOutcome, setRenOutcome] = useState<'renewed' | 'churned' | 'deferred'>('renewed')
  const [renConfirmMode, setRenConfirmMode] = useState<'formal_source' | 'dual_person'>('formal_source')
  const [renSourceRef, setRenSourceRef] = useState('')
  const [renSecId, setRenSecId] = useState('301')
  const [renSecName, setRenSecName] = useState('冯远')
  const [renRevisitOn, setRenRevisitOn] = useState('2027-02-15')
  const [renReason, setRenReason] = useState('')

  // Bare `/` focuses search when not typing in an input (NEVER hijack Cmd/Ctrl+K)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable) {
        return
      }
      if (tab === 'portfolio' && searchInputRef.current) {
        e.preventDefault()
        searchInputRef.current.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [tab])

  const loadAll = useCallback(async () => {
    if (hostStatus === 'loading') return
    setLoading(true)
    setErrorMsg('')
    try {
      const [meRes, metricsRes, custRes, sigRes, planRes, renRes, scRes] = await Promise.all([
        csApi.getMe(),
        csApi.getDashboard(),
        csApi.listCustomers({
          segment: segFilter,
          health_band: bandFilter,
          q,
        }),
        csApi.listSignals(signalFilter),
        csApi.listSuccessPlans(),
        csApi.listRenewals(renewalFilter),
        csApi.listScorecards(),
      ])
      setMe(meRes)
      setMetrics(metricsRes)
      setCustomers(custRes.items ?? [])
      setSignals(sigRes ?? [])
      setPlans(planRes ?? [])
      setRenewals(renRes ?? [])
      setScorecards(scRes ?? [])
      if (meRes.can_manage) {
        const auditRes = await csApi.listAuditEvents().catch(() => [])
        setAudits(auditRes)
      }
      setHasLoaded(true)
    } catch (err) {
      setErrorMsg((err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [hostStatus, segFilter, bandFilter, q, signalFilter, renewalFilter])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  // Consume deep-link query params (?tab=&customer_id=&detail_tab=) from unified search
  useEffect(() => {
    if (!hasLoaded || deepLinkConsumed.current) return
    if (typeof window === 'undefined') return
    const sp = new URLSearchParams(window.location.search)
    const rawTab = sp.get('tab')
    const cid = sp.get('customer_id') || sp.get('customerId')
    const rawDetailTab = sp.get('detail_tab') || sp.get('detailTab')
    if (!rawTab && !cid) return
    deepLinkConsumed.current = true
    sp.delete('tab')
    sp.delete('customer_id')
    sp.delete('customerId')
    sp.delete('detail_tab')
    sp.delete('detailTab')
    sp.delete('plan_id')
    const nextSearch = sp.toString()
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    const validTabs: NavTab[] = ['portfolio', 'signals', 'plans', 'renewals', 'settings']
    if (rawTab && validTabs.includes(rawTab as NavTab)) {
      setTab(rawTab as NavTab)
    }
    if (cid) {
      const validDetailTabs = ['health', 'contacts', 'plans', 'governance'] as const
      const resolvedDetailTab =
        rawDetailTab && (validDetailTabs as readonly string[]).includes(rawDetailTab)
          ? (rawDetailTab as 'health' | 'contacts' | 'plans' | 'governance')
          : rawTab === 'plans'
            ? 'plans'
            : 'health'
      setDetailInitialTab(resolvedDetailTab)
      setSelectedCustomerId(cid)
      setDetailOpen(true)
    }
  }, [hasLoaded])

  const activeSignalsCount = signals.filter((s) => s.state !== 'resolved').length
  const pendingRenewalsCount = renewals.filter((r) =>
    ['upcoming', 'engaging', 'pending_confirmation', 'deferred'].includes(r.status),
  ).length

  const navItems: Array<{ key: NavTab; label: string; count?: number; tone?: 'danger' | 'neutral' }> = [
    { key: 'portfolio', label: t('客户组合', 'Portfolio') },
    { key: 'signals', label: t('健康信号', 'Signals'), count: activeSignalsCount || undefined, tone: 'danger' },
    { key: 'plans', label: t('成功计划', 'Plans') },
    { key: 'renewals', label: t('续约工作台', 'Renewals'), count: pendingRenewalsCount || undefined, tone: 'neutral' },
    { key: 'settings', label: t('评分设置', 'Scoring') },
  ]

  const hasActivePortfolioFilters = q.trim() !== '' || segFilter !== 'all' || bandFilter !== 'all'

  async function handleAckSubmit() {
    if (!ackSignal || !ackAction.trim()) return
    try {
      await csApi.acknowledgeSignal(ackSignal.id, {
        next_action: ackAction.trim(),
        next_on: ackNextOn,
      })
      void showToast('success', t('信号已认领（风险将保持活动直至指标恢复）', 'Signal acknowledged'))
      setAckSignal(null)
      setAckAction('')
      void loadAll()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  async function handlePlaybookSubmit() {
    if (!pbSignal || !pbTitle.trim() || !pbReason.trim()) return
    try {
      await csApi.startPlaybook(pbSignal.id, {
        title: pbTitle.trim(),
        reason: pbReason.trim(),
        next_contact_on: pbNextContact,
        escalation_path: pbEscalation.trim(),
      })
      void showToast('success', t('风险挽回计划已启动', 'Recovery playbook launched'))
      setPbSignal(null)
      setPbTitle('')
      setPbReason('')
      setPbEscalation('')
      void loadAll()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  async function handleMilestoneAction() {
    if (!activeMs) return
    try {
      if (activeMs.mode === 'submit') {
        await csApi.submitMilestone(activeMs.ms.id, {
          evidence_ref: msEvidence.trim(),
          outcome_summary: msOutcome.trim(),
          linked_task_id: msTaskId.trim(),
        })
        void showToast('success', t('里程碑已提交等待独立复核', 'Milestone submitted'))
      } else if (activeMs.mode === 'verify') {
        await csApi.verifyMilestone(activeMs.ms.id, {
          decision: msVerifyDecision,
          comment: msComment.trim(),
        })
        void showToast(
          'success',
          msVerifyDecision === 'approve'
            ? t('里程碑独立核验通过', 'Milestone verified')
            : t('已退回修改', 'Returned to working'),
        )
      } else {
        await csApi.extendMilestone(activeMs.ms.id, {
          new_due_on: msNewDue,
          reason: msComment.trim(),
        })
        void showToast('success', t('里程碑已延期并保留原截止日期', 'Milestone extended'))
      }
      setActiveMs(null)
      void loadAll()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  async function handleRenewalAction() {
    if (!activeRen) return
    try {
      if (activeRen.mode === 'followup') {
        await csApi.recordRenewalFollowup(activeRen.ren.id, {
          intent: renIntent,
          blocker: renBlocker.trim(),
          summary: renSummary.trim(),
          next_on: renNextOn,
        })
        void showToast('success', t('续约跟进已记录', 'Follow-up recorded'))
      } else {
        const ok = await confirmAction({
          title: t('确认续约周期结论', 'Confirm Renewal Outcome'),
          content: t(
            `确认将「${activeRen.ren.customer_name}」周期 ${activeRen.ren.cycle_key} 标记为 ${renOutcome}？正式续约将自动生成下一续约周期。`,
            `Confirm outcome "${renOutcome}" for ${activeRen.ren.customer_name} (${activeRen.ren.cycle_key})?`,
          ),
          okType: renOutcome === 'churned' ? 'danger' : 'primary',
        })
        if (!ok) return
        await csApi.confirmRenewalOutcome(activeRen.ren.id, {
          outcome: renOutcome,
          confirmation_mode: renConfirmMode,
          source_ref: renSourceRef.trim(),
          secondary_confirmer_id: parseInt(renSecId, 10) || 0,
          secondary_confirmer_name: renSecName.trim(),
          revisit_on: renRevisitOn,
          reason: renReason.trim(),
        })
        void showToast('success', t('续约结果已确认', 'Renewal outcome confirmed'))
      }
      setActiveRen(null)
      void loadAll()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      {/* Transparent Top Header aligned with host capsule */}
      <header className="cs-app-header">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {/* Flat solid icon box */}
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2A9D6F] text-white">
            <HeartPulse className="h-4 w-4" />
          </div>
          <h1 className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
            {t('客户成功', 'Customer Success')}
          </h1>

          {/* Desktop concentric segmented tabs */}
          <nav
            aria-label={t('主导航', 'Primary Navigation')}
            className="hidden md:inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none"
          >
            {navItems.map((item) => {
              const active = tab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  <span className="leading-none">{item.label}</span>
                  {item.count ? (
                    <CountBadge count={item.count} tone={item.tone} />
                  ) : null}
                </button>
              )
            })}
          </nav>
        </div>

        {/* Right Primary CTA matching capsule height */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white whitespace-nowrap select-none cs-hover-primary transition-colors"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">{t('新建客户', 'New Customer')}</span>
            <span className="sm:hidden">{t('新建', 'New')}</span>
          </button>
        </div>
      </header>

      {/* Mobile Primary Tab Strip (< 768px only) */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="flex items-center gap-1.5 overflow-x-auto cs-no-scrollbar">
          {navItems.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--block)] text-[var(--primary-text)]'
                    : 'bg-[var(--fill)] text-[var(--text-2)]'
                }`}
              >
                <span className="leading-none">{item.label}</span>
                {item.count ? (
                  <CountBadge count={item.count} tone={item.tone} />
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Workspace */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {errorMsg ? (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-xs text-[var(--danger-text)]">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 font-medium text-[var(--text)]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {t('重试', 'Retry')}
            </button>
          </div>
        ) : null}

        {/* Initial Skeleton (only before first load; never flash full-screen skeleton on tab switch) */}
        {!hasLoaded && loading ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[0, 1, 2, 3].map((k) => (
                <div key={k} className="h-[88px] rounded-2xl bg-[var(--block)] p-4 animate-pulse" />
              ))}
            </div>
            <div className="h-64 rounded-2xl bg-[var(--block)] p-4 animate-pulse" />
          </div>
        ) : null}

        {/* ================= TAB 1: PORTFOLIO ================= */}
        {hasLoaded && tab === 'portfolio' ? (
          <div className="space-y-4">
            {/* KPI Row */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="cs-card-hover rounded-2xl bg-[var(--block)] p-4">
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span>{t('客户健康分布', 'Health Distribution')}</span>
                  <Activity className="h-4 w-4 text-[var(--primary-text)]" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-2xl font-semibold tabular-nums text-[var(--text)]">
                    {metrics?.total_customers ?? 0}
                  </span>
                  <span className="text-xs text-[var(--text-3)]">{t('家在服客户', 'accounts')}</span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] tabular-nums">
                  <span className="text-[var(--primary-text)]">
                    {t('绿', 'G')} {metrics?.health_distribution.green ?? 0}
                  </span>
                  <span className="text-[var(--warning-text)]">
                    {t('黄', 'Y')} {metrics?.health_distribution.yellow ?? 0}
                  </span>
                  <span className="text-[var(--danger-text)]">
                    {t('红', 'R')} {metrics?.health_distribution.red ?? 0}
                  </span>
                  <span className="text-[var(--text-3)]">
                    {t('未知', 'U')} {metrics?.health_distribution.unknown ?? 0}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setTab('signals')}
                className="cs-card-hover rounded-2xl bg-[var(--block)] p-4 text-left"
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span>{t('活动风险信号', 'Active Risk Signals')}</span>
                  <ShieldAlert className="h-4 w-4 text-[var(--danger-text)]" />
                </div>
                <div className="mt-2 text-2xl font-semibold tabular-nums text-[var(--text)]">
                  {metrics?.active_risk_signals ?? 0}
                </div>
                <p className="mt-2 text-[11px] text-[var(--text-3)]">
                  {t('同一 episode 自动去重，认领不消险', 'Deduplicated per episode')}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setTab('plans')}
                className="cs-card-hover rounded-2xl bg-[var(--block)] p-4 text-left"
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span>{t('延期未结里程碑', 'Extended Milestones')}</span>
                  <ClipboardCheck className="h-4 w-4 text-[var(--warning-text)]" />
                </div>
                <div className="mt-2 text-2xl font-semibold tabular-nums text-[var(--text)]">
                  {metrics?.extended_milestones ?? 0}
                </div>
                <p className="mt-2 text-[11px] text-[var(--text-3)]">
                  {t('延期保留原截止，完成须独立核验', 'Original due date preserved')}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setTab('renewals')}
                className="cs-card-hover rounded-2xl bg-[var(--block)] p-4 text-left"
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span>{t('待处理续约周期', 'Pending Renewals')}</span>
                  <TrendingUp className="h-4 w-4 text-[var(--info-text)]" />
                </div>
                <div className="mt-2 text-2xl font-semibold tabular-nums text-[var(--text)]">
                  {metrics?.pending_renewals ?? 0}
                </div>
                <p className="mt-2 text-[11px] text-[var(--text-3)]">
                  {t('按币种分列统计，意向不冒充续约', 'Separated strictly by currency')}
                </p>
              </button>
            </div>

            {/* Currency Rollup Strip (strictly partitioned by currency) */}
            {metrics && metrics.by_currency.length > 0 ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {metrics.by_currency.map((cur) => (
                  <div
                    key={cur.currency}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--block)] px-4 py-3 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="rounded-lg bg-[var(--primary-soft)] px-2 py-0.5 font-semibold text-[var(--primary-text)]">
                        {cur.currency}
                      </span>
                      <span className="text-[var(--text-2)]">
                        {t(
                          `共 ${cur.total_cycles} 周期（已续 ${cur.renewed_cycles} · 待处理 ${cur.pending_cycles} · 流失 ${cur.churned_cycles}）`,
                          `${cur.total_cycles} cycles (${cur.renewed_cycles} renewed · ${cur.pending_cycles} pending · ${cur.churned_cycles} churned)`,
                        )}
                      </span>
                    </div>
                    <span className="font-semibold text-[var(--text)] tabular-nums">
                      {t('参考额：', 'Ref: ')}
                      {formatMoneyMinor(cur.total_reference_amount_minor, cur.currency, cur.masked)}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}

            {/* Filter Toolbar */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-0 flex-1 basis-full md:basis-64">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  ref={searchInputRef}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={t('按客户名、编号、CSM 筛选 (按 / 聚焦)', 'Filter by customer, code, CSM (press /)')}
                  className="cs-input with-icon"
                />
              </div>

              <AppSelect
                variant="pill"
                value={segFilter}
                onValueChange={setSegFilter}
                options={[
                  { value: 'all', label: t('全部分层', 'All Segments') },
                  { value: 'enterprise', label: t('大客户', 'Enterprise') },
                  { value: 'growth', label: t('成长型', 'Growth') },
                  { value: 'smb', label: t('标准版', 'SMB') },
                ]}
              />

              <AppSelect
                variant="pill"
                value={bandFilter}
                onValueChange={setBandFilter}
                options={[
                  { value: 'all', label: t('全部健康灯', 'All Bands') },
                  { value: 'green', label: t('绿灯健康', 'Green') },
                  { value: 'yellow', label: t('黄灯关注', 'Yellow') },
                  { value: 'red', label: t('红灯高危', 'Red') },
                  { value: 'unknown', label: t('未知缺数', 'Unknown') },
                ]}
              />

              {hasActivePortfolioFilters ? (
                <button
                  type="button"
                  onClick={() => {
                    setQ('')
                    setSegFilter('all')
                    setBandFilter('all')
                  }}
                  className="inline-flex h-10 md:h-8 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] cs-hover-fill"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {t('重置', 'Reset')}
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] cs-hover-block hover:text-[var(--text)]"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>{t('CSV 导入', 'CSV Import')}</span>
              </button>
            </div>

            {/* Wide-screen Table (>= 768px) */}
            <div className="hidden md:block overflow-hidden rounded-2xl bg-[var(--block)]">
              <div className="min-w-0 overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                      <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">{t('客户与服务实例', 'Customer & Service')}</th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">{t('分层 / 状态', 'Segment / Status')}</th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">{t('健康度与覆盖度', 'Health & Coverage')}</th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">{t('负责 CSM', 'CSM')}</th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">{t('续约到期', 'Renewal Due')}</th>
                      <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">{t('参考金额', 'Reference Amt')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {customers.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-12 text-center text-[var(--text-3)]">
                          {t('暂无符合条件的在服客户', 'No matching customers')}
                        </td>
                      </tr>
                    ) : (
                      customers.map((c) => (
                        <tr
                          key={c.id}
                          onClick={() => {
                            setSelectedCustomerId(c.id)
                            setDetailOpen(true)
                          }}
                          className="cursor-pointer cs-hover-block transition-colors"
                        >
                          <td className="py-3 pl-4 pr-3">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-[var(--text)]">{c.name}</span>
                              <span className="text-[11px] text-[var(--text-3)] tabular-nums">{c.code}</span>
                              {c.active_signals > 0 ? (
                                <CountBadge count={c.active_signals} tone="danger" />
                              ) : null}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[var(--text-3)] truncate max-w-[260px]">
                              {c.primary_product_name || '-'}
                              {c.service_count > 1 ? ` (+${c.service_count - 1})` : ''}
                            </div>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <SegmentBadge segment={c.segment} />
                              <StatusPill status={c.status} />
                            </div>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <HealthBadge
                                band={c.health_band}
                                score={c.health_score}
                                coverage={c.health_coverage}
                                estimated={c.health_estimated}
                              />
                              <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                                {t('覆盖', 'Cov')} {c.health_coverage}%
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <UserAvatar userid={c.csm_id} name={c.csm_name} size={20} clickable />
                              <span className="text-[var(--text)]">{c.csm_name || '-'}</span>
                            </div>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap tabular-nums text-[var(--text-2)]">
                            {c.next_renewal_on || '-'}
                          </td>
                          <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap font-medium tabular-nums text-[var(--text)]">
                            {formatMoneyMinor(c.reference_amount_minor, c.currency, c.reference_amount_masked)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Mobile Cards (< 768px) */}
            <div className="space-y-2.5 md:hidden">
              {customers.length === 0 ? (
                <div className="rounded-2xl bg-[var(--block)] py-10 text-center text-xs text-[var(--text-3)]">
                  {t('暂无符合条件的在服客户', 'No matching customers')}
                </div>
              ) : (
                customers.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedCustomerId(c.id)
                      setDetailOpen(true)
                    }}
                    className="w-full rounded-2xl bg-[var(--block)] p-4 text-left space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-[var(--text)]">{c.name}</span>
                          {c.active_signals > 0 ? <CountBadge count={c.active_signals} tone="danger" /> : null}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                          {c.code} · {c.primary_product_name || '-'}
                        </p>
                      </div>
                      <HealthBadge
                        band={c.health_band}
                        score={c.health_score}
                        coverage={c.health_coverage}
                        estimated={c.health_estimated}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                      <SegmentBadge segment={c.segment} />
                      <StatusPill status={c.status} />
                      <span className="tabular-nums">{t('到期', 'Due')} {c.next_renewal_on || '-'}</span>
                      <span className="tabular-nums font-medium text-[var(--text)]">
                        {formatMoneyMinor(c.reference_amount_minor, c.currency, c.reference_amount_masked)}
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        ) : null}

        {/* ================= TAB 2: HEALTH SIGNALS ================= */}
        {hasLoaded && tab === 'signals' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AppSelect
                  variant="pill"
                  value={signalFilter}
                  onValueChange={setSignalFilter}
                  options={[
                    { value: 'all', label: t('全部信号', 'All Signals') },
                    { value: 'open', label: t('待认领', 'Open') },
                    { value: 'acknowledged', label: t('已认领·风险未消', 'Acknowledged') },
                    { value: 'resolved', label: t('已恢复关闭', 'Resolved') },
                  ]}
                />
              </div>
              <span className="text-xs text-[var(--text-3)]">
                {t('连续低活跃自动合并 Episode，认领不等于恢复', 'Deduplicated episodes; ack does not resolve risk')}
              </span>
            </div>

            <div className="space-y-3">
              {signals.length === 0 ? (
                <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-xs text-[var(--text-3)]">
                  {t('当前筛选下暂无风险信号', 'No risk signals found')}
                </div>
              ) : (
                signals.map((sig) => (
                  <div key={sig.id} className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[var(--text)]">{sig.title}</span>
                          <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-2)] tabular-nums">
                            Episode #{sig.episode_no}
                          </span>
                          <StatusPill status={sig.state} kind="signal" />
                        </div>
                        <p className="text-xs text-[var(--text-2)]">{sig.detail}</p>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)]">
                          <span>{t('客户：', 'Account: ')}{sig.customer_name}</span>
                          <span>{t('规则：', 'Rule: ')}{sig.rule_key}</span>
                          <span className="tabular-nums">{t('触发时间：', 'Opened: ')}{sig.opened_at.slice(0, 10)}</span>
                        </div>
                      </div>

                      {sig.state !== 'resolved' && me?.can_operate_cs ? (
                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setAckSignal(sig)
                              setAckAction(sig.next_action || '')
                              setAckNextOn(sig.next_on || '2027-01-12')
                            }}
                            className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] cs-hover-fill"
                          >
                            {t('认领并定下一步', 'Acknowledge')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPbSignal(sig)
                              setPbTitle(`${sig.customer_name} 风险挽回计划`)
                              setPbReason(sig.title)
                            }}
                            className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white cs-hover-primary"
                          >
                            {t('启动挽回计划', 'Launch Playbook')}
                          </button>
                        </div>
                      ) : null}
                    </div>

                    {sig.acknowledged_by_name ? (
                      <div className="rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs text-[var(--text-2)]">
                        <span className="font-medium text-[var(--text)]">
                          {t('认领人：', 'Ack by: ')}{sig.acknowledged_by_name}
                        </span>
                        <span className="ml-2">{t('下一步：', 'Next: ')}{sig.next_action}</span>
                        {sig.next_on ? <span className="ml-2 tabular-nums">({sig.next_on})</span> : null}
                      </div>
                    ) : null}

                    {sig.playbooks.length > 0 ? (
                      <div className="space-y-1.5">
                        {sig.playbooks.map((pb) => (
                          <div
                            key={pb.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--primary-soft)] px-3.5 py-2 text-xs"
                          >
                            <div>
                              <span className="font-semibold text-[var(--primary-text)]">{pb.title}</span>
                              <span className="ml-2 text-[var(--text-2)]">{pb.escalation_path || pb.reason}</span>
                            </div>
                            <span className="text-[11px] text-[var(--text-2)] tabular-nums">
                              {pb.owner_name} · {t('下次联系', 'Next')} {pb.next_contact_on}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          </div>
        ) : null}

        {/* ================= TAB 3: SUCCESS PLANS ================= */}
        {hasLoaded && tab === 'plans' ? (
          <div className="space-y-4">
            {plans.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-xs text-[var(--text-3)]">
                {t('暂无成功计划', 'No success plans yet')}
              </div>
            ) : (
              plans.map((plan) => (
                <div key={plan.id} className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--block-2)] px-4 py-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCustomerId(plan.customer_id)
                            setDetailOpen(true)
                          }}
                          className="text-sm font-semibold text-[var(--text)] hover:text-[var(--primary-text)]"
                        >
                          {plan.customer_name}
                        </button>
                        <StatusPill status={plan.status} kind="plan" />
                        <span className="text-[11px] text-[var(--text-3)]">{plan.template_version}</span>
                      </div>
                      <p className="mt-0.5 text-xs text-[var(--text-2)]">{plan.goal}</p>
                    </div>
                    <span className="text-xs text-[var(--text-3)]">
                      {t('负责人：', 'Owner: ')}{plan.owner_name}
                    </span>
                  </div>

                  <div className="divide-y divide-[var(--separator)]">
                    {plan.milestones.map((ms) => (
                      <div
                        key={ms.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[var(--text)]">{ms.title}</span>
                            <StatusPill status={ms.status} kind="milestone" />
                            {ms.extension_count > 0 ? (
                              <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--warning-text)]">
                                {t(`延期 ${ms.extension_count} 次 · 原 ${ms.original_due_on}`, `Extended ${ms.extension_count}x · Orig ${ms.original_due_on}`)}
                              </span>
                            ) : null}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-3)]">
                            <span>{t('基线：', 'Baseline: ')}{ms.baseline || '-'}</span>
                            <span>{t('目标：', 'Target: ')}{ms.target || '-'}</span>
                            <span className="tabular-nums">{t('截止：', 'Due: ')}{ms.due_on}</span>
                            <span>{t('客户接口：', 'Customer: ')}{ms.customer_owner_name || '-'}</span>
                          </div>
                          {ms.evidence_ref || ms.outcome_summary ? (
                            <p className="text-[11px] text-[var(--primary-text)]">
                              {t('成果证据：', 'Evidence: ')}{ms.evidence_ref || t('未填', 'Missing')}
                              {ms.outcome_summary ? ` — ${ms.outcome_summary}` : ''}
                            </p>
                          ) : null}
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          {ms.status !== 'verified' && me?.can_operate_cs ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveMs({ ms, mode: 'submit' })
                                  setMsEvidence(ms.evidence_ref || '')
                                  setMsOutcome(ms.outcome_summary || '')
                                  setMsTaskId(ms.linked_task_id || '')
                                }}
                                className="h-7 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                              >
                                {t('提交证据', 'Submit')}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveMs({ ms, mode: 'extend' })
                                  setMsNewDue(ms.due_on)
                                  setMsComment('')
                                }}
                                className="h-7 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] cs-hover-fill"
                              >
                                {t('延期', 'Extend')}
                              </button>
                            </>
                          ) : null}
                          {ms.status === 'submitted' && me?.can_review ? (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveMs({ ms, mode: 'verify' })
                                setMsVerifyDecision('approve')
                                setMsComment('')
                              }}
                              className="h-7 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white cs-hover-primary"
                            >
                              {t('独立复核', 'Verify')}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        ) : null}

        {/* ================= TAB 4: RENEWALS ================= */}
        {hasLoaded && tab === 'renewals' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <AppSelect
                variant="pill"
                value={renewalFilter}
                onValueChange={setRenewalFilter}
                options={[
                  { value: 'all', label: t('全部续约周期', 'All Cycles') },
                  { value: 'upcoming', label: t('即将到期', 'Upcoming') },
                  { value: 'engaging', label: t('跟进中', 'Engaging') },
                  { value: 'pending_confirmation', label: t('待确认结果', 'Pending Confirm') },
                  { value: 'renewed', label: t('已确认续约', 'Renewed') },
                  { value: 'deferred', label: t('待定复访', 'Deferred') },
                  { value: 'churned', label: t('已流失', 'Churned') },
                ]}
              />
              <span className="text-xs text-[var(--text-3)]">
                {t('到期未确认停留待确认态不自动流失；续约须正式来源或双人复核', 'Expired cycles stay pending; renewed requires formal ref or dual sign-off')}
              </span>
            </div>

            <div className="space-y-3">
              {renewals.map((ren) => (
                <div key={ren.id} className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCustomerId(ren.customer_id)
                            setDetailOpen(true)
                          }}
                          className="text-sm font-semibold text-[var(--text)] hover:text-[var(--primary-text)]"
                        >
                          {ren.customer_name}
                        </button>
                        <span className="text-xs text-[var(--text-3)]">{ren.product_name}</span>
                        <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-2)]">
                          {ren.cycle_key}
                        </span>
                        <StatusPill status={ren.status} kind="renewal" />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)] tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <CalendarClock className="h-3.5 w-3.5 text-[var(--text-3)]" />
                          {t('到期日：', 'Due: ')}{ren.due_on}
                        </span>
                        <span>{t('参考额：', 'Ref: ')}{formatMoneyMinor(ren.reference_amount_minor, ren.currency, ren.reference_amount_masked)}</span>
                        <span>{t('当前意向：', 'Intent: ')}{ren.intent}</span>
                        <span>{t('责任人：', 'Owner: ')}{ren.owner_name}</span>
                      </div>
                      {ren.blocker ? (
                        <p className="text-xs text-[var(--warning-text)]">
                          {t('阻碍说明：', 'Blocker: ')}{ren.blocker}
                        </p>
                      ) : null}
                      {ren.external_contract_ref ? (
                        <p className="text-xs text-[var(--primary-text)]">
                          {t('正式续签来源：', 'Formal Ref: ')}{ren.external_contract_ref}
                          {ren.confirmed_by_name ? ` (${ren.confirmed_by_name})` : ''}
                        </p>
                      ) : null}
                      {ren.revisit_on ? (
                        <p className="text-xs text-[var(--info-text)]">
                          {t('待定复访日：', 'Revisit On: ')}{ren.revisit_on}
                        </p>
                      ) : null}
                    </div>

                    {ren.status !== 'renewed' && ren.status !== 'churned' && me?.can_operate_cs ? (
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveRen({ ren, mode: 'followup' })
                            setRenIntent(ren.intent || 'positive')
                            setRenBlocker(ren.blocker || '')
                            setRenSummary('')
                          }}
                          className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] cs-hover-fill"
                        >
                          {t('记录跟进', 'Follow-up')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveRen({ ren, mode: 'outcome' })
                            setRenOutcome('renewed')
                            setRenConfirmMode('formal_source')
                            setRenSourceRef('')
                            setRenReason('')
                          }}
                          className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white cs-hover-primary"
                        >
                          {t('确认结果', 'Confirm Outcome')}
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* ================= TAB 5: SCORING & SETTINGS ================= */}
        {hasLoaded && tab === 'settings' ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Settings2 className="h-4 w-4 text-[var(--primary-text)]" />
                <h2 className="text-sm font-semibold text-[var(--text)]">
                  {t('版本化健康度评分卡（权重=100%，发版不改历史快照）', 'Versioned Health Scorecards')}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setScorecardOpen(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white cs-hover-primary"
              >
                <Plus className="h-3.5 w-3.5" />
                {t('新建评分卡草稿', 'New Scorecard')}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
              {scorecards.map((sc) => (
                <div key={sc.id} className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[var(--text)]">{sc.title}</span>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <SegmentBadge segment={sc.segment} />
                        <span className="text-[11px] text-[var(--text-3)]">v{sc.version_no}</span>
                        <StatusPill status={sc.status} kind="scorecard" />
                      </div>
                    </div>
                    {sc.status === 'draft' && me?.can_manage ? (
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await confirmAction({
                            title: t('发布健康评分卡版本', 'Publish Scorecard'),
                            content: t(
                              `确认发布「${sc.title}」？新版本仅对后续计算生效，不会覆盖历史快照。`,
                              `Publish "${sc.title}"? Historical snapshots remain untouched.`,
                            ),
                          })
                          if (!ok) return
                          try {
                            await csApi.publishScorecard(sc.id)
                            void showToast('success', t('评分卡版本已冻结发布', 'Scorecard published'))
                            void loadAll()
                          } catch (err) {
                            void showToast('error', (err as Error).message)
                          }
                        }}
                        className="h-7 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white cs-hover-primary"
                      >
                        {t('发布', 'Publish')}
                      </button>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[var(--block-2)] p-2.5 text-xs tabular-nums">
                    <div>{t('活跃度：', 'Activity: ')}{sc.weights.activity}% ({sc.freshness_days.activity}d)</div>
                    <div>{t('关键采用：', 'Adoption: ')}{sc.weights.adoption}% ({sc.freshness_days.adoption}d)</div>
                    <div>{t('支持负担：', 'Support: ')}{sc.weights.support}% ({sc.freshness_days.support}d)</div>
                    <div>{t('客户反馈：', 'Feedback: ')}{sc.weights.feedback}% ({sc.freshness_days.feedback}d)</div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-3)] tabular-nums">
                    <span>
                      {t('绿≥', 'G≥')}{sc.green_min} · {t('黄≥', 'Y≥')}{sc.yellow_min} · {t('最低覆盖', 'Min Cov')} {sc.min_coverage_pct}%
                    </span>
                    {sc.published_by_name ? (
                      <span>{sc.published_by_name}</span>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>

            {/* Append-only Audit Events */}
            {me?.can_manage ? (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[var(--primary-text)]" />
                  <h2 className="text-sm font-semibold text-[var(--text)]">
                    {t('追加式审计日志', 'Append-Only Audit Log')}
                  </h2>
                </div>
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-2.5 pl-4 pr-3 font-medium whitespace-nowrap">{t('时间', 'Time')}</th>
                          <th className="px-3 py-2.5 font-medium whitespace-nowrap">{t('操作人', 'Actor')}</th>
                          <th className="px-3 py-2.5 font-medium whitespace-nowrap">{t('动作', 'Action')}</th>
                          <th className="px-3 py-2.5 font-medium whitespace-nowrap">{t('对象', 'Entity')}</th>
                          <th className="py-2.5 pl-3 pr-4 font-medium whitespace-nowrap">{t('说明', 'Reason')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {audits.map((ev) => (
                          <tr key={ev.id} className="cs-hover-block">
                            <td className="py-2.5 pl-4 pr-3 whitespace-nowrap tabular-nums text-[var(--text-3)]">
                              {ev.created_at.slice(0, 19).replace('T', ' ')}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap font-medium text-[var(--text)]">
                              {ev.actor_name}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[11px] text-[var(--primary-text)]">
                              {ev.action}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-[var(--text-2)]">
                              {ev.entity_type} · {ev.entity_id}
                            </td>
                            <td className="py-2.5 pl-3 pr-4 text-[var(--text-2)]">{ev.reason || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </main>

      {/* Independent Suspense boundary for EACH lazy drawer */}
      <Suspense fallback={null}>
        <CustomerDetailDrawer
          open={detailOpen}
          customerId={selectedCustomerId}
          initialTab={detailInitialTab}
          allCustomers={customers}
          me={me}
          onClose={() => setDetailOpen(false)}
          onChanged={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CustomerFormDrawer
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          me={me}
          onCreated={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CsvImportDrawer
          open={importOpen}
          onClose={() => setImportOpen(false)}
          onCommitted={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ScorecardFormDrawer
          open={scorecardOpen}
          onClose={() => setScorecardOpen(false)}
          onCreated={() => void loadAll()}
        />
      </Suspense>

      {/* Modal: Acknowledge Signal */}
      <ActionModal
        open={Boolean(ackSignal)}
        title={t('认领健康风险信号', 'Acknowledge Risk Signal')}
        onClose={() => setAckSignal(null)}
        footer={
          <>
            <button type="button" onClick={() => setAckSignal(null)} className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium">
              {t('取消', 'Cancel')}
            </button>
            <button type="button" onClick={() => void handleAckSubmit()} className="h-8 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white">
              {t('确认认领', 'Acknowledge')}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-[var(--text-2)]">{ackSignal?.title}</p>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">{t('下一步应对行动 *', 'Next Action *')}</label>
            <textarea className="cs-textarea" value={ackAction} onChange={(e) => setAckAction(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">{t('下次检查日期', 'Next Check Date')}</label>
            <input type="date" className="cs-input" value={ackNextOn} onChange={(e) => setAckNextOn(e.target.value)} />
          </div>
        </div>
      </ActionModal>

      {/* Modal: Start Recovery Playbook */}
      <ActionModal
        open={Boolean(pbSignal)}
        title={t('人工确认启动风险挽回计划', 'Launch Recovery Playbook')}
        onClose={() => setPbSignal(null)}
        footer={
          <>
            <button type="button" onClick={() => setPbSignal(null)} className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium">
              {t('取消', 'Cancel')}
            </button>
            <button type="button" onClick={() => void handlePlaybookSubmit()} className="h-8 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white">
              {t('启动计划', 'Launch')}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">{t('计划标题 *', 'Playbook Title *')}</label>
            <input className="cs-input" value={pbTitle} onChange={(e) => setPbTitle(e.target.value)} />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">{t('触发原因与诊断 *', 'Root Cause *')}</label>
            <textarea className="cs-textarea" value={pbReason} onChange={(e) => setPbReason(e.target.value)} />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">{t('下次客户联系日期 *', 'Next Contact Date *')}</label>
            <input type="date" className="cs-input" value={pbNextContact} onChange={(e) => setPbNextContact(e.target.value)} />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">{t('升级路径', 'Escalation Path')}</label>
            <input className="cs-input" value={pbEscalation} onChange={(e) => setPbEscalation(e.target.value)} placeholder={t('例如：两周未改善则升级主管联合拜访', 'e.g. Escalate to CS Lead if unresolved in 14d')} />
          </div>
        </div>
      </ActionModal>

      {/* Modal: Milestone Submit / Verify / Extend */}
      <ActionModal
        open={Boolean(activeMs)}
        title={
          activeMs?.mode === 'submit'
            ? t('提交里程碑成果与证据', 'Submit Milestone Evidence')
            : activeMs?.mode === 'verify'
              ? t('独立复核里程碑', 'Independent Milestone Verification')
              : t('里程碑延期（保留原截止）', 'Extend Milestone Due Date')
        }
        onClose={() => setActiveMs(null)}
        footer={
          <>
            <button type="button" onClick={() => setActiveMs(null)} className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium">
              {t('取消', 'Cancel')}
            </button>
            <button type="button" onClick={() => void handleMilestoneAction()} className="h-8 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white">
              {t('确认提交', 'Confirm')}
            </button>
          </>
        }
      >
        {activeMs?.mode === 'submit' ? (
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">{t('成果证据编号/链接 *（仅任务打勾不可通过复核）', 'Verifiable Evidence Ref *')}</label>
              <input className="cs-input" value={msEvidence} onChange={(e) => setMsEvidence(e.target.value)} placeholder="DOC-QBR-2027-01" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">{t('结果摘要', 'Outcome Summary')}</label>
              <textarea className="cs-textarea" value={msOutcome} onChange={(e) => setMsOutcome(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">{t('关联任务号（可选）', 'Linked Task ID')}</label>
              <input className="cs-input" value={msTaskId} onChange={(e) => setMsTaskId(e.target.value)} />
            </div>
          </div>
        ) : activeMs?.mode === 'verify' ? (
          <div className="space-y-3">
            <p className="text-xs text-[var(--text-2)]">
              {t('成果证据：', 'Evidence: ')}{activeMs.ms.evidence_ref || t('（缺失）', '(Missing)')}
            </p>
            <AppSelect
              value={msVerifyDecision}
              onValueChange={(v) => setMsVerifyDecision(v === 'return' ? 'return' : 'approve')}
              options={[
                { value: 'approve', label: t('通过核验 (approve)', 'Approve') },
                { value: 'return', label: t('退回补充 (return)', 'Return to Working') },
              ]}
            />
            <textarea className="cs-textarea" value={msComment} onChange={(e) => setMsComment(e.target.value)} placeholder={t('复核意见', 'Reviewer comment')} />
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-[var(--text-2)]">
              {t('原截止日期（永久保留）：', 'Original Due (preserved): ')}{activeMs?.ms.original_due_on}
            </p>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">{t('新截止日期 *', 'New Due Date *')}</label>
              <input type="date" className="cs-input" value={msNewDue} onChange={(e) => setMsNewDue(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">{t('延期原因 *', 'Reason *')}</label>
              <textarea className="cs-textarea" value={msComment} onChange={(e) => setMsComment(e.target.value)} />
            </div>
          </div>
        )}
      </ActionModal>

      {/* Modal: Renewal Follow-up / Outcome */}
      <ActionModal
        open={Boolean(activeRen)}
        title={
          activeRen?.mode === 'followup'
            ? t('记录续约跟进与意向', 'Record Renewal Follow-up')
            : t('确认续约周期结论', 'Confirm Renewal Outcome')
        }
        onClose={() => setActiveRen(null)}
        footer={
          <>
            <button type="button" onClick={() => setActiveRen(null)} className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium">
              {t('取消', 'Cancel')}
            </button>
            <button type="button" onClick={() => void handleRenewalAction()} className="h-8 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white">
              {t('保存', 'Save')}
            </button>
          </>
        }
      >
        {activeRen?.mode === 'followup' ? (
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">{t('客户意向（不自动计入续约）', 'Renewal Intent')}</label>
              <AppSelect
                value={renIntent}
                onValueChange={setRenIntent}
                options={[
                  { value: 'positive', label: t('意向积极 (positive)', 'Positive') },
                  { value: 'expansion', label: t('增购意向 (expansion)', 'Expansion') },
                  { value: 'neutral', label: t('观望中性 (neutral)', 'Neutral') },
                  { value: 'contraction', label: t('缩减风险 (contraction)', 'Contraction') },
                  { value: 'at_risk', label: t('流失高危 (at_risk)', 'At Risk') },
                ]}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">{t('阻碍 / 竞品原因', 'Blocker / Competitor')}</label>
              <input className="cs-input" value={renBlocker} onChange={(e) => setRenBlocker(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">{t('跟进摘要 *', 'Summary *')}</label>
              <textarea className="cs-textarea" value={renSummary} onChange={(e) => setRenSummary(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">{t('下次跟进日期', 'Next Follow-up')}</label>
              <input type="date" className="cs-input" value={renNextOn} onChange={(e) => setRenNextOn(e.target.value)} />
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">{t('续约结论', 'Outcome')}</label>
              <AppSelect
                value={renOutcome}
                onValueChange={(v) => setRenOutcome(v as 'renewed' | 'churned' | 'deferred')}
                options={[
                  { value: 'renewed', label: t('已确认续约 (renewed)', 'Renewed') },
                  { value: 'deferred', label: t('待定复访 (deferred)', 'Deferred') },
                  { value: 'churned', label: t('确认流失 (churned)', 'Churned') },
                ]}
              />
            </div>
            {renOutcome === 'renewed' ? (
              <>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[var(--text-2)]">{t('确认依据方式', 'Confirmation Mode')}</label>
                  <AppSelect
                    value={renConfirmMode}
                    onValueChange={(v) => setRenConfirmMode(v === 'dual_person' ? 'dual_person' : 'formal_source')}
                    options={[
                      { value: 'formal_source', label: t('正式续签合同来源引用', 'Formal Contract Source') },
                      { value: 'dual_person', label: t('独立双人手工确认', 'Independent Dual Confirmation') },
                    ]}
                  />
                </div>
                {renConfirmMode === 'formal_source' ? (
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-[var(--text-2)]">{t('正式续签合同编号 *', 'Formal Contract Ref *')}</label>
                    <input className="cs-input" value={renSourceRef} onChange={(e) => setRenSourceRef(e.target.value)} placeholder="CTR-2027-RENEW-01" />
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5">
                    <input className="cs-input" value={renSecId} onChange={(e) => setRenSecId(e.target.value)} placeholder={t('第二确认人 ID', '2nd Confirmer ID')} />
                    <input className="cs-input" value={renSecName} onChange={(e) => setRenSecName(e.target.value)} placeholder={t('第二确认人姓名', '2nd Confirmer Name')} />
                  </div>
                )}
              </>
            ) : null}
            {renOutcome === 'deferred' ? (
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">{t('必填：复访日期 *', 'Mandatory Revisit Date *')}</label>
                <input type="date" className="cs-input" value={renRevisitOn} onChange={(e) => setRenRevisitOn(e.target.value)} />
              </div>
            ) : null}
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">{t('结论说明 / 原因', 'Reason / Notes')}</label>
              <textarea className="cs-textarea" value={renReason} onChange={(e) => setRenReason(e.target.value)} />
            </div>
          </div>
        )}
      </ActionModal>
    </div>
  )
}
