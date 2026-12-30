import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import { useBackLayer } from '@/lib/back-intercept'

export interface ModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  maxWidthClassName?: string
  zIndexClassName?: string
  footer?: ReactNode
  children: ReactNode
}

/**
 * Centered modal strictly honoring UI_GUIDELINES.md §3.4:
 * - Respects --overlay-top + 12px and --safe-area-bottom + 12px
 * - max-h-full with internal scrollable body
 */
export function Modal({
  open,
  onOpenChange,
  title,
  description,
  maxWidthClassName = 'max-w-lg',
  zIndexClassName = 'z-[70]',
  footer,
  children,
}: ModalProps) {
  const { rendered, state: animState } = useAnimatedPresence(open, 180)
  const close = () => onOpenChange(false)

  useBackLayer(open, close)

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
    <div
      className={cn(
        'fixed inset-0 flex items-center justify-center px-4 pt-[calc(var(--overlay-top,0px)+12px)] pb-[calc(var(--safe-area-bottom,0px)+12px)]',
        zIndexClassName,
      )}
    >
      <div
        data-state={animState}
        onClick={close}
        className="ch-backdrop fixed inset-0"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={animState}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          'ch-modal-panel relative z-10 flex max-h-full w-full flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)]',
          maxWidthClassName,
        )}
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--separator)] px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {title}
            </h3>
            {description && (
              <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={close}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          {children}
        </div>
        {footer && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--separator)] px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
