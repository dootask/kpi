import { useState } from 'react'
import { useLocale } from '@/lib/i18n'
import type { AnalyticsData, NameCount } from '@/lib/types'

function DistributionCard({
  title,
  items,
  accentClass = 'bg-[var(--brand)]',
}: {
  title: string
  items: NameCount[]
  accentClass?: string
}) {
  const { t } = useLocale()
  const total = items.reduce((s, x) => s + x.count, 0)
  return (
    <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
      <h3 className="mb-3.5 text-[14px] font-semibold text-[var(--text)]">
        {title}
      </h3>
      {items.length === 0 ? (
        <p className="py-6 text-center text-xs text-[var(--text-3)]">
          {t.analytics.noData}
        </p>
      ) : (
        <div className="space-y-2.5">
          {items.slice(0, 6).map((item) => {
            const pct = total > 0 ? Math.round((item.count / total) * 100) : 0
            return (
              <div key={item.name} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-medium text-[var(--text)]">
                    {item.name}
                  </span>
                  <span className="shrink-0 tabular-nums text-[var(--text-2)]">
                    {item.count} ({pct}%)
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${accentClass}`}
                    style={{ width: `${Math.max(4, pct)}%` }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function AnalyticsCharts({
  data,
  compact = false,
  onSelectLink,
}: {
  data: AnalyticsData
  compact?: boolean
  onSelectLink?: (id: string) => void
}) {
  const { t } = useLocale()
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)

  const maxDaily = Math.max(1, ...data.daily.map((d) => d.clicks))
  const maxHourly = Math.max(1, ...data.hourly)
  const activeDay = hoveredIdx !== null ? data.daily[hoveredIdx] : null

  return (
    <div className="space-y-4">
      {/* Daily Trend Bar + Area Chart */}
      <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[14px] font-semibold text-[var(--text)]">
            {t.analytics.trendTitle}
          </h3>
          {/* Fixed-height readout bar so hover causes ZERO layout jitter */}
          <div className="flex h-6 items-center gap-2 text-xs tabular-nums text-[var(--text-2)]">
            {activeDay ? (
              <>
                <span className="font-medium text-[var(--text)]">
                  {activeDay.date}
                </span>
                <span className="rounded-md bg-[var(--primary-soft)] px-2 py-0.5 font-semibold text-[var(--primary-text)]">
                  {activeDay.clicks} {t.analytics.clicksUnit}
                </span>
              </>
            ) : (
              <span>
                {t.analytics.periodTotal}:{' '}
                <strong className="font-semibold text-[var(--text)]">
                  {data.periodClicks}
                </strong>
              </span>
            )}
          </div>
        </div>

        <div className="flex h-44 items-end gap-1.5 pt-2 sm:gap-2">
          {data.daily.map((d, idx) => {
            const pct = Math.max(4, Math.round((d.clicks / maxDaily) * 100))
            const isHovered = hoveredIdx === idx
            return (
              <div
                key={d.date}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5 select-none"
              >
                <div className="flex w-full flex-1 items-end">
                  <div
                    className={`w-full rounded-t-md transition-colors duration-150 ${
                      isHovered
                        ? 'bg-[var(--brand)]'
                        : 'bg-[var(--brand)]/75 group-hover:bg-[var(--brand)]'
                    }`}
                    style={{ height: `${pct}%` }}
                  />
                </div>
                <span className="w-full truncate text-center text-[10px] tabular-nums text-[var(--text-3)]">
                  {data.daily.length <= 14 || idx % 2 === 0
                    ? d.date.slice(5)
                    : ''}
                </span>
              </div>
            )
          })}
        </div>
      </div>

      {/* 24-Hour Heatmap Grid */}
      <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-[14px] font-semibold text-[var(--text)]">
            {t.analytics.hourlyTitle}
          </h3>
          <span className="text-xs text-[var(--text-3)]">UTC 00:00 – 23:00</span>
        </div>
        <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-12">
          {data.hourly.map((count, hour) => {
            const ratio = count / maxHourly
            const opacity =
              count === 0 ? 0.08 : Math.min(1, 0.22 + ratio * 0.78)
            return (
              <div
                key={hour}
                title={`${String(hour).padStart(2, '0')}:00 — ${count}`}
                className="flex flex-col items-center gap-1"
              >
                <div
                  className="flex h-9 w-full items-center justify-center rounded-lg text-[11px] font-semibold tabular-nums transition-transform"
                  style={{
                    backgroundColor:
                      count === 0
                        ? 'var(--fill)'
                        : `rgba(132, 197, 106, ${opacity.toFixed(2)})`,
                    color:
                      count === 0
                        ? 'var(--text-3)'
                        : ratio > 0.55
                          ? '#ffffff'
                          : 'var(--text)',
                  }}
                >
                  {count}
                </div>
                <span className="text-[10px] tabular-nums text-[var(--text-3)]">
                  {String(hour).padStart(2, '0')}
                </span>
              </div>
            )
          })}
        </div>
      </div>

      {/* Breakdown Cards */}
      <div
        className={`grid grid-cols-1 gap-4 ${
          compact ? 'md:grid-cols-2' : 'md:grid-cols-2 xl:grid-cols-3'
        }`}
      >
        <DistributionCard
          title={t.analytics.devicesTitle}
          items={data.devices}
          accentClass="bg-[var(--brand)]"
        />
        <DistributionCard
          title={t.analytics.osTitle}
          items={data.oses}
          accentClass="bg-[var(--info)]"
        />
        <DistributionCard
          title={t.analytics.browsersTitle}
          items={data.browsers}
          accentClass="bg-[var(--warning)]"
        />
        <DistributionCard
          title={t.analytics.referersTitle}
          items={data.referers}
          accentClass="bg-[var(--brand)]"
        />
        <DistributionCard
          title={t.analytics.utmSourceTitle}
          items={data.utmSources}
          accentClass="bg-[var(--info)]"
        />
        <DistributionCard
          title={t.analytics.utmCampaignTitle}
          items={data.utmCampaigns}
          accentClass="bg-[var(--warning)]"
        />
      </div>

      {/* Top Links (global analytics only) */}
      {!compact && data.topLinks.length > 0 && (
        <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
          <h3 className="mb-3 text-[14px] font-semibold text-[var(--text)]">
            {t.analytics.topLinksTitle}
          </h3>
          <div className="divide-y divide-[var(--separator)]">
            {data.topLinks.map((item, idx) => (
              <div
                key={item.id}
                onClick={() => onSelectLink?.(item.id)}
                className={`flex items-center justify-between gap-3 py-2.5 ${
                  onSelectLink ? 'cursor-pointer sl-row-hover -mx-2 rounded-lg px-2' : ''
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--fill)] text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                    <span>{idx + 1}</span>
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium text-[var(--text)]">
                      {item.title}
                    </div>
                    <div className="truncate text-xs text-[var(--text-3)]">
                      /r/{item.code}
                    </div>
                  </div>
                </div>
                <span className="shrink-0 rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[var(--primary-text)]">
                  {item.clicks} {t.analytics.clicksUnit}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
