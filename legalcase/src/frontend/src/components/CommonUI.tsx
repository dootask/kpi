import React, { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, X } from 'lucide-react'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useBackLayer } from '@/lib/back-intercept'

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info'

export function StatusPill({
  label,
  tone = 'neutral',
}: {
  label: string
  tone?: Tone
}) {
  const cls =
    tone === 'success'
      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
      : tone === 'warning'
        ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
        : tone === 'danger'
          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
          : tone === 'info'
            ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
            : 'bg-[var(--fill)] text-[var(--text-2)]'
  return (
    <span
      className={`inline-flex h-5 items-center whitespace-nowrap rounded-full px-2 text-[11px] font-medium leading-none ${cls}`}
    >
      {label}
    </span>
  )
}

export function CountBadge({
  count,
  tone = 'neutral',
}: {
  count: number
  tone?: 'neutral' | 'danger' | 'primary'
}) {
  if (count <= 0) return null
  const cls =
    tone === 'danger'
      ? 'bg-[var(--danger)] text-white'
      : tone === 'primary'
        ? 'bg-[var(--brand)] text-white'
        : 'bg-[var(--fill-button)] text-[var(--text-2)]'
  return (
    <span
      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${cls}`}
    >
      <span>{count > 99 ? '99+' : count}</span>
    </span>
  )
}

export function caseStatusTone(status: string): Tone {
  switch (status) {
    case 'active':
    case 'opened':
      return 'success'
    case 'conflict_hold':
      return 'danger'
    case 'pending_close':
    case 'stayed':
    case 'reopened':
      return 'warning'
    case 'intake':
      return 'info'
    default:
      return 'neutral'
  }
}

export function deadlineStatusTone(status: string): Tone {
  switch (status) {
    case 'completed':
      return 'success'
    case 'overdue':
    case 'escalated':
      return 'danger'
    case 'paused':
      return 'warning'
    case 'pending':
      return 'info'
    default:
      return 'neutral'
  }
}

export function privilegeTone(level: string): Tone {
  switch (level) {
    case 'attorney_client':
      return 'danger'
    case 'work_product':
      return 'warning'
    case 'confidential':
      return 'info'
    default:
      return 'neutral'
  }
}

export function PrimaryButton({
  children,
  onClick,
  disabled,
  type = 'button',
  className = '',
  size = 'md',
}: {
  children: React.ReactNode
  onClick?: () => void
  disabled?: boolean
  type?: 'button' | 'submit'
  className?: string
  size?: 'sm' | 'md'
}) {
  const h =
    size === 'sm'
      ? 'h-7 px-2.5 text-xs rounded-[6px]'
      : 'h-10 md:h-8 pointer-coarse:h-10 px-3.5 text-[13px] rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px]'
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 font-medium whitespace-nowrap select-none bg-[var(--brand)] text-white hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] disabled:opacity-50 transition-colors ${h} ${className}`}
    >
      {children}
    </button>
  )
}

export function SecondaryButton({
  children,
  onClick,
  disabled,
  type = 'button',
  className = '',
  danger = false,
  size = 'md',
}: {
  children: React.ReactNode
  onClick?: () => void
  disabled?: boolean
  type?: 'button' | 'submit'
  className?: string
  danger?: boolean
  size?: 'sm' | 'md'
}) {
  const h =
    size === 'sm'
      ? 'h-7 px-2.5 text-xs rounded-[6px]'
      : 'h-10 md:h-8 pointer-coarse:h-10 px-3 text-[13px] rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px]'
  const tone = danger
    ? 'bg-[var(--danger-soft)] text-[var(--danger-text)] hover:opacity-90'
    : 'bg-[var(--fill-button)] text-[var(--text)] hover:bg-[var(--fill-button-hover)]'
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 font-medium whitespace-nowrap select-none disabled:opacity-50 transition-colors ${h} ${tone} ${className}`}
    >
      {children}
    </button>
  )
}

export function AppLogoMark({ size = 28 }: { size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-[8px] select-none"
      style={{ width: size, height: size, backgroundColor: '#2B4C7E' }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 128 128"
        width={Math.round(size * 0.72)}
        height={Math.round(size * 0.72)}
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M64 20v84" />
        <path d="M38 104h52" />
        <path d="M26 40h76" />
        <path d="M32 40L20 68h24z" />
        <path d="M96 40L84 68h24z" />
        <path d="M20 68a12 12 0 0 0 24 0" />
        <path d="M84 68a12 12 0 0 0 24 0" />
      </svg>
    </span>
  )
}

/**
 * Right-side slide-over drawer compliant with UI_GUIDELINES §3.2, §4.2, §4.3:
 * - Left-placed close button (ArrowLeft mobile / X desktop), 32x32 button / 16px icon
 * - Right side reserved for host capsule via holdDrawerCapsule()
 * - Flat --block surface (no nested cards)
 * - Dual-effect useAnimatedPresence with exit content retention
 */
export function RightDrawer({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'md:w-[680px]',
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
        className="lc-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className={`lc-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] text-[var(--text)] ${widthClass}`}
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="lc-drawer-header" data-slot="drawer-header">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)] hover:text-[var(--text)] transition-colors"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold leading-snug text-[var(--text)]">
              {title}
            </h2>
            {subtitle ? (
              <p className="truncate text-xs text-[var(--text-3)]">{subtitle}</p>
            ) : null}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          {children}
        </div>
        {footer ? (
          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}

/**
 * Centered modal respecting --overlay-top and --safe-area-bottom (UI_GUIDELINES §3.4).
 */
export function CenterModal({
  open,
  onClose,
  title,
  maxWidthClass = 'max-w-lg',
  footer,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  maxWidthClass?: string
  footer?: React.ReactNode
  children: React.ReactNode
}) {
  const { rendered, state } = useAnimatedPresence(open, 180)
  useBackLayer(open, onClose)

  if (!rendered) return null

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
      <div
        className="lc-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className={`lc-modal-panel relative z-10 flex max-h-full w-full flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)] ${maxWidthClass}`}
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 px-5 pt-4 pb-3">
          <h3 className="truncate text-[15px] font-semibold">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-2">
          {children}
        </div>
        {footer ? (
          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-5 py-3">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}
