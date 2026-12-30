"use client"

import { StatStrip } from "@/components/stat-strip"
import { PageHeader } from "@/components/page-header"
import { useState, useEffect, useRef } from "react"
import { useLocation, useNavigate, useSearchParams } from "react-router-dom"
import { segmentClass, segmentFieldClass, segmentListClass } from "@/components/ui/controls"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  CheckCircle,
  XCircle,
  Eye,
  Edit2,
  Save,
  Award,
  Calendar,
  User,
  Building,
  RotateCcw,
} from "lucide-react"
import {
  invitationApi,
  invitedScoreApi,
  type EvaluationInvitation,
  type InvitedScore,
  type PaginatedResponse,
} from "@/lib/api"

import { useAppContext } from "@/lib/app-context"
import { useUnreadContext } from "@/lib/unread-context"
import { useNotification } from "@/lib/notification-context"
import { generateInputPlaceholder, getPeriodValue, isUnknown, scoreInputValidation, formatScore, cn } from "@/lib/utils"
import { Pagination, usePagination } from "@/components/pagination"
import { LoadingInline } from "@/components/loading"
import { toast } from "@/lib/dootask"

const INVITATION_TABS = [
  ["received", "收到的"],
  ["sent", "发出的"],
] as const

export default function InvitationsPage() {
const { Alert, Confirm, isTouch } = useAppContext()
const { refreshUnreadInvitations } = useUnreadContext()
const { onMessage } = useNotification()
const navigate = useNavigate()
const { pathname } = useLocation()
const [searchParams] = useSearchParams()
const invitationQueryHandledRef = useRef(false)
  const detailsRef = useRef<HTMLDivElement>(null)
  const [invitations, setInvitations] = useState<EvaluationInvitation[]>([])
  const [sentInvitations, setSentInvitations] = useState<EvaluationInvitation[]>([])
  const [selectedInvitation, setSelectedInvitation] = useState<EvaluationInvitation | null>(null)
  const [invitationScores, setInvitationScores] = useState<InvitedScore[]>([])
  const [dialogOpen, setDialogOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [sentLoading, setSentLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sentError, setSentError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState("received")

  // 筛选相关状态
  const [statusFilter, setStatusFilter] = useState<string>("all")

  // 分页相关状态 - 收到的邀请
  const [paginationData, setPaginationData] = useState<PaginatedResponse<EvaluationInvitation> | null>(null)
  const { currentPage, pageSize, setCurrentPage, handlePageSizeChange, resetPagination } = usePagination(10)

  // 分页相关状态 - 发出的邀请
  const [sentPaginationData, setSentPaginationData] = useState<PaginatedResponse<EvaluationInvitation> | null>(null)
  const { currentPage: sentCurrentPage, pageSize: sentPageSize, setCurrentPage: setSentCurrentPage, handlePageSizeChange: handleSentPageSizeChange, resetPagination: resetSentPagination } = usePagination(10)

  // Popover 状态控制
  const [openPopovers, setOpenPopovers] = useState<{[key: string]: boolean}>({})

  // 获取收到的邀请列表
  const fetchInvitations = async () => {
    try {
      setLoading(true)
      setError(null)
      const response = await invitationApi.getMy({
        page: currentPage,
        pageSize: pageSize,
        status: statusFilter !== "all" ? statusFilter : undefined,
      })
      setInvitations(response.data || [])
      setPaginationData(response)
      refreshUnreadInvitations()
    } catch (error) {
      console.error("获取邀请列表失败:", error)
      setError("获取邀请列表失败，请刷新重试")
      setInvitations([])
      setPaginationData(null)
    } finally {
      setLoading(false)
    }
  }

  // 获取发出的邀请列表
  const fetchSentInvitations = async () => {
    try {
      setSentLoading(true)
      setSentError(null)
      const response = await invitationApi.getSent({
        page: sentCurrentPage,
        pageSize: sentPageSize,
        status: statusFilter !== "all" ? statusFilter : undefined,
      })
      setSentInvitations(response.data || [])
      setSentPaginationData(response)
    } catch (error) {
      console.error("获取发出邀请列表失败:", error)
      setSentError("获取发出邀请列表失败，请刷新重试")
      setSentInvitations([])
      setSentPaginationData(null)
    } finally {
      setSentLoading(false)
    }
  }

  // 切换标签页时重置筛选和分页
  const handleTabChange = (tab: string) => {
    setActiveTab(tab)
    setStatusFilter("all")
    if (tab === "received") {
      resetPagination()
    } else {
      resetSentPagination()
    }
  }

  // 处理筛选变化
  const handleStatusFilterChange = (newStatus: string) => {
    setStatusFilter(newStatus)
    // 重置分页到第一页
    if (activeTab === "received") {
      resetPagination()
    } else {
      resetSentPagination()
    }
  }

  // 获取邀请评分详情
  const fetchInvitationScores = async (invitationId: number) => {
    try {
      const response = await invitationApi.getScores(invitationId)
      setInvitationScores(response.data || [])
    } catch (error) {
      console.error("获取邀请评分失败:", error)
      setInvitationScores([])
    }
  } 
  
  // 找到下一个未评分的项目
  const findNextUnscored = (currentScoreId: number): number | null => {
    const currentIndex = invitationScores.findIndex(s => s.id === currentScoreId)
    if (currentIndex === -1) return null

    // 从当前项目的下一个开始查找
    for (let i = currentIndex + 1; i < invitationScores.length; i++) {
      const score = invitationScores[i]
      if (isUnknown(score.score)) {
        return score.id
      }
    }

    // 如果没找到，从头开始查找
    for (let i = 0; i < currentIndex; i++) {
      const score = invitationScores[i]
      if (isUnknown(score.score)) {
        return score.id
      }
    }

    return null
  }

  // 滚动到指定的评分项目
  const scrollToNextUnscored = (currentScoreId: number, isNext: boolean = false) => {
    const nextUnscored = isNext ? currentScoreId : findNextUnscored(currentScoreId)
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

  // 接受邀请
  const handleAcceptInvitation = async (invitationId: number) => {
    try {
      await invitationApi.accept(invitationId)
      fetchInvitations()
      
      // 如果是在详情弹窗中操作，更新selectedInvitation
      if (selectedInvitation && selectedInvitation.id === invitationId) {
        setSelectedInvitation({
          ...selectedInvitation,
          status: "accepted"
        })
        // 获取评分详情
        fetchInvitationScores(invitationId)
      }
      
      toast.success("邀请接受成功")
    } catch (error) {
      console.error("接受邀请失败:", error)
      Alert("操作失败", "接受邀请失败，请重试")
    }
  }

  // 拒绝邀请
  const handleDeclineInvitation = async (invitationId: number) => {
    const confirmed = await Confirm({
      title: "确认拒绝",
      message: "确定要拒绝这个邀请吗？",
      confirmText: "拒绝",
      okType: "danger",
    })
    if (!confirmed) return

    try {
      await invitationApi.decline(invitationId)
      fetchInvitations()
      
      // 如果是在详情弹窗中操作，更新selectedInvitation或关闭弹窗
      if (selectedInvitation && selectedInvitation.id === invitationId) {
        setSelectedInvitation({
          ...selectedInvitation,
          status: "declined"
        })
        // 可以选择关闭弹窗
        setDialogOpen(false)
      }
      
      toast.success("邀请已拒绝")
    } catch (error) {
      console.error("拒绝邀请失败:", error)
      Alert("操作失败", "拒绝邀请失败，请重试")
    }
  }

  // 查看邀请详情
  const handleViewInvitation = (invitation: EvaluationInvitation) => {
    setSelectedInvitation(invitation)
    fetchInvitationScores(invitation.id)
    setDialogOpen(true)
  }

  // 保存评分
  const handleSaveScore = async (scoreId: number, scoreValue: string, commentValue: string) => {
    try {
      const currentScore = invitationScores.find(s => s.id === scoreId)
      if (!currentScore) {
        Alert("保存失败", "评分项目不存在")
        return
      }

      const maxScore = currentScore.item?.max_score ?? 0
      const numericScore = parseFloat(scoreValue)

      if (isNaN(numericScore)) {
        Alert("输入错误", "请输入有效的数字")
        return
      }
      
      if (maxScore < 0) {
        if (numericScore > 0 || numericScore < maxScore) {
          Alert("输入错误", `请输入${maxScore}-0之间的有效分数`)
          return
        }
      } else if (maxScore > 0) {
        if (numericScore < 0 || numericScore > maxScore) {
          Alert("输入错误", `请输入0-${maxScore}之间的有效分数`)
          return
        }
      }

      await invitedScoreApi.update(scoreId, {
        score: numericScore,
        comment: commentValue,
      })

      // 刷新评分数据
      if (selectedInvitation) {
        await fetchInvitationScores(selectedInvitation.id)
      }

      // 关闭 Popover
      setOpenPopovers(prev => ({
        ...prev,
        [scoreId]: false
      }))

      // 延迟执行 scrollToNextUnscored，确保 Popover 关闭动画完成
      setTimeout(() => {
        scrollToNextUnscored(scoreId)
      }, 100)

      toast.success("评分保存成功")
    } catch (error) {
      console.error("保存评分失败:", error)
      Alert("保存失败", "保存评分失败，请重试")
    }
  }

  // 完成邀请评分
  const handleCompleteInvitation = async (invitationId: number) => {
    // 检查是否所有项目都已评分
    const uncompletedItems = invitationScores.filter(score => isUnknown(score.score))
    if (uncompletedItems.length > 0) {
      await Alert("评分未完成", `请先完成所有项目的评分。还有 ${uncompletedItems.length} 个项目未评分。`)
      scrollToNextUnscored(uncompletedItems[0].id, true)
      return
    }

    const confirmed = await Confirm("确认提交", "确定要提交邀请评分吗？提交后将无法修改。")
    if (!confirmed) return

    try {
      await invitationApi.complete(invitationId)
      fetchInvitations()
      setDialogOpen(false)
      toast.success("邀请评分已完成")
    } catch (error) {
      console.error("完成邀请评分失败:", error)
      Alert("提交失败", "完成邀请评分失败，请重试")
    }
  }

  // 获取状态样式
  const getStatusBadge = (status: string) => {
    switch (status) {
      case "pending":
        return <Badge variant="outline" className="text-warning-text bg-warning-soft">待接受</Badge>
      case "accepted":
        return <Badge variant="outline" className="text-info-text bg-info-soft">进行中</Badge>
      case "declined":
        return <Badge variant="outline" className="text-danger-text bg-danger-soft">已拒绝</Badge>
      case "cancelled":
        return <Badge variant="outline" className="text-text-2 bg-fill">已撤销</Badge>
      case "completed":
        return <Badge variant="outline" className="text-primary-text bg-primary-soft">已完成</Badge>
      default:
        return <Badge variant="outline">未知状态</Badge>
    }
  }

  // 监听实时通知消息
  useEffect(() => {
    const unsubscribe = onMessage(message => {
      if (message.type === "connected" || message.type === "heartbeat") {
        return
      }

      const messageType = message.type
      const eventData = message.data

      // 处理邀请相关通知
      if (messageType.includes("invitation")) {
        // 刷新邀请列表
        fetchInvitations()
        // 如果当前在发出的邀请标签页，也刷新发出的邀请
        if (activeTab === "sent") {
          fetchSentInvitations()
        }

        // 如果当前正在查看的邀请被更新，刷新详情
        if (selectedInvitation && "id" in eventData && eventData.id === selectedInvitation.id) {
          fetchInvitationScores(selectedInvitation.id)
          // 更新选中的邀请状态
          if ("payload" in eventData) {
            setSelectedInvitation(prev => (prev ? { ...prev, ...eventData.payload } : null))
          }
        }
      }

      // 处理评分相关通知
      if (messageType.includes("invited_score")) {
        // 如果正在查看邀请详情，刷新评分数据
        if (selectedInvitation && "id" in eventData) {
          fetchInvitationScores(selectedInvitation.id)
        }
      }
    })

    return unsubscribe

    // 移除 fetchInvitations 依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onMessage, selectedInvitation])

  useEffect(() => {
    if (activeTab === "received") {
      fetchInvitations()
    }

    // 移除 fetchInvitations 依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage, pageSize, statusFilter, activeTab])

  useEffect(() => {
    if (activeTab === "sent") {
      fetchSentInvitations()
    }

    // 移除 fetchSentInvitations 依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sentCurrentPage, sentPageSize, statusFilter, activeTab])

  // 通过 URL 查询参数（invitation_id / evaluation_id）直接打开邀请详情
  useEffect(() => {
    if (invitationQueryHandledRef.current) return

    const invitationIdParam = searchParams.get("invitation_id")
    const evaluationIdParam = searchParams.get("evaluation_id")

    const invitationId = invitationIdParam ? parseInt(invitationIdParam, 10) : NaN
    const evaluationId = evaluationIdParam ? parseInt(evaluationIdParam, 10) : NaN

    // 如果当前已打开同一个邀请，避免重复
    if (!Number.isNaN(invitationId) && selectedInvitation?.id === invitationId && dialogOpen) {
      return
    }

    // 在已有列表中查找目标邀请
    let target: EvaluationInvitation | undefined
    if (!Number.isNaN(invitationId)) {
      target =
        invitations.find(inv => inv.id === invitationId) ||
        sentInvitations.find(inv => inv.id === invitationId)
    } else if (!Number.isNaN(evaluationId)) {
      target =
        invitations.find(inv => inv.evaluation_id === evaluationId) ||
        sentInvitations.find(inv => inv.evaluation_id === evaluationId)
    }

    if (target) {
      handleViewInvitation(target)
      invitationQueryHandledRef.current = true
      if (pathname) {
        navigate(pathname, { replace: true })
      }
      return
    }

    // 如果列表中没有，尝试单独获取邀请详情
    const fetchAndOpen = async () => {
      try {
        if (!Number.isNaN(invitationId)) {
          const res = await invitationApi.getDetails(invitationId)
          if (res.data) {
            handleViewInvitation(res.data)
            invitationQueryHandledRef.current = true
            if (pathname) {
              navigate(pathname, { replace: true })
            }
          }
        }
      } catch (error) {
        console.error("通过查询参数获取邀请详情失败:", error)
      }
    }

    fetchAndOpen()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, invitations, sentInvitations, selectedInvitation, dialogOpen, pathname])

  // 概览数字：当前筛选就是这个状态时用分页总数，否则数当前页里的条数
  const currentTotal = (activeTab === "received" ? paginationData?.total : sentPaginationData?.total) || 0
  const countOf = (status: string) =>
    statusFilter === status
      ? currentTotal
      : (activeTab === "received" ? invitations : sentInvitations).filter(inv => inv.status === status).length

  const currentList = activeTab === "received" ? invitations : sentInvitations
  const emptyText =
    statusFilter !== "all"
      ? "暂无符合筛选条件的邀请记录"
      : activeTab === "received"
        ? "暂无收到的邀请记录"
        : "暂无发出的邀请记录"

  return (
    <div className="space-y-3.5 pb-6">
      <PageHeader />

      <StatStrip
        items={[
          { label: statusFilter === "all" ? "全部邀请" : "筛选结果", value: currentTotal },
          { label: activeTab === "received" ? "待处理" : "待接受", value: countOf("pending"), warn: activeTab === "received" && countOf("pending") > 0 },
          { label: "进行中", value: countOf("accepted"), tone: "info" },
          { label: "已完成", value: countOf("completed"), tone: "primary" },
        ]}
      />

      {/* 错误提示 */}
      {((activeTab === "received" && error) || (activeTab === "sent" && sentError)) && (
        <div className="rounded-2xl bg-[var(--danger-soft)] p-4">
          <div className="text-sm text-[var(--danger-text)]">
            {activeTab === "received" ? error : sentError}
          </div>
        </div>
      )}

      {/* 视图切换与筛选胶囊条 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl bg-[var(--block)] p-3">
        <div className={cn(segmentListClass, "max-sm:w-full")}>
          {INVITATION_TABS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={cn(segmentClass(activeTab === value), "max-sm:flex-1")}
              onClick={() => handleTabChange(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-initial sm:justify-end">
          {((activeTab === "received" && loading) || (activeTab === "sent" && sentLoading)) && <LoadingInline />}
          <Select value={statusFilter} onValueChange={handleStatusFilterChange}>
            <SelectTrigger className={cn(segmentFieldClass, "w-auto max-sm:flex-1")}>
              <SelectValue placeholder="状态筛选" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部状态</SelectItem>
              <SelectItem value="pending">待接受</SelectItem>
              <SelectItem value="accepted">进行中</SelectItem>
              <SelectItem value="declined">已拒绝</SelectItem>
              <SelectItem value="cancelled">已撤销</SelectItem>
              <SelectItem value="completed">已完成</SelectItem>
            </SelectContent>
          </Select>
          {statusFilter !== "all" && (
            <Button
              variant="outline"
              size="icon"
              className="rounded-full"
              aria-label="重置筛选"
              title="重置筛选"
              onClick={() => handleStatusFilterChange("all")}
            >
              <RotateCcw className="size-3.5" />
            </Button>
          )}
        </div>
      </div>

      {/* 邀请列表 */}
      <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          {/* 手机：一行一条，点开看详情 */}
          <div className="divide-y divide-[var(--separator)] lg:hidden">
            {currentList.length === 0 ? (
              <div className="py-12 text-center text-xs text-text-3">{emptyText}</div>
            ) : (
              currentList.map(invitation => (
                <div key={invitation.id} className="flex items-center transition-colors hover:bg-[var(--block-hover)]">
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-3 py-3.5 pl-4 text-left active:bg-[var(--fill-pressed)]"
                    onClick={() => handleViewInvitation(invitation)}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-foreground">
                          {invitation.evaluation?.employee?.name || "员工已删除"}
                        </span>
                        {getStatusBadge(invitation.status)}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-text-3">
                        {[
                          activeTab === "received" ? invitation.inviter?.name : invitation.invitee?.name,
                          invitation.evaluation?.template?.name || "模板已删除",
                          invitation.evaluation && getPeriodValue(invitation.evaluation),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </div>
                    <span className="shrink-0 pr-4 text-xs text-text-3 tabular-nums">
                      {new Date(invitation.created_at).toLocaleDateString()}
                    </span>
                  </button>
                  {activeTab === "received" && invitation.status === "pending" && (
                    <div className="-ml-2 flex shrink-0 pr-2">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="rounded-full text-[var(--primary-text)]"
                        aria-label="接受"
                        onClick={() => handleAcceptInvitation(invitation.id)}
                      >
                        <CheckCircle className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="rounded-full text-text-3"
                        aria-label="拒绝"
                        onClick={() => handleDeclineInvitation(invitation.id)}
                      >
                        <XCircle className="size-4" />
                      </Button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="max-lg:hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>评估对象</TableHead>
                <TableHead>{activeTab === "received" ? "邀请人" : "被邀请人"}</TableHead>
                <TableHead>评估信息</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>创建时间</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {currentList.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-12 text-center text-xs text-text-3">
                    {emptyText}
                  </TableCell>
                </TableRow>
              ) : (
                currentList.map(invitation => (
                  <TableRow key={invitation.id}>
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <Building className="size-4 text-text-3" />
                        <div>
                          <div className="font-medium text-foreground">
                            {invitation.evaluation?.employee?.name || "员工已删除"}
                          </div>
                          <div className="text-xs text-text-3">
                            {invitation.evaluation?.department?.name || "-"}
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <User className="size-4 text-text-3" />
                        <div>
                          <div className="font-medium text-foreground">
                            {activeTab === "received" ? invitation.inviter?.name : invitation.invitee?.name}
                          </div>
                          <div className="text-xs text-text-3">
                            {activeTab === "received" ? invitation.inviter?.position : invitation.invitee?.position}
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div>
                        <div className="font-medium text-foreground">
                          {invitation.evaluation?.template?.name || "模板已删除"}
                        </div>
                        <div className="text-xs text-text-3">
                          {invitation.evaluation ? getPeriodValue(invitation.evaluation) : "-"}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>{getStatusBadge(invitation.status)}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5 text-xs text-text-2 tabular-nums">
                        <Calendar className="size-3.5 text-text-3" />
                        <span>{new Date(invitation.created_at).toLocaleDateString()}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          variant="outline"
                          size="icon-sm"
                          onClick={() => handleViewInvitation(invitation)}
                          aria-label="查看详情"
                        >
                          <Eye className="size-3.5" />
                        </Button>
                        {activeTab === "received" && invitation.status === "pending" && (
                          <>
                            <Button
                              variant="outline"
                              size="icon-sm"
                              className="text-[var(--primary-text)]"
                              onClick={() => handleAcceptInvitation(invitation.id)}
                              aria-label="接受邀请"
                            >
                              <CheckCircle className="size-3.5" />
                            </Button>
                            <Button
                              variant="outline"
                              size="icon-sm"
                              onClick={() => handleDeclineInvitation(invitation.id)}
                              aria-label="拒绝邀请"
                            >
                              <XCircle className="size-3.5" />
                            </Button>
                          </>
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
          {((activeTab === "received" && paginationData) || (activeTab === "sent" && sentPaginationData)) && (
            <div className="border-t border-[var(--separator)]">
              <Pagination
                currentPage={activeTab === "received" ? currentPage : sentCurrentPage}
                totalPages={activeTab === "received" ? paginationData?.totalPages || 0 : sentPaginationData?.totalPages || 0}
                pageSize={activeTab === "received" ? pageSize : sentPageSize}
                totalItems={activeTab === "received" ? paginationData?.total || 0 : sentPaginationData?.total || 0}
                onPageChange={activeTab === "received" ? setCurrentPage : setSentCurrentPage}
                onPageSizeChange={activeTab === "received" ? handlePageSizeChange : handleSentPageSizeChange}
              />
            </div>
          )}
      </div>

      {/* 邀请详情抽屉 */}
      <Sheet open={dialogOpen} onOpenChange={setDialogOpen}>
        <SheetContent className="md:max-w-4xl">
          <SheetHeader>
            <SheetTitle>
              邀请评分详情 - {selectedInvitation?.evaluation?.employee?.name}
            </SheetTitle>
          </SheetHeader>
          {selectedInvitation && (
            <>
              <SheetBody className="space-y-4" ref={detailsRef}>
                {/* 基本信息 */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                    <Label className="text-xs text-text-3">评估对象</Label>
                    <p className="mt-1 text-sm font-semibold text-foreground">{selectedInvitation.evaluation?.employee?.name}</p>
                  </div>
                  <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                    <Label className="text-xs text-text-3">考核模板</Label>
                    <p className="mt-1 text-sm font-semibold text-foreground">{selectedInvitation.evaluation?.template?.name}</p>
                  </div>
                  <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                    <Label className="text-xs text-text-3">邀请状态</Label>
                    <div className="mt-1">{getStatusBadge(selectedInvitation.status)}</div>
                  </div>
                </div>

                {/* 邀请消息 */}
                {selectedInvitation.message && (
                  <div className="rounded-xl bg-[var(--info-soft)] p-4">
                    <Label className="text-xs font-medium text-[var(--info-text)]">邀请消息</Label>
                    <p className="mt-1 text-sm text-[var(--info-text)]">{selectedInvitation.message}</p>
                  </div>
                )}

                {/* 评分区域 */}
                {selectedInvitation.status === "accepted" && (
                  <div className="space-y-3.5">
                    <div className="rounded-xl bg-[var(--primary-soft)] p-4">
                      <h4 className="mb-1.5 text-sm font-semibold text-[var(--primary-text)]">评分指导</h4>
                      <ul className="space-y-1 text-xs leading-relaxed text-[var(--primary-text)]">
                        <li>• 请根据您对该员工的了解进行客观评分</li>
                        <li>• 在评价说明中详细描述您的评分依据</li>
                        <li>• 完成所有项目评分后，点击&quot;完成评分&quot;提交</li>
                      </ul>
                    </div>

                    {/* 评分进度 */}
                    <div className="rounded-xl bg-[var(--block-2)] p-4">
                      <h4 className="mb-2 text-sm font-semibold text-foreground">评分进度</h4>
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs text-text-2 tabular-nums">
                          已完成 {invitationScores.filter(s => !isUnknown(s.score)).length} / {invitationScores.length} 项
                        </span>
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--fill)]">
                          <div
                            className="h-full rounded-full bg-[var(--brand)] transition-all duration-300"
                            style={{
                              width: `${invitationScores.length > 0
                                  ? (invitationScores.filter(s => !isUnknown(s.score)).length / invitationScores.length) * 100
                                  : 0
                                }%`,
                            }}
                          />
                        </div>
                        <span className="text-xs font-semibold text-foreground tabular-nums">
                          {invitationScores.length > 0
                            ? Math.round(
                              (invitationScores.filter(s => !isUnknown(s.score)).length / invitationScores.length) * 100
                            )
                            : 0}
                          %
                        </span>
                      </div>
                    </div>

                    {/* 评分项目 */}
                    {invitationScores.map(score => (
                      <div key={score.id} className="rounded-xl bg-[var(--block-2)] p-4" data-score-id={score.id}>
                          <div className="space-y-3">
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
                              <div className="shrink-0 rounded-xl bg-[var(--block)] px-3.5 py-2 text-center">
                                <div className="text-xl font-bold text-[var(--info-text)] tabular-nums">
                                  {isUnknown(score.score) ? "-" : formatScore(score.score as number)}
                                </div>
                                <div className="text-[11px] text-text-3">当前评分</div>
                              </div>
                            </div>

                            {/* 评分区域 */}
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0 flex-1 rounded-xl bg-[var(--block)] px-3 py-2 text-xs text-text-2">
                                {score.comment || "暂无评价说明"}
                              </div>
                              <Popover
                                open={openPopovers[score.id] || false}
                                onOpenChange={(open) => {
                                  setOpenPopovers(prev => ({
                                    ...prev,
                                    [score.id]: open
                                  }))
                                }}
                              >
                                <PopoverTrigger asChild>
                                  <Button variant="outline" size="icon-sm">
                                    <Edit2 className="size-3.5" />
                                  </Button>
                                </PopoverTrigger>
                                <PopoverContent className="w-80" align="end" onOpenAutoFocus={(e) => isTouch ? e.preventDefault() : undefined}>
                                  <div className="grid gap-4">
                                    <div className="space-y-1">
                                      <h4 className="text-sm font-semibold">评分编辑</h4>
                                      <p className="text-xs text-text-2">编辑您的评分和评价说明</p>
                                    </div>
                                    <div className="grid gap-2.5">
                                      <div className="grid grid-cols-3 items-center gap-3">
                                        <Label htmlFor="score" className="text-xs">评分</Label>
                                        <Input
                                          id="score"
                                          type="number"
                                          step="0.1"
                                          defaultValue={score.score?.toString() || ""}
                                          className="col-span-2"
                                          placeholder={generateInputPlaceholder(score.item?.max_score ?? 0)}
                                          onInput={(e) => scoreInputValidation(e, score.item?.max_score ?? 0)}
                                        />
                                      </div>
                                      <div className="grid grid-cols-3 items-start gap-3">
                                        <Label htmlFor="comment" className="pt-2 text-xs">评价说明</Label>
                                        <Textarea
                                          id="comment"
                                          defaultValue={score.comment || ""}
                                          className="col-span-2 min-h-[64px] resize-none"
                                          placeholder="请输入评价说明..."
                                        />
                                      </div>
                                      <div className="flex justify-end pt-1">
                                        <Button
                                          size="sm"
                                          className="rounded-full"
                                          onClick={() => {
                                            const scoreInput = document.getElementById('score') as HTMLInputElement
                                            const commentInput = document.getElementById('comment') as HTMLTextAreaElement
                                            handleSaveScore(score.id, scoreInput.value, commentInput.value)
                                          }}
                                        >
                                          <Save className="size-3.5" />
                                          保存
                                        </Button>
                                      </div>
                                    </div>
                                  </div>
                                </PopoverContent>
                              </Popover>
                            </div>
                          </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* 已完成评分的结果显示 */}
                {selectedInvitation.status === "completed" && (
                  <div className="space-y-3.5">
                    <div className="rounded-xl bg-[var(--primary-soft)] p-4">
                      <h4 className="mb-1 text-sm font-semibold text-[var(--primary-text)]">评分已完成</h4>
                      <p className="text-xs text-[var(--primary-text)]">
                        您已完成对该员工的评分，感谢您的参与！
                      </p>
                    </div>

                    {/* 评分结果展示 */}
                    <div className="rounded-xl bg-[var(--block-2)] p-4">
                      <h4 className="mb-3 text-sm font-semibold text-foreground">评分结果</h4>
                      <div className="space-y-2.5">
                        {invitationScores.map(score => (
                          <div key={score.id} className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block)] p-3">
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-medium text-foreground">{score.item?.name}</div>
                              <div className="mt-0.5 text-xs text-text-2">
                                {score.comment || "暂无评价说明"}
                              </div>
                            </div>
                            <div className="shrink-0 text-base font-semibold text-[var(--info-text)] tabular-nums">
                              {isUnknown(score.score) ? "-" : formatScore(score.score as number)} / {isUnknown(score.item?.max_score) ? "-" : formatScore(score.item?.max_score as number)}
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="mt-4 border-t border-[var(--separator)] pt-3">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-medium text-foreground">总分</span>
                          <span className="text-2xl font-bold text-[var(--info-text)] tabular-nums">
                            {formatScore(invitationScores.reduce((acc, s) => acc + (s.score ?? 0), 0))}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </SheetBody>

              <SheetFooter>
                {selectedInvitation.status === "pending" && (
                  <>
                    <Button
                      onClick={() => handleAcceptInvitation(selectedInvitation.id)}
                      className="w-full rounded-full sm:w-auto"
                    >
                      <CheckCircle className="size-4" />
                      接受邀请
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => handleDeclineInvitation(selectedInvitation.id)}
                      className="w-full rounded-full sm:w-auto"
                    >
                      <XCircle className="size-4" />
                      拒绝邀请
                    </Button>
                  </>
                )}
                {selectedInvitation.status === "accepted" && (
                  <Button
                    onClick={() => handleCompleteInvitation(selectedInvitation.id)}
                    className="w-full rounded-full sm:w-auto"
                  >
                    <Award className="size-4" />
                    完成评分
                  </Button>
                )}
              </SheetFooter>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  )
} 
