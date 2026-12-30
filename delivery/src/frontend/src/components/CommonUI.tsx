import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ChevronRight, User, X } from 'lucide-react'
import { useBackLayer } from '@/lib/back-intercept'
import {
  getCachedUserProfile,
  openUserCardSafe,
  pickHostUsers,
  showToast,
  subscribeUserProfiles,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type { ConservationSummary, UserLite } from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

/** Optical-centered numeric badge per UI_GUIDELINES.md §1.3 */
export function CountBadge({
  count,
  tone = 'danger',
}: {
  count: number
  tone?: 'danger' | 'warning' | 'primary'
}) {
  if (!count || count <= 0) return null
  const cls =
    tone === 'danger'
      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
      : tone === 'warning'
        ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
        : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
  return (
    <span
      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${cls}`}
    >
      <span>{count > 99 ? '99+' : count}</span>
    </span>
  )
}

export function StatusPill({
  tone = 'neutral',
  children,
}: {
  tone?: 'primary' | 'warning' | 'danger' | 'info' | 'neutral'
  children: React.ReactNode
}) {
  const cls =
    tone === 'primary'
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
      className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${cls}`}
    >
      {children}
    </span>
  )
}

export function statusTone(
  status: string,
): 'primary' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (status) {
    case 'closed':
    case 'cleared':
    case 'delivered':
      return 'primary'
    case 'in_transit':
    case 'dispatched':
    case 'loaded':
    case 'arrived':
      return 'info'
    case 'partial':
    case 'pending_clearance':
    case 'redelivery':
      return 'warning'
    case 'failed':
      return 'danger'
    default:
      return 'neutral'
  }
}

export function ConservationStrip({
  summary,
  compact = false,
}: {
  summary: ConservationSummary
  compact?: boolean
}) {
  const { t } = useLocale()
  return (
    <div
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums ${
        compact ? '' : 'rounded-xl bg-[var(--block-2)] px-3 py-2'
      }`}
    >
      <span className="font-medium text-[var(--text)]">
        {t('consvDispatched')} {summary.dispatchedQty}
      </span>
      <span className="text-[var(--primary-text)]">
        {t('consvSigned')} {summary.signedQty}
      </span>
      <span className="text-[var(--info-text)]">
        {t('consvReturned')} {summary.returnedQty}
      </span>
      {summary.pendingReturnQty > 0 ? (
        <span className="font-medium text-[var(--warning-text)]">
          {t('consvPendingReturn')} {summary.pendingReturnQty}
        </span>
      ) : null}
      {summary.inTransitQty > 0 ? (
        <span className="text-[var(--text-2)]">
          {t('consvInTransit')} {summary.inTransitQty}
        </span>
      ) : null}
      {summary.pendingLossQty > 0 ? (
        <span className="font-medium text-[var(--danger-text)]">
          {t('consvPendingLoss')} {summary.pendingLossQty}
        </span>
      ) : null}
      {summary.settledLossQty > 0 ? (
        <span className="text-[var(--text-3)]">
          {t('consvSettledLoss')} {summary.settledLossQty}
        </span>
      ) : null}
    </div>
  )
}

/** 20x20 avatar aligned 0px with 16px input icons per UI_GUIDELINES.md §5.3 */
export function UserAvatar({
  userid,
  name,
  clickable = false,
}: {
  userid: number
  name: string
  clickable?: boolean
}) {
  const { L } = useLocale()
  const [, setTick] = useState(0)
  useEffect(() => subscribeUserProfiles(() => setTick((n) => n + 1)), [])
  const cached = userid > 0 ? getCachedUserProfile(userid) : undefined
  const avatar = cached?.avatar || ''
  const display =
    name ||
    cached?.nickname ||
    (userid > 0 ? L(`成员#${userid}`, `Member #${userid}`) : L('未分派', 'Unassigned'))
  const initial = display.slice(0, 1)

  const inner = (
    <span className="inline-flex items-center gap-1.5 min-w-0">
      {avatar ? (
        <img
          src={avatar}
          alt={display}
          className="size-5 shrink-0 rounded-full object-cover"
        />
      ) : (
        <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[10px] font-semibold text-[var(--primary-text)]">
          {initial}
        </span>
      )}
      <span className="truncate text-xs text-[var(--text)]">{display}</span>
    </span>
  )

  if (clickable && userid > 0) {
    return (
      <button
        type="button"
        onClick={() => void openUserCardSafe(userid)}
        className="inline-flex items-center hover:underline"
      >
        {inner}
      </button>
    )
  }
  return inner
}

/** Host user picker control with exact 20x20 avatar center alignment */
export function DriverPicker({
  userid,
  name,
  placeholder,
  onChange,
}: {
  userid: number
  name: string
  placeholder?: string
  onChange: (user: UserLite) => void
}) {
  const { L } = useLocale()
  const resolvedPlaceholder =
    placeholder ?? L('点击从组织架构选择司机', 'Select driver from directory')
  const [, setTick] = useState(0)
  useEffect(() => subscribeUserProfiles(() => setTick((n) => n + 1)), [])
  const cached = userid > 0 ? getCachedUserProfile(userid) : undefined
  const avatar = cached?.avatar || ''
  const hasSelected = userid > 0 && Boolean(name)

  async function handlePick() {
    const picked = await pickHostUsers({
      selected: userid > 0 ? [userid] : [],
      max: 1,
    })
    if (picked && picked.length > 0) {
      onChange(picked[0])
      return
    }
    if (picked === null) {
      await showToast(
        'info',
        L('请在 DooTask 客户端内选择司机', 'Please select a driver inside DooTask'),
      )
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handlePick()}
      className={`flex h-10 md:h-8 pointer-coarse:h-10 w-full min-w-0 items-center rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] text-left text-[16px] md:text-[13px] pointer-coarse:text-[16px] transition-colors hover:border-[var(--input-border-hover)] focus:border-[var(--input-border-focus)] focus:bg-[var(--block)] ${
        hasSelected ? 'pl-[10px] pr-3 gap-1.5' : 'px-3 gap-2'
      }`}
    >
      {hasSelected ? (
        avatar ? (
          <img
            src={avatar}
            alt={name}
            className="size-5 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[10px] font-semibold text-[var(--primary-text)]">
            {name.slice(0, 1)}
          </span>
        )
      ) : (
        <User className="size-4 shrink-0 text-[var(--text-3)]" />
      )}
      <span
        className={`min-w-0 flex-1 truncate ${
          hasSelected ? 'text-[var(--text)]' : 'text-[var(--text-3)]'
        }`}
      >
        {hasSelected ? name : resolvedPlaceholder}
      </span>
      <span className="shrink-0 text-xs font-medium whitespace-nowrap text-[var(--primary-text)]">
        {L('选择', 'Select')}
      </span>
    </button>
  )
}

/** Single-surface right drawer: left close button, capsule-aligned, exit-frozen content */
export function DrawerShell({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'md:w-[540px]',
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
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  if (!rendered) return null

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end"
      data-state={state}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="del-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <div
        className={`del-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] text-[var(--text)] ${widthClass}`}
        data-state={state}
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="del-drawer-header" data-slot="drawer-header">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] del-hover-fill"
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
          <div className="shrink-0 flex items-center justify-end gap-2 px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}

/** Centered modal constrained strictly within --overlay-top and --safe-area-bottom */
export function ModalShell({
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
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 180)
  useBackLayer(open, onClose)

  if (!rendered) return null

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
      data-state={state}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="del-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <div
        className={`del-modal-panel relative z-10 flex max-h-full w-full flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)] ${maxWidthClass}`}
        data-state={state}
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 px-5 pt-4 pb-3">
          <h3 className="truncate text-[15px] font-semibold text-[var(--text)]">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] del-hover-fill"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-2">
          {children}
        </div>
        {footer ? (
          <div className="flex shrink-0 items-center justify-end gap-2 px-5 pt-3 pb-4">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}

/** Borderless single-surface disclosure per UI_GUIDELINES.md §6.4 */
export function SimpleDisclosure({
  title,
  summaryRight,
  defaultOpen = false,
  children,
}: {
  title: string
  summaryRight?: React.ReactNode
  defaultOpen?: boolean
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="overflow-hidden rounded-xl bg-[var(--block-2)]">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`flex h-11 w-full items-center justify-between gap-2 px-4 text-left text-xs font-medium text-[var(--text)] transition-colors ${
          open
            ? 'bg-black/[0.025] dark:bg-white/[0.03] hover:bg-[var(--block-hover)]'
            : 'hover:bg-[var(--block-hover)]'
        }`}
      >
        <span className="inline-flex items-center gap-2 min-w-0">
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
          <div className="px-4 py-3">{children}</div>
        </div>
      </div>
    </div>
  )
}
