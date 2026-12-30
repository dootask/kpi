import { useState } from 'react'
import {
  AlertTriangle,
  Copy,
  Download,
  Edit3,
  FileUp,
  Globe2,
  Loader2,
  Lock,
  Pause,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  RotateCw,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { SourceStatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { formatShortTime, useI18n } from '@/lib/i18n'
import type { Channel, ShareGrant, Source } from '@/lib/types'

export function SourcesTab({
  channels,
  sources,
  shares,
  isAdmin,
  onAddSource,
  onEditSource,
  onAddChannel,
  onEditChannel,
  onOpenOpml,
  onOpenShareModal,
  onRefreshAll,
}: {
  channels: Channel[]
  sources: Source[]
  shares: ShareGrant[]
  isAdmin: boolean
  onAddSource: (channelId?: string) => void
  onEditSource: (src: Source) => void
  onAddChannel: () => void
  onEditChannel: (ch: Channel) => void
  onOpenOpml: () => void
  onOpenShareModal: (grant: ShareGrant) => void
  onRefreshAll: () => void
}) {
  const { t, locale } = useI18n()
  const [channelFilter, setChannelFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [fetchingId, setFetchingId] = useState<string | null>(null)
  const [creatingShareChId, setCreatingShareChId] = useState<string | null>(null)

  const filteredSources = sources.filter((s) => {
    if (channelFilter !== 'all' && s.channel_id !== channelFilter) return false
    if (statusFilter !== 'all' && s.status !== statusFilter) return false
    return true
  })

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  const handleFetchOrRetest = async (src: Source, retest: boolean) => {
    setFetchingId(src.id)
    try {
      const res = retest
        ? await api.retestSource(src.id)
        : await api.fetchSource(src.id)
      if (res.error) {
        void showToast('warning', `${src.title}: ${res.error}`)
      } else if (res.not_modified) {
        void showToast(
          'info',
          locale === 'zh'
            ? `${src.title}: HTTP 304 无更新（未读不变）`
            : `${src.title}: HTTP 304 Not Modified`,
        )
      } else {
        void showToast(
          'success',
          locale === 'zh'
            ? `${src.title}: 新增 ${res.added_count}，修订 ${res.updated_count}，聚类 ${res.clustered_count}`
            : `${src.title}: +${res.added_count} new, ${res.updated_count} updated`,
        )
      }
      onRefreshAll()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Fetch failed')
    } finally {
      setFetchingId(null)
    }
  }

  const handleBatch = async (action: 'enable' | 'pause' | 'delete') => {
    if (selectedIds.length === 0) return
    if (action === 'delete' || action === 'pause') {
      const ok = await confirmAction({
        title:
          action === 'delete'
            ? locale === 'zh'
              ? '批量删除订阅源'
              : 'Delete Selected Sources'
            : locale === 'zh'
              ? '批量暂停订阅源'
              : 'Pause Selected Sources',
        content:
          locale === 'zh'
            ? `确认对已选的 ${selectedIds.length} 个订阅源执行此操作？`
            : `Apply "${action}" to ${selectedIds.length} selected sources?`,
        okType: action === 'delete' ? 'danger' : 'warning',
      })
      if (!ok) return
    }
    try {
      const res = await api.batchSources({ source_ids: selectedIds, action })
      void showToast(
        'success',
        locale === 'zh'
          ? `批量处理完成：成功 ${res.succeeded.length}，失败 ${Object.keys(res.failed).length}`
          : `Batch complete: ${res.succeeded.length} succeeded`,
      )
      setSelectedIds([])
      onRefreshAll()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Batch failed')
    }
  }

  const handleCloneChannel = async (ch: Channel) => {
    try {
      await api.cloneChannel(ch.id, `${ch.name} (副本)`)
      void showToast(
        'success',
        locale === 'zh'
          ? '频道已复制（已自动排除个人私有源）'
          : 'Channel cloned (private sources excluded)',
      )
      onRefreshAll()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Clone failed')
    }
  }

  const handleCreateShare = async (ch: Channel) => {
    setCreatingShareChId(ch.id)
    try {
      const grant = await api.createShare({
        channel_id: ch.id,
        name: `${ch.name} · ${locale === 'zh' ? '公开精选' : 'Curated Links'}`,
      })
      onRefreshAll()
      onOpenShareModal(grant)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Create share failed')
    } finally {
      setCreatingShareChId(null)
    }
  }

  const handleRevokeShare = async (grant: ShareGrant) => {
    const ok = await confirmAction({
      title: t('revokeShare'),
      content:
        locale === 'zh'
          ? `撤销公开精选链接「${grant.name}」后，现有二维码与嵌入页将立即失效。`
          : `Revoking "${grant.name}" immediately invalidates its public link and embeds.`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.revokeShare(grant.id)
      void showToast('success', locale === 'zh' ? '公开链接已撤销' : 'Share link revoked')
      onRefreshAll()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Revoke failed')
    }
  }

  const handleExportOPML = async () => {
    try {
      const blob = await api.exportOPMLBlob(channelFilter, true)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'team-feeds-subscriptions.opml'
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      void showToast('success', locale === 'zh' ? 'OPML 已导出' : 'OPML exported')
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Export failed')
    }
  }

  return (
    <div className="space-y-5">
      {/* Channels Strip */}
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--text)]">
            {locale === 'zh' ? '订阅频道与公开精选' : 'Channels & Public Curated Shares'}
          </h2>
          <button
            type="button"
            onClick={onAddChannel}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] fd-hover-block"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('addChannel')}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {channels.map((ch) => {
            const chGrants = shares.filter(
              (g) => g.channel_id === ch.id && !g.revoked_at,
            )
            return (
              <div
                key={ch.id}
                className="fd-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {ch.visibility === 'personal' ? (
                          <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                        ) : (
                          <Globe2 className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                        )}
                        <h3 className="truncate text-sm font-semibold text-[var(--text)]">
                          {ch.name}
                        </h3>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-[var(--text-3)]">
                        {ch.description || '—'}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                      {ch.visibility === 'personal'
                        ? t('channelVisibilityPersonal')
                        : ch.visibility === 'department'
                          ? ch.department_name || t('channelVisibilityDept')
                          : t('channelVisibilityTeam')}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)] tabular-nums">
                    <span>
                      {locale === 'zh' ? '源数量' : 'Feeds'}: {ch.source_count}
                    </span>
                    <span>
                      {locale === 'zh' ? '未读' : 'Unread'}: {ch.unread_count}
                    </span>
                    <span>
                      {locale === 'zh' ? '静默' : 'Quiet'}: {ch.quiet_start}–{ch.quiet_end}
                    </span>
                  </div>
                </div>

                <div className="mt-3.5 flex flex-wrap items-center gap-1.5 border-t border-[var(--separator)] pt-3">
                  <button
                    type="button"
                    onClick={() => onAddSource(ch.id)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                  >
                    <Plus className="h-3 w-3" />
                    <span>{t('addSource')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onEditChannel(ch)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] fd-hover-fill"
                  >
                    <Edit3 className="h-3 w-3" />
                    <span>{t('edit')}</span>
                  </button>
                  {(isAdmin || ch.visibility === 'personal') && (
                    <button
                      type="button"
                      onClick={() => void handleCloneChannel(ch)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] fd-hover-fill"
                      title={t('cloneChannel')}
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                  )}
                  {ch.visibility !== 'personal' && (
                    <>
                      {chGrants.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => onOpenShareModal(chGrants[0])}
                          className="ml-auto inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--info-soft)] px-2.5 text-xs font-medium text-[var(--info-text)]"
                        >
                          <QrCode className="h-3 w-3" />
                          <span>{locale === 'zh' ? '公开精选码' : 'Public QR'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={creatingShareChId === ch.id}
                          onClick={() => void handleCreateShare(ch)}
                          className="ml-auto inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] fd-hover-fill"
                        >
                          <QrCode className="h-3 w-3" />
                          <span>{locale === 'zh' ? '生成精选码' : 'Share'}</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* Sources Health & Management */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-[var(--text)]">
            {locale === 'zh' ? '订阅源健康与拉取状态' : 'Feed Sources & Health'}
          </h2>
          <AppSelect
            variant="pill"
            value={channelFilter}
            onValueChange={setChannelFilter}
            options={[
              { value: 'all', label: t('allChannels') },
              ...channels.map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
          <AppSelect
            variant="pill"
            value={statusFilter}
            onValueChange={setStatusFilter}
            options={[
              { value: 'all', label: locale === 'zh' ? '全部状态' : 'All Health' },
              { value: 'active', label: t('sourceActive') },
              { value: 'backoff', label: t('sourceBackoff') },
              { value: 'paused', label: t('sourcePaused') },
            ]}
          />

          <div className="ml-auto flex flex-wrap items-center gap-2">
            {selectedIds.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => void handleBatch('enable')}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                >
                  <Play className="h-3 w-3" />
                  <span>{locale === 'zh' ? `启用(${selectedIds.length})` : `Enable (${selectedIds.length})`}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleBatch('pause')}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--warning-soft)] px-2.5 text-xs font-medium text-[var(--warning-text)]"
                >
                  <Pause className="h-3 w-3" />
                  <span>{locale === 'zh' ? '暂停' : 'Pause'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleBatch('delete')}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>{t('delete')}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onOpenOpml}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] fd-hover-block"
            >
              <FileUp className="h-3.5 w-3.5" />
              <span>{t('importOpml')}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportOPML()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] fd-hover-block"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t('exportOpml')}</span>
            </button>
            <button
              type="button"
              onClick={() => onAddSource()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white fd-hover-primary"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('addSource')}</span>
            </button>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl bg-[var(--block)] divide-y divide-[var(--separator)]">
          {filteredSources.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--text-3)]">
              {locale === 'zh' ? '暂无符合条件的订阅源' : 'No feed sources found'}
            </div>
          ) : (
            filteredSources.map((src) => {
              const checked = selectedIds.includes(src.id)
              const busy = fetchingId === src.id
              return (
                <div
                  key={src.id}
                  className="flex flex-col gap-3 px-4 py-3.5 transition-colors fd-hover-block md:flex-row md:items-center md:justify-between"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span className="flex h-5 items-center pt-0.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(src.id)}
                        className="h-4 w-4 accent-[var(--brand)]"
                      />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[var(--text)] text-[13px]">
                          {src.title}
                        </span>
                        <SourceStatusBadge status={src.status} />
                        <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] uppercase text-[var(--text-2)]">
                          {src.feed_type}
                        </span>
                        {src.scope === 'private_personal' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--fill)] px-2 py-0.5 text-[10px] text-[var(--text-2)]">
                            <Lock className="h-2.5 w-2.5" />
                            <span>{t('privateSourceBadge')}</span>
                          </span>
                        )}
                      </div>
                      <div className="mt-1 truncate text-xs text-[var(--text-3)]">
                        {src.feed_url}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)] tabular-nums">
                        <span>{src.channel_name}</span>
                        <span>
                          {t('lastSuccess')}: {formatShortTime(src.last_success_at, locale)}
                        </span>
                        <span>
                          {t('nextFetch')}: {formatShortTime(src.next_fetch_at, locale)}
                        </span>
                        <span>
                          {locale === 'zh' ? '间隔' : 'Interval'}: {src.poll_interval_min}m
                        </span>
                        {src.consecutive_failures > 0 && (
                          <span className="font-medium text-[var(--warning-text)]">
                            {t('failures', { n: src.consecutive_failures })}
                          </span>
                        )}
                      </div>
                      {src.last_error && (
                        <div className="mt-1.5 flex items-center gap-1.5 text-xs text-[var(--danger-text)]">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{src.last_error}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5 pl-7 md:pl-0">
                    {src.status === 'paused' || src.status === 'backoff' ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleFetchOrRetest(src, true)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--warning-soft)] px-2.5 text-xs font-medium text-[var(--warning-text)] disabled:opacity-50"
                      >
                        {busy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RotateCw className="h-3.5 w-3.5" />
                        )}
                        <span>{t('retestNow')}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleFetchOrRetest(src, false)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] fd-hover-fill disabled:opacity-50"
                      >
                        {busy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        <span>{t('fetchNow')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onEditSource(src)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] fd-hover-fill"
                      aria-label={t('edit')}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </section>

      {/* Active Public Curated Share Grants */}
      {shares.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-sm font-semibold text-[var(--text)]">
            {t('publicShareTitle')}
          </h2>
          <div className="overflow-hidden rounded-2xl bg-[var(--block)] divide-y divide-[var(--separator)]">
            {shares.map((g) => (
              <div
                key={g.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[var(--text)]">{g.name}</span>
                    {g.revoked_at ? (
                      <span className="rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[10px] text-[var(--danger-text)]">
                        {locale === 'zh' ? '已撤销' : 'Revoked'}
                      </span>
                    ) : (
                      <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[10px] text-[var(--primary-text)]">
                        {locale === 'zh' ? '生效中' : 'Active'}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)] tabular-nums">
                    <span>{g.channel_name}</span>
                    <span>
                      {locale === 'zh' ? '批准链接数' : 'Approved'}: {g.approved_count}
                    </span>
                    <span>
                      {locale === 'zh' ? '访问次数' : 'Views'}: {g.use_count}
                    </span>
                    <span className="font-mono">{g.token_preview}</span>
                  </div>
                </div>
                {!g.revoked_at && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenShareModal(g)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--info-soft)] px-2.5 text-xs font-medium text-[var(--info-text)]"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      <span>{locale === 'zh' ? '二维码与嵌入' : 'QR & Embed'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRevokeShare(g)}
                      className="inline-flex h-8 items-center rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                    >
                      {t('revokeShare')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
