import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

export interface StatItem {
  label: string
  value: ReactNode
  /** 需要关注（如待处理大于 0）：数字用警示色 */
  warn?: boolean
  onClick?: () => void
}

/** 概览数字：一块色块里一行排开，竖线分隔；children 放在下面（如完成进度） */
export function StatStrip({ items, children }: { items: StatItem[]; children?: ReactNode }) {
  return (
    <div className="rounded-2xl bg-card p-4">
      <div className="grid" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map(({ label, value, warn, onClick }, i) => {
          const body = (
            <>
              <div className="truncate text-xs text-text-3">{label}</div>
              <div
                className={cn(
                  "truncate text-lg leading-7 font-semibold tabular-nums sm:text-2xl sm:leading-8",
                  warn && "text-warning-text"
                )}
              >
                {value}
              </div>
            </>
          )
          const cls = cn("min-w-0 text-left", i > 0 && "border-l border-separator pl-2 sm:pl-4")
          return onClick ? (
            <button key={label} type="button" onClick={onClick} className={cn(cls, "cursor-pointer hover:opacity-80")}>
              {body}
            </button>
          ) : (
            <div key={label} className={cls}>
              {body}
            </div>
          )
        })}
      </div>
      {children && <div className="mt-3 border-t border-separator pt-3">{children}</div>}
    </div>
  )
}
