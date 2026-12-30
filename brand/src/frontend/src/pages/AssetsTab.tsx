import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Download,
  ExternalLink,
  LayoutGrid,
  List,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { AuthImage } from '@/components/AuthImage'
import { StatusBadge } from '@/components/StatusBadge'
import { api, fetchAuthorizedBlob, triggerBlobDownload } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Brand, BrandAsset, DashboardSummary } from '@/lib/types'

interface AssetsTabProps {
  brands: Brand[]
  assets: BrandAsset[]
  dashboard: DashboardSummary | null
  loading: boolean
  filterBrand: string
  filterType: string
  filterLicense: string
  searchQuery: string
  onFilterBrand: (v: string) => void
  onFilterType: (v: string) => void
  onFilterLicense: (v: string) => void
  onSearchQuery: (v: string) => void
  onResetFilters: () => void
  onOpenAsset: (id: string) => void
  onOpenNewAsset: () => void
  onOpenImportCsv: () => void
  onRefresh: () => void
}

function formatMB(bytes: number): string {
  if (!bytes) return '0 MB'
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function AssetsTab({
  brands,
  assets,
  dashboard,
  loading,
  filterBrand,
  filterType,
  filterLicense,
  searchQuery,
  onFilterBrand,
  onFilterType,
  onFilterLicense,
  onSearchQuery,
  onResetFilters,
  onOpenAsset,
  onOpenNewAsset,
  onOpenImportCsv,
  onRefresh,
}: AssetsTabProps) {
  const { locale, t } = useI18n()
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid')
  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  // Bare '/' focuses search input (NEVER hijack Cmd/Ctrl+K host shortcut!)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (document.activeElement?.tagName || '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return
      if ((document.activeElement as HTMLElement | null)?.isContentEditable) return
      e.preventDefault()
      searchInputRef.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const hasFilters =
    Boolean(searchQuery.trim()) ||
    (filterBrand !== '' && filterBrand !== 'all') ||
    (filterType !== '' && filterType !== 'all') ||
    (filterLicense !== '' && filterLicense !== 'all')

  const handleQuickDownload = async (
    e: React.MouseEvent,
    asset: BrandAsset,
  ) => {
    e.stopPropagation()
    if (!asset.current_version_id) {
      await showToast('warning', '该素材尚无可下载版本')
      return
    }
    setDownloadingId(asset.id)
    try {
      const grant = await api.requestDownloadGrant(asset.id, {
        asset_version_id: asset.current_version_id,
        purpose: 'internal_design',
        territory: 'CN',
        media_channel: 'digital',
      })
      if (grant.download_url) {
        const { blob, fileName } = await fetchAuthorizedBlob(grant.download_url)
        triggerBlobDownload(blob, fileName)
        await showToast(
          'success',
          locale === 'zh'
            ? `已核验内部使用权限并下载 ${asset.code} v${asset.current_version_no}`
            : `Verified & downloading ${asset.code} v${asset.current_version_no}`,
        )
        onRefresh()
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setDownloadingId(null)
    }
  }

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      {dashboard && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
          {[
            { label: t('kpiAssets'), value: dashboard.active_assets, sub: `/ ${dashboard.total_assets}` },
            { label: t('kpiLicenses'), value: dashboard.verified_licenses, sub: '' },
            {
              label: t('kpiAlerts'),
              value: dashboard.expiring_alerts,
              sub: '',
              tone: dashboard.expiring_alerts > 0 ? 'text-[var(--warning-text)]' : '',
            },
            { label: t('kpiShares'), value: dashboard.active_shares, sub: '' },
            { label: t('kpiRenditions'), value: dashboard.ready_renditions, sub: '' },
            {
              label: t('kpiStorage'),
              value: formatMB(dashboard.total_bytes),
              sub: `${dashboard.quota_percent.toFixed(1)}%`,
            },
          ].map((k, idx) => (
            <div
              key={idx}
              className="rounded-2xl bg-[var(--block)] px-4 py-3 dam-card-hover"
            >
              <div className="text-xs text-[var(--text-3)]">{k.label}</div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span
                  className={`text-lg font-semibold tabular-nums text-[var(--text)] ${k.tone || ''}`}
                >
                  {k.value}
                </span>
                {k.sub && (
                  <span className="text-xs text-[var(--text-3)] tabular-nums">
                    {k.sub}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Toolbar: Search + Filters + Grid/Table Switch */}
      <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative w-full md:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchQuery(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className="dam-input with-icon"
            />
          </div>

          <AppSelect
            variant="pill"
            value={filterBrand}
            onValueChange={onFilterBrand}
            options={[
              { value: 'all', label: t('allBrands') },
              ...brands.map((b) => ({ value: b.id, label: b.title })),
            ]}
          />
          <AppSelect
            variant="pill"
            value={filterType}
            onValueChange={onFilterType}
            options={[
              { value: 'all', label: t('allTypes') },
              { value: 'logo', label: t('typeLogo') },
              { value: 'photo', label: t('typePhoto') },
              { value: 'poster', label: t('typePoster') },
              { value: 'font', label: t('typeFont') },
              { value: 'vector', label: t('typeVector') },
            ]}
          />
          <AppSelect
            variant="pill"
            value={filterLicense}
            onValueChange={onFilterLicense}
            options={[
              { value: 'all', label: t('allLicenses') },
              { value: 'verified', label: t('licVerified') },
              { value: 'expiring_soon', label: t('licExpiring') },
              { value: 'font_internal_only', label: t('licFontInternal') },
              { value: 'unverified', label: t('licUnverified') },
              { value: 'expired', label: t('licExpired') },
            ]}
          />
          {hasFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="inline-flex h-10 md:h-8 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] dam-hover-fill hover:text-[var(--text)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{t('resetFilters')}</span>
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-2 md:justify-end">
          <button
            type="button"
            onClick={onOpenImportCsv}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] dam-hover-block hover:text-[var(--text)]"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{t('importCsv')}</span>
          </button>

          {/* Concentric Grid/Table Segmented Switch */}
          <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label={t('gridView')}
              className={`inline-flex h-[28px] items-center gap-1 rounded-[10px] px-2.5 text-xs font-medium transition-colors ${
                viewMode === 'grid'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={viewMode === 'grid' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('gridView')}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-label={t('tableView')}
              className={`inline-flex h-[28px] items-center gap-1 rounded-[10px] px-2.5 text-xs font-medium transition-colors ${
                viewMode === 'table'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={viewMode === 'table' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              <List className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('tableView')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Content: Grid or Table (Mobile always uses clean cards) */}
      {loading && assets.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-72 rounded-2xl bg-[var(--block)] animate-pulse"
            />
          ))}
        </div>
      ) : assets.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-16 text-center">
          <AlertTriangle className="h-8 w-8 text-[var(--text-3)] mb-2" />
          <div className="text-sm font-medium text-[var(--text)]">{t('emptyTitle')}</div>
          <p className="mt-1 text-xs text-[var(--text-3)]">{t('emptyDesc')}</p>
          <button
            type="button"
            onClick={onOpenNewAsset}
            className="mt-4 h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white dam-hover-primary"
          >
            {t('newAsset')}
          </button>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {assets.map((asset) => (
            <div
              key={asset.id}
              onClick={() => onOpenAsset(asset.id)}
              data-testid={`asset-card-${asset.code}`}
              className="dam-preview-card dam-card-hover group flex cursor-pointer flex-col overflow-hidden rounded-2xl bg-[var(--block)]"
            >
              {/* Thumbnail */}
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-[var(--block-2)] p-3 flex items-center justify-center">
                <AuthImage
                  fileId={asset.preview_file_id}
                  alt={asset.title}
                  assetType={asset.type}
                  className="h-full w-full rounded-lg"
                />
                <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                  <span className="rounded-md bg-[var(--block)]/90 px-2 py-0.5 text-[11px] font-semibold text-[var(--text)] tabular-nums backdrop-blur-sm">
                    {asset.current_version_no ? `v${asset.current_version_no}` : 'draft'}
                  </span>
                  <span className="rounded-md bg-[var(--block)]/90 px-1.5 py-0.5 text-[10px] font-medium uppercase text-[var(--text-2)] backdrop-blur-sm">
                    {asset.detected_kind || asset.type}
                  </span>
                </div>
              </div>

              {/* Body */}
              <div className="flex flex-1 flex-col p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-[11px] font-mono text-[var(--text-3)]">
                      {asset.code}
                    </div>
                    <h3 className="truncate text-sm font-semibold text-[var(--text)]">
                      {asset.title}
                    </h3>
                  </div>
                  <StatusBadge status={asset.license_status} />
                </div>

                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)]">
                  <span>{asset.brand_title}</span>
                  {asset.width && asset.height ? (
                    <span className="tabular-nums">
                      {asset.width}×{asset.height}
                    </span>
                  ) : null}
                  {asset.campaign_tag && <span>{asset.campaign_tag}</span>}
                </div>

                {/* Authorization restriction ALWAYS adjacent to download button */}
                <div className="mt-auto pt-3 flex items-center justify-between gap-2 border-t border-[var(--separator)] mt-3">
                  <div className="min-w-0 flex items-center gap-1 text-[11px]">
                    {asset.external_allowed ? (
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                    ) : (
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[var(--warning-text)]" />
                    )}
                    <span
                      className={`truncate font-medium ${
                        asset.external_allowed
                          ? 'text-[var(--primary-text)]'
                          : 'text-[var(--warning-text)]'
                      }`}
                      title={asset.license_summary}
                    >
                      {asset.license_summary}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={downloadingId === asset.id}
                    onClick={(e) => handleQuickDownload(e, asset)}
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-[11px] font-medium text-[var(--text)] dam-hover-fill disabled:opacity-50"
                  >
                    <Download className="h-3 w-3" />
                    <span>{t('download')}</span>
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block overflow-hidden rounded-2xl bg-[var(--block)]">
            <div className="min-w-0 overflow-x-auto">
              <table className="w-full text-left text-[13px] border-collapse">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-xs text-[var(--text-3)]">
                    <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">编码 / 素材</th>
                    <th className="py-3 px-3 font-medium whitespace-nowrap">类型与规格</th>
                    <th className="py-3 px-3 font-medium whitespace-nowrap">当前版本</th>
                    <th className="py-3 px-3 font-medium whitespace-nowrap">版权与外发限制</th>
                    <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {assets.map((asset) => (
                    <tr
                      key={asset.id}
                      onClick={() => onOpenAsset(asset.id)}
                      className="cursor-pointer transition-colors dam-hover-block"
                    >
                      <td className="py-3 pl-4 pr-3">
                        <div className="flex items-center gap-3">
                          <div className="h-10 w-12 shrink-0 overflow-hidden rounded-lg bg-[var(--block-2)] p-1 flex items-center justify-center">
                            <AuthImage
                              fileId={asset.preview_file_id}
                              alt={asset.title}
                              assetType={asset.type}
                              className="h-full w-full"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="font-medium text-[var(--text)] truncate">
                              {asset.title}
                            </div>
                            <div className="text-[11px] font-mono text-[var(--text-3)]">
                              {asset.code} · {asset.brand_title}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-xs text-[var(--text-2)] tabular-nums">
                        <span className="uppercase">{asset.detected_kind || asset.type}</span>
                        {asset.width && asset.height ? ` · ${asset.width}×${asset.height}` : ''}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-medium tabular-nums">
                            {asset.current_version_no ? `v${asset.current_version_no}` : '—'}
                          </span>
                          <StatusBadge status={asset.status} />
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2">
                          <StatusBadge status={asset.license_status} />
                          <span className="max-w-xs truncate text-xs text-[var(--text-2)]">
                            {asset.license_summary}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={downloadingId === asset.id}
                            onClick={(e) => handleQuickDownload(e, asset)}
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] dam-hover-fill"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>{t('download')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onOpenAsset(asset.id)
                            }}
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] dam-hover-fill"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            <span>{t('viewDetail')}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Card List */}
          <div className="space-y-3 md:hidden">
            {assets.map((asset) => (
              <div
                key={asset.id}
                onClick={() => onOpenAsset(asset.id)}
                className="rounded-2xl bg-[var(--block)] p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono text-[var(--text-3)]">
                      {asset.code} · v{asset.current_version_no || 0}
                    </div>
                    <div className="text-sm font-semibold text-[var(--text)] truncate">
                      {asset.title}
                    </div>
                  </div>
                  <StatusBadge status={asset.license_status} />
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--separator)]">
                  <span className="truncate text-xs text-[var(--text-2)]">
                    {asset.license_summary}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => handleQuickDownload(e, asset)}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{t('download')}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
