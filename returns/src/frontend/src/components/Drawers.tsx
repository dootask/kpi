import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  Package,
  Printer,
  RefreshCw,
  Share2,
  ShieldAlert,
  Truck,
  Upload,
  XCircle,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  DisclosureCard,
  DrawerShell,
  StatusPill,
  UserPicker,
} from '@/components/CommonUI'
import {
  adjudicateInspectionApi,
  assignRmaApi,
  cancelRmaApi,
  convertExchangeToRefundApi,
  createRmaApi,
  deliverReplacementApi,
  fetchOrderTemplateCsvApi,
  fetchRmaDetailApi,
  importOrdersCsvApi,
  linkRmaTaskApi,
  previewRefundApi,
  receiveParcelApi,
  recordInspectionApi,
  recordRefundReceiptApi,
  registerParcelApi,
  reopenRmaApi,
  reviewRmaApi,
  savePolicyApi,
  shipReplacementApi,
  updateRmaLogisticsApi,
  uploadFileApi,
} from '@/lib/api'
import {
  confirmAction,
  createDiscrepancyTaskViaHost,
  showToast,
} from '@/lib/dootask'
import {
  dispositionLabel,
  reasonLabel,
  statusLabel,
  statusTone,
  useLocale,
} from '@/lib/i18n'
import { compressAndStripImage } from '@/lib/image-compress'
import {
  formatCents,
  formatShortTime,
  type DepartmentLite,
  type InspectionRecord,
  type OrderRecord,
  type OrderWithLines,
  type RefundPreviewResult,
  type ReturnPolicy,
  type RmaDetailPayload,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

/* ==================== 1. Create RMA Drawer ==================== */

export function CreateRmaDrawer({
  open,
  onClose,
  orders,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  orders: Array<OrderWithLines>
  onCreated: () => void
}) {
  const { locale, t } = useLocale()
  const [selectedOrderId, setSelectedOrderId] = useState('')
  const [requestType, setRequestType] = useState<'return_refund' | 'exchange'>(
    'return_refund',
  )
  const [reasonCode, setReasonCode] = useState('quality_defect')
  const [reasonDetail, setReasonDetail] = useState('')
  const [returnAddress, setReturnAddress] = useState(
    '上海市闵行区申虹路88号 华东退换货总仓 收',
  )
  const [expectedParcels, setExpectedParcels] = useState('1')
  const [exceptionOverride, setExceptionOverride] = useState(false)
  const [exceptionReason, setExceptionReason] = useState('')
  const [internalNotes, setInternalNotes] = useState('')
  const [lineSelections, setLineSelections] = useState<
    Record<string, { qty: number; exchangeVariant: string; serialNo: string }>
  >({})
  const [evidenceUrls, setEvidenceUrls] = useState<Array<string>>([])
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (open && !selectedOrderId && orders.length > 0) {
      setSelectedOrderId(orders[0].order.id)
    }
  }, [open, orders, selectedOrderId])

  const selectedOrder = orders.find((o) => o.order.id === selectedOrderId)

  function toggleLine(lineId: string, eligibleQty: number) {
    setLineSelections((prev) => {
      const next = { ...prev }
      if (next[lineId]) {
        delete next[lineId]
      } else {
        next[lineId] = {
          qty: Math.max(1, Math.min(1, eligibleQty)),
          exchangeVariant: '',
          serialNo: '',
        }
      }
      return next
    })
  }

  async function handleUploadEvidence(files: FileList | null) {
    if (!files || files.length === 0) return
    setUploading(true)
    try {
      const urls: Array<string> = []
      for (const f of Array.from(files)) {
        const compressed = await compressAndStripImage(f)
        const res = await uploadFileApi(compressed)
        urls.push(res.url)
      }
      setEvidenceUrls((prev) => [...prev, ...urls])
      void showToast('success', t('凭证照片已压缩去元数据并上传', 'Evidence photos compressed & uploaded'))
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setUploading(false)
    }
  }

  async function handleSubmit() {
    if (!selectedOrder) return
    const chosen = Object.entries(lineSelections)
      .filter(([, v]) => v.qty > 0)
      .map(([orderLineId, v]) => ({
        orderLineId,
        requestedQty: v.qty,
        remedyType: requestType === 'exchange' ? 'exchange' : 'refund',
        exchangeVariant: v.exchangeVariant,
        serialNo: v.serialNo,
      }))
    if (chosen.length === 0) {
      void showToast('warning', t('请至少勾选 1 个可退换商品行', 'Select at least one order line'))
      return
    }
    if (exceptionOverride && !exceptionReason.trim()) {
      void showToast('warning', t('特批申请必须填写例外理由', 'Exception reason is required'))
      return
    }
    setSubmitting(true)
    try {
      await createRmaApi({
        orderId: selectedOrder.order.id,
        requestType,
        reasonCode,
        reasonDetail,
        returnAddress,
        expectedParcelCount: Math.max(1, Number(expectedParcels) || 1),
        exceptionOverride,
        exceptionReason,
        internalNotes,
        evidenceFiles: evidenceUrls,
        lines: chosen,
      })
      void showToast('success', t('售后申请单已创建并锁定额度', 'RMA created and quota reserved'))
      setLineSelections({})
      setReasonDetail('')
      setExceptionOverride(false)
      setExceptionReason('')
      setInternalNotes('')
      setEvidenceUrls([])
      onCreated()
      onClose()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={t('新建售后申请单', 'Create Return / Exchange RMA')}
      subtitle={t(
        '服务端事务强校验：可申请 = 已履约 − 已结退换 − 有效在途',
        'Server-locked quota: eligible = fulfilled − settled − in-flight',
      )}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
          >
            {t('取消', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white rma-hover-primary disabled:opacity-50"
          >
            <span>{submitting ? t('提交中…', 'Submitting…') : t('提交售后单', 'Create RMA')}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('选择原订单', 'Source Order')}
            </label>
            <AppSelect
              value={selectedOrderId}
              onValueChange={(v) => {
                setSelectedOrderId(v)
                setLineSelections({})
              }}
              options={orders.map((o) => ({
                value: o.order.id,
                label: `${o.order.orderNo} · ${o.order.customerName}`,
              }))}
              placeholder={t('请选择订单', 'Select order')}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('售后类型', 'Request Type')}
            </label>
            <AppSelect
              value={requestType}
              onValueChange={(v) =>
                setRequestType(v as 'return_refund' | 'exchange')
              }
              options={[
                { value: 'return_refund', label: t('退货退款', 'Return & Refund') },
                { value: 'exchange', label: t('换货发新', 'Exchange') },
              ]}
            />
          </div>
        </div>

        {/* Order lines selection with exact quota conservation badges */}
        {selectedOrder ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--text-2)]">
                {t('按行勾选数量与规格', 'Select Order Lines & Qty')}
              </span>
              <span className="text-[var(--text-3)]">
                {t('签收日', 'Delivered')}: {selectedOrder.order.deliveredAt}
              </span>
            </div>
            <div className="divide-y divide-[var(--separator)] overflow-hidden rounded-xl bg-[var(--block-2)]">
              {selectedOrder.lines.map((line) => {
                const sel = lineSelections[line.id]
                const checked = Boolean(sel)
                const disabledLine = line.eligibleQty <= 0
                return (
                  <div key={line.id} className="p-3">
                    <div className="flex items-start gap-2.5">
                      <div className="flex h-5 items-center">
                        <input
                          type="checkbox"
                          disabled={disabledLine}
                          checked={checked}
                          onChange={() => toggleLine(line.id, line.eligibleQty)}
                          className="h-4 w-4 accent-[var(--brand)]"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-medium text-[var(--text)]">
                            {line.itemName}
                            {line.variant ? ` (${line.variant})` : ''}
                          </span>
                          <span className="font-mono text-xs tabular-nums text-[var(--text-2)]">
                            {formatCents(line.netPaidCents)}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)]">
                          <span className="font-mono">{line.sku}</span>
                          <span className="tabular-nums">
                            {t('履约', 'Fulfilled')} {line.fulfilledQty} ·{' '}
                            {t('已结', 'Settled')} {line.settledQty} ·{' '}
                            {t('在途', 'In-flight')} {line.inFlightQty}
                          </span>
                          <StatusPill
                            tone={line.eligibleQty > 0 ? 'primary' : 'neutral'}
                          >
                            {t('可申请', 'Eligible')} {line.eligibleQty}
                          </StatusPill>
                          {line.isGift ? (
                            <StatusPill tone="warning">
                              {t('赠品', 'Gift')}
                            </StatusPill>
                          ) : null}
                        </div>

                        {checked && sel ? (
                          <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <div>
                              <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                                {t('申请数量', 'Qty')} (≤{line.eligibleQty})
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={line.eligibleQty}
                                value={sel.qty}
                                onChange={(e) =>
                                  setLineSelections((prev) => ({
                                    ...prev,
                                    [line.id]: {
                                      ...prev[line.id],
                                      qty: Math.max(1, Number(e.target.value) || 1),
                                    },
                                  }))
                                }
                                className="rma-input tabular-nums"
                              />
                            </div>
                            {requestType === 'exchange' ? (
                              <div>
                                <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                                  {t('换货目标规格', 'Exchange Variant')}
                                </label>
                                <input
                                  value={sel.exchangeVariant}
                                  onChange={(e) =>
                                    setLineSelections((prev) => ({
                                      ...prev,
                                      [line.id]: {
                                        ...prev[line.id],
                                        exchangeVariant: e.target.value,
                                      },
                                    }))
                                  }
                                  placeholder={t('如：炭黑 / L', 'e.g. Black / L')}
                                  className="rma-input"
                                />
                              </div>
                            ) : null}
                            {line.serialRequired ? (
                              <div>
                                <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                                  {t('设备序列号', 'Serial No.')}
                                </label>
                                <input
                                  value={sel.serialNo}
                                  onChange={(e) =>
                                    setLineSelections((prev) => ({
                                      ...prev,
                                      [line.id]: {
                                        ...prev[line.id],
                                        serialNo: e.target.value,
                                      },
                                    }))
                                  }
                                  placeholder="SN..."
                                  className="rma-input font-mono"
                                />
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('退换原因', 'Reason')}
            </label>
            <AppSelect
              value={reasonCode}
              onValueChange={setReasonCode}
              options={[
                'quality_defect',
                'damaged_in_transit',
                'wrong_item',
                'size_mismatch',
                'not_as_described',
                'no_longer_needed',
                'other',
              ].map((code) => ({
                value: code,
                label: reasonLabel(code, locale),
              }))}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('预计寄回包裹数', 'Expected Parcels')}
            </label>
            <input
              type="number"
              min={1}
              max={20}
              value={expectedParcels}
              onChange={(e) => setExpectedParcels(e.target.value)}
              className="rma-input tabular-nums"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {t('问题描述', 'Reason Details')}
          </label>
          <textarea
            value={reasonDetail}
            onChange={(e) => setReasonDetail(e.target.value)}
            placeholder={t('描述商品故障、破损或换货需求…', 'Describe defect, damage, or exchange request…')}
            className="rma-textarea"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {t('退货寄回地址', 'Return Warehouse Address')}
          </label>
          <input
            value={returnAddress}
            onChange={(e) => setReturnAddress(e.target.value)}
            className="rma-input"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {t('凭证照片（自动压缩并剥离 EXIF）', 'Evidence Photos (Auto-compressed & EXIF stripped)')}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] rma-hover-fill">
              <Upload className="h-3.5 w-3.5" />
              <span>{uploading ? t('上传中…', 'Uploading…') : t('上传凭证图片', 'Upload Photo')}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                multiple
                className="hidden"
                onChange={(e) => void handleUploadEvidence(e.target.files)}
              />
            </label>
            <span className="text-xs text-[var(--text-3)]">
              {evidenceUrls.length > 0
                ? t(`已上传 ${evidenceUrls.length} 份凭证`, `${evidenceUrls.length} uploaded`)
                : t('支持 JPG/PNG/WebP/PDF', 'JPG/PNG/WebP/PDF')}
            </span>
          </div>
        </div>

        <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text)]">
            <input
              type="checkbox"
              checked={exceptionOverride}
              onChange={(e) => setExceptionOverride(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>{t('政策例外特批（超期 / 不可退类 / 赠品拆退）', 'Policy Exception Override (Overdue / Non-returnable)')}</span>
          </label>
          {exceptionOverride ? (
            <input
              value={exceptionReason}
              onChange={(e) => setExceptionReason(e.target.value)}
              placeholder={t('必填：特批批准理由（写入审计日志）', 'Required: approval rationale for audit trail')}
              className="rma-input"
            />
          ) : null}
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {t('内部备注（仅工作台可见，严禁对外暴露）', 'Internal Notes (Staff Only)')}
          </label>
          <input
            value={internalNotes}
            onChange={(e) => setInternalNotes(e.target.value)}
            placeholder={t('仅供客服与仓检内部协作查看', 'Visible only to workspace staff')}
            className="rma-input"
          />
        </div>
      </div>
    </DrawerShell>
  )
}

/* ==================== 2. RMA Detail & Operations Drawer ==================== */

export function RmaDetailDrawer({
  open,
  rmaId,
  onClose,
  departments,
  onChanged,
  onOpenPrintLabel,
  onOpenShare,
  onOpenInspect,
  onOpenSettle,
}: {
  open: boolean
  rmaId: string | null
  onClose: () => void
  departments: Array<DepartmentLite>
  onChanged: () => void
  onOpenPrintLabel: (detail: RmaDetailPayload) => void
  onOpenShare: (order: OrderRecord) => void
  onOpenInspect: (detail: RmaDetailPayload) => void
  onOpenSettle: (detail: RmaDetailPayload) => void
}) {
  const { locale, t } = useLocale()
  const [detail, setDetail] = useState<RmaDetailPayload | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  // Editable logistics & assignment fields
  const [carrier, setCarrier] = useState('')
  const [trackingNo, setTrackingNo] = useState('')
  const [expParcels, setExpParcels] = useState('1')
  const [assigneeId, setAssigneeId] = useState(0)
  const [assigneeName, setAssigneeName] = useState('')
  const [deptId, setDeptId] = useState('')
  const [internalNotes, setInternalNotes] = useState('')
  const [rejectReason, setRejectReason] = useState('')
  const [reopenReason, setReopenReason] = useState('')

  const frozenDetail = useFrozenSnapshot(detail, open)

  async function load(id: string) {
    setLoading(true)
    try {
      const d = await fetchRmaDetailApi(id)
      setDetail(d)
      setCarrier(d.rma.carrier || '')
      setTrackingNo(d.rma.trackingNo || '')
      setExpParcels(String(d.rma.expectedParcelCount || 1))
      setAssigneeId(d.rma.assignedToId || 0)
      setAssigneeName(d.rma.assignedToName || '')
      setDeptId(d.rma.warehouseDeptId ? String(d.rma.warehouseDeptId) : '')
      setInternalNotes(d.rma.internalNotes || '')
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (open && rmaId) {
      void load(rmaId)
    }
  }, [open, rmaId])

  const view = open ? detail : frozenDetail

  async function handleReview(decision: 'approve' | 'reject') {
    if (!view) return
    if (decision === 'reject' && !rejectReason.trim()) {
      void showToast('warning', t('请在下方填写驳回原因', 'Please enter a rejection reason'))
      return
    }
    const ok = await confirmAction({
      title:
        decision === 'approve'
          ? t('批准售后申请', 'Approve RMA')
          : t('驳回售后申请', 'Reject RMA'),
      content:
        decision === 'approve'
          ? t(
              `批准 ${view.rma.rmaNo} 并通知客户寄回商品？`,
              `Approve ${view.rma.rmaNo} and move to Awaiting Return?`,
            )
          : t(
              `驳回 ${view.rma.rmaNo} 后将立即释放订单行在途额度。确认驳回？`,
              `Rejecting ${view.rma.rmaNo} immediately releases reserved order quota. Continue?`,
            ),
      okType: decision === 'reject' ? 'danger' : 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      const next = await reviewRmaApi(view.rma.id, {
        decision,
        reason: decision === 'approve' ? '客服审核通过' : rejectReason,
      })
      setDetail(next)
      setRejectReason('')
      onChanged()
      void showToast(
        'success',
        decision === 'approve'
          ? t('已批准售后单', 'RMA approved')
          : t('已驳回并释放额度', 'RMA rejected & quota released'),
      )
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function handleCancel() {
    if (!view) return
    const ok = await confirmAction({
      title: t('撤销售后单', 'Cancel RMA'),
      content: t(
        `确定撤销 ${view.rma.rmaNo}？未结在途额度将立即恢复至原订单行。`,
        `Cancel ${view.rma.rmaNo}? Unused quota will be restored immediately.`,
      ),
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      const next = await cancelRmaApi(view.rma.id, '客服主动撤销')
      setDetail(next)
      onChanged()
      void showToast('success', t('售后单已撤销，额度已恢复', 'RMA cancelled & quota restored'))
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function handleReopen() {
    if (!view) return
    if (!reopenReason.trim()) {
      void showToast('warning', t('重开必须填写理由', 'Reopen reason is required'))
      return
    }
    setBusy(true)
    try {
      const next = await reopenRmaApi(view.rma.id, reopenReason)
      setDetail(next)
      setReopenReason('')
      onChanged()
      void showToast('success', t('已重开售后单并重新锁定额度', 'RMA reopened & quota locked'))
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveLogistics() {
    if (!view) return
    setBusy(true)
    try {
      const next = await updateRmaLogisticsApi(view.rma.id, {
        carrier,
        trackingNo,
        expectedParcelCount: Math.max(1, Number(expParcels) || 1),
      })
      setDetail(next)
      onChanged()
      void showToast('success', t('物流信息已更新', 'Logistics updated'))
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveAssign() {
    if (!view) return
    const dept = departments.find((d) => String(d.id) === deptId)
    setBusy(true)
    try {
      const next = await assignRmaApi(view.rma.id, {
        assignedToId: assigneeId,
        assignedToName: assigneeName,
        warehouseDeptId: dept?.id ?? (Number(deptId) || view.rma.warehouseDeptId || 0),
        warehouseDeptName: dept?.name ?? (view.rma.warehouseDeptName || ''),
        internalNotes,
      })
      setDetail(next)
      onChanged()
      void showToast('success', t('分派与内部备注已保存', 'Assignment & notes saved'))
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateDiscrepancyTask() {
    if (!view) return
    const discLines = view.inspections
      .filter((i) => i.missingQty > 0 || i.wrongItemQty > 0 || i.damagedQty > 0)
      .map(
        (i) =>
          `${i.sku} ${i.itemName}：应收 ${i.expectedQty} / 实收 ${i.actualQty} / 缺件 ${i.missingQty} / 错件 ${i.wrongItemQty} / 破损 ${i.damagedQty}`,
      )
    const created = await createDiscrepancyTaskViaHost({
      rmaNo: view.rma.rmaNo,
      orderNo: view.rma.orderNo,
      discrepancyLines:
        discLines.length > 0
          ? discLines
          : view.lines.map(
              (l) =>
                `${l.sku} ${l.itemName}：申请 ${l.requestedQty} / 实收 ${l.receivedQty} / 通过 ${l.passedQty}`,
            ),
      quarantineBin: view.inspections.find((i) => i.quarantineBin)?.quarantineBin,
      ownerIds: view.rma.assignedToId ? [view.rma.assignedToId] : undefined,
    })
    if (!created) return
    try {
      const next = await linkRmaTaskApi(
        view.rma.id,
        created.taskId,
        created.taskTitle,
      )
      setDetail(next)
      onChanged()
      void showToast('success', t('已关联协同任务（不含客户地址）', 'Follow-up task linked'))
    } catch (err) {
      void showToast('error', String((err as Error).message))
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={view ? `${view.rma.rmaNo}` : t('售后单详情', 'RMA Detail')}
      subtitle={
        view
          ? `${view.rma.orderNo} · ${view.rma.customerName}`
          : undefined
      }
      widthClass="md:w-[660px]"
      footer={
        view ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenPrintLabel(view)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] rma-hover-fill"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>{t('打印退货签', 'Print Label')}</span>
              </button>
              {view.order ? (
                <button
                  type="button"
                  onClick={() => onOpenShare(view.order!)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] rma-hover-fill"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>{t('客户门户', 'Portal')}</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void handleCreateDiscrepancyTask()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] rma-hover-fill"
              >
                <ClipboardCheck className="h-3.5 w-3.5" />
                <span>{t('转任务', 'To Task')}</span>
              </button>
            </div>
            <div className="flex items-center gap-2">
              {view.rma.status !== 'completed' &&
              view.rma.status !== 'cancelled' &&
              view.rma.status !== 'rejected' ? (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenInspect(view)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--info-soft)] px-3 text-xs font-medium text-[var(--info-text)]"
                  >
                    <Package className="h-3.5 w-3.5" />
                    <span>{t('收货验货', 'Receive / Inspect')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenSettle(view)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white rma-hover-primary"
                  >
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                    <span>{t('退款 / 换发', 'Refund / Exchange')}</span>
                  </button>
                </>
              ) : null}
            </div>
          </div>
        ) : null
      }
    >
      {loading && !view ? (
        <div className="space-y-3 py-4">
          <div className="h-16 animate-pulse rounded-xl bg-[var(--fill)]" />
          <div className="h-32 animate-pulse rounded-xl bg-[var(--fill)]" />
        </div>
      ) : view ? (
        <div className="space-y-5">
          {/* Status summary banner */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-4 py-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill tone={statusTone(view.rma.status)}>
                  {statusLabel(view.rma.status, locale)}
                </StatusPill>
                <StatusPill tone="neutral">
                  {view.rma.requestType === 'exchange'
                    ? t('换货', 'Exchange')
                    : t('退货退款', 'Return & Refund')}
                </StatusPill>
                <StatusPill tone="info">
                  {t('包裹', 'Parcels')} {view.rma.receivedParcelCount}/
                  {view.rma.expectedParcelCount}
                </StatusPill>
              </div>
              <p className="text-xs text-[var(--text-2)]">
                {reasonLabel(view.rma.reasonCode, locale)}
                {view.rma.reasonDetail ? ` · ${view.rma.reasonDetail}` : ''}
              </p>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-[var(--text-3)]">
                {t('已退 / 净额上限', 'Refunded / Cap')}
              </div>
              <div className="font-mono text-sm font-semibold tabular-nums text-[var(--text)]">
                {formatCents(view.rma.totalRefundedCents)} /{' '}
                {formatCents(view.rma.totalRefundCapCents)}
              </div>
            </div>
          </div>

          {/* Pending Review Actions */}
          {view.rma.status === 'pending_review' ? (
            <div className="space-y-2.5 rounded-xl bg-[var(--warning-soft)] p-3.5">
              <div className="text-xs font-semibold text-[var(--warning-text)]">
                {t('待客服批审', 'Awaiting Support Review')}
              </div>
              <input
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder={t('如需驳回，请填写驳回原因…', 'Enter rejection reason if rejecting…')}
                className="rma-input bg-[var(--block)]"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleReview('approve')}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white rma-hover-primary"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{t('批准寄回', 'Approve')}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleReview('reject')}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3.5 text-xs font-medium text-[var(--danger-text)]"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  <span>{t('驳回并释放额度', 'Reject & Release Quota')}</span>
                </button>
              </div>
            </div>
          ) : null}

          {/* Reopen rejected/cancelled RMA */}
          {view.rma.status === 'rejected' || view.rma.status === 'cancelled' ? (
            <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="text-xs font-medium text-[var(--text)]">
                {t('超期/撤销重开（重新校验原订单行剩余额度）', 'Reopen RMA (Re-checks Remaining Quota)')}
              </div>
              <div className="flex items-center gap-2">
                <input
                  value={reopenReason}
                  onChange={(e) => setReopenReason(e.target.value)}
                  placeholder={t('填写重开批准理由…', 'Enter reopen rationale…')}
                  className="rma-input flex-1"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleReopen()}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{t('重开', 'Reopen')}</span>
                </button>
              </div>
            </div>
          ) : null}

          {/* RMA Lines Table */}
          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-[var(--text-2)]">
              {t('退换商品明细行', 'RMA Item Lines')}
            </h4>
            <div className="divide-y divide-[var(--separator)] overflow-hidden rounded-xl bg-[var(--block-2)]">
              {view.lines.map((l) => (
                <div key={l.id} className="space-y-1 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-medium text-[var(--text)]">
                      {l.itemName}{' '}
                      <span className="font-mono text-[11px] text-[var(--text-3)]">
                        {l.sku}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <StatusPill
                        tone={l.remedyType === 'exchange' ? 'info' : 'primary'}
                      >
                        {l.remedyType === 'exchange'
                          ? t('换货', 'Exchange')
                          : t('退款', 'Refund')}
                      </StatusPill>
                      {l.remedyLockedMode !== 'none' ? (
                        <StatusPill tone="warning">
                          {t('唯一锁定', 'Locked')}: {l.remedyLockedMode}
                        </StatusPill>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-2)] tabular-nums">
                    <span>
                      {t('申请', 'Req')} {l.requestedQty}
                    </span>
                    <span>
                      {t('实收', 'Recv')} {l.receivedQty}
                    </span>
                    <span>
                      {t('已验', 'Insp')} {l.inspectedQty}
                    </span>
                    <span>
                      {t('通过', 'Pass')} {l.passedQty}
                    </span>
                    <span>
                      {t('去向', 'Disp')}: {dispositionLabel(l.disposition, locale)}
                    </span>
                    <span>
                      {t('退款上限', 'Cap')}: {formatCents(l.allocatedRefundCapCents)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Logistics & Parcels */}
          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-[var(--text-2)]">
              {t('寄回物流与包裹', 'Return Logistics & Parcels')}
            </h4>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <input
                value={carrier}
                onChange={(e) => setCarrier(e.target.value)}
                placeholder={t('承运商', 'Carrier')}
                className="rma-input"
              />
              <input
                value={trackingNo}
                onChange={(e) => setTrackingNo(e.target.value)}
                placeholder={t('运单号', 'Tracking #')}
                className="rma-input sm:col-span-2 font-mono"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveLogistics()}
                className="inline-flex h-10 md:h-8 items-center justify-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
              >
                <Truck className="h-3.5 w-3.5" />
                <span>{t('保存物流', 'Save')}</span>
              </button>
            </div>
            {view.parcels.length > 0 ? (
              <div className="space-y-1.5">
                {view.parcels.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--block-2)] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-medium">{p.parcelNo}</span>{' '}
                      <span className="text-[var(--text-2)]">
                        {p.carrier} {p.trackingNo || t('待填单号', 'No tracking')}
                      </span>
                    </div>
                    <StatusPill
                      tone={
                        p.stagingStatus === 'inspected'
                          ? 'primary'
                          : p.stagingStatus === 'received'
                            ? 'info'
                            : 'warning'
                      }
                    >
                      {p.stagingStatus}
                    </StatusPill>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          {/* Support Assignee & Warehouse Dept */}
          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-[var(--text-2)]">
              {t('客服分派、仓点与内部备注', 'Assignee, Warehouse & Internal Notes')}
            </h4>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <UserPicker
                userid={assigneeId}
                name={assigneeName}
                placeholder={t('分派处理客服', 'Assign support agent')}
                onChange={(u) => {
                  setAssigneeId(u.userid)
                  setAssigneeName(u.name)
                }}
              />
              {departments.length > 0 ? (
                <AppSelect
                  value={deptId}
                  onValueChange={setDeptId}
                  placeholder={t('选择收货仓点部门', 'Warehouse department')}
                  options={departments.map((d) => ({
                    value: String(d.id),
                    label: d.name,
                  }))}
                />
              ) : (
                <input
                  readOnly
                  value={view.rma.warehouseDeptName || t('默认退换货仓', 'Default Warehouse')}
                  className="rma-input opacity-75"
                />
              )}
            </div>
            <div className="flex items-center gap-2">
              <input
                value={internalNotes}
                onChange={(e) => setInternalNotes(e.target.value)}
                placeholder={t('内部协作备注（客户门户不可见）', 'Internal notes (hidden from customer)')}
                className="rma-input flex-1"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveAssign()}
                className="inline-flex h-10 md:h-8 shrink-0 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
              >
                {t('保存', 'Save')}
              </button>
            </div>
            {view.rma.linkedTaskId ? (
              <div className="text-xs text-[var(--primary-text)]">
                {t('已关联协同任务', 'Linked Task')}: #{view.rma.linkedTaskId}{' '}
                {view.rma.linkedTaskTitle}
              </div>
            ) : null}
          </div>

          {/* Cancel RMA */}
          {view.rma.status !== 'completed' &&
          view.rma.status !== 'cancelled' &&
          view.rma.status !== 'rejected' &&
          view.rma.totalRefundedCents === 0 ? (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCancel()}
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
              >
                <XCircle className="h-3.5 w-3.5" />
                <span>{t('撤销此售后单（释放额度）', 'Cancel RMA (Release Quota)')}</span>
              </button>
            </div>
          ) : null}

          {/* Audit Timeline Disclosure */}
          <DisclosureCard
            title={t(
              `操作审计时间线 (${view.timeline.length})`,
              `Audit Timeline (${view.timeline.length})`,
            )}
            defaultOpen
          >
            <div className="space-y-2">
              {view.timeline.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-start justify-between gap-3 border-b border-[var(--separator)] pb-2 last:border-none last:pb-0"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--text)]">
                      {ev.action}{' '}
                      {ev.afterState ? (
                        <span className="text-[var(--text-3)]">
                          → {ev.afterState}
                        </span>
                      ) : null}
                    </div>
                    {ev.reason ? (
                      <div className="mt-0.5 text-[var(--text-2)]">
                        {ev.reason}
                      </div>
                    ) : null}
                  </div>
                  <div className="shrink-0 text-right text-[11px] text-[var(--text-3)] tabular-nums">
                    <div>{ev.actorName || '系统'}</div>
                    <div>{formatShortTime(ev.createdAt)}</div>
                  </div>
                </div>
              ))}
            </div>
          </DisclosureCard>
        </div>
      ) : null}
    </DrawerShell>
  )
}

/* ==================== 3. Warehouse Receive & Blind Inspection Drawer ==================== */

export function ReceiveInspectDrawer({
  open,
  detail,
  onClose,
  onCompleted,
}: {
  open: boolean
  detail: RmaDetailPayload | null
  onClose: () => void
  onCompleted: () => void
}) {
  const { locale, t } = useLocale()
  const frozen = useFrozenSnapshot(detail, open)
  const view = open ? detail : frozen

  const [selectedLineId, setSelectedLineId] = useState('')
  const [selectedParcelId, setSelectedParcelId] = useState('')
  const [actualQty, setActualQty] = useState('1')
  const [passedQty, setPassedQty] = useState('1')
  const [missingQty, setMissingQty] = useState('0')
  const [wrongItemQty, setWrongItemQty] = useState('0')
  const [damagedQty, setDamagedQty] = useState('0')
  const [quarantineBin, setQuarantineBin] = useState('')
  const [conditionGrade, setConditionGrade] = useState('good')
  const [disposition, setDisposition] = useState('restock')
  const [rejectProofNote, setRejectProofNote] = useState('')
  const [notes, setNotes] = useState('')
  const [newParcelCarrier, setNewParcelCarrier] = useState('')
  const [newParcelTracking, setNewParcelTracking] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open && detail) {
      const firstLine = detail.lines[0]
      if (firstLine) {
        setSelectedLineId(firstLine.id)
        const rem = Math.max(1, firstLine.requestedQty - firstLine.inspectedQty)
        setActualQty(String(rem))
        setPassedQty(String(rem))
      }
      const pendingParcel = detail.parcels.find(
        (p) => p.stagingStatus !== 'inspected',
      )
      setSelectedParcelId(pendingParcel?.id ?? '')
      setMissingQty('0')
      setWrongItemQty('0')
      setDamagedQty('0')
      setQuarantineBin('')
      setConditionGrade('good')
      setDisposition('restock')
      setRejectProofNote('')
      setNotes('')
    }
  }, [open, detail])

  async function handleQuickReceiveParcel(parcelId: string) {
    setBusy(true)
    try {
      await receiveParcelApi(parcelId, { receivedQty: 1 })
      void showToast('success', t('包裹扫码收货成功', 'Parcel scanned & received'))
      onCompleted()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function handleRegisterParcel() {
    if (!view || !newParcelTracking.trim()) {
      void showToast('warning', t('请输入新增包裹运单号', 'Enter tracking number'))
      return
    }
    setBusy(true)
    try {
      await registerParcelApi({
        rmaId: view.rma.id,
        carrier: newParcelCarrier || '顺丰速运',
        trackingNo: newParcelTracking.trim(),
        expectedQty: 1,
      })
      setNewParcelTracking('')
      void showToast('success', t('已登记补充包裹', 'Additional parcel registered'))
      onCompleted()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function handleSubmitInspection() {
    if (!view || !selectedLineId) return
    setBusy(true)
    try {
      await recordInspectionApi({
        rmaLineId: selectedLineId,
        parcelId: selectedParcelId,
        actualQty: Number(actualQty) || 0,
        passedQty: Number(passedQty) || 0,
        missingQty: Number(missingQty) || 0,
        wrongItemQty: Number(wrongItemQty) || 0,
        damagedQty: Number(damagedQty) || 0,
        quarantineBin,
        conditionGrade,
        disposition,
        rejectProofNote,
        notes,
      })
      void showToast('success', t('盲录验货已保存', 'Blind-count inspection recorded'))
      onCompleted()
      onClose()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  const activeLine = view?.lines.find((l) => l.id === selectedLineId)
  const expectedBatch = activeLine
    ? Math.max(0, activeLine.requestedQty - activeLine.inspectedQty)
    : 0
  const variance = (Number(actualQty) || 0) - expectedBatch

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={t('仓库收货与盲录验货', 'Warehouse Receiving & Blind Inspection')}
      subtitle={
        view
          ? `${view.rma.rmaNo} · ${t('包裹', 'Parcels')} ${view.rma.receivedParcelCount}/${view.rma.expectedParcelCount}`
          : undefined
      }
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
          >
            {t('关闭', 'Close')}
          </button>
          <button
            type="button"
            disabled={busy || !selectedLineId}
            onClick={() => void handleSubmitInspection()}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white rma-hover-primary disabled:opacity-50"
          >
            {t('提交验货结果', 'Submit Inspection')}
          </button>
        </>
      }
    >
      {view ? (
        <div className="space-y-4">
          {/* Multi-parcel status list */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[var(--text-2)]">
              {t('1. 多包裹签收确认', '1. Multi-Parcel Receiving')}
            </div>
            <div className="space-y-1.5">
              {view.parcels.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-mono font-medium">{p.parcelNo}</div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {p.carrier} {p.trackingNo || '—'}
                    </div>
                  </div>
                  {p.stagingStatus === 'registered' ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleQuickReceiveParcel(p.id)}
                      className="inline-flex h-7 items-center rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white"
                    >
                      {t('扫码签收', 'Scan Receive')}
                    </button>
                  ) : (
                    <StatusPill tone="primary">{p.stagingStatus}</StatusPill>
                  )}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                value={newParcelCarrier}
                onChange={(e) => setNewParcelCarrier(e.target.value)}
                placeholder={t('补充承运商', 'Carrier')}
                className="rma-input"
              />
              <input
                value={newParcelTracking}
                onChange={(e) => setNewParcelTracking(e.target.value)}
                placeholder={t('补充包裹运单号', 'Additional Tracking #')}
                className="rma-input font-mono"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRegisterParcel()}
                className="inline-flex h-10 md:h-8 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
              >
                {t('+ 登记多包裹', '+ Add Parcel')}
              </button>
            </div>
          </div>

          {/* Blind-count Inspection Form */}
          <div className="space-y-3 border-t border-[var(--separator)] pt-4">
            <div className="text-xs font-semibold text-[var(--text-2)]">
              {t('2. 盲录实收与质检去向', '2. Blind Count & Disposition')}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs text-[var(--text-2)]">
                  {t('验货商品行', 'RMA Line')}
                </label>
                <AppSelect
                  value={selectedLineId}
                  onValueChange={setSelectedLineId}
                  options={view.lines.map((l) => ({
                    value: l.id,
                    label: `${l.sku} · ${l.itemName} (${l.inspectedQty}/${l.requestedQty})`,
                  }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-[var(--text-2)]">
                  {t('关联包裹（可选）', 'Parcel (Optional)')}
                </label>
                <AppSelect
                  value={selectedParcelId}
                  onValueChange={setSelectedParcelId}
                  options={[
                    { value: '', label: t('不指定包裹', 'None') },
                    ...view.parcels.map((p) => ({
                      value: p.id,
                      label: `${p.parcelNo} (${p.stagingStatus})`,
                    })),
                  ]}
                />
              </div>
            </div>

            {/* Expected vs Actual Highlight */}
            <div className="grid grid-cols-3 gap-2 rounded-xl bg-[var(--block-2)] p-3 text-center tabular-nums">
              <div>
                <div className="text-[11px] text-[var(--text-3)]">
                  {t('应收待验', 'Expected')}
                </div>
                <div className="mt-0.5 text-lg font-bold text-[var(--text)]">
                  {expectedBatch}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-3)]">
                  {t('盲录实收', 'Actual')}
                </div>
                <div className="mt-0.5 text-lg font-bold text-[var(--info-text)]">
                  {Number(actualQty) || 0}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-3)]">
                  {t('收货差异', 'Variance')}
                </div>
                <div
                  className={`mt-0.5 text-lg font-bold ${
                    variance === 0
                      ? 'text-[var(--primary-text)]'
                      : 'text-[var(--danger-text)]'
                  }`}
                >
                  {variance > 0 ? `+${variance}` : variance}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                  {t('实收数', 'Actual')}
                </label>
                <input
                  type="number"
                  min={0}
                  value={actualQty}
                  onChange={(e) => setActualQty(e.target.value)}
                  className="rma-input tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                  {t('验收通过', 'Passed')}
                </label>
                <input
                  type="number"
                  min={0}
                  value={passedQty}
                  onChange={(e) => setPassedQty(e.target.value)}
                  className="rma-input tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                  {t('缺件数', 'Missing')}
                </label>
                <input
                  type="number"
                  min={0}
                  value={missingQty}
                  onChange={(e) => setMissingQty(e.target.value)}
                  className="rma-input tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                  {t('错件数', 'Wrong')}
                </label>
                <input
                  type="number"
                  min={0}
                  value={wrongItemQty}
                  onChange={(e) => setWrongItemQty(e.target.value)}
                  className="rma-input tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                  {t('破损数', 'Damaged')}
                </label>
                <input
                  type="number"
                  min={0}
                  value={damagedQty}
                  onChange={(e) => setDamagedQty(e.target.value)}
                  className="rma-input tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label className="text-xs text-[var(--text-2)]">
                  {t('商品成色', 'Condition')}
                </label>
                <AppSelect
                  value={conditionGrade}
                  onValueChange={setConditionGrade}
                  options={[
                    { value: 'good', label: t('完好良品', 'Good') },
                    { value: 'refurbishable', label: t('轻微瑕疵可翻新', 'Refurbishable') },
                    { value: 'damaged', label: t('破损/故障', 'Damaged') },
                    { value: 'wrong_item', label: t('错件隔离', 'Wrong Item') },
                    { value: 'missing', label: t('空包/缺件', 'Missing') },
                  ]}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-[var(--text-2)]">
                  {t('处置去向', 'Disposition')}
                </label>
                <AppSelect
                  value={disposition}
                  onValueChange={setDisposition}
                  options={[
                    'restock',
                    'refurbish',
                    'scrap',
                    'reject_return',
                  ].map((d) => ({
                    value: d,
                    label: dispositionLabel(d, locale),
                  }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-[var(--text-2)]">
                  {t('隔离仓位', 'Quarantine Bin')}
                </label>
                <input
                  value={quarantineBin}
                  onChange={(e) => setQuarantineBin(e.target.value)}
                  placeholder="Q-A01"
                  className="rma-input font-mono"
                />
              </div>
            </div>

            {disposition === 'reject_return' ? (
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--danger-text)]">
                  {t('拒收退回证明（必填）', 'Reject Return Proof (Required)')}
                </label>
                <input
                  value={rejectProofNote}
                  onChange={(e) => setRejectProofNote(e.target.value)}
                  placeholder={t('填写开箱视频编号或拒收事实依据…', 'Enter unboxing video ref or proof note…')}
                  className="rma-input"
                />
              </div>
            ) : null}

            <div className="space-y-1">
              <label className="text-xs text-[var(--text-2)]">
                {t('验货备注', 'Inspection Notes')}
              </label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="rma-textarea"
                placeholder={t('记录序列号核对结果、配件完整度等…', 'Serial check, accessories completeness…')}
              />
            </div>
          </div>
        </div>
      ) : null}
    </DrawerShell>
  )
}

/* ==================== 4. QC Discrepancy Adjudication Drawer ==================== */

export function QcAdjudicateDrawer({
  open,
  inspection,
  onClose,
  onCompleted,
}: {
  open: boolean
  inspection: InspectionRecord | null
  onClose: () => void
  onCompleted: () => void
}) {
  const { locale, t } = useLocale()
  const frozen = useFrozenSnapshot(inspection, open)
  const view = open ? inspection : frozen
  const [approvedPassed, setApprovedPassed] = useState('0')
  const [disposition, setDisposition] = useState('restock')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open && inspection) {
      setApprovedPassed(String(inspection.passedQty))
      setDisposition(inspection.disposition || 'restock')
      setNote('')
    }
  }, [open, inspection])

  async function handleSubmit() {
    if (!view) return
    if (!note.trim()) {
      void showToast('warning', t('请填写质控裁决说明', 'Decision note is required'))
      return
    }
    setBusy(true)
    try {
      await adjudicateInspectionApi(view.id, {
        approvedPassedQty: Math.max(0, Number(approvedPassed) || 0),
        disposition,
        decisionNote: note,
      })
      void showToast('success', t('质控差异裁决已生效', 'QC adjudication applied'))
      onCompleted()
      onClose()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={t('质控差异裁决', 'QC Discrepancy Adjudication')}
      subtitle={view ? `${view.rmaNo} · ${view.sku} ${view.itemName}` : undefined}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
          >
            {t('取消', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSubmit()}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white rma-hover-primary"
          >
            {t('确认裁决', 'Confirm Decision')}
          </button>
        </>
      }
    >
      {view ? (
        <div className="space-y-4">
          <div className="grid grid-cols-4 gap-2 rounded-xl bg-[var(--block-2)] p-3 text-center text-xs tabular-nums">
            <div>
              <div className="text-[var(--text-3)]">{t('应收', 'Exp')}</div>
              <div className="mt-0.5 font-semibold">{view.expectedQty}</div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">{t('实收', 'Act')}</div>
              <div className="mt-0.5 font-semibold">{view.actualQty}</div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">{t('缺件', 'Miss')}</div>
              <div className="mt-0.5 font-semibold text-[var(--danger-text)]">
                {view.missingQty}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">{t('错件', 'Wrong')}</div>
              <div className="mt-0.5 font-semibold text-[var(--warning-text)]">
                {view.wrongItemQty}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('最终核准通过数量', 'Approved Passed Qty')}
              </label>
              <input
                type="number"
                min={0}
                max={view.expectedQty}
                value={approvedPassed}
                onChange={(e) => setApprovedPassed(e.target.value)}
                className="rma-input tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('最终处置去向', 'Final Disposition')}
              </label>
              <AppSelect
                value={disposition}
                onValueChange={setDisposition}
                options={['restock', 'refurbish', 'scrap', 'reject_return'].map(
                  (d) => ({ value: d, label: dispositionLabel(d, locale) }),
                )}
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('裁决依据说明（必填）', 'Adjudication Rationale (Required)')}
            </label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('说明责任判定、客户沟通结果及后续退款/拒收方案…', 'Document liability, customer agreement, and next steps…')}
              className="rma-textarea"
            />
          </div>
        </div>
      ) : null}
    </DrawerShell>
  )
}

/* ==================== 5. Refund & Replacement Settlement Drawer ==================== */

export function SettlementDrawer({
  open,
  detail,
  onClose,
  onCompleted,
}: {
  open: boolean
  detail: RmaDetailPayload | null
  onClose: () => void
  onCompleted: () => void
}) {
  const { t } = useLocale()
  const frozen = useFrozenSnapshot(detail, open)
  const view = open ? detail : frozen

  const [preview, setPreview] = useState<RefundPreviewResult | null>(null)
  const [scope, setScope] = useState<'inspected_only' | 'full'>('inspected_only')
  const [receiptNo, setReceiptNo] = useState('')
  const [channel, setChannel] = useState('original_payment')
  const [itemYuan, setItemYuan] = useState('0.00')
  const [shipYuan, setShipYuan] = useState('0.00')
  const [refundNote, setRefundNote] = useState('')

  // Exchange dispatch fields
  const [repCarrier, setRepCarrier] = useState('顺丰速运')
  const [repTracking, setRepTracking] = useState('')
  const [repDeliveryRef, setRepDeliveryRef] = useState('')
  const [oosReason, setOosReason] = useState('换新目标规格全仓缺货，经客户确认转为退款')
  const [busy, setBusy] = useState(false)

  async function refreshPreview(
    rmaId: string,
    sc: 'inspected_only' | 'full',
  ) {
    try {
      const p = await previewRefundApi({
        rmaId,
        scope: sc,
        includeShipping: true,
      })
      setPreview(p)
      setItemYuan((p.itemRefundCents / 100).toFixed(2))
      setShipYuan('0.00')
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (open && detail) {
      const initScope = detail.refundPreview.canFullRefund
        ? 'full'
        : 'inspected_only'
      setScope(initScope)
      setPreview(detail.refundPreview)
      setItemYuan((detail.refundPreview.itemRefundCents / 100).toFixed(2))
      setShipYuan('0.00')
      setReceiptNo('')
      setRefundNote('')
      setRepTracking('')
      void refreshPreview(detail.rma.id, initScope)
    }
  }, [open, detail])

  function yuanStrToCents(s: string): number {
    const n = Number(s)
    if (!Number.isFinite(n) || n <= 0) return 0
    return Math.round(n * 100)
  }

  async function handleRecordRefund() {
    if (!view) return
    if (!receiptNo.trim()) {
      void showToast('warning', t('请填写唯一退款回执号', 'Unique refund receipt # is required'))
      return
    }
    const itemCents = yuanStrToCents(itemYuan)
    const shipCents = yuanStrToCents(shipYuan)
    const ok = await confirmAction({
      title: t('确认登记人工退款回执', 'Confirm Refund Receipt'),
      content: t(
        `确认为 ${view.rma.rmaNo} 登记人工退款回执 ${receiptNo.trim()}（合计 ${formatCents(itemCents + shipCents)}）？同回执号全局唯一，登记后锁定该行不可再换发。`,
        `Record manual refund receipt ${receiptNo.trim()} totaling ${formatCents(itemCents + shipCents)} for ${view.rma.rmaNo}?`,
      ),
    })
    if (!ok) return
    setBusy(true)
    try {
      await recordRefundReceiptApi({
        rmaId: view.rma.id,
        scope,
        receiptNo: receiptNo.trim(),
        channel,
        itemAmountCents: itemCents,
        shippingAmountCents: shipCents,
        note: refundNote,
      })
      void showToast('success', t('退款回执已登记并防重落账', 'Refund receipt recorded'))
      onCompleted()
      onClose()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function handleConvertOos(lineId: string) {
    if (!oosReason.trim()) {
      void showToast('warning', t('请填写缺货转退款原因', 'Conversion reason is required'))
      return
    }
    const ok = await confirmAction({
      title: t('换货缺货转为退款', 'Convert Out-of-Stock Exchange to Refund'),
      content: t(
        '转换后将自动作废未发运的换货单并锁定唯一退款处置，严禁再发起换货发运（杜绝双赔）。确认转换？',
        'This cancels pending replacement shipment and locks this line to refund-only to prevent double compensation. Continue?',
      ),
      okType: 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      await convertExchangeToRefundApi(lineId, oosReason.trim())
      void showToast('success', t('已安全转为退款方案并锁定防双赔', 'Converted to refund-only'))
      onCompleted()
      if (view) await refreshPreview(view.rma.id, scope)
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function handleShipReplacement(lineId: string) {
    if (!repTracking.trim()) {
      void showToast('warning', t('请填写换新发运单号', 'Replacement tracking # is required'))
      return
    }
    setBusy(true)
    try {
      await shipReplacementApi({
        rmaLineId: lineId,
        carrier: repCarrier || '顺丰速运',
        trackingNo: repTracking.trim(),
        deliveryRef: repDeliveryRef.trim(),
      })
      void showToast('success', t('换新包裹已发运并锁定防双赔', 'Replacement shipped & locked'))
      onCompleted()
      onClose()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function handleDeliverReplacement(repId: string) {
    setBusy(true)
    try {
      await deliverReplacementApi(repId)
      void showToast('success', t('已确认换新签收并结案', 'Replacement delivered & settled'))
      onCompleted()
      onClose()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  const exchangeLines =
    view?.lines.filter((l) => l.remedyType === 'exchange') ?? []

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={t('退款记证与换新发运', 'Refund Receipt & Replacement Dispatch')}
      subtitle={view ? `${view.rma.rmaNo} · ${view.rma.orderNo}` : undefined}
      widthClass="md:w-[620px]"
    >
      {view && preview ? (
        <div className="space-y-5">
          {/* Multi-parcel gate warning */}
          {!preview.canFullRefund ? (
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--warning-soft)] p-3.5 text-xs text-[var(--warning-text)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold">
                  {t('整单退款已被服务端保护拦截', 'Full Refund Protected / Blocked')}
                </div>
                <p className="mt-0.5 leading-relaxed">
                  {preview.fullRefundBlockReason}
                </p>
              </div>
            </div>
          ) : null}

          {/* Exchange lines: Ship OR Convert OOS to Refund */}
          {exchangeLines.length > 0 ? (
            <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text)]">
                  {t('换货处置区（唯一处置锁防双赔）', 'Exchange Remedy (No Double-Remedy Lock)')}
                </span>
                <StatusPill tone="info">{t('换货', 'Exchange')}</StatusPill>
              </div>
              {exchangeLines.map((line) => (
                <div key={line.id} className="space-y-2.5 border-t border-[var(--separator)] pt-2.5 first:border-none first:pt-0">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">
                      {line.itemName} → {line.exchangeVariant || line.variant}
                    </span>
                    <span className="font-mono text-[var(--text-3)]">
                      {t('通过', 'Passed')} {line.passedQty}/{line.requestedQty}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      value={repCarrier}
                      onChange={(e) => setRepCarrier(e.target.value)}
                      placeholder={t('承运商', 'Carrier')}
                      className="rma-input bg-[var(--block)]"
                    />
                    <input
                      value={repTracking}
                      onChange={(e) => setRepTracking(e.target.value)}
                      placeholder={t('换新运单号', 'New Tracking #')}
                      className="rma-input bg-[var(--block)] font-mono"
                    />
                    <input
                      value={repDeliveryRef}
                      onChange={(e) => setRepDeliveryRef(e.target.value)}
                      placeholder={t('配送单引用（可选）', 'Delivery Ref')}
                      className="rma-input bg-[var(--block)] font-mono"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={busy || line.remedyLockedMode === 'refund'}
                      onClick={() => void handleShipReplacement(line.id)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white rma-hover-primary disabled:opacity-50"
                    >
                      <Truck className="h-3.5 w-3.5" />
                      <span>{t('安排换新发运', 'Ship Replacement')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy || line.remedyLockedMode === 'exchange'}
                      onClick={() => void handleConvertOos(line.id)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)] disabled:opacity-50"
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      <span>{t('缺货转退款（锁防双赔）', 'OOS → Convert to Refund')}</span>
                    </button>
                  </div>
                  <input
                    value={oosReason}
                    onChange={(e) => setOosReason(e.target.value)}
                    placeholder={t('缺货转退款原因说明', 'Out-of-stock conversion rationale')}
                    className="rma-input bg-[var(--block)] text-xs"
                  />
                </div>
              ))}
            </div>
          ) : null}

          {/* Existing shipped replacements deliver confirmation */}
          {view.replacements.filter((r) => r.status === 'shipped').length > 0 ? (
            <div className="space-y-2">
              {view.replacements
                .filter((r) => r.status === 'shipped')
                .map((rep) => (
                  <div
                    key={rep.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[var(--info-soft)] px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <span className="font-medium text-[var(--info-text)]">
                        {rep.carrier} {rep.trackingNo}
                      </span>{' '}
                      <span className="text-[var(--text-2)]">
                        ({rep.replacementSku} {rep.replacementVariant})
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeliverReplacement(rep.id)}
                      className="inline-flex h-7 items-center rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white"
                    >
                      {t('确认签收结案', 'Mark Delivered')}
                    </button>
                  </div>
                ))}
            </div>
          ) : null}

          {/* Manual Refund Receipt Recording */}
          <div className="space-y-3 border-t border-[var(--separator)] pt-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text)]">
                {t('人工退款回执记证（默认不直连支付退钱）', 'Manual Refund Receipt Recording')}
              </span>
              <span className="font-mono text-xs tabular-nums text-[var(--primary-text)]">
                {t('当前可退上限', 'Refundable Cap')}:{' '}
                {formatCents(preview.itemRefundCents)}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs text-[var(--text-2)]">
                  {t('退款范围', 'Refund Scope')}
                </label>
                <AppSelect
                  value={scope}
                  onValueChange={(v) => {
                    const next = v as 'inspected_only' | 'full'
                    setScope(next)
                    void refreshPreview(view.rma.id, next)
                  }}
                  options={[
                    {
                      value: 'inspected_only',
                      label: t('按已验实收行部分退款', 'Inspected Passed Lines Only'),
                    },
                    {
                      value: 'full',
                      label: preview.canFullRefund
                        ? t('整单退款结案', 'Full RMA Refund')
                        : t('整单退款（未全收全验，将拦截）', 'Full RMA (Blocked)'),
                    },
                  ]}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-[var(--text-2)]">
                  {t('退款渠道', 'Channel')}
                </label>
                <AppSelect
                  value={channel}
                  onValueChange={setChannel}
                  options={[
                    { value: 'original_payment', label: t('原路退回', 'Original Payment') },
                    { value: 'bank_transfer', label: t('对公/银行转账', 'Bank Transfer') },
                    { value: 'store_credit', label: t('余额/储值退回', 'Store Credit') },
                    { value: 'manual', label: t('人工财务核销', 'Manual Finance') },
                  ]}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('退款回执号（全局唯一）', 'Receipt # (Unique)')}
                </label>
                <input
                  value={receiptNo}
                  onChange={(e) => setReceiptNo(e.target.value)}
                  placeholder="RF-202612-0001"
                  className="rma-input font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-[var(--text-2)]">
                  {t('商品净退款（元）', 'Item Refund (¥)')}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={itemYuan}
                  onChange={(e) => setItemYuan(e.target.value)}
                  className="rma-input font-mono tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-[var(--text-2)]">
                  {t(
                    `退运费（上限 ${formatCents(preview.shippingRefundCapCents)}）`,
                    `Shipping (Cap ${formatCents(preview.shippingRefundCapCents)})`,
                  )}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={shipYuan}
                  onChange={(e) => setShipYuan(e.target.value)}
                  className="rma-input font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs text-[var(--text-2)]">
                {t('财务退款备注', 'Finance Note')}
              </label>
              <input
                value={refundNote}
                onChange={(e) => setRefundNote(e.target.value)}
                placeholder={t('例如：原路退回微信/支付宝交易单号…', 'Payment gateway reference or finance remarks…')}
                className="rma-input"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRecordRefund()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white rma-hover-primary disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{t('登记退款回执', 'Record Refund Receipt')}</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </DrawerShell>
  )
}

/* ==================== 6. Policy Editor Drawer ==================== */

export function PolicyEditorDrawer({
  open,
  policy,
  onClose,
  onSaved,
}: {
  open: boolean
  policy: ReturnPolicy | null
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useLocale()
  const frozen = useFrozenSnapshot(policy, open)
  const target = open ? policy : frozen

  const [name, setName] = useState('')
  const [channel, setChannel] = useState('all')
  const [skuPattern, setSkuPattern] = useState('all')
  const [category, setCategory] = useState('all')
  const [returnDays, setReturnDays] = useState('7')
  const [exchangeDays, setExchangeDays] = useState('15')
  const [nonReturnable, setNonReturnable] = useState(false)
  const [requireGiftReturn, setRequireGiftReturn] = useState(true)
  const [bundleRule, setBundleRule] = useState('all_or_nothing')
  const [requireSerial, setRequireSerial] = useState(false)
  const [requirePhoto, setRequirePhoto] = useState(false)
  const [shippingPayer, setShippingPayer] = useState('quality_merchant')
  const [maxShipYuan, setMaxShipYuan] = useState('20')
  const [retentionDays, setRetentionDays] = useState('90')
  const [isActive, setIsActive] = useState(true)
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    if (policy) {
      setName(policy.name)
      setChannel(policy.channel)
      setSkuPattern(policy.skuPattern)
      setCategory(policy.category)
      setReturnDays(String(policy.returnWindowDays))
      setExchangeDays(String(policy.exchangeWindowDays))
      setNonReturnable(policy.nonReturnable)
      setRequireGiftReturn(policy.requireGiftReturn)
      setBundleRule(policy.bundleRule)
      setRequireSerial(policy.requireSerial)
      setRequirePhoto(policy.requirePhotoEvidence)
      setShippingPayer(policy.shippingPayer)
      setMaxShipYuan(String((policy.maxShippingRefundCents || 0) / 100))
      setRetentionDays(String(policy.photoRetentionDays || 90))
      setIsActive(policy.isActive)
      setNotes(policy.notes)
    } else {
      setName('')
      setChannel('all')
      setSkuPattern('all')
      setCategory('all')
      setReturnDays('7')
      setExchangeDays('15')
      setNonReturnable(false)
      setRequireGiftReturn(true)
      setBundleRule('all_or_nothing')
      setRequireSerial(false)
      setRequirePhoto(false)
      setShippingPayer('quality_merchant')
      setMaxShipYuan('20')
      setRetentionDays('90')
      setIsActive(true)
      setNotes('')
    }
  }, [open, policy])

  async function handleSave() {
    if (!name.trim()) {
      void showToast('warning', t('请输入政策名称', 'Policy name is required'))
      return
    }
    setBusy(true)
    try {
      await savePolicyApi(policy?.id ?? null, {
        name: name.trim(),
        channel,
        skuPattern,
        category,
        returnWindowDays: Math.max(0, Number(returnDays) || 0),
        exchangeWindowDays: Math.max(0, Number(exchangeDays) || 0),
        nonReturnable,
        requireGiftReturn,
        bundleRule,
        requireSerial,
        requirePhotoEvidence: requirePhoto,
        shippingPayer,
        maxShippingRefundCents: Math.round((Number(maxShipYuan) || 0) * 100),
        photoRetentionDays: Math.max(7, Number(retentionDays) || 90),
        isActive,
        notes,
      })
      void showToast('success', t('退换货政策已保存', 'Policy saved'))
      onSaved()
      onClose()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={
        target
          ? t('编辑退换货政策', 'Edit Return Policy')
          : t('新建退换货政策', 'New Return Policy')
      }
      subtitle={target ? `v${target.version}` : undefined}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
          >
            {t('取消', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSave()}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white rma-hover-primary"
          >
            {t('保存政策', 'Save Policy')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {t('政策名称', 'Policy Name')}
          </label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('例如：3C 数码 7 天退货 / 30 天换货', 'e.g. Electronics 7d Return / 30d Exchange')}
            className="rma-input"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <label className="text-xs text-[var(--text-2)]">{t('适用渠道', 'Channel')}</label>
            <AppSelect
              value={channel}
              onValueChange={setChannel}
              options={[
                { value: 'all', label: t('全渠道', 'All Channels') },
                { value: 'direct', label: t('自营商城', 'Direct') },
                { value: 'marketplace', label: t('三方平台', 'Marketplace') },
                { value: 'b2b', label: 'B2B' },
              ]}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-[var(--text-2)]">{t('SKU 前缀匹配', 'SKU Prefix')}</label>
            <input
              value={skuPattern}
              onChange={(e) => setSkuPattern(e.target.value)}
              placeholder="all / SKU-EL"
              className="rma-input font-mono"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-[var(--text-2)]">{t('品类', 'Category')}</label>
            <input
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="all / electronics"
              className="rma-input"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="space-y-1">
            <label className="text-xs text-[var(--text-2)]">{t('退货时限(天)', 'Return Days')}</label>
            <input
              type="number"
              min={0}
              value={returnDays}
              onChange={(e) => setReturnDays(e.target.value)}
              className="rma-input tabular-nums"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-[var(--text-2)]">{t('换货时限(天)', 'Exchange Days')}</label>
            <input
              type="number"
              min={0}
              value={exchangeDays}
              onChange={(e) => setExchangeDays(e.target.value)}
              className="rma-input tabular-nums"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-[var(--text-2)]">{t('退运费上限(元)', 'Ship Cap (¥)')}</label>
            <input
              type="number"
              min={0}
              value={maxShipYuan}
              onChange={(e) => setMaxShipYuan(e.target.value)}
              className="rma-input tabular-nums"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-[var(--text-2)]">{t('照片保留(天)', 'Photo TTL (d)')}</label>
            <input
              type="number"
              min={7}
              value={retentionDays}
              onChange={(e) => setRetentionDays(e.target.value)}
              className="rma-input tabular-nums"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="text-xs text-[var(--text-2)]">{t('运费承担规则', 'Shipping Payer')}</label>
            <AppSelect
              value={shippingPayer}
              onValueChange={setShippingPayer}
              options={[
                { value: 'quality_merchant', label: t('质量问题商家承担，其余买家承担', 'Merchant for Defects, Else Buyer') },
                { value: 'merchant', label: t('一律商家承担', 'Always Merchant') },
                { value: 'customer', label: t('一律买家承担', 'Always Customer') },
              ]}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-[var(--text-2)]">{t('组合包退换规则', 'Bundle Rule')}</label>
            <AppSelect
              value={bundleRule}
              onValueChange={setBundleRule}
              options={[
                { value: 'all_or_nothing', label: t('组合包必须整套退回', 'All-or-Nothing') },
                { value: 'partial_allowed', label: t('允许拆分单件退换', 'Partial Allowed') },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 rounded-xl bg-[var(--block-2)] p-3 text-xs">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={nonReturnable}
              onChange={(e) => setNonReturnable(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>{t('不可退换品类', 'Non-Returnable')}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={requireGiftReturn}
              onChange={(e) => setRequireGiftReturn(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>{t('赠品联动退回', 'Require Gift Return')}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={requireSerial}
              onChange={(e) => setRequireSerial(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>{t('必须核验序列号', 'Require Serial No.')}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={requirePhoto}
              onChange={(e) => setRequirePhoto(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>{t('必须上传照片凭证', 'Require Photo Evidence')}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>{t('启用此政策', 'Active')}</span>
          </label>
        </div>

        <div className="space-y-1">
          <label className="text-xs text-[var(--text-2)]">{t('规则说明', 'Notes')}</label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="rma-textarea"
          />
        </div>
      </div>
    </DrawerShell>
  )
}

/* ==================== 7. Order History CSV Import Drawer ==================== */

export function OrderCsvImportDrawer({
  open,
  onClose,
  onImported,
}: {
  open: boolean
  onClose: () => void
  onImported: () => void
}) {
  const { t } = useLocale()
  const [csvText, setCsvText] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{
    importedOrders: number
    importedLines: number
    skippedOrders: number
    errors: Array<{ row: number; error: string }>
  } | null>(null)

  async function handleDownloadTemplate() {
    try {
      const res = await fetchOrderTemplateCsvApi()
      window.open(res.downloadUrl, '_blank', 'noopener,noreferrer')
    } catch (err) {
      void showToast('error', String((err as Error).message))
    }
  }

  async function handleFileSelect(files: FileList | null) {
    if (!files || files.length === 0) return
    const text = await files[0].text()
    setCsvText(text)
    setResult(null)
  }

  async function handleImport() {
    if (!csvText.trim()) {
      void showToast('warning', t('请先选择或粘贴 CSV 内容', 'Upload or paste CSV first'))
      return
    }
    setBusy(true)
    try {
      const res = await importOrdersCsvApi(csvText)
      setResult(res)
      void showToast(
        'success',
        t(
          `成功导入 ${res.importedOrders} 笔订单（${res.importedLines} 行）`,
          `Imported ${res.importedOrders} orders (${res.importedLines} lines)`,
        ),
      )
      onImported()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={t('导入订单 / 发货历史 CSV', 'Import Order & Shipment History CSV')}
      subtitle={t('支持 UTF-8 BOM，自动按最大余数整数分分摊整单促销折扣', 'UTF-8 BOM supported; integer-cent promo discount allocation')}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
          >
            {t('关闭', 'Close')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleImport()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white rma-hover-primary"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>{busy ? t('导入中…', 'Importing…') : t('执行导入', 'Run Import')}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3.5 text-xs">
          <span className="text-[var(--text-2)]">
            {t('按模板格式整理订单号、独立验证码、签收日、优惠金额与商品行：', 'Use standard CSV columns with order_no, verify_code, delivered_at, discount & lines:')}
          </span>
          <button
            type="button"
            onClick={() => void handleDownloadTemplate()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 font-medium text-[var(--text)] rma-hover-fill"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{t('下载 CSV 模板', 'Download Template')}</span>
          </button>
        </div>

        <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[var(--text-4)] bg-[var(--block-2)] px-4 py-6 text-center text-xs text-[var(--text-2)] hover:border-[var(--brand)]">
          <Upload className="h-5 w-5 text-[var(--text-3)]" />
          <span className="font-medium text-[var(--text)]">
            {t('点击选择 UTF-8 CSV 文件', 'Choose UTF-8 CSV file')}
          </span>
          <span className="text-[11px] text-[var(--text-3)]">
            {t('支持最多 10,000 行，自动按订单号去重跳过已存在订单', 'Up to 10,000 rows; deduplicates by order_no')}
          </span>
          <input
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => void handleFileSelect(e.target.files)}
          />
        </label>

        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {t('或直接粘贴 CSV 文本', 'Or Paste CSV Text')}
          </label>
          <textarea
            rows={7}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder="order_no,channel,customer_name,customer_contact,verify_code,delivered_at,shipping_paid_yuan,order_discount_yuan,sku,item_name,variant,category,fulfilled_qty,gross_yuan,is_gift,bundle_group,serial_required"
            className="rma-textarea font-mono text-xs"
          />
        </div>

        {result ? (
          <div className="rounded-xl bg-[var(--primary-soft)] p-3.5 text-xs text-[var(--primary-text)]">
            <div className="font-semibold">
              {t('导入完成', 'Import Complete')}: {t('新增订单', 'Orders')}{' '}
              {result.importedOrders} · {t('商品行', 'Lines')}{' '}
              {result.importedLines} · {t('重复跳过', 'Skipped')}{' '}
              {result.skippedOrders}
            </div>
            {result.errors.length > 0 ? (
              <ul className="mt-2 space-y-1 text-[var(--danger-text)]">
                {result.errors.slice(0, 5).map((e, idx) => (
                  <li key={idx}>
                    Row {e.row}: {e.error}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
    </DrawerShell>
  )
}
