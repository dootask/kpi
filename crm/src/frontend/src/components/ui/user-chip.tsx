import { Avatar, AvatarFallback, AvatarImage } from '#/components/ui/avatar'
import { openUserCard, useUserCard } from '#/lib/dootask'
import { cn } from '#/lib/utils'
import type { UserLite } from '#/lib/types'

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

function pickAvatarColor(seed: number | string): string {
  const str = String(seed)
  let hash = 0
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length]
}

/** 取昵称首字作头像占位 */
function initial(nickname: string): string {
  const trimmed = (nickname || '').trim()
  if (!trimmed) return '?'
  if (trimmed.startsWith('用户#')) {
    const rest = trimmed.slice(3)
    return rest ? rest.slice(-1) : 'U'
  }
  return trimmed.slice(0, 1).toUpperCase()
}

const AVATAR_SIZE_CLS = {
  xs: 'size-4 text-[9px]',
  sm: 'size-5 text-[10px]',
  picker: 'size-5 text-[10px]',
  md: 'size-6 text-[11px]',
  lg: 'size-7 text-xs',
} as const

/** 统一用户头像组件（复用 shadcn Avatar，含真实头像与彩色首字母兜底） */
export function UserAvatar({
  user,
  size = 'sm',
  className,
}: {
  user: Pick<UserLite, 'userid' | 'nickname' | 'avatar'>
  size?: 'xs' | 'sm' | 'picker' | 'md' | 'lg'
  className?: string
}) {
  return (
    <Avatar
      size={
        size === 'lg'
          ? 'default'
          : size === 'picker'
            ? 'picker'
            : size === 'xs'
              ? 'xs'
              : 'sm'
      }
      className={cn('shrink-0', AVATAR_SIZE_CLS[size], className)}
    >
      {user.avatar ? (
        <AvatarImage
          src={user.avatar}
          alt={user.nickname}
          className="object-cover"
        />
      ) : null}
      <AvatarFallback
        className="font-semibold leading-none text-white"
        style={{ backgroundColor: pickAvatarColor(user.userid || user.nickname) }}
      >
        {initial(user.nickname)}
      </AvatarFallback>
    </Avatar>
  )
}

/**
 * 头像 + 昵称。在宿主环境里可点开用户卡片（资料、发消息）；
 * 不冒泡，放在可点的列表行里也不会触发行点击。
 */
export function UserChip({
  user,
  size = 'sm',
  clickable = true,
  className,
}: {
  user: UserLite
  size?: 'sm' | 'md' | 'lg'
  clickable?: boolean
  className?: string
}) {
  const card = useUserCard()
  const content = (
    <>
      <UserAvatar user={user} size={size} />
      <span className="truncate leading-snug">{user.nickname}</span>
    </>
  )
  if (!card || !clickable)
    return (
      <span
        className={cn(
          'inline-flex min-w-0 items-center gap-1.5 align-middle',
          className,
        )}
      >
        {content}
      </span>
    )
  return (
    <button
      type="button"
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        void openUserCard(user.userid)
      }}
      className={cn(
        'inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-md align-middle text-left outline-none hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring/50',
        className,
      )}
    >
      {content}
    </button>
  )
}
