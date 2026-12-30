import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, X } from 'lucide-react'
import { useBackLayer } from '@/lib/back-intercept'
import { holdDrawerCapsule } from '@/lib/host-layout'
import {
  useAnimatedPresence,
  useFrozenSnapshot,
} from '@/lib/use-animated-presence'

interface DrawerProps {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  widthClass?: string
  footer?: React.ReactNode
  children: React.ReactNode
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'md:w-[640px]',
  footer,
  children,
}: DrawerProps) {
  const { rendered, state } = useAnimatedPresence(open, 190)
  const frozenTitle = useFrozenSnapshot(title, open) ?? title
  const frozenSubtitle = useFrozenSnapshot(subtitle, open)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  if (!rendered) return null

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex justify-end"
      data-state={state}
      role="dialog"
      aria-modal="true"
      aria-label={frozenTitle}
    >
      <div
        className="sub-backdrop fixed inset-0"
        data-state={state}
        onClick={onClose}
      />
      <div
        className={`sub-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] text-[var(--text)] ${widthClass}`}
        data-state={state}
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="sub-drawer-header" data-slot="drawer-header">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold leading-tight text-[var(--text)]">
              {frozenTitle}
            </h2>
            {frozenSubtitle && (
              <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                {frozenSubtitle}
              </p>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          {children}
        </div>

        {footer && (
          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
