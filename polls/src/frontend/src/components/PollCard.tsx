import {
  CalendarClock,
  CheckCircle2,
  CircleDot,
  Clock,
  Globe,
  ListChecks,
  ListOrdered,
  Lock,
  Sparkles,
  Users,
} from 'lucide-react'
import { UserAvatar } from '@/components/UserAvatar'
import { useLocale, type MessageKey } from '@/lib/i18n'
import type { PollSummary, PollType, UserLite } from '@/lib/types'

export function getPollTypeMeta(pollType: PollType): {
  labelKey: MessageKey
  icon: typeof CalendarClock
  softClass: string
} {
  switch (pollType) {
    case 'schedule':
      return {
        labelKey: 'typeSchedule',
        icon: CalendarClock,
        softClass: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
      }
    case 'multiple':
      return {
        labelKey: 'typeMultiple',
        icon: ListChecks,
        softClass: 'bg-[var(--info-soft)] text-[var(--info-text)]',
      }
    case 'ranked':
      return {
        labelKey: 'typeRanked',
        icon: ListOrdered,
        softClass: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
      }
    default:
      return {
        labelKey: 'typeSingle',
        icon: CircleDot,
        softClass: 'bg-[var(--fill)] text-[var(--text-2)]',
      }
  }
}

export function formatDeadlineCountdown(
  deadlineAt: string,
  status: 'open' | 'closed',
  isExpired: boolean,
  t: (k: MessageKey, p?: Record<string, string | number>) => string,
): string {
  if (status === 'closed') {
    return isExpired ? t('statusExpired') : t('statusClosed')
  }
  if (!deadlineAt) return t('noDeadline')
  const ms = Date.parse(deadlineAt) - Date.now()
  if (Number.isNaN(ms)) return t('noDeadline')
  if (ms <= 0) return t('statusExpired')
  const totalMins = Math.floor(ms / 60_000)
  const days = Math.floor(totalMins / (60 * 24))
  const hours = Math.floor((totalMins % (60 * 24)) / 60)
  const mins = totalMins % 60
  if (days > 0) return t('remainingDays', { d: days, h: hours })
  if (hours > 0) return t('remainingHours', { h: hours, m: mins })
  if (mins > 0) return t('remainingMins', { m: mins })
  return t('remainingSoon')
}

export function PollCard({
  poll,
  creatorProfile,
  onSelect,
}: {
  poll: PollSummary
  creatorProfile?: UserLite
  onSelect: (poll: PollSummary) => void
}) {
  const { t } = useLocale()
  const typeMeta = getPollTypeMeta(poll.pollType)
  const TypeIcon = typeMeta.icon
  const isOpen = poll.status === 'open'

  const confirmedOption = poll.confirmedOptionId
    ? poll.options.find((o) => o.id === poll.confirmedOptionId)
    : null
  const recommendedOption =
    !confirmedOption && poll.recommendedOptionIds.length > 0
      ? poll.options.find((o) => o.id === poll.recommendedOptionIds[0])
      : null

  const creatorName = creatorProfile?.nickname || poll.createdByName || `#${poll.createdBy}`
  const creatorAvatar = creatorProfile?.avatar || poll.createdByAvatar

  return (
    <article
      role="button"
      tabIndex={0}
      onClick={() => onSelect(poll)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect(poll)
        }
      }}
      className="pl-card-hover group flex h-full cursor-pointer flex-col justify-between rounded-2xl bg-[var(--block)] p-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]"
    >
      <div>
        {/* Top row: type pill + status badges */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span
              className={`inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-xs font-medium whitespace-nowrap ${typeMeta.softClass}`}
            >
              <TypeIcon className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{t(typeMeta.labelKey)}</span>
            </span>
            {poll.anonymous ? (
              <span className="inline-flex h-6 items-center gap-1 rounded-full bg-[var(--fill)] px-2 text-[11px] font-medium text-[var(--text-2)] whitespace-nowrap">
                <Lock className="h-3 w-3 shrink-0" />
                <span className="leading-none">{t('badgeAnonymous')}</span>
              </span>
            ) : null}
            {poll.publicEnabled ? (
              <span className="inline-flex h-6 items-center gap-1 rounded-full bg-[var(--info-soft)] px-2 text-[11px] font-medium text-[var(--info-text)] whitespace-nowrap">
                <Globe className="h-3 w-3 shrink-0" />
                <span className="leading-none">{t('badgePublic')}</span>
              </span>
            ) : null}
          </div>

          <span
            className={`inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium whitespace-nowrap ${
              isOpen
                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                : 'bg-[var(--fill)] text-[var(--text-3)]'
            }`}
          >
            <span
              className={`size-1.5 rounded-full ${
                isOpen ? 'bg-[var(--brand)]' : 'bg-[var(--text-3)]'
              }`}
            />
            <span className="leading-none">
              {isOpen
                ? t('statusOpen')
                : poll.isExpired
                  ? t('statusExpired')
                  : t('statusClosed')}
            </span>
          </span>
        </div>

        {/* Title & description */}
        <h3 className="mt-3 line-clamp-2 text-[15px] font-semibold leading-snug text-[var(--text)]">
          {poll.title}
        </h3>
        {poll.description ? (
          <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[var(--text-2)]">
            {poll.description}
          </p>
        ) : null}

        {/* Highlight strip for confirmed/recommended schedule slot OR top options preview */}
        {confirmedOption ? (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-[var(--primary-soft)] px-3 py-2 text-xs font-medium text-[var(--primary-text)]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span className="truncate">
              {t('badgeConfirmed')}: {confirmedOption.label}
            </span>
          </div>
        ) : recommendedOption ? (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs text-[var(--text-2)]">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
            <span className="truncate">
              <strong className="font-medium text-[var(--primary-text)]">
                {t('recommendedTag')}
              </strong>{' '}
              {recommendedOption.label}
            </span>
          </div>
        ) : poll.options.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {poll.options.slice(0, 3).map((opt) => (
              <span
                key={opt.id}
                className="max-w-full truncate rounded-lg bg-[var(--block-2)] px-2.5 py-1 text-xs text-[var(--text-2)]"
              >
                {opt.label}
              </span>
            ))}
            {poll.options.length > 3 ? (
              <span className="inline-flex items-center rounded-lg bg-[var(--fill)] px-2 py-1 text-[11px] font-medium text-[var(--text-3)] tabular-nums">
                +{poll.options.length - 3}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Footer metadata */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-[var(--separator)] pt-3 text-xs text-[var(--text-3)]">
        <div className="flex items-center gap-2 min-w-0">
          <UserAvatar
            userid={poll.createdBy}
            name={creatorName}
            avatar={creatorAvatar}
            size={20}
          />
          <span className="truncate text-[var(--text-2)]">{creatorName}</span>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <Users className="h-3.5 w-3.5 shrink-0" />
            <span className="leading-none tabular-nums">
              {t('votersCount', { n: poll.totalVoters })}
            </span>
          </span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span className="leading-none">
              {formatDeadlineCountdown(
                poll.deadlineAt,
                poll.status,
                poll.isExpired,
                t,
              )}
            </span>
          </span>
          {poll.hasVoted ? (
            <span className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)] whitespace-nowrap">
              <CheckCircle2 className="h-3 w-3 shrink-0" />
              <span className="leading-none">{t('badgeVoted')}</span>
            </span>
          ) : null}
        </div>
      </div>
    </article>
  )
}
