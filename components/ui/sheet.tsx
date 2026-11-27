"use client"

import * as React from "react"
import * as SheetPrimitive from "@radix-ui/react-dialog"
import { ChevronLeft, X } from "lucide-react"

import { holdDrawerCapsule } from "@/lib/host-layout"
import { cn } from "@/lib/utils"

// 右侧抽屉：内容长的详情用它（短表单仍用 Dialog），样式和 DooTask AI 助手的抽屉一致。
// - 宽屏是从右边滑出的面板，打开时胶囊移到抽屉标题行（--drawer-capsule-*，见 lib/host-layout）；窄屏占满屏幕当作下一页
// - 关闭在标题左边（右上角是胶囊）：窄屏是返回箭头，宽屏是 ✕
// - 左右边距用 --drawer-x（app/globals.css）；SheetFooter 没有按钮时不显示

function Sheet({ open, ...props }: React.ComponentProps<typeof SheetPrimitive.Root>) {
  // 宽屏开着时胶囊移到标题行，开始关闭就移回去
  React.useEffect(() => (open ? holdDrawerCapsule() : undefined), [open])
  return <SheetPrimitive.Root data-slot="sheet" open={open} {...props} />
}

function SheetTrigger({ ...props }: React.ComponentProps<typeof SheetPrimitive.Trigger>) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose({ ...props }: React.ComponentProps<typeof SheetPrimitive.Close>) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetContent({
  className,
  children,
  onOpenAutoFocus,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content>) {
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Overlay
        data-slot="sheet-overlay"
        className="data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-mask"
      />
      <SheetPrimitive.Content
        data-slot="sheet-content"
        className={cn(
          "fixed inset-y-0 right-0 z-50 flex h-full w-full flex-col overflow-hidden bg-canvas outline-none md:max-w-4xl",
          "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right ease-in-out data-[state=closed]:duration-300 data-[state=open]:duration-500",
          className
        )}
        // 不自动聚焦：手机上会弹出键盘
        onOpenAutoFocus={event => {
          event.preventDefault()
          onOpenAutoFocus?.(event)
        }}
        {...props}
      >
        {children}
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  )
}

function SheetHeader({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn(
        "flex shrink-0 flex-col gap-3 pt-[var(--capsule-top)] pb-4 pl-[var(--drawer-x)] md:pt-[var(--drawer-capsule-top,var(--capsule-top))]",
        className
      )}
      {...props}
    >
      {/* 行高固定为胶囊高度，按钮比它高也不撑开，标题和胶囊同一条中线 */}
      <div className="flex h-[var(--capsule-height)] min-w-0 items-center gap-1">
        <SheetPrimitive.Close
          data-slot="sheet-close"
          aria-label="关闭"
          className="-ml-1.5 flex size-9 shrink-0 items-center justify-center rounded-full text-foreground/80 transition-colors hover:bg-fill-hover focus-visible:ring-2 focus-visible:ring-ring/50 focus:outline-hidden"
        >
          <ChevronLeft className="size-6 md:hidden" />
          <X className="hidden size-5 md:block" />
        </SheetPrimitive.Close>
        {children}
      </div>
    </div>
  )
}

function SheetBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-body"
      className={cn(
        "min-h-0 flex-1 overflow-y-auto px-[var(--drawer-x)] pt-2 pb-[calc(var(--safe-area-bottom)+1rem)] [&:has(+[data-slot=sheet-footer]:not(:empty))]:pb-6",
        className
      )}
      {...props}
    />
  )
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn(
        "flex shrink-0 flex-wrap justify-end gap-3 px-[var(--drawer-x)] pt-3 pb-[calc(var(--safe-area-bottom)+1rem)] empty:hidden",
        className
      )}
      {...props}
    />
  )
}

function SheetTitle({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn(
        "min-w-0 flex-1 truncate pr-[var(--capsule-inset)] text-xl leading-[var(--capsule-height)] font-semibold text-foreground md:pr-[var(--drawer-capsule-inset,var(--capsule-inset))]",
        className
      )}
      {...props}
    />
  )
}

function SheetDescription({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn("pr-[var(--drawer-x)] text-sm text-text-2", className)}
      {...props}
    />
  )
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetBody,
  SheetFooter,
  SheetTitle,
  SheetDescription,
}
