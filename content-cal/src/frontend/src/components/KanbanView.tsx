import { useMemo } from 'react'
import {
  AlertCircle,
  ArrowRight,
  ExternalLink,
  Paperclip,
  Plus,
} from 'lucide-react'
import {
  CampaignPill,
  ChannelChip,
  CountBadge,
  MasterChildBadge,
  PriorityPill,
} from '@/components/ContentBadges'
import { UserAvatar } from '@/components/UserAvatar'
import { useResolvedUsers } from '@/lib/dootask'
import { useLocale, type DictKey } from '@/lib/i18n'
import type {
  CampaignRecord,
  ChannelRecord,
  ContentRecord,
  ContentStatus,
} from '@/lib/types'
import { formatShortDateTime } from '@/lib/utils'

const BOARD_COLUMNS: Array<{
  status: ContentStatus
  dot: string
  next?: ContentStatus
}> = [
  { status: 'idea', dot: 'var(--violet)', next: 'drafting' },
  { status: 'drafting', dot: 'var(--info)', next: 'review' },
  { status: 'review', dot: 'var(--warning)', next: 'scheduled' },
  { status: 'scheduled', dot: 'var(--cyan)', next: 'published' },
  { status: 'published', dot: 'var(--brand)' },
]

interface KanbanViewProps {
  items: Array<ContentRecord>
  channels: Array<ChannelRecord>
  campaigns: Array<CampaignRecord>
  onSelectContent: (item: ContentRecord) => void
  onQuickCreateWithStatus: (status: ContentStatus) => void
  onMoveStatus: (item: ContentRecord, target: ContentStatus) => void
}

export function KanbanView({
  items,
  channels,
  campaigns,
  onSelectContent,
  onQuickCreateWithStatus,
  onMoveStatus,
}: KanbanViewProps) {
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
    }
    return ids
  }, [items])
  const userOf = useResolvedUsers(userIds)

  const grouped = useMemo(() => {
    const map = new Map<ContentStatus, Array<ContentRecord>>()
    for (const col of BOARD_COLUMNS) map.set(col.status, [])
    for (const item of items) {
      const list = map.get(item.status)
      if (list) list.push(item)
    }
    return map
  }, [items])

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      {BOARD_COLUMNS.map((col) => {
        const colItems = grouped.get(col.status) ?? []
        return (
          <div
            key={col.status}
            className="flex min-w-0 flex-col rounded-2xl bg-[var(--block-2)] p-3"
          >
            <div className="mb-3 flex items-center justify-between gap-2 px-0.5">
              <div className="flex items-center gap-2">
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: col.dot }}
                />
                <span className="text-xs font-semibold text-[var(--text)]">
                  {t(`status_${col.status}` as DictKey)}
                </span>
                <CountBadge count={colItems.length} />
              </div>
              <button
                type="button"
                onClick={() => onQuickCreateWithStatus(col.status)}
                aria-label={t('newContent')}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] transition-colors cc-hover-fill hover:text-[var(--primary-text)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex flex-1 flex-col gap-2.5">
              {colItems.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-xl py-8 text-xs text-[var(--text-4)]">
                  —
                </div>
              ) : (
                colItems.map((item) => {
                  const resolvedOwner =
                    item.ownerUserid > 0 ? userOf(item.ownerUserid) : null
                  const owner = {
                    userid: item.ownerUserid,
                    nickname:
                      resolvedOwner && !resolvedOwner.nickname.startsWith('#')
                        ? resolvedOwner.nickname
                        : item.ownerName || resolvedOwner?.nickname || '',
                    avatar: resolvedOwner?.avatar || item.ownerAvatar || '',
                  }
                  return (
                    <div
                      key={item.id}
                      onClick={() => onSelectContent(item)}
                      className="cc-card-hover cursor-pointer rounded-xl bg-[var(--block)] p-3"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-mono text-[10px] text-[var(--text-3)]">
                          {item.code}
                        </span>
                        <div className="flex items-center gap-1">
                          {item.overdue && (
                            <span className="inline-flex h-[18px] items-center gap-0.5 rounded-full bg-[var(--danger-soft)] px-1.5 text-[10px] font-medium text-[var(--danger-text)]">
                              <AlertCircle className="h-2.5 w-2.5" />
                              <span>{t('overdueBadge')}</span>
                            </span>
                          )}
                          <PriorityPill priority={item.priority} />
                        </div>
                      </div>

                      <h4 className="mt-1.5 line-clamp-2 text-[13px] font-semibold leading-snug text-[var(--text)]">
                        {item.title}
                      </h4>

                      {(item.isMaster ||
                        item.parentId ||
                        item.childCount > 0 ||
                        (item.campaignId && campaignMap.get(item.campaignId))) && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          <MasterChildBadge
                            isMaster={item.isMaster}
                            parentId={item.parentId}
                            childCount={item.childCount}
                            compact
                          />
                          {item.campaignId &&
                            campaignMap.get(item.campaignId) && (
                              <CampaignPill
                                campaign={campaignMap.get(item.campaignId)!}
                                compact
                              />
                            )}
                        </div>
                      )}

                      {item.channelIds.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {item.channelIds.slice(0, 3).map((cid) => {
                            const ch = channelMap.get(cid)
                            return ch ? (
                              <ChannelChip key={cid} channel={ch} compact />
                            ) : null
                          })}
                        </div>
                      )}

                      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--separator)] pt-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <UserAvatar
                            userid={owner.userid}
                            name={owner.nickname}
                            avatar={owner.avatar}
                            size="xs"
                          />
                          <span
                            className={`truncate text-[11px] tabular-nums ${
                              item.overdue
                                ? 'font-medium text-[var(--danger-text)]'
                                : 'text-[var(--text-3)]'
                            }`}
                          >
                            {item.plannedAt
                              ? formatShortDateTime(item.plannedAt).slice(5)
                              : '—'}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {item.attachmentCount > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-[11px] tabular-nums text-[var(--text-3)]">
                              <Paperclip className="h-3 w-3" />
                              {item.attachmentCount}
                            </span>
                          )}
                          {item.publishLinks.length > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-[11px] tabular-nums text-[var(--primary-text)]">
                              <ExternalLink className="h-3 w-3" />
                              {item.publishLinks.length}
                            </span>
                          )}
                          {col.next && (
                            <button
                              type="button"
                              title={t(`status_${col.next}` as DictKey)}
                              onClick={(e) => {
                                e.stopPropagation()
                                onMoveStatus(item, col.next!)
                              }}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--fill)] text-[var(--text-2)] transition-colors cc-hover-fill hover:text-[var(--primary-text)]"
                            >
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
