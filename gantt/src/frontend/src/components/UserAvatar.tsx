import { useEffect, useState } from 'react'
import {
  fetchUserProfileCached,
  getCachedUserProfile,
  openUserCardSafe,
} from '#/lib/dootask'
import type { UserLite } from '#/lib/types'

const AVATAR_TONES = [
  '#84c56a',
  '#2f7ae5',
  '#f5a524',
  '#8b5cf6',
  '#0ea5e9',
  '#ec4899',
]

function avatarTone(userid: number): string {
  return AVATAR_TONES[Math.abs(userid) % AVATAR_TONES.length]
}

export interface UserAvatarProps {
  userid: number
  size?: 'xs' | 'sm' | 'md'
  showName?: boolean
  clickable?: boolean
  fallbackPrefix?: string
  className?: string
}

export function UserAvatar({
  userid,
  size = 'sm',
  showName = false,
  clickable = true,
  fallbackPrefix = '#',
  className = '',
}: UserAvatarProps) {
  const [profile, setProfile] = useState<UserLite | null>(() => {
    const c = getCachedUserProfile(userid)
    return c ?? null
  })
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    if (!userid || userid <= 0) return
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

  const label = profile?.nickname || `${fallbackPrefix}${userid}`
  const initials = label.replace(/^#/, '').slice(0, 2).toUpperCase()
  const dim =
    size === 'xs'
      ? 'h-5 w-5 text-[10px]'
      : size === 'md'
        ? 'h-8 w-8 text-xs'
        : 'h-6 w-6 text-[11px]'

  const avatarEl =
    profile?.avatar && !imgFailed ? (
      <img
        src={profile.avatar}
        alt={label}
        onError={() => setImgFailed(true)}
        className={`${dim} shrink-0 rounded-full object-cover ring-1 ring-[var(--separator)]`}
      />
    ) : (
      <span
        className={`${dim} inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white`}
        style={{ backgroundColor: avatarTone(userid) }}
      >
        {initials}
      </span>
    )

  if (!showName) {
    return clickable ? (
      <button
        type="button"
        title={label}
        onClick={(e) => {
          e.stopPropagation()
          void openUserCardSafe(userid)
        }}
        className={`inline-flex shrink-0 items-center rounded-full focus:outline-none ${className}`}
      >
        {avatarEl}
      </button>
    ) : (
      <span title={label} className={`inline-flex shrink-0 ${className}`}>
        {avatarEl}
      </span>
    )
  }

  return clickable ? (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        void openUserCardSafe(userid)
      }}
      className={`inline-flex min-w-0 items-center gap-2 text-left transition-opacity hover:opacity-85 ${className}`}
    >
      {avatarEl}
      <span className="truncate whitespace-nowrap text-xs font-medium text-[var(--text)]">
        {label}
      </span>
    </button>
  ) : (
    <span className={`inline-flex min-w-0 items-center gap-2 ${className}`}>
      {avatarEl}
      <span className="truncate whitespace-nowrap text-xs font-medium text-[var(--text)]">
        {label}
      </span>
    </span>
  )
}
