import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import { useBackLayer } from '@/lib/back-intercept'

export interface ModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title?: React.ReactNode
  description?: React.ReactNode
  maxWidthClass?: string
  zIndexClassName?: string
  footer?: React.ReactNode
  hideHeader?: boolean
  children: React.ReactNode
}

export function Modal({
  open,
  onOpenChange,
  title,
  description,
  maxWidthClass = 'max-w-lg',
  zIndexClassName = 'z-[60]',
  footer,
  hideHeader = false,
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
      className={`fixed inset-0 flex items-center justify-center px-4 pt-[calc(var(--overlay-top,0px)+12px)] pb-[calc(var(--safe-area-bottom,0px)+12px)] ${zIndexClassName}`}
    >
      <div
        data-state={animState}
        onClick={close}
        className="tb-backdrop fixed inset-0"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={animState}
        className={`tb-modal-panel relative z-10 flex max-h-full w-full flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)] ${maxWidthClass}`}
        style={{ boxShadow: 'var(--overlay-shadow)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {!hideHeader && (
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--separator)] px-5 py-3.5">
            <div className="min-w-0 flex-1">
              {title && (
                <h3 className="truncate text-[15px] font-semibold text-[var(--text)]">
                  {title}
                </h3>
              )}
              {description && (
                <p className="truncate text-xs text-[var(--text-3)]">
                  {description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={close}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors tb-hover-fill hover:text-[var(--text)]"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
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
