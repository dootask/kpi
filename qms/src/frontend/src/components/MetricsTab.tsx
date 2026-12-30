import { Download } from 'lucide-react'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { DimBucket, MetricsResponse } from '@/lib/types'

interface Props {
  metrics: MetricsResponse | null
}

function DimCard({ title, rows }: { title: string; rows: DimBucket[] }) {
  const { locale } = useI18n()
  const maxVal = Math.max(1, ...rows.map((r) => r.total))
  return (
    <div className="rounded-2xl bg-[var(--block)] p-4">
      <div className="mb-3 text-sm font-semibold text-[var(--text)]">{title}</div>
      {rows.length === 0 ? (
        <div className="py-6 text-center text-xs text-[var(--text-3)]">—</div>
      ) : (
        <div className="space-y-2.5">
          {rows.map((r) => (
            <div key={r.key} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-medium text-[var(--text)]">{r.key}</span>
                <span className="shrink-0 tabular-nums text-[var(--text-2)]">
                  {locale === 'zh'
                    ? `共 ${r.total} / 开放 ${r.open} · 均龄 ${r.avg_age_days.toFixed(1)}天`
                    : `Total ${r.total} / Open ${r.open} · Avg ${r.avg_age_days.toFixed(1)}d`}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                <div
                  className="h-full rounded-full bg-[var(--brand)]"
                  style={{ width: `${Math.round((r.total * 100) / maxVal)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function MetricsTab({ metrics }: Props) {
  const { t, locale } = useI18n()

  const handleDownload = async (kind: 'capa' | 'audit-pack') => {
    try {
      await api.downloadExport(kind)
      await showToast('success', locale === 'zh' ? '导出成功' : 'Exported')
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  if (!metrics) {
    return (
      <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-sm text-[var(--text-3)]">
        {t.app.loading}
      </div>
    )
  }

  const agingItems = [
    { label: '0–3d', value: metrics.aging_buckets['0_3d'] },
    { label: '4–7d', value: metrics.aging_buckets['4_7d'] },
    { label: '8–15d', value: metrics.aging_buckets['8_15d'] },
    { label: '>15d', value: metrics.aging_buckets.gt_15d },
  ]
  const maxAging = Math.max(1, ...agingItems.map((i) => i.value))

  return (
    <div className="space-y-4">
      {/* Top KPI Rates + Exports */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{t.metrics.onTimeClose}</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--primary-text)]">
            {metrics.rates.on_time_close_rate_pct.toFixed(1)}%
          </div>
          <div className="mt-1 text-[11px] tabular-nums text-[var(--text-3)]">
            {metrics.rates.on_time_closed_cases}/{metrics.rates.closed_cases}
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{t.metrics.repeatRate}</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--warning-text)]">
            {metrics.rates.repeat_rate_pct.toFixed(1)}%
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)]">
            {locale === 'zh' ? '含重开与疑似重复关联' : 'Reopened + duplicate links'}
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{t.metrics.verifyFailRate}</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--danger-text)]">
            {metrics.rates.verification_fail_rate_pct.toFixed(1)}%
          </div>
          <div className="mt-1 text-[11px] tabular-nums text-[var(--text-3)]">
            {metrics.rates.failed_verified_rounds}/{metrics.rates.total_verified_rounds}
          </div>
        </div>

        <div className="flex flex-col justify-between gap-2 rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">
            {locale === 'zh' ? '月报与审计证据导出' : 'Reports & Audit Export'}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleDownload('capa')}
              className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              {t.app.exportCapa}
            </button>
            <button
              type="button"
              onClick={() => void handleDownload('audit-pack')}
              className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              {t.app.exportAudit}
            </button>
          </div>
        </div>
      </div>

      {/* Aging Distribution */}
      <div className="rounded-2xl bg-[var(--block)] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold text-[var(--text)]">{t.metrics.agingTitle}</span>
          <span className="text-xs text-[var(--text-3)]">{metrics.caliber}</span>
        </div>
        <div className="grid grid-cols-4 gap-3">
          {agingItems.map((it) => (
            <div key={it.label} className="rounded-xl bg-[var(--block-2)] p-3 text-center">
              <div className="text-xs text-[var(--text-3)]">{it.label}</div>
              <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--text)]">
                {it.value}
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--fill)]">
                <div
                  className="h-full rounded-full bg-[var(--info)]"
                  style={{ width: `${Math.round((it.value * 100) / maxAging)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 4 Breakdown Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <DimCard title={t.metrics.bySeverity} rows={metrics.by_severity} />
        <DimCard title={t.metrics.bySource} rows={metrics.by_source} />
        <DimCard title={t.metrics.bySupplier} rows={metrics.by_supplier} />
        <DimCard title={t.metrics.byDept} rows={metrics.by_department} />
      </div>
    </div>
  )
}
