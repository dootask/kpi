import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { Boxes, FileSpreadsheet, Plus } from 'lucide-react'
import { DashboardView } from '@/components/DashboardView'
import {
  createExportApi,
  fetchDashboard,
  fetchLedger,
  fetchMe,
  fetchPartners,
  fetchSkus,
  fetchWarehouses,
  triggerLowStockAlertApi,
} from '@/lib/api'
import {
  downloadDooTaskFile,
  getAppTokenSafe,
  openDooTaskAddTask,
  seedUserProfiles,
  showToast,
} from '@/lib/dootask'
import { formatQty, todayIsoDate, useLocale } from '@/lib/i18n'
import type {
  AppSettings,
  DashboardData,
  MeResponse,
  OrderType,
  Partner,
  Sku,
  Warehouse,
} from '@/lib/types'

// 按需懒加载非首屏页签、抽屉与弹窗，瘦身首屏 bundle
const SkusView = lazy(() =>
  import('@/components/SkusView').then((m) => ({ default: m.SkusView })),
)
const OrdersView = lazy(() =>
  import('@/components/OrdersView').then((m) => ({ default: m.OrdersView })),
)
const WarehousesView = lazy(() =>
  import('@/components/WarehousesView').then((m) => ({
    default: m.WarehousesView,
  })),
)
const PartnersView = lazy(() =>
  import('@/components/PartnersView').then((m) => ({
    default: m.PartnersView,
  })),
)
const SkuDetailDrawer = lazy(() =>
  import('@/components/SkuDetailDrawer').then((m) => ({
    default: m.SkuDetailDrawer,
  })),
)
const SkuFormModal = lazy(() =>
  import('@/components/SkuFormModal').then((m) => ({ default: m.SkuFormModal })),
)
const OrderFormModal = lazy(() =>
  import('@/components/OrderFormModal').then((m) => ({
    default: m.OrderFormModal,
  })),
)
const BarcodePrintModal = lazy(() =>
  import('@/components/BarcodePrintModal').then((m) => ({
    default: m.BarcodePrintModal,
  })),
)

type ActiveTab = 'dashboard' | 'skus' | 'orders' | 'warehouses' | 'partners'

export function InventoryWorkbench() {
  const { t } = useLocale()

  const [tab, setTab] = useState<ActiveTab>('dashboard')
  const [days, setDays] = useState(7)
  const [me, setMe] = useState<MeResponse | null>(null)
  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [skus, setSkus] = useState<Array<Sku>>([])
  const [allSkus, setAllSkus] = useState<Array<Sku>>([])
  const [categories, setCategories] = useState<Array<string>>([])
  const [warehouses, setWarehouses] = useState<Array<Warehouse>>([])
  const [partners, setPartners] = useState<Array<Partner>>([])
  const [refreshKey, setRefreshKey] = useState(0)

  // SKU filters
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [warehouseFilter, setWarehouseFilter] = useState('all')
  const [stockStatusFilter, setStockStatusFilter] = useState('all')
  const [keyword, setKeyword] = useState('')

  // Lazy-mounted drawers & modals (kept mounted after first open to preserve exit animations)
  const [selectedSkuId, setSelectedSkuId] = useState<string | null>(null)
  const [skuDrawerMounted, setSkuDrawerMounted] = useState(false)
  const [pendingOrderId, setPendingOrderId] = useState<string | null>(null)
  const [pendingPartnerKeyword, setPendingPartnerKeyword] = useState<
    string | null
  >(null)

  const [skuFormOpen, setSkuFormOpen] = useState(false)
  const [skuFormMounted, setSkuFormMounted] = useState(false)
  const [editingSku, setEditingSku] = useState<Sku | null>(null)

  const [orderFormOpen, setOrderFormOpen] = useState(false)
  const [orderFormMounted, setOrderFormMounted] = useState(false)
  const [orderFormType, setOrderFormType] = useState<OrderType>('purchase_in')
  const [orderFormSkuId, setOrderFormSkuId] = useState('')

  const [printSkus, setPrintSkus] = useState<Array<Sku> | null>(null)
  const [printMounted, setPrintMounted] = useState(false)

  const [exporting, setExporting] = useState(false)
  const [alertSending, setAlertSending] = useState(false)

  const openSkuDetail = useCallback((skuId: string) => {
    setSkuDrawerMounted(true)
    setSelectedSkuId(skuId)
  }, [])

  const openSkuForm = useCallback((sku: Sku | null) => {
    setSkuFormMounted(true)
    setEditingSku(sku)
    setSkuFormOpen(true)
  }, [])

  const openOrderForm = useCallback(
    (type: OrderType = 'purchase_in', skuId = '') => {
      setOrderFormMounted(true)
      setOrderFormType(type)
      setOrderFormSkuId(skuId)
      setOrderFormOpen(true)
    },
    [],
  )

  const openPrintModal = useCallback((list: Array<Sku>) => {
    setPrintMounted(true)
    setPrintSkus(list)
  }, [])

  // Deep-link support (?tab=skus&skuId=... / ?tab=orders&orderId=... / ?tab=skus&warehouseId=... / ?tab=partners&keyword=...)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    const deepTab = url.searchParams.get('tab')
    const deepSku =
      url.searchParams.get('skuId') ?? url.searchParams.get('sku_id')
    const deepOrder =
      url.searchParams.get('orderId') ?? url.searchParams.get('order_id')
    const deepWarehouse =
      url.searchParams.get('warehouseId') ?? url.searchParams.get('warehouse_id')
    const deepPartner =
      url.searchParams.get('partnerId') ?? url.searchParams.get('partner_id')
    const deepKeyword = url.searchParams.get('keyword')
    let changed = false
    let explicitTab: ActiveTab | null = null
    if (
      deepTab === 'dashboard' ||
      deepTab === 'skus' ||
      deepTab === 'orders' ||
      deepTab === 'warehouses' ||
      deepTab === 'partners'
    ) {
      explicitTab = deepTab
      setTab(deepTab)
      url.searchParams.delete('tab')
      changed = true
    }
    if (deepSku) {
      if (!explicitTab) setTab('skus')
      openSkuDetail(deepSku)
      url.searchParams.delete('skuId')
      url.searchParams.delete('sku_id')
      changed = true
    }
    if (deepOrder) {
      if (!explicitTab) setTab('orders')
      setPendingOrderId(deepOrder)
      url.searchParams.delete('orderId')
      url.searchParams.delete('order_id')
      changed = true
    }
    if (deepWarehouse) {
      if (!explicitTab) setTab('skus')
      setWarehouseFilter(deepWarehouse)
      setStockStatusFilter('all')
      url.searchParams.delete('warehouseId')
      url.searchParams.delete('warehouse_id')
      changed = true
    }
    if (deepKeyword) {
      const targetTab = explicitTab ?? (deepPartner ? 'partners' : 'skus')
      if (targetTab === 'partners') {
        if (!explicitTab) setTab('partners')
        setPendingPartnerKeyword(deepKeyword)
      } else if (targetTab === 'skus') {
        setKeyword(deepKeyword)
      }
      url.searchParams.delete('keyword')
      changed = true
    }
    if (deepPartner) {
      if (!explicitTab) setTab('partners')
      url.searchParams.delete('partnerId')
      url.searchParams.delete('partner_id')
      changed = true
    }
    if (changed) {
      window.history.replaceState({}, '', url.pathname + url.search + url.hash)
    }
  }, [openSkuDetail])

  // First-screen parallel bootstrap: single-flight getAppToken -> Promise.all
  useEffect(() => {
    let cancelled = false
    const bootSeq = ++skuSeqRef.current
    async function bootstrap() {
      const token = await getAppTokenSafe()
      if (cancelled) return
      const [meRes, dashRes, skusRes, whRes, pRes] = await Promise.all([
        fetchMe({ token }).catch(() => null),
        fetchDashboard(7, { token }).catch(() => null),
        fetchSkus({}, { token }).catch(() => null),
        fetchWarehouses({ token }).catch(() => null),
        fetchPartners({}).catch(() => null),
      ])
      if (cancelled) return
      if (meRes) {
        setMe(meRes)
        if (meRes.user?.userid > 0) seedUserProfiles([meRes.user])
      }
      if (dashRes) setDashboard(dashRes)
      if (skusRes) {
        if (bootSeq === skuSeqRef.current) {
          setSkus(skusRes.items ?? [])
        }
        setAllSkus(skusRes.items ?? [])
        setCategories(skusRes.categories ?? [])
      }
      if (whRes) setWarehouses(whRes.items ?? [])
      if (pRes) setPartners(pRes.items ?? [])
    }
    void bootstrap()
    return () => {
      cancelled = true
    }
  }, [])

  // SWR silent refresh on filter/days/mutation (no skeleton flicker)
  const skipFirstRef = useRef(true)
  const refreshCore = useCallback(async () => {
    const [meRes, dashRes, whRes, allSkusRes, pRes] = await Promise.all([
      fetchMe().catch(() => null),
      fetchDashboard(days).catch(() => null),
      fetchWarehouses().catch(() => null),
      fetchSkus({}).catch(() => null),
      fetchPartners({}).catch(() => null),
    ])
    if (meRes) setMe(meRes)
    if (dashRes) setDashboard(dashRes)
    if (whRes) setWarehouses(whRes.items ?? [])
    if (allSkusRes) {
      setAllSkus(allSkusRes.items ?? [])
      setCategories(allSkusRes.categories ?? [])
    }
    if (pRes) setPartners(pRes.items ?? [])
  }, [days])

  useEffect(() => {
    if (skipFirstRef.current) {
      skipFirstRef.current = false
      return
    }
    void refreshCore()
  }, [refreshCore, refreshKey])

  const skuSeqRef = useRef(0)
  const skipSkuFirstRef = useRef(true)
  useEffect(() => {
    if (skipSkuFirstRef.current) {
      skipSkuFirstRef.current = false
      return
    }
    const seq = ++skuSeqRef.current
    fetchSkus({
      category: categoryFilter,
      warehouseId: warehouseFilter,
      stockStatus: stockStatusFilter,
      keyword,
    })
      .then((res) => {
        if (seq !== skuSeqRef.current) return
        setSkus(res.items ?? [])
        setCategories(res.categories ?? [])
      })
      .catch(() => {})
  }, [categoryFilter, warehouseFilter, stockStatusFilter, keyword, refreshKey])

  const handleDeepOrderConsumed = useCallback(() => {
    setPendingOrderId(null)
  }, [])

  const handleDeepPartnerKeywordConsumed = useCallback(() => {
    setPendingPartnerKeyword(null)
  }, [])

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1)
  }, [])

  async function handleExportXlsx() {
    setExporting(true)
    try {
      const [skusRes, whRes, ledgerRes, dashRes, { buildInventoryXlsxBase64 }] =
        await Promise.all([
          fetchSkus({}),
          fetchWarehouses(),
          fetchLedger({ limit: 500 }),
          fetchDashboard(days),
          import('@/lib/export'),
        ])
      const contentBase64 = await buildInventoryXlsxBase64({
        skus: skusRes.items ?? [],
        warehouses: whRes.items ?? [],
        ledger: ledgerRes.items ?? [],
        dashboard: dashRes,
      })
      const filename = `inventory-report-${todayIsoDate()}.xlsx`
      const signed = await createExportApi({
        filename,
        contentBase64,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      await downloadDooTaskFile(signed.url, signed.filename)
      await showToast('success', '已导出三工作表进销存台账 (.xlsx)')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setExporting(false)
    }
  }

  async function handleTriggerGroupAlert() {
    setAlertSending(true)
    try {
      const res = await triggerLowStockAlertApi()
      await showToast(
        res.log.sentOk ? 'success' : 'warning',
        res.log.sentOk
          ? `已向采购群推送 ${res.log.skuCount} 个低库存 SKU 预警`
          : `已记录 ${res.log.skuCount} 个低库存预警（当前环境未连接主程序推送通道）`,
      )
      triggerRefresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setAlertSending(false)
    }
  }

  async function handleCreateReplenishTask(sku: Sku) {
    const gap = Math.max(1, Math.ceil(sku.minStock - sku.totalStock))
    const targetBuy =
      sku.maxStock > sku.totalStock
        ? Math.ceil(sku.maxStock - sku.totalStock)
        : gap * 2
    const lines = [
      `SKU 编码：${sku.skuCode}`,
      `商品名称：${sku.name}${sku.spec ? `（${sku.spec}）` : ''}`,
      `当前在库：${formatQty(sku.totalStock)} ${sku.unit}（低于安全下限 ${formatQty(sku.minStock)} ${sku.unit}）`,
      `建议采购补货数量：${formatQty(targetBuy)} ${sku.unit}`,
      `当前移动加权均价：¥${sku.avgCost.toFixed(2)} | 参考采购价：¥${sku.refPurchasePrice.toFixed(2)}`,
    ]
    const res = await openDooTaskAddTask({
      name: `【采购补货】${sku.skuCode} ${sku.name}（建议补 ${formatQty(targetBuy)} ${sku.unit}）`,
      content: lines.join('\n'),
    })
    if (res === 'unsupported') {
      await showToast('info', '请在工作台应用内使用一键创建采购任务功能')
    }
  }

  const lowStockCount = dashboard?.lowStockCount ?? me?.lowStockCount ?? 0

  const tabs: Array<{ id: ActiveTab; label: string; badge?: number }> = [
    { id: 'dashboard', label: t('tabDashboard') },
    { id: 'skus', label: t('tabSkus'), badge: lowStockCount },
    { id: 'orders', label: t('tabOrders') },
    { id: 'warehouses', label: t('tabWarehouses') },
    { id: 'partners', label: t('tabPartners') },
  ]

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--canvas)]">
      {/* 通透无底边沉浸式顶栏（28x28 #84c56a 图标盒） */}
      <header className="inv-app-header">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white shadow-xs" style={{ backgroundColor: '#D98A3C' }}>
              <Boxes className="h-4 w-4" />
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

        <div className="flex shrink-0 items-center gap-2">
          {/* 次要导出按钮：移动端 390×844 隐藏，桌面展示 */}
          <button
            type="button"
            disabled={exporting}
            onClick={handleExportXlsx}
            className="hidden h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] transition inv-hover-block disabled:opacity-50 md:inline-flex"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[var(--primary-text)]" />
            <span>{exporting ? t('exporting') : t('exportLedger')}</span>
          </button>

          {/* 主 CTA 按钮：移动端精简 */}
          <button
            type="button"
            onClick={() => openOrderForm('purchase_in')}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1 rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition inv-hover-primary md:h-8"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t('newOrder')}</span>
            <span className="sm:hidden">{t('newOrderShort')}</span>
          </button>
        </div>
      </header>

      {/* 移动端一级页签（通透无底边，零溢出） */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="inv-no-scrollbar flex items-center justify-between gap-0.5 overflow-x-auto rounded-[12px] bg-muted/80 p-0.5">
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

      {/* 主内容容器：桌面 >=768px 全宽 px-6，header.bottom -> content = 16px (md:pt-4) */}
      <main className="inv-safe-bottom flex-1 overflow-y-auto px-4 pt-0 md:px-6 md:pt-4">
        {tab === 'dashboard' && (
          <DashboardView
            dashboard={dashboard}
            days={days}
            onChangeDays={setDays}
            onOpenLowStockTab={() => {
              setStockStatusFilter('low')
              setTab('skus')
            }}
            onOpenSkuDetail={openSkuDetail}
            onQuickPurchaseSku={(sku) => openOrderForm('purchase_in', sku.id)}
            onCreateReplenishTask={handleCreateReplenishTask}
            onTriggerGroupAlert={handleTriggerGroupAlert}
            alertSending={alertSending}
            alertDialogId={me?.settings.alertDialogId ?? 0}
          />
        )}

        {tab === 'skus' && (
          <Suspense fallback={null}>
            <SkusView
              skus={skus}
              categories={categories}
              warehouses={warehouses}
              categoryFilter={categoryFilter}
              warehouseFilter={warehouseFilter}
              stockStatusFilter={stockStatusFilter}
              keyword={keyword}
              onCategoryChange={setCategoryFilter}
              onWarehouseChange={setWarehouseFilter}
              onStockStatusChange={setStockStatusFilter}
              onKeywordChange={setKeyword}
              onResetFilters={() => {
                setCategoryFilter('all')
                setWarehouseFilter('all')
                setStockStatusFilter('all')
                setKeyword('')
              }}
              onOpenNewSku={() => openSkuForm(null)}
              onOpenSkuDetail={openSkuDetail}
              onOpenPrintModal={openPrintModal}
              onImported={triggerRefresh}
            />
          </Suspense>
        )}

        {tab === 'orders' && (
          <Suspense fallback={null}>
            <OrdersView
              warehouses={warehouses}
              refreshKey={refreshKey}
              initialOrderId={pendingOrderId}
              onInitialOrderConsumed={handleDeepOrderConsumed}
            />
          </Suspense>
        )}

        {tab === 'warehouses' && (
          <Suspense fallback={null}>
            <WarehousesView
              warehouses={warehouses}
              isAdmin={me?.isAdmin ?? false}
              onChanged={triggerRefresh}
              onFilterByWarehouse={(whId) => {
                setWarehouseFilter(whId)
                setStockStatusFilter('all')
                setTab('skus')
              }}
            />
          </Suspense>
        )}

        {tab === 'partners' && (
          <Suspense fallback={null}>
            <PartnersView
              isAdmin={me?.isAdmin ?? false}
              settings={
                me?.settings ?? { alertDialogId: 0, alertDialogName: '' }
              }
              refreshKey={refreshKey}
              initialKeyword={pendingPartnerKeyword}
              onInitialKeywordConsumed={handleDeepPartnerKeywordConsumed}
              onChanged={triggerRefresh}
              onSettingsSaved={(s: AppSettings) =>
                setMe((prev) => (prev ? { ...prev, settings: s } : prev))
              }
              onTriggerGroupAlert={handleTriggerGroupAlert}
              alertSending={alertSending}
            />
          </Suspense>
        )}

        <Suspense fallback={null}>
          {skuDrawerMounted && (
            <SkuDetailDrawer
              skuId={selectedSkuId}
              isAdmin={me?.isAdmin ?? false}
              onClose={() => setSelectedSkuId(null)}
              onEditSku={(sku) => openSkuForm(sku)}
              onPrintSku={(sku) => openPrintModal([sku])}
              onQuickOrder={(sku, otype) => {
                setSelectedSkuId(null)
                openOrderForm(otype, sku.id)
              }}
              onCreateReplenishTask={handleCreateReplenishTask}
              onDeleted={triggerRefresh}
            />
          )}
        </Suspense>

        <Suspense fallback={null}>
          {skuFormMounted && (
            <SkuFormModal
              open={skuFormOpen}
              editing={editingSku}
              onClose={() => setSkuFormOpen(false)}
              onSaved={triggerRefresh}
            />
          )}
        </Suspense>

        <Suspense fallback={null}>
          {orderFormMounted && (
            <OrderFormModal
              open={orderFormOpen}
              initialOrderType={orderFormType}
              initialSkuId={orderFormSkuId}
              warehouses={warehouses}
              skus={allSkus}
              partners={partners}
              onClose={() => setOrderFormOpen(false)}
              onCreated={triggerRefresh}
            />
          )}
        </Suspense>

        <Suspense fallback={null}>
          {printMounted && (
            <BarcodePrintModal
              skus={printSkus}
              onClose={() => setPrintSkus(null)}
            />
          )}
        </Suspense>
      </main>
    </div>
  )
}
