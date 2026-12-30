import { lazy, Suspense, useEffect, useState } from 'react'
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileText,
  History,
  MapPin,
  Package,
  PenTool,
  RotateCcw,
  Share2,
  Sparkles,
  UserPlus,
  Wrench,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import {
  PriorityBadge,
  ServiceTypeBadge,
  StatusBadge,
} from '@/components/StatusBadge'
import {
  aiDraftChecklist,
  approveExtraMaterial,
  arriveTask,
  assignServiceOrder,
  cancelTask,
  completeTask,
  createRevisitTask,
  departTask,
  downloadReportPdf,
  fetchOrderDetail,
  recordMaterials,
  reviseReport,
  submitChecklist,
  uploadTaskAttachment,
} from '@/lib/api'
import {
  confirmAction,
  createFollowupTaskSafe,
  pickUsersSafe,
  showToast,
} from '@/lib/dootask'
import { formatTimeInZone, useT } from '@/lib/i18n'
import type { OrderDetail } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

const SignaturePadModal = lazy(() => import('@/components/SignaturePadModal'))
const ShareLinkModal = lazy(() => import('@/components/ShareLinkModal'))

export type OrderDetailInnerTab =
  | 'overview'
  | 'checkin'
  | 'checklist'
  | 'materials'
  | 'reports'
  | 'events'

interface OrderDetailDrawerProps {
  open: boolean
  orderId: string | null
  initialTab?: OrderDetailInnerTab
  isAdmin: boolean
  onClose: () => void
  onUpdated: () => void
}

type InnerTab = OrderDetailInnerTab

export default function OrderDetailDrawer({
  open,
  orderId,
  initialTab,
  isAdmin,
  onClose,
  onUpdated,
}: OrderDetailDrawerProps) {
  const { locale, t } = useT()
  const [detail, setDetail] = useState<OrderDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [tab, setTab] = useState<InnerTab>('overview')

  // Reassign state
  const [reassignTechId, setReassignTechId] = useState(0)
  const [reassignTechName, setReassignTechName] = useState('')
  const [reassignReason, setReassignReason] = useState('')

  // Checkin state
  const [useLowTrust, setUseLowTrust] = useState(false)
  const [fallbackMethod, setFallbackMethod] = useState<'photo' | 'customer_otp'>('photo')
  const [lowTrustReason, setLowTrustReason] = useState('')
  const [isManualTime, setIsManualTime] = useState(false)
  const [manualReason, setManualReason] = useState('')

  // Checklist draft values
  const [answersMap, setAnswersMap] = useState<
    Record<string, { valueText: string; readingValue: string; faultCode: string; passed: boolean; notes: string }>
  >({})
  const [extraWork, setExtraWork] = useState('')
  const [aiSuggestions, setAiSuggestions] = useState<string[]>([])

  // Material edits
  const [matEdits, setMatEdits] = useState<
    Record<string, { usedQty: string; returnedQty: string; notes: string }>
  >({})

  // Revision form
  const [reviseTargetId, setReviseTargetId] = useState('')
  const [reviseReason, setReviseReason] = useState('')
  const [reviseSummary, setReviseSummary] = useState('')

  // Nested modals
  const [signModalOpen, setSignModalOpen] = useState(false)
  const [shareModalOpen, setShareModalOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const displayDetail = useFrozenSnapshot(detail, open)

  async function loadDetail(id: string) {
    setLoading(true)
    try {
      const res = await fetchOrderDetail(id)
      setDetail(res)
      syncFormState(res)
    } catch (e) {
      await showToast('error', String(e))
    } finally {
      setLoading(false)
    }
  }

  function syncFormState(res: OrderDetail) {
    const activeTask = res.tasks[res.tasks.length - 1]
    setExtraWork(activeTask?.extraWorkSuggestion || '')
    const aMap: typeof answersMap = {}
    for (const c of res.checklists) {
      aMap[c.id] = {
        valueText: c.valueText || '',
        readingValue: c.readingValue !== undefined ? String(c.readingValue) : '',
        faultCode: c.faultCode || '',
        passed: c.passed,
        notes: c.notes || '',
      }
    }
    setAnswersMap(aMap)
    const mMap: typeof matEdits = {}
    for (const m of res.materials) {
      mMap[m.id] = {
        usedQty: String(m.usedQty),
        returnedQty: String(m.returnedQty),
        notes: m.notes || '',
      }
    }
    setMatEdits(mMap)
  }

  useEffect(() => {
    if (open && orderId) {
      setTab(initialTab || 'overview')
      setAiSuggestions([])
      setReviseTargetId('')
      setReassignReason('')
      void loadDetail(orderId)
    }
  }, [open, orderId, initialTab])

  const activeTask = displayDetail?.tasks[displayDetail.tasks.length - 1] ?? null
  const tz = displayDetail?.order.timezone || 'Asia/Shanghai'

  async function refreshAll(next?: OrderDetail) {
    if (next) {
      setDetail(next)
      syncFormState(next)
    } else if (orderId) {
      await loadDetail(orderId)
    }
    onUpdated()
  }

  async function handlePickReassignTech() {
    const res = await pickUsersSafe({
      selected: reassignTechId > 0 ? [reassignTechId] : [],
      max: 1,
      title: locale === 'zh' ? '选择新主执行技师' : 'Pick New Primary Technician',
    })
    if (res.status === 'picked' && res.users[0]) {
      setReassignTechId(res.users[0].userid)
      setReassignTechName(res.users[0].nickname)
    } else if (res.status === 'standalone') {
      setReassignTechId(205)
      setReassignTechName(locale === 'zh' ? '刘洋' : 'Liu Yang')
    }
  }

  async function handleAssign() {
    if (!displayDetail || !activeTask) return
    if (!reassignTechName.trim()) {
      await showToast('warning', locale === 'zh' ? '请选择或填写目标技师' : 'Select a technician')
      return
    }
    const isReassign = activeTask.primaryTechId > 0 && activeTask.primaryTechId !== (reassignTechId || 205)
    if (isReassign && !reassignReason.trim()) {
      await showToast('warning', locale === 'zh' ? '改派技师必须填写改派原因' : 'Reassignment reason is required')
      return
    }
    if (isReassign) {
      const ok = await confirmAction({
        title: locale === 'zh' ? '确认改派主执行技师？' : 'Confirm Technician Reassignment?',
        content:
          locale === 'zh'
            ? `将任务从 ${activeTask.primaryTechName} 改派给 ${reassignTechName}，旧指派将自动结束并通知双方。`
            : `Reassign task from ${activeTask.primaryTechName} to ${reassignTechName} and notify both technicians.`,
      })
      if (!ok) return
    }
    setBusy(true)
    try {
      const next = await assignServiceOrder(displayDetail.order.id, {
        taskId: activeTask.id,
        techId: reassignTechId || 205,
        techName: reassignTechName.trim(),
        reassignReason: reassignReason.trim(),
        expectedVersion: activeTask.version,
      })
      setReassignReason('')
      await refreshAll(next)
      await showToast('success', locale === 'zh' ? '派工/改派已生效并记录通知' : 'Technician assigned')
    } catch (e) {
      await showToast('error', String(e))
    } finally {
      setBusy(false)
    }
  }

  async function handleDepart() {
    if (!activeTask) return
    setBusy(true)
    try {
      const next = await departTask(activeTask.id, {
        lat: 31.224,
        lng: 121.448,
        accuracyM: 12,
        isManual: isManualTime,
        manualReason: manualReason.trim(),
      })
      await refreshAll(next)
      await showToast('success', locale === 'zh' ? '已记录出发打卡' : 'Departure logged')
    } catch (e) {
      await showToast('error', String(e))
    } finally {
      setBusy(false)
    }
  }

  async function handleArrive() {
    if (!activeTask) return
    setBusy(true)
    try {
      const payload: Record<string, unknown> = {
        isManual: isManualTime,
        manualReason: manualReason.trim(),
      }
      if (useLowTrust) {
        payload.fallbackMethod = fallbackMethod
        payload.lowTrustReason = lowTrustReason.trim()
      } else {
        payload.lat = 31.2298
        payload.lng = 121.4566
        payload.accuracyM = 9.5
      }
      const res = await arriveTask(activeTask.id, payload)
      await refreshAll(res.detail)
      await showToast(
        'success',
        res.deduplicated
          ? locale === 'zh'
            ? '重复到场事件已自动幂等去重'
            : 'Duplicate arrival deduplicated'
          : useLowTrust
            ? locale === 'zh'
              ? '已记录低可信兜底签到'
              : 'Low-trust fallback check-in recorded'
            : locale === 'zh'
              ? '已记录高可信 GPS 到场签到'
              : 'High-trust GPS arrival recorded',
      )
    } catch (e) {
      await showToast('error', String(e))
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveChecklist() {
    if (!activeTask || !displayDetail) return
    setBusy(true)
    try {
      const answers = displayDetail.checklists
        .filter((c) => c.taskId === activeTask.id)
        .map((c) => {
          const cur = answersMap[c.id]
          const rv = cur?.readingValue?.trim()
          return {
            checklistId: c.id,
            valueText: cur?.valueText || '',
            readingValue: rv ? Number(rv) : undefined,
            faultCode: cur?.faultCode || '',
            passed: cur?.passed ?? true,
            notes: cur?.notes || '',
          }
        })
      const next = await submitChecklist(activeTask.id, {
        extraWorkSuggestion: extraWork.trim(),
        answers,
      })
      await refreshAll(next)
      await showToast('success', locale === 'zh' ? '检查清单已保存' : 'Checklist saved')
    } catch (e) {
      await showToast('error', String(e))
    } finally {
      setBusy(false)
    }
  }

  async function handleUploadPhoto(e: React.ChangeEvent<HTMLInputElement>, category: string) {
    const file = e.target.files?.[0]
    if (!file || !activeTask) return
    setBusy(true)
    try {
      await uploadTaskAttachment(activeTask.id, file, category)
      await refreshAll()
      await showToast('success', locale === 'zh' ? '现场照片已校验并上传' : 'Photo uploaded')
    } catch (err) {
      await showToast('error', String(err))
    } finally {
      setBusy(false)
      e.target.value = ''
    }
  }

  async function handleAiDraft() {
    if (!displayDetail) return
    setBusy(true)
    try {
      const res = await aiDraftChecklist(
        displayDetail.order.equipmentCode,
        displayDetail.order.serviceType,
      )
      setAiSuggestions(res.suggestedItems.map((x) => `${x.code}: ${x.label}`))
      await showToast('info', res.policyNotice)
    } catch (e) {
      await showToast('error', String(e))
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveMaterials() {
    if (!activeTask || !displayDetail) return
    const items = displayDetail.materials
      .filter((m) => m.taskId === activeTask.id)
      .map((m) => {
        const ed = matEdits[m.id]
        return {
          materialId: m.id,
          partCode: m.partCode,
          partName: m.partName,
          unit: m.unit,
          usedQty: Number(ed?.usedQty ?? m.usedQty) || 0,
          returnedQty: Number(ed?.returnedQty ?? m.returnedQty) || 0,
          notes: ed?.notes ?? m.notes,
        }
      })
    if (items.length === 0) return
    setBusy(true)
    try {
      const res = await recordMaterials(activeTask.id, items)
      await refreshAll(res.detail)
      if (res.pendingApprovals.length > 0) {
        await showToast(
          'warning',
          locale === 'zh'
            ? `材料 ${res.pendingApprovals.join(', ')} 超出授权额度，超额部分已自动转为待审草稿`
            : `Excess usage on ${res.pendingApprovals.join(', ')} routed to pending approval draft`,
        )
      } else {
        await showToast('success', locale === 'zh' ? '材料消耗已按守恒公式保存' : 'Materials saved')
      }
    } catch (e) {
      await showToast('error', String(e))
    } finally {
      setBusy(false)
    }
  }

  async function handleApproveMaterial(matId: string, approve: boolean) {
    if (!activeTask) return
    const ok = await confirmAction({
      title: approve
        ? locale === 'zh'
          ? '确认批准超额材料追加？'
          : 'Approve Extra Material Quota?'
        : locale === 'zh'
          ? '确认驳回超额材料申请？'
          : 'Reject Extra Material Request?',
      content: approve
        ? locale === 'zh'
          ? '批准后将计入已批追加额度并重新平衡材料守恒账目。'
          : 'Approved extra quota will be added to authorized limit and re-balanced.'
        : locale === 'zh'
          ? '驳回后将清除待审追加数量，保留原授权额度内用量。'
          : 'Pending extra quantity will be rejected.',
      okType: approve ? 'primary' : 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      const next = await approveExtraMaterial(
        activeTask.id,
        matId,
        approve,
        approve ? '调度在线批准' : '调度驳回追加',
      )
      await refreshAll(next)
      await showToast(
        'success',
        approve
          ? locale === 'zh'
            ? '已批准超额材料'
            : 'Extra material approved'
          : locale === 'zh'
            ? '已驳回超额申请'
            : 'Extra material rejected',
      )
    } catch (e) {
      await showToast('error', String(e))
    } finally {
      setBusy(false)
    }
  }

  async function handleComplete() {
    if (!activeTask) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认在线复核完工并签发报告？' : 'Complete Task Online?',
      content:
        locale === 'zh'
          ? '系统将校验离场时间不早于到场时间、无未审超额材料且客户已签字确认，完工后签发不可变服务报告快照。'
          : 'Verifies leave_at >= arrival_at, zero pending extra materials, and customer sign-off.',
    })
    if (!ok) return
    setBusy(true)
    try {
      const next = await completeTask(activeTask.id, {
        isManual: isManualTime,
        manualReason: manualReason.trim(),
        expectedVersion: activeTask.version,
      })
      await refreshAll(next)
      await showToast('success', locale === 'zh' ? '任务已完工并签发不可变 PDF 报告' : 'Task completed & report issued')
    } catch (e) {
      await showToast('error', String(e))
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateRevisit() {
    if (!activeTask) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '生成关联返工任务？' : 'Create Follow-Up Revisit Task?',
      content:
        locale === 'zh'
          ? '将为本工单创建一条关联的返工复查任务草稿，保留原任务现场记录。'
          : 'Creates a linked revisit task draft while preserving the original task records.',
      okType: 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      const next = await createRevisitTask(activeTask.id, {
        reason: locale === 'zh' ? '调度发起返工复查与隐患闭环' : 'Dispatcher scheduled revisit verification',
      })
      await refreshAll(next)
      await showToast('success', locale === 'zh' ? '已生成关联返工任务' : 'Revisit task created')
    } catch (e) {
      await showToast('error', String(e))
    } finally {
      setBusy(false)
    }
  }

  async function handleCancelOrder() {
    if (!activeTask) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认取消此外勤工单？' : 'Cancel Service Order?',
      content:
        locale === 'zh'
          ? '取消后将终止当前主执行指派并记录审计日志，无法恢复为进行中。'
          : 'Cancelling terminates active assignments and logs an audit event.',
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      const next = await cancelTask(
        activeTask.id,
        locale === 'zh' ? '客户现场条件不具备，经调度确认取消' : 'Cancelled by dispatcher',
      )
      await refreshAll(next)
      await showToast('success', locale === 'zh' ? '工单已取消' : 'Order cancelled')
    } catch (e) {
      await showToast('error', String(e))
    } finally {
      setBusy(false)
    }
  }

  async function handleReviseReport() {
    if (!reviseTargetId || !reviseReason.trim()) {
      await showToast('warning', locale === 'zh' ? '请填写修订原因' : 'Revision reason is required')
      return
    }
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认出具服务报告新修订版？' : 'Issue Report Revision?',
      content:
        locale === 'zh'
          ? '旧版本将保留为只读快照并标为「已替代」，新版本递增版本号并重新计算 SHA-256 摘要。'
          : 'Previous report stays immutable as superseded; new revision increments version and SHA-256.',
    })
    if (!ok) return
    setBusy(true)
    try {
      await reviseReport(reviseTargetId, reviseReason.trim(), reviseSummary.trim())
      setReviseTargetId('')
      setReviseReason('')
      setReviseSummary('')
      await refreshAll()
      await showToast('success', locale === 'zh' ? '已签发新修订版报告快照' : 'Revision issued')
    } catch (e) {
      await showToast('error', String(e))
    } finally {
      setBusy(false)
    }
  }

  async function handleAddHostTask() {
    if (!displayDetail) return
    const res = await createFollowupTaskSafe({
      name: `[外勤跟进] ${displayDetail.order.orderNo} · ${displayDetail.order.customerName} ${displayDetail.order.equipmentCode}`,
      lines: [
        `客户与站点：${displayDetail.order.customerName} / ${displayDetail.order.siteName}`,
        `设备：${displayDetail.order.equipmentCode} (${displayDetail.order.equipmentName})`,
        `当前状态：${displayDetail.order.status}，SLA 截止：${formatTimeInZone(displayDetail.order.slaDueAt, tz)}`,
      ],
    })
    if (res) {
      await showToast('success', locale === 'zh' ? `已创建工作台跟进任务 #${res.taskId}` : `Created host task #${res.taskId}`)
    } else {
      await showToast('info', locale === 'zh' ? '请在工作台内使用原生跟进任务能力' : 'Available inside host workspace')
    }
  }

  const tabs: Array<{ key: InnerTab; label: string }> = [
    { key: 'overview', label: locale === 'zh' ? '概览派工' : 'Overview' },
    { key: 'checkin', label: locale === 'zh' ? '签到执行' : 'Check-in' },
    { key: 'checklist', label: locale === 'zh' ? '检查清单' : 'Checklist' },
    { key: 'materials', label: locale === 'zh' ? '材料守恒' : 'Materials' },
    { key: 'reports', label: locale === 'zh' ? '签字报告' : 'Reports' },
    { key: 'events', label: locale === 'zh' ? '审计日志' : 'Audit' },
  ]

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        widthClass="md:w-[700px]"
        title={
          displayDetail
            ? `${displayDetail.order.orderNo} · ${displayDetail.order.title}`
            : t('loading')
        }
        subtitle={
          displayDetail
            ? `${displayDetail.order.customerName} · ${displayDetail.order.siteName} · ${displayDetail.order.equipmentCode}`
            : undefined
        }
        footer={
          displayDetail && activeTask ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShareModalOpen(true)}
                  className="fs-btn-secondary"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  {t('shareAction')}
                </button>
                <button
                  type="button"
                  onClick={handleAddHostTask}
                  className="fs-btn-secondary"
                >
                  <ClipboardCheck className="h-3.5 w-3.5" />
                  {t('followupTaskAction')}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {activeTask.status !== 'completed' && activeTask.status !== 'cancelled' && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setSignModalOpen(true)}
                      className="fs-btn-secondary"
                    >
                      <PenTool className="h-3.5 w-3.5" />
                      {t('signoffAction')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleComplete}
                      className="fs-btn-primary"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {t('completeAction')}
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : undefined
        }
      >
        {loading && !displayDetail ? (
          <div className="py-12 text-center text-sm text-[var(--text-3)]">{t('loading')}</div>
        ) : !displayDetail || !activeTask ? null : (
          <div className="space-y-4">
            {/* Status summary row */}
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={displayDetail.order.status} />
              <ServiceTypeBadge type={displayDetail.order.serviceType} />
              <PriorityBadge priority={displayDetail.order.priority} />
              {displayDetail.order.slaOverdue && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--danger-text)]">
                  <AlertTriangle className="h-3 w-3" />
                  SLA Overdue
                </span>
              )}
              {activeTask.checkinTrust === 'low' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--warning-text)]">
                  {t('trust_low')}
                </span>
              )}
            </div>

            {/* Inner segmented tabs */}
            <div className="fs-no-scrollbar flex overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
              {tabs.map((tb) => (
                <button
                  key={tb.key}
                  type="button"
                  onClick={() => setTab(tb.key)}
                  className={`h-[28px] shrink-0 rounded-[10px] px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                    tab === tb.key
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={tab === tb.key ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  {tb.label}
                </button>
              ))}
            </div>

            {/* Tab 1: Overview & Assign/Reassign */}
            {tab === 'overview' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 rounded-xl bg-[var(--block-2)] p-3.5 text-xs sm:grid-cols-2">
                  <div>
                    <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '客户与联系人' : 'Customer & Contact'}</div>
                    <div className="mt-0.5 font-medium text-[var(--text)]">
                      {displayDetail.order.customerName} · {displayDetail.order.customerContact || '—'} {displayDetail.order.customerPhone}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '设备与型号' : 'Equipment'}</div>
                    <div className="mt-0.5 font-medium text-[var(--text)]">
                      {displayDetail.order.equipmentCode} · {displayDetail.order.equipmentName || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '站点地址' : 'Site Address'}</div>
                    <div className="mt-0.5 text-[var(--text)]">
                      {displayDetail.order.siteName} {displayDetail.order.siteAddress}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? 'SLA 截止（项目时区）' : 'SLA Due'}</div>
                    <div className="mt-0.5 font-medium tabular-nums text-[var(--text)]">
                      {formatTimeInZone(displayDetail.order.slaDueAt, tz)} ({tz})
                    </div>
                  </div>
                </div>

                {displayDetail.order.safetyPrereqs.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-[var(--text)]">
                      {locale === 'zh' ? '安全前置条件' : 'Safety Prerequisites'}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {displayDetail.order.safetyPrereqs.map((item, i) => (
                        <span
                          key={i}
                          className="rounded-lg bg-[var(--warning-soft)] px-2.5 py-1 text-xs text-[var(--warning-text)]"
                        >
                          {item}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Assign / Reassign section */}
                {activeTask.status !== 'completed' && activeTask.status !== 'cancelled' && (
                  <div className="space-y-2.5 border-t border-[var(--separator)] pt-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[var(--text)]">
                        {locale === 'zh'
                          ? `派工 / 改派（当前主执行人：${activeTask.primaryTechName || '未分派'}）`
                          : `Assign / Reassign (Current: ${activeTask.primaryTechName || 'Unassigned'})`}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        value={reassignTechName}
                        onChange={(e) => setReassignTechName(e.target.value)}
                        placeholder={locale === 'zh' ? '选择或输入目标技师姓名' : 'Technician name'}
                        className="fs-input flex-1"
                      />
                      <button
                        type="button"
                        onClick={handlePickReassignTech}
                        className="fs-btn-secondary shrink-0"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        {locale === 'zh' ? '选人' : 'Pick'}
                      </button>
                    </div>
                    {activeTask.primaryTechId > 0 && (
                      <input
                        value={reassignReason}
                        onChange={(e) => setReassignReason(e.target.value)}
                        placeholder={locale === 'zh' ? '改派原因（改派时必填，自动通知新旧双方）*' : 'Reassignment reason (required)*'}
                        className="fs-input"
                      />
                    )}
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleAssign}
                        className="fs-btn-primary"
                      >
                        {t('reassignAction')}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleCreateRevisit}
                        className="fs-btn-secondary"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {t('revisitAction')}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleCancelOrder}
                        className="fs-btn-danger"
                      >
                        {t('cancelAction')}
                      </button>
                    </div>
                  </div>
                )}

                {/* Task & Assignment History */}
                <div className="space-y-2 border-t border-[var(--separator)] pt-3">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {locale === 'zh' ? '任务与指派链（含返工任务）' : 'Tasks & Assignment History'}
                  </div>
                  <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                    {displayDetail.tasks.map((tk) => (
                      <div key={tk.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-medium text-[var(--text)]">
                            {tk.taskNo} · {tk.title}
                            {tk.isRevisit && (
                              <span className="ml-1.5 rounded bg-[var(--danger-soft)] px-1.5 py-0.5 text-[10px] text-[var(--danger-text)]">
                                {locale === 'zh' ? '返工' : 'Revisit'}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--text-3)]">
                            {locale === 'zh' ? '主执行人：' : 'Tech: '}
                            {tk.primaryTechName || '—'} · v{tk.version}
                          </div>
                        </div>
                        <StatusBadge status={tk.status} />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Tab 2: Check-in & Timeline */}
            {tab === 'checkin' && (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-xl bg-[var(--block-2)] p-3">
                    <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '出发时间' : 'Departed'}</div>
                    <div className="mt-1 font-semibold tabular-nums">{formatTimeInZone(activeTask.departAt, tz)}</div>
                  </div>
                  <div className="rounded-xl bg-[var(--block-2)] p-3">
                    <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '到场签到' : 'Arrived'}</div>
                    <div className="mt-1 font-semibold tabular-nums">{formatTimeInZone(activeTask.arrivalAt, tz)}</div>
                  </div>
                  <div className="rounded-xl bg-[var(--block-2)] p-3">
                    <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '完工离场' : 'Left Site'}</div>
                    <div className="mt-1 font-semibold tabular-nums">{formatTimeInZone(activeTask.leaveAt, tz)}</div>
                  </div>
                </div>

                {activeTask.lowTrustReason && (
                  <div className="rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
                    <div className="font-semibold">
                      {locale === 'zh' ? '低可信签到兜底说明' : 'Low-Trust Check-in Reason'} ({activeTask.fallbackMethod})
                    </div>
                    <div className="mt-0.5">{activeTask.lowTrustReason}</div>
                  </div>
                )}

                {activeTask.status !== 'completed' && activeTask.status !== 'cancelled' && (
                  <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
                    <div className="flex flex-wrap items-center gap-4 text-xs">
                      <label className="inline-flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={useLowTrust}
                          onChange={(e) => setUseLowTrust(e.target.checked)}
                          className="h-4 w-4 accent-[var(--brand)]"
                        />
                        <span>{locale === 'zh' ? '无 GPS 定位权限（启用兜底并标记低可信）' : 'No GPS (Low-trust fallback)'}</span>
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={isManualTime}
                          onChange={(e) => setIsManualTime(e.target.checked)}
                          className="h-4 w-4 accent-[var(--brand)]"
                        />
                        <span>{locale === 'zh' ? '手工补录时间' : 'Manual timestamp'}</span>
                      </label>
                    </div>

                    {useLowTrust && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <AppSelect
                          value={fallbackMethod}
                          onValueChange={(v) => setFallbackMethod(v as 'photo' | 'customer_otp')}
                          options={[
                            { value: 'photo', label: locale === 'zh' ? '现场照片兜底' : 'Photo Fallback' },
                            { value: 'customer_otp', label: locale === 'zh' ? '客户验证码兜底' : 'Customer OTP' },
                          ]}
                        />
                        <input
                          value={lowTrustReason}
                          onChange={(e) => setLowTrustReason(e.target.value)}
                          placeholder={locale === 'zh' ? '必填：无定位兜底原因（如地库无信号）' : 'Required low-trust reason'}
                          className="fs-input sm:col-span-2"
                        />
                      </div>
                    )}

                    {isManualTime && (
                      <input
                        value={manualReason}
                        onChange={(e) => setManualReason(e.target.value)}
                        placeholder={locale === 'zh' ? '必填：手工补录时间原因' : 'Required manual entry reason'}
                        className="fs-input"
                      />
                    )}

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy || Boolean(activeTask.departAt)}
                        onClick={handleDepart}
                        className="fs-btn-secondary"
                      >
                        <MapPin className="h-3.5 w-3.5" />
                        {t('departAction')}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleArrive}
                        className="fs-btn-primary"
                      >
                        <MapPin className="h-3.5 w-3.5" />
                        {t('arriveAction')}
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {locale === 'zh' ? '工时与定位流水' : 'Time & Geo Logs'}
                  </div>
                  <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                    {displayDetail.timeLogs.length === 0 ? (
                      <div className="px-3 py-4 text-center text-xs text-[var(--text-3)]">
                        {locale === 'zh' ? '暂无打卡流水' : 'No time logs yet'}
                      </div>
                    ) : (
                      displayDetail.timeLogs.map((tl) => (
                        <div key={tl.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                          <div className="min-w-0">
                            <span className="font-semibold uppercase">{tl.logType}</span> · {tl.actorName}
                            {tl.accuracyM !== undefined && (
                              <span className="ml-1.5 text-[11px] text-[var(--text-3)]">
                                ±{tl.accuracyM}m
                              </span>
                            )}
                            {tl.lowTrustReason && (
                              <div className="text-[11px] text-[var(--warning-text)]">{tl.lowTrustReason}</div>
                            )}
                          </div>
                          <span className="shrink-0 tabular-nums text-[var(--text-3)]">
                            {formatTimeInZone(tl.loggedAt, tz)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Tab 3: Checklist & Photos */}
            {tab === 'checklist' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text)]">
                    {locale === 'zh' ? '现场检查清单与前后照片' : 'Inspection Checklist & Photos'}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleAiDraft}
                      className="fs-btn-secondary text-xs"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {t('aiDraftBtn')}
                    </button>
                    <label className="fs-btn-secondary cursor-pointer text-xs">
                      <Camera className="h-3.5 w-3.5" />
                      {locale === 'zh' ? '上传前照' : 'Before Photo'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,application/pdf"
                        onChange={(e) => handleUploadPhoto(e, 'before_photo')}
                        className="hidden"
                      />
                    </label>
                    <label className="fs-btn-secondary cursor-pointer text-xs">
                      <Camera className="h-3.5 w-3.5" />
                      {locale === 'zh' ? '上传后照' : 'After Photo'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,application/pdf"
                        onChange={(e) => handleUploadPhoto(e, 'after_photo')}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                {aiSuggestions.length > 0 && (
                  <div className="rounded-xl bg-[var(--info-soft)] p-3 text-xs text-[var(--info-text)]">
                    <div className="font-semibold">
                      {locale === 'zh' ? 'AI 检查建议草稿（仅参考，不代签）' : 'AI Draft Suggestions (Read-only)'}
                    </div>
                    <ul className="mt-1 list-disc pl-4 space-y-0.5">
                      {aiSuggestions.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                  {displayDetail.checklists
                    .filter((c) => c.taskId === activeTask.id)
                    .map((c) => {
                      const cur = answersMap[c.id] ?? {
                        valueText: '',
                        readingValue: '',
                        faultCode: '',
                        passed: true,
                        notes: '',
                      }
                      return (
                        <div key={c.id} className="space-y-2 p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-[var(--text)]">
                              {c.label} {c.unit ? `(${c.unit})` : ''}
                              {c.required && <span className="ml-1 text-[var(--danger-text)]">*</span>}
                            </span>
                            <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-2)]">
                              <input
                                type="checkbox"
                                checked={cur.passed}
                                onChange={(e) =>
                                  setAnswersMap((prev) => ({
                                    ...prev,
                                    [c.id]: { ...cur, passed: e.target.checked },
                                  }))
                                }
                                className="h-4 w-4 accent-[var(--brand)]"
                              />
                              {locale === 'zh' ? '合格' : 'Pass'}
                            </label>
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {c.itemType === 'reading' ? (
                              <input
                                type="number"
                                step="0.01"
                                value={cur.readingValue}
                                onChange={(e) =>
                                  setAnswersMap((prev) => ({
                                    ...prev,
                                    [c.id]: {
                                      ...cur,
                                      readingValue: e.target.value,
                                      valueText: e.target.value ? `${e.target.value} ${c.unit}`.trim() : '',
                                    },
                                  }))
                                }
                                placeholder={locale === 'zh' ? `输入读数 ${c.unit}` : `Reading ${c.unit}`}
                                className="fs-input text-xs tabular-nums"
                              />
                            ) : c.itemType === 'fault_code' ? (
                              <input
                                value={cur.faultCode}
                                onChange={(e) =>
                                  setAnswersMap((prev) => ({
                                    ...prev,
                                    [c.id]: { ...cur, faultCode: e.target.value, valueText: e.target.value },
                                  }))
                                }
                                placeholder={locale === 'zh' ? '故障码（如 BELT-SLIP-02）' : 'Fault code'}
                                className="fs-input text-xs font-mono"
                              />
                            ) : (
                              <input
                                value={cur.valueText}
                                onChange={(e) =>
                                  setAnswersMap((prev) => ({
                                    ...prev,
                                    [c.id]: { ...cur, valueText: e.target.value },
                                  }))
                                }
                                placeholder={locale === 'zh' ? '检查结果说明' : 'Result'}
                                className="fs-input text-xs"
                              />
                            )}
                            <input
                              value={cur.notes}
                              onChange={(e) =>
                                setAnswersMap((prev) => ({
                                  ...prev,
                                  [c.id]: { ...cur, notes: e.target.value },
                                }))
                              }
                              placeholder={locale === 'zh' ? '备注' : 'Notes'}
                              className="fs-input text-xs"
                            />
                          </div>
                        </div>
                      )
                    })}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {locale === 'zh' ? '追加工作建议' : 'Additional Work Recommendation'}
                  </label>
                  <textarea
                    rows={2}
                    value={extraWork}
                    onChange={(e) => setExtraWork(e.target.value)}
                    className="fs-textarea text-xs"
                  />
                </div>

                {displayDetail.attachments.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-[var(--text)]">
                      {locale === 'zh' ? `已上传现场附件 (${displayDetail.attachments.length})` : `Attachments (${displayDetail.attachments.length})`}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {displayDetail.attachments.map((att) => (
                        <span
                          key={att.id}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--block-2)] px-2.5 py-1 text-xs text-[var(--text-2)]"
                        >
                          <Camera className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                          {att.filename} ({att.category})
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {activeTask.status !== 'completed' && activeTask.status !== 'cancelled' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSaveChecklist}
                    className="fs-btn-primary"
                  >
                    {locale === 'zh' ? '保存检查清单' : 'Save Checklist'}
                  </button>
                )}
              </div>
            )}

            {/* Tab 4: Materials & Conservation */}
            {tab === 'materials' && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 rounded-xl bg-[var(--primary-soft)] px-3 py-2 text-xs text-[var(--primary-text)]">
                  <Package className="h-4 w-4 shrink-0" />
                  <span>{t('materialFormula')}</span>
                </div>

                <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                  {displayDetail.materials.length === 0 ? (
                    <div className="px-3 py-6 text-center text-xs text-[var(--text-3)]">
                      {locale === 'zh' ? '本任务无登记材料' : 'No materials assigned'}
                    </div>
                  ) : (
                    displayDetail.materials.map((m) => {
                      const ed = matEdits[m.id] ?? {
                        usedQty: String(m.usedQty),
                        returnedQty: String(m.returnedQty),
                        notes: m.notes || '',
                      }
                      return (
                        <div key={m.id} className="space-y-2 p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-xs font-semibold text-[var(--text)]">
                              {m.partName}{' '}
                              <span className="font-mono text-[11px] font-normal text-[var(--text-3)]">
                                ({m.partCode})
                              </span>
                            </div>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                m.approvalStatus === 'pending_approval'
                                  ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                                  : m.approvalStatus === 'rejected'
                                    ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                                    : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              }`}
                            >
                              {m.approvalStatus}
                            </span>
                          </div>

                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--text-2)] tabular-nums">
                            <span>
                              {locale === 'zh' ? '授权：' : 'Auth: '}
                              <strong>{m.authorizedQty}</strong> {m.unit}
                            </span>
                            <span>
                              {locale === 'zh' ? '已批追加：' : 'Approved Extra: '}
                              <strong>{m.approvedExtraQty}</strong>
                            </span>
                            <span>
                              {locale === 'zh' ? '已用：' : 'Used: '}
                              <strong>{m.usedQty}</strong>
                            </span>
                            <span>
                              {locale === 'zh' ? '退回：' : 'Returned: '}
                              <strong>{m.returnedQty}</strong>
                            </span>
                            <span>
                              {locale === 'zh' ? '剩余：' : 'Remaining: '}
                              <strong>{m.remainingQty}</strong>
                            </span>
                            {m.pendingExtraQty > 0 && (
                              <span className="font-semibold text-[var(--warning-text)]">
                                {locale === 'zh' ? '待审超额：' : 'Pending Extra: '}+{m.pendingExtraQty} {m.unit}
                              </span>
                            )}
                          </div>

                          {activeTask.status !== 'completed' && activeTask.status !== 'cancelled' && (
                            <div className="grid grid-cols-3 gap-2 pt-1">
                              <div>
                                <label className="mb-0.5 block text-[10px] text-[var(--text-3)]">
                                  {locale === 'zh' ? `登记用量 (${m.unit})` : `Used (${m.unit})`}
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  step="0.5"
                                  value={ed.usedQty}
                                  onChange={(e) =>
                                    setMatEdits((prev) => ({
                                      ...prev,
                                      [m.id]: { ...ed, usedQty: e.target.value },
                                    }))
                                  }
                                  className="fs-input text-xs tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="mb-0.5 block text-[10px] text-[var(--text-3)]">
                                  {locale === 'zh' ? `退回数量 (${m.unit})` : `Returned (${m.unit})`}
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  step="0.5"
                                  value={ed.returnedQty}
                                  onChange={(e) =>
                                    setMatEdits((prev) => ({
                                      ...prev,
                                      [m.id]: { ...ed, returnedQty: e.target.value },
                                    }))
                                  }
                                  className="fs-input text-xs tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="mb-0.5 block text-[10px] text-[var(--text-3)]">
                                  {locale === 'zh' ? '说明' : 'Notes'}
                                </label>
                                <input
                                  value={ed.notes}
                                  onChange={(e) =>
                                    setMatEdits((prev) => ({
                                      ...prev,
                                      [m.id]: { ...ed, notes: e.target.value },
                                    }))
                                  }
                                  className="fs-input text-xs"
                                />
                              </div>
                            </div>
                          )}

                          {isAdmin && m.approvalStatus === 'pending_approval' && m.pendingExtraQty > 0 && (
                            <div className="flex items-center gap-2 pt-1">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleApproveMaterial(m.id, true)}
                                className="fs-btn-primary text-xs"
                              >
                                {t('approveExtra')} (+{m.pendingExtraQty} {m.unit})
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleApproveMaterial(m.id, false)}
                                className="fs-btn-danger text-xs"
                              >
                                {t('rejectExtra')}
                              </button>
                            </div>
                          )}
                        </div>
                      )
                    })
                  )}
                </div>

                {displayDetail.materials.length > 0 &&
                  activeTask.status !== 'completed' &&
                  activeTask.status !== 'cancelled' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleSaveMaterials}
                      className="fs-btn-primary"
                    >
                      {locale === 'zh' ? '提交材料消耗（超额自动转待审）' : 'Record Material Usage'}
                    </button>
                  )}
              </div>
            )}

            {/* Tab 5: Signoff & Reports */}
            {tab === 'reports' && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {locale === 'zh' ? '服务报告快照版本（不可覆盖）' : 'Immutable Service Report Versions'}
                  </div>
                  {displayDetail.reports.length === 0 ? (
                    <div className="rounded-xl bg-[var(--block-2)] p-4 text-center text-xs text-[var(--text-3)]">
                      {locale === 'zh' ? '尚未生成报告快照，完成客户签字或完工后自动生成' : 'No report snapshots generated yet'}
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                      {displayDetail.reports.map((rep) => (
                        <div key={rep.id} className="space-y-1.5 p-3 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <FileText className="h-4 w-4 text-[var(--primary-text)]" />
                              <span className="font-semibold">v{rep.version}</span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                  rep.status === 'signed'
                                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                    : rep.status === 'superseded'
                                      ? 'bg-[var(--fill)] text-[var(--text-3)]'
                                      : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                                }`}
                              >
                                {rep.status}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  downloadReportPdf(rep.id, `${displayDetail.order.orderNo}-v${rep.version}.pdf`)
                                }
                                className="fs-btn-secondary h-7 px-2.5 text-xs"
                              >
                                <Download className="h-3.5 w-3.5" />
                                PDF
                              </button>
                              {rep.status !== 'superseded' && (
                                <button
                                  type="button"
                                  onClick={() => setReviseTargetId(rep.id)}
                                  className="fs-btn-secondary h-7 px-2.5 text-xs"
                                >
                                  {t('reviseReport')}
                                </button>
                              )}
                            </div>
                          </div>
                          {rep.revisionReason && (
                            <div className="text-[var(--text-2)]">
                              {locale === 'zh' ? '修订说明：' : 'Revision: '}
                              {rep.revisionReason}
                            </div>
                          )}
                          <div className="truncate font-mono text-[11px] text-[var(--text-3)]">
                            SHA-256: {rep.sha256}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {reviseTargetId && (
                  <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
                    <div className="text-xs font-semibold text-[var(--text)]">
                      {locale === 'zh' ? '出具新修订版报告快照' : 'Create Report Revision'}
                    </div>
                    <input
                      value={reviseReason}
                      onChange={(e) => setReviseReason(e.target.value)}
                      placeholder={locale === 'zh' ? '修订原因（必填）*' : 'Revision reason (required)*'}
                      className="fs-input text-xs"
                    />
                    <textarea
                      rows={2}
                      value={reviseSummary}
                      onChange={(e) => setReviseSummary(e.target.value)}
                      placeholder={locale === 'zh' ? '更正后的服务结论摘要' : 'Updated summary'}
                      className="fs-textarea text-xs"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleReviseReport}
                        className="fs-btn-primary text-xs"
                      >
                        {locale === 'zh' ? '签发修订版' : 'Issue Revision'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setReviseTargetId('')}
                        className="fs-btn-secondary text-xs"
                      >
                        {t('cancel')}
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {locale === 'zh' ? '客户签字与拒签记录' : 'Customer Sign-Off History'}
                  </div>
                  {displayDetail.signoffs.length === 0 ? (
                    <div className="rounded-xl bg-[var(--block-2)] p-4 text-center text-xs text-[var(--text-3)]">
                      {locale === 'zh' ? '尚未采集客户签字' : 'No customer sign-off yet'}
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                      {displayDetail.signoffs.map((s) => (
                        <div key={s.id} className="space-y-1 p-3 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold">
                              {s.signerName} {s.signerRole ? `· ${s.signerRole}` : ''} (v{s.reportVersion})
                            </span>
                            <span
                              className={
                                s.decision === 'signed'
                                  ? 'font-medium text-[var(--primary-text)]'
                                  : 'font-medium text-[var(--danger-text)]'
                              }
                            >
                              {s.decision}
                            </span>
                          </div>
                          {s.rejectReason && (
                            <div className="text-[var(--danger-text)]">{s.rejectReason}</div>
                          )}
                          <div className="text-[11px] text-[var(--text-3)]">
                            {s.method} {s.otpCodeMasked ? `(${s.otpCodeMasked})` : ''} · {formatTimeInZone(s.signedAt, tz)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Tab 6: Audit Events */}
            {tab === 'events' && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                  <History className="h-4 w-4 text-[var(--text-2)]" />
                  {locale === 'zh' ? '追加写审计时间线' : 'Append-Only Audit Timeline'}
                </div>
                <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                  {displayDetail.events.map((ev) => (
                    <div key={ev.id} className="px-3 py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-medium text-[var(--text)]">{ev.eventType}</span>
                        <span className="shrink-0 tabular-nums text-[11px] text-[var(--text-3)]">
                          {formatTimeInZone(ev.occurredAt, tz)}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-2)]">
                        {ev.actorName}
                        {ev.deviceId ? ` · ${ev.deviceId}#${ev.deviceSeq}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Drawer>

      <Suspense fallback={null}>
        {displayDetail && activeTask && (
          <SignaturePadModal
            open={signModalOpen}
            onClose={() => setSignModalOpen(false)}
            taskId={activeTask.id}
            orderNo={displayDetail.order.orderNo}
            defaultSignerName={displayDetail.order.customerContact}
            defaultSignerContact={displayDetail.order.customerPhone}
            onSigned={(next) => {
              void refreshAll(next)
            }}
          />
        )}
      </Suspense>

      <Suspense fallback={null}>
        {displayDetail && activeTask && (
          <ShareLinkModal
            open={shareModalOpen}
            onClose={() => setShareModalOpen(false)}
            taskId={activeTask.id}
            orderNo={displayDetail.order.orderNo}
            timezone={tz}
            existingLinks={displayDetail.shareLinks}
            onUpdated={() => {
              void refreshAll()
            }}
          />
        )}
      </Suspense>
    </>
  )
}
