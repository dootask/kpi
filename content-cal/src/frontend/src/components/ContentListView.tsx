import { useMemo } from 'react'
import {
  AlertCircle,
  BellRing,
  CheckCircle2,
  ExternalLink,
  FileText,
  Paperclip,
  Send,
} from 'lucide-react'
import {
  CampaignPill,
  ChannelChip,
  MasterChildBadge,
  PriorityPill,
  StatusPill,
} from '@/components/ContentBadges'
import { UserAvatar } from '@/components/UserAvatar'
import { openHostUserCard, useResolvedUsers } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { CampaignRecord, ChannelRecord, ContentRecord } from '@/lib/types'
import { formatShortDateTime } from '@/lib/utils'

interface ContentListViewProps {
  items: Array<ContentRecord>
  channels: Array<ChannelRecord>
  campaigns: Array<CampaignRecord>
  onSelectContent: (item: ContentRecord) => void
  onQuickAction: (
    item: ContentRecord,
    action: 'submit_review' | 'approve' | 'publish',
  ) => void
  onRemind: (item: ContentRecord) => void
}

export function ContentListView({
  items,
  channels,
  campaigns,
  onSelectContent,
  onQuickAction,
  onRemind,
}: ContentListViewProps) {
  const { t } = useLocale()

  const channelMap = useMemo(() => {
    const m = new Map<string, ChannelRecord>()
    for (const c of channels) m.set(c.id, c)
    return m
  }, [channels])

  const campaignMap = useMemo(() => {
    const m = new Map<string, CampaignRecord>()
    for (const c of campaigns) m.set(c.id, c)
    return m
  }, [campaigns])

  const userIds = useMemo(() => {
    const ids: Array<number> = []
    for (const it of items) {
      if (it.ownerUserid > 0) ids.push(it.ownerUserid)
      if (it.writerUserid > 0) ids.push(it.writerUserid)
    }
    return ids
  }, [items])
  const userOf = useResolvedUsers(userIds)

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-16 text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--fill)] text-[var(--text-3)]">
          <FileText className="h-6 w-6" />
        </div>
        <p className="text-sm font-medium text-[var(--text)]">
          {t('emptyContents')}
        </p>
        <p className="mt-1 text-xs text-[var(--text-3)]">
          {t('emptyContentsHint')}
        </p>
      </div>
    )
  }

  function renderNextButton(item: ContentRecord) {
    if (item.status === 'idea' || item.status === 'drafting') {
      return (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onQuickAction(item, 'submit_review')
          }}
          className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 text-xs font-medium whitespace-nowrap text-[var(--text)] transition-colors cc-hover-fill"
        >
          <Send className="h-3 w-3" />
          <span>{t('submitReview')}</span>
        </button>
      )
    }
    if (item.status === 'review') {
      return (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onQuickAction(item, 'approve')
          }}
          className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium whitespace-nowrap text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
        >
          <CheckCircle2 className="h-3 w-3" />
          <span>{t('approve')}</span>
        </button>
      )
    }
    if (item.status === 'scheduled') {
      return (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onQuickAction(item, 'publish')
          }}
          className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium whitespace-nowrap text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
        >
          <CheckCircle2 className="h-3 w-3" />
          <span>{t('markPublished')}</span>
        </button>
      )
    }
    return null
  }

  return (
    <>
      {/* Desktop Table: borderless card, pl-4 first col / pr-4 last col, whitespace-nowrap headers */}
      <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
        <div className="min-w-0 overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[var(--separator)] text-xs font-medium text-[var(--text-3)]">
                <th className="py-3 pl-4 pr-2.5 whitespace-nowrap">
                  {t('colContent')}
                </th>
                <th className="px-2.5 py-3 whitespace-nowrap">
                  {t('colChannels')}
                </th>
                <th className="px-2.5 py-3 whitespace-nowrap">
                  {t('colStatus')}
                </th>
                <th className="px-2.5 py-3 whitespace-nowrap">
                  {t('colPlannedAt')}
                </th>
                <th className="px-2.5 py-3 whitespace-nowrap">
                  {t('colPeople')}
                </th>
                <th className="py-3 pl-2.5 pr-4 text-right whitespace-nowrap">
                  {t('colActions')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--separator)]">
              {items.map((item) => {
                const resolvedOwner =
                  item.ownerUserid > 0 ? userOf(item.ownerUserid) : null
                const owner = {
                  userid: item.ownerUserid,
                  nickname:
                    resolvedOwner && !resolvedOwner.nickname.startsWith('#')
                      ? resolvedOwner.nickname
                      : item.ownerName || resolvedOwner?.nickname || '—',
                  avatar: resolvedOwner?.avatar || item.ownerAvatar || '',
                }
                return (
                  <tr
                    key={item.id}
                    onClick={() => onSelectContent(item)}
                    className="cursor-pointer transition-colors cc-row-hover"
                  >
                    <td className="max-w-[290px] py-3 pl-4 pr-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="shrink-0 font-mono text-[11px] text-[var(--text-3)]">
                          {item.code}
                        </span>
                        <PriorityPill priority={item.priority} />
                        <MasterChildBadge
                          isMaster={item.isMaster}
                          parentId={item.parentId}
                          childCount={item.childCount}
                          compact
                        />
                        {item.overdue && (
                          <span className="inline-flex h-[18px] shrink-0 items-center gap-1 rounded-full bg-[var(--danger-soft)] px-1.5 text-[10px] font-medium text-[var(--danger-text)]">
                            <AlertCircle className="h-3 w-3" />
                            <span>{t('overdueBadge')}</span>
                          </span>
                        )}
                      </div>
                      <p className="mt-1 truncate text-sm font-medium text-[var(--text)]">
                        {item.title}
                      </p>
                      {(item.campaignId ||
                        item.tags.length > 0 ||
                        item.attachmentCount > 0 ||
                        item.publishLinks.length > 0) && (
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-3)]">
                          {item.campaignId &&
                            campaignMap.get(item.campaignId) && (
                              <CampaignPill
                                campaign={campaignMap.get(item.campaignId)!}
                                compact
                              />
                            )}
                          {item.tags.slice(0, 3).map((tag) => (
                            <span key={tag}>#{tag}</span>
                          ))}
                          {item.attachmentCount > 0 && (
                            <span className="inline-flex items-center gap-0.5">
                              <Paperclip className="h-3 w-3" />
                              <span className="tabular-nums">
                                {item.attachmentCount}
                              </span>
                            </span>
                          )}
                          {item.publishLinks.length > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-[var(--primary-text)]">
                              <ExternalLink className="h-3 w-3" />
                              <span className="tabular-nums">
                                {item.publishLinks.length}
                              </span>
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-2.5 py-3">
                      <div className="flex max-w-[160px] flex-wrap gap-1">
                        {item.channelIds.map((cid) => {
                          const ch = channelMap.get(cid)
                          return ch ? (
                            <ChannelChip key={cid} channel={ch} compact />
                          ) : null
                        })}
                      </div>
                    </td>
                    <td className="px-2.5 py-3 whitespace-nowrap">
                      <StatusPill status={item.status} />
                    </td>
                    <td className="px-2.5 py-3 whitespace-nowrap text-xs tabular-nums">
                      <span
                        className={
                          item.overdue
                            ? 'font-medium text-[var(--danger-text)]'
                            : 'text-[var(--text-2)]'
                        }
                      >
                        {formatShortDateTime(item.plannedAt)}
                      </span>
                    </td>
                    <td className="px-2.5 py-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          if (owner.userid > 0) void openHostUserCard(owner.userid)
                        }}
                        className="inline-flex items-center gap-1.5 text-xs text-[var(--text)] hover:text-[var(--primary-text)]"
                      >
                        <UserAvatar
                          userid={owner.userid}
                          name={owner.nickname}
                          avatar={owner.avatar}
                          size="picker"
                        />
                        <span className="max-w-[84px] truncate">
                          {owner.nickname || item.ownerName || '—'}
                        </span>
                      </button>
                    </td>
                    <td className="py-3 pl-2.5 pr-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {item.overdue && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onRemind(item)
                            }}
                            title={t('remindNow')}
                            className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)] transition-opacity hover:opacity-85"
                          >
                            <BellRing className="h-3 w-3" />
                            <span>{t('remindNow')}</span>
                          </button>
                        )}
                        {renderNextButton(item)}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Cards (< 768px): clean borderless cards, no bare middle dots */}
      <div className="space-y-2.5 md:hidden">
        {items.map((item) => {
          const resolvedOwner =
            item.ownerUserid > 0 ? userOf(item.ownerUserid) : null
          const owner = {
            userid: item.ownerUserid,
            nickname:
              resolvedOwner && !resolvedOwner.nickname.startsWith('#')
                ? resolvedOwner.nickname
                : item.ownerName || resolvedOwner?.nickname || '—',
            avatar: resolvedOwner?.avatar || item.ownerAvatar || '',
          }
          return (
            <div
              key={item.id}
              onClick={() => onSelectContent(item)}
              className="rounded-2xl bg-[var(--block)] p-4 transition-shadow"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[11px] text-[var(--text-3)]">
                      {item.code}
                    </span>
                    <PriorityPill priority={item.priority} />
                    <MasterChildBadge
                      isMaster={item.isMaster}
                      parentId={item.parentId}
                      childCount={item.childCount}
                      compact
                    />
                    {item.campaignId && campaignMap.get(item.campaignId) && (
                      <CampaignPill
                        campaign={campaignMap.get(item.campaignId)!}
                        compact
                      />
                    )}
                    {item.overdue && (
                      <span className="inline-flex h-[18px] items-center gap-1 rounded-full bg-[var(--danger-soft)] px-1.5 text-[10px] font-medium text-[var(--danger-text)]">
                        <AlertCircle className="h-3 w-3" />
                        <span>{t('overdueBadge')}</span>
                      </span>
                    )}
                  </div>
                  <h3 className="mt-1.5 text-sm font-semibold text-[var(--text)]">
                    {item.title}
                  </h3>
                </div>
                <StatusPill status={item.status} />
              </div>

              {item.channelIds.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {item.channelIds.map((cid) => {
                    const ch = channelMap.get(cid)
                    return ch ? (
                      <ChannelChip key={cid} channel={ch} compact />
                    ) : null
                  })}
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-[var(--separator)] pt-2.5">
                <div className="flex items-center gap-2 text-xs text-[var(--text-2)]">
                  <UserAvatar
                    userid={owner.userid}
                    name={owner.nickname}
                    avatar={owner.avatar}
                    size="picker"
                  />
                  <span className="max-w-[90px] truncate">
                    {owner.nickname || item.ownerName}
                  </span>
                  <span
                    className={`tabular-nums ${
                      item.overdue
                        ? 'font-medium text-[var(--danger-text)]'
                        : 'text-[var(--text-3)]'
                    }`}
                  >
                    {formatShortDateTime(item.plannedAt)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {item.overdue && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onRemind(item)
                      }}
                      className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                    >
                      <BellRing className="h-3 w-3" />
                      <span>{t('remindNow')}</span>
                    </button>
                  )}
                  {renderNextButton(item)}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </>
  )
}
