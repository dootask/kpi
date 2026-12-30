import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, X } from 'lucide-react'
import { useBackLayer } from '#/lib/back-intercept'
import { holdDrawerCapsule } from '#/lib/host-layout'
import { useAnimatedPresence } from '#/lib/use-animated-presence'

export function AppDrawer({
  open,
  onClose,
  title,
  headerActions,
  footer,
  widthClass = 'md:w-[680px]',
  children,
}: {
  open: boolean
  onClose: () => void
  title: React.ReactNode
  headerActions?: React.ReactNode
  footer?: React.ReactNode
  widthClass?: string
  children: React.ReactNode
}) {
  const { mounted, state: animState } = useAnimatedPresence(open, 200)
  const frozenRef = useRef({ title, headerActions, footer, children })
  if (open) {
    frozenRef.current = { title, headerActions, footer, children }
  }

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  if (!mounted) return null

  const display = frozenRef.current

  const drawerNode = (
    <div
      data-state={animState}
      className="wh-backdrop fixed inset-0 z-40 flex justify-end"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={animState}
        className={`wh-drawer-panel relative z-10 flex h-full w-full flex-col bg-block ${widthClass}`}
        style={{ boxShadow: 'var(--drawer-shadow)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 抽屉顶栏：关闭按钮严格在标题左侧（窄屏返回箭头 / 宽屏 X），右侧让出胶囊 */}
        <div className="wh-drawer-header border-b border-separator bg-block">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="wh-hover-fill flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-fill text-foreground"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1 truncate text-[15px] font-semibold">
            {display.title}
          </div>
          {display.headerActions && (
            <div className="flex shrink-0 items-center gap-2">
              {display.headerActions}
            </div>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          {display.children}
          {!display.footer && (
            <div style={{ height: 'calc(20px + var(--safe-area-bottom, 0px))' }} />
          )}
        </div>

        {display.footer && (
          <div
            className="shrink-0 border-t border-separator bg-block px-4 pt-3 md:px-5"
            style={{
              paddingBottom: 'calc(20px + var(--safe-area-bottom, 0px))',
            }}
          >
            {display.footer}
          </div>
        )}
      </div>
    </div>
  )

  return typeof document !== 'undefined'
    ? createPortal(drawerNode, document.body)
    : drawerNode
}
