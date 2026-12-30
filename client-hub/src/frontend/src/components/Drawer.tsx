import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import { useBackLayer } from '@/lib/back-intercept'
import { holdDrawerCapsule } from '@/lib/host-layout'

export interface DrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  headerExtra?: ReactNode
  sizeClassName?: string
  zIndexClassName?: string
  footer?: ReactNode
  children: ReactNode
}

/**
 * Standard right-side slide-over drawer strictly following UI_GUIDELINES.md §3.2 & §4.2:
 * - Single --block surface, zero nested form cards
 * - Close button strictly on the LEFT of title (ArrowLeft mobile / X desktop)
 * - Right side of header reserves space for host capsule (--drawer-capsule-inset)
 * - Holds host capsule via holdDrawerCapsule() and freezes content during exit transition
 */
export function Drawer({
  open,
  onOpenChange,
  title,
  description,
  headerExtra,
  sizeClassName = 'md:max-w-xl',
  zIndexClassName = 'z-50',
  footer,
  children,
}: DrawerProps) {
  const { rendered, state: animState } = useAnimatedPresence(open, 200)

  const close = () => onOpenChange(false)

  useBackLayer(open, close)

  useEffect(() => {
    if (!open) return
    const release = holdDrawerCapsule()
    return () => release()
  }, [open])

  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [open])

  if (!rendered || typeof document === 'undefined') return null

  return createPortal(
    <div className={cn('fixed inset-0 flex justify-end', zIndexClassName)}>
      <div
        data-state={animState}
        onClick={close}
        className="ch-backdrop fixed inset-0"
      />
      <aside
        role="dialog"
        aria-modal="true"
        data-slot="drawer-panel"
        data-drawer-z={zIndexClassName}
        data-state={animState}
        className={cn(
          'ch-drawer-panel relative z-10 flex h-full w-full flex-col overflow-hidden bg-[var(--block)] text-[var(--text)]',
          sizeClassName,
        )}
        style={{ boxShadow: 'var(--drawer-shadow)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          data-slot="drawer-header"
          className="ch-drawer-header border-b border-[var(--separator)]"
        >
          <button
            type="button"
            onClick={close}
            data-testid="drawer-close-btn"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
            aria-label="Close"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold leading-tight text-[var(--text)]">
              {title}
            </h2>
            {description && (
              <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                {description}
              </p>
            )}
          </div>
          {headerExtra && <div className="shrink-0">{headerExtra}</div>}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          {children}
        </div>

        {footer && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
            {footer}
          </div>
        )}
      </aside>
    </div>,
    document.body,
  )
}
