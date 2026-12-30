import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Plus,
  Receipt,
  Search,
  Wallet,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  CategoryTag,
  ClaimStatusBadge,
  OverLimitBadge,
  UserChip,
} from '@/components/ExpenseBadges'
import { createExportApi, fetchClaims, fetchMe } from '@/lib/api'
import { ALL_CATEGORIES, formatDateShort, formatMoney, todayIsoDate } from '@/lib/domain'
import {
  downloadDooTaskFile,
  getAppTokenSafe,
  seedUserProfiles,
  showToast,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { DashboardKpi, ExpenseClaim, MeResponse } from '@/lib/types'

// 按需懒加载非首屏页签、详情抽屉与编辑弹窗，瘦身首屏 bundle
const ClaimDetailDrawer = lazy(() =>
  import('@/components/ClaimDetailDrawer').then((m) => ({
    default: m.ClaimDetailDrawer,
  })),
)
const ClaimFormModal = lazy(() =>
  import('@/components/ClaimFormModal').then((m) => ({
    default: m.ClaimFormModal,
  })),
)
const LoansView = lazy(() =>
  import('@/components/LoansView').then((m) => ({ default: m.LoansView })),
)
const BudgetsView = lazy(() =>
  import('@/components/BudgetsView').then((m) => ({ default: m.BudgetsView })),
)
const PayoutsView = lazy(() =>
  import('@/components/PayoutsView').then((m) => ({ default: m.PayoutsView })),
)
const SettingsView = lazy(() =>
  import('@/components/SettingsView').then((m) => ({ default: m.SettingsView })),
)

type ActiveTab = 'claims' | 'loans' | 'budgets' | 'payouts' | 'settings'
type KpiFocus = 'none' | 'to_approve' | 'approved' | 'over_limit'

const EMPTY_KPI: DashboardKpi = {
  pendingMyApprovalCount: 0,
  pendingPayoutCount: 0,
  pendingPayoutAmount: 0,
  monthTotalAmount: 0,
  monthDeductibleTax: 0,
  overLimitCount: 0,
  totalClaims: 0,
  unsettledLoanAmount: 0,
}

export function ExpensesWorkbench() {
  const { locale, t } = useLocale()

  const [tab, setTab] = useState<ActiveTab>('claims')
  const [me, setMe] = useState<MeResponse | null>(null)
  const [claims, setClaims] = useState<Array<ExpenseClaim>>([])
  const [kpi, setKpi] = useState<DashboardKpi>(EMPTY_KPI)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)

  // Filters
  const [scope, setScope] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [keyword, setKeyword] = useState('')

  // Lazy-mounted drawer & form modal (kept mounted after first open to preserve exit animation)
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(null)
  const [drawerMounted, setDrawerMounted] = useState(false)
  const [focusedBudgetId, setFocusedBudgetId] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [formMounted, setFormMounted] = useState(false)
  const [editingClaim, setEditingClaim] = useState<ExpenseClaim | null>(null)

  const openDetailDrawer = useCallback((id: string) => {
    setDrawerMounted(true)
    setSelectedClaimId(id)
  }, [])

  const openClaimForm = useCallback((claim: ExpenseClaim | null) => {
    setFormMounted(true)
    setEditingClaim(claim)
    setFormOpen(true)
  }, [])

  // Consume deep-link params (?claim_id=...&expense_id=...&claimId=...&budget_id=...&budgetId=...&tab=...) and clean URL
  useEffect(() => {
    if (typeof window === 'undefined') return
    const consumeDeepLink = () => {
      const url = new URL(window.location.href)
      const deepClaimId =
        url.searchParams.get('claim_id') ||
        url.searchParams.get('expense_id') ||
        url.searchParams.get('claimId')
      const deepBudgetId =
        url.searchParams.get('budget_id') || url.searchParams.get('budgetId')
      const deepTab = url.searchParams.get('tab')
      let changed = false

      if (
        deepTab === 'claims' ||
        deepTab === 'loans' ||
        deepTab === 'budgets' ||
        deepTab === 'payouts' ||
        deepTab === 'settings'
      ) {
        setTab(deepTab)
        url.searchParams.delete('tab')
        changed = true
      }

      if (deepClaimId) {
        if (!deepTab) {
          setTab('claims')
        }
        openDetailDrawer(deepClaimId)
        url.searchParams.delete('claim_id')
        url.searchParams.delete('expense_id')
        url.searchParams.delete('claimId')
        changed = true
      }

      if (deepBudgetId) {
        setTab('budgets')
        setFocusedBudgetId(deepBudgetId)
        url.searchParams.delete('budget_id')
        url.searchParams.delete('budgetId')
        changed = true
      }

      if (changed) {
        window.history.replaceState({}, '', url.pathname + url.search + url.hash)
      }
    }

    consumeDeepLink()
    window.addEventListener('popstate', consumeDeepLink)
    return () => {
      window.removeEventListener('popstate', consumeDeepLink)
    }
  }, [openDetailDrawer])

  const reqSeqRef = useRef(0)

  // First-screen parallel bootstrap: single-flight getAppToken() -> Promise.all(/api/me, /api/claims)
  useEffect(() => {
    let cancelled = false
    const reqSeq = ++reqSeqRef.current
    async function bootstrap() {
      const token = await getAppTokenSafe()
      if (cancelled) return
      const [meRes, claimsRes] = await Promise.all([
        fetchMe({ token }).catch(() => null),
        fetchClaims(
          { scope: 'all', status: 'all', category: 'all', keyword: '' },
          { token },
        ).catch((err: Error) => ({ __error: err }) as const),
      ])
      if (cancelled) return
      if (meRes) {
        setMe(meRes)
        if (meRes.user?.userid > 0) {
          seedUserProfiles([meRes.user])
        }
      }
      if (reqSeq !== reqSeqRef.current) return
      if ('__error' in claimsRes) {
        setHasLoaded(true)
        await showToast('error', claimsRes.__error.message)
      } else {
        setClaims(claimsRes.items ?? [])
        setKpi(claimsRes.kpi ?? EMPTY_KPI)
        setHasLoaded(true)
      }
    }
    void bootstrap()
    return () => {
      cancelled = true
    }
  }, [])

  // SWR silent refresh on filter/mutation (never flashes skeleton after initial load)
  const loadClaims = useCallback(async () => {
    const reqSeq = ++reqSeqRef.current
    try {
      const res = await fetchClaims({
        scope,
        status: statusFilter,
        category: categoryFilter,
        keyword,
      })
      if (reqSeq !== reqSeqRef.current) return
      setClaims(res.items ?? [])
      setKpi(res.kpi ?? EMPTY_KPI)
      setHasLoaded(true)
    } catch (err) {
      if (reqSeq !== reqSeqRef.current) return
      setHasLoaded(true)
      await showToast('error', (err as Error).message)
    }
  }, [scope, statusFilter, categoryFilter, keyword])

  const skipFirstRef = useRef(true)
  useEffect(() => {
    if (skipFirstRef.current) {
      skipFirstRef.current = false
      return
    }
    void loadClaims()
  }, [loadClaims, refreshKey])

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1)
    void fetchMe().then((m) => setMe(m)).catch(() => {})
  }, [])

  // Active KPI card focus
  const kpiFocus: KpiFocus =
    scope === 'to_approve'
      ? 'to_approve'
      : statusFilter === 'approved'
        ? 'approved'
        : statusFilter === 'over_limit'
          ? 'over_limit'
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
    } else if (kind === 'over_limit') {
      setScope('all')
      setStatusFilter('over_limit')
    }
  }

  function resetFilters() {
    setScope('all')
    setStatusFilter('all')
    setCategoryFilter('all')
    setKeyword('')
  }

  const hasFilters =
    scope !== 'all' ||
    statusFilter !== 'all' ||
    categoryFilter !== 'all' ||
    keyword.trim() !== ''

  // Lazy-load SheetJS xlsx -> build dual-sheet workbook -> POST /api/exports 60s one-time link
  async function handleExportXlsx() {
    setExporting(true)
    try {
      const [res, { buildExpensesXlsxBase64 }] = await Promise.all([
        fetchClaims({
          scope,
          status: statusFilter,
          category: categoryFilter,
          keyword,
        }),
        import('@/lib/export'),
      ])
      const list = res.items ?? []
      const contentBase64 = await buildExpensesXlsxBase64(list)
      const filename = `expenses-ledger-${todayIsoDate()}.xlsx`
      const signed = await createExportApi({
        filename,
        contentBase64,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      await downloadDooTaskFile(signed.url, signed.filename)
      await showToast('success', `已导出 ${list.length} 笔报销双表台账 (.xlsx)`)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setExporting(false)
    }
  }

  const tabs: Array<{ id: ActiveTab; label: string; badge?: number }> = [
    {
      id: 'claims',
      label: t('tabClaims'),
      badge: kpi.pendingMyApprovalCount,
    },
    { id: 'loans', label: t('tabLoans') },
    { id: 'budgets', label: t('tabBudgets') },
    {
      id: 'payouts',
      label: t('tabPayouts'),
      badge: me?.canPayout ? kpi.pendingPayoutCount : 0,
    },
    { id: 'settings', label: t('tabSettings') },
  ]

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--canvas)]">
      {/* 通透无底边沉浸式顶栏（28x28 #84c56a 图标盒） */}
      <header className="ex-app-header">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white" style={{ backgroundColor: '#F0A538' }}>
              <Receipt className="h-4 w-4" />
            </span>
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
              {t('appTitle')}
            </h1>
          </div>

          {/* 桌面端统一分段胶囊轨 */}
          <nav className="hidden items-center gap-0.5 rounded-[12px] bg-muted/80 p-0.5 md:inline-flex">
            {tabs.map((item) => {
              const active = tab === item.id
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
                  {(item.badge ?? 0) > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
                      <span>{item.badge}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        <button
          type="button"
          onClick={() => openClaimForm(null)}
          className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1 rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition ex-hover-primary md:h-8"
        >
          <Plus className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{t('newClaim')}</span>
          <span className="sm:hidden">{t('newClaimShort')}</span>
        </button>
      </header>

      {/* 移动端一级页签（通透无底边，px-4 pt-0 pb-3 md:hidden） */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="ex-no-scrollbar flex items-center justify-between gap-0.5 overflow-x-auto rounded-[12px] bg-muted/80 p-0.5">
          {tabs.map((item) => {
            const active = tab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex h-[28px] flex-auto shrink-0 items-center justify-center gap-0.5 whitespace-nowrap rounded-[10px] px-1.5 text-xs transition-all duration-150 ${
                  active
                    ? 'bg-[var(--segment)] font-semibold text-foreground shadow-xs'
                    : 'font-medium text-muted-foreground'
                }`}
              >
                <span>{item.label}</span>
                {(item.badge ?? 0) > 0 && (
                  <span className="inline-flex h-[15px] min-w-[15px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[10px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
                    <span>{item.badge}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* 主滚动容器：桌面全宽 px-6，header.bottom -> firstContent.top = 16px (md:pt-4) */}
      <main className="ex-safe-bottom flex-1 overflow-y-auto px-4 pt-0 md:px-6 md:pt-4">
        {tab === 'claims' && (
          <div className="space-y-4">
            {/* 4 KPI Cards (ring-inset selected state) */}
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
              <button
                type="button"
                onClick={() => handleKpiClick('to_approve')}
                className={`rounded-2xl bg-[var(--block)] p-3.5 text-left transition ex-card-hover ${
                  kpiFocus === 'to_approve'
                    ? 'ex-card-selected ring-2 ring-inset ring-[var(--brand)]'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiPendingApprove')}</span>
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--warning)]" />
                </div>
                <div className="mt-1.5 truncate text-lg font-bold tabular-nums text-[var(--text)] sm:text-xl">
                  {locale === 'en'
                    ? kpi.pendingMyApprovalCount
                    : `${kpi.pendingMyApprovalCount} 笔`}
                </div>
                <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                  {t('kpiPendingApproveSub', { n: kpi.overLimitCount })}
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleKpiClick('approved')}
                className={`rounded-2xl bg-[var(--block)] p-3.5 text-left transition ex-card-hover ${
                  kpiFocus === 'approved'
                    ? 'ex-card-selected ring-2 ring-inset ring-[var(--brand)]'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiPendingPayout')}</span>
                  <Banknote className="h-3.5 w-3.5 shrink-0 text-[var(--info)]" />
                </div>
                <div className="mt-1.5 truncate text-lg font-bold tabular-nums text-[var(--info-text)] sm:text-xl">
                  {formatMoney(kpi.pendingPayoutAmount, 'CNY', true)}
                </div>
                <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                  {t('kpiPendingPayoutSub', { n: kpi.pendingPayoutCount })}
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleKpiClick('over_limit')}
                className={`rounded-2xl bg-[var(--block)] p-3.5 text-left transition ex-card-hover ${
                  kpiFocus === 'over_limit'
                    ? 'ex-card-selected-danger ring-2 ring-inset ring-[var(--danger)]'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiMonthTotal')}</span>
                  <Wallet className="h-3.5 w-3.5 shrink-0 text-[var(--brand)]" />
                </div>
                <div className="mt-1.5 truncate text-lg font-bold tabular-nums text-[var(--text)] sm:text-xl">
                  {formatMoney(kpi.monthTotalAmount, 'CNY', true)}
                </div>
                <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                  {t('kpiMonthTotalSub', { n: kpi.totalClaims })}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTab('loans')}
                className="rounded-2xl bg-[var(--block)] p-3.5 text-left transition ex-card-hover"
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiDeductibleTax')}</span>
                  <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                </div>
                <div className="mt-1.5 truncate text-lg font-bold tabular-nums text-[var(--primary-text)] sm:text-xl">
                  {formatMoney(kpi.monthDeductibleTax, 'CNY', true)}
                </div>
                <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                  {t('kpiDeductibleTaxSub', {
                    v: kpi.unsettledLoanAmount.toLocaleString('zh-CN'),
                  })}
                </div>
              </button>
            </div>

            {/* Filter & Search Toolbar */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-auto sm:min-w-[200px] sm:flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder={t('searchPlaceholder')}
                  className="ex-input with-icon bg-[var(--block)]"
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
                  { value: 'paid', label: t('status_paid') },
                  { value: 'draft', label: t('status_draft') },
                  { value: 'rejected', label: t('status_rejected') },
                  { value: 'over_limit', label: t('status_over_limit') },
                ]}
              />

              <AppSelect
                variant="pill"
                value={categoryFilter}
                onValueChange={setCategoryFilter}
                options={[
                  { value: 'all', label: t('cat_all') },
                  ...ALL_CATEGORIES.map((c) => ({
                    value: c,
                    label: t(`cat_${c}`),
                  })),
                ]}
              />

              {hasFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex h-10 md:h-8 shrink-0 items-center rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text-2)] ex-hover-fill"
                >
                  {t('resetFilters')}
                </button>
              )}

              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExportXlsx()}
                className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--block)] px-3.5 text-xs font-medium text-[var(--text)] transition ex-hover-block disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                <span>{exporting ? t('exporting') : t('exportExcel')}</span>
              </button>
            </div>

            {/* Claims List */}
            {!hasLoaded ? (
              <div className="space-y-2.5 rounded-2xl bg-[var(--block)] p-4">
                <div className="h-14 animate-pulse rounded-xl bg-[var(--fill)]" />
                <div className="h-14 animate-pulse rounded-xl bg-[var(--fill)]" />
                <div className="h-14 animate-pulse rounded-xl bg-[var(--fill)]" />
              </div>
            ) : claims.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
                <Receipt className="mx-auto h-9 w-9 text-[var(--text-4)]" />
                <div className="mt-2.5 text-sm font-semibold text-[var(--text-2)]">
                  {t('emptyClaims')}
                </div>
                <div className="mt-1 text-xs text-[var(--text-3)]">
                  {t('emptyClaimsHint')}
                </div>
              </div>
            ) : (
              <div className="divide-y divide-[var(--separator)] overflow-hidden rounded-2xl bg-[var(--block)]">
                {claims.map((c) => {
                  const uniqueCats = Array.from(
                    new Set(c.items.map((it) => it.category)),
                  ).slice(0, 3)
                  const isMyTurn =
                    c.status === 'pending' &&
                    c.currentApproverId === me?.user?.userid
                  return (
                    <div
                      key={c.id}
                      onClick={() => openDetailDrawer(c.id)}
                      className="flex cursor-pointer flex-wrap items-center justify-between gap-3 px-4 py-3.5 transition ex-hover-block"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-[var(--text-3)]">
                            {c.claimNo}
                          </span>
                          <span className="truncate text-sm font-semibold text-[var(--text)]">
                            {c.title}
                          </span>
                          <ClaimStatusBadge status={c.status} />
                          {isMyTurn && (
                            <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--warning-text)]">
                              待我审批
                            </span>
                          )}
                          {c.hasOverLimit && (
                            <OverLimitBadge amount={c.overLimitAmount} />
                          )}
                          {c.loanOffsetAmount > 0 && (
                            <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--info-text)]">
                              {t('loanOffsetTag')} {formatMoney(c.loanOffsetAmount)}
                            </span>
                          )}
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                          <UserChip
                            userid={c.applicantId}
                            name={c.applicantName}
                            size="xs"
                          />
                          {uniqueCats.map((cat) => (
                            <CategoryTag key={cat} category={cat} />
                          ))}
                          {c.budgetName && (
                            <span className="truncate text-[var(--text-3)]">
                              预算：{c.budgetName}
                            </span>
                          )}
                          <span className="text-[var(--text-3)]">
                            {formatDateShort(c.createdAt)}
                          </span>
                        </div>

                        {c.hasOverLimit && c.overLimitReason && (
                          <div className="mt-1.5 flex items-center gap-1 truncate text-[11px] text-[var(--danger-text)]">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            <span className="truncate">
                              超标原因：{c.overLimitReason}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="shrink-0 text-right tabular-nums">
                        <div className="text-base font-bold text-[var(--text)]">
                          {formatMoney(c.totalAmount, c.currency)}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                          {c.loanOffsetAmount > 0 ? (
                            <span
                              className={
                                c.netPayoutAmount < 0
                                  ? 'font-medium text-[var(--danger-text)]'
                                  : 'font-medium text-[var(--primary-text)]'
                              }
                            >
                              {c.netPayoutAmount < 0
                                ? `员工退回 ${formatMoney(-c.netPayoutAmount)}`
                                : `补付 ${formatMoney(c.netPayoutAmount)}`}
                            </span>
                          ) : c.deductibleTax > 0 ? (
                            <span className="text-[var(--primary-text)]">
                              可抵扣税 {formatMoney(c.deductibleTax)}
                            </span>
                          ) : (
                            <span>{c.items.length} 条明细</span>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'loans' && (
          <Suspense fallback={null}>
            <LoansView me={me} onChanged={triggerRefresh} />
          </Suspense>
        )}

        {tab === 'budgets' && (
          <Suspense fallback={null}>
            <BudgetsView
              isAdmin={Boolean(me?.isAdmin)}
              highlightBudgetId={focusedBudgetId}
              onHighlightClear={() => setFocusedBudgetId(null)}
              onBudgetsChanged={triggerRefresh}
            />
          </Suspense>
        )}

        {tab === 'payouts' && (
          <Suspense fallback={null}>
            <PayoutsView
              canPayout={Boolean(me?.canPayout)}
              onSelectClaim={openDetailDrawer}
              onPaid={triggerRefresh}
            />
          </Suspense>
        )}

        {tab === 'settings' && (
          <Suspense fallback={null}>
            <SettingsView
              isAdmin={Boolean(me?.isAdmin)}
              onPoliciesChanged={triggerRefresh}
            />
          </Suspense>
        )}
      </main>

      {/* Lazy-mounted Detail Drawer */}
      {drawerMounted && (
        <Suspense fallback={null}>
          <ClaimDetailDrawer
            claimId={selectedClaimId}
            me={me}
            onClose={() => setSelectedClaimId(null)}
            onEdit={(claim) => {
              setSelectedClaimId(null)
              openClaimForm(claim)
            }}
            onMutated={triggerRefresh}
          />
        </Suspense>
      )}

      {/* Lazy-mounted Claim Create/Edit Modal */}
      {formMounted && (
        <Suspense fallback={null}>
          <ClaimFormModal
            open={formOpen}
            editingClaim={editingClaim}
            me={me}
            onClose={() => setFormOpen(false)}
            onSaved={(saved) => {
              triggerRefresh()
              openDetailDrawer(saved.id)
            }}
          />
        </Suspense>
      )}
    </div>
  )
}
