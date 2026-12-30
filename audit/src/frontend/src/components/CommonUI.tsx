import React, { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, X } from 'lucide-react'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useBackLayer } from '@/lib/back-intercept'
import type { I18nKey } from '@/lib/i18n'

export type PillTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info'

export function StatusPill({
  label,
  tone = 'neutral',
}: {
  label: string
  tone?: PillTone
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

export function statusTone(status: string): PillTone {
  switch (status) {
    case 'closed':
    case 'accepted':
    case 'verified':
    case 'released':
    case 'confirmed':
      return 'success'
    case 'fieldwork':
    case 'approved':
    case 'issued':
    case 'submitted':
    case 'reported':
      return 'info'
    case 'review':
    case 'followup':
    case 'remediating':
    case 'verification':
    case 'fact_check':
    case 'open':
      return 'warning'
    case 'aborted':
    case 'returned':
    case 'reopened':
    case 'disputed':
    case 'critical':
    case 'high':
      return 'danger'
    default:
      return 'neutral'
  }
}

export function statusI18nKey(status: string): I18nKey {
  switch (status) {
    case 'draft':
      return 'stDraft'
    case 'approved':
      return 'stApproved'
    case 'fieldwork':
      return 'stFieldwork'
    case 'review':
      return 'stReview'
    case 'reported':
      return 'stReported'
    case 'followup':
      return 'stFollowup'
    case 'closed':
      return 'stClosed'
    case 'aborted':
      return 'stAborted'
    case 'submitted':
      return 'stSubmitted'
    case 'accepted':
      return 'stAccepted'
    case 'returned':
      return 'stReturned'
    case 'open':
      return 'stOpen'
    case 'fact_check':
      return 'stFactCheck'
    case 'issued':
      return 'stIssued'
    case 'remediating':
      return 'stRemediating'
    case 'verification':
      return 'stVerification'
    case 'reopened':
      return 'stReopened'
    case 'verified':
      return 'stVerified'
    case 'cancelled':
      return 'stCancelled'
    default:
      return 'stDraft'
  }
}

export function severityTone(sev: string): PillTone {
  switch (sev) {
    case 'critical':
    case 'high':
      return 'danger'
    case 'medium':
      return 'warning'
    case 'low':
      return 'info'
    default:
      return 'neutral'
  }
}

export function severityI18nKey(sev: string): I18nKey {
  switch (sev) {
    case 'critical':
      return 'riskCritical'
    case 'high':
      return 'riskHigh'
    case 'medium':
      return 'riskMedium'
    default:
      return 'riskLow'
  }
}

export function formatMinorMoney(minor: number, currency = 'CNY'): string {
  const major = minor / 100
  return `${currency} ${major.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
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

export function FieldLabel({
  children,
  required,
}: {
  children: React.ReactNode
  required?: boolean
}) {
  return (
    <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
      {children}
      {required ? <span className="ml-0.5 text-[var(--danger-text)]">*</span> : null}
    </label>
  )
}

/**
 * Right-side slide-over drawer compliant with UI_GUIDELINES §3.2, §4.2, §4.3:
 * - Close button strictly on the left of title (ArrowLeft on mobile, X on desktop)
 * - Right side reserved for host capsule via holdDrawerCapsule()
 * - Single flat --block surface (never nested cards)
 * - Dual-effect useAnimatedPresence with exit content freeze
 */
export function RightDrawer({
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
        className="au-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className={`au-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] text-[var(--text)] ${widthClass}`}
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="au-drawer-header" data-slot="drawer-header">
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
