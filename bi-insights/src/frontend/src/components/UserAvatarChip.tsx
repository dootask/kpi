import { useEffect, useState } from 'react'
import {
  fetchUserProfileCached,
  getCachedUserProfile,
  openUserCardSafe,
} from '#/lib/dootask'
import type { UserLite } from '#/lib/types'

export interface UserAvatarChipProps {
  userid: number
  size?: 'sm' | 'md'
  clickable?: boolean
  showIdFallback?: boolean
  className?: string
}

export function UserAvatarChip({
  userid,
  size = 'sm',
  clickable = true,
  showIdFallback = true,
  className = '',
}: UserAvatarChipProps) {
  const [profile, setProfile] = useState<UserLite | null>(() => {
    const cached = getCachedUserProfile(userid)
    return cached ?? null
  })
  const [imgError, setImgError] = useState(false)

  useEffect(() => {
    setImgError(false)
    const cached = getCachedUserProfile(userid)
    if (cached !== undefined) {
      setProfile(cached)
      return
    }
    let alive = true
    void fetchUserProfileCached(userid).then((p) => {
      if (alive) setProfile(p)
    })
    return () => {
      alive = false
    }
  }, [userid])

  const displayName =
    profile?.nickname || (showIdFallback ? `#${userid}` : '未指派')
  const initials = displayName.replace(/^#/, '').slice(0, 1).toUpperCase()
  const avatarDim = size === 'md' ? 'h-7 w-7 text-[11px]' : 'h-5 w-5 text-[10px]'

  const content = (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${className}`}
    >
      {profile?.avatar && !imgError ? (
        <img
          src={profile.avatar}
          alt={displayName}
          onError={() => setImgError(true)}
          className={`${avatarDim} shrink-0 rounded-full object-cover ring-1 ring-black/5 dark:ring-white/10`}
        />
      ) : (
        <span
          className={`${avatarDim} inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] font-semibold leading-none tabular-nums text-[var(--primary-text)]`}
        >
          {initials || '?'}
        </span>
      )}
      <span className="max-w-[110px] truncate text-xs font-medium text-[var(--text)]">
        {displayName}
      </span>
    </span>
  )

  if (!clickable || userid <= 0) {
    return content
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        void openUserCardSafe(userid)
      }}
      className="inline-flex items-center rounded-full py-0.5 pr-1.5 pl-0.5 transition-colors hover:bg-[var(--fill)] whitespace-nowrap shrink-0"
      title={displayName}
    >
      {content}
    </button>
  )
}
