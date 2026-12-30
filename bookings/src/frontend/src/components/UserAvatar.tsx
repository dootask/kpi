import { useEffect, useState } from 'react'

const AVATAR_PALETTE = [
  '#84c56a',
  '#2f7ae5',
  '#f5a524',
  '#7c5dfa',
  '#14b8a6',
  '#ec5b56',
  '#3b82f6',
  '#a855f7',
]

function pickAvatarColor(userid?: number, name?: string): string {
  if (typeof userid === 'number' && userid > 0) {
    return AVATAR_PALETTE[userid % AVATAR_PALETTE.length]
  }
  const s = (name || '').trim()
  let hash = 0
  for (let i = 0; i < s.length; i++) {
    hash = (hash * 31 + s.charCodeAt(i)) | 0
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length]
}

function pickInitial(name?: string, userid?: number): string {
  const trimmed = (name || '').trim()
  if (trimmed) {
    const m = /^用户#(\d+)$/.exec(trimmed)
    if (m) return m[1].slice(-1)
    return Array.from(trimmed)[0]?.toUpperCase() || '?'
  }
  if (typeof userid === 'number' && userid > 0) {
    return String(userid).slice(-1)
  }
  return '?'
}

export interface UserAvatarProps {
  userid?: number
  name?: string
  avatar?: string
  size?: number
  className?: string
}

/**
 * 统一圆形用户头像（默认 18×18）：
 * - 有有效头像 URL 时展示圆形照片；
 * - 无图或加载失败时降级为稳定彩底首字圆徽，绝不出现破图图标。
 */
export function UserAvatar({
  userid,
  name,
  avatar,
  size = 18,
  className = '',
}: UserAvatarProps) {
  const src = (avatar || '').trim()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [src])

  const dimensionStyle = {
    width: `${size}px`,
    height: `${size}px`,
    minWidth: `${size}px`,
    minHeight: `${size}px`,
  }

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name || ''}
        style={dimensionStyle}
        onError={() => setFailed(true)}
        className={`rounded-full object-cover shrink-0 bg-[var(--fill)] ${className}`}
      />
    )
  }

  const fontSize = Math.max(9, Math.round(size * 0.56))

  return (
    <span
      aria-hidden="true"
      style={{
        ...dimensionStyle,
        backgroundColor: pickAvatarColor(userid, name),
        fontSize: `${fontSize}px`,
      }}
      className={`rounded-full inline-flex items-center justify-center shrink-0 text-white font-semibold leading-none select-none ${className}`}
    >
      {pickInitial(name, userid)}
    </span>
  )
}
