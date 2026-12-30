import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, X } from 'lucide-react'
import { useBackLayer } from '@/lib/back-intercept'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

export interface DrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: React.ReactNode
  description?: React.ReactNode
  sizeClassName?: string
  zIndexClassName?: string
  footer?: React.ReactNode
  children: React.ReactNode
}

/**
 * 旗舰规范右侧抽屉：
 * - 单一 bg-[var(--block)] 表面，内部字段直接平铺禁套卡片；
 * - 关闭按钮严格置于标题左侧（桌面 X / 移动 ArrowLeft），右上角彻底留给宿主胶囊；
 * - 开合调用 holdDrawerCapsule() 动态对齐宿主胶囊并冻结背景顶栏防抖动；
 * - 退场动画期间保持内容挂载不闪屏。
 */
export function Drawer({
  open,
  onOpenChange,
  title,
  description,
  sizeClassName = 'md:max-w-[540px]',
  zIndexClassName = 'z-50',
  footer,
  children,
}: DrawerProps) {
  const { t } = useLocale()
  const { rendered, state: animState } = useAnimatedPresence(open, 200)

  const close = () => onOpenChange(false)

  useBackLayer(open, close)

  useEffect(() => {
    if (!open) return
    const release = holdDrawerCapsule()
    return () => release()
  }, [open])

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
    <div className={`fixed inset-0 flex justify-end ${zIndexClassName}`}>
      <div
        data-state={animState}
        onClick={close}
        className="rm-backdrop fixed inset-0"
      />
      <aside
        role="dialog"
        aria-modal="true"
        data-slot="drawer-panel"
        data-state={animState}
        className={`rm-drawer-panel relative z-10 flex h-full w-full flex-col overflow-hidden bg-[var(--block)] text-[var(--text)] ${sizeClassName}`}
        style={{ boxShadow: 'var(--drawer-shadow)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          data-slot="drawer-header"
          className="rm-drawer-header border-b border-[var(--separator)]"
        >
          <button
            type="button"
            onClick={close}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors rm-hover-fill hover:text-[var(--text)]"
            aria-label={t('close')}
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {title}
            </h2>
            {description ? (
              <p className="truncate text-xs text-[var(--text-3)]">
                {description}
              </p>
            ) : null}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          {children}
        </div>

        {footer ? (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
            {footer}
          </div>
        ) : null}
      </aside>
    </div>,
    document.body,
  )
}
