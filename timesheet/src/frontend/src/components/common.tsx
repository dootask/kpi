import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, Check, ChevronDown, X } from 'lucide-react'
import { Popover, Select } from 'radix-ui'
import { useBackLayer } from '@/lib/back-intercept'
import {
  fetchDooTaskUsersBasic,
  getCachedUserProfile,
  openUserCardSafe,
} from '@/lib/dootask'
import {
  holdDrawerCapsule,
  overlayCollisionPadding,
} from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { TimesheetStatus, WorkloadStatus } from '@/lib/types'

const EMPTY_SENTINEL = '__ts_empty__'

const AVATAR_TONES = [
  'bg-primary-soft text-primary-text',
  'bg-info-soft text-info-text',
  'bg-warning-soft text-warning-text',
  'bg-danger-soft text-danger-text',
  'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  'bg-violet-500/15 text-violet-700 dark:text-violet-300',
]

function isPlaceholderUserName(name: string, userid: number): boolean {
  const trimmed = name.trim()
  return !trimmed || trimmed === `#${userid}` || trimmed === `用户#${userid}`
}

export function useResolvedUserProfile(
  userid: number,
  name?: string,
  avatar?: string,
): { name: string; avatar: string } {
  const cached = userid > 0 ? getCachedUserProfile(userid) : undefined
  const initialName =
    (name && !isPlaceholderUserName(name, userid) ? name : cached?.nickname) ||
    name ||
    (userid > 0 ? `#${userid}` : '')
  const initialAvatar = (avatar || cached?.userimg || '').trim()

  const [resolved, setResolved] = useState<{ name: string; avatar: string }>({
    name: initialName,
    avatar: initialAvatar,
  })

  useEffect(() => {
    const c = userid > 0 ? getCachedUserProfile(userid) : undefined
    const nextName =
      (name && !isPlaceholderUserName(name, userid) ? name : c?.nickname) ||
      name ||
      (userid > 0 ? `#${userid}` : '')
    const nextAvatar = (avatar || c?.userimg || '').trim()
    setResolved({ name: nextName, avatar: nextAvatar })

    const needsLookup =
      userid > 0 &&
      (!nextAvatar || isPlaceholderUserName(nextName, userid))
    if (!needsLookup) return

    let cancelled = false
    void fetchDooTaskUsersBasic([userid]).then((map) => {
      if (cancelled) return
      const fetched = map.get(userid)
      if (!fetched) return
      setResolved((prev) => ({
        name:
          fetched.nickname && isPlaceholderUserName(prev.name, userid)
            ? fetched.nickname
            : prev.name || fetched.nickname,
        avatar: prev.avatar || fetched.userimg,
      }))
    })
    return () => {
      cancelled = true
    }
  }, [userid, name, avatar])

  return resolved
}

export function UserAvatarCircle({
  userid,
  name,
  avatar,
  size = 'md',
}: {
  userid: number
  name: string
  avatar?: string
  size?: 'xs' | 'sm' | 'md'
}) {
  const resolved = useResolvedUserProfile(userid, name, avatar)
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    setImgFailed(false)
  }, [resolved.avatar])

  const dim =
    size === 'xs'
      ? 'h-5 w-5 text-[10px]'
      : size === 'sm'
        ? 'h-6 w-6 text-[11px]'
        : 'h-8 w-8 text-xs'
  const displayName = resolved.name || `#${userid}`
  const initial = displayName.replace(/^#/, '').trim().slice(0, 1).toUpperCase() || '?'
  const tone = AVATAR_TONES[Math.abs(userid || 0) % AVATAR_TONES.length]

  if (resolved.avatar && !imgFailed) {
    return (
      <img
        src={resolved.avatar}
        alt={displayName}
        onError={() => setImgFailed(true)}
        className={`${dim} shrink-0 rounded-full bg-fill object-cover`}
      />
    )
  }

  return (
    <span
      className={`${dim} inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${tone}`}
    >
      {initial}
    </span>
  )
}

export function UserAvatarBadge({
  userid,
  name,
  avatar,
  size = 'md',
}: {
  userid: number
  name: string
  avatar?: string
  size?: 'sm' | 'md'
}) {
  const resolved = useResolvedUserProfile(userid, name, avatar)
  const displayName = resolved.name || `#${userid}`

  return (
    <button
      type="button"
      onClick={() => void openUserCardSafe(userid)}
      className="inline-flex min-w-0 items-center gap-2 rounded-lg py-0.5 pr-1.5 text-left transition-colors ts-hover-fill"
      title={displayName}
    >
      <UserAvatarCircle
        userid={userid}
        name={displayName}
        avatar={resolved.avatar}
        size={size}
      />
      <span className="truncate text-sm font-medium text-foreground">
        {displayName}
      </span>
    </button>
  )
}

/** 截断标题：点击可弹出气泡查看完整文案 */
export function TruncatedTitle({
  text,
  className = '',
}: {
  text: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          className={`block max-w-full truncate text-left ${className}`}
          title={text}
        >
          {text}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={6}
          collisionPadding={overlayCollisionPadding()}
          className="z-[80] max-w-[280px] rounded-xl bg-overlay px-3 py-2 text-xs leading-relaxed text-foreground shadow-[var(--overlay-shadow)]"
        >
          {text}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

export interface SelectOption {
  value: string
  label: string
}

/** Radix Select 封装：EMPTY_SENTINEL 防空串报错，自动避让胶囊与安全区 */
export function AppSelect({
  value,
  onValueChange,
  options,
  placeholder,
  disabled,
  className = '',
}: {
  value: string
  onValueChange: (val: string) => void
  options: Array<SelectOption>
  placeholder?: string
  disabled?: boolean
  className?: string
}) {
  const hasEmptyOption = options.some((opt) => opt.value === '')
  const safeValue = value === '' ? (hasEmptyOption ? EMPTY_SENTINEL : '') : value
  const selectedLabel = options.find((o) => o.value === value)?.label
  return (
    <Select.Root
      value={safeValue}
      onValueChange={(next) =>
        onValueChange(next === EMPTY_SENTINEL ? '' : next)
      }
      disabled={disabled}
    >
      <Select.Trigger
        title={selectedLabel || placeholder}
        className={`ts-input flex w-full min-w-0 items-center justify-between gap-2 overflow-hidden whitespace-nowrap text-left data-[placeholder]:text-text-3 disabled:opacity-50 ${className}`}
      >
        <span className="min-w-0 flex-1 truncate whitespace-nowrap">
          <Select.Value placeholder={placeholder} />
        </span>
        <Select.Icon className="shrink-0 text-text-3">
          <ChevronDown className="h-4 w-4" />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          position="popper"
          sideOffset={4}
          collisionPadding={overlayCollisionPadding()}
          className="z-[80] max-h-[260px] min-w-[var(--radix-select-trigger-width)] max-w-[320px] overflow-hidden rounded-xl bg-overlay p-1 text-foreground shadow-[var(--overlay-shadow)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 duration-150"
        >
          <Select.Viewport className="max-h-[250px] overflow-y-auto">
            {options.map((opt) => {
              const itemVal = opt.value === '' ? EMPTY_SENTINEL : opt.value
              return (
                <Select.Item
                  key={itemVal}
                  value={itemVal}
                  className="relative flex cursor-pointer select-none items-center rounded-lg py-2 pl-8 pr-3 text-sm outline-none data-[highlighted]:bg-fill-hover data-[state=checked]:font-medium data-[state=checked]:text-primary-text"
                >
                  <Select.ItemIndicator className="absolute left-2.5 inline-flex items-center">
                    <Check className="h-3.5 w-3.5 text-primary-text" />
                  </Select.ItemIndicator>
                  <Select.ItemText>{opt.label}</Select.ItemText>
                </Select.Item>
              )
            })}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  )
}

/**
 * 居中弹窗：平滑进出场动效 + 退场内容冻结（关闭瞬间不闪空），严格避让胶囊与安全区。
 */
export function AppDialog({
  open,
  onOpenChange,
  title,
  children,
  footer,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  children: React.ReactNode
  footer?: React.ReactNode
}) {
  const { mounted, state } = useAnimatedPresence(open, 170)
  const frozenRef = useRef<{
    title: string
    children: React.ReactNode
    footer?: React.ReactNode
  }>({ title, children, footer })

  if (open) {
    frozenRef.current = { title, children, footer }
  }

  useBackLayer(open, () => onOpenChange(false))

  if (!mounted) return null

  const display = frozenRef.current

  const dialogNode = (
    <div
      className="ts-modal-backdrop"
      data-state={state}
      onClick={() => onOpenChange(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="ts-modal-panel"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-separator px-4 py-3">
          <button
            type="button"
            aria-label="Close"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-fill text-text-2 transition-colors ts-hover-fill"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold">
            {display.title}
          </h2>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
          {display.children}
        </div>
        {display.footer ? (
          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-separator px-4 py-3">
            {display.footer}
          </div>
        ) : null}
      </div>
    </div>
  )

  return typeof document !== 'undefined'
    ? createPortal(dialogNode, document.body)
    : dialogNode
}

/**
 * 右侧滑出抽屉：单一 --block 表面、关闭按钮左置、动态联动宿主胶囊、退场内容冻结、吸底 Footer。
 */
export function AppDrawer({
  open,
  onOpenChange,
  title,
  subtitle,
  widthClass = 'md:w-[520px]',
  children,
  footer,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  subtitle?: string
  widthClass?: string
  children: React.ReactNode
  footer?: React.ReactNode
}) {
  const { mounted, state } = useAnimatedPresence(open, 200)
  const frozenRef = useRef<{
    title: string
    subtitle?: string
    children: React.ReactNode
    footer?: React.ReactNode
  }>({ title, subtitle, children, footer })

  if (open) {
    frozenRef.current = { title, subtitle, children, footer }
  }

  useBackLayer(open, () => onOpenChange(false))

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  if (!mounted) return null

  const display = frozenRef.current

  const drawerNode = (
    <div
      className="ts-drawer-backdrop"
      data-state={state}
      onClick={() => onOpenChange(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className={`ts-drawer-panel fixed inset-y-0 right-0 flex w-full flex-col bg-block text-foreground shadow-[var(--drawer-shadow)] ${widthClass}`}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="ts-drawer-header border-b border-separator">
          <button
            type="button"
            aria-label="Close"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-fill text-text-2 transition-colors ts-hover-fill"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold">
              {display.title}
            </h2>
            {display.subtitle ? (
              <p className="truncate text-xs text-text-3">{display.subtitle}</p>
            ) : null}
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          {display.children}
        </div>
        {display.footer ? (
          <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-separator px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
            {display.footer}
          </footer>
        ) : null}
      </div>
    </div>
  )

  return typeof document !== 'undefined'
    ? createPortal(drawerNode, document.body)
    : drawerNode
}

export function TimesheetStatusBadge({ status }: { status: TimesheetStatus }) {
  const { t } = useLocale()
  const styles: Record<TimesheetStatus, string> = {
    draft: 'bg-fill text-text-2',
    submitted: 'bg-info-soft text-info-text',
    approved: 'bg-primary-soft text-primary-text',
    rejected: 'bg-danger-soft text-danger-text',
  }
  const labels: Record<TimesheetStatus, string> = {
    draft: t('statusDraft'),
    submitted: t('statusSubmitted'),
    approved: t('statusApproved'),
    rejected: t('statusRejected'),
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      {labels[status]}
    </span>
  )
}

export function WorkloadStatusBadge({ status }: { status: WorkloadStatus }) {
  const { t } = useLocale()
  const styles: Record<WorkloadStatus, string> = {
    low: 'bg-fill text-text-2',
    normal: 'bg-primary-soft text-primary-text',
    saturated: 'bg-warning-soft text-warning-text',
    overloaded: 'bg-danger-soft text-danger-text',
  }
  const labels: Record<WorkloadStatus, string> = {
    low: t('workloadLow'),
    normal: t('workloadNormal'),
    saturated: t('workloadSaturated'),
    overloaded: t('workloadOverloaded'),
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      {labels[status]}
    </span>
  )
}

/** 校验失败平滑滚到第一条报错项，仅桌面非触屏端自动 focus */
export function focusFirstError(element: HTMLElement | null): void {
  if (!element) return
  element.scrollIntoView({ behavior: 'smooth', block: 'center' })
  if (
    typeof window !== 'undefined' &&
    !window.matchMedia('(pointer: coarse)').matches
  ) {
    element.focus({ preventScroll: true })
  }
}
