import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  ClipboardList,
  GitBranch,
  Pause,
  Play,
  Plus,
  Printer,
  RotateCcw,
  Scissors,
  Trash2,
  Upload,
  Users,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { ProcessFlowSvg, RightDrawer, StatusBadge } from '@/components/CommonUI'
import {
  closeWorkOrderApi,
  createRouteApi,
  createWorkOrderApi,
  deleteWorkOrderApi,
  fetchWorkOrderDetail,
  handoffOperationApi,
  importWorkOrdersCsvApi,
  pauseOperationApi,
  releaseWorkOrderApi,
  reverseReportApi,
  splitLotApi,
  submitDispositionApi,
  uploadDefectPhotoApi,
} from '@/lib/api'
import {
  confirmAction,
  createShopfloorTaskViaHost,
  pickHostUsers,
  showToast,
} from '@/lib/dootask'
import { formatFpy, formatShortTime, useLocale, useT } from '@/lib/i18n'
import { generateDeviceEventId } from '@/lib/offline-queue'
import type {
  AuthUser,
  DepartmentLite,
  DowntimeEvent,
  Operation,
  QualityDisposition,
  ReportRecord,
  ReversalRecord,
  RouteTemplate,
  ShiftTemplate,
  TransferRecord,
  WorkOrder,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

/* -------------------------------------------------------------------------- */
/* 1. Create Work Order & CSV Import Drawer                                   */
/* -------------------------------------------------------------------------- */
export function CreateWorkOrderDrawer({
  open,
  onClose,
  routes,
  shifts,
  departments,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  routes: Array<RouteTemplate>
  shifts: Array<ShiftTemplate>
  departments: Array<DepartmentLite>
  onCreated: () => void
}) {
  const t = useT()
  const activeRoutes = routes.filter((r) => r.status === 'active')
  const [mode, setMode] = useState<'single' | 'csv'>('single')
  const [woNo, setWoNo] = useState('')
  const [routeId, setRouteId] = useState('')
  const [plannedQty, setPlannedQty] = useState('100')
  const [priority, setPriority] = useState('normal')
  const [shiftId, setShiftId] = useState('sh_day')
  const [teamDeptId, setTeamDeptId] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [customerRef, setCustomerRef] = useState('')
  const [notes, setNotes] = useState('')
  const [autoRelease, setAutoRelease] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  // CSV state
  const [csvText, setCsvText] = useState(
    'wo_no,route_code,planned_qty,priority,shift_date,due_date,customer_ref,notes,auto_release\nWO-2026-0201,RT-CNC-A1,50,high,2026-12-29,2027-01-05,客户A,CSV批量导入示例,true',
  )
  const [csvPreview, setCsvPreview] = useState<{
    committed: boolean
    totalRows: number
    createdRows: number
    skippedRows: number
    failedRows: number
    rows: Array<{
      row: number
      woNo: string
      routeCode: string
      plannedQty: number
      status: string
      message: string
    }>
  } | null>(null)

  useEffect(() => {
    if (open && !routeId && activeRoutes.length > 0) {
      setRouteId(activeRoutes[0].id)
    }
  }, [open, routeId, activeRoutes])

  const handleSubmitSingle = async () => {
    const qty = Number.parseInt(plannedQty, 10)
    if (!routeId) {
      await showToast('warning', t('请选择工艺路线', 'Select a process route'))
      return
    }
    if (!qty || qty <= 0) {
      await showToast('warning', t('计划数量必须大于 0', 'Planned quantity must be > 0'))
      return
    }
    setSubmitting(true)
    try {
      const sh = shifts.find((s) => s.id === shiftId)
      const dept = departments.find((d) => String(d.id) === teamDeptId)
      await createWorkOrderApi({
        woNo: woNo.trim() || undefined,
        routeId,
        plannedQty: qty,
        priority,
        shiftId: sh?.id ?? '',
        shiftName: sh?.shiftName ?? '',
        teamDeptId: dept?.id ?? 0,
        teamName: dept?.name ?? '',
        dueDate,
        customerRef: customerRef.trim(),
        notes: notes.trim(),
        autoRelease,
      })
      await showToast(
        'success',
        autoRelease
          ? t('生产单已创建并下达投产', 'Work order created and released')
          : t('计划生产单已创建', 'Planned work order created'),
      )
      setWoNo('')
      setNotes('')
      onCreated()
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  const handleCsvRun = async (commit: boolean) => {
    setSubmitting(true)
    try {
      const res = await importWorkOrdersCsvApi(csvText, commit)
      setCsvPreview(res)
      if (commit) {
        await showToast(
          'success',
          t(
            `导入完成：新增 ${res.createdRows}，跳过 ${res.skippedRows}，失败 ${res.failedRows}`,
            `Import done: ${res.createdRows} created, ${res.skippedRows} skipped, ${res.failedRows} failed`,
          ),
        )
        onCreated()
        if (res.failedRows === 0) onClose()
      }
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={t('新建 / 导入生产单', 'New / Import Work Order')}
      subtitle={t(
        '下达后将自动冻结工艺版本并生成首道工序流转批次',
        'Releasing freezes the route version and initializes lot operations',
      )}
      footer={
        mode === 'single' ? (
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 md:h-8 rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] sf-hover-fill"
            >
              {t('取消', 'Cancel')}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleSubmitSingle}
              className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white sf-hover-primary disabled:opacity-50"
            >
              {submitting
                ? t('提交中...', 'Saving...')
                : autoRelease
                  ? t('创建并下达投产', 'Create & Release')
                  : t('保存计划单', 'Save Planned Order')}
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleCsvRun(false)}
              className="h-10 md:h-8 rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] sf-hover-fill"
            >
              {t('校验预览', 'Dry-Run Preview')}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleCsvRun(true)}
              className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white sf-hover-primary disabled:opacity-50"
            >
              {t('确认批量导入', 'Commit CSV Import')}
            </button>
          </div>
        )
      }
    >
      <div className="space-y-4">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          <button
            type="button"
            onClick={() => setMode('single')}
            className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition ${
              mode === 'single'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)]'
            }`}
            style={mode === 'single' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            {t('单笔开单', 'Single Order')}
          </button>
          <button
            type="button"
            onClick={() => setMode('csv')}
            className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition ${
              mode === 'csv'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)]'
            }`}
            style={mode === 'csv' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            {t('CSV 批量导入', 'CSV Batch Import')}
          </button>
        </div>

        {mode === 'single' ? (
          <div className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('产品与工艺路线 *', 'Product & Process Route *')}
              </label>
              <AppSelect
                value={routeId}
                onValueChange={setRouteId}
                placeholder={t('选择工艺路线', 'Select Route')}
                options={activeRoutes.map((r) => ({
                  value: r.id,
                  label: `${r.routeCode} v${r.version} · ${r.productName} (${r.steps.length}${t('道工序', ' steps')})`,
                }))}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('生产单号（留空自动生成）', 'Work Order No. (auto if blank)')}
                </label>
                <input
                  className="sf-input"
                  placeholder="WO-2026-0108"
                  value={woNo}
                  onChange={(e) => setWoNo(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('计划数量 *', 'Planned Quantity *')}
                </label>
                <input
                  type="number"
                  min={1}
                  className="sf-input tabular-nums"
                  value={plannedQty}
                  onChange={(e) => setPlannedQty(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('优先级', 'Priority')}
                </label>
                <AppSelect
                  value={priority}
                  onValueChange={setPriority}
                  options={[
                    { value: 'urgent', label: t('加急', 'Urgent') },
                    { value: 'high', label: t('高优', 'High') },
                    { value: 'normal', label: t('普通', 'Normal') },
                    { value: 'low', label: t('低优', 'Low') },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('班次', 'Shift')}
                </label>
                <AppSelect
                  value={shiftId}
                  onValueChange={setShiftId}
                  options={shifts.map((s) => ({
                    value: s.id,
                    label: `${s.shiftName} (${s.startTime}-${s.endTime})`,
                  }))}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('责任班组（组织架构）', 'Team (Department)')}
                </label>
                <AppSelect
                  value={teamDeptId}
                  onValueChange={setTeamDeptId}
                  placeholder={t('默认按首道工序班组', 'Default from step 1')}
                  options={[
                    { value: '', label: t('默认按首道工序班组', 'Default from step 1') },
                    ...departments.map((d) => ({
                      value: String(d.id),
                      label: d.name,
                    })),
                  ]}
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('计划交期', 'Due Date')}
                </label>
                <input
                  type="date"
                  className="sf-input"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('客户/销售订单参考号（内部可见，看板隐藏）', 'Customer / Sales Order Ref')}
              </label>
              <input
                className="sf-input"
                placeholder={t('如 SO-2026-088', 'e.g. SO-2026-088')}
                value={customerRef}
                onChange={(e) => setCustomerRef(e.target.value)}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('工艺备注 / 领料说明', 'Notes')}
              </label>
              <textarea
                className="sf-textarea"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 pt-1 text-xs text-[var(--text)]">
              <span className="flex h-5 items-center">
                <input
                  type="checkbox"
                  checked={autoRelease}
                  onChange={(e) => setAutoRelease(e.target.checked)}
                  className="h-4 w-4 accent-[var(--brand)]"
                />
              </span>
              <span className="leading-5">
                {t(
                  '保存后立即下达投产（自动冻结所选工艺路线版本并生成主批次二维码）',
                  'Release immediately upon creation (freezes route version & generates main lot QR)',
                )}
              </span>
            </label>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-[var(--text-2)]">
              {t(
                '按列头粘贴或上传 UTF-8 CSV（单次最多 10,000 行，自动按工单号去重，公式注入防护已开启）：',
                'Paste or upload UTF-8 CSV (up to 10,000 rows, auto-deduplicated by wo_no):',
              )}
            </p>
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] sf-hover-fill">
              <Upload className="h-3.5 w-3.5" />
              {t('选择本地 CSV 文件', 'Load CSV File')}
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  file.text().then(setCsvText).catch(() => {})
                }}
              />
            </label>
            <textarea
              className="sf-textarea min-h-[150px] font-mono text-xs"
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
            />
            {csvPreview ? (
              <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3 text-xs">
                <div className="flex flex-wrap gap-3 font-medium">
                  <span>
                    {t('总行数', 'Total')}: {csvPreview.totalRows}
                  </span>
                  <span className="text-[var(--primary-text)]">
                    {t('新增/有效', 'Valid/Created')}: {csvPreview.createdRows}
                  </span>
                  <span className="text-[var(--warning-text)]">
                    {t('重复跳过', 'Skipped')}: {csvPreview.skippedRows}
                  </span>
                  <span className="text-[var(--danger-text)]">
                    {t('失败', 'Failed')}: {csvPreview.failedRows}
                  </span>
                </div>
                <div className="max-h-48 space-y-1 overflow-y-auto">
                  {csvPreview.rows.map((r) => (
                    <div
                      key={`${r.row}-${r.woNo}`}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[var(--block)] px-2.5 py-1.5"
                    >
                      <span className="truncate font-mono">
                        #{r.row} {r.woNo || '—'} ({r.routeCode} × {r.plannedQty})
                      </span>
                      <span
                        className={
                          r.status === 'failed'
                            ? 'text-[var(--danger-text)]'
                            : r.status === 'skipped'
                              ? 'text-[var(--warning-text)]'
                              : 'text-[var(--primary-text)]'
                        }
                      >
                        {r.message}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </RightDrawer>
  )
}

/* -------------------------------------------------------------------------- */
/* 2. Work Order Detail Drawer (SVG Flow, Lineage, Split, Print, Close, Task) */
/* -------------------------------------------------------------------------- */
export function WorkOrderDetailDrawer({
  open,
  workOrder,
  user,
  onClose,
  onChanged,
  onPrintTraveler,
  onOpenHandoff,
  onOpenPause,
  onOpenDisposition,
  onOpenReversal,
}: {
  open: boolean
  workOrder: WorkOrder | null
  user: AuthUser | null
  onClose: () => void
  onChanged: () => void
  onPrintTraveler: (wo: WorkOrder) => void
  onOpenHandoff: (op: Operation) => void
  onOpenPause: (op: Operation) => void
  onOpenDisposition: (op: Operation) => void
  onOpenReversal: (rep: ReportRecord) => void
}) {
  const t = useT()
  const locale = useLocale()
  const snapWo = useFrozenSnapshot(workOrder, open)
  const [detail, setDetail] = useState<{
    workOrder: WorkOrder
    reports: Array<ReportRecord>
    transfers: Array<TransferRecord>
    dispositions: Array<QualityDisposition>
    reversals: Array<ReversalRecord>
    downtimes: Array<DowntimeEvent>
  } | null>(null)
  const [splitTargetLotId, setSplitTargetLotId] = useState('')
  const [splitQty, setSplitQty] = useState('10')
  const [splitReason, setSplitReason] = useState('')
  const [busy, setBusy] = useState(false)

  const loadDetail = (id: string) => {
    fetchWorkOrderDetail(id)
      .then(setDetail)
      .catch(() => {})
  }

  useEffect(() => {
    if (open && workOrder) {
      loadDetail(workOrder.id)
    }
  }, [open, workOrder])

  const wo = (open && detail?.workOrder.id === snapWo?.id ? detail?.workOrder : null) ?? snapWo

  const handleRelease = async () => {
    if (!wo) return
    const ok = await confirmAction({
      title: t('下达投产并冻结工艺', 'Release Work Order'),
      content: t(
        `确认下达生产单 ${wo.woNo}（${wo.plannedQty} ${wo.unit}）？下达后工艺版本 ${wo.routeCode} v${wo.routeVersion} 将冻结且生成主批次条码。`,
        `Release ${wo.woNo} (${wo.plannedQty} ${wo.unit})? Route ${wo.routeCode} v${wo.routeVersion} will be frozen.`,
      ),
    })
    if (!ok) return
    setBusy(true)
    try {
      await releaseWorkOrderApi(wo.id)
      await showToast('success', t('已下达投产', 'Work order released'))
      loadDetail(wo.id)
      onChanged()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleCloseWo = async () => {
    if (!wo) return
    const ok = await confirmAction({
      title: t('关闭生产单', 'Close Work Order'),
      content: t(
        `确认关闭 ${wo.woNo}？末站净合格 ${wo.conservation.terminalNetGoodQty} ${wo.unit}，总报废 ${wo.conservation.totalScrapQty} ${wo.unit}，首过率 ${formatFpy(wo.conservation.fpyRate)}。`,
        `Close ${wo.woNo}? Terminal Net Good: ${wo.conservation.terminalNetGoodQty}, Scrap: ${wo.conservation.totalScrapQty}, FPY: ${formatFpy(wo.conservation.fpyRate)}.`,
      ),
    })
    if (!ok) return
    setBusy(true)
    try {
      await closeWorkOrderApi(wo.id)
      await showToast('success', t('生产单已关闭', 'Work order closed'))
      loadDetail(wo.id)
      onChanged()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteWo = async () => {
    if (!wo) return
    const ok = await confirmAction({
      title: t('删除生产单', 'Delete Work Order'),
      content: t(
        `确认删除生产单 ${wo.woNo}？（若下游已接收或已发生报工，服务端将严格拦截）`,
        `Delete ${wo.woNo}? (Strictly blocked if downstream received or reports exist)`,
      ),
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await deleteWorkOrderApi(wo.id)
      await showToast('success', t('生产单已删除', 'Work order deleted'))
      onChanged()
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleSplit = async () => {
    if (!wo || !splitTargetLotId) return
    const q = Number.parseInt(splitQty, 10)
    if (!q || q <= 0) {
      await showToast('warning', t('请输入有效的拆批数量', 'Enter valid split qty'))
      return
    }
    setBusy(true)
    try {
      await splitLotApi(splitTargetLotId, q, splitReason.trim() || t('紧急插单拆批', 'Urgent split'))
      await showToast('success', t('拆批成功，已建立父子批次谱系', 'Lot split created with lineage'))
      setSplitTargetLotId('')
      setSplitReason('')
      loadDetail(wo.id)
      onChanged()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleCreateTask = async () => {
    if (!wo) return
    const blocker =
      wo.conservation.blockers[0] ||
      wo.pauseReason ||
      t('生产进度跟进与异常协调', 'Shop floor bottleneck follow-up')
    const created = await createShopfloorTaskViaHost({
      woNo: wo.woNo,
      lotNo: wo.lots[0]?.lotNo,
      station: wo.teamName,
      blocker: wo.status === 'paused' ? t('缺料/停机卡点', 'Paused Blocker') : t('在制推进', 'WIP Follow-up'),
      reason: blocker,
    })
    if (created) {
      await showToast('success', t(`已创建协同任务 #${created.taskId}`, `Task #${created.taskId} created`))
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      widthClass="md:w-[680px]"
      title={wo ? `${wo.woNo} · ${wo.productName}` : t('生产单详情', 'Work Order')}
      subtitle={
        wo
          ? `${wo.routeCode} v${wo.routeVersion} · ${wo.teamName} · ${t('计划', 'Plan')} ${wo.plannedQty} ${wo.unit}`
          : undefined
      }
      footer={
        wo ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onPrintTraveler(wo)}
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] sf-hover-fill"
              >
                <Printer className="h-3.5 w-3.5" />
                {t('打印流转卡', 'Print Traveler')}
              </button>
              <button
                type="button"
                onClick={handleCreateTask}
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] sf-hover-fill"
              >
                <ClipboardList className="h-3.5 w-3.5" />
                {t('卡点转任务', 'Create Task')}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {user && (user.isAdmin || user.isPlanner) && wo.status === 'planned' ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleDeleteWo}
                    className="inline-flex h-10 md:h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t('删除', 'Delete')}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleRelease}
                    className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white sf-hover-primary"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {t('下达投产', 'Release')}
                  </button>
                </>
              ) : null}
              {user &&
              (user.isAdmin || user.isPlanner || user.isLead) &&
              wo.status !== 'planned' &&
              wo.status !== 'closed' ? (
                <button
                  type="button"
                  disabled={busy || !wo.conservation.canClose}
                  onClick={handleCloseWo}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white sf-hover-primary disabled:opacity-45"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {t('核清关单', 'Close Order')}
                </button>
              ) : null}
            </div>
          </div>
        ) : null
      }
    >
      {wo ? (
        <div className="space-y-5">
          {/* Top Conservation KPI Strip (flat surface, no nested cards) */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">
                {t('末站净完工', 'Terminal Good')}
              </div>
              <div className="mt-1 text-lg font-bold tabular-nums text-[var(--primary-text)]">
                {wo.conservation.terminalNetGoodQty}
                <span className="ml-1 text-xs font-normal text-[var(--text-3)]">
                  / {wo.plannedQty} {wo.unit}
                </span>
              </div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">
                {t('首过率 (FPY)', 'First-Pass Yield')}
              </div>
              <div className="mt-1 text-lg font-bold tabular-nums text-[var(--text)]">
                {formatFpy(wo.conservation.fpyRate)}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">
                {t('在制 / 待判', 'WIP / Hold')}
              </div>
              <div className="mt-1 text-lg font-bold tabular-nums">
                <span className="text-[var(--info-text)]">
                  {wo.conservation.totalWipQty}
                </span>
                <span className="mx-1 text-[var(--text-4)]">/</span>
                <span className="text-[var(--warning-text)]">
                  {wo.conservation.totalHoldQty}
                </span>
              </div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">
                {t('累计报废 / 返工', 'Scrap / Rework')}
              </div>
              <div className="mt-1 text-lg font-bold tabular-nums">
                <span className="text-[var(--danger-text)]">
                  {wo.conservation.totalScrapQty}
                </span>
                <span className="mx-1 text-[var(--text-4)]">/</span>
                <span className="text-[var(--text-2)]">
                  {wo.conservation.totalReworkQty}
                </span>
              </div>
            </div>
          </div>

          {wo.conservation.blockers.length > 0 && wo.status !== 'planned' ? (
            <div className="rounded-xl bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs text-[var(--warning-text)]">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                {t('未清结项（阻断关单）', 'Closure Blockers')}
              </div>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {wo.conservation.blockers.slice(0, 4).map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Lots & SVG Process Flow */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[var(--text-2)]">
                {t('批次流转与工序守恒图', 'Lots & Serial Process Flow')}
              </h3>
              <StatusBadge status={wo.status} />
            </div>

            {wo.lots.length === 0 ? (
              <div className="rounded-xl bg-[var(--block-2)] px-4 py-6 text-center text-xs text-[var(--text-3)]">
                {t('尚未下达投产，点击右下角「下达投产」生成主批次流转卡', 'Not released yet. Click Release to generate lot operations.')}
              </div>
            ) : (
              wo.lots.map((lot) => (
                <div key={lot.id} className="space-y-2.5 border-t border-[var(--separator)] pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[var(--text)]">
                        {lot.lotNo}
                      </span>
                      <StatusBadge status={lot.lotType} />
                      <StatusBadge status={lot.status} />
                      <span className="text-xs text-[var(--text-3)] tabular-nums">
                        {lot.lotQty} {wo.unit}
                      </span>
                    </div>
                    {user && (user.isAdmin || user.isPlanner || user.isLead) && lot.operations.some((o) => o.wipQty > 1) ? (
                      <button
                        type="button"
                        onClick={() =>
                          setSplitTargetLotId(
                            splitTargetLotId === lot.id ? '' : lot.id,
                          )
                        }
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-[11px] font-medium text-[var(--text)] sf-hover-fill"
                      >
                        <Scissors className="h-3 w-3" />
                        {t('拆批', 'Split Lot')}
                      </button>
                    ) : null}
                  </div>

                  {splitTargetLotId === lot.id ? (
                    <div className="grid grid-cols-1 gap-2 rounded-xl bg-[var(--block-2)] p-3 sm:grid-cols-3">
                      <input
                        type="number"
                        min={1}
                        className="sf-input tabular-nums"
                        placeholder={t('拆出数量', 'Split qty')}
                        value={splitQty}
                        onChange={(e) => setSplitQty(e.target.value)}
                      />
                      <input
                        className="sf-input"
                        placeholder={t('拆批原因', 'Reason')}
                        value={splitReason}
                        onChange={(e) => setSplitReason(e.target.value)}
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleSplit}
                        className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white sf-hover-primary"
                      >
                        {t('确认拆批', 'Confirm Split')}
                      </button>
                    </div>
                  ) : null}

                  <ProcessFlowSvg operations={lot.operations} />

                  {/* Operation quick actions */}
                  <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                    {lot.operations.map((op) => (
                      <div
                        key={op.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-medium text-[var(--text)]">
                            {op.stepCode} {op.stepName}
                          </span>
                          <span className="ml-2 text-[11px] text-[var(--text-3)]">
                            {op.stationCode} · {t('在制', 'WIP')} {op.wipQty} ·{' '}
                            {t('留存合格', 'Retained')} {op.goodRetainedQty}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {!op.isTerminal && op.goodRetainedQty > 0 ? (
                            <button
                              type="button"
                              onClick={() => onOpenHandoff(op)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)]"
                            >
                              <ArrowRightLeft className="h-3 w-3" />
                              {t('交接', 'Handoff')}
                            </button>
                          ) : null}
                          {op.holdQty > 0 && user && (user.isAdmin || user.isQa) ? (
                            <button
                              type="button"
                              onClick={() => onOpenDisposition(op)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--warning-soft)] px-2 text-[11px] font-medium text-[var(--warning-text)]"
                            >
                              {t('质检处置', 'QA')} ({op.holdQty})
                            </button>
                          ) : null}
                          {op.wipQty > 0 && op.status !== 'paused' ? (
                            <button
                              type="button"
                              onClick={() => onOpenPause(op)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2 text-[11px] font-medium text-[var(--text-2)]"
                            >
                              <Pause className="h-3 w-3" />
                              {t('暂停', 'Pause')}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Lineage Links */}
          {wo.links.length > 0 ? (
            <div className="space-y-2 border-t border-[var(--separator)] pt-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-2)]">
                <GitBranch className="h-3.5 w-3.5" />
                {t('拆批与返工谱系', 'Split & Rework Lineage')}
              </div>
              <div className="space-y-1.5 text-xs">
                {wo.links.map((lk) => (
                  <div
                    key={lk.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2"
                  >
                    <div className="flex items-center gap-2">
                      <StatusBadge status={lk.linkType} />
                      <span className="font-mono">
                        {lk.parentLotNo} → {lk.childLotNo}
                      </span>
                      <span className="font-semibold tabular-nums">
                        ({lk.qty} {wo.unit})
                      </span>
                    </div>
                    <span className="text-[11px] text-[var(--text-3)]">
                      {lk.reason || `OP${lk.targetStepSeq}`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Recent Reports with Red-Ink Reversal entry */}
          {detail && detail.reports.length > 0 ? (
            <div className="space-y-2 border-t border-[var(--separator)] pt-3">
              <div className="text-xs font-semibold text-[var(--text-2)]">
                {t('报工流水与红冲入口', 'Report Log & Red-Ink Reversal')}
              </div>
              <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                {detail.reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 font-medium">
                        <span className="font-mono">{rep.reportNo}</span>
                        <span>
                          OP{rep.stepSeq} {rep.stepName}
                        </span>
                        {rep.isRework ? (
                          <StatusBadge status="rework" />
                        ) : null}
                        {rep.isReversed ? (
                          <StatusBadge
                            status="scrap"
                            customLabel={t('已红冲', 'Reversed')}
                          />
                        ) : null}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                        {locale === 'en' ? 'Good' : '合格'} {rep.goodQty} ·{' '}
                        {locale === 'en' ? 'Hold' : '待判'} {rep.holdQty} ·{' '}
                        {locale === 'en' ? 'Scrap' : '报废'} {rep.scrapQty} ·{' '}
                        {rep.operatorName} · {formatShortTime(rep.createdAt)}
                      </div>
                    </div>
                    {!rep.isReversed &&
                    user &&
                    (user.isAdmin || user.isPlanner || user.isLead) ? (
                      <button
                        type="button"
                        onClick={() => onOpenReversal(rep)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-[11px] font-medium text-[var(--danger-text)]"
                      >
                        <RotateCcw className="h-3 w-3" />
                        {t('红冲', 'Reverse')}
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </RightDrawer>
  )
}

/* -------------------------------------------------------------------------- */
/* 3. Route Editor / Versioning Drawer                                        */
/* -------------------------------------------------------------------------- */
export function RouteEditorDrawer({
  open,
  baseRoute,
  departments,
  onClose,
  onSaved,
}: {
  open: boolean
  baseRoute: RouteTemplate | null
  departments: Array<DepartmentLite>
  onClose: () => void
  onSaved: () => void
}) {
  const t = useT()
  const snap = useFrozenSnapshot(baseRoute, open)
  const [routeCode, setRouteCode] = useState('')
  const [productCode, setProductCode] = useState('')
  const [productName, setProductName] = useState('')
  const [unit, setUnit] = useState('件')
  const [description, setDescription] = useState('')
  const [steps, setSteps] = useState<
    Array<{
      stepSeq: number
      stepCode: string
      stepName: string
      stationCode: string
      stationName: string
      teamDeptId: number
      teamName: string
      stdMinutesPerUnit: number
      requireQa: boolean
      allowSkip: boolean
      authorizedOperatorIds: Array<number>
    }>
  >([])
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    if (baseRoute) {
      setRouteCode(baseRoute.routeCode)
      setProductCode(baseRoute.productCode)
      setProductName(baseRoute.productName)
      setUnit(baseRoute.unit)
      setDescription(baseRoute.description)
      setSteps(
        baseRoute.steps.map((s) => ({
          stepSeq: s.stepSeq,
          stepCode: s.stepCode,
          stepName: s.stepName,
          stationCode: s.stationCode,
          stationName: s.stationName,
          teamDeptId: s.teamDeptId,
          teamName: s.teamName,
          stdMinutesPerUnit: s.stdMinutesPerUnit,
          requireQa: s.requireQa,
          allowSkip: s.allowSkip,
          authorizedOperatorIds: [...s.authorizedOperatorIds],
        })),
      )
    } else {
      setRouteCode('')
      setProductCode('')
      setProductName('')
      setUnit('件')
      setDescription('')
      setSteps([
        {
          stepSeq: 10,
          stepCode: 'OP10',
          stepName: '机加工',
          stationCode: 'ST-01',
          stationName: '工位 #1',
          teamDeptId: 0,
          teamName: '机加一班',
          stdMinutesPerUnit: 10,
          requireQa: false,
          allowSkip: false,
          authorizedOperatorIds: [],
        },
        {
          stepSeq: 20,
          stepCode: 'OP20',
          stepName: '终检包装',
          stationCode: 'ST-02',
          stationName: '终检台 #1',
          teamDeptId: 0,
          teamName: '终检班',
          stdMinutesPerUnit: 5,
          requireQa: true,
          allowSkip: false,
          authorizedOperatorIds: [],
        },
      ])
    }
  }, [open, baseRoute])

  const addStep = () => {
    const nextSeq = (steps.length + 1) * 10
    setSteps((prev) => [
      ...prev,
      {
        stepSeq: nextSeq,
        stepCode: `OP${nextSeq}`,
        stepName: '',
        stationCode: `ST-${nextSeq}`,
        stationName: '',
        teamDeptId: 0,
        teamName: '',
        stdMinutesPerUnit: 10,
        requireQa: false,
        allowSkip: false,
        authorizedOperatorIds: [],
      },
    ])
  }

  const pickOperators = async (idx: number) => {
    const picked = await pickHostUsers({
      selected: steps[idx].authorizedOperatorIds,
      max: 10,
    })
    if (picked === null) return
    setSteps((prev) =>
      prev.map((s, i) =>
        i === idx
          ? { ...s, authorizedOperatorIds: picked.map((u) => u.userid) }
          : s,
      ),
    )
  }

  const handleSave = async () => {
    if (!routeCode.trim() || !productCode.trim() || !productName.trim()) {
      await showToast('warning', t('请填写工艺编码、产品编码和产品名称', 'Fill route code, product code & name'))
      return
    }
    if (steps.length === 0) {
      await showToast('warning', t('至少保留 1 道工序', 'Add at least one step'))
      return
    }
    setSubmitting(true)
    try {
      await createRouteApi({
        routeCode: routeCode.trim(),
        productCode: productCode.trim(),
        productName: productName.trim(),
        unit: unit.trim() || '件',
        description: description.trim(),
        steps,
      })
      await showToast(
        'success',
        snap
          ? t(`已发布新工艺版本 ${routeCode} v${snap.version + 1}`, `Published ${routeCode} v${snap.version + 1}`)
          : t('工艺路线已创建', 'Route created'),
      )
      onSaved()
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      widthClass="md:w-[620px]"
      title={
        snap
          ? t(`升版工艺 ${snap.routeCode} (v${snap.version} → v${snap.version + 1})`, `New Version ${snap.routeCode}`)
          : t('新建产品工艺路线', 'New Process Route')
      }
      subtitle={t(
        '已投产版本自动冻结，修订将自动递增版本号不影响旧生产单',
        'Released routes stay frozen; edits create a new version without altering existing orders',
      )}
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 md:h-8 rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
          >
            {t('取消', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleSave}
            className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white sf-hover-primary disabled:opacity-50"
          >
            {submitting ? t('保存中...', 'Saving...') : t('保存工艺版本', 'Save Route Version')}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t('工艺编码 *', 'Route Code *')}
            </label>
            <input
              className="sf-input"
              placeholder="RT-MOT-M1"
              value={routeCode}
              onChange={(e) => setRouteCode(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t('产品编码 *', 'Product Code *')}
            </label>
            <input
              className="sf-input"
              placeholder="MOT-M100"
              value={productCode}
              onChange={(e) => setProductCode(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t('产品名称 *', 'Product Name *')}
            </label>
            <input
              className="sf-input"
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t('计量单位', 'Unit')}
            </label>
            <input
              className="sf-input"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {t('工艺说明', 'Description')}
          </label>
          <input
            className="sf-input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <div className="space-y-2.5 border-t border-[var(--separator)] pt-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-2)]">
              {t('串行工序清单', 'Serial Route Steps')}
            </span>
            <button
              type="button"
              onClick={addStep}
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
            >
              <Plus className="h-3.5 w-3.5" />
              {t('添加工序', 'Add Step')}
            </button>
          </div>

          {steps.map((st, idx) => (
            <div
              key={idx}
              className="space-y-2 rounded-xl bg-[var(--block-2)] p-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">
                  #{idx + 1} · {st.stepCode}
                </span>
                {steps.length > 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setSteps((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="text-xs text-[var(--danger-text)]"
                  >
                    {t('移除', 'Remove')}
                  </button>
                ) : null}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  className="sf-input"
                  placeholder={t('工序名称', 'Step Name')}
                  value={st.stepName}
                  onChange={(e) =>
                    setSteps((prev) =>
                      prev.map((x, i) =>
                        i === idx ? { ...x, stepName: e.target.value } : x,
                      ),
                    )
                  }
                />
                <input
                  className="sf-input"
                  placeholder={t('工位编码', 'Station Code')}
                  value={st.stationCode}
                  onChange={(e) =>
                    setSteps((prev) =>
                      prev.map((x, i) =>
                        i === idx ? { ...x, stationCode: e.target.value } : x,
                      ),
                    )
                  }
                />
                <input
                  className="sf-input"
                  placeholder={t('工位名称', 'Station Name')}
                  value={st.stationName}
                  onChange={(e) =>
                    setSteps((prev) =>
                      prev.map((x, i) =>
                        i === idx ? { ...x, stationName: e.target.value } : x,
                      ),
                    )
                  }
                />
                {departments.length > 0 ? (
                  <AppSelect
                    value={st.teamDeptId ? String(st.teamDeptId) : ''}
                    onValueChange={(v) => {
                      const d = departments.find((x) => String(x.id) === v)
                      setSteps((prev) =>
                        prev.map((x, i) =>
                          i === idx
                            ? {
                                ...x,
                                teamDeptId: d?.id ?? 0,
                                teamName: d?.name ?? x.teamName,
                              }
                            : x,
                        ),
                      )
                    }}
                    placeholder={t('选择班组部门', 'Select Team')}
                    options={departments.map((d) => ({
                      value: String(d.id),
                      label: d.name,
                    }))}
                  />
                ) : (
                  <input
                    className="sf-input"
                    placeholder={t('班组名称', 'Team Name')}
                    value={st.teamName}
                    onChange={(e) =>
                      setSteps((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, teamName: e.target.value } : x,
                        ),
                      )
                    }
                  />
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={st.requireQa}
                    onChange={(e) =>
                      setSteps((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, requireQa: e.target.checked } : x,
                        ),
                      )
                    }
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                  {t('必检工序', 'Require QA')}
                </label>
                <button
                  type="button"
                  onClick={() => pickOperators(idx)}
                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text-2)] sf-hover-fill"
                >
                  <Users className="h-3 w-3" />
                  {st.authorizedOperatorIds.length > 0
                    ? t(
                        `已授权 ${st.authorizedOperatorIds.length} 人`,
                        `${st.authorizedOperatorIds.length} authorized`,
                      )
                    : t('授权操作员（可选）', 'Assign Operators')}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </RightDrawer>
  )
}

/* -------------------------------------------------------------------------- */
/* 4. Pause & Downtime Drawer                                                 */
/* -------------------------------------------------------------------------- */
export function PauseDowntimeDrawer({
  open,
  op,
  onClose,
  onSaved,
}: {
  open: boolean
  op: Operation | null
  onClose: () => void
  onSaved: () => void
}) {
  const t = useT()
  const snap = useFrozenSnapshot(op, open)
  const [category, setCategory] = useState('shortage')
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (open) {
      setCategory('shortage')
      setReason('')
    }
  }, [open])

  const handleSubmit = async () => {
    if (!snap) return
    if (!reason.trim()) {
      await showToast('warning', t('请填写暂停原因', 'Pause reason is required'))
      return
    }
    setSubmitting(true)
    try {
      await pauseOperationApi(snap.id, category, reason.trim())
      await showToast('success', t('工序已暂停并登记停机原因', 'Operation paused'))
      onSaved()
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      widthClass="md:w-[460px]"
      title={t('暂停工序与停机登记', 'Pause Operation & Downtime')}
      subtitle={snap ? `${snap.woNo} · ${snap.lotNo} · ${snap.stepCode}` : undefined}
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 md:h-8 rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
          >
            {t('取消', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleSubmit}
            className="h-10 md:h-8 rounded-lg bg-[var(--danger)] px-4 text-xs font-medium text-white disabled:opacity-50"
          >
            {t('确认暂停', 'Confirm Pause')}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {t('停机类别', 'Downtime Category')}
          </label>
          <AppSelect
            value={category}
            onValueChange={setCategory}
            options={[
              { value: 'shortage', label: t('缺料待补', 'Material Shortage') },
              { value: 'equipment', label: t('设备故障', 'Equipment Fault') },
              { value: 'quality', label: t('品质异常', 'Quality Hold') },
              { value: 'changeover', label: t('换模调机', 'Changeover') },
              { value: 'other', label: t('其他原因', 'Other') },
            ]}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {t('详细原因 *', 'Reason Detail *')}
          </label>
          <textarea
            className="sf-textarea"
            placeholder={t('例如：6061 铝锭缺料待仓库补发', 'Describe shortage or fault...')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
      </div>
    </RightDrawer>
  )
}

/* -------------------------------------------------------------------------- */
/* 5. Handoff to Next Operation Drawer                                        */
/* -------------------------------------------------------------------------- */
export function HandoffDrawer({
  open,
  op,
  onClose,
  onSaved,
}: {
  open: boolean
  op: Operation | null
  onClose: () => void
  onSaved: () => void
}) {
  const t = useT()
  const snap = useFrozenSnapshot(op, open)
  const [qty, setQty] = useState('')
  const [autoReceive, setAutoReceive] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (open && op) {
      setQty(String(op.goodRetainedQty))
      setAutoReceive(false)
    }
  }, [open, op])

  const handleSubmit = async () => {
    if (!snap) return
    const q = Number.parseInt(qty, 10)
    if (!q || q <= 0 || q > snap.goodRetainedQty) {
      await showToast(
        'warning',
        t(`交接数量须在 1 ~ ${snap.goodRetainedQty} 之间`, `Qty must be between 1 and ${snap.goodRetainedQty}`),
      )
      return
    }
    setSubmitting(true)
    try {
      const trf = await handoffOperationApi(
        snap.id,
        q,
        autoReceive,
        generateDeviceEventId('trf'),
      )
      await showToast(
        'success',
        autoReceive
          ? t(`已同事务交接并接收 ${q} ${snap.unit}（${trf.transferNo}）`, `Transferred & received ${q} (${trf.transferNo})`)
          : t(`已生成交接流转单 ${trf.transferNo}，请下道扫码接收`, `Handoff ${trf.transferNo} created for downstream scan`),
      )
      onSaved()
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      widthClass="md:w-[460px]"
      title={t('工序完工交接', 'Handoff to Next Step')}
      subtitle={
        snap
          ? `${snap.lotNo} · ${snap.stepCode} (${t('可交接', 'Available')} ${snap.goodRetainedQty} ${snap.unit})`
          : undefined
      }
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 md:h-8 rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
          >
            {t('取消', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleSubmit}
            className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white sf-hover-primary disabled:opacity-50"
          >
            {t('确认交接', 'Confirm Handoff')}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-2)]">
          {t(
            '串行工艺严格禁止跨序跳转，系统将自动流转至下一道相邻工序并按同事务扣减本道留存合格品。',
            'Serial routing forbids skipping steps; units move strictly to the next adjacent operation in one transaction.',
          )}
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {t('本次交接数量 *', 'Handoff Quantity *')}
          </label>
          <input
            type="number"
            min={1}
            max={snap?.goodRetainedQty ?? 1}
            className="sf-input tabular-nums"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
          />
        </div>
        <label className="flex cursor-pointer items-start gap-2.5 text-xs">
          <span className="flex h-5 items-center">
            <input
              type="checkbox"
              checked={autoReceive}
              onChange={(e) => setAutoReceive(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)]"
            />
          </span>
          <span className="leading-5">
            {t(
              '同工位当面交接（立即记入下道在制）；未勾选则生成在途交接码待下道扫码接收',
              'Face-to-face handoff (immediately receive into next step); leave unchecked to require downstream scan',
            )}
          </span>
        </label>
      </div>
    </RightDrawer>
  )
}

/* -------------------------------------------------------------------------- */
/* 6. Quality Disposition Drawer (Release / Scrap / Rework Sub-lot)           */
/* -------------------------------------------------------------------------- */
export function QualityDispositionDrawer({
  open,
  op,
  onClose,
  onSaved,
}: {
  open: boolean
  op: Operation | null
  onClose: () => void
  onSaved: () => void
}) {
  const t = useT()
  const snap = useFrozenSnapshot(op, open)
  const [decision, setDecision] = useState<'release' | 'scrap' | 'rework'>('rework')
  const [qty, setQty] = useState('')
  const [targetStepSeq, setTargetStepSeq] = useState('10')
  const [defectCode, setDefectCode] = useState('')
  const [defectReason, setDefectReason] = useState('')
  const [photoIds, setPhotoIds] = useState<Array<string>>([])
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (open && op) {
      setDecision('rework')
      setQty(String(op.holdQty))
      setTargetStepSeq(String(op.stepSeq))
      setDefectCode('')
      setDefectReason('')
      setPhotoIds([])
      setNotes('')
    }
  }, [open, op])

  const handlePhotoUpload = async (file: File) => {
    if (!snap) return
    try {
      const uploaded = await uploadDefectPhotoApi(file, 'quality_disposition', snap.id)
      setPhotoIds((prev) => [...prev, uploaded.id])
      await showToast('success', t(`已上传不良照片 ${uploaded.filename}`, `Uploaded ${uploaded.filename}`))
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  const handleSubmit = async () => {
    if (!snap) return
    const q = Number.parseInt(qty, 10)
    if (!q || q <= 0 || q > snap.holdQty) {
      await showToast('warning', t(`处置数量须在 1 ~ ${snap.holdQty} 之间`, `Qty must be between 1 and ${snap.holdQty}`))
      return
    }
    const ok = await confirmAction({
      title: t('确认质量处置', 'Confirm Quality Disposition'),
      content: t(
        `确认将 ${snap.lotNo} (${snap.stepCode}) 的 ${q} ${snap.unit} 待判品执行「${decision === 'rework' ? '返工派生子批' : decision === 'release' ? '复检合格放行' : '判废'}」？`,
        `Apply ${decision} to ${q} held units on ${snap.lotNo}?`,
      ),
      okType: decision === 'scrap' ? 'danger' : 'primary',
    })
    if (!ok) return
    setSubmitting(true)
    try {
      const res = await submitDispositionApi({
        opId: snap.id,
        qty: q,
        decision,
        targetStepSeq: Number.parseInt(targetStepSeq, 10) || snap.stepSeq,
        defectCode: defectCode.trim(),
        defectReason: defectReason.trim(),
        photoIds,
        notes: notes.trim(),
      })
      await showToast(
        'success',
        res.reworkLot
          ? t(`已判返工并派生返工子批 ${res.reworkLot.lotNo}`, `Rework lot ${res.reworkLot.lotNo} created`)
          : t('质量处置已生效', 'Quality disposition applied'),
      )
      onSaved()
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      widthClass="md:w-[500px]"
      title={t('质检复判与返工处置', 'Quality Disposition')}
      subtitle={
        snap
          ? `${snap.woNo} · ${snap.lotNo} · ${snap.stepCode} (${t('待判', 'Hold')} ${snap.holdQty} ${snap.unit})`
          : undefined
      }
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 md:h-8 rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
          >
            {t('取消', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleSubmit}
            className={`h-10 md:h-8 rounded-lg px-4 text-xs font-medium text-white disabled:opacity-50 ${
              decision === 'scrap' ? 'bg-[var(--danger)]' : 'bg-[var(--brand)] sf-hover-primary'
            }`}
          >
            {t('确认处置', 'Apply Disposition')}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {t('处置结论', 'Decision')}
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['rework', t('判返工（派生子批）', 'Rework Sub-lot')],
                ['release', t('复检合格放行', 'Release Good')],
                ['scrap', t('判定报废', 'Scrap')],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setDecision(k)}
                className={`h-10 rounded-xl px-2 text-xs font-medium transition ${
                  decision === k
                    ? k === 'scrap'
                      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)] ring-1 ring-[var(--danger)]'
                      : 'bg-[var(--primary-soft)] text-[var(--primary-text)] ring-1 ring-[var(--brand)]'
                    : 'bg-[var(--fill)] text-[var(--text-2)] sf-hover-fill'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t('处置数量 *', 'Quantity *')}
            </label>
            <input
              type="number"
              min={1}
              max={snap?.holdQty ?? 1}
              className="sf-input tabular-nums"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
          </div>
          {decision === 'rework' ? (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('返工退回工序号', 'Target Step Seq')}
              </label>
              <input
                type="number"
                step={10}
                min={10}
                className="sf-input tabular-nums"
                value={targetStepSeq}
                onChange={(e) => setTargetStepSeq(e.target.value)}
              />
            </div>
          ) : (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('不良代码', 'Defect Code')}
              </label>
              <input
                className="sf-input"
                placeholder="BURR-01 / DIM-02"
                value={defectCode}
                onChange={(e) => setDefectCode(e.target.value)}
              />
            </div>
          )}
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {t('缺陷描述与处置依据', 'Defect Reason')}
          </label>
          <textarea
            className="sf-textarea"
            value={defectReason}
            onChange={(e) => setDefectReason(e.target.value)}
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {t('不良照片留证（受权附件存储）', 'Defect Photo Evidence')}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] sf-hover-fill">
              <Upload className="h-3.5 w-3.5" />
              {t('上传图片', 'Upload Photo')}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) void handlePhotoUpload(f)
                }}
              />
            </label>
            {photoIds.length > 0 ? (
              <span className="text-xs text-[var(--primary-text)]">
                {t(`已附 ${photoIds.length} 张照片`, `${photoIds.length} photo(s) attached`)}
              </span>
            ) : null}
          </div>
        </div>

        <div className="rounded-xl bg-[var(--block-2)] p-3 text-[11px] text-[var(--text-3)]">
          {t(
            '口径提示：返工子批完工合格品会计入末站净完工，但绝不重复计入首过率（FPY），确保直通率真实准确。',
            'Note: Rework completions count toward terminal net good output, never inflating First-Pass Yield (FPY).',
          )}
        </div>
      </div>
    </RightDrawer>
  )
}

/* -------------------------------------------------------------------------- */
/* 7. Red-Ink Reversal Drawer                                                 */
/* -------------------------------------------------------------------------- */
export function ReversalDrawer({
  open,
  report,
  onClose,
  onSaved,
}: {
  open: boolean
  report: ReportRecord | null
  onClose: () => void
  onSaved: () => void
}) {
  const t = useT()
  const snap = useFrozenSnapshot(report, open)
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (open) setReason('')
  }, [open])

  const handleSubmit = async () => {
    if (!snap) return
    if (!reason.trim()) {
      await showToast('warning', t('请填写红冲更正原因', 'Reversal reason is required'))
      return
    }
    const ok = await confirmAction({
      title: t('确认执行红冲', 'Confirm Red-Ink Reversal'),
      content: t(
        `确认红冲报工单 ${snap.reportNo}（合格 ${snap.goodQty} / 待判 ${snap.holdQty} / 报废 ${snap.scrapQty}）？若下游工序已接收该批次数量，服务端将拒绝红冲。`,
        `Reverse report ${snap.reportNo} (Good ${snap.goodQty} / Hold ${snap.holdQty} / Scrap ${snap.scrapQty})? Blocked if downstream already received.`,
      ),
      okType: 'danger',
    })
    if (!ok) return
    setSubmitting(true)
    try {
      await reverseReportApi(snap.id, reason.trim())
      await showToast('success', t('红冲已生效，在制余额已回退', 'Red-ink reversal applied'))
      onSaved()
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      widthClass="md:w-[460px]"
      title={t('错报红冲更正', 'Red-Ink Reversal')}
      subtitle={snap ? `${snap.reportNo} · ${snap.lotNo} · OP${snap.stepSeq}` : undefined}
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 md:h-8 rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
          >
            {t('取消', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleSubmit}
            className="h-10 md:h-8 rounded-lg bg-[var(--danger)] px-4 text-xs font-medium text-white disabled:opacity-50"
          >
            {t('确认红冲', 'Apply Reversal')}
          </button>
        </div>
      }
    >
      {snap ? (
        <div className="space-y-4">
          <div className="rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
            {t(
              '红冲守恒保护：仅当本道留存合格品与待判余额充足时允许红冲；如下游已扫码接收，须先处理下游差额。',
              'Downstream guard: reversal is blocked if good quantities have already been transferred/received downstream.',
            )}
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-[var(--block-2)] p-2.5">
              <div className="text-[11px] text-[var(--text-3)]">{t('红冲合格', 'Good')}</div>
              <div className="mt-0.5 text-base font-bold tabular-nums">-{snap.goodQty}</div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] p-2.5">
              <div className="text-[11px] text-[var(--text-3)]">{t('红冲待判', 'Hold')}</div>
              <div className="mt-0.5 text-base font-bold tabular-nums">-{snap.holdQty}</div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] p-2.5">
              <div className="text-[11px] text-[var(--text-3)]">{t('红冲报废', 'Scrap')}</div>
              <div className="mt-0.5 text-base font-bold tabular-nums">-{snap.scrapQty}</div>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t('红冲原因（写入不可篡改审计）*', 'Reversal Reason *')}
            </label>
            <textarea
              className="sf-textarea"
              placeholder={t('例如：报工数量误多输入 1 位，需红冲后重报', 'Explain why this report is being reversed...')}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
        </div>
      ) : null}
    </RightDrawer>
  )
}
