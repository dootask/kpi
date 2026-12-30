import { Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { useBackLayer } from '#/lib/back-intercept'
import { cn } from '#/lib/utils'

/**
 * 二级子页统一单行操作栏：
 * 左侧紧凑 ← 返回图标按钮 + 页面/实体标题 + 可选状态徽标，右侧操作按钮。
 * 同时登记原生返回（返回键、侧滑回上一级，桌面 Esc 不退子页），
 * 消除悬浮面包屑把正文顶下去造成的顶部间距不一致。
 */
export function SubPageHeader({
  backTo,
  backParams,
  backLabel = '返回',
  title,
  badge,
  actions,
  className,
}: {
  backTo: string
  backParams?: Record<string, string>
  backLabel?: string
  title: React.ReactNode
  badge?: React.ReactNode
  actions?: React.ReactNode
  className?: string
}) {
  const navigate = useNavigate()

  useBackLayer(
    Boolean(backTo),
    () => {
      void navigate({ to: backTo, params: backParams })
    },
    { escape: false },
  )

  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-3',
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <Link
          to={backTo}
          params={backParams}
          aria-label={backLabel}
          title={backLabel}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--fill)] text-[var(--text-2)] transition-colors hover:bg-[var(--fill-hover)] hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <h1 className="truncate text-[17px] font-semibold tracking-tight text-foreground">
          {title}
        </h1>
        {badge}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </div>
  )
}
