import { useEffect, useState } from 'react'
import { CheckCircle2, Download, Printer } from 'lucide-react'
import { WindowStatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { formatDuration, useI18n } from '@/lib/i18n'
import type { AuditEvent, DaySummary, Site, WindowStat } from '@/lib/types'

export function ReportsTab({ site }: { site: Site }) {
  const { t, locale } = useI18n()
  const [date, setDate] = useState(site.service_date || '')
  const [summary, setSummary] = useState<DaySummary | null>(null)
  const [winStats, setWinStats] = useState<WindowStat[]>([])
  const [audits, setAudits] = useState<AuditEvent[]>([])
  const [handoverNote, setHandoverNote] = useState('')
  const [submittingHandover, setSubmittingHandover] = useState(false)

  useEffect(() => {
    setDate(site.service_date || '')
  }, [site.id, site.service_date])

  const loadAll = async () => {
    const [sumRes, winRes, audRes] = await Promise.all([
      api.getDaySummary(site.id, date || undefined).catch(() => null),
      api.getWindowStats(site.id).catch(() => null),
      api.listAudit(site.id).catch(() => null),
    ])
    if (sumRes) {
      setSummary(sumRes)
      setHandoverNote(sumRes.handover_note || '')
    }
    if (winRes) setWinStats(winRes.windows || [])
    if (audRes) setAudits(audRes.events || [])
  }

  useEffect(() => {
    void loadAll()
  }, [site.id, date])

  const handleExportShift = async () => {
    try {
      await api.downloadCSV(
        `/sites/${site.id}/export/shift.csv${date ? `?date=${encodeURIComponent(date)}` : ''}`,
        `queue-shift-${site.code}-${date || site.service_date || 'today'}.csv`,
      )
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  const handleHandover = async () => {
    if (!summary || submittingHandover) return
    const ok = await confirmAction({
      title: t('handoverConfirmTitle'),
      content: t('handoverConfirmBody', { date: summary.service_date }),
      okType: 'primary',
    })
    if (!ok) return
    setSubmittingHandover(true)
    try {
      await api.handoverDay(site.id, summary.service_date, handoverNote.trim())
      void showToast('success', t('handoverDone'))
      void loadAll()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setSubmittingHandover(false)
    }
  }

  const maxHourIssued = Math.max(
    1,
    ...(summary?.by_hour.map((h) => h.issued) ?? [1]),
  )

  return (
    <div className="qd-print-area space-y-4">
      {/* Top Filter & Export Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--block)] p-4 qd-no-print">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="w-40 min-w-0">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="qd-input"
            />
          </div>
          <span className="text-xs text-[var(--text-3)]">{site.timezone}</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] qd-hover-fill"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>{t('printReport')}</span>
          </button>
          <button
            type="button"
            onClick={handleExportShift}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white qd-hover-primary"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{t('exportCsv')}</span>
          </button>
        </div>
      </div>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: t('kpiIssued'), value: summary ? String(summary.total_issued) : '—' },
          { label: t('kpiCompleted'), value: summary ? String(summary.completed_count) : '—' },
          {
            label: t('kpiMedianWait'),
            value: formatDuration(summary?.median_wait_sec, locale),
          },
          {
            label: t('kpiP90Wait'),
            value: formatDuration(summary?.p90_wait_sec, locale),
          },
          {
            label: t('kpiMedianService'),
            value: formatDuration(summary?.median_service_sec, locale),
          },
          {
            label: t('kpiNoShowRate'),
            value:
              summary && summary.no_show_rate !== null
                ? `${summary.no_show_rate}%`
                : '—',
          },
        ].map((kpi) => (
          <div key={kpi.label} className="qd-card-hover rounded-2xl bg-[var(--block)] p-4">
            <div className="text-xs text-[var(--text-3)]">{kpi.label}</div>
            <div className="mt-1.5 text-2xl font-bold text-[var(--text)] tabular-nums">
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {summary?.sample_scope && (
        <div className="rounded-xl bg-[var(--block)] px-4 py-2.5 text-[11px] text-[var(--text-3)]">
          <strong>{t('sampleScopeLabel')}:</strong> {summary.sample_scope}
        </div>
      )}

      {/* Breakdown by Queue & Hourly Bar Chart */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="rounded-2xl bg-[var(--block)] p-5 lg:col-span-7">
          <h3 className="mb-3 text-sm font-semibold text-[var(--text)]">
            {t('byQueueBreakdown')}
          </h3>
          <div className="min-w-0 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                  <th className="py-2.5 pl-3 pr-2 font-medium whitespace-nowrap">
                    {t('colQueue')}
                  </th>
                  <th className="py-2.5 px-2 text-right font-medium whitespace-nowrap">
                    {t('kpiIssued')}
                  </th>
                  <th className="py-2.5 px-2 text-right font-medium whitespace-nowrap">
                    {t('kpiCompleted')}
                  </th>
                  <th className="py-2.5 px-2 text-right font-medium whitespace-nowrap">
                    {t('kpiMedianWait')}
                  </th>
                  <th className="py-2.5 px-2 text-right font-medium whitespace-nowrap">
                    {t('kpiP90Wait')}
                  </th>
                  <th className="py-2.5 pl-2 pr-3 text-right font-medium whitespace-nowrap">
                    {t('kpiNoShowRate')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {(summary?.by_queue ?? []).map((q) => (
                  <tr
                    key={q.queue_id}
                    className="border-b border-[var(--separator)] last:border-0 qd-hover-block"
                  >
                    <td className="py-2.5 pl-3 pr-2 font-medium text-[var(--text)] whitespace-nowrap">
                      [{q.prefix}] {q.queue_name}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums">
                      {q.total_issued}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums">
                      {q.completed_count}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums text-[var(--text-2)]">
                      {formatDuration(q.median_wait_sec, locale)}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums text-[var(--text-2)]">
                      {formatDuration(q.p90_wait_sec, locale)}
                    </td>
                    <td className="py-2.5 pl-2 pr-3 text-right tabular-nums text-[var(--text-2)]">
                      {q.no_show_rate !== null ? `${q.no_show_rate}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-5 lg:col-span-5">
          <h3 className="mb-3 text-sm font-semibold text-[var(--text)]">
            {t('byHourBreakdown')}
          </h3>
          {summary && summary.by_hour.length > 0 ? (
            <div className="space-y-2.5">
              {summary.by_hour.map((h) => (
                <div key={h.hour} className="flex items-center gap-3 text-xs">
                  <span className="w-11 shrink-0 font-mono text-[var(--text-3)] tabular-nums">
                    {h.hour}
                  </span>
                  <div className="h-5 flex-1 overflow-hidden rounded-md bg-[var(--fill)]">
                    <div
                      className="h-full rounded-md bg-[var(--brand)] transition-all"
                      style={{
                        width: `${Math.max(8, Math.round((h.issued / maxHourIssued) * 100))}%`,
                      }}
                    />
                  </div>
                  <span className="w-16 shrink-0 text-right tabular-nums text-[var(--text-2)]">
                    {h.completed}/{h.issued}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-[var(--text-3)]">
              {t('noData')}
            </div>
          )}
        </div>
      </div>

      {/* Window Throughput & Handover */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="rounded-2xl bg-[var(--block)] p-5 lg:col-span-7">
          <h3 className="mb-3 text-sm font-semibold text-[var(--text)]">
            {t('windowThroughput')}
          </h3>
          <div className="space-y-2">
            {winStats.map((w) => (
              <div
                key={w.window_id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[var(--text)]">{w.name}</span>
                  <WindowStatusBadge status={w.status} />
                  <span className="text-[var(--text-3)]">{w.clerk_name || w.zone}</span>
                </div>
                <div className="flex items-center gap-3 tabular-nums text-[var(--text-2)]">
                  <span>
                    {t('kpiCompleted')}: <strong>{w.completed_today}</strong>
                  </span>
                  <span>
                    {t('statusMissed')}: {w.missed_today}
                  </span>
                  <span>
                    Avg: {formatDuration(w.avg_service_sec, locale)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-5 lg:col-span-5 qd-no-print">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t('handoverSection')}
            </h3>
            {summary?.day_status === 'closed' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                <CheckCircle2 className="h-3 w-3" />
                {summary.handover_by || 'Closed'}
              </span>
            )}
          </div>
          <p className="mb-3 text-xs text-[var(--text-2)] tabular-nums">
            {t('unresolvedCount', { n: summary?.unresolved_count ?? 0 })}
          </p>
          <textarea
            value={handoverNote}
            onChange={(e) => setHandoverNote(e.target.value)}
            placeholder={t('handoverPlaceholder')}
            rows={3}
            className="qd-textarea"
          />
          <button
            type="button"
            disabled={submittingHandover}
            onClick={handleHandover}
            className="mt-3 h-9 w-full rounded-lg bg-[var(--brand)] text-xs font-medium text-white qd-hover-primary disabled:opacity-50"
          >
            {submittingHandover ? t('saving') : t('handoverBtn')}
          </button>
        </div>
      </div>

      {/* Recent Audit Log */}
      <div className="rounded-2xl bg-[var(--block)] p-5 qd-no-print">
        <h3 className="mb-3 text-sm font-semibold text-[var(--text)]">
          {t('auditSection')}
        </h3>
        <div className="space-y-1.5">
          {audits.slice(0, 15).map((ev) => (
            <div
              key={ev.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs qd-hover-block"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-2)]">
                  {ev.entity_type}.{ev.action}
                </span>
                <span className="font-medium text-[var(--text)]">
                  {ev.actor_name}
                </span>
                {ev.reason && (
                  <span className="text-[var(--text-2)]">· {ev.reason}</span>
                )}
              </div>
              <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                {new Date(ev.created_at).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
