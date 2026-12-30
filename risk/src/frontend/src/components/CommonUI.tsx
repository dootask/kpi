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
    case 'monitoring':
    case 'approved':
    case 'passed':
    case 'verified':
    case 'published':
    case 'closed':
    case 'effective':
      return 'success'
    case 'active':
    case 'submitted':
    case 'acknowledged':
      return 'info'
    case 'pending':
    case 'open':
    case 'proposed':
    case 'expired':
    case 'medium':
      return 'warning'
    case 'failed':
    case 'returned':
    case 'rejected':
    case 'revoked':
    case 'ineffective':
    case 'high':
    case 'critical':
      return 'danger'
    default:
      return 'neutral'
  }
}

export function statusI18nKey(status: string): I18nKey {
  switch (status) {
    case 'draft':
      return 'stDraft'
    case 'active':
      return 'stActive'
    case 'monitoring':
      return 'stMonitoring'
    case 'closed':
      return 'stClosed'
    case 'merged':
      return 'stMerged'
    case 'submitted':
      return 'stSubmitted'
    case 'approved':
      return 'stApproved'
    case 'returned':
      return 'stReturned'
    case 'pending':
      return 'stPending'
    case 'passed':
      return 'stPassed'
    case 'failed':
      return 'stFailed'
    case 'open':
      return 'stOpen'
    case 'verified':
      return 'stVerified'
    case 'proposed':
      return 'stProposed'
    case 'rejected':
      return 'stRejected'
    case 'expired':
      return 'stExpired'
    case 'revoked':
      return 'stRevoked'
    case 'published':
      return 'stPublished'
    case 'superseded':
      return 'stSuperseded'
    case 'acknowledged':
      return 'stAcknowledged'
    default:
      return 'stDraft'
  }
}

export function bandTone(band: string): PillTone {
  switch (band) {
    case 'critical':
    case 'high':
      return 'danger'
    case 'medium':
      return 'warning'
    case 'low':
      return 'success'
    default:
      return 'neutral'
  }
}

export function bandI18nKey(band: string): I18nKey {
  switch (band) {
    case 'critical':
      return 'bandCritical'
    case 'high':
      return 'bandHigh'
    case 'medium':
      return 'bandMedium'
    case 'low':
      return 'bandLow'
    default:
      return 'bandUnassessed'
  }
}

export function categoryI18nKey(cat: string): I18nKey {
  switch (cat) {
    case 'supply_chain':
      return 'catSupplyChain'
    case 'operational':
      return 'catOperational'
    case 'compliance':
      return 'catCompliance'
    case 'financial':
      return 'catFinancial'
    case 'strategic':
      return 'catStrategic'
    case 'safety':
      return 'catSafety'
    default:
      return 'catSupplyChain'
  }
}

export function formatScaled(val: number | null, unit = '%'): string {
  if (val === null || val === undefined) return '—'
  const num = val / 100
  return `${num.toFixed(num % 1 === 0 ? 0 : 2)}${unit}`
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
      {required ? (
        <span className="ml-0.5 text-[var(--danger-text)]">*</span>
      ) : null}
    </label>
  )
}

/**
 * Right-side slide-over drawer compliant with UI_GUIDELINES §3.2, §4.2, §4.3:
 * - Close button strictly on the left of title (ArrowLeft mobile, X desktop)
 * - Right side reserved for host capsule via holdDrawerCapsule()
 * - Single flat --block surface (no nested cards)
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
        className="rk-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className={`rk-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] text-[var(--text)] ${widthClass}`}
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="rk-drawer-header" data-slot="drawer-header">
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
