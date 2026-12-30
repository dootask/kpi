import { useEffect, useState } from 'react'
import {
  Calendar,
  CheckSquare,
  ChevronDownCircle,
  Hash,
  Image as ImageIcon,
  Link2,
  ListChecks,
  Sigma,
  Tags,
  Type,
  UserRound,
} from 'lucide-react'
import {
  fetchDooTaskUserProfile,
  openDooTaskTask,
  openUserCardSafe,
} from '@/lib/dootask'
import { getOptionColorStyle } from '@/lib/format'
import type { FieldType, MemberRef, OptionColor, TaskRef } from '@/lib/types'

export function FieldTypeIcon({
  type,
  className = 'h-3.5 w-3.5',
}: {
  type: FieldType
  className?: string
}) {
  switch (type) {
    case 'number':
      return <Hash className={className} />
    case 'select':
      return <ChevronDownCircle className={className} />
    case 'multi_select':
      return <Tags className={className} />
    case 'date':
      return <Calendar className={className} />
    case 'checkbox':
      return <CheckSquare className={className} />
    case 'member':
      return <UserRound className={className} />
    case 'url':
      return <Link2 className={className} />
    case 'task':
      return <ListChecks className={className} />
    case 'formula':
      return <Sigma className={className} />
    case 'image':
      return <ImageIcon className={className} />
    default:
      return <Type className={className} />
  }
}

export function OptionPill({
  label,
  color,
  size = 'sm',
}: {
  label: string
  color?: OptionColor
  size?: 'xs' | 'sm'
}) {
  const palette = getOptionColorStyle(color)
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full font-medium leading-none ${
        size === 'xs' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
      }`}
      style={{ backgroundColor: palette.bg, color: palette.text }}
    >
      <span
        className="h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: palette.dot }}
      />
      <span className="truncate">{label}</span>
    </span>
  )
}

export function MemberChip({
  member,
  compact = false,
}: {
  member: MemberRef
  compact?: boolean
}) {
  const [hydratedImg, setHydratedImg] = useState<string | undefined>(
    member.userimg,
  )
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    setHydratedImg(member.userimg)
    setImgFailed(false)
    if (member.userimg || !member.userid || member.userid <= 0) return
    let cancelled = false
    void fetchDooTaskUserProfile(member.userid).then((profile) => {
      if (!cancelled && profile?.userimg) {
        setHydratedImg(profile.userimg)
      }
    })
    return () => {
      cancelled = true
    }
  }, [member.userid, member.userimg])

  const initial = (member.nickname || '?').slice(0, 1).toUpperCase()
  const showAvatar = Boolean(hydratedImg) && !imgFailed

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        void openUserCardSafe(member.userid)
      }}
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full bg-[var(--fill)] text-[var(--text)] transition hover:bg-[var(--fill-hover)] ${
        compact ? 'py-0.5 pl-0.5 pr-2 text-[11px]' : 'py-0.5 pl-0.5 pr-2.5 text-xs'
      }`}
      title={member.nickname}
    >
      {showAvatar ? (
        <img
          src={hydratedImg}
          alt={member.nickname}
          onError={() => setImgFailed(true)}
          className="h-5 w-5 shrink-0 rounded-full object-cover"
        />
      ) : (
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[10px] font-semibold text-[var(--primary-text)]">
          {initial}
        </span>
      )}
      <span className="truncate">{member.nickname}</span>
    </button>
  )
}

export function TaskBadge({ task }: { task: TaskRef }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        void openDooTaskTask(task.id)
      }}
      className="inline-flex max-w-full items-center gap-1 rounded-md bg-[var(--info-soft)] px-2 py-0.5 text-xs font-medium text-[var(--info-text)] transition hover:opacity-85"
      title={`#${task.id} ${task.name}`}
    >
      <ListChecks className="h-3 w-3 shrink-0" />
      <span className="truncate">
        #{task.id} {task.name}
      </span>
    </button>
  )
}
