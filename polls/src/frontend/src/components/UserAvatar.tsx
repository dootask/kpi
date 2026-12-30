import { User } from 'lucide-react'
import { openUserCardSafe } from '@/lib/dootask'

const FALLBACK_COLORS = [
  '#5B8FF9',
  '#5AD8A6',
  '#5D7092',
  '#F6BD16',
  '#E8684A',
  '#6DC8EC',
  '#9270CA',
  '#269A99',
]

function pickColor(seed: string): string {
  let hash = 0
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0
  }
  return FALLBACK_COLORS[Math.abs(hash) % FALLBACK_COLORS.length]
}

export function UserAvatar({
  userid,
  name,
  avatar,
  size = 24,
  anonymous = false,
  clickable = true,
}: {
  userid?: number
  name: string
  avatar?: string
  size?: number
  anonymous?: boolean
  clickable?: boolean
}) {
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?'
  const canOpen = clickable && !anonymous && Boolean(userid && userid > 0)

  const inner = anonymous ? (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--fill)] text-[var(--text-3)]"
      style={{ width: size, height: size }}
    >
      <User style={{ width: Math.round(size * 0.56), height: Math.round(size * 0.56) }} />
    </span>
  ) : avatar ? (
    <img
      src={avatar}
      alt={name}
      className="shrink-0 rounded-full object-cover bg-[var(--fill)]"
      style={{ width: size, height: size }}
      loading="lazy"
    />
  ) : (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white select-none"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(10, Math.round(size * 0.44)),
        backgroundColor: pickColor(name || String(userid || 0)),
      }}
    >
      {initial}
    </span>
  )

  if (!canOpen) return inner

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        if (userid) void openUserCardSafe(userid)
      }}
      className="inline-flex shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]"
      title={name}
    >
      {inner}
    </button>
  )
}
