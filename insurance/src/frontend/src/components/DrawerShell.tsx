import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, X } from 'lucide-react'
import { useBackLayer } from '@/lib/back-intercept'
import { useDrawerZIndex } from '@/lib/drawer-stack'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

export interface DrawerShellProps {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  widthClass?: string
  footer?: React.ReactNode
  children: React.ReactNode
}

export function DrawerShell({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'md:w-[620px]',
  footer,
  children,
}: DrawerShellProps) {
  const { rendered, state } = useAnimatedPresence(open, 200)
  const zIndex = useDrawerZIndex(open)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  if (!rendered) return null

  return createPortal(
    <div
      className="fixed inset-0 flex justify-end"
      style={{ zIndex }}
      data-drawer-z={zIndex}
      data-drawer-open={open ? 'true' : 'false'}
      data-back-managed="true"
    >
      <div
        className="ins-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-state={state}
        data-back-managed="true"
        className={`ins-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] text-[var(--text)] ${widthClass}`}
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="ins-drawer-header" data-slot="drawer-header">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] ins-hover-fill hover:text-[var(--text)] transition-colors"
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
          <div className="shrink-0 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}
