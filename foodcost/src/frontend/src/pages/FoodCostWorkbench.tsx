import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  ChefHat,
  Download,
  FileSpreadsheet,
  Lock,
  Plus,
  RefreshCw,
  Scale,
  Search,
  SlidersHorizontal,
  TrendingUp,
  Upload,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { CountBadge, OrderKindPill, StatusPill } from '@/components/FcBadges'
import type { PeriodOpAction } from '@/components/PeriodOpsDrawer'
import { api } from '@/lib/api'
import { confirmAction, showToast, useHostPlatform } from '@/lib/dootask'
import { formatMoney, formatQty, formatRateBps, useT } from '@/lib/i18n'
import type {
  AuditEventItem,
  CostPeriodItem,
  DishMappingItem,
  IngredientItem,
  KnownUseItem,
  MetricsResponse,
  PeriodSnapshotsResponse,
  RecipeItem,
  SalesRowItem,
  SimulationResponse,
  SiteItem,
  VarianceItem,
  VariancePreviewResponse,
} from '@/lib/types'

const RecipeDrawer = lazy(() => import('@/components/RecipeDrawer'))
const IngredientDrawer = lazy(() => import('@/components/IngredientDrawer'))
const SalesImportDrawer = lazy(() => import('@/components/SalesImportDrawer'))
const PeriodOpsDrawer = lazy(() => import('@/components/PeriodOpsDrawer'))

type TabKey = 'recipes' | 'pricing' | 'sales' | 'variance' | 'closing'

export default function FoodCostWorkbench() {
  const t = useT()
  const { status: hostStatus } = useHostPlatform()
  const [tab, setTab] = useState<TabKey>('recipes')
  const [recipeSubView, setRecipeSubView] = useState<'recipes' | 'ingredients'>('recipes')

  const [sites, setSites] = useState<SiteItem[]>([])
  const [selectedSiteId, setSelectedSiteId] = useState<string>('site_hz_shanhai')
  const [periods, setPeriods] = useState<CostPeriodItem[]>([])
  const [selectedPeriodId, setSelectedPeriodId] = useState<string>('period_2027_03_hz')

  const [recipes, setRecipes] = useState<RecipeItem[]>([])
  const [ingredients, setIngredients] = useState<IngredientItem[]>([])
  const [sales, setSales] = useState<SalesRowItem[]>([])
  const [mappings, setMappings] = useState<DishMappingItem[]>([])
  const [varianceData, setVarianceData] = useState<VariancePreviewResponse | null>(null)
  const [knownUses, setKnownUses] = useState<KnownUseItem[]>([])
  const [metrics, setMetrics] = useState<MetricsResponse | null>(null)
  const [snapshots, setSnapshots] = useState<PeriodSnapshotsResponse | null>(null)
  const [auditEvents, setAuditEvents] = useState<AuditEventItem[]>([])

  const [searchQuery, setSearchQuery] = useState('')
  const [recipeStatusFilter, setRecipeStatusFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loadError, setLoadError] = useState('')
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  // Simulator state
  const [simRecipeId, setSimRecipeId] = useState('rv_dc001_v1')
  const [simMenuPriceYuan, setSimMenuPriceYuan] = useState('22.00')
  const [simIngId, setSimIngId] = useState('ing_chicken')
  const [simIngPriceYuan, setSimIngPriceYuan] = useState('24.00')
  const [simIngUnit, setSimIngUnit] = useState('kg')
  const [simYieldPct, setSimYieldPct] = useState('80')
  const [simResult, setSimResult] = useState<SimulationResponse | null>(null)
  const [simBusy, setSimBusy] = useState(false)

  // Independent drawer states
  const [recipeDrawer, setRecipeDrawer] = useState<{
    open: boolean
    mode: 'detail' | 'create'
    recipe: RecipeItem | null
  }>({ open: false, mode: 'create', recipe: null })

  const [ingDrawer, setIngDrawer] = useState<{
    open: boolean
    ingredient: IngredientItem | null
  }>({ open: false, ingredient: null })

  const [salesDrawer, setSalesDrawer] = useState<{
    open: boolean
    mode: 'import' | 'mapping'
    initialSourceCode: string
  }>({ open: false, mode: 'import', initialSourceCode: '' })

  const [periodOpDrawer, setPeriodOpDrawer] = useState<{
    open: boolean
    action: PeriodOpAction
    variance: VarianceItem | null
  }>({ open: false, action: 'stock', variance: null })

  const activePeriod = useMemo(
    () => periods.find((p) => p.id === selectedPeriodId) ?? periods[0] ?? null,
    [periods, selectedPeriodId],
  )

  const subrecipes = useMemo(
    () => recipes.filter((r) => r.is_subrecipe),
    [recipes],
  )

  const loadAll = useCallback(
    async (opts?: { siteId?: string; periodId?: string }) => {
      if (!hasLoaded) setLoading(true)
      setLoadError('')
      try {
        const [siteRes, periodRes] = await Promise.all([
          api.listSites(),
          api.listPeriods(),
        ])
        const siteList = siteRes.items ?? []
        const periodList = periodRes.items ?? []
        setSites(siteList)
        setPeriods(periodList)

        const effSite =
          opts?.siteId ??
          (siteList.some((s) => s.id === selectedSiteId)
            ? selectedSiteId
            : siteList[0]?.id ?? '')
        if (effSite && effSite !== selectedSiteId) {
          setSelectedSiteId(effSite)
        }

        const sitePeriods = periodList.filter((p) => p.site_id === effSite)
        const effPeriod =
          opts?.periodId ??
          (sitePeriods.some((p) => p.id === selectedPeriodId)
            ? selectedPeriodId
            : sitePeriods[0]?.id ?? periodList[0]?.id ?? '')
        if (effPeriod && effPeriod !== selectedPeriodId) {
          setSelectedPeriodId(effPeriod)
        }

        const [recRes, ingRes, salesRes, mapRes, metRes, audRes] = await Promise.all([
          api.listRecipes({
            site_id: effSite,
            period_id: effPeriod,
          }),
          api.listIngredients({ period_id: effPeriod }),
          api.listSales({ site_id: effSite }),
          api.listDishMappings(),
          api.getMetrics(),
          api.listAuditEvents(25),
        ])
        setRecipes(recRes.items ?? [])
        setIngredients(ingRes.items ?? [])
        setSales(salesRes.items ?? [])
        setMappings(mapRes.items ?? [])
        setMetrics(metRes)
        setAuditEvents(audRes.items ?? [])

        if (effPeriod) {
          const [varRes, kuRes, snapRes] = await Promise.all([
            api.calculatePeriodVariance(effPeriod, false),
            api.listKnownUses(effPeriod),
            api.getPeriodSnapshots(effPeriod),
          ])
          setVarianceData(varRes)
          setKnownUses(kuRes.items ?? [])
          setSnapshots(snapRes)
        }
        setHasLoaded(true)
      } catch (err) {
        setLoadError((err as Error).message || 'Failed to load data')
      } finally {
        setLoading(false)
      }
    },
    [hasLoaded, selectedSiteId, selectedPeriodId],
  )

  useEffect(() => {
    if (hostStatus === 'loading') return
    void loadAll()
  }, [hostStatus, loadAll])

  // Bare '/' focuses search when not typing in an input (never intercepts Cmd/Ctrl+K)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (document.activeElement?.tagName ?? '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return
      if (searchInputRef.current) {
        e.preventDefault()
        searchInputRef.current.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const filteredRecipes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return recipes.filter((r) => {
      if (recipeStatusFilter !== 'all' && r.status !== recipeStatusFilter) return false
      if (!q) return true
      return (
        r.dish_code.toLowerCase().includes(q) ||
        r.dish_name.toLowerCase().includes(q) ||
        r.notes.toLowerCase().includes(q)
      )
    })
  }, [recipes, searchQuery, recipeStatusFilter])

  const filteredIngredients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return ingredients.filter((i) => {
      if (!q) return true
      return (
        i.code.toLowerCase().includes(q) ||
        i.name.toLowerCase().includes(q) ||
        i.brand_spec.toLowerCase().includes(q)
      )
    })
  }, [ingredients, searchQuery])

  const sitePeriods = useMemo(
    () => periods.filter((p) => p.site_id === selectedSiteId),
    [periods, selectedSiteId],
  )

  const blockedSalesCount = useMemo(
    () => sales.filter((s) => s.status === 'blocked').length,
    [sales],
  )

  async function runSimulation() {
    if (!simRecipeId) return
    setSimBusy(true)
    try {
      const res = await api.simulateCost({
        recipe_version_id: simRecipeId,
        period_id: selectedPeriodId,
        menu_price_minor: Math.round((Number(simMenuPriceYuan) || 0) * 100),
        price_overrides: simIngId
          ? [
              {
                ingredient_id: simIngId,
                unit_price_minor: Math.round((Number(simIngPriceYuan) || 0) * 100),
                unit: simIngUnit,
              },
            ]
          : [],
        yield_overrides:
          simIngId && Number(simYieldPct) > 0
            ? [{ ingredient_id: simIngId, yield_pct: Number(simYieldPct) }]
            : [],
      })
      setSimResult(res)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSimBusy(false)
    }
  }

  async function handleSubmitPeriodReview() {
    if (!activePeriod) return
    const ok = await confirmAction({
      title: t('提交期间结账复核', 'Submit Period for Closing Review'),
      content: t(
        `确认将「${activePeriod.name}」提交独立复核人进行结账核验？`,
        `Submit ${activePeriod.name} for independent closing review?`,
      ),
    })
    if (!ok) return
    try {
      await api.submitPeriodReview(activePeriod.id, activePeriod.version)
      await showToast('success', t('期间已提交待核验（reviewing）', 'Period submitted for review'))
      await loadAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleClosePeriod(decision: 'close' | 'return', disclose = false) {
    if (!activePeriod) return
    const ok = await confirmAction({
      title:
        decision === 'close'
          ? t('确认结账并冻结期间快照', 'Confirm Period Close & Freeze Snapshots')
          : t('退回对账中', 'Return Period to Reconciling'),
      content:
        decision === 'close'
          ? t(
              `结账后「${activePeriod.name}」将永久冻结标准成本卡与差异快照，不可覆盖修改；后续补录须走调整期。确认执行？`,
              `Closing ${activePeriod.name} permanently freezes cost cards and variance snapshots. Post-close changes require an adjustment period.`,
            )
          : t('退回后成本员可继续补充盘点与差异核对。', 'Return period so accountant can continue reconciliation.'),
      okType: decision === 'close' ? 'primary' : 'warning',
    })
    if (!ok) return
    try {
      await api.closePeriod(activePeriod.id, {
        decision,
        expected_version: activePeriod.version,
        disclose_exceptions: disclose,
        exception_note: disclose ? t('带例外披露结账', 'Closed with disclosed exceptions') : '',
      })
      await showToast(
        'success',
        decision === 'close'
          ? t('期间已结账并冻结正式成本快照', 'Period closed and snapshots frozen')
          : t('已退回对账中（reconciling）', 'Returned to reconciling'),
      )
      await loadAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleExportCsv(kind: 'variance_report' | 'cost_cards') {
    if (!selectedPeriodId) return
    try {
      const res = await api.createExport(kind, selectedPeriodId)
      const blob = new Blob([res.csv_content], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = res.filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      await showToast('success', t(`已导出 ${res.filename}`, `Exported ${res.filename}`))
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const tabs: Array<{ key: TabKey; label: string; badge?: number; tone?: 'danger' | 'warning' }> = [
    { key: 'recipes', label: t('菜谱成本', 'Recipes') },
    { key: 'pricing', label: t('价格与试算', 'Pricing') },
    {
      key: 'sales',
      label: t('销售映射', 'Sales'),
      badge: blockedSalesCount > 0 ? blockedSalesCount : undefined,
      tone: 'danger',
    },
    {
      key: 'variance',
      label: t('耗用差异', 'Variance'),
      badge:
        (varianceData?.unreviewed_variance_count ?? 0) > 0
          ? varianceData?.unreviewed_variance_count
          : undefined,
      tone: 'warning',
    },
    { key: 'closing', label: t('结账报表', 'Closing') },
  ]

  const primaryAction = () => {
    if (tab === 'recipes') {
      if (recipeSubView === 'ingredients') {
        setIngDrawer({ open: true, ingredient: null })
      } else {
        setRecipeDrawer({ open: true, mode: 'create', recipe: null })
      }
    } else if (tab === 'sales') {
      setSalesDrawer({ open: true, mode: 'import', initialSourceCode: '' })
    } else if (tab === 'variance') {
      setPeriodOpDrawer({ open: true, action: 'known_use', variance: null })
    } else if (tab === 'closing') {
      setPeriodOpDrawer({ open: true, action: 'open_period', variance: null })
    } else {
      void runSimulation()
    }
  }

  const primaryLabel =
    tab === 'recipes'
      ? recipeSubView === 'ingredients'
        ? t('新建原料', 'New Ingredient')
        : t('新建菜谱', 'New Recipe')
      : tab === 'sales'
        ? t('导入销售', 'Import Sales')
        : tab === 'variance'
          ? t('登记报损/员工餐', 'Record Use')
          : tab === 'closing'
            ? t('开启新期间', 'Open Period')
            : t('立即试算', 'Simulate')

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-transparent text-[var(--text)]">
      {/* Top Header */}
      <header className="fc-app-header">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white select-none"
            style={{ backgroundColor: '#2D8A56' }}
          >
            <ChefHat className="h-4 w-4" />
          </div>
          <span className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
            {t('餐饮成本', 'Food Cost')}
          </span>

          {/* Desktop Segmented Tabs: concentric rounded-[12px] p-0.5 + rounded-[10px] h-[28px] */}
          <nav
            aria-label="Primary"
            className="ml-2 hidden md:inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none"
          >
            {tabs.map((item) => {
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
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  <span className="leading-none">{item.label}</span>
                  {item.badge ? <CountBadge count={item.badge} tone={item.tone} /> : null}
                </button>
              )
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAll()}
            aria-label={t('刷新', 'Refresh')}
            className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] items-center justify-center rounded-full bg-[var(--block)] text-[var(--text-2)] fc-hover-block hover:text-[var(--text)] transition-colors"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={primaryAction}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white fc-hover-primary transition-colors whitespace-nowrap select-none"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="leading-none">{primaryLabel}</span>
          </button>
        </div>
      </header>

      {/* Mobile Primary Tabs */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="fc-no-scrollbar flex items-center gap-1 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          {tabs.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] shrink-0 items-center gap-1 rounded-[10px] px-2.5 text-xs font-medium leading-none whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <span className="leading-none">{item.label}</span>
                {item.badge ? <CountBadge count={item.badge} tone={item.tone} /> : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Scrollable Content */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        <div className="space-y-4">
          {/* Context Filter Bar (Store + Period) */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <AppSelect
                variant="pill"
                value={selectedSiteId}
                onValueChange={(nextSite) => {
                  setSelectedSiteId(nextSite)
                  const firstP = periods.find((p) => p.site_id === nextSite)?.id ?? ''
                  setSelectedPeriodId(firstP)
                  void loadAll({ siteId: nextSite, periodId: firstP })
                }}
                options={sites.map((s) => ({
                  value: s.id,
                  label: `${s.name} (${s.currency})`,
                }))}
                placeholder={t('选择门店', 'Select Store')}
              />
              <AppSelect
                variant="pill"
                value={selectedPeriodId}
                onValueChange={(nextPeriod) => {
                  setSelectedPeriodId(nextPeriod)
                  void loadAll({ siteId: selectedSiteId, periodId: nextPeriod })
                }}
                options={sitePeriods.map((p) => ({
                  value: p.id,
                  label: p.name,
                }))}
                placeholder={t('选择核算期间', 'Select Period')}
              />
              {activePeriod ? <StatusPill status={activePeriod.status} /> : null}
            </div>
            <div className="text-xs text-[var(--text-3)]">
              {t(
                '经营成本分析口径：不扣减仓库库存、不含房租人工',
                'Managerial food cost only — does not deduct warehouse stock or include rent/labor',
              )}
            </div>
          </div>

          {loadError ? (
            <div className="flex items-center justify-between rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-xs text-[var(--danger-text)]">
              <span>{loadError}</span>
              <button
                type="button"
                onClick={() => void loadAll()}
                className="rounded-lg bg-[var(--block)] px-3 py-1 font-medium text-[var(--text)]"
              >
                {t('重试', 'Retry')}
              </button>
            </div>
          ) : null}

          {/* TAB 1: RECIPES & INGREDIENTS */}
          {tab === 'recipes' ? (
            <div className="space-y-4">
              {/* KPI Strip */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="fc-card-hover rounded-2xl bg-[var(--block)] p-4">
                  <div className="text-xs text-[var(--text-3)]">
                    {t('生效菜谱 / 原料数', 'Active Recipes / Ingredients')}
                  </div>
                  <div className="mt-1.5 text-xl font-semibold tabular-nums">
                    {recipes.filter((r) => !r.is_subrecipe && r.status === 'active').length}
                    <span className="mx-1 text-sm font-normal text-[var(--text-3)]">/</span>
                    {ingredients.length}
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--text-3)]">
                    {t('含半成品递归展开与防环校验', 'With bounded subrecipe recursion')}
                  </div>
                </div>
                <div className="fc-card-hover rounded-2xl bg-[var(--block)] p-4">
                  <div className="text-xs text-[var(--text-3)]">
                    {t('当期理论食材成本', 'Period Theory Cost')}
                  </div>
                  <div className="mt-1.5 text-xl font-semibold tabular-nums">
                    {formatMoney(varianceData?.total_theory_cost_minor)}
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--text-3)]">
                    {t('按已出餐销量冻结菜谱版展开', 'Expanded from frozen recipe versions')}
                  </div>
                </div>
                <div className="fc-card-hover rounded-2xl bg-[var(--block)] p-4">
                  <div className="text-xs text-[var(--text-3)]">
                    {t('当期实际耗用成本', 'Period Actual Usage')}
                  </div>
                  <div className="mt-1.5 text-xl font-semibold tabular-nums">
                    {formatMoney(varianceData?.total_actual_cost_minor)}
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--text-3)]">
                    {t('已知报损/员工餐', 'Known uses')}:{' '}
                    {formatMoney(varianceData?.total_known_cost_minor)}
                  </div>
                </div>
                <div className="fc-card-hover rounded-2xl bg-[var(--block)] p-4">
                  <div className="text-xs text-[var(--text-3)]">
                    {t('未解释差异金额', 'Unexplained Variance')}
                  </div>
                  <div
                    className={`mt-1.5 text-xl font-semibold tabular-nums ${
                      (varianceData?.total_unexplained_cost_minor ?? 0) !== 0
                        ? 'text-[var(--danger-text)]'
                        : 'text-[var(--primary-text)]'
                    }`}
                  >
                    {formatMoney(varianceData?.total_unexplained_cost_minor)}
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--text-3)]">
                    {t('实耗 − 理论 − 已知用途（保留负差异）', 'Actual - Theory - Known')}
                  </div>
                </div>
              </div>

              {/* Sub-view switcher + Search */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
                  <button
                    type="button"
                    onClick={() => setRecipeSubView('recipes')}
                    className={`inline-flex h-[28px] items-center rounded-[10px] px-3 text-xs font-medium leading-none ${
                      recipeSubView === 'recipes'
                        ? 'bg-[var(--segment)] text-[var(--text)]'
                        : 'text-[var(--text-2)]'
                    }`}
                  >
                    {t('菜谱与半成品成本卡', 'Recipe Cost Cards')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRecipeSubView('ingredients')}
                    className={`inline-flex h-[28px] items-center rounded-[10px] px-3 text-xs font-medium leading-none ${
                      recipeSubView === 'ingredients'
                        ? 'bg-[var(--segment)] text-[var(--text)]'
                        : 'text-[var(--text-2)]'
                    }`}
                  >
                    {t('原料、单位换算与净料率', 'Ingredients & Yields')}
                  </button>
                </div>

                <div className="flex flex-1 flex-wrap items-center justify-end gap-2 sm:flex-initial">
                  <div className="relative min-w-[180px] flex-1 sm:w-56 sm:flex-initial">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                    <input
                      ref={searchInputRef}
                      className="fc-input with-icon"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t('搜索编码/名称（按 / 聚焦）', 'Search code/name (press /)')}
                    />
                  </div>
                  {recipeSubView === 'recipes' ? (
                    <AppSelect
                      variant="pill"
                      value={recipeStatusFilter}
                      onValueChange={setRecipeStatusFilter}
                      options={[
                        { value: 'all', label: t('全部状态', 'All Status') },
                        { value: 'active', label: t('生效中', 'Active') },
                        { value: 'draft', label: t('草稿', 'Draft') },
                        { value: 'reviewing', label: t('待复核', 'Reviewing') },
                        { value: 'approved', label: t('已批准', 'Approved') },
                        { value: 'superseded', label: t('历史版', 'Superseded') },
                      ]}
                    />
                  ) : null}
                </div>
              </div>

              {/* Recipes Table / Cards */}
              {recipeSubView === 'recipes' ? (
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  {loading && !hasLoaded ? (
                    <div className="p-6 text-center text-xs text-[var(--text-3)]">
                      {t('加载中...', 'Loading...')}
                    </div>
                  ) : filteredRecipes.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[var(--text-3)]">
                      {t('暂无匹配菜谱版本', 'No matching recipe versions')}
                    </div>
                  ) : (
                    <>
                      <div className="hidden min-w-0 overflow-x-auto md:block">
                        <table className="w-full text-left text-[13px]">
                          <thead>
                            <tr className="border-b border-[var(--separator)] text-xs text-[var(--text-3)]">
                              <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                                {t('菜品 / 半成品', 'Dish / Subrecipe')}
                              </th>
                              <th className="px-3 py-3 font-medium whitespace-nowrap">
                                {t('版本与生效期', 'Version & Window')}
                              </th>
                              <th className="px-3 py-3 font-medium whitespace-nowrap">
                                {t('状态', 'Status')}
                              </th>
                              <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                                {t('食材标准成本', 'Food Cost')}
                              </th>
                              <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                                {t('包装/变量', 'Packaging')}
                              </th>
                              <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                                {t('参考售价', 'Menu Price')}
                              </th>
                              <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">
                                {t('标准食材成本率', 'Food Cost Rate')}
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--separator)]">
                            {filteredRecipes.map((r) => (
                              <tr
                                key={r.id}
                                onClick={() =>
                                  setRecipeDrawer({ open: true, mode: 'detail', recipe: r })
                                }
                                className="cursor-pointer fc-hover-block transition-colors"
                              >
                                <td className="py-3 pl-4 pr-3">
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono text-xs text-[var(--text-3)]">
                                      {r.dish_code}
                                    </span>
                                    <span className="font-medium text-[var(--text)]">
                                      {r.dish_name}
                                    </span>
                                    {r.is_subrecipe ? (
                                      <span className="rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--info-text)]">
                                        {t('半成品', 'Subrecipe')}
                                      </span>
                                    ) : null}
                                  </div>
                                  <div className="mt-0.5 text-xs text-[var(--text-3)]">
                                    {r.cost_card.leaves.length} {t('项展开原料', 'expanded leaves')}
                                    {r.notes ? ` · ${r.notes}` : ''}
                                  </div>
                                </td>
                                <td className="px-3 py-3 text-xs text-[var(--text-2)] whitespace-nowrap tabular-nums">
                                  v{r.version_no} · {r.effective_from || '—'}
                                  {r.effective_to ? ` ~ ${r.effective_to}` : ''}
                                </td>
                                <td className="px-3 py-3 whitespace-nowrap">
                                  <StatusPill status={r.status} />
                                </td>
                                <td className="px-3 py-3 text-right font-medium tabular-nums whitespace-nowrap">
                                  {r.cost_card.cost_known
                                    ? formatMoney(r.cost_card.food_cost_minor)
                                    : t('未知', 'Unknown')}
                                </td>
                                <td className="px-3 py-3 text-right text-[var(--text-2)] tabular-nums whitespace-nowrap">
                                  {r.cost_card.cost_known
                                    ? formatMoney(r.cost_card.packaging_cost_minor)
                                    : '—'}
                                </td>
                                <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                                  {r.menu_price_minor > 0 ? formatMoney(r.menu_price_minor) : '—'}
                                </td>
                                <td className="py-3 pl-3 pr-4 text-right font-semibold text-[var(--primary-text)] tabular-nums whitespace-nowrap">
                                  {r.cost_card.food_cost_rate_display}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Mobile Cards */}
                      <div className="divide-y divide-[var(--separator)] md:hidden">
                        {filteredRecipes.map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() =>
                              setRecipeDrawer({ open: true, mode: 'detail', recipe: r })
                            }
                            className="block w-full px-4 py-3.5 text-left"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0 font-medium text-[var(--text)] truncate">
                                {r.dish_code} {r.dish_name}
                              </div>
                              <StatusPill status={r.status} />
                            </div>
                            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-2)] tabular-nums">
                              <span>
                                {t('食材', 'Food')}:{' '}
                                <b>
                                  {r.cost_card.cost_known
                                    ? formatMoney(r.cost_card.food_cost_minor)
                                    : t('未知', 'Unknown')}
                                </b>
                              </span>
                              <span>
                                {t('售价', 'Price')}:{' '}
                                {r.menu_price_minor > 0 ? formatMoney(r.menu_price_minor) : '—'}
                              </span>
                              <span className="font-semibold text-[var(--primary-text)]">
                                {t('成本率', 'Rate')}: {r.cost_card.food_cost_rate_display}
                              </span>
                            </div>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              ) : (
                /* Ingredients & Yield Table */
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="hidden min-w-0 overflow-x-auto md:block">
                    <table className="w-full text-left text-[13px]">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-xs text-[var(--text-3)]">
                          <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                            {t('原料编码与名称', 'Ingredient')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('采购 / 基础单位', 'Purchase / Base')}
                          </th>
                          <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                            {t('现行净料率', 'Net Yield')}
                          </th>
                          <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                            {t('期间加权均价', 'Weighted Avg')}
                          </th>
                          <th className="py-3 pl-3 pr-4 font-medium whitespace-nowrap">
                            {t('专属换算 / 密度', 'Custom Conversions')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {filteredIngredients.map((ing) => (
                          <tr
                            key={ing.id}
                            onClick={() => setIngDrawer({ open: true, ingredient: ing })}
                            className="cursor-pointer fc-hover-block transition-colors"
                          >
                            <td className="py-3 pl-4 pr-3">
                              <div className="font-medium text-[var(--text)]">
                                <span className="mr-2 font-mono text-xs text-[var(--text-3)]">
                                  {ing.code}
                                </span>
                                {ing.name}
                              </div>
                              <div className="mt-0.5 text-xs text-[var(--text-3)]">
                                {ing.brand_spec || ing.cost_category}
                              </div>
                            </td>
                            <td className="px-3 py-3 text-xs text-[var(--text-2)] whitespace-nowrap">
                              {ing.purchase_unit} → <b>{ing.base_unit}</b>
                            </td>
                            <td className="px-3 py-3 text-right font-medium tabular-nums whitespace-nowrap">
                              {ing.effective_yield_pct}%
                            </td>
                            <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                              {ing.price_known ? (
                                <span className="font-medium">
                                  {formatMoney(ing.unit_price_display_minor)}/
                                  {ing.unit_price_display_unit}
                                </span>
                              ) : (
                                <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                                  {t('未知(缺价)', 'Unknown')}
                                </span>
                              )}
                            </td>
                            <td className="py-3 pl-3 pr-4 text-xs text-[var(--text-2)]">
                              {ing.conversions.length > 0
                                ? ing.conversions
                                    .map((c) => `${c.denominator}${c.from_unit}=${c.numerator}${c.to_unit}`)
                                    .join('；')
                                : t('无（跨量纲阻断）', 'None (cross-dim blocked)')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="divide-y divide-[var(--separator)] md:hidden">
                    {filteredIngredients.map((ing) => (
                      <button
                        key={ing.id}
                        type="button"
                        onClick={() => setIngDrawer({ open: true, ingredient: ing })}
                        className="block w-full px-4 py-3 text-left"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-medium">
                            {ing.code} {ing.name}
                          </span>
                          <span className="text-xs font-semibold tabular-nums">
                            {ing.effective_yield_pct}%
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-[var(--text-2)]">
                          <span>
                            {ing.purchase_unit} → {ing.base_unit}
                          </span>
                          <span>
                            {ing.price_known
                              ? `${formatMoney(ing.unit_price_display_minor)}/${ing.unit_price_display_unit}`
                              : t('缺价未知', 'Price Unknown')}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : null}

          {/* TAB 2: PRICING & WHAT-IF SIMULATOR */}
          {tab === 'pricing' ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="space-y-4 rounded-2xl bg-[var(--block)] p-5 lg:col-span-5">
                <div className="flex items-center gap-2">
                  <Calculator className="h-4 w-4 text-[var(--primary-text)]" />
                  <h2 className="text-sm font-semibold">
                    {t('毛利与涨价/净料率敏感性试算（不落正式账）', 'What-If Cost & Margin Simulator')}
                  </h2>
                </div>
                <div className="space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                      {t('选择试算菜谱', 'Recipe to Simulate')}
                    </label>
                    <AppSelect
                      value={simRecipeId}
                      onValueChange={(v) => {
                        setSimRecipeId(v)
                        const rec = recipes.find((x) => x.id === v)
                        if (rec && rec.menu_price_minor > 0) {
                          setSimMenuPriceYuan((rec.menu_price_minor / 100).toFixed(2))
                        }
                      }}
                      options={recipes
                        .filter((r) => !r.is_subrecipe)
                        .map((r) => ({
                          value: r.id,
                          label: `${r.dish_code} ${r.dish_name} (v${r.version_no})`,
                        }))}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                      {t('假设参考售价（元）', 'Simulated Menu Price (CNY)')}
                    </label>
                    <input
                      className="fc-input"
                      type="number"
                      step="0.5"
                      value={simMenuPriceYuan}
                      onChange={(e) => setSimMenuPriceYuan(e.target.value)}
                    />
                  </div>
                  <div className="border-t border-[var(--separator)] pt-3">
                    <div className="mb-2 text-xs font-medium text-[var(--text-2)]">
                      {t('原料价格与出成率假设覆盖', 'Ingredient Price & Yield Override')}
                    </div>
                    <div className="space-y-2">
                      <AppSelect
                        value={simIngId}
                        onValueChange={setSimIngId}
                        options={ingredients.map((i) => ({
                          value: i.id,
                          label: `${i.code} ${i.name}`,
                        }))}
                      />
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                            {t('模拟单价(元)', 'Unit Price')}
                          </label>
                          <input
                            className="fc-input"
                            type="number"
                            step="0.5"
                            value={simIngPriceYuan}
                            onChange={(e) => setSimIngPriceYuan(e.target.value)}
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                            {t('计价单位', 'Unit')}
                          </label>
                          <AppSelect
                            value={simIngUnit}
                            onValueChange={setSimIngUnit}
                            options={[
                              { value: 'kg', label: 'kg' },
                              { value: 'g', label: 'g' },
                              { value: 'l', label: 'L' },
                              { value: 'pcs', label: 'pcs' },
                            ]}
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                            {t('模拟净料率%', 'Yield %')}
                          </label>
                          <input
                            className="fc-input"
                            type="number"
                            step="1"
                            value={simYieldPct}
                            onChange={(e) => setSimYieldPct(e.target.value)}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={simBusy}
                    onClick={() => void runSimulation()}
                    className="h-10 md:h-8 w-full rounded-lg bg-[var(--brand)] text-xs font-medium text-white fc-hover-primary disabled:opacity-50"
                  >
                    {simBusy ? t('计算中...', 'Simulating...') : t('运行敏感性试算', 'Run Simulation')}
                  </button>
                </div>
              </div>

              <div className="space-y-4 rounded-2xl bg-[var(--block)] p-5 lg:col-span-7">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <SlidersHorizontal className="h-4 w-4 text-[var(--primary-text)]" />
                    <h2 className="text-sm font-semibold">
                      {t('基准 vs 试算对照', 'Baseline vs Simulated Comparison')}
                    </h2>
                  </div>
                  <span className="rounded-full bg-[var(--info-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--info-text)]">
                    {t('仅试算预览 · 不修改账本', 'Read-only Preview')}
                  </span>
                </div>

                {simResult ? (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                        <div className="text-[11px] text-[var(--text-3)]">
                          {t('食材成本变化', 'Food Cost Delta')}
                        </div>
                        <div className="mt-1 text-base font-semibold tabular-nums">
                          {formatMoney(simResult.baseline.food_cost_minor)} →{' '}
                          {formatMoney(simResult.simulated.food_cost_minor)}
                        </div>
                        <div className="mt-0.5 text-xs text-[var(--text-2)] tabular-nums">
                          Δ {formatMoney(simResult.delta_food_cost_minor)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                        <div className="text-[11px] text-[var(--text-3)]">
                          {t('包装/其他变量', 'Packaging / Var')}
                        </div>
                        <div className="mt-1 text-base font-semibold tabular-nums">
                          {formatMoney(simResult.simulated.packaging_cost_minor)}
                        </div>
                        <div className="mt-0.5 text-xs text-[var(--text-3)]">
                          {t('与食材成本分列', 'Separated from food cost')}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                        <div className="text-[11px] text-[var(--text-3)]">
                          {t('标准食材成本率', 'Standard Food Cost Rate')}
                        </div>
                        <div className="mt-1 text-base font-semibold text-[var(--primary-text)] tabular-nums">
                          {simResult.baseline.food_cost_rate_display} →{' '}
                          {simResult.simulated.food_cost_rate_display}
                        </div>
                        <div className="mt-0.5 text-xs text-[var(--text-2)] tabular-nums">
                          {simResult.delta_rate_bps !== null
                            ? `${simResult.delta_rate_bps >= 0 ? '+' : ''}${(simResult.delta_rate_bps / 100).toFixed(2)} pp`
                            : '—'}
                        </div>
                      </div>
                    </div>
                    <p className="text-xs text-[var(--text-3)]">
                      {t(
                        '提示：试算结果仅反映食材及包装等变动成本对标准成本率的影响，不代表扣除房租、人工后的门店净利润。',
                        'Note: Shows standard food & variable cost impact only; does not represent net profit after rent/labor.',
                      )}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl bg-[var(--block-2)] p-6 text-center text-xs text-[var(--text-3)]">
                    {t(
                      '调整左侧售价、原料单价或净料率后点击「运行敏感性试算」查看即时影响。',
                      'Adjust menu price, ingredient price, or yield on the left and run simulation.',
                    )}
                  </div>
                )}

                <div className="border-t border-[var(--separator)] pt-4">
                  <h3 className="mb-2 text-xs font-semibold text-[var(--text)]">
                    {t('当期加权均价快照（调出不进入加权分母，缺价标未知）', 'Period Weighted Average Prices')}
                  </h3>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {ingredients.map((ing) => (
                      <div
                        key={ing.id}
                        className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                      >
                        <span className="truncate font-medium">
                          {ing.code} {ing.name}
                        </span>
                        <span className="ml-2 shrink-0 tabular-nums">
                          {ing.price_known ? (
                            <b>
                              {formatMoney(ing.unit_price_display_minor)}/
                              {ing.unit_price_display_unit}
                            </b>
                          ) : (
                            <span className="text-[var(--warning-text)]">
                              {t('未知(缺价)', 'Unknown')}
                            </span>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {/* TAB 3: SALES & DISH MAPPINGS */}
          {tab === 'sales' ? (
            <div className="space-y-4">
              {blockedSalesCount > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-xs text-[var(--danger-text)]">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>
                      {t(
                        `当前存在 ${blockedSalesCount} 条未知菜码被标记为「待映射阻断（blocked）」，不可视作零销售且会阻断期间完整结账。`,
                        `${blockedSalesCount} sales rows have unknown dish codes (blocked) and will block full period close.`,
                      )}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setSalesDrawer({
                        open: true,
                        mode: 'mapping',
                        initialSourceCode:
                          sales.find((s) => s.status === 'blocked')?.source_dish_code ?? '',
                      })
                    }
                    className="rounded-lg bg-[var(--block)] px-3 py-1 font-medium text-[var(--text)]"
                  >
                    {t('立即配置映射', 'Map Code Now')}
                  </button>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">
                  {t('POS 销售流水与菜谱版本冻结', 'POS Sales & Frozen Recipe Versions')}
                </h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setSalesDrawer({ open: true, mode: 'mapping', initialSourceCode: '' })
                    }
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] fc-hover-block"
                  >
                    {t('配置菜码映射', 'Configure Mapping')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSalesDrawer({ open: true, mode: 'import', initialSourceCode: '' })
                    }
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {t('导入 POS CSV', 'Import POS CSV')}
                  </button>
                </div>
              </div>

              <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                <div className="hidden min-w-0 overflow-x-auto md:block">
                  <table className="w-full text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-[var(--separator)] text-xs text-[var(--text-3)]">
                        <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                          {t('业务日期 / 来源键', 'Date / Source Key')}
                        </th>
                        <th className="px-3 py-3 font-medium whitespace-nowrap">
                          {t('POS 菜码 → 标准菜谱', 'POS Code → Dish')}
                        </th>
                        <th className="px-3 py-3 font-medium whitespace-nowrap">
                          {t('订单语义', 'Order Kind')}
                        </th>
                        <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                          {t('销量 / 已出餐量', 'Sold / Prepared')}
                        </th>
                        <th className="py-3 pl-3 pr-4 font-medium whitespace-nowrap">
                          {t('状态', 'Status')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--separator)]">
                      {sales.map((s) => (
                        <tr key={s.id} className="fc-hover-block">
                          <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                            <div className="font-medium tabular-nums">{s.business_date}</div>
                            <div className="font-mono text-[11px] text-[var(--text-3)]">
                              {s.source_key}
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <div className="font-medium">
                              {s.source_dish_code} {s.source_dish_name}
                            </div>
                            <div className="text-xs text-[var(--text-3)]">
                              {s.dish_code ? `→ ${s.dish_code} (${s.recipe_version_id})` : s.block_reason}
                            </div>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            <OrderKindPill kind={s.order_kind} />
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                            {s.quantity} / <b>{s.prepared_quantity}</b>
                          </td>
                          <td className="py-3 pl-3 pr-4 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <StatusPill status={s.status} />
                              {s.status === 'blocked' ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSalesDrawer({
                                      open: true,
                                      mode: 'mapping',
                                      initialSourceCode: s.source_dish_code,
                                    })
                                  }
                                  className="text-xs font-medium text-[var(--link)] hover:underline"
                                >
                                  {t('映射', 'Map')}
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="divide-y divide-[var(--separator)] md:hidden">
                  {sales.map((s) => (
                    <div key={s.id} className="px-4 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">
                          {s.source_dish_code} {s.source_dish_name}
                        </span>
                        <StatusPill status={s.status} />
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                        <OrderKindPill kind={s.order_kind} />
                        <span className="tabular-nums">
                          {s.business_date} · {t('出餐', 'Prep')} {s.prepared_quantity}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl bg-[var(--block)] p-4">
                <h3 className="mb-2.5 text-xs font-semibold text-[var(--text)]">
                  {t('已生效 POS 菜品编码映射表', 'Active POS Dish Mappings')}
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {mappings.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-medium">{m.source_code}</div>
                        <div className="truncate text-[11px] text-[var(--text-3)]">
                          {m.source_name || '—'}
                        </div>
                      </div>
                      <div className="shrink-0 text-right font-semibold text-[var(--primary-text)] tabular-nums">
                        → {m.dish_code} ×{m.multiplier}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          {/* TAB 4: USAGE & VARIANCE */}
          {tab === 'variance' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--block)] px-4 py-3">
                <div className="flex items-center gap-2 text-xs text-[var(--text-2)]">
                  <Scale className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                  <span>
                    {t(
                      '守恒不变量：实耗 = 期初 + 收货 + 调入 − 退回 − 调出 − 期末；未解释差异 = 实耗 − 销售理论 − 已知用途（负差异保留并标红调查，不截断、不自动转报损）',
                      'Invariant: Actual = Open + Receipts + In - Return - Out - Close; Unexplained = Actual - Theory - Known (negative preserved, never auto-wasted)',
                    )}
                  </span>
                </div>
                {activePeriod && activePeriod.status !== 'closed' ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setPeriodOpDrawer({ open: true, action: 'stock', variance: null })
                      }
                      className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] fc-hover-fill"
                    >
                      {t('录入盘点', 'Stock Count')}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPeriodOpDrawer({ open: true, action: 'receipt', variance: null })
                      }
                      className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] fc-hover-fill"
                    >
                      {t('录入收货成本', 'Import Receipt')}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPeriodOpDrawer({ open: true, action: 'known_use', variance: null })
                      }
                      className="h-8 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                    >
                      {t('登记报损/员工餐', 'Record Known Use')}
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                <div className="hidden min-w-0 overflow-x-auto md:block">
                  <table className="w-full text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-[var(--separator)] text-xs text-[var(--text-3)]">
                        <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                          {t('原料', 'Ingredient')}
                        </th>
                        <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                          {t('期初/收货/期末', 'Open/Rec/Close')}
                        </th>
                        <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                          {t('实际耗用', 'Actual')}
                        </th>
                        <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                          {t('销售理论', 'Theory')}
                        </th>
                        <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                          {t('已知用途', 'Known Uses')}
                        </th>
                        <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                          {t('未解释差异', 'Unexplained')}
                        </th>
                        <th className="py-3 pl-3 pr-4 font-medium whitespace-nowrap">
                          {t('复核状态', 'Review')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--separator)]">
                      {(varianceData?.items ?? []).map((v) => (
                        <tr key={v.id} className="fc-hover-block">
                          <td className="py-3 pl-4 pr-3">
                            <div className="font-medium">
                              {v.ingredient_code} {v.ingredient_name}
                            </div>
                            <div className="text-[11px] text-[var(--text-3)] tabular-nums">
                              {v.unit_price_known
                                ? `${formatMoney(v.unit_price_display_minor)}/${v.unit_price_display_unit}`
                                : t('缺价未知', 'Price Unknown')}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right text-xs text-[var(--text-2)] tabular-nums whitespace-nowrap">
                            {formatQty(v.opening_quantity, v.base_unit)} /{' '}
                            {formatQty(v.receipts_quantity, v.base_unit)} /{' '}
                            {formatQty(v.closing_quantity, v.base_unit)}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                            <div className="font-medium">
                              {formatQty(v.actual_quantity, v.base_unit)}
                            </div>
                            <div className="text-[11px] text-[var(--text-3)]">
                              {formatMoney(v.actual_cost_minor)}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                            <div>{formatQty(v.theory_quantity, v.base_unit)}</div>
                            <div className="text-[11px] text-[var(--text-3)]">
                              {formatMoney(v.theory_cost_minor)}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                            <div>{formatQty(v.known_quantity, v.base_unit)}</div>
                            <div className="text-[11px] text-[var(--text-3)]">
                              {formatMoney(v.known_cost_minor)}
                            </div>
                          </td>
                          <td
                            className={`px-3 py-3 text-right font-semibold tabular-nums whitespace-nowrap ${
                              v.unexplained_quantity !== 0
                                ? 'text-[var(--danger-text)]'
                                : 'text-[var(--primary-text)]'
                            }`}
                          >
                            <div>
                              {v.unexplained_quantity > 0 ? '+' : ''}
                              {formatQty(v.unexplained_quantity, v.base_unit)}
                            </div>
                            <div className="text-[11px]">
                              {formatMoney(v.unexplained_cost_minor)}
                            </div>
                          </td>
                          <td className="py-3 pl-3 pr-4 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <StatusPill status={v.status} />
                              {activePeriod &&
                              activePeriod.status !== 'closed' &&
                              v.unexplained_quantity !== 0 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPeriodOpDrawer({
                                      open: true,
                                      action: 'review_variance',
                                      variance: v,
                                    })
                                  }
                                  className="text-xs font-medium text-[var(--link)] hover:underline"
                                >
                                  {t('复核', 'Review')}
                                </button>
                              ) : null}
                            </div>
                            {v.review_reason ? (
                              <div className="mt-0.5 max-w-[200px] truncate text-[11px] text-[var(--text-3)]">
                                {v.review_reason}
                              </div>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="divide-y divide-[var(--separator)] md:hidden">
                  {(varianceData?.items ?? []).map((v) => (
                    <div key={v.id} className="px-4 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">
                          {v.ingredient_code} {v.ingredient_name}
                        </span>
                        <StatusPill status={v.status} />
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs tabular-nums">
                        <span>
                          {t('实耗', 'Actual')}: {formatQty(v.actual_quantity, v.base_unit)} (
                          {formatMoney(v.actual_cost_minor)})
                        </span>
                        <span>
                          {t('理论', 'Theory')}: {formatQty(v.theory_quantity, v.base_unit)} (
                          {formatMoney(v.theory_cost_minor)})
                        </span>
                        <span>
                          {t('已知', 'Known')}: {formatQty(v.known_quantity, v.base_unit)} (
                          {formatMoney(v.known_cost_minor)})
                        </span>
                        <span className="font-semibold text-[var(--danger-text)]">
                          {t('差异', 'Diff')}: {formatQty(v.unexplained_quantity, v.base_unit)} (
                          {formatMoney(v.unexplained_cost_minor)})
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Known Uses Registry */}
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <h3 className="mb-2.5 text-xs font-semibold text-[var(--text)]">
                  {t('当期已知用途台账（报损 / 员工餐 / 试菜，作为实耗归因）', 'Known Uses Log')}
                </h3>
                {knownUses.length === 0 ? (
                  <div className="py-4 text-center text-xs text-[var(--text-3)]">
                    {t('暂无已知用途登记', 'No known uses recorded')}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {knownUses.map((ku) => (
                      <div
                        key={ku.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-medium">
                            {ku.ingredient_code} {ku.ingredient_name}
                          </span>
                          <span className="mx-2 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--warning-text)]">
                            {ku.kind === 'waste'
                              ? t('报损', 'Waste')
                              : ku.kind === 'staff_meal'
                                ? t('员工餐', 'Staff Meal')
                                : ku.kind}
                          </span>
                          <span className="text-[var(--text-2)]">{ku.reason}</span>
                        </div>
                        <div className="shrink-0 font-semibold tabular-nums">
                          {formatQty(ku.quantity, ku.unit)} · {ku.occurred_on}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {/* TAB 5: CLOSING & REPORTS */}
          {tab === 'closing' ? (
            <div className="space-y-4">
              {/* Period Close Gate & Actions */}
              {activePeriod ? (
                <div className="rounded-2xl bg-[var(--block)] p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Lock className="h-4 w-4 text-[var(--primary-text)]" />
                        <h2 className="text-sm font-semibold">{activePeriod.name}</h2>
                        <StatusPill status={activePeriod.status} />
                      </div>
                      <p className="mt-1 text-xs text-[var(--text-3)]">
                        {activePeriod.start_on} ~ {activePeriod.end_on} · {activePeriod.currency} ·{' '}
                        {activePeriod.cost_basis === 'tax_included'
                          ? t('含税口径', 'Tax Included')
                          : t('不含税口径', 'Tax Excluded')}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleExportCsv('cost_cards')}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] fc-hover-fill"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {t('导出成本卡 CSV', 'Export Cost Cards')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleExportCsv('variance_report')}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] fc-hover-fill"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        {t('导出差异表 CSV', 'Export Variance')}
                      </button>
                      {activePeriod.status === 'open' || activePeriod.status === 'reconciling' ? (
                        <button
                          type="button"
                          onClick={() => void handleSubmitPeriodReview()}
                          className="h-8 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white fc-hover-primary"
                        >
                          {t('提交结账复核', 'Submit Closing Review')}
                        </button>
                      ) : null}
                      {activePeriod.status === 'reviewing' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleClosePeriod('return')}
                            className="h-8 rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)]"
                          >
                            {t('退回对账', 'Return')}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleClosePeriod('close', !(varianceData?.can_full_close ?? true))
                            }
                            className="h-8 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white fc-hover-primary"
                          >
                            {varianceData?.can_full_close
                              ? t('独立核验并结账冻结', 'Close & Freeze Period')
                              : t('带例外披露结账', 'Close with Exception Disclosure')}
                          </button>
                        </>
                      ) : null}
                      {activePeriod.status === 'closed' ? (
                        <button
                          type="button"
                          onClick={() =>
                            setPeriodOpDrawer({
                              open: true,
                              action: 'adjust_closed',
                              variance: null,
                            })
                          }
                          className="h-8 rounded-lg bg-[var(--info-soft)] px-3.5 text-xs font-medium text-[var(--info-text)]"
                        >
                          {t('发起跨期补正调整', 'Post-Close Adjustment')}
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {/* Preconditions checklist */}
                  <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div className="flex items-center gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2.5 text-xs">
                      <CheckCircle2
                        className={`h-4 w-4 shrink-0 ${
                          (varianceData?.blocked_sales_rows ?? 0) === 0
                            ? 'text-[var(--primary-text)]'
                            : 'text-[var(--danger-text)]'
                        }`}
                      />
                      <span>
                        {t('销售映射完整', 'Sales Mapping Complete')}:{' '}
                        <b>
                          {(varianceData?.blocked_sales_rows ?? 0) === 0
                            ? t('通过', 'OK')
                            : t(`${varianceData?.blocked_sales_rows} 条阻断`, `${varianceData?.blocked_sales_rows} blocked`)}
                        </b>
                      </span>
                    </div>
                    <div className="flex items-center gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2.5 text-xs">
                      <CheckCircle2
                        className={`h-4 w-4 shrink-0 ${
                          (varianceData?.missing_closing_count ?? 0) === 0
                            ? 'text-[var(--primary-text)]'
                            : 'text-[var(--warning-text)]'
                        }`}
                      />
                      <span>
                        {t('期末盘点齐全', 'Closing Counts Complete')}:{' '}
                        <b>
                          {(varianceData?.missing_closing_count ?? 0) === 0
                            ? t('通过', 'OK')
                            : t(`缺 ${varianceData?.missing_closing_count} 项`, `${varianceData?.missing_closing_count} missing`)}
                        </b>
                      </span>
                    </div>
                    <div className="flex items-center gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2.5 text-xs">
                      <CheckCircle2
                        className={`h-4 w-4 shrink-0 ${
                          (varianceData?.missing_price_count ?? 0) === 0
                            ? 'text-[var(--primary-text)]'
                            : 'text-[var(--warning-text)]'
                        }`}
                      />
                      <span>
                        {t('加权均价齐全', 'Weighted Prices Ready')}:{' '}
                        <b>
                          {(varianceData?.missing_price_count ?? 0) === 0
                            ? t('通过', 'OK')
                            : t(`缺 ${varianceData?.missing_price_count} 项`, `${varianceData?.missing_price_count} missing`)}
                        </b>
                      </span>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Cross-Store Metrics (Never averaging percentages across stores/currencies!) */}
              <div className="rounded-2xl bg-[var(--block)] p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-[var(--primary-text)]" />
                    <h2 className="text-sm font-semibold">
                      {t('跨门店成本率与实耗率分列对比', 'Per-Store Cost Rate & Actual Usage Comparison')}
                    </h2>
                  </div>
                  <span className="text-[11px] text-[var(--text-3)]">
                    {t('各门店与币种独立核算，不直接平均百分比', 'Separated by store & currency; never averaged')}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {(metrics?.site_metrics ?? []).map((sm) => (
                    <div
                      key={`${sm.site_id}-${sm.period_id}`}
                      className="rounded-xl bg-[var(--block-2)] p-4"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold">{sm.site_name}</span>
                        <span className="font-mono text-xs text-[var(--text-3)]">
                          {sm.site_code} · {sm.currency}
                        </span>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-3 text-xs tabular-nums">
                        <div>
                          <div className="text-[var(--text-3)]">
                            {t('标准理论成本率', 'Theory Food Cost Rate')}
                          </div>
                          <div className="mt-0.5 text-base font-semibold text-[var(--primary-text)]">
                            {formatRateBps(sm.theory_food_cost_rate_bps)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[var(--text-3)]">
                            {t('实际耗用成本率', 'Actual Consumption Rate')}
                          </div>
                          <div className="mt-0.5 text-base font-semibold">
                            {formatRateBps(sm.actual_consumption_rate_bps)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[var(--text-3)]">{t('实耗 / 理论', 'Actual / Theory')}</div>
                          <div className="mt-0.5 font-medium">
                            {formatMoney(sm.actual_cost_minor, sm.currency)} /{' '}
                            {formatMoney(sm.theory_cost_minor, sm.currency)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[var(--text-3)]">{t('未解释差异', 'Unexplained')}</div>
                          <div className="mt-0.5 font-semibold text-[var(--danger-text)]">
                            {formatMoney(sm.unexplained_cost_minor, sm.currency)}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Frozen Snapshots & Adjustments */}
              {snapshots &&
              (snapshots.cost_snapshots.length > 0 || snapshots.adjustments.length > 0) ? (
                <div className="rounded-2xl bg-[var(--block)] p-5 space-y-4">
                  {snapshots.cost_snapshots.length > 0 ? (
                    <div>
                      <h3 className="mb-2 text-xs font-semibold">
                        {t('已冻结期间成本卡快照（不可修改）', 'Frozen Period Cost Snapshots')}
                      </h3>
                      <div className="space-y-1.5">
                        {snapshots.cost_snapshots.map((sn) => (
                          <div
                            key={sn.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2 text-xs tabular-nums"
                          >
                            <span className="font-medium">
                              {sn.dish_code} {sn.dish_name}
                            </span>
                            <span>
                              {t('食材', 'Food')} {formatMoney(sn.food_cost_minor)} ·{' '}
                              {t('单份总计', 'Total')} {formatMoney(sn.unit_cost_minor)} ·{' '}
                              {t('成本率', 'Rate')} {formatRateBps(sn.food_cost_rate_bps)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {snapshots.adjustments.length > 0 ? (
                    <div>
                      <h3 className="mb-2 text-xs font-semibold">
                        {t('关联跨期调整单', 'Linked Post-Close Adjustments')}
                      </h3>
                      <div className="space-y-1.5">
                        {snapshots.adjustments.map((adj) => (
                          <div
                            key={adj.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--info-soft)] px-3.5 py-2 text-xs"
                          >
                            <span>
                              <b>{adj.reason}</b> ({adj.reviewer_name})
                            </span>
                            <span className="font-semibold tabular-nums">
                              Δ {formatMoney(adj.delta_cost_minor)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Append-only Audit Trail */}
              <div className="rounded-2xl bg-[var(--block)] p-5">
                <h3 className="mb-2.5 text-xs font-semibold">
                  {t('审计追溯日志（追加写）', 'Append-only Audit Trail')}
                </h3>
                <div className="space-y-1.5">
                  {auditEvents.slice(0, 10).map((ev) => (
                    <div
                      key={ev.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-medium">{ev.actor_name}</span>
                        <span className="mx-1.5 font-mono text-[11px] text-[var(--primary-text)]">
                          {ev.action}
                        </span>
                        <span className="text-[var(--text-2)]">{ev.entity_id}</span>
                        {ev.reason ? (
                          <span className="ml-2 text-[var(--text-3)]">{ev.reason}</span>
                        ) : null}
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-[var(--text-3)]">
                        {ev.created_at.slice(0, 19).replace('T', ' ')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </main>

      {/* Independent <Suspense> per React.lazy Drawer (UI_GUIDELINES §4.3) */}
      <Suspense fallback={null}>
        <RecipeDrawer
          open={recipeDrawer.open}
          mode={recipeDrawer.mode}
          recipe={recipeDrawer.recipe}
          sites={sites}
          ingredients={ingredients}
          subrecipes={subrecipes}
          activePeriodId={selectedPeriodId}
          onClose={() => setRecipeDrawer((prev) => ({ ...prev, open: false }))}
          onSaved={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <IngredientDrawer
          open={ingDrawer.open}
          ingredient={ingDrawer.ingredient}
          onClose={() => setIngDrawer((prev) => ({ ...prev, open: false }))}
          onSaved={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <SalesImportDrawer
          open={salesDrawer.open}
          mode={salesDrawer.mode}
          initialSourceCode={salesDrawer.initialSourceCode}
          sites={sites}
          periods={periods}
          recipes={recipes}
          activeSiteId={selectedSiteId}
          activePeriodId={selectedPeriodId}
          onClose={() => setSalesDrawer((prev) => ({ ...prev, open: false }))}
          onSaved={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <PeriodOpsDrawer
          open={periodOpDrawer.open}
          action={periodOpDrawer.action}
          period={activePeriod}
          variance={periodOpDrawer.variance}
          sites={sites}
          periods={periods}
          ingredients={ingredients}
          onClose={() => setPeriodOpDrawer((prev) => ({ ...prev, open: false }))}
          onSaved={() => void loadAll()}
        />
      </Suspense>
    </div>
  )
}
