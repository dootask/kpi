import { AlertTriangle, CalendarClock, Globe, ListTodo } from 'lucide-react'
import { StatusBadge } from '@/components/StatusBadge'
import { createFollowupTask, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { DashboardResponse } from '@/lib/types'

interface AnalyticsTabProps {
  dashboard: DashboardResponse | null
  onOpenWorkbench: (shipmentId: string) => void
}

export function AnalyticsTab({ dashboard, onOpenWorkbench }: AnalyticsTabProps) {
  const { locale, t } = useI18n()
  const kpis = dashboard?.kpis

  return (
    <div className="space-y-5">
      {/* KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{t('kpiTotalShipments')}</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--text)]">
            {kpis?.total_shipments ?? 0}
          </div>
          <div className="mt-1 text-xs text-[var(--text-3)]">
            {locale === 'zh' ? '统计口径：排除已作废批次' : 'Scope: excludes voided shipments'}
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{t('kpiMissingRate')}</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--warning-text)]">
            {kpis?.missing_doc_rate ?? '—'}
          </div>
          <div className="mt-1 text-xs text-[var(--text-3)] tabular-nums">
            {locale === 'zh' ? '草稿/待纠错' : 'Unissued'}: {(kpis?.draft_shipments ?? 0) + (kpis?.validation_failed ?? 0)}
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{t('kpiTotalCBM')}</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--primary-text)]">
            {kpis?.total_cbm ?? '0.000'} m³
          </div>
          <div className="mt-1 text-xs text-[var(--text-3)] tabular-nums">
            {kpis?.total_packages ?? 0} PKGS · {kpis?.mixed_cartons ?? 0} {locale === 'zh' ? '混箱' : 'mixed'}
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{locale === 'zh' ? '已发版本 / 生效分享' : 'Versions / Shares'}</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--text)]">
            {kpis?.total_versions ?? 0} / {kpis?.active_share_grants ?? 0}
          </div>
          <div className="mt-1 text-xs text-[var(--text-3)]">
            {locale === 'zh' ? '全部快照不可变留痕' : 'Immutable snapshots'}
          </div>
        </div>
      </div>

      {/* By Country & Currency */}
      <section className="space-y-2.5">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
          <Globe className="h-4 w-4 text-[var(--primary-text)]" />
          <span>{t('byCountryCurrency')}</span>
        </div>

        <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          {!dashboard || dashboard.by_country_currency.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-3)]">{t('empty')}</div>
          ) : (
            <div className="min-w-0 overflow-x-auto">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-xs font-medium text-[var(--text-3)]">
                    <th className="py-3 pl-4 pr-3 whitespace-nowrap">{locale === 'zh' ? '目的国家' : 'Destination'}</th>
                    <th className="py-3 px-3 whitespace-nowrap">{locale === 'zh' ? '币种' : 'Currency'}</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">{locale === 'zh' ? '批次数' : 'Shipments'}</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">{locale === 'zh' ? '货值合计' : 'Total Value'}</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">{locale === 'zh' ? '总箱数' : 'Packages'}</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">{locale === 'zh' ? '总体积 (m³)' : 'Volume (m³)'}</th>
                    <th className="py-3 pl-3 pr-4 text-right whitespace-nowrap">{locale === 'zh' ? '已发 / 异常' : 'Issued / Err'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)] tabular-nums">
                  {dashboard.by_country_currency.map((row) => (
                    <tr key={`${row.country}-${row.currency}`} className="td-row-hover">
                      <td className="py-3 pl-4 pr-3 font-medium text-[var(--text)] whitespace-nowrap">{row.country}</td>
                      <td className="py-3 px-3 font-mono text-xs text-[var(--text-2)] whitespace-nowrap">{row.currency}</td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">{row.shipment_count}</td>
                      <td className="py-3 px-3 text-right font-semibold text-[var(--text)] whitespace-nowrap">
                        {row.currency} {row.total_amount}
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">{row.total_packages}</td>
                      <td className="py-3 px-3 text-right font-medium text-[var(--primary-text)] whitespace-nowrap">{row.total_cbm}</td>
                      <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                        <span className="text-[var(--primary-text)]">{row.issued_count}</span>
                        {' / '}
                        <span className={row.error_count > 0 ? 'font-semibold text-[var(--danger-text)]' : 'text-[var(--text-3)]'}>
                          {row.error_count}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Upcoming Cutoff & ETD Deadlines */}
      <section className="space-y-2.5">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
          <CalendarClock className="h-4 w-4 text-[var(--warning-text)]" />
          <span>{t('upcomingDeadlines')}</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {!dashboard || dashboard.upcoming_deadlines.length === 0 ? (
            <div className="col-span-full rounded-2xl bg-[var(--block)] py-8 text-center text-xs text-[var(--text-3)]">
              {t('noDeadlines')}
            </div>
          ) : (
            dashboard.upcoming_deadlines.map((d) => (
              <div key={d.shipment_id} className="td-card-hover rounded-2xl bg-[var(--block)] p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenWorkbench(d.shipment_id)}
                    className="text-left min-w-0"
                  >
                    <div className="font-semibold text-sm text-[var(--text)] hover:text-[var(--primary-text)]">
                      {d.shipment_no}
                    </div>
                    <div className="truncate text-xs text-[var(--text-2)]">
                      {d.consignee_name} · {d.destination_country}
                    </div>
                  </button>
                  <StatusBadge status={d.status} />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-2)] tabular-nums">
                  <span>
                    {locale === 'zh' ? '截单' : 'Cutoff'}: <strong>{d.cutoff_date || '—'}</strong> · ETD: <strong>{d.etd || '—'}</strong>
                  </span>
                  <span className="font-semibold text-[var(--text)]">
                    {d.currency} {d.total_amount}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-[var(--separator)] pt-2">
                  {d.validation_errors > 0 ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--danger-text)]">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {d.validation_errors} {locale === 'zh' ? '项待纠错' : 'errors'}
                    </span>
                  ) : (
                    <span className="text-xs text-[var(--primary-text)]">
                      {locale === 'zh' ? '单证校验就绪' : 'Validation ready'}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      const id = await createFollowupTask({
                        name: `[${d.shipment_no}] ${locale === 'zh' ? '截单前单证核对' : 'Pre-Cutoff Docs Check'}`,
                        lines: [
                          `${locale === 'zh' ? '批次' : 'Shipment'}: ${d.shipment_no}`,
                          `${locale === 'zh' ? '截单日' : 'Cutoff'}: ${d.cutoff_date || '—'} / ETD: ${d.etd || '—'}`,
                          `${locale === 'zh' ? '未决校验错误' : 'Open Validation Errors'}: ${d.validation_errors}`,
                        ],
                      })
                      if (id) void showToast('success', `${t('taskCreated')} (#${id})`)
                      else void showToast('info', t('taskUnavailable'))
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]"
                  >
                    <ListTodo className="h-3.5 w-3.5" />
                    <span>{t('createTask')}</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  )
}
