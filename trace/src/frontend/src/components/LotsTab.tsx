import { useEffect, useRef } from 'react'
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpLeft,
  CheckCircle2,
  Download,
  RotateCcw,
  Search,
  Upload,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  DataQualityBadge,
  LotStatusBadge,
  LotTypeBadge,
} from '@/components/Badges'
import { downloadWithAuth } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { DashboardResponse, Lot } from '@/lib/types'

export interface LotFilters {
  lot_no: string
  lot_type: string
  status: string
  data_quality: string
  source_system: string
}

interface LotsTabProps {
  lots: Lot[]
  dashboard: DashboardResponse | null
  filters: LotFilters
  onChangeFilters: (next: LotFilters) => void
  onSelectLot: (id: string) => void
  onTraceLot: (lotNo: string, direction: 'downstream' | 'upstream') => void
  onOpenImport: () => void
}

export function LotsTab({
  lots,
  dashboard,
  filters,
  onChangeFilters,
  onSelectLot,
  onTraceLot,
  onOpenImport,
}: LotsTabProps) {
  const { locale, t } = useI18n()
  const searchRef = useRef<HTMLInputElement | null>(null)

  // Naked '/' focuses search when not typing in an input (never hijack Cmd/Ctrl+K)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable) {
        return
      }
      e.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const hasActiveFilters =
    filters.lot_no !== '' ||
    filters.lot_type !== 'all' ||
    filters.status !== 'all' ||
    filters.data_quality !== 'all' ||
    filters.source_system !== 'all'

  const kpi = dashboard?.kpi
  const alertTotal =
    (kpi?.incomplete_lots ?? 0) +
    (kpi?.conflict_lots ?? 0) +
    (kpi?.missing_serials ?? 0)

  const handleExport = async () => {
    try {
      await downloadWithAuth('/exports/lots', 'trace-lots.csv')
      await showToast('success', locale === 'zh' ? '已导出批次台账 CSV' : 'Lots CSV exported')
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      {/* KPI Overview Row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button
          type="button"
          onClick={() =>
            onChangeFilters({ lot_no: '', lot_type: 'all', status: 'all', data_quality: 'all', source_system: 'all' })
          }
          className="trace-card-hover rounded-2xl bg-[var(--block)] p-4 text-left"
        >
          <div className="text-xs text-[var(--text-3)]">{t.kpi.totalLots}</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-[var(--text)]">
              {kpi?.total_lots ?? 0}
            </span>
            <span className="text-xs text-[var(--text-2)]">
              {locale === 'zh' ? `可用 ${kpi?.active_lots ?? 0}` : `${kpi?.active_lots ?? 0} active`}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onTraceLot('LOT-AL-260401-08', 'downstream')}
          className="trace-card-hover rounded-2xl bg-[var(--block)] p-4 text-left"
        >
          <div className="text-xs text-[var(--text-3)]">{t.kpi.shippedUnits}</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-[var(--primary-text)]">
              {kpi?.total_shipped_qty ?? 0}
            </span>
            <span className="text-xs text-[var(--text-2)]">
              {locale === 'zh' ? `${kpi?.shipped_orders ?? 0} 笔出货单` : `${kpi?.shipped_orders ?? 0} orders`}
            </span>
          </div>
        </button>

        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{t.kpi.serials}</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-[var(--text)]">
              {kpi?.total_serials ?? 0}
            </span>
            {(kpi?.missing_serials ?? 0) > 0 ? (
              <span className="text-xs font-medium text-[var(--warning-text)]">
                {locale === 'zh' ? `${kpi?.missing_serials} 待核` : `${kpi?.missing_serials} missing`}
              </span>
            ) : null}
          </div>
        </div>

        <button
          type="button"
          onClick={() =>
            onChangeFilters({
              ...filters,
              data_quality: filters.data_quality === 'incomplete' ? 'conflict' : 'incomplete',
            })
          }
          className="trace-card-hover rounded-2xl bg-[var(--block)] p-4 text-left"
        >
          <div className="text-xs text-[var(--text-3)]">{t.kpi.alerts}</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`text-2xl font-semibold tabular-nums ${
                alertTotal > 0 ? 'text-[var(--warning-text)]' : 'text-[var(--text)]'
              }`}
            >
              {alertTotal}
            </span>
            <span className="text-xs text-[var(--text-2)]">
              {locale === 'zh'
                ? `返工边 ${kpi?.rework_edges ?? 0} / 快照 ${kpi?.snapshots_count ?? 0}`
                : `${kpi?.rework_edges ?? 0} rework / ${kpi?.snapshots_count ?? 0} snaps`}
            </span>
          </div>
        </button>
      </div>

      {/* Explicit Filter & Action Toolbar */}
      <div className="flex flex-col gap-2.5 md:flex-row md:flex-wrap md:items-center md:justify-between">
        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              ref={searchRef}
              type="text"
              value={filters.lot_no}
              onChange={(e) => onChangeFilters({ ...filters, lot_no: e.target.value })}
              placeholder={t.common.searchPlaceholder}
              className="trace-input pl-9"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <AppSelect
              variant="pill"
              value={filters.lot_type}
              onValueChange={(v) => onChangeFilters({ ...filters, lot_type: v })}
              options={[
                { value: 'all', label: `${locale === 'zh' ? '类型' : 'Type'}: ${t.common.all}` },
                { value: 'incoming', label: t.lotType.incoming },
                { value: 'subcontract', label: t.lotType.subcontract },
                { value: 'wip', label: t.lotType.wip },
                { value: 'finished', label: t.lotType.finished },
                { value: 'rework', label: t.lotType.rework },
                { value: 'split', label: t.lotType.split },
                { value: 'merged', label: t.lotType.merged },
              ]}
            />
            <AppSelect
              variant="pill"
              value={filters.status}
              onValueChange={(v) => onChangeFilters({ ...filters, status: v })}
              options={[
                { value: 'all', label: `${locale === 'zh' ? '状态' : 'Status'}: ${t.common.all}` },
                { value: 'open', label: t.lotStatus.open },
                { value: 'partially_consumed', label: t.lotStatus.partially_consumed },
                { value: 'consumed', label: t.lotStatus.consumed },
                { value: 'quarantined', label: t.lotStatus.quarantined },
                { value: 'released', label: t.lotStatus.released },
                { value: 'scrapped', label: t.lotStatus.scrapped },
              ]}
            />
            <AppSelect
              variant="pill"
              value={filters.data_quality}
              onValueChange={(v) => onChangeFilters({ ...filters, data_quality: v })}
              options={[
                { value: 'all', label: `${locale === 'zh' ? '完整性' : 'Quality'}: ${t.common.all}` },
                { value: 'complete', label: t.quality.complete },
                { value: 'incomplete', label: t.quality.incomplete },
                { value: 'conflict', label: t.quality.conflict },
              ]}
            />
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={() =>
                  onChangeFilters({
                    lot_no: '',
                    lot_type: 'all',
                    status: 'all',
                    data_quality: 'all',
                    source_system: 'all',
                  })
                }
                className="inline-flex h-10 md:h-8 items-center gap-1 rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill-button-hover)] hover:text-[var(--text)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{t.common.reset}</span>
              </button>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] transition-colors trace-pill-hover whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5 text-[var(--text-2)]" />
            <span>{t.common.importCsv}</span>
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] transition-colors trace-pill-hover whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-[var(--text-2)]" />
            <span>{t.common.exportCsv}</span>
          </button>
        </div>
      </div>

      {/* Desktop Table (>= 768px) */}
      <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
        {lots.length === 0 ? (
          <div className="py-14 text-center text-sm text-[var(--text-3)]">{t.common.empty}</div>
        ) : (
          <div className="min-w-0 overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--separator)] text-xs font-medium text-[var(--text-3)]">
                  <th className="py-3 pl-4 pr-2 whitespace-nowrap">{locale === 'zh' ? '批次号' : 'Lot No'}</th>
                  <th className="px-2 py-3 whitespace-nowrap">{locale === 'zh' ? '物料与规格' : 'Item'}</th>
                  <th className="px-2 py-3 whitespace-nowrap">{locale === 'zh' ? '类型' : 'Type'}</th>
                  <th className="hidden px-2 py-3 whitespace-nowrap lg:table-cell">{locale === 'zh' ? '供应商 / 车间' : 'Supplier'}</th>
                  <th className="px-2 py-3 text-right whitespace-nowrap">{locale === 'zh' ? '结存 / 投入' : 'Balance / In'}</th>
                  <th className="px-2 py-3 whitespace-nowrap">{locale === 'zh' ? '状态' : 'Status'}</th>
                  <th className="px-2 py-3 whitespace-nowrap">{locale === 'zh' ? '完整性' : 'Data'}</th>
                  <th className="py-3 pl-2 pr-4 text-right whitespace-nowrap">{locale === 'zh' ? '谱系操作' : 'Trace'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)]">
                {lots.map((lot) => {
                  const totalIn = lot.opening_qty + lot.received_qty + lot.produced_qty + lot.returned_qty
                  return (
                    <tr
                      key={lot.id}
                      onClick={() => onSelectLot(lot.id)}
                      className="cursor-pointer transition-colors trace-row-hover"
                    >
                      <td className="max-w-[164px] xl:max-w-[200px] py-3 pl-4 pr-2 whitespace-nowrap">
                        <div className="flex min-w-0 items-center gap-1 font-medium text-[var(--text)] tabular-nums">
                          <span className="truncate" title={lot.lot_no}>{lot.lot_no}</span>
                          {lot.conserved ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" aria-label="Conserved" />
                          ) : (
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--danger-text)]" />
                          )}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-[var(--text-3)]" title={`${lot.source_system}${lot.external_id ? ` · ${lot.external_id}` : ''}`}>
                          {lot.source_system}{lot.external_id ? ` · ${lot.external_id}` : ''}
                        </div>
                      </td>
                      <td className="min-w-0 max-w-[148px] xl:max-w-[220px] px-2 py-3">
                        <div className="truncate font-medium text-[var(--text)]" title={lot.item_name}>{lot.item_name}</div>
                        <div className="truncate text-[11px] text-[var(--text-3)]" title={`${lot.item_code}${lot.spec ? ` ${lot.spec}` : ''}`}>
                          {lot.item_code}{lot.spec ? ` ${lot.spec}` : ''}
                        </div>
                      </td>
                      <td className="px-2 py-3 whitespace-nowrap">
                        <LotTypeBadge lotType={lot.lot_type} />
                      </td>
                      <td className="hidden min-w-0 max-w-[104px] xl:max-w-[144px] px-2 py-3 text-xs text-[var(--text-2)] lg:table-cell">
                        <div className="truncate" title={lot.supplier_name || '—'}>{lot.supplier_name || '—'}</div>
                        <div className="truncate text-[11px] text-[var(--text-3)]" title={lot.factory_name}>{lot.factory_name}</div>
                      </td>
                      <td className="px-2 py-3 text-right whitespace-nowrap tabular-nums">
                        <div className="font-semibold text-[var(--text)]">
                          {lot.closing_qty} <span className="text-[11px] font-normal text-[var(--text-3)]">{lot.uom}</span>
                        </div>
                        <div className="text-[11px] text-[var(--text-3)]">
                          {locale === 'zh' ? '入' : 'In'} {totalIn}
                          {lot.shipped_qty > 0 ? ` / ${locale === 'zh' ? '出' : 'Out'} ${lot.shipped_qty}` : ''}
                        </div>
                      </td>
                      <td className="px-2 py-3 whitespace-nowrap">
                        <LotStatusBadge status={lot.status} />
                      </td>
                      <td className="px-2 py-3 whitespace-nowrap">
                        <DataQualityBadge quality={lot.data_quality} />
                        {(lot.missing_serials ?? 0) > 0 ? (
                          <div className="mt-0.5 text-[11px] text-[var(--warning-text)]">
                            {locale === 'zh' ? `${lot.missing_serials} 待核` : `${lot.missing_serials} missing`}
                          </div>
                        ) : null}
                      </td>
                      <td
                        className="py-3 pl-2 pr-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title={t.common.traceForward}
                            onClick={() => onTraceLot(lot.lot_no, 'downstream')}
                            className="inline-flex h-7 items-center gap-0.5 rounded-md bg-[var(--primary-soft)] px-1.5 xl:px-2 text-[11px] xl:text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
                          >
                            <ArrowDownRight className="h-3.5 w-3.5 shrink-0" />
                            <span className="xl:hidden">{locale === 'zh' ? '前向' : 'Down'}</span>
                            <span className="hidden xl:inline">{t.common.traceForward}</span>
                          </button>
                          <button
                            type="button"
                            title={t.common.traceBackward}
                            onClick={() => onTraceLot(lot.lot_no, 'upstream')}
                            className="inline-flex h-7 items-center gap-0.5 rounded-md bg-[var(--fill)] px-1.5 xl:px-2 text-[11px] xl:text-xs font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
                          >
                            <ArrowUpLeft className="h-3.5 w-3.5 shrink-0" />
                            <span className="xl:hidden">{locale === 'zh' ? '后向' : 'Up'}</span>
                            <span className="hidden xl:inline">{t.common.traceBackward}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Mobile Cards (< 768px) */}
      <div className="space-y-2.5 md:hidden">
        {lots.length === 0 ? (
          <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-sm text-[var(--text-3)]">
            {t.common.empty}
          </div>
        ) : (
          lots.map((lot) => (
            <div
              key={lot.id}
              onClick={() => onSelectLot(lot.id)}
              className="rounded-2xl bg-[var(--block)] p-3.5 active:opacity-95"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold tabular-nums text-[var(--text)]">
                    {lot.lot_no}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-[var(--text-2)]">
                    {lot.item_name} ({lot.item_code})
                  </div>
                </div>
                <LotStatusBadge status={lot.status} />
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--text-2)]">
                <LotTypeBadge lotType={lot.lot_type} />
                <DataQualityBadge quality={lot.data_quality} />
                <span className="tabular-nums font-medium text-[var(--text)]">
                  {locale === 'zh' ? '结存' : 'Bal'} {lot.closing_qty} {lot.uom}
                </span>
                {lot.supplier_name ? <span>{lot.supplier_name}</span> : null}
              </div>

              <div
                className="mt-3 flex items-center gap-2 border-t border-[var(--separator)] pt-2.5"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => onTraceLot(lot.lot_no, 'downstream')}
                  className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg bg-[var(--primary-soft)] text-xs font-medium text-[var(--primary-text)]"
                >
                  <ArrowDownRight className="h-3.5 w-3.5" />
                  <span>{t.common.traceForward}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onTraceLot(lot.lot_no, 'upstream')}
                  className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg bg-[var(--fill)] text-xs font-medium text-[var(--text)]"
                >
                  <ArrowUpLeft className="h-3.5 w-3.5" />
                  <span>{t.common.traceBackward}</span>
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
