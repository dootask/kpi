import { useEffect, useState } from 'react'

const AVATAR_COLORS = [
  '#84c56a',
  '#2f7ae5',
  '#f5a524',
  '#7c5dfa',
  '#14b8a6',
  '#ec6b56',
  '#3b82f6',
  '#10b981',
]

function pickColor(seed: number | string): string {
  const str = String(seed)
  let hash = 0
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length]
}

function getInitial(name: string): string {
  const trimmed = (name || '').trim()
  if (!trimmed) return '?'
  if (trimmed.startsWith('用户#')) {
    const rest = trimmed.slice(3)
    return rest ? rest.slice(-1) : 'U'
  }
  return trimmed.slice(0, 1).toUpperCase()
}

export interface UserAvatarProps {
  name: string
  src?: string | null
  userId?: number
  size?: 'xs' | 'sm' | 'md'
  className?: string
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, string> = {
  xs: 'w-4 h-4 text-[9.5px]',
  sm: 'w-5 h-5 text-[10.5px]',
  md: 'w-6 h-6 text-[11px]',
}

export function UserAvatar({
  name,
  src,
  userId,
  size = 'sm',
  className = '',
}: UserAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    setImgFailed(false)
  }, [src])

  const sizeCls = SIZE_CLASSES[size]
  const cleanSrc = src?.trim() || ''

  if (cleanSrc && !imgFailed) {
    return (
      <img
        src={cleanSrc}
        alt={name}
        onError={() => setImgFailed(true)}
        className={`${sizeCls} rounded-full object-cover shrink-0 bg-[var(--fill)] ${className}`}
      />
    )
  }

  return (
    <span
      aria-hidden="true"
      className={`${sizeCls} rounded-full inline-flex items-center justify-center font-semibold text-white shrink-0 select-none leading-none ${className}`}
      style={{ backgroundColor: pickColor(userId || name) }}
    >
      {getInitial(name)}
    </span>
  )
}
