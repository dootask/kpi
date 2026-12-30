import { useState } from 'react'
import { cn } from '@/lib/utils'

const AVATAR_PALETTE = [
  '#5E9E48',
  '#2F7AE5',
  '#E06D3B',
  '#8A63D2',
  '#3FA89A',
  '#C98419',
  '#D9473F',
]

function colorForSeed(seed: string | number): string {
  const s = String(seed)
  let hash = 0
  for (let i = 0; i < s.length; i += 1) {
    hash = (hash * 31 + s.charCodeAt(i)) | 0
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length]
}

export function UserAvatar({
  userid,
  name,
  avatar,
  size = 'picker',
  className,
}: {
  userid?: number
  name?: string
  avatar?: string
  /** picker = 20px (size-5) strictly per UI_GUIDELINES §5.3 */
  size?: 'xs' | 'picker' | 'sm' | 'md'
  className?: string
}) {
  const [imgFailed, setImgFailed] = useState(false)
  const displayName = (name || '').trim()
  const initial = displayName ? displayName[0].toUpperCase() : '?'

  const dimClass =
    size === 'xs'
      ? 'size-4 text-[10px]'
      : size === 'picker'
        ? 'size-5 text-[11px]'
        : size === 'sm'
          ? 'size-6 text-xs'
          : 'size-8 text-xs'

  const showImg = Boolean(avatar && !imgFailed)
  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold text-white select-none',
        dimClass,
        className,
      )}
      style={{
        backgroundColor: showImg
          ? 'var(--fill)'
          : colorForSeed(userid && userid > 0 ? userid : displayName || 'u'),
      }}
    >
      {showImg ? (
        <img
          src={avatar}
          alt={displayName || 'avatar'}
          className="h-full w-full object-cover"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <span className="leading-none">{initial}</span>
      )}
    </span>
  )
}
