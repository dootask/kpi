import { useEffect, useMemo, useState } from 'react'
import { Activity, GitBranch } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { HourlyChart } from '@/components/HourlyChart'
import { PriorityBadge, StatusBadge } from '@/components/StatusBadge'
import { t, type Lang } from '@/lib/i18n'
import type { HourlyBucket, Issue, Project, QuotaStatus, Release } from '@/lib/types'
import { fetchProjectTrends } from '@/lib/api'
import { formatCount, formatRelativeTime } from '@/lib/utils'

interface TrendsTabProps {
  lang: Lang
  projects: Project[]
  selectedProjectId: string
  onSelectProject: (id: string) => void
  onOpenIssue: (id: string) => void
}

export function TrendsTab({
  lang,
  projects,
  selectedProjectId,
  onSelectProject,
  onOpenIssue,
}: TrendsTabProps) {
  const [hours, setHours] = useState(168)
  const [env, setEnv] = useState('all')
  const [buckets, setBuckets] = useState<HourlyBucket[]>([])
  const [releases, setReleases] = useState<Release[]>([])
  const [topIssues, setTopIssues] = useState<Issue[]>([])
  const [quota, setQuota] = useState<QuotaStatus | null>(null)
  const [loading, setLoading] = useState(false)

  const activeProjectId = selectedProjectId || projects[0]?.id || ''

  useEffect(() => {
    if (!activeProjectId) return
    let cancelled = false
    setLoading(true)
    fetchProjectTrends({ projectId: activeProjectId, environment: env, hours })
      .then((res) => {
        if (cancelled) return
        setBuckets(res.buckets ?? [])
        setReleases(res.releases ?? [])
        setTopIssues(res.topIssues ?? [])
        setQuota(res.quota ?? null)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [activeProjectId, env, hours])

  const windowStats = useMemo(() => {
    let total = 0
    let peak = 0
    for (const b of buckets) {
      total += b.eventCount
      if (b.eventCount > peak) peak = b.eventCount
    }
    return { total, peak }
  }, [buckets])

  const activeProject = projects.find((p) => p.id === activeProjectId)

  return (
    <div className="space-y-4">
      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {projects.length > 1 && (
            <AppSelect
              variant="pill"
              value={activeProjectId}
              onValueChange={onSelectProject}
              options={projects.map((p) => ({ value: p.id, label: p.name }))}
            />
          )}
          <AppSelect
            variant="pill"
            value={env}
            onValueChange={setEnv}
            options={[
              { value: 'all', label: t(lang, 'allEnvs') },
              ...(activeProject?.environments ?? ['production', 'staging']).map((e) => ({
                value: e,
                label: e,
              })),
            ]}
          />
        </div>

        {/* Time window segmented tabs */}
        <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5">
          {[
            [24, t(lang, 'trendWindow24h')],
            [168, t(lang, 'trendWindow7d')],
            [336, t(lang, 'trendWindow14d')],
            [720, t(lang, 'trendWindow30d')],
          ].map(([h, label]) => (
            <button
              key={String(h)}
              type="button"
              onClick={() => setHours(Number(h))}
              className={
                hours === Number(h)
                  ? 'h-[28px] rounded-[10px] bg-[var(--segment)] px-3 text-xs font-medium text-[var(--text)] shadow-[var(--segment-shadow)] transition-colors whitespace-nowrap'
                  : 'h-[28px] rounded-[10px] px-3 text-xs font-medium text-[var(--text-2)] transition-colors hover:text-[var(--text)] whitespace-nowrap'
              }
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Hourly Trend Card */}
      <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[var(--primary-text)]" />
            <h2 className="text-sm font-semibold text-[var(--text)]">
              {t(lang, 'trendChartTitle')}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
            <span className="text-[var(--text-2)]">
              {t(lang, 'trendTotalLabel')}:{' '}
              <strong className="text-[var(--text)]">{formatCount(windowStats.total)}</strong>
            </span>
            <span className="text-[var(--text-2)]">
              {t(lang, 'trendPeakLabel')}:{' '}
              <strong className="text-[var(--text)]">{formatCount(windowStats.peak)}/h</strong>
            </span>
            {quota && (
              <span className="text-[var(--text-3)]">
                {t(lang, 'storedSamples')}: {formatCount(quota.storedSamples)}
              </span>
            )}
          </div>
        </div>

        <HourlyChart
          buckets={buckets}
          height={210}
          emptyText={loading ? t(lang, 'loading') : t(lang, 'emptyIssues')}
          hoverHint={t(lang, 'trendHoverHint')}
        />

        {/* Release deployment markers */}
        {releases.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--separator)] pt-3">
            <span className="text-xs font-medium text-[var(--text-3)]">
              {t(lang, 'releasesTitle')}:
            </span>
            {releases.slice(0, 6).map((r) => (
              <span
                key={r.id}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--fill-subtle)] px-2 py-1 text-xs tabular-nums"
              >
                <GitBranch className="h-3 w-3 text-[var(--primary-text)]" />
                <span className="font-mono font-medium text-[var(--text)]">{r.version}</span>
                <span className="text-[var(--text-3)]">#{r.deploySeq}</span>
                <span className="text-[var(--text-2)]">({formatCount(r.eventCount)})</span>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Top Issues by Volume */}
      <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
        <div className="border-b border-[var(--separator)] px-4 py-3 md:px-5">
          <h3 className="text-sm font-semibold text-[var(--text)]">
            {t(lang, 'trendTopIssues')}
          </h3>
        </div>
        {topIssues.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-[var(--text-3)]">
            {t(lang, 'emptyIssues')}
          </div>
        ) : (
          <div className="divide-y divide-[var(--separator)]">
            {topIssues.map((is) => (
              <div
                key={is.id}
                onClick={() => onOpenIssue(is.id)}
                className="err-row-hover flex cursor-pointer items-center justify-between gap-3 px-4 py-3 transition-colors md:px-5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-[var(--text-3)]">{is.shortCode}</span>
                    <span className="truncate text-sm font-medium text-[var(--text)]">
                      {is.errorType}
                    </span>
                    {is.errorCode && (
                      <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-2)]">
                        {is.errorCode}
                      </span>
                    )}
                    <StatusBadge status={is.status} lang={lang} />
                    <PriorityBadge priority={is.priority} lang={lang} />
                  </div>
                  <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">{is.culprit || is.title}</p>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <div className="text-sm font-semibold text-[var(--text)]">
                    {formatCount(is.eventCount)}
                  </div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {formatRelativeTime(is.lastSeenAt, lang)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
