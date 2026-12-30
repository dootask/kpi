import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, X } from 'lucide-react'
import { cn } from '#/lib/utils'
import { useAnimatedPresence } from '#/lib/use-animated-presence'
import { useBackLayer } from '#/lib/back-intercept'
import { holdDrawerCapsule } from '#/lib/dootask'

export interface DrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: React.ReactNode
  description?: React.ReactNode
  /** 右侧抽屉宽度类名，默认 md:max-w-lg */
  sizeClassName?: string
  /** 嵌套抽屉可传更高层级，默认 z-50 */
  zIndexClassName?: string
  /** 抽屉底部固定操作栏 */
  footer?: React.ReactNode
  children: React.ReactNode
}

/**
 * 旗舰规范右侧抽屉（像素级对齐 CourseFormDrawer / host-layout）：
 * - 面板底色统一 bg-[var(--block)]，表单字段直接平铺在正文内，绝不再套内层卡片；
 * - 顶栏、正文、底栏左右内边距严格 px-4 md:px-5（20px），与右上角胶囊（DRAWER_RIGHT=20）精准齐平；
 * - 打开时调用 holdDrawerCapsule() 动态移动宿主胶囊至抽屉标题同行，关闭时释放还原；
 * - 关闭退场动画期间保持内容挂载不抖动。
 */
export function Drawer({
  open,
  onOpenChange,
  title,
  description,
  sizeClassName = 'md:max-w-lg',
  zIndexClassName = 'z-50',
  footer,
  children,
}: DrawerProps) {
  const { mounted, state: animState } = useAnimatedPresence(open, 200)

  const close = () => onOpenChange(false)

  useBackLayer(open, close)

  useEffect(() => {
    if (!open) return
    const release = holdDrawerCapsule()
    return () => release()
  }, [open])

  // 独立模式下也支持按 Escape 关闭最顶层抽屉（若当前未打开 Select/Popover 等 Radix 浮层）
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (document.querySelector('[data-radix-popper-content-wrapper]')) return
      const panels = document.querySelectorAll(
        '[data-slot="drawer-panel"][data-state="open"]',
      )
      const lastPanel = panels[panels.length - 1]
      if (
        lastPanel &&
        lastPanel.getAttribute('data-drawer-z') !== zIndexClassName
      ) {
        return
      }
      e.preventDefault()
      onOpenChange(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onOpenChange, zIndexClassName])

  // 锁定底层页面滚动
  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [open])

  if (!mounted || typeof document === 'undefined') return null

  return createPortal(
    <div className={cn('fixed inset-0 flex justify-end', zIndexClassName)}>
      <div
        data-state={animState}
        onClick={close}
        className="crm-backdrop fixed inset-0"
      />
      <aside
        role="dialog"
        aria-modal="true"
        data-slot="drawer-panel"
        data-drawer-z={zIndexClassName}
        data-state={animState}
        className={cn(
          'crm-drawer-panel relative z-10 flex h-full w-full flex-col overflow-hidden bg-[var(--block)] text-[var(--text)]',
          sizeClassName,
        )}
        style={{ boxShadow: 'var(--drawer-shadow)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶栏：关闭按钮居标题左侧（移动端 ArrowLeft，桌面端 X），右上角留给宿主胶囊 */}
        <div className="crm-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={close}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
            aria-label="关闭"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {title}
            </h2>
            {description && (
              <p className="truncate text-xs text-[var(--text-3)]">
                {description}
              </p>
            )}
          </div>
        </div>

        {/* 正文：独立滚动，左右 16px / 20px 直接平铺表单字段 */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          {children}
        </div>

        {/* 底栏：左右 16px / 20px，底部避让安全区，主按钮右缘与胶囊 20px 垂直齐平 */}
        {footer && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
            {footer}
          </div>
        )}
      </aside>
    </div>,
    document.body,
  )
}
