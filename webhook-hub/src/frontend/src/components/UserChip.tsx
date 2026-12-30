import { useEffect, useState } from 'react'
import { openUserCardSafe } from '#/lib/dootask'

const AVATAR_TONES = [
  'bg-emerald-500/18 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300',
  'bg-sky-500/18 text-sky-700 dark:bg-sky-400/20 dark:text-sky-300',
  'bg-amber-500/18 text-amber-700 dark:bg-amber-400/20 dark:text-amber-300',
  'bg-violet-500/18 text-violet-700 dark:bg-violet-400/20 dark:text-violet-300',
  'bg-rose-500/18 text-rose-700 dark:bg-rose-400/20 dark:text-rose-300',
  'bg-teal-500/18 text-teal-700 dark:bg-teal-400/20 dark:text-teal-300',
]

function pickAvatarTone(userid?: number, name?: string): string {
  if (userid && userid > 0) {
    return AVATAR_TONES[Math.abs(userid) % AVATAR_TONES.length]
  }
  const s = name || '?'
  let hash = 0
  for (let i = 0; i < s.length; i++) {
    hash = (hash * 31 + s.charCodeAt(i)) | 0
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length]
}

export function UserChip({
  userid,
  name,
  avatar,
  size: _size = 'sm',
}: {
  userid?: number
  name: string
  avatar?: string
  size?: 'xs' | 'sm'
}) {
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    setImgFailed(false)
  }, [avatar])

  const displayName = name || `用户#${userid}`
  const initial = (displayName || '?').slice(0, 1).toUpperCase()
  const clickable = Boolean(userid && userid > 0)
  const showImage = Boolean(avatar && avatar.trim() && !imgFailed)
  const toneClass = pickAvatarTone(userid, displayName)

  const content = (
    <>
      {showImage ? (
        <img
          src={avatar}
          alt={displayName}
          onError={() => setImgFailed(true)}
          className="size-5 shrink-0 rounded-full object-cover"
        />
      ) : (
        <span
          className={`size-5 text-[11px] inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${toneClass}`}
        >
          {initial}
        </span>
      )}
      <span className="truncate">{displayName}</span>
    </>
  )

  if (!clickable) {
    return (
      <span className="inline-flex max-w-full items-center gap-1.5 text-xs text-text-2">
        {content}
      </span>
    )
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        if (userid) void openUserCardSafe(userid)
      }}
      className="wh-hover-fill inline-flex max-w-full items-center gap-1.5 rounded-full px-1.5 py-0.5 text-xs text-text-2 transition-colors"
    >
      {content}
    </button>
  )
}
