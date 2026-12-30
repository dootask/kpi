import { useCallback, useEffect, useState } from 'react'
import {
  FileSpreadsheet,
  GitCompareArrows,
  Lock,
  RefreshCw,
  SlidersHorizontal,
  UserCheck,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { AccountsRulesTab } from '@/components/AccountsRulesTab'
import { ClaimsTab } from '@/components/ClaimsTab'
import { CloseReportsTab } from '@/components/CloseReportsTab'
import { FallbackConfirmModal } from '@/components/FallbackConfirmModal'
import { ImportDrawer } from '@/components/ImportDrawer'
import { LineDetailDrawer } from '@/components/LineDetailDrawer'
import { MatchWorkbench } from '@/components/MatchWorkbench'
import { StatementsTab } from '@/components/StatementsTab'
import { CountBadge } from '@/components/StatusBadge'
import { api, ApiError } from '@/lib/api'
import { HostProvider, showToast, useHost } from '@/lib/dootask'
import { I18nProvider, useI18n } from '@/lib/i18n'
import type {
  Account,
  Adjustment,
  AuditLog,
  BankLine,
  DashboardStats,
  LineSuggestion,
  MappingTemplate,
  MeResponse,
  OpenItem,
  PeriodVariance,
  Rule,
} from '@/lib/types'

type MainTab = 'statements' | 'workbench' | 'claims' | 'reports' | 'accounts'

function AppBrandIcon() {
  return (
    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#23826B]">
      <svg viewBox="0 0 128 128" fill="none" className="h-5 w-5" aria-hidden="true">
        <rect x="24" y="28" width="52" height="64" rx="10" fill="#FFFFFF" fillOpacity="0.35" />
        <rect x="34" y="34" width="64" height="64" rx="10" fill="#FFFFFF" />
        <rect x="46" y="48" width="26" height="6" rx="3" fill="#23826B" />
        <path
          d="M58 79L67 88L86 68"
          stroke="#23826B"
          strokeWidth="8.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  )
}

function ReconcileWorkspace() {
  const { status: hostStatus, hosted, theme } = useHost()
  const { t } = useI18n()

  const [activeTab, setActiveTab] = useState<MainTab>('statements')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [authError, setAuthError] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const [me, setMe] = useState<MeResponse | null>(null)
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [templates, setTemplates] = useState<MappingTemplate[]>([])
  const [rules, setRules] = useState<Rule[]>([])
  const [lines, setLines] = useState<BankLine[]>([])
  const [openItems, setOpenItems] = useState<OpenItem[]>([])
  const [suggestions, setSuggestions] = useState<LineSuggestion[]>([])
  const [autoConfirmableCount, setAutoConfirmableCount] = useState(0)
  const [adjustments, setAdjustments] = useState<Adjustment[]>([])
  const [periods, setPeriods] = useState<PeriodVariance[]>([])
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([])

  // Filters
  const [accountFilter, setAccountFilter] = useState('all')
  const [periodFilter, setPeriodFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [directionFilter, setDirectionFilter] = useState('all')
  const [search, setSearch] = useState('')

  // Drawers
  const [importOpen, setImportOpen] = useState(false)
  const [detailLine, setDetailLine] = useState<BankLine | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)

  const loadData = useCallback(async () => {
    setRefreshing(true)
    try {
      const meRes = await api.getMe()
      setMe(meRes)
      setAuthError(false)

      const accParam = accountFilter !== 'all' ? accountFilter : undefined
      const perParam = periodFilter !== 'all' ? periodFilter : undefined

      const [
        dashRes,
        accRes,
        tplRes,
        ruleRes,
        lineRes,
        itemRes,
        sugRes,
        allocRes,
        perRes,
        logRes,
      ] = await Promise.all([
        api.getDashboard({ account_id: accParam, period_key: perParam }),
        api.listAccounts(),
        api.listTemplates(),
        api.listRules(),
        api.listBankLines({
          account_id: accParam,
          period_key: perParam,
          status: statusFilter !== 'all' ? statusFilter : undefined,
          direction: directionFilter !== 'all' ? directionFilter : undefined,
          search: search.trim() || undefined,
        }),
        api.listOpenItems({ status: 'unsettled' }),
        api.suggestMatches({ account_id: accParam, period_key: perParam }),
        api.listAllocations({ period_key: perParam }),
        api.listPeriods(accParam),
        api.listAuditLogs(40),
      ])

      setStats(dashRes)
      setAccounts(accRes.accounts)
      setTemplates(tplRes.templates)
      setRules(ruleRes.rules)
      setLines(lineRes.lines)
      setOpenItems(itemRes.items)
      setSuggestions(sugRes.suggestions)
      setAutoConfirmableCount(sugRes.auto_confirmable_cnt)
      setAdjustments(allocRes.adjustments)
      setPeriods(perRes.periods)
      setAuditLogs(logRes.logs)
      setHasLoaded(true)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthError(true)
        setHasLoaded(true)
      } else {
        void showToast('error', err instanceof Error ? err.message : 'Load failed')
      }
    } finally {
      setRefreshing(false)
    }
  }, [accountFilter, periodFilter, statusFilter, directionFilter, search])

  useEffect(() => {
    if (hostStatus === 'loading') return
    void loadData()
  }, [hostStatus, loadData])

  const tabs: Array<{
    key: MainTab
    label: string
    icon: typeof FileSpreadsheet
    badge?: number
    tone?: 'warning' | 'info' | 'neutral'
  }> = [
    { key: 'statements', label: t.tabs.statements, icon: FileSpreadsheet },
    {
      key: 'workbench',
      label: t.tabs.workbench,
      icon: GitCompareArrows,
      badge: stats?.unmatched_lines ?? 0,
      tone: 'info',
    },
    {
      key: 'claims',
      label: t.tabs.claims,
      icon: UserCheck,
      badge: stats?.claiming_lines ?? 0,
      tone: 'warning',
    },
    { key: 'reports', label: t.tabs.reports, icon: Lock },
    { key: 'accounts', label: t.tabs.accounts, icon: SlidersHorizontal },
  ]

  const perms = me?.permissions ?? {
    can_import: false,
    can_reconcile: false,
    can_close: false,
    can_manage: false,
  }

  return (
    <div className="flex min-h-[100dvh] w-full flex-col bg-transparent text-[var(--text)]">
      {/* Transparent Top Header aligned to host capsule */}
      <header className="rc-header flex shrink-0 items-center justify-between gap-3 no-print">
        <div className="flex min-w-0 items-center gap-2.5">
          <AppBrandIcon />
          <h1 className="truncate text-[15px] font-semibold leading-none text-[var(--text)]">
            {t.appName}
          </h1>

          {/* Desktop 5-Tab Segmented Switcher (concentric rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
          <nav
            aria-label="Primary"
            className="ml-2 hidden h-8 items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon
              const active = activeTab === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium leading-none transition-colors select-none ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="leading-none whitespace-nowrap">{tab.label}</span>
                  {tab.badge && tab.badge > 0 ? (
                    <CountBadge count={tab.badge} tone={tab.tone} />
                  ) : null}
                </button>
              )
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={refreshing}
            aria-label={t.common.refresh}
            className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] transition-colors hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      {/* Mobile Primary Tabs (< 768px) */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden no-print">
        <div className="rc-no-scrollbar flex max-w-full items-center gap-0.5 overflow-x-auto overscroll-x-contain rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map((tab) => {
            const Icon = tab.icon
            const active = activeTab === tab.key
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex h-[28px] grow shrink-0 items-center justify-center gap-1 rounded-[10px] px-2 text-xs font-medium leading-none transition-colors select-none ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <Icon className="hidden h-3.5 w-3.5 shrink-0 sm:inline-block" />
                <span className="leading-none whitespace-nowrap">{tab.label}</span>
                {tab.badge && tab.badge > 0 ? (
                  <CountBadge count={tab.badge} tone={tab.tone} />
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Content Area (exact spacing contract: desktop px-6 pt-4, mobile px-4 pt-0) */}
      <main className="min-h-0 flex-1 px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {!hasLoaded ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-2xl bg-[var(--block)]"
              />
            ))}
          </div>
        ) : authError ? (
          <div className="rounded-2xl bg-[var(--block)] p-6 text-center">
            <div className="text-sm font-semibold text-[var(--text)]">
              {t.common.unauthorized}
            </div>
            {!hosted ? (
              <div className="mt-1.5 text-xs text-[var(--text-3)]">
                {t.common.standaloneHint}
              </div>
            ) : null}
          </div>
        ) : (
          <>
            {activeTab === 'statements' ? (
              <StatementsTab
                lines={lines}
                accounts={accounts}
                stats={stats}
                accountFilter={accountFilter}
                periodFilter={periodFilter}
                statusFilter={statusFilter}
                directionFilter={directionFilter}
                search={search}
                canImport={perms.can_import}
                onAccountFilter={setAccountFilter}
                onPeriodFilter={setPeriodFilter}
                onStatusFilter={setStatusFilter}
                onDirectionFilter={setDirectionFilter}
                onSearch={setSearch}
                onResetFilters={() => {
                  setAccountFilter('all')
                  setPeriodFilter('all')
                  setStatusFilter('all')
                  setDirectionFilter('all')
                  setSearch('')
                }}
                onOpenImport={() => setImportOpen(true)}
                onSelectLine={(line) => {
                  setDetailLine(line)
                  setDetailOpen(true)
                }}
              />
            ) : null}

            {activeTab === 'workbench' ? (
              <MatchWorkbench
                bankLines={lines}
                openItems={openItems}
                suggestions={suggestions}
                autoConfirmableCount={autoConfirmableCount}
                canReconcile={perms.can_reconcile}
                accountFilter={accountFilter}
                periodFilter={periodFilter}
                onRefresh={loadData}
                onOpenDetail={(line) => {
                  setDetailLine(line)
                  setDetailOpen(true)
                }}
              />
            ) : null}

            {activeTab === 'claims' ? (
              <ClaimsTab
                lines={lines}
                adjustments={adjustments}
                canReconcile={perms.can_reconcile}
                onSelectLine={(line) => {
                  setDetailLine(line)
                  setDetailOpen(true)
                }}
                onRefresh={loadData}
              />
            ) : null}

            {activeTab === 'reports' ? (
              <CloseReportsTab
                periods={periods}
                accounts={accounts}
                canReconcile={perms.can_reconcile}
                canClose={perms.can_close}
                onRefresh={loadData}
              />
            ) : null}

            {activeTab === 'accounts' ? (
              <AccountsRulesTab
                accounts={accounts}
                rules={rules}
                templates={templates}
                auditLogs={auditLogs}
                canManage={perms.can_manage}
                canReconcile={perms.can_reconcile}
                canImport={perms.can_import}
                onRefresh={loadData}
              />
            ) : null}
          </>
        )}
      </main>

      {/* Shared Drawers & Fallback Confirm */}
      <ImportDrawer
        open={importOpen}
        onClose={() => setImportOpen(false)}
        accounts={accounts}
        templates={templates}
        defaultAccountId={accountFilter !== 'all' ? accountFilter : accounts[0]?.id || ''}
        onImported={() => void loadData()}
      />

      <LineDetailDrawer
        line={detailLine}
        open={detailOpen}
        canReconcile={perms.can_reconcile}
        onClose={() => setDetailOpen(false)}
        onUpdated={() => void loadData()}
      />

      <FallbackConfirmModal />
      {!hosted ? <Toaster position="top-center" theme={theme} richColors /> : null}
    </div>
  )
}

export default function App() {
  return (
    <I18nProvider>
      <HostProvider>
        <ReconcileWorkspace />
      </HostProvider>
    </I18nProvider>
  )
}
