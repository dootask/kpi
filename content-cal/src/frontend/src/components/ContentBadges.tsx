import { GitBranch, Layers } from 'lucide-react'
import { useLocale, type DictKey } from '@/lib/i18n'
import type {
  CampaignRecord,
  CampaignStatus,
  ChannelRecord,
  ContentPriority,
  ContentStatus,
} from '@/lib/types'
import { hexToSoftBg } from '@/lib/utils'

const STATUS_STYLE: Record<
  ContentStatus,
  { bg: string; text: string; dot: string }
> = {
  idea: {
    bg: 'var(--violet-soft)',
    text: 'var(--violet-text)',
    dot: 'var(--violet)',
  },
  drafting: {
    bg: 'var(--info-soft)',
    text: 'var(--info-text)',
    dot: 'var(--info)',
  },
  review: {
    bg: 'var(--warning-soft)',
    text: 'var(--warning-text)',
    dot: 'var(--warning)',
  },
  scheduled: {
    bg: 'var(--cyan-soft)',
    text: 'var(--cyan-text)',
    dot: 'var(--cyan)',
  },
  published: {
    bg: 'var(--primary-soft)',
    text: 'var(--primary-text)',
    dot: 'var(--brand)',
  },
  archived: {
    bg: 'var(--fill)',
    text: 'var(--text-3)',
    dot: 'var(--text-3)',
  },
}

const PRIORITY_STYLE: Record<ContentPriority, { bg: string; text: string }> = {
  low: { bg: 'var(--fill)', text: 'var(--text-3)' },
  medium: { bg: 'var(--info-soft)', text: 'var(--info-text)' },
  high: { bg: 'var(--warning-soft)', text: 'var(--warning-text)' },
  urgent: { bg: 'var(--danger-soft)', text: 'var(--danger-text)' },
}

export function StatusPill({ status }: { status: ContentStatus }) {
  const { t } = useLocale()
  const st = STATUS_STYLE[status] ?? STATUS_STYLE.idea
  return (
    <span
      className="inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-full px-2 text-[11px] font-medium whitespace-nowrap leading-none"
      style={{ backgroundColor: st.bg, color: st.text }}
    >
      <span
        className="size-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: st.dot }}
      />
      <span>{t(`status_${status}` as DictKey)}</span>
    </span>
  )
}

export function PriorityPill({ priority }: { priority: ContentPriority }) {
  const { t } = useLocale()
  const st = PRIORITY_STYLE[priority] ?? PRIORITY_STYLE.medium
  return (
    <span
      className="inline-flex h-[20px] shrink-0 items-center rounded-full px-2 text-[11px] font-medium whitespace-nowrap leading-none"
      style={{ backgroundColor: st.bg, color: st.text }}
    >
      {t(`priority_${priority}` as DictKey)}
    </span>
  )
}

export function ChannelChip({
  channel,
  compact = false,
}: {
  channel: ChannelRecord
  compact?: boolean
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full font-medium whitespace-nowrap leading-none ${
        compact ? 'h-[18px] px-1.5 text-[10px]' : 'h-[22px] px-2 text-[11px]'
      }`}
      style={{
        backgroundColor: hexToSoftBg(channel.color, 0.14),
        color: 'var(--text)',
      }}
    >
      <span
        className="size-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: channel.color }}
      />
      <span className="max-w-[84px] truncate">{channel.name}</span>
    </span>
  )
}

/**
 * Optical vertically centered count pill per UI_GUIDELINES §1.3:
 * fixed height inline-flex + inner <span> targeted by text-box-trim CSS.
 */
export function CountBadge({
  count,
  tone = 'neutral',
}: {
  count: number
  tone?: 'neutral' | 'danger' | 'primary'
}) {
  const cls =
    tone === 'danger'
      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
      : tone === 'primary'
        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
        : 'bg-[var(--fill)] text-[var(--text-2)]'
  return (
    <span
      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${cls}`}
    >
      <span>{count}</span>
    </span>
  )
}

export function MasterChildBadge({
  isMaster,
  parentId,
  childCount = 0,
  compact = false,
}: {
  isMaster?: boolean
  parentId?: string
  childCount?: number
  compact?: boolean
}) {
  const { t } = useLocale()
  if (parentId) {
    return (
      <span
        className={`inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--cyan-soft)] font-medium whitespace-nowrap leading-none text-[var(--cyan-text)] ${
          compact ? 'h-[18px] px-1.5 text-[10px]' : 'h-[20px] px-2 text-[11px]'
        }`}
      >
        <GitBranch className="h-2.5 w-2.5 shrink-0" />
        <span>{t('childBadge')}</span>
      </span>
    )
  }
  if (isMaster || childCount > 0) {
    return (
      <span
        className={`inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--violet-soft)] font-medium whitespace-nowrap leading-none text-[var(--violet-text)] ${
          compact ? 'h-[18px] px-1.5 text-[10px]' : 'h-[20px] px-2 text-[11px]'
        }`}
      >
        <Layers className="h-2.5 w-2.5 shrink-0" />
        <span>
          {childCount > 0
            ? t('masterBadgeCount', { n: childCount })
            : t('masterBadge')}
        </span>
      </span>
    )
  }
  return null
}

export function CampaignPill({
  campaign,
  compact = false,
}: {
  campaign: CampaignRecord
  compact?: boolean
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full font-medium whitespace-nowrap leading-none ${
        compact ? 'h-[18px] px-1.5 text-[10px]' : 'h-[20px] px-2 text-[11px]'
      }`}
      style={{
        backgroundColor: hexToSoftBg(campaign.color, 0.14),
        color: 'var(--text)',
      }}
    >
      <span
        className="size-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: campaign.color }}
      />
      <span className="max-w-[110px] truncate">{campaign.name}</span>
    </span>
  )
}

const CAMPAIGN_STATUS_STYLE: Record<CampaignStatus, { bg: string; text: string }> = {
  planning: { bg: 'var(--info-soft)', text: 'var(--info-text)' },
  active: { bg: 'var(--primary-soft)', text: 'var(--primary-text)' },
  completed: { bg: 'var(--fill)', text: 'var(--text-2)' },
}

export function CampaignStatusPill({ status }: { status: CampaignStatus }) {
  const { t } = useLocale()
  const st = CAMPAIGN_STATUS_STYLE[status] ?? CAMPAIGN_STATUS_STYLE.active
  return (
    <span
      className="inline-flex h-[20px] shrink-0 items-center rounded-full px-2 text-[11px] font-medium whitespace-nowrap leading-none"
      style={{ backgroundColor: st.bg, color: st.text }}
    >
      {t(`campaignStatus_${status}` as DictKey)}
    </span>
  )
}
