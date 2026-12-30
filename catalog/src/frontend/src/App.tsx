import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Package,
  RefreshCw,
  Send,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { ShareModal } from '@/components/ShareModal'
import { CountPill } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { showToast, useHost } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { ChannelPublishTab } from '@/pages/ChannelPublishTab'
import { MissingDataTab } from '@/pages/MissingDataTab'
import { ProductsTab } from '@/pages/ProductsTab'
import { PublicProductPage } from '@/pages/PublicProductPage'
import { SchemaTemplatesTab } from '@/pages/SchemaTemplatesTab'
import type {
  AttributeDef,
  Category,
  ChannelExport,
  ChannelRuleVersion,
  DashboardSummary,
  DuplicateCandidate,
  GapItem,
  Product,
  ProductShare,
  Template,
} from '@/lib/types'

// Independent lazy drawers (each mounted in its own <Suspense> so opening one never hides another)
const ProductDetailDrawer = lazy(() => import('@/components/ProductDetailDrawer'))
const ProductFormDrawer = lazy(() => import('@/components/ProductFormDrawer'))
const ImportCsvDrawer = lazy(() => import('@/components/ImportCsvDrawer'))
const ExportDrawer = lazy(() => import('@/components/ExportDrawer'))
const ChannelRuleDrawer = lazy(() => import('@/components/ChannelRuleDrawer'))
const SchemaDrawer = lazy(() => import('@/components/SchemaDrawer'))

type PrimaryTab = 'products' | 'missing' | 'publish' | 'schema'

function extractPublicToken(): string | null {
  if (typeof window === 'undefined') return null
  const m = window.location.pathname.match(/\/public\/products\/([^/]+)/)
  return m ? decodeURIComponent(m[1]) : null
}

export function App() {
  const publicToken = extractPublicToken()
  if (publicToken) {
    return <PublicProductPage token={publicToken} />
  }
  return <WorkspaceApp />
}

function WorkspaceApp() {
  const { status: hostStatus, hosted, theme } = useHost()
  const { t } = useI18n()

  const [tab, setTab] = useState<PrimaryTab>('products')
  const [authError, setAuthError] = useState('')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(false)

  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null)
  const [categories, setCategories] = useState<Category[]>([])
  const [attributes, setAttributes] = useState<AttributeDef[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [gaps, setGaps] = useState<GapItem[]>([])
  const [rules, setRules] = useState<ChannelRuleVersion[]>([])
  const [exportsList, setExportsList] = useState<ChannelExport[]>([])
  const [shares, setShares] = useState<ProductShare[]>([])
  const [templates, setTemplates] = useState<Template[]>([])
  const [duplicates, setDuplicates] = useState<DuplicateCandidate[]>([])

  // Filters (initialize category/search from deep-link query params if present)
  const [categoryFilter, setCategoryFilter] = useState(() => {
    if (typeof window === 'undefined') return 'all'
    const cid = new URLSearchParams(window.location.search).get('category_id')?.trim()
    return cid || 'all'
  })
  const [statusFilter, setStatusFilter] = useState('all')
  const [missingOnly, setMissingOnly] = useState(false)
  const [searchQuery, setSearchQuery] = useState(() => {
    if (typeof window === 'undefined') return ''
    const sp = new URLSearchParams(window.location.search)
    return (sp.get('q') || sp.get('term') || '').trim()
  })
  const [gapChannelFilter, setGapChannelFilter] = useState('all')

  // Independent drawer & modal states
  const [detailOpen, setDetailOpen] = useState(false)
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null)
  const [detailInitialSection, setDetailInitialSection] = useState<'basics' | 'variants'>('basics')
  const deepLinkConsumed = useRef(false)

  const [createOpen, setCreateOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)

  const [exportOpen, setExportOpen] = useState(false)
  const [exportProdId, setExportProdId] = useState<string | undefined>(undefined)
  const [exportSkuFilter, setExportSkuFilter] = useState<string[] | undefined>(undefined)

  const [ruleOpen, setRuleOpen] = useState(false)
  const [schemaOpen, setSchemaOpen] = useState(false)
  const [schemaMode, setSchemaMode] = useState<'category' | 'attribute'>('category')

  const [shareModalOpen, setShareModalOpen] = useState(false)
  const [activeShare, setActiveShare] = useState<ProductShare | null>(null)

  const loadProducts = useCallback(async () => {
    try {
      const res = await api.listProducts({
        category_id: categoryFilter,
        status: statusFilter,
        missing_only: missingOnly,
        q: searchQuery,
      })
      setProducts(res.items)
    } catch {
      // ignore on background refresh
    }
  }, [categoryFilter, statusFilter, missingOnly, searchQuery])

  const loadGaps = useCallback(async () => {
    try {
      const res = await api.listGaps(gapChannelFilter)
      setGaps(res.items)
    } catch {
      // ignore
    }
  }, [gapChannelFilter])

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      await api.getMe()
      setAuthError('')
      const [dash, cats, attrs, prods, gapRes, ruleRes, expRes, shrRes, tplRes, dupRes] =
        await Promise.all([
          api.getDashboard(),
          api.listCategories(),
          api.listAttributes(),
          api.listProducts({
            category_id: categoryFilter,
            status: statusFilter,
            missing_only: missingOnly,
            q: searchQuery,
          }),
          api.listGaps(gapChannelFilter),
          api.listChannelRules(),
          api.listChannelExports(),
          api.listShares(),
          api.listTemplates(),
          api.listDuplicates(),
        ])
      setDashboard(dash)
      setCategories(cats.items)
      setAttributes(attrs.items)
      setProducts(prods.items)
      setGaps(gapRes.items)
      setRules(ruleRes.items)
      setExportsList(expRes.items)
      setShares(shrRes.items)
      setTemplates(tplRes.items)
      setDuplicates(dupRes.items)
      setHasLoaded(true)
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : t('authRequired'))
    } finally {
      setLoading(false)
    }
  }, [categoryFilter, statusFilter, missingOnly, searchQuery, gapChannelFilter, t])

  useEffect(() => {
    if (hostStatus === 'loading') return
    void loadAll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostStatus])

  useEffect(() => {
    if (!hasLoaded) return
    const timer = window.setTimeout(() => {
      void loadProducts()
    }, 180)
    return () => window.clearTimeout(timer)
  }, [hasLoaded, loadProducts])

  useEffect(() => {
    if (!hasLoaded) return
    void loadGaps()
  }, [hasLoaded, loadGaps])

  // Consume deep-link query params (?product_id=...&sku_id=... / ?category_id=... / ?q=...) from global unified search
  useEffect(() => {
    if (!hasLoaded || deepLinkConsumed.current) return
    const sp = new URLSearchParams(window.location.search)
    const pid = sp.get('product_id')?.trim()
    const skuId = sp.get('sku_id')?.trim()
    const cid = sp.get('category_id')?.trim()
    const q = (sp.get('q') || sp.get('term') || '').trim()
    if (!pid && !cid && !q) return
    deepLinkConsumed.current = true

    if (cid) {
      setTab('products')
      setCategoryFilter(cid)
    }
    if (q) {
      setTab('products')
      setSearchQuery(q)
    }
    if (pid) {
      setTab('products')
      setDetailInitialSection(skuId ? 'variants' : 'basics')
      setSelectedProductId(pid)
      setDetailOpen(true)
    }

    sp.delete('product_id')
    sp.delete('sku_id')
    sp.delete('category_id')
    sp.delete('q')
    sp.delete('term')
    const nextUrl = `${window.location.pathname}${sp.toString() ? `?${sp.toString()}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)
  }, [hasLoaded])

  const tabs: Array<{ id: PrimaryTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'products', label: t('tabProducts'), icon: <Package className="h-3.5 w-3.5 shrink-0" /> },
    {
      id: 'missing',
      label: t('tabMissing'),
      icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0" />,
      badge: dashboard?.missing_data_products ?? 0,
    },
    { id: 'publish', label: t('tabPublish'), icon: <Send className="h-3.5 w-3.5 shrink-0" /> },
    {
      id: 'schema',
      label: t('tabSchema'),
      icon: <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />,
    },
  ]

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      {!hosted && <Toaster theme={theme} position="top-center" richColors />}

      {/* Transparent Header aligned with host capsule */}
      <header className="cat-app-header justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0F766E] text-white">
            <Package className="h-4 w-4" />
          </div>
          <h1 className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
            {t('appName')}
          </h1>

          {/* Desktop Concentric Segmented Tabs (R_outer=12, p-0.5, R_inner=10, h-28 => 32px) */}
          <nav
            aria-label="Primary Navigation"
            className="hidden md:inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5"
          >
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                data-testid={`nav-tab-${item.id}`}
                className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-xs font-medium leading-none transition-colors select-none ${
                  tab === item.id
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={tab === item.id ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <CountPill count={item.badge} tone="warning" />
                )}
              </button>
            ))}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void loadAll()
              void showToast('info', t('refresh'))
            }}
            className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] items-center justify-center rounded-lg bg-[var(--block)] text-[var(--text-2)] cat-hover-block hover:text-[var(--text)]"
            title={t('refresh')}
            aria-label={t('refresh')}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      {/* Mobile Primary Tabs (<768px) */}
      <div className="cat-no-scrollbar shrink-0 overflow-x-auto bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-xs font-medium leading-none transition-colors select-none ${
                tab === item.id
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={tab === item.id ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              <span>{item.label}</span>
              {item.badge !== undefined && item.badge > 0 && (
                <CountPill count={item.badge} tone="warning" />
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Main Content Area */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {authError && !hasLoaded ? (
          <div className="mx-auto mt-10 max-w-md rounded-2xl bg-[var(--block)] p-6 text-center space-y-3">
            <ShieldAlert className="mx-auto h-9 w-9 text-[var(--warning-text)]" />
            <p className="text-sm font-medium text-[var(--text)]">{t('authRequired')}</p>
            <p className="text-xs text-[var(--text-3)]">{authError}</p>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white"
            >
              {t('refresh')}
            </button>
          </div>
        ) : !hasLoaded ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-24 animate-pulse rounded-2xl bg-[var(--block)]" />
              ))}
            </div>
            <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
          </div>
        ) : (
          <>
            {tab === 'products' && (
              <ProductsTab
                dashboard={dashboard}
                products={products}
                categories={categories}
                categoryFilter={categoryFilter}
                setCategoryFilter={setCategoryFilter}
                statusFilter={statusFilter}
                setStatusFilter={setStatusFilter}
                missingOnly={missingOnly}
                setMissingOnly={setMissingOnly}
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                onSelectProduct={(id) => {
                  setDetailInitialSection('basics')
                  setSelectedProductId(id)
                  setDetailOpen(true)
                }}
                onNewProduct={() => setCreateOpen(true)}
                onImportCsv={() => setImportOpen(true)}
              />
            )}
            {tab === 'missing' && (
              <MissingDataTab
                gaps={gaps}
                rules={rules}
                channelFilter={gapChannelFilter}
                setChannelFilter={setGapChannelFilter}
                onOpenProduct={(id) => {
                  setDetailInitialSection('basics')
                  setSelectedProductId(id)
                  setDetailOpen(true)
                }}
              />
            )}
            {tab === 'publish' && (
              <ChannelPublishTab
                rules={rules}
                exportsList={exportsList}
                shares={shares}
                onNewRule={() => setRuleOpen(true)}
                onOpenExport={(pid, skus) => {
                  setExportProdId(pid)
                  setExportSkuFilter(skus)
                  setExportOpen(true)
                }}
                onOpenShare={(sh) => {
                  setActiveShare(sh)
                  setShareModalOpen(true)
                }}
                onChanged={() => void loadAll()}
              />
            )}
            {tab === 'schema' && (
              <SchemaTemplatesTab
                categories={categories}
                attributes={attributes}
                templates={templates}
                duplicates={duplicates}
                onNewCategory={() => {
                  setSchemaMode('category')
                  setSchemaOpen(true)
                }}
                onNewAttribute={() => {
                  setSchemaMode('attribute')
                  setSchemaOpen(true)
                }}
              />
            )}
          </>
        )}
      </main>

      {/* Independent <Suspense> per lazy Drawer so loading one never unmounts another */}
      <Suspense fallback={null}>
        <ProductDetailDrawer
          open={detailOpen}
          onOpenChange={setDetailOpen}
          productId={selectedProductId}
          initialSection={detailInitialSection}
          categories={categories}
          onChanged={() => void loadAll()}
          onOpenShare={(sh) => {
            setActiveShare(sh)
            setShareModalOpen(true)
          }}
          onOpenExport={(pid) => {
            setExportProdId(pid)
            setExportSkuFilter(undefined)
            setExportOpen(true)
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ProductFormDrawer
          open={createOpen}
          onOpenChange={setCreateOpen}
          categories={categories}
          onCreated={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ImportCsvDrawer
          open={importOpen}
          onOpenChange={setImportOpen}
          onCommitted={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ExportDrawer
          open={exportOpen}
          onOpenChange={setExportOpen}
          products={products}
          rules={rules}
          initialProductId={exportProdId}
          initialSkuFilter={exportSkuFilter}
          onExported={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ChannelRuleDrawer
          open={ruleOpen}
          onOpenChange={setRuleOpen}
          onCreated={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <SchemaDrawer
          open={schemaOpen}
          onOpenChange={setSchemaOpen}
          mode={schemaMode}
          categories={categories}
          onCreated={() => void loadAll()}
        />
      </Suspense>

      <ShareModal
        open={shareModalOpen}
        onOpenChange={setShareModalOpen}
        share={activeShare}
      />
    </div>
  )
}
