"use client"

import { StatStrip } from "@/components/stat-strip"
import { PageHeader } from "@/components/page-header"
import { useState, useEffect, useCallback } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { primaryCtaClass, segmentClass, segmentFieldClass, segmentListClass } from "@/components/ui/controls"
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
  Area,
  AreaChart,
} from "recharts"
import {
  ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart"
import {
  Award,
  BarChart3,
  PieChart as PieChartIcon,
  LineChart as LineChartIcon,
  Calendar,
  Download,
} from "lucide-react"
import { statisticsApi, exportApi, type DashboardStats, type StatisticsResponse } from "@/lib/api"
import { cn, getPeriodValue, formatScore } from "@/lib/utils"
import { useAppContext } from "@/lib/app-context"
import { LoadingInline } from "@/components/loading"
import { useNotification } from "@/lib/notification-context"
import { downloadFile } from "@/lib/dootask"

const PERIOD_OPTIONS = [
  ["monthly", "月度"],
  ["quarterly", "季度"],
  ["yearly", "年度"],
] as const

export default function StatisticsPage() {
  const { getStatusBadge } = useAppContext()
  const { onMessage } = useNotification()
  const [dashboardStats, setDashboardStats] = useState<DashboardStats | null>(null)
  const [statisticsData, setStatisticsData] = useState<StatisticsResponse | null>(null)
  const [loading, setLoading] = useState(true)

  const getDefaultPeriodInfo = useCallback((period: string) => {
    const now = new Date()

    switch (period) {
      case "yearly":
        return {
          year: now.getFullYear(),
          month: now.getMonth() + 1,
          quarter: Math.floor(now.getMonth() / 3) + 1,
        }
      case "quarterly": {
        const lastQuarter = new Date(now.getFullYear(), now.getMonth() - 3, 1)
        return {
          year: lastQuarter.getFullYear(),
          month: lastQuarter.getMonth() + 1,
          quarter: Math.floor(lastQuarter.getMonth() / 3) + 1,
        }
      }
      case "monthly":
      default: {
        const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1)
        return {
          year: lastMonth.getFullYear(),
          month: lastMonth.getMonth() + 1,
          quarter: Math.floor(lastMonth.getMonth() / 3) + 1,
        }
      }
    }
  }, [])

  const defaultInfo = getDefaultPeriodInfo("monthly")

  const [selectedYear, setSelectedYear] = useState(defaultInfo.year)
  const [selectedPeriod, setSelectedPeriod] = useState("monthly")
  const [selectedMonth, setSelectedMonth] = useState(defaultInfo.month)
  const [selectedQuarter, setSelectedQuarter] = useState(defaultInfo.quarter)

  const departmentStats = (statisticsData?.departmentStats || []).map(stat =>
    stat.deleted ? { ...stat, name: `${stat.name}（已删除）` } : stat
  )

  const chartConfig = {
    total: { label: "总数" },
    completed: { label: "已完成" },
    pending: { label: "待处理" },
    avg_score: { label: "平均分" },
    evaluations: { label: "考核数量" },
    completion_rate: { label: "完成率 %" },
  } satisfies ChartConfig

  const fetchStatisticsData = useCallback(async () => {
    try {
      setLoading(true)
      const filterParams = {
        year: selectedYear.toString(),
        period: selectedPeriod,
        month: selectedPeriod === "monthly" ? selectedMonth.toString() : undefined,
        quarter: selectedPeriod === "quarterly" ? selectedQuarter.toString() : undefined,
      }

      const [dashboardResponse, statisticsResponse] = await Promise.all([
        statisticsApi.getDashboard(filterParams),
        statisticsApi.getData(filterParams),
      ])

      setDashboardStats(dashboardResponse.data)
      setStatisticsData(statisticsResponse.data)
    } catch (error) {
      console.error("获取统计数据失败:", error)
    } finally {
      setLoading(false)
    }
  }, [selectedYear, selectedPeriod, selectedMonth, selectedQuarter])

  useEffect(() => {
    const newDefaultInfo = getDefaultPeriodInfo(selectedPeriod)
    setSelectedYear(newDefaultInfo.year)
    setSelectedMonth(newDefaultInfo.month)
    setSelectedQuarter(newDefaultInfo.quarter)
  }, [selectedPeriod, getDefaultPeriodInfo])

  useEffect(() => {
    fetchStatisticsData()
  }, [selectedYear, selectedPeriod, selectedMonth, selectedQuarter, fetchStatisticsData])

  const handleExport = async () => {
    try {
      const response = await exportApi.period(selectedPeriod, {
        year: selectedYear.toString(),
        month: selectedPeriod === "monthly" ? selectedMonth.toString() : undefined,
        quarter: selectedPeriod === "quarterly" ? selectedQuarter.toString() : undefined,
      })

      await downloadFile(response.file_url)
    } catch (error) {
      console.error("导出失败:", error)
    }
  }

  useEffect(() => {
    const unsubscribe = onMessage(message => {
      if (message.type.includes("evaluation") || message.type.includes("score")) {
        fetchStatisticsData()
      }
    })

    return unsubscribe
  }, [onMessage, fetchStatisticsData])

  if (loading && !statisticsData) {
    return <LoadingInline className="py-12" message="加载中..." />
  }

  return (
    <div className="space-y-3.5 pb-6">
      <PageHeader>
        <button type="button" onClick={handleExport} className={primaryCtaClass}>
          <Download className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden sm:inline">导出报告</span>
          <span className="sm:hidden">导出</span>
        </button>
      </PageHeader>

      {/* 周期与时间筛选条 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl bg-[var(--block)] p-3">
        <div className={cn(segmentListClass, "max-sm:w-full")}>
          {PERIOD_OPTIONS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={cn(segmentClass(selectedPeriod === value), "max-sm:flex-1")}
              onClick={() => setSelectedPeriod(value)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          {loading && <LoadingInline />}
          <Select value={selectedYear.toString()} onValueChange={value => setSelectedYear(parseInt(value))}>
            <SelectTrigger className={cn(segmentFieldClass, "w-auto max-sm:flex-1")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: 10 }, (_, i) => {
                const year = new Date().getFullYear() - i
                return (
                  <SelectItem key={year} value={year.toString()}>
                    {year}年
                  </SelectItem>
                )
              })}
            </SelectContent>
          </Select>

          {selectedPeriod === "monthly" && (
            <Select value={selectedMonth.toString()} onValueChange={value => setSelectedMonth(parseInt(value))}>
              <SelectTrigger className={cn(segmentFieldClass, "w-auto max-sm:flex-1")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Array.from({ length: 12 }, (_, i) => (
                  <SelectItem key={i + 1} value={(i + 1).toString()}>
                    {i + 1}月
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {selectedPeriod === "quarterly" && (
            <Select value={selectedQuarter.toString()} onValueChange={value => setSelectedQuarter(parseInt(value))}>
              <SelectTrigger className={cn(segmentFieldClass, "w-auto max-sm:flex-1")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1">第1季度</SelectItem>
                <SelectItem value="2">第2季度</SelectItem>
                <SelectItem value="3">第3季度</SelectItem>
                <SelectItem value="4">第4季度</SelectItem>
              </SelectContent>
            </Select>
          )}
        </div>
      </div>

      <StatStrip
        items={[
          { label: "员工总数", value: dashboardStats?.total_employees || 0 },
          { label: "考核总数", value: dashboardStats?.total_evaluations || 0 },
          {
            label: "完成率",
            value: `${
              dashboardStats?.total_evaluations
                ? Math.round((dashboardStats.completed_evaluations / dashboardStats.total_evaluations) * 100)
                : 0
            }%`,
            tone: "primary",
          },
          { label: "平均得分", value: dashboardStats ? formatScore(dashboardStats.average_score) : 0, tone: "info" },
        ]}
      />

      {/* 数据分析图表 */}
      <Tabs defaultValue="departments" className="space-y-3.5">
        <TabsList className="max-w-full overflow-x-auto">
          <TabsTrigger value="departments">部门分析</TabsTrigger>
          <TabsTrigger value="trends">趋势分析</TabsTrigger>
          <TabsTrigger value="distribution">分数分布</TabsTrigger>
          <TabsTrigger value="performance">绩效排名</TabsTrigger>
        </TabsList>

        <TabsContent value="departments" className="space-y-3.5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-[var(--primary-text)]" />
                部门考核统计
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ChartContainer config={chartConfig} className="h-80 w-full">
                <BarChart data={departmentStats}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="name" tickLine={false} axisLine={false} />
                  <YAxis tickLine={false} axisLine={false} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Bar dataKey="total" fill="var(--chart-1)" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="completed" fill="var(--chart-2)" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="pending" fill="var(--chart-3)" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ChartContainer>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>部门平均分对比</CardTitle>
            </CardHeader>
            <CardContent>
              <ChartContainer config={chartConfig} className="h-64 w-full">
                <BarChart data={departmentStats}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="name" tickLine={false} axisLine={false} />
                  <YAxis domain={[0, 100]} tickLine={false} axisLine={false} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Bar dataKey="avg_score" fill="var(--chart-4)" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ChartContainer>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="trends" className="space-y-3.5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <LineChartIcon className="h-4 w-4 text-[var(--info-text)]" />
                月度趋势分析
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ChartContainer config={chartConfig} className="h-80 w-full">
                <LineChart data={statisticsData?.monthlyTrends || []}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="month" tickLine={false} axisLine={false} />
                  <YAxis yAxisId="left" tickLine={false} axisLine={false} />
                  <YAxis yAxisId="right" orientation="right" tickLine={false} axisLine={false} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Line yAxisId="left" type="monotone" dataKey="evaluations" stroke="var(--chart-1)" strokeWidth={2} />
                  <Line yAxisId="right" type="monotone" dataKey="avg_score" stroke="var(--chart-4)" strokeWidth={2} />
                </LineChart>
              </ChartContainer>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>完成率趋势</CardTitle>
            </CardHeader>
            <CardContent>
              <ChartContainer config={chartConfig} className="h-64 w-full">
                <AreaChart data={statisticsData?.monthlyTrends || []}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="month" tickLine={false} axisLine={false} />
                  <YAxis tickLine={false} axisLine={false} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Area
                    type="monotone"
                    dataKey="completion_rate"
                    stroke="var(--chart-1)"
                    fill="var(--chart-1)"
                    fillOpacity={0.2}
                  />
                </AreaChart>
              </ChartContainer>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="distribution" className="space-y-3.5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <PieChartIcon className="h-4 w-4 text-[var(--violet-text)]" />
                分数分布
              </CardTitle>
            </CardHeader>
            <CardContent>
              {(statisticsData?.scoreDistribution || []).every(item => item.count === 0) ? (
                <div className="flex h-72 items-center justify-center">
                  <div className="text-center">
                    <PieChartIcon className="mx-auto mb-3 h-10 w-10 text-text-3" />
                    <p className="text-sm font-medium text-foreground">暂无分数分布数据</p>
                    <p className="mt-1 text-xs text-text-3">当前时期内没有完成的考核记录</p>
                  </div>
                </div>
              ) : (
                <ChartContainer config={chartConfig} className="h-80 w-full">
                  <PieChart>
                    <Pie
                      data={(statisticsData?.scoreDistribution || []).map(item => ({
                        ...item,
                        name: item.range + "分",
                      }))}
                      cx="50%"
                      cy="50%"
                      labelLine={false}
                      label={({ range, count }) => (count > 0 ? `${range}分: ${count}人` : null)}
                      outerRadius={84}
                      fill="var(--chart-1)"
                      dataKey="count"
                    >
                      {(statisticsData?.scoreDistribution || []).map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <ChartTooltip content={<ChartTooltipContent />} />
                  </PieChart>
                </ChartContainer>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="performance" className="space-y-3.5">
          <Card className="overflow-hidden pb-0">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Award className="h-4 w-4 text-[var(--warning-text)]" />
                绩效排名
              </CardTitle>
            </CardHeader>
            <CardContent className="px-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>排名</TableHead>
                    <TableHead>姓名</TableHead>
                    <TableHead>部门</TableHead>
                    <TableHead>平均分</TableHead>
                    <TableHead>考核次数</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(statisticsData?.topPerformers?.length || 0) === 0 && (
                    <TableRow>
                      <TableCell colSpan={5} className="py-10 text-center text-xs text-text-3">
                        暂无数据
                      </TableCell>
                    </TableRow>
                  )}
                  {(statisticsData?.topPerformers || []).map((performer, index) => (
                    <TableRow key={performer.name}>
                      <TableCell>
                        <div className="flex items-center gap-1.5 font-medium tabular-nums">
                          {index < 3 && <Award className="h-4 w-4 text-[var(--warning)]" />}
                          {index + 1}
                        </div>
                      </TableCell>
                      <TableCell className="font-medium text-foreground">{performer.name}</TableCell>
                      <TableCell className="text-text-2">{performer.department}</TableCell>
                      <TableCell>
                        <div className="text-base font-semibold text-foreground tabular-nums">
                          {formatScore(performer.score)}
                        </div>
                      </TableCell>
                      <TableCell className="text-text-2 tabular-nums">{performer.evaluations}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* 最近考核记录 */}
      <Card className="overflow-hidden pb-0">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-[var(--info-text)]" />
            最近考核记录
          </CardTitle>
        </CardHeader>
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>员工</TableHead>
                <TableHead>部门</TableHead>
                <TableHead>考核模板</TableHead>
                <TableHead>周期</TableHead>
                <TableHead>得分</TableHead>
                <TableHead>状态</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(statisticsData?.recentEvaluations?.length || 0) === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-xs text-text-3">
                    暂无数据
                  </TableCell>
                </TableRow>
              )}
              {(statisticsData?.recentEvaluations || []).map(evaluation => (
                <TableRow key={evaluation.id}>
                  <TableCell className="font-medium text-foreground">{evaluation.employee}</TableCell>
                  <TableCell className="text-text-2">{evaluation.department}</TableCell>
                  <TableCell className="text-foreground">{evaluation.template}</TableCell>
                  <TableCell className="text-xs text-text-2">{getPeriodValue(evaluation)}</TableCell>
                  <TableCell>
                    <div className="text-base font-semibold text-foreground tabular-nums">
                      {formatScore(evaluation.score)}
                    </div>
                  </TableCell>
                  <TableCell>{getStatusBadge(evaluation.status)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
