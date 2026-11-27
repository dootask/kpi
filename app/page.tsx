"use client"

import { useState, useEffect } from "react"
import { BarChart3, ChevronRight, ClipboardList, FileText, Scale, type LucideIcon } from "lucide-react"
import { statisticsApi, type DashboardStats } from "@/lib/api"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useAppContext } from "@/lib/app-context"
import { LoadingInline } from "@/components/loading"
import { useNotification } from "@/lib/notification-context"
import { cn, EVALUATION_STATUS_LABELS, formatScore } from "@/lib/utils"
import { PageHeader } from "@/components/page-header"
import { StatStrip } from "@/components/stat-strip"

/** 快捷入口（手机）：图标、名称、色调 */
const QUICK_LINKS: ReadonlyArray<readonly [LucideIcon, string, string, string]> = [
  [FileText, "考核管理", "/evaluations", "bg-info-soft text-info-text"],
  [ClipboardList, "KPI模板", "/templates", "bg-primary-soft text-primary-text"],
  [BarChart3, "统计分析", "/statistics", "bg-violet-soft text-violet-text"],
  [Scale, "绩效规则", "/performance-rules", "bg-warning-soft text-warning-text"],
]

export default function Dashboard() {
  const router = useRouter()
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
      // 当收到评估相关事件时，重新获取统计数据
      if (message.type.includes("evaluation") || message.type.includes("score")) {
        fetchDashboardStats()
      }
    })

    return unsubscribe
  }, [onMessage])

  if (loading) {
    return <LoadingInline className="py-8" message="加载中..." />
  }

  const pending = stats?.pending_evaluations || 0
  const total = stats?.total_evaluations || 0
  const completed = stats?.completed_evaluations || 0
  const rate = total ? Math.round((completed / total) * 100) : 0
  const recent = stats?.recent_evaluations?.slice(0, 5) ?? []

  const recentCard = (
    <section className="h-full rounded-2xl bg-card p-4">
      <div className="mb-1 flex items-center">
        <h2 className="flex-1 font-semibold">最近评估</h2>
        {recent.length > 0 && (
          <Link href="/evaluations" className="flex items-center text-sm text-text-3 hover:text-foreground">
            查看全部
            <ChevronRight className="size-4" />
          </Link>
        )}
      </div>
      {recent.length > 0 ? (
        <div className="divide-y divide-separator">
          {recent.map(evaluation => (
            <Link
              key={evaluation.id}
              href={`/evaluations?evaluation_id=${evaluation.id}`}
              className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-fill-hover"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-fill-button text-sm text-text-2">
                {evaluation.employee?.name?.slice(0, 1) || "?"}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate font-medium">{evaluation.employee?.name}</span>
                  <span className="shrink-0">{getStatusBadge(evaluation.status)}</span>
                </div>
                <div className="truncate text-xs text-text-3">
                  {[evaluation.department?.name, evaluation.employee?.position].filter(Boolean).join(" · ")}
                </div>
              </div>
              <span className="shrink-0 text-base font-semibold tabular-nums">
                {formatScore(evaluation.total_score)}
              </span>
            </Link>
          ))}
        </div>
      ) : (
        <div className="py-8 text-center text-sm text-text-3">暂无评估记录</div>
      )}
    </section>
  )

  return (
    <div className="space-y-3">
      <PageHeader />

      <StatStrip
        items={[
          { label: "员工", value: stats?.total_employees || 0 },
          { label: "部门", value: stats?.total_departments || 0 },
          {
            label: "待处理",
            value: pending,
            warn: pending > 0,
            onClick: pending > 0 ? () => router.push("/evaluations") : undefined,
          },
          { label: "平均分", value: stats ? formatScore(stats.average_score) : "0" },
        ]}
      >
        <div className="flex items-center gap-3 text-sm text-text-2">
          <span className="shrink-0">
            已完成 <b className="font-semibold text-foreground tabular-nums">{completed}</b> / {total}
          </span>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-fill">
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${rate}%` }} />
          </div>
          <b className="shrink-0 font-semibold text-foreground tabular-nums">{rate}%</b>
        </div>
      </StatStrip>

      {/* 手机：快捷入口宫格在最近评估上面 */}
      <nav className="grid grid-cols-4 gap-1 rounded-2xl bg-card p-2 md:hidden">
        {QUICK_LINKS.map(([Icon, name, href, tone]) => (
          <Link
            key={href}
            href={href}
            className="flex flex-col items-center gap-1.5 rounded-xl py-1.5 text-xs text-text-2 active:bg-fill-pressed"
          >
            <span className={cn("flex size-11 items-center justify-center rounded-xl", tone)}>
              <Icon className="size-5" />
            </span>
            {name}
          </Link>
        ))}
      </nav>

      <div className="grid gap-3 lg:grid-cols-3">
        <div className="lg:col-span-2">{recentCard}</div>
        {/* 电脑：右栏按状态看考核走到哪一步（快捷入口侧栏里都有，不重复放） */}
        <section className="rounded-2xl bg-card p-4 max-md:hidden">
          <h2 className="mb-3 font-semibold">考核进度</h2>
          {total > 0 ? (
            <div className="space-y-3.5">
              {Object.entries(EVALUATION_STATUS_LABELS).map(([status, label]) => {
                const count = stats?.status_counts?.[status] || 0
                return (
                  <div key={status}>
                    <div className="mb-1.5 flex items-center text-sm">
                      <span className="flex-1 text-text-2">{label}</span>
                      <span className="font-semibold tabular-nums">{count}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-fill">
                      <div
                        className="h-full rounded-full bg-primary transition-all"
                        style={{ width: `${(count / total) * 100}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="py-8 text-center text-sm text-text-3">暂无考核</div>
          )}
        </section>
      </div>
    </div>
  )
}
