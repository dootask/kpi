import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  BookOpen,
  Building2,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  GitBranch,
  Pencil,
  Plus,
  Power,
  Receipt,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { AppSelect } from '@/components/AppSelect'
import {
  ApStatusBadge,
  PoStatusBadge,
  PrStatusBadge,
  StarRatingDisplay,
  SupplierTierBadge,
  UrgencyBadge,
  UserChip,
} from '@/components/ProcurementBadges'
import { SpendSavingsPanel } from '@/components/SpendSavingsPanel'
import {
  deleteCatalogItemApi,
  deleteSupplierApi,
  fetchAnalyticsApi,
  fetchApprovalTiersApi,
  fetchCatalogApi,
  fetchInvoicesApi,
  fetchMe,
  fetchOrdersApi,
  fetchPayablesApi,
  fetchRequestsApi,
  fetchSuppliersApi,
  updateCatalogItemApi,
  updateSupplierApi,
} from '@/lib/api'
import {
  ALL_SUPPLIER_CATEGORIES,
  formatCompactMoney,
  formatMoney,
} from '@/lib/domain'
import {
  confirmAction,
  getAppTokenSafe,
  seedUserProfiles,
  showToast,
} from '@/lib/dootask'
import {
  exportInvoicesCsv,
  exportInvoicesExcel,
  exportPayablesCsv,
  exportPayablesExcel,
} from '@/lib/export'
import { overlayCollisionPadding } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type {
  AccountPayable,
  ApprovalTier,
  CatalogItem,
  CatalogSummary,
  DashboardKpi,
  MeResponse,
  PayableSummary,
  PrItem,
  ProcurementAnalytics,
  PurchaseInvoice,
  PurchaseOrder,
  PurchaseRequest,
  Supplier,
  SupplierSummary,
} from '@/lib/types'

const RequestDetailDrawer = lazy(() =>
  import('@/components/RequestDetailDrawer').then((m) => ({
    default: m.RequestDetailDrawer,
  })),
)
const RequestFormDrawer = lazy(() =>
  import('@/components/RequestFormDrawer').then((m) => ({
    default: m.RequestFormDrawer,
  })),
)
const OrderDetailDrawer = lazy(() =>
  import('@/components/OrderDetailDrawer').then((m) => ({
    default: m.OrderDetailDrawer,
  })),
)
const SupplierFormDrawer = lazy(() =>
  import('@/components/SupplierFormDrawer').then((m) => ({
    default: m.SupplierFormDrawer,
  })),
)
const PayableDetailDrawer = lazy(() =>
  import('@/components/PayableDetailDrawer').then((m) => ({
    default: m.PayableDetailDrawer,
  })),
)
const CatalogFormDrawer = lazy(() =>
  import('@/components/CatalogFormDrawer').then((m) => ({
    default: m.CatalogFormDrawer,
  })),
)
const ApprovalRulesDrawer = lazy(() =>
  import('@/components/ApprovalRulesDrawer').then((m) => ({
    default: m.ApprovalRulesDrawer,
  })),
)

type ActiveTab = 'requests' | 'orders' | 'catalog' | 'suppliers' | 'payables'

const EMPTY_KPI: DashboardKpi = {
  pendingPrCount: 0,
  comparingPrCount: 0,
  activePoCount: 0,
  qcIssueCount: 0,
  totalPoAmount: 0,
  totalApUnpaid: 0,
  overdueApCount: 0,
  overdueApAmount: 0,
  activeSupplierCount: 0,
  avgOnTimeRate: 0,
  avgQcPassRate: 0,
  catalogCount: 0,
  openRmaCount: 0,
  totalSavingsAmount: 0,
  savingsRatePercent: 0,
  pendingInvoiceTotal: 0,
  rmaDeductionTotal: 0,
}

const EMPTY_CATALOG_SUMMARY: CatalogSummary = {
  totalCount: 0,
  activeCount: 0,
  categoryCount: 0,
  avgAgreementPrice: 0,
}

const EMPTY_SUP_SUMMARY: SupplierSummary = {
  totalCount: 0,
  activeCount: 0,
  topTierCount: 0,
  avgOnTimeRate: 0,
  avgQcPassRate: 0,
}

const EMPTY_AP_SUMMARY: PayableSummary = {
  totalOriginal: 0,
  totalRmaDeduction: 0,
  totalPayable: 0,
  totalPaid: 0,
  totalUnpaid: 0,
  totalInvoiced: 0,
  totalPendingInvoice: 0,
  overdueAmount: 0,
  overdueCount: 0,
}

export function ProcurementWorkbench() {
  const { locale, t } = useLocale()

  const [tab, setTab] = useState<ActiveTab>('requests')
  const [me, setMe] = useState<MeResponse | null>(null)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [exporting, setExporting] = useState(false)

  // Data slices
  const [kpi, setKpi] = useState<DashboardKpi>(EMPTY_KPI)
  const [requests, setRequests] = useState<Array<PurchaseRequest>>([])
  const [prCounts, setPrCounts] = useState<Record<string, number>>({})
  const [departments, setDepartments] = useState<Array<string>>([])

  const [orders, setOrders] = useState<Array<PurchaseOrder>>([])
  const [catalogItems, setCatalogItems] = useState<Array<CatalogItem>>([])
  const [allCatalog, setAllCatalog] = useState<Array<CatalogItem>>([])
  const [catalogSummary, setCatalogSummary] =
    useState<CatalogSummary>(EMPTY_CATALOG_SUMMARY)
  const [approvalTiers, setApprovalTiers] = useState<Array<ApprovalTier>>([])
  const [analytics, setAnalytics] = useState<ProcurementAnalytics | null>(null)
  const [allInvoices, setAllInvoices] = useState<Array<PurchaseInvoice>>([])
  const [suppliers, setSuppliers] = useState<Array<Supplier>>([])
  const [allSuppliers, setAllSuppliers] = useState<Array<Supplier>>([])
  const [supSummary, setSupSummary] =
    useState<SupplierSummary>(EMPTY_SUP_SUMMARY)
  const [payables, setPayables] = useState<Array<AccountPayable>>([])
  const [apSummary, setApSummary] = useState<PayableSummary>(EMPTY_AP_SUMMARY)

  // Filters
  const [keyword, setKeyword] = useState('')
  const [prStatus, setPrStatus] = useState('all')
  const [prUrgency, setPrUrgency] = useState('all')
  const [prDept, setPrDept] = useState('all')
  const [poStatus, setPoStatus] = useState('all')
  const [poSupplier, setPoSupplier] = useState('all')
  const [catCategory, setCatCategory] = useState('all')
  const [catStatus, setCatStatus] = useState('all')
  const [supTier, setSupTier] = useState('all')
  const [supCategory, setSupCategory] = useState('all')
  const [supStatus, setSupStatus] = useState('all')
  const [apStatus, setApStatus] = useState('all')
  const [apSupplier, setApSupplier] = useState('all')
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)

  // Drawers (lazy-mounted & kept mounted after first open to preserve exit animations)
  const [selectedPrId, setSelectedPrId] = useState<string | null>(null)
  const [prDetailMounted, setPrDetailMounted] = useState(false)

  const [prFormOpen, setPrFormOpen] = useState(false)
  const [prFormMounted, setPrFormMounted] = useState(false)
  const [editingPr, setEditingPr] = useState<PurchaseRequest | null>(null)
  const [editingPrItems, setEditingPrItems] = useState<
    Array<PrItem> | undefined
  >(undefined)

  const [selectedPoId, setSelectedPoId] = useState<string | null>(null)
  const [poDetailMounted, setPoDetailMounted] = useState(false)

  const [supFormOpen, setSupFormOpen] = useState(false)
  const [supFormMounted, setSupFormMounted] = useState(false)
  const [editingSup, setEditingSup] = useState<Supplier | null>(null)

  const [catFormOpen, setCatFormOpen] = useState(false)
  const [catFormMounted, setCatFormMounted] = useState(false)
  const [editingCat, setEditingCat] = useState<CatalogItem | null>(null)

  const [approvalRulesOpen, setApprovalRulesOpen] = useState(false)
  const [approvalRulesMounted, setApprovalRulesMounted] = useState(false)

  const [selectedApId, setSelectedApId] = useState<string | null>(null)
  const [apDetailMounted, setApDetailMounted] = useState(false)

  const openPrDetail = useCallback((id: string) => {
    setPrDetailMounted(true)
    setSelectedPrId(id)
  }, [])

  const openPrForm = useCallback(
    (pr: PurchaseRequest | null, items?: Array<PrItem>) => {
      setPrFormMounted(true)
      setEditingPr(pr)
      setEditingPrItems(items)
      setPrFormOpen(true)
    },
    [],
  )

  const openPoDetail = useCallback((id: string) => {
    setPoDetailMounted(true)
    setSelectedPoId(id)
  }, [])

  const openSupForm = useCallback((sup: Supplier | null) => {
    setSupFormMounted(true)
    setEditingSup(sup)
    setSupFormOpen(true)
  }, [])

  const openApDetail = useCallback((id: string) => {
    setApDetailMounted(true)
    setSelectedApId(id)
  }, [])

  const openCatForm = useCallback((cat: CatalogItem | null) => {
    setCatFormMounted(true)
    setEditingCat(cat)
    setCatFormOpen(true)
  }, [])

  const openApprovalRules = useCallback(() => {
    setApprovalRulesMounted(true)
    setApprovalRulesOpen(true)
  }, [])

  // Deep link (?tab=...&requestId=...&orderId=...&supplierId=...&payableId=...&catalogId=...)
  const deepLinkConsumedRef = useRef(false)
  useEffect(() => {
    if (typeof window === 'undefined' || !hasLoaded || deepLinkConsumedRef.current)
      return
    const url = new URL(window.location.href)
    const deepTab = url.searchParams.get('tab')
    const deepPr = url.searchParams.get('requestId')
    const deepPo = url.searchParams.get('orderId')
    const deepSup = url.searchParams.get('supplierId')
    const deepAp = url.searchParams.get('payableId')
    const deepCat = url.searchParams.get('catalogId')
    if (!deepTab && !deepPr && !deepPo && !deepSup && !deepAp && !deepCat) return
    deepLinkConsumedRef.current = true

    let nextTab: ActiveTab | null = null
    if (
      deepTab === 'requests' ||
      deepTab === 'orders' ||
      deepTab === 'catalog' ||
      deepTab === 'suppliers' ||
      deepTab === 'payables'
    ) {
      nextTab = deepTab
    } else if (deepPr) {
      nextTab = 'requests'
    } else if (deepPo) {
      nextTab = 'orders'
    } else if (deepSup) {
      nextTab = 'suppliers'
    } else if (deepAp) {
      nextTab = 'payables'
    } else if (deepCat) {
      nextTab = 'catalog'
    }
    if (nextTab) {
      setTab(nextTab)
    }
    if (deepPr) {
      openPrDetail(deepPr)
    } else if (deepPo) {
      openPoDetail(deepPo)
    } else if (deepSup) {
      const targetSup = allSuppliers.find((s) => s.id === deepSup)
      if (targetSup) {
        openSupForm(targetSup)
      }
    } else if (deepAp) {
      openApDetail(deepAp)
    } else if (deepCat) {
      const targetCat = allCatalog.find((c) => c.id === deepCat)
      if (targetCat) {
        openCatForm(targetCat)
      }
    }

    url.searchParams.delete('tab')
    url.searchParams.delete('requestId')
    url.searchParams.delete('orderId')
    url.searchParams.delete('supplierId')
    url.searchParams.delete('payableId')
    url.searchParams.delete('catalogId')
    window.history.replaceState(null, '', url.pathname + url.search + url.hash)
  }, [
    hasLoaded,
    allSuppliers,
    allCatalog,
    openPrDetail,
    openPoDetail,
    openSupForm,
    openApDetail,
    openCatForm,
  ])

  const reqSeqRef = useRef(0)

  const loadAll = useCallback(async () => {
    const seq = ++reqSeqRef.current
    try {
      const token = await getAppTokenSafe()
      const [
        meRes,
        prRes,
        poRes,
        catRes,
        allCatRes,
        tiersRes,
        analyticsRes,
        invRes,
        supRes,
        allSupRes,
        apRes,
      ] = await Promise.all([
        fetchMe({ token }).catch(() => null),
        fetchRequestsApi(
          {
            status: prStatus,
            urgency: prUrgency,
            department: prDept,
            keyword: tab === 'requests' ? keyword : '',
          },
          { token },
        ),
        fetchOrdersApi(
          {
            status: poStatus,
            supplierId: poSupplier,
            keyword: tab === 'orders' ? keyword : '',
          },
          { token },
        ),
        fetchCatalogApi(
          {
            category: catCategory,
            status: catStatus,
            keyword: tab === 'catalog' ? keyword : '',
          },
          { token },
        ),
        fetchCatalogApi({}, { token }),
        fetchApprovalTiersApi({ token }).catch(() => ({ tiers: [] })),
        fetchAnalyticsApi({ token }).catch(() => ({ analytics: null })),
        fetchInvoicesApi({}, { token }).catch(() => ({ items: [] })),
        fetchSuppliersApi(
          {
            status: supStatus,
            tier: supTier,
            category: supCategory,
            keyword: tab === 'suppliers' ? keyword : '',
          },
          { token },
        ),
        fetchSuppliersApi({}, { token }),
        fetchPayablesApi(
          {
            status: apStatus,
            supplierId: apSupplier,
            keyword: tab === 'payables' ? keyword : '',
          },
          { token },
        ),
      ])
      if (seq !== reqSeqRef.current) return
      if (meRes) {
        setMe(meRes)
        seedUserProfiles([
          {
            userid: meRes.userid,
            nickname: meRes.nickname,
            email: meRes.email,
            avatar: meRes.avatar,
          },
        ])
      }
      setRequests(prRes.items)
      setPrCounts(prRes.counts)
      setDepartments(prRes.departments)
      setKpi(prRes.kpi)
      setOrders(poRes.items)
      setCatalogItems(catRes.items)
      setCatalogSummary(catRes.summary)
      setAllCatalog(allCatRes.items)
      setApprovalTiers(tiersRes.tiers)
      if (analyticsRes.analytics) setAnalytics(analyticsRes.analytics)
      setAllInvoices(invRes.items)
      setSuppliers(supRes.items)
      setSupSummary(supRes.summary)
      setAllSuppliers(allSupRes.items)
      setPayables(apRes.items)
      setApSummary(apRes.summary)
      setHasLoaded(true)
    } catch (err) {
      if (seq === reqSeqRef.current) {
        setHasLoaded(true)
        await showToast('error', (err as Error).message)
      }
    }
  }, [
    tab,
    keyword,
    prStatus,
    prUrgency,
    prDept,
    poStatus,
    poSupplier,
    catCategory,
    catStatus,
    supStatus,
    supTier,
    supCategory,
    apStatus,
    apSupplier,
  ])

  useEffect(() => {
    void loadAll()
  }, [loadAll, refreshKey])

  const handleMutated = useCallback(() => {
    setRefreshKey((k) => k + 1)
  }, [])

  function switchTab(next: ActiveTab) {
    setTab(next)
    setKeyword('')
    setMobileFiltersOpen(false)
  }

  const activeFilterCount =
    (keyword.trim() ? 1 : 0) +
    (tab === 'requests'
      ? (prStatus !== 'all' ? 1 : 0) +
        (prUrgency !== 'all' ? 1 : 0) +
        (prDept !== 'all' ? 1 : 0)
      : tab === 'orders'
        ? (poStatus !== 'all' ? 1 : 0) + (poSupplier !== 'all' ? 1 : 0)
        : tab === 'catalog'
          ? (catCategory !== 'all' ? 1 : 0) + (catStatus !== 'all' ? 1 : 0)
          : tab === 'suppliers'
            ? (supTier !== 'all' ? 1 : 0) +
              (supCategory !== 'all' ? 1 : 0) +
              (supStatus !== 'all' ? 1 : 0)
            : (apStatus !== 'all' ? 1 : 0) + (apSupplier !== 'all' ? 1 : 0))

  function resetCurrentFilters() {
    setKeyword('')
    if (tab === 'requests') {
      setPrStatus('all')
      setPrUrgency('all')
      setPrDept('all')
    } else if (tab === 'orders') {
      setPoStatus('all')
      setPoSupplier('all')
    } else if (tab === 'catalog') {
      setCatCategory('all')
      setCatStatus('all')
    } else if (tab === 'suppliers') {
      setSupTier('all')
      setSupCategory('all')
      setSupStatus('all')
    } else {
      setApStatus('all')
      setApSupplier('all')
    }
  }

  async function handleToggleCatalogStatus(item: CatalogItem) {
    const nextStatus = item.status === 'active' ? 'inactive' : 'active'
    const ok = await confirmAction({
      title:
        nextStatus === 'inactive'
          ? locale === 'zh'
            ? '停用目录物料'
            : 'Disable Catalog Item'
          : locale === 'zh'
            ? '启用目录物料'
            : 'Enable Catalog Item',
      content:
        nextStatus === 'inactive'
          ? locale === 'zh'
            ? `停用后「${item.itemName}」将不再出现在新建请购点选列表中，确认继续？`
            : `Disabling "${item.itemName}" hides it from PR quick picker. Continue?`
          : locale === 'zh'
            ? `确认重新启用目录物料「${item.itemName}」？`
            : `Re-enable "${item.itemName}"?`,
      okType: nextStatus === 'inactive' ? 'warning' : 'primary',
    })
    if (!ok) return
    try {
      await updateCatalogItemApi(item.id, { status: nextStatus })
      await showToast('success', t('toast.saved'))
      handleMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleDeleteCatalogItem(item: CatalogItem) {
    const ok = await confirmAction({
      title: locale === 'zh' ? '删除目录物料' : 'Delete Catalog Item',
      content:
        locale === 'zh'
          ? `确认从物料目录中永久删除「${item.itemName}」(${item.sku})？`
          : `Permanently delete "${item.itemName}" (${item.sku})?`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteCatalogItemApi(item.id)
      await showToast('success', t('toast.deleted'))
      handleMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleToggleSupplierStatus(sup: Supplier) {
    const nextStatus = sup.status === 'active' ? 'inactive' : 'active'
    const ok = await confirmAction({
      title:
        nextStatus === 'inactive'
          ? locale === 'zh'
            ? '停用供应商'
            : 'Disable Supplier'
          : locale === 'zh'
            ? '重新启用供应商'
            : 'Enable Supplier',
      content:
        nextStatus === 'inactive'
          ? locale === 'zh'
            ? `停用后「${sup.name}」将无法参与新请购比价，确认继续？`
            : `Disabling "${sup.name}" prevents new quotes. Continue?`
          : locale === 'zh'
            ? `确认重新启用供应商「${sup.name}」？`
            : `Re-enable supplier "${sup.name}"?`,
      okType: nextStatus === 'inactive' ? 'warning' : 'primary',
    })
    if (!ok) return
    try {
      await updateSupplierApi(sup.id, { status: nextStatus })
      await showToast('success', t('toast.saved'))
      handleMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleDeleteSupplier(sup: Supplier) {
    const ok = await confirmAction({
      title: locale === 'zh' ? '删除供应商' : 'Delete Supplier',
      content:
        locale === 'zh'
          ? `确定删除供应商「${sup.name}」？若有关联采购订单请改用停用。`
          : `Delete supplier "${sup.name}"?`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteSupplierApi(sup.id)
      await showToast('success', t('toast.deleted'))
      handleMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleExportPayables(fmt: 'xlsx' | 'csv') {
    setExporting(true)
    try {
      if (fmt === 'xlsx') {
        await exportPayablesExcel(payables, locale)
      } else {
        await exportPayablesCsv(payables, locale)
      }
      await showToast('success', t('toast.exportSuccess'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setExporting(false)
    }
  }

  async function handleExportInvoices(fmt: 'xlsx' | 'csv') {
    if (allInvoices.length === 0) {
      await showToast(
        'warning',
        locale === 'zh' ? '暂无可导出的进项发票记录' : 'No invoices to export',
      )
      return
    }
    setExporting(true)
    try {
      if (fmt === 'xlsx') {
        await exportInvoicesExcel(allInvoices, locale)
      } else {
        await exportInvoicesCsv(allInvoices, locale)
      }
      await showToast('success', t('toast.exportSuccess'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setExporting(false)
    }
  }

  const tabs: Array<{
    key: ActiveTab
    label: string
    shortLabel: string
    badge?: number
    badgeTone?: 'warning' | 'danger' | 'info'
  }> = [
    {
      key: 'requests',
      label: t('tab.requests'),
      shortLabel: t('tab.requestsShort'),
      badge:
        kpi.pendingPrCount + kpi.comparingPrCount > 0
          ? kpi.pendingPrCount + kpi.comparingPrCount
          : undefined,
      badgeTone: 'info',
    },
    {
      key: 'orders',
      label: t('tab.orders'),
      shortLabel: t('tab.ordersShort'),
      badge: kpi.qcIssueCount > 0 ? kpi.qcIssueCount : undefined,
      badgeTone: 'warning',
    },
    {
      key: 'catalog',
      label: t('tab.catalog'),
      shortLabel: t('tab.catalogShort'),
    },
    {
      key: 'suppliers',
      label: t('tab.suppliers'),
      shortLabel: t('tab.suppliersShort'),
    },
    {
      key: 'payables',
      label: t('tab.payables'),
      shortLabel: t('tab.payablesShort'),
      badge: kpi.overdueApCount > 0 ? kpi.overdueApCount : undefined,
      badgeTone: 'danger',
    },
  ]

  const renderSegmentedTabs = (mobile = false) => (
    <div
      role="tablist"
      className={`inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none ${
        mobile ? 'w-full' : ''
      }`}
    >
      {tabs.map((tb) => {
        const active = tab === tb.key
        const badgeStyle =
          tb.badgeTone === 'danger'
            ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
            : tb.badgeTone === 'warning'
              ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
              : 'bg-[var(--info-soft)] text-[var(--info-text)]'
        return (
          <button
            key={tb.key}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => switchTab(tb.key)}
            className={`inline-flex h-[28px] items-center justify-center gap-1 rounded-[10px] text-[12px] font-medium leading-none transition-colors whitespace-nowrap ${
              mobile ? 'flex-1 px-1' : 'px-2.5 lg:px-3'
            } ${
              active
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            <span className="leading-none">
              {mobile ? tb.shortLabel : tb.label}
            </span>
            {tb.badge !== undefined && tb.badge > 0 && (
              <span
                className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${badgeStyle}`}
              >
                <span>{tb.badge}</span>
              </span>
            )}
          </button>
        )
      })}
    </div>
  )

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-transparent">
      {/* Immersive borderless transparent header aligned to capsule centerY */}
      <header className="proc-app-header">
        <div className="flex h-[var(--capsule-height,30px)] min-w-0 flex-1 items-center gap-2.5">
          {/* Flat solid 28x28 app logo */}
          <div
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px]"
            style={{ backgroundColor: '#3B6FD8' }}
          >
            <svg
              viewBox="0 0 128 128"
              fill="none"
              className="h-5 w-5"
              aria-hidden="true"
            >
              <rect x="30" y="34" width="68" height="72" rx="14" fill="#FFFFFF" />
              <path
                d="M48 34V29C48 23.477 52.477 19 58 19H70C75.523 19 80 23.477 80 29V34"
                stroke="#FFFFFF"
                strokeWidth="8"
                strokeLinecap="round"
              />
              <rect x="46" y="49" width="36" height="7" rx="3.5" fill="#3B6FD8" />
              <path
                d="M47 74L58 85L82 62"
                stroke="#3B6FD8"
                strokeWidth="7.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <h1 className="truncate text-[15px] font-semibold leading-none text-[var(--text)]">
            {t('app.title')}
          </h1>

          {/* Desktop segmented tabs */}
          <div className="ml-2 hidden md:block">
            {renderSegmentedTabs(false)}
          </div>
        </div>

        {/* Right Primary CTA strictly aligned with capsule height */}
        <div className="flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-2">
          {tab === 'catalog' ? (
            <button
              type="button"
              onClick={() => openCatForm(null)}
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-[12px] font-medium leading-none text-white transition-colors proc-hover-primary whitespace-nowrap select-none"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden leading-none sm:inline">
                {t('cta.newCatalogItem')}
              </span>
              <span className="leading-none sm:hidden">
                {t('cta.newRequestShort')}
              </span>
            </button>
          ) : tab === 'suppliers' ? (
            <button
              type="button"
              onClick={() => openSupForm(null)}
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-[12px] font-medium leading-none text-white transition-colors proc-hover-primary whitespace-nowrap select-none"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden leading-none sm:inline">
                {t('cta.newSupplier')}
              </span>
              <span className="leading-none sm:hidden">
                {t('cta.newRequestShort')}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openPrForm(null)}
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-[12px] font-medium leading-none text-white transition-colors proc-hover-primary whitespace-nowrap select-none"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden leading-none sm:inline">
                {t('cta.newRequest')}
              </span>
              <span className="leading-none sm:hidden">
                {t('cta.newRequestShort')}
              </span>
            </button>
          )}
        </div>
      </header>

      {/* Mobile dedicated segmented tab strip */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        {renderSegmentedTabs(true)}
      </div>

      {/* Main full-width scrollable workspace */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {/* TAB 1: PURCHASE REQUESTS & MULTI-SUPPLIER BIDDING */}
        {tab === 'requests' && (
          <div className="space-y-4">
            {/* 4 Borderless KPI Cards */}
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
              <button
                type="button"
                onClick={() => setPrStatus(prStatus === 'pending_approval' ? 'all' : 'pending_approval')}
                className="proc-card-hover rounded-2xl bg-[var(--block)] p-3.5 sm:p-4 text-left"
              >
                <div className="text-xs text-[var(--text-3)]">{t('kpi.pendingPr')}</div>
                <div className="mt-1.5 flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-2">
                  <span className="text-xl sm:text-2xl font-bold text-[var(--text)] whitespace-nowrap tabular-nums">
                    {kpi.pendingPrCount}
                  </span>
                  <span className="text-[11px] text-[var(--warning-text)] whitespace-nowrap">
                    {locale === 'zh' ? '待审核' : 'pending'}
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setPrStatus(prStatus === 'comparing' ? 'all' : 'comparing')}
                className="proc-card-hover rounded-2xl bg-[var(--block)] p-3.5 sm:p-4 text-left"
              >
                <div className="text-xs text-[var(--text-3)]">{t('kpi.comparingPr')}</div>
                <div className="mt-1.5 flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-2">
                  <span className="text-xl sm:text-2xl font-bold text-[var(--text)] whitespace-nowrap tabular-nums">
                    {kpi.comparingPrCount}
                  </span>
                  <span className="text-[11px] text-[var(--info-text)] whitespace-nowrap">
                    {locale === 'zh' ? '多方比价' : 'bidding'}
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => switchTab('orders')}
                className="proc-card-hover rounded-2xl bg-[var(--block)] p-3.5 sm:p-4 text-left"
              >
                <div className="text-xs text-[var(--text-3)]">{t('kpi.totalPoAmount')}</div>
                <div className="mt-1.5 flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-2">
                  <span className="text-xl sm:text-2xl font-bold text-[var(--text)] whitespace-nowrap tabular-nums">
                    {formatCompactMoney(kpi.totalPoAmount)}
                  </span>
                  <span className="text-[11px] text-[var(--primary-text)] whitespace-nowrap tabular-nums">
                    {kpi.activePoCount} {locale === 'zh' ? '单执行中' : 'active'}
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => switchTab(kpi.qcIssueCount > 0 ? 'orders' : 'payables')}
                className="proc-card-hover rounded-2xl bg-[var(--block)] p-3.5 sm:p-4 text-left"
              >
                <div className="text-xs text-[var(--text-3)]">
                  {kpi.qcIssueCount > 0 ? t('kpi.qcIssues') : t('kpi.apOverdue')}
                </div>
                <div className="mt-1.5 flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-2">
                  <span
                    className={`text-xl sm:text-2xl font-bold whitespace-nowrap tabular-nums ${
                      kpi.qcIssueCount > 0 || kpi.overdueApCount > 0
                        ? 'text-[var(--danger-text)]'
                        : 'text-[var(--text)]'
                    }`}
                  >
                    {kpi.qcIssueCount > 0 ? kpi.qcIssueCount : kpi.overdueApCount}
                  </span>
                  <span className="text-[11px] text-[var(--text-3)] whitespace-nowrap">
                    {kpi.qcIssueCount > 0
                      ? locale === 'zh'
                        ? '可一键转任务'
                        : 'escalate ready'
                      : formatCompactMoney(kpi.overdueApAmount)}
                  </span>
                </div>
              </button>
            </div>

            {/* Spend & Cost-Savings Analytics Panel */}
            <SpendSavingsPanel analytics={analytics} defaultOpen={true} />

            {/* Filter Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-1 flex-wrap items-center gap-2">
                <div className="relative min-w-0 flex-1 basis-full md:basis-64 md:max-w-xs">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                  <input
                    type="text"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    placeholder={t('filter.searchPr')}
                    className="proc-input with-icon bg-[var(--block)]"
                  />
                  {keyword && (
                    <button
                      type="button"
                      onClick={() => setKeyword('')}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--text-3)] hover:text-[var(--text)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setMobileFiltersOpen((v) => !v)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--block)] px-3.5 text-xs font-medium text-[var(--text-2)] md:hidden"
                >
                  <Filter className="h-3.5 w-3.5" />
                  <span>{t('filter.more')}</span>
                  {activeFilterCount > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none text-[var(--primary-text)] tabular-nums">
                      <span>{activeFilterCount}</span>
                    </span>
                  )}
                </button>

                <div
                  className={`${
                    mobileFiltersOpen ? 'flex' : 'hidden'
                  } w-full flex-wrap items-center gap-2 md:flex md:w-auto`}
                >
                  <AppSelect
                    variant="pill"
                    value={prStatus}
                    onValueChange={setPrStatus}
                    options={[
                      {
                        value: 'all',
                        label: `${t('pr.status.all')} (${prCounts.all ?? 0})`,
                      },
                      {
                        value: 'pending_approval',
                        label: `${t('pr.status.pending_approval')} (${prCounts.pending_approval ?? 0})`,
                      },
                      {
                        value: 'comparing',
                        label: `${t('pr.status.comparing')} (${prCounts.comparing ?? 0})`,
                      },
                      {
                        value: 'ordered',
                        label: `${t('pr.status.ordered')} (${prCounts.ordered ?? 0})`,
                      },
                      {
                        value: 'draft',
                        label: `${t('pr.status.draft')} (${prCounts.draft ?? 0})`,
                      },
                      {
                        value: 'rejected',
                        label: `${t('pr.status.rejected')} (${prCounts.rejected ?? 0})`,
                      },
                    ]}
                  />
                  <AppSelect
                    variant="pill"
                    value={prUrgency}
                    onValueChange={setPrUrgency}
                    options={[
                      { value: 'all', label: t('pr.urgency.all') },
                      { value: 'normal', label: t('pr.urgency.normal') },
                      { value: 'urgent', label: t('pr.urgency.urgent') },
                      { value: 'critical', label: t('pr.urgency.critical') },
                    ]}
                  />
                  <AppSelect
                    variant="pill"
                    value={prDept}
                    onValueChange={setPrDept}
                    options={[
                      { value: 'all', label: t('filter.allDepartments') },
                      ...departments.map((d) => ({ value: d, label: d })),
                    ]}
                  />
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={resetCurrentFilters}
                      className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-[var(--text-3)] transition-colors hover:text-[var(--text)]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>{t('filter.reset')}</span>
                    </button>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={openApprovalRules}
                className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--block)] px-3.5 text-xs font-medium text-[var(--text-2)] transition-colors proc-hover-block hover:text-[var(--text)] whitespace-nowrap"
              >
                <GitBranch className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                <span>{t('cta.approvalRules')}</span>
              </button>
            </div>

            {/* Desktop Table / Mobile Cards */}
            {!hasLoaded ? (
              <div className="rounded-2xl bg-[var(--block)] p-6 text-center text-xs text-[var(--text-3)]">
                {locale === 'zh' ? '加载中...' : 'Loading...'}
              </div>
            ) : requests.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] py-14 text-center text-xs text-[var(--text-3)]">
                {t('empty.pr')}
              </div>
            ) : (
              <>
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                            {t('col.title')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('col.department')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('col.neededDate')}
                          </th>
                          <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                            {t('col.estAmount')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('col.quotes')}
                          </th>
                          <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">
                            {t('col.status')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {requests.map((pr) => (
                          <tr
                            key={pr.id}
                            onClick={() => openPrDetail(pr.id)}
                            className="cursor-pointer transition-colors proc-hover-block"
                          >
                            <td className="py-3.5 pl-4 pr-3">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-[var(--text)]">
                                  {pr.title}
                                </span>
                                <UrgencyBadge urgency={pr.urgency} />
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                                {pr.prNo} · {pr.itemCount}{' '}
                                {locale === 'zh' ? '项物料' : 'items'}
                                {pr.totalSteps > 1
                                  ? ` · ${locale === 'zh' ? '审批 ' : 'Step '}${pr.currentStepNo}/${pr.totalSteps}`
                                  : ''}
                              </div>
                            </td>
                            <td className="px-3 py-3.5 whitespace-nowrap">
                              <div className="text-[var(--text)]">
                                {pr.department}
                              </div>
                              <div className="mt-0.5">
                                <UserChip
                                  userid={pr.requesterId}
                                  name={pr.requesterName}
                                />
                              </div>
                            </td>
                            <td className="px-3 py-3.5 text-[var(--text-2)] whitespace-nowrap tabular-nums">
                              {pr.neededDate}
                            </td>
                            <td className="px-3 py-3.5 text-right font-semibold text-[var(--text)] whitespace-nowrap tabular-nums">
                              {formatMoney(pr.estimatedTotal)}
                            </td>
                            <td className="px-3 py-3.5 whitespace-nowrap">
                              {pr.quoteCount > 0 ? (
                                <span className="inline-flex h-[22px] items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)] tabular-nums">
                                  {pr.quoteCount}{' '}
                                  {locale === 'zh' ? '家报价对比' : 'quotes'}
                                </span>
                              ) : (
                                <span className="text-[var(--text-3)]">—</span>
                              )}
                            </td>
                            <td className="py-3.5 pl-3 pr-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                <PrStatusBadge status={pr.status} />
                                <ChevronRight className="h-4 w-4 text-[var(--text-4)]" />
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Mobile Block Cards */}
                <div className="space-y-2.5 md:hidden">
                  {requests.map((pr) => (
                    <button
                      key={pr.id}
                      type="button"
                      onClick={() => openPrDetail(pr.id)}
                      className="proc-card-hover block w-full rounded-2xl bg-[var(--block)] p-4 text-left"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold text-[var(--text)]">
                              {pr.title}
                            </span>
                            <UrgencyBadge urgency={pr.urgency} />
                          </div>
                          <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                            {pr.prNo} · {pr.department}
                          </div>
                        </div>
                        <PrStatusBadge status={pr.status} />
                      </div>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[var(--text)] tabular-nums">
                          {formatMoney(pr.estimatedTotal)}
                        </span>
                        <div className="flex items-center gap-2 text-[11px] text-[var(--text-3)] tabular-nums">
                          {pr.quoteCount > 0 && (
                            <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 font-medium text-[var(--primary-text)]">
                              {pr.quoteCount}{' '}
                              {locale === 'zh' ? '家比价' : 'quotes'}
                            </span>
                          )}
                          <span>{pr.neededDate}</span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 2: PURCHASE ORDERS & GRN/QC */}
        {tab === 'orders' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-0 flex-1 basis-full md:basis-64 md:max-w-xs">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder={t('filter.searchPo')}
                  className="proc-input with-icon bg-[var(--block)]"
                />
              </div>
              <AppSelect
                variant="pill"
                value={poStatus}
                onValueChange={setPoStatus}
                options={[
                  { value: 'all', label: t('po.status.all') },
                  { value: 'pending_confirm', label: t('po.status.pending_confirm') },
                  { value: 'ordered', label: t('po.status.ordered') },
                  { value: 'partial_received', label: t('po.status.partial_received') },
                  { value: 'completed', label: t('po.status.completed') },
                  { value: 'cancelled', label: t('po.status.cancelled') },
                ]}
              />
              <AppSelect
                variant="pill"
                value={poSupplier}
                onValueChange={setPoSupplier}
                options={[
                  { value: 'all', label: t('filter.allSuppliers') },
                  ...allSuppliers.map((s) => ({ value: s.id, label: s.name })),
                ]}
              />
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={resetCurrentFilters}
                  className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-[var(--text-3)] hover:text-[var(--text)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{t('filter.reset')}</span>
                </button>
              )}
            </div>

            {orders.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] py-14 text-center text-xs text-[var(--text-3)]">
                {t('empty.po')}
              </div>
            ) : (
              <>
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                            {t('col.poNo')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('col.supplier')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('col.expectedDate')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('col.deliveryProgress')}
                          </th>
                          <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                            {t('col.totalAmount')}
                          </th>
                          <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">
                            {t('col.status')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {orders.map((po) => {
                          const pct =
                            po.totalOrderedQty > 0
                              ? Math.min(
                                  100,
                                  Math.round(
                                    (po.totalReceivedQty / po.totalOrderedQty) *
                                      100,
                                  ),
                                )
                              : 0
                          return (
                            <tr
                              key={po.id}
                              onClick={() => openPoDetail(po.id)}
                              className="cursor-pointer transition-colors proc-hover-block"
                            >
                              <td className="py-3.5 pl-4 pr-3 whitespace-nowrap">
                                <div className="flex items-center gap-1.5 font-semibold text-[var(--text)] tabular-nums">
                                  <span>{po.poNo}</span>
                                  {po.hasOpenQcIssue && (
                                    <span
                                      title={
                                        locale === 'zh'
                                          ? '存在质检异常待跟进'
                                          : 'Open QC Issue'
                                      }
                                      className="size-2 shrink-0 rounded-full bg-[var(--danger)]"
                                    />
                                  )}
                                </div>
                                <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                                  {po.department}
                                  {po.prNo ? ` · ${po.prNo}` : ''}
                                </div>
                              </td>
                              <td className="px-3 py-3.5">
                                <div className="font-medium text-[var(--text)]">
                                  {po.supplierName}
                                </div>
                                <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                                  {po.paymentTerms}
                                </div>
                              </td>
                              <td className="px-3 py-3.5 text-[var(--text-2)] whitespace-nowrap tabular-nums">
                                {po.expectedDeliveryDate || '—'}
                              </td>
                              <td className="px-3 py-3.5 whitespace-nowrap">
                                <div className="flex items-center gap-2">
                                  <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[var(--fill)]">
                                    <div
                                      className="h-full rounded-full bg-[var(--brand)]"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                  <span className="text-[11px] text-[var(--text-2)] tabular-nums">
                                    {po.totalReceivedQty}/{po.totalOrderedQty}
                                  </span>
                                  {po.totalDefectQty > 0 && (
                                    <span className="rounded-full bg-[var(--danger-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--danger-text)] tabular-nums">
                                      {locale === 'zh' ? '不良 ' : 'Def '}
                                      {po.totalDefectQty}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-3 py-3.5 text-right font-semibold text-[var(--text)] whitespace-nowrap tabular-nums">
                                {formatMoney(po.totalAmount)}
                              </td>
                              <td className="py-3.5 pl-3 pr-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-2">
                                  <PoStatusBadge status={po.status} />
                                  <ChevronRight className="h-4 w-4 text-[var(--text-4)]" />
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Mobile Cards */}
                <div className="space-y-2.5 md:hidden">
                  {orders.map((po) => (
                    <button
                      key={po.id}
                      type="button"
                      onClick={() => openPoDetail(po.id)}
                      className="proc-card-hover block w-full rounded-2xl bg-[var(--block)] p-4 text-left"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)] tabular-nums">
                            <span>{po.poNo}</span>
                            {po.hasOpenQcIssue && (
                              <span className="size-2 shrink-0 rounded-full bg-[var(--danger)]" />
                            )}
                          </div>
                          <div className="mt-0.5 truncate text-xs text-[var(--text-2)]">
                            {po.supplierName}
                          </div>
                        </div>
                        <PoStatusBadge status={po.status} />
                      </div>
                      <div className="mt-3 flex items-center justify-between text-xs tabular-nums">
                        <span className="font-semibold text-[var(--text)]">
                          {formatMoney(po.totalAmount)}
                        </span>
                        <span className="text-[11px] text-[var(--text-3)]">
                          {locale === 'zh' ? '到货 ' : 'Recv '}
                          {po.totalReceivedQty}/{po.totalOrderedQty}
                          {po.totalDefectQty > 0
                            ? ` · ${locale === 'zh' ? '不良' : 'Def'} ${po.totalDefectQty}`
                            : ''}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 3: PROCUREMENT CATALOG & AGREEMENT PRICING */}
        {tab === 'catalog' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
              <div className="rounded-2xl bg-[var(--block)] p-3.5 sm:p-4">
                <div className="text-xs text-[var(--text-3)]">
                  {locale === 'zh' ? '目录物料总数' : 'Catalog Items'}
                </div>
                <div className="mt-1.5 text-xl sm:text-2xl font-bold text-[var(--text)] tabular-nums">
                  {catalogSummary.activeCount}
                  <span className="ml-1.5 text-xs font-normal text-[var(--text-3)]">
                    / {catalogSummary.totalCount}
                  </span>
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--block)] p-3.5 sm:p-4">
                <div className="text-xs text-[var(--text-3)]">
                  {locale === 'zh' ? '覆盖品类' : 'Categories'}
                </div>
                <div className="mt-1.5 text-xl sm:text-2xl font-bold text-[var(--primary-text)] tabular-nums">
                  {catalogSummary.categoryCount}
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--block)] p-3.5 sm:p-4">
                <div className="text-xs text-[var(--text-3)]">
                  {locale === 'zh' ? '协议均价' : 'Avg Agreement Price'}
                </div>
                <div className="mt-1.5 text-xl sm:text-2xl font-bold text-[var(--text)] whitespace-nowrap tabular-nums">
                  {formatCompactMoney(catalogSummary.avgAgreementPrice)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => openPrForm(null)}
                className="proc-card-hover rounded-2xl bg-[var(--block)] p-3.5 sm:p-4 text-left"
              >
                <div className="text-xs text-[var(--text-3)]">
                  {locale === 'zh' ? '快捷填单' : 'Quick Request'}
                </div>
                <div className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold text-[var(--primary-text)]">
                  <BookOpen className="h-4 w-4 shrink-0" />
                  <span>
                    {locale === 'zh' ? '点选目录发起请购' : 'Create PR from Catalog'}
                  </span>
                </div>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-0 flex-1 basis-full md:basis-64 md:max-w-xs">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder={t('filter.searchCatalog')}
                  className="proc-input with-icon bg-[var(--block)]"
                />
              </div>
              <AppSelect
                variant="pill"
                value={catCategory}
                onValueChange={setCatCategory}
                options={[
                  { value: 'all', label: t('sup.category.all') },
                  ...ALL_SUPPLIER_CATEGORIES.map((c) => ({
                    value: c,
                    label: t(`sup.category.${c}`),
                  })),
                ]}
              />
              <AppSelect
                variant="pill"
                value={catStatus}
                onValueChange={setCatStatus}
                options={[
                  { value: 'all', label: t('sup.status.all') },
                  { value: 'active', label: locale === 'zh' ? '已启用' : 'Active' },
                  { value: 'inactive', label: locale === 'zh' ? '已停用' : 'Inactive' },
                ]}
              />
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={resetCurrentFilters}
                  className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-[var(--text-3)] hover:text-[var(--text)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{t('filter.reset')}</span>
                </button>
              )}
            </div>

            {catalogItems.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] py-14 text-center text-xs text-[var(--text-3)]">
                {t('empty.catalog')}
              </div>
            ) : (
              <>
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                            {locale === 'zh' ? 'SKU / 物料品名与规格' : 'SKU / Item & Spec'}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {locale === 'zh' ? '首选协议供应商' : 'Preferred Supplier'}
                          </th>
                          <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                            {locale === 'zh' ? '协议参考价' : 'Agreement Price'}
                          </th>
                          <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                            {locale === 'zh' ? '最近 / 最低成交价' : 'Last / Lowest'}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {locale === 'zh' ? '协议有效期' : 'Valid Until'}
                          </th>
                          <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">
                            {t('col.actions')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {catalogItems.map((item) => (
                          <tr
                            key={item.id}
                            className="transition-colors proc-hover-block"
                          >
                            <td className="py-3.5 pl-4 pr-3">
                              <div className="flex items-center gap-2">
                                <span className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-2)] tabular-nums">
                                  {item.sku}
                                </span>
                                <span className="font-semibold text-[var(--text)]">
                                  {item.itemName}
                                </span>
                                {item.status === 'inactive' && (
                                  <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[10px] text-[var(--text-3)]">
                                    {t('sup.status.inactive')}
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                                {item.spec || '—'} · {item.unit} ·{' '}
                                {t(`sup.category.${item.category}`)}
                              </div>
                            </td>
                            <td className="px-3 py-3.5 whitespace-nowrap text-[var(--text-2)]">
                              {item.preferredSupplierName || '—'}
                            </td>
                            <td className="px-3 py-3.5 text-right whitespace-nowrap tabular-nums">
                              <span className="font-semibold text-[var(--primary-text)]">
                                {formatMoney(item.agreementPrice)}
                              </span>
                              <span className="text-[11px] text-[var(--text-3)]">
                                /{item.unit}
                              </span>
                            </td>
                            <td className="px-3 py-3.5 text-right whitespace-nowrap tabular-nums">
                              <div className="text-[var(--text-2)]">
                                {item.lastPrice > 0 ? formatMoney(item.lastPrice) : '—'}
                              </div>
                              <div className="text-[10px] text-[var(--text-3)]">
                                {locale === 'zh' ? '最低 ' : 'Min '}
                                {item.lowestPrice > 0 ? formatMoney(item.lowestPrice) : '—'}
                              </div>
                            </td>
                            <td className="px-3 py-3.5 whitespace-nowrap text-[var(--text-2)] tabular-nums">
                              {item.validTo || '—'}
                            </td>
                            <td className="py-3.5 pl-3 pr-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openCatForm(item)}
                                  title={t('action.edit')}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] proc-hover-fill"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleToggleCatalogStatus(item)}
                                  title={
                                    item.status === 'active'
                                      ? t('action.disable')
                                      : t('action.enable')
                                  }
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] proc-hover-fill"
                                >
                                  <Power className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteCatalogItem(item)}
                                  title={t('action.delete')}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Mobile Cards */}
                <div className="space-y-2.5 md:hidden">
                  {catalogItems.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => openCatForm(item)}
                      className="proc-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-2)] tabular-nums">
                              {item.sku}
                            </span>
                            <span className="text-sm font-semibold text-[var(--text)]">
                              {item.itemName}
                            </span>
                          </div>
                          <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
                            {item.spec || '—'} · {item.preferredSupplierName || '—'}
                          </div>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <div className="text-sm font-bold text-[var(--primary-text)]">
                            {formatMoney(item.agreementPrice)}
                          </div>
                          <div className="text-[10px] text-[var(--text-3)]">
                            /{item.unit}
                          </div>
                        </div>
                      </div>
                      <div className="mt-2.5 flex items-center justify-between text-[11px] text-[var(--text-3)] tabular-nums">
                        <span>
                          {locale === 'zh' ? '历史最低 ' : 'Min '}
                          {formatMoney(item.lowestPrice)}
                        </span>
                        <span>
                          {locale === 'zh' ? '有效至 ' : 'Until '}
                          {item.validTo || '—'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 4: SUPPLIERS & PERFORMANCE RATING */}
        {tab === 'suppliers' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">
                  {t('kpi.suppliersActive')}
                </div>
                <div className="mt-1.5 text-2xl font-bold text-[var(--text)] tabular-nums">
                  {supSummary.activeCount}
                  <span className="ml-1.5 text-xs font-normal text-[var(--text-3)]">
                    / {supSummary.totalCount}
                  </span>
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">
                  {t('kpi.topTier')}
                </div>
                <div className="mt-1.5 text-2xl font-bold text-[var(--primary-text)] tabular-nums">
                  {supSummary.topTierCount}
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">
                  {t('kpi.onTimeRate')}
                </div>
                <div className="mt-1.5 text-2xl font-bold text-[var(--text)] tabular-nums">
                  {supSummary.avgOnTimeRate.toFixed(1)}%
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">
                  {t('kpi.qcPassRate')}
                </div>
                <div className="mt-1.5 text-2xl font-bold text-[var(--text)] tabular-nums">
                  {supSummary.avgQcPassRate.toFixed(1)}%
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-0 flex-1 basis-full md:basis-64 md:max-w-xs">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder={t('filter.searchSup')}
                  className="proc-input with-icon bg-[var(--block)]"
                />
              </div>
              <AppSelect
                variant="pill"
                value={supTier}
                onValueChange={setSupTier}
                options={[
                  { value: 'all', label: t('sup.tier.all') },
                  { value: 'S', label: 'S 级' },
                  { value: 'A', label: 'A 级' },
                  { value: 'B', label: 'B 级' },
                  { value: 'C', label: 'C 级' },
                ]}
              />
              <AppSelect
                variant="pill"
                value={supCategory}
                onValueChange={setSupCategory}
                options={[
                  { value: 'all', label: t('sup.category.all') },
                  ...ALL_SUPPLIER_CATEGORIES.map((c) => ({
                    value: c,
                    label: t(`sup.category.${c}`),
                  })),
                ]}
              />
              <AppSelect
                variant="pill"
                value={supStatus}
                onValueChange={setSupStatus}
                options={[
                  { value: 'all', label: t('sup.status.all') },
                  { value: 'active', label: t('sup.status.active') },
                  { value: 'inactive', label: t('sup.status.inactive') },
                ]}
              />
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={resetCurrentFilters}
                  className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-[var(--text-3)] hover:text-[var(--text)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{t('filter.reset')}</span>
                </button>
              )}
            </div>

            {suppliers.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] py-14 text-center text-xs text-[var(--text-3)]">
                {t('empty.sup')}
              </div>
            ) : (
              <>
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                            {t('col.supplier')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('col.contact')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('col.terms')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('col.rating')}
                          </th>
                          <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">
                            {t('col.actions')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {suppliers.map((sup) => (
                          <tr
                            key={sup.id}
                            className="transition-colors proc-hover-block"
                          >
                            <td className="py-3.5 pl-4 pr-3">
                              <div className="flex items-center gap-2">
                                <Building2 className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                                <span className="font-semibold text-[var(--text)]">
                                  {sup.name}
                                </span>
                                <SupplierTierBadge tier={sup.computedTier} />
                                {sup.status === 'inactive' && (
                                  <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[10px] text-[var(--text-3)]">
                                    {t('sup.status.inactive')}
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                                {sup.code} · {t(`sup.category.${sup.category}`)} ·{' '}
                                {sup.orderCount}{' '}
                                {locale === 'zh' ? '笔订单' : 'POs'}
                              </div>
                            </td>
                            <td className="px-3 py-3.5 whitespace-nowrap">
                              <div className="text-[var(--text)]">
                                {sup.contactName || '—'}
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                                {sup.contactPhone || sup.contactEmail || '—'}
                              </div>
                            </td>
                            <td className="px-3 py-3.5 whitespace-nowrap">
                              <div className="text-[var(--text-2)]">
                                {sup.paymentTerms}
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                                {sup.bankName || '—'}
                              </div>
                            </td>
                            <td className="px-3 py-3.5 whitespace-nowrap">
                              <StarRatingDisplay rating={sup.starRating} />
                              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                                <span>
                                  {locale === 'zh' ? '准时 ' : 'OT '}
                                  <strong className="text-[var(--text-2)]">
                                    {sup.onTimeRate}%
                                  </strong>
                                </span>
                                <span>
                                  {locale === 'zh' ? '质检 ' : 'QC '}
                                  <strong className="text-[var(--text-2)]">
                                    {sup.qcPassRate}%
                                  </strong>
                                </span>
                                {sup.rmaCount > 0 && (
                                  <span className="rounded-full bg-[var(--danger-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--danger-text)]">
                                    RMA {sup.rmaCount} (-{sup.rmaQualityPenalty}%)
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3.5 pl-3 pr-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openSupForm(sup)}
                                  title={t('action.edit')}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] proc-hover-fill"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleToggleSupplierStatus(sup)
                                  }
                                  title={
                                    sup.status === 'active'
                                      ? t('action.disable')
                                      : t('action.enable')
                                  }
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] proc-hover-fill"
                                >
                                  <Power className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteSupplier(sup)}
                                  title={t('action.delete')}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Mobile Cards */}
                <div className="space-y-2.5 md:hidden">
                  {suppliers.map((sup) => (
                    <div
                      key={sup.id}
                      onClick={() => openSupForm(sup)}
                      className="proc-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-semibold text-[var(--text)]">
                              {sup.name}
                            </span>
                            <SupplierTierBadge tier={sup.computedTier} />
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                            {sup.code} · {t(`sup.category.${sup.category}`)} ·{' '}
                            {sup.paymentTerms}
                          </div>
                        </div>
                        <StarRatingDisplay rating={sup.starRating} />
                      </div>
                      <div className="mt-3 flex items-center justify-between text-[11px] text-[var(--text-2)] tabular-nums">
                        <span>
                          {sup.contactName} {sup.contactPhone}
                        </span>
                        <span>
                          {locale === 'zh' ? '准时' : 'OT'} {sup.onTimeRate}% ·{' '}
                          {locale === 'zh' ? '质检' : 'QC'} {sup.qcPassRate}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 4: ACCOUNTS PAYABLE LEDGER */}
        {tab === 'payables' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
              <div className="rounded-2xl bg-[var(--block)] p-3.5 sm:p-4">
                <div className="text-xs text-[var(--text-3)]">
                  {locale === 'zh' ? '应付账款总额' : 'Total Payable'}
                </div>
                <div className="mt-1.5 text-xl sm:text-2xl font-bold text-[var(--text)] whitespace-nowrap tabular-nums">
                  {formatCompactMoney(apSummary.totalPayable)}
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--block)] p-3.5 sm:p-4">
                <div className="text-xs text-[var(--text-3)]">
                  {locale === 'zh' ? '累计已付金额' : 'Total Paid'}
                </div>
                <div className="mt-1.5 text-xl sm:text-2xl font-bold text-[var(--primary-text)] whitespace-nowrap tabular-nums">
                  {formatCompactMoney(apSummary.totalPaid)}
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--block)] p-3.5 sm:p-4">
                <div className="text-xs text-[var(--text-3)]">
                  {t('kpi.apUnpaid')}
                </div>
                <div className="mt-1.5 text-xl sm:text-2xl font-bold text-[var(--text)] whitespace-nowrap tabular-nums">
                  {formatCompactMoney(apSummary.totalUnpaid)}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setApStatus(apStatus === 'overdue' ? 'all' : 'overdue')
                }
                className="proc-card-hover rounded-2xl bg-[var(--block)] p-3.5 sm:p-4 text-left"
              >
                <div className="text-xs text-[var(--text-3)]">
                  {t('kpi.apOverdue')}
                </div>
                <div className="mt-1.5 flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-2">
                  <span
                    className={`text-xl sm:text-2xl font-bold whitespace-nowrap tabular-nums ${
                      apSummary.overdueCount > 0
                        ? 'text-[var(--danger-text)]'
                        : 'text-[var(--text)]'
                    }`}
                  >
                    {formatCompactMoney(apSummary.overdueAmount)}
                  </span>
                  <span className="text-[11px] text-[var(--danger-text)] whitespace-nowrap tabular-nums">
                    {apSummary.overdueCount}{' '}
                    {locale === 'zh' ? '笔逾期' : 'overdue'}
                  </span>
                </div>
              </button>
            </div>

            {apSummary.overdueCount > 0 && (
              <div className="flex min-h-[48px] flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--danger-soft)] px-4 py-2.5 text-xs text-[var(--danger-text)]">
                <div className="flex items-center gap-2 font-medium">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    {locale === 'zh'
                      ? `当前有 ${apSummary.overdueCount} 笔应付账款已逾期，逾期未付总额 ${formatMoney(apSummary.overdueAmount)}，请及时安排财务结算。`
                      : `${apSummary.overdueCount} payable(s) are overdue totaling ${formatMoney(apSummary.overdueAmount)}.`}
                  </span>
                </div>
                {apStatus !== 'overdue' && (
                  <button
                    type="button"
                    onClick={() => setApStatus('overdue')}
                    className="inline-flex h-7 shrink-0 items-center rounded-lg bg-[var(--block)] px-2.5 text-[11px] font-semibold text-[var(--danger-text)]"
                  >
                    {locale === 'zh' ? '仅看逾期' : 'View Overdue'}
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-1 flex-wrap items-center gap-2">
                <div className="relative min-w-0 flex-1 basis-full md:basis-64 md:max-w-xs">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                  <input
                    type="text"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    placeholder={t('filter.searchAp')}
                    className="proc-input with-icon bg-[var(--block)]"
                  />
                </div>
                <AppSelect
                  variant="pill"
                  value={apStatus}
                  onValueChange={setApStatus}
                  options={[
                    { value: 'all', label: t('ap.status.all') },
                    { value: 'overdue', label: t('ap.status.overdue') },
                    { value: 'unpaid', label: t('ap.status.unpaid') },
                    { value: 'partial', label: t('ap.status.partial') },
                    { value: 'paid', label: t('ap.status.paid') },
                  ]}
                />
                <AppSelect
                  variant="pill"
                  value={apSupplier}
                  onValueChange={setApSupplier}
                  options={[
                    { value: 'all', label: t('filter.allSuppliers') },
                    ...allSuppliers.map((s) => ({ value: s.id, label: s.name })),
                  ]}
                />
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={resetCurrentFilters}
                    className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-[var(--text-3)] hover:text-[var(--text)]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{t('filter.reset')}</span>
                  </button>
                )}
              </div>

              {/* Export CSV / Excel Dropdown (AP + Purchase Invoices) */}
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <button
                    type="button"
                    disabled={
                      exporting ||
                      (payables.length === 0 && allInvoices.length === 0)
                    }
                    className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--block)] px-3.5 text-xs font-medium text-[var(--text-2)] transition-colors proc-hover-block hover:text-[var(--text)] disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{t('cta.export')}</span>
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    align="end"
                    sideOffset={4}
                    collisionPadding={overlayCollisionPadding()}
                    className="z-[120] min-w-52 rounded-xl bg-[var(--overlay)] p-1.5 text-[var(--text)]"
                    style={{ boxShadow: 'var(--overlay-shadow)' }}
                  >
                    <DropdownMenu.Item
                      onSelect={() => void handleExportPayables('xlsx')}
                      className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                    >
                      <FileSpreadsheet className="h-4 w-4 text-[var(--primary-text)]" />
                      <span>{t('cta.exportExcel')}</span>
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      onSelect={() => void handleExportPayables('csv')}
                      className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                    >
                      <FileText className="h-4 w-4 text-[var(--info-text)]" />
                      <span>{t('cta.exportCsv')}</span>
                    </DropdownMenu.Item>
                    <DropdownMenu.Separator className="my-1 h-px bg-[var(--separator)]" />
                    <DropdownMenu.Item
                      onSelect={() => void handleExportInvoices('xlsx')}
                      className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                    >
                      <Receipt className="h-4 w-4 text-[var(--primary-text)]" />
                      <span>{t('cta.exportInvoicesExcel')}</span>
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      onSelect={() => void handleExportInvoices('csv')}
                      className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                    >
                      <FileText className="h-4 w-4 text-[var(--warning-text)]" />
                      <span>{t('cta.exportInvoicesCsv')}</span>
                    </DropdownMenu.Item>
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            </div>

            {payables.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] py-14 text-center text-xs text-[var(--text-3)]">
                {t('empty.ap')}
              </div>
            ) : (
              <>
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                            {t('col.apNo')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('col.supplier')}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {t('col.dueDate')}
                          </th>
                          <th className="px-3 py-3 text-right font-medium whitespace-nowrap">
                            {t('col.paidUnpaid')}
                          </th>
                          <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">
                            {t('col.status')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {payables.map((ap) => (
                          <tr
                            key={ap.id}
                            onClick={() => openApDetail(ap.id)}
                            className="cursor-pointer transition-colors proc-hover-block"
                          >
                            <td className="py-3.5 pl-4 pr-3 whitespace-nowrap">
                              <div className="font-semibold text-[var(--text)] tabular-nums">
                                {ap.apNo}
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                                {ap.poNo}
                                {ap.invoiceNo ? ` · ${ap.invoiceNo}` : ''}
                              </div>
                            </td>
                            <td className="px-3 py-3.5">
                              <div className="font-medium text-[var(--text)]">
                                {ap.supplierName}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-3)] tabular-nums">
                                <span>
                                  {ap.paymentCount}{' '}
                                  {locale === 'zh' ? '笔付款' : 'payments'}
                                </span>
                                {ap.rmaDeductionAmount > 0 && (
                                  <span className="rounded-full bg-[var(--danger-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--danger-text)]">
                                    RMA -{formatMoney(ap.rmaDeductionAmount)}
                                  </span>
                                )}
                                {ap.pendingInvoiceAmount > 0.01 ? (
                                  <span className="rounded-full bg-[var(--warning-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--warning-text)]">
                                    {locale === 'zh' ? '待收票 ' : 'Uninv '}
                                    {formatCompactMoney(ap.pendingInvoiceAmount)}
                                  </span>
                                ) : (
                                  <span className="rounded-full bg-[var(--primary-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--primary-text)]">
                                    {locale === 'zh' ? '已齐票' : 'Invoiced'}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td
                              className={`px-3 py-3.5 whitespace-nowrap tabular-nums ${
                                ap.status === 'overdue'
                                  ? 'font-semibold text-[var(--danger-text)]'
                                  : 'text-[var(--text-2)]'
                              }`}
                            >
                              {ap.dueDate}
                            </td>
                            <td className="px-3 py-3.5 text-right whitespace-nowrap tabular-nums">
                              <div className="font-semibold text-[var(--text)]">
                                {formatMoney(ap.unpaidAmount)}
                              </div>
                              <div className="text-[11px] text-[var(--text-3)]">
                                {locale === 'zh' ? '已付 ' : 'Paid '}
                                {formatMoney(ap.paidAmount)} /{' '}
                                {formatMoney(ap.totalAmount)}
                              </div>
                            </td>
                            <td className="py-3.5 pl-3 pr-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                <ApStatusBadge
                                  status={ap.status}
                                  overdueDays={ap.overdueDays}
                                />
                                <ChevronRight className="h-4 w-4 text-[var(--text-4)]" />
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Mobile Cards */}
                <div className="space-y-2.5 md:hidden">
                  {payables.map((ap) => (
                    <button
                      key={ap.id}
                      type="button"
                      onClick={() => openApDetail(ap.id)}
                      className="proc-card-hover block w-full rounded-2xl bg-[var(--block)] p-4 text-left"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold text-[var(--text)] tabular-nums">
                            {ap.apNo}
                          </div>
                          <div className="mt-0.5 truncate text-xs text-[var(--text-2)]">
                            {ap.supplierName} · {ap.poNo}
                          </div>
                        </div>
                        <ApStatusBadge
                          status={ap.status}
                          overdueDays={ap.overdueDays}
                        />
                      </div>
                      <div className="mt-3 flex items-center justify-between text-xs tabular-nums">
                        <span className="font-semibold text-[var(--text)]">
                          {locale === 'zh' ? '未付 ' : 'Due '}
                          {formatMoney(ap.unpaidAmount)}
                        </span>
                        <span className="text-[11px] text-[var(--text-3)]">
                          {locale === 'zh' ? '到期 ' : 'By '}
                          {ap.dueDate}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </main>

      {/* Lazy-mounted drawers (isolated Suspense boundaries so loading a stacked drawer never hides the one beneath) */}
      {prDetailMounted && (
        <Suspense fallback={null}>
          <RequestDetailDrawer
            requestId={selectedPrId}
            refreshKey={refreshKey}
            suppliers={allSuppliers}
            onClose={() => setSelectedPrId(null)}
            onEdit={(pr, items) => {
              openPrForm(pr, items)
            }}
            onOpenOrder={(poId) => {
              openPoDetail(poId)
            }}
            onMutated={handleMutated}
          />
        </Suspense>
      )}
      {prFormMounted && (
        <Suspense fallback={null}>
          <RequestFormDrawer
            open={prFormOpen}
            editing={editingPr}
            editingItems={editingPrItems}
            me={me}
            departments={departments}
            catalogItems={allCatalog}
            approvalTiers={approvalTiers}
            onClose={() => setPrFormOpen(false)}
            onSaved={(pr) => {
              handleMutated()
              if (!selectedPrId) {
                openPrDetail(pr.id)
              }
            }}
          />
        </Suspense>
      )}
      {catFormMounted && (
        <Suspense fallback={null}>
          <CatalogFormDrawer
            open={catFormOpen}
            editing={editingCat}
            suppliers={allSuppliers}
            onClose={() => setCatFormOpen(false)}
            onSaved={handleMutated}
          />
        </Suspense>
      )}
      {approvalRulesMounted && (
        <Suspense fallback={null}>
          <ApprovalRulesDrawer
            open={approvalRulesOpen}
            onClose={() => setApprovalRulesOpen(false)}
            onSaved={(nextTiers) => {
              setApprovalTiers(nextTiers)
              handleMutated()
            }}
          />
        </Suspense>
      )}
      {poDetailMounted && (
        <Suspense fallback={null}>
          <OrderDetailDrawer
            orderId={selectedPoId}
            refreshKey={refreshKey}
            onClose={() => setSelectedPoId(null)}
            onOpenPayable={(apId) => {
              openApDetail(apId)
            }}
            onMutated={handleMutated}
          />
        </Suspense>
      )}
      {supFormMounted && (
        <Suspense fallback={null}>
          <SupplierFormDrawer
            open={supFormOpen}
            editing={editingSup}
            onClose={() => setSupFormOpen(false)}
            onSaved={handleMutated}
          />
        </Suspense>
      )}
      {apDetailMounted && (
        <Suspense fallback={null}>
          <PayableDetailDrawer
            payableId={selectedApId}
            refreshKey={refreshKey}
            onClose={() => setSelectedApId(null)}
            onMutated={handleMutated}
          />
        </Suspense>
      )}
    </div>
  )
}
