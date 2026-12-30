import { useEffect, useState } from 'react'
import {
  normalizeAvatarUrl,
  useUserProfile,
} from '@/lib/user-profiles'

const AVATAR_PALETTES = [
  'bg-[#e8f5e2] text-[#2e7d19] dark:bg-[#233a1e] dark:text-[#9ad682]',
  'bg-[#e6f0fd] text-[#1c6bd5] dark:bg-[#1b2d47] dark:text-[#7ab3ff]',
  'bg-[#fef3dc] text-[#a05e00] dark:bg-[#3d2d12] dark:text-[#ffc366]',
  'bg-[#f1e9fe] text-[#6d28d9] dark:bg-[#2e2047] dark:text-[#c4b5fd]',
  'bg-[#fce7f3] text-[#be185d] dark:bg-[#421c30] dark:text-[#f9a8d4]',
  'bg-[#e0f5f2] text-[#0f766e] dark:bg-[#173633] dark:text-[#5eead4]',
]

function pickInitial(name: string): string {
  const cleaned = (name || '')
    .trim()
    .replace(/^\d+\.\s*/, '')
    .trim()
  return (cleaned || '?').slice(0, 1).toUpperCase()
}

function pickPalette(userid: number, name: string): string {
  const seed =
    userid > 0
      ? userid
      : Array.from(name || '').reduce((acc, ch) => acc + ch.charCodeAt(0), 0)
  return AVATAR_PALETTES[Math.abs(seed) % AVATAR_PALETTES.length]
}

export interface UserAvatarProps {
  userid: number
  name: string
  avatar?: string
  size?: 'xs' | 'sm' | 'md'
  className?: string
}

export function UserAvatar({
  userid,
  name,
  avatar,
  size = 'sm',
  className = '',
}: UserAvatarProps) {
  const cached = useUserProfile(userid)
  const resolvedAvatar =
    normalizeAvatarUrl(cached?.avatar) || normalizeAvatarUrl(avatar)
  const displayName = cached?.nickname || name
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    setImgFailed(false)
  }, [resolvedAvatar])

  const sizeClass =
    size === 'md'
      ? 'h-7 w-7 text-xs'
      : size === 'xs'
        ? 'h-5 w-5 text-[10px]'
        : 'h-6 w-6 text-[11px]'

  if (resolvedAvatar && !imgFailed) {
    return (
      <img
        src={resolvedAvatar}
        alt={displayName}
        onError={() => setImgFailed(true)}
        className={`${sizeClass} shrink-0 rounded-full object-cover ${className}`}
      />
    )
  }

  return (
    <span
      className={`${sizeClass} inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${pickPalette(userid, displayName)} ${className}`}
    >
      {pickInitial(displayName)}
    </span>
  )
}
