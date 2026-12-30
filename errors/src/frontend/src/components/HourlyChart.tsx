import { useMemo, useState } from 'react'
import type { HourlyBucket } from '@/lib/types'
import { formatCount } from '@/lib/utils'

interface HourlyChartProps {
  buckets: HourlyBucket[]
  height?: number
  emptyText: string
  hoverHint: string
  compact?: boolean
}

export function HourlyChart({
  buckets,
  height = 180,
  emptyText,
  hoverHint,
  compact = false,
}: HourlyChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  const maxVal = useMemo(() => {
    let m = 1
    for (const b of buckets) {
      if (b.eventCount > m) m = b.eventCount
    }
    return m
  }, [buckets])

  if (buckets.length === 0) {
    return (
      <div
        className="flex items-center justify-center rounded-xl bg-[var(--fill-subtle)] text-xs text-[var(--text-3)]"
        style={{ height }}
      >
        {emptyText}
      </div>
    )
  }

  const activeBucket = hoverIdx !== null ? buckets[hoverIdx] : null

  return (
    <div className="select-none">
      {/* Fixed-height hover readout bar so hovering never causes layout jitter */}
      {!compact && (
        <div className="mb-2 flex h-5 items-center justify-between text-xs text-[var(--text-3)]">
          {activeBucket ? (
            <div className="flex items-center gap-3 tabular-nums">
              <span className="font-medium text-[var(--text)]">
                {activeBucket.bucketHour.replace('T', ' ').slice(0, 16)} UTC
              </span>
              <span className="font-semibold text-[var(--primary-text)]">
                {formatCount(activeBucket.eventCount)} events
              </span>
            </div>
          ) : (
            <span>{hoverHint}</span>
          )}
          <span className="tabular-nums">max {formatCount(maxVal)}/h</span>
        </div>
      )}

      <div
        className="relative flex w-full items-end gap-[3px] rounded-xl bg-[var(--fill-subtle)] px-2 pt-3 pb-2"
        style={{ height }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {buckets.map((b, i) => {
          const pct = Math.max(4, Math.round((b.eventCount / maxVal) * 100))
          const isHovered = hoverIdx === i
          return (
            <div
              key={`${b.bucketHour}-${i}`}
              className="group relative flex h-full min-w-[4px] flex-1 cursor-pointer items-end"
              onMouseEnter={() => setHoverIdx(i)}
              onClick={() => setHoverIdx(i === hoverIdx ? null : i)}
              title={`${b.bucketHour.replace('T', ' ').slice(0, 16)} UTC: ${b.eventCount}`}
            >
              <div
                className="w-full rounded-t-[4px] transition-opacity duration-150"
                style={{
                  height: `${pct}%`,
                  backgroundColor: isHovered ? 'var(--brand)' : 'var(--brand)',
                  opacity: hoverIdx === null ? 0.82 : isHovered ? 1 : 0.35,
                }}
              />
            </div>
          )
        })}
      </div>

      {!compact && buckets.length > 1 && (
        <div className="mt-1.5 flex items-center justify-between text-[11px] text-[var(--text-3)] tabular-nums">
          <span>{buckets[0].bucketHour.slice(5, 16).replace('T', ' ')}</span>
          <span>
            {buckets[Math.floor(buckets.length / 2)].bucketHour.slice(5, 16).replace('T', ' ')}
          </span>
          <span>{buckets[buckets.length - 1].bucketHour.slice(5, 16).replace('T', ' ')}</span>
        </div>
      )}
    </div>
  )
}
