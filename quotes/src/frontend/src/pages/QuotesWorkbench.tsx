import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import {
  CheckCircle2,
  Download,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Lock,
  Plus,
  Printer,
  Search,
  Send,
  Share2,
  TrendingUp,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  DocTypeBadge,
  MarginBadge,
  QuoteStatusBadge,
  UserChip,
  VersionPill,
} from '@/components/QuoteBadges'
import { createExportApi, fetchMe, fetchQuotes } from '@/lib/api'
import {
  ALL_CURRENCIES,
  formatDateTime,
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
  CompanySettings,
  DashboardKpi,
  MeResponse,
  Quote,
} from '@/lib/types'

const QuoteDetailDrawer = lazy(() =>
  import('@/components/QuoteDetailDrawer').then((m) => ({
    default: m.QuoteDetailDrawer,
  })),
)
const QuoteFormModal = lazy(() =>
  import('@/components/QuoteFormModal').then((m) => ({
    default: m.QuoteFormModal,
  })),
)
const ShareModal = lazy(() =>
  import('@/components/ShareModal').then((m) => ({ default: m.ShareModal })),
)
const PrintQuoteModal = lazy(() =>
  import('@/components/PrintQuoteModal').then((m) => ({
    default: m.PrintQuoteModal,
  })),
)
const CatalogView = lazy(() =>
  import('@/components/CatalogView').then((m) => ({ default: m.CatalogView })),
)
const SettingsView = lazy(() =>
  import('@/components/SettingsView').then((m) => ({
    default: m.SettingsView,
  })),
)

type ActiveTab = 'quotes' | 'catalog' | 'settings'
type KpiFocus = 'none' | 'sent' | 'confirmed' | 'statement' | 'revision_requested'

const EMPTY_KPI: DashboardKpi = {
  pendingConfirmCount: 0,
  pendingConfirmAmount: 0,
  confirmedCount: 0,
  confirmedAmount: 0,
  conversionRate: 0,
  statementCount: 0,
  statementAmount: 0,
  avgGrossMargin: 0,
  revisionRequestedCount: 0,
  totalQuotes: 0,
}

export function QuotesWorkbench() {
  const { t } = useLocale()

  const [tab, setTab] = useState<ActiveTab>('quotes')
  const [me, setMe] = useState<MeResponse | null>(null)
  const [settings, setSettings] = useState<CompanySettings | null>(null)
  const [quotes, setQuotes] = useState<Array<Quote>>([])
  const [kpi, setKpi] = useState<DashboardKpi>(EMPTY_KPI)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)

  // Filters
  const [docTypeFilter, setDocTypeFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [currencyFilter, setCurrencyFilter] = useState('all')
  const [scopeFilter, setScopeFilter] = useState('all')
  const [keyword, setKeyword] = useState('')
  const [catalogInitialKeyword, setCatalogInitialKeyword] = useState('')

  // Lazy-mounted overlays (kept mounted after first open to preserve exit animation)
  const [selectedQuoteId, setSelectedQuoteId] = useState<string | null>(null)
  const [selectedQuoteCache, setSelectedQuoteCache] = useState<Quote | null>(null)
  const [drawerMounted, setDrawerMounted] = useState(false)

  const [formOpen, setFormOpen] = useState(false)
  const [formMounted, setFormMounted] = useState(false)
  const [editingQuote, setEditingQuote] = useState<Quote | null>(null)

  const [shareQuote, setShareQuote] = useState<Quote | null>(null)
  const [shareMounted, setShareMounted] = useState(false)

  const [printQuote, setPrintQuote] = useState<Quote | null>(null)
  const [printMounted, setPrintMounted] = useState(false)

  const openDetailDrawer = useCallback((q: Quote | string) => {
    setDrawerMounted(true)
    if (typeof q === 'string') {
      setSelectedQuoteId(q)
    } else {
      setSelectedQuoteCache(q)
      setSelectedQuoteId(q.id)
    }
  }, [])

  const openQuoteForm = useCallback((q: Quote | null) => {
    setFormMounted(true)
    setEditingQuote(q)
    setFormOpen(true)
  }, [])

  const openShareModal = useCallback((q: Quote) => {
    setShareMounted(true)
    setShareQuote(q)
  }, [])

  const openPrintModal = useCallback((q: Quote) => {
    setPrintMounted(true)
    setPrintQuote(q)
  }, [])

  // Consume deep-link params (?quote_id=... / ?quoteId=... & tab=... & catalog_id=... & q=...) and clean URL
  useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    const deepId =
      url.searchParams.get('quote_id') || url.searchParams.get('quoteId')
    const deepTab = url.searchParams.get('tab')
    const deepCatalogId = url.searchParams.get('catalog_id')
    const deepQuery = url.searchParams.get('q')
    let changed = false
    if (deepId) {
      openDetailDrawer(deepId)
      url.searchParams.delete('quote_id')
      url.searchParams.delete('quoteId')
      changed = true
    }
    if (deepTab === 'quotes' || deepTab === 'catalog' || deepTab === 'settings') {
      setTab(deepTab)
      url.searchParams.delete('tab')
      changed = true
    }
    if (deepCatalogId) {
      setTab('catalog')
      url.searchParams.delete('catalog_id')
      changed = true
    }
    if (deepQuery) {
      if (deepTab === 'catalog' || deepCatalogId) {
        setCatalogInitialKeyword(deepQuery)
      } else {
        setKeyword(deepQuery)
      }
      url.searchParams.delete('q')
      changed = true
    }
    if (changed) {
      window.history.replaceState({}, '', url.pathname + url.search + url.hash)
    }
  }, [openDetailDrawer])

  const reqSeqRef = useRef(0)

  // First-screen parallel bootstrap
  useEffect(() => {
    let cancelled = false
    const reqSeq = ++reqSeqRef.current
    async function bootstrap() {
      const token = await getAppTokenSafe()
      if (cancelled) return
      const [meRes, quotesRes] = await Promise.all([
        fetchMe({ token }).catch(() => null),
        fetchQuotes(
          { docType: 'all', status: 'all', currency: 'all', scope: 'all', keyword: '' },
          { token },
        ).catch((err: Error) => ({ __error: err }) as const),
      ])
      if (cancelled) return
      if (meRes) {
        setMe(meRes)
        setSettings(meRes.settings)
        if (meRes.user?.userid > 0) {
          seedUserProfiles([meRes.user])
        }
      }
      if (reqSeq !== reqSeqRef.current) return
      if ('__error' in quotesRes) {
        setHasLoaded(true)
        await showToast('error', quotesRes.__error.message)
      } else {
        setQuotes(quotesRes.items ?? [])
        setKpi(quotesRes.kpi ?? EMPTY_KPI)
        setHasLoaded(true)
      }
    }
    void bootstrap()
    return () => {
      cancelled = true
    }
  }, [])

  // SWR silent refresh on filter/mutation (never flashes skeleton after initial load)
  const loadQuotes = useCallback(async () => {
    const reqSeq = ++reqSeqRef.current
    try {
      const res = await fetchQuotes({
        docType: docTypeFilter,
        status: statusFilter,
        currency: currencyFilter,
        scope: scopeFilter,
        keyword,
      })
      if (reqSeq !== reqSeqRef.current) return
      setQuotes(res.items ?? [])
      setKpi(res.kpi ?? EMPTY_KPI)
      setHasLoaded(true)
    } catch (err) {
      if (reqSeq !== reqSeqRef.current) return
      setHasLoaded(true)
      await showToast('error', (err as Error).message)
    }
  }, [docTypeFilter, statusFilter, currencyFilter, scopeFilter, keyword])

  const skipFirstRef = useRef(true)
  useEffect(() => {
    if (skipFirstRef.current) {
      skipFirstRef.current = false
      return
    }
    void loadQuotes()
  }, [loadQuotes, refreshKey])

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1)
  }, [])

  const kpiFocus: KpiFocus =
    statusFilter === 'sent'
      ? 'sent'
      : statusFilter === 'confirmed'
        ? 'confirmed'
        : docTypeFilter === 'statement'
          ? 'statement'
          : statusFilter === 'revision_requested'
            ? 'revision_requested'
            : 'none'

  function handleKpiClick(kind: KpiFocus) {
    if (kpiFocus === kind) {
      setDocTypeFilter('all')
      setStatusFilter('all')
      return
    }
    if (kind === 'sent') {
      setDocTypeFilter('all')
      setStatusFilter('sent')
    } else if (kind === 'confirmed') {
      setDocTypeFilter('all')
      setStatusFilter('confirmed')
    } else if (kind === 'statement') {
      setDocTypeFilter('statement')
      setStatusFilter('all')
    } else if (kind === 'revision_requested') {
      setDocTypeFilter('all')
      setStatusFilter('revision_requested')
    }
  }

  function resetFilters() {
    setDocTypeFilter('all')
    setStatusFilter('all')
    setCurrencyFilter('all')
    setScopeFilter('all')
    setKeyword('')
  }

  const hasFilters =
    docTypeFilter !== 'all' ||
    statusFilter !== 'all' ||
    currencyFilter !== 'all' ||
    scopeFilter !== 'all' ||
    keyword.trim() !== ''

  async function handleExportXlsx() {
    setExporting(true)
    try {
      const [res, { buildQuotesXlsxBase64 }] = await Promise.all([
        fetchQuotes({
          docType: docTypeFilter,
          status: statusFilter,
          currency: currencyFilter,
          scope: scopeFilter,
          keyword,
        }),
        import('@/lib/export'),
      ])
      const list = res.items ?? []
      const contentBase64 = await buildQuotesXlsxBase64(list)
      const filename = `quotes-ledger-${todayIsoDate()}.xlsx`
      const signed = await createExportApi({
        filename,
        contentBase64,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      await downloadDooTaskFile(signed.url, signed.filename)
      await showToast('success', `已导出 ${list.length} 张单据的双工作表台账 (.xlsx)`)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setExporting(false)
    }
  }

  const tabs: Array<{ id: ActiveTab; label: string; badge?: number }> = [
    {
      id: 'quotes',
      label: t('tabQuotes'),
      badge: kpi.pendingConfirmCount + kpi.revisionRequestedCount,
    },
    { id: 'catalog', label: t('tabCatalog') },
    { id: 'settings', label: t('tabSettings') },
  ]

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--canvas)]">
      {/* 通透无底边沉浸式顶栏（28x28 #84c56a 图标盒） */}
      <header className="qt-app-header">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white" style={{ backgroundColor: '#F08242' }}>
              <FileCheck2 className="h-4 w-4" />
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
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--info-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--info-text)]">
                      <span>{item.badge}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {/* 次要导出按钮：移动端 390x844 顶栏隐藏 */}
          {tab === 'quotes' && (
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportXlsx()}
              className="hidden md:inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] qt-hover-block hover:text-[var(--text)] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{exporting ? t('exporting') : t('exportExcel')}</span>
            </button>
          )}

          {/* 主按钮：移动端精简文字 */}
          <button
            type="button"
            onClick={() => openQuoteForm(null)}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition qt-hover-primary"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden leading-none sm:inline">{t('newQuote')}</span>
            <span className="leading-none sm:hidden">{t('newQuoteShort')}</span>
          </button>
        </div>
      </header>

      {/* 移动端一级页签（通透无底边，px-4 pt-0 pb-3 md:hidden，0 溢出） */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="qt-no-scrollbar flex items-center justify-between gap-0.5 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          {tabs.map((item) => {
            const active = tab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex h-[28px] flex-1 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-[10px] px-2 text-xs transition-all duration-150 ${
                  active
                    ? 'bg-[var(--segment)] font-semibold text-foreground shadow-[var(--segment-shadow)]'
                    : 'font-medium text-muted-foreground'
                }`}
              >
                <span className="leading-none">{item.label}</span>
                {(item.badge ?? 0) > 0 && (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--info-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--info-text)]">
                    <span>{item.badge}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* 主滚动容器：桌面全宽 px-6（禁止 max-w-6xl），headerBottom -> content = 16px (md:pt-4) */}
      <main className="qt-safe-bottom min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 md:px-6 md:pt-4">
        {tab === 'quotes' && (
          <div className="space-y-4">
            {/* 4 KPI Cards (独立悬浮白卡片 .qt-card-hover + ring-inset 选中态) */}
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
              <button
                type="button"
                onClick={() => handleKpiClick('sent')}
                className={`qt-card-hover rounded-2xl bg-[var(--block)] p-3.5 text-left ${
                  kpiFocus === 'sent'
                    ? 'qt-card-selected ring-2 ring-inset ring-[var(--brand)]'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiPendingConfirm')}</span>
                  <Send className="h-3.5 w-3.5 shrink-0 text-[var(--info)]" />
                </div>
                <div className="mt-1.5 truncate text-lg font-bold tabular-nums text-[var(--info-text)] sm:text-xl">
                  {formatMoney(kpi.pendingConfirmAmount, 'CNY', true)}
                </div>
                <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                  {t('kpiPendingConfirmSub', { n: kpi.pendingConfirmCount })}
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleKpiClick('confirmed')}
                className={`qt-card-hover rounded-2xl bg-[var(--block)] p-3.5 text-left ${
                  kpiFocus === 'confirmed'
                    ? 'qt-card-selected ring-2 ring-inset ring-[var(--brand)]'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiConfirmed')}</span>
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--brand)]" />
                </div>
                <div className="mt-1.5 truncate text-lg font-bold tabular-nums text-[var(--primary-text)] sm:text-xl">
                  {formatMoney(kpi.confirmedAmount, 'CNY', true)}
                </div>
                <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                  {t('kpiConfirmedSub', {
                    r: kpi.conversionRate.toFixed(0),
                    n: kpi.confirmedCount,
                  })}
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleKpiClick('statement')}
                className={`qt-card-hover rounded-2xl bg-[var(--block)] p-3.5 text-left ${
                  kpiFocus === 'statement'
                    ? 'qt-card-selected ring-2 ring-inset ring-[var(--brand)]'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiStatements')}</span>
                  <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-[var(--warning)]" />
                </div>
                <div className="mt-1.5 truncate text-lg font-bold tabular-nums text-[var(--text)] sm:text-xl">
                  {formatMoney(kpi.statementAmount, 'CNY', true)}
                </div>
                <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                  {t('kpiStatementsSub', { n: kpi.statementCount })}
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleKpiClick('revision_requested')}
                className={`qt-card-hover rounded-2xl bg-[var(--block)] p-3.5 text-left ${
                  kpiFocus === 'revision_requested'
                    ? 'qt-card-selected ring-2 ring-inset ring-[var(--brand)]'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiMargin')}</span>
                  <TrendingUp className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                </div>
                <div className="mt-1.5 truncate text-lg font-bold tabular-nums text-[var(--text)] sm:text-xl">
                  {kpi.avgGrossMargin.toFixed(1)}%
                </div>
                <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                  {t('kpiMarginSub', { n: kpi.revisionRequestedCount })}
                </div>
              </button>
            </div>

            {/* Filter Bar: 严禁给 AppSelect 胶囊套定宽 div，自适应 max-w-[180px] + gap-2 */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1 max-w-sm">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder={t('searchPlaceholder')}
                  className="qt-input with-icon bg-[var(--block)]"
                />
                {keyword && (
                  <button
                    type="button"
                    onClick={() => setKeyword('')}
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-1 text-[var(--text-3)] hover:text-[var(--text)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <AppSelect
                variant="pill"
                value={docTypeFilter}
                onValueChange={setDocTypeFilter}
                options={[
                  { value: 'all', label: t('allDocTypes') },
                  { value: 'quote', label: t('doc_quote') },
                  { value: 'statement', label: t('doc_statement') },
                ]}
              />

              <AppSelect
                variant="pill"
                value={statusFilter}
                onValueChange={setStatusFilter}
                options={[
                  { value: 'all', label: t('allStatuses') },
                  { value: 'draft', label: t('status_draft') },
                  { value: 'sent', label: t('status_sent') },
                  { value: 'confirmed', label: t('status_confirmed') },
                  {
                    value: 'revision_requested',
                    label: t('status_revision_requested'),
                  },
                  { value: 'expired', label: t('status_expired') },
                  { value: 'void', label: t('status_void') },
                ]}
              />

              <AppSelect
                variant="pill"
                value={currencyFilter}
                onValueChange={setCurrencyFilter}
                options={[
                  { value: 'all', label: t('allCurrencies') },
                  ...ALL_CURRENCIES.map((c) => ({ value: c, label: c })),
                ]}
              />

              <AppSelect
                variant="pill"
                value={scopeFilter}
                onValueChange={setScopeFilter}
                options={[
                  { value: 'all', label: t('scopeAll') },
                  { value: 'mine', label: t('scopeMine') },
                ]}
              />

              {hasFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] qt-hover-fill hover:text-[var(--text)]"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>{t('resetFilters')}</span>
                </button>
              )}
            </div>

            {/* Quotes List */}
            {!hasLoaded ? (
              <div className="space-y-2.5">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-24 animate-pulse rounded-2xl bg-[var(--block)]"
                  />
                ))}
              </div>
            ) : quotes.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-16 text-center">
                <FileText className="h-10 w-10 text-[var(--text-4)]" />
                <p className="mt-3 text-sm font-semibold text-foreground">
                  {t('emptyQuotes')}
                </p>
                <p className="mt-1 max-w-md text-xs leading-relaxed text-[var(--text-3)]">
                  {t('emptyQuotesHint')}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {quotes.map((q) => (
                  <div
                    key={q.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => openDetailDrawer(q)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        openDetailDrawer(q)
                      }
                    }}
                    className="qt-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4"
                  >
                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                      {/* Left Info */}
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-semibold text-[var(--text-2)]">
                            {q.quoteNo}
                          </span>
                          <VersionPill version={q.version} />
                          <DocTypeBadge docType={q.docType} />
                          <QuoteStatusBadge status={q.status} />
                          <MarginBadge margin={q.grossMargin} />
                          {q.status === 'confirmed' && q.contentSha256 && (
                            <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--primary-text)]">
                              <Lock className="h-2.5 w-2.5" />
                              {t('lockedBadge')}
                            </span>
                          )}
                        </div>

                        <div className="truncate text-sm font-semibold text-foreground">
                          {q.title}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                          <span className="font-medium text-foreground">
                            {q.customerName}
                          </span>
                          {q.customerContact && (
                            <span className="text-[var(--text-3)]">
                              {q.customerContact}
                            </span>
                          )}
                          <UserChip
                            userid={q.ownerUserid}
                            name={q.ownerName}
                            avatar={q.ownerAvatar}
                            size="xs"
                          />
                          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-3)] tabular-nums">
                            <Eye className="h-3 w-3 shrink-0" />
                            {q.viewCount > 0
                              ? t('viewCountLabel', { n: q.viewCount })
                              : t('neverViewed')}
                          </span>
                          {q.validUntil && (
                            <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                              有效期至 {q.validUntil}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Right Amount & Quick Actions */}
                      <div className="flex items-center justify-between gap-3 border-t border-separator pt-2.5 md:border-t-0 md:pt-0">
                        <div className="text-left md:text-right">
                          <div className="text-base font-bold tabular-nums text-foreground">
                            {formatMoney(q.grandTotal, q.currency)}
                          </div>
                          <div className="text-[11px] tabular-nums text-[var(--text-3)]">
                            不含税 {formatMoney(q.subtotalExclTax, q.currency)} · 税{' '}
                            {formatMoney(q.taxTotal, q.currency)}
                          </div>
                          {q.confirmedAt > 0 && (
                            <div className="text-[10px] text-[var(--primary-text)] tabular-nums">
                              {q.confirmedByName} 确认于{' '}
                              {formatDateTime(q.confirmedAt)}
                            </div>
                          )}
                        </div>

                        <div
                          className="flex shrink-0 items-center gap-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {q.status !== 'void' && (
                            <button
                              type="button"
                              onClick={() => openShareModal(q)}
                              className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition hover:bg-[var(--primary-soft-hover)]"
                              title={t('shareBtn')}
                            >
                              <Share2 className="h-3.5 w-3.5 shrink-0" />
                              <span className="hidden sm:inline">
                                {t('shareBtn')}
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openPrintModal(q)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] qt-hover-fill hover:text-foreground"
                            title={t('printBtn')}
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'catalog' && (
          <Suspense
            fallback={
              <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
            }
          >
            <CatalogView initialKeyword={catalogInitialKeyword} />
          </Suspense>
        )}

        {tab === 'settings' && (
          <Suspense
            fallback={
              <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
            }
          >
            <SettingsView
              initialSettings={settings}
              onSaved={(s) => setSettings(s)}
            />
          </Suspense>
        )}
      </main>

      {/* Lazy-mounted Detail Drawer */}
      {drawerMounted && (
        <Suspense fallback={null}>
          <QuoteDetailDrawer
            quoteId={selectedQuoteId}
            initialQuote={selectedQuoteCache}
            onClose={() => setSelectedQuoteId(null)}
            onSelectVersion={(id) => {
              setSelectedQuoteCache(null)
              setSelectedQuoteId(id)
            }}
            onEdit={(q) => openQuoteForm(q)}
            onShare={(q) => openShareModal(q)}
            onPrint={(q) => openPrintModal(q)}
            onMutated={(nextId) => {
              triggerRefresh()
              if (nextId !== undefined) {
                setSelectedQuoteCache(null)
                setSelectedQuoteId(nextId)
              }
            }}
          />
        </Suspense>
      )}

      {/* Lazy-mounted Quote Form Modal */}
      {formMounted && (
        <Suspense fallback={null}>
          <QuoteFormModal
            open={formOpen}
            editing={editingQuote}
            defaultSettings={settings}
            currentUser={me?.user ?? null}
            onClose={() => setFormOpen(false)}
            onSaved={(saved, openShareAfter) => {
              setFormOpen(false)
              setEditingQuote(null)
              triggerRefresh()
              setSelectedQuoteCache(saved)
              setSelectedQuoteId(saved.id)
              setDrawerMounted(true)
              if (openShareAfter) {
                openShareModal(saved)
              }
            }}
          />
        </Suspense>
      )}

      {/* Lazy-mounted Dual-Tab Share Modal */}
      {shareMounted && (
        <Suspense fallback={null}>
          <ShareModal
            quote={shareQuote}
            onClose={() => setShareQuote(null)}
            onUpdated={(updated) => {
              setShareQuote(updated)
              if (selectedQuoteId === updated.id) {
                setSelectedQuoteCache(updated)
              }
              triggerRefresh()
            }}
          />
        </Suspense>
      )}

      {/* Lazy-mounted A4 Print/PDF Modal */}
      {printMounted && (
        <Suspense fallback={null}>
          <PrintQuoteModal
            quote={printQuote}
            onClose={() => setPrintQuote(null)}
          />
        </Suspense>
      )}
    </div>
  )
}
