import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, Delete, X } from 'lucide-react'
import { useBackLayer } from '@/lib/back-intercept'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { statusLabel, useLocale } from '@/lib/i18n'
import type { Operation } from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

export function ShopfloorLogo({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      className="shrink-0 rounded-[8px]"
      aria-hidden="true"
    >
      <rect width="128" height="128" rx="32" fill="#187D64" />
      <g
        transform="translate(64 64) scale(0.85) translate(-64 -64)"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M26 96V56l24-12v14l24-12v14l28-14v50H26z" />
        <path d="M40 96V76h16v20" />
        <path d="M68 74h18" />
        <path d="M68 85h12" />
        <circle cx="92" cy="34" r="9" />
      </g>
    </svg>
  )
}

export function CountPill({
  count,
  tone = 'neutral',
}: {
  count: number
  tone?: 'neutral' | 'primary' | 'warning' | 'danger' | 'info'
}) {
  const toneClass =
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
      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold leading-none tabular-nums ${toneClass}`}
    >
      <span>{count}</span>
    </span>
  )
}

export function StatusBadge({
  status,
  customLabel,
}: {
  status: string
  customLabel?: string
}) {
  const locale = useLocale()
  const label = customLabel ?? statusLabel(status, locale)
  let cls = 'bg-[var(--fill)] text-[var(--text-2)]'
  if (
    status === 'completed' ||
    status === 'cleared' ||
    status === 'received' ||
    status === 'release' ||
    status === 'closed'
  ) {
    cls = 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
  } else if (
    status === 'in_progress' ||
    status === 'released' ||
    status === 'partial_handoff' ||
    status === 'claimed' ||
    status === 'split'
  ) {
    cls = 'bg-[var(--info-soft)] text-[var(--info-text)]'
  } else if (
    status === 'paused' ||
    status === 'pending_final_qa' ||
    status === 'pending_qa' ||
    status === 'in_transit' ||
    status === 'rework' ||
    status === 'high' ||
    status === 'shortage'
  ) {
    cls = 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
  } else if (
    status === 'scrap' ||
    status === 'urgent' ||
    status === 'equipment' ||
    status === 'quality'
  ) {
    cls = 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
  }
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium leading-none whitespace-nowrap ${cls}`}
    >
      {label}
    </span>
  )
}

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

  if (!rendered || typeof document === 'undefined') return null

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="sf-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className={`sf-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] text-[var(--text)] ${widthClass}`}
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div
          data-slot="drawer-header"
          className="sf-drawer-header border-b border-[var(--separator)]"
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] sf-hover-fill hover:text-[var(--text)] transition-colors"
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
            className="shrink-0 border-t border-[var(--separator)] px-4 pt-3 md:px-5"
            style={{
              paddingBottom: 'calc(20px + var(--safe-area-bottom, 0px))',
            }}
          >
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}

export function CenteredModal({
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
  const { rendered, state } = useAnimatedPresence(open, 180)
  useBackLayer(open, onClose)

  if (!rendered || typeof document === 'undefined') return null

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
      <div
        className="sf-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className={`sf-modal-panel relative z-10 flex max-h-full w-full flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)] ${maxWidthClass}`}
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--separator)] px-4 py-3.5">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] sf-hover-fill hover:text-[var(--text)]"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[15px] font-semibold leading-tight">
              {title}
            </h3>
            {subtitle ? (
              <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                {subtitle}
              </p>
            ) : null}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
          {children}
        </div>
        {footer ? (
          <div className="shrink-0 border-t border-[var(--separator)] px-4 py-3">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}

/**
 * Interactive SVG Process Flow diagram for serial manufacturing operations.
 */
export function ProcessFlowSvg({
  operations,
  selectedOpId,
  onSelectOp,
}: {
  operations: Array<Operation>
  selectedOpId?: string
  onSelectOp?: (op: Operation) => void
}) {
  const locale = useLocale()
  if (operations.length === 0) return null

  const cardW = 152
  const cardH = 86
  const gap = 36
  const padX = 12
  const padY = 12
  const totalW =
    padX * 2 + operations.length * cardW + (operations.length - 1) * gap
  const totalH = padY * 2 + cardH

  return (
    <div className="min-w-0 overflow-x-auto rounded-xl bg-[var(--block-2)] p-2">
      <svg
        width={totalW}
        height={totalH}
        viewBox={`0 0 ${totalW} ${totalH}`}
        className="block select-none"
      >
        <defs>
          <marker
            id="sf-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--text-3)" />
          </marker>
        </defs>
        {operations.map((op, idx) => {
          const x = padX + idx * (cardW + gap)
          const y = padY
          const isSelected = selectedOpId === op.id
          const stroke = isSelected
            ? 'var(--brand)'
            : op.status === 'paused'
              ? 'var(--danger)'
              : op.holdQty > 0
                ? 'var(--warning)'
                : op.status === 'cleared'
                  ? 'var(--brand)'
                  : 'var(--separator)'
          const strokeW = isSelected ? 2 : 1.2
          return (
            <g key={op.id}>
              {idx < operations.length - 1 ? (
                <line
                  x1={x + cardW + 2}
                  y1={y + cardH / 2}
                  x2={x + cardW + gap - 4}
                  y2={y + cardH / 2}
                  stroke="var(--text-3)"
                  strokeWidth="1.5"
                  markerEnd="url(#sf-arrow)"
                />
              ) : null}
              <g
                onClick={() => onSelectOp?.(op)}
                style={{ cursor: onSelectOp ? 'pointer' : 'default' }}
              >
                <rect
                  x={x}
                  y={y}
                  width={cardW}
                  height={cardH}
                  rx="12"
                  fill="var(--block)"
                  stroke={stroke}
                  strokeWidth={strokeW}
                />
                <text
                  x={x + 10}
                  y={y + 20}
                  fill="var(--text)"
                  fontSize="12"
                  fontWeight="600"
                >
                  {op.stepCode} {op.stepName.slice(0, 7)}
                </text>
                <text
                  x={x + 10}
                  y={y + 36}
                  fill="var(--text-3)"
                  fontSize="10.5"
                >
                  {op.stationCode}
                  {op.isTerminal
                    ? locale === 'en'
                      ? ' · Terminal'
                      : ' · 末站'
                    : ''}
                </text>
                <text
                  x={x + 10}
                  y={y + 56}
                  fill="var(--info-text)"
                  fontSize="11"
                  fontWeight="600"
                >
                  {locale === 'en' ? 'WIP' : '在制'} {op.wipQty}
                </text>
                <text
                  x={x + 76}
                  y={y + 56}
                  fill="var(--primary-text)"
                  fontSize="11"
                  fontWeight="600"
                >
                  {locale === 'en' ? 'OK' : '合格'}{' '}
                  {op.goodRetainedQty + op.goodTransferredQty}
                </text>
                <text
                  x={x + 10}
                  y={y + 74}
                  fill={op.holdQty > 0 ? 'var(--warning-text)' : 'var(--text-3)'}
                  fontSize="10.5"
                >
                  {locale === 'en' ? 'Hold' : '待判'} {op.holdQty}
                </text>
                <text
                  x={x + 76}
                  y={y + 74}
                  fill={op.scrapQty > 0 ? 'var(--danger-text)' : 'var(--text-3)'}
                  fontSize="10.5"
                >
                  {locale === 'en' ? 'Scrap' : '报废'} {op.scrapQty}
                </text>
              </g>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

/**
 * Glove-friendly large touch numeric keypad for shop-floor quantity entry.
 */
export function GloveKeypad({
  value,
  max,
  onChange,
}: {
  value: number
  max?: number
  onChange: (next: number) => void
}) {
  const pushDigit = (d: string) => {
    const raw = `${value === 0 ? '' : value}${d}`
    const parsed = Number.parseInt(raw, 10)
    if (Number.isNaN(parsed)) return
    onChange(max !== undefined && parsed > max ? max : parsed)
  }
  const backspace = () => {
    const s = String(value)
    if (s.length <= 1) {
      onChange(0)
    } else {
      onChange(Number.parseInt(s.slice(0, -1), 10) || 0)
    }
  }
  const addDelta = (delta: number) => {
    const next = Math.max(0, value + delta)
    onChange(max !== undefined && next > max ? max : next)
  }

  return (
    <div className="select-none space-y-2">
      <div className="grid grid-cols-4 gap-2">
        {[1, 5, 10].map((step) => (
          <button
            key={step}
            type="button"
            onClick={() => addDelta(step)}
            className="h-11 rounded-xl bg-[var(--primary-soft)] text-sm font-semibold text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] active:scale-[0.98] transition"
          >
            +{step}
          </button>
        ))}
        <button
          type="button"
          onClick={() => onChange(max ?? 0)}
          disabled={max === undefined}
          className="h-11 rounded-xl bg-[var(--info-soft)] text-sm font-semibold text-[var(--info-text)] active:scale-[0.98] transition disabled:opacity-40"
        >
          MAX{max !== undefined ? ` (${max})` : ''}
        </button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => pushDigit(d)}
            className="h-12 rounded-xl bg-[var(--fill)] text-lg font-semibold tabular-nums text-[var(--text)] sf-hover-fill active:scale-[0.98] transition"
          >
            {d}
          </button>
        ))}
        <button
          type="button"
          onClick={() => onChange(0)}
          className="h-12 rounded-xl bg-[var(--fill)] text-sm font-semibold text-[var(--text-2)] sf-hover-fill active:scale-[0.98] transition"
        >
          C
        </button>
        <button
          type="button"
          onClick={() => pushDigit('0')}
          className="h-12 rounded-xl bg-[var(--fill)] text-lg font-semibold tabular-nums text-[var(--text)] sf-hover-fill active:scale-[0.98] transition"
        >
          0
        </button>
        <button
          type="button"
          onClick={backspace}
          aria-label="Backspace"
          className="inline-flex h-12 items-center justify-center rounded-xl bg-[var(--fill)] text-[var(--text-2)] sf-hover-fill active:scale-[0.98] transition"
        >
          <Delete className="h-5 w-5" />
        </button>
      </div>
    </div>
  )
}
