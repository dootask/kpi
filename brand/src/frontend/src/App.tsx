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
  BookOpen,
  FolderKanban,
  Images,
  ListChecks,
  Plus,
  ShieldCheck,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { api, ApiError } from '@/lib/api'
import { HostProvider, showToast, useHost } from '@/lib/dootask'
import { I18nProvider, useI18n } from '@/lib/i18n'
import type {
  AuditEvent,
  Brand,
  BrandAsset,
  Collection,
  DashboardSummary,
  ExportRun,
  GuidelineVersion,
  License,
  LicenseAlert,
  Rendition,
  RenditionPreset,
  ShareGrant,
} from '@/lib/types'
import { AssetsTab } from '@/pages/AssetsTab'
import { CollectionsTab } from '@/pages/CollectionsTab'
import { GuidelinesTab } from '@/pages/GuidelinesTab'
import { JobsTab } from '@/pages/JobsTab'
import { PublicPortalPage } from '@/pages/PublicPortalPage'
import { RightsTab } from '@/pages/RightsTab'

// Multiple React.lazy drawers/modals - each mounted inside its own independent <Suspense>
const AssetDetailDrawer = lazy(() =>
  import('@/components/AssetDetailDrawer').then((m) => ({
    default: m.AssetDetailDrawer,
  })),
)
const AssetFormDrawer = lazy(() =>
  import('@/components/AssetFormDrawer').then((m) => ({
    default: m.AssetFormDrawer,
  })),
)
const GuidelineFormDrawer = lazy(() =>
  import('@/components/GuidelineFormDrawer').then((m) => ({
    default: m.GuidelineFormDrawer,
  })),
)
const LicenseFormDrawer = lazy(() =>
  import('@/components/LicenseFormDrawer').then((m) => ({
    default: m.LicenseFormDrawer,
  })),
)
const CollectionFormDrawer = lazy(() =>
  import('@/components/CollectionFormDrawer').then((m) => ({
    default: m.CollectionFormDrawer,
  })),
)
const PresetFormDrawer = lazy(() =>
  import('@/components/PresetFormDrawer').then((m) => ({
    default: m.PresetFormDrawer,
  })),
)
const ImportCsvDrawer = lazy(() =>
  import('@/components/ImportCsvDrawer').then((m) => ({
    default: m.ImportCsvDrawer,
  })),
)
const SharePortalModal = lazy(() =>
  import('@/components/SharePortalModal').then((m) => ({
    default: m.SharePortalModal,
  })),
)

type TabKey = 'assets' | 'guidelines' | 'rights' | 'collections' | 'jobs'

function extractPublicToken(): string | null {
  if (typeof window === 'undefined') return null
  const m = window.location.pathname.match(/\/public\/brand\/([^/?#]+)/)
  return m ? decodeURIComponent(m[1]) : null
}

function BrandWorkspace() {
  const { status: hostStatus, theme } = useHost()
  const { locale, t } = useI18n()

  const [tab, setTab] = useState<TabKey>('assets')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState('')

  // Data state
  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null)
  const [brands, setBrands] = useState<Brand[]>([])
  const [assets, setAssets] = useState<BrandAsset[]>([])
  const [guidelines, setGuidelines] = useState<GuidelineVersion[]>([])
  const [licenses, setLicenses] = useState<License[]>([])
  const [alerts, setAlerts] = useState<LicenseAlert[]>([])
  const [presets, setPresets] = useState<RenditionPreset[]>([])
  const [renditions, setRenditions] = useState<Rendition[]>([])
  const [collections, setCollections] = useState<Collection[]>([])
  const [shares, setShares] = useState<ShareGrant[]>([])
  const [exportsList, setExportsList] = useState<ExportRun[]>([])
  const [audits, setAudits] = useState<AuditEvent[]>([])

  // Filters
  const [filterBrand, setFilterBrand] = useState('all')
  const [filterType, setFilterType] = useState('all')
  const [filterLicense, setFilterLicense] = useState('all')
  const [searchQuery, setSearchQuery] = useState('')

  // Independent drawer/modal states
  const [detailAssetId, setDetailAssetId] = useState<string | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [newAssetOpen, setNewAssetOpen] = useState(false)
  const [importCsvOpen, setImportCsvOpen] = useState(false)
  const [newGuidelineOpen, setNewGuidelineOpen] = useState(false)
  const [newLicenseOpen, setNewLicenseOpen] = useState(false)
  const [newCollectionOpen, setNewCollectionOpen] = useState(false)
  const [newPresetOpen, setNewPresetOpen] = useState(false)
  const [shareModalOpen, setShareModalOpen] = useState(false)
  const [activeShare, setActiveShare] = useState<ShareGrant | null>(null)
  const deepLinkConsumed = useRef(false)

  const loadAll = useCallback(
    async (silent = false) => {
      if (!silent && !hasLoaded) setLoading(true)
      setAuthError('')
      try {
        const [
          dashRes,
          brandsRes,
          assetsRes,
          gdlRes,
          licRes,
          alertRes,
          presetRes,
          rendRes,
          collRes,
          shareRes,
          expRes,
          audRes,
        ] = await Promise.all([
          api.getDashboard(),
          api.listBrands(),
          api.listAssets({
            brand_id: filterBrand === 'all' ? '' : filterBrand,
            type: filterType === 'all' ? '' : filterType,
            license_status: filterLicense === 'all' ? '' : filterLicense,
            q: searchQuery.trim(),
          }),
          api.listGuidelines(),
          api.listLicenses(),
          api.listLicenseAlerts(),
          api.listPresets(),
          api.listRenditions(),
          api.listCollections(),
          api.listShares(),
          api.listExports(),
          api.listAuditEvents(),
        ])
        setDashboard(dashRes)
        setBrands(brandsRes.items || [])
        setAssets(assetsRes.items || [])
        setGuidelines(gdlRes.items || [])
        setLicenses(licRes.items || [])
        setAlerts(alertRes.items || [])
        setPresets(presetRes.items || [])
        setRenditions(rendRes.items || [])
        setCollections(collRes.items || [])
        setShares(shareRes.items || [])
        setExportsList(expRes.items || [])
        setAudits(audRes.items || [])
        setHasLoaded(true)
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setAuthError(t('standaloneHint'))
        } else {
          await showToast('error', (err as Error).message)
        }
      } finally {
        setLoading(false)
      }
    },
    [filterBrand, filterType, filterLicense, searchQuery, hasLoaded, t],
  )

  useEffect(() => {
    if (hostStatus === 'loading') return
    void loadAll(hasLoaded)
  }, [hostStatus, filterBrand, filterType, filterLicense, searchQuery])

  // Consume deep-link query params from global unified search
  useEffect(() => {
    if (!hasLoaded || authError || deepLinkConsumed.current) return
    const sp = new URLSearchParams(window.location.search)
    const tabParam = sp.get('tab')
    const assetId = sp.get('asset_id')
    const guidelineId = sp.get('guideline_id')
    const collectionId = sp.get('collection_id')
    const licenseId = sp.get('license_id')
    const presetId = sp.get('preset_id')

    if (!tabParam && !assetId && !guidelineId && !collectionId && !licenseId && !presetId) {
      return
    }
    deepLinkConsumed.current = true
    for (const k of ['tab', 'asset_id', 'guideline_id', 'collection_id', 'license_id', 'preset_id']) {
      sp.delete(k)
    }
    const nextUrl = `${window.location.pathname}${sp.toString() ? `?${sp.toString()}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    if (assetId) {
      setTab('assets')
      setDetailAssetId(assetId)
      setDetailOpen(true)
    } else if (guidelineId) {
      setTab('guidelines')
    } else if (collectionId) {
      setTab('collections')
    } else if (licenseId) {
      setTab('rights')
    } else if (presetId) {
      setTab('jobs')
    } else if (
      tabParam === 'assets' ||
      tabParam === 'guidelines' ||
      tabParam === 'rights' ||
      tabParam === 'collections' ||
      tabParam === 'jobs'
    ) {
      setTab(tabParam)
    }
  }, [hasLoaded, authError])

  const navItems: Array<{
    key: TabKey
    label: string
    icon: React.ComponentType<{ className?: string }>
    badge?: number
  }> = useMemo(
    () => [
      { key: 'assets', label: t('navAssets'), icon: Images },
      { key: 'guidelines', label: t('navGuidelines'), icon: BookOpen },
      {
        key: 'rights',
        label: t('navRights'),
        icon: ShieldCheck,
        badge: alerts.length > 0 ? alerts.length : undefined,
      },
      { key: 'collections', label: t('navCollections'), icon: FolderKanban },
      { key: 'jobs', label: t('navJobs'), icon: ListChecks },
    ],
    [t, alerts.length],
  )

  const fontAssets = useMemo(
    () => assets.filter((a) => a.type === 'font'),
    [assets],
  )

  const handlePrimaryCta = () => {
    switch (tab) {
      case 'guidelines':
        setNewGuidelineOpen(true)
        break
      case 'rights':
        setNewLicenseOpen(true)
        break
      case 'collections':
        setNewCollectionOpen(true)
        break
      case 'jobs':
        setNewPresetOpen(true)
        break
      default:
        setNewAssetOpen(true)
        break
    }
  }

  const primaryCtaLabel = useMemo(() => {
    switch (tab) {
      case 'guidelines':
        return t('newGuideline')
      case 'rights':
        return t('newLicense')
      case 'collections':
        return t('newCollection')
      case 'jobs':
        return t('newPreset')
      default:
        return t('newAsset')
    }
  }, [tab, t])

  return (
    <div className="flex h-full min-h-0 flex-col bg-transparent text-[var(--text)]">
      {/* Transparent Top Header aligned with host capsule */}
      <header className="dam-app-header">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {/* Flat solid-color 28x28 app icon + title */}
          <div className="flex shrink-0 items-center gap-2.5 select-none">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2563EB] text-white">
              <svg
                viewBox="0 0 128 128"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="24" y="26" width="80" height="76" rx="16" />
                <path d="M24 78l22-20 18 18 12-10 28 22" />
                <circle cx="48" cy="48" r="7" fill="currentColor" stroke="none" />
              </svg>
            </div>
            <h1 className="truncate text-[15px] font-semibold leading-none text-[var(--text)]">
              {t('appTitle')}
            </h1>
          </div>

          {/* Desktop Concentric Segmented Navigation (hidden on mobile) */}
          <nav
            aria-label="Primary"
            className="hidden md:inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none"
          >
            {navItems.map((item) => {
              const Icon = item.icon
              const active = tab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  data-testid={`nav-tab-${item.key}`}
                  onClick={() => setTab(item.key)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={
                    active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                  }
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="leading-none">{item.label}</span>
                  {item.badge !== undefined && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                      <span>{item.badge}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        {/* Right primary action button matched to capsule height */}
        <button
          type="button"
          data-testid="primary-cta-btn"
          onClick={handlePrimaryCta}
          className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white dam-hover-primary select-none whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5 shrink-0" />
          <span className="leading-none">{primaryCtaLabel}</span>
        </button>
      </header>

      {/* Mobile Primary Tabs Strip (mutually exclusive with desktop nav) */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="dam-no-scrollbar flex items-center gap-1.5 overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--brand)] text-white'
                    : 'bg-[var(--block)] text-[var(--text-2)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="leading-none">{item.label}</span>
                {item.badge !== undefined && (
                  <span
                    className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                      active
                        ? 'bg-white/25 text-white'
                        : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                    }`}
                  >
                    <span>{item.badge}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Scrollable Content (Desktop 16px top gap, Mobile 0 top gap) */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {authError ? (
          <div className="rounded-2xl bg-[var(--block)] p-8 text-center space-y-2">
            <div className="text-sm font-semibold text-[var(--text)]">
              {locale === 'zh' ? '需要工作台身份授权' : 'Workspace Authorization Required'}
            </div>
            <p className="text-xs text-[var(--text-2)]">{authError}</p>
            <button
              type="button"
              onClick={() => loadAll(false)}
              className="mt-2 h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white dam-hover-primary"
            >
              {t('retry')}
            </button>
          </div>
        ) : (
          <>
            {tab === 'assets' && (
              <AssetsTab
                brands={brands}
                assets={assets}
                dashboard={dashboard}
                loading={loading}
                filterBrand={filterBrand}
                filterType={filterType}
                filterLicense={filterLicense}
                searchQuery={searchQuery}
                onFilterBrand={setFilterBrand}
                onFilterType={setFilterType}
                onFilterLicense={setFilterLicense}
                onSearchQuery={setSearchQuery}
                onResetFilters={() => {
                  setFilterBrand('all')
                  setFilterType('all')
                  setFilterLicense('all')
                  setSearchQuery('')
                }}
                onOpenAsset={(id) => {
                  setDetailAssetId(id)
                  setDetailOpen(true)
                }}
                onOpenNewAsset={() => setNewAssetOpen(true)}
                onOpenImportCsv={() => setImportCsvOpen(true)}
                onRefresh={() => loadAll(true)}
              />
            )}

            {tab === 'guidelines' && (
              <GuidelinesTab
                guidelines={guidelines}
                onOpenNewGuideline={() => setNewGuidelineOpen(true)}
                onRefresh={() => loadAll(true)}
              />
            )}

            {tab === 'rights' && (
              <RightsTab
                licenses={licenses}
                alerts={alerts}
                fontAssets={fontAssets}
                onOpenNewLicense={() => setNewLicenseOpen(true)}
                onOpenAsset={(id) => {
                  setDetailAssetId(id)
                  setDetailOpen(true)
                }}
                onRefresh={() => loadAll(true)}
              />
            )}

            {tab === 'collections' && (
              <CollectionsTab
                collections={collections}
                shares={shares}
                onOpenNewCollection={() => setNewCollectionOpen(true)}
                onOpenShareModal={(sg) => {
                  setActiveShare(sg)
                  setShareModalOpen(true)
                }}
                onRefresh={() => loadAll(true)}
              />
            )}

            {tab === 'jobs' && (
              <JobsTab
                presets={presets}
                renditions={renditions}
                exportsList={exportsList}
                audits={audits}
                onOpenNewPreset={() => setNewPresetOpen(true)}
                onRefresh={() => loadAll(true)}
              />
            )}
          </>
        )}
      </main>

      {/* Independent <Suspense> per lazy drawer/modal so loading one never hides another */}
      <Suspense fallback={null}>
        <AssetDetailDrawer
          open={detailOpen}
          assetId={detailAssetId}
          presets={presets}
          licenses={licenses}
          onOpenChange={setDetailOpen}
          onChanged={() => loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <AssetFormDrawer
          open={newAssetOpen}
          brands={brands}
          onOpenChange={setNewAssetOpen}
          onCreated={() => loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <GuidelineFormDrawer
          open={newGuidelineOpen}
          brands={brands}
          onOpenChange={setNewGuidelineOpen}
          onCreated={() => loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <LicenseFormDrawer
          open={newLicenseOpen}
          onOpenChange={setNewLicenseOpen}
          onCreated={() => loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CollectionFormDrawer
          open={newCollectionOpen}
          assets={assets}
          presets={presets}
          onOpenChange={setNewCollectionOpen}
          onCreated={() => loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <PresetFormDrawer
          open={newPresetOpen}
          onOpenChange={setNewPresetOpen}
          onCreated={() => loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ImportCsvDrawer
          open={importCsvOpen}
          onOpenChange={setImportCsvOpen}
          onCommitted={() => loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <SharePortalModal
          open={shareModalOpen}
          share={activeShare}
          onOpenChange={setShareModalOpen}
        />
      </Suspense>

      <Toaster theme={theme} position="top-center" richColors />
    </div>
  )
}

export function App() {
  const publicToken = extractPublicToken()
  return (
    <I18nProvider>
      <HostProvider>
        {publicToken ? (
          <PublicPortalPage token={publicToken} />
        ) : (
          <BrandWorkspace />
        )}
      </HostProvider>
    </I18nProvider>
  )
}
