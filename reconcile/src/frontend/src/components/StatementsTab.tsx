import { useMemo, useState } from 'react'
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from '@tanstack/react-table'
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Download,
  RotateCcw,
  Search,
  Upload,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { StatusBadge } from '@/components/StatusBadge'
import { downloadWithAuth, formatMoney } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Account, BankLine, DashboardStats } from '@/lib/types'

interface StatementsTabProps {
  lines: BankLine[]
  accounts: Account[]
  stats: DashboardStats | null
  accountFilter: string
  periodFilter: string
  statusFilter: string
  directionFilter: string
  search: string
  canImport: boolean
  onAccountFilter: (v: string) => void
  onPeriodFilter: (v: string) => void
  onStatusFilter: (v: string) => void
  onDirectionFilter: (v: string) => void
  onSearch: (v: string) => void
  onResetFilters: () => void
  onOpenImport: () => void
  onSelectLine: (line: BankLine) => void
}

export function StatementsTab({
  lines,
  accounts,
  stats,
  accountFilter,
  periodFilter,
  statusFilter,
  directionFilter,
  search,
  canImport,
  onAccountFilter,
  onPeriodFilter,
  onStatusFilter,
  onDirectionFilter,
  onSearch,
  onResetFilters,
  onOpenImport,
  onSelectLine,
}: StatementsTabProps) {
  const { t, locale } = useI18n()
  const [exporting, setExporting] = useState(false)

  const periodOptions = useMemo(() => {
    const set = new Set<string>(['2026-12', '2026-11'])
    for (const l of lines) {
      if (l.period_key) set.add(l.period_key)
    }
    return [
      { value: 'all', label: t.common.allPeriods },
      ...Array.from(set)
        .sort()
        .reverse()
        .map((p) => ({ value: p, label: p })),
    ]
  }, [lines, t.common.allPeriods])

  const hasActiveFilter =
    accountFilter !== 'all' ||
    periodFilter !== 'all' ||
    statusFilter !== 'all' ||
    directionFilter !== 'all' ||
    search.trim() !== ''

  const handleExport = async (fmt: 'csv' | 'xlsx') => {
    setExporting(true)
    try {
      const sp = new URLSearchParams({ format: fmt })
      if (accountFilter !== 'all') sp.set('account_id', accountFilter)
      if (periodFilter !== 'all') sp.set('period_key', periodFilter)
      if (statusFilter !== 'all') sp.set('status', statusFilter)
      await downloadWithAuth(`/exports/lines?${sp.toString()}`, `reconcile_lines.${fmt}`)
      void showToast(
        'success',
        locale === 'zh' ? `已导出 ${fmt.toUpperCase()}` : `${fmt.toUpperCase()} exported`,
      )
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : locale === 'zh' ? '导出失败' : 'Export failed',
      )
    } finally {
      setExporting(false)
    }
  }

  const columns = useMemo<ColumnDef<BankLine>[]>(
    () => [
      {
        accessorKey: 'tx_date',
        header: t.common.date,
        cell: ({ row }) => (
          <div className="whitespace-nowrap">
            <div className="font-medium tabular-nums text-[var(--text)]">
              {row.original.tx_date}
            </div>
            <div className="text-[11px] text-[var(--text-3)] tabular-nums">
              {row.original.period_key}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'account_name',
        header: t.common.account,
        cell: ({ row }) => (
          <div className="min-w-[130px]">
            <div className="truncate font-medium text-[var(--text)]">
              {row.original.account_name}
            </div>
            <div className="truncate text-[11px] text-[var(--text-3)] tabular-nums">
              {row.original.account_no_masked}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'counterparty',
        header: t.common.counterparty,
        cell: ({ row }) => (
          <div className="max-w-[260px]">
            <div className="flex items-center gap-1.5">
              <span className="truncate font-medium text-[var(--text)]">
                {row.original.counterparty || '—'}
              </span>
              {row.original.suspected_duplicate ? (
                <span
                  title={locale === 'zh' ? '无银行流水号疑似重复' : 'Suspected duplicate (no tx_no)'}
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--warning-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--warning-text)]"
                >
                  <AlertTriangle className="h-2.5 w-2.5" />
                  {locale === 'zh' ? '疑似重复' : 'Suspected dup'}
                </span>
              ) : null}
              {row.original.is_internal_transfer ? (
                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--info-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--info-text)]">
                  <ArrowLeftRight className="h-2.5 w-2.5" />
                  {locale === 'zh' ? '内部划转' : 'Internal transfer'}
                </span>
              ) : null}
            </div>
            <div className="truncate text-xs text-[var(--text-3)]">
              {row.original.memo || row.original.bank_tx_no || '—'}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'amount_cents',
        header: () => <div className="text-right">{t.common.amount}</div>,
        cell: ({ row }) => {
          const isIn = row.original.direction === 'in'
          return (
            <div className="whitespace-nowrap text-right">
              <div
                className={`inline-flex items-center gap-1 font-semibold tabular-nums ${
                  isIn ? 'text-[var(--primary-text)]' : 'text-[var(--text)]'
                }`}
              >
                {isIn ? (
                  <ArrowDownLeft className="h-3.5 w-3.5" />
                ) : (
                  <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-3)]" />
                )}
                <span>
                  {isIn ? '+' : '-'}
                  {formatMoney(row.original.amount_cents, row.original.currency)}
                </span>
              </div>
              {row.original.adjusted_cents !== 0 ? (
                <div className="text-[11px] text-[var(--info-text)] tabular-nums">
                  {t.common.adjShort} {formatMoney(row.original.adjusted_cents, row.original.currency, true)}
                </div>
              ) : null}
            </div>
          )
        },
      },
      {
        accessorKey: 'remaining_cents',
        header: () => <div className="text-right">{t.common.remaining}</div>,
        cell: ({ row }) => (
          <div
            className={`whitespace-nowrap text-right font-semibold tabular-nums ${
              row.original.remaining_cents > 0
                ? 'text-[var(--warning-text)]'
                : 'text-[var(--text-3)]'
            }`}
          >
            {formatMoney(row.original.remaining_cents, row.original.currency)}
          </div>
        ),
      },
      {
        accessorKey: 'status',
        header: t.common.status,
        cell: ({ row }) => (
          <div className="whitespace-nowrap">
            <StatusBadge status={row.original.status} />
          </div>
        ),
      },
    ],
    [t, locale],
  )

  const table = useReactTable({
    data: lines,
    columns,
    getCoreRowModel: getCoreRowModel(),
  })

  return (
    <div className="space-y-4">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rc-card-hover rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{t.kpi.unmatchedLines}</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--text)]">
            {stats?.unmatched_lines ?? 0}
          </div>
          <div className="mt-1 text-xs text-[var(--text-3)] tabular-nums">
            {t.kpi.totalLines(stats?.total_lines ?? lines.length)}
          </div>
        </div>
        <div className="rc-card-hover rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{t.kpi.unmatchedIn}</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--primary-text)]">
            {formatMoney(stats?.unmatched_in_cents ?? 0, 'CNY')}
          </div>
          <div className="mt-1 text-xs text-[var(--text-3)] tabular-nums">
            {t.kpi.unmatchedOut(formatMoney(stats?.unmatched_out_cents ?? 0, 'CNY'))}
          </div>
        </div>
        <div className="rc-card-hover rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{t.kpi.claimingLines}</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--warning-text)]">
            {stats?.claiming_lines ?? 0}
          </div>
          <div className="mt-1 text-xs text-[var(--text-3)] tabular-nums">
            {t.kpi.suspectedDup(stats?.suspected_dup_lines ?? 0)}
          </div>
        </div>
        <div className="rc-card-hover rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{t.kpi.reconciledRatio}</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--text)]">
            {stats?.reconciled_lines ?? 0}
          </div>
          <div className="mt-1 text-xs text-[var(--text-3)] tabular-nums">
            {t.kpi.internalTransfers(stats?.internal_transfer_lines ?? 0)}
          </div>
        </div>
      </div>

      {/* Filter & Action Toolbar */}
      <div className="flex flex-col gap-2.5 md:flex-row md:flex-wrap md:items-center md:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative w-full md:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => onSearch(e.target.value)}
              placeholder={t.common.search}
              className="rc-input !pl-9"
            />
          </div>
          <AppSelect
            variant="pill"
            value={accountFilter}
            onValueChange={onAccountFilter}
            options={[
              { value: 'all', label: t.common.allAccounts },
              ...accounts.map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` })),
            ]}
          />
          <AppSelect
            variant="pill"
            value={periodFilter}
            onValueChange={onPeriodFilter}
            options={periodOptions}
          />
          <AppSelect
            variant="pill"
            value={statusFilter}
            onValueChange={onStatusFilter}
            options={[
              { value: 'all', label: t.common.allStatus },
              { value: 'unmatched', label: t.status.unmatched },
              { value: 'pending', label: t.status.pending },
              { value: 'suggested', label: t.status.suggested },
              { value: 'claiming', label: t.status.claiming },
              { value: 'partial', label: t.status.partial },
              { value: 'reconciled', label: t.status.reconciled },
              { value: 'locked', label: t.status.locked },
            ]}
          />
          <AppSelect
            variant="pill"
            value={directionFilter}
            onValueChange={onDirectionFilter}
            options={[
              { value: 'all', label: t.common.allDirections },
              { value: 'in', label: t.common.inflow },
              { value: 'out', label: t.common.outflow },
            ]}
          />
          {hasActiveFilter ? (
            <button
              type="button"
              onClick={onResetFilters}
              className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--fill-hover)]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>{t.common.reset}</span>
            </button>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            disabled={exporting}
            onClick={() => handleExport('csv')}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors rc-pill-hover hover:text-[var(--text)]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => handleExport('xlsx')}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors rc-pill-hover hover:text-[var(--text)]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>XLSX</span>
          </button>
          {canImport ? (
            <button
              type="button"
              onClick={onOpenImport}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)]"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{t.common.importBtn}</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Desktop Table (>= 768px) */}
      <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id} className="border-b border-[var(--separator)] text-xs text-[var(--text-3)]">
                  {hg.headers.map((header, idx) => (
                    <th
                      key={header.id}
                      className={`whitespace-nowrap py-3 font-medium ${
                        idx === 0
                          ? 'pl-4 pr-3'
                          : idx === hg.headers.length - 1
                            ? 'pl-3 pr-4'
                            : 'px-3'
                      }`}
                    >
                      {flexRender(header.column.columnDef.header, header.getContext())}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-[var(--separator)]">
              {table.getRowModel().rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={columns.length}
                    className="py-12 text-center text-sm text-[var(--text-3)]"
                  >
                    {t.common.empty}
                  </td>
                </tr>
              ) : (
                table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => onSelectLine(row.original)}
                    className="rc-row-hover cursor-pointer transition-colors"
                  >
                    {row.getVisibleCells().map((cell, idx) => (
                      <td
                        key={cell.id}
                        className={`py-3 align-middle ${
                          idx === 0
                            ? 'pl-4 pr-3'
                            : idx === row.getVisibleCells().length - 1
                              ? 'pl-3 pr-4'
                              : 'px-3'
                        }`}
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Cards (< 768px) */}
      <div className="space-y-2.5 md:hidden">
        {lines.length === 0 ? (
          <div className="rounded-2xl bg-[var(--block)] py-10 text-center text-sm text-[var(--text-3)]">
            {t.common.empty}
          </div>
        ) : (
          lines.map((line) => {
            const isIn = line.direction === 'in'
            return (
              <button
                key={line.id}
                type="button"
                onClick={() => onSelectLine(line)}
                className="block w-full rounded-2xl bg-[var(--block)] p-4 text-left transition-colors active:bg-[var(--block-hover)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-[var(--text)]">
                      {line.counterparty || '—'}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                      {line.memo || line.bank_tx_no || '—'}
                    </div>
                  </div>
                  <StatusBadge status={line.status} />
                </div>
                <div className="mt-3 flex items-end justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                    <span className="tabular-nums">{line.tx_date}</span>
                    <span className="truncate">{line.account_name}</span>
                  </div>
                  <div className="shrink-0 text-right">
                    <div
                      className={`text-sm font-semibold tabular-nums ${
                        isIn ? 'text-[var(--primary-text)]' : 'text-[var(--text)]'
                      }`}
                    >
                      {isIn ? '+' : '-'}
                      {formatMoney(line.amount_cents, line.currency)}
                    </div>
                    {line.remaining_cents > 0 ? (
                      <div className="text-[11px] text-[var(--warning-text)] tabular-nums">
                        {t.common.remaining} {formatMoney(line.remaining_cents, line.currency)}
                      </div>
                    ) : null}
                  </div>
                </div>
              </button>
            )
          })
        )}
      </div>
    </div>
  )
}
