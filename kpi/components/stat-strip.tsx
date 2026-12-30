import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

export interface StatItem {
  label: string
  value: ReactNode
  /** 需要关注（如待处理大于 0）：数字用警示色 */
  warn?: boolean
  /** 语义色调提示 */
  tone?: "default" | "primary" | "info" | "warning"
  onClick?: () => void
}

/** 概览 KPI 卡片组：无边框 rounded-2xl 色块分层，手机 2x2，桌面 4 列；children 作为附加进度区 */
export function StatStrip({ items, children }: { items: StatItem[]; children?: ReactNode }) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {items.map(({ label, value, warn, tone, onClick }) => {
          const valueColor = warn
            ? "text-[var(--warning-text)]"
            : tone === "primary"
              ? "text-[var(--primary-text)]"
              : tone === "info"
                ? "text-[var(--info-text)]"
                : tone === "warning"
                  ? "text-[var(--warning-text)]"
                  : "text-foreground"

          const content = (
            <>
              <div className="truncate text-xs font-medium text-text-3">{label}</div>
              <div className={cn("mt-1.5 truncate text-2xl leading-tight font-semibold tabular-nums", valueColor)}>
                {value}
              </div>
            </>
          )

          const baseCls = "min-w-0 rounded-2xl bg-[var(--block)] p-4 text-left transition-colors"

          return onClick ? (
            <button
              key={label}
              type="button"
              onClick={onClick}
              className={cn(baseCls, "kpi-card-hover cursor-pointer")}
            >
              {content}
            </button>
          ) : (
            <div key={label} className={baseCls}>
              {content}
            </div>
          )
        })}
      </div>
      {children && <div className="rounded-2xl bg-[var(--block)] px-4 py-3.5">{children}</div>}
    </div>
  )
}
