import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  Coins,
  Download,
  Gift,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  ShieldAlert,
  Sparkles,
  Ticket,
  Upload,
  Users,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { api } from '@/lib/api'
import { hostConfirm, hostToast, initHostBridge } from '@/lib/dootask'
import { I18nProvider, type Lang, useI18n } from '@/lib/i18n'
import type {
  AdjustmentRecord,
  BenefitRecord,
  CouponRecord,
  DashboardPayload,
  FraudFlagRecord,
  MemberRecord,
  OutboxRecord,
  PointRuleRecord,
  RedemptionRecord,
  SavedViewRecord,
  TierRuleRecord,
} from '@/lib/types'
import { AppSelect } from '@/components/AppSelect'
import {
  AppLogoMark,
  CountBadge,
  PrimaryButton,
  SecondaryButton,
  StatusPill,
  formatPoints,
  formatYuan,
  memberStatusTone,
  tierTone,
} from '@/components/CommonUI'

const MemberDetailDrawer = lazy(
  () => import('@/components/MemberDetailDrawer'),
)
const EarnReverseDrawer = lazy(() =>
  import('@/components/ActionDrawers').then((m) => ({
    default: m.EarnReverseDrawer,
  })),
)
const RedeemCouponDrawer = lazy(() =>
  import('@/components/ActionDrawers').then((m) => ({
    default: m.RedeemCouponDrawer,
  })),
)
const CreateMemberDrawer = lazy(() =>
  import('@/components/ActionDrawers').then((m) => ({
    default: m.CreateMemberDrawer,
  })),
)
const AdjustmentFraudDrawer = lazy(() =>
  import('@/components/ActionDrawers').then((m) => ({
    default: m.AdjustmentFraudDrawer,
  })),
)
const ImportCsvModal = lazy(() =>
  import('@/components/ActionDrawers').then((m) => ({
    default: m.ImportCsvModal,
  })),
)

type TabKey = 'overview' | 'members' | 'coupons' | 'rules' | 'risk'

function WorkspaceInner() {
  const { lang, t } = useI18n()
  const [tab, setTab] = useState<TabKey>('overview')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  // Data states
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null)
  const [members, setMembers] = useState<MemberRecord[]>([])
  const [coupons, setCoupons] = useState<CouponRecord[]>([])
  const [redemptions, setRedemptions] = useState<RedemptionRecord[]>([])
  const [tierRules, setTierRules] = useState<TierRuleRecord[]>([])
  const [pointRules, setPointRules] = useState<PointRuleRecord[]>([])
  const [benefits, setBenefits] = useState<BenefitRecord[]>([])
  const [adjustments, setAdjustments] = useState<AdjustmentRecord[]>([])
  const [fraudFlags, setFraudFlags] = useState<FraudFlagRecord[]>([])
  const [outbox, setOutbox] = useState<OutboxRecord[]>([])
  const [views, setViews] = useState<SavedViewRecord[]>([])

  // Authorized member filters (NO global search: protocol)
  const [filterMemberNo, setFilterMemberNo] = useState('')
  const [filterPhone4, setFilterPhone4] = useState('')
  const [filterTier, setFilterTier] = useState('all')
  const [filterStatus, setFilterStatus] = useState('all')
  const filterInputRef = useRef<HTMLInputElement>(null)

  // Independent drawers / modals (each rendered inside its own <Suspense>)
  const [detailOpen, setDetailOpen] = useState(false)
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null)
  const [earnOpen, setEarnOpen] = useState(false)
  const [earnMode, setEarnMode] = useState<'earn' | 'reverse'>('earn')
  const [earnMemberNo, setEarnMemberNo] = useState('')
  const [redeemOpen, setRedeemOpen] = useState(false)
  const [redeemMemberNo, setRedeemMemberNo] = useState('')
  const [redeemCouponCode, setRedeemCouponCode] = useState('')
  const [createMemberOpen, setCreateMemberOpen] = useState(false)
  const [riskDrawerOpen, setRiskDrawerOpen] = useState(false)
  const [riskDrawerMode, setRiskDrawerMode] = useState<'adjustment' | 'fraud'>(
    'adjustment',
  )
  const [riskMemberNo, setRiskMemberNo] = useState('')
  const [importOpen, setImportOpen] = useState(false)

  const loadAll = useCallback(async () => {
    setRefreshing(true)
    try {
      const [
        dashRes,
        memRes,
        cpnRes,
        redRes,
        ruleRes,
        adjRes,
        frdRes,
        obxRes,
        viewRes,
      ] = await Promise.all([
        api.dashboard(),
        api.listMembers({
          memberNo: filterMemberNo.trim(),
          phoneLast4: filterPhone4.trim(),
          tier: filterTier,
          status: filterStatus,
        }),
        api.listCoupons(),
        api.listRedemptions(),
        api.listRules(),
        api.listAdjustments(),
        api.listFraudFlags(),
        api.listOutbox(),
        api.listViews().catch(() => ({ items: [] })),
      ])
      setDashboard(dashRes)
      setMembers(memRes.items)
      setCoupons(cpnRes.items)
      setRedemptions(redRes.items)
      setTierRules(ruleRes.tierRules)
      setPointRules(ruleRes.pointRules)
      setBenefits(ruleRes.benefits)
      setAdjustments(adjRes.items)
      setFraudFlags(frdRes.items)
      setOutbox(obxRes.items)
      setViews(viewRes.items)
      setHasLoaded(true)
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setRefreshing(false)
    }
  }, [filterMemberNo, filterPhone4, filterTier, filterStatus])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  // Bare `/` focuses authorized memberNo filter when not typing (never hijacks Cmd/Ctrl+K)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (tab !== 'members') return
      e.preventDefault()
      filterInputRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tab])

  const rep = dashboard?.reports
  const riskCount = (rep?.pendingAdjustments ?? 0) + (rep?.openFraudFlags ?? 0)
  const hasFilters =
    filterMemberNo.trim() !== '' ||
    filterPhone4.trim() !== '' ||
    filterTier !== 'all' ||
    filterStatus !== 'all'

  const handleSaveView = async () => {
    const name =
      lang === 'zh'
        ? `筛选视图 ${new Date().toLocaleTimeString('zh-CN', { hour12: false }).slice(0, 5)}`
        : `Saved View ${views.length + 1}`
    try {
      await api.createView(name, {
        memberNo: filterMemberNo,
        phoneLast4: filterPhone4,
        tier: filterTier,
        status: filterStatus,
      })
      await hostToast('success', lang === 'zh' ? '筛选视图已保存' : 'View saved')
      void loadAll()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  const handleRevokeCoupon = async (cpn: CouponRecord) => {
    const ok = await hostConfirm({
      title: lang === 'zh' ? '确认撤销优惠券' : 'Confirm Coupon Revocation',
      content:
        lang === 'zh'
          ? `确认撤销优惠券「${cpn.couponCode} · ${cpn.title}」吗？撤销后将无法继续兑换。`
          : `Revoke coupon ${cpn.couponCode}? It will no longer be redeemable.`,
    })
    if (!ok) return
    try {
      await api.revokeCoupon(cpn.id, {
        reason: '运营审批下架撤回',
      })
      await hostToast('success', lang === 'zh' ? '优惠券已撤销' : 'Coupon revoked')
      void loadAll()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  const handleApproveAdj = async (adj: AdjustmentRecord) => {
    const ok = await hostConfirm({
      title: lang === 'zh' ? '审批通过人工补偿' : 'Approve Point Adjustment',
      content:
        lang === 'zh'
          ? `批准为会员 ${adj.memberNo} 调整 ${adj.pointsDelta > 0 ? '+' : ''}${formatPoints(adj.pointsDelta)} 积分（来源 ${adj.sourceRef}）并立即写入不可变流水？`
          : `Approve ${adj.pointsDelta} pts for ${adj.memberNo} and post to ledger?`,
    })
    if (!ok) return
    try {
      await api.approveAdjustment(adj.id, '审批核实通过')
      await hostToast('success', lang === 'zh' ? '已审批并入账' : 'Approved and posted')
      void loadAll()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  const handleRejectAdj = async (adj: AdjustmentRecord) => {
    const ok = await hostConfirm({
      title: lang === 'zh' ? '驳回人工补偿' : 'Reject Adjustment',
      content:
        lang === 'zh'
          ? `确认驳回 ${adj.adjustmentNo}（${adj.memberNo}）？`
          : `Reject ${adj.adjustmentNo}?`,
    })
    if (!ok) return
    try {
      await api.rejectAdjustment(adj.id, '材料不足驳回')
      await hostToast('success', lang === 'zh' ? '已驳回补偿申请' : 'Adjustment rejected')
      void loadAll()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  const handleResolveFraud = async (
    flag: FraudFlagRecord,
    resolution: 'cleared' | 'confirmed_fraud',
  ) => {
    const ok = await hostConfirm({
      title:
        resolution === 'cleared'
          ? lang === 'zh'
            ? '解除风控并解冻账户'
            : 'Clear Fraud & Unfreeze'
          : lang === 'zh'
            ? '确认刷分维持冻结'
            : 'Confirm Fraud',
      content:
        resolution === 'cleared'
          ? `确认核实 ${flag.memberNo} 无异常并解除账户冻结？`
          : `确认 ${flag.memberNo} 存在刷分行为并维持冻结（保留历史流水留证）？`,
    })
    if (!ok) return
    try {
      await api.resolveFraudFlag(flag.id, {
        resolution,
        reviewNote:
          resolution === 'cleared'
            ? '人工复核交易凭证真实有效，解除冻结'
            : '确认刷分，维持冻结',
        unfreezeMember: resolution === 'cleared',
      })
      await hostToast('success', lang === 'zh' ? '风控状态已更新' : 'Fraud flag updated')
      void loadAll()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  const handlePublishRule = async (rule: PointRuleRecord) => {
    const ok = await hostConfirm({
      title: lang === 'zh' ? '发布并冻结积分规则版本' : 'Publish & Freeze Rule',
      content:
        lang === 'zh'
          ? `发布「${rule.name} (${rule.ruleCode} v${rule.version})」后版本将永久冻结，不会追溯修改历史账本。`
          : `Publish and freeze ${rule.ruleCode} v${rule.version}? Historical ledgers will not be modified.`,
    })
    if (!ok) return
    try {
      await api.publishPointRule(rule.id)
      await hostToast('success', lang === 'zh' ? '规则已发布并冻结' : 'Rule frozen & published')
      void loadAll()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  const handleRunExpiry = async () => {
    const ok = await hostConfirm({
      title: lang === 'zh' ? '执行幂等过期积分结算' : 'Run Idempotent Expiry Job',
      content:
        lang === 'zh'
          ? '按当前统计日结算所有已到期且未核销的积分批次；同一批次重启或重复执行均不会重复扣减。'
          : 'Expire all overdue point lots idempotently? Safe to re-run without duplicate deductions.',
    })
    if (!ok) return
    try {
      const res = await api.runExpiryJob({})
      await hostToast(
        'success',
        lang === 'zh'
          ? `结算完成：涉及 ${res.affectedMembers} 位会员，共过期 ${formatPoints(res.totalExpiredPoints)} 分${res.replayed ? '（幂等重放）' : ''}`
          : `Expired ${formatPoints(res.totalExpiredPoints)} pts across ${res.affectedMembers} members`,
      )
      void loadAll()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  const tabs: Array<{ key: TabKey; label: string; badge?: number }> = [
    { key: 'overview', label: t('tabOverview') },
    { key: 'members', label: t('tabMembers') },
    { key: 'coupons', label: t('tabCoupons') },
    { key: 'rules', label: t('tabRules') },
    { key: 'risk', label: t('tabRisk'), badge: riskCount },
  ]

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      {/* Transparent Host-Aligned Top Header */}
      <header className="ly-app-header">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <AppLogoMark size={28} />
          <span className="truncate text-[15px] font-semibold leading-none tracking-tight">
            {t('appTitle')}
          </span>
          {/* Desktop Segmented Tabs: concentric rounded-[12px] p-0.5 + rounded-[10px] h-[28px] */}
          <nav
            aria-label="Primary"
            className="ml-2 hidden shrink-0 items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
          >
            {tabs.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap select-none transition-colors ${
                  tab === item.key
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={
                  tab === item.key
                    ? { boxShadow: 'var(--segment-shadow)' }
                    : undefined
                }
              >
                <span className="leading-none">{item.label}</span>
                {item.badge ? (
                  <CountBadge count={item.badge} tone="danger" />
                ) : null}
              </button>
            ))}
          </nav>
        </div>

        {/* Header Actions aligned with capsule height (30px) */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAll()}
            aria-label={t('btnRefresh')}
            className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] shrink-0 items-center justify-center rounded-lg bg-[var(--fill-button)] text-[var(--text-2)] hover:bg-[var(--fill-button-hover)] hover:text-[var(--text)] transition-colors"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
            />
          </button>
          <button
            type="button"
            onClick={() => {
              setEarnMode('earn')
              setEarnMemberNo('')
              setEarnOpen(true)
            }}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white whitespace-nowrap select-none hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] transition-colors"
          >
            <Coins className="h-3.5 w-3.5" />
            <span className="leading-none">{t('btnEarn')}</span>
          </button>
        </div>
      </header>

      {/* Mobile Primary Tabs Bar (strictly md:hidden) */}
      <div className="ly-no-scrollbar flex shrink-0 items-center overflow-x-auto bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap select-none transition-colors ${
                tab === item.key
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)]'
              }`}
              style={
                tab === item.key
                  ? { boxShadow: 'var(--segment-shadow)' }
                  : undefined
              }
            >
              <span className="leading-none">{item.label}</span>
              {item.badge ? (
                <CountBadge count={item.badge} tone="danger" />
              ) : null}
            </button>
          ))}
        </div>
      </div>

      {/* Main Content Area: Full-Width Fluid Workspace */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {!hasLoaded ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-24 animate-pulse rounded-2xl bg-[var(--block)]"
              />
            ))}
          </div>
        ) : null}

        {/* TAB 1: OVERVIEW & REPORTS */}
        {hasLoaded && tab === 'overview' && rep ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <button
                type="button"
                onClick={() => setTab('members')}
                className="ly-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4 text-left"
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span>{t('kpiActiveMembers')}</span>
                  <Users className="h-4 w-4 text-[var(--primary-text)]" />
                </div>
                <div className="mt-2 text-2xl font-bold tabular-nums">
                  {rep.activeMembers}{' '}
                  <span className="text-xs font-normal text-[var(--text-3)]">
                    / {rep.totalMembers}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)]">
                  {lang === 'zh'
                    ? `冻结 ${rep.frozenMembers} · 撤回同意 ${rep.consentWithdrawnCount}`
                    : `Frozen ${rep.frozenMembers} · Withdrawn ${rep.consentWithdrawnCount}`}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTab('members')}
                className="ly-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4 text-left"
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span>{t('kpiLiability')}</span>
                  <Scale className="h-4 w-4 text-[var(--warning-text)]" />
                </div>
                <div className="mt-2 text-2xl font-bold tabular-nums">
                  {formatYuan(rep.liabilityEstimateCents)}
                </div>
                <div className="mt-1 text-[11px] tabular-nums text-[var(--text-3)]">
                  {formatPoints(rep.totalClosingPoints)} {t('ptsUnit')} ·{' '}
                  {lang === 'zh' ? '30日到期' : 'Exp 30d'}{' '}
                  {formatPoints(rep.totalExpiring30dPoints)}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTab('coupons')}
                className="ly-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4 text-left"
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span>{t('kpiRedemptionRate')}</span>
                  <Gift className="h-4 w-4 text-[var(--info-text)]" />
                </div>
                <div className="mt-2 text-2xl font-bold tabular-nums">
                  {rep.redemptionRatePct.toFixed(1)}%
                </div>
                <div className="mt-1 text-[11px] tabular-nums text-[var(--text-3)]">
                  {lang === 'zh'
                    ? `过期率 ${rep.expiryRatePct.toFixed(1)}% · 活动增量 +${rep.campaignLiftPct}%`
                    : `Expiry ${rep.expiryRatePct.toFixed(1)}% · Lift +${rep.campaignLiftPct}%`}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTab('risk')}
                className="ly-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4 text-left"
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span>{t('kpiRiskQueue')}</span>
                  <ShieldAlert className="h-4 w-4 text-[var(--danger-text)]" />
                </div>
                <div className="mt-2 text-2xl font-bold tabular-nums">
                  {riskCount}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)]">
                  {lang === 'zh'
                    ? `待审补偿 ${rep.pendingAdjustments} · 异常冻结 ${rep.openFraudFlags}`
                    : `Pending Adj ${rep.pendingAdjustments} · Open Fraud ${rep.openFraudFlags}`}
                </div>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {/* Tier Distribution & Reporting Spec */}
              <div className="rounded-2xl bg-[var(--block)] p-4 lg:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold">
                      {lang === 'zh'
                        ? '会员等级分布与积分账本口径'
                        : 'Tier Distribution & Reporting Spec'}
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--text-3)]">
                      {lang === 'zh' ? '统计日' : 'As of'} {rep.asOfDate} ·{' '}
                      {rep.timezone}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <SecondaryButton
                      size="sm"
                      onClick={() =>
                        void api
                          .downloadCsv('/export/ledger.csv')
                          .catch((e) => hostToast('error', (e as Error).message))
                      }
                    >
                      <Download className="h-3.5 w-3.5" />
                      {lang === 'zh' ? '导出流水 CSV' : 'Export Ledger'}
                    </SecondaryButton>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {rep.tierDistribution.map((td) => (
                    <div
                      key={td.tierCode}
                      className="rounded-xl bg-[var(--block-2)] p-3"
                    >
                      <StatusPill
                        label={td.tierName}
                        tone={tierTone(td.tierCode)}
                      />
                      <div className="mt-2 text-xl font-bold tabular-nums">
                        {td.count}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-4 rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-2)] space-y-1">
                  <div className="flex items-center gap-1.5 font-medium text-[var(--text)]">
                    <CheckCircle2 className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                    {lang === 'zh' ? '固定统计口径说明' : 'Fixed Denominator Spec'}
                  </div>
                  <p>{rep.denominatorSpec}</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 tabular-nums text-[var(--text-3)]">
                    <span>
                      累计发行：{formatPoints(rep.totalIssuedPoints)} 分
                    </span>
                    <span>
                      累计兑换：{formatPoints(rep.totalSpentPoints)} 分
                    </span>
                    <span>
                      累计冲正：{formatPoints(rep.totalReversedPoints)} 分
                    </span>
                    <span>
                      累计过期：{formatPoints(rep.totalExpiredPoints)} 分
                    </span>
                  </div>
                </div>
              </div>

              {/* Recent Immutable Audit Feed */}
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold">
                    {lang === 'zh' ? '最新账本与风控审计' : 'Recent Audit Feed'}
                  </h2>
                  <Sparkles className="h-4 w-4 text-[var(--text-3)]" />
                </div>
                <div className="mt-3 space-y-2">
                  {(dashboard?.recentEvents ?? []).slice(0, 6).map((evt) => (
                    <div
                      key={evt.id}
                      className="rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                    >
                      <div className="line-clamp-2 text-[var(--text)]">
                        {evt.summary}
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--text-3)]">
                        <span>{evt.actorName}</span>
                        <span>{evt.createdAt.slice(0, 16).replace('T', ' ')}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {/* TAB 2: MEMBERS & LEDGER */}
        {hasLoaded && tab === 'members' ? (
          <div className="space-y-4">
            {/* Filter Toolbar */}
            <div className="flex flex-col gap-2.5 md:flex-row md:flex-wrap md:items-center md:justify-between">
              <div className="flex flex-1 flex-wrap items-center gap-2">
                <div className="relative min-w-[200px] flex-1 md:max-w-[260px]">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                  <input
                    ref={filterInputRef}
                    className="ly-input with-icon"
                    value={filterMemberNo}
                    onChange={(e) => setFilterMemberNo(e.target.value)}
                    placeholder={t('placeholderMemberNo')}
                  />
                </div>
                <input
                  className="ly-input w-[132px] shrink-0"
                  maxLength={4}
                  value={filterPhone4}
                  onChange={(e) => setFilterPhone4(e.target.value)}
                  placeholder={t('placeholderPhone4')}
                />
                <AppSelect
                  variant="pill"
                  value={filterTier}
                  onValueChange={setFilterTier}
                  options={[
                    { value: 'all', label: t('allTiers') },
                    { value: 'bronze', label: t('tierBronze') },
                    { value: 'silver', label: t('tierSilver') },
                    { value: 'gold', label: t('tierGold') },
                    { value: 'platinum', label: t('tierPlatinum') },
                  ]}
                />
                <AppSelect
                  variant="pill"
                  value={filterStatus}
                  onValueChange={setFilterStatus}
                  options={[
                    { value: 'all', label: t('allStatuses') },
                    { value: 'active', label: t('statusActive') },
                    { value: 'frozen', label: t('statusFrozen') },
                  ]}
                />
                {hasFilters ? (
                  <SecondaryButton
                    size="sm"
                    onClick={() => {
                      setFilterMemberNo('')
                      setFilterPhone4('')
                      setFilterTier('all')
                      setFilterStatus('all')
                    }}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t('btnReset')}
                  </SecondaryButton>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {hasFilters ? (
                  <SecondaryButton size="sm" onClick={handleSaveView}>
                    <Bookmark className="h-3.5 w-3.5" />
                    {t('btnSaveView')}
                  </SecondaryButton>
                ) : null}
                <SecondaryButton size="sm" onClick={() => setImportOpen(true)}>
                  <Upload className="h-3.5 w-3.5" />
                  {t('btnImportCsv')}
                </SecondaryButton>
                <SecondaryButton
                  size="sm"
                  onClick={() =>
                    void api
                      .downloadCsv('/export/members.csv')
                      .catch((e) => hostToast('error', (e as Error).message))
                  }
                >
                  <Download className="h-3.5 w-3.5" />
                  {t('btnExportCsv')}
                </SecondaryButton>
                <PrimaryButton
                  size="sm"
                  onClick={() => setCreateMemberOpen(true)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t('btnNewMember')}
                </PrimaryButton>
              </div>
            </div>

            {views.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {views.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      try {
                        const f = JSON.parse(v.filtersJson) as Record<
                          string,
                          string
                        >
                        setFilterMemberNo(f.memberNo || '')
                        setFilterPhone4(f.phoneLast4 || '')
                        setFilterTier(f.tier || 'all')
                        setFilterStatus(f.status || 'all')
                      } catch {
                        // ignore
                      }
                    }}
                    className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--block)] px-2.5 text-xs text-[var(--text-2)] hover:text-[var(--text)]"
                  >
                    <Bookmark className="h-3 w-3 text-[var(--primary-text)]" />
                    {v.name}
                  </button>
                ))}
              </div>
            ) : null}

            {/* Desktop Table (>= 768px) */}
            <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                      <th className="py-3 pr-3 pl-4 font-medium whitespace-nowrap">
                        {lang === 'zh' ? '会员号 / 姓名' : 'Member'}
                      </th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">
                        {lang === 'zh' ? '等级与周期' : 'Tier & Cycle'}
                      </th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">
                        {lang === 'zh' ? '门店范围' : 'Store'}
                      </th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">
                        {lang === 'zh' ? '状态与同意' : 'Status & Consent'}
                      </th>
                      <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                        {lang === 'zh' ? '可用积分' : 'Balance'}
                      </th>
                      <th className="py-3 pr-4 pl-3 text-right font-medium whitespace-nowrap">
                        {lang === 'zh' ? '操作' : 'Actions'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {members.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="py-10 text-center text-[var(--text-3)]"
                        >
                          {t('emptyMembers')}
                        </td>
                      </tr>
                    ) : (
                      members.map((m) => (
                        <tr
                          key={m.id}
                          onClick={() => {
                            setSelectedMemberId(m.id)
                            setDetailOpen(true)
                          }}
                          className="ly-hover-block cursor-pointer transition-colors"
                        >
                          <td className="py-3 pr-3 pl-4">
                            <div className="font-semibold text-[var(--text)]">
                              {m.displayName}
                            </div>
                            <div className="text-[11px] tabular-nums text-[var(--text-3)]">
                              {m.memberNo} · {m.phoneMasked}
                            </div>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            <StatusPill
                              label={m.tierName}
                              tone={tierTone(m.tierCode)}
                            />
                            <div className="mt-1 text-[11px] text-[var(--text-3)]">
                              v{m.tierRuleVersion} · {m.tierCycleEnd}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-[var(--text-2)] whitespace-nowrap">
                            {m.storeScope}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <StatusPill
                                label={
                                  m.status === 'active'
                                    ? t('statusActive')
                                    : t('statusFrozen')
                                }
                                tone={memberStatusTone(m.status)}
                              />
                              {!m.consentMarketing ? (
                                <StatusPill
                                  label={
                                    lang === 'zh' ? '撤回营销' : 'No Mktg'
                                  }
                                  tone="warning"
                                />
                              ) : null}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                            <div className="text-sm font-bold text-[var(--text)]">
                              {formatPoints(m.closingPoints)}
                            </div>
                            {m.expiring30dPoints > 0 ? (
                              <div className="text-[11px] text-[var(--warning-text)]">
                                {lang === 'zh' ? '临期' : 'Exp'}{' '}
                                {formatPoints(m.expiring30dPoints)}
                              </div>
                            ) : null}
                          </td>
                          <td
                            className="py-3 pr-4 pl-3 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1.5">
                              <SecondaryButton
                                size="sm"
                                onClick={() => {
                                  setSelectedMemberId(m.id)
                                  setDetailOpen(true)
                                }}
                              >
                                {lang === 'zh' ? '账本' : 'Ledger'}
                              </SecondaryButton>
                              <PrimaryButton
                                size="sm"
                                disabled={m.status === 'frozen'}
                                onClick={() => {
                                  setRedeemMemberNo(m.memberNo)
                                  setRedeemCouponCode('')
                                  setRedeemOpen(true)
                                }}
                              >
                                {t('btnRedeem')}
                              </PrimaryButton>
                            </div>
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
              {members.length === 0 ? (
                <div className="rounded-2xl bg-[var(--block)] py-10 text-center text-xs text-[var(--text-3)]">
                  {t('emptyMembers')}
                </div>
              ) : (
                members.map((m) => (
                  <div
                    key={m.id}
                    onClick={() => {
                      setSelectedMemberId(m.id)
                      setDetailOpen(true)
                    }}
                    className="rounded-2xl bg-[var(--block)] p-4 active:opacity-90"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-[var(--text)]">
                            {m.displayName}
                          </span>
                          <StatusPill
                            label={m.tierName}
                            tone={tierTone(m.tierCode)}
                          />
                          <StatusPill
                            label={
                              m.status === 'active'
                                ? t('statusActive')
                                : t('statusFrozen')
                            }
                            tone={memberStatusTone(m.status)}
                          />
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-[var(--text-3)]">
                          <span>{m.memberNo}</span>
                          <span>{m.phoneMasked}</span>
                          <span>{m.storeScope}</span>
                        </div>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <div className="text-lg font-bold text-[var(--text)]">
                          {formatPoints(m.closingPoints)}
                        </div>
                        <div className="text-[11px] text-[var(--text-3)]">
                          {t('ptsUnit')}
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : null}

        {/* TAB 3: COUPONS & REDEMPTIONS */}
        {hasLoaded && tab === 'coupons' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {coupons.map((c) => (
                <div
                  key={c.id}
                  className="ly-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <Ticket className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                          <span className="truncate text-sm font-semibold">
                            {c.title}
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs tabular-nums text-[var(--text-3)]">
                          {c.couponCode} · {c.storeScope}
                        </div>
                      </div>
                      <StatusPill
                        label={
                          c.status === 'issued'
                            ? t('statusIssued')
                            : c.status === 'revoked'
                              ? t('statusRevoked')
                              : t('statusExpired')
                        }
                        tone={
                          c.status === 'issued'
                            ? 'success'
                            : c.status === 'revoked'
                              ? 'danger'
                              : 'warning'
                        }
                      />
                    </div>
                    <p className="mt-2 line-clamp-2 text-xs text-[var(--text-2)]">
                      {c.description}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-[var(--text-2)]">
                      <span className="font-semibold text-[var(--primary-text)]">
                        {formatPoints(c.pointsCost)} {t('ptsUnit')}
                      </span>
                      <span>
                        {lang === 'zh' ? '余量' : 'Stock'} {c.remainingStock} /{' '}
                        {c.totalStock}
                      </span>
                      <span>
                        {lang === 'zh' ? '限兑' : 'Limit'} {c.perMemberLimit}
                      </span>
                      <span>
                        {lang === 'zh' ? '到期' : 'Exp'} {c.expiresAt}
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-end gap-2">
                    {c.status === 'issued' ? (
                      <>
                        <SecondaryButton
                          size="sm"
                          danger
                          onClick={() => void handleRevokeCoupon(c)}
                        >
                          {t('btnRevoke')}
                        </SecondaryButton>
                        <PrimaryButton
                          size="sm"
                          disabled={c.remainingStock <= 0}
                          onClick={() => {
                            setRedeemMemberNo('')
                            setRedeemCouponCode(c.couponCode)
                            setRedeemOpen(true)
                          }}
                        >
                          <Gift className="h-3.5 w-3.5" />
                          {t('btnRedeem')}
                        </PrimaryButton>
                      </>
                    ) : (
                      <span className="truncate text-xs text-[var(--danger-text)]">
                        {c.revokeReason || c.status}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-2xl bg-[var(--block)] p-4">
              <h2 className="text-sm font-semibold">
                {lang === 'zh' ? '近期兑换凭证流水' : 'Recent Redemptions'}
              </h2>
              <div className="mt-3 space-y-2">
                {redemptions.map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--text)]">
                        {r.memberName} ({r.memberNo}) · {r.couponTitle} ×
                        {r.quantity}
                      </div>
                      <div className="mt-0.5 text-[var(--text-3)]">
                        凭证 {r.voucherCode} · 有效期至 {r.expiresAt}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 tabular-nums">
                      <StatusPill
                        label={r.status}
                        tone={r.status === 'revoked' ? 'danger' : 'success'}
                      />
                      <span className="font-semibold text-[var(--danger-text)]">
                        -{formatPoints(r.pointsSpent)} {t('ptsUnit')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        {/* TAB 4: RULES, BENEFITS & EXPIRY */}
        {hasLoaded && tab === 'rules' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--block)] p-4">
              <div>
                <h2 className="text-sm font-semibold">
                  {lang === 'zh'
                    ? '夜间过期积分幂等结算任务'
                    : 'Idempotent Nightly Expiry Job'}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-3)]">
                  {lang === 'zh'
                    ? '每笔入账批次独立追踪已过期额与唯一来源键，服务重启或重跑绝不重复扣减。'
                    : 'Tracks per-lot expired amounts and unique source keys; restarting never double-deducts.'}
                </p>
              </div>
              <PrimaryButton size="sm" onClick={() => void handleRunExpiry()}>
                {t('btnRunExpiry')}
              </PrimaryButton>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <h2 className="text-sm font-semibold">
                  {lang === 'zh'
                    ? '积分获取与活动规则（版本冻结）'
                    : 'Point Rules (Version Frozen)'}
                </h2>
                <div className="mt-3 space-y-2.5">
                  {pointRules.map((pr) => (
                    <div
                      key={pr.id}
                      className="rounded-xl bg-[var(--block-2)] p-3.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--text)]">
                          {pr.name} ({pr.ruleCode} v{pr.version})
                        </span>
                        <StatusPill
                          label={
                            pr.status === 'published'
                              ? lang === 'zh'
                                ? '已冻结发布'
                                : 'Frozen'
                              : lang === 'zh'
                                ? '草稿'
                                : 'Draft'
                          }
                          tone={pr.status === 'published' ? 'success' : 'warning'}
                        />
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[var(--text-2)]">
                        <span>倍率 {(pr.earnRateBps / 10000).toFixed(2)}x</span>
                        <span>取整 {pr.roundingMode}</span>
                        <span>单笔封顶 {formatPoints(pr.orderCapPoints)}</span>
                        <span>有效期 {pr.expiryDays} 天</span>
                        <span>
                          范围 {pr.storeScope}/{pr.channelScope}
                        </span>
                      </div>
                      {pr.status === 'draft' ? (
                        <div className="mt-2.5 flex justify-end">
                          <PrimaryButton
                            size="sm"
                            onClick={() => void handlePublishRule(pr)}
                          >
                            {lang === 'zh' ? '发布并冻结版本' : 'Publish & Freeze'}
                          </PrimaryButton>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-4">
                <div className="rounded-2xl bg-[var(--block)] p-4">
                  <h2 className="text-sm font-semibold">
                    {lang === 'zh'
                      ? '会员等级周期规则'
                      : 'Tier Cycle Snapshot Rules'}
                  </h2>
                  <div className="mt-3 space-y-2">
                    {tierRules.map((tr) => (
                      <div
                        key={tr.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <StatusPill
                              label={tr.tierName}
                              tone={tierTone(tr.tierCode)}
                            />
                            <span className="text-[var(--text-2)]">
                              ≥ {formatPoints(tr.minCyclePoints)} 分 ·{' '}
                              {(tr.earnMultiplierBps / 10000).toFixed(2)}x
                            </span>
                          </div>
                          <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                            {tr.benefitsSummary}
                          </div>
                        </div>
                        <span className="shrink-0 text-[11px] text-[var(--text-3)]">
                          v{tr.version}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl bg-[var(--block)] p-4">
                  <h2 className="text-sm font-semibold">
                    {lang === 'zh' ? '等级权益目录' : 'Tier Benefits'}
                  </h2>
                  <div className="mt-3 space-y-2">
                    {benefits.map((b) => (
                      <div
                        key={b.id}
                        className="rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-[var(--text)]">
                            {b.name}
                          </span>
                          <StatusPill
                            label={b.tierCode}
                            tone={tierTone(b.tierCode)}
                          />
                        </div>
                        <p className="mt-1 text-[11px] text-[var(--text-3)]">
                          {b.description}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {/* TAB 5: RISK, APPROVALS & OUTBOX */}
        {hasLoaded && tab === 'risk' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-end gap-2">
              <SecondaryButton
                size="sm"
                danger
                onClick={() => {
                  setRiskDrawerMode('fraud')
                  setRiskMemberNo('')
                  setRiskDrawerOpen(true)
                }}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                {t('btnFlagFraud')}
              </SecondaryButton>
              <PrimaryButton
                size="sm"
                onClick={() => {
                  setRiskDrawerMode('adjustment')
                  setRiskMemberNo('')
                  setRiskDrawerOpen(true)
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                {t('btnSubmitAdj')}
              </PrimaryButton>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Manual Adjustments Queue */}
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <h2 className="text-sm font-semibold">
                  {lang === 'zh'
                    ? '人工积分补偿审批队列'
                    : 'Manual Adjustment Approvals'}
                </h2>
                <div className="mt-3 space-y-2.5">
                  {adjustments.map((adj) => (
                    <div
                      key={adj.id}
                      className="rounded-xl bg-[var(--block-2)] p-3.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--text)]">
                          {adj.memberName} ({adj.memberNo}) ·{' '}
                          <span className="tabular-nums text-[var(--primary-text)]">
                            {adj.pointsDelta >= 0 ? '+' : ''}
                            {formatPoints(adj.pointsDelta)} 分
                          </span>
                        </span>
                        <StatusPill
                          label={
                            adj.status === 'pending_approval'
                              ? t('statusPending')
                              : adj.status === 'approved'
                                ? t('statusApproved')
                                : t('statusRejected')
                          }
                          tone={
                            adj.status === 'approved'
                              ? 'success'
                              : adj.status === 'pending_approval'
                                ? 'warning'
                                : 'danger'
                          }
                        />
                      </div>
                      <p className="mt-1 text-[var(--text-2)]">{adj.reason}</p>
                      <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-[var(--text-3)]">
                        <span>单号 {adj.adjustmentNo}</span>
                        <span>来源 {adj.sourceRef}</span>
                        <span>审批人 {adj.approverName}</span>
                      </div>
                      {adj.status === 'pending_approval' ? (
                        <div className="mt-2.5 flex justify-end gap-2">
                          <SecondaryButton
                            size="sm"
                            danger
                            onClick={() => void handleRejectAdj(adj)}
                          >
                            {t('btnReject')}
                          </SecondaryButton>
                          <PrimaryButton
                            size="sm"
                            onClick={() => void handleApproveAdj(adj)}
                          >
                            {t('btnApprove')}
                          </PrimaryButton>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>

              {/* Anti-Fraud Flags & Freeze */}
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <h2 className="text-sm font-semibold">
                  {lang === 'zh'
                    ? '疑似刷分冻结与风控复核'
                    : 'Anti-Fraud Flags & Frozen Accounts'}
                </h2>
                <div className="mt-3 space-y-2.5">
                  {fraudFlags.map((f) => (
                    <div
                      key={f.id}
                      className="rounded-xl bg-[var(--block-2)] p-3.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-semibold text-[var(--text)]">
                          <AlertTriangle className="h-3.5 w-3.5 text-[var(--danger-text)]" />
                          <span>
                            {f.memberName} ({f.memberNo})
                          </span>
                        </div>
                        <StatusPill
                          label={
                            f.status === 'open'
                              ? t('statusOpen')
                              : f.status === 'cleared'
                                ? t('statusCleared')
                                : t('statusConfirmedFraud')
                          }
                          tone={
                            f.status === 'cleared'
                              ? 'success'
                              : f.status === 'open'
                                ? 'danger'
                                : 'warning'
                          }
                        />
                      </div>
                      <p className="mt-1 text-[var(--text-2)]">
                        {f.description}
                      </p>
                      <div className="mt-1 text-[11px] text-[var(--text-3)]">
                        {f.flagCode} · {f.ruleTriggered}
                      </div>
                      {f.status === 'open' || f.status === 'reviewing' ? (
                        <div className="mt-2.5 flex justify-end gap-2">
                          <SecondaryButton
                            size="sm"
                            danger
                            onClick={() =>
                              void handleResolveFraud(f, 'confirmed_fraud')
                            }
                          >
                            {lang === 'zh' ? '确认刷分' : 'Confirm Fraud'}
                          </SecondaryButton>
                          <PrimaryButton
                            size="sm"
                            onClick={() => void handleResolveFraud(f, 'cleared')}
                          >
                            {lang === 'zh' ? '核实解冻' : 'Clear & Unfreeze'}
                          </PrimaryButton>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Outbox Delivery Queue */}
            <div className="rounded-2xl bg-[var(--block)] p-4">
              <h2 className="text-sm font-semibold">
                {lang === 'zh'
                  ? '通知 Outbox 防重队列（失败可重试）'
                  : 'Notification Outbox (Retryable)'}
              </h2>
              <div className="mt-3 space-y-2">
                {outbox.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-[var(--text)]">
                        {item.title}
                      </div>
                      <div className="truncate text-[11px] text-[var(--text-3)]">
                        {item.body}{' '}
                        {item.lastError ? `(${item.lastError})` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusPill
                        label={item.status}
                        tone={
                          item.status === 'sent'
                            ? 'success'
                            : item.status === 'failed'
                              ? 'danger'
                              : 'info'
                        }
                      />
                      {item.status === 'failed' ? (
                        <SecondaryButton
                          size="sm"
                          onClick={async () => {
                            await api.retryOutbox(item.id)
                            await hostToast('success', '已重新加入发送队列')
                            void loadAll()
                          }}
                        >
                          {lang === 'zh' ? '重试' : 'Retry'}
                        </SecondaryButton>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </main>

      {/* Independent <Suspense> boundary per lazy drawer / modal (UI_GUIDELINES §4.3) */}
      <Suspense fallback={null}>
        <MemberDetailDrawer
          open={detailOpen}
          memberId={selectedMemberId}
          onClose={() => setDetailOpen(false)}
          onChanged={() => void loadAll()}
          onOpenEarn={(mno, m) => {
            setEarnMemberNo(mno)
            setEarnMode(m)
            setEarnOpen(true)
          }}
          onOpenRedeem={(mno) => {
            setRedeemMemberNo(mno)
            setRedeemCouponCode('')
            setRedeemOpen(true)
          }}
          onOpenFraud={(mno) => {
            setRiskDrawerMode('fraud')
            setRiskMemberNo(mno)
            setRiskDrawerOpen(true)
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <EarnReverseDrawer
          open={earnOpen}
          initialMode={earnMode}
          initialMemberNo={earnMemberNo}
          members={members}
          onClose={() => setEarnOpen(false)}
          onSuccess={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <RedeemCouponDrawer
          open={redeemOpen}
          initialMemberNo={redeemMemberNo}
          initialCouponCode={redeemCouponCode}
          members={members}
          coupons={coupons}
          onClose={() => setRedeemOpen(false)}
          onSuccess={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CreateMemberDrawer
          open={createMemberOpen}
          onClose={() => setCreateMemberOpen(false)}
          onSuccess={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <AdjustmentFraudDrawer
          open={riskDrawerOpen}
          mode={riskDrawerMode}
          initialMemberNo={riskMemberNo}
          members={members}
          onClose={() => setRiskDrawerOpen(false)}
          onSuccess={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ImportCsvModal
          open={importOpen}
          onClose={() => setImportOpen(false)}
          onSuccess={() => void loadAll()}
        />
      </Suspense>
    </div>
  )
}

export default function App() {
  const [lang, setLang] = useState<Lang>('zh')

  useEffect(() => {
    return initHostBridge({
      onLang: (next) => setLang(next),
    })
  }, [])

  return (
    <I18nProvider lang={lang}>
      <WorkspaceInner />
      <Toaster position="top-center" richColors />
    </I18nProvider>
  )
}
