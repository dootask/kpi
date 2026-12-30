import { useEffect, useState } from 'react'
import {
  getCachedUserProfile,
  openUserCardSafe,
  requestUserProfileAvatar,
  subscribeUserProfiles,
} from '@/lib/dootask'

const AVATAR_PALETTE = [
  '#2B8A7E',
  '#4A8FE7',
  '#84C56A',
  '#E08A3C',
  '#8D6AD6',
  '#D96B78',
]

function pickColor(seed: string | number): string {
  const str = String(seed)
  let hash = 0
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length]
}

export function UserAvatar({
  userid,
  name,
  avatar,
  size = 20,
}: {
  userid?: number
  name: string
  avatar?: string
  size?: 20 | 24 | 28 | 32
}) {
  const [, setTick] = useState(0)
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    if (!userid || userid <= 0) return
    requestUserProfileAvatar(userid)
    return subscribeUserProfiles(() => setTick((t) => t + 1))
  }, [userid])

  const cached = userid && userid > 0 ? getCachedUserProfile(userid) : undefined
  const resolvedAvatar = avatar || cached?.avatar || ''
  const resolvedName = name || cached?.nickname || (userid ? `成员#${userid}` : '?')
  const initial = resolvedName.trim().slice(0, 1).toUpperCase() || '?'

  const sizeClass =
    size === 20
      ? 'h-5 w-5 text-[10px]'
      : size === 24
        ? 'h-6 w-6 text-[11px]'
        : size === 28
          ? 'h-7 w-7 text-xs'
          : 'h-8 w-8 text-xs'

  if (resolvedAvatar && !imgFailed) {
    return (
      <img
        src={resolvedAvatar}
        alt={resolvedName}
        onError={() => setImgFailed(true)}
        className={`${sizeClass} shrink-0 rounded-full object-cover select-none`}
      />
    )
  }

  return (
    <span
      className={`${sizeClass} inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white leading-none select-none`}
      style={{ backgroundColor: pickColor(userid || resolvedName) }}
    >
      {initial}
    </span>
  )
}

export function UserChip({
  userid,
  name,
  clickable = true,
}: {
  userid?: number
  name: string
  clickable?: boolean
}) {
  const canClick = clickable && Boolean(userid && userid > 0)
  const content = (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <UserAvatar userid={userid} name={name} size={20} />
      <span className="truncate text-[13px] font-medium text-[var(--text)]">
        {name || (userid ? `成员#${userid}` : '-')}
      </span>
    </span>
  )
  if (!canClick) return content
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        if (userid) void openUserCardSafe(userid)
      }}
      className="inline-flex max-w-full items-center rounded-md py-0.5 transition-opacity hover:opacity-80 whitespace-nowrap"
    >
      {content}
    </button>
  )
}
