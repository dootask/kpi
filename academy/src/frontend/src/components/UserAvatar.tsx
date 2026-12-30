import { useMemo, useState } from 'react'
import { openUserCardSafe, useHydratedUsers } from '@/lib/dootask'

const AVATAR_COLORS = [
  '#84c56a',
  '#2f7ae5',
  '#f5a524',
  '#9333ea',
  '#0ea5e9',
  '#ec4899',
]

function isPlaceholderName(name?: string): boolean {
  const t = name?.trim() ?? ''
  return !t || /^用户#\d+$/.test(t)
}

export function UserAvatar({
  userid,
  nickname,
  avatar,
  size = 24,
  showName = true,
  clickable = true,
  preferNickname = false,
}: {
  userid: number
  nickname?: string
  avatar?: string
  size?: number
  showName?: boolean
  clickable?: boolean
  preferNickname?: boolean
}) {
  const ids = useMemo(() => (userid > 0 ? [userid] : []), [userid])
  const hydrated = useHydratedUsers(ids)
  const profile = hydrated.get(userid)
  const [imgErr, setImgErr] = useState(false)

  const propName = !isPlaceholderName(nickname) ? nickname!.trim() : undefined
  const cachedName = !isPlaceholderName(profile?.nickname)
    ? profile!.nickname.trim()
    : undefined

  const displayName =
    (preferNickname ? propName || cachedName : cachedName || propName) ||
    nickname?.trim() ||
    profile?.nickname?.trim() ||
    (userid > 0 ? `用户#${userid}` : '系统')
  const imgUrl = !imgErr ? profile?.avatar || avatar : undefined
  const initial = displayName.trim().slice(0, 1).toUpperCase() || '?'
  const bg = AVATAR_COLORS[Math.abs(userid) % AVATAR_COLORS.length]

  const content = (
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
      {imgUrl ? (
        <img
          src={imgUrl}
          alt={displayName}
          onError={() => setImgErr(true)}
          style={{ width: size, height: size }}
          className="shrink-0 rounded-full object-cover"
        />
      ) : (
        <span
          style={{ width: size, height: size, backgroundColor: bg }}
          className="inline-flex shrink-0 items-center justify-center rounded-full text-[11px] font-semibold leading-none text-white"
        >
          {initial}
        </span>
      )}
      {showName && (
        <span className="whitespace-nowrap text-xs font-medium text-[var(--text)]">
          {displayName}
        </span>
      )}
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
      className="inline-flex shrink-0 items-center rounded-full transition-opacity hover:opacity-80"
    >
      {content}
    </button>
  )
}
