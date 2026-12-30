import { useState } from 'react'
import {
  Download,
  ExternalLink,
  GitBranch,
  Globe2,
  RotateCcw,
  Search,
  Tag,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { PriorityBadge, TriageStatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { formatShortTime, useI18n } from '@/lib/i18n'
import type { Channel, DashboardSummary, Entry } from '@/lib/types'

export function TriageTab({
  channels,
  entries,
  dashboard,
  loading,
  channelId,
  onChannelChange,
  triageStatus,
  onTriageStatusChange,
  priority,
  onPriorityChange,
  searchQuery,
  onSearchChange,
  onOpenTriage,
  onQuickClaim,
}: {
  channels: Channel[]
  entries: Entry[]
  dashboard: DashboardSummary | null
  loading: boolean
  channelId: string
  onChannelChange: (id: string) => void
  triageStatus: string
  onTriageStatusChange: (s: string) => void
  priority: string
  onPriorityChange: (p: string) => void
  searchQuery: string
  onSearchChange: (q: string) => void
  onOpenTriage: (e: Entry) => void
  onQuickClaim: (e: Entry) => void
}) {
  const { t, locale } = useI18n()
  const [exporting, setExporting] = useState(false)

  const hasFilters =
    channelId !== 'all' ||
    triageStatus !== 'all' ||
    priority !== 'all' ||
    searchQuery.trim() !== ''

  const handleExportCSV = async () => {
    setExporting(true)
    try {
      const blob = await api.exportCSVBlob({
        channel_id: channelId,
        triage_status: triageStatus,
        priority,
        q: searchQuery,
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `team-feeds-triage-${new Date().toISOString().slice(0, 10)}.csv`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      void showToast('success', locale === 'zh' ? 'CSV 已导出' : 'CSV exported')
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          {
            label: t('triagePending'),
            value: dashboard?.pending_triage ?? 0,
            tone: 'text-[var(--warning-text)]',
          },
          {
            label: t('triageClaimed'),
            value: dashboard?.claimed_triage ?? 0,
            tone: 'text-[var(--info-text)]',
          },
          {
            label: t('triageFollowed'),
            value: dashboard?.followed_triage ?? 0,
            tone: 'text-[var(--primary-text)]',
          },
          {
            label: t('publicApprovedBadge'),
            value: dashboard?.public_approved ?? 0,
            tone: 'text-[var(--text)]',
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="fd-card-hover rounded-2xl bg-[var(--block)] px-4 py-3.5"
          >
            <div className="text-xs text-[var(--text-3)]">{kpi.label}</div>
            <div className={`mt-1 text-2xl font-semibold tabular-nums ${kpi.tone}`}>
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 md:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={t('searchPlaceholder')}
            className="fd-input with-icon"
          />
        </div>

        <AppSelect
          variant="pill"
          value={channelId}
          onValueChange={onChannelChange}
          options={[
            { value: 'all', label: t('allChannels') },
            ...channels.map((c) => ({ value: c.id, label: c.name })),
          ]}
        />
        <AppSelect
          variant="pill"
          value={triageStatus}
          onValueChange={onTriageStatusChange}
          options={[
            { value: 'all', label: locale === 'zh' ? '全部状态' : 'All Status' },
            { value: 'pending', label: t('triagePending') },
            { value: 'claimed', label: t('triageClaimed') },
            { value: 'followed', label: t('triageFollowed') },
            { value: 'ignored', label: t('triageIgnored') },
          ]}
        />
        <AppSelect
          variant="pill"
          value={priority}
          onValueChange={onPriorityChange}
          options={[
            { value: 'all', label: locale === 'zh' ? '全部优先级' : 'All Priority' },
            { value: 'urgent', label: t('priorityUrgent') },
            { value: 'high', label: t('priorityHigh') },
            { value: 'normal', label: t('priorityNormal') },
          ]}
        />

        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              onChannelChange('all')
              onTriageStatusChange('all')
              onPriorityChange('all')
              onSearchChange('')
            }}
            className="inline-flex h-10 md:h-8 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs text-[var(--text-2)] fd-hover-fill"
          >
            <RotateCcw className="h-3 w-3" />
            <span>{t('reset')}</span>
          </button>
        )}

        <button
          type="button"
          disabled={exporting}
          onClick={() => void handleExportCSV()}
          className="ml-auto inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] fd-hover-block disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" />
          <span className="whitespace-nowrap">{t('exportCsv')}</span>
        </button>
      </div>

      {/* Desktop Table (>= 768px) */}
      <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                <th className="whitespace-nowrap py-3 pl-4 pr-3 font-medium">
                  {locale === 'zh' ? '资讯标题与出处' : 'Title & Source'}
                </th>
                <th className="whitespace-nowrap px-3 py-3 font-medium">
                  {locale === 'zh' ? '频道' : 'Channel'}
                </th>
                <th className="whitespace-nowrap px-3 py-3 font-medium">
                  {locale === 'zh' ? '研判状态' : 'Status'}
                </th>
                <th className="whitespace-nowrap px-3 py-3 font-medium">
                  {locale === 'zh' ? '认领人 / 任务' : 'Owner / Task'}
                </th>
                <th className="whitespace-nowrap px-3 py-3 font-medium">
                  {locale === 'zh' ? '发布时间' : 'Published'}
                </th>
                <th className="whitespace-nowrap py-3 pl-3 pr-4 text-right font-medium">
                  {locale === 'zh' ? '操作' : 'Actions'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--separator)]">
              {loading && entries.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[var(--text-3)]">
                    {t('loading')}
                  </td>
                </tr>
              ) : entries.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[var(--text-3)]">
                    {t('noEntries')}
                  </td>
                </tr>
              ) : (
                entries.map((item) => (
                  <tr key={item.id} className="transition-colors fd-hover-block">
                    <td className="max-w-md py-3 pl-4 pr-3">
                      <div className="flex items-center gap-1.5">
                        <span className="line-clamp-1 font-medium text-[var(--text)]">
                          {item.title}
                        </span>
                        <PriorityBadge priority={item.triage.priority} />
                        {item.triage.approved_for_public && (
                          <Globe2
                            className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]"
                            aria-label={t('publicApprovedBadge')}
                          />
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--text-3)]">
                        <span>{item.source_title}</span>
                        {item.cluster_size > 1 && (
                          <span className="inline-flex items-center gap-0.5 text-[var(--info-text)]">
                            <GitBranch className="h-3 w-3" />
                            {t('clusterBadge', { n: item.cluster_size })}
                          </span>
                        )}
                        {item.triage.note && (
                          <span className="truncate text-[var(--text-2)]">
                            — {item.triage.note}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-[var(--text-2)]">
                      {item.channel_name}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <TriageStatusBadge status={item.triage.status} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-[var(--text-2)]">
                      <div>{item.triage.assignee_name || '—'}</div>
                      {item.triage.linked_task_id > 0 && (
                        <div className="text-[11px] text-[var(--info-text)] tabular-nums">
                          Task #{item.triage.linked_task_id}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 tabular-nums text-[var(--text-3)]">
                      {formatShortTime(item.published_at, locale)}
                    </td>
                    <td className="whitespace-nowrap py-3 pl-3 pr-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {item.triage.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => onQuickClaim(item)}
                            className="inline-flex h-7 items-center rounded-md bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] fd-hover-fill"
                          >
                            {t('claimItem')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenTriage(item)}
                          className="inline-flex h-7 items-center gap-1 rounded-md bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                        >
                          <Tag className="h-3 w-3" />
                          <span>{t('triageAction')}</span>
                        </button>
                        {item.canonical_url && (
                          <a
                            href={item.canonical_url}
                            target="_blank"
                            rel="noopener noreferrer nofollow"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[var(--fill)] text-[var(--text-2)] fd-hover-fill"
                            aria-label={t('openOriginal')}
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Block Cards (< 768px) */}
      <div className="space-y-2.5 md:hidden">
        {entries.length === 0 ? (
          <div className="rounded-2xl bg-[var(--block)] p-8 text-center text-xs text-[var(--text-3)]">
            {t('noEntries')}
          </div>
        ) : (
          entries.map((item) => (
            <div key={item.id} className="rounded-2xl bg-[var(--block)] p-4">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-[14px] font-semibold leading-snug text-[var(--text)]">
                  {item.title}
                </h3>
                <TriageStatusBadge status={item.triage.status} />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                <span>{item.channel_name}</span>
                <span>{item.source_title}</span>
                <span className="tabular-nums">
                  {formatShortTime(item.published_at, locale)}
                </span>
                <PriorityBadge priority={item.triage.priority} />
              </div>
              {item.triage.note && (
                <p className="mt-2 rounded-lg bg-[var(--block-2)] px-2.5 py-1.5 text-xs text-[var(--text-2)]">
                  {item.triage.note}
                </p>
              )}
              <div className="mt-3 flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--text-2)]">
                  {item.triage.assignee_name || '—'}
                </span>
                <div className="flex items-center gap-2">
                  {item.triage.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => onQuickClaim(item)}
                      className="inline-flex h-8 items-center rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)]"
                    >
                      {t('claimItem')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenTriage(item)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                  >
                    <Tag className="h-3.5 w-3.5" />
                    <span>{t('triageAction')}</span>
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
