import { useEffect, useState } from 'react'
import {
  getCachedUserProfile,
  openUserCardSafe,
  requestUserProfileAvatar,
  subscribeUserProfiles,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { CustomerSegment, HealthBand } from '@/lib/types'

export function formatMoneyMinor(
  minor: number | null | undefined,
  currency = 'CNY',
  masked = false,
): string {
  if (masked || minor === null || minor === undefined) {
    return `${currency} ***`
  }
  const major = minor / 100
  return `${currency} ${major.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

export function HealthBadge({
  band,
  score,
  coverage,
  estimated,
}: {
  band: HealthBand
  score?: number
  coverage?: number
  estimated?: boolean
}) {
  const { t } = useLocale()
  const cfg: Record<HealthBand, { bg: string; fg: string; dot: string; label: string }> = {
    green: {
      bg: 'bg-[var(--primary-soft)]',
      fg: 'text-[var(--primary-text)]',
      dot: 'bg-[var(--brand)]',
      label: t('健康', 'Healthy'),
    },
    yellow: {
      bg: 'bg-[var(--warning-soft)]',
      fg: 'text-[var(--warning-text)]',
      dot: 'bg-[var(--warning)]',
      label: t('关注', 'Watch'),
    },
    red: {
      bg: 'bg-[var(--danger-soft)]',
      fg: 'text-[var(--danger-text)]',
      dot: 'bg-[var(--danger)]',
      label: t('高危', 'At Risk'),
    },
    unknown: {
      bg: 'bg-[var(--fill)]',
      fg: 'text-[var(--text-2)]',
      dot: 'bg-[var(--text-3)]',
      label: t('未知', 'Unknown'),
    },
  }
  const c = cfg[band] ?? cfg.unknown
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium leading-none whitespace-nowrap ${c.bg} ${c.fg}`}
    >
      <span className={`size-1.5 shrink-0 rounded-full ${c.dot}`} />
      <span>
        {band === 'unknown'
          ? `${c.label}${coverage !== undefined ? ` (${coverage}%)` : ''}`
          : `${c.label}${score !== undefined ? ` ${score}` : ''}${estimated ? t(' · 估算', ' · Est.') : ''}`}
      </span>
    </span>
  )
}

export function SegmentBadge({ segment }: { segment: CustomerSegment }) {
  const { t } = useLocale()
  const labels: Record<CustomerSegment, string> = {
    enterprise: t('大客户', 'Enterprise'),
    growth: t('成长型', 'Growth'),
    smb: t('标准版', 'SMB'),
  }
  return (
    <span className="inline-flex items-center rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-2)] whitespace-nowrap">
      {labels[segment] ?? segment}
    </span>
  )
}

export function StatusPill({
  status,
  kind = 'customer',
}: {
  status: string
  kind?: 'customer' | 'plan' | 'milestone' | 'signal' | 'renewal' | 'scorecard'
}) {
  const { t } = useLocale()
  const map: Record<string, { label: string; cls: string }> = {
    draft: { label: t('草稿', 'Draft'), cls: 'bg-[var(--fill)] text-[var(--text-2)]' },
    onboarding: { label: t('上线中', 'Onboarding'), cls: 'bg-[var(--info-soft)] text-[var(--info-text)]' },
    adopting: { label: t('采用中', 'Adopting'), cls: 'bg-[var(--info-soft)] text-[var(--info-text)]' },
    live: { label: t('稳定运行', 'Live'), cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]' },
    at_risk: { label: t('风险挽回', 'At Risk'), cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]' },
    paused: { label: t('暂停', 'Paused'), cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]' },
    churned: { label: t('已流失', 'Churned'), cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]' },
    merged: { label: t('已合并', 'Merged'), cls: 'bg-[var(--fill)] text-[var(--text-3)]' },
    active: { label: t('进行中', 'Active'), cls: 'bg-[var(--info-soft)] text-[var(--info-text)]' },
    completed: { label: t('已完成', 'Completed'), cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]' },
    aborted: { label: t('已中止', 'Aborted'), cls: 'bg-[var(--fill)] text-[var(--text-3)]' },
    pending: { label: t('待开始', 'Pending'), cls: 'bg-[var(--fill)] text-[var(--text-2)]' },
    working: { label: t('推进中', 'Working'), cls: 'bg-[var(--info-soft)] text-[var(--info-text)]' },
    submitted: { label: t('待复核', 'Submitted'), cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]' },
    verified: { label: t('已核验', 'Verified'), cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]' },
    open: { label: t('待认领', 'Open'), cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]' },
    acknowledged: { label: t('已认领·风险未消', 'Ack · Active Risk'), cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]' },
    resolved: { label: t('已恢复', 'Resolved'), cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]' },
    upcoming: { label: t('即将到期', 'Upcoming'), cls: 'bg-[var(--info-soft)] text-[var(--info-text)]' },
    engaging: { label: t('跟进中', 'Engaging'), cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]' },
    pending_confirmation: { label: t('待确认结果', 'Pending Confirm'), cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]' },
    renewed: { label: t('已确认续约', 'Renewed'), cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]' },
    deferred: { label: t('待定复访', 'Deferred'), cls: 'bg-[var(--fill)] text-[var(--text-2)]' },
    published: { label: t('已发布', 'Published'), cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]' },
    archived: { label: t('已归档', 'Archived'), cls: 'bg-[var(--fill)] text-[var(--text-3)]' },
  }
  void kind
  const item = map[status] ?? { label: status, cls: 'bg-[var(--fill)] text-[var(--text-2)]' }
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${item.cls}`}>
      {item.label}
    </span>
  )
}

export function CountBadge({
  count,
  tone = 'neutral',
}: {
  count: number
  tone?: 'neutral' | 'danger' | 'primary'
}) {
  const toneCls =
    tone === 'danger'
      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
      : tone === 'primary'
        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
        : 'bg-[var(--fill)] text-[var(--text-2)]'
  return (
    <span
      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${toneCls}`}
    >
      <span>{count}</span>
    </span>
  )
}

const AVATAR_PALETTE = [
  '#2A9D6F',
  '#3478DB',
  '#D97706',
  '#7C3AED',
  '#0891B2',
  '#DB2777',
]

export function UserAvatar({
  userid,
  name,
  size = 20,
  clickable = false,
}: {
  userid: number
  name: string
  size?: number
  clickable?: boolean
}) {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (userid > 0) requestUserProfileAvatar(userid)
    return subscribeUserProfiles(() => setTick((n) => n + 1))
  }, [userid])

  const cached = userid > 0 ? getCachedUserProfile(userid) : undefined
  const avatar = cached?.avatar || ''
  const displayName = name || cached?.nickname || (userid > 0 ? `#${userid}` : '?')
  const initial = displayName.trim().slice(0, 1).toUpperCase() || '?'
  const bg = AVATAR_PALETTE[Math.abs(userid || initial.charCodeAt(0)) % AVATAR_PALETTE.length]

  const content = avatar ? (
    <img
      src={avatar}
      alt={displayName}
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white select-none"
      style={{ width: size, height: size, backgroundColor: bg }}
    >
      {initial}
    </span>
  )

  if (!clickable || userid <= 0) return content
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        void openUserCardSafe(userid)
      }}
      className="inline-flex items-center gap-1.5 rounded-full hover:opacity-85 transition-opacity"
      title={displayName}
    >
      {content}
    </button>
  )
}
