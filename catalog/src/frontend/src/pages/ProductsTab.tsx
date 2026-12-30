import { useEffect, useRef } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  FileUp,
  Layers,
  Package,
  Plus,
  Search,
  ShieldAlert,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { StatusBadge } from '@/components/StatusBadge'
import { useI18n } from '@/lib/i18n'
import type { Category, DashboardSummary, Product } from '@/lib/types'

export function ProductsTab({
  dashboard,
  products,
  categories,
  categoryFilter,
  setCategoryFilter,
  statusFilter,
  setStatusFilter,
  missingOnly,
  setMissingOnly,
  searchQuery,
  setSearchQuery,
  onSelectProduct,
  onNewProduct,
  onImportCsv,
}: {
  dashboard: DashboardSummary | null
  products: Product[]
  categories: Category[]
  categoryFilter: string
  setCategoryFilter: (v: string) => void
  statusFilter: string
  setStatusFilter: (v: string) => void
  missingOnly: boolean
  setMissingOnly: (v: boolean) => void
  searchQuery: string
  setSearchQuery: (v: string) => void
  onSelectProduct: (id: string) => void
  onNewProduct: () => void
  onImportCsv: () => void
}) {
  const { t, locale } = useI18n()
  const searchRef = useRef<HTMLInputElement | null>(null)

  // Bare `/` focuses search input when not typing in an input (never hijacks Cmd/Ctrl+K)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (document.activeElement?.tagName || '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return
      e.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const hasFilters =
    categoryFilter !== 'all' ||
    statusFilter !== 'all' ||
    missingOnly ||
    searchQuery.trim() !== ''

  const kpis = [
    {
      label: t('kpiProducts'),
      value: dashboard?.active_products ?? 0,
      sub: `${dashboard?.published_products ?? 0} ${t('publishedRev')}`,
      tone: 'text-[var(--text)]',
    },
    {
      label: t('kpiSkus'),
      value: dashboard?.total_skus ?? 0,
      sub: locale === 'zh' ? '含多规格变体' : 'Across variants',
      tone: 'text-[var(--text)]',
    },
    {
      label: t('kpiCompleteness'),
      value: `${(dashboard?.avg_completeness_pct ?? 100).toFixed(1)}%`,
      sub: locale === 'zh' ? '按适用必填精确分母' : 'Exact denominator',
      tone: 'text-[var(--primary-text)]',
    },
    {
      label: t('kpiMissing'),
      value: dashboard?.missing_data_products ?? 0,
      sub:
        (dashboard?.license_issue_count ?? 0) > 0
          ? `${dashboard?.license_issue_count} ${t('licenseRisk')}`
          : locale === 'zh'
            ? '待补主图或翻译'
            : 'Needs media or locale',
      tone:
        (dashboard?.missing_data_products ?? 0) > 0
          ? 'text-[var(--warning-text)]'
          : 'text-[var(--primary-text)]',
    },
  ]

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((k) => (
          <div
            key={k.label}
            className="cat-card-hover rounded-2xl bg-[var(--block)] px-4 py-3.5"
          >
            <div className="text-xs text-[var(--text-3)]">{k.label}</div>
            <div className={`mt-1 text-2xl font-semibold tabular-nums ${k.tone}`}>
              {k.value}
            </div>
            <div className="mt-1 truncate text-[11px] text-[var(--text-3)]">
              {k.sub}
            </div>
          </div>
        ))}
      </div>

      {/* Filter & Actions Bar */}
      <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative w-full md:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              ref={searchRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className="cat-input with-icon"
            />
          </div>
          <AppSelect
            variant="pill"
            value={categoryFilter}
            onValueChange={setCategoryFilter}
            options={[
              { value: 'all', label: t('allCategories') },
              ...categories.map((c) => ({
                value: c.id,
                label: locale === 'zh' ? c.name : c.name_en || c.name,
              })),
            ]}
          />
          <AppSelect
            variant="pill"
            value={statusFilter}
            onValueChange={setStatusFilter}
            options={[
              { value: 'all', label: t('allStatus') },
              { value: 'active', label: t('statusActive') },
              { value: 'discontinued', label: t('statusDiscontinued') },
              { value: 'archived', label: t('statusArchived') },
            ]}
          />
          <button
            type="button"
            onClick={() => setMissingOnly(!missingOnly)}
            className={`inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors whitespace-nowrap ${
              missingOnly
                ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                : 'bg-[var(--block)] text-[var(--text-2)] cat-hover-block hover:text-[var(--text)]'
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>{t('onlyMissing')}</span>
          </button>
          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setCategoryFilter('all')
                setStatusFilter('all')
                setMissingOnly(false)
                setSearchQuery('')
              }}
              className="inline-flex h-10 md:h-8 items-center rounded-full px-2.5 text-xs text-[var(--text-3)] hover:text-[var(--text)]"
            >
              {t('resetFilter')}
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onImportCsv}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] cat-hover-block"
          >
            <FileUp className="h-3.5 w-3.5" />
            <span>{t('importCsv')}</span>
          </button>
          <button
            type="button"
            onClick={onNewProduct}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white cat-hover-primary"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('newProduct')}</span>
          </button>
        </div>
      </div>

      {/* Product List: Desktop Table / Mobile Cards */}
      {products.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-2xl bg-[var(--block)] py-16 text-center">
          <Package className="h-9 w-9 text-[var(--text-4)]" />
          <p className="text-sm text-[var(--text-2)]">{t('emptyProducts')}</p>
        </div>
      ) : (
        <>
          {/* Desktop Table (>=768px) */}
          <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-xs text-[var(--text-3)]">
                    <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">{t('colProduct')}</th>
                    <th className="px-3 py-3 font-medium whitespace-nowrap">{t('colCategory')}</th>
                    <th className="px-3 py-3 font-medium whitespace-nowrap">{t('colSkus')}</th>
                    <th className="px-3 py-3 font-medium whitespace-nowrap">{t('colCompleteness')}</th>
                    <th className="px-3 py-3 font-medium whitespace-nowrap">{t('colRevision')}</th>
                    <th className="px-3 py-3 font-medium whitespace-nowrap">{t('colOwner')}</th>
                    <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">{t('colActions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {products.map((p) => (
                    <tr
                      key={p.id}
                      onClick={() => onSelectProduct(p.id)}
                      data-testid={`product-row-${p.code}`}
                      className="cursor-pointer transition-colors cat-hover-block"
                    >
                      <td className="py-3 pl-4 pr-3">
                        <div className="font-medium text-[var(--text)]">{p.title}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-[var(--text-3)]">
                          <span className="font-mono">{p.code}</span>
                          {p.style_code && (
                            <span className="font-mono">#{p.style_code}</span>
                          )}
                          {p.brand && <span>{p.brand}</span>}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-xs text-[var(--text-2)] whitespace-nowrap">
                        {locale === 'zh' ? p.category_name : p.category_name_en || p.category_name}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 font-mono text-xs tabular-nums text-[var(--text)]">
                          <Layers className="h-3.5 w-3.5 text-[var(--text-3)]" />
                          <span>{p.sku_count}</span>
                        </span>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-medium tabular-nums">
                            {p.completeness_pct.toFixed(2)}%
                          </span>
                          {p.license_issues > 0 ? (
                            <StatusBadge tone="danger">
                              <ShieldAlert className="h-3 w-3" />
                              <span>{t('licenseRisk')}</span>
                            </StatusBadge>
                          ) : p.missing_count > 0 ? (
                            <StatusBadge tone="warning">
                              {p.missing_count} {t('missingItems')}
                            </StatusBadge>
                          ) : (
                            <StatusBadge tone="primary">
                              <CheckCircle2 className="h-3 w-3" />
                              <span>{t('readyToPublish')}</span>
                            </StatusBadge>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {p.status === 'archived' ? (
                          <StatusBadge tone="neutral">{t('statusArchived')}</StatusBadge>
                        ) : p.current_revision_no > 0 ? (
                          <StatusBadge tone="primary">v{p.current_revision_no} {t('publishedRev')}</StatusBadge>
                        ) : (
                          <StatusBadge tone="neutral">{t('noPublished')}</StatusBadge>
                        )}
                      </td>
                      <td className="px-3 py-3 text-xs text-[var(--text-2)] whitespace-nowrap">
                        {p.owner_name || '—'}
                      </td>
                      <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onSelectProduct(p.id)
                          }}
                          className="inline-flex h-7 items-center rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] cat-hover-fill"
                        >
                          {t('viewDetail')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards (<768px) */}
          <div className="space-y-3 md:hidden">
            {products.map((p) => (
              <div
                key={p.id}
                onClick={() => onSelectProduct(p.id)}
                data-testid={`product-card-${p.code}`}
                className="cat-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[var(--text)]">{p.title}</div>
                    <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs font-mono text-[var(--text-3)]">
                      <span>{p.code}</span>
                      {p.style_code && <span>#{p.style_code}</span>}
                    </div>
                  </div>
                  {p.status === 'archived' ? (
                    <StatusBadge tone="neutral">{t('statusArchived')}</StatusBadge>
                  ) : p.current_revision_no > 0 ? (
                    <StatusBadge tone="primary">v{p.current_revision_no}</StatusBadge>
                  ) : (
                    <StatusBadge tone="neutral">{t('noPublished')}</StatusBadge>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--text-2)]">
                  <span>{locale === 'zh' ? p.category_name : p.category_name_en || p.category_name}</span>
                  <span className="font-mono tabular-nums">{p.sku_count} SKU</span>
                  <span className="font-mono tabular-nums">{p.completeness_pct.toFixed(2)}%</span>
                  {p.license_issues > 0 ? (
                    <StatusBadge tone="danger">{t('licenseRisk')}</StatusBadge>
                  ) : p.missing_count > 0 ? (
                    <StatusBadge tone="warning">
                      {p.missing_count} {t('missingItems')}
                    </StatusBadge>
                  ) : (
                    <StatusBadge tone="primary">{t('readyToPublish')}</StatusBadge>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
