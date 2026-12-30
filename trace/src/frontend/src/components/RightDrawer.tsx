import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, X } from 'lucide-react'
import { useBackLayer } from '@/lib/back-intercept'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

interface RightDrawerProps {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  widthClass?: string
  footer?: ReactNode
  children: ReactNode
}

export function RightDrawer({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'md:w-[640px]',
  footer,
  children,
}: RightDrawerProps) {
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
        className="trace-backdrop fixed inset-0"
        data-state={state}
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-state={state}
        className={`trace-drawer-panel relative z-10 flex h-[100dvh] w-full ${widthClass} flex-col bg-[var(--block)] text-[var(--text)]`}
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="trace-drawer-header" data-slot="drawer-header">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors trace-pill-hover hover:text-[var(--text)]"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] font-semibold leading-snug text-[var(--text)]">
              {title}
            </div>
            {subtitle ? (
              <div className="truncate text-xs leading-tight text-[var(--text-3)]">
                {subtitle}
              </div>
            ) : null}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          {children}
        </div>

        {footer ? (
          <div className="shrink-0 border-t border-[var(--separator)] bg-[var(--block)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}
