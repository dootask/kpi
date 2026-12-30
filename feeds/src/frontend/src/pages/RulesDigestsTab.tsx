import { useState } from 'react'
import {
  BarChart3,
  Edit3,
  FileText,
  Filter,
  Loader2,
  Plus,
  Send,
  Trash2,
  Wrench,
} from 'lucide-react'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { formatShortTime, useI18n } from '@/lib/i18n'
import type { AnalyticsResponse, DigestRun, FilterRule } from '@/lib/types'

export function RulesDigestsTab({
  rules,
  digests,
  analytics,
  isAdmin,
  onNewRule,
  onEditRule,
  onNewDigest,
  onEditDigest,
  onRefreshAll,
}: {
  rules: FilterRule[]
  digests: DigestRun[]
  analytics: AnalyticsResponse | null
  isAdmin: boolean
  onNewRule: () => void
  onEditRule: (r: FilterRule) => void
  onNewDigest: () => void
  onEditDigest: (d: DigestRun) => void
  onRefreshAll: () => void
}) {
  const { t, locale } = useI18n()
  const [cleaning, setCleaning] = useState(false)

  const handleDeleteRule = async (r: FilterRule) => {
    const ok = await confirmAction({
      title: locale === 'zh' ? '删除过滤规则' : 'Delete Filter Rule',
      content:
        locale === 'zh'
          ? `确认删除规则「${r.name}」？删除后将不再匹配新抓取的条目。`
          : `Delete rule "${r.name}"?`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.deleteRule(r.id)
      void showToast('success', locale === 'zh' ? '规则已删除' : 'Rule deleted')
      onRefreshAll()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Delete failed')
    }
  }

  const handleDeleteDigest = async (d: DigestRun) => {
    const ok = await confirmAction({
      title: locale === 'zh' ? '删除简报记录' : 'Delete Digest',
      content:
        locale === 'zh'
          ? `确认删除简报「${d.title}」？`
          : `Delete digest "${d.title}"?`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.deleteDigest(d.id)
      void showToast('success', locale === 'zh' ? '简报已删除' : 'Digest deleted')
      onRefreshAll()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Delete failed')
    }
  }

  const handleCleanup = async () => {
    const ok = await confirmAction({
      title: t('retentionCleanup'),
      content:
        locale === 'zh'
          ? '将清理超过保留期的未收藏摘要与过期投递日志，已收藏条目与公开精选原链将永久保留。是否继续？'
          : 'Prune unstarred entries past retention period? Starred links, personal notes, and approved public items are preserved.',
      okType: 'warning',
    })
    if (!ok) return
    setCleaning(true)
    try {
      const res = await api.runCleanup()
      void showToast(
        'success',
        locale === 'zh'
          ? `清理完成：裁剪 ${res.pruned_entries} 条，保留星标 ${res.preserved_starred} 条`
          : `Cleanup complete: pruned ${res.pruned_entries}, preserved ${res.preserved_starred} starred`,
      )
      onRefreshAll()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Cleanup failed')
    } finally {
      setCleaning(false)
    }
  }

  const actionLabel = (action: string) => {
    const map: Record<string, [string, string]> = {
      push_now: ['即时群推', 'Instant Push'],
      digest: ['简报汇总', 'Digest'],
      highlight: ['高优标亮', 'Highlight'],
      ignore: ['自动降噪', 'Ignore'],
    }
    const pair = map[action] ?? [action, action]
    return locale === 'zh' ? pair[0] : pair[1]
  }

  return (
    <div className="space-y-6">
      {/* Rules + Digests 2-col on wide desktop */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {/* Filter Rules */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-[var(--primary-text)]" />
              <h2 className="text-sm font-semibold text-[var(--text)]">
                {locale === 'zh' ? '关键词筛选与告警规则' : 'Filter & Alert Rules'}
              </h2>
            </div>
            <button
              type="button"
              onClick={onNewRule}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white fd-hover-primary"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('newRule')}</span>
            </button>
          </div>

          <div className="overflow-hidden rounded-2xl bg-[var(--block)] divide-y divide-[var(--separator)]">
            {rules.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-3)]">
                {locale === 'zh' ? '暂无筛选规则' : 'No filter rules yet'}
              </div>
            ) : (
              rules.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-col gap-2.5 px-4 py-3.5 transition-colors fd-hover-block sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-[13px] text-[var(--text)]">
                        {r.name}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          r.action === 'push_now'
                            ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                            : r.action === 'ignore'
                              ? 'bg-[var(--fill)] text-[var(--text-3)]'
                              : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        }`}
                      >
                        {actionLabel(r.action)}
                      </span>
                      {!r.enabled && (
                        <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[10px] text-[var(--text-3)]">
                          {locale === 'zh' ? '已停用' : 'Disabled'}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-[var(--text-3)]">
                      <span>{r.channel_name}</span>
                      {r.keywords.length > 0 && (
                        <span className="text-[var(--text-2)]">
                          +{r.keywords.join(' / ')}
                        </span>
                      )}
                      {r.exclude_words.length > 0 && (
                        <span className="text-[var(--danger-text)]">
                          -{r.exclude_words.join(' / ')}
                        </span>
                      )}
                      {r.target_group_name && (
                        <span>→ {r.target_group_name}</span>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onEditRule(r)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text)] fd-hover-fill"
                    >
                      <Edit3 className="h-3 w-3" />
                      <span>{locale === 'zh' ? '编辑 / 试跑' : 'Edit / Test'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteRule(r)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--danger-text)] fd-hover-fill"
                      aria-label={t('delete')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Digests */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-[var(--info-text)]" />
              <h2 className="text-sm font-semibold text-[var(--text)]">
                {locale === 'zh' ? '简报草稿与分发记录' : 'Digests & Distribution Runs'}
              </h2>
            </div>
            <button
              type="button"
              onClick={onNewDigest}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] fd-hover-block"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('newDigest')}</span>
            </button>
          </div>

          <div className="overflow-hidden rounded-2xl bg-[var(--block)] divide-y divide-[var(--separator)]">
            {digests.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-3)]">
                {locale === 'zh' ? '暂无简报记录' : 'No digests yet'}
              </div>
            ) : (
              digests.map((d) => (
                <div
                  key={d.id}
                  className="flex flex-col gap-2.5 px-4 py-3.5 transition-colors fd-hover-block sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate font-semibold text-[13px] text-[var(--text)]">
                        {d.title}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          d.status === 'sent'
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : d.status === 'suppressed'
                              ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                              : 'bg-[var(--info-soft)] text-[var(--info-text)]'
                        }`}
                      >
                        {d.status === 'sent'
                          ? locale === 'zh'
                            ? '已推送'
                            : 'Sent'
                          : d.status === 'suppressed'
                            ? locale === 'zh'
                              ? '静默合并'
                              : 'Suppressed'
                            : locale === 'zh'
                              ? '草稿'
                              : 'Draft'}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)] tabular-nums">
                      <span>{d.channel_name}</span>
                      <span>{d.mode}</span>
                      {d.target_group_name && <span>→ {d.target_group_name}</span>}
                      <span>{formatShortTime(d.sent_at || d.created_at, locale)}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onEditDigest(d)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text)] fd-hover-fill"
                    >
                      {d.status === 'sent' ? (
                        <FileText className="h-3 w-3" />
                      ) : (
                        <Send className="h-3 w-3" />
                      )}
                      <span>
                        {d.status === 'sent'
                          ? locale === 'zh'
                            ? '查看 / 打印'
                            : 'View / Print'
                          : locale === 'zh'
                            ? '编辑 / 推送'
                            : 'Edit / Send'}
                      </span>
                    </button>
                    {d.status !== 'sent' && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteDigest(d)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--danger-text)] fd-hover-fill"
                        aria-label={t('delete')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Analytics & Retention */}
      {analytics && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-[var(--primary-text)]" />
                <h2 className="text-sm font-semibold text-[var(--text)]">
                  {t('analyticsTitle')}
                </h2>
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--text-3)]">
                {analytics.sample_scope} · {analytics.excluded_states}
              </p>
            </div>
            {isAdmin && (
              <button
                type="button"
                disabled={cleaning}
                onClick={() => void handleCleanup()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] fd-hover-block hover:text-[var(--text)] disabled:opacity-50"
              >
                {cleaning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Wrench className="h-3.5 w-3.5" />
                )}
                <span>{t('retentionCleanup')}</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="rounded-2xl bg-[var(--block)] px-4 py-3.5">
              <div className="text-xs text-[var(--text-3)]">
                {locale === 'zh' ? '跨源去重省推' : 'Cluster Dedup Saved'}
              </div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--primary-text)]">
                {analytics.dedup_saved_pushes}
              </div>
            </div>
            <div className="rounded-2xl bg-[var(--block)] px-4 py-3.5">
              <div className="text-xs text-[var(--text-3)]">{t('taskRate')}</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--text)]">
                {analytics.overall_task_rate_percent !== null
                  ? `${analytics.overall_task_rate_percent}%`
                  : '—'}
              </div>
            </div>
            <div className="rounded-2xl bg-[var(--block)] px-4 py-3.5">
              <div className="text-xs text-[var(--text-3)]">{t('failRate')}</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--warning-text)]">
                {analytics.overall_fail_rate_percent !== null
                  ? `${analytics.overall_fail_rate_percent}%`
                  : '—'}
              </div>
            </div>
            <div className="rounded-2xl bg-[var(--block)] px-4 py-3.5">
              <div className="text-xs text-[var(--text-3)]">
                {locale === 'zh' ? '独立故事聚类' : 'Story Clusters'}
              </div>
              <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--text)]">
                {analytics.total_clusters}
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                    <th className="whitespace-nowrap py-3 pl-4 pr-3 font-medium">
                      {locale === 'zh' ? '频道' : 'Channel'}
                    </th>
                    <th className="whitespace-nowrap px-3 py-3 font-medium">
                      {t('backlog')}
                    </th>
                    <th className="whitespace-nowrap px-3 py-3 font-medium">
                      {t('hitRate')}
                    </th>
                    <th className="whitespace-nowrap px-3 py-3 font-medium">
                      {t('taskRate')}
                    </th>
                    <th className="whitespace-nowrap py-3 pl-3 pr-4 font-medium">
                      {t('failRate')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)] tabular-nums">
                  {analytics.backlog_leaderboard.map((row) => (
                    <tr key={row.channel_id} className="fd-hover-block">
                      <td className="whitespace-nowrap py-3 pl-4 pr-3 font-medium text-[var(--text)]">
                        {row.channel_name}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-semibold text-[var(--warning-text)]">
                        {row.pending_triage}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-[var(--text-2)]">
                        {row.total_entries > 0 ? `${row.rule_hit_rate_percent}%` : '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-[var(--text-2)]">
                        {row.total_entries > 0 ? `${row.task_rate_percent}%` : '—'}
                      </td>
                      <td className="whitespace-nowrap py-3 pl-3 pr-4 text-[var(--text-2)]">
                        {row.active_sources + row.unhealthy_sources > 0
                          ? `${row.source_fail_rate_percent}%`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
