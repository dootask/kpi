import { useState } from 'react'
import { openHostUserCard } from '@/lib/dootask'
import { cn } from '@/lib/utils'

const AVATAR_TONES = [
  '#347D1A',
  '#2F7AE5',
  '#8A63D2',
  '#23786D',
  '#C98419',
  '#D12C32',
]

function pickTone(seed: string): string {
  let h = 0
  for (let i = 0; i < seed.length; i += 1) {
    h = (h * 31 + seed.charCodeAt(i)) | 0
  }
  return AVATAR_TONES[Math.abs(h) % AVATAR_TONES.length]
}

export interface UserAvatarProps {
  name: string
  avatar?: string
  userid?: number
  size?: 'picker' | 'sm' | 'md' | 'lg'
  clickable?: boolean
  className?: string
}

export function UserAvatar({
  name,
  avatar,
  userid,
  size = 'picker',
  clickable = false,
  className,
}: UserAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false)
  const initial = (name || '?').trim().slice(0, 1).toUpperCase() || '?'
  const showImg = Boolean(avatar) && !imgFailed

  const sizeClass =
    size === 'picker'
      ? 'h-5 w-5 text-[10px]'
      : size === 'sm'
        ? 'h-6 w-6 text-[11px]'
        : size === 'lg'
          ? 'h-9 w-9 text-sm'
          : 'h-7 w-7 text-xs'

  const content = (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold leading-none text-white select-none',
        sizeClass,
        className,
      )}
      style={showImg ? undefined : { backgroundColor: pickTone(name || String(userid || 0)) }}
    >
      {showImg ? (
        <img
          src={avatar}
          alt={name}
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span>{initial}</span>
      )}
    </span>
  )

  if (clickable && userid && userid > 0) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          void openHostUserCard(userid)
        }}
        className="inline-flex items-center gap-1.5 rounded-full text-left transition-opacity hover:opacity-85"
      >
        {content}
      </button>
    )
  }

  return content
}
