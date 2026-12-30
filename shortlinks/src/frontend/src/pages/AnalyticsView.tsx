import { useEffect, useState } from 'react'
import { Bot, Download } from 'lucide-react'
import { AnalyticsCharts } from '@/components/AnalyticsCharts'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { AnalyticsData } from '@/lib/types'

export function AnalyticsView({
  onSelectLink,
}: {
  onSelectLink: (id: string) => void
}) {
  const { t } = useLocale()
  const [days, setDays] = useState(14)
  const [excludeBots, setExcludeBots] = useState(false)
  const [data, setData] = useState<AnalyticsData | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    api
      .getAnalyticsOverview(days, excludeBots)
      .then((res) => {
        if (!cancelled) setData(res)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [days, excludeBots])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
            {(
              [
                [7, t.analytics.days7],
                [14, t.analytics.days14],
                [30, t.analytics.days30],
              ] as const
            ).map(([d, label]) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`h-[28px] rounded-[10px] px-3 text-xs transition-colors ${
                  days === d
                    ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-[var(--segment-shadow)]'
                    : 'font-medium text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={excludeBots}
            onClick={() => setExcludeBots((v) => !v)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors ${
              excludeBots
                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                : 'bg-[var(--block)] text-[var(--text-2)] sl-hover-block'
            }`}
          >
            <Bot className="h-3.5 w-3.5 shrink-0" />
            <span>{t.analytics.excludeBots}</span>
            {data && data.botClicks > 0 && (
              <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--fill)] px-1.5 text-[10px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                <span>{data.botClicks}</span>
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            void api
              .downloadCsv(undefined, excludeBots)
              .then(() => showToast(t.actions.csvExported, 'success'))
              .catch((e) =>
                showToast(
                  e instanceof Error ? e.message : 'Export failed',
                  'error',
                ),
              )
          }}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] sl-hover-block transition-colors"
        >
          <Download className="h-3.5 w-3.5" />
          <span>{t.actions.exportCsv}</span>
        </button>
      </div>

      {!data && loading ? (
        <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
      ) : data ? (
        <AnalyticsCharts data={data} onSelectLink={onSelectLink} />
      ) : null}
    </div>
  )
}
