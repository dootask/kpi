import { useState } from 'react'
import { Lock } from 'lucide-react'
import type { CohortResult, DailyPoint, FunnelRunResult } from '@/lib/types'
import type { Dict } from '@/lib/i18n'
import { formatDuration, formatNumber, formatPercent } from '@/lib/utils'

export function TrendChart({
  data,
  dict,
}: {
  data: DailyPoint[]
  dict: Dict
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  if (!data || data.length === 0) {
    return (
      <div className="flex h-44 items-center justify-center text-xs text-[var(--text-3)]">
        {dict.common.empty}
      </div>
    )
  }

  const maxPV = Math.max(1, ...data.map((d) => Math.max(d.pageviews, d.sessions, 1)))
  const width = 640
  const height = 180
  const padL = 36
  const padR = 12
  const padT = 14
  const padB = 26
  const innerW = width - padL - padR
  const innerH = height - padT - padB
  const stepX = data.length > 1 ? innerW / (data.length - 1) : innerW
  const barW = Math.max(8, Math.min(26, (innerW / Math.max(data.length, 1)) * 0.55))

  const yOf = (val: number) => padT + innerH - (val / maxPV) * innerH
  const xOf = (idx: number) =>
    data.length > 1 ? padL + idx * stepX : padL + innerW / 2

  const sessLine = data
    .map((d, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(d.sessions).toFixed(1)}`)
    .join(' ')

  const active = hoverIdx !== null ? data[hoverIdx] : data[data.length - 1]

  return (
    <div className="select-none">
      {/* Fixed-height hover readout bar to prevent layout jitter */}
      <div className="mb-2 flex min-h-[24px] flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-3 text-[var(--text-2)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[var(--primary-soft-hover)]" />
            {dict.overview.pageviews}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[var(--brand)]" />
            {dict.overview.sessions}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[var(--info)]" />
            {dict.overview.conversions}
          </span>
        </div>
        {active && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-medium tabular-nums text-[var(--text)]">
            <span className="text-[var(--text-3)]">{active.day}</span>
            <span>PV {formatNumber(active.pageviews)}</span>
            <span className="text-[var(--primary-text)]">
              {dict.overview.colSessions} {formatNumber(active.sessions)}
            </span>
            <span className="text-[var(--info-text)]">
              {dict.overview.colConv} {formatNumber(active.goalConversions)}
            </span>
          </div>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-48 w-full overflow-visible"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Horizontal grid lines */}
        {[0, 0.5, 1].map((ratio) => {
          const y = padT + innerH * (1 - ratio)
          const tick = Math.round(maxPV * ratio)
          return (
            <g key={ratio}>
              <line
                x1={padL}
                x2={width - padR}
                y1={y}
                y2={y}
                stroke="var(--separator)"
                strokeWidth="1"
              />
              <text
                x={padL - 6}
                y={y + 3}
                textAnchor="end"
                className="fill-[var(--text-3)] text-[10px] tabular-nums"
              >
                {tick}
              </text>
            </g>
          )
        })}

        {/* Pageview bars */}
        {data.map((d, i) => {
          const cx = xOf(i)
          const y = yOf(d.pageviews)
          const h = Math.max(2, padT + innerH - y)
          const isHover = hoverIdx === i
          return (
            <g key={d.day}>
              <rect
                x={cx - barW / 2}
                y={y}
                width={barW}
                height={h}
                rx="4"
                fill={isHover ? 'var(--brand)' : 'var(--primary-soft-hover)'}
                className="transition-colors duration-150"
              />
              {/* Conversion dot */}
              {d.goalConversions > 0 && (
                <circle
                  cx={cx}
                  cy={yOf(d.goalConversions)}
                  r={isHover ? 4 : 3}
                  fill="var(--info)"
                />
              )}
              {/* Invisible hover hitbox */}
              <rect
                x={cx - Math.max(barW, stepX / 2) / 2}
                y={padT}
                width={Math.max(barW, stepX)}
                height={innerH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
              />
            </g>
          )
        })}

        {/* Sessions line */}
        {data.length > 1 && (
          <path
            d={sessLine}
            fill="none"
            stroke="var(--brand)"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {data.map((d, i) => (
          <circle
            key={`pt-${d.day}`}
            cx={xOf(i)}
            cy={yOf(d.sessions)}
            r={hoverIdx === i ? 4.5 : 3}
            fill="var(--block)"
            stroke="var(--brand)"
            strokeWidth="2"
            pointerEvents="none"
          />
        ))}

        {/* X labels (sparse) */}
        {data.map((d, i) => {
          const show =
            data.length <= 7 ||
            i === 0 ||
            i === data.length - 1 ||
            i % Math.ceil(data.length / 6) === 0
          if (!show) return null
          return (
            <text
              key={`lbl-${d.day}`}
              x={xOf(i)}
              y={height - 6}
              textAnchor="middle"
              className="fill-[var(--text-3)] text-[10px] tabular-nums"
            >
              {d.day.slice(5)}
            </text>
          )
        })}
      </svg>
    </div>
  )
}

export function FunnelChart({
  result,
  dict,
}: {
  result: FunnelRunResult
  dict: Dict
}) {
  if (!result.steps || result.steps.length === 0) {
    return (
      <div className="py-8 text-center text-xs text-[var(--text-3)]">
        {dict.common.empty}
      </div>
    )
  }

  const topCount = Math.max(1, result.enteredSessions ?? 1)

  return (
    <div className="space-y-3">
      {result.steps.map((step, idx) => {
        const pct = step.suppressed
          ? 0
          : step.conversionFromTop ??
            (step.sessions !== null ? (step.sessions / topCount) * 100 : 0)
        const barWidth = Math.max(step.suppressed ? 16 : 4, Math.min(100, pct))
        return (
          <div key={`${step.eventName}-${idx}`} className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <span className="inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                  <span>{idx + 1}</span>
                </span>
                <span className="truncate font-medium text-[var(--text)]">
                  {step.label}
                </span>
                <span className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-3)]">
                  {step.eventName}
                </span>
                {step.pathMatch && (
                  <span className="rounded-md bg-[var(--info-soft)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--info-text)]">
                    {step.pathMatch}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 tabular-nums">
                {step.suppressed ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                    <Lock className="h-3 w-3" />
                    {dict.common.suppressedBadge}
                  </span>
                ) : (
                  <>
                    <span className="font-semibold text-[var(--text)]">
                      {formatNumber(step.sessions)} {dict.overview.colSessions}
                    </span>
                    <span className="font-semibold text-[var(--primary-text)]">
                      {formatPercent(step.conversionFromTop)}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="relative h-8 w-full overflow-hidden rounded-lg bg-[var(--fill)]">
              <div
                className={`h-full rounded-lg transition-all duration-300 ${
                  step.suppressed
                    ? 'bg-[var(--warning-soft)]'
                    : 'bg-[var(--brand)]'
                }`}
                style={{
                  width: `${barWidth}%`,
                  opacity: step.suppressed ? 0.75 : Math.max(0.45, 1 - idx * 0.14),
                }}
              />
              {idx > 0 && !step.suppressed && (
                <div className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center gap-3 text-[11px] tabular-nums text-[var(--text-2)]">
                  <span>
                    {dict.funnels.stepConversion}: {formatPercent(step.stepConversionPct)}
                  </span>
                  {step.dropoffCount !== null && step.dropoffCount > 0 && (
                    <span className="text-[var(--danger-text)]">
                      -{formatNumber(step.dropoffCount)} ({formatPercent(step.dropoffRate)})
                    </span>
                  )}
                  {step.medianSecFromPrev !== null && (
                    <span className="hidden sm:inline text-[var(--text-3)]">
                      {dict.funnels.medianTime}: {formatDuration(step.medianSecFromPrev)}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function CohortMatrix({
  cohort,
  dict,
}: {
  cohort: CohortResult
  dict: Dict
}) {
  const offsets = [0, 1, 2, 3, 4, 5, 6, 7]

  const cellStyle = (state: string, rate: number | null): string => {
    if (state === 'empty') {
      return 'bg-[var(--fill-subtle)] text-[var(--text-4)]'
    }
    if (state === 'unobserved') {
      return 'bg-transparent text-[var(--text-4)] border border-dashed border-[var(--separator)]'
    }
    if (state === 'suppressed') {
      return 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
    }
    const v = rate ?? 0
    if (v <= 0) {
      return 'bg-[var(--fill)] text-[var(--text-3)]'
    }
    if (v >= 60) return 'bg-[var(--brand)] text-white font-semibold'
    if (v >= 35) return 'bg-[var(--primary-soft-hover)] text-[var(--primary-text)] font-medium'
    return 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
  }

  return (
    <div className="space-y-3">
      {/* Explicit 4-state legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-2)]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-[var(--fill-subtle)]" />
          {dict.funnels.cohortLegendEmpty}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-dashed border-[var(--text-4)]" />
          {dict.funnels.cohortLegendUnobserved}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-[var(--warning-soft)]" />
          {dict.funnels.cohortLegendSuppressed}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-[var(--fill)]" />
          {dict.funnels.cohortLegendZero}
        </span>
      </div>

      <div className="min-w-0 overflow-x-auto">
        <table className="w-full min-w-[680px] border-separate border-spacing-1 text-xs">
          <thead>
            <tr className="text-left text-[var(--text-3)]">
              <th className="whitespace-nowrap px-2 py-1.5 font-medium">
                {dict.funnels.cohortDayCol}
              </th>
              <th className="whitespace-nowrap px-2 py-1.5 text-right font-medium">
                {dict.funnels.cohortSizeCol}
              </th>
              {offsets.map((off) => (
                <th
                  key={off}
                  className="whitespace-nowrap px-2 py-1.5 text-center font-medium tabular-nums"
                >
                  D+{off}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cohort.rows.map((row) => (
              <tr key={row.cohortDay}>
                <td className="whitespace-nowrap px-2 py-1.5 font-medium tabular-nums text-[var(--text)]">
                  {row.cohortDay}
                </td>
                <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums text-[var(--text-2)]">
                  {row.suppressed ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[var(--warning-text)]">
                      <Lock className="h-3 w-3" />
                      &lt;10
                    </span>
                  ) : row.empty ? (
                    <span className="text-[var(--text-4)]">0</span>
                  ) : (
                    formatNumber(row.cohortSize)
                  )}
                </td>
                {row.cells.map((cell) => (
                  <td key={cell.dayOffset} className="p-0.5">
                    <div
                      title={`${row.cohortDay} -> ${cell.targetDate} (${cell.state})`}
                      className={`flex h-8 items-center justify-center rounded-md px-1.5 text-[11px] whitespace-nowrap tabular-nums ${cellStyle(
                        cell.state,
                        cell.rate,
                      )}`}
                    >
                      {cell.state === 'empty' && dict.common.emptyCohort}
                      {cell.state === 'unobserved' && dict.common.unobserved}
                      {cell.state === 'suppressed' && '< 10'}
                      {cell.state === 'value' && formatPercent(cell.rate)}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
