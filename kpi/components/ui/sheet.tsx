"use client"

import * as React from "react"
import * as SheetPrimitive from "@radix-ui/react-dialog"
import { ArrowLeft, X } from "lucide-react"

import { holdDrawerCapsule } from "@/lib/host-layout"
import { cn } from "@/lib/utils"

// 右侧抽屉：像素级对齐旗舰应用规范（CourseFormDrawer / host-layout）
// - 打开时自动调用 holdDrawerCapsule()，将宿主右上角胶囊动态移到 top: safeTop + 16, right: 20
// - 抽屉底色统一为 bg-[var(--block)]，顶栏/正文/底栏左右边距统一 px-4 md:px-5（20px），与胶囊右缘垂直齐平
// - 正文表单字段直接平铺（space-y-4），不再套多余表单卡片

function Sheet({ open, ...props }: React.ComponentProps<typeof SheetPrimitive.Root>) {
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
        className="data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-[var(--mask)] backdrop-blur-[2px] data-[state=closed]:duration-200 data-[state=open]:duration-300"
      />
      <SheetPrimitive.Content
        data-slot="sheet-content"
        className={cn(
          "fixed inset-y-0 right-0 z-50 flex h-full w-full flex-col overflow-hidden bg-[var(--block)] shadow-[var(--drawer-shadow)] outline-none md:max-w-xl",
          "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right ease-out data-[state=closed]:duration-200 data-[state=open]:duration-300",
          className
        )}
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
      className={cn("kpi-drawer-header border-b border-[var(--separator)]", className)}
      {...props}
    >
      <SheetPrimitive.Close
        data-slot="sheet-close"
        aria-label="关闭"
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)] focus-visible:ring-2 focus-visible:ring-ring/50 focus:outline-hidden"
      >
        <ArrowLeft className="h-4 w-4 md:hidden" />
        <X className="hidden h-4 w-4 md:block" />
      </SheetPrimitive.Close>
      {children}
    </div>
  )
}

function SheetBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-body"
      className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5", className)}
      {...props}
    />
  )
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn(
        "flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--separator)] bg-[var(--block)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] empty:hidden md:px-5",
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
      className={cn("min-w-0 flex-1 truncate text-[15px] font-semibold text-foreground", className)}
      {...props}
    />
  )
}

function SheetDescription({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn("text-xs text-text-2", className)}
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
