"use client"

import { StatStrip } from "@/components/stat-strip"
import { PageHeader } from "@/components/page-header"
import { useState, useEffect, useMemo, useRef, useCallback } from "react"
import { useLocation, useNavigate, useSearchParams } from "react-router-dom"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { primaryCtaClass, secondaryCtaClass, segmentClass, segmentFieldClass, segmentListClass } from "@/components/ui/controls"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import {
  AlertTriangle,
  Plus,
  Eye,
  Edit2,
  Save,
  MessageCircle,
  Lock,
  Globe,
  Trash2,
  RefreshCcw,
  RotateCcw,
  Loader2,
  XCircle,
  Zap,
} from "lucide-react"
import {
  evaluationApi,
  scoreApi,
  templateApi,
  commentApi,
  invitationApi,
  performanceRuleApi,
  type KPIEvaluation,
  type KPIScore,
  type KPITemplate,
  type EvaluationComment,
  type EvaluationInvitation,
  type InvitedScore,
  type PaginatedResponse,
  type EvaluationPaginationParams,
  type EvaluationPaginatedResponse,
  type EvaluationStats,
  type PerformanceRule,
  type Department,
  type Person,
  departmentApi,
} from "@/lib/api"
import { useAuth } from "@/lib/auth-context"
import { useAppContext } from "@/lib/app-context"
import { useUnreadContext } from "@/lib/unread-context"
import { useNotification } from "@/lib/notification-context"
import {
  generateInputPlaceholder,
  getErrorMessage,
  getPeriodValue,
  isUnknown,
  scoreInputValidation,
  formatScore,
  cn,
  EVALUATION_STATUS_LABELS,
} from "@/lib/utils"
import { EvaluatorPicker } from "@/components/evaluator-picker"
import { EvaluationScopeFilter, MemberPicker } from "@/components/member-picker"
import { Pagination, usePagination } from "@/components/pagination"
import { LoadingInline } from "@/components/loading"
import { toast } from "@/lib/dootask"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

const VIEW_TABS = [
  ["my", "我的"],
  ["team", "团队"],
  ["all", "全部"],
] as const

// 计算上个月和对应年份的函数
const getLastMonth = () => {
  const now = new Date()
  const currentMonth = now.getMonth() + 1 // 1-12
  const currentYear = now.getFullYear()
  
  if (currentMonth === 1) {
    // 如果当前是1月，上个月是12月，年份减1
    return { month: 12, year: currentYear - 1 }
  } else {
    // 否则月份减1，年份不变
    return { month: currentMonth - 1, year: currentYear }
  }
}

// 员工所在的部门（考核部门只能从这里选）
function departmentsOf(person: Person, departments: Department[]) {
  return departments.filter(department => person.department_ids?.includes(department.id))
}

export default function EvaluationsPage() {
  const { Alert, Confirm, getStatusBadge, isTouch } = useAppContext()
  const { refreshUnreadEvaluations } = useUnreadContext()
  const { user: currentUser, isManager, isHR } = useAuth()
  const { onMessage } = useNotification()
  const detailsRef = useRef<HTMLDivElement>(null)

  const [evaluations, setEvaluations] = useState<KPIEvaluation[]>([])
  const [templates, setTemplates] = useState<KPITemplate[]>([])
  const [dialogOpen, setDialogOpen] = useState(false)
  const [scoreDialogOpen, setScoreDialogOpen] = useState(false)
  const [submitObjectionDialogOpen, setSubmitObjectionDialogOpen] = useState(false) // 员工提交异议对话框
  const [handleObjectionDialogOpen, setHandleObjectionDialogOpen] = useState(false) // HR处理异议对话框
  const [selectedEvaluation, setSelectedEvaluation] = useState<KPIEvaluation | null>(null)
  const [scores, setScores] = useState<KPIScore[]>([])
  const [activeTab, setActiveTab] = useState("details")

  const [isSubmittingSelfEvaluation, setIsSubmittingSelfEvaluation] = useState(false)
  const [isSubmittingObjection, setIsSubmittingObjection] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  
  // 员工提交异议表单状态
  const [submitObjectionForm, setSubmitObjectionForm] = useState({
    reason: "",
  })
  
  // HR处理异议表单状态
  const [handleObjectionForm, setHandleObjectionForm] = useState({
    adjustedScore: "",
    reason: "",
  })

  // 分页相关状态
  const [paginationData, setPaginationData] = useState<EvaluationPaginatedResponse | null>(null)
  const [statusFilter, setStatusFilter] = useState<string>("all")
  const [employeeFilter, setEmployeeFilter] = useState<string>("all")
  
  // 统计数据状态（从后端获取的汇总数据）
  const [statsData, setStatsData] = useState<EvaluationStats | null>(null)

  // 添加绩效视图Tab相关状态
  const [viewTab, setViewTab] = useState<"my" | "team" | "all">("my") // 默认显示我的绩效

  // 使用分页Hook
  const { currentPage, pageSize, setCurrentPage, handlePageSizeChange, resetPagination } = usePagination(10)

  // 绩效评论相关状态
  const [comments, setComments] = useState<EvaluationComment[]>([]) // 评论列表
  const [commentsPaginationData, setCommentsPaginationData] = useState<PaginatedResponse<EvaluationComment> | null>(
    null
  )
  const [isLoadingComments, setIsLoadingComments] = useState<boolean>(false) // 是否正在加载评论

  // 评论分页Hook
  const {
    currentPage: commentsCurrentPage,
    pageSize: commentsPageSize,
    setCurrentPage: setCommentsCurrentPage,
    handlePageSizeChange: handleCommentsPageSizeChange,
  } = usePagination(5) // 评论每页5条
  const [newComment, setNewComment] = useState<string>("") // 新评论内容
  const [newCommentPrivate, setNewCommentPrivate] = useState<boolean>(false) // 新评论是否私有
  const [isAddingComment, setIsAddingComment] = useState<boolean>(false) // 是否正在添加评论
  const [isSavingComment, setIsSavingComment] = useState<boolean>(false) // 是否正在保存评论
  const [editingCommentId, setEditingCommentId] = useState<number | null>(null) // 正在编辑的评论ID
  const [editingCommentContent, setEditingCommentContent] = useState<string>("") // 编辑中的评论内容
  const [editingCommentPrivate, setEditingCommentPrivate] = useState<boolean>(false) // 编辑中的评论是否私有

  // 绩效规则状态
  const [performanceRule, setPerformanceRule] = useState<PerformanceRule | null>(null)
  const performanceRuleEnabled = performanceRule?.enabled ?? false

  // Popover 状态控制
  const [openPopovers, setOpenPopovers] = useState<{ [key: string]: boolean }>({}) // 控制每个Popover的开关状态

  // 邀请评分相关状态
  const [invitations, setInvitations] = useState<EvaluationInvitation[]>([]) // 邀请列表
  const [invitationDialogOpen, setInvitationDialogOpen] = useState(false) // 邀请对话框开关
  const [invitationScores, setInvitationScores] = useState<{ [key: number]: InvitedScore[] }>({}) // 邀请评分结果
  const [isCreatingInvitation, setIsCreatingInvitation] = useState(false) // 是否正在创建邀请
  const [invitationForm, setInvitationForm] = useState({
    invitees: [] as Person[],
    message: "",
  }) // 邀请表单
  
  const lastMonthData = getLastMonth()
  const [departments, setDepartments] = useState<Department[]>([])
  const [formData, setFormData] = useState({
    employees: [] as Person[],
    /** 每个员工的考核部门（员工 ID → 部门 ID） */
    departments: {} as Record<number, number>,
    template_id: "",
    period: "monthly",
    year: lastMonthData.year,
    month: lastMonthData.month,
    quarter: Math.floor((lastMonthData.month - 1) / 3) + 1,
  })

  // 一键创建考核对话框状态
  const [quickCreateDialogOpen, setQuickCreateDialogOpen] = useState(false)
  const [quickCreateSourceMonth, setQuickCreateSourceMonth] = useState<string>("") // 源月份（基于哪个月的模板）
  const [quickCreateTargetMonth, setQuickCreateTargetMonth] = useState<string>("") // 目标月份（创建哪个月的考核）
  const [quickCreateAvailableMonths, setQuickCreateAvailableMonths] = useState<
    Array<{ year: number; month: number; label: string }>
  >([])
  const [quickCreateLoading, setQuickCreateLoading] = useState(false)

  // 获取评估列表
  const fetchEvaluations = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)

      const params: EvaluationPaginationParams = {
        page: currentPage,
        pageSize: pageSize,
      }

      if (statusFilter && statusFilter !== "all") {
        params.status = statusFilter
      }

      // 「团队」「全部」下可以再按部门或员工筛选；范围由服务端按 view 判定
      params.view = viewTab
      if (viewTab !== "my" && employeeFilter !== "all") {
        if (employeeFilter.startsWith("department:")) {
          params.department_id = employeeFilter.slice("department:".length)
        } else {
          params.employee_id = employeeFilter
        }
      }

      const response = await evaluationApi.getAll(params)
      setEvaluations(response.data || [])
      setPaginationData(response)
      setStatsData(response.stats || null)
      refreshUnreadEvaluations()
    } catch (error) {
      console.error("获取评估列表失败:", error)
      setError("获取评估列表失败，请刷新重试")
      setEvaluations([])
      setPaginationData(null)
      setStatsData(null)
    } finally {
      setLoading(false)
    }
  }, [currentPage, pageSize, statusFilter, employeeFilter, viewTab, refreshUnreadEvaluations])

  // 获取模板列表
  const fetchTemplates = async () => {
    try {
      const response = await templateApi.getAll()
      setTemplates(response.data || [])
    } catch (error) {
      console.error("获取模板列表失败:", error)
      setTemplates([])
    }
  }

  // 获取评估详情和分数
  const fetchEvaluationScores = async (evaluationId: number) => {
    try {
      const response = await scoreApi.getByEvaluation(evaluationId)
      setScores(response.data || [])
    } catch (error) {
      console.error("获取评估详情失败:", error)
    }
  }

  // 获取邀请列表
  const fetchInvitations = async (evaluationId: number) => {
    try {
      const response = await invitationApi.getByEvaluation(evaluationId)
      setInvitations(response.data || [])

      // 获取每个邀请的评分结果
      const scoresData: { [key: number]: InvitedScore[] } = {}
      for (const invitation of response.data || []) {
        if (invitation.status === "completed") {
          try {
            const scoresResponse = await invitationApi.getScores(invitation.id)
            scoresData[invitation.id] = scoresResponse.data || []
          } catch (error) {
            console.error(`获取邀请${invitation.id}的评分失败:`, error)
          }
        }
      }
      setInvitationScores(scoresData)
    } catch (error) {
      console.error("获取邀请列表失败:", error)
      setInvitations([])
    }
  }

  const fetchPerformanceRule = useCallback(async () => {
    if (!isHR) {
      setPerformanceRule(null)
      return
    }

    try {
      const response = await performanceRuleApi.get()
      setPerformanceRule(response.data || null)
    } catch (error) {
      console.error("获取绩效规则失败:", error)
      setPerformanceRule(null)
    }
  }, [isHR])

  // 创建邀请
  const handleCreateInvitation = async () => {
    // 自己、被考核人、已邀请过的在选人弹窗里就不能选
    if (!selectedEvaluation || invitationForm.invitees.length === 0) {
      Alert("创建失败", "请选择要邀请的人员")
      return
    }

    try {
      setIsCreatingInvitation(true)
      await invitationApi.create(selectedEvaluation.id, {
        invitee_ids: invitationForm.invitees.map(person => person.id),
        message: invitationForm.message,
      })

      // 刷新邀请列表
      await fetchInvitations(selectedEvaluation.id)

      // 先关闭抽屉，不在退场动画期间清空表单导致内容闪动
      setInvitationDialogOpen(false)

      toast.success("邀请创建成功")
    } catch (error) {
      console.error("创建邀请失败:", error)
      const errorMessage = getErrorMessage(error, "创建邀请失败，请重试")
      Alert("创建失败", errorMessage)
    } finally {
      setIsCreatingInvitation(false)
    }
  }

  // 撤销邀请
  const handleCancelInvitation = async (invitationId: number) => {
    if (!selectedEvaluation) return

    const confirmed = await Confirm({
      title: "确认撤销",
      message: "确定要撤销这个邀请吗？",
      confirmText: "撤销",
      okType: "danger",
    })
    if (!confirmed) return

    try {
      await invitationApi.cancel(invitationId)
      await fetchInvitations(selectedEvaluation.id)
      toast.success("邀请已撤销")
    } catch (error) {
      console.error("撤销邀请失败:", error)
      const errorMessage = getErrorMessage(error, "撤销邀请失败，请重试")
      Alert("撤销失败", errorMessage)
    }
  }

  // 重新邀请
  const handleReinvite = async (invitationId: number) => {
    if (!selectedEvaluation) return

    const confirmed = await Confirm("确认重新邀请", "确定要重新邀请这个人吗？")
    if (!confirmed) return

    try {
      await invitationApi.reinvite(invitationId)
      await fetchInvitations(selectedEvaluation.id)
      toast.success("重新邀请成功")
    } catch (error) {
      console.error("重新邀请失败:", error)
      const errorMessage = getErrorMessage(error, "重新邀请失败，请重试")
      Alert("重新邀请失败", errorMessage)
    }
  }

  // 删除邀请
  const handleDeleteInvitation = async (invitationId: number) => {
    if (!selectedEvaluation) return

    // 当考核完成时，不允许删除邀请评分
    if (selectedEvaluation.status === "completed") {
      Alert("提示", "考核已完成，不能删除邀请评分")
      return
    }

    const confirmed = await Confirm({
      title: "确认删除",
      message: "确定要删除这个邀请吗？此操作无法撤销。",
      confirmText: "删除",
      okType: "danger",
    })
    if (!confirmed) return

    try {
      // 检查删除的邀请是否是已完成的邀请
      const deletedInvitation = invitations.find(inv => inv.id === invitationId)
      const wasCompleted = deletedInvitation?.status === "completed"
      
      await invitationApi.delete(invitationId)
      await fetchInvitations(selectedEvaluation.id)
      
      // 如果删除的是已完成的邀请，且评估处于pending_confirm状态，且启用了绩效规则
      // 后端会自动重新计算HR评分，需要刷新评估和评分数据
      if (wasCompleted && selectedEvaluation.status === "pending_confirm" && performanceRuleEnabled) {
        // 刷新评估数据以获取重新计算后的HR评分和总分
        const updatedEvaluation = await evaluationApi.getById(selectedEvaluation.id)
        setSelectedEvaluation(updatedEvaluation.data)
        // 刷新评分数据
        await fetchEvaluationScores(selectedEvaluation.id)
        toast.success("邀请删除成功，HR评分已重新计算")
      } else {
        toast.success("邀请删除成功")
      }
    } catch (error) {
      console.error("删除邀请失败:", error)
      const errorMessage = getErrorMessage(error, "删除邀请失败，请重试")
      Alert("删除失败", errorMessage)
    }
  }

  // 优化后的项目邀请评分函数
  const itemInvitationScores = (itemId: number) => {
    // 返回所有包含该itemId评分的邀请及其对应评分
    return Object.entries(invitationScores)
      .map(([invitationId, scores]) => {
        const invitation = invitations.find(inv => inv.id === Number(invitationId))
        const invitationScore = scores.find(s => s.item_id === itemId)
        if (invitation && invitationScore) {
          return { invitation, invitationScore }
        }
        return null
      })
      .filter(Boolean) as { invitation: EvaluationInvitation, invitationScore: InvitedScore }[]
  }

  // 获取项目平均分
  const itemAverageScore = (score: KPIScore) => {
    const scores = itemInvitationScores(score.item_id)
    const totalScore = (score.manager_score ?? 0) + (score.self_score ?? 0) + scores.reduce((acc, score) => acc + (score.invitationScore.score ?? 0), 0)
    return formatScore(totalScore / (scores.length + 2))
  }

  // 监听实时通知消息
  useEffect(() => {
    const unsubscribe = onMessage((message) => {
      if (message.type === "connected" || message.type === "heartbeat") {
        return
      }

      const messageType = message.type
      const eventData = message.data

      // 只有业务通知消息才有这些属性
      if (messageType.includes("evaluation")) {
        // 刷新评估列表
        fetchEvaluations()
        
        // 如果当前正在查看的评估被更新，刷新详情
        if (selectedEvaluation && 'id' in eventData && eventData.id === selectedEvaluation.id) {
          fetchEvaluationScores(selectedEvaluation.id)
          // 更新选中的评估状态
          if ('payload' in eventData) {
            setSelectedEvaluation(prev => prev ? { ...prev, ...eventData.payload } : null)
          }
        }
      }

      // 处理邀请相关通知
      if (messageType.includes("invitation")) {
        // 如果正在查看评估详情且涉及邀请，刷新邀请数据
        if (selectedEvaluation && 'employee_id' in eventData && eventData.employee_id === selectedEvaluation.employee_id) {
          fetchInvitations(selectedEvaluation.id)
        }
      }

      // 处理评分相关通知
      if (messageType.includes("score")) {
        // 如果正在查看评估详情，刷新评分数据
        if (selectedEvaluation && 'employee_id' in eventData && eventData.employee_id === selectedEvaluation.employee_id) {
          fetchEvaluationScores(selectedEvaluation.id)
        }
      }
    })

    return unsubscribe
  }, [fetchEvaluations, onMessage, selectedEvaluation])

  useEffect(() => {
    fetchEvaluations()
  }, [fetchEvaluations])

  useEffect(() => {
    fetchTemplates()
  }, [])

  useEffect(() => {
    fetchPerformanceRule()
  }, [fetchPerformanceRule])

  // 当发起考核抽屉打开时，重置表单为上个月默认状态（关闭退场时不清空，避免动画抖动）
  useEffect(() => {
    if (dialogOpen) {
      const lastMonthReset = getLastMonth()
      setFormData({
        employees: [],
        departments: {},
        template_id: "",
        period: "monthly",
        year: lastMonthReset.year,
        month: lastMonthReset.month,
        quarter: Math.floor((lastMonthReset.month - 1) / 3) + 1,
      })
      departmentApi
        .getAll()
        .then(response => setDepartments(response.data || []))
        .catch(error => console.error("获取部门失败:", error))
    }
  }, [dialogOpen])

  useEffect(() => {
    if (isHR && selectedEvaluation) {
      fetchPerformanceRule()
    }
  }, [isHR, selectedEvaluation, fetchPerformanceRule])

  // 切换Tab时重置筛选和分页
  const handleTabChange = (tab: "my" | "team" | "all") => {
    setViewTab(tab)
    setStatusFilter("all")
    setEmployeeFilter("all")
    resetPagination()
  }

  // 打开一键创建考核对话框
  const handleQuickCreateOpen = async () => {
    try {
      // 获取过去12个月有考核记录的月份
      const now = new Date()
      const monthsWithEvaluations: Array<{ year: number; month: number; label: string }> = []

      // 并行查询过去12个月的考核记录
      const promises = []
      for (let i = 1; i <= 12; i++) {
        const targetDate = new Date(now.getFullYear(), now.getMonth() - i, 1)
        const year = targetDate.getFullYear()
        const month = targetDate.getMonth() + 1
        promises.push(
          evaluationApi
            .getAll({
              period: "monthly",
              year: year.toString(),
              month: month.toString(),
              pageSize: 1, // 只需要判断是否有记录
            })
            .then(response => ({ year, month, hasData: (response.data?.length ?? 0) > 0 }))
        )
      }

      const results = await Promise.all(promises)

      results.forEach(({ year, month, hasData }) => {
        if (hasData) {
          monthsWithEvaluations.push({
            year,
            month,
            label: `${year}年${month}月`,
          })
        }
      })

      if (monthsWithEvaluations.length === 0) {
        Alert("提示", "没有找到任何月份有考核记录，无法一键创建")
        return
      }

      // 设置默认选择：源月份默认选最近有记录的月份，目标月份默认选上个月
      const defaultSource = monthsWithEvaluations[0] // 最近有记录的月份
      const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1)
      const defaultTarget = { year: lastMonth.getFullYear(), month: lastMonth.getMonth() + 1 }

      setQuickCreateAvailableMonths(monthsWithEvaluations)
      setQuickCreateSourceMonth(`${defaultSource.year}-${defaultSource.month}`)
      setQuickCreateTargetMonth(`${defaultTarget.year}-${defaultTarget.month}`)
      setQuickCreateDialogOpen(true)
    } catch (error) {
      console.error("获取月份列表失败:", error)
      Alert("错误", "获取月份列表失败，请重试")
    }
  }

  // 确认一键创建考核
  const handleQuickCreateConfirm = async () => {
    try {
      const [sourceYear, sourceMonth] = quickCreateSourceMonth.split("-").map(Number)
      const [targetYear, targetMonth] = quickCreateTargetMonth.split("-").map(Number)

      // 获取源月份的考核记录
      setQuickCreateLoading(true)
      const monthEvaluations = async (year: number, month: number) =>
        (
          await evaluationApi.getAll({
            view: "all",
            period: "monthly",
            year: year.toString(),
            month: month.toString(),
            pageSize: 1000,
          })
        ).data || []
      // 同一员工、同一部门、同一模板算一份
      const keyOf = (evaluation: KPIEvaluation) =>
        `${evaluation.template_id}-${evaluation.employee_id}-${evaluation.department_id}`

      const sourceEvaluations = await monthEvaluations(sourceYear, sourceMonth)
      if (sourceEvaluations.length === 0) {
        Alert("提示", `${sourceYear}年${sourceMonth}月没有考核记录，无法创建`)
        return
      }

      // 排除已离职、未关联的员工和已停用的部门
      const candidates = new Map<string, KPIEvaluation>()
      sourceEvaluations.forEach(evaluation => {
        if (evaluation.employee?.is_active && !evaluation.department?.deleted) {
          candidates.set(keyOf(evaluation), evaluation)
        }
      })
      if (candidates.size === 0) {
        Alert("提示", `${sourceYear}年${sourceMonth}月没有有效的考核记录（已离职员工、已删除部门已排除），无法创建`)
        return
      }

      const existing = new Set((await monthEvaluations(targetYear, targetMonth)).map(keyOf))
      const toCreate = [...candidates.entries()].filter(([key]) => !existing.has(key)).map(([, evaluation]) => evaluation)
      if (toCreate.length === 0) {
        Alert("提示", `${targetYear}年${targetMonth}月所有员工的考核记录已存在，无需创建`)
        return
      }

      const results = await Promise.allSettled(
        toCreate.map(evaluation =>
          evaluationApi.create({
            employee_id: evaluation.employee_id,
            department_id: evaluation.department_id,
            template_id: evaluation.template_id,
            period: "monthly",
            year: targetYear,
            month: targetMonth,
          })
        )
      )
      const failed = toCreate.filter((_, index) => results[index].status === "rejected")
      const created = toCreate.length - failed.length

      setQuickCreateDialogOpen(false)
      fetchEvaluations()
      const summary = `已创建 ${created} 份 ${targetYear}年${targetMonth}月考核（基于 ${sourceYear}年${sourceMonth}月模板）`
      Alert(
        failed.length > 0 ? "部分创建失败" : "创建成功",
        failed.length > 0
          ? `${summary}\n以下员工创建失败（可能已调离原部门）：${failed.map(evaluation => evaluation.employee?.name || "未知员工").join("、")}`
          : summary
      )
    } catch (error) {
      console.error("一键创建失败:", error)
      const errorMessage = getErrorMessage(error, "一键创建考核失败，请重试")
      Alert("创建失败", errorMessage)
    } finally {
      setQuickCreateLoading(false)
    }
  }

  // 选员工时：只在一个部门的自动带上考核部门，多个部门的保留已选、等 HR 选
  const handleCreateEmployeesChange = (employees: Person[]) => {
    setFormData(prev => {
      const chosenDepartments: Record<number, number> = {}
      for (const employee of employees) {
        const options = departmentsOf(employee, departments)
        const kept = options.find(department => department.id === prev.departments[employee.id])
        const chosen = options.length === 1 ? options[0] : kept
        if (chosen) chosenDepartments[employee.id] = chosen.id
      }
      return { ...prev, employees, departments: chosenDepartments }
    })
  }
  const multiDepartmentEmployees = formData.employees.filter(employee => departmentsOf(employee, departments).length > 1)

  // HR 改了评分人：详情和列表里同步换上
  const handleEvaluatorChanged = (updated: KPIEvaluation) => {
    setSelectedEvaluation(prev => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev))
    setEvaluations(prev => prev.map(evaluation => (evaluation.id === updated.id ? { ...evaluation, ...updated } : evaluation)))
  }

  // 创建新评估
  const handleCreateEvaluation = async (e: React.FormEvent) => {
    e.preventDefault()

    // 验证是否至少选择了一个员工
    if (formData.employees.length === 0) {
      Alert("验证失败", "请至少选择一个员工进行考核")
      return
    }

    // 验证是否选择了模板
    if (!formData.template_id) {
      Alert("验证失败", "请选择考核模板")
      return
    }

    const noDepartment = formData.employees.filter(employee => departmentsOf(employee, departments).length === 0)
    if (noDepartment.length > 0) {
      Alert("验证失败", `${noDepartment.map(employee => employee.name).join("、")} 不在任何部门，请先在通讯录中分配部门`)
      return
    }
    const missingDepartment = formData.employees.filter(employee => !formData.departments[employee.id])
    if (missingDepartment.length > 0) {
      Alert("验证失败", `请为 ${missingDepartment.map(employee => employee.name).join("、")} 选择考核部门`)
      return
    }

    try {
      const templateName = templates.find(t => t.id.toString() === formData.template_id)?.name || "考核"
      const samePeriod = (evaluation: KPIEvaluation) =>
        evaluation.period === formData.period &&
        evaluation.year === formData.year &&
        (formData.period === "monthly"
          ? evaluation.month === formData.month
          : formData.period === "quarterly"
            ? evaluation.quarter === formData.quarter
            : true)

      // 同一周期已有的考核
      const existingEvaluations = (
        await Promise.all(
          formData.employees.map(employee =>
            evaluationApi.getAll({
              view: "all",
              employee_id: employee.id.toString(),
              period: formData.period,
              year: formData.year.toString(),
              month: formData.period === "monthly" ? formData.month.toString() : undefined,
              quarter: formData.period === "quarterly" ? formData.quarter.toString() : undefined,
              pageSize: 100,
            })
          )
        )
      )
        .flatMap(result => result.data || [])
        .filter(samePeriod)

      const periodText =
        formData.period === "monthly"
          ? `${formData.year}年${formData.month}月`
          : formData.period === "quarterly"
            ? `${formData.year}年Q${formData.quarter}`
            : `${formData.year}年`

      // 同一部门、同一模板、同一周期只能有一份
      const duplicated = formData.employees.filter(employee =>
        existingEvaluations.some(
          evaluation =>
            evaluation.employee_id === employee.id &&
            evaluation.department_id === formData.departments[employee.id] &&
            evaluation.template_id.toString() === formData.template_id
        )
      )
      if (duplicated.length > 0) {
        Alert(
          "创建失败",
          `${periodText}${duplicated.map(employee => employee.name).join("、")}在所选部门已有「${templateName}」，不能重复创建`
        )
        return
      }

      // 同一周期已有其他考核（其他模板或其他部门）的，确认后继续
      const others = formData.employees.flatMap(employee =>
        existingEvaluations
          .filter(evaluation => evaluation.employee_id === employee.id)
          .map(
            evaluation =>
              `${employee.name}已有「${evaluation.department?.name || evaluation.department_name}」的「${evaluation.template?.name || "其他考核"}」`
          )
      )
      if (others.length > 0 && !(await Confirm("确认创建", `${periodText}：\n${others.join("\n")}\n\n是否继续创建？`))) {
        return
      }

      const employeesToCreate = formData.employees
      const promises = employeesToCreate.map(employee =>
        evaluationApi.create({
          employee_id: employee.id,
          department_id: formData.departments[employee.id],
          template_id: parseInt(formData.template_id),
          period: formData.period,
          year: formData.year,
          month: formData.period === "monthly" ? formData.month : undefined,
          quarter: formData.period === "quarterly" ? formData.quarter : undefined,
        })
      )

      await Promise.all(promises)

      fetchEvaluations()
      // 仅关闭抽屉，表单在下次打开时重置，避免退场动画期间内容闪动
      setDialogOpen(false)

      Alert("创建成功", `已为 ${employeesToCreate.length} 个员工创建考核`)
    } catch (error) {
      console.error("创建评估失败:", error)
      const errorMessage = getErrorMessage(error, "创建考核失败，请重试")
      Alert("创建失败", errorMessage)
    }
  }

  // 验证评分范围
  const validateScore = (score: string, maxScore: number): { isValid: boolean; message?: string } => {
    if (score === "") {
      return { isValid: false, message: "请输入评分" }
    }

    const numScore = parseFloat(score)
    if (isNaN(numScore)) {
      return { isValid: false, message: "请输入有效的数字" }
    }

    if (maxScore < 0) {
      if (numScore > 0) {
        return { isValid: false, message: "评分不能大于0" }
      }
      if (numScore < maxScore) {
        return { isValid: false, message: `评分不能小于${maxScore}` }
      }
    } else if (maxScore > 0) {
      if (numScore < 0) {
        return { isValid: false, message: "评分不能小于0" }
      }
      if (numScore > maxScore) {
        return { isValid: false, message: `评分不能超过${maxScore}分` }
      }
    }

    return { isValid: true }
  }

  // 找到下一个未评分的项目
  const findNextUnscored = (currentScoreId: number, type: "self" | "manager" | "hr"): number | null => {
    const currentIndex = scores.findIndex(s => s.id === currentScoreId)
    if (currentIndex === -1) return null

    // 从当前项目的下一个开始查找
    for (let i = currentIndex + 1; i < scores.length; i++) {
      const score = scores[i]
      if (type === "self" && isUnknown(score.self_score)) {
        return score.id
      }
      if (type === "manager" && isUnknown(score.manager_score)) {
        return score.id
      }
      if (type === "hr" && isUnknown(score.hr_score)) {
        return score.id
      }
    }

    // 如果没找到，从头开始查找
    for (let i = 0; i < currentIndex; i++) {
      const score = scores[i]
      if (type === "self" && isUnknown(score.self_score)) {
        return score.id
      }
      if (type === "manager" && isUnknown(score.manager_score)) {
        return score.id
      }
      if (type === "hr" && isUnknown(score.hr_score)) {
        return score.id
      }
    }

    return null
  }

  // 滚动到指定的评分项目
  const scrollToNextUnscored = (currentScoreId: number, type?: "self" | "manager" | "hr") => {
    const nextUnscored = !type ? currentScoreId : findNextUnscored(currentScoreId, type)
    if (!nextUnscored) {
      return
    }

    // 使用 setTimeout 确保DOM已更新
    setTimeout(() => {
      const element = detailsRef.current?.querySelector(`[data-score-id="${nextUnscored}"]`) as HTMLElement
      if (!element) {
        return
      }
      element.scrollIntoView({
        behavior: "smooth",
        block: "center",
        inline: "nearest",
      })
    }, 100)
  }

  // 从 Popover 保存评分
  const handleSaveScoreFromPopover = async (
    scoreId: number,
    type: "self" | "manager" | "hr",
    scoreValue: string,
    commentValue: string
  ) => {
    try {
      // 获取当前编辑的评分项目
      const currentScore = scores.find(s => s.id === scoreId)
      if (!currentScore) {
        Alert("保存失败", "评分项目不存在")
        return
      }

      const maxScore = currentScore.item?.max_score ?? 0
      const validation = validateScore(scoreValue, maxScore)

      if (!validation.isValid) {
        Alert("输入错误", validation.message || "评分输入无效")
        return
      }

      const numericScore = parseFloat(scoreValue)
      if (type === "self") {
        await scoreApi.updateSelf(scoreId, { self_score: numericScore, self_comment: commentValue })
      } else if (type === "manager") {
        await scoreApi.updateManager(scoreId, { manager_score: numericScore, manager_comment: commentValue })
      } else if (type === "hr") {
        await scoreApi.updateHR(scoreId, { hr_score: numericScore, hr_comment: commentValue })
      }

      if (selectedEvaluation) {
        await fetchEvaluationScores(selectedEvaluation.id)
        fetchEvaluations()
      }

      // 关闭 Popover
      const popoverKey = `${scoreId}-${type}`
      setOpenPopovers(prev => ({
        ...prev,
        [popoverKey]: false,
      }))

      // 延迟执行 scrollToNextUnscored，确保 Popover 关闭动画完成
      setTimeout(() => {
        scrollToNextUnscored(scoreId, type)
      }, 100)

      toast.success("评分保存成功")
    } catch (error) {
      console.error("更新评分失败:", error)
      const errorMessage = getErrorMessage(error, "更新评分失败，请重试")
      Alert("保存失败", errorMessage)
    }
  }

  // 完成阶段
  const handleCompleteStage = async (evaluationId: number, stage: string) => {
    // 验证状态流转
    if (selectedEvaluation) {
      const validationError = validateStageTransition(selectedEvaluation, stage)
      if (validationError) {
        Alert("验证失败", validationError)
        return
      }
    }

    // 自评阶段的特殊处理
    if (stage === "self") {
      // 检查是否所有项目都已自评
      const uncompletedItems = scores.filter(score => isUnknown(score.self_score))
      if (uncompletedItems.length > 0) {
        await Alert("自评", `请先完成所有项目的自评。还有 ${uncompletedItems.length} 个项目未评分。`)
        scrollToNextUnscored(uncompletedItems[0].id)
        return
      }

      // 确认提交自评
      const result = await Confirm("自评", "确定要提交自评吗？提交后将无法修改。")
      if (!result) {
        return
      }

      setIsSubmittingSelfEvaluation(true)
    }

    // 上级评分阶段的特殊处理
    if (stage === "manager") {
      // 检查是否所有项目都已进行主管评分
      const uncompletedItems = scores.filter(score => isUnknown(score.manager_score))
      if (uncompletedItems.length > 0) {
        await Alert("主管评分", `请先完成所有项目的主管评分。还有 ${uncompletedItems.length} 个项目未评分。`)
        scrollToNextUnscored(uncompletedItems[0].id)
        return
      }

      // 确认提交主管评分
      const confirmMessage = performanceRuleEnabled
        ? "确定要提交主管评分吗？提交后系统将根据绩效规则自动计算HR评分并进入员工确认阶段。"
        : "确定要提交主管评分吗？提交后将无法修改，评估将进入HR审核阶段。"
      const result = await Confirm("主管评分", confirmMessage)
      if (!result) {
        return
      }
    }

    // HR审核阶段的特殊处理
    if (stage === "hr") {
      // 如果启用了绩效规则，检查是否有未完成的邀请评分
      if (performanceRuleEnabled) {
        const hasPendingInvitations = invitations.some(
          inv => inv.status === "pending" || inv.status === "accepted"
        )
        if (hasPendingInvitations) {
          await Alert(
            "HR审核",
            "当前有邀请评分未完成，请等待所有邀请评分完成后再进行HR审核。系统将在所有邀请完成后自动计算HR评分。"
          )
          return
        }
        // 所有邀请都已完成，HR评分已自动计算完成，直接确认即可
        const result = await Confirm(
          "HR审核",
          "已启用绩效规则，HR评分已自动计算完成。确定要进入员工确认阶段吗？"
        )
        if (!result) {
          return
        }
      } else {
        // 未启用绩效规则，需要HR手动填写所有项目的评分
        const unconfirmedItems = scores.filter(score => isUnknown(score.hr_score))
        if (unconfirmedItems.length > 0) {
          await Alert("HR审核", `请先确认所有项目的最终得分。还有 ${unconfirmedItems.length} 个项目待确认。`)
          scrollToNextUnscored(unconfirmedItems[0].id)
          return
        }

        const result = await Confirm("HR审核", "确定要完成HR审核吗？提交后将无法再修改，评估将进入员工确认阶段。")
        if (!result) {
          return
        }
      }
    }

    // 员工最后确认最终得分
    if (stage === "confirm") {
      // 检查是否所有项目都已确认最终得分
      const alreadyConfirmed = scores.find(score => !isUnknown(score.final_score))
      if (alreadyConfirmed) {
        Alert("确认最终得分", "已确认最终得分，无法再修改。")
        return
      }

      // 确认最终得分
      const result = await Confirm("确认最终得分", "确定要确认最终得分吗？确认后将无法再修改。")
      if (!result) {
        return
      }
    }

    try {
      let newStatus = ""
      switch (stage) {
        case "self":
          newStatus = "self_evaluated"
          break
        case "manager":
          newStatus = "manager_evaluated"
          break
        case "hr":
          newStatus = "pending_confirm"
          break
        case "confirm":
          newStatus = "completed"
          break
      }

      // 计算并更新总分
      let totalScore = 0
      switch (stage) {
        case "self":
          // 自评完成后，总分为自评分数总和
          totalScore = scores.reduce((acc, score) => acc + (score.self_score || 0), 0)
          break
        case "manager":
          // 主管评分完成后，总分为主管评分总和
          totalScore = scores.reduce((acc, score) => acc + (score.manager_score || 0), 0)
          break
        case "hr":
          // HR审核后，总分为最终得分总和
          totalScore = scores.reduce(
            (acc, score) => acc + (score.final_score || score.hr_score || score.manager_score || 0),
            0
          )
          break
        case "confirm":
          // 员工确认最终得分时
          // 如果存在异议处理（有final_comment），保持HR调整后的total_score
          if (selectedEvaluation?.final_comment && selectedEvaluation.final_comment.trim()) {
            totalScore = selectedEvaluation.total_score
          } else {
            // 否则，总分为最终得分总和
            totalScore = scores.reduce(
              (acc, score) => acc + (score.final_score || score.hr_score || score.manager_score || 0),
              0
            )
          }
          break
      }

      const response = await evaluationApi.update(evaluationId, {
        status: newStatus,
        total_score: totalScore,
      })

      // 处理后端返回的状态信息（后端可能根据员工是否有主管调整状态）
      const finalStatus = response.data?.status || newStatus
      const finalTotalScore = response.data?.total_score || totalScore

      if (stage === "confirm") {
        // 员工确认最终得分后，更新最终得分
        setScores(scores =>
          scores.map(s => ({
            ...s,
            final_score: s.hr_score ?? s.manager_score ?? s.self_score,
          }))
        )
      }

      fetchEvaluations()
      if (selectedEvaluation) {
        // 如果有异议处理，确保使用调整后的total_score
        const updatedTotalScore = 
          stage === "confirm" && 
          selectedEvaluation.final_comment && 
          selectedEvaluation.final_comment.trim()
            ? selectedEvaluation.total_score // 使用异议处理调整后的分数
            : finalTotalScore // 使用后端返回的分数
        
        setSelectedEvaluation({
          ...selectedEvaluation,
          status: finalStatus,
          total_score: updatedTotalScore,
        })
        await fetchEvaluationScores(selectedEvaluation.id)
      }

      // 成功提示
      if (stage === "self") {
        // 根据最终状态给出相应提示
        if (finalStatus === "manager_evaluated") {
          await Alert("自评", "自评提交成功！由于您没有直接主管，评估已自动转入HR审核阶段。")
        } else {
          await Alert("自评", "自评提交成功！请等待评分人评分。")
        }
      } else if (stage === "manager") {
        // 如果启用了绩效规则，状态会自动变为pending_confirm
        if (finalStatus === "pending_confirm" && performanceRuleEnabled) {
          await Alert("主管评分", "主管评分提交成功！系统已根据绩效规则自动计算HR评分，评估已进入员工确认阶段。")
        } else {
          await Alert("主管评分", "主管评分提交成功！评估已转入HR审核阶段。")
        }
      } else if (stage === "hr") {
        await Alert("HR审核", "HR审核完成！请等待员工确认最终得分。")
      } else if (stage === "confirm") {
        await Alert("确认最终得分", "最终得分确认成功！绩效评估已正式结束。")
      }
    } catch (error) {
      console.error("更新状态失败:", error)
      const errorMessage = getErrorMessage(error, "提交失败，请重试。")
      Alert("提交失败", errorMessage)
    } finally {
      if (stage === "self") {
        setIsSubmittingSelfEvaluation(false)
      }
    }
  }

  // 员工提交异议
  const handleSubmitObjection = async () => {
    if (!selectedEvaluation) return

    // 验证表单
    if (!submitObjectionForm.reason.trim()) {
      await Alert("表单验证", "请填写异议原因。")
      return
    }

    const result = await Confirm(
      "提交异议",
      "确定要提交异议吗？提交后将无法撤回或修改。"
    )
    if (!result) {
      return
    }

    try {
      setIsSubmittingObjection(true)

      // 提交异议
      const response = await evaluationApi.submitObjection(selectedEvaluation.id, {
        reason: submitObjectionForm.reason.trim(),
      })

      // 刷新数据
      fetchEvaluations()
      
      // 更新选中的评估信息
      if (response.data) {
        setSelectedEvaluation(response.data)
      }

      // 关闭抽屉（不在退场动画期间清空表单，避免闪动）
      setSubmitObjectionDialogOpen(false)

      await Alert("提交异议", "异议已成功提交！评分人和HR将收到通知。")
    } catch (error) {
      console.error("提交异议失败:", error)
      const errorMessage = getErrorMessage(error, "提交异议失败，请重试。")
      Alert("提交失败", errorMessage)
    } finally {
      setIsSubmittingObjection(false)
    }
  }

  // HR处理异议
  const handleObjectionHandle = async () => {
    if (!selectedEvaluation) return

    // 验证表单
    if (!handleObjectionForm.adjustedScore || !handleObjectionForm.reason.trim()) {
      await Alert("表单验证", "请填写调整后的最终得分和处理原因。")
      return
    }

    const adjustedScore = parseFloat(handleObjectionForm.adjustedScore)
    if (isNaN(adjustedScore) || adjustedScore < 0) {
      await Alert("表单验证", "请输入有效的最终得分（大于等于0的数字）。")
      return
    }

    const result = await Confirm(
      "处理异议",
      `确定要将最终得分从 ${selectedEvaluation.total_score} 调整为 ${adjustedScore} 吗？`
    )
    if (!result) {
      return
    }

    try {
      setIsSubmittingObjection(true)

      // HR处理异议
      const response = await evaluationApi.handleObjection(selectedEvaluation.id, {
        total_score: adjustedScore,
        final_comment: handleObjectionForm.reason.trim(),
      })

      // 刷新数据
      fetchEvaluations()
      
      // 更新选中的评估信息
      if (response.data) {
        setSelectedEvaluation(response.data)
      }

      // 关闭抽屉（不在退场动画期间清空表单，避免闪动）
      setHandleObjectionDialogOpen(false)

      await Alert("处理异议", "异议已成功处理！员工将收到通知。")
    } catch (error) {
      console.error("处理异议失败:", error)
      const errorMessage = getErrorMessage(error, "处理异议失败，请重试。")
      Alert("提交失败", errorMessage)
    } finally {
      setIsSubmittingObjection(false)
    }
  }

  // 获取评论列表
  const fetchComments = useCallback(
    async (evaluationId: number) => {
      try {
        setIsLoadingComments(true)
        const response = await commentApi.getByEvaluation(evaluationId, {
          page: commentsCurrentPage,
          pageSize: commentsPageSize,
        })
        setComments(response.data || [])
        setCommentsPaginationData(response)
      } catch (error) {
        console.error("获取评论失败:", error)
        setComments([])
        setCommentsPaginationData(null)
      } finally {
        setIsLoadingComments(false)
      }
    },
    [commentsCurrentPage, commentsPageSize]
  )

  // 添加评论
  const handleAddComment = async () => {
    if (!selectedEvaluation || !newComment.trim()) return

    try {
      setIsSavingComment(true)
      const response = await commentApi.create(selectedEvaluation.id, {
        content: newComment,
        is_private: newCommentPrivate,
      })

      setComments([response.data, ...comments])
      setNewComment("")
      setNewCommentPrivate(false)
      setIsAddingComment(false)
      toast.success("添加评论成功")
    } catch (error) {
      console.error("添加评论失败:", error)
      const errorMessage = getErrorMessage(error, "添加评论失败，请重试")
      Alert("添加失败", errorMessage)
    } finally {
      setIsSavingComment(false)
    }
  }

  // 判断是否是自动创建的评分评论
  const isAutoScoreComment = (comment: EvaluationComment): boolean => {
    // 系统用户（user_id = 0）创建的评论是自动评论
    if (comment.user_id === 0) {
      return true
    }
    // 检查评论内容是否符合自动评论的格式
    const content = comment.content || ""
    const autoCommentPatterns = [
      /^员工自评，总分/,
      /^主管评分，总分/,
      /^HR评分，总分/,
      /^邀请评分（.+），总分/,
    ]
    return autoCommentPatterns.some(pattern => pattern.test(content))
  }

  // 开始编辑评论
  const handleStartEditComment = (comment: EvaluationComment) => {
    // 不允许编辑自动创建的评分评论
    if (isAutoScoreComment(comment)) {
      Alert("提示", "系统自动创建的评分评论不能编辑")
      return
    }
    setEditingCommentId(comment.id)
    setEditingCommentContent(comment.content)
    setEditingCommentPrivate(comment.is_private)
  }

  // 保存编辑的评论
  const handleSaveEditComment = async (commentId: number) => {
    if (!selectedEvaluation || !editingCommentContent.trim()) return

    try {
      setIsSavingComment(true)
      const response = await commentApi.update(selectedEvaluation.id, commentId, {
        content: editingCommentContent,
        is_private: editingCommentPrivate,
      })

      setComments(comments.map(c => (c.id === commentId ? response.data : c)))
      setEditingCommentId(null)
      setEditingCommentContent("")
      setEditingCommentPrivate(false)
      toast.success("更新评论成功")
    } catch (error) {
      console.error("更新评论失败:", error)
      const errorMessage = getErrorMessage(error, "更新评论失败，请重试")
      Alert("保存失败", errorMessage)
    } finally {
      setIsSavingComment(false)
    }
  }

  // 取消编辑评论
  const handleCancelEditComment = () => {
    setEditingCommentId(null)
    setEditingCommentContent("")
    setEditingCommentPrivate(false)
  }

  // 删除评论
  const handleDeleteComment = async (commentId: number) => {
    // 查找要删除的评论
    const comment = comments.find(c => c.id === commentId)
    if (!comment) return

    // 不允许删除自动创建的评分评论
    if (isAutoScoreComment(comment)) {
      Alert("提示", "系统自动创建的评分评论不能删除")
      return
    }
    if (!selectedEvaluation) return

    const confirmed = await Confirm({
      title: "确认删除",
      message: "确定要删除这条评论吗？此操作无法撤销。",
      confirmText: "删除",
      okType: "danger",
    })
    if (!confirmed) return

    try {
      await commentApi.delete(selectedEvaluation.id, commentId)
      setComments(comments.filter(c => c.id !== commentId))
      toast.success("删除评论成功")
    } catch (error) {
      console.error("删除评论失败:", error)
      const errorMessage = getErrorMessage(error, "删除评论失败，请重试")
      Alert("删除失败", errorMessage)
    }
  }

  // 查看详情
  const handleViewDetails = useCallback(
    (evaluation: KPIEvaluation) => {
      setSelectedEvaluation(evaluation)
      fetchEvaluationScores(evaluation.id)
      setScoreDialogOpen(true)
      setActiveTab("details")

      // 重置评论状态
      setComments([])
      setCommentsPaginationData(null)
      setNewComment("")
      setNewCommentPrivate(false)
      setIsAddingComment(false)
      setEditingCommentId(null)
      setEditingCommentContent("")
      setEditingCommentPrivate(false)

      // 如果评估状态为self_evaluated, manager_evaluated, pending_confirm, completed，获取邀请列表
      // HR可以查看所有邀请，被评估员工和被邀请人可以查看相关邀请
      if (["self_evaluated", "manager_evaluated", "pending_confirm", "completed"].includes(evaluation.status)) {
        fetchInvitations(evaluation.id)
      }

      // 重置邀请状态
      setInvitations([])
      setInvitationScores({})
      setInvitationDialogOpen(false)
      setInvitationForm({
        invitees: [],
        message: "",
      })
    },
    []
  )

  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [searchParams] = useSearchParams()
  const evaluationQueryHandledRef = useRef(false)

  // 支持通过 ?create=1 直接打开创建考核弹窗
  useEffect(() => {
    if (isHR && searchParams.get("create") === "1") {
      setDialogOpen(true)
      if (pathname) {
        navigate(pathname, { replace: true })
      }
    }
  }, [isHR, searchParams, pathname, navigate])

  // 支持通过查询参数 evaluation_id 直接打开评估详情
  useEffect(() => {
    if (evaluationQueryHandledRef.current) return

    const evaluationIdParam = searchParams.get("evaluation_id")
    if (!evaluationIdParam) return

    const evaluationId = parseInt(evaluationIdParam, 10)
    if (Number.isNaN(evaluationId) || evaluationId <= 0) return

    // 如果已选中且相同，无需重复打开
    if (selectedEvaluation?.id === evaluationId && scoreDialogOpen) return

    const existing = evaluations.find(e => e.id === evaluationId)
    if (existing) {
      handleViewDetails(existing)
      evaluationQueryHandledRef.current = true
      if (pathname) {
        navigate(pathname, { replace: true })
      }
      return
    }

    const fetchAndOpen = async () => {
      try {
        const res = await evaluationApi.getById(evaluationId)
        if (res.data) {
          handleViewDetails(res.data)
          evaluationQueryHandledRef.current = true
          if (pathname) {
            navigate(pathname, { replace: true })
          }
        }
      } catch (error) {
        console.error("通过 evaluation_id 获取评估详情失败:", error)
      }
    }

    fetchAndOpen()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, evaluations, handleViewDetails, selectedEvaluation, scoreDialogOpen, pathname])

  // 删除评估
  const handleDelete = async (evaluationId: number) => {
    const confirmed = await Confirm({
      title: "确认删除",
      message: "确定要删除这条评估吗？此操作无法撤销。",
      confirmText: "删除",
      okType: "danger",
    })
    if (!confirmed) return
    await evaluationApi.delete(evaluationId)
    fetchEvaluations()
  }

  // 当选中的评估或评论分页参数变化时，重新获取评论
  useEffect(() => {
    if (selectedEvaluation) {
      fetchComments(selectedEvaluation.id)
    }
  }, [selectedEvaluation, fetchComments])

  // 根据用户角色过滤评估（现在分页在后端处理，这里只做基本的权限过滤显示）
  const getFilteredEvaluations = useMemo(() => {
    if (!currentUser) return []
    return evaluations // 后端已经处理了分页和筛选，前端直接使用
  }, [currentUser, evaluations])

  // 根据评估状态获取得分标签
  const getScoreLabel = (evaluationStatus: string) => {
    switch (evaluationStatus) {
      case "completed":
        return "最终得分"
      default:
        return "当前得分"
    }
  }

  // 检查是否可以进行某个操作
  const canPerformAction = (evaluation: KPIEvaluation, action: "self" | "manager" | "hr" | "invite" | "confirm" | "submitObjection" | "handleObjection") => {
    if (!currentUser) return false

    switch (action) {
      case "self":
        // 任何人都可以对自己的考核进行自评（包括主管）
        return evaluation.status === "pending" && evaluation.employee_id === currentUser.id
      case "manager":
        // 只有这份考核的评分人能主管评分（部门管理员只能看）
        return evaluation.status === "self_evaluated" && evaluation.evaluator_id === currentUser.id
      case "hr":
        // HR只能审核主管评估的考核
        if (evaluation.status !== "manager_evaluated" || !isHR) {
          return false
        }
        // 如果启用了绩效规则，检查是否有未完成的邀请评分
        // 如果有未完成的邀请（pending或accepted状态），不显示"完成HR审核"按钮
        // 等待所有邀请完成后再自动计算HR评分
        if (performanceRuleEnabled) {
          const hasPendingInvitations = invitations.some(
            inv => inv.status === "pending" || inv.status === "accepted"
          )
          // 如果有未完成的邀请，不显示按钮（等待自动计算）
          if (hasPendingInvitations) {
            return false
          }
        }
        return true
      case "invite":
        // HR可以邀请员工进行考核（自评完成后即可邀请，无需等待主管评估）
        // 被评估员工和被邀请人可以查看邀请评分结果
        if (["self_evaluated", "manager_evaluated", "pending_confirm", "completed"].includes(evaluation.status)) {
          // HR可以邀请（completed状态时不能创建新邀请，但可以查看）
          if (isHR) return true
          // 被评估员工可以查看自己评估的邀请
          if (evaluation.employee_id === currentUser.id) return true
          // 被邀请人可以查看自己相关的邀请（检查是否有自己的邀请）
          // 注意：这里需要检查是否有邀请，但为了简化，我们允许所有用户在评估详情页面查看邀请评分结果
          return true
        }
        return false
      case "confirm":
        // 员工可以确认最终得分
        return evaluation.status === "pending_confirm" && evaluation.employee_id === currentUser.id
      case "submitObjection":
        // 员工可以在待确认状态时提交异议（且未提交过或已处理的异议）
        return (
          evaluation.status === "pending_confirm" &&
          evaluation.employee_id === currentUser.id &&
          !evaluation.has_objection &&
          !evaluation.objection_reason
        )
      case "handleObjection":
        // HR可以在有异议时处理异议
        return evaluation.status === "pending_confirm" && evaluation.has_objection && isHR
      default:
        return false
    }
  }

  // 获取状态流转进度
  const getStatusProgress = (status: string) => {
    const statusMap = {
      pending: { step: 1, total: 5, label: "等待自评" },
      self_evaluated: { step: 2, total: 5, label: "等待主管评估" },
      manager_evaluated: { step: 3, total: 5, label: "等待HR审核" },
      pending_confirm: { step: 4, total: 5, label: "等待确认" },
      completed: { step: 5, total: 5, label: "已完成" },
    }
    return statusMap[status as keyof typeof statusMap] || { step: 0, total: 5, label: "未知状态" }
  }

  // 验证评估是否可以进入下一阶段
  const validateStageTransition = (evaluation: KPIEvaluation, stage: string): string | null => {
    const currentDate = new Date()
    const evaluationDate = new Date(evaluation.created_at)
    const daysDiff = Math.floor((currentDate.getTime() - evaluationDate.getTime()) / (1000 * 3600 * 24))

    // 检查评估是否已过期（示例：30天后过期）
    if (daysDiff > 30) {
      return "评估已过期，无法继续流转。请联系HR处理。"
    }

    // 检查用户权限和状态匹配
    if (!canPerformAction(evaluation, stage as "self" | "manager" | "hr")) {
      return "您没有权限进行此操作，或评估状态不匹配。"
    }

    return null // 验证通过
  }

  const emptyText =
    viewTab === "my"
      ? "您暂无考核记录"
      : viewTab === "team"
        ? "暂无团队考核数据（您负责或管理的部门、由您评分的考核）"
        : "暂无考核数据"

  const renderStatus = (evaluation: (typeof getFilteredEvaluations)[number]) => (
    <>
      {evaluation.employee?.is_active === false ? (
        <Badge variant="secondary" className="bg-fill text-text-2">
          {EVALUATION_STATUS_LABELS[evaluation.status] ?? "未知状态"}
        </Badge>
      ) : (
        getStatusBadge(evaluation.status)
      )}
      {(evaluation.has_objection || (evaluation.objection_reason && evaluation.status === "pending_confirm")) && (
        <span className="flex shrink-0 items-center gap-1 text-xs text-warning-text">
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" /> 异议
        </span>
      )}
    </>
  )

  return (
    <div className="space-y-3.5 pb-6">
      <PageHeader>
        {isHR && (
          <>
            <button
              type="button"
              onClick={handleQuickCreateOpen}
              className={secondaryCtaClass}
              title="一键创建"
            >
              <Zap className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">一键创建</span>
            </button>
            <button
              type="button"
              onClick={() => setDialogOpen(true)}
              className={primaryCtaClass}
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">创建考核</span>
              <span className="sm:hidden">新建</span>
            </button>
          </>
        )}
      </PageHeader>

      {isHR && (
        <>
          {/* 发起/创建考核右侧抽屉 */}
          <Sheet open={dialogOpen} onOpenChange={setDialogOpen}>
            <SheetContent>
              <SheetHeader>
                <SheetTitle>发起新考核</SheetTitle>
              </SheetHeader>
              <SheetBody>
                <form id="evaluation-create-form" onSubmit={handleCreateEvaluation} className="space-y-4">
                  <div className="flex flex-col gap-1.5">
                    <Label className="text-xs font-medium text-text-2">
                      员工{formData.employees.length > 0 && `（已选 ${formData.employees.length} 人）`} *
                    </Label>
                    <MemberPicker
                      value={formData.employees}
                      onChange={handleCreateEmployeesChange}
                      departments={departments}
                      title="选择被考核的员工"
                      placeholder="还没有选择员工"
                    />
                  </div>

                  {multiDepartmentEmployees.length > 0 && (
                    <div className="flex flex-col gap-2 border-t border-[var(--separator)] pt-3">
                      <Label className="text-xs font-medium text-text-2">考核部门 *</Label>
                      <p className="text-xs text-text-3">以下员工在多个部门，请选择这次考核属于哪个部门</p>
                      {multiDepartmentEmployees.map(employee => (
                        <div key={employee.id} className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-sm">{employee.name}</span>
                          <Select
                            value={formData.departments[employee.id]?.toString() ?? ""}
                            onValueChange={value =>
                              setFormData(prev => ({
                                ...prev,
                                departments: { ...prev.departments, [employee.id]: parseInt(value) },
                              }))
                            }
                          >
                            <SelectTrigger className="w-40">
                              <SelectValue placeholder="选择部门" />
                            </SelectTrigger>
                            <SelectContent>
                              {departmentsOf(employee, departments).map(department => (
                                <SelectItem key={department.id} value={department.id.toString()}>
                                  {department.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="template" className="text-xs font-medium text-text-2">考核模板 *</Label>
                    <Select
                      value={formData.template_id}
                      onValueChange={value => setFormData({ ...formData, template_id: value })}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="选择模板" />
                      </SelectTrigger>
                      <SelectContent>
                        {templates.map(template => (
                          <SelectItem key={template.id} value={template.id.toString()}>
                            {template.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="period" className="text-xs font-medium text-text-2">考核周期 *</Label>
                    <Select value={formData.period} onValueChange={value => setFormData({ ...formData, period: value })}>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="选择周期" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="monthly">月度</SelectItem>
                        <SelectItem value="quarterly">季度</SelectItem>
                        <SelectItem value="yearly">年度</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="year" className="text-xs font-medium text-text-2">年份 *</Label>
                      <Select
                        value={formData.year.toString()}
                        onValueChange={value => setFormData({ ...formData, year: parseInt(value) })}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="选择年份" />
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
                    </div>
                    {formData.period === "monthly" && (
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="month" className="text-xs font-medium text-text-2">月份 *</Label>
                        <Select
                          value={formData.month.toString()}
                          onValueChange={value => setFormData({ ...formData, month: parseInt(value) })}
                        >
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="选择月份" />
                          </SelectTrigger>
                          <SelectContent>
                            {[...Array(12)].map((_, i) => (
                              <SelectItem key={i + 1} value={(i + 1).toString()}>
                                {i + 1}月
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                    {formData.period === "quarterly" && (
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="quarter" className="text-xs font-medium text-text-2">季度 *</Label>
                        <Select
                          value={formData.quarter.toString()}
                          onValueChange={value => setFormData({ ...formData, quarter: parseInt(value) })}
                        >
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="选择季度" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="1">第一季度</SelectItem>
                            <SelectItem value="2">第二季度</SelectItem>
                            <SelectItem value="3">第三季度</SelectItem>
                            <SelectItem value="4">第四季度</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>
                </form>
              </SheetBody>
              <SheetFooter>
                <Button type="button" variant="outline" className="rounded-full" onClick={() => setDialogOpen(false)}>
                  取消
                </Button>
                <Button type="submit" form="evaluation-create-form" className="rounded-full">
                  创建考核
                </Button>
              </SheetFooter>
            </SheetContent>
          </Sheet>

          {/* 一键创建考核右侧抽屉 */}
          <Sheet open={quickCreateDialogOpen} onOpenChange={setQuickCreateDialogOpen}>
            <SheetContent>
              <SheetHeader>
                <SheetTitle>一键创建考核</SheetTitle>
              </SheetHeader>
              <SheetBody className="space-y-4">
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs font-medium text-text-2">基于哪个月的考核模板？</Label>
                  <Select value={quickCreateSourceMonth} onValueChange={setQuickCreateSourceMonth}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="选择源月份" />
                    </SelectTrigger>
                    <SelectContent>
                      {quickCreateAvailableMonths.map(m => (
                        <SelectItem key={`${m.year}-${m.month}`} value={`${m.year}-${m.month}`}>
                          {m.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-text-3">将使用该月份的考核模板和员工名单</p>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs font-medium text-text-2">创建哪个月的考核？</Label>
                  <Select value={quickCreateTargetMonth} onValueChange={setQuickCreateTargetMonth}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="选择目标月份" />
                    </SelectTrigger>
                    <SelectContent>
                      {quickCreateAvailableMonths.length > 0 && (
                        <>
                          {Array.from({ length: 14 }, (_, i) => {
                            const now = new Date()
                            const targetDate = new Date(now.getFullYear(), now.getMonth() - 12 + i + 1, 1)
                            const year = targetDate.getFullYear()
                            const month = targetDate.getMonth() + 1
                            const label = `${year}年${month}月`
                            return (
                              <SelectItem key={`${year}-${month}`} value={`${year}-${month}`}>
                                {label}
                              </SelectItem>
                            )
                          })}
                        </>
                      )}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-text-3">将创建该月份的考核记录</p>
                </div>
              </SheetBody>
              <SheetFooter>
                <Button variant="outline" className="rounded-full" onClick={() => setQuickCreateDialogOpen(false)}>
                  取消
                </Button>
                <Button className="rounded-full" onClick={handleQuickCreateConfirm} disabled={quickCreateLoading}>
                  {quickCreateLoading ? "创建中..." : "确认创建"}
                </Button>
              </SheetFooter>
            </SheetContent>
          </Sheet>
        </>
      )}

      <StatStrip
        items={[
          { label: "考核总数", value: statsData?.total ?? 0 },
          { label: "待处理", value: statsData?.pending ?? 0, warn: (statsData?.pending ?? 0) > 0 },
          { label: "已完成", value: statsData?.completed ?? 0, tone: "primary" },
          { label: "平均分", value: statsData?.avgScore ? formatScore(statsData.avgScore) : 0, tone: "info" },
        ]}
      />

      {/* 错误提示 */}
      {error && (
        <div className="rounded-2xl bg-[var(--danger-soft)] p-4">
          <div className="text-sm text-[var(--danger-text)]">{error}</div>
        </div>
      )}

      {/* 视图切换与筛选胶囊条 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl bg-[var(--block)] p-3">
        {(isManager || isHR) && (
          <div className={cn(segmentListClass, "max-sm:w-full")}>
            {VIEW_TABS.filter(([value]) => isHR || value !== "all").map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={cn(segmentClass(viewTab === value), "max-sm:flex-1")}
                onClick={() => handleTabChange(value)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:flex-initial sm:justify-end">
          {loading && <LoadingInline />}
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className={cn(segmentFieldClass, "w-auto max-sm:flex-1")}>
              <SelectValue placeholder="状态筛选" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部状态</SelectItem>
              <SelectItem value="pending">等待自评</SelectItem>
              <SelectItem value="self_evaluated">等待主管评估</SelectItem>
              <SelectItem value="manager_evaluated">等待HR审核</SelectItem>
              <SelectItem value="pending_confirm">等待确认</SelectItem>
              <SelectItem value="completed">已完成</SelectItem>
            </SelectContent>
          </Select>
          {(viewTab === "team" || viewTab === "all") && (
            <EvaluationScopeFilter
              value={employeeFilter}
              onValueChange={setEmployeeFilter}
              className="min-w-24 max-sm:flex-1"
              departmentIds={viewTab === "team" ? currentUser?.team_department_ids : undefined}
            />
          )}
          {(statusFilter !== "all" || employeeFilter !== "all") && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  className="rounded-full"
                  aria-label="重置筛选"
                  onClick={() => {
                    setStatusFilter("all")
                    setEmployeeFilter("all")
                    resetPagination()
                  }}
                >
                  <RotateCcw className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>重置筛选</TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>

      {/* 评估列表 */}
      <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          {/* 手机：一行一条，点开看详情 */}
          <div className="divide-y divide-[var(--separator)] lg:hidden">
            {getFilteredEvaluations.length === 0 ? (
              <div className="py-12 text-center text-xs text-text-3">{emptyText}</div>
            ) : (
              getFilteredEvaluations.map(evaluation => (
                <div
                  key={evaluation.id}
                  className={cn(
                    "flex items-center transition-colors hover:bg-[var(--block-hover)]",
                    evaluation.employee_id === currentUser?.id && "bg-[var(--info-soft)]/50"
                  )}
                >
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-3 py-3.5 pl-4 text-left active:bg-[var(--fill-pressed)]"
                    onClick={() => handleViewDetails(evaluation)}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-foreground">{evaluation.employee?.name}</span>
                        {renderStatus(evaluation)}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-text-3">
                        {[
                          evaluation.employee?.is_active === false ? "已离职" : evaluation.department?.name,
                          evaluation.template?.name,
                          getPeriodValue(evaluation),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </div>
                    <div className="shrink-0 pr-4 text-base font-semibold text-foreground tabular-nums">
                      {formatScore(evaluation.total_score)}
                    </div>
                  </button>
                  {isHR && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="mr-2 -ml-2 rounded-full text-text-3"
                      aria-label="删除"
                      onClick={() => handleDelete(evaluation.id)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="max-lg:hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>员工</TableHead>
                <TableHead>部门</TableHead>
                <TableHead>考核模板</TableHead>
                <TableHead>周期</TableHead>
                <TableHead>总分</TableHead>
                <TableHead>状态</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {getFilteredEvaluations.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-12 text-center text-xs text-text-3">
                    {emptyText}
                  </TableCell>
                </TableRow>
              ) : (
                getFilteredEvaluations.map(evaluation => (
                  <TableRow
                    key={evaluation.id}
                    className={evaluation.employee_id === currentUser?.id ? "bg-[var(--info-soft)]/45" : ""}
                  >
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-2.5">
                        {evaluation.status !== "completed" && (
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              evaluation.employee_id === currentUser?.id ? "bg-[var(--info)]" : "bg-[var(--fill-strong)]"
                            }`}
                            title={evaluation.employee_id === currentUser?.id ? "我的未完成评估" : "未完成评估"}
                          />
                        )}
                        <div>
                          <div className="font-medium text-foreground">{evaluation.employee?.name}</div>
                          <div className="text-xs text-text-3">{evaluation.employee?.position}</div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-text-2">
                      {evaluation.department?.name}
                      {evaluation.department?.deleted && <span className="text-text-3">（已删除）</span>}
                      {evaluation.employee?.is_active === false && (
                        <span className="text-text-3"> · 已离职</span>
                      )}
                    </TableCell>
                    <TableCell className="text-foreground">{evaluation.template?.name}</TableCell>
                    <TableCell className="text-xs text-text-2">{getPeriodValue(evaluation)}</TableCell>
                    <TableCell>
                      <div className="text-base font-semibold text-foreground tabular-nums">
                        {formatScore(evaluation.total_score)}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">{renderStatus(evaluation)}</div>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button variant="outline" size="icon-sm" onClick={() => handleViewDetails(evaluation)} aria-label="查看详情">
                          <Eye className="size-3.5" />
                        </Button>
                        {isHR && (
                          <Button variant="outline" size="icon-sm" onClick={() => handleDelete(evaluation.id)} aria-label="删除">
                            <Trash2 className="size-3.5" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          </div>

          {/* 分页组件 */}
          {paginationData && (
            <div className="border-t border-[var(--separator)]">
              <Pagination
                currentPage={currentPage}
                totalPages={paginationData.totalPages}
                pageSize={pageSize}
                totalItems={paginationData.total}
                onPageChange={setCurrentPage}
                onPageSizeChange={handlePageSizeChange}
              />
            </div>
          )}
      </div>

      {/* 评分详情抽屉 */}
      <Sheet open={scoreDialogOpen} onOpenChange={setScoreDialogOpen}>
        <SheetContent className="md:max-w-4xl">
          <SheetHeader>
            <SheetTitle>考核详情 - {selectedEvaluation?.employee?.name}</SheetTitle>
          </SheetHeader>
          {selectedEvaluation && (
            <>
              {/* 可滚动的内容区域 */}
              <SheetBody className="space-y-4">
                {/* 基本信息卡片 */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                    <Label className="text-xs text-text-3">考核部门</Label>
                    <p className="mt-1 text-sm font-semibold text-foreground">
                      {selectedEvaluation.department?.name || selectedEvaluation.department_name || "-"}
                      {selectedEvaluation.department?.deleted && (
                        <span className="font-normal text-text-3">（已删除）</span>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1 rounded-xl bg-[var(--block-2)] p-3.5">
                    <Label className="text-xs text-text-3">评分人</Label>
                    {isHR && ["pending", "self_evaluated"].includes(selectedEvaluation.status) ? (
                      <EvaluatorPicker evaluation={selectedEvaluation} onChanged={handleEvaluatorChanged} />
                    ) : (
                      <p className="text-sm font-semibold text-foreground">{selectedEvaluation.evaluator?.name || "暂无"}</p>
                    )}
                  </div>
                  <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                    <Label className="text-xs text-text-3">考核模板</Label>
                    <p className="mt-1 text-sm font-semibold text-foreground">{selectedEvaluation.template?.name}</p>
                  </div>
                  <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                    <Label className="text-xs text-text-3">考核周期</Label>
                    <p className="mt-1 text-sm font-semibold text-foreground">{getPeriodValue(selectedEvaluation)}</p>
                  </div>
                  <div className="flex flex-col justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3.5">
                    <div className="flex items-center justify-between gap-1.5">
                      <Label className="whitespace-nowrap text-xs text-text-3">当前状态</Label>
                      <span className="text-xs font-medium text-text-2 tabular-nums">
                        {getStatusProgress(selectedEvaluation.status).step} /{" "}
                        {getStatusProgress(selectedEvaluation.status).total}
                      </span>
                    </div>
                    <div>{getStatusBadge(selectedEvaluation.status)}</div>
                    {(() => {
                      const percent =
                        (getStatusProgress(selectedEvaluation.status).step /
                          getStatusProgress(selectedEvaluation.status).total) *
                        100
                      let colorClass = "bg-[var(--fill-strong)]"
                      if (percent >= 100) {
                        colorClass = "bg-[var(--brand)]"
                      } else if (percent >= 75) {
                        colorClass = "bg-[var(--info)]"
                      } else if (percent >= 25) {
                        colorClass = "bg-[var(--warning)]"
                      } else {
                        colorClass = "bg-[var(--danger)]"
                      }
                      return (
                        <div className="relative h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                          <div
                            className={`${colorClass} h-2 rounded-full transition-all duration-300`}
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                      )
                    })()}
                  </div>
                </div>

                {/* 标签页 */}
                <Tabs
                  value={activeTab}
                  onValueChange={value => {
                    setActiveTab(value)
                    if (value === "summary" && comments.length === 0) {
                      fetchComments(selectedEvaluation.id)
                    }
                  }}
                >
                  <TabsList className="grid w-full grid-cols-2 mb-2">
                    <TabsTrigger value="details">评分详情</TabsTrigger>
                    <TabsTrigger value="summary">总结汇总</TabsTrigger>
                  </TabsList>

                  <TabsContent value="details" className="space-y-4" ref={detailsRef}>
                    {/* 自评指导和进度信息 */}
                    {canPerformAction(selectedEvaluation, "self") && (
                      <div className="space-y-3.5">
                        <div className="rounded-2xl bg-[var(--info-soft)] p-4">
                          <h4 className="mb-1.5 text-sm font-semibold text-[var(--info-text)]">自评指导</h4>
                          <ul className="space-y-1 text-xs leading-relaxed text-[var(--info-text)]">
                            <li>• 请根据本期间的实际工作表现进行客观评分</li>
                            <li>• 请在评价说明中详细描述您的工作亮点和改进计划</li>
                            <li>• 完成所有项目评分后，点击&quot;完成自评&quot;提交</li>
                          </ul>
                        </div>

                        {/* 评分进度 */}
                        <div className="rounded-2xl bg-[var(--primary-soft)] p-4">
                          <h4 className="mb-2 text-sm font-semibold text-[var(--primary-text)]">评分进度</h4>
                          <div className="flex items-center justify-between">
                            <span className="text-sm text-primary-text">
                              已完成 {scores.filter(s => !isUnknown(s.self_score)).length} / {scores.length} 项
                            </span>
                            <div className="flex-1 mx-4 bg-surface rounded-full h-2">
                              <div
                                className="bg-primary h-2 rounded-full transition-all duration-300"
                                style={{
                                  width: `${
                                    scores.length > 0
                                      ? (scores.filter(s => !isUnknown(s.self_score)).length / scores.length) *
                                        100
                                      : 0
                                  }%`,
                                }}
                              />
                            </div>
                            <span className="text-sm font-medium text-primary-text">
                              {scores.length > 0
                                ? Math.round(
                                    (scores.filter(s => !isUnknown(s.self_score)).length / scores.length) * 100
                                  )
                                : 0}
                              %
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* 上级评分指导信息 */}
                    {canPerformAction(selectedEvaluation, "manager") && (
                      <div className="space-y-3.5">
                        <div className="rounded-2xl bg-[var(--violet-soft)] p-4">
                          <h4 className="mb-1.5 text-sm font-semibold text-[var(--violet-text)]">上级评分指导</h4>
                          <ul className="space-y-1 text-xs leading-relaxed text-[var(--violet-text)]">
                            <li>• 请结合员工的自评内容和实际工作表现进行评分</li>
                            <li>• 评分应客观公正，既要认可成绩，也要指出不足</li>
                            <li>• 在评价说明中提供具体的改进建议和发展方向</li>
                            <li>• 完成所有项目评分后，点击&quot;完成主管评估&quot;提交</li>
                          </ul>
                        </div>

                        {/* 评分对比和进度 */}
                        <div className="rounded-2xl bg-[var(--warning-soft)] p-4">
                          <h4 className="mb-2 text-sm font-semibold text-[var(--warning-text)]">评分对比</h4>
                          <div className="grid grid-cols-2 gap-4 text-sm">
                            <div>
                              <span className="text-warning-text">员工自评总分：</span>
                              <span className="font-semibold text-warning-text">
                                {formatScore(scores.reduce((acc, score) => acc + (score.self_score ?? 0), 0))} 分
                              </span>
                            </div>
                            <div>
                              <span className="text-warning-text">主管评分进度：</span>
                              <span className="font-semibold text-warning-text">
                                {scores.filter(s => !isUnknown(s.manager_score)).length} / {scores.length} 项
                              </span>
                            </div>
                          </div>
                          <div className="mt-3">
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-xs text-warning-text">主管评分完成度</span>
                              <span className="text-xs font-medium text-warning-text">
                                {scores.length > 0
                                  ? Math.round(
                                      (scores.filter(s => !isUnknown(s.manager_score)).length /
                                        scores.length) *
                                        100
                                    )
                                  : 0}
                                %
                              </span>
                            </div>
                            <div className="w-full bg-surface rounded-full h-2">
                              <div
                                className="bg-warning h-2 rounded-full transition-all duration-300"
                                style={{
                                  width: `${
                                    scores.length > 0
                                      ? (scores.filter(s => !isUnknown(s.manager_score)).length /
                                          scores.length) *
                                        100
                                      : 0
                                  }%`,
                                }}
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* HR审核指导信息 */}
                    {canPerformAction(selectedEvaluation, "hr") && (
                      <div className="space-y-3.5">
                        <div className="rounded-2xl bg-[var(--info-soft)] p-4">
                          <h4 className="mb-1.5 text-sm font-semibold text-[var(--info-text)]">HR审核指导</h4>
                          <ul className="space-y-1 text-xs leading-relaxed text-[var(--info-text)]">
                        {performanceRuleEnabled && (
                          <li>• 已启用绩效规则，提交审核时系统会自动按配置计算HR评分</li>
                        )}
                            <li>• 审核员工自评与上级评分的合理性和一致性</li>
                            <li>• 检查评分是否符合公司绩效标准和政策</li>
                            <li>• 确认最终评分并可进行必要的调整</li>
                            <li>• 注意：如果员工无直属主管，主管评分会自动填入自评分数</li>
                            <li>• 完成审核后，评估将进入员工确认阶段</li>
                          </ul>
                        </div>

                        {/* HR审核总结 */}
                        <div className="rounded-xl bg-[var(--block-2)] p-4">
                          <h4 className="mb-3 text-sm font-semibold text-foreground">评分汇总分析</h4>
                          <div className="grid grid-cols-1 gap-3 text-sm md:grid-cols-3">
                            <div className="rounded-xl bg-[var(--block)] p-3.5">
                              <div className="text-xs text-text-3">员工自评总分</div>
                              <div className="mt-1 text-2xl font-bold text-[var(--info-text)] tabular-nums">
                                {scores.reduce((acc, score) => acc + (score.self_score ?? 0), 0)}
                              </div>
                              <div className="mt-0.5 text-xs text-text-3 tabular-nums">
                                平均分：
                                {scores.length > 0
                                  ? formatScore(scores.reduce((acc, score) => acc + (score.self_score ?? 0), 0) / scores.length)
                                  : 0}
                              </div>
                            </div>
                            <div className="rounded-xl bg-[var(--block)] p-3.5">
                              <div className="text-xs text-text-3">主管评分总分</div>
                              <div className="mt-1 text-2xl font-bold text-[var(--violet-text)] tabular-nums">
                                {scores.reduce((acc, score) => acc + (score.manager_score ?? 0), 0)}
                              </div>
                              <div className="mt-0.5 text-xs text-text-3 tabular-nums">
                                平均分：
                                {scores.length > 0
                                  ? formatScore(scores.reduce((acc, score) => acc + (score.manager_score ?? 0), 0) / scores.length)
                                  : 0}
                              </div>
                            </div>
                            <div className="rounded-xl bg-[var(--block)] p-3.5">
                              <div className="text-xs text-text-3">评分差异分析</div>
                              <div className="mt-1 text-2xl font-bold text-[var(--warning-text)] tabular-nums">
                                {formatScore(
                                  Math.abs(
                                    scores.reduce((acc, score) => acc + (score.self_score ?? 0), 0) -
                                      scores.reduce((acc, score) => acc + (score.manager_score ?? 0), 0)
                                  )
                                )}
                              </div>
                              <div className="mt-0.5 text-xs text-text-3">自评与主管评分差值</div>
                            </div>
                          </div>

                          {/* 差异分析提示 */}
                          {Math.abs(
                            scores.reduce((acc, score) => acc + (score.self_score ?? 0), 0) -
                              scores.reduce((acc, score) => acc + (score.manager_score ?? 0), 0)
                                  ) > 10 && (
                            <div className="mt-3 p-3 bg-warning-soft rounded">
                              <div className="flex items-start gap-1.5 text-sm text-warning-text">
                                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                                <span>
                                  <strong>注意：</strong>
                                  员工自评与主管评分存在较大差异，建议重点关注并在最终评分中做出合理调整。
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* 邀请评分功能 */}
                    {canPerformAction(selectedEvaluation, "invite") && (
                      <div className="space-y-3.5">
                        <div className="rounded-2xl bg-[var(--violet-soft)] p-4">
                          <div className="mb-3 flex items-center justify-between">
                            <h4 className="text-sm font-semibold text-[var(--violet-text)]">邀请评分</h4>
                            {isHR && selectedEvaluation?.status !== "completed" && (
                              <Button
                                variant="outline"
                                size="sm"
                                className="rounded-full bg-[var(--block)] hover:bg-[var(--block-hover)]"
                                onClick={() => {
                                  setInvitationForm({ invitees: [], message: "" })
                                  setInvitationDialogOpen(true)
                                }}
                              >
                                <Plus className="h-3.5 w-3.5" />
                                邀请评分
                              </Button>
                            )}
                          </div>

                          {/* 邀请列表 */}
                          {invitations.length > 0 ? (
                            <div className="space-y-2">
                              <div className="text-sm text-violet-text">
                                已邀请 {invitations.length} 人进行评分
                              </div>
                              {invitations.map(invitation => (
                                <div
                                  key={invitation.id}
                                  className="flex items-center justify-between rounded-xl bg-[var(--block)] p-3"
                                >
                                  <div className="flex items-center space-x-3">
                                    <div>
                                      <div className="font-medium text-sm">{invitation.invitee?.name}</div>
                                      <div className="text-xs text-muted-foreground">
                                        {invitation.invitee?.position}
                                      </div>
                                    </div>
                                  </div>
                                  <div className="flex items-center space-x-2">
                                    <div className="text-xs">
                                      {invitation.status === "pending" && (
                                        <span className="px-2 py-1 bg-warning-soft text-warning-text rounded-full">
                                          待接受
                                        </span>
                                      )}
                                      {invitation.status === "accepted" && (
                                        <span className="px-2 py-1 bg-info-soft text-info-text rounded-full">
                                          已接受
                                        </span>
                                      )}
                                      {invitation.status === "declined" && (
                                        <span className="px-2 py-1 bg-danger-soft text-danger-text rounded-full">
                                          已拒绝
                                        </span>
                                      )}
                                      {invitation.status === "cancelled" && (
                                        <span className="px-2 py-1 bg-fill text-foreground rounded-full">
                                          已撤销
                                        </span>
                                      )}
                                      {invitation.status === "completed" && (
                                        <span className="px-2 py-1 bg-primary-soft text-primary-text rounded-full">
                                          已完成
                                        </span>
                                      )}
                                    </div>

                                    {/* 操作按钮 */}
                                    <div className="flex items-center space-x-1">
                                      {invitation.status === "pending" && isHR && (
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          onClick={() => handleCancelInvitation(invitation.id)}
                                          className="h-6 w-6 p-0 text-danger-text hover:text-danger-text"
                                        >
                                          <XCircle className="w-3 h-3" />
                                        </Button>
                                      )}
                                      {invitation.status === "declined" && isHR && (
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          onClick={() => handleReinvite(invitation.id)}
                                          className="h-6 w-6 p-0 text-info-text hover:text-info-text"
                                        >
                                          <RefreshCcw className="w-3 h-3" />
                                        </Button>
                                      )}
                                      {/* 删除按钮 - 只有HR可以删除，且考核未完成时才能删除 */}
                                      {isHR && selectedEvaluation?.status !== "completed" && (
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          onClick={() => handleDeleteInvitation(invitation.id)}
                                          className="h-6 w-6 p-0 text-text-3 hover:text-foreground"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </Button>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="text-sm text-violet-text">
                              暂无邀请评分，点击&quot;邀请评分&quot;按钮来邀请同事为此评估提供意见
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* 邀请评分结果展示 - 所有有权限的用户都可以查看 */}
                    {(["self_evaluated", "manager_evaluated", "pending_confirm", "completed"].includes(selectedEvaluation?.status || "") &&
                      (isHR || 
                       selectedEvaluation?.employee_id === currentUser?.id || 
                       invitations.some(inv => inv.invitee_id === currentUser?.id))) && (
                      <div className="space-y-4">
                        {Object.keys(invitationScores).length > 0 && (
                          <div className="rounded-xl bg-[var(--block-2)] p-4">
                            <h4 className="mb-3 text-sm font-semibold text-foreground">邀请评分结果</h4>
                            <div className="space-y-3">
                              {Object.entries(invitationScores).map(([invitationId, scores]) => {
                                const invitation = invitations.find(inv => inv.id === parseInt(invitationId))
                                if (!invitation) return null

                                const totalScore = scores.reduce((sum, score) => sum + (score.score || 0), 0)

                                return (
                                  <div key={invitationId} className="rounded-xl bg-[var(--block)] p-3.5">
                                    <div className="mb-1.5 flex items-center justify-between">
                                      <div className="text-sm font-medium text-foreground">{invitation.invitee?.name} 的评分</div>
                                      <div className="text-base font-semibold text-[var(--info-text)] tabular-nums">
                                        {formatScore(totalScore)} 分
                                      </div>
                                    </div>
                                    <div className="mb-2.5 text-xs text-text-3">
                                      {invitation.invitee?.position} | 完成时间:{" "}
                                      {new Date(invitation.updated_at).toLocaleString()}
                                    </div>
                                    <div className="grid grid-cols-1 gap-2">
                                      {scores.map(score => (
                                        <div key={score.id} className="relative flex items-center justify-between pl-3.5 text-xs">
                                          <div className="absolute left-0 top-0 text-text-3">•</div>
                                          <div className="text-text-2">
                                            <div>{score.item?.name}</div>
                                            {score.comment && (
                                              <div className="text-text-3">
                                                说明：{score.comment}
                                              </div>
                                            )}
                                          </div>
                                          <div className="shrink-0 font-semibold text-foreground tabular-nums">
                                            {formatScore(score.score || 0)} / {formatScore(score.item?.max_score || 0)}
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          </div>
                        )}
                        {Object.keys(invitationScores).length === 0 && invitations.length > 0 && (
                          <div className="rounded-xl bg-[var(--block-2)] p-4 text-center text-xs text-text-3">
                            暂无已完成的邀请评分结果
                          </div>
                        )}
                      </div>
                    )}

                    {scores.map(score => (
                      <Card key={score.id} role="score-item" data-score-id={score.id} className="rounded-xl bg-[var(--block-2)] py-4">
                        <CardContent className="px-4">
                          <div className="space-y-4">
                            {/* 项目信息 */}
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                              <div className="min-w-0 flex-1">
                                <h4 className="text-[15px] font-semibold text-foreground">{score.item?.name}</h4>
                                <pre className="mt-1 whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-text-2">
                                  {score.item?.description}
                                </pre>
                                <p className="mt-1 text-xs text-text-3 tabular-nums">
                                  满分：{isUnknown(score.item?.max_score) ? "-" : formatScore(score.item?.max_score as number)}
                                </p>
                              </div>
                              <div className="shrink-0 rounded-xl bg-[var(--fill)] px-3.5 py-2 text-center">
                                <div className="text-xl font-bold text-[var(--info-text)] tabular-nums">
                                  {isUnknown(score.final_score ?? score.hr_score ?? score.manager_score ?? score.self_score)
                                    ? "-"
                                    : formatScore((score.final_score ?? score.hr_score ?? score.manager_score ?? score.self_score) as number)}
                                </div>
                                <div className="text-[11px] text-text-3">
                                  {getScoreLabel(selectedEvaluation.status)}
                                </div>
                              </div>
                            </div>

                            {/* 评分区域 */}
                            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                              {/* 自评区域 */}
                              <div className="space-y-2">
                                <Label className="text-sm font-medium flex items-center h-6">
                                  自评分数
                                  {canPerformAction(selectedEvaluation, "self") && (
                                    <Popover
                                      open={openPopovers[`${score.id}-self`] || false}
                                      onOpenChange={open => {
                                        const popoverKey = `${score.id}-self`
                                        setOpenPopovers(prev => ({
                                          ...prev,
                                          [popoverKey]: open,
                                        }))
                                      }}
                                    >
                                      <PopoverTrigger asChild>
                                        <Button variant="ghost" size="sm" className="ml-2 h-6 w-6 p-0">
                                          <Edit2 className="w-3 h-3" />
                                        </Button>
                                      </PopoverTrigger>
                                      <PopoverContent className="w-80" align="start" onOpenAutoFocus={(e) => isTouch ? e.preventDefault() : undefined}>
                                        <div className="grid gap-4">
                                          <div className="space-y-2">
                                            <h4 className="leading-none font-medium">自评编辑</h4>
                                            <p className="text-muted-foreground text-sm">编辑您的自评分数和评价说明</p>
                                          </div>
                                          <div className="grid gap-2">
                                            <div className="grid grid-cols-3 items-center gap-4">
                                              <Label htmlFor="self-score">评分</Label>
                                              <Input
                                                id="self-score"
                                                type="number"
                                                step="0.1"
                                                defaultValue={score.self_score?.toString() || ""}
                                                className="col-span-2 h-8"
                                                placeholder={generateInputPlaceholder(score.item?.max_score ?? 0)}
                                                onInput={e => scoreInputValidation(e, score.item?.max_score ?? 0)}
                                              />
                                            </div>
                                            <div className="grid grid-cols-3 items-start gap-4">
                                              <Label htmlFor="self-comment">评价说明</Label>
                                              <Textarea
                                                id="self-comment"
                                                defaultValue={score.self_comment || ""}
                                                className="col-span-2 min-h-[60px] resize-none"
                                                placeholder="请输入评价说明..."
                                              />
                                            </div>
                                            <div className="flex justify-end space-x-2 pt-2">
                                              <Button
                                                size="sm"
                                                onClick={() => {
                                                  const scoreInput = document.getElementById(
                                                    "self-score"
                                                  ) as HTMLInputElement
                                                  const commentInput = document.getElementById(
                                                    "self-comment"
                                                  ) as HTMLTextAreaElement
                                                  handleSaveScoreFromPopover(
                                                    score.id,
                                                    "self",
                                                    scoreInput.value,
                                                    commentInput.value
                                                  )
                                                }}
                                              >
                                                <Save className="w-3 h-3 mr-1" />
                                                保存
                                              </Button>
                                            </div>
                                          </div>
                                        </div>
                                      </PopoverContent>
                                    </Popover>
                                  )}
                                </Label>

                                <div>
                                  <div className="text-sm font-medium">{isUnknown(score.self_score) ? "未评分" : formatScore(score.self_score as number)}</div>
                                  <div className="text-sm text-muted-foreground bg-fill p-2 rounded mt-1">
                                    {score.self_comment || "暂无说明"}
                                  </div>
                                </div>
                              </div>

                              {/* 主管评分区域 */}
                              <div className="space-y-2">
                                <Label className="text-sm font-medium flex items-center h-6">
                                  主管评分
                                  {canPerformAction(selectedEvaluation, "manager") && (
                                    <Popover
                                      open={openPopovers[`${score.id}-manager`] || false}
                                      onOpenChange={open => {
                                        const popoverKey = `${score.id}-manager`
                                        setOpenPopovers(prev => ({
                                          ...prev,
                                          [popoverKey]: open,
                                        }))
                                      }}
                                    >
                                      <PopoverTrigger asChild>
                                        <Button variant="ghost" size="sm" className="ml-2 h-6 w-6 p-0">
                                          <Edit2 className="w-3 h-3" />
                                        </Button>
                                      </PopoverTrigger>
                                      <PopoverContent className="w-80" align="start" onOpenAutoFocus={(e) => isTouch ? e.preventDefault() : undefined}>
                                        <div className="grid gap-4">
                                          <div className="space-y-2">
                                            <h4 className="leading-none font-medium">主管评分编辑</h4>
                                            <p className="text-muted-foreground text-sm">编辑主管评分和评价说明</p>
                                          </div>
                                          <div className="grid gap-2">
                                            <div className="grid grid-cols-3 items-center gap-4">
                                              <Label htmlFor="manager-score">评分</Label>
                                              <Input
                                                id="manager-score"
                                                type="number"
                                                step="0.1"
                                                defaultValue={score.manager_score?.toString() || ""}
                                                className="col-span-2 h-8"
                                                placeholder={generateInputPlaceholder(score.item?.max_score ?? 0)}
                                                onInput={e => scoreInputValidation(e, score.item?.max_score ?? 0)}
                                              />
                                            </div>
                                            <div className="grid grid-cols-3 items-start gap-4">
                                              <Label htmlFor="manager-comment">评价说明</Label>
                                              <Textarea
                                                id="manager-comment"
                                                defaultValue={score.manager_comment || ""}
                                                className="col-span-2 min-h-[60px] resize-none"
                                                placeholder="请输入评价说明..."
                                              />
                                            </div>
                                            <div className="grid grid-cols-3 items-center gap-4 text-xs mt-2">
                                              <div>&nbsp;</div>
                                              <div className="col-span-2 text-info-text">
                                                <div
                                                  onClick={() => {
                                                    const scoreInput = document.getElementById(
                                                      "manager-score"
                                                    ) as HTMLInputElement
                                                    scoreInput.value = score.self_score?.toString() || ""
                                                  }}
                                                  className="cursor-pointer hover:underline truncate"
                                                  title="点击采用员工自评分数"
                                                >
                                                  员工自评：{formatScore(score.self_score || 0)}分
                                                </div>
                                              </div>
                                            </div>
                                            <div className="flex justify-end space-x-2 pt-2">
                                              <Button
                                                size="sm"
                                                onClick={() => {
                                                  const scoreInput = document.getElementById(
                                                    "manager-score"
                                                  ) as HTMLInputElement
                                                  const commentInput = document.getElementById(
                                                    "manager-comment"
                                                  ) as HTMLTextAreaElement
                                                  handleSaveScoreFromPopover(
                                                    score.id,
                                                    "manager",
                                                    scoreInput.value,
                                                    commentInput.value
                                                  )
                                                }}
                                              >
                                                <Save className="w-3 h-3 mr-1" />
                                                保存
                                              </Button>
                                            </div>
                                          </div>
                                        </div>
                                      </PopoverContent>
                                    </Popover>
                                  )}
                                </Label>

                                <div>
                                  <div className="flex items-center gap-2">
                                    <div className="text-sm font-medium">{isUnknown(score.manager_score) ? "未评分" : formatScore(score.manager_score as number)}</div>
                                    {score.manager_auto && (
                                      <Tooltip>
                                        <TooltipTrigger
                                          className="inline-flex items-center text-warning-text"
                                          aria-label="系统自动评分提示"
                                        >
                                          <AlertTriangle className="size-3.5" aria-hidden="true" />
                                        </TooltipTrigger>
                                        <TooltipContent>
                                          <p className="text-warning-text">主管评分为系统自动填入，该员工无直属主管</p>
                                        </TooltipContent>
                                      </Tooltip>
                                    )}
                                  </div>
                                  <div className="text-sm text-muted-foreground bg-fill p-2 rounded mt-1">
                                    {score.manager_comment || "暂无说明"}
                                  </div>
                                </div>
                              </div>

                              {/* HR评分区域 */}
                              <div className="space-y-2">
                                <Label className="text-sm font-medium flex items-center h-6">
                                  HR评分
                                  {canPerformAction(selectedEvaluation, "hr") && (
                                    <Popover
                                      open={openPopovers[`${score.id}-hr`] || false}
                                      onOpenChange={open => {
                                        const popoverKey = `${score.id}-hr`
                                        setOpenPopovers(prev => ({
                                          ...prev,
                                          [popoverKey]: open,
                                        }))
                                      }}
                                    >
                                      <PopoverTrigger asChild>
                                        <Button variant="ghost" size="sm" className="ml-2 h-6 w-6 p-0">
                                          <Edit2 className="w-3 h-3" />
                                        </Button>
                                      </PopoverTrigger>
                                      <PopoverContent className="w-80" align="start" onOpenAutoFocus={(e) => isTouch ? e.preventDefault() : undefined}>
                                        <div className="grid gap-4">
                                          <div className="space-y-2">
                                            <h4 className="leading-none font-medium">HR评分编辑</h4>
                                            <p className="text-muted-foreground text-sm">编辑HR评分和评价说明</p>
                                          </div>
                                          <div className="grid gap-2">
                                            <div className="grid grid-cols-3 items-center gap-4">
                                              <Label htmlFor="hr-score">评分</Label>
                                              <Input
                                                id="hr-score"
                                                type="number"
                                                step="0.1"
                                                defaultValue={score.hr_score?.toString() || ""}
                                                className="col-span-2 h-8"
                                                placeholder={generateInputPlaceholder(score.item?.max_score ?? 0)}
                                                onInput={e => scoreInputValidation(e, score.item?.max_score ?? 0)}
                                              />
                                            </div>
                                            <div className="grid grid-cols-3 items-start gap-4">
                                              <Label htmlFor="hr-comment">评价说明</Label>
                                              <Textarea
                                                id="hr-comment"
                                                defaultValue={score.hr_comment || ""}
                                                className="col-span-2 min-h-[60px] resize-none"
                                                placeholder="请输入评价说明..."
                                              />
                                            </div>
                                            <div className="grid grid-cols-3 items-center gap-4 text-xs mt-2">
                                              <div>&nbsp;</div>
                                              <div className="col-span-2 flex flex-col gap-1.5 text-info-text">
                                                <div
                                                  onClick={() => {
                                                    const scoreInput = document.getElementById(
                                                      "hr-score"
                                                    ) as HTMLInputElement
                                                    scoreInput.value = score.self_score?.toString() || ""
                                                  }}
                                                  className="cursor-pointer hover:underline truncate"
                                                  title="点击采用员工自评分数"
                                                >
                                                  员工自评：{formatScore(score.self_score || 0)}分
                                                </div>
                                                <div className="flex items-center gap-1">
                                                  <div
                                                    onClick={() => {
                                                      const scoreInput = document.getElementById(
                                                        "hr-score"
                                                      ) as HTMLInputElement
                                                      scoreInput.value = score.manager_score?.toString() || ""
                                                    }}
                                                    className="cursor-pointer hover:underline truncate"
                                                    title="点击采用主管评分"
                                                  >
                                                     主管评分：{formatScore(score.manager_score || 0)}分
                                                  </div>
                                                  {score.manager_auto && (
                                                    <Tooltip>
                                                      <TooltipTrigger
                                                        className="inline-flex items-center text-warning-text"
                                                        aria-label="系统自动评分提示"
                                                      >
                                                        <AlertTriangle className="size-3.5" aria-hidden="true" />
                                                      </TooltipTrigger>
                                                      <TooltipContent>
                                                        <p className="text-warning-text">主管评分为系统自动填入，该员工无直属主管</p>
                                                      </TooltipContent>
                                                    </Tooltip>
                                                  )}
                                                </div>
                                                {itemInvitationScores(score.item_id).map(item => {
                                                  return (
                                                    <div 
                                                    key={item.invitation.id}
                                                    onClick={() => {
                                                      const scoreInput = document.getElementById(
                                                        "hr-score"
                                                      ) as HTMLInputElement
                                                      scoreInput.value = item.invitationScore.score?.toString() || ""
                                                    }}
                                                    className="cursor-pointer hover:underline truncate"
                                                    title={`点击采用${item.invitation.invitee?.name}（邀请）的评分`}
                                                    >
                                                      {item.invitation.invitee?.name}（邀请）：{isUnknown(item.invitationScore.score) ? "-" : formatScore(item.invitationScore.score as number)}分
                                                    </div>
                                                  )
                                                })}
                                                <div
                                                  onClick={() => {
                                                    const scoreInput = document.getElementById(
                                                      "hr-score"
                                                    ) as HTMLInputElement
                                                    scoreInput.value = itemAverageScore(score) || ""
                                                  }}
                                                  className="cursor-pointer hover:underline truncate"
                                                  title="点击采用平均分"
                                                >
                                                  平均分：{itemAverageScore(score)}分
                                                </div>
                                              </div>
                                            </div>
                                            <div className="flex justify-end space-x-2 pt-2">
                                              <Button
                                                size="sm"
                                                onClick={() => {
                                                  const scoreInput = document.getElementById(
                                                    "hr-score"
                                                  ) as HTMLInputElement
                                                  const commentInput = document.getElementById(
                                                    "hr-comment"
                                                  ) as HTMLTextAreaElement
                                                  handleSaveScoreFromPopover(
                                                    score.id,
                                                    "hr",
                                                    scoreInput.value,
                                                    commentInput.value
                                                  )
                                                }}
                                              >
                                                <Save className="w-3 h-3 mr-1" />
                                                保存
                                              </Button>
                                            </div>
                                          </div>
                                        </div>
                                      </PopoverContent>
                                    </Popover>
                                  )}
                                </Label>

                                <div>
                                  <div className="text-sm font-medium">{isUnknown(score.hr_score) ? "未评分" : formatScore(score.hr_score as number)}</div>
                                  <div className="text-sm text-muted-foreground bg-fill p-2 rounded mt-1">
                                    {score.hr_comment || "暂无说明"}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </TabsContent>

                  <TabsContent value="summary" className="space-y-4">
                    <Card className="rounded-xl bg-[var(--block-2)]">
                      <CardContent className="p-4">
                        <div className="text-center space-y-4">
                          <div>
                            <h3 className="text-2xl font-bold">总分统计</h3>
                            <div className="text-4xl font-bold text-info-text mt-2">
                              {formatScore(
                                selectedEvaluation?.total_score !== undefined
                                  ? selectedEvaluation.total_score
                                  : scores.reduce(
                                      (acc, score) =>
                                        acc +
                                        (score.final_score ?? score.hr_score ?? score.manager_score ?? score.self_score ?? 0),
                                      0
                                    )
                              )}
                            </div>
                            <p className="text-muted-foreground">
                              满分 {formatScore(scores.reduce((acc, score) => acc + (score.item?.max_score || 0), 0))} 分
                            </p>
                          </div>

                          {/* 计算邀请评分总分 */}
                          {(() => {
                            const invitationTotalScore = Object.values(invitationScores).reduce((total, scores) => {
                              return total + scores.reduce((sum, score) => sum + (score.score ?? 0), 0)
                            }, 0)
                            const hasInvitations = Object.keys(invitationScores).length > 0
                            const gridCols = hasInvitations ? "grid-cols-2 sm:grid-cols-5" : "grid-cols-2 sm:grid-cols-4"

                            return (
                              <div className={`grid ${gridCols} gap-2.5 text-center`}>
                                <div className="rounded-xl bg-[var(--fill)] p-3">
                                  <div className="text-lg font-semibold tabular-nums">
                                    {formatScore(scores.reduce((acc, score) => acc + (score.self_score ?? 0), 0))}
                                  </div>
                                  <div className="mt-0.5 text-xs text-text-3">自评总分</div>
                                </div>
                                <div className="rounded-xl bg-[var(--fill)] p-3">
                                  <div className="text-lg font-semibold tabular-nums">
                                    {formatScore(scores.reduce((acc, score) => acc + (score.manager_score ?? 0), 0))}
                                  </div>
                                  <div className="mt-0.5 text-xs text-text-3">主管评分</div>
                                </div>
                                {hasInvitations && (
                                  <div className="rounded-xl bg-[var(--fill)] p-3">
                                    <div className="text-lg font-semibold text-[var(--violet-text)] tabular-nums">
                                      {formatScore(invitationTotalScore)}
                                    </div>
                                    <div className="mt-0.5 text-xs text-text-3">
                                      邀请评分
                                      <span className="ml-1">({Object.keys(invitationScores).length}人)</span>
                                    </div>
                                  </div>
                                )}
                                <div className="rounded-xl bg-[var(--fill)] p-3">
                                  <div className="text-lg font-semibold tabular-nums">
                                    {formatScore(scores.reduce((acc, score) => acc + (score.hr_score ?? 0), 0))}
                                  </div>
                                  <div className="mt-0.5 text-xs text-text-3">HR评分</div>
                                </div>
                                <div className="rounded-xl bg-[var(--fill)] p-3">
                                  <div className="text-lg font-semibold text-[var(--primary-text)] tabular-nums">
                                    {formatScore(
                                      selectedEvaluation?.final_comment && selectedEvaluation.final_comment.trim()
                                        ? selectedEvaluation.total_score
                                        : scores.reduce((acc, score) => acc + (score.final_score ?? 0), 0)
                                    )}
                                  </div>
                                  <div className="mt-0.5 text-xs text-text-3">最终得分</div>
                                </div>
                              </div>
                            )
                          })()}
                        </div>
                      </CardContent>
                    </Card>

                    {/* 异议状态显示 */}
                    {(selectedEvaluation?.has_objection ||
                      (selectedEvaluation?.objection_reason && selectedEvaluation.status === "pending_confirm")) && (
                      <Card className="rounded-xl bg-[var(--block-2)]">
                        <CardContent className="p-4">
                          <div className="space-y-3">
                            <div className="flex items-center gap-2">
                              <h3 className="text-lg font-semibold text-warning-text">
                                {selectedEvaluation?.has_objection ? "异议处理中" : "异议已处理，待确认"}
                              </h3>
                              <Badge variant="outline" className="text-xs text-warning-text">
                                {selectedEvaluation?.has_objection ? "待HR处理" : "待员工确认"}
                              </Badge>
                            </div>
                            {selectedEvaluation.objection_reason && (
                              <div className="bg-warning-soft rounded-lg p-3">
                                <Label className="text-sm font-medium text-warning-text mb-2 block">
                                  员工异议原因：
                                </Label>
                                <p className="text-sm text-warning-text whitespace-pre-wrap">
                                  {selectedEvaluation.objection_reason}
                                </p>
                              </div>
                            )}
                            {selectedEvaluation?.has_objection && isHR && (
                              <p className="text-xs text-muted-foreground">
                                请点击&ldquo;处理异议&rdquo;按钮进行处理
                              </p>
                            )}
                            {(selectedEvaluation?.has_objection ||
                              selectedEvaluation.status === "pending_confirm") &&
                              (isManager || currentUser?.id === selectedEvaluation.employee_id) && (
                                <p className="text-xs text-muted-foreground">
                                  {selectedEvaluation?.has_objection
                                    ? "异议已提交，等待HR处理"
                                    : "HR已处理异议，等待您确认最终得分"}
                                </p>
                              )}
                          </div>
                        </CardContent>
                      </Card>
                    )}

                    {/* 异议处理说明（HR已处理） */}
                    {selectedEvaluation?.final_comment && selectedEvaluation.final_comment.trim() && !selectedEvaluation.has_objection && (
                      <Card className="rounded-xl bg-[var(--block-2)]">
                        <CardContent className="p-4">
                          <div className="space-y-2">
                            <div className="flex items-center gap-2">
                              <h3 className="text-lg font-semibold">异议处理说明</h3>
                              <Badge variant="outline" className="text-xs">
                                已处理
                              </Badge>
                            </div>
                            {selectedEvaluation.objection_reason && (
                              <div className="bg-warning-soft rounded-lg p-3">
                                <Label className="text-sm font-medium text-warning-text mb-2 block">
                                  员工异议原因：
                                </Label>
                                <p className="text-sm text-warning-text whitespace-pre-wrap">
                                  {selectedEvaluation.objection_reason}
                                </p>
                              </div>
                            )}
                            <div className="rounded-xl bg-[var(--fill)] p-3">
                              <p className="text-sm text-foreground whitespace-pre-wrap">
                                {selectedEvaluation.final_comment}
                              </p>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              最终得分已从系统计算值调整为 {formatScore(selectedEvaluation.total_score)} 分
                            </p>
                          </div>
                        </CardContent>
                      </Card>
                    )}

                    {/* 绩效评论卡片 */}
                    <Card className="mt-4 rounded-xl bg-[var(--block-2)]">
                      <CardHeader>
                        <CardTitle className="flex flex-wrap items-center justify-between gap-4">
                          <div className="flex items-center">
                            <MessageCircle className="w-5 h-5 mr-2" />
                            绩效评论 ({comments.length})
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-3">
                            {!isAddingComment && (
                              <Button variant="outline" size="sm" onClick={() => setIsAddingComment(true)}>
                                <Plus className="w-4 h-4 mr-1" />
                                添加评论
                              </Button>
                            )}
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={isLoadingComments}
                              onClick={() => {
                                fetchComments(selectedEvaluation.id)
                              }}
                            >
                              {isLoadingComments ? (
                                <Loader2 className="w-4 h-4 mr-1 animate-spin" />
                              ) : (
                                <RefreshCcw className="w-4 h-4 mr-1" />
                              )}
                              刷新
                            </Button>
                          </div>
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        {/* 添加评论表单 */}
                        {isAddingComment && (
                          <div className="space-y-4 mb-4 p-4 bg-fill rounded-lg">
                            <div className="flex flex-col gap-2">
                              <Label htmlFor="newComment">评论内容</Label>
                              <Textarea
                                id="newComment"
                                placeholder="请输入您的评论..."
                                value={newComment}
                                onChange={e => setNewComment(e.target.value)}
                                className="mt-1 min-h-[100px]"
                              />
                            </div>
                            <div className="flex items-center space-x-2">
                              <input
                                type="checkbox"
                                id="newPrivate"
                                checked={newCommentPrivate}
                                onChange={e => setNewCommentPrivate(e.target.checked)}
                                className="size-4 accent-primary"
                              />
                              <Label htmlFor="newPrivate" className="text-sm">
                                仅自己可见
                              </Label>
                            </div>
                            <div className="flex justify-end space-x-2">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setIsAddingComment(false)
                                  setNewComment("")
                                  setNewCommentPrivate(false)
                                }}
                              >
                                取消
                              </Button>
                              <Button
                                size="sm"
                                onClick={handleAddComment}
                                disabled={isSavingComment || !newComment.trim()}
                              >
                                {isSavingComment ? "保存中..." : "保存评论"}
                              </Button>
                            </div>
                          </div>
                        )}

                        {/* 评论列表 */}
                        {comments.length === 0 ? (
                          isLoadingComments ? (
                            <div className="h-32 flex flex-col items-center justify-center text-muted-foreground">
                              <p className="text-sm">加载评论中...</p>
                            </div>
                          ) : (
                            <div className="h-32 flex flex-col items-center justify-center text-muted-foreground">
                              <MessageCircle className="w-12 h-12 mx-auto mb-3 text-muted/50" />
                              <p className="text-sm">暂无评论</p>
                              <p className="text-xs mt-1">点击&quot;添加评论&quot;按钮来记录您的想法</p>
                            </div>
                          )
                        ) : (
                          <div className="space-y-3">
                            {comments.map(comment => (
                              <div key={comment.id} className="rounded-xl bg-[var(--fill)] p-4">
                                <div className="flex items-start justify-between">
                                  <div className="flex-1">
                                    <div className="flex items-center mb-2">
                                      <span className="font-medium text-sm">
                                        {comment.user?.name ?? "系统"}
                                      </span>
                                      {comment.user_id !== 0 && (
                                        <span className="text-xs text-muted-foreground ml-2">
                                          {comment.user?.position}
                                        </span>
                                      )}
                                      <span className="text-xs text-muted-foreground/70 ml-2">
                                        {new Date(comment.created_at).toLocaleString()}
                                      </span>
                                      <div className="flex items-center ml-2 text-xs text-muted-foreground">
                                        {comment.is_private ? (
                                          <>
                                            <Lock className="w-3 h-3 mr-1" />
                                            仅自己可见
                                          </>
                                        ) : (
                                          <>
                                            <Globe className="w-3 h-3 mr-1" />
                                            公开可见
                                          </>
                                        )}
                                      </div>
                                    </div>

                                    {editingCommentId === comment.id ? (
                                      <div className="space-y-3">
                                        <Textarea
                                          value={editingCommentContent}
                                          onChange={e => setEditingCommentContent(e.target.value)}
                                          className="min-h-[80px]"
                                        />
                                        <div className="flex items-center space-x-2">
                                          <input
                                            type="checkbox"
                                            id={`edit-private-${comment.id}`}
                                            checked={editingCommentPrivate}
                                            onChange={e => setEditingCommentPrivate(e.target.checked)}
                                            className="size-4 accent-primary"
                                          />
                                          <Label htmlFor={`edit-private-${comment.id}`} className="text-sm">
                                            仅自己可见
                                          </Label>
                                        </div>
                                        <div className="flex justify-end space-x-2">
                                          <Button variant="outline" size="sm" onClick={handleCancelEditComment}>
                                            取消
                                          </Button>
                                          <Button
                                            size="sm"
                                            onClick={() => handleSaveEditComment(comment.id)}
                                            disabled={isSavingComment}
                                          >
                                            {isSavingComment ? "保存中..." : "保存"}
                                          </Button>
                                        </div>
                                      </div>
                                    ) : (
                                      <p className="text-sm text-foreground whitespace-pre-wrap">{comment.content}</p>
                                    )}
                                  </div>

                                  {editingCommentId !== comment.id && 
                                   comment.user_id === currentUser?.id && 
                                   !isAutoScoreComment(comment) && (
                                    <div className="flex items-center space-x-1 ml-2">
                                      <Button variant="ghost" size="sm" onClick={() => handleStartEditComment(comment)}>
                                        <Edit2 className="w-3 h-3" />
                                      </Button>
                                      <Button variant="ghost" size="sm" onClick={() => handleDeleteComment(comment.id)}>
                                        <Trash2 className="w-3 h-3" />
                                      </Button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* 评论分页组件 */}
                        {commentsPaginationData && (
                          <div className="mt-4">
                            <Pagination
                              currentPage={commentsCurrentPage}
                              totalPages={commentsPaginationData.totalPages}
                              pageSize={commentsPageSize}
                              totalItems={commentsPaginationData.total}
                              onPageChange={setCommentsCurrentPage}
                              onPageSizeChange={handleCommentsPageSizeChange}
                              showSizeChanger={false}
                              showQuickJumper={false}
                              pageSizeOptions={[5, 10, 20]}
                              className="justify-center"
                            />
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  </TabsContent>
                </Tabs>
              </SheetBody>

              <SheetFooter>
                {canPerformAction(selectedEvaluation, "self") && (
                  <Button
                    onClick={() => handleCompleteStage(selectedEvaluation.id, "self")}
                    className="w-full sm:w-auto"
                    disabled={isSubmittingSelfEvaluation}
                    >
                      {isSubmittingSelfEvaluation ? "提交中..." : "完成自评"}
                    </Button>
                  )}
                  {canPerformAction(selectedEvaluation, "manager") && (
                    <Button
                      onClick={() => handleCompleteStage(selectedEvaluation.id, "manager")}
                      className="w-full sm:w-auto"
                    >
                      完成主管评估
                    </Button>
                  )}
                  {canPerformAction(selectedEvaluation, "hr") && (
                    <Button
                      onClick={() => handleCompleteStage(selectedEvaluation.id, "hr")}
                      className="w-full sm:w-auto"
                    >
                      完成HR审核
                    </Button>
                  )}
                  {canPerformAction(selectedEvaluation, "confirm") && (
                    <Button
                      onClick={() => handleCompleteStage(selectedEvaluation.id, "confirm")}
                      className="w-full sm:w-auto"
                    >
                      确认最终得分
                    </Button>
                  )}
                  {canPerformAction(selectedEvaluation, "submitObjection") && (
                    <Button
                      onClick={() => {
                        setSubmitObjectionForm({ reason: "" })
                        setSubmitObjectionDialogOpen(true)
                      }}
                      variant="outline"
                      className="w-full sm:w-auto"
                    >
                  提出异议
                </Button>
              )}
              {canPerformAction(selectedEvaluation, "handleObjection") && (
                <Button
                      onClick={() => {
                        if (selectedEvaluation) {
                          setHandleObjectionForm({
                            adjustedScore: selectedEvaluation.total_score.toString(),
                            reason: "",
                          })
                          setHandleObjectionDialogOpen(true)
                        }
                      }}
                      variant="outline"
                      className="w-full sm:w-auto"
                    >
                      处理异议
                    </Button>
              )}
              </SheetFooter>
            </>
          )}
        </SheetContent>
      </Sheet>

      {/* 邀请评分右侧抽屉 */}
      <Sheet open={invitationDialogOpen} onOpenChange={setInvitationDialogOpen}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>邀请评分</SheetTitle>
          </SheetHeader>
          <SheetBody className="space-y-4">
            {invitations.length > 0 && (
              <div className="rounded-xl bg-[var(--info-soft)] p-3.5">
                <div className="mb-2 text-xs font-medium text-[var(--info-text)]">
                  已邀请 {invitations.length} 人：
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {invitations.map(invitation => (
                    <span
                      key={invitation.id}
                      className="rounded-full bg-[var(--block)]/80 px-2.5 py-0.5 text-xs font-medium text-[var(--info-text)]"
                    >
                      {invitation.invitee?.name || invitation.invitee_name}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium text-text-2">选择邀请人员 *</Label>
              <MemberPicker
                value={invitationForm.invitees}
                onChange={invitees => setInvitationForm(prev => ({ ...prev, invitees }))}
                disabled={[
                  ...invitations.map(inv => inv.invitee_id),
                  ...(currentUser ? [currentUser.id] : []),
                  ...(selectedEvaluation ? [selectedEvaluation.employee_id] : []),
                ]}
                title="选择邀请评分的人"
                placeholder="还没有选择要邀请的人"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-medium text-text-2">邀请消息</Label>
              <Textarea
                value={invitationForm.message}
                onChange={e => setInvitationForm(prev => ({ ...prev, message: e.target.value }))}
                placeholder="请输入邀请消息..."
                className="min-h-[96px]"
              />
            </div>
          </SheetBody>
          <SheetFooter>
            <Button variant="outline" className="rounded-full" onClick={() => setInvitationDialogOpen(false)}>
              取消
            </Button>
            <Button className="rounded-full" onClick={handleCreateInvitation} disabled={isCreatingInvitation}>
              {isCreatingInvitation ? "发送中..." : "发送邀请"}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      {/* 员工提出异议右侧抽屉 */}
      <Sheet open={submitObjectionDialogOpen} onOpenChange={setSubmitObjectionDialogOpen}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>提出异议</SheetTitle>
          </SheetHeader>
          <SheetBody className="space-y-4">
            <div className="rounded-xl bg-[var(--warning-soft)] p-3.5">
              <p className="text-xs leading-relaxed text-[var(--warning-text)]">
                提交异议后将无法撤回或修改，请谨慎填写具体理由与依据。
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="submit-objection-reason" className="text-xs font-medium text-text-2">
                异议原因 <span className="text-[var(--danger-text)]">*</span>
              </Label>
              <Textarea
                id="submit-objection-reason"
                value={submitObjectionForm.reason}
                onChange={e =>
                  setSubmitObjectionForm({
                    ...submitObjectionForm,
                    reason: e.target.value,
                  })
                }
                placeholder="请详细说明您的异议原因"
                rows={6}
              />
            </div>
          </SheetBody>
          <SheetFooter>
            <Button
              variant="outline"
              className="rounded-full"
              onClick={() => setSubmitObjectionDialogOpen(false)}
              disabled={isSubmittingObjection}
            >
              取消
            </Button>
            <Button className="rounded-full" onClick={handleSubmitObjection} disabled={isSubmittingObjection}>
              {isSubmittingObjection ? "提交中..." : "提交异议"}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      {/* HR处理异议右侧抽屉 */}
      <Sheet open={handleObjectionDialogOpen} onOpenChange={setHandleObjectionDialogOpen}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>处理异议</SheetTitle>
          </SheetHeader>
          <SheetBody className="space-y-4">
            {selectedEvaluation && (
              <>
                {selectedEvaluation.has_objection && selectedEvaluation.objection_reason && (
                  <div className="rounded-xl bg-[var(--info-soft)] p-3.5">
                    <Label className="mb-1.5 block text-xs font-semibold text-[var(--info-text)]">
                      员工异议原因
                    </Label>
                    <p className="whitespace-pre-wrap text-sm text-[var(--info-text)]">
                      {selectedEvaluation.objection_reason}
                    </p>
                  </div>
                )}
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="handle-current-score" className="text-xs font-medium text-text-2">当前最终得分</Label>
                  <Input
                    id="handle-current-score"
                    value={selectedEvaluation.total_score}
                    readOnly
                    className="bg-[var(--fill)] tabular-nums"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="handle-adjusted-score" className="text-xs font-medium text-text-2">
                    调整后的最终得分 <span className="text-[var(--danger-text)]">*</span>
                  </Label>
                  <Input
                    id="handle-adjusted-score"
                    type="number"
                    step="0.01"
                    min="0"
                    value={handleObjectionForm.adjustedScore}
                    onChange={e =>
                      setHandleObjectionForm({
                        ...handleObjectionForm,
                        adjustedScore: e.target.value,
                      })
                    }
                    placeholder="请输入调整后的最终得分"
                    className="tabular-nums"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="handle-objection-reason" className="text-xs font-medium text-text-2">
                    处理原因 <span className="text-[var(--danger-text)]">*</span>
                  </Label>
                  <Textarea
                    id="handle-objection-reason"
                    value={handleObjectionForm.reason}
                    onChange={e =>
                      setHandleObjectionForm({
                        ...handleObjectionForm,
                        reason: e.target.value,
                      })
                    }
                    placeholder="请详细说明处理原因"
                    rows={4}
                  />
                </div>
              </>
            )}
          </SheetBody>
          <SheetFooter>
            <Button
              variant="outline"
              className="rounded-full"
              onClick={() => setHandleObjectionDialogOpen(false)}
              disabled={isSubmittingObjection}
            >
              取消
            </Button>
            <Button className="rounded-full" onClick={handleObjectionHandle} disabled={isSubmittingObjection}>
              {isSubmittingObjection ? "处理中..." : "确认处理"}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  )
}
