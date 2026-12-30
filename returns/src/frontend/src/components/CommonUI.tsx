import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ChevronRight, User, Users, X } from 'lucide-react'
import QRCode from 'qrcode'
import { useBackLayer } from '@/lib/back-intercept'
import {
  getCachedUserProfile,
  openUserCardSafe,
  pickHostUsers,
  requestUserProfileAvatar,
  showToast,
  subscribeUserProfiles,
  useHost,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

const AVATAR_PALETTE = [
  '#4F86F7',
  '#84C56A',
  '#F5A524',
  '#A855F7',
  '#EC4899',
  '#14B8A6',
]

export function UserAvatar({
  userid,
  name,
  size = 20,
  clickable = false,
}: {
  userid: number
  name: string
  size?: number
  clickable?: boolean
}) {
  const [, setTick] = useState(0)
  useEffect(() => {
    requestUserProfileAvatar(userid)
    return subscribeUserProfiles(() => setTick((t) => t + 1))
  }, [userid])

  const cached = getCachedUserProfile(userid)
  const avatar = cached?.avatar || ''
  const display = name || cached?.nickname || `#${userid}`
  const initial = (display.trim()[0] || '?').toUpperCase()
  const bg = AVATAR_PALETTE[Math.abs(userid || 0) % AVATAR_PALETTE.length]

  const node = avatar ? (
    <img
      src={avatar}
      alt={display}
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white select-none"
      style={{
        width: size,
        height: size,
        backgroundColor: bg,
        fontSize: Math.max(10, Math.round(size * 0.5)),
        lineHeight: 1,
      }}
    >
      {initial}
    </span>
  )

  if (!clickable || !userid) return node
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        void openUserCardSafe(userid)
      }}
      className="inline-flex items-center gap-1.5 rounded-full hover:opacity-85 transition-opacity"
    >
      {node}
      <span className="truncate text-[var(--text)]">{display}</span>
    </button>
  )
}

/**
 * 20x20 avatar UserPicker aligned 0px center with adjacent 16px icon inputs:
 * - Selected: pl-[10px] + size-5 (20px) + gap-1.5 (6px) => center 20px, text start 36px
 * - Unselected: px-3 (12px) + size-4 (16px) + gap-2 (8px) => center 20px, text start 36px
 */
export function UserPicker({
  userid,
  name,
  placeholder,
  onChange,
  disabled = false,
}: {
  userid: number
  name: string
  placeholder?: string
  onChange: (next: { userid: number; name: string }) => void
  disabled?: boolean
}) {
  const { hosted } = useHost()
  const { locale } = useLocale()
  const hasSelected = userid > 0 || name.trim() !== ''

  async function handlePick() {
    if (disabled) return
    if (hosted) {
      const picked = await pickHostUsers({
        selected: userid > 0 ? [userid] : [],
        max: 1,
      })
      if (picked && picked.length > 0) {
        onChange({ userid: picked[0].userid, name: picked[0].nickname })
      } else if (picked && picked.length === 0) {
        onChange({ userid: 0, name: '' })
      }
      return
    }
    await showToast(
      'info',
      locale === 'zh'
        ? '请在 DooTask 客户端内选择成员'
        : 'Please select a member inside DooTask',
    )
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => void handlePick()}
      className={`inline-flex h-10 md:h-8 pointer-coarse:h-10 w-full min-w-0 items-center justify-between rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill)] text-[16px] md:text-[13px] pointer-coarse:text-[16px] text-left outline-none transition-colors border-[1.5px] border-transparent hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)] disabled:opacity-50 ${
        hasSelected ? 'pl-[10px] pr-3 gap-1.5' : 'px-3 gap-2'
      }`}
    >
      <span
        className={`flex min-w-0 flex-1 items-center ${
          hasSelected ? 'gap-1.5' : 'gap-2'
        }`}
      >
        {hasSelected ? (
          <UserAvatar userid={userid} name={name} size={20} />
        ) : (
          <User className="size-4 shrink-0 text-[var(--text-3)]" />
        )}
        <span
          className={`truncate ${
            hasSelected ? 'text-[var(--text)]' : 'text-[var(--text-3)]'
          }`}
        >
          {hasSelected
            ? name || `#${userid}`
            : placeholder || (locale === 'zh' ? '选择成员' : 'Select member')}
        </span>
      </span>
      <Users className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
    </button>
  )
}

/**
 * Standard Right-Slide Drawer strictly compliant with UI_GUIDELINES.md §3 & §4:
 * - Close button strictly on LEFT of title (ArrowLeft <768 / X >=768, 32x32 button, 16px icon)
 * - Right side reserved for host capsule via holdDrawerCapsule()
 * - Single --block surface (no nested cards), sticky footer with --safe-area-bottom
 */
export function DrawerShell({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'md:w-[580px]',
  footer,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  widthClass?: string
  footer?: React.ReactNode
  children: React.ReactNode
}) {
  const { rendered, state } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  if (!rendered) return null

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        data-state={state}
        onClick={onClose}
        className="rma-backdrop fixed inset-0 bg-[var(--mask)]"
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-modal="true"
        data-state={state}
        className={`rma-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] text-[var(--text)] ${widthClass}`}
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="rma-drawer-header" data-slot="drawer-header">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] rma-hover-fill hover:text-[var(--text)] transition-colors"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold leading-tight text-[var(--text)]">
              {title}
            </h2>
            {subtitle ? (
              <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                {subtitle}
              </p>
            ) : null}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          {children}
        </div>

        {footer ? (
          <div
            className="shrink-0 flex items-center justify-end gap-2 px-4 pt-3 md:px-5"
            style={{
              paddingBottom: 'calc(20px + var(--safe-area-bottom, 0px))',
              borderTop: '1px solid var(--separator)',
            }}
          >
            {footer}
          </div>
        ) : null}
      </aside>
    </div>,
    document.body,
  )
}

/**
 * Centered modal strictly respecting --overlay-top and --safe-area-bottom (UI_GUIDELINES.md §3.4).
 */
export function CenterModal({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'max-w-lg',
  footer,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  maxWidthClass?: string
  footer?: React.ReactNode
  children: React.ReactNode
}) {
  const { rendered, state } = useAnimatedPresence(open, 170)
  useBackLayer(open, onClose)

  if (!rendered) return null

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(var(--overlay-top,0px)+12px)] pb-[calc(var(--safe-area-bottom,0px)+12px)]">
      <div
        data-state={state}
        onClick={onClose}
        className="rma-backdrop fixed inset-0 bg-[var(--mask)]"
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className={`rma-modal-panel relative z-10 flex max-h-full w-full ${maxWidthClass} flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)]`}
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 px-5 pt-4 pb-3">
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {title}
            </h3>
            {subtitle ? (
              <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                {subtitle}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] rma-hover-fill hover:text-[var(--text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4">
          {children}
        </div>
        {footer ? (
          <div
            className="flex shrink-0 items-center justify-end gap-2 px-5 py-3"
            style={{ borderTop: '1px solid var(--separator)' }}
          >
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}

export function StatusPill({
  tone,
  children,
}: {
  tone: 'primary' | 'warning' | 'danger' | 'info' | 'neutral'
  children: React.ReactNode
}) {
  const styles: Record<typeof tone, string> = {
    primary: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    warning: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    danger: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    info: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    neutral: 'bg-[var(--fill)] text-[var(--text-2)]',
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-4 ${styles[tone]}`}
    >
      {children}
    </span>
  )
}

export function CountBadge({ count }: { count: number }) {
  if (count <= 0) return null
  return (
    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
      <span>{count > 99 ? '99+' : count}</span>
    </span>
  )
}

export function DisclosureCard({
  title,
  summaryRight,
  children,
  defaultOpen = false,
}: {
  title: string
  summaryRight?: React.ReactNode
  children: React.ReactNode
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="overflow-hidden rounded-xl bg-[var(--block-2)]">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`flex h-11 w-full items-center justify-between gap-2 px-4 text-left text-xs font-medium text-[var(--text-2)] transition-colors ${
          open
            ? 'bg-black/[0.025] dark:bg-white/[0.03] hover:bg-[var(--block-hover)]'
            : 'hover:bg-[var(--block-hover)]'
        }`}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <ChevronRight
            className={`h-4 w-4 shrink-0 text-[var(--text-3)] transition-transform duration-200 ${
              open ? 'rotate-90' : ''
            }`}
          />
          <span className="truncate">{title}</span>
        </span>
        {summaryRight ? <span className="shrink-0">{summaryRight}</span> : null}
      </button>
      <div
        className="grid transition-[grid-template-rows] duration-200"
        style={{ gridTemplateRows: open ? '1fr' : '0fr' }}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="px-4 py-3.5 text-xs text-[var(--text-2)]">
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}

export function QrCodeCanvas({
  value,
  size = 160,
}: {
  value: string
  size?: number
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    const el = canvasRef.current
    if (!el || !value) return
    void QRCode.toCanvas(el, value, {
      width: size,
      margin: 1,
      color: { dark: '#1F2329', light: '#FFFFFF' },
    }).catch(() => {})
  }, [value, size])

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      className="rounded-xl bg-white p-2"
      style={{ width: size, height: size }}
    />
  )
}
