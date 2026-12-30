import { useMemo, useState } from 'react'
import {
  AlertOctagon,
  AlertTriangle,
  Check,
  Download,
  Filter,
  GitMerge,
  Minus,
  Printer,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { NumericPill, PriorityBadge, StatusBadge } from '@/components/StatusBadge'
import { t, type Lang } from '@/lib/i18n'
import type { DashboardSummary, Issue, Project, Release } from '@/lib/types'
import { exportIssuesCsvBlob, type ListIssuesParams } from '@/lib/api'
import { showToast } from '@/lib/host'
import { cn, downloadBlob, formatCount, formatRelativeTime } from '@/lib/utils'

interface IssuesTabProps {
  lang: Lang
  dashboard: DashboardSummary | null
  projects: Project[]
  releases: Release[]
  issues: Issue[]
  total: number
  loading: boolean
  hasLoaded: boolean
  filters: ListIssuesParams
  onFilterChange: (patch: Partial<ListIssuesParams>) => void
  onResetFilters: () => void
  onOpenIssue: (issueId: string) => void
  onOpenMerge: (selected: Issue[]) => void
}

export function IssuesTab({
  lang,
  dashboard,
  projects,
  releases,
  issues,
  total,
  loading,
  hasLoaded,
  filters,
  onFilterChange,
  onResetFilters,
  onOpenIssue,
  onOpenMerge,
}: IssuesTabProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false)
  const [exporting, setExporting] = useState(false)

  const selectedIssues = useMemo(
    () => issues.filter((i) => selectedIds.includes(i.id)),
    [issues, selectedIds],
  )

  const allChecked = issues.length > 0 && selectedIssues.length === issues.length
  const someChecked = selectedIssues.length > 0 && !allChecked

  const toggleAll = () => {
    if (allChecked) setSelectedIds([])
    else setSelectedIds(issues.map((i) => i.id))
  }

  const toggleOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  const activeFilterCount = [
    filters.environment && filters.environment !== 'all',
    filters.status && filters.status !== 'all',
    filters.priority && filters.priority !== 'all',
    filters.release && filters.release !== 'all',
  ].filter(Boolean).length

  const hasAnyFilter = activeFilterCount > 0 || Boolean(filters.q?.trim())

  const envOptions = useMemo(() => {
    const set = new Set<string>(['production', 'staging'])
    for (const p of projects) {
      for (const e of p.environments ?? []) set.add(e)
    }
    return [
      { value: 'all', label: t(lang, 'allEnvs') },
      ...Array.from(set).map((e) => ({ value: e, label: e })),
    ]
  }, [projects, lang])

  const handleExportCsv = async () => {
    setExporting(true)
    try {
      const blob = await exportIssuesCsvBlob(filters)
      downloadBlob(blob, `errors-issues-${new Date().toISOString().slice(0, 10)}.csv`)
      showToast('success', lang === 'zh' ? '已导出脱敏 CSV' : 'Redacted CSV exported')
    } catch (e) {
      showToast('error', e instanceof Error ? e.message : 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  const unresolvedTotal =
    (dashboard?.openIssues ?? 0) +
    (dashboard?.inProgressCount ?? 0) +
    (dashboard?.regressedIssues ?? 0)

  return (
    <div className="space-y-4">
      {/* Print-only weekly report header */}
      <div className="print-only hidden border-b border-[var(--separator)] pb-3">
        <h1 className="text-xl font-bold">{t(lang, 'weeklyReportTitle')}</h1>
        <p className="mt-1 text-xs text-[var(--text-2)]">
          {t(lang, 'weeklyReportSub')} · {new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => onFilterChange({ status: 'unresolved' })}
          className="err-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] px-4 py-3.5 text-left"
        >
          <span className="text-xs font-medium text-[var(--text-2)]">
            {t(lang, 'kpiUnresolved')}
          </span>
          <span className="mt-2 text-2xl font-semibold text-[var(--text)] tabular-nums">
            {formatCount(unresolvedTotal)}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onFilterChange({ status: 'regressed' })}
          className="err-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] px-4 py-3.5 text-left"
        >
          <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-2)]">
            <span className="size-2 shrink-0 rounded-full bg-[var(--danger)]" />
            <span>{t(lang, 'kpiRegressed')}</span>
          </span>
          <span className="mt-2 text-2xl font-semibold text-[var(--danger-text)] tabular-nums">
            {formatCount(dashboard?.regressedIssues ?? 0)}
          </span>
        </button>

        <div className="err-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] px-4 py-3.5">
          <span className="text-xs font-medium text-[var(--text-2)]">
            {t(lang, 'kpiEvents24h')}
          </span>
          <span className="mt-2 text-2xl font-semibold text-[var(--text)] tabular-nums">
            {formatCount(dashboard?.events24h ?? 0)}
          </span>
        </div>

        <div className="err-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] px-4 py-3.5">
          <span className="text-xs font-medium text-[var(--text-2)]">
            {t(lang, 'kpiSamples')}
          </span>
          <div className="mt-2 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-semibold text-[var(--text)]">
              {formatCount(dashboard?.samplesStored ?? 0)}
            </span>
            <span className="text-xs text-[var(--text-3)]">
              / {formatCount(dashboard?.totalEventsAll ?? 0)}
            </span>
          </div>
        </div>
      </div>

      {/* Filter & Action Toolbar */}
      <div className="no-print space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {/* Search box */}
          <div className="relative min-w-[200px] flex-1 md:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              type="text"
              value={filters.q ?? ''}
              onChange={(e) => onFilterChange({ q: e.target.value })}
              placeholder={t(lang, 'searchIssuesPlaceholder')}
              className="err-input err-input-surface pl-9"
            />
          </div>

          {/* Mobile filter toggle button */}
          <button
            type="button"
            onClick={() => setMobileFilterOpen((v) => !v)}
            className="inline-flex h-10 md:hidden items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] whitespace-nowrap"
          >
            <Filter className="h-3.5 w-3.5" />
            <span>{t(lang, 'filters')}</span>
            {activeFilterCount > 0 && <NumericPill count={activeFilterCount} tone="primary" />}
          </button>

          {/* Desktop inline filter pills */}
          <div className="hidden md:flex flex-wrap items-center gap-2">
            {projects.length > 1 && (
              <AppSelect
                variant="pill"
                value={filters.projectId || 'all'}
                onValueChange={(v) => onFilterChange({ projectId: v })}
                options={[
                  { value: 'all', label: t(lang, 'allProjects') },
                  ...projects.map((p) => ({ value: p.id, label: p.name })),
                ]}
              />
            )}
            <AppSelect
              variant="pill"
              value={filters.status || 'all'}
              onValueChange={(v) => onFilterChange({ status: v })}
              options={[
                { value: 'all', label: t(lang, 'allStatuses') },
                { value: 'unresolved', label: t(lang, 'unresolved') },
                { value: 'open', label: t(lang, 'statusOpen') },
                { value: 'in_progress', label: t(lang, 'statusInProgress') },
                { value: 'regressed', label: t(lang, 'statusRegressed') },
                { value: 'snoozed', label: t(lang, 'statusSnoozed') },
                { value: 'resolved', label: t(lang, 'statusResolved') },
              ]}
            />
            <AppSelect
              variant="pill"
              value={filters.environment || 'all'}
              onValueChange={(v) => onFilterChange({ environment: v })}
              options={envOptions}
            />
            <AppSelect
              variant="pill"
              value={filters.priority || 'all'}
              onValueChange={(v) => onFilterChange({ priority: v })}
              options={[
                { value: 'all', label: t(lang, 'allPriorities') },
                { value: 'p0', label: t(lang, 'priorityP0') },
                { value: 'p1', label: t(lang, 'priorityP1') },
                { value: 'p2', label: t(lang, 'priorityP2') },
                { value: 'p3', label: t(lang, 'priorityP3') },
              ]}
            />
            <AppSelect
              variant="pill"
              value={filters.release || 'all'}
              onValueChange={(v) => onFilterChange({ release: v })}
              options={[
                { value: 'all', label: t(lang, 'allReleases') },
                ...releases.map((r) => ({ value: r.version, label: `${r.version} (#${r.deploySeq})` })),
              ]}
            />
            <AppSelect
              variant="pill"
              value={filters.sort || 'last_seen'}
              onValueChange={(v) => onFilterChange({ sort: v })}
              active={false}
              options={[
                { value: 'last_seen', label: t(lang, 'sortLastSeen') },
                { value: 'events', label: t(lang, 'sortEvents') },
                { value: 'priority', label: t(lang, 'sortPriority') },
              ]}
            />
            {hasAnyFilter && (
              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-[var(--text-3)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)] whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{t(lang, 'reset')}</span>
              </button>
            )}
          </div>

          {/* Right action buttons */}
          <div className="ml-auto flex items-center gap-2">
            {selectedIssues.length >= 2 && (
              <button
                type="button"
                onClick={() => onOpenMerge(selectedIssues)}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white err-hover-primary whitespace-nowrap"
              >
                <GitMerge className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {t(lang, 'mergeSelected')} ({selectedIssues.length})
                </span>
              </button>
            )}
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportCsv()}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors err-row-hover hover:text-[var(--text)] whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">{t(lang, 'exportCsv')}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors err-row-hover hover:text-[var(--text)] whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">{t(lang, 'printReport')}</span>
            </button>
          </div>
        </div>

        {/* Mobile collapsible secondary filters */}
        {mobileFilterOpen && (
          <div className="grid grid-cols-2 gap-2 rounded-2xl bg-[var(--block)] p-3 md:hidden">
            <AppSelect
              value={filters.status || 'all'}
              onValueChange={(v) => onFilterChange({ status: v })}
              options={[
                { value: 'all', label: t(lang, 'allStatuses') },
                { value: 'unresolved', label: t(lang, 'unresolved') },
                { value: 'open', label: t(lang, 'statusOpen') },
                { value: 'in_progress', label: t(lang, 'statusInProgress') },
                { value: 'regressed', label: t(lang, 'statusRegressed') },
                { value: 'snoozed', label: t(lang, 'statusSnoozed') },
                { value: 'resolved', label: t(lang, 'statusResolved') },
              ]}
            />
            <AppSelect
              value={filters.environment || 'all'}
              onValueChange={(v) => onFilterChange({ environment: v })}
              options={envOptions}
            />
            <AppSelect
              value={filters.priority || 'all'}
              onValueChange={(v) => onFilterChange({ priority: v })}
              options={[
                { value: 'all', label: t(lang, 'allPriorities') },
                { value: 'p0', label: t(lang, 'priorityP0') },
                { value: 'p1', label: t(lang, 'priorityP1') },
                { value: 'p2', label: t(lang, 'priorityP2') },
                { value: 'p3', label: t(lang, 'priorityP3') },
              ]}
            />
            <AppSelect
              value={filters.release || 'all'}
              onValueChange={(v) => onFilterChange({ release: v })}
              options={[
                { value: 'all', label: t(lang, 'allReleases') },
                ...releases.map((r) => ({ value: r.version, label: `${r.version} (#${r.deploySeq})` })),
              ]}
            />
            {hasAnyFilter && (
              <button
                type="button"
                onClick={() => {
                  onResetFilters()
                  setMobileFilterOpen(false)
                }}
                className="col-span-2 inline-flex h-9 items-center justify-center gap-1 rounded-lg bg-[var(--fill)] text-xs font-medium text-[var(--text-2)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{t(lang, 'reset')}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* First-load skeleton only (silent refresh when hasLoaded) */}
      {!hasLoaded && loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-18 animate-pulse rounded-2xl bg-[var(--block)]" />
          ))}
        </div>
      ) : issues.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
          <SlidersHorizontal className="h-8 w-8 text-[var(--text-4)]" />
          <p className="mt-3 text-sm font-medium text-[var(--text)]">{t(lang, 'emptyIssues')}</p>
          <p className="mt-1 text-xs text-[var(--text-3)]">{t(lang, 'emptyIssuesHint')}</p>
        </div>
      ) : (
        <>
          {/* Desktop Table (>= 768px) */}
          <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-xs font-medium text-[var(--text-3)]">
                    <th className="no-print w-10 py-3 pl-4 pr-2">
                      <button
                        type="button"
                        onClick={toggleAll}
                        aria-label="Select all"
                        className={cn(
                          'inline-flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors',
                          allChecked || someChecked
                            ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                            : 'border-[var(--text-4)] bg-transparent',
                        )}
                      >
                        {allChecked ? (
                          <Check className="h-3 w-3" />
                        ) : someChecked ? (
                          <Minus className="h-3 w-3" />
                        ) : null}
                      </button>
                    </th>
                    <th className="whitespace-nowrap py-3 px-2">{t(lang, 'colIssue')}</th>
                    <th className="whitespace-nowrap py-3 px-3">{t(lang, 'colStatus')}</th>
                    <th className="whitespace-nowrap py-3 px-3">{t(lang, 'colPriority')}</th>
                    <th className="whitespace-nowrap py-3 px-3 text-right">{t(lang, 'colEvents')}</th>
                    <th className="whitespace-nowrap py-3 px-3 text-right">{t(lang, 'colUsers')}</th>
                    <th className="whitespace-nowrap py-3 px-3">{t(lang, 'colRelease')}</th>
                    <th className="whitespace-nowrap py-3 px-3">{t(lang, 'colAssignee')}</th>
                    <th className="whitespace-nowrap py-3 pl-3 pr-4 text-right">{t(lang, 'colLastSeen')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {issues.map((is) => {
                    const checked = selectedIds.includes(is.id)
                    return (
                      <tr
                        key={is.id}
                        onClick={() => onOpenIssue(is.id)}
                        className="err-row-hover cursor-pointer transition-colors"
                      >
                        <td
                          className="no-print py-3.5 pl-4 pr-2 align-top"
                          onClick={(e) => {
                            e.stopPropagation()
                            toggleOne(is.id)
                          }}
                        >
                          <div className="flex h-5 items-center">
                            <span
                              className={cn(
                                'inline-flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors',
                                checked
                                  ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                                  : 'border-[var(--text-4)] bg-transparent',
                              )}
                            >
                              {checked && <Check className="h-3 w-3" />}
                            </span>
                          </div>
                        </td>
                        <td className="max-w-md py-3.5 px-2 align-top">
                          <div className="flex items-center gap-2">
                            <span className="shrink-0 font-mono text-xs text-[var(--text-3)]">
                              {is.shortCode}
                            </span>
                            <span className="truncate font-semibold text-[var(--text)]">
                              {is.errorType}
                            </span>
                            {is.errorCode && (
                              <span className="shrink-0 rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-2)]">
                                {is.errorCode}
                              </span>
                            )}
                            {is.hasUnversionedEvents && (
                              <AlertTriangle
                                className="h-3.5 w-3.5 shrink-0 text-[var(--warning-text)]"
                                aria-label={t(lang, 'unversionedFlag')}
                              />
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-xs text-[var(--text-2)]">
                            {is.title}
                          </p>
                          <div className="mt-1 flex items-center gap-2 text-[11px] text-[var(--text-3)]">
                            <span className="truncate font-mono">{is.culprit || '—'}</span>
                            <span className="shrink-0 rounded bg-[var(--fill-subtle)] px-1.5 py-0.2">
                              {is.environment}
                            </span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap py-3.5 px-3 align-middle">
                          <StatusBadge status={is.status} lang={lang} />
                        </td>
                        <td className="whitespace-nowrap py-3.5 px-3 align-middle">
                          <PriorityBadge priority={is.priority} lang={lang} />
                        </td>
                        <td className="whitespace-nowrap py-3.5 px-3 text-right align-middle tabular-nums">
                          <span className="font-semibold text-[var(--text)]">
                            {formatCount(is.eventCount)}
                          </span>
                          <span className="ml-1 text-xs text-[var(--text-3)]">
                            / {is.sampleCount}
                          </span>
                        </td>
                        <td className="whitespace-nowrap py-3.5 px-3 text-right align-middle text-[var(--text-2)] tabular-nums">
                          {formatCount(is.affectedUsers)}
                        </td>
                        <td className="whitespace-nowrap py-3.5 px-3 align-middle font-mono text-xs text-[var(--text-2)]">
                          {is.lastRelease || '—'}
                        </td>
                        <td className="whitespace-nowrap py-3.5 px-3 align-middle text-xs text-[var(--text-2)]">
                          {is.assigneeName || (
                            <span className="text-[var(--text-3)]">{t(lang, 'unassigned')}</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap py-3.5 pl-3 pr-4 text-right align-middle text-xs text-[var(--text-3)] tabular-nums">
                          {formatRelativeTime(is.lastSeenAt, lang)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-[var(--separator)] px-4 py-2.5 text-xs text-[var(--text-3)] tabular-nums">
              <span>
                {lang === 'zh' ? `共 ${total} 个归并问题` : `${total} grouped issues`}
              </span>
              {selectedIssues.length > 0 && (
                <span>
                  {lang === 'zh'
                    ? `已选 ${selectedIssues.length} 项`
                    : `${selectedIssues.length} selected`}
                </span>
              )}
            </div>
          </div>

          {/* Mobile Cards (< 768px): prominently shows top app frame & release */}
          <div className="space-y-2.5 md:hidden">
            {issues.map((is) => {
              const checked = selectedIds.includes(is.id)
              return (
                <div
                  key={is.id}
                  onClick={() => onOpenIssue(is.id)}
                  className="err-card-hover rounded-2xl bg-[var(--block)] p-3.5"
                >
                  <div className="flex items-start gap-2.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        toggleOne(is.id)
                      }}
                      aria-label="Select issue"
                      className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center"
                    >
                      <span
                        className={cn(
                          'inline-flex h-4 w-4 items-center justify-center rounded-[4px] border',
                          checked
                            ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                            : 'border-[var(--text-4)]',
                        )}
                      >
                        {checked && <Check className="h-3 w-3" />}
                      </span>
                    </button>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          {is.status === 'regressed' && (
                            <AlertOctagon className="h-3.5 w-3.5 shrink-0 text-[var(--danger-text)]" />
                          )}
                          <span className="font-mono text-xs text-[var(--text-3)]">
                            {is.shortCode}
                          </span>
                          <span className="truncate text-sm font-semibold text-[var(--text)]">
                            {is.errorType}
                          </span>
                        </div>
                        <StatusBadge status={is.status} lang={lang} />
                      </div>

                      {/* Top app frame & release highlighted on mobile */}
                      <div className="rounded-lg bg-[var(--fill-subtle)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-2)] break-all">
                        {is.culprit || is.title}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)] tabular-nums">
                        <span className="font-mono font-medium text-[var(--text)]">
                          {is.lastRelease || 'unversioned'}
                        </span>
                        {is.errorCode && (
                          <span className="font-mono text-[var(--text-2)]">{is.errorCode}</span>
                        )}
                        <span className="font-semibold text-[var(--text)]">
                          {formatCount(is.eventCount)} events
                        </span>
                        <span>{formatRelativeTime(is.lastSeenAt, lang)}</span>
                      </div>
                    </div>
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
