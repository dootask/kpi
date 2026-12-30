import { useState } from 'react'
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Columns3,
  Download,
  Filter,
  Layers,
  Palette,
  Plus,
  Search,
  Send,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { Popover } from 'radix-ui'
import { AppSelect } from '@/components/ui/AppSelect'
import { FieldTypeIcon } from '@/components/ui/Badge'
import { overlayCollisionPadding } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type {
  Field,
  FilterCondition,
  FilterOperator,
  SortRule,
} from '@/lib/types'

interface ToolbarProps {
  fields: Field[]
  keyword: string
  onKeywordChange: (val: string) => void
  filters: FilterCondition[]
  onFiltersChange: (next: FilterCondition[]) => void
  groupByFieldId: string | null
  onGroupByChange: (fieldId: string | null) => void
  sorts: SortRule[]
  onSortsChange: (next: SortRule[]) => void
  selectedCount: number
  onBatchDelete: () => void
  hiddenFieldIds: string[]
  onHiddenFieldIdsChange: (next: string[]) => void
  activeFormatRulesCount: number
  onOpenFormatRules: () => void
  onAIAnalyze: () => void
  onOpenImport: () => void
  onExportXlsx: () => void
  exporting: boolean
  onOpenShare: () => void
  sseConnected: boolean
  totalCount: number
  filteredCount: number
  hideGroupBy?: boolean
}

const OPERATORS: FilterOperator[] = [
  'contains',
  'not_contains',
  'eq',
  'neq',
  'gt',
  'gte',
  'lt',
  'lte',
  'is_empty',
  'is_not_empty',
]

export function Toolbar({
  fields,
  keyword,
  onKeywordChange,
  filters,
  onFiltersChange,
  groupByFieldId,
  onGroupByChange,
  sorts,
  onSortsChange,
  selectedCount,
  onBatchDelete,
  hiddenFieldIds,
  onHiddenFieldIdsChange,
  activeFormatRulesCount,
  onOpenFormatRules,
  onAIAnalyze,
  onOpenImport,
  onExportXlsx,
  exporting,
  onOpenShare,
  sseConnected,
  totalCount,
  filteredCount,
  hideGroupBy = false,
}: ToolbarProps) {
  const { t } = useLocale()
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)

  const fieldOptions = fields.map((f) => ({ value: f.id, label: f.name }))
  const operatorOptions = OPERATORS.map((op) => ({
    value: op,
    label: t(`op_${op}`),
  }))

  const groupableOptions = [
    { value: '', label: t('noGroup') },
    ...fields
      .filter((f) =>
        ['select', 'checkbox', 'member', 'date', 'text'].includes(f.type),
      )
      .map((f) => ({ value: f.id, label: f.name })),
  ]

  function addFilter() {
    if (fields.length === 0) return
    const next: FilterCondition = {
      id: `flt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      field_id: fields[0].id,
      operator: 'contains',
      value: '',
    }
    onFiltersChange([...filters, next])
  }

  function updateFilter(id: string, patch: Partial<FilterCondition>) {
    onFiltersChange(
      filters.map((f) => (f.id === id ? { ...f, ...patch } : f)),
    )
  }

  function removeFilter(id: string) {
    onFiltersChange(filters.filter((f) => f.id !== id))
  }

  const hiddenSet = new Set(hiddenFieldIds)
  function toggleFieldVisibility(fieldId: string) {
    const next = new Set(hiddenFieldIds)
    if (next.has(fieldId)) {
      next.delete(fieldId)
    } else {
      next.add(fieldId)
    }
    onHiddenFieldIdsChange(Array.from(next))
  }

  const activeFilterCount =
    filters.length + (groupByFieldId && !hideGroupBy ? 1 : 0) + sorts.length

  const filterEditorBody = (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-[var(--text)]">
          {t('filterBtn')}
        </span>
        {filters.length > 0 && (
          <button
            type="button"
            onClick={() => onFiltersChange([])}
            className="text-xs text-[var(--primary-text)] hover:underline"
          >
            {t('reset')}
          </button>
        )}
      </div>

      {filters.length === 0 ? (
        <div className="rounded-lg bg-[var(--fill-subtle)] py-3 text-center text-xs text-[var(--text-3)]">
          {t('noFilters')}
        </div>
      ) : (
        <div className="space-y-2">
          {filters.map((flt) => {
            const hideValue =
              flt.operator === 'is_empty' || flt.operator === 'is_not_empty'
            return (
              <div
                key={flt.id}
                className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap"
              >
                <AppSelect
                  variant="compact"
                  className="min-w-[7rem] shrink-0"
                  value={flt.field_id}
                  onValueChange={(v) => updateFilter(flt.id, { field_id: v })}
                  options={fieldOptions}
                />
                <AppSelect
                  variant="compact"
                  className="min-w-[6.75rem] shrink-0"
                  value={flt.operator}
                  onValueChange={(v) =>
                    updateFilter(flt.id, { operator: v as FilterOperator })
                  }
                  options={operatorOptions}
                />
                {!hideValue && (
                  <input
                    type="text"
                    className="h-8 min-w-0 flex-1 rounded-lg bg-[var(--fill)] px-2 text-[16px] md:text-xs pointer-coarse:text-[16px] text-[var(--text)] outline-none focus:ring-1 focus:ring-[var(--brand)] md:h-7"
                    value={flt.value}
                    onChange={(e) =>
                      updateFilter(flt.id, { value: e.target.value })
                    }
                    placeholder="..."
                  />
                )}
                <button
                  type="button"
                  onClick={() => removeFilter(flt.id)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)] md:h-7 md:w-7"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )
          })}
        </div>
      )}

      <button
        type="button"
        onClick={addFilter}
        className="inline-flex items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 py-1 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]"
      >
        <Plus className="h-3.5 w-3.5" />
        <span>{t('addFilter')}</span>
      </button>
    </div>
  )

  return (
    <div className="shrink-0 space-y-2 md:flex md:h-12 md:items-center md:space-y-0 md:border-b md:border-[var(--separator)] md:bg-[var(--block)] md:px-4">
      <div className="flex w-full flex-col gap-2 md:flex-row md:items-center md:justify-between">
        {/* Left: Full-width search on mobile + Desktop Filter/Group/Fields/Format/Sort */}
        <div className="flex min-w-0 flex-1 flex-col gap-2 md:flex-row md:items-center md:gap-1.5">
          <div className="relative w-full md:w-36 md:flex-none xl:w-44">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              type="text"
              className="tb-input with-icon !h-9 md:!h-8 md:!rounded-full md:!text-xs"
              value={keyword}
              onChange={(e) => onKeywordChange(e.target.value)}
              placeholder={t('searchPlaceholder')}
            />
            {keyword && (
              <button
                type="button"
                onClick={() => onKeywordChange('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-3)] hover:text-[var(--text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Desktop multi-condition filter popover + view controls */}
          <div className="hidden items-center gap-1.5 md:flex">
            <Popover.Root>
              <Popover.Trigger asChild>
                <button
                  type="button"
                  className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-xs font-medium transition ${
                    filters.length > 0
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]'
                      : 'bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)]'
                  }`}
                >
                  <Filter className="h-3 w-3" />
                  <span>{t('filterBtn')}</span>
                  {filters.length > 0 && (
                    <span className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-[var(--brand)] px-1 text-[10px] font-semibold leading-none tabular-nums text-white">
                      <span>{filters.length}</span>
                    </span>
                  )}
                </button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  align="start"
                  sideOffset={6}
                  collisionPadding={overlayCollisionPadding()}
                  className="z-[85] w-[390px] rounded-2xl bg-[var(--overlay)] p-3.5 text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
                  style={{ boxShadow: 'var(--overlay-shadow)' }}
                >
                  {filterEditorBody}
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>

            {!hideGroupBy && (
              <div className="inline-flex items-center gap-1">
                <AppSelect
                  variant="pill"
                  value={groupByFieldId ?? ''}
                  onValueChange={(v) => onGroupByChange(v || null)}
                  options={groupableOptions}
                  active={Boolean(groupByFieldId)}
                />
              </div>
            )}

            {/* Column visibility Popover */}
            <Popover.Root>
              <Popover.Trigger asChild>
                <button
                  type="button"
                  className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-xs font-medium transition ${
                    hiddenFieldIds.length > 0
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]'
                      : 'bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)]'
                  }`}
                >
                  <Columns3 className="h-3 w-3" />
                  <span>{t('fieldsBtn')}</span>
                  {hiddenFieldIds.length > 0 && (
                    <span className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-[var(--brand)] px-1 text-[10px] font-semibold leading-none tabular-nums text-white">
                      <span>{hiddenFieldIds.length}</span>
                    </span>
                  )}
                </button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  align="start"
                  sideOffset={6}
                  collisionPadding={overlayCollisionPadding()}
                  className="z-[85] w-60 rounded-2xl bg-[var(--overlay)] p-3 text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
                  style={{ boxShadow: 'var(--overlay-shadow)' }}
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text)]">
                      {t('fieldsVisibilityTitle')}
                    </span>
                    {hiddenFieldIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onHiddenFieldIdsChange([])}
                        className="text-xs text-[var(--primary-text)] hover:underline"
                      >
                        {t('fieldsShowAll')}
                      </button>
                    )}
                  </div>
                  <div className="max-h-64 space-y-1 overflow-y-auto pr-0.5">
                    {fields.map((field) => {
                      const visible = !hiddenSet.has(field.id)
                      const locked = field.is_primary
                      return (
                        <div
                          key={field.id}
                          className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-[var(--fill-subtle)]"
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            <FieldTypeIcon
                              type={field.type}
                              className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]"
                            />
                            <span className="truncate text-xs text-[var(--text)]">
                              {field.name}
                            </span>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={visible}
                            disabled={locked}
                            onClick={() => toggleFieldVisibility(field.id)}
                            className="tb-switch scale-75 disabled:opacity-50"
                          />
                        </div>
                      )
                    })}
                  </div>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>

            {/* Conditional formatting trigger */}
            <button
              type="button"
              onClick={onOpenFormatRules}
              className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-xs font-medium transition ${
                activeFormatRulesCount > 0
                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]'
                  : 'bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)]'
              }`}
            >
              <Palette className="h-3 w-3" />
              <span>{t('formatRulesBtn')}</span>
              {activeFormatRulesCount > 0 && (
                <span className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-[var(--brand)] px-1 text-[10px] font-semibold leading-none tabular-nums text-white">
                  <span>{activeFormatRulesCount}</span>
                </span>
              )}
            </button>

            {sorts.length > 0 && (
              <button
                type="button"
                onClick={() => onSortsChange([])}
                className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                title={t('clearSort')}
              >
                {sorts[0].direction === 'asc' ? (
                  <ArrowUpNarrowWide className="h-3 w-3" />
                ) : (
                  <ArrowDownWideNarrow className="h-3 w-3" />
                )}
                <span>
                  {fields.find((f) => f.id === sorts[0].field_id)?.name ?? ''}
                </span>
                <X className="h-3 w-3" />
              </button>
            )}

            {selectedCount > 0 && (
              <button
                type="button"
                onClick={onBatchDelete}
                className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] transition hover:opacity-85"
              >
                <Trash2 className="h-3 w-3" />
                <span>
                  {t('batchDelete')} ({selectedCount})
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Right (and Mobile Row 2): Mobile Filter + Sync badge + AI / Import / Export / Share */}
        <div className="flex flex-wrap items-center gap-2 md:shrink-0 md:flex-nowrap md:gap-1.5">
          {/* Mobile filter trigger (equal height h-9 with action buttons) */}
          <button
            type="button"
            onClick={() => setMobileFiltersOpen((v) => !v)}
            className={`inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-[10px] px-3 text-xs font-medium md:hidden ${
              activeFilterCount > 0
                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                : 'bg-[var(--block)] text-[var(--text)]'
            }`}
          >
            <Filter className="h-3.5 w-3.5" />
            <span>{t('filterBtn')}</span>
            {activeFilterCount > 0 && (
              <span className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-[var(--brand)] px-1 text-[10px] font-semibold leading-none tabular-nums text-white">
                <span>{activeFilterCount}</span>
              </span>
            )}
          </button>

          <span
            className="hidden h-8 items-center gap-1.5 rounded-full bg-[var(--fill-subtle)] px-2.5 text-[11px] text-[var(--text-3)] xl:inline-flex"
            title={sseConnected ? t('liveSynced') : t('syncOffline')}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                sseConnected ? 'bg-[var(--brand)]' : 'bg-[var(--warning)]'
              }`}
            />
            <span className="tabular-nums">
              {filteredCount === totalCount
                ? t('rowsCount', { n: totalCount })
                : `${filteredCount}/${totalCount}`}
            </span>
          </span>

          <button
            type="button"
            onClick={onAIAnalyze}
            className="inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-[10px] bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--primary-text)] tb-hover-block md:h-8 md:rounded-full md:bg-[var(--primary-soft)] md:px-2.5 md:hover:bg-[var(--primary-soft-hover)]"
            title={t('aiAnalyze')}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{t('aiAnalyze')}</span>
          </button>

          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-[10px] bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] tb-hover-block md:h-8 md:rounded-full md:bg-[var(--fill)] md:px-2.5 md:hover:bg-[var(--fill-hover)]"
            title={t('importData')}
          >
            <Upload className="h-3.5 w-3.5 text-[var(--text-2)]" />
            <span>{t('importData')}</span>
          </button>

          <button
            type="button"
            disabled={exporting}
            onClick={onExportXlsx}
            className="inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-[10px] bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] tb-hover-block disabled:opacity-50 md:h-8 md:rounded-full md:bg-[var(--fill)] md:px-2.5 md:hover:bg-[var(--fill-hover)]"
            title={t('exportXlsx')}
          >
            <Download className="h-3.5 w-3.5 text-[var(--text-2)]" />
            <span>{exporting ? t('exporting') : t('exportXlsx')}</span>
          </button>

          <button
            type="button"
            onClick={onOpenShare}
            className="inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-[10px] bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] tb-hover-block md:h-8 md:rounded-full md:bg-[var(--fill)] md:px-2.5 md:hover:bg-[var(--fill-hover)]"
            title={t('shareModalTitle')}
          >
            <Send className="h-3.5 w-3.5 text-[var(--primary-text)]" />
            <span>{t('shareBtn')}</span>
          </button>
        </div>
      </div>

      {/* Mobile collapsible filter drawer-inline */}
      {mobileFiltersOpen && (
        <div className="space-y-3 rounded-2xl bg-[var(--block)] p-3.5 md:hidden">
          {filterEditorBody}
          {!hideGroupBy && (
            <div className="space-y-1 border-t border-[var(--separator)] pt-2.5">
              <div className="flex items-center gap-1 text-xs font-medium text-[var(--text-2)]">
                <Layers className="h-3.5 w-3.5" />
                <span>{t('groupBy')}</span>
              </div>
              <AppSelect
                variant="field"
                value={groupByFieldId ?? ''}
                onValueChange={(v) => {
                  onGroupByChange(v || null)
                  setMobileFiltersOpen(false)
                }}
                options={groupableOptions}
              />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
