import { useLocale } from '@/lib/i18n'
import type { PulseTrendPoint, WorkloadLevel } from '@/lib/types'

function workloadToNum(w: WorkloadLevel | ''): number {
  if (w === 'light') return 1
  if (w === 'balanced') return 2
  if (w === 'heavy') return 3
  if (w === 'overloaded') return 4
  return 0
}

function workloadBarColor(w: WorkloadLevel | ''): string {
  if (w === 'light') return 'var(--info)'
  if (w === 'balanced') return 'var(--brand)'
  if (w === 'heavy') return 'var(--warning)'
  if (w === 'overloaded') return 'var(--danger)'
  return 'var(--fill-strong)'
}

export function PulseChart({
  points,
  partnerName,
}: {
  points: Array<PulseTrendPoint>
  partnerName: string
}) {
  const { locale, t } = useLocale()
  const recent = points.slice(-8)
  const hasAny = recent.some(
    (p) => p.myMoodScore !== null || p.partnerMoodScore !== null,
  )

  if (!hasAny) {
    return (
      <div className="flex h-44 items-center justify-center rounded-xl bg-[var(--block-2)] px-4 text-center text-xs text-[var(--text-3)]">
        {t('pulse.trendEmpty')}
      </div>
    )
  }

  const W = 640
  const H = 200
  const padL = 36
  const padR = 24
  const padT = 18
  const padB = 34
  const plotW = W - padL - padR
  const plotH = H - padT - padB
  const n = recent.length
  const xFor = (i: number) =>
    n <= 1 ? padL + plotW / 2 : padL + (i / (n - 1)) * plotW
  const yForMood = (score: number) => padT + ((5 - score) / 4) * plotH

  const buildPath = (scores: Array<number | null>): string => {
    let d = ''
    for (let i = 0; i < scores.length; i += 1) {
      const s = scores[i]
      if (s === null) continue
      const cmd = d === '' ? 'M' : 'L'
      d += `${cmd}${xFor(i).toFixed(1)},${yForMood(s).toFixed(1)} `
    }
    return d.trim()
  }

  const myPath = buildPath(recent.map((p) => p.myMoodScore))
  const partnerPath = buildPath(recent.map((p) => p.partnerMoodScore))

  return (
    <div className="space-y-4">
      {/* Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-2)]">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[var(--brand)]" />
            <span>{locale === 'zh' ? '我的情绪 (1-5)' : 'My Mood (1-5)'}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[var(--info)]" />
            <span>
              {partnerName} {locale === 'zh' ? '情绪' : 'Mood'}
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-3.5 rounded-sm bg-[var(--warning-soft)] ring-1 ring-inset ring-[var(--warning)]" />
            <span>
              {locale === 'zh' ? '工作负荷柱 (轻松→超负荷)' : 'Workload Bar'}
            </span>
          </span>
        </div>
      </div>

      {/* SVG Chart */}
      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-[200px] w-full min-w-[320px] select-none"
          role="img"
          aria-label={t('pulse.trendTitle')}
        >
          {/* Horizontal grid lines for mood 1..5 */}
          {[1, 2, 3, 4, 5].map((lv) => {
            const y = yForMood(lv)
            return (
              <g key={lv}>
                <line
                  x1={padL}
                  y1={y}
                  x2={W - padR}
                  y2={y}
                  stroke="var(--separator)"
                  strokeWidth="1"
                  strokeDasharray={lv === 1 ? undefined : '3 3'}
                />
                <text
                  x={padL - 10}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="var(--text-3)"
                  className="tabular-nums"
                >
                  {lv}
                </text>
              </g>
            )
          })}

          {/* Workload subtle bars behind trend lines */}
          {recent.map((p, idx) => {
            const wl = p.partnerWorkloadLevel || p.myWorkloadLevel
            const wNum = workloadToNum(wl)
            if (wNum <= 0) return null
            const barH = (wNum / 4) * (plotH * 0.52)
            const cx = xFor(idx)
            const barW = Math.min(26, Math.max(14, plotW / Math.max(n * 2.4, 4)))
            return (
              <rect
                key={`bar-${p.sessionId}`}
                x={cx - barW / 2}
                y={padT + plotH - barH}
                width={barW}
                height={barH}
                rx="5"
                fill={workloadBarColor(wl)}
                fillOpacity="0.18"
              />
            )
          })}

          {/* Partner mood line */}
          {partnerPath && (
            <path
              d={partnerPath}
              fill="none"
              stroke="var(--info)"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="5 3"
            />
          )}

          {/* My mood line */}
          {myPath && (
            <path
              d={myPath}
              fill="none"
              stroke="var(--brand)"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Points & X-axis labels */}
          {recent.map((p, idx) => {
            const cx = xFor(idx)
            const shortDate =
              p.sessionDate.length >= 10 ? p.sessionDate.slice(5) : p.sessionDate
            return (
              <g key={p.sessionId}>
                {p.partnerMoodScore !== null && (
                  <circle
                    cx={cx}
                    cy={yForMood(p.partnerMoodScore)}
                    r="4.2"
                    fill="var(--block)"
                    stroke="var(--info)"
                    strokeWidth="2.2"
                  />
                )}
                {p.myMoodScore !== null && (
                  <circle
                    cx={cx}
                    cy={yForMood(p.myMoodScore)}
                    r="4.8"
                    fill="var(--block)"
                    stroke="var(--brand)"
                    strokeWidth="2.5"
                  />
                )}
                <text
                  x={cx}
                  y={H - 10}
                  textAnchor="middle"
                  fontSize="11"
                  fill="var(--text-3)"
                  className="tabular-nums"
                >
                  {shortDate}
                </text>
              </g>
            )
          })}
        </svg>
      </div>
    </div>
  )
}
