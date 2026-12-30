import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  ArrowUpRight,
  Calculator,
  ChevronRight,
  Copy,
  Download,
  GitBranch,
  Layers,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Upload,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { AppSelect } from '@/components/AppSelect'
import {
  createUomConversion,
  explodeBom,
  fetchBoms,
  fetchDashboard,
  fetchItems,
  fetchMe,
  fetchOutbox,
  fetchUoms,
  fetchWhereUsed,
  formatMoneyCents,
  retryOutbox,
} from '@/lib/api'
import { downloadFileSafe, showToast, useHost } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  AuthUser,
  BomDetail,
  BomLine,
  BomSummary,
  DashboardData,
  ExplosionResult,
  ItemRecord,
  OutboxEvent,
  UomConversion,
  UomRecord,
  WhereUsedResult,
} from '@/lib/types'

const BomDetailDrawer = lazy(() => import('@/components/BomDetailDrawer'))
const CreateBomDrawer = lazy(() => import('@/components/CreateBomDrawer'))
const ItemImportDrawer = lazy(() => import('@/components/ItemImportDrawer'))
const LineEditorDrawer = lazy(() => import('@/components/LineEditorDrawer'))

type MainTab = 'boms' | 'explode' | 'whereUsed' | 'items'

function statusBadgeClass(status: string): string {
  switch (status) {
    case 'effective':
      return 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
    case 'approved':
      return 'bg-[var(--info-soft)] text-[var(--info-text)]'
    case 'reviewing':
      return 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
    case 'superseded':
      return 'bg-[var(--fill)] text-[var(--text-3)]'
    default:
      return 'bg-[var(--fill)] text-[var(--text-2)]'
  }
}

export default function App() {
  const { t, locale } = useI18n()
  const { hosted, theme, hideHeader } = useHost()

  const [tab, setTab] = useState<MainTab>('boms')
  const [user, setUser] = useState<AuthUser | null>(null)
  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [boms, setBoms] = useState<Array<BomSummary>>([])
  const [items, setItems] = useState<Array<ItemRecord>>([])
  const [uoms, setUoms] = useState<Array<UomRecord>>([])
  const [conversions, setConversions] = useState<Array<UomConversion>>([])
  const [outbox, setOutbox] = useState<Array<OutboxEvent>>([])
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(false)

  // Filters
  const [bomQuery, setBomQuery] = useState('')
  const [factoryFilter, setFactoryFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [bomTypeFilter, setBomTypeFilter] = useState('all')
  const [itemQuery, setItemQuery] = useState('')
  const [itemTypeFilter, setItemTypeFilter] = useState('all')

  // Explosion state
  const [explodeRevId, setExplodeRevId] = useState('rev_drone_01_r3')
  const [explodeQty, setExplodeQty] = useState('100')
  const [explodeDate, setExplodeDate] = useState('2026-05-01')
  const [explodeStrategy, setExplodeStrategy] = useState<
    'primary' | 'substitute' | 'lowest_cost'
  >('primary')
  const [explodeFeatureProp, setExplodeFeatureProp] = useState('CARBON-15')
  const [explosion, setExplosion] = useState<ExplosionResult | null>(null)
  const [exploding, setExploding] = useState(false)

  // Where-used state
  const [wuTarget, setWuTarget] = useState('A100-碳板')
  const [wuDeltaPct, setWuDeltaPct] = useState('10')
  const [whereUsed, setWhereUsed] = useState<WhereUsedResult | null>(null)
  const [tracing, setTracing] = useState(false)

  // UOM conversion inline form
  const [convFrom, setConvFrom] = useState('BOX')
  const [convTo, setConvTo] = useState('PCS')
  const [convNum, setConvNum] = useState('100')
  const [convDen, setConvDen] = useState('1')

  // Independent drawers (each rendered inside its own <Suspense>)
  const [detailBomId, setDetailBomId] = useState<string | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailNonce, setDetailNonce] = useState(0)

  const [createOpen, setCreateOpen] = useState(false)
  const [copySource, setCopySource] = useState<BomSummary | null>(null)

  const [itemDrawerOpen, setItemDrawerOpen] = useState(false)
  const [itemDrawerMode, setItemDrawerMode] = useState<'create' | 'csv'>('create')

  const [lineDrawerOpen, setLineDrawerOpen] = useState(false)
  const [lineDrawerBom, setLineDrawerBom] = useState<BomDetail | null>(null)
  const [editingLine, setEditingLine] = useState<BomLine | null>(null)

  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const deepLinkConsumedRef = useRef(false)

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [meRes, dashRes, bomRes, itemRes, uomRes, obxRes] =
        await Promise.all([
          fetchMe(),
          fetchDashboard(),
          fetchBoms({ page: 1, pageSize: 100 }),
          fetchItems({ page: 1, pageSize: 200 }),
          fetchUoms(),
          fetchOutbox().catch(() => ({ events: [] })),
        ])
      setUser(meRes.user)
      setDashboard(dashRes)
      setBoms(bomRes.boms)
      setItems(itemRes.items)
      setUoms(uomRes.uoms)
      setConversions(uomRes.conversions)
      setOutbox(obxRes.events)
      if (bomRes.boms.length > 0 && !bomRes.boms.some((b) => b.id === explodeRevId)) {
        setExplodeRevId(bomRes.boms[0].id)
      }
      setHasLoaded(true)
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [explodeRevId])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  // Bare '/' keyboard shortcut to focus search (NEVER hijack Cmd/Ctrl+K)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const el = document.activeElement as HTMLElement | null
      if (
        el &&
        (el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.isContentEditable)
      ) {
        return
      }
      if (searchInputRef.current) {
        e.preventDefault()
        searchInputRef.current.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const runExplosion = useCallback(
    async (
      revId = explodeRevId,
      qty = explodeQty,
      dt = explodeDate,
      strat = explodeStrategy,
      featProp = explodeFeatureProp,
    ) => {
      if (!revId) return
      setExploding(true)
      try {
        const res = await explodeBom(revId, {
          quantity: qty || '100',
          asOfDate: dt,
          altStrategy: strat,
          selectedFeatures: featProp ? { 'PROP-KIT': featProp } : {},
          includePhantoms: false,
        })
        setExplosion(res)
      } catch (err) {
        void showToast('error', (err as Error).message)
      } finally {
        setExploding(false)
      }
    },
    [explodeRevId, explodeQty, explodeDate, explodeStrategy, explodeFeatureProp],
  )

  const runWhereUsed = useCallback(
    async (target = wuTarget, delta = wuDeltaPct) => {
      if (!target) return
      setTracing(true)
      try {
        const res = await fetchWhereUsed(target, Number(delta) || 10)
        setWhereUsed(res)
      } catch (err) {
        void showToast('error', (err as Error).message)
      } finally {
        setTracing(false)
      }
    },
    [wuTarget, wuDeltaPct],
  )

  // Auto-run explosion & where-used first time user enters those tabs
  useEffect(() => {
    if (tab === 'explode' && hasLoaded && !explosion && explodeRevId) {
      void runExplosion()
    }
    if (tab === 'whereUsed' && hasLoaded && !whereUsed && wuTarget) {
      void runWhereUsed()
    }
  }, [tab, hasLoaded, explosion, explodeRevId, runExplosion, whereUsed, wuTarget, runWhereUsed])

  // Consume deep-link query params (?bom_id=..., ?item_id=...&item_code=..., ?tab=...)
  useEffect(() => {
    if (!hasLoaded || deepLinkConsumedRef.current) return
    const sp = new URLSearchParams(window.location.search)
    const rawTab = sp.get('tab')?.trim() || ''
    const bomId = (sp.get('bom_id') || sp.get('bomId') || '').trim()
    const itemId = (sp.get('item_id') || sp.get('itemId') || '').trim()
    const itemCode = (sp.get('item_code') || sp.get('itemCode') || '').trim()

    if (!rawTab && !bomId && !itemId && !itemCode) return
    deepLinkConsumedRef.current = true

    for (const k of [
      'tab',
      'bom_id',
      'bomId',
      'item_id',
      'itemId',
      'item_code',
      'itemCode',
    ]) {
      sp.delete(k)
    }
    const nextUrl = `${window.location.pathname}${sp.toString() ? `?${sp.toString()}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    if (bomId) {
      if (rawTab === 'explode') {
        setExplodeRevId(bomId)
        setTab('explode')
        void runExplosion(bomId)
      } else {
        setTab('boms')
        setDetailBomId(bomId)
        setDetailOpen(true)
      }
      return
    }

    if (itemId || itemCode) {
      const matched = items.find(
        (it) =>
          (itemId && it.id === itemId) ||
          (itemCode && it.itemCode === itemCode),
      )
      const targetCode = matched?.itemCode || itemCode || itemId
      if (rawTab === 'whereUsed') {
        setWuTarget(targetCode)
        setTab('whereUsed')
        void runWhereUsed(targetCode, wuDeltaPct)
      } else {
        setTab('items')
        setItemTypeFilter('all')
        setItemQuery(targetCode)
      }
      return
    }

    if (
      rawTab === 'boms' ||
      rawTab === 'explode' ||
      rawTab === 'whereUsed' ||
      rawTab === 'items'
    ) {
      setTab(rawTab)
    }
  }, [hasLoaded, items, runExplosion, runWhereUsed, wuDeltaPct])

  const filteredBoms = useMemo(() => {
    const q = bomQuery.trim().toLowerCase()
    return boms.filter((b) => {
      if (factoryFilter !== 'all' && b.factoryId !== factoryFilter) return false
      if (statusFilter !== 'all' && b.status !== statusFilter) return false
      if (bomTypeFilter !== 'all' && b.bomType !== bomTypeFilter) return false
      if (q) {
        const hay =
          `${b.productCode} ${b.productName} ${b.revisionCode} ${b.factoryName} ${b.changeSummary}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [boms, bomQuery, factoryFilter, statusFilter, bomTypeFilter])

  const filteredItems = useMemo(() => {
    const q = itemQuery.trim().toLowerCase()
    return items.filter((it) => {
      if (itemTypeFilter !== 'all' && it.itemType !== itemTypeFilter) return false
      if (q) {
        const hay = `${it.itemCode} ${it.name} ${it.spec} ${it.sourceKey}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [items, itemQuery, itemTypeFilter])

  const hasBomFilters =
    bomQuery.trim() !== '' ||
    factoryFilter !== 'all' ||
    statusFilter !== 'all' ||
    bomTypeFilter !== 'all'

  const canViewCost = Boolean(user?.canViewCost)

  function statusLabel(s: string): string {
    switch (s) {
      case 'draft':
        return t('statusDraft')
      case 'reviewing':
        return t('statusReviewing')
      case 'approved':
        return t('statusApproved')
      case 'effective':
        return t('statusEffective')
      case 'superseded':
        return t('statusSuperseded')
      default:
        return s
    }
  }

  function itemTypeLabel(tp: string): string {
    switch (tp) {
      case 'finished':
        return t('typeFinished')
      case 'subassembly':
        return t('typeSubassembly')
      case 'component':
        return t('typeComponent')
      case 'raw':
        return t('typeRaw')
      case 'phantom':
        return t('typePhantom')
      case 'optional':
        return t('typeOptional')
      default:
        return tp
    }
  }

  async function handleAddConversion(e: React.FormEvent) {
    e.preventDefault()
    try {
      await createUomConversion({
        fromUomCode: convFrom,
        toUomCode: convTo,
        factorNum: Number(convNum) || 1,
        factorDen: Number(convDen) || 1,
      })
      void showToast('success', locale === 'en' ? 'Conversion added' : '单位换算规则已新增')
      await loadAll()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const tabsList: Array<{ key: MainTab; label: string; count?: number }> = [
    { key: 'boms', label: t('tabBoms'), count: boms.length },
    { key: 'explode', label: t('tabExplode') },
    { key: 'whereUsed', label: t('tabWhereUsed') },
    { key: 'items', label: t('tabItems'), count: items.length },
  ]

  return (
    <div className="flex h-full min-h-0 flex-col bg-transparent text-[var(--text)]">
      {!hosted ? <Toaster position="top-center" theme={theme} richColors /> : null}

      {/* Header aligned to host capsule */}
      {!hideHeader ? (
        <header className="bom-app-header">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2A6F97] text-white">
              <Layers className="h-4 w-4" />
            </div>
            <h1 className="truncate text-[15px] font-semibold leading-none text-[var(--text)]">
              {t('appName')}
            </h1>

            {/* Desktop segmented tabs (concentric rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
            <nav className="ml-3 hidden items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex">
              {tabsList.map((tb) => {
                const active = tab === tb.key
                return (
                  <button
                    key={tb.key}
                    type="button"
                    onClick={() => setTab(tb.key)}
                    className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors select-none ${
                      active
                        ? 'bg-[var(--segment)] text-[var(--text)]'
                        : 'text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                    style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                  >
                    <span className="leading-none">{tb.label}</span>
                    {tb.count !== undefined && tb.count > 0 ? (
                      <span
                        className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                          active
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : 'bg-[var(--fill)] text-[var(--text-3)]'
                        }`}
                      >
                        <span>{tb.count}</span>
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void loadAll()}
              aria-label={t('refresh')}
              className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] items-center justify-center rounded-full bg-[var(--block)] text-[var(--text-2)] transition-colors bom-hover-block hover:text-[var(--text)]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            {user?.canEditBom ? (
              <button
                type="button"
                onClick={() => {
                  setCopySource(null)
                  setCreateOpen(true)
                }}
                className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white whitespace-nowrap select-none transition-colors bom-hover-primary"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden leading-none sm:inline">{t('newBom')}</span>
                <span className="leading-none sm:hidden">{t('newBomShort')}</span>
              </button>
            ) : null}
          </div>
        </header>
      ) : null}

      {/* Mobile primary segmented tabs */}
      {!hideHeader ? (
        <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
          <div className="bom-no-scrollbar flex overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
            {tabsList.map((tb) => {
              const active = tab === tb.key
              return (
                <button
                  key={tb.key}
                  type="button"
                  onClick={() => setTab(tb.key)}
                  className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1 rounded-[10px] px-2 text-xs font-medium whitespace-nowrap transition-colors select-none ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  <span className="leading-none">{tb.label}</span>
                </button>
              )
            })}
          </div>
        </div>
      ) : null}

      {/* Main scrollable fluid content */}
      <main
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 md:px-6 md:pt-4"
        style={{
          paddingBottom: 'calc(24px + var(--safe-area-bottom, 0px))',
        }}
      >
        {/* TAB 1: Product BOMs */}
        {tab === 'boms' ? (
          <div className="space-y-4">
            {/* 4 KPI cards */}
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
              {[
                {
                  label: t('kpiEffective'),
                  val: dashboard?.effectiveBoms ?? 0,
                  sub: `${dashboard?.totalBoms ?? 0} ${locale === 'en' ? 'total revs' : '总版本数'}`,
                  accent: 'text-[var(--primary-text)]',
                  onClick: () => setStatusFilter(statusFilter === 'effective' ? 'all' : 'effective'),
                },
                {
                  label: t('kpiReviewing'),
                  val: dashboard?.reviewingBoms ?? 0,
                  sub: `${dashboard?.approvedBoms ?? 0} ${locale === 'en' ? 'approved' : '待生效'}`,
                  accent: 'text-[var(--warning-text)]',
                  onClick: () => setStatusFilter(statusFilter === 'reviewing' ? 'all' : 'reviewing'),
                },
                {
                  label: t('kpiPendingApprovals'),
                  val: dashboard?.pendingApprovals ?? 0,
                  sub: locale === 'en' ? 'Quality / Mfg / Cost' : '质量 / 制造 / 成本会签',
                  accent: 'text-[var(--info-text)]',
                  onClick: () => setStatusFilter('reviewing'),
                },
                {
                  label: t('kpiItems'),
                  val: dashboard?.totalItems ?? 0,
                  sub: `${uoms.length} ${locale === 'en' ? 'UOMs' : '单位'} · ${conversions.length} ${locale === 'en' ? 'rules' : '换算'}`,
                  accent: 'text-[var(--text)]',
                  onClick: () => setTab('items'),
                },
              ].map((kpi) => (
                <button
                  key={kpi.label}
                  type="button"
                  onClick={kpi.onClick}
                  className="bom-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 text-left"
                >
                  <div className="text-xs text-[var(--text-2)]">{kpi.label}</div>
                  <div className={`mt-1.5 text-2xl font-semibold tabular-nums ${kpi.accent}`}>
                    {kpi.val}
                  </div>
                  <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                    {kpi.sub}
                  </div>
                </button>
              ))}
            </div>

            {/* Filter Toolbar */}
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              <div className="relative min-w-0 flex-1 md:max-w-sm">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  ref={searchInputRef}
                  value={bomQuery}
                  onChange={(e) => setBomQuery(e.target.value)}
                  placeholder={t('searchPlaceholder')}
                  className="bom-input with-icon"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <AppSelect
                  variant="pill"
                  value={factoryFilter}
                  onValueChange={setFactoryFilter}
                  options={[
                    { value: 'all', label: t('allFactories') },
                    ...(dashboard?.factories ?? []).map((f) => ({
                      value: f.factoryId,
                      label: f.factoryName || f.factoryId,
                    })),
                  ]}
                />
                <AppSelect
                  variant="pill"
                  value={statusFilter}
                  onValueChange={setStatusFilter}
                  options={[
                    { value: 'all', label: t('allStatuses') },
                    { value: 'effective', label: t('statusEffective') },
                    { value: 'reviewing', label: t('statusReviewing') },
                    { value: 'approved', label: t('statusApproved') },
                    { value: 'draft', label: t('statusDraft') },
                    { value: 'superseded', label: t('statusSuperseded') },
                  ]}
                />
                <AppSelect
                  variant="pill"
                  value={bomTypeFilter}
                  onValueChange={setBomTypeFilter}
                  options={[
                    { value: 'all', label: t('allTypes') },
                    { value: 'EBOM', label: 'EBOM' },
                    { value: 'MBOM', label: 'MBOM' },
                  ]}
                />
                {hasBomFilters ? (
                  <button
                    type="button"
                    onClick={() => {
                      setBomQuery('')
                      setFactoryFilter('all')
                      setStatusFilter('all')
                      setBomTypeFilter('all')
                    }}
                    className="inline-flex h-10 md:h-8 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    {t('resetFilters')}
                  </button>
                ) : null}
              </div>
            </div>

            {/* Desktop Table */}
            <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-xs text-[var(--text-3)]">
                      <th className="py-3 pr-3 pl-4 font-medium whitespace-nowrap">
                        {t('colProduct')}
                      </th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">
                        {t('colRevision')}
                      </th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">
                        {t('colFactory')}
                      </th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap text-right">
                        {t('colLines')}
                      </th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">
                        {t('colStatus')}
                      </th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap text-right">
                        {t('colCost')}
                      </th>
                      <th className="py-3 pr-4 pl-3 font-medium whitespace-nowrap text-right">
                        {t('colActions')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {filteredBoms.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="px-4 py-12 text-center text-xs text-[var(--text-3)]"
                        >
                          {hasLoaded ? t('noData') : t('loading')}
                        </td>
                      </tr>
                    ) : (
                      filteredBoms.map((b) => (
                        <tr
                          key={b.id}
                          onClick={() => {
                            setDetailBomId(b.id)
                            setDetailOpen(true)
                          }}
                          className="cursor-pointer transition-colors bom-hover-block"
                        >
                          <td className="py-3 pr-3 pl-4">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-semibold text-[var(--text)]">
                                {b.productCode}
                              </span>
                              <span className="font-medium text-[var(--text)]">
                                {b.productName}
                              </span>
                            </div>
                            <div className="mt-0.5 max-w-xs truncate text-xs text-[var(--text-3)]">
                              {b.changeSummary || b.productSpec}
                            </div>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            <span className="font-mono text-xs font-semibold text-[var(--text)]">
                              {b.revisionCode}
                            </span>
                            <span className="ml-1.5 rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-2)]">
                              {b.bomType}
                            </span>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            <div className="text-xs font-medium text-[var(--text)]">
                              {b.factoryName}
                            </div>
                            <div className="text-[11px] text-[var(--text-3)] tabular-nums">
                              {b.effectiveFrom || '—'} ~ {b.effectiveTo || t('longTerm')}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right font-medium tabular-nums whitespace-nowrap">
                            {b.lineCount}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(b.status)}`}
                            >
                              {statusLabel(b.status)}
                            </span>
                            {b.approvalsTotal > 0 ? (
                              <span className="ml-1.5 text-[11px] text-[var(--text-3)] tabular-nums">
                                {b.approvalsDone}/{b.approvalsTotal}
                              </span>
                            ) : null}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                            {canViewCost ? (
                              <span className="font-medium text-[var(--text)]">
                                {formatMoneyCents(b.estimatedCostCents)}
                              </span>
                            ) : (
                              <span className="text-xs text-[var(--text-3)]">
                                {t('costHidden')}
                              </span>
                            )}
                          </td>
                          <td
                            className="py-3 pr-4 pl-3 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setExplodeRevId(b.id)
                                  setTab('explode')
                                  void runExplosion(b.id)
                                }}
                                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2 text-xs font-medium text-[var(--text-2)] bom-hover-fill hover:text-[var(--text)]"
                                title={t('tabExplode')}
                              >
                                <Calculator className="h-3.5 w-3.5" />
                                <span>{locale === 'en' ? 'Explode' : '试算'}</span>
                              </button>
                              {user?.canEditBom ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCopySource(b)
                                    setCreateOpen(true)
                                  }}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] bom-hover-fill hover:text-[var(--text)]"
                                  title={t('copyRevision')}
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Mobile Color-Block Cards (<768px) */}
            <div className="space-y-2.5 md:hidden">
              {filteredBoms.length === 0 ? (
                <div className="rounded-2xl bg-[var(--block)] px-4 py-10 text-center text-xs text-[var(--text-3)]">
                  {hasLoaded ? t('noData') : t('loading')}
                </div>
              ) : (
                filteredBoms.map((b) => (
                  <div
                    key={b.id}
                    onClick={() => {
                      setDetailBomId(b.id)
                      setDetailOpen(true)
                    }}
                    className="rounded-2xl bg-[var(--block)] p-3.5 active:opacity-90"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-semibold text-[var(--text)]">
                            {b.productCode}
                          </span>
                          <span className="font-mono text-xs font-semibold text-[var(--primary-text)]">
                            {b.revisionCode}
                          </span>
                          <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-2)]">
                            {b.bomType}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-sm font-semibold text-[var(--text)]">
                          {b.productName}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(b.status)}`}
                      >
                        {statusLabel(b.status)}
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)] tabular-nums">
                      <span>{b.factoryName}</span>
                      <span>
                        {b.lineCount} {locale === 'en' ? 'lines' : '行'}
                      </span>
                      {canViewCost ? (
                        <span>{formatMoneyCents(b.estimatedCostCents)}</span>
                      ) : null}
                      <span className="text-[var(--text-3)]">
                        {b.effectiveFrom || '—'} ~ {b.effectiveTo || t('longTerm')}
                      </span>
                    </div>

                    <div
                      className="mt-2.5 flex items-center justify-between border-t border-[var(--separator)] pt-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setExplodeRevId(b.id)
                          setTab('explode')
                          void runExplosion(b.id)
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)]"
                      >
                        <Calculator className="h-3.5 w-3.5" />
                        {t('tabExplode')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDetailBomId(b.id)
                          setDetailOpen(true)
                        }}
                        className="inline-flex items-center gap-0.5 text-xs font-medium text-[var(--primary-text)]"
                      >
                        {t('openDetail')}
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : null}

        {/* TAB 2: Multi-Level Exact Rational Explosion Calculator */}
        {tab === 'explode' ? (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[var(--block)] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text)]">
                    {t('explodeTitle')}
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--text-3)]">
                    {locale === 'en'
                      ? 'Preserves exact numerator/denominator fractions across UOM conversions, fixed/percentage/tiered scrap, and phantom pass-through.'
                      : '原始分子/分母精确运算，覆盖单位换算、固定/比例/阶梯损耗、虚拟件穿透与替代料策略，100 套展开零浮点误差。'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={exploding}
                  onClick={() => void runExplosion()}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white bom-hover-primary disabled:opacity-50"
                >
                  <Calculator className="h-3.5 w-3.5" />
                  {exploding ? t('loading') : t('runExplode')}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <div className="lg:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    BOM {locale === 'en' ? 'Revision' : '产品版本'}
                  </label>
                  <AppSelect
                    value={explodeRevId}
                    onValueChange={setExplodeRevId}
                    options={boms.map((b) => ({
                      value: b.id,
                      label: `${b.productCode} ${b.productName} · ${b.revisionCode} (${b.factoryName})`,
                    }))}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('explodeQty')}
                  </label>
                  <input
                    value={explodeQty}
                    onChange={(e) => setExplodeQty(e.target.value)}
                    placeholder="100"
                    className="bom-input tabular-nums"
                  />
                </div>
                <div className="min-w-0">
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('explodeDate')}
                  </label>
                  <input
                    type="date"
                    value={explodeDate}
                    onChange={(e) => setExplodeDate(e.target.value)}
                    className="bom-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('explodeAltStrategy')}
                  </label>
                  <AppSelect
                    value={explodeStrategy}
                    onValueChange={(v) =>
                      setExplodeStrategy(
                        v === 'substitute' || v === 'lowest_cost' ? v : 'primary',
                      )
                    }
                    options={[
                      { value: 'primary', label: t('altPrimary') },
                      { value: 'substitute', label: t('altSubstitute') },
                      { value: 'lowest_cost', label: t('altLowestCost') },
                    ]}
                  />
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
                <span className="text-[var(--text-2)]">
                  {locale === 'en' ? 'Mutex Option (PROP-KIT):' : '互斥选配 (PROP-KIT)：'}
                </span>
                <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
                  {[
                    { value: 'CARBON-15', label: '15寸碳纤静音桨' },
                    { value: 'FOLD-15', label: '15寸折叠快拆桨' },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setExplodeFeatureProp(opt.value)
                        void runExplosion(
                          explodeRevId,
                          explodeQty,
                          explodeDate,
                          explodeStrategy,
                          opt.value,
                        )
                      }}
                      className={`h-[28px] rounded-[10px] px-2.5 text-xs font-medium transition-colors ${
                        explodeFeatureProp === opt.value
                          ? 'bg-[var(--segment)] text-[var(--text)]'
                          : 'text-[var(--text-2)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {explosion ? (
              <>
                {/* Rollup Summary */}
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--separator)] px-4 py-3">
                    <div>
                      <div className="text-sm font-semibold text-[var(--text)]">
                        {t('rollupSummary')}
                      </div>
                      <div className="text-xs text-[var(--text-3)] tabular-nums">
                        {explosion.productCode} {explosion.revisionCode} · {explosion.factoryName} ·{' '}
                        {explosion.requestedQtyDecimal} 套 · 基准日 {explosion.asOfDate}
                      </div>
                    </div>
                    {canViewCost ? (
                      <div className="text-right">
                        <div className="text-[11px] text-[var(--text-3)]">
                          {locale === 'en' ? 'Total Material Cost' : '汇总物料成本'}
                        </div>
                        <div className="text-base font-semibold tabular-nums text-[var(--primary-text)]">
                          {formatMoneyCents(explosion.totalCostCents)}
                        </div>
                      </div>
                    ) : null}
                  </div>

                  {/* Desktop Rollup Table */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-2.5 pr-3 pl-4 font-medium whitespace-nowrap">物料</th>
                          <th className="px-3 py-2.5 font-medium whitespace-nowrap text-right">
                            净需求
                          </th>
                          <th className="px-3 py-2.5 font-medium whitespace-nowrap text-right">
                            损耗量
                          </th>
                          <th className="px-3 py-2.5 font-medium whitespace-nowrap text-right">
                            毛需求（精确分数）
                          </th>
                          <th className="px-3 py-2.5 font-medium whitespace-nowrap">
                            父节点追溯来源
                          </th>
                          {canViewCost ? (
                            <th className="py-2.5 pr-4 pl-3 font-medium whitespace-nowrap text-right">
                              小计成本
                            </th>
                          ) : null}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {explosion.rollup.map((r) => (
                          <tr key={r.itemId} className="bom-hover-block">
                            <td className="py-2.5 pr-3 pl-4">
                              <div className="font-mono font-semibold text-[var(--text)]">
                                {r.itemCode}
                              </div>
                              <div className="text-[11px] text-[var(--text-3)]">{r.itemName}</div>
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                              {r.totalNetDecimal} {r.baseUom}
                            </td>
                            <td className="px-3 py-2.5 text-right text-[var(--warning-text)] tabular-nums whitespace-nowrap">
                              +{r.totalScrapDecimal}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                              <span className="font-semibold text-[var(--primary-text)]">
                                {r.totalGrossFraction}
                              </span>{' '}
                              <span className="text-[var(--text-3)]">
                                ({r.totalGrossDecimal} {r.baseUom})
                              </span>
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="flex flex-wrap gap-1">
                                {r.parentSources.map((src) => (
                                  <span
                                    key={src}
                                    className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]"
                                  >
                                    {src}
                                  </span>
                                ))}
                              </div>
                            </td>
                            {canViewCost ? (
                              <td className="py-2.5 pr-4 pl-3 text-right font-medium tabular-nums whitespace-nowrap">
                                {formatMoneyCents(r.totalCostCents)}
                              </td>
                            ) : null}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Rollup Cards */}
                  <div className="divide-y divide-[var(--separator)] md:hidden">
                    {explosion.rollup.map((r) => (
                      <div key={r.itemId} className="space-y-1 p-3.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-[var(--text)]">
                            {r.itemCode}
                          </span>
                          <span className="font-semibold tabular-nums text-[var(--primary-text)]">
                            {r.totalGrossFraction} {r.baseUom}
                          </span>
                        </div>
                        <div className="text-[var(--text-2)]">{r.itemName}</div>
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                          <span>净 {r.totalNetDecimal}</span>
                          <span>损耗 +{r.totalScrapDecimal}</span>
                          <span>十进制 {r.totalGrossDecimal}</span>
                        </div>
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {r.parentSources.map((src) => (
                            <span
                              key={src}
                              className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]"
                            >
                              {src}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Multi-Level Indented Tree Trace */}
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="border-b border-[var(--separator)] px-4 py-3 text-sm font-semibold text-[var(--text)]">
                    {t('treeTrace')}
                  </div>
                  <div className="divide-y divide-[var(--separator)]">
                    {explosion.nodes.map((n, idx) => (
                      <div
                        key={`${n.lineId}-${idx}`}
                        className="flex flex-col gap-1 py-2.5 pr-4 text-xs sm:flex-row sm:items-center sm:justify-between"
                        style={{ paddingLeft: `${16 + (n.level - 1) * 18}px` }}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-3)]">
                              L{n.level}
                            </span>
                            <span className="font-mono font-semibold text-[var(--text)]">
                              {n.itemCode}
                            </span>
                            <span className="text-[var(--text)]">{n.itemName}</span>
                            {n.selectedViaAlt ? (
                              <span className="rounded-full bg-[var(--warning-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--warning-text)]">
                                替代料命中 ({n.altGroupCode})
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-[var(--text-3)]">
                            {n.parentPath} · 单耗 {n.perParentFraction} {n.sourceUom}
                            {n.sourceUom !== n.baseUom
                              ? ` (×${n.conversionFactor} → ${n.baseUom})`
                              : ''}
                            {n.scrapRateBps > 0 ? ` · 损耗 ${(n.scrapRateBps / 100).toFixed(2)}%` : ''}
                          </div>
                        </div>
                        <div className="shrink-0 font-mono text-xs font-semibold tabular-nums text-[var(--text)]">
                          {n.grossQtyFraction} {n.baseUom}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : null}
          </div>
        ) : null}

        {/* TAB 3: Where-Used & Impact Analysis */}
        {tab === 'whereUsed' ? (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[var(--block)] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text)]">
                    {t('whereUsedTitle')}
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--text-3)]">
                    {locale === 'en'
                      ? 'Trace any component upward to all parent BOMs, affected production work orders, and cost change simulation.'
                      : '反查任意零件涉及的全部父项产品结构、未来受影响生产工单清单及单位成本变动模拟。'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={tracing}
                  onClick={() => void runWhereUsed()}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white bom-hover-primary disabled:opacity-50"
                >
                  <GitBranch className="h-3.5 w-3.5" />
                  {tracing ? t('loading') : t('runWhereUsed')}
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('selectComponent')}
                  </label>
                  <AppSelect
                    value={wuTarget}
                    onValueChange={(v) => {
                      setWuTarget(v)
                      void runWhereUsed(v, wuDeltaPct)
                    }}
                    options={items.map((it) => ({
                      value: it.itemCode,
                      label: `${it.itemCode} · ${it.name} (${itemTypeLabel(it.itemType)})`,
                    }))}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('costDeltaSim')}
                  </label>
                  <input
                    type="number"
                    value={wuDeltaPct}
                    onChange={(e) => setWuDeltaPct(e.target.value)}
                    className="bom-input tabular-nums"
                  />
                </div>
              </div>
            </div>

            {whereUsed ? (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Parent BOMs */}
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="flex items-center justify-between border-b border-[var(--separator)] px-4 py-3">
                    <span className="text-sm font-semibold text-[var(--text)]">
                      {t('parentBoms')}
                    </span>
                    <span className="inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-[var(--primary-soft)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                      <span>{whereUsed.parentCount}</span>
                    </span>
                  </div>
                  <div className="divide-y divide-[var(--separator)]">
                    {whereUsed.parents.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-[var(--text-3)]">
                        {t('noData')}
                      </div>
                    ) : (
                      whereUsed.parents.map((p) => (
                        <div
                          key={`${p.bomRevisionId}-${p.lineNo}`}
                          onClick={() => {
                            setDetailBomId(p.bomRevisionId)
                            setDetailOpen(true)
                          }}
                          className="flex cursor-pointer items-start justify-between gap-3 px-4 py-3 transition-colors bom-hover-block"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-xs font-semibold text-[var(--text)]">
                                {p.productCode}
                              </span>
                              <span className="text-xs font-medium text-[var(--text)]">
                                {p.productName}
                              </span>
                              <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]">
                                {p.revisionCode} · {p.bomType}
                              </span>
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-[var(--text-3)]">
                              {p.path}
                            </div>
                            <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-[var(--text-2)] tabular-nums">
                              <span>{p.factoryName}</span>
                              <span>
                                单耗 {p.usageFraction} {p.uomCode}
                              </span>
                              {canViewCost && p.costImpactPerUnitCents !== null ? (
                                <span className="text-[var(--warning-text)]">
                                  变动 {whereUsed.costDeltaPct >= 0 ? '+' : ''}
                                  {formatMoneyCents(p.costImpactPerUnitCents)}/套
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <ArrowUpRight className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-3)]" />
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Affected Work Orders */}
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="flex items-center justify-between border-b border-[var(--separator)] px-4 py-3">
                    <div>
                      <span className="text-sm font-semibold text-[var(--text)]">
                        {t('affectedWorkOrders')}
                      </span>
                      <div className="text-[11px] text-[var(--text-3)] tabular-nums">
                        {locale === 'en' ? 'Total planned units:' : '受影响计划总量：'}{' '}
                        {whereUsed.totalAffectedUnits}
                      </div>
                    </div>
                    <span className="inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-[var(--warning-soft)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                      <span>{whereUsed.affectedWorkOrderCount}</span>
                    </span>
                  </div>
                  <div className="divide-y divide-[var(--separator)]">
                    {whereUsed.affectedWorkOrders.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-[var(--text-3)]">
                        {t('noData')}
                      </div>
                    ) : (
                      whereUsed.affectedWorkOrders.map((wo) => (
                        <div key={wo.id} className="px-4 py-3 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-[var(--text)]">
                              {wo.orderNo}
                            </span>
                            <span className="rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--info-text)]">
                              {wo.status}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[var(--text-2)]">
                            {wo.productCode} · {wo.productName} ·{' '}
                            <strong className="tabular-nums text-[var(--text)]">
                              {wo.plannedQty} 套
                            </strong>
                          </div>
                          <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] text-[var(--text-3)] tabular-nums">
                            <span>计划开工 {wo.plannedDate}</span>
                            <span>
                              来源契约 {wo.sourceSystem}:{wo.externalId} ({wo.externalVersion})
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* TAB 4: Items, UOMs & Outbox */}
        {tab === 'items' ? (
          <div className="space-y-4">
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              <div className="relative min-w-0 flex-1 md:max-w-sm">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  ref={searchInputRef}
                  value={itemQuery}
                  onChange={(e) => setItemQuery(e.target.value)}
                  placeholder={t('searchItemsPlaceholder')}
                  className="bom-input with-icon"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <AppSelect
                  variant="pill"
                  value={itemTypeFilter}
                  onValueChange={setItemTypeFilter}
                  options={[
                    { value: 'all', label: t('allTypes') },
                    { value: 'finished', label: t('typeFinished') },
                    { value: 'subassembly', label: t('typeSubassembly') },
                    { value: 'component', label: t('typeComponent') },
                    { value: 'raw', label: t('typeRaw') },
                    { value: 'phantom', label: t('typePhantom') },
                    { value: 'optional', label: t('typeOptional') },
                  ]}
                />
                {itemQuery.trim() !== '' || itemTypeFilter !== 'all' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setItemQuery('')
                      setItemTypeFilter('all')
                    }}
                    className="inline-flex h-10 md:h-8 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    {t('resetFilters')}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() =>
                    void downloadFileSafe('/apps/bom/api/items/export', 'bom-items.csv')
                  }
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] bom-hover-block hover:text-[var(--text)]"
                >
                  <Download className="h-3.5 w-3.5" />
                  {t('exportCsv')}
                </button>
                {user?.canEditBom ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setItemDrawerMode('csv')
                        setItemDrawerOpen(true)
                      }}
                      className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] bom-hover-block hover:text-[var(--text)]"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {t('importCsv')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setItemDrawerMode('create')
                        setItemDrawerOpen(true)
                      }}
                      className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white bom-hover-primary"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t('newItem')}
                    </button>
                  </>
                ) : null}
              </div>
            </div>

            {/* Items Table (Desktop) */}
            <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-xs text-[var(--text-3)]">
                      <th className="py-3 pr-3 pl-4 font-medium whitespace-nowrap">编码 / 名称</th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">类型</th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">主单位</th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap text-right">标准单价</th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">来源键</th>
                      <th className="py-3 pr-4 pl-3 font-medium whitespace-nowrap text-right">反查</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {filteredItems.map((it) => (
                      <tr key={it.id} className="bom-hover-block">
                        <td className="py-2.5 pr-3 pl-4">
                          <div className="flex items-center gap-2">
                            <Package className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                            <span className="font-mono text-xs font-semibold text-[var(--text)]">
                              {it.itemCode}
                            </span>
                            <span className="font-medium text-[var(--text)]">{it.name}</span>
                          </div>
                          {it.spec ? (
                            <div className="mt-0.5 pl-5.5 text-xs text-[var(--text-3)]">
                              {it.spec}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-2)]">
                            {itemTypeLabel(it.itemType)}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs whitespace-nowrap">
                          {it.baseUomCode}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                          {canViewCost ? (
                            formatMoneyCents(it.unitCostCents)
                          ) : (
                            <span className="text-xs text-[var(--text-3)]">{t('costHidden')}</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs text-[var(--text-3)] whitespace-nowrap">
                          {it.sourceKey || '—'}
                        </td>
                        <td className="py-2.5 pr-4 pl-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setWuTarget(it.itemCode)
                              setTab('whereUsed')
                              void runWhereUsed(it.itemCode, wuDeltaPct)
                            }}
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2 text-xs font-medium text-[var(--text-2)] bom-hover-fill hover:text-[var(--text)]"
                          >
                            <GitBranch className="h-3 w-3" />
                            反查
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Items Mobile Cards */}
            <div className="space-y-2 md:hidden">
              {filteredItems.map((it) => (
                <div key={it.id} className="rounded-2xl bg-[var(--block)] p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[var(--text)]">
                      {it.itemCode}
                    </span>
                    <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                      {itemTypeLabel(it.itemType)} · {it.baseUomCode}
                    </span>
                  </div>
                  <div className="mt-1 text-sm font-medium text-[var(--text)]">{it.name}</div>
                  {it.spec ? <div className="mt-0.5 text-[var(--text-3)]">{it.spec}</div> : null}
                  <div className="mt-2 flex items-center justify-between border-t border-[var(--separator)] pt-2">
                    <span className="tabular-nums text-[var(--text-2)]">
                      {canViewCost ? formatMoneyCents(it.unitCostCents) : t('costHidden')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setWuTarget(it.itemCode)
                        setTab('whereUsed')
                        void runWhereUsed(it.itemCode, wuDeltaPct)
                      }}
                      className="inline-flex items-center gap-1 font-medium text-[var(--primary-text)]"
                    >
                      <GitBranch className="h-3.5 w-3.5" />
                      {t('tabWhereUsed')}
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* UOM Conversions & Local Outbox */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <h3 className="mb-3 text-sm font-semibold text-[var(--text)]">
                  {t('uomsAndConversions')}
                </h3>
                <div className="mb-3 flex flex-wrap gap-1.5">
                  {uoms.map((u) => (
                    <span
                      key={u.id}
                      className="rounded-lg bg-[var(--fill)] px-2 py-1 text-xs font-medium text-[var(--text)]"
                    >
                      {u.code} · {locale === 'en' ? u.nameEn : u.nameZh}
                    </span>
                  ))}
                </div>
                <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                  {conversions.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between px-3 py-2 font-mono text-xs"
                    >
                      <span>
                        1 {c.fromUomCode} = <strong>{c.factorFraction}</strong> {c.toUomCode}
                      </span>
                      <span className="text-[11px] text-[var(--text-3)]">
                        {c.factoryId || (locale === 'en' ? 'Global' : '全局')}
                      </span>
                    </div>
                  ))}
                </div>
                {user?.canEditBom ? (
                  <form
                    onSubmit={handleAddConversion}
                    className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5"
                  >
                    <AppSelect
                      value={convFrom}
                      onValueChange={setConvFrom}
                      options={uoms.map((u) => ({ value: u.code, label: u.code }))}
                    />
                    <AppSelect
                      value={convTo}
                      onValueChange={setConvTo}
                      options={uoms.map((u) => ({ value: u.code, label: u.code }))}
                    />
                    <input
                      type="number"
                      min="1"
                      value={convNum}
                      onChange={(e) => setConvNum(e.target.value)}
                      className="bom-input tabular-nums"
                      placeholder="分子"
                    />
                    <input
                      type="number"
                      min="1"
                      value={convDen}
                      onChange={(e) => setConvDen(e.target.value)}
                      className="bom-input tabular-nums"
                      placeholder="分母"
                    />
                    <button
                      type="submit"
                      className="col-span-2 inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white bom-hover-primary sm:col-span-1"
                    >
                      {t('addConversion')}
                    </button>
                  </form>
                ) : null}
              </div>

              <div className="rounded-2xl bg-[var(--block)] p-4">
                <h3 className="mb-3 text-sm font-semibold text-[var(--text)]">
                  {t('outboxTitle')}
                </h3>
                {outbox.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[var(--text-3)]">
                    {t('noData')}
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                    {outbox.slice(0, 8).map((ev) => (
                      <div
                        key={ev.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-mono font-medium text-[var(--text)]">
                            {ev.topic}
                          </div>
                          <div className="truncate text-[11px] text-[var(--text-3)]">
                            {ev.aggregateId} · attempts {ev.attempts}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                              ev.status === 'sent'
                                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                            }`}
                          >
                            {ev.status}
                          </span>
                          {ev.status !== 'sent' && user?.isAdmin ? (
                            <button
                              type="button"
                              onClick={async () => {
                                await retryOutbox(ev.id)
                                void showToast('success', '已重试发送')
                                await loadAll()
                              }}
                              className="text-xs font-medium text-[var(--primary-text)] hover:underline"
                            >
                              {t('retry')}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </main>

      {/* Independent Suspense boundaries per lazy drawer */}
      <Suspense fallback={null}>
        <BomDetailDrawer
          open={detailOpen}
          bomId={detailBomId}
          user={user}
          refreshNonce={detailNonce}
          onClose={() => setDetailOpen(false)}
          onChanged={() => void loadAll()}
          onCopy={(summary) => {
            setCopySource(summary)
            setCreateOpen(true)
          }}
          onEditLine={(bom, line) => {
            setLineDrawerBom(bom)
            setEditingLine(line)
            setLineDrawerOpen(true)
          }}
          onExplode={(summary) => {
            setDetailOpen(false)
            setExplodeRevId(summary.id)
            setTab('explode')
            void runExplosion(summary.id)
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CreateBomDrawer
          open={createOpen}
          copySource={copySource}
          items={items}
          onClose={() => setCreateOpen(false)}
          onCreated={(created) => {
            void loadAll()
            setDetailBomId(created.revision.id)
            setDetailOpen(true)
            setDetailNonce((n) => n + 1)
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ItemImportDrawer
          open={itemDrawerOpen}
          mode={itemDrawerMode}
          canViewCost={canViewCost}
          uoms={uoms}
          onClose={() => setItemDrawerOpen(false)}
          onChanged={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <LineEditorDrawer
          open={lineDrawerOpen}
          bom={lineDrawerBom}
          editingLine={editingLine}
          items={items}
          uoms={uoms}
          onClose={() => setLineDrawerOpen(false)}
          onSaved={() => {
            setDetailNonce((n) => n + 1)
            void loadAll()
          }}
        />
      </Suspense>
    </div>
  )
}
