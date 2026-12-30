import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ChevronRight, User, Users, X } from 'lucide-react'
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
import { formatBps, formatCents, type PlanTier } from '@/lib/types'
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
        : 'Please select members inside DooTask',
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
 * - Exit freeze via useAnimatedPresence + centralized back stack via useBackLayer
 */
export function DrawerShell({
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
        data-state={state}
        onClick={onClose}
        className="comm-backdrop fixed inset-0 bg-[var(--mask)]"
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-modal="true"
        data-state={state}
        className={`comm-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] text-[var(--text)] ${widthClass}`}
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="comm-drawer-header" data-slot="drawer-header">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] comm-hover-fill hover:text-[var(--text)] transition-colors"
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

/**
 * Single-card borderless disclosure for per-entry formula expansion (UI_GUIDELINES.md §6.4).
 */
export function FormulaDisclosure({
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
        className={`flex h-10 w-full items-center justify-between gap-2 px-3.5 text-left text-xs font-medium text-[var(--text-2)] transition-colors ${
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
          <div className="px-3.5 py-3 text-xs text-[var(--text-2)]">
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * Responsive SVG Tiered Commission Curve Chart comparing Progressive vs Retroactive Cliff curves.
 */
export function TierCurveChart({
  tiers,
  calcMode,
  compareTiers,
  compareMode,
  highlightBaseCents,
}: {
  tiers: Array<PlanTier>
  calcMode: 'progressive' | 'cliff'
  compareTiers?: Array<PlanTier>
  compareMode?: 'progressive' | 'cliff'
  highlightBaseCents?: number
}) {
  const { locale } = useLocale()
  const sorted = [...tiers].sort((a, b) => a.minCents - b.minCents)
  const finiteMax = sorted.reduce(
    (acc, t) => Math.max(acc, t.maxCents > 0 ? t.maxCents : t.minCents * 1.6),
    1_500_000,
  )
  const maxX = Math.max(finiteMax * 1.35, highlightBaseCents ? highlightBaseCents * 1.2 : 1_500_000, 1_500_000)

  function evalFn(x: number, mode: 'progressive' | 'cliff', ts: Array<PlanTier>): number {
    if (x <= 0 || ts.length === 0) return 0
    const s = [...ts].sort((a, b) => a.minCents - b.minCents)
    if (mode === 'cliff') {
      let idx = 0
      for (let i = 0; i < s.length; i++) {
        if (i === 0 || x > s[i].minCents) idx = i
      }
      return Math.round((x * s[idx].rateBps) / 10000) + (s[idx].fixedCents ?? 0)
    }
    let sum = 0
    for (const t of s) {
      if (x <= t.minCents) break
      const upper = t.maxCents < 0 || x < t.maxCents ? x : t.maxCents
      const slice = upper - t.minCents
      if (slice > 0) sum += Math.round((slice * t.rateBps) / 10000) + (t.fixedCents ?? 0)
    }
    return sum
  }

  const samples = 60
  const ptsA: Array<[number, number]> = []
  const ptsB: Array<[number, number]> = []
  let maxY = 100_000

  for (let i = 0; i <= samples; i++) {
    const x = (maxX * i) / samples
    const yA = evalFn(x, calcMode, sorted)
    ptsA.push([x, yA])
    if (yA > maxY) maxY = yA
    if (compareTiers && compareMode) {
      const yB = evalFn(x, compareMode, compareTiers)
      ptsB.push([x, yB])
      if (yB > maxY) maxY = yB
    }
  }
  maxY = Math.ceil(maxY * 1.12)

  const W = 520
  const H = 190
  const padL = 56
  const padR = 16
  const padT = 16
  const padB = 30
  const plotW = W - padL - padR
  const plotH = H - padT - padB

  const sx = (x: number) => padL + (x / maxX) * plotW
  const sy = (y: number) => padT + plotH - (y / maxY) * plotH

  const pathA = ptsA
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${sx(x).toFixed(1)},${sy(y).toFixed(1)}`)
    .join(' ')
  const pathB =
    ptsB.length > 0
      ? ptsB
          .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${sx(x).toFixed(1)},${sy(y).toFixed(1)}`)
          .join(' ')
      : ''

  const areaA = `${pathA} L${sx(maxX).toFixed(1)},${sy(0).toFixed(1)} L${sx(0).toFixed(1)},${sy(0).toFixed(1)} Z`

  return (
    <div className="w-full overflow-hidden">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full select-none"
        role="img"
        aria-label={locale === 'zh' ? '阶梯提成曲线图' : 'Tiered Commission Curve'}
      >
        {/* Horizontal grid lines */}
        {[0, 0.25, 0.5, 0.75, 1].map((r) => {
          const yVal = maxY * r
          const yPos = sy(yVal)
          return (
            <g key={r}>
              <line
                x1={padL}
                y1={yPos}
                x2={W - padR}
                y2={yPos}
                stroke="var(--separator)"
                strokeWidth="1"
              />
              <text
                x={padL - 8}
                y={yPos + 4}
                textAnchor="end"
                fontSize="10"
                fill="var(--text-3)"
              >
                {formatCents(yVal).replace('.00', '')}
              </text>
            </g>
          )
        })}

        {/* Tier threshold markers */}
        {sorted
          .filter((t) => t.minCents > 0 && t.minCents < maxX)
          .map((t, idx) => (
            <g key={idx}>
              <line
                x1={sx(t.minCents)}
                y1={padT}
                x2={sx(t.minCents)}
                y2={H - padB}
                stroke="var(--text-4)"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <text
                x={sx(t.minCents)}
                y={padT + 10}
                textAnchor="middle"
                fontSize="9.5"
                fill="var(--text-3)"
              >
                {formatBps(t.rateBps)}
              </text>
            </g>
          ))}

        {/* X axis ticks */}
        {[0, 0.25, 0.5, 0.75, 1].map((r) => {
          const xVal = maxX * r
          return (
            <text
              key={r}
              x={sx(xVal)}
              y={H - 8}
              textAnchor="middle"
              fontSize="10"
              fill="var(--text-3)"
            >
              {formatCents(xVal).replace('.00', '')}
            </text>
          )
        })}

        {/* Area & curves */}
        <path d={areaA} fill="var(--primary-soft)" opacity="0.65" />
        <path
          d={pathA}
          fill="none"
          stroke="var(--brand)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {pathB ? (
          <path
            d={pathB}
            fill="none"
            stroke="var(--info)"
            strokeWidth="2"
            strokeDasharray="5 3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}

        {/* Highlight point */}
        {highlightBaseCents && highlightBaseCents > 0 ? (
          <g>
            <circle
              cx={sx(highlightBaseCents)}
              cy={sy(evalFn(highlightBaseCents, calcMode, sorted))}
              r="4"
              fill="var(--brand)"
              stroke="var(--block)"
              strokeWidth="1.5"
            />
          </g>
        ) : null}
      </svg>
    </div>
  )
}
