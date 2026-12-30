import { useEffect, useRef } from 'react'
import { ArrowLeft, X } from 'lucide-react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { useIsDesktop } from '#/hooks/use-media-query'
import { holdDrawerCapsule } from '#/lib/host-layout'
import { cn } from '#/lib/utils'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog'
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '#/components/ui/drawer'

/**
 * 冻结展示数据：弹窗/抽屉打开期间实时同步最新值；关闭过渡期间（open=false）保持最后一次有效值不变，
 * 避免 200–300ms 退场动画中内容瞬间清空、高度塌缩或标题跳变。
 */
export function useFrozenValue<T>(value: T, open: boolean): T {
  const ref = useRef(value)
  if (open) {
    ref.current = value
  }
  return open ? value : ref.current
}

/**
 * 简洁居中弹层（桌面居中 Dialog，移动端底部 Drawer）：
 * 仅用于 1–2 字段轻操作（如单条备注、手写签收、提交异议、查看签名、查看密码）。
 */
export function ResponsiveModal({
  open,
  onOpenChange,
  title,
  description,
  children,
  className,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: React.ReactNode
  description?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  const isDesktop = useIsDesktop()

  // 返回键、侧滑、Esc 先关弹窗：lib/back-intercept 自动识别打开着的 Radix / vaul 弹层

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className={className}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && (
              <DialogDescription>{description}</DialogDescription>
            )}
          </DialogHeader>
          {children}
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className={className}>
        <DrawerHeader className="text-left">
          <DrawerTitle>{title}</DrawerTitle>
          {description && <DrawerDescription>{description}</DrawerDescription>}
        </DrawerHeader>
        <div className="overflow-y-auto px-4 pb-4">{children}</div>
      </DrawerContent>
    </Drawer>
  )
}

/**
 * 右侧抽屉（SideDrawer）：
 * 全站唯一抽屉标准（像素级对齐 host-layout.ts 的 DRAWER_TOP=16 / DRAWER_RIGHT=20 / CAPSULE_GAP=12）：
 * - 打开时自动调用 holdDrawerCapsule() 动态移动宿主胶囊到抽屉标题同行，关闭时释放还原
 * - 面板统一 bg-[var(--block)] 表面；顶栏/正文/底栏左右内边距严格 16px（窄屏）/ 20px（宽屏）与胶囊右缘齐平
 * - 内部独立滚动 + 底部固定操作栏（底部含 20px + safe-area-bottom）
 */
export function SideDrawer({
  open,
  onOpenChange,
  title,
  description,
  footer,
  children,
  className,
  bodyClassName,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: React.ReactNode
  description?: React.ReactNode
  footer?: React.ReactNode
  children: React.ReactNode
  className?: string
  bodyClassName?: string
}) {
  useEffect(() => {
    if (!open) return
    const release = holdDrawerCapsule()
    return () => release()
  }, [open])

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal data-slot="drawer-portal">
        <DialogPrimitive.Overlay
          data-slot="drawer-overlay"
          className="fixed inset-0 z-50 bg-mask backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:duration-200 data-[state=closed]:duration-150"
        />
        <DialogPrimitive.Content
          data-slot="drawer-content"
          style={{ boxShadow: 'var(--drawer-shadow)' }}
          className={cn(
            'fixed inset-y-0 right-0 z-50 flex h-dvh w-full flex-col bg-[var(--block)] [--layer:var(--block)] outline-none ease-out sm:max-w-xl',
            'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right data-[state=open]:duration-250 data-[state=closed]:duration-200',
            className,
          )}
        >
          <div
            data-slot="drawer-header"
            className="ps-drawer-header border-b border-[var(--separator)]"
          >
            <DialogPrimitive.Close
              data-slot="drawer-close"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)] focus-visible:ring-2 focus-visible:ring-ring/50 focus:outline-hidden disabled:pointer-events-none"
            >
              <ArrowLeft className="h-4 w-4 md:hidden" />
              <X className="hidden h-4 w-4 md:block" />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
            <DialogPrimitive.Title className="min-w-0 flex-1 truncate text-[15px] leading-snug font-semibold text-[var(--text)]">
              {title}
            </DialogPrimitive.Title>
          </div>

          <div
            data-slot="drawer-body"
            className={cn(
              'min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5',
              bodyClassName,
            )}
          >
            {description && (
              <DialogPrimitive.Description className="mb-4 text-xs leading-relaxed text-[var(--text-2)]">
                {description}
              </DialogPrimitive.Description>
            )}
            {children}
          </div>

          {footer && (
            <div
              data-slot="drawer-footer"
              className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--separator)] bg-[var(--block)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5"
            >
              {footer}
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
