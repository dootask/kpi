import { useEffect, useState } from 'react'

const AVATAR_COLORS = [
  '#5e9e48',
  '#2f7ae5',
  '#d97706',
  '#8b5cf6',
  '#0891b2',
  '#e11d48',
  '#059669',
  '#6366f1',
]

function pickAvatarColor(seed: string | number): string {
  const s = String(seed)
  let hash = 0
  for (let i = 0; i < s.length; i += 1) {
    hash = (hash * 31 + s.charCodeAt(i)) | 0
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length]
}

export interface UserAvatarProps {
  name: string
  avatar?: string | null
  seed?: string | number
  size?: 'xs' | 'sm' | 'md'
  className?: string
}

const SIZE_CLASS: Record<NonNullable<UserAvatarProps['size']>, string> = {
  xs: 'h-4 w-4 text-[9px]',
  sm: 'h-5 w-5 text-[10px]',
  md: 'h-6 w-6 text-[11px]',
}

export function UserAvatar({
  name,
  avatar,
  seed,
  size = 'sm',
  className = '',
}: UserAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    setImgFailed(false)
  }, [avatar])

  const trimmed = name.trim()
  const initial = (trimmed ? Array.from(trimmed)[0] : '?').toUpperCase()
  const sz = SIZE_CLASS[size]

  if (avatar && !imgFailed) {
    return (
      <img
        src={avatar}
        alt={name}
        onError={() => setImgFailed(true)}
        className={`${sz} rounded-full object-cover shrink-0 ${className}`}
      />
    )
  }

  return (
    <span
      aria-hidden="true"
      style={{ backgroundColor: pickAvatarColor(seed ?? name) }}
      className={`${sz} inline-flex items-center justify-center rounded-full font-semibold text-white shrink-0 select-none ${className}`}
    >
      {initial}
    </span>
  )
}
