import React, { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, X } from 'lucide-react'
import SignaturePad from 'signature_pad'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useBackLayer } from '@/lib/back-intercept'

export function StatusPill({
  label,
  tone = 'neutral',
}: {
  label: string
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info'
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

export function bookingStatusTone(
  status: string,
  isOverdue = false,
): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  if (isOverdue) return 'danger'
  switch (status) {
    case 'reserved':
    case 'staging':
      return 'info'
    case 'checked_out':
    case 'partially_out':
      return 'success'
    case 'pending_approval':
    case 'partially_returned':
    case 'pending_inspect':
    case 'pending_settlement':
    case 'hold':
      return 'warning'
    case 'cancelled':
    case 'no_show':
      return 'danger'
    default:
      return 'neutral'
  }
}

export function unitStatusTone(
  status: string,
): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  switch (status) {
    case 'available':
      return 'success'
    case 'out':
      return 'info'
    case 'pending_inspect':
    case 'in_transit':
      return 'warning'
    case 'maintenance':
    case 'lost':
      return 'danger'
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

/**
 * Right-side slide-over drawer compliant with UI_GUIDELINES §3.2, §4.2, §4.3:
 * - Left-placed close button (ArrowLeft on mobile, X on desktop), 32x32 button / 16px icon
 * - Right side reserved for host capsule via holdDrawerCapsule()
 * - Flat --block surface (never nested cards)
 * - Dual-effect useAnimatedPresence with exit content retention
 */
export function RightDrawer({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'md:w-[560px]',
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
        className="rn-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className={`rn-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] text-[var(--text)] ${widthClass}`}
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="rn-drawer-header" data-slot="drawer-header">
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
        className="rn-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className={`rn-modal-panel relative z-10 flex max-h-full w-full flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)] ${maxWidthClass}`}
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

/**
 * HTML5 Canvas Signature Pad powered by signature_pad (PRD §20.5).
 */
export function SignatureBox({
  label,
  value,
  onChange,
  clearLabel = '清除重签',
}: {
  label: string
  value: string
  onChange: (dataUrl: string) => void
  clearLabel?: string
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const padRef = useRef<SignaturePad | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ratio = Math.max(window.devicePixelRatio || 1, 1)
    canvas.width = canvas.offsetWidth * ratio
    canvas.height = canvas.offsetHeight * ratio
    const ctx = canvas.getContext('2d')
    if (ctx) ctx.scale(ratio, ratio)

    const isDark = document.documentElement.classList.contains('dark')
    const pad = new SignaturePad(canvas, {
      penColor: isDark ? '#F2F2F2' : '#1F2329',
      minWidth: 1.2,
      maxWidth: 2.4,
    })
    pad.addEventListener('endStroke', () => {
      if (!pad.isEmpty()) {
        onChange(pad.toDataURL('image/png'))
      }
    })
    padRef.current = pad
    return () => {
      pad.off()
      padRef.current = null
    }
  }, [])

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-[var(--text-2)]">{label}</span>
        <button
          type="button"
          onClick={() => {
            padRef.current?.clear()
            onChange('')
          }}
          className="text-xs text-[var(--text-3)] hover:text-[var(--text)]"
        >
          {clearLabel}
        </button>
      </div>
      <div className="relative h-24 w-full overflow-hidden rounded-xl bg-[var(--fill)] select-none">
        <canvas ref={canvasRef} className="h-full w-full touch-none" />
        {!value ? (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-[var(--text-4)]">
            请在此手写签名
          </span>
        ) : null}
      </div>
    </div>
  )
}
