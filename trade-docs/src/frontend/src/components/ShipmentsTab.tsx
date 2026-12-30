import { useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Copy,
  FileSpreadsheet,
  ListTodo,
  Package as PackageIcon,
  Plus,
  Search,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { StatusBadge } from '@/components/StatusBadge'
import { ShipmentFormDrawer } from '@/components/ShipmentFormDrawer'
import { api } from '@/lib/api'
import { confirmAction, createFollowupTask, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  DashboardResponse,
  DocTemplate,
  Party,
  Shipment,
  ShipmentDetail,
} from '@/lib/types'

interface ShipmentsTabProps {
  shipments: Shipment[]
  dashboard: DashboardResponse | null
  parties: Party[]
  templates: DocTemplate[]
  canVoid: boolean
  onOpenWorkbench: (shipmentId: string) => void
  onReload: () => Promise<void>
}

export function ShipmentsTab({
  shipments,
  dashboard,
  parties,
  templates,
  canVoid,
  onOpenWorkbench,
  onReload,
}: ShipmentsTabProps) {
  const { locale, t } = useI18n()
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editing, setEditing] = useState<Shipment | null>(null)
  const [busyId, setBusyId] = useState('')

  const filtered = shipments.filter((s) => {
    if (statusFilter !== 'all' && s.status !== statusFilter) return false
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      const hay =
        `${s.shipment_no} ${s.invoice_no} ${s.container_no} ${s.shipper_name ?? ''} ${s.consignee_name ?? ''} ${s.destination_country}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })

  const hasFilter = search.trim() !== '' || statusFilter !== 'all'

  const handleCopy = async (s: Shipment) => {
    setBusyId(s.id)
    try {
      const copied = await api.copyShipment(s.id)
      void showToast('success', `${t('copySuccess')}: ${copied.shipment.shipment_no}`)
      await onReload()
      onOpenWorkbench(copied.shipment.id)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Copy failed')
    } finally {
      setBusyId('')
    }
  }

  const handleDelete = async (s: Shipment) => {
    const ok = await confirmAction({
      title: `${t('delete')} ${s.shipment_no}`,
      message: t('confirmDeleteShipment'),
      confirmText: t('delete'),
      cancelText: t('cancel'),
      danger: true,
    })
    if (!ok) return
    setBusyId(s.id)
    try {
      await api.deleteShipment(s.id)
      void showToast('success', locale === 'zh' ? '已删除草稿批次' : 'Draft shipment deleted')
      await onReload()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Delete failed')
    } finally {
      setBusyId('')
    }
  }

  const handleCreateTask = async (s: Shipment) => {
    const taskId = await createFollowupTask({
      name: `[${s.shipment_no}] ${locale === 'zh' ? '外贸单证跟进' : 'Trade Docs Follow-up'}`,
      lines: [
        `${locale === 'zh' ? '出运批次' : 'Shipment'}: ${s.shipment_no} (${s.invoice_no})`,
        `${locale === 'zh' ? '收货人' : 'Consignee'}: ${s.consignee_name || '—'} (${s.destination_country || '—'})`,
        `${locale === 'zh' ? '截单日 / ETD' : 'Cutoff / ETD'}: ${s.cutoff_date || '—'} / ${s.etd || '—'}`,
        `${locale === 'zh' ? '校验阻断数' : 'Validation Errors'}: ${s.validation_error_count ?? 0}`,
        `${locale === 'zh' ? '来源路径' : 'Link'}: ${window.location.origin}/apps/trade-docs/`,
      ],
      ownerId: s.reviewer_user_id > 0 ? s.reviewer_user_id : undefined,
    })
    if (taskId) {
      void showToast('success', `${t('taskCreated')} (#${taskId})`)
    } else {
      void showToast('info', t('taskUnavailable'))
    }
  }

  const kpis = dashboard?.kpis

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="td-card-hover rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{t('kpiTotalShipments')}</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-semibold tabular-nums text-[var(--text)]">
              {kpis?.total_shipments ?? shipments.length}
            </span>
            <span className="text-xs font-medium text-[var(--primary-text)] tabular-nums">
              {t('kpiIssued')}: {kpis?.issued_shipments ?? 0}
            </span>
          </div>
        </div>

        <div className="td-card-hover rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{t('kpiValidationFailed')}</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-semibold tabular-nums text-[var(--danger-text)]">
              {kpis?.validation_failed ?? 0}
            </span>
            <span className="text-xs text-[var(--text-3)] tabular-nums">
              {t('kpiMissingRate')}: {kpis?.missing_doc_rate ?? '—'}
            </span>
          </div>
        </div>

        <div className="td-card-hover rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{t('kpiTotalCBM')}</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-semibold tabular-nums text-[var(--text)]">
              {kpis?.total_cbm ?? '0.000'} <span className="text-xs font-normal text-[var(--text-3)]">m³</span>
            </span>
            <span className="text-xs text-[var(--text-2)] tabular-nums">
              {kpis?.total_packages ?? 0} PKGS ({kpis?.mixed_cartons ?? 0} {locale === 'zh' ? '混箱' : 'mixed'})
            </span>
          </div>
        </div>

        <div className="td-card-hover rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{locale === 'zh' ? '活跃货值汇总' : 'Active Export Value'}</div>
          <div className="mt-1.5 space-y-0.5">
            {kpis && Object.keys(kpis.total_value_by_currency).length > 0 ? (
              Object.entries(kpis.total_value_by_currency).map(([cur, amt]) => (
                <div key={cur} className="text-lg font-semibold tabular-nums text-[var(--text)] leading-tight">
                  {cur} {amt}
                </div>
              ))
            ) : (
              <div className="text-xl font-semibold tabular-nums text-[var(--text-3)]">—</div>
            )}
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className="td-input pl-9 bg-[var(--block)]"
            />
          </div>
          <AppSelect
            variant="pill"
            value={statusFilter}
            onValueChange={setStatusFilter}
            options={[
              { value: 'all', label: t('allStatuses') },
              { value: 'draft', label: t('status_draft') },
              { value: 'validation_failed', label: t('status_validation_failed') },
              { value: 'pending_review', label: t('status_pending_review') },
              { value: 'issued', label: t('status_issued') },
              { value: 'revised', label: t('status_revised') },
              { value: 'voided', label: t('status_voided') },
            ]}
          />
          {hasFilter && (
            <button
              type="button"
              onClick={() => {
                setSearch('')
                setStatusFilter('all')
              }}
              className="inline-flex h-8 items-center rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--fill-hover)]"
            >
              {t('reset')}
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            setEditing(null)
            setDrawerOpen(true)
          }}
          className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
        >
          <Plus className="h-4 w-4" />
          <span>{t('newShipment')}</span>
        </button>
      </div>

      {/* Desktop Full-Width Table (>= 768px) */}
      <div className="hidden md:block overflow-hidden rounded-2xl bg-[var(--block)]">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-14 text-sm text-[var(--text-3)]">
            <FileSpreadsheet className="mb-2 h-8 w-8 opacity-40" />
            <span>{t('empty')}</span>
          </div>
        ) : (
          <div className="min-w-0 overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--separator)] text-xs font-medium text-[var(--text-3)]">
                  <th className="py-3 pl-4 pr-3 whitespace-nowrap">{t('colShipmentNo')}</th>
                  <th className="py-3 px-3 whitespace-nowrap">{t('colParties')}</th>
                  <th className="py-3 px-3 whitespace-nowrap">{t('colRoute')}</th>
                  <th className="py-3 px-3 whitespace-nowrap">{t('colAmount')}</th>
                  <th className="py-3 px-3 whitespace-nowrap">{t('colPacking')}</th>
                  <th className="py-3 px-3 whitespace-nowrap">{t('colETD')}</th>
                  <th className="py-3 px-3 whitespace-nowrap">{t('colStatus')}</th>
                  <th className="py-3 pl-3 pr-4 text-right whitespace-nowrap">{t('colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)]">
                {filtered.map((s) => (
                  <tr
                    key={s.id}
                    className="td-row-hover transition-colors cursor-pointer"
                    onClick={() => onOpenWorkbench(s.id)}
                  >
                    <td className="py-3 pl-4 pr-3 align-top whitespace-nowrap">
                      <div className="font-semibold text-[var(--text)]">{s.shipment_no}</div>
                      <div className="mt-0.5 text-xs text-[var(--text-3)] font-mono">
                        {s.invoice_no}
                        {s.current_revision > 0 && (
                          <span className="ml-1.5 rounded bg-[var(--primary-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--primary-text)]">
                            Rev #{s.current_revision}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 align-top max-w-[240px]">
                      <div className="truncate font-medium text-[var(--text)]">
                        {s.consignee_name || '—'}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                        {s.shipper_name || '—'}
                      </div>
                    </td>
                    <td className="py-3 px-3 align-top whitespace-nowrap">
                      <div className="text-[var(--text)]">
                        {s.port_of_loading || '—'} → {s.port_of_discharge || '—'}
                      </div>
                      <div className="mt-0.5 text-xs text-[var(--text-3)]">
                        {s.incoterm} {s.incoterm_place} · {s.transport_mode}
                      </div>
                    </td>
                    <td className="py-3 px-3 align-top whitespace-nowrap tabular-nums">
                      <div className="font-semibold text-[var(--text)]">
                        {s.currency} {s.totals?.total_amount ?? '0.00'}
                      </div>
                      <div className="mt-0.5 text-xs text-[var(--text-3)]">
                        {s.totals?.order_count ?? 0} {locale === 'zh' ? '单' : 'ord'} · {s.totals?.total_invoiced_qty ?? '0'} PCS
                      </div>
                    </td>
                    <td className="py-3 px-3 align-top whitespace-nowrap tabular-nums">
                      <div className="text-[var(--text)]">
                        {s.totals?.total_packages ?? 0} PKGS · {s.totals?.total_cbm ?? '0.000'} m³
                      </div>
                      <div className="mt-0.5 text-xs text-[var(--text-3)]">
                        G.W. {s.totals?.total_gross_weight_kg ?? '0.000'} kg
                        {(s.totals?.mixed_carton_count ?? 0) > 0 && (
                          <span className="ml-1.5 text-[var(--warning-text)]">
                            · {locale === 'zh' ? '含混箱' : 'Mixed'}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 align-top whitespace-nowrap tabular-nums text-xs">
                      <div className="text-[var(--text)]">{s.etd || '—'}</div>
                      <div className="mt-0.5 text-[var(--text-3)]">
                        {locale === 'zh' ? '截单' : 'Cut'}: {s.cutoff_date || '—'}
                      </div>
                    </td>
                    <td className="py-3 px-3 align-top whitespace-nowrap">
                      <div className="flex flex-col items-start gap-1">
                        <StatusBadge status={s.status} />
                        {(s.validation_error_count ?? 0) > 0 && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--danger-text)]">
                            <AlertTriangle className="h-3 w-3" />
                            {s.validation_error_count} {locale === 'zh' ? '项冲突' : 'errors'}
                          </span>
                        )}
                      </div>
                    </td>
                    <td
                      className="py-3 pl-3 pr-4 align-top text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenWorkbench(s.id)}
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                        >
                          <span>{t('openWorkbench')}</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={busyId === s.id}
                          onClick={() => handleCopy(s)}
                          title={t('copyShipment')}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCreateTask(s)}
                          title={t('createTask')}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
                        >
                          <ListTodo className="h-3.5 w-3.5" />
                        </button>
                        {canVoid && s.current_revision === 0 && (
                          <button
                            type="button"
                            disabled={busyId === s.id}
                            onClick={() => handleDelete(s)}
                            title={t('delete')}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Mobile Cards (< 768px) */}
      <div className="space-y-2.5 md:hidden">
        {filtered.length === 0 ? (
          <div className="rounded-2xl bg-[var(--block)] py-10 text-center text-sm text-[var(--text-3)]">
            {t('empty')}
          </div>
        ) : (
          filtered.map((s) => (
            <div
              key={s.id}
              onClick={() => onOpenWorkbench(s.id)}
              className="rounded-2xl bg-[var(--block)] p-4 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-[var(--text)]">{s.shipment_no}</div>
                  <div className="truncate text-xs text-[var(--text-2)]">
                    {s.consignee_name || '—'}
                  </div>
                </div>
                <StatusBadge status={s.status} />
              </div>

              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-2)] tabular-nums">
                <span className="font-semibold text-[var(--text)]">
                  {s.currency} {s.totals?.total_amount ?? '0.00'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <PackageIcon className="h-3.5 w-3.5 text-[var(--text-3)]" />
                  {s.totals?.total_packages ?? 0} PKGS / {s.totals?.total_cbm ?? '0.000'} m³
                </span>
                <span className="inline-flex items-center gap-1">
                  <CalendarClock className="h-3.5 w-3.5 text-[var(--text-3)]" />
                  ETD {s.etd || '—'}
                </span>
              </div>

              <div
                className="flex items-center justify-end gap-2 border-t border-[var(--separator)] pt-2.5"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => handleCopy(s)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)]"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>{t('copyShipment')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenWorkbench(s.id)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                >
                  <span>{t('openWorkbench')}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <ShipmentFormDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        editing={editing}
        parties={parties}
        templates={templates}
        onSaved={(detail: ShipmentDetail) => {
          void onReload()
          onOpenWorkbench(detail.shipment.id)
        }}
      />
    </div>
  )
}
