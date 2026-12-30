import { isHostConnected, openHostUserCard } from '@/lib/dootask'
import type { UserLite } from '@/lib/types'
import { cn, getInitial, pickAvatarColor } from '@/lib/utils'

export function UserAvatar({
  user,
  size = 'picker',
  className,
}: {
  user: Pick<UserLite, 'userid' | 'nickname' | 'avatar'>
  size?: 'xs' | 'picker' | 'md'
  className?: string
}) {
  const sizeCls =
    size === 'xs'
      ? 'h-4 w-4 text-[9px]'
      : size === 'md'
        ? 'h-6 w-6 text-[11px]'
        : 'h-5 w-5 text-[10px]'

  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold leading-none text-white select-none',
        sizeCls,
        className,
      )}
      style={{
        backgroundColor: user.avatar
          ? 'transparent'
          : pickAvatarColor(user.userid || user.nickname),
      }}
    >
      {user.avatar ? (
        <img
          src={user.avatar}
          alt={user.nickname}
          className="h-full w-full object-cover"
        />
      ) : (
        <span>{getInitial(user.nickname)}</span>
      )}
    </span>
  )
}

export function UserChip({
  user,
  clickable = true,
  className,
}: {
  user: UserLite
  clickable?: boolean
  className?: string
}) {
  const canClick = clickable && isHostConnected() && user.userid > 0
  const inner = (
    <>
      <UserAvatar user={user} size="picker" />
      <span className="truncate leading-snug">{user.nickname}</span>
    </>
  )
  if (!canClick) {
    return (
      <span
        className={cn(
          'inline-flex min-w-0 items-center gap-1.5 text-[13px] text-[var(--text-2)]',
          className,
        )}
      >
        {inner}
      </span>
    )
  }
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        openHostUserCard(user.userid)
      }}
      className={cn(
        'inline-flex min-w-0 items-center gap-1.5 rounded-md px-1 py-0.5 text-[13px] text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]',
        className,
      )}
    >
      {inner}
    </button>
  )
}
