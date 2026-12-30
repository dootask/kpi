import { useEffect, useState } from 'react'
import { cn } from '#/lib/utils'

const AVATAR_COLORS = [
  '#5B6EF5',
  '#84c56a',
  '#2f7ae5',
  '#f5a524',
  '#8a63d2',
  '#3fa89a',
  '#ec6b56',
  '#3b82f6',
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
  const s = (name || '').trim()
  if (!s) return '?'
  if (s.startsWith('用户#')) {
    const rest = s.slice(3)
    return rest ? rest.slice(-1) : 'U'
  }
  return s.slice(0, 1).toUpperCase()
}

export function UserAvatar({
  userId,
  name,
  avatar,
  size = 'sm',
  className,
}: {
  userId?: number | null
  name: string
  avatar?: string | null
  size?: 'xs' | 'sm' | 'picker' | 'md'
  className?: string
}) {
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [avatar])

  const sizeCls =
    size === 'xs'
      ? 'size-4 text-[9px]'
      : size === 'picker'
        ? 'size-5 text-[10px]'
        : size === 'md'
          ? 'size-6 text-[11px]'
          : 'size-5 text-[10px]'

  const showImg = Boolean(avatar) && !failed

  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold leading-none text-white select-none',
        sizeCls,
        className,
      )}
      style={
        showImg ? undefined : { backgroundColor: pickColor(userId || name) }
      }
    >
      {showImg ? (
        <img
          src={avatar!}
          alt={name}
          className="size-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        getInitial(name)
      )}
    </span>
  )
}
