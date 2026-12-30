import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import { useBackLayer } from '@/lib/back-intercept'

export interface ModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: React.ReactNode
  description?: React.ReactNode
  maxWidthClass?: string
  footer?: React.ReactNode
  closeLabel?: string
  children: React.ReactNode
}

export function Modal({
  open,
  onOpenChange,
  title,
  description,
  maxWidthClass = 'max-w-lg',
  footer,
  closeLabel = 'Close',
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
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
      <div
        data-state={animState}
        onClick={close}
        className="pa-backdrop fixed inset-0"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={animState}
        className={cn(
          'pa-modal-panel relative z-10 flex max-h-full w-full flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)]',
          maxWidthClass,
        )}
        style={{ boxShadow: 'var(--overlay-shadow)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--separator)] px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {title}
            </h3>
            {description && (
              <p className="truncate text-xs text-[var(--text-3)]">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={close}
            aria-label={closeLabel}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors pa-hover-fill hover:text-[var(--text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          {children}
        </div>

        {footer && (
          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
