import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  PackageCheck,
  Paperclip,
  Printer,
  RotateCcw,
  Upload,
  X,
  XCircle,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  ApStatusBadge,
  PoStatusBadge,
  QcStatusBadge,
  RmaStatusBadge,
  RmaTypeBadge,
  UserChip,
} from '@/components/ProcurementBadges'
import { ThreeWayMatchBar } from '@/components/ThreeWayMatchBar'
import {
  changeOrderStatusApi,
  createOrderRmaApi,
  createReceiptApi,
  createUploadShortLinkApi,
  fetchOrderDetailApi,
  markReceiptTaskConvertedApi,
  rmaActionApi,
  uploadEvidenceApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { formatFileSize, formatMoney, todayIsoDate } from '@/lib/domain'
import {
  confirmAction,
  openHostAddTask,
  previewImagesSafe,
  showToast,
} from '@/lib/dootask'
import { useDrawerZIndex } from '@/lib/drawer-stack'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  GoodsReceipt,
  PurchaseOrderDetail,
  RmaRecord,
  RmaType,
  UploadedFileRecord,
} from '@/lib/types'

interface GrnLineInput {
  poItemId: string
  itemName: string
  unit: string
  remainingQty: number
  receivedQty: string
  qualifiedQty: string
  defectQty: string
  defectNote: string
}

export function OrderDetailDrawer({
  orderId,
  refreshKey = 0,
  onClose,
  onOpenPayable,
  onMutated,
}: {
  orderId: string | null
  refreshKey?: number
  onClose: () => void
  onOpenPayable: (apId: string) => void
  onMutated: () => void
}) {
  const { locale, t } = useLocale()
  const open = Boolean(orderId)
  const { rendered, state } = useAnimatedPresence(open, 200)
  const drawerZ = useDrawerZIndex(open)

  const [detail, setDetail] = useState<PurchaseOrderDetail | null>(null)
  const [busy, setBusy] = useState(false)

  // GRN / QC form state
  const [grnOpen, setGrnOpen] = useState(false)
  const [receivedDate, setReceivedDate] = useState(todayIsoDate())
  const [grnLines, setGrnLines] = useState<Array<GrnLineInput>>([])
  const [defectReason, setDefectReason] = useState('')
  const [handlingNote, setHandlingNote] = useState('')
  const [uploads, setUploads] = useState<Array<UploadedFileRecord>>([])
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  // Print preview modal & Lightbox
  const [printOpen, setPrintOpen] = useState(false)
  const [lightbox, setLightbox] = useState<{ url: string; name: string } | null>(
    null,
  )

  // RMA creation inline form state
  const [rmaOpen, setRmaOpen] = useState(false)
  const [rmaReceiptId, setRmaReceiptId] = useState('')
  const [rmaGrnNo, setRmaGrnNo] = useState('')
  const [rmaType, setRmaType] = useState<RmaType>('price_deduction')
  const [rmaItemName, setRmaItemName] = useState('')
  const [rmaSpec, setRmaSpec] = useState('')
  const [rmaUnit, setRmaUnit] = useState('台')
  const [rmaQty, setRmaQty] = useState('1')
  const [rmaDeduction, setRmaDeduction] = useState('')
  const [rmaReason, setRmaReason] = useState('')
  const [rmaUploads, setRmaUploads] = useState<Array<UploadedFileRecord>>([])
  const rmaFileInputRef = useRef<HTMLInputElement | null>(null)

  const frozenRef = useRef<PurchaseOrderDetail | null>(null)
  if (open && detail) frozenRef.current = detail
  const display = open ? (detail ?? frozenRef.current) : frozenRef.current

  useBackLayer(open, onClose)
  useBackLayer(printOpen, () => setPrintOpen(false))
  useBackLayer(Boolean(lightbox), () => setLightbox(null))

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const loadSeqRef = useRef(0)

  const loadDetail = useCallback(async (id: string) => {
    const seq = ++loadSeqRef.current
    try {
      const res = await fetchOrderDetailApi(id)
      if (seq !== loadSeqRef.current) return
      setDetail(res)
    } catch (err) {
      if (seq === loadSeqRef.current) {
        await showToast('error', (err as Error).message)
      }
    }
  }, [])

  useEffect(() => {
    if (orderId) {
      setGrnOpen(false)
      setRmaOpen(false)
      setPrintOpen(false)
    }
  }, [orderId])

  useEffect(() => {
    if (orderId) {
      void loadDetail(orderId)
    }
  }, [orderId, refreshKey, loadDetail])

  useEffect(() => {
    if (!rendered) {
      setGrnOpen(false)
      setRmaOpen(false)
      setPrintOpen(false)
      setUploads([])
      setRmaUploads([])
      setDefectReason('')
      setHandlingNote('')
    }
  }, [rendered])

  if (!rendered) return null

  const po = display?.order
  const items = display?.items ?? []
  const receipts = display?.receipts ?? []
  const payable = display?.payable ?? null
  const rmas = display?.rmas ?? []
  const invoices = display?.invoices ?? []
  const threeWayMatch = display?.threeWayMatch ?? null

  function openRmaForm(rc?: GoodsReceipt) {
    const defItem = rc?.items.find((it) => it.defectQty > 0) ?? rc?.items[0]
    const fallbackPoItem = items[0]
    const unitPrice = fallbackPoItem?.unitPrice ?? 0
    const qty = defItem ? (defItem.defectQty > 0 ? defItem.defectQty : defItem.receivedQty) : 1
    setRmaReceiptId(rc?.id ?? '')
    setRmaGrnNo(rc?.grnNo ?? '')
    setRmaType('price_deduction')
    setRmaItemName(defItem?.itemName ?? fallbackPoItem?.itemName ?? '')
    setRmaSpec(defItem?.spec ?? fallbackPoItem?.spec ?? '')
    setRmaUnit(defItem?.unit ?? fallbackPoItem?.unit ?? '台')
    setRmaQty(String(qty))
    setRmaDeduction(
      unitPrice > 0 ? String(Math.round(qty * unitPrice * 0.5)) : '1000',
    )
    setRmaReason(rc?.defectReason ?? '')
    setRmaUploads([])
    setRmaOpen(true)
  }

  async function handleRmaFileSelect(files: FileList | null) {
    if (!files || files.length === 0) return
    setUploading(true)
    try {
      const uploaded: Array<UploadedFileRecord> = []
      for (const f of Array.from(files)) {
        const rec = await uploadEvidenceApi(f)
        uploaded.push(rec)
      }
      setRmaUploads((prev) => [...prev, ...uploaded])
      await showToast('success', t('toast.uploadSuccess'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setUploading(false)
      if (rmaFileInputRef.current) rmaFileInputRef.current.value = ''
    }
  }

  async function handleSaveRma(confirmNow: boolean) {
    if (!po) return
    if (!rmaItemName.trim()) {
      await showToast(
        'warning',
        locale === 'zh' ? '请填写涉及物料名称' : 'Item name is required',
      )
      return
    }
    const q = Number(rmaQty) || 0
    const ded = Number(rmaDeduction) || 0
    if (q <= 0) {
      await showToast(
        'warning',
        locale === 'zh' ? '数量必须大于 0' : 'Quantity must be > 0',
      )
      return
    }
    if (rmaType !== 'replacement' && ded <= 0) {
      await showToast(
        'warning',
        locale === 'zh'
          ? '退货退款或质量折让扣款需填写大于 0 的冲减金额'
          : 'Deduction/refund amount must be > 0',
      )
      return
    }
    setBusy(true)
    try {
      await createOrderRmaApi(po.id, {
        receiptId: rmaReceiptId,
        grnNo: rmaGrnNo,
        rmaType,
        itemName: rmaItemName.trim(),
        spec: rmaSpec.trim(),
        unit: rmaUnit.trim() || '件',
        quantity: q,
        deductionAmount: rmaType === 'replacement' ? 0 : ded,
        reason: rmaReason.trim(),
        attachmentIds: rmaUploads.map((u) => u.id),
        confirmNow,
      })
      await showToast(
        'success',
        confirmNow ? t('toast.rmaConfirmed') : t('toast.rmaCreated'),
      )
      setRmaOpen(false)
      await loadDetail(po.id)
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleRmaAction(rma: RmaRecord, action: 'confirm' | 'complete') {
    if (!po) return
    const ok = await confirmAction({
      title:
        action === 'confirm'
          ? locale === 'zh'
            ? '确认 RMA 生效并冲减应付'
            : 'Confirm RMA & Offset AP'
          : locale === 'zh'
            ? '标记 RMA 处理完结'
            : 'Complete RMA',
      content:
        action === 'confirm' && rma.rmaType !== 'replacement'
          ? locale === 'zh'
            ? `确认 ${rma.rmaNo} 生效后，系统将自动在关联应付账款中红字冲减 ${formatMoney(rma.deductionAmount)}，不可重复扣减，确认继续？`
            : `Confirming ${rma.rmaNo} automatically deducts ${formatMoney(rma.deductionAmount)} from linked AP. Continue?`
          : locale === 'zh'
            ? `确认将 ${rma.rmaNo} 标记为已完结？`
            : `Mark ${rma.rmaNo} as completed?`,
      okType: action === 'confirm' ? 'warning' : 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      await rmaActionApi(rma.id, action)
      await showToast(
        'success',
        action === 'confirm' && rma.rmaType !== 'replacement'
          ? t('toast.rmaConfirmed')
          : t('toast.rmaCompleted'),
      )
      await loadDetail(po.id)
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function openGrnForm() {
    setReceivedDate(todayIsoDate())
    setDefectReason('')
    setHandlingNote('')
    setUploads([])
    setGrnLines(
      items.map((it) => {
        const rem = Math.max(0, Number((it.quantity - it.qualifiedQty).toFixed(2)))
        return {
          poItemId: it.id,
          itemName: it.itemName,
          unit: it.unit,
          remainingQty: rem,
          receivedQty: String(rem > 0 ? rem : 0),
          qualifiedQty: String(rem > 0 ? rem : 0),
          defectQty: '0',
          defectNote: '',
        }
      }),
    )
    setGrnOpen(true)
  }

  function updateGrnLine(poItemId: string, patch: Partial<GrnLineInput>) {
    setGrnLines((prev) =>
      prev.map((l) => (l.poItemId === poItemId ? { ...l, ...patch } : l)),
    )
  }

  async function handleFileSelect(files: FileList | null) {
    if (!files || files.length === 0) return
    setUploading(true)
    try {
      const uploaded: Array<UploadedFileRecord> = []
      for (const f of Array.from(files)) {
        const rec = await uploadEvidenceApi(f)
        uploaded.push(rec)
      }
      setUploads((prev) => [...prev, ...uploaded])
      await showToast('success', t('toast.uploadSuccess'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  async function handleSaveGrn() {
    if (!po) return
    const validLines = grnLines
      .filter((l) => (Number(l.receivedQty) || 0) > 0)
      .map((l) => ({
        poItemId: l.poItemId,
        receivedQty: Number(l.receivedQty) || 0,
        qualifiedQty: Number(l.qualifiedQty) || 0,
        defectQty: Number(l.defectQty) || 0,
        defectNote: l.defectNote.trim(),
      }))
    if (validLines.length === 0) {
      await showToast(
        'warning',
        locale === 'zh'
          ? '请至少录入一条大于 0 的实收数量'
          : 'Enter received quantity > 0',
      )
      return
    }
    setBusy(true)
    try {
      await createReceiptApi(po.id, {
        receivedDate,
        defectReason: defectReason.trim(),
        handlingNote: handlingNote.trim(),
        attachmentIds: uploads.map((u) => u.id),
        items: validLines,
      })
      await showToast('success', t('toast.receiptCreated'))
      setGrnOpen(false)
      await loadDetail(po.id)
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleOrderStatus(action: 'confirm' | 'cancel') {
    if (!po) return
    const ok = await confirmAction({
      title:
        action === 'cancel'
          ? locale === 'zh'
            ? '取消采购订单'
            : 'Cancel Purchase Order'
          : locale === 'zh'
            ? '确认下单'
            : 'Confirm Purchase Order',
      content:
        action === 'cancel'
          ? locale === 'zh'
            ? `确认取消采购订单 ${po.poNo}？`
            : `Cancel purchase order ${po.poNo}?`
          : locale === 'zh'
            ? `确认向「${po.supplierName}」正式下达订单 ${po.poNo}？`
            : `Confirm issuing PO ${po.poNo} to ${po.supplierName}?`,
      okType: action === 'cancel' ? 'danger' : 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      await changeOrderStatusApi(po.id, action)
      await showToast('success', t('toast.saved'))
      await loadDetail(po.id)
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleEscalateToTask(rc: GoodsReceipt) {
    if (!po) return
    const defectLines = rc.items
      .filter((it) => it.defectQty > 0)
      .map(
        (it) =>
          `- ${it.itemName} (${it.spec || '-'}): 实收 ${it.receivedQty}${it.unit} / 不良 ${it.defectQty}${it.unit}${it.defectNote ? ` — ${it.defectNote}` : ''}`,
      )
      .join('\n')

    const taskName =
      locale === 'zh'
        ? `[采购质检异常] ${po.poNo} · ${po.supplierName}`
        : `[QC Anomaly] ${po.poNo} · ${po.supplierName}`

    const content = [
      `采购订单：${po.poNo}（验收单：${rc.grnNo}）`,
      `供应商：${po.supplierName}`,
      `到货日期：${rc.receivedDate}`,
      `异常原因：${rc.defectReason || '到货质检发现不良品，请尽快核查处理'}`,
      rc.handlingNote ? `初步处理意见：${rc.handlingNote}` : '',
      defectLines ? `\n不良明细：\n${defectLines}` : '',
    ]
      .filter(Boolean)
      .join('\n')

    const result = await openHostAddTask({
      name: taskName,
      content,
      owner: po.buyerId > 0 ? [po.buyerId] : undefined,
    })

    setBusy(true)
    try {
      await markReceiptTaskConvertedApi(rc.id, taskName)
      await showToast(
        'success',
        result === 'opened' ? t('toast.taskOpened') : t('toast.taskFallback'),
      )
      await loadDetail(po.id)
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleOpenAttachment(att: UploadedFileRecord) {
    try {
      const link = await createUploadShortLinkApi(att.id)
      if (att.isImage) {
        const opened = await previewImagesSafe([link.url], 0)
        if (!opened) {
          setLightbox({ url: link.url, name: att.filename })
        }
      } else {
        window.open(link.url, '_blank', 'noopener,noreferrer')
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const canLogGrn =
    po && (po.status === 'ordered' || po.status === 'partial_received')

  return (
    <>
      <div
        data-drawer-root="order-detail"
        data-drawer-open={open ? 'true' : 'false'}
        data-drawer-z={drawerZ}
        style={{ zIndex: drawerZ }}
        className="fixed inset-0 flex justify-end"
      >
        <div
          data-state={state}
          onClick={onClose}
          className="proc-backdrop fixed inset-0 bg-[var(--mask)]"
        />
        <div
          role="dialog"
          aria-modal="true"
          data-back-managed="true"
          data-state={state}
          className="proc-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] md:w-[760px]"
          style={{ boxShadow: 'var(--drawer-shadow)' }}
        >
          {/* Header: close button strictly on the left */}
          <div className="proc-drawer-header">
            <button
              type="button"
              onClick={onClose}
              aria-label={t('action.cancel')}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors proc-hover-fill"
            >
              <ArrowLeft className="h-4 w-4 md:hidden" />
              <X className="hidden h-4 w-4 md:block" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-[15px] font-semibold leading-snug text-[var(--text)] tabular-nums">
                  {po?.poNo || (locale === 'zh' ? '采购订单详情' : 'PO Detail')}
                </h2>
                {po && <PoStatusBadge status={po.status} />}
              </div>
              {po && (
                <p className="truncate text-xs text-[var(--text-3)]">
                  {po.supplierName} · {po.department} ·{' '}
                  {locale === 'zh' ? '下单日期 ' : 'Ordered '}
                  {po.orderDate}
                </p>
              )}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
            {po && (
              <div className="space-y-5">
                {/* Summary & actions bar */}
                <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-3">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        {t('quote.subtotal')}
                      </div>
                      <div className="mt-0.5 text-sm font-semibold text-[var(--text)] tabular-nums">
                        {formatMoney(po.subtotal)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        {t('quote.taxAmount')} ({po.taxRate}%)
                      </div>
                      <div className="mt-0.5 text-sm font-semibold text-[var(--text)] tabular-nums">
                        {formatMoney(po.taxAmount)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        {t('quote.totalWithTax')}
                      </div>
                      <div className="mt-0.5 text-sm font-bold text-[var(--primary-text)] tabular-nums">
                        {formatMoney(po.totalAmount)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        {t('col.expectedDate')}
                      </div>
                      <div className="mt-0.5 text-sm font-semibold text-[var(--text)] tabular-nums">
                        {po.expectedDeliveryDate || '—'}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--separator)] pt-2.5">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-2)]">
                      <span className="flex items-center gap-1">
                        <span className="text-[var(--text-3)]">
                          {locale === 'zh' ? '采购员' : 'Buyer'}
                        </span>
                        <UserChip userid={po.buyerId} name={po.buyerName} />
                      </span>
                      <span>
                        {t('quote.paymentTerms')}：{po.paymentTerms || '—'}
                      </span>
                      {payable && (
                        <button
                          type="button"
                          onClick={() => onOpenPayable(payable.id)}
                          className="inline-flex items-center gap-1 text-[var(--link)] hover:underline"
                        >
                          <span>{payable.apNo}</span>
                          <ApStatusBadge
                            status={payable.status}
                            overdueDays={payable.overdueDays}
                          />
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPrintOpen(true)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        <span>{t('action.printPo')}</span>
                      </button>
                      {po.status === 'pending_confirm' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleOrderStatus('confirm')}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white proc-hover-primary"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>{t('action.confirmPo')}</span>
                        </button>
                      )}
                      {(po.status === 'pending_confirm' ||
                        (po.status === 'ordered' && po.receiptCount === 0)) && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleOrderStatus('cancel')}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>{t('action.cancelPo')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* PO Line Items */}
                <div>
                  <h3 className="mb-2 text-xs font-semibold text-[var(--text)]">
                    {locale === 'zh' ? '采购明细与到货进度' : 'Order Items & Receipt Progress'}
                  </h3>
                  <div className="min-w-0 overflow-x-auto rounded-xl bg-[var(--block-2)]">
                    <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-2.5 pl-3.5 pr-2 font-medium whitespace-nowrap">
                            {locale === 'zh' ? '物料 / 规格' : 'Item / Spec'}
                          </th>
                          <th className="px-2 py-2.5 text-right font-medium whitespace-nowrap">
                            {locale === 'zh' ? '订购数量' : 'Ordered'}
                          </th>
                          <th className="px-2 py-2.5 text-right font-medium whitespace-nowrap">
                            {locale === 'zh' ? '含税单价/小计' : 'Price / Total'}
                          </th>
                          <th className="py-2.5 pl-2 pr-3.5 text-right font-medium whitespace-nowrap">
                            {locale === 'zh' ? '合格 / 不良' : 'Pass / Defect'}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {items.map((it) => (
                          <tr key={it.id}>
                            <td className="py-2.5 pl-3.5 pr-2">
                              <div className="font-medium text-[var(--text)]">
                                {it.itemName}
                              </div>
                              <div className="text-[11px] text-[var(--text-3)]">
                                {it.spec || '—'}
                              </div>
                            </td>
                            <td className="px-2 py-2.5 text-right tabular-nums whitespace-nowrap">
                              {it.quantity} {it.unit}
                            </td>
                            <td className="px-2 py-2.5 text-right tabular-nums whitespace-nowrap">
                              <div className="font-medium text-[var(--text)]">
                                {formatMoney(it.lineTotal)}
                              </div>
                              <div className="text-[10px] text-[var(--text-3)]">
                                {formatMoney(it.unitPrice)}/{it.unit}
                              </div>
                            </td>
                            <td className="py-2.5 pl-2 pr-3.5 text-right tabular-nums whitespace-nowrap">
                              <span className="font-medium text-[var(--primary-text)]">
                                {it.qualifiedQty}
                              </span>
                              <span className="mx-1 text-[var(--text-4)]">/</span>
                              <span
                                className={
                                  it.defectQty > 0
                                    ? 'font-semibold text-[var(--danger-text)]'
                                    : 'text-[var(--text-3)]'
                                }
                              >
                                {it.defectQty}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* GRN / QC Section */}
                <div className="space-y-3">
                  <div
                    data-section-header="grn"
                    className="flex min-h-8 items-center justify-between gap-2"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <PackageCheck className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                      <h3 className="truncate text-sm font-semibold text-[var(--text)]">
                        {locale === 'zh'
                          ? '到货签收与质检验收 (GRN / QC)'
                          : 'Goods Receipt & QC Inspection'}
                      </h3>
                      <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none text-[var(--text-2)] tabular-nums">
                        <span>{receipts.length}</span>
                      </span>
                    </div>
                    {canLogGrn &&
                      (grnOpen ? (
                        <button
                          type="button"
                          onClick={() => setGrnOpen(false)}
                          className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill-button-hover)] hover:text-[var(--text)]"
                        >
                          <X className="h-3.5 w-3.5 shrink-0" />
                          <span>{t('action.collapse')}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={openGrnForm}
                          className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors proc-hover-primary"
                        >
                          <PackageCheck className="h-3.5 w-3.5 shrink-0" />
                          <span>{t('action.logReceipt')}</span>
                        </button>
                      ))}
                  </div>

                  {/* Inline GRN / QC Form */}
                  {grnOpen && (
                    <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-4">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[var(--text)]">
                          {locale === 'zh'
                            ? '登记分批/全量到货与质检结果'
                            : 'Log Delivery & QC Result'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setGrnOpen(false)}
                          className="text-xs text-[var(--text-3)] hover:text-[var(--text)]"
                        >
                          {t('action.cancel')}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <div className="min-w-0">
                          <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                            {locale === 'zh' ? '到货日期' : 'Received Date'}
                          </label>
                          <input
                            type="date"
                            value={receivedDate}
                            onChange={(e) => setReceivedDate(e.target.value)}
                            className="proc-input"
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                            {locale === 'zh'
                              ? '质检凭证附件（照片 / 质检单）'
                              : 'QC Evidence Attachments'}
                          </label>
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept=".jpg,.jpeg,.png,.webp,.pdf,.xlsx,.csv"
                            multiple
                            onChange={(e) => void handleFileSelect(e.target.files)}
                            className="hidden"
                          />
                          <button
                            type="button"
                            disabled={uploading}
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex h-10 md:h-8 w-full items-center justify-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill-hover)]"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            <span>
                              {uploading
                                ? locale === 'zh'
                                  ? '上传中...'
                                  : 'Uploading...'
                                : locale === 'zh'
                                  ? '上传质检图片 / PDF'
                                  : 'Upload Photo / PDF'}
                            </span>
                          </button>
                        </div>
                      </div>

                      {uploads.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {uploads.map((u) => (
                            <span
                              key={u.id}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--block)] px-2.5 py-1 text-[11px] text-[var(--text-2)]"
                            >
                              <Paperclip className="h-3 w-3 text-[var(--primary-text)]" />
                              <span className="max-w-[160px] truncate">
                                {u.filename}
                              </span>
                              <span className="text-[var(--text-3)]">
                                ({formatFileSize(u.size)})
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setUploads((prev) =>
                                    prev.filter((x) => x.id !== u.id),
                                  )
                                }
                                className="text-[var(--text-3)] hover:text-[var(--danger-text)]"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Per-item received / qualified / defect */}
                      <div className="space-y-2">
                        {grnLines.map((line) => (
                          <div
                            key={line.poItemId}
                            className="rounded-lg bg-[var(--block)] p-3 space-y-2"
                          >
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-[var(--text)]">
                                {line.itemName}
                              </span>
                              <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                                {locale === 'zh' ? '待验收 ' : 'Remaining '}
                                {line.remainingQty} {line.unit}
                              </span>
                            </div>
                            <div className="grid grid-cols-3 gap-2">
                              <div>
                                <label className="mb-0.5 block text-[10px] text-[var(--text-3)]">
                                  {locale === 'zh' ? '实收数量' : 'Received'}
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={line.receivedQty}
                                  onChange={(e) => {
                                    const r = Number(e.target.value) || 0
                                    const d = Math.min(
                                      r,
                                      Number(line.defectQty) || 0,
                                    )
                                    updateGrnLine(line.poItemId, {
                                      receivedQty: e.target.value,
                                      qualifiedQty: String(Math.max(0, r - d)),
                                      defectQty: String(d),
                                    })
                                  }}
                                  className="proc-input tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="mb-0.5 block text-[10px] text-[var(--text-3)]">
                                  {locale === 'zh' ? '合格数量' : 'Qualified'}
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={line.qualifiedQty}
                                  onChange={(e) => {
                                    const r = Number(line.receivedQty) || 0
                                    const q = Math.min(
                                      r,
                                      Math.max(0, Number(e.target.value) || 0),
                                    )
                                    updateGrnLine(line.poItemId, {
                                      qualifiedQty: e.target.value,
                                      defectQty: String(
                                        Math.max(0, Number((r - q).toFixed(2))),
                                      ),
                                    })
                                  }}
                                  className="proc-input tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="mb-0.5 block text-[10px] text-[var(--danger-text)]">
                                  {locale === 'zh' ? '不良数量' : 'Defect'}
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={line.defectQty}
                                  onChange={(e) => {
                                    const r = Number(line.receivedQty) || 0
                                    const d = Math.min(
                                      r,
                                      Math.max(0, Number(e.target.value) || 0),
                                    )
                                    updateGrnLine(line.poItemId, {
                                      defectQty: e.target.value,
                                      qualifiedQty: String(
                                        Math.max(0, Number((r - d).toFixed(2))),
                                      ),
                                    })
                                  }}
                                  className="proc-input tabular-nums"
                                />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <input
                          type="text"
                          value={defectReason}
                          onChange={(e) => setDefectReason(e.target.value)}
                          placeholder={
                            locale === 'zh'
                              ? '异常/不良原因（若有）'
                              : 'Defect reason (if any)'
                          }
                          className="proc-input"
                        />
                        <input
                          type="text"
                          value={handlingNote}
                          onChange={(e) => setHandlingNote(e.target.value)}
                          placeholder={
                            locale === 'zh'
                              ? '验收处理说明（如 RMA 换新/入库）'
                              : 'Handling notes'
                          }
                          className="proc-input"
                        />
                      </div>

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setGrnOpen(false)}
                          className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                        >
                          {t('action.cancel')}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSaveGrn()}
                          className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white proc-hover-primary disabled:opacity-50"
                        >
                          {t('action.save')}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Receipt History List */}
                  {receipts.length === 0 ? (
                    <div className="rounded-xl bg-[var(--block-2)] py-6 text-center text-xs text-[var(--text-3)]">
                      {locale === 'zh'
                        ? '暂无到货签收与质检记录'
                        : 'No goods receipts recorded yet'}
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {receipts.map((rc) => {
                        const hasIssue = rc.qcStatus !== 'passed'
                        return (
                          <div
                            key={rc.id}
                            className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-[var(--text)] tabular-nums">
                                  {rc.grnNo}
                                </span>
                                <QcStatusBadge status={rc.qcStatus} />
                                <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                                  {rc.receivedDate} · {rc.receiverName}
                                </span>
                              </div>

                              {/* One-click QC Anomaly -> RMA & Project Task Escalation */}
                              <div className="flex flex-wrap items-center gap-1.5">
                                {hasIssue && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => openRmaForm(rc)}
                                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-[11px] font-semibold text-[var(--danger-text)] transition-colors hover:opacity-85"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                    <span>
                                      {locale === 'zh'
                                        ? '发起 RMA 退换/扣款'
                                        : 'Create RMA'}
                                    </span>
                                  </button>
                                )}
                                {hasIssue &&
                                  (rc.taskConverted ? (
                                    <span className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)]">
                                      <CheckCircle2 className="h-3.5 w-3.5" />
                                      <span>{t('action.taskConverted')}</span>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => void handleEscalateToTask(rc)}
                                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--warning-soft)] px-2.5 text-[11px] font-semibold text-[var(--warning-text)] transition-colors hover:opacity-85"
                                    >
                                      <ClipboardList className="h-3.5 w-3.5" />
                                      <span>{t('action.convertTask')}</span>
                                    </button>
                                  ))}
                              </div>
                            </div>

                            {rc.defectReason && (
                              <div className="flex items-start gap-2 rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger-text)]">
                                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                <div>
                                  <div className="font-medium">
                                    {rc.defectReason}
                                  </div>
                                  {rc.handlingNote && (
                                    <div className="mt-0.5 text-[11px] opacity-90">
                                      {rc.handlingNote}
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}

                            {!rc.defectReason && rc.handlingNote && (
                              <p className="text-xs text-[var(--text-2)]">
                                {rc.handlingNote}
                              </p>
                            )}

                            {rc.taskConverted && rc.taskTitle && (
                              <div className="text-[11px] text-[var(--primary-text)]">
                                {locale === 'zh' ? '跟进任务：' : 'Task: '}
                                {rc.taskTitle}
                              </div>
                            )}

                            <div className="space-y-1 text-xs">
                              {rc.items.map((ri) => (
                                <div
                                  key={ri.id}
                                  className="flex items-center justify-between gap-2 text-[var(--text-2)]"
                                >
                                  <span className="truncate">
                                    {ri.itemName}
                                    {ri.defectNote ? ` (${ri.defectNote})` : ''}
                                  </span>
                                  <span className="shrink-0 tabular-nums whitespace-nowrap">
                                    {locale === 'zh' ? '实收 ' : 'Recv '}
                                    {ri.receivedQty} ·{' '}
                                    <span className="text-[var(--primary-text)]">
                                      {locale === 'zh' ? '合格 ' : 'Pass '}
                                      {ri.qualifiedQty}
                                    </span>
                                    {ri.defectQty > 0 && (
                                      <span className="ml-1.5 font-semibold text-[var(--danger-text)]">
                                        {locale === 'zh' ? '不良 ' : 'Def '}
                                        {ri.defectQty}
                                      </span>
                                    )}
                                  </span>
                                </div>
                              ))}
                            </div>

                            {rc.attachments.length > 0 && (
                              <div className="flex flex-wrap gap-2 pt-1">
                                {rc.attachments.map((att) => (
                                  <button
                                    key={att.id}
                                    type="button"
                                    onClick={() => void handleOpenAttachment(att)}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--block)] px-2.5 py-1 text-[11px] text-[var(--text-2)] transition-colors hover:text-[var(--primary-text)]"
                                  >
                                    {att.isImage ? (
                                      <ImageIcon className="h-3.5 w-3.5 text-[var(--info-text)]" />
                                    ) : (
                                      <FileText className="h-3.5 w-3.5 text-[var(--text-3)]" />
                                    )}
                                    <span className="max-w-[160px] truncate">
                                      {att.filename}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>

                {/* RMA Returns & Quality Deductions Section */}
                <div className="space-y-3">
                  <div
                    data-section-header="rma"
                    className="flex min-h-8 items-center justify-between gap-2"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <RotateCcw className="h-4 w-4 shrink-0 text-[var(--danger-text)]" />
                      <h3 className="truncate text-sm font-semibold text-[var(--text)]">
                        {locale === 'zh'
                          ? '退换货与质量扣款单 (RMA)'
                          : 'Returns & Quality Deductions (RMA)'}
                      </h3>
                      <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none text-[var(--text-2)] tabular-nums">
                        <span>{rmas.length}</span>
                      </span>
                    </div>
                    {po.status !== 'cancelled' &&
                      (rmaOpen ? (
                        <button
                          type="button"
                          onClick={() => setRmaOpen(false)}
                          className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill-button-hover)] hover:text-[var(--text)]"
                        >
                          <X className="h-3.5 w-3.5 shrink-0" />
                          <span>{t('action.collapse')}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openRmaForm()}
                          className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] transition-colors hover:opacity-85"
                        >
                          <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            {locale === 'zh' ? '发起 RMA 单' : 'New RMA'}
                          </span>
                        </button>
                      ))}
                  </div>

                  {rmaOpen && (
                    <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-4">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[var(--text)]">
                          {locale === 'zh'
                            ? `新建 RMA 退换/质量扣款单${rmaGrnNo ? ` · 关联 ${rmaGrnNo}` : ''}`
                            : `New RMA${rmaGrnNo ? ` · ${rmaGrnNo}` : ''}`}
                        </span>
                        <button
                          type="button"
                          onClick={() => setRmaOpen(false)}
                          className="text-xs text-[var(--text-3)] hover:text-[var(--text)]"
                        >
                          {t('action.cancel')}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        <div className="min-w-0">
                          <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                            {locale === 'zh' ? '处理类型' : 'RMA Type'}
                          </label>
                          <AppSelect
                            value={rmaType}
                            onValueChange={(v) => setRmaType(v as RmaType)}
                            options={[
                              {
                                value: 'price_deduction',
                                label: t('rma.type.price_deduction'),
                              },
                              {
                                value: 'return_refund',
                                label: t('rma.type.return_refund'),
                              },
                              {
                                value: 'replacement',
                                label: t('rma.type.replacement'),
                              },
                            ]}
                          />
                        </div>
                        <div className="min-w-0 sm:col-span-2">
                          <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                            {locale === 'zh' ? '涉及物料名称 *' : 'Item Name *'}
                          </label>
                          <input
                            type="text"
                            value={rmaItemName}
                            onChange={(e) => setRmaItemName(e.target.value)}
                            className="proc-input"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        <div className="min-w-0">
                          <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                            {locale === 'zh' ? '涉及数量' : 'Quantity'}
                          </label>
                          <input
                            type="number"
                            min="0.01"
                            step="any"
                            value={rmaQty}
                            onChange={(e) => setRmaQty(e.target.value)}
                            className="proc-input tabular-nums"
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                            {locale === 'zh' ? '单位' : 'Unit'}
                          </label>
                          <input
                            type="text"
                            value={rmaUnit}
                            onChange={(e) => setRmaUnit(e.target.value)}
                            className="proc-input"
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="mb-1 block text-[11px] text-[var(--danger-text)]">
                            {locale === 'zh'
                              ? '扣款/退款冲减额 (¥)'
                              : 'AP Deduction (¥)'}
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            disabled={rmaType === 'replacement'}
                            value={rmaType === 'replacement' ? '0' : rmaDeduction}
                            onChange={(e) => setRmaDeduction(e.target.value)}
                            className="proc-input tabular-nums disabled:opacity-50"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <input
                          type="text"
                          value={rmaReason}
                          onChange={(e) => setRmaReason(e.target.value)}
                          placeholder={
                            locale === 'zh'
                              ? '异常原因与供应商协商说明'
                              : 'Reason & supplier settlement note'
                          }
                          className="proc-input"
                        />
                        <div className="min-w-0">
                          <input
                            ref={rmaFileInputRef}
                            type="file"
                            accept=".jpg,.jpeg,.png,.webp,.pdf"
                            multiple
                            onChange={(e) =>
                              void handleRmaFileSelect(e.target.files)
                            }
                            className="hidden"
                          />
                          <button
                            type="button"
                            disabled={uploading}
                            onClick={() => rmaFileInputRef.current?.click()}
                            className="inline-flex h-10 md:h-8 w-full items-center justify-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--fill-hover)]"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            <span>
                              {locale === 'zh'
                                ? '上传不良/扣款确认凭证'
                                : 'Upload RMA Evidence'}
                            </span>
                          </button>
                        </div>
                      </div>

                      {rmaUploads.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {rmaUploads.map((u) => (
                            <span
                              key={u.id}
                              className="inline-flex items-center gap-1 rounded-md bg-[var(--block)] px-2 py-0.5 text-[11px] text-[var(--text-2)]"
                            >
                              <Paperclip className="h-3 w-3 text-[var(--primary-text)]" />
                              <span className="max-w-[140px] truncate">
                                {u.filename}
                              </span>
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap justify-end gap-2 pt-1">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSaveRma(false)}
                          className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                        >
                          {locale === 'zh' ? '仅保存待确认' : 'Save Open'}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSaveRma(true)}
                          className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white proc-hover-primary disabled:opacity-50"
                        >
                          {rmaType === 'replacement'
                            ? locale === 'zh'
                              ? '提交并确认换货'
                              : 'Confirm Replacement'
                            : locale === 'zh'
                              ? '确认生效并冲减应付'
                              : 'Confirm & Offset AP'}
                        </button>
                      </div>
                    </div>
                  )}

                  {rmas.length === 0 ? (
                    <div className="rounded-xl bg-[var(--block-2)] py-5 text-center text-xs text-[var(--text-3)]">
                      {locale === 'zh'
                        ? '暂无退换货或质量扣款单'
                        : 'No RMA records for this order'}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {rmas.map((rma) => (
                        <div
                          key={rma.id}
                          className="rounded-xl bg-[var(--block-2)] p-3.5 text-xs space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-[var(--text)] tabular-nums">
                                {rma.rmaNo}
                              </span>
                              <RmaTypeBadge rmaType={rma.rmaType} />
                              <RmaStatusBadge status={rma.status} />
                              {rma.apDeducted && (
                                <span className="rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--danger-text)] tabular-nums">
                                  {locale === 'zh' ? '已冲减应付 ' : 'AP Offset '}
                                  -{formatMoney(rma.deductionAmount)}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5">
                              {rma.status === 'open' && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleRmaAction(rma, 'confirm')
                                  }
                                  className="inline-flex h-7 items-center rounded-lg bg-[var(--brand)] px-2.5 text-[11px] font-medium text-white proc-hover-primary"
                                >
                                  {rma.rmaType === 'replacement'
                                    ? locale === 'zh'
                                      ? '确认生效'
                                      : 'Confirm'
                                    : locale === 'zh'
                                      ? '确认并冲减应付'
                                      : 'Confirm & Offset AP'}
                                </button>
                              )}
                              {rma.status === 'confirmed' && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleRmaAction(rma, 'complete')
                                  }
                                  className="inline-flex h-7 items-center rounded-lg bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)]"
                                >
                                  {locale === 'zh' ? '标记完结' : 'Complete'}
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="text-[var(--text-2)]">
                            {rma.itemName} · {rma.quantity} {rma.unit}
                            {rma.grnNo ? ` · ${rma.grnNo}` : ''}
                            {rma.deductionAmount > 0 && !rma.apDeducted
                              ? ` · ${locale === 'zh' ? '拟冲减 ' : 'Pending offset '}${formatMoney(rma.deductionAmount)}`
                              : ''}
                          </div>
                          {rma.reason && (
                            <div className="text-[11px] text-[var(--text-3)]">
                              {rma.reason}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Purchase Invoices & Three-Way Matching Section */}
                {threeWayMatch && (
                  <ThreeWayMatchBar
                    poId={po.id}
                    defaultTaxRate={po.taxRate}
                    threeWayMatch={threeWayMatch}
                    invoices={invoices}
                    onMutated={() => {
                      void loadDetail(po.id)
                      onMutated()
                    }}
                  />
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Print Preview Modal (overlay-top & safe-area-bottom aware) */}
      {printOpen && po && (
        <div
          style={{ zIndex: drawerZ + 5 }}
          className="fixed inset-0 flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
        >
          <div
            onClick={() => setPrintOpen(false)}
            className="fixed inset-0 bg-[var(--mask)]"
          />
          <div
            role="dialog"
            aria-modal="true"
            data-back-managed="true"
            className="proc-print-area relative z-10 flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-[var(--block)]"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <div className="proc-no-print flex shrink-0 items-center justify-between border-b border-[var(--separator)] px-5 py-3.5">
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {locale === 'zh' ? '采购订单打印预览' : 'Purchase Order Print Preview'}
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white proc-hover-primary"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>{locale === 'zh' ? '立即打印' : 'Print'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintOpen(false)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] proc-hover-fill"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              <div className="flex items-start justify-between border-b border-[var(--separator)] pb-4">
                <div>
                  <div className="text-lg font-bold text-[var(--text)]">
                    {locale === 'zh' ? '采购订单 (Purchase Order)' : 'Purchase Order'}
                  </div>
                  <div className="mt-1 text-[var(--text-3)] tabular-nums">
                    {po.poNo}
                    {po.prNo ? ` · 关联请购单 ${po.prNo}` : ''}
                  </div>
                </div>
                <div className="text-right tabular-nums text-[var(--text-2)]">
                  <div>
                    {locale === 'zh' ? '下单日期：' : 'Order Date: '}
                    {po.orderDate}
                  </div>
                  <div>
                    {locale === 'zh' ? '预计交期：' : 'Expected: '}
                    {po.expectedDeliveryDate}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {locale === 'zh' ? '供应商' : 'Supplier'}
                  </div>
                  <div className="mt-0.5 font-semibold text-[var(--text)]">
                    {po.supplierName}
                  </div>
                  <div className="mt-0.5 text-[var(--text-2)]">
                    {t('quote.paymentTerms')}：{po.paymentTerms}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {locale === 'zh' ? '采购部门 / 经办人' : 'Department / Buyer'}
                  </div>
                  <div className="mt-0.5 font-semibold text-[var(--text)]">
                    {po.department} · {po.buyerName}
                  </div>
                  <div className="mt-0.5 text-[var(--text-2)]">
                    {t('quote.warranty')}：{po.warrantyTerms || '—'}
                  </div>
                </div>
              </div>

              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-y border-[var(--separator)] text-[var(--text-3)]">
                    <th className="py-2 pr-2">#</th>
                    <th className="py-2 px-2">{locale === 'zh' ? '物料及规格' : 'Item'}</th>
                    <th className="py-2 px-2 text-right">{locale === 'zh' ? '数量' : 'Qty'}</th>
                    <th className="py-2 px-2 text-right">{locale === 'zh' ? '未税单价' : 'Unit Price'}</th>
                    <th className="py-2 pl-2 text-right">{locale === 'zh' ? '含税金额' : 'Total'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {items.map((it) => (
                    <tr key={it.id}>
                      <td className="py-2 pr-2 tabular-nums">{it.lineNo}</td>
                      <td className="py-2 px-2">
                        <div className="font-medium text-[var(--text)]">{it.itemName}</div>
                        <div className="text-[11px] text-[var(--text-3)]">{it.spec}</div>
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums">
                        {it.quantity} {it.unit}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums">
                        {formatMoney(it.unitPrice)}
                      </td>
                      <td className="py-2 pl-2 text-right font-medium tabular-nums">
                        {formatMoney(it.lineTotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="flex flex-col items-end space-y-1 border-t border-[var(--separator)] pt-3 tabular-nums">
                <div className="text-[var(--text-2)]">
                  {t('quote.subtotal')}：{formatMoney(po.subtotal)}
                </div>
                <div className="text-[var(--text-2)]">
                  {t('quote.taxAmount')} ({po.taxRate}%)：{formatMoney(po.taxAmount)}
                </div>
                <div className="text-base font-bold text-[var(--text)]">
                  {t('quote.totalWithTax')}：{formatMoney(po.totalAmount)}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Standalone image lightbox fallback */}
      {lightbox && (
        <div
          style={{ zIndex: drawerZ + 8 }}
          className="fixed inset-0 flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
        >
          <div
            onClick={() => setLightbox(null)}
            className="fixed inset-0 bg-[var(--mask)]"
          />
          <div
            role="dialog"
            aria-modal="true"
            data-back-managed="true"
            className="relative z-10 flex max-h-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-[var(--block)] p-3"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="truncate text-xs font-medium text-[var(--text)]">
                {lightbox.name}
              </span>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] proc-hover-fill"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={lightbox.url}
              alt={lightbox.name}
              className="max-h-[70vh] rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </>
  )
}
