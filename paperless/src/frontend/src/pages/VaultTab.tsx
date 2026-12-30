import { useEffect, useRef, useState } from 'react'
import {
  BookmarkPlus,
  Download,
  FileSearch,
  Filter,
  Lock,
  Package,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  CustodyBadge,
  DocStatusBadge,
  ExpiryBadge,
  OCRBadge,
  SecurityBadge,
} from '@/components/Badges'
import { api, downloadBlob } from '@/lib/api'
import { promptDialog, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  DocumentItem,
  Fond,
  SavedView,
  SearchHit,
  Tag,
} from '@/lib/types'

export interface VaultTabProps {
  fonds: Fond[]
  tags: Tag[]
  savedViews: SavedView[]
  onOpenDetail: (
    docId: string,
    tab?: 'overview' | 'pages',
    pageNo?: number,
  ) => void
  onOpenBundle: () => void
  onViewsChanged: () => void
  refreshNonce: number
}

export function VaultTab({
  fonds,
  tags,
  savedViews,
  onOpenDetail,
  onOpenBundle,
  onViewsChanged,
  refreshNonce,
}: VaultTabProps) {
  const { t, locale } = useI18n()
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  const [query, setQuery] = useState('')
  const [fondId, setFondId] = useState('all')
  const [category, setCategory] = useState('all')
  const [securityLevel, setSecurityLevel] = useState('all')
  const [status, setStatus] = useState('all')
  const [ocrStatus, setOcrStatus] = useState('all')
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [tagMode, setTagMode] = useState<'and' | 'or'>('and')
  const [showMobileFilters, setShowMobileFilters] = useState(false)

  const [hits, setHits] = useState<SearchHit[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [hasLoaded, setHasLoaded] = useState(false)

  // Focus search with bare '/' key ONLY when not typing in an input (NEVER hijack Cmd/Ctrl+K!)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (document.activeElement?.tagName ?? '').toLowerCase()
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        (document.activeElement as HTMLElement | null)?.isContentEditable
      ) {
        return
      }
      e.preventDefault()
      searchInputRef.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(async () => {
      setLoading(true)
      try {
        const res = await api.searchDocs({
          q: query.trim() || undefined,
          fond_id: fondId !== 'all' ? fondId : undefined,
          category: category !== 'all' ? category : undefined,
          security_level: securityLevel !== 'all' ? securityLevel : undefined,
          status: status !== 'all' ? status : undefined,
          ocr_status: ocrStatus !== 'all' ? ocrStatus : undefined,
          tags: selectedTags.length > 0 ? selectedTags.join(',') : undefined,
          tag_mode: tagMode,
          page_size: 100,
        })
        if (!cancelled) {
          setHits(res.hits ?? [])
          setTotal(res.total ?? 0)
          setHasLoaded(true)
        }
      } catch (err) {
        if (!cancelled) void showToast('error', (err as Error).message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }, 160)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [
    query,
    fondId,
    category,
    securityLevel,
    status,
    ocrStatus,
    selectedTags,
    tagMode,
    refreshNonce,
  ])

  const activeFilterCount =
    (fondId !== 'all' ? 1 : 0) +
    (category !== 'all' ? 1 : 0) +
    (securityLevel !== 'all' ? 1 : 0) +
    (status !== 'all' ? 1 : 0) +
    (ocrStatus !== 'all' ? 1 : 0) +
    selectedTags.length

  const hasActiveFilter = activeFilterCount > 0 || query.trim() !== ''

  const resetFilters = () => {
    setQuery('')
    setFondId('all')
    setCategory('all')
    setSecurityLevel('all')
    setStatus('all')
    setOcrStatus('all')
    setSelectedTags([])
  }

  const toggleTag = (name: string) => {
    setSelectedTags((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name],
    )
  }

  const handleSaveView = async () => {
    const name = await promptDialog({
      title: locale === 'zh' ? '保存自定义视图' : 'Save View',
      placeholder:
        locale === 'zh' ? '输入自定义视图名称' : 'Enter saved view name',
    })
    if (!name?.trim()) return
    try {
      await api.createSavedView(name.trim(), {
        q: query,
        fond_id: fondId,
        category,
        security_level: securityLevel,
        status,
        ocr_status: ocrStatus,
        tags: selectedTags.join(','),
        tag_mode: tagMode,
      })
      void showToast('success', locale === 'zh' ? '视图已保存' : 'View saved')
      onViewsChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const applyView = (v: SavedView) => {
    setQuery(v.filters.q ?? '')
    setFondId(v.filters.fond_id ?? 'all')
    setCategory(v.filters.category ?? 'all')
    setSecurityLevel(v.filters.security_level ?? 'all')
    setStatus(v.filters.status ?? 'all')
    setOcrStatus(v.filters.ocr_status ?? 'all')
    setSelectedTags(
      v.filters.tags ? v.filters.tags.split(',').filter(Boolean) : [],
    )
    setTagMode(v.filters.tag_mode === 'or' ? 'or' : 'and')
  }

  const handleExportCSV = () => {
    const sp = new URLSearchParams()
    if (query.trim()) sp.set('q', query.trim())
    if (fondId !== 'all') sp.set('fond_id', fondId)
    if (category !== 'all') sp.set('category', category)
    if (securityLevel !== 'all') sp.set('security_level', securityLevel)
    if (status !== 'all') sp.set('status', status)
    if (ocrStatus !== 'all') sp.set('ocr_status', ocrStatus)
    if (selectedTags.length > 0) sp.set('tags', selectedTags.join(','))
    const qs = sp.toString() ? `?${sp.toString()}` : ''
    void downloadBlob(
      `/exports/documents.csv${qs}`,
      'document-vault-export.csv',
    )
  }

  const renderMatchPill = (hit: SearchHit) => {
    if (!query.trim()) return null
    const map = {
      metadata: {
        cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
        label: t('matchMetadata'),
      },
      fulltext: {
        cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
        label: t('matchFulltext'),
      },
      both: {
        cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
        label: t('matchBoth'),
      },
    }
    const info = map[hit.match_type]
    return (
      <span
        className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-none ${info.cls}`}
      >
        {info.label}
      </span>
    )
  }

  const renderSnippet = (hit: SearchHit) => {
    if (!query.trim() || !hit.page_matches || hit.page_matches.length === 0) {
      return null
    }
    const first = hit.page_matches[0]
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onOpenDetail(hit.document.id, 'pages', first.page_no)
        }}
        className="mt-1.5 flex w-full items-start gap-2 rounded-lg bg-[var(--fill-subtle)] px-2.5 py-1.5 text-left text-[11px] text-[var(--text-2)] transition-colors hover:bg-[var(--fill)]"
      >
        <span className="shrink-0 rounded bg-[var(--primary-soft)] px-1.5 py-0.5 font-mono font-semibold text-[var(--primary-text)]">
          P{first.page_no}
        </span>
        <span className="line-clamp-2 flex-1">{first.snippet}</span>
      </button>
    )
  }

  const filterSelects = (
    <>
      <AppSelect
        variant="pill"
        value={fondId}
        onValueChange={setFondId}
        options={[
          { value: 'all', label: t('allFonds') },
          ...fonds.map((f) => ({ value: f.id, label: f.name })),
        ]}
      />
      <AppSelect
        variant="pill"
        value={category}
        onValueChange={setCategory}
        options={[
          { value: 'all', label: t('allCategories') },
          { value: 'business_license', label: t('cat_business_license') },
          { value: 'iso_cert', label: t('cat_iso_cert') },
          { value: 'industry_license', label: t('cat_industry_license') },
          { value: 'ip_secret', label: t('cat_ip_secret') },
        ]}
      />
      <AppSelect
        variant="pill"
        value={securityLevel}
        onValueChange={setSecurityLevel}
        options={[
          { value: 'all', label: t('allSecurity') },
          { value: 'public', label: t('sec_public') },
          { value: 'internal', label: t('sec_internal') },
          { value: 'confidential', label: t('sec_confidential') },
          { value: 'secret', label: t('sec_secret') },
        ]}
      />
      <AppSelect
        variant="pill"
        value={ocrStatus}
        onValueChange={setOcrStatus}
        options={[
          { value: 'all', label: t('allOcr') },
          { value: 'complete', label: t('ocr_complete') },
          { value: 'partial', label: t('ocr_partial') },
          { value: 'none', label: t('ocr_none') },
        ]}
      />
    </>
  )

  return (
    <div className="space-y-3.5">
      {/* Toolbar: Search + Filters + Export/Bundle */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 basis-full md:basis-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className="pl-input with-icon bg-[var(--block)]"
            />
          </div>

          {/* Desktop inline filter pills */}
          <div className="hidden items-center gap-1.5 md:flex">
            {filterSelects}
          </div>

          {/* Mobile compact filter toggle */}
          <button
            type="button"
            onClick={() => setShowMobileFilters((v) => !v)}
            className={`inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium md:hidden ${
              activeFilterCount > 0
                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                : 'bg-[var(--block)] text-[var(--text-2)]'
            }`}
          >
            <Filter className="h-3.5 w-3.5" />
            <span>{t('filters')}</span>
            {activeFilterCount > 0 && (
              <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--brand)] px-1 text-[11px] font-semibold leading-none text-white tabular-nums">
                <span>{activeFilterCount}</span>
              </span>
            )}
          </button>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1 rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)] whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{t('reset')}</span>
            </button>
          )}

          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleSaveView()}
              className="hidden h-8 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text-2)] pl-hover-block hover:text-[var(--text)] md:inline-flex whitespace-nowrap"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              <span>{t('saveView')}</span>
            </button>
            <button
              type="button"
              onClick={handleExportCSV}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1 rounded-[10px] md:rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] pl-hover-block whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('exportCsv')}</span>
            </button>
            <button
              type="button"
              onClick={onOpenBundle}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white pl-hover-primary whitespace-nowrap"
            >
              <Package className="h-3.5 w-3.5" />
              <span>{t('bundleBuilder')}</span>
            </button>
          </div>
        </div>

        {/* Mobile collapsible filters */}
        {showMobileFilters && (
          <div className="flex flex-wrap gap-2 rounded-2xl bg-[var(--block)] p-3 md:hidden">
            {filterSelects}
          </div>
        )}

        {/* Tags & Saved Views row */}
        {(tags.length > 0 || savedViews.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {tags.map((tg) => {
              const active = selectedTags.includes(tg.name)
              return (
                <button
                  key={tg.id}
                  type="button"
                  onClick={() => toggleTag(tg.name)}
                  className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--block)] text-[var(--text-2)] pl-hover-block'
                  }`}
                >
                  <span>#{tg.name}</span>
                  <span className="opacity-60 tabular-nums">{tg.usage_count}</span>
                </button>
              )
            })}
            {selectedTags.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setTagMode((m) => (m === 'and' ? 'or' : 'and'))
                }
                className="inline-flex h-7 items-center rounded-full bg-[var(--fill-button)] px-2.5 text-[11px] font-medium text-[var(--text)]"
              >
                {tagMode === 'and' ? t('tagAnd') : t('tagOr')}
              </button>
            )}
            {savedViews.map((v) => (
              <span
                key={v.id}
                className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--info-soft)] pl-2.5 pr-1 text-[11px] font-medium text-[var(--info-text)]"
              >
                <button type="button" onClick={() => applyView(v)}>
                  {v.name}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await api.deleteSavedView(v.id)
                    onViewsChanged()
                  }}
                  className="inline-flex h-5 w-5 items-center justify-center rounded-full hover:bg-black/10"
                  aria-label="Delete view"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Results count */}
      <div className="flex items-center justify-between px-1 text-xs text-[var(--text-3)]">
        <span className="tabular-nums">
          {locale === 'zh'
            ? `权限范围内共 ${total} 份档案`
            : `${total} authorized document(s)`}
        </span>
        {loading && hasLoaded && <span>{t('loading')}</span>}
      </div>

      {/* Empty / Initial Loading */}
      {!hasLoaded && loading ? (
        <div className="space-y-2.5">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-16 animate-pulse rounded-2xl bg-[var(--block)]"
            />
          ))}
        </div>
      ) : hits.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-2xl bg-[var(--block)] py-16 text-center text-xs text-[var(--text-3)]">
          <FileSearch className="h-8 w-8 opacity-40" />
          <span>{t('empty')}</span>
        </div>
      ) : (
        <>
          {/* Desktop Table (>= 768px) */}
          <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
            <div className="min-w-0 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                    <th className="whitespace-nowrap py-3 pl-4 pr-3 font-medium">
                      {locale === 'zh' ? '档案与证照' : 'Document'}
                    </th>
                    <th className="whitespace-nowrap px-3 py-3 font-medium">
                      {locale === 'zh' ? '卷宗 / 柜位' : 'Fond / Cabinet'}
                    </th>
                    <th className="whitespace-nowrap px-3 py-3 font-medium">
                      {locale === 'zh' ? '密级 / 状态' : 'Clearance / Status'}
                    </th>
                    <th className="whitespace-nowrap px-3 py-3 font-medium">
                      {locale === 'zh' ? '有效期' : 'Expiry'}
                    </th>
                    <th className="whitespace-nowrap px-3 py-3 font-medium">
                      {locale === 'zh' ? '页级索引' : 'OCR Index'}
                    </th>
                    <th className="whitespace-nowrap py-3 pl-3 pr-4 text-right font-medium">
                      {locale === 'zh' ? '原件保管' : 'Custody'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {hits.map((hit) => {
                    const d: DocumentItem = hit.document
                    return (
                      <tr
                        key={d.id}
                        onClick={() => onOpenDetail(d.id)}
                        className="cursor-pointer transition-colors pl-hover-block"
                      >
                        <td className="py-3 pl-4 pr-3">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] text-[var(--text-3)]">
                              {d.doc_no}
                            </span>
                            {renderMatchPill(hit)}
                            {d.active_hold_count > 0 && (
                              <Lock className="h-3 w-3 text-[var(--danger-text)]" />
                            )}
                          </div>
                          <div className="mt-0.5 font-medium text-[var(--text)]">
                            {d.title}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-[var(--text-3)]">
                            {d.cert_no || '—'} · {d.owner_name}
                          </div>
                          {renderSnippet(hit)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 align-top">
                          <div className="text-[var(--text)]">
                            {d.fond_name || d.legal_entity}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-[var(--text-3)]">
                            {d.cabinet_code || '—'} / {d.folder_no || '—'}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 align-top">
                          <div className="flex items-center gap-1.5">
                            <SecurityBadge level={d.security_level} />
                            <DocStatusBadge status={d.status} />
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 align-top">
                          <ExpiryBadge
                            expiryDate={d.expiry_date}
                            isPermanent={d.is_permanent}
                            daysUntilExpiry={d.days_until_expiry}
                          />
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 align-top">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onOpenDetail(d.id, 'pages')
                            }}
                          >
                            <OCRBadge
                              indexed={d.indexed_pages}
                              total={d.total_pages}
                              status={d.ocr_status}
                            />
                          </button>
                        </td>
                        <td className="whitespace-nowrap py-3 pl-3 pr-4 text-right align-top">
                          <CustodyBadge status={d.custody_status} />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards (< 768px) */}
          <div className="space-y-2.5 md:hidden">
            {hits.map((hit) => {
              const d = hit.document
              return (
                <div
                  key={d.id}
                  onClick={() => onOpenDetail(d.id)}
                  className="pl-card-hover cursor-pointer space-y-2 rounded-2xl bg-[var(--block)] p-4"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[11px] text-[var(--text-3)]">
                      {d.doc_no}
                    </span>
                    <SecurityBadge level={d.security_level} />
                    <DocStatusBadge status={d.status} />
                    {renderMatchPill(hit)}
                  </div>
                  <div className="text-sm font-semibold text-[var(--text)]">
                    {d.title}
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                    <span className="font-mono">{d.cert_no || '—'}</span>
                    <span>{d.fond_name}</span>
                    <span>
                      {d.cabinet_code || '—'}/{d.folder_no || '—'}
                    </span>
                  </div>
                  {renderSnippet(hit)}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--separator)] pt-2.5">
                    <div className="flex items-center gap-1.5">
                      <OCRBadge
                        indexed={d.indexed_pages}
                        total={d.total_pages}
                        status={d.ocr_status}
                      />
                      <CustodyBadge status={d.custody_status} />
                    </div>
                    <ExpiryBadge
                      expiryDate={d.expiry_date}
                      isPermanent={d.is_permanent}
                      daysUntilExpiry={d.days_until_expiry}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
