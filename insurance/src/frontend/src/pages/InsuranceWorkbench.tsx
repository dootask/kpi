import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Clock,
  Download,
  FileCheck2,
  FilePlus2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  Wallet,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  ClaimStatusBadge,
  CountBadge,
  DeadlineStatusBadge,
  PolicyStatusBadge,
  StatusPill,
} from '@/components/InsBadges'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { formatDateShort, formatDateTimeShort, formatMoney, useI18n } from '@/lib/i18n'
import type {
  AuditEventItem,
  ClaimSummary,
  CurrentUser,
  DeadlineItem,
  InsuranceMetrics,
  PolicyTerm,
  RequirementTemplate,
} from '@/lib/types'

const PolicyDrawer = lazy(() => import('@/components/PolicyDrawer'))
const IncidentDrawer = lazy(() => import('@/components/IncidentDrawer'))
const ClaimDetailDrawer = lazy(() => import('@/components/ClaimDetailDrawer'))

type MainTab = 'policies' | 'claims' | 'deadlines' | 'settlements' | 'settings'

export function InsuranceWorkbench() {
  const { locale, t } = useI18n()
  const [tab, setTab] = useState<MainTab>('claims')
  const [user, setUser] = useState<CurrentUser | null>(null)
  const [metrics, setMetrics] = useState<InsuranceMetrics | null>(null)
  const [policies, setPolicies] = useState<Array<PolicyTerm>>([])
  const [claims, setClaims] = useState<Array<ClaimSummary>>([])
  const [deadlines, setDeadlines] = useState<Array<DeadlineItem>>([])
  const [templates, setTemplates] = useState<Array<RequirementTemplate>>([])
  const [audits, setAudits] = useState<Array<AuditEventItem>>([])
  const [hasLoaded, setHasLoaded] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  // Search & filters
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const searchRef = useRef<HTMLInputElement | null>(null)
  const deepLinkConsumed = useRef(false)

  // Drawers
  const [policyDrawerOpen, setPolicyDrawerOpen] = useState(false)
  const [policyDrawerMode, setPolicyDrawerMode] = useState<'create' | 'renew' | 'detail'>('create')
  const [activePolicy, setActivePolicy] = useState<PolicyTerm | null>(null)

  const [incidentDrawerOpen, setIncidentDrawerOpen] = useState(false)

  const [claimDrawerOpen, setClaimDrawerOpen] = useState(false)
  const [activeClaimId, setActiveClaimId] = useState<string | null>(null)

  const loadAll = useCallback(async () => {
    setRefreshing(true)
    setErrorMsg('')
    try {
      const [meRes, metRes, polRes, clmRes, dlRes, tplRes] = await Promise.all([
        api.getMe(),
        api.getMetrics(),
        api.listPolicies(),
        api.listClaims(),
        api.listDeadlines(),
        api.listTemplates(),
      ])
      setUser(meRes)
      setMetrics(metRes)
      setPolicies(polRes.items ?? [])
      setClaims(clmRes.items ?? [])
      setDeadlines(dlRes.items ?? [])
      setTemplates(tplRes.items ?? [])
      if (meRes.is_admin || meRes.is_reviewer) {
        api
          .listAuditEvents(30)
          .then((r) => setAudits(r.items ?? []))
          .catch(() => {})
      }
      setHasLoaded(true)
    } catch (err) {
      setErrorMsg((err as Error).message || '加载失败')
    } finally {
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  // Consume deep-link ?tab=...&claim_id=...&policy_id=... from global federated search
  useEffect(() => {
    if (!hasLoaded || deepLinkConsumed.current) return
    const sp = new URLSearchParams(window.location.search)
    const tabParam = sp.get('tab')
    const claimIdParam = sp.get('claim_id')
    const policyIdParam = sp.get('policy_id')
    if (!tabParam && !claimIdParam && !policyIdParam) return
    deepLinkConsumed.current = true
    sp.delete('tab')
    sp.delete('claim_id')
    sp.delete('policy_id')
    const nextUrl = `${window.location.pathname}${sp.toString() ? `?${sp.toString()}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    const validTabs: Array<MainTab> = ['policies', 'claims', 'deadlines', 'settlements', 'settings']
    if (tabParam && validTabs.includes(tabParam as MainTab)) {
      setTab(tabParam as MainTab)
      setStatusFilter('all')
    }

    if (claimIdParam) {
      setTab('claims')
      setStatusFilter('all')
      setActiveClaimId(claimIdParam)
      setClaimDrawerOpen(true)
    } else if (policyIdParam) {
      setTab('policies')
      setStatusFilter('all')
      const matched = policies.find((p) => p.id === policyIdParam)
      if (matched) {
        setActivePolicy(matched)
        setPolicyDrawerMode('detail')
        setPolicyDrawerOpen(true)
      } else {
        api
          .getPolicy(policyIdParam)
          .then((pol) => {
            setActivePolicy(pol)
            setPolicyDrawerMode('detail')
            setPolicyDrawerOpen(true)
          })
          .catch(() => {})
      }
    }
  }, [hasLoaded, policies])

  // Bare `/` focuses search input when not in an editable field (NEVER Cmd/Ctrl+K!)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (document.activeElement?.tagName ?? '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return
      e.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const kw = search.trim().toLowerCase()

  const filteredPolicies = useMemo(() => {
    return policies.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false
      if (!kw) return true
      return `${p.policy_code} ${p.policy_name} ${p.insurer} ${p.insured_ref}`
        .toLowerCase()
        .includes(kw)
    })
  }, [policies, statusFilter, kw])

  const filteredClaims = useMemo(() => {
    return claims.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false
      if (!kw) return true
      return `${c.claim_code} ${c.incident_code} ${c.incident_title} ${c.policy_code} ${c.insurer} ${c.external_case_no}`
        .toLowerCase()
        .includes(kw)
    })
  }, [claims, statusFilter, kw])

  const filteredDeadlines = useMemo(() => {
    return deadlines.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false
      if (!kw) return true
      return `${d.claim_code ?? ''} ${d.incident_title ?? ''} ${d.title} ${d.rule_basis}`
        .toLowerCase()
        .includes(kw)
    })
  }, [deadlines, statusFilter, kw])

  const settlementClaims = useMemo(() => {
    return claims.filter((c) => {
      if (!kw) return true
      return `${c.claim_code} ${c.incident_title} ${c.policy_code} ${c.insurer}`
        .toLowerCase()
        .includes(kw)
    })
  }, [claims, kw])

  async function handleExport(kind: 'claims_ledger' | 'policies') {
    try {
      const res = await api.createExport(kind, false)
      const blob = new Blob([res.csv_content], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `insurance_${kind}_${new Date().toISOString().slice(0, 10)}.csv`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      await showToast(
        'success',
        locale === 'zh'
          ? `已导出 ${res.row_count} 行脱敏台账 CSV`
          : `Exported ${res.row_count} redacted rows`,
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const cnyMetric = metrics?.by_currency.find((c) => c.currency === 'CNY') ?? metrics?.by_currency[0]

  const tabs: Array<{ key: MainTab; label: string; count?: number }> = [
    { key: 'policies', label: t('tabPolicies'), count: policies.length },
    { key: 'claims', label: t('tabClaims'), count: claims.length },
    { key: 'deadlines', label: t('tabDeadlines'), count: metrics?.due_deadlines },
    { key: 'settlements', label: t('tabSettlements') },
    { key: 'settings', label: t('tabSettings') },
  ]

  function switchTab(next: MainTab) {
    setTab(next)
    setStatusFilter('all')
  }

  const hasActiveFilter = search.trim() !== '' || statusFilter !== 'all'

  return (
    <div className="flex h-full min-h-0 flex-col bg-transparent text-[var(--text)]">
      {/* Transparent Top Header */}
      <header className="ins-app-header">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0F766E] text-white">
            <Shield className="h-4 w-4" />
          </div>
          <h1 className="truncate text-[15px] font-semibold leading-none text-[var(--text)]">
            {t('appTitle')}
          </h1>

          {/* Desktop concentric segmented tabs */}
          <nav
            aria-label="Primary"
            className="hidden md:inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none"
          >
            {tabs.map((item) => {
              const active = tab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => switchTab(item.key)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium leading-none transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  <span>{item.label}</span>
                  {item.count !== undefined && item.count > 0 ? (
                    <CountBadge count={item.count} />
                  ) : null}
                </button>
              )
            })}
          </nav>
        </div>

        {/* Header primary actions aligned with 30px capsule */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAll()}
            aria-label={t('refresh')}
            className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] items-center justify-center rounded-full bg-[var(--fill-button)] text-[var(--text-2)] hover:bg-[var(--fill-button-hover)] hover:text-[var(--text)] transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          {tab === 'policies' ? (
            <button
              type="button"
              onClick={() => {
                setActivePolicy(null)
                setPolicyDrawerMode('create')
                setPolicyDrawerOpen(true)
              }}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white ins-hover-primary transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('newPolicy')}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIncidentDrawerOpen(true)}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white ins-hover-primary transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('newIncident')}</span>
            </button>
          )}
        </div>
      </header>

      {/* Mobile primary tabs */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="ins-no-scrollbar flex overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          {tabs.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => switchTab(item.key)}
                className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium leading-none transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <span>{item.label}</span>
                {item.count !== undefined && item.count > 0 ? (
                  <CountBadge count={item.count} />
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main full-width scrollable area */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        <div className="space-y-4">
          {errorMsg ? (
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-xs text-[var(--danger-text)]">
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={() => void loadAll()}
                className="rounded-lg bg-[var(--block)] px-2.5 py-1 font-medium text-[var(--text)]"
              >
                {t('refresh')}
              </button>
            </div>
          ) : null}

          {/* Top KPI strip */}
          <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
            <div className="ins-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
              <div className="text-xs text-[var(--text-3)]">{t('kpiRemainingLimit')}</div>
              <div className="mt-1.5 text-lg font-semibold tabular-nums text-[var(--primary-text)]">
                {cnyMetric
                  ? formatMoney(cnyMetric.active_aggregate_remaining_minor, cnyMetric.currency)
                  : '—'}
              </div>
              <div className="mt-1 text-[11px] tabular-nums text-[var(--text-3)]">
                {t('kpiAggregateLimit')}:{' '}
                {cnyMetric
                  ? formatMoney(cnyMetric.active_aggregate_limit_minor, cnyMetric.currency)
                  : '—'}
              </div>
            </div>

            <div className="ins-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
              <div className="text-xs text-[var(--text-3)]">{t('kpiConfirmedSettlement')}</div>
              <div className="mt-1.5 text-lg font-semibold tabular-nums text-[var(--text)]">
                {cnyMetric
                  ? formatMoney(cnyMetric.confirmed_settlement_minor, cnyMetric.currency)
                  : '—'}
              </div>
              <div className="mt-1 text-[11px] tabular-nums text-[var(--text-3)]">
                {t('kpiVerifiedPayout')}:{' '}
                {cnyMetric
                  ? formatMoney(cnyMetric.verified_payout_net_minor, cnyMetric.currency)
                  : '—'}
              </div>
            </div>

            <div className="ins-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
              <div className="text-xs text-[var(--text-3)]">{t('kpiReceivable')}</div>
              <div className="mt-1.5 text-lg font-semibold tabular-nums text-[var(--warning-text)]">
                {cnyMetric ? formatMoney(cnyMetric.receivable_minor, cnyMetric.currency) : '—'}
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-3)]">
                {locale === 'zh'
                  ? `进行中 ${metrics?.open_claims ?? 0} · 赔付结案 ${metrics?.settled_closed_claims ?? 0} · 拒赔 ${metrics?.denied_closed_claims ?? 0}`
                  : `Open ${metrics?.open_claims ?? 0} · Settled ${metrics?.settled_closed_claims ?? 0} · Denied ${metrics?.denied_closed_claims ?? 0}`}
              </div>
            </div>

            <div className="ins-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
              <div className="text-xs text-[var(--text-3)]">{t('kpiDueDeadlines')}</div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-lg font-semibold tabular-nums text-[var(--text)]">
                  {metrics?.due_deadlines ?? 0}
                </span>
                {(metrics?.active_retention_holds ?? 0) > 0 ? (
                  <StatusPill
                    label={`${t('kpiActiveHolds')} ${metrics?.active_retention_holds}`}
                    tone="danger"
                  />
                ) : null}
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-3)]">
                {t('kpiLimitExceptions')}: {metrics?.pending_limit_exceptions ?? 0} ·{' '}
                {locale === 'zh' ? '逾期' : 'Overdue'}: {metrics?.overdue_deadlines ?? 0}
              </div>
            </div>
          </section>

          {/* Disclaimer notice bar */}
          <div className="flex items-start gap-2 rounded-2xl bg-[var(--block)] px-4 py-2.5 text-xs text-[var(--text-2)]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning-text)]" />
            <span>{t('disclaimerBanner')}</span>
          </div>

          {/* Search & filter toolbar (for list tabs) */}
          {tab !== 'settings' ? (
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              <div className="relative min-w-0 flex-1 md:max-w-md">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  ref={searchRef}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('searchPlaceholder')}
                  className="ins-input with-icon"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {tab === 'policies' ? (
                  <AppSelect
                    variant="pill"
                    value={statusFilter}
                    onValueChange={setStatusFilter}
                    options={[
                      { value: 'all', label: t('allStatuses') },
                      { value: 'active', label: locale === 'zh' ? '保障中' : 'Active' },
                      { value: 'draft', label: locale === 'zh' ? '草稿待核' : 'Draft' },
                      { value: 'expired', label: locale === 'zh' ? '已届满' : 'Expired' },
                    ]}
                  />
                ) : null}
                {tab === 'claims' ? (
                  <AppSelect
                    variant="pill"
                    value={statusFilter}
                    onValueChange={setStatusFilter}
                    options={[
                      { value: 'all', label: t('allStatuses') },
                      { value: 'assessing', label: locale === 'zh' ? '核赔中' : 'Assessing' },
                      { value: 'collecting', label: locale === 'zh' ? '收集中' : 'Collecting' },
                      { value: 'paying', label: locale === 'zh' ? '待到账' : 'Paying' },
                      { value: 'disputed', label: locale === 'zh' ? '争议复议' : 'Disputed' },
                      { value: 'closed', label: locale === 'zh' ? '已结案' : 'Closed' },
                    ]}
                  />
                ) : null}
                {tab === 'deadlines' ? (
                  <AppSelect
                    variant="pill"
                    value={statusFilter}
                    onValueChange={setStatusFilter}
                    options={[
                      { value: 'all', label: t('allStatuses') },
                      { value: 'due', label: locale === 'zh' ? '待履约' : 'Due' },
                      { value: 'extended', label: locale === 'zh' ? '已延期留痕' : 'Extended' },
                      { value: 'overdue', label: locale === 'zh' ? '已逾期' : 'Overdue' },
                    ]}
                  />
                ) : null}

                {hasActiveFilter ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('')
                      setStatusFilter('all')
                    }}
                    className="inline-flex h-10 md:h-8 items-center rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)]"
                  >
                    {t('reset')}
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={() => void handleExport(tab === 'policies' ? 'policies' : 'claims_ledger')}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] ins-hover-block hover:text-[var(--text)]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{t('exportCsv')}</span>
                </button>
              </div>
            </div>
          ) : null}

          {/* TAB 1: Policies */}
          {tab === 'policies' ? (
            !hasLoaded ? (
              <div className="rounded-2xl bg-[var(--block)] p-8 text-center text-xs text-[var(--text-3)]">
                {t('loading')}
              </div>
            ) : filteredPolicies.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] p-10 text-center">
                <div className="text-sm font-medium text-[var(--text)]">{t('emptyTitle')}</div>
                <p className="mt-1 text-xs text-[var(--text-3)]">{t('emptyDesc')}</p>
              </div>
            ) : (
              <>
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-3 pr-3 pl-4 font-medium whitespace-nowrap">
                            {locale === 'zh' ? '保单与期间' : 'Policy & Term'}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {locale === 'zh' ? '保险人 / 主体' : 'Insurer / Insured'}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {locale === 'zh' ? '保障窗口' : 'Term Window'}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {locale === 'zh' ? '累计限额 / 剩余额度' : 'Aggregate / Remaining'}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {locale === 'zh' ? '状态' : 'Status'}
                          </th>
                          <th className="py-3 pr-4 pl-3 text-right font-medium whitespace-nowrap">
                            {locale === 'zh' ? '操作' : 'Actions'}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {filteredPolicies.map((pol) => {
                          const c0 = pol.coverages[0]
                          return (
                            <tr
                              key={pol.id}
                              onClick={() => {
                                setActivePolicy(pol)
                                setPolicyDrawerMode('detail')
                                setPolicyDrawerOpen(true)
                              }}
                              className="cursor-pointer ins-hover-block transition-colors"
                            >
                              <td className="py-3.5 pr-3 pl-4">
                                <div className="font-semibold text-[var(--text)]">
                                  {pol.policy_code}{' '}
                                  <span className="font-normal text-[var(--text-3)]">
                                    #{pol.term_no}
                                  </span>
                                </div>
                                <div className="mt-0.5 text-[var(--text-2)]">{pol.policy_name}</div>
                              </td>
                              <td className="px-3 py-3.5">
                                <div className="text-[var(--text)]">{pol.insurer}</div>
                                <div className="mt-0.5 text-[var(--text-3)]">{pol.insured_ref}</div>
                              </td>
                              <td className="px-3 py-3.5 tabular-nums whitespace-nowrap text-[var(--text-2)]">
                                {formatDateShort(pol.start_at)} ~ {formatDateShort(pol.end_at)}
                              </td>
                              <td className="px-3 py-3.5 tabular-nums whitespace-nowrap">
                                {c0 ? (
                                  <div>
                                    <div className="font-semibold text-[var(--primary-text)]">
                                      {locale === 'zh' ? '余 ' : 'Rem '}
                                      {formatMoney(c0.aggregate_remaining_minor, pol.currency)}
                                    </div>
                                    <div className="text-[11px] text-[var(--text-3)]">
                                      {locale === 'zh' ? '限 ' : 'Lim '}
                                      {formatMoney(c0.aggregate_limit_minor, pol.currency)}
                                    </div>
                                  </div>
                                ) : (
                                  '—'
                                )}
                              </td>
                              <td className="px-3 py-3.5 whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  <PolicyStatusBadge status={pol.status} />
                                  {pol.beneficiary_redacted ? (
                                    <Lock className="h-3.5 w-3.5 text-[var(--text-3)]" />
                                  ) : null}
                                </div>
                              </td>
                              <td
                                className="py-3.5 pr-4 pl-3 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActivePolicy(pol)
                                    setPolicyDrawerMode('renew')
                                    setPolicyDrawerOpen(true)
                                  }}
                                  className="inline-flex h-7 items-center rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                                >
                                  {t('renewPolicy')}
                                </button>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="space-y-2.5 md:hidden">
                  {filteredPolicies.map((pol) => {
                    const c0 = pol.coverages[0]
                    return (
                      <div
                        key={pol.id}
                        onClick={() => {
                          setActivePolicy(pol)
                          setPolicyDrawerMode('detail')
                          setPolicyDrawerOpen(true)
                        }}
                        className="rounded-2xl bg-[var(--block)] p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-[var(--text)]">
                              {pol.policy_code} #{pol.term_no}
                            </div>
                            <div className="mt-0.5 text-xs text-[var(--text-2)]">{pol.policy_name}</div>
                          </div>
                          <PolicyStatusBadge status={pol.status} />
                        </div>
                        <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-3)] tabular-nums">
                          <span>{pol.insurer}</span>
                          <span>
                            {formatDateShort(pol.start_at)} ~ {formatDateShort(pol.end_at)}
                          </span>
                          {c0 ? (
                            <span className="font-medium text-[var(--primary-text)]">
                              {locale === 'zh' ? '剩余 ' : 'Rem '}
                              {formatMoney(c0.aggregate_remaining_minor, pol.currency)}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </>
            )
          ) : null}

          {/* TAB 2: Claims */}
          {tab === 'claims' ? (
            !hasLoaded ? (
              <div className="rounded-2xl bg-[var(--block)] p-8 text-center text-xs text-[var(--text-3)]">
                {t('loading')}
              </div>
            ) : filteredClaims.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] p-10 text-center">
                <div className="text-sm font-medium text-[var(--text)]">{t('emptyTitle')}</div>
                <p className="mt-1 text-xs text-[var(--text-3)]">{t('emptyDesc')}</p>
              </div>
            ) : (
              <>
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-3 pr-3 pl-4 font-medium whitespace-nowrap">
                            {locale === 'zh' ? '理赔案号 / 事故' : 'Claim / Incident'}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {locale === 'zh' ? '保单与外部案号' : 'Policy & External No.'}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {locale === 'zh' ? '符合范围损失' : 'Eligible Loss'}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {locale === 'zh' ? '已确认核赔 / 应收' : 'Confirmed / Receivable'}
                          </th>
                          <th className="py-3 pr-4 pl-3 font-medium whitespace-nowrap">
                            {locale === 'zh' ? '阶段与标记' : 'Stage & Flags'}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {filteredClaims.map((clm) => (
                          <tr
                            key={clm.id}
                            onClick={() => {
                              setActiveClaimId(clm.id)
                              setClaimDrawerOpen(true)
                            }}
                            className="cursor-pointer ins-hover-block transition-colors"
                          >
                            <td className="py-3.5 pr-3 pl-4">
                              <div className="font-semibold text-[var(--text)]">
                                {clm.claim_code}{' '}
                                <span className="font-normal text-[var(--text-3)]">
                                  ({clm.incident_code})
                                </span>
                              </div>
                              <div className="mt-0.5 text-[var(--text-2)]">{clm.incident_title}</div>
                            </td>
                            <td className="px-3 py-3.5">
                              <div className="text-[var(--text)]">
                                {clm.policy_code} · {clm.insurer}
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                                {clm.external_case_no || (locale === 'zh' ? '未录外部案号' : 'Pending case no.')}
                              </div>
                            </td>
                            <td className="px-3 py-3.5 tabular-nums whitespace-nowrap text-[var(--text)]">
                              {formatMoney(clm.eligible_minor, clm.currency)}
                            </td>
                            <td className="px-3 py-3.5 tabular-nums whitespace-nowrap">
                              <div className="font-medium text-[var(--text)]">
                                {formatMoney(clm.financials.confirmed_settlement_minor, clm.currency)}
                              </div>
                              <div className="text-[11px] text-[var(--warning-text)]">
                                {locale === 'zh' ? '应收 ' : 'Rec '}
                                {formatMoney(clm.financials.receivable_minor, clm.currency)}
                              </div>
                            </td>
                            <td className="py-3.5 pr-4 pl-3 whitespace-nowrap">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <ClaimStatusBadge status={clm.status} closureType={clm.closure_type} />
                                {clm.financials.has_retention_hold ? (
                                  <StatusPill label={t('retentionHoldBadge')} tone="danger" />
                                ) : null}
                                {clm.financials.has_pending_limit_exception ? (
                                  <StatusPill label={t('kpiLimitExceptions')} tone="danger" />
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="space-y-2.5 md:hidden">
                  {filteredClaims.map((clm) => (
                    <div
                      key={clm.id}
                      onClick={() => {
                        setActiveClaimId(clm.id)
                        setClaimDrawerOpen(true)
                      }}
                      className="rounded-2xl bg-[var(--block)] p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-[var(--text)]">
                            {clm.claim_code} · {clm.incident_title}
                          </div>
                          <div className="mt-0.5 text-xs text-[var(--text-3)]">
                            {clm.policy_code} · {clm.external_case_no || clm.incident_code}
                          </div>
                        </div>
                        <ClaimStatusBadge status={clm.status} closureType={clm.closure_type} />
                      </div>
                      <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums text-[var(--text-2)]">
                        <span>
                          {locale === 'zh' ? '损失 ' : 'Loss '}
                          {formatMoney(clm.eligible_minor, clm.currency)}
                        </span>
                        <span>
                          {locale === 'zh' ? '核赔 ' : 'Settled '}
                          {formatMoney(clm.financials.confirmed_settlement_minor, clm.currency)}
                        </span>
                        <span className="text-[var(--warning-text)]">
                          {locale === 'zh' ? '应收 ' : 'Rec '}
                          {formatMoney(clm.financials.receivable_minor, clm.currency)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )
          ) : null}

          {/* TAB 3: Deadlines & Supplements */}
          {tab === 'deadlines' ? (
            <div className="space-y-2.5">
              {filteredDeadlines.length === 0 ? (
                <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-xs text-[var(--text-3)]">
                  {t('emptyTitle')}
                </div>
              ) : (
                filteredDeadlines.map((dl) => (
                  <div
                    key={dl.id}
                    onClick={() => {
                      setActiveClaimId(dl.claim_id)
                      setClaimDrawerOpen(true)
                    }}
                    className="ins-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <Clock className="h-4 w-4 shrink-0 text-[var(--info-text)]" />
                          <span className="font-semibold text-sm text-[var(--text)]">
                            {dl.title}
                          </span>
                          <span className="text-xs text-[var(--text-3)]">
                            {dl.claim_code} · {dl.incident_title}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs text-[var(--text-2)]">
                          <span className="font-medium text-[var(--text)]">{t('ruleBasisLabel')}: </span>
                          {dl.rule_basis}（{dl.holiday_rule}）
                        </p>
                      </div>
                      <DeadlineStatusBadge status={dl.status} />
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-[var(--text-3)]">
                      <span className="font-medium text-[var(--text)]">
                        {t('currentDueLabel')}: {formatDateTimeShort(dl.due_at)}
                      </span>
                      <span>
                        {t('originalDueLabel')}: {formatDateShort(dl.original_due_at)}
                      </span>
                      <span>
                        {t('timezoneLabel')}: {dl.timezone}
                      </span>
                      <span>
                        {t('lastVerifiedLabel')}: {dl.last_verified_on || '—'} ({dl.verified_by_name})
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : null}

          {/* TAB 4: Settlements & Payout Ledger */}
          {tab === 'settlements' ? (
            <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
              <div className="min-w-0 overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                      <th className="py-3 pr-3 pl-4 font-medium whitespace-nowrap">
                        {locale === 'zh' ? '案件与保单' : 'Claim & Policy'}
                      </th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">
                        {locale === 'zh' ? '已确认核赔' : 'Confirmed Settlement'}
                      </th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">
                        {locale === 'zh' ? '已核验赔款净到账' : 'Verified Payout Net'}
                      </th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">
                        {locale === 'zh' ? '理赔费用（分列）' : 'Fees (Separate)'}
                      </th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">
                        {locale === 'zh' ? '核赔应收余额' : 'Receivable'}
                      </th>
                      <th className="py-3 pr-4 pl-3 text-right font-medium whitespace-nowrap">
                        {locale === 'zh' ? '状态' : 'Status'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {settlementClaims.map((clm) => (
                      <tr
                        key={clm.id}
                        onClick={() => {
                          setActiveClaimId(clm.id)
                          setClaimDrawerOpen(true)
                        }}
                        className="cursor-pointer ins-hover-block transition-colors"
                      >
                        <td className="py-3.5 pr-3 pl-4">
                          <div className="font-semibold text-[var(--text)]">
                            {clm.claim_code} · {clm.incident_title}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                            {clm.policy_code} · {clm.insurer}
                          </div>
                        </td>
                        <td className="px-3 py-3.5 font-semibold tabular-nums whitespace-nowrap text-[var(--text)]">
                          {formatMoney(clm.financials.confirmed_settlement_minor, clm.currency)}
                        </td>
                        <td className="px-3 py-3.5 font-semibold tabular-nums whitespace-nowrap text-[var(--primary-text)]">
                          {formatMoney(clm.financials.verified_payout_net_minor, clm.currency)}
                        </td>
                        <td className="px-3 py-3.5 tabular-nums whitespace-nowrap text-[var(--text-2)]">
                          {formatMoney(clm.financials.verified_fee_net_minor, clm.currency)}
                        </td>
                        <td className="px-3 py-3.5 font-semibold tabular-nums whitespace-nowrap text-[var(--warning-text)]">
                          {formatMoney(clm.financials.receivable_minor, clm.currency)}
                        </td>
                        <td className="py-3.5 pr-4 pl-3 text-right whitespace-nowrap">
                          <ClaimStatusBadge status={clm.status} closureType={clm.closure_type} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {/* TAB 5: Analytics, Templates & Audit Settings */}
          {tab === 'settings' ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Role & Privacy scope card */}
              <div className="space-y-3 rounded-2xl bg-[var(--block)] p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                  <Settings className="h-4 w-4 text-[var(--primary-text)]" />
                  <span>{locale === 'zh' ? '当前身份角色与隐私授权边界' : 'Current Role & Privacy Scope'}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <StatusPill label={user?.nickname || '—'} tone="info" />
                  {user?.is_admin ? <StatusPill label="admin" tone="success" /> : null}
                  {user?.is_handler ? <StatusPill label="handler" tone="neutral" /> : null}
                  {user?.is_reviewer ? <StatusPill label="reviewer" tone="info" /> : null}
                  {user?.is_finance ? <StatusPill label="finance" tone="warning" /> : null}
                  <StatusPill
                    label={
                      user?.has_privacy_access
                        ? locale === 'zh'
                          ? '伤情/受益隐私：已独立授权'
                          : 'Privacy: Authorized'
                        : locale === 'zh'
                          ? '伤情/受益隐私：未授权（严格隔离）'
                          : 'Privacy: Restricted'
                    }
                    tone={user?.has_privacy_access ? 'success' : 'warning'}
                  />
                </div>
                <p className="text-xs text-[var(--text-2)]">
                  {locale === 'zh'
                    ? '系统管理员配置权限默认不包含伤情摘要、医疗凭证与保单受益信息阅读权，须在应用配置中显式授予独立隐私授权。'
                    : 'Administrator configuration permissions never implicitly grant access to injury summaries, medical documents, or beneficiary data.'}
                </p>
              </div>

              {/* Requirement templates */}
              <div className="space-y-3 rounded-2xl bg-[var(--block)] p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                  <FileCheck2 className="h-4 w-4 text-[var(--primary-text)]" />
                  <span>{locale === 'zh' ? '险别材料模板版本' : 'Coverage Requirement Templates'}</span>
                </div>
                <div className="space-y-2">
                  {templates.map((tpl) => (
                    <div key={tpl.id} className="rounded-xl bg-[var(--block-2)] p-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[var(--text)]">
                          {tpl.template_name} ({tpl.coverage_type})
                        </span>
                        <StatusPill label={`v${tpl.version_no}`} tone="info" />
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {tpl.checklist.map((item) => (
                          <StatusPill
                            key={item.key}
                            label={item.title}
                            tone={item.classification === 'standard' ? 'neutral' : 'warning'}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Recent audit log */}
              <div className="space-y-3 rounded-2xl bg-[var(--block)] p-4 lg:col-span-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                    <ShieldAlert className="h-4 w-4 text-[var(--primary-text)]" />
                    <span>{locale === 'zh' ? '追加审计日志（不可篡改）' : 'Append-Only Audit Trail'}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleExport('claims_ledger')}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                    >
                      <Wallet className="h-3.5 w-3.5" />
                      {locale === 'zh' ? '导出赔付台账 CSV' : 'Export Claims CSV'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExport('policies')}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                    >
                      <FilePlus2 className="h-3.5 w-3.5" />
                      {locale === 'zh' ? '导出保单台账 CSV' : 'Export Policies CSV'}
                    </button>
                  </div>
                </div>
                {audits.length === 0 ? (
                  <p className="text-xs text-[var(--text-3)]">{t('noData')}</p>
                ) : (
                  <div className="space-y-1.5">
                    {audits.slice(0, 12).map((ev) => (
                      <div
                        key={ev.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-semibold text-[var(--text)]">{ev.actor_name}</span>{' '}
                          <span className="text-[var(--primary-text)]">{ev.action}</span>{' '}
                          <span className="text-[var(--text-2)]">{ev.reason}</span>
                        </div>
                        <span className="shrink-0 tabular-nums text-[11px] text-[var(--text-3)]">
                          {formatDateTimeShort(ev.created_at)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </main>

      {/* Independent <Suspense> boundary per lazy drawer */}
      <Suspense fallback={null}>
        <PolicyDrawer
          open={policyDrawerOpen}
          mode={policyDrawerMode}
          policy={activePolicy}
          user={user}
          onClose={() => setPolicyDrawerOpen(false)}
          onChanged={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <IncidentDrawer
          open={incidentDrawerOpen}
          onClose={() => setIncidentDrawerOpen(false)}
          onCreatedClaim={(cid) => {
            void loadAll()
            setActiveClaimId(cid)
            setClaimDrawerOpen(true)
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ClaimDetailDrawer
          open={claimDrawerOpen}
          claimId={activeClaimId}
          user={user}
          onClose={() => setClaimDrawerOpen(false)}
          onChanged={() => void loadAll()}
        />
      </Suspense>
    </div>
  )
}
