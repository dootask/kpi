"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { selectUsers } from "@dootask/tools"
import { Info, Loader2, RefreshCw } from "lucide-react"
import { toast } from "@/lib/dootask"
import { PageHeader } from "@/components/page-header"
import { LoadingInline } from "@/components/loading"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { pillClass, primaryCtaClass, secondaryCtaClass } from "@/components/ui/controls"
import {
  departmentApi,
  migrationApi,
  type Department,
  type MigrationDepartment,
  type MigrationEmployee,
  type MigrationEmployeeStatus,
  type MigrationState,
} from "@/lib/api"
import { useAuth } from "@/lib/auth-context"
import { useAppContext } from "@/lib/app-context"
import { cn, getErrorMessage } from "@/lib/utils"

const AUTO = "auto"
const HISTORY = "history"

type EmployeeFilter = "todo" | "ready" | "done" | "all"

const EMPLOYEE_FILTERS: { key: EmployeeFilter; label: string; match: (status: MigrationEmployeeStatus) => boolean }[] =
  [
    { key: "todo", label: "未对上", match: status => status === "unmatched" },
    { key: "ready", label: "待迁移", match: status => status === "matched" || status === "manual" },
    { key: "done", label: "已处理", match: status => status === "migrated" || status === "skipped" },
    { key: "all", label: "全部", match: () => true },
  ]

const EMPLOYEE_STATUS: Record<MigrationEmployeeStatus, { label: string; className: string }> = {
  matched: { label: "已对上", className: "bg-info-soft text-info-text" },
  manual: { label: "手动指定", className: "bg-info-soft text-info-text" },
  unmatched: { label: "未对上", className: "bg-warning-soft text-warning-text" },
  skipped: { label: "已跳过", className: "bg-fill text-text-2" },
  migrated: { label: "已迁移", className: "bg-primary-soft text-primary-text" },
}

function statusOf(employee: MigrationEmployee) {
  if (employee.status === "migrated" && employee.evaluation_count === 0) {
    return { label: "没有考核", className: "bg-fill text-text-2" }
  }
  return EMPLOYEE_STATUS[employee.status]
}

function evaluationText(employee: MigrationEmployee) {
  const { evaluation_count: total, migrated_count: migrated } = employee
  return migrated > 0 && migrated < total ? `${total} 份考核（已迁 ${migrated} 份）` : `${total} 份考核`
}

function matchText(employee: MigrationEmployee) {
  if (employee.status === "manual") return "手动指定"
  if (employee.match === "dootask_id") return "按关联账号"
  if (employee.match === "email") return "按邮箱"
  return ""
}

export default function MigrationPage() {
  const navigate = useNavigate()
  const { isHR, loading: authLoading, refreshUser } = useAuth()
  const { Confirm, Alert: showAlert } = useAppContext()
  const [state, setState] = useState<MigrationState | null>(null)
  const [departments, setDepartments] = useState<Department[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  const [filter, setFilter] = useState<EmployeeFilter>("todo")

  const fetchState = useCallback(async () => {
    setLoading(true)
    try {
      const [migration, tree] = await Promise.all([migrationApi.get(), departmentApi.getAll()])
      setState(migration.data)
      setDepartments(tree.data || [])
    } catch (error) {
      toast.error(getErrorMessage(error, "读取迁移数据失败"))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!authLoading && !isHR) navigate("/evaluations", { replace: true })
  }, [authLoading, isHR, navigate])

  useEffect(() => {
    if (!authLoading && isHR) fetchState()
  }, [authLoading, isHR, fetchState])

  const employees = useMemo(() => state?.employees ?? [], [state])
  const legacyDepartments = state?.departments ?? []
  const counts = useMemo(
    () => Object.fromEntries(EMPLOYEE_FILTERS.map(f => [f.key, employees.filter(e => f.match(e.status)).length])),
    [employees]
  ) as Record<EmployeeFilter, number>
  const filterMatch = EMPLOYEE_FILTERS.find(f => f.key === filter)!.match
  const visibleEmployees = employees.filter(employee => filterMatch(employee.status))
  const readyCount = counts.ready

  // 每次改完都重新拉一遍：员工对应会影响评分人、部门对应会影响考核部门
  const save = async (key: string, action: () => Promise<unknown>) => {
    setBusyId(key)
    try {
      await action()
      await fetchState()
      await refreshUser()
    } catch (error) {
      toast.error(getErrorMessage(error, "保存失败"))
    } finally {
      setBusyId(null)
    }
  }

  const assignEmployee = async (employee: MigrationEmployee) => {
    let ids: number[]
    try {
      ids = (
        await selectUsers({
          max: 1,
          title: `${employee.name} 对应的成员`,
          selected: employee.user ? [employee.user.id] : [],
          includeDisabled: true,
        })
      ).users
    } catch {
      return
    }
    if (ids.length === 0) return
    await save(`employee-${employee.legacy_id}`, () =>
      migrationApi.updateEmployee(employee.legacy_id, { action: "assign", user_id: ids[0] })
    )
  }

  const changeDepartment = (department: MigrationDepartment, value: string) =>
    save(`department-${department.legacy_id}`, () =>
      migrationApi.updateDepartment(
        department.legacy_id,
        value === AUTO || value === HISTORY ? { action: value } : { action: "assign", department_id: parseInt(value) }
      )
    )

  const run = async (legacyIds?: number[]) => {
    const count = legacyIds?.length ?? readyCount
    if (
      !legacyIds &&
      !(await Confirm(
        "开始迁移",
        `将迁移已对上的 ${count} 名员工的考核（含评分、邀请评分、评论）。迁移后不能撤销，确定开始吗？`
      ))
    ) {
      return
    }
    setRunning(true)
    try {
      const { data } = await migrationApi.run(legacyIds)
      await fetchState()
      await refreshUser()
      if (data.failed.length > 0) {
        showAlert(
          "部分迁移失败",
          `已迁移 ${data.employees} 人、${data.evaluations} 份考核。\n以下员工失败：\n${data.failed
            .map(item => `${item.name}：${item.error}`)
            .join("\n")}`
        )
      } else {
        toast.success(`已迁移 ${data.employees} 人、${data.evaluations} 份考核`)
      }
    } catch (error) {
      toast.error(getErrorMessage(error, "迁移失败"))
    } finally {
      setRunning(false)
    }
  }

  if (authLoading || (loading && !state)) {
    return <LoadingInline className="py-12" message="加载中..." />
  }

  if (!isHR) {
    return (
      <Alert variant="destructive" className="mt-4">
        <AlertTitle>权限不足</AlertTitle>
        <AlertDescription>只有HR可以迁移老数据。</AlertDescription>
      </Alert>
    )
  }

  if (!state?.has_legacy) {
    return (
      <div className="space-y-6">
        <PageHeader />
        <Alert>
          <Info className="size-4 text-info-text" aria-hidden="true" />
          <AlertTitle>没有需要迁移的老数据</AlertTitle>
          <AlertDescription>员工和部门已直接使用系统的成员和部门。</AlertDescription>
        </Alert>
      </div>
    )
  }

  return (
    <div className="space-y-3.5 pb-6">
      <PageHeader>
        <button type="button" onClick={fetchState} disabled={loading || running} className={secondaryCtaClass}>
          <RefreshCw className={cn("h-3.5 w-3.5 shrink-0", loading && "animate-spin")} />
          <span className="hidden sm:inline">刷新</span>
        </button>
        <button type="button" onClick={() => run()} disabled={running || readyCount === 0} className={primaryCtaClass}>
          {running && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          <span>迁移已对上的 {readyCount} 人</span>
        </button>
      </PageHeader>

      <Alert>
        <Info className="size-4 text-info-text" aria-hidden="true" />
        <AlertTitle>{state.pending ? "老版本的员工和部门需要对应到当前组织架构" : "老数据已全部处理"}</AlertTitle>
        <AlertDescription>
          <p>
            新版本直接使用系统的成员和部门。老员工按关联账号或邮箱自动对上，部门按名称自动对上；没对上的请手动指定，或跳过（这名员工的考核不迁移）。
          </p>
          <p>
            先确认部门，再迁移员工：考核会记到对应的部门上，没对上的部门保留原名作为历史部门。评分人、邀请人没对上的只保留姓名。
          </p>
          <p>
            旧版本的数据库只读取、不修改，退回旧版本时数据都还在。迁过的考核不会重复迁；退回旧版本期间新增的考核，升级回来后可以在这里接着迁。
          </p>
        </AlertDescription>
      </Alert>

      <Card className="overflow-hidden pb-0">
        <CardHeader>
          <CardTitle>部门对应（{legacyDepartments.length}）</CardTitle>
        </CardHeader>
        <CardContent className="divide-y divide-[var(--separator)] p-0">
          {legacyDepartments.length === 0 && (
            <p className="px-5 py-4 text-sm text-muted-foreground">老数据里没有部门</p>
          )}
          {legacyDepartments.map(department => {
            const key = `department-${department.legacy_id}`
            const value =
              department.status === "history"
                ? HISTORY
                : department.department
                  ? department.department.id.toString()
                  : ""
            return (
              <div
                key={department.legacy_id}
                className="flex flex-col gap-2 px-5 py-3.5 transition-colors hover:bg-[var(--block-hover)] sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">{department.name}</div>
                  <div className="text-xs text-text-3">
                    {department.employee_count} 名员工 ·{" "}
                    {department.status === "matched"
                      ? "按名称对上"
                      : department.status === "manual"
                        ? "手动指定"
                        : department.status === "history"
                          ? "保留为历史部门"
                          : "未对上，迁移时保留为历史部门"}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {busyId === key && <Loader2 className="size-4 animate-spin text-text-3" />}
                  <Select value={value} onValueChange={next => changeDepartment(department, next)} disabled={!!busyId}>
                    <SelectTrigger className="w-full sm:w-56">
                      <SelectValue placeholder="选择部门" />
                    </SelectTrigger>
                    <SelectContent>
                      {department.status === "manual" || department.status === "history" ? (
                        <SelectItem value={AUTO}>恢复自动匹配</SelectItem>
                      ) : null}
                      <SelectItem value={HISTORY}>保留为历史部门</SelectItem>
                      {departments.map(item => (
                        <SelectItem key={item.id} value={item.id.toString()}>
                          {item.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )
          })}
        </CardContent>
      </Card>

      <Card className="overflow-hidden pb-0">
        <CardHeader className="gap-3">
          <CardTitle>员工对应（{employees.length}）</CardTitle>
          <div className="flex flex-wrap gap-2">
            {EMPLOYEE_FILTERS.map(item => (
              <button
                key={item.key}
                type="button"
                className={pillClass(filter === item.key)}
                onClick={() => setFilter(item.key)}
              >
                <span>{item.label}</span>
                <span className="tabular-nums opacity-80">{counts[item.key]}</span>
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="divide-y divide-[var(--separator)] p-0">
          {visibleEmployees.length === 0 && <p className="px-5 py-4 text-sm text-muted-foreground">没有这类员工</p>}
          {visibleEmployees.map(employee => {
            const key = `employee-${employee.legacy_id}`
            const status = statusOf(employee)
            // 已有考核迁过去的不能再换人
            const locked = employee.migrated_count > 0
            const ready = employee.status === "matched" || employee.status === "manual"
            const busy = busyId === key
            return (
              <div
                key={employee.legacy_id}
                className="flex flex-col gap-2 px-5 py-3.5 transition-colors hover:bg-[var(--block-hover)] lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium">{employee.name}</span>
                    <Badge className={status.className}>{status.label}</Badge>
                    {!employee.is_active && <Badge variant="secondary">已离职</Badge>}
                  </div>
                  <div className="truncate text-xs text-text-3">
                    {[employee.email, employee.department_name, employee.position, evaluationText(employee)]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                  {employee.user && (
                    <div className="truncate text-sm text-text-2">
                      → {employee.user.name}
                      {employee.user.email && <span className="text-text-3">（{employee.user.email}）</span>}
                      {matchText(employee) && <span className="text-text-3"> · {matchText(employee)}</span>}
                    </div>
                  )}
                </div>
                {employee.status !== "migrated" && (
                  <div className="flex flex-wrap items-center gap-2">
                    {busy && <Loader2 className="size-4 animate-spin text-text-3" />}
                    {!locked && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!!busyId || running}
                        onClick={() => assignEmployee(employee)}
                      >
                        {employee.user ? "改为其他人" : "指定成员"}
                      </Button>
                    )}
                    {employee.status === "skipped" || (employee.status === "manual" && !locked) ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={!!busyId || running}
                        onClick={() =>
                          save(key, () => migrationApi.updateEmployee(employee.legacy_id, { action: "auto" }))
                        }
                      >
                        恢复自动
                      </Button>
                    ) : null}
                    {employee.status !== "skipped" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={!!busyId || running}
                        onClick={() =>
                          save(key, () => migrationApi.updateEmployee(employee.legacy_id, { action: "skip" }))
                        }
                      >
                        跳过
                      </Button>
                    )}
                    {ready && (
                      <Button size="sm" disabled={!!busyId || running} onClick={() => run([employee.legacy_id])}>
                        迁移
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </CardContent>
      </Card>
    </div>
  )
}
