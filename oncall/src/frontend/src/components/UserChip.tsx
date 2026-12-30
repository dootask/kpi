import { UserAvatar } from '@/components/UserAvatar'
import { openUserCardSafe } from '@/lib/dootask'
import { useUserProfile } from '@/lib/user-profiles'

interface UserChipProps {
  userid: number
  name: string
  avatar?: string
  prefix?: string
  roleBadge?: string
  size?: 'sm' | 'md'
  className?: string
}

export function UserChip({
  userid,
  name,
  avatar,
  prefix,
  roleBadge,
  size = 'sm',
  className = '',
}: UserChipProps) {
  const cached = useUserProfile(userid)
  const displayName = cached?.nickname || name
  const fullLabel = prefix ? `${prefix}${displayName}` : displayName

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        void openUserCardSafe(userid)
      }}
      title={fullLabel}
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full bg-fill px-2 py-0.5 text-left transition-colors oc-hover-fill ${className}`}
    >
      <UserAvatar
        userid={userid}
        name={displayName}
        avatar={avatar}
        size={size === 'md' ? 'md' : 'xs'}
      />
      <span
        className={`truncate font-medium text-foreground ${size === 'md' ? 'text-sm' : 'text-xs'}`}
      >
        {fullLabel}
      </span>
      {roleBadge ? (
        <span className="shrink-0 rounded bg-block px-1 py-0.5 text-[10px] font-medium text-text-2">
          {roleBadge}
        </span>
      ) : null}
    </button>
  )
}
