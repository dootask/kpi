import type { ReactNode } from 'react'
import { AlertCircle, History } from 'lucide-react'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Skeleton } from '#/components/ui/skeleton'
import { cn } from '#/lib/utils'

export function PageHeader({
  title,
  description,
  action,
}: {
  title: React.ReactNode
  description?: React.ReactNode
  action?: React.ReactNode
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h2 className="truncate text-lg font-semibold tracking-tight text-foreground">
          {title}
        </h2>
        {description && (
          <p className="mt-0.5 text-xs text-[var(--text-3)]">{description}</p>
        )}
      </div>
      {action}
    </div>
  )
}

export function Bone({ className }: { className?: string }) {
  return <Skeleton className={className} />
}

/** 加载中的容器：放骨架色块（不传时三条行骨架），读屏只读一次「加载中」 */
export function Loading({
  className,
  children,
}: {
  className?: string
  children?: ReactNode
}) {
  return (
    <div className={className} aria-busy="true" aria-label="加载中">
      {children ?? (
        <div className="space-y-2.5 rounded-2xl bg-[var(--block)] p-4">
          <Bone className="h-10 w-full rounded-xl" />
          <Bone className="h-10 w-full rounded-xl" />
          <Bone className="h-10 w-full rounded-xl" />
        </div>
      )}
    </div>
  )
}

/** 列表骨架：rows 行，每行标题 + 一行说明，和真列表行同高 */
export function ListSkeleton({
  rows = 6,
  divided = false,
}: {
  rows?: number
  /** 行间有分割线（客户 / 商机列表、仪表盘待跟进） */
  divided?: boolean
}) {
  return (
    <Loading className={divided ? 'divide-y divide-[var(--separator)]' : 'space-y-1'}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="space-y-2 px-4 py-3.5">
          <Bone className="h-4 w-48 max-w-2/3 rounded-md" />
          <Bone className="h-3 w-72 max-w-full rounded-md" />
        </div>
      ))}
    </Loading>
  )
}

/** 详情页骨架：标题行 + 信息卡（几格字段）+ 一张列表卡，和真页面的块大致对齐 */
export function DetailSkeleton() {
  return (
    <Loading className="space-y-4">
      <div className="flex items-center gap-3">
        <Bone className="h-7 w-48 rounded-lg" />
        <Bone className="h-5 w-14 rounded-full" />
      </div>
      <div className="space-y-4 rounded-2xl bg-[var(--block)] p-5">
        <Bone className="h-5 w-24 rounded-md" />
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="space-y-2">
              <Bone className="h-3 w-16 rounded-md" />
              <Bone className="h-4 w-28 rounded-md" />
            </div>
          ))}
        </div>
      </div>
      <div className="space-y-3 rounded-2xl bg-[var(--block)] p-5">
        <Bone className="h-5 w-24 rounded-md" />
        <Bone className="h-10 w-full rounded-xl" />
        <Bone className="h-10 w-full rounded-xl" />
      </div>
    </Loading>
  )
}

export function ErrorBar({
  message,
  className,
}: {
  message: string
  className?: string
}) {
  return (
    <Alert variant="destructive" className={cn('mb-4', className)}>
      <AlertCircle />
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  )
}

/** 表单填回了上次没提交的内容时显示，「清空」回到初始值 */
export function DraftNotice({ onClear }: { onClear: () => void }) {
  return (
    <p
      role="status"
      className="flex items-center gap-1.5 text-xs text-[var(--text-3)]"
    >
      <History className="size-3.5 shrink-0" />
      已恢复上次没提交的内容
      <span aria-hidden>·</span>
      <button
        type="button"
        onClick={onClear}
        className="rounded text-[var(--primary-text)] outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        清空
      </button>
    </p>
  )
}

export function EmptyState({
  title,
  hint,
  icon,
  action,
}: {
  title: string
  hint?: string
  icon?: React.ReactNode
  action?: React.ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
      {icon}
      <p className="text-sm font-semibold text-foreground">{title}</p>
      {hint && <p className="text-xs text-[var(--text-2)]">{hint}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  )
}
