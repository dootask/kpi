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
  badge?: React.ReactNode
  widthClass?: string
  footer?: React.ReactNode
  children: React.ReactNode
}

export function DrawerShell({
  open,
  onClose,
  title,
  subtitle,
  badge,
  widthClass = 'md:max-w-[680px]',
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
      data-drawer-open={open ? 'true' : 'false'}
      data-drawer-z={zIndex}
      data-back-managed="true"
      role="dialog"
      aria-modal="true"
      data-state={state}
    >
      <div
        className="cal-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <div
        className={`cal-drawer-panel relative flex h-full w-full flex-col bg-[var(--block)] text-[var(--text)] ${widthClass}`}
        style={{ boxShadow: 'var(--drawer-shadow)' }}
        data-state={state}
      >
        <div className="cal-drawer-header" data-slot="drawer-header">
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors cal-hover-fill hover:text-[var(--text)]"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-[15px] font-semibold leading-snug text-[var(--text)]">
                {title}
              </h2>
              {badge}
            </div>
            {subtitle ? (
              <p className="mt-0.5 truncate text-xs text-[var(--text-2)]">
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
