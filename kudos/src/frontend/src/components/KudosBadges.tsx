import { useEffect, useState } from 'react'
import {
  Award,
  BookOpen,
  Briefcase,
  Clock,
  Coffee,
  Compass,
  Cpu,
  Crown,
  CupSoda,
  Flame,
  Gem,
  Gift,
  Headphones,
  Heart,
  HeartHandshake,
  Keyboard,
  Laptop,
  Lightbulb,
  type LucideIcon,
  Palmtree,
  Rocket,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Target,
  ThumbsUp,
  Ticket,
  Trophy,
  Users,
  Utensils,
  X,
  Zap,
} from 'lucide-react'
import {
  getCachedUserAvatar,
  openUserCardSafe,
  resolveDooTaskUserAvatar,
} from '@/lib/dootask'
import { type MessageKey, useLocale } from '@/lib/i18n'
import type {
  BadgeColorKey,
  ReactionType,
  RedemptionStatus,
  RewardCategory,
} from '@/lib/types'

export const BADGE_ICON_MAP: Record<string, LucideIcon> = {
  'heart-handshake': HeartHandshake,
  users: Users,
  cpu: Cpu,
  'shield-check': ShieldCheck,
  sparkles: Sparkles,
  trophy: Trophy,
  flame: Flame,
  compass: Compass,
  rocket: Rocket,
  award: Award,
  star: Star,
  zap: Zap,
  target: Target,
  crown: Crown,
  gem: Gem,
  'thumbs-up': ThumbsUp,
  heart: Heart,
  lightbulb: Lightbulb,
}

export const BADGE_ICON_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'heart-handshake', label: 'HeartHandshake' },
  { value: 'users', label: 'Users' },
  { value: 'cpu', label: 'CPU' },
  { value: 'shield-check', label: 'ShieldCheck' },
  { value: 'sparkles', label: 'Sparkles' },
  { value: 'trophy', label: 'Trophy' },
  { value: 'flame', label: 'Flame' },
  { value: 'rocket', label: 'Rocket' },
  { value: 'award', label: 'Award' },
  { value: 'star', label: 'Star' },
  { value: 'zap', label: 'Zap' },
  { value: 'target', label: 'Target' },
  { value: 'crown', label: 'Crown' },
  { value: 'gem', label: 'Gem' },
  { value: 'lightbulb', label: 'Lightbulb' },
]

export const REWARD_ICON_MAP: Record<string, LucideIcon> = {
  palmtree: Palmtree,
  coffee: Coffee,
  keyboard: Keyboard,
  utensils: Utensils,
  gift: Gift,
  'book-open': BookOpen,
  headphones: Headphones,
  ticket: Ticket,
  'shopping-bag': ShoppingBag,
  sparkles: Sparkles,
  award: Award,
  briefcase: Briefcase,
  heart: Heart,
  clock: Clock,
  'cup-soda': CupSoda,
  laptop: Laptop,
}

export const REWARD_ICON_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'palmtree', label: 'Palmtree' },
  { value: 'coffee', label: 'Coffee' },
  { value: 'keyboard', label: 'Keyboard' },
  { value: 'utensils', label: 'Utensils' },
  { value: 'gift', label: 'Gift' },
  { value: 'book-open', label: 'BookOpen' },
  { value: 'headphones', label: 'Headphones' },
  { value: 'ticket', label: 'Ticket' },
  { value: 'shopping-bag', label: 'ShoppingBag' },
  { value: 'laptop', label: 'Laptop' },
  { value: 'cup-soda', label: 'CupSoda' },
  { value: 'clock', label: 'Clock' },
]

export const BADGE_COLOR_STYLES: Record<
  BadgeColorKey,
  { bg: string; text: string; bar: string }
> = {
  emerald: {
    bg: 'bg-[var(--primary-soft)]',
    text: 'text-[var(--primary-text)]',
    bar: 'bg-[#84c56a]',
  },
  blue: {
    bg: 'bg-[var(--info-soft)]',
    text: 'text-[var(--info-text)]',
    bar: 'bg-[#2f7ae5]',
  },
  violet: {
    bg: 'bg-[var(--purple-soft)]',
    text: 'text-[var(--purple-text)]',
    bar: 'bg-[#8250df]',
  },
  amber: {
    bg: 'bg-[var(--warning-soft)]',
    text: 'text-[var(--warning-text)]',
    bar: 'bg-[#f5a524]',
  },
  rose: {
    bg: 'bg-[var(--rose-soft)]',
    text: 'text-[var(--rose-text)]',
    bar: 'bg-[#eb4d76]',
  },
  teal: {
    bg: 'bg-[var(--teal-soft)]',
    text: 'text-[var(--teal-text)]',
    bar: 'bg-[#14b8a6]',
  },
  indigo: {
    bg: 'bg-[var(--indigo-soft)]',
    text: 'text-[var(--indigo-text)]',
    bar: 'bg-[#6366f1]',
  },
  orange: {
    bg: 'bg-[var(--orange-soft)]',
    text: 'text-[var(--orange-text)]',
    bar: 'bg-[#f97316]',
  },
}

export const BADGE_COLOR_OPTIONS: Array<{ value: BadgeColorKey; label: string }> = [
  { value: 'emerald', label: 'Emerald' },
  { value: 'blue', label: 'Blue' },
  { value: 'violet', label: 'Violet' },
  { value: 'amber', label: 'Amber' },
  { value: 'rose', label: 'Rose' },
  { value: 'teal', label: 'Teal' },
  { value: 'indigo', label: 'Indigo' },
  { value: 'orange', label: 'Orange' },
]

export function ValueBadgeIcon({
  icon,
  className = 'h-3.5 w-3.5',
}: {
  icon: string
  className?: string
}) {
  const Icon = BADGE_ICON_MAP[icon] ?? Award
  return <Icon className={className} />
}

export function RewardItemIcon({
  icon,
  className = 'h-6 w-6',
}: {
  icon: string
  className?: string
}) {
  const Icon = REWARD_ICON_MAP[icon] ?? Gift
  return <Icon className={className} />
}

export function ReactionIcon({
  type,
  className = 'h-3.5 w-3.5',
}: {
  type: ReactionType
  className?: string
}) {
  if (type === 'salute') return <Award className={className} />
  if (type === 'cheer') return <Flame className={className} />
  return <ThumbsUp className={className} />
}

export function ValueBadgePill({
  name,
  nameEn,
  icon,
  color,
  size = 'sm',
}: {
  name: string
  nameEn?: string
  icon: string
  color: BadgeColorKey
  size?: 'xs' | 'sm'
}) {
  const { locale } = useLocale()
  const style = BADGE_COLOR_STYLES[color] ?? BADGE_COLOR_STYLES.emerald
  const label = locale === 'en' && nameEn ? nameEn : name
  const padCls =
    size === 'xs'
      ? 'h-5 px-2 text-[11px] gap-1'
      : 'h-6 px-2.5 text-xs gap-1.5'
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full font-medium whitespace-nowrap ${style.bg} ${style.text} ${padCls}`}
    >
      <ValueBadgeIcon
        icon={icon}
        className={size === 'xs' ? 'h-3 w-3 shrink-0' : 'h-3.5 w-3.5 shrink-0'}
      />
      <span>{label}</span>
    </span>
  )
}

export function RewardCategoryBadge({ category }: { category: RewardCategory }) {
  const { t } = useLocale()
  const map: Record<RewardCategory, string> = {
    leave: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    lifestyle: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    gear: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    experience: 'bg-[var(--purple-soft)] text-[var(--purple-text)]',
    swag: 'bg-[var(--rose-soft)] text-[var(--rose-text)]',
    learning: 'bg-[var(--teal-soft)] text-[var(--teal-text)]',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
        map[category] ?? 'bg-[var(--fill)] text-[var(--text-2)]'
      }`}
    >
      {t(`cat_${category}` as MessageKey)}
    </span>
  )
}

export function RedemptionStatusBadge({ status }: { status: RedemptionStatus }) {
  const { t } = useLocale()
  const map: Record<RedemptionStatus, string> = {
    pending: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    fulfilled: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    cancelled: 'bg-[var(--fill)] text-[var(--text-3)]',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ${map[status]}`}
    >
      {t(`status_${status}` as MessageKey)}
    </span>
  )
}

export function UserAvatar({
  userid,
  name,
  avatar,
  size = 'sm',
}: {
  userid?: number
  name: string
  avatar?: string
  size?: 'xs' | 'sm' | 'md' | 'lg'
}) {
  const [resolvedAvatar, setResolvedAvatar] = useState<string>(() => {
    if (avatar) return avatar
    if (userid && userid > 0) return getCachedUserAvatar(userid) || ''
    return ''
  })
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    setImgFailed(false)
    if (avatar) {
      setResolvedAvatar(avatar)
      return
    }
    if (!userid || userid <= 0) {
      setResolvedAvatar('')
      return
    }
    const cached = getCachedUserAvatar(userid)
    if (cached !== undefined) {
      setResolvedAvatar(cached)
      return
    }
    let cancelled = false
    void resolveDooTaskUserAvatar(userid).then((url) => {
      if (!cancelled && url) setResolvedAvatar(url)
    })
    return () => {
      cancelled = true
    }
  }, [userid, avatar])

  const initial = (name || '?').trim().slice(0, 1).toUpperCase()
  const finalAvatar = imgFailed ? '' : resolvedAvatar
  const sizeCls =
    size === 'xs'
      ? 'h-4 w-4 text-[10px]'
      : size === 'md'
        ? 'h-8 w-8 text-xs'
        : size === 'lg'
          ? 'h-10 w-10 text-sm'
          : 'h-5 w-5 text-[11px]'

  if (finalAvatar) {
    return (
      <img
        src={finalAvatar}
        alt={name}
        onError={() => setImgFailed(true)}
        className={`${sizeCls} shrink-0 rounded-full object-cover`}
      />
    )
  }
  return (
    <span
      className={`${sizeCls} inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] font-semibold text-[var(--primary-text)]`}
    >
      {initial}
    </span>
  )
}

export function UserChip({
  userid,
  name,
  avatar,
  prefix,
  size = 'sm',
  onRemove,
}: {
  userid?: number
  name: string
  avatar?: string
  prefix?: string
  size?: 'xs' | 'sm'
  onRemove?: () => void
}) {
  const clickable = Boolean(userid && userid > 0)
  const textSize = size === 'xs' ? 'text-[11px]' : 'text-xs'

  if (onRemove) {
    return (
      <span
        className={`inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--block)] py-0.5 pr-1 pl-0.5 whitespace-nowrap text-[var(--text)] ${textSize}`}
      >
        <button
          type="button"
          disabled={!clickable}
          onClick={(e) => {
            e.stopPropagation()
            if (userid && userid > 0) void openUserCardSafe(userid)
          }}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full pr-1 whitespace-nowrap text-[var(--text-2)] transition ${
            clickable ? 'hover:text-[var(--text)]' : 'cursor-default'
          }`}
        >
          <UserAvatar userid={userid} name={name} avatar={avatar} size={size} />
          <span className="max-w-[120px] truncate">
            {prefix ? `${prefix}: ` : ''}
            {name || '-'}
          </span>
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onRemove()
          }}
          aria-label="Remove"
          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[var(--text-3)] transition hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
        >
          <X className="h-3 w-3" />
        </button>
      </span>
    )
  }

  return (
    <button
      type="button"
      disabled={!clickable}
      onClick={(e) => {
        e.stopPropagation()
        if (userid && userid > 0) void openUserCardSafe(userid)
      }}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--fill-subtle)] py-0.5 pr-2 pl-0.5 whitespace-nowrap text-[var(--text-2)] transition ${
        clickable ? 'kd-hover-fill hover:text-[var(--text)]' : 'cursor-default'
      } ${textSize}`}
    >
      <UserAvatar userid={userid} name={name} avatar={avatar} size={size} />
      <span className="max-w-[120px] truncate">
        {prefix ? `${prefix}: ` : ''}
        {name || '-'}
      </span>
    </button>
  )
}

export function formatRelativeTime(iso: string, locale: 'zh' | 'en'): string {
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return iso.slice(0, 10)
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (diffSec < 60) return locale === 'zh' ? '刚刚' : 'Just now'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return locale === 'zh' ? `${diffMin} 分钟前` : `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return locale === 'zh' ? `${diffHr} 小时前` : `${diffHr}h ago`
  const diffDay = Math.floor(diffHr / 24)
  if (diffDay < 7) return locale === 'zh' ? `${diffDay} 天前` : `${diffDay}d ago`
  return iso.slice(0, 10)
}
