import { useEffect, useState } from 'react'

const AVATAR_PALETTE = [
  '#84C56A',
  '#2F7AE5',
  '#F5A524',
  '#8B5CF6',
  '#EC4899',
  '#14B8A6',
  '#EF6C57',
  '#6366F1',
]

function pickAvatarColor(seed: string | number): string {
  const text = String(seed || '?')
  let hash = 0
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length]
}

function getInitial(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return '?'
  const first = Array.from(trimmed)[0] ?? '?'
  return first.toUpperCase()
}

export function UserAvatar({
  name,
  avatar,
  seed,
  size = 'md',
}: {
  name: string
  avatar?: string | null
  seed?: string | number
  size?: 'sm' | 'md'
}) {
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    setImgFailed(false)
  }, [avatar])

  const sizeClass =
    size === 'sm' ? 'h-6 w-6 text-[11px]' : 'h-8 w-8 text-xs'
  const cleanSrc = avatar?.trim() || ''

  if (cleanSrc && !imgFailed) {
    return (
      <img
        src={cleanSrc}
        alt={name}
        loading="lazy"
        onError={() => setImgFailed(true)}
        className={`${sizeClass} rounded-full object-cover shrink-0 bg-[var(--fill)]`}
      />
    )
  }

  return (
    <span
      aria-hidden="true"
      className={`${sizeClass} inline-flex items-center justify-center rounded-full font-semibold text-white shrink-0 select-none`}
      style={{ backgroundColor: pickAvatarColor(seed ?? name) }}
    >
      {getInitial(name)}
    </span>
  )
}
