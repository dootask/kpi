import { openHostUserCard } from '@/lib/host'
import { cn } from '@/lib/utils'

interface UserChipProps {
  userId?: number
  name: string
  avatar?: string
  className?: string
  compact?: boolean
}

export function UserChip({ userId, name, avatar, className, compact }: UserChipProps) {
  const initial = (name || '?').trim().charAt(0).toUpperCase()
  const clickable = Boolean(userId && userId > 0)

  const content = (
    <>
      {avatar ? (
        <img
          src={avatar}
          alt={name}
          className="h-5 w-5 shrink-0 rounded-full object-cover"
        />
      ) : (
        <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[10px] font-semibold leading-none text-[var(--primary-text)]">
          {initial}
        </span>
      )}
      <span className="min-w-0 truncate text-[13px] text-[var(--text)]">
        {name || (userId ? `#${userId}` : '—')}
      </span>
    </>
  )

  if (clickable) {
    return (
      <button
        type="button"
        onClick={() => openHostUserCard(userId!)}
        className={cn(
          'inline-flex max-w-full items-center gap-1.5 rounded-lg text-left transition-colors l10n-hover-fill',
          compact ? 'py-0.5 pr-1.5 pl-0.5' : 'h-8 pl-[10px] pr-3',
          className,
        )}
      >
        {content}
      </button>
    )
  }

  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center gap-1.5',
        compact ? '' : 'h-8 pl-[10px] pr-3',
        className,
      )}
    >
      {content}
    </span>
  )
}
