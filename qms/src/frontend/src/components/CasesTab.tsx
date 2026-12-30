import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Download,
  Filter,
  RotateCcw,
  Search,
  ShieldAlert,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { SeverityBadge, StatusBadge } from '@/components/Badges'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { DashboardResponse, QCase } from '@/lib/types'

interface Props {
  cases: QCase[]
  dashboard: DashboardResponse | null
  filters: {
    status: string
    severity: string
    source: string
    keyword: string
  }
  onChangeFilters: (next: {
    status: string
    severity: string
    source: string
    keyword: string
  }) => void
  onSelectCase: (id: string) => void
}

export function CasesTab({
  cases,
  dashboard,
  filters,
  onChangeFilters,
  onSelectCase,
}: Props) {
  const { t, locale } = useI18n()
  const searchRef = useRef<HTMLInputElement>(null)
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false)

  // Plugin search shortcut: naked '/' when not typing in an input (NEVER hijack Cmd/Ctrl+K)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase()
      if (tag === 'input' || tag === 'textarea' || (e.target as HTMLElement | null)?.isContentEditable) {
        return
      }
      e.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const activeFilterCount =
    (filters.status !== 'all' ? 1 : 0) +
    (filters.severity !== 'all' ? 1 : 0) +
    (filters.source !== 'all' ? 1 : 0) +
    (filters.keyword.trim() !== '' ? 1 : 0)

  const resetFilters = () =>
    onChangeFilters({ status: 'all', severity: 'all', source: 'all', keyword: '' })

  const handleExport = async () => {
    try {
      await api.downloadExport('capa', {
        status: filters.status,
        severity: filters.severity,
        source: filters.source,
      })
      await showToast('success', locale === 'zh' ? '已导出 CAPA CSV（UTF-8 BOM）' : 'Exported CAPA CSV')
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const kpi = dashboard?.kpi

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <button
          type="button"
          onClick={() => onChangeFilters({ ...filters, status: 'open', severity: 'all' })}
          className="qms-card-hover rounded-2xl bg-[var(--block)] p-4 text-left"
        >
          <div className="text-xs text-[var(--text-3)]">{t.kpi.openCases}</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--text)]">
            {kpi?.open_cases ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)]">
            {t.kpi.closedCases}: {kpi?.closed_cases ?? 0}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onChangeFilters({ ...filters, status: 'open', severity: 'S2' })}
          className="qms-card-hover rounded-2xl bg-[var(--block)] p-4 text-left"
        >
          <div className="text-xs text-[var(--text-3)]">{t.kpi.highRisk}</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--danger-text)]">
            {kpi?.high_risk_open ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)]">
            S1: {dashboard?.by_severity?.S1 ?? 0} · S2: {dashboard?.by_severity?.S2 ?? 0}
          </div>
        </button>

        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{t.kpi.quarantined}</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--warning-text)]">
            {kpi?.quarantined_units ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)]">
            {t.kpi.openCapa}: {kpi?.open_capa_actions ?? 0}
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-3)]">
            <span>{t.kpi.slaEscalated}</span>
            {(kpi?.sla_escalated ?? 0) > 0 ? (
              <span className="size-2 shrink-0 rounded-full bg-[var(--danger)]" />
            ) : null}
          </div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--text)]">
            {kpi?.sla_escalated ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)]">
            {locale === 'zh' ? `重开记录 ${kpi?.reopened_cases ?? 0}` : `Reopened ${kpi?.reopened_cases ?? 0}`}
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-1 items-center gap-2">
          <div className="relative min-w-0 flex-1 md:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              ref={searchRef}
              value={filters.keyword}
              onChange={(e) => onChangeFilters({ ...filters, keyword: e.target.value })}
              placeholder={t.filter.searchPlaceholder}
              className="qms-input pl-9"
            />
          </div>

          <button
            type="button"
            onClick={() => setMobileFilterOpen((v) => !v)}
            className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-medium md:hidden ${
              activeFilterCount > 0
                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                : 'bg-[var(--block)] text-[var(--text-2)]'
            }`}
          >
            <Filter className="h-3.5 w-3.5" />
            <span>{t.filter.moreFilters}</span>
            {activeFilterCount > 0 ? (
              <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--brand)] px-1 text-[11px] font-semibold leading-none tabular-nums text-white">
                <span>{activeFilterCount}</span>
              </span>
            ) : null}
          </button>
        </div>

        {/* Desktop inline filter pills */}
        <div className="hidden items-center gap-2 md:flex">
          <AppSelect
            variant="pill"
            value={filters.status}
            onValueChange={(v) => onChangeFilters({ ...filters, status: v })}
            options={[
              { value: 'all', label: t.status.all },
              { value: 'open', label: t.status.open },
              { value: 'new', label: t.status.new },
              { value: 'triaged', label: t.status.triaged },
              { value: 'contained', label: t.status.contained },
              { value: 'investigating', label: t.status.investigating },
              { value: 'actioning', label: t.status.actioning },
              { value: 'verifying', label: t.status.verifying },
              { value: 'reopened', label: t.status.reopened },
              { value: 'closed', label: t.status.closed },
            ]}
          />
          <AppSelect
            variant="pill"
            value={filters.severity}
            onValueChange={(v) => onChangeFilters({ ...filters, severity: v })}
            options={[
              { value: 'all', label: t.severity.all },
              { value: 'S1', label: t.severity.S1 },
              { value: 'S2', label: t.severity.S2 },
              { value: 'S3', label: t.severity.S3 },
              { value: 'S4', label: t.severity.S4 },
            ]}
          />
          <AppSelect
            variant="pill"
            value={filters.source}
            onValueChange={(v) => onChangeFilters({ ...filters, source: v })}
            options={[
              { value: 'all', label: t.source.all },
              { value: 'inspect', label: t.source.inspect },
              { value: 'complaint', label: t.source.complaint },
              { value: 'supplier', label: t.source.supplier },
              { value: 'audit', label: t.source.audit },
              { value: 'manual', label: t.source.manual },
            ]}
          />
          {activeFilterCount > 0 ? (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
            >
              <RotateCcw className="h-3 w-3" />
              {t.filter.reset}
            </button>
          ) : null}
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] qms-pill-hover hover:text-[var(--text)] whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            {t.app.exportCapa}
          </button>
        </div>
      </div>

      {/* Mobile collapsible filters */}
      {mobileFilterOpen ? (
        <div className="space-y-2.5 rounded-2xl bg-[var(--block)] p-3.5 md:hidden">
          <div className="grid grid-cols-1 gap-2">
            <AppSelect
              value={filters.status}
              onValueChange={(v) => onChangeFilters({ ...filters, status: v })}
              options={[
                { value: 'all', label: t.status.all },
                { value: 'open', label: t.status.open },
                { value: 'actioning', label: t.status.actioning },
                { value: 'verifying', label: t.status.verifying },
                { value: 'closed', label: t.status.closed },
              ]}
            />
            <AppSelect
              value={filters.severity}
              onValueChange={(v) => onChangeFilters({ ...filters, severity: v })}
              options={[
                { value: 'all', label: t.severity.all },
                { value: 'S1', label: t.severity.S1 },
                { value: 'S2', label: t.severity.S2 },
                { value: 'S3', label: t.severity.S3 },
                { value: 'S4', label: t.severity.S4 },
              ]}
            />
            <AppSelect
              value={filters.source}
              onValueChange={(v) => onChangeFilters({ ...filters, source: v })}
              options={[
                { value: 'all', label: t.source.all },
                { value: 'inspect', label: t.source.inspect },
                { value: 'complaint', label: t.source.complaint },
                { value: 'supplier', label: t.source.supplier },
                { value: 'audit', label: t.source.audit },
                { value: 'manual', label: t.source.manual },
              ]}
            />
          </div>
          <div className="flex items-center justify-between pt-1">
            {activeFilterCount > 0 ? (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs text-[var(--text-3)]"
              >
                {t.filter.reset}
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={() => setMobileFilterOpen(false)}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
            >
              {t.filter.apply}
            </button>
          </div>
        </div>
      ) : null}

      {/* Empty State */}
      {cases.length === 0 ? (
        <div className="rounded-2xl bg-[var(--block)] py-14 text-center">
          <ShieldAlert className="mx-auto h-8 w-8 text-[var(--text-4)]" />
          <div className="mt-2 text-sm text-[var(--text-3)]">{t.filter.empty}</div>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-xs font-medium text-[var(--text-3)]">
                    <th className="py-3 pl-4 pr-3 whitespace-nowrap">{t.table.caseNo}</th>
                    <th className="px-3 py-3 whitespace-nowrap">{t.table.title}</th>
                    <th className="px-3 py-3 whitespace-nowrap">{t.table.severity}</th>
                    <th className="px-3 py-3 whitespace-nowrap">{t.table.status}</th>
                    <th className="px-3 py-3 whitespace-nowrap">{t.table.owner}</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">{t.table.quarantine}</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">{t.table.capa}</th>
                    <th className="py-3 pl-3 pr-4 text-right whitespace-nowrap">{t.table.dueDate}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {cases.map((c) => (
                    <tr
                      key={c.id}
                      onClick={() => onSelectCase(c.id)}
                      className="cursor-pointer transition-colors qms-row-hover"
                    >
                      <td className="py-3 pl-4 pr-3 align-top font-mono text-xs font-semibold whitespace-nowrap text-[var(--text)]">
                        <div className="flex items-center gap-1.5">
                          <span>{c.case_no}</span>
                          {c.sla_escalated ? (
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--danger-text)]" />
                          ) : null}
                        </div>
                      </td>
                      <td className="max-w-md px-3 py-3 align-top">
                        <div className="truncate font-medium text-[var(--text)]">{c.title}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--text-3)]">
                          {c.factory_name ? <span>{c.factory_name}</span> : null}
                          {c.product_code ? <span className="font-mono">{c.product_code}</span> : null}
                          {c.lot_no ? <span className="font-mono">{c.lot_no}</span> : null}
                          <span>{t.source[c.source_type]}</span>
                        </div>
                      </td>
                      <td className="px-3 py-3 align-top whitespace-nowrap">
                        <SeverityBadge severity={c.severity} />
                      </td>
                      <td className="px-3 py-3 align-top whitespace-nowrap">
                        <StatusBadge status={c.status} />
                      </td>
                      <td className="px-3 py-3 align-top text-xs whitespace-nowrap text-[var(--text-2)]">
                        {c.owner_name || '—'}
                      </td>
                      <td className="px-3 py-3 text-right align-top text-xs tabular-nums whitespace-nowrap">
                        {(c.quarantined_remaining ?? 0) > 0 ? (
                          <span className="font-semibold text-[var(--warning-text)]">
                            {c.quarantined_remaining} {c.unit}
                          </span>
                        ) : (
                          <span className="text-[var(--text-3)]">0</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right align-top text-xs tabular-nums whitespace-nowrap text-[var(--text-2)]">
                        {(c.total_capa_count ?? 0) - (c.open_capa_count ?? 0)}/{c.total_capa_count ?? 0}
                      </td>
                      <td className="py-3 pl-3 pr-4 text-right align-top text-xs tabular-nums whitespace-nowrap text-[var(--text-2)]">
                        {c.due_date || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards (<768px) */}
          <div className="space-y-2.5 md:hidden">
            {cases.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onSelectCase(c.id)}
                className="block w-full rounded-2xl bg-[var(--block)] p-4 text-left"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <SeverityBadge severity={c.severity} />
                    <span className="font-mono text-xs font-semibold text-[var(--text)]">
                      {c.case_no}
                    </span>
                    {c.sla_escalated ? (
                      <AlertTriangle className="h-3.5 w-3.5 text-[var(--danger-text)]" />
                    ) : null}
                  </div>
                  <StatusBadge status={c.status} />
                </div>
                <div className="mt-2 text-sm font-medium text-[var(--text)]">{c.title}</div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                  {c.factory_name ? <span>{c.factory_name}</span> : null}
                  {c.product_code ? <span className="font-mono">{c.product_code}</span> : null}
                  {c.lot_no ? <span className="font-mono">{c.lot_no}</span> : null}
                  <span>{c.owner_name || '—'}</span>
                  {(c.quarantined_remaining ?? 0) > 0 ? (
                    <span className="font-medium text-[var(--warning-text)]">
                      {t.table.quarantine} {c.quarantined_remaining} {c.unit}
                    </span>
                  ) : null}
                  {c.due_date ? <span className="tabular-nums">{c.due_date}</span> : null}
                </div>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
