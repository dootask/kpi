"use client"

import { useState, useEffect } from "react"
import { BarChart3, ChevronRight, ClipboardList, FileText, Plus, Scale, type LucideIcon } from "lucide-react"
import { statisticsApi, type DashboardStats } from "@/lib/api"
import { Link, useNavigate } from "react-router-dom"
import { useAppContext } from "@/lib/app-context"
import { useAuth } from "@/lib/auth-context"
import { LoadingInline } from "@/components/loading"
import { useNotification } from "@/lib/notification-context"
import { cn, EVALUATION_STATUS_LABELS, formatScore } from "@/lib/utils"
import { PageHeader } from "@/components/page-header"
import { StatStrip } from "@/components/stat-strip"
import { primaryCtaClass } from "@/components/ui/controls"

/** 快捷入口（手机）：图标、名称、路径、色调 */
const QUICK_LINKS: ReadonlyArray<readonly [LucideIcon, string, string, string]> = [
  [FileText, "考核管理", "/evaluations", "bg-[var(--info-soft)] text-[var(--info-text)]"],
  [ClipboardList, "KPI模板", "/templates", "bg-[var(--primary-soft)] text-[var(--primary-text)]"],
  [BarChart3, "统计分析", "/statistics", "bg-[var(--violet-soft)] text-[var(--violet-text)]"],
  [Scale, "绩效规则", "/performance-rules", "bg-[var(--warning-soft)] text-[var(--warning-text)]"],
]

const STATUS_BAR_COLORS: Record<string, string> = {
  pending: "bg-[var(--warning)]",
  self_evaluated: "bg-[var(--info)]",
  manager_evaluated: "bg-[var(--violet)]",
  pending_confirm: "bg-[var(--danger)]",
  completed: "bg-[var(--brand)]",
}

export default function Dashboard() {
  const navigate = useNavigate()
  const { isHR } = useAuth()
  const { getStatusBadge } = useAppContext()
  const { onMessage } = useNotification()
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [loading, setLoading] = useState(true)

  // 获取仪表板统计数据
  const fetchDashboardStats = async () => {
    try {
      const response = await statisticsApi.getDashboard()
      setStats(response.data)
    } catch (error) {
      console.error("获取统计数据失败:", error)
    }
    setLoading(false)
  }

  useEffect(() => {
    fetchDashboardStats()
  }, [])

  // 监听实时通知事件
  useEffect(() => {
    const unsubscribe = onMessage(message => {
      if (message.type.includes("evaluation") || message.type.includes("score")) {
        fetchDashboardStats()
      }
    })

    return unsubscribe
  }, [onMessage])

  if (loading) {
    return <LoadingInline className="py-12" message="加载中..." />
  }

  const pending = stats?.pending_evaluations || 0
  const total = stats?.total_evaluations || 0
  const completed = stats?.completed_evaluations || 0
  const rate = total ? Math.round((completed / total) * 100) : 0
  const recent = stats?.recent_evaluations?.slice(0, 5) ?? []

  const recentCard = (
    <section className="h-full overflow-hidden rounded-2xl bg-[var(--block)]">
      <div className="flex items-center justify-between px-5 pt-5 pb-3">
        <h2 className="text-[15px] font-semibold text-foreground">最近评估</h2>
        {recent.length > 0 && (
          <Link
            to="/evaluations"
            className="inline-flex items-center gap-0.5 rounded-full px-2.5 py-1 text-xs font-medium text-text-2 transition-colors hover:bg-[var(--fill)] hover:text-foreground"
          >
            <span>查看全部</span>
            <ChevronRight className="size-3.5" />
          </Link>
        )}
      </div>
      {recent.length > 0 ? (
        <div className="divide-y divide-[var(--separator)]">
          {recent.map(evaluation => (
            <Link
              key={evaluation.id}
              to={`/evaluations?evaluation_id=${evaluation.id}`}
              className="flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-[var(--block-hover)] active:bg-[var(--fill-pressed)]"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-sm font-semibold text-[var(--primary-text)]">
                {evaluation.employee?.name?.slice(0, 1) || "?"}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-sm font-medium text-foreground">{evaluation.employee?.name}</span>
                  <span className="shrink-0">{getStatusBadge(evaluation.status)}</span>
                </div>
                <div className="mt-0.5 truncate text-xs text-text-3">
                  {[evaluation.department?.name, evaluation.employee?.position].filter(Boolean).join(" · ")}
                </div>
              </div>
              <div className="shrink-0 text-right">
                <span className="text-base font-semibold text-foreground tabular-nums">
                  {formatScore(evaluation.total_score)}
                </span>
                <span className="ml-0.5 text-xs text-text-3">分</span>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <div className="px-5 py-12 text-center text-xs text-text-3">暂无评估记录</div>
      )}
    </section>
  )

  return (
    <div className="space-y-3.5 pb-6">
      {isHR && (
        <PageHeader>
          <button
            type="button"
            onClick={() => navigate("/evaluations?create=1")}
            className={primaryCtaClass}
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">发起考核</span>
            <span className="sm:hidden">发起</span>
          </button>
        </PageHeader>
      )}

      <StatStrip
        items={[
          { label: "员工总数", value: stats?.total_employees || 0 },
          { label: "覆盖部门", value: stats?.total_departments || 0 },
          {
            label: "待处理考核",
            value: pending,
            warn: pending > 0,
            onClick: pending > 0 ? () => navigate("/evaluations") : undefined,
          },
          { label: "平均得分", value: stats ? formatScore(stats.average_score) : "0", tone: "primary" },
        ]}
      >
        <div className="flex items-center gap-3 text-xs text-text-2">
          <span className="shrink-0">
            已完成 <b className="font-semibold text-foreground tabular-nums">{completed}</b> / {total}
          </span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--fill)]">
            <div className="h-full rounded-full bg-[var(--brand)] transition-all duration-300" style={{ width: `${rate}%` }} />
          </div>
          <b className="shrink-0 font-semibold text-[var(--primary-text)] tabular-nums">{rate}%</b>
        </div>
      </StatStrip>

      {/* 手机端快捷入口宫格 */}
      <nav className="grid grid-cols-4 gap-1.5 rounded-2xl bg-[var(--block)] p-2.5 md:hidden">
        {QUICK_LINKS.map(([Icon, name, href, tone]) => (
          <Link
            key={href}
            to={href}
            className="flex flex-col items-center gap-1.5 rounded-xl py-2 text-xs font-medium text-text-2 active:bg-[var(--fill-pressed)]"
          >
            <span className={cn("flex size-10 items-center justify-center rounded-xl", tone)}>
              <Icon className="size-4" />
            </span>
            <span className="truncate">{name}</span>
          </Link>
        ))}
      </nav>

      <div className="grid gap-3.5 lg:grid-cols-3">
        <div className="lg:col-span-2">{recentCard}</div>
        {/* 考核阶段分布 */}
        <section className="rounded-2xl bg-[var(--block)] p-5">
          <h2 className="mb-4 text-[15px] font-semibold text-foreground">考核进度分布</h2>
          {total > 0 ? (
            <div className="space-y-4">
              {Object.entries(EVALUATION_STATUS_LABELS).map(([status, label]) => {
                const count = stats?.status_counts?.[status] || 0
                const pct = Math.round((count / total) * 100)
                return (
                  <div key={status}>
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="font-medium text-text-2">{label}</span>
                      <span className="font-semibold text-foreground tabular-nums">
                        {count} <span className="font-normal text-text-3">({pct}%)</span>
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-[var(--fill)]">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all duration-300",
                          STATUS_BAR_COLORS[status] || "bg-[var(--brand)]"
                        )}
                        style={{ width: `${(count / total) * 100}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-text-3">暂无考核数据</div>
          )}
        </section>
      </div>
    </div>
  )
}
