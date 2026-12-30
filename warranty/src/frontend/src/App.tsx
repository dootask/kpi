import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Bookmark,
  Download,
  FileCheck2,
  GitBranch,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { api, ApiError } from '@/lib/api'
import {
  hostConfirm,
  hostToast,
  initHostBridge,
  isHostEnvironment,
  promptDialog,
} from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  AuthUser,
  ClaimEventRecord,
  ClaimRecord,
  CoveredAssetRecord,
  MetricsResponse,
  OutboxRecord,
  PolicyRecord,
  RoleBindingRecord,
  SavedViewRecord,
} from '@/lib/types'
import { AppSelect } from '@/components/AppSelect'
import {
  claimStatusTone,
  CountBadge,
  formatYuan,
  SecondaryButton,
  StatusPill,
  verdictTone,
} from '@/components/CommonUI'

// Each lazy drawer is wrapped in its own independent <Suspense> (UI_GUIDELINES §4.3)
const ClaimDetailDrawer = lazy(() => import('@/components/ClaimDetailDrawer'))
const NewClaimDrawer = lazy(() => import('@/components/NewClaimDrawer'))
const PolicyDrawer = lazy(() => import('@/components/PolicyDrawer'))
const AssetCsvDrawer = lazy(() => import('@/components/AssetCsvDrawer'))
const RoleDrawer = lazy(() => import('@/components/RoleDrawer'))

type PrimaryTab = 'claims' | 'policies' | 'analytics' | 'governance'

function BrandMark() {
  return (
    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[#0E7490]">
      <svg
        viewBox="0 0 128 128"
        className="h-5 w-5"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M64 16L24 32v30c0 25 17 42 40 50 23-8 40-25 40-50V32L64 16z" />
        <path d="M46 64l12 12 24-24" />
      </svg>
    </span>
  )
}

export default function App() {
  const { t, lang, setLang } = useI18n()
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  const [tab, setTab] = useState<PrimaryTab>('claims')
  const [catalogSubTab, setCatalogSubTab] = useState<'policies' | 'assets'>(
    'policies',
  )

  const [me, setMe] = useState<AuthUser | null>(null)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')

  // Data slices
  const [claims, setClaims] = useState<ClaimRecord[]>([])
  const [policies, setPolicies] = useState<PolicyRecord[]>([])
  const [assets, setAssets] = useState<CoveredAssetRecord[]>([])
  const [metrics, setMetrics] = useState<MetricsResponse | null>(null)
  const [views, setViews] = useState<SavedViewRecord[]>([])
  const [outbox, setOutbox] = useState<OutboxRecord[]>([])
  const [auditEvents, setAuditEvents] = useState<ClaimEventRecord[]>([])
  const [roles, setRoles] = useState<RoleBindingRecord[]>([])

  // Structured filters (strictly no global search: protocol)
  const [serialFilter, setSerialFilter] = useState('')
  const [claimNoFilter, setClaimNoFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [policyFilter, setPolicyFilter] = useState('all')
  const [regionFilter, setRegionFilter] = useState('all')
  const [repeatOnly, setRepeatOnly] = useState(false)

  // Drawers
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [newClaimOpen, setNewClaimOpen] = useState(false)
  const [policyDrawerOpen, setPolicyDrawerOpen] = useState(false)
  const [policyBase, setPolicyBase] = useState<PolicyRecord | null>(null)
  const [assetDrawerOpen, setAssetDrawerOpen] = useState(false)
  const [roleDrawerOpen, setRoleDrawerOpen] = useState(false)
  const [highlightedPolicyId, setHighlightedPolicyId] = useState<string | null>(
    null,
  )
  const [highlightedAssetId, setHighlightedAssetId] = useState<string | null>(
    null,
  )

  const serialInputRef = useRef<HTMLInputElement | null>(null)
  const deepLinkConsumed = useRef(false)

  useEffect(() => {
    return initHostBridge({
      onTheme: (next) => setTheme(next),
      onLang: (next) => setLang(next),
    })
  }, [setLang])

  // Bare '/' shortcut focuses serial filter when not typing in an input (never Cmd/Ctrl+K)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (tab === 'claims' && serialInputRef.current) {
        e.preventDefault()
        serialInputRef.current.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [tab])

  const loadClaims = useCallback(async () => {
    const res = await api.listClaims({
      serialNo: serialFilter.trim(),
      claimNo: claimNoFilter.trim(),
      status: statusFilter,
      policyId: policyFilter,
      region: regionFilter,
      repeatOnly,
      page: 1,
      pageSize: 100,
    })
    setClaims(res.items)
  }, [serialFilter, claimNoFilter, statusFilter, policyFilter, regionFilter, repeatOnly])

  const loadAll = useCallback(async () => {
    if (!hasLoaded) setLoading(true)
    setErrorMsg('')
    try {
      const [meRes, polRes, astRes, metRes, viewRes, clmRes] = await Promise.all([
        api.getMe(),
        api.listPolicies(),
        api.listAssets(),
        api.getMetrics({ region: regionFilter }),
        api.listViews(),
        api.listClaims({
          serialNo: serialFilter.trim(),
          claimNo: claimNoFilter.trim(),
          status: statusFilter,
          policyId: policyFilter,
          region: regionFilter,
          repeatOnly,
          page: 1,
          pageSize: 100,
        }),
      ])
      setMe(meRes.user)
      setPolicies(polRes.items)
      setAssets(astRes.items)
      setMetrics(metRes)
      setViews(viewRes.items)
      setClaims(clmRes.items)
      setHasLoaded(true)
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : String(err)
      setErrorMsg(msg)
    } finally {
      setLoading(false)
    }
  }, [
    hasLoaded,
    serialFilter,
    claimNoFilter,
    statusFilter,
    policyFilter,
    regionFilter,
    repeatOnly,
  ])

  const loadGovernance = useCallback(async () => {
    try {
      const [obxRes, evtRes, roleRes] = await Promise.all([
        api.listOutbox(),
        api.listAuditEvents(80),
        api.listRoles(),
      ])
      setOutbox(obxRes.items)
      setAuditEvents(evtRes.items)
      setRoles(roleRes.items)
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  useEffect(() => {
    if (tab === 'governance') {
      void loadGovernance()
    }
  }, [tab, loadGovernance])

  // Consume deep-link query params from global federated search or bot cards
  // (?tab=...&sub=...&claim_id=...&claim=...&asset_id=...&serial_no=...&policy_id=...)
  // while preserving host params such as `theme` and `lang`.
  useEffect(() => {
    if (!hasLoaded || deepLinkConsumed.current) return
    const sp = new URLSearchParams(window.location.search)
    const tabParam = sp.get('tab')
    const subParam = sp.get('sub')
    const claimIdParam = sp.get('claim_id') || sp.get('claim')
    const assetIdParam = sp.get('asset_id')
    const serialParam = sp.get('serial_no')
    const policyIdParam = sp.get('policy_id')
    if (
      !tabParam &&
      !subParam &&
      !claimIdParam &&
      !assetIdParam &&
      !serialParam &&
      !policyIdParam
    ) {
      return
    }
    deepLinkConsumed.current = true
    sp.delete('tab')
    sp.delete('sub')
    sp.delete('claim_id')
    sp.delete('claim')
    sp.delete('asset_id')
    sp.delete('serial_no')
    sp.delete('policy_id')
    const nextSearch = sp.toString()
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    const validTabs: PrimaryTab[] = ['claims', 'policies', 'analytics', 'governance']
    if (tabParam && validTabs.includes(tabParam as PrimaryTab)) {
      setTab(tabParam as PrimaryTab)
    }
    if (subParam === 'policies' || subParam === 'assets') {
      setCatalogSubTab(subParam)
    }

    if (claimIdParam) {
      setTab('claims')
      setSelectedClaimId(claimIdParam)
      setDetailOpen(true)
    } else if (assetIdParam || serialParam) {
      setTab('policies')
      setCatalogSubTab('assets')
      const matched = assets.find(
        (a) =>
          (assetIdParam && a.id === assetIdParam) ||
          (serialParam && a.serialNo.toLowerCase() === serialParam.toLowerCase()),
      )
      if (matched) {
        setHighlightedAssetId(matched.id)
      } else if (assetIdParam) {
        setHighlightedAssetId(assetIdParam)
      }
    } else if (policyIdParam) {
      setTab('policies')
      setCatalogSubTab('policies')
      setHighlightedPolicyId(policyIdParam)
    }
  }, [hasLoaded, assets])

  // Smoothly scroll highlighted policy or asset into view after deep-link landing
  useEffect(() => {
    if (tab !== 'policies') return
    if (catalogSubTab === 'policies' && highlightedPolicyId) {
      const el = document.querySelector<HTMLElement>(
        `[data-policy-id="${CSS.escape(highlightedPolicyId)}"]`,
      )
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    } else if (catalogSubTab === 'assets' && highlightedAssetId) {
      const nodes = document.querySelectorAll<HTMLElement>(
        `[data-asset-id="${CSS.escape(highlightedAssetId)}"]`,
      )
      for (const el of nodes) {
        if (el.offsetParent !== null) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' })
          break
        }
      }
    }
  }, [tab, catalogSubTab, highlightedPolicyId, highlightedAssetId])

  const hasActiveFilters = useMemo(
    () =>
      serialFilter.trim() !== '' ||
      claimNoFilter.trim() !== '' ||
      statusFilter !== 'all' ||
      policyFilter !== 'all' ||
      regionFilter !== 'all' ||
      repeatOnly,
    [serialFilter, claimNoFilter, statusFilter, policyFilter, regionFilter, repeatOnly],
  )

  const resetFilters = () => {
    setSerialFilter('')
    setClaimNoFilter('')
    setStatusFilter('all')
    setPolicyFilter('all')
    setRegionFilter('all')
    setRepeatOnly(false)
  }

  const applySavedView = (v: SavedViewRecord) => {
    const f = v.filters || {}
    setSerialFilter(typeof f.serialNo === 'string' ? f.serialNo : '')
    setClaimNoFilter(typeof f.claimNo === 'string' ? f.claimNo : '')
    setStatusFilter(typeof f.status === 'string' && f.status ? f.status : 'all')
    setPolicyFilter(typeof f.policyId === 'string' && f.policyId ? f.policyId : 'all')
    setRegionFilter(typeof f.region === 'string' && f.region ? f.region : 'all')
    setRepeatOnly(Boolean(f.repeatOnly))
  }

  const handleSaveCurrentView = async () => {
    const name = await promptDialog({
      title: lang === 'zh' ? '保存筛选视图' : 'Save Filter View',
      value: repeatOnly
        ? lang === 'zh'
          ? '90天重复故障视图'
          : '90d Repeat Faults'
        : lang === 'zh'
          ? '自定义保修筛选视图'
          : 'Custom Warranty View',
      placeholder:
        lang === 'zh' ? '输入保存视图名称' : 'Enter saved view name',
    })
    if (!name || !name.trim()) return
    try {
      await api.createView({
        name: name.trim(),
        scope: 'claims',
        filters: {
          serialNo: serialFilter.trim(),
          claimNo: claimNoFilter.trim(),
          status: statusFilter === 'all' ? '' : statusFilter,
          policyId: policyFilter === 'all' ? '' : policyFilter,
          region: regionFilter === 'all' ? '' : regionFilter,
          repeatOnly,
        },
      })
      await hostToast('success', lang === 'zh' ? '筛选视图已保存' : 'View saved')
      const res = await api.listViews()
      setViews(res.items)
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    }
  }

  const handleDeleteView = async (id: string, name: string) => {
    const ok = await hostConfirm({
      title: lang === 'zh' ? '删除筛选视图' : 'Delete Saved View',
      content: lang === 'zh' ? `确认删除视图「${name}」？` : `Delete view "${name}"?`,
    })
    if (!ok) return
    try {
      await api.deleteView(id)
      const res = await api.listViews()
      setViews(res.items)
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    }
  }

  const handleExportClaimsCsv = async () => {
    const sp = new URLSearchParams()
    if (serialFilter.trim()) sp.set('serial_no', serialFilter.trim())
    if (claimNoFilter.trim()) sp.set('claim_no', claimNoFilter.trim())
    if (statusFilter !== 'all') sp.set('status', statusFilter)
    if (policyFilter !== 'all') sp.set('policy_id', policyFilter)
    if (regionFilter !== 'all') sp.set('region', regionFilter)
    if (repeatOnly) sp.set('repeat_only', 'true')
    const qs = sp.toString()
    try {
      await api.downloadCsv('claims.csv', qs ? `?${qs}` : '')
      await hostToast('success', lang === 'zh' ? '已按当前筛选口径导出 CSV' : 'CSV exported')
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    }
  }

  const handleExportMetricsCsv = async () => {
    const sp = new URLSearchParams()
    if (regionFilter !== 'all') sp.set('region', regionFilter)
    const qs = sp.toString()
    try {
      await api.downloadCsv('metrics.csv', qs ? `?${qs}` : '')
      await hostToast('success', lang === 'zh' ? '已导出固定分母分析报表' : 'Metrics CSV exported')
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    }
  }

  const handleRetryOutbox = async (id: string) => {
    try {
      const res = await api.retryOutbox(id)
      await hostToast(
        res.delivered ? 'success' : 'warning',
        res.delivered
          ? lang === 'zh'
            ? '通知已重新投递成功'
            : 'Notification delivered'
          : res.item.lastError || (lang === 'zh' ? '投递失败，可再次重试' : 'Delivery failed'),
      )
      await loadGovernance()
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    }
  }

  const handleRevokeRole = async (roleId: string, uid: number) => {
    const ok = await hostConfirm({
      title: lang === 'zh' ? '撤销角色授权' : 'Revoke Role',
      content:
        lang === 'zh'
          ? `确认撤销成员 #${uid} 的访问授权？撤销后将阻止未来访问，历史审批与操作快照完整保留。`
          : `Revoke access for user #${uid}? Historical snapshots remain intact.`,
    })
    if (!ok) return
    try {
      await api.revokeRole(roleId)
      await hostToast('success', lang === 'zh' ? '已撤销授权' : 'Role revoked')
      await loadGovernance()
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    }
  }

  const openClaimDetail = (id: string) => {
    setSelectedClaimId(id)
    setDetailOpen(true)
  }

  const failedOutboxCount = useMemo(
    () => outbox.filter((o) => o.status === 'failed').length,
    [outbox],
  )
  const repeatCount = metrics?.repeatClaimsTotal ?? 0

  const tabs: Array<{ key: PrimaryTab; label: string; badge?: number; badgeTone?: 'danger' | 'neutral' }> = [
    { key: 'claims', label: t('tabClaims'), badge: repeatCount > 0 ? repeatCount : undefined, badgeTone: 'danger' },
    { key: 'policies', label: t('tabPolicies') },
    { key: 'analytics', label: t('tabAnalytics') },
    { key: 'governance', label: t('tabGovernance'), badge: failedOutboxCount > 0 ? failedOutboxCount : undefined, badgeTone: 'danger' },
  ]

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      {!isHostEnvironment() ? (
        <Toaster
          theme={theme}
          position="top-center"
          richColors
          toastOptions={{
            style: {
              background: 'var(--overlay)',
              color: 'var(--text)',
              border: '1px solid var(--separator)',
            },
          }}
        />
      ) : null}

      {/* Top Application Header — transparent, aligned with host capsule */}
      <header className="wr-app-header">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <BrandMark />
          <h1 className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
            {t('appTitle')}
          </h1>

          {/* Desktop segmented tabs (strictly concentric radii: rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
          <nav
            aria-label="Primary"
            className="ml-2 hidden items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
          >
            {tabs.map((item) => {
              const active = tab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap select-none transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  <span className="leading-none">{item.label}</span>
                  {item.badge ? (
                    <CountBadge count={item.badge} tone={item.badgeTone} />
                  ) : null}
                </button>
              )
            })}
          </nav>
        </div>

        {/* Header primary CTA aligned to --capsule-height (30px) */}
        <div className="flex shrink-0 items-center gap-2">
          {tab === 'claims' && me?.canOperateClaims ? (
            <button
              type="button"
              onClick={() => setNewClaimOpen(true)}
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white whitespace-nowrap select-none hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] transition-colors"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{t('newClaim')}</span>
            </button>
          ) : null}
          {tab === 'policies' && me?.canManagePolicies ? (
            <button
              type="button"
              onClick={() => {
                if (catalogSubTab === 'policies') {
                  setPolicyBase(null)
                  setPolicyDrawerOpen(true)
                } else {
                  setAssetDrawerOpen(true)
                }
              }}
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white whitespace-nowrap select-none hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] transition-colors"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">
                {catalogSubTab === 'policies' ? t('newPolicy') : t('newAsset')}
              </span>
            </button>
          ) : null}
          {tab === 'governance' && me?.isAdmin ? (
            <button
              type="button"
              onClick={() => setRoleDrawerOpen(true)}
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white whitespace-nowrap select-none hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] transition-colors"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{t('grantRole')}</span>
            </button>
          ) : null}
        </div>
      </header>

      {/* Mobile primary tabs bar (<768px) */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="wr-no-scrollbar flex items-center gap-1 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] shrink-0 flex-1 items-center justify-center gap-1 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap select-none transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <span className="leading-none">{item.label}</span>
                {item.badge ? (
                  <CountBadge count={item.badge} tone={item.badgeTone} />
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Scrollable Workspace */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {errorMsg ? (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger-text)]">
            <span>{errorMsg}</span>
            <SecondaryButton size="sm" onClick={() => void loadAll()}>
              {lang === 'zh' ? '重试' : 'Retry'}
            </SecondaryButton>
          </div>
        ) : null}

        {/* TAB 1: CLAIMS */}
        {tab === 'claims' ? (
          <div className="space-y-4">
            {/* KPI Overview Strip */}
            <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
              <div className="wr-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span>{t('kpiActive')}</span>
                  <Wrench className="h-4 w-4 text-[var(--info-text)]" />
                </div>
                <div className="mt-2 text-2xl font-semibold leading-none tabular-nums text-[var(--text)]">
                  {metrics?.activeClaims ?? 0}
                </div>
                <div className="mt-1.5 text-[11px] text-[var(--text-3)]">
                  {lang === 'zh'
                    ? `总案件 ${metrics?.totalClaims ?? 0} · 已关闭 ${metrics?.closedClaims ?? 0}`
                    : `Total ${metrics?.totalClaims ?? 0} · Closed ${metrics?.closedClaims ?? 0}`}
                </div>
              </div>

              <div className="wr-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span>{t('kpiFtf')}</span>
                  <ShieldCheck className="h-4 w-4 text-[var(--primary-text)]" />
                </div>
                <div className="mt-2 text-2xl font-semibold leading-none tabular-nums text-[var(--text)]">
                  {(metrics?.firstTimeFixRatePct ?? 0).toFixed(1)}%
                </div>
                <div className="mt-1.5 text-[11px] text-[var(--text-3)]">
                  {t('kpiFixedDenom')}: {metrics?.denominatorCount ?? 0}
                </div>
              </div>

              <div
                role="button"
                tabIndex={0}
                onClick={() => setRepeatOnly((v) => !v)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setRepeatOnly((v) => !v)
                  }
                }}
                className={`wr-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-3.5 md:p-4 ${
                  repeatOnly ? 'ring-1 ring-[var(--danger)]' : ''
                }`}
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span>{t('kpiRepeat')}</span>
                  <AlertTriangle className="h-4 w-4 text-[var(--danger-text)]" />
                </div>
                <div className="mt-2 text-2xl font-semibold leading-none tabular-nums text-[var(--danger-text)]">
                  {metrics?.repeatClaimsTotal ?? 0}
                </div>
                <div className="mt-1.5 text-[11px] text-[var(--text-3)]">
                  {lang === 'zh' ? '点击快速筛查重复故障' : 'Click to filter repeat faults'}
                </div>
              </div>

              <div className="wr-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span>{t('kpiAvgHours')}</span>
                  <BarChart3 className="h-4 w-4 text-[var(--warning-text)]" />
                </div>
                <div className="mt-2 text-2xl font-semibold leading-none tabular-nums text-[var(--text)]">
                  {(metrics?.avgResolutionHours ?? 0).toFixed(1)}h
                </div>
                <div className="mt-1.5 text-[11px] text-[var(--text-3)]">
                  {lang === 'zh'
                    ? `已关闭成本 ${formatYuan(metrics?.closedPolicyCostCents ?? 0)}`
                    : `Closed cost ${formatYuan(metrics?.closedPolicyCostCents ?? 0)}`}
                </div>
              </div>
            </section>

            {/* Filter Toolbar + Saved Views */}
            <section className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-0 flex-1 basis-full sm:basis-[200px] sm:max-w-[230px]">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                  <input
                    ref={serialInputRef}
                    className="wr-input with-icon"
                    value={serialFilter}
                    onChange={(e) => setSerialFilter(e.target.value)}
                    placeholder={t('filterSerial')}
                    aria-label={t('filterSerial')}
                  />
                </div>
                <div className="min-w-0 flex-1 basis-[150px] sm:max-w-[180px]">
                  <input
                    className="wr-input"
                    value={claimNoFilter}
                    onChange={(e) => setClaimNoFilter(e.target.value)}
                    placeholder={t('filterClaimNo')}
                    aria-label={t('filterClaimNo')}
                  />
                </div>

                <AppSelect
                  variant="pill"
                  value={statusFilter}
                  onValueChange={setStatusFilter}
                  options={[
                    { value: 'all', label: t('allStatuses') },
                    { value: 'received', label: t('status_received') },
                    { value: 'verifying', label: t('status_verifying') },
                    { value: 'eligible', label: t('status_eligible') },
                    { value: 'ineligible', label: t('status_ineligible') },
                    { value: 'authorized', label: t('status_authorized') },
                    { value: 'in_repair', label: t('status_in_repair') },
                    { value: 'awaiting_customer', label: t('status_awaiting_customer') },
                    { value: 'completed', label: t('status_completed') },
                    { value: 'closed', label: t('status_closed') },
                    { value: 'on_hold', label: t('status_on_hold') },
                    { value: 'reopened', label: t('status_reopened') },
                  ]}
                />

                <AppSelect
                  variant="pill"
                  value={policyFilter}
                  onValueChange={setPolicyFilter}
                  options={[
                    { value: 'all', label: t('allPolicies') },
                    ...policies.map((p) => ({
                      value: p.id,
                      label: `${p.code} v${p.version}`,
                    })),
                  ]}
                />

                <AppSelect
                  variant="pill"
                  value={regionFilter}
                  onValueChange={setRegionFilter}
                  options={[
                    { value: 'all', label: t('allRegions') },
                    { value: '华南区', label: '华南区' },
                    { value: '华东区', label: '华东区' },
                    { value: '华北区', label: '华北区' },
                  ]}
                />

                <button
                  type="button"
                  onClick={() => setRepeatOnly((v) => !v)}
                  className={`inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap select-none transition-colors ${
                    repeatOnly
                      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                      : 'bg-[var(--block)] text-[var(--text-2)] wr-hover-block hover:text-[var(--text)]'
                  }`}
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>{t('repeatOnly')}</span>
                </button>

                {hasActiveFilters ? (
                  <SecondaryButton onClick={resetFilters}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t('reset')}
                  </SecondaryButton>
                ) : null}

                <div className="ml-auto flex items-center gap-2">
                  <SecondaryButton onClick={handleSaveCurrentView}>
                    <Bookmark className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{t('saveView')}</span>
                  </SecondaryButton>
                  {me?.canExport ? (
                    <SecondaryButton onClick={handleExportClaimsCsv}>
                      <Download className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">{t('exportCsv')}</span>
                    </SecondaryButton>
                  ) : null}
                </div>
              </div>

              {/* Saved views quick pills */}
              {views.length > 0 ? (
                <div className="wr-no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                  {views.map((v) => (
                    <span
                      key={v.id}
                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-[var(--block)] pl-2.5 pr-1.5 text-xs text-[var(--text-2)]"
                    >
                      <button
                        type="button"
                        onClick={() => applySavedView(v)}
                        className="hover:text-[var(--text)]"
                      >
                        {v.name}
                      </button>
                      {!v.isShared || me?.isAdmin ? (
                        <button
                          type="button"
                          aria-label={`Delete ${v.name}`}
                          onClick={() => handleDeleteView(v.id, v.name)}
                          className="rounded-full p-0.5 text-[var(--text-3)] hover:text-[var(--danger-text)]"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      ) : null}
                    </span>
                  ))}
                </div>
              ) : null}
            </section>

            {/* Claims List: Wide Table (>=768px) + Mobile Cards (<768px) */}
            {loading && !hasLoaded ? (
              <div className="space-y-2.5 rounded-2xl bg-[var(--block)] p-4">
                <div className="h-10 animate-pulse rounded-xl bg-[var(--fill)]" />
                <div className="h-10 animate-pulse rounded-xl bg-[var(--fill)]" />
                <div className="h-10 animate-pulse rounded-xl bg-[var(--fill)]" />
              </div>
            ) : claims.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] py-14 text-center text-sm text-[var(--text-3)]">
                {t('noClaims')}
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-[13px]">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-xs font-medium text-[var(--text-3)]">
                          <th className="whitespace-nowrap py-3 pr-3 pl-4">
                            {lang === 'zh' ? '案件号 / 序列号' : 'Claim / Serial'}
                          </th>
                          <th className="whitespace-nowrap px-3 py-3">
                            {lang === 'zh' ? '产品与故障码' : 'Product & Fault'}
                          </th>
                          <th className="whitespace-nowrap px-3 py-3">
                            {lang === 'zh' ? '客户 / 区域' : 'Customer / Region'}
                          </th>
                          <th className="whitespace-nowrap px-3 py-3">
                            {lang === 'zh' ? '资格结论' : 'Eligibility'}
                          </th>
                          <th className="whitespace-nowrap px-3 py-3">
                            {lang === 'zh' ? '状态' : 'Status'}
                          </th>
                          <th className="whitespace-nowrap px-3 py-3">
                            {lang === 'zh' ? '受理日期' : 'Received'}
                          </th>
                          <th className="whitespace-nowrap py-3 pr-4 pl-3 text-right">
                            {lang === 'zh' ? '操作' : 'Action'}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {claims.map((c) => (
                          <tr
                            key={c.id}
                            onClick={() => openClaimDetail(c.id)}
                            className="wr-hover-block cursor-pointer transition-colors"
                          >
                            <td className="py-3 pr-3 pl-4 align-middle">
                              <div className="flex items-center gap-1.5 font-medium tabular-nums text-[var(--text)]">
                                <span className="whitespace-nowrap">{c.claimNo}</span>
                                {c.isRepeatFault ? (
                                  <StatusPill tone="danger" label={t('repeatBadge')} />
                                ) : null}
                              </div>
                              <div className="mt-0.5 text-xs tabular-nums text-[var(--text-3)]">
                                {c.serialNo}
                              </div>
                            </td>
                            <td className="max-w-[260px] px-3 py-3 align-middle">
                              <div className="truncate font-medium text-[var(--text)]">
                                {c.productName}
                                <span className="ml-1.5 inline-flex rounded bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--text-2)]">
                                  {c.faultCode}
                                </span>
                              </div>
                              <div className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                                {c.faultSymptom}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 align-middle">
                              <div className="text-[var(--text)]">{c.customerName || '-'}</div>
                              <div className="mt-0.5 text-xs text-[var(--text-3)]">
                                {c.region} · {c.customerContact || '-'}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 align-middle">
                              <StatusPill
                                tone={verdictTone(c.eligibilityResult)}
                                label={t(`verdict_${c.eligibilityResult}`)}
                              />
                              {c.eligibilityPolicyVersion > 0 ? (
                                <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                                  v{c.eligibilityPolicyVersion}
                                </div>
                              ) : null}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 align-middle">
                              <StatusPill
                                tone={claimStatusTone(c.status)}
                                label={t(`status_${c.status}`)}
                              />
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 align-middle tabular-nums text-xs text-[var(--text-2)]">
                              {c.receivedAt.slice(0, 10)}
                            </td>
                            <td className="whitespace-nowrap py-3 pr-4 pl-3 text-right align-middle">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  openClaimDetail(c.id)
                                }}
                                className="rounded-lg bg-[var(--fill)] px-2.5 py-1 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button)]"
                              >
                                {lang === 'zh' ? '处理' : 'Open'}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Mobile Cards (<768px) */}
                <div className="space-y-2.5 md:hidden">
                  {claims.map((c) => (
                    <div
                      key={c.id}
                      onClick={() => openClaimDetail(c.id)}
                      className="wr-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold tabular-nums text-[var(--text)]">
                              {c.claimNo}
                            </span>
                            <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--text-2)]">
                              {c.faultCode}
                            </span>
                            {c.isRepeatFault ? (
                              <StatusPill tone="danger" label={t('repeatBadge')} />
                            ) : null}
                          </div>
                          <div className="mt-0.5 truncate text-xs text-[var(--text-2)]">
                            {c.serialNo} · {c.productName}
                          </div>
                        </div>
                        <StatusPill
                          tone={claimStatusTone(c.status)}
                          label={t(`status_${c.status}`)}
                        />
                      </div>
                      <p className="mt-2 line-clamp-2 text-xs text-[var(--text-2)]">
                        {c.faultSymptom}
                      </p>
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-2 text-[11px] text-[var(--text-3)] border-t border-[var(--separator)]">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <StatusPill
                            tone={verdictTone(c.eligibilityResult)}
                            label={t(`verdict_${c.eligibilityResult}`)}
                          />
                          <span>{c.customerName || c.region}</span>
                          <span className="tabular-nums">{c.receivedAt.slice(0, 10)}</span>
                        </div>
                        <span className="font-medium text-[var(--primary-text)]">
                          {lang === 'zh' ? '查看详情 →' : 'Open →'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        ) : null}

        {/* TAB 2: POLICIES & ASSETS */}
        {tab === 'policies' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
                <button
                  type="button"
                  onClick={() => setCatalogSubTab('policies')}
                  className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
                    catalogSubTab === 'policies'
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={
                    catalogSubTab === 'policies'
                      ? { boxShadow: 'var(--segment-shadow)' }
                      : undefined
                  }
                >
                  {t('subPolicies')} ({policies.length})
                </button>
                <button
                  type="button"
                  onClick={() => setCatalogSubTab('assets')}
                  className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
                    catalogSubTab === 'assets'
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={
                    catalogSubTab === 'assets'
                      ? { boxShadow: 'var(--segment-shadow)' }
                      : undefined
                  }
                >
                  {t('subAssets')} ({assets.length})
                </button>
              </div>
              <div className="flex items-center gap-2">
                {catalogSubTab === 'assets' && me?.canOperateClaims ? (
                  <SecondaryButton onClick={() => setAssetDrawerOpen(true)}>
                    <Upload className="h-3.5 w-3.5" />
                    {t('newAsset')}
                  </SecondaryButton>
                ) : null}
              </div>
            </div>

            {catalogSubTab === 'policies' ? (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {policies.map((p) => {
                  const isHighlighted = highlightedPolicyId === p.id
                  return (
                  <div
                    key={p.id}
                    data-policy-id={p.id}
                    onClick={() => {
                      if (isHighlighted) setHighlightedPolicyId(null)
                    }}
                    className={`wr-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4 transition-shadow ${
                      isHighlighted ? 'ring-2 ring-[var(--brand)]' : ''
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-[var(--text)]">
                              {p.name}
                            </span>
                            <StatusPill
                              tone={p.status === 'active' ? 'success' : 'neutral'}
                              label={`v${p.version} · ${p.status}`}
                            />
                          </div>
                          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                            <span className="tabular-nums">{p.code}</span>
                            <span>{p.productCategory}</span>
                            <span>{p.region} / {p.channel}</span>
                            <span className="tabular-nums">
                              {lang === 'zh' ? '生效' : 'Eff.'}: {p.effectiveFrom}
                            </span>
                          </div>
                        </div>
                        {me?.canManagePolicies ? (
                          <SecondaryButton
                            size="sm"
                            onClick={() => {
                              setPolicyBase(p)
                              setPolicyDrawerOpen(true)
                            }}
                          >
                            <GitBranch className="h-3.5 w-3.5" />
                            {t('publishVersion')}
                          </SecondaryButton>
                        ) : null}
                      </div>

                      <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-[var(--block-2)] p-2.5 text-xs">
                        <div>
                          <div className="text-[var(--text-3)]">
                            {lang === 'zh' ? '保修期限' : 'Duration'}
                          </div>
                          <div className="mt-0.5 font-semibold tabular-nums">
                            {p.durationMonths} {lang === 'zh' ? '个月' : 'mo'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[var(--text-3)]">
                            {lang === 'zh' ? '重复故障窗' : 'Repeat Win.'}
                          </div>
                          <div className="mt-0.5 font-semibold tabular-nums">
                            {p.repeatWindowDays} {lang === 'zh' ? '天' : 'd'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[var(--text-3)]">
                            {lang === 'zh' ? '单案上限' : 'Max Auth'}
                          </div>
                          <div className="mt-0.5 font-semibold tabular-nums">
                            {formatYuan(p.maxAuthAmountCents)}
                          </div>
                        </div>
                      </div>

                      {p.exclusions.length > 0 ? (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {p.exclusions.map((ex, i) => (
                            <span
                              key={i}
                              className="rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]"
                            >
                              {lang === 'zh' ? '排除：' : 'Excl: '}
                              {ex}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    {p.notes ? (
                      <div className="mt-3 border-t border-[var(--separator)] pt-2 text-xs text-[var(--text-3)]">
                        {p.notes}
                      </div>
                    ) : null}
                  </div>
                  )
                })}
              </div>
            ) : (
              <>
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-[13px]">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-xs font-medium text-[var(--text-3)]">
                          <th className="whitespace-nowrap py-3 pr-3 pl-4">
                            {lang === 'zh' ? '序列号 / 批次' : 'Serial / Batch'}
                          </th>
                          <th className="whitespace-nowrap px-3 py-3">
                            {lang === 'zh' ? '产品与供应商' : 'Product / Supplier'}
                          </th>
                          <th className="whitespace-nowrap px-3 py-3">
                            {lang === 'zh' ? '客户 / 凭证' : 'Customer / Proof'}
                          </th>
                          <th className="whitespace-nowrap px-3 py-3">
                            {lang === 'zh' ? '购机 / 到期' : 'Purchase / Expiry'}
                          </th>
                          <th className="whitespace-nowrap py-3 pr-4 pl-3">
                            {lang === 'zh' ? '状态 / 换新关联' : 'Status / Lineage'}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {assets.map((a) => {
                          const isHighlighted = highlightedAssetId === a.id
                          return (
                          <tr
                            key={a.id}
                            data-asset-id={a.id}
                            onClick={() => {
                              if (isHighlighted) setHighlightedAssetId(null)
                            }}
                            className={`wr-hover-block transition-colors ${
                              isHighlighted ? 'bg-[var(--primary-soft)]' : ''
                            }`}
                          >
                            <td className="whitespace-nowrap py-3 pr-3 pl-4">
                              <div className="font-medium tabular-nums text-[var(--text)]">
                                {a.serialNo}
                              </div>
                              <div className="text-xs text-[var(--text-3)]">{a.batchNo || '-'}</div>
                            </td>
                            <td className="px-3 py-3">
                              <div className="font-medium text-[var(--text)]">
                                {a.productName} {a.productModel}
                              </div>
                              <div className="text-xs text-[var(--text-3)]">
                                {a.supplier || '-'} · {a.region}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3">
                              <div>{a.customerName || '-'}</div>
                              <div className="text-xs text-[var(--text-3)]">
                                {a.salesProofRef || (lang === 'zh' ? '缺凭证' : 'Missing proof')}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 tabular-nums text-xs">
                              <div>{a.purchaseDate || '-'}</div>
                              <div className="text-[var(--text-3)]">
                                → {a.warrantyExpiresAt || '-'}
                              </div>
                            </td>
                            <td className="whitespace-nowrap py-3 pr-4 pl-3">
                              <StatusPill
                                tone={
                                  a.status === 'active'
                                    ? 'success'
                                    : a.status === 'replaced'
                                      ? 'warning'
                                      : 'neutral'
                                }
                                label={a.status}
                              />
                              {a.replacedByAssetId ? (
                                <div className="mt-0.5 text-[11px] text-[var(--warning-text)]">
                                  {lang === 'zh' ? '已一对一换新' : 'Replaced 1:1'}
                                </div>
                              ) : null}
                              {a.replacesAssetId ? (
                                <div className="mt-0.5 text-[11px] text-[var(--primary-text)]">
                                  {lang === 'zh' ? '换新顶替机' : 'Replacement Unit'}
                                </div>
                              ) : null}
                            </td>
                          </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="space-y-2.5 md:hidden">
                  {assets.map((a) => {
                    const isHighlighted = highlightedAssetId === a.id
                    return (
                    <div
                      key={a.id}
                      data-asset-id={a.id}
                      onClick={() => {
                        if (isHighlighted) setHighlightedAssetId(null)
                      }}
                      className={`rounded-2xl bg-[var(--block)] p-3.5 text-xs transition-shadow ${
                        isHighlighted ? 'ring-2 ring-[var(--brand)]' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold tabular-nums text-[var(--text)]">
                          {a.serialNo}
                        </span>
                        <StatusPill
                          tone={a.status === 'active' ? 'success' : 'warning'}
                          label={a.status}
                        />
                      </div>
                      <div className="mt-1 text-[var(--text)]">
                        {a.productName} · {a.productModel}
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[var(--text-3)]">
                        <span>{a.batchNo}</span>
                        <span>{a.supplier}</span>
                        <span className="tabular-nums">
                          {a.purchaseDate} → {a.warrantyExpiresAt}
                        </span>
                      </div>
                    </div>
                    )
                  })}
                </div>
              </>
            )}
          </div>
        ) : null}

        {/* TAB 3: ANALYTICS */}
        {tab === 'analytics' && metrics ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--block)] p-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                  <FileCheck2 className="h-4 w-4 text-[var(--primary-text)]" />
                  <span>
                    {lang === 'zh'
                      ? `统计口径：固定分母 = 已关闭案件（${metrics.denominatorCount} 件）`
                      : `Fixed Denominator: Closed Claims (${metrics.denominatorCount})`}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[var(--text-2)]">
                  {metrics.methodology} ({lang === 'zh' ? '时区' : 'TZ'}: {metrics.timezone})
                </p>
              </div>
              {me?.canExport ? (
                <SecondaryButton onClick={handleExportMetricsCsv}>
                  <Download className="h-3.5 w-3.5" />
                  {t('exportCsv')}
                </SecondaryButton>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-2)]">
                  {lang === 'zh' ? '索赔率（案件/资产）' : 'Claim Rate'}
                </div>
                <div className="mt-2 text-2xl font-semibold tabular-nums">
                  {metrics.claimRatePct.toFixed(1)}%
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)]">
                  {metrics.totalClaims} / {metrics.totalAssets}
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-2)]">{t('kpiFtf')}</div>
                <div className="mt-2 text-2xl font-semibold tabular-nums text-[var(--primary-text)]">
                  {metrics.firstTimeFixRatePct.toFixed(1)}%
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)]">
                  {t('kpiFixedDenom')}: {metrics.closedClaims}
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-2)]">{t('kpiAvgHours')}</div>
                <div className="mt-2 text-2xl font-semibold tabular-nums">
                  {metrics.avgResolutionHours.toFixed(1)}h
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)]">
                  {lang === 'zh' ? '受理至关闭平均耗时' : 'Received to Closed'}
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-2)]">
                  {lang === 'zh' ? '已关闭政策成本' : 'Closed Policy Cost'}
                </div>
                <div className="mt-2 text-2xl font-semibold tabular-nums">
                  {formatYuan(metrics.closedPolicyCostCents)}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)]">
                  {lang === 'zh' ? '总批准额度' : 'Total Auth'}:{' '}
                  {formatYuan(metrics.totalAuthorizedCents)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Supplier Trend */}
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <h3 className="mb-3 text-sm font-semibold text-[var(--text)]">
                  {lang === 'zh' ? '供应商质量与保修成本趋势' : 'Supplier Quality & Cost'}
                </h3>
                <div className="space-y-3">
                  {metrics.supplierTrends.map((s) => {
                    const pct =
                      metrics.totalClaims > 0
                        ? Math.round((s.totalClaims * 100) / metrics.totalClaims)
                        : 0
                    return (
                      <div key={s.supplier} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[var(--text)]">{s.supplier}</span>
                          <span className="tabular-nums text-[var(--text-2)]">
                            {s.totalClaims} {lang === 'zh' ? '件' : 'claims'} ·{' '}
                            {s.repeatClaims} {lang === 'zh' ? '重复' : 'repeat'} ·{' '}
                            {formatYuan(s.costCents)}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                          <div
                            className="h-full rounded-full bg-[var(--brand)]"
                            style={{ width: `${Math.max(8, pct)}%` }}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Batch & Policy Cost Breakdown */}
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <h3 className="mb-3 text-sm font-semibold text-[var(--text)]">
                  {lang === 'zh' ? '生产批次故障分布' : 'Production Batch Trend'}
                </h3>
                <div className="space-y-2.5">
                  {metrics.batchTrends.map((b) => (
                    <div
                      key={b.batchNo}
                      className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs"
                    >
                      <span className="font-medium tabular-nums text-[var(--text)]">
                        {b.batchNo}
                      </span>
                      <div className="flex items-center gap-2 tabular-nums">
                        <StatusPill
                          tone="neutral"
                          label={`${lang === 'zh' ? '总报修' : 'Total'} ${b.totalClaims}`}
                        />
                        <StatusPill
                          tone="success"
                          label={`${lang === 'zh' ? '已关闭' : 'Closed'} ${b.closedClaims}`}
                        />
                        {b.repeatClaims > 0 ? (
                          <StatusPill
                            tone="danger"
                            label={`${lang === 'zh' ? '重复' : 'Repeat'} ${b.repeatClaims}`}
                          />
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {/* TAB 4: OUTBOX, AUDIT & GOVERNANCE */}
        {tab === 'governance' ? (
          <div className="space-y-4">
            {/* Local Outbox */}
            <section className="rounded-2xl bg-[var(--block)] p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                  <Bell className="h-4 w-4 text-[var(--info-text)]" />
                  <span>
                    {lang === 'zh'
                      ? '本地通知 Outbox（防重投递、失败可见可重试）'
                      : 'Local Notification Outbox'}
                  </span>
                </div>
                <SecondaryButton size="sm" onClick={() => void loadGovernance()}>
                  <RefreshCw className="h-3.5 w-3.5" />
                </SecondaryButton>
              </div>
              <div className="space-y-2">
                {outbox.map((o) => (
                  <div
                    key={o.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-[var(--text)]">{o.title}</span>
                        <StatusPill
                          tone={
                            o.status === 'sent'
                              ? 'success'
                              : o.status === 'failed'
                                ? 'danger'
                                : 'warning'
                          }
                          label={o.status}
                        />
                      </div>
                      <div className="mt-0.5 text-[var(--text-2)]">{o.body}</div>
                      {o.lastError ? (
                        <div className="mt-0.5 text-[11px] text-[var(--danger-text)]">
                          {o.lastError}
                        </div>
                      ) : null}
                    </div>
                    {o.status !== 'sent' ? (
                      <SecondaryButton size="sm" onClick={() => handleRetryOutbox(o.id)}>
                        {t('retry')}
                      </SecondaryButton>
                    ) : null}
                  </div>
                ))}
              </div>
            </section>

            {/* Role & Export Authorization */}
            <section className="rounded-2xl bg-[var(--block)] p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                  <Shield className="h-4 w-4 text-[var(--primary-text)]" />
                  <span>
                    {lang === 'zh'
                      ? '角色、区域隔离与敏感导出授权（离职撤销保留快照）'
                      : 'Roles, Region Scope & Export Grants'}
                  </span>
                </div>
                {me?.isAdmin ? (
                  <SecondaryButton size="sm" onClick={() => setRoleDrawerOpen(true)}>
                    {t('grantRole')}
                  </SecondaryButton>
                ) : null}
              </div>
              {roles.length === 0 ? (
                <p className="text-xs text-[var(--text-3)]">
                  {lang === 'zh'
                    ? '当前采用宿主环境变量角色与系统管理员默认策略，可点击「新增授权」细化区域隔离与导出授权。'
                    : 'Using default host roles. Click Grant Role to configure regional scopes or export grants.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {roles.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold tabular-nums">#{r.userid}</span>
                        <StatusPill tone="info" label={r.role} />
                        <span>{r.regionScope || (lang === 'zh' ? '全区域' : 'All Regions')}</span>
                        {r.canExport ? (
                          <StatusPill tone="success" label={lang === 'zh' ? '可导出' : 'Export'} />
                        ) : null}
                        {r.canViewSensitive ? (
                          <StatusPill tone="warning" label={lang === 'zh' ? '完整联系方式' : 'PII'} />
                        ) : null}
                        {r.revokedAt ? (
                          <StatusPill tone="danger" label={lang === 'zh' ? '已撤销' : 'Revoked'} />
                        ) : null}
                      </div>
                      {me?.isAdmin && !r.revokedAt ? (
                        <SecondaryButton
                          size="sm"
                          danger
                          onClick={() => handleRevokeRole(r.id, r.userid)}
                        >
                          {t('revoke')}
                        </SecondaryButton>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Append-only Audit Events */}
            <section className="rounded-2xl bg-[var(--block)] p-4">
              <h3 className="mb-3 text-sm font-semibold text-[var(--text)]">
                {lang === 'zh' ? '全局追加写审计日志' : 'Append-Only Audit Log'}
              </h3>
              <div className="space-y-1.5">
                {auditEvents.slice(0, 25).map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-start justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="text-[var(--text)]">{ev.summary}</div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                        {ev.actorName} · {ev.eventType}
                      </div>
                    </div>
                    <span className="shrink-0 tabular-nums text-[11px] text-[var(--text-3)]">
                      {ev.createdAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        ) : null}
      </main>

      {/* Independent <Suspense> boundary per lazy drawer (UI_GUIDELINES §4.3) */}
      <Suspense fallback={null}>
        <ClaimDetailDrawer
          open={detailOpen}
          claimId={selectedClaimId}
          onClose={() => setDetailOpen(false)}
          policies={policies}
          currentUser={me}
          onMutated={() => {
            void loadAll()
            void loadClaims()
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <NewClaimDrawer
          open={newClaimOpen}
          onClose={() => setNewClaimOpen(false)}
          assets={assets}
          onCreated={(id) => {
            void loadAll()
            openClaimDetail(id)
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <PolicyDrawer
          open={policyDrawerOpen}
          onClose={() => setPolicyDrawerOpen(false)}
          basePolicy={policyBase}
          onSaved={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <AssetCsvDrawer
          open={assetDrawerOpen}
          onClose={() => setAssetDrawerOpen(false)}
          policies={policies}
          onSaved={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <RoleDrawer
          open={roleDrawerOpen}
          onClose={() => setRoleDrawerOpen(false)}
          onSaved={() => void loadGovernance()}
        />
      </Suspense>
    </div>
  )
}
