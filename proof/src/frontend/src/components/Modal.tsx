import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useBackLayer } from '@/lib/back-intercept'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

export interface ModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: React.ReactNode
  maxWidthClass?: string
  footer?: React.ReactNode
  children: React.ReactNode
}

export function Modal({
  open,
  onOpenChange,
  title,
  maxWidthClass = 'max-w-2xl',
  footer,
  children,
}: ModalProps) {
  const { rendered, state } = useAnimatedPresence(open, 180)
  const close = () => onOpenChange(false)
  useBackLayer(open, close)

  if (!rendered || typeof document === 'undefined') return null

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
      <div
        data-state={state}
        onClick={close}
        className="pf-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        onClick={(e) => e.stopPropagation()}
        className={`pf-modal-panel relative z-10 flex max-h-full w-full flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)] ${maxWidthClass}`}
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--separator)] px-5 py-3.5 pf-no-print">
          <h3 className="min-w-0 truncate text-[15px] font-semibold text-[var(--text)]">
            {title}
          </h3>
          <button
            type="button"
            onClick={close}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] pf-hover-fill hover:text-[var(--text)]"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          {children}
        </div>
        {footer && (
          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-5 py-3 pf-no-print">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
