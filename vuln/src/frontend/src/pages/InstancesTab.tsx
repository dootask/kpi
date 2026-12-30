import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Download,
  GitMerge,
  Layers,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { PriorityBadge, StatusBadge } from '@/components/Badges'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  DashboardSummary,
  UserProfile,
  VulnInstance,
  VulnSystem,
} from '@/lib/types'

interface InstancesTabProps {
  user: UserProfile | null
  dashboard: DashboardSummary | null
  systems: Array<VulnSystem>
  instances: Array<VulnInstance>
  loading: boolean
  filters: {
    system_id: string
    status: string
    priority: string
    overdue: string
    cycle_min: string
    keyword: string
  }
  onFiltersChange: (next: InstancesTabProps['filters']) => void
  onSelectInstance: (id: string) => void
  onOpenImport: () => void
  onOpenMerge: (items: Array<VulnInstance>) => void
  onOpenPlan: (instanceIds: Array<string>) => void
}

export function InstancesTab({
  user,
  dashboard,
  systems,
  instances,
  loading,
  filters,
  onFiltersChange,
  onSelectInstance,
  onOpenImport,
  onOpenMerge,
  onOpenPlan,
}: InstancesTabProps) {
  const { locale, t } = useI18n()
  const searchRef = useRef<HTMLInputElement>(null)
  const [selectedIds, setSelectedIds] = useState<Array<string>>([])
  const [showMobileFilters, setShowMobileFilters] = useState(false)
  const [exporting, setExporting] = useState(false)

  // Bare `/` focuses plugin-local filter input (NEVER hijacks host Cmd/Ctrl+K)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if ((e.target as HTMLElement | null)?.isContentEditable) return
      e.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const activeFilterCount = [
    filters.system_id !== 'all',
    filters.status !== 'all',
    filters.priority !== 'all',
    filters.overdue === 'true',
    filters.cycle_min === '2',
    filters.keyword.trim() !== '',
  ].filter(Boolean).length

  const resetFilters = () =>
    onFiltersChange({
      system_id: 'all',
      status: 'all',
      priority: 'all',
      overdue: '',
      cycle_min: '',
      keyword: '',
    })

  const toggleSelect = (id: string) =>
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )

  const selectedItems = instances.filter((i) => selectedIds.includes(i.id))

  async function handleExport() {
    setExporting(true)
    try {
      const exp = await api.createExport({
        system_id: filters.system_id !== 'all' ? filters.system_id : undefined,
        status: filters.status !== 'all' ? filters.status : undefined,
        priority: filters.priority !== 'all' ? filters.priority : undefined,
        overdue: filters.overdue || undefined,
      })
      await api.downloadExportCsv(exp.id)
      void showToast(
        'success',
        locale === 'zh'
          ? `已生成脱敏报表 (${exp.row_count} 条)`
          : `Exported ${exp.row_count} desensitized row(s)`,
      )
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="vn-card-hover rounded-2xl bg-[var(--block)] p-3.5">
          <div className="text-xs text-[var(--text-3)]">{t('kpiActive')}</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--text)]">
            {dashboard?.total_active ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
            {locale === 'zh' ? '极高/高：' : 'Crit/High: '}
            {(dashboard?.by_priority?.critical ?? 0) + (dashboard?.by_priority?.high ?? 0)}
          </div>
        </div>
        <button
          type="button"
          onClick={() =>
            onFiltersChange({
              ...filters,
              overdue: filters.overdue === 'true' ? '' : 'true',
            })
          }
          className="vn-card-hover rounded-2xl bg-[var(--block)] p-3.5 text-left"
        >
          <div className="text-xs text-[var(--text-3)]">{t('kpiOverdue')}</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--danger-text)]">
            {dashboard?.overdue_count ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)]">
            {locale === 'zh' ? '点击快速筛选' : 'Click to filter'}
          </div>
        </button>
        <div className="vn-card-hover rounded-2xl bg-[var(--block)] p-3.5">
          <div className="text-xs text-[var(--text-3)]">{t('kpiPendingRetest')}</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--primary-text)]">
            {dashboard?.pending_retest_count ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)]">
            {locale === 'zh' ? '须双人独立核验' : 'Dual-person verify'}
          </div>
        </div>
        <div className="vn-card-hover rounded-2xl bg-[var(--block)] p-3.5">
          <div className="text-xs text-[var(--text-3)]">{t('kpiRecurrence')}</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--warning-text)]">
            {dashboard?.reopened_count ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)]">
            {locale === 'zh' ? '周期 ≥ 2 复发' : 'Cycle ≥ 2'}
          </div>
        </div>
        <div className="vn-card-hover rounded-2xl bg-[var(--block)] p-3.5">
          <div className="text-xs text-[var(--text-3)]">{t('kpiMttr')}</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--text)]">
            {dashboard?.mttr_hours ?? 0}
            <span className="ml-1 text-xs font-normal text-[var(--text-3)]">
              {t('hoursUnit')}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)]">
            {locale === 'zh' ? '仅计已验证修复' : 'Verified resolved only'}
          </div>
        </div>
        <div className="vn-card-hover rounded-2xl bg-[var(--block)] p-3.5">
          <div className="text-xs text-[var(--text-3)]">{t('kpiOnTime')}</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--text)]">
            {dashboard?.on_time_rate_pct ?? 0}%
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)]">
            {locale === 'zh' ? '按冻结原期限核算' : 'Original SLA baseline'}
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              ref={searchRef}
              value={filters.keyword}
              onChange={(e) => onFiltersChange({ ...filters, keyword: e.target.value })}
              placeholder={t('searchPlaceholder')}
              className="vn-input with-icon"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowMobileFilters((v) => !v)}
            className="inline-flex h-10 md:hidden items-center gap-1.5 rounded-full bg-[var(--block)] px-3.5 text-xs font-medium text-[var(--text-2)]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {t('filterBtn')}
            {activeFilterCount > 0 && (
              <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                <span>{activeFilterCount}</span>
              </span>
            )}
          </button>

          {/* Desktop inline filter pills */}
          <div className="hidden flex-wrap items-center gap-2 md:flex">
            <AppSelect
              variant="pill"
              value={filters.system_id}
              onValueChange={(v) => onFiltersChange({ ...filters, system_id: v })}
              options={[
                { value: 'all', label: t('allSystems') },
                ...systems.map((s) => ({ value: s.id, label: `${s.code} ${s.name}` })),
              ]}
            />
            <AppSelect
              variant="pill"
              value={filters.status}
              onValueChange={(v) => onFiltersChange({ ...filters, status: v })}
              options={[
                { value: 'all', label: t('allStatuses') },
                { value: 'active', label: locale === 'zh' ? '所有未闭环' : 'All Active' },
                { value: 'new', label: t('statusNew') },
                { value: 'triaged', label: t('statusTriaged') },
                { value: 'remediating', label: t('statusRemediating') },
                { value: 'pending_retest', label: t('statusPendingRetest') },
                { value: 'reopened', label: t('statusReopened') },
                { value: 'resolved', label: t('statusResolved') },
                { value: 'accepted_risk', label: t('statusAcceptedRisk') },
                { value: 'false_positive', label: t('statusFalsePositive') },
              ]}
            />
            <AppSelect
              variant="pill"
              value={filters.priority}
              onValueChange={(v) => onFiltersChange({ ...filters, priority: v })}
              options={[
                { value: 'all', label: t('allPriorities') },
                { value: 'critical', label: t('prioCritical') },
                { value: 'high', label: t('prioHigh') },
                { value: 'medium', label: t('prioMedium') },
                { value: 'low', label: t('prioLow') },
              ]}
            />
            <button
              type="button"
              onClick={() =>
                onFiltersChange({ ...filters, overdue: filters.overdue === 'true' ? '' : 'true' })
              }
              className={`h-8 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                filters.overdue === 'true'
                  ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                  : 'bg-[var(--block)] text-[var(--text-2)] vn-hover-block'
              }`}
            >
              {t('onlyOverdue')}
            </button>
            <button
              type="button"
              onClick={() =>
                onFiltersChange({ ...filters, cycle_min: filters.cycle_min === '2' ? '' : '2' })
              }
              className={`h-8 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                filters.cycle_min === '2'
                  ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                  : 'bg-[var(--block)] text-[var(--text-2)] vn-hover-block'
              }`}
            >
              {t('onlyRecurrence')}
            </button>
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] vn-hover-fill"
              >
                <RotateCcw className="h-3 w-3" />
                {t('resetFilters')}
              </button>
            )}
          </div>

          {/* Right side toolbar actions */}
          <div className="ml-auto flex items-center gap-2">
            {selectedItems.length >= 2 && user?.permissions.can_merge_split && (
              <button
                type="button"
                onClick={() => onOpenMerge(selectedItems)}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
              >
                <GitMerge className="h-3.5 w-3.5" />
                {t('mergeAction')} ({selectedItems.length})
              </button>
            )}
            {selectedItems.length >= 1 && (user?.permissions.can_assign || user?.permissions.can_remediate) && (
              <button
                type="button"
                onClick={() => onOpenPlan(selectedIds)}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
              >
                <Plus className="h-3.5 w-3.5" />
                {t('newPlan')} ({selectedItems.length})
              </button>
            )}
            {user?.permissions.can_export && (
              <button
                type="button"
                disabled={exporting}
                onClick={handleExport}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] vn-hover-block hover:text-[var(--text)] disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t('exportCsv')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile expandable filters */}
        {showMobileFilters && (
          <div className="grid grid-cols-1 gap-2.5 rounded-2xl bg-[var(--block)] p-3.5 md:hidden">
            <AppSelect
              value={filters.system_id}
              onValueChange={(v) => onFiltersChange({ ...filters, system_id: v })}
              options={[
                { value: 'all', label: t('allSystems') },
                ...systems.map((s) => ({ value: s.id, label: `${s.code} ${s.name}` })),
              ]}
            />
            <AppSelect
              value={filters.status}
              onValueChange={(v) => onFiltersChange({ ...filters, status: v })}
              options={[
                { value: 'all', label: t('allStatuses') },
                { value: 'active', label: locale === 'zh' ? '所有未闭环' : 'All Active' },
                { value: 'remediating', label: t('statusRemediating') },
                { value: 'pending_retest', label: t('statusPendingRetest') },
                { value: 'reopened', label: t('statusReopened') },
                { value: 'resolved', label: t('statusResolved') },
              ]}
            />
            <AppSelect
              value={filters.priority}
              onValueChange={(v) => onFiltersChange({ ...filters, priority: v })}
              options={[
                { value: 'all', label: t('allPriorities') },
                { value: 'critical', label: t('prioCritical') },
                { value: 'high', label: t('prioHigh') },
                { value: 'medium', label: t('prioMedium') },
                { value: 'low', label: t('prioLow') },
              ]}
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onFiltersChange({ ...filters, overdue: filters.overdue === 'true' ? '' : 'true' })
                  }
                  className={`h-8 rounded-full px-3 text-xs font-medium ${
                    filters.overdue === 'true'
                      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                      : 'bg-[var(--fill)] text-[var(--text-2)]'
                  }`}
                >
                  {t('onlyOverdue')}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onFiltersChange({ ...filters, cycle_min: filters.cycle_min === '2' ? '' : '2' })
                  }
                  className={`h-8 rounded-full px-3 text-xs font-medium ${
                    filters.cycle_min === '2'
                      ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                      : 'bg-[var(--fill)] text-[var(--text-2)]'
                  }`}
                >
                  {t('onlyRecurrence')}
                </button>
              </div>
              {activeFilterCount > 0 && (
                <button type="button" onClick={resetFilters} className="text-xs font-medium text-[var(--primary-text)]">
                  {t('resetFilters')}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Empty / Unauthorized state */}
      {!loading && systems.length === 0 ? (
        <div className="rounded-2xl bg-[var(--block)] px-6 py-12 text-center">
          <ShieldAlert className="mx-auto h-8 w-8 text-[var(--text-3)]" />
          <p className="mt-3 text-sm font-medium text-[var(--text)]">{t('unauthorizedHint')}</p>
        </div>
      ) : !loading && instances.length === 0 ? (
        <div className="rounded-2xl bg-[var(--block)] px-6 py-12 text-center">
          <p className="text-sm text-[var(--text-2)]">{t('noData')}</p>
          {user?.permissions.can_import_scans && (
            <button
              type="button"
              onClick={onOpenImport}
              className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white"
            >
              {t('importScan')}
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Desktop full-width table */}
          <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-[11px] font-medium text-[var(--text-3)]">
                    <th className="w-10 py-3 pl-4 pr-2">
                      <span className="sr-only">Select</span>
                    </th>
                    <th className="whitespace-nowrap px-3 py-3">{t('colCode')}</th>
                    <th className="whitespace-nowrap px-3 py-3">{t('colTitle')}</th>
                    <th className="whitespace-nowrap px-3 py-3">{t('colSystem')}</th>
                    <th className="whitespace-nowrap px-3 py-3">{t('colPriority')}</th>
                    <th className="whitespace-nowrap px-3 py-3">{t('colStatus')}</th>
                    <th className="whitespace-nowrap px-3 py-3">{t('colSla')}</th>
                    <th className="whitespace-nowrap px-3 py-3">{t('colOwner')}</th>
                    <th className="whitespace-nowrap py-3 pl-3 pr-4 text-right">{t('colObs')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {instances.map((inst) => (
                    <tr
                      key={inst.id}
                      onClick={() => onSelectInstance(inst.id)}
                      className="cursor-pointer transition-colors vn-hover-block"
                    >
                      <td
                        className="py-3 pl-4 pr-2"
                        onClick={(e) => {
                          e.stopPropagation()
                          toggleSelect(inst.id)
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(inst.id)}
                          onChange={() => toggleSelect(inst.id)}
                          aria-label={inst.instance_code}
                          className="accent-[var(--brand)]"
                        />
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-mono font-medium text-[var(--text)]">
                        <div>{inst.instance_code}</div>
                        {inst.cycle_no > 1 && (
                          <span className="text-[10px] text-[var(--warning-text)]">
                            {t('cycleLabel')} #{inst.cycle_no}
                          </span>
                        )}
                      </td>
                      <td className="max-w-[300px] px-3 py-3">
                        <div className="truncate font-medium text-[var(--text)]">{inst.title}</div>
                        <div className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-3)]">
                          {inst.rule_key} · {inst.component_location}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <div className="font-medium text-[var(--text)]">{inst.system_code}</div>
                        <div className="max-w-[180px] truncate text-[11px] text-[var(--text-3)]">
                          {inst.locator_redacted}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <div className="flex items-center gap-1.5">
                          <PriorityBadge priority={inst.priority} />
                          <span className="tabular-nums text-[11px] text-[var(--text-2)]">
                            {inst.cvss_score_text}
                          </span>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <StatusBadge status={inst.status} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 tabular-nums">
                        <div className={inst.is_overdue ? 'font-semibold text-[var(--danger-text)]' : 'text-[var(--text)]'}>
                          {inst.sla_due || '—'}
                        </div>
                        {inst.is_overdue && (
                          <div className="inline-flex items-center gap-0.5 text-[10px] text-[var(--danger-text)]">
                            <AlertTriangle className="h-2.5 w-2.5" />
                            {t('overdueTag')} {inst.overdue_days}d
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-[var(--text-2)]">
                        {inst.owner_name || '—'}
                      </td>
                      <td className="whitespace-nowrap py-3 pl-3 pr-4 text-right tabular-nums text-[var(--text-2)]">
                        <span className="inline-flex items-center gap-1 rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px]">
                          <Layers className="h-3 w-3 text-[var(--text-3)]" />
                          {inst.observation_count}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile cards (<768px, 0 horizontal overflow) */}
          <div className="space-y-2.5 md:hidden">
            {instances.map((inst) => (
              <button
                key={inst.id}
                type="button"
                onClick={() => onSelectInstance(inst.id)}
                className="block w-full rounded-2xl bg-[var(--block)] p-3.5 text-left"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-semibold text-[var(--text)]">
                        {inst.instance_code}
                      </span>
                      <PriorityBadge priority={inst.priority} />
                      <StatusBadge status={inst.status} />
                    </div>
                    <div className="mt-1.5 line-clamp-2 text-sm font-medium text-[var(--text)]">
                      {inst.title}
                    </div>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                  <span className="truncate">{inst.system_code} · {inst.locator_redacted}</span>
                  <span className="tabular-nums">CVSS {inst.cvss_score_text}</span>
                  <span className={inst.is_overdue ? 'font-medium text-[var(--danger-text)] tabular-nums' : 'tabular-nums'}>
                    SLA {inst.sla_due || '—'}
                    {inst.is_overdue ? ` (${t('overdueTag')} ${inst.overdue_days}d)` : ''}
                  </span>
                  <span>{inst.owner_name || '—'}</span>
                </div>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
