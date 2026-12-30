import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useBackLayer } from '@/lib/back-intercept'
import {
  useAnimatedPresence,
  useFrozenSnapshot,
} from '@/lib/use-animated-presence'

interface ModalProps {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  maxWidthClass?: string
  footer?: React.ReactNode
  children: React.ReactNode
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'max-w-lg',
  footer,
  children,
}: ModalProps) {
  const { rendered, state } = useAnimatedPresence(open, 160)
  const frozenTitle = useFrozenSnapshot(title, open) ?? title
  const frozenSubtitle = useFrozenSnapshot(subtitle, open)

  useBackLayer(open, onClose)

  if (!rendered) return null

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
      data-state={state}
    >
      <div
        className="sub-backdrop fixed inset-0"
        data-state={state}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={frozenTitle}
        data-state={state}
        className={`sub-modal-panel relative z-10 flex max-h-full w-full flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)] ${maxWidthClass}`}
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--separator)] px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {frozenTitle}
            </h3>
            {frozenSubtitle && (
              <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                {frozenSubtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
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
