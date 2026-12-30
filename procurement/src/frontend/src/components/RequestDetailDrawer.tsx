import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Award,
  Check,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  Clock,
  ExternalLink,
  GitBranch,
  Pencil,
  Plus,
  Send,
  ShoppingCart,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
  XCircle,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  ApprovalStepStatusBadge,
  PrStatusBadge,
  UrgencyBadge,
  UserChip,
} from '@/components/ProcurementBadges'
import {
  addQuoteApi,
  convertRequestToPoApi,
  deleteQuoteApi,
  deleteRequestApi,
  fetchRequestDetailApi,
  requestActionApi,
  selectWinningQuoteApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { formatMoney } from '@/lib/domain'
import { confirmAction, showToast } from '@/lib/dootask'
import { useDrawerZIndex } from '@/lib/drawer-stack'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  PrItem,
  PurchaseRequest,
  PurchaseRequestDetail,
  Supplier,
} from '@/lib/types'

export function RequestDetailDrawer({
  requestId,
  refreshKey = 0,
  suppliers,
  onClose,
  onEdit,
  onOpenOrder,
  onMutated,
}: {
  requestId: string | null
  refreshKey?: number
  suppliers: Array<Supplier>
  onClose: () => void
  onEdit: (pr: PurchaseRequest, items: Array<PrItem>) => void
  onOpenOrder: (poId: string) => void
  onMutated: () => void
}) {
  const { locale, t } = useLocale()
  const open = Boolean(requestId)
  const { rendered, state } = useAnimatedPresence(open, 200)
  const drawerZ = useDrawerZIndex(open)

  const [detail, setDetail] = useState<PurchaseRequestDetail | null>(null)
  const [busy, setBusy] = useState(false)

  // Inline quote form state
  const [quoteOpen, setQuoteOpen] = useState(false)
  const [quoteSupplierId, setQuoteSupplierId] = useState('')
  const [quoteTaxRate, setQuoteTaxRate] = useState('13')
  const [quoteDeliveryDays, setQuoteDeliveryDays] = useState('5')
  const [quotePaymentTerms, setQuotePaymentTerms] = useState('')
  const [quoteWarranty, setQuoteWarranty] = useState('')
  const [quoteNotes, setQuoteNotes] = useState('')
  const [quotePrices, setQuotePrices] = useState<Record<string, string>>({})

  // Direct supplier fallback if converting PO without quotes
  const [directSupplierId, setDirectSupplierId] = useState('')
  const [approvalComment, setApprovalComment] = useState('')

  const frozenRef = useRef<PurchaseRequestDetail | null>(null)
  if (open && detail) frozenRef.current = detail
  const display = open ? (detail ?? frozenRef.current) : frozenRef.current

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const loadSeqRef = useRef(0)

  const loadDetail = useCallback(async (id: string) => {
    const seq = ++loadSeqRef.current
    try {
      const res = await fetchRequestDetailApi(id)
      if (seq !== loadSeqRef.current) return
      setDetail(res)
    } catch (err) {
      if (seq === loadSeqRef.current) {
        await showToast('error', (err as Error).message)
      }
    }
  }, [])

  useEffect(() => {
    if (requestId) {
      setQuoteOpen(false)
      setApprovalComment('')
    }
  }, [requestId])

  useEffect(() => {
    if (requestId) {
      void loadDetail(requestId)
    }
  }, [requestId, refreshKey, loadDetail])

  useEffect(() => {
    if (!rendered) {
      setQuoteOpen(false)
      setQuoteNotes('')
    }
  }, [rendered])

  if (!rendered) return null

  const pr = display?.request
  const items = display?.items ?? []
  const quotes = display?.quotes ?? []
  const comparison = display?.comparison
  const approvalSteps = display?.approvalSteps ?? []
  const activeSuppliers = suppliers.filter((s) => s.status === 'active')

  function openQuoteForm() {
    const firstSup = activeSuppliers[0]
    setQuoteSupplierId(firstSup?.id ?? '')
    setQuotePaymentTerms(
      firstSup?.paymentTerms || (locale === 'zh' ? '月结30天' : 'Net 30'),
    )
    setQuoteTaxRate('13')
    setQuoteDeliveryDays('5')
    setQuoteWarranty(locale === 'zh' ? '3年原厂质保' : '3-year warranty')
    setQuoteNotes('')
    const priceInit: Record<string, string> = {}
    for (const it of items) {
      priceInit[it.id] = String(it.estimatedUnitPrice)
    }
    setQuotePrices(priceInit)
    setQuoteOpen(true)
  }

  async function handleAction(action: 'submit' | 'approve' | 'reject' | 'reopen') {
    if (!pr) return
    let comment = approvalComment.trim()
    if (action === 'reject') {
      const ok = await confirmAction({
        title: locale === 'zh' ? '驳回请购单' : 'Reject Purchase Request',
        content:
          locale === 'zh'
            ? `确认驳回请购单「${pr.title}」(${pr.prNo})？`
            : `Reject purchase request "${pr.title}" (${pr.prNo})?`,
        okType: 'danger',
      })
      if (!ok) return
      if (!comment) {
        comment =
          locale === 'zh' ? '预算或规格需补充调整' : 'Needs budget/spec revision'
      }
    }
    setBusy(true)
    try {
      const res = await requestActionApi(pr.id, action, comment)
      setApprovalComment('')
      const toastMsg =
        action === 'approve' && res.request.status === 'pending_approval'
          ? locale === 'zh'
            ? `当前审批节点已通过，流转至第 ${res.request.currentStepNo}/${res.request.totalSteps} 级审批`
            : `Step approved — moved to step ${res.request.currentStepNo}/${res.request.totalSteps}`
          : ({
              submit: t('toast.submitted'),
              approve: t('toast.approved'),
              reject: t('toast.rejected'),
              reopen: t('toast.saved'),
            }[action])
      await showToast('success', toastMsg)
      await loadDetail(pr.id)
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleDeletePr() {
    if (!pr) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '删除请购单' : 'Delete Request',
      content:
        locale === 'zh'
          ? `确定永久删除请购单「${pr.title}」？此操作不可撤销。`
          : `Permanently delete "${pr.title}"? This cannot be undone.`,
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await deleteRequestApi(pr.id)
      await showToast('success', t('toast.deleted'))
      onMutated()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleAddQuote() {
    if (!pr) return
    if (!quoteSupplierId) {
      await showToast(
        'warning',
        locale === 'zh' ? '请选择报价供应商' : 'Select a supplier',
      )
      return
    }
    const quoteItems = items.map((it) => ({
      prItemId: it.id,
      unitPrice: Number(quotePrices[it.id]) || 0,
    }))
    if (quoteItems.some((qi) => qi.unitPrice <= 0)) {
      await showToast(
        'warning',
        locale === 'zh'
          ? '请为所有物料填写大于 0 的报价单价'
          : 'Enter unit price > 0 for all items',
      )
      return
    }
    setBusy(true)
    try {
      await addQuoteApi(pr.id, {
        supplierId: quoteSupplierId,
        taxRate: Number(quoteTaxRate) || 0,
        deliveryDays: Number(quoteDeliveryDays) || 7,
        paymentTerms: quotePaymentTerms.trim(),
        warrantyTerms: quoteWarranty.trim(),
        notes: quoteNotes.trim(),
        items: quoteItems,
      })
      await showToast('success', t('toast.quoteAdded'))
      setQuoteOpen(false)
      await loadDetail(pr.id)
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleSelectWinner(quoteId: string) {
    if (!pr) return
    setBusy(true)
    try {
      const updated = await selectWinningQuoteApi(pr.id, quoteId)
      setDetail(updated)
      await showToast('success', t('toast.winnerSelected'))
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteQuote(quoteId: string, supplierName: string) {
    if (!pr) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '删除报价记录' : 'Remove Quote',
      content:
        locale === 'zh'
          ? `确认删除「${supplierName}」的报价？`
          : `Remove quote from "${supplierName}"?`,
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await deleteQuoteApi(pr.id, quoteId)
      await showToast('success', t('toast.deleted'))
      await loadDetail(pr.id)
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleConvertPo() {
    if (!pr) return
    const winner = quotes.find((q) => q.isSelected)
    if (!winner && !directSupplierId) {
      await showToast(
        'warning',
        locale === 'zh'
          ? '请先在比价表中选定中标供应商，或在下方选择下单供应商'
          : 'Select a winning quote or choose a supplier first',
      )
      return
    }
    const ok = await confirmAction({
      title: locale === 'zh' ? '生成采购订单' : 'Generate Purchase Order',
      content: winner
        ? locale === 'zh'
          ? `将依据中标供应商「${winner.supplierName}」报价（含税 ${formatMoney(winner.totalAmount)}）生成采购订单，并自动同步应付账款记录，是否继续？`
          : `Generate PO for winning vendor "${winner.supplierName}" (${formatMoney(winner.totalAmount)} incl. tax) and auto-create AP ledger entry?`
        : locale === 'zh'
          ? '将按当前请购明细与预估价直接生成采购订单并同步应付记录，是否继续？'
          : 'Generate PO directly from this request and auto-create AP entry?',
      okType: 'primary',
    })
    if (!ok) return

    setBusy(true)
    try {
      const res = await convertRequestToPoApi(
        pr.id,
        winner ? { quoteId: winner.id } : { supplierId: directSupplierId },
      )
      await showToast('success', t('toast.poCreated'))
      await loadDetail(pr.id)
      onMutated()
      onOpenOrder(res.order.id)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const winningQuote = quotes.find((q) => q.isSelected)
  const canEdit = pr && (pr.status === 'draft' || pr.status === 'rejected')
  const canCompare =
    pr && (pr.status === 'comparing' || pr.status === 'pending_approval')

  return (
    <div
      data-drawer-root="request-detail"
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
        className="proc-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] md:w-[820px]"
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
              <h2 className="truncate text-[15px] font-semibold leading-snug text-[var(--text)]">
                {pr?.title || (locale === 'zh' ? '请购单详情' : 'Request Detail')}
              </h2>
              {pr && <PrStatusBadge status={pr.status} />}
              {pr && <UrgencyBadge urgency={pr.urgency} />}
            </div>
            {pr && (
              <p className="truncate text-xs text-[var(--text-3)] tabular-nums">
                {pr.prNo} · {pr.department} ·{' '}
                {locale === 'zh' ? '期望交期 ' : 'Needed '}
                {pr.neededDate}
              </p>
            )}
          </div>
        </div>

        {/* Single-surface body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          {pr && (
            <div className="space-y-5">
              {/* Meta & workflow actions bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] p-3.5">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[var(--text-3)]">
                      {locale === 'zh' ? '请购人' : 'Requester'}
                    </span>
                    <UserChip userid={pr.requesterId} name={pr.requesterName} />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[var(--text-3)]">
                      {locale === 'zh' ? '审批人' : 'Approver'}
                    </span>
                    <UserChip userid={pr.approverId} name={pr.approverName} />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[var(--text-3)]">
                      {locale === 'zh' ? '预估预算' : 'Est. Total'}
                    </span>
                    <span className="font-semibold text-[var(--text)] tabular-nums">
                      {formatMoney(pr.estimatedTotal)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {canEdit && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onEdit(pr, items)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>{t('action.edit')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleAction('submit')}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors proc-hover-primary"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>{t('action.submit')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDeletePr()}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)] transition-colors hover:opacity-85"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{t('action.delete')}</span>
                      </button>
                    </>
                  )}
                  {pr.status === 'pending_approval' && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleAction('approve')}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors proc-hover-primary"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{t('action.approve')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleAction('reject')}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] transition-colors hover:opacity-85"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>{t('action.reject')}</span>
                      </button>
                    </>
                  )}
                  {pr.status === 'ordered' && pr.poId && (
                    <button
                      type="button"
                      onClick={() => onOpenOrder(pr.poId)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>
                        {locale === 'zh' ? '查看关联采购订单' : 'View Linked PO'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {pr.reason && (
                <p className="text-xs leading-relaxed text-[var(--text-2)]">
                  {pr.reason}
                </p>
              )}

              {pr.status === 'rejected' && pr.rejectReason && (
                <div className="rounded-xl bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs text-[var(--danger-text)]">
                  {locale === 'zh' ? '驳回原因：' : 'Reject reason: '}
                  {pr.rejectReason}
                </div>
              )}

              {/* Multi-Level Tiered Approval Progress Bar */}
              {approvalSteps.length > 0 && (
                <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <GitBranch className="h-4 w-4 text-[var(--primary-text)]" />
                      <h3 className="text-xs font-semibold text-[var(--text)]">
                        {locale === 'zh'
                          ? '多级金额阶梯审批进度'
                          : 'Multi-Level Approval Progress'}
                      </h3>
                      {pr.approvalTierName && (
                        <span className="rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--info-text)]">
                          {pr.approvalTierName}
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                      {locale === 'zh' ? '进度 ' : 'Progress '}
                      {approvalSteps.filter((s) => s.status === 'approved').length}/
                      {approvalSteps.length}
                    </span>
                  </div>

                  {/* Stepper Nodes */}
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    {approvalSteps.map((st) => {
                      const isDone = st.status === 'approved'
                      const isPending = st.status === 'pending'
                      const isRejected = st.status === 'rejected'
                      return (
                        <div
                          key={st.id}
                          className={`rounded-xl p-3 text-xs ${
                            isPending
                              ? 'bg-[var(--warning-soft)]'
                              : isRejected
                                ? 'bg-[var(--danger-soft)]'
                                : 'bg-[var(--block)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 font-semibold text-[var(--text)]">
                              {isDone ? (
                                <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                              ) : isPending ? (
                                <Clock className="h-4 w-4 shrink-0 text-[var(--warning-text)]" />
                              ) : isRejected ? (
                                <XCircle className="h-4 w-4 shrink-0 text-[var(--danger-text)]" />
                              ) : (
                                <Circle className="h-4 w-4 shrink-0 text-[var(--text-4)]" />
                              )}
                              <span className="truncate">
                                {st.stepNo}. {st.roleName}
                              </span>
                            </div>
                            <ApprovalStepStatusBadge status={st.status} />
                          </div>
                          <div className="mt-1.5 text-[11px] text-[var(--text-2)]">
                            {st.actedByName
                              ? `${locale === 'zh' ? '处理人：' : 'By: '}${st.actedByName}`
                              : st.approverName
                                ? `${locale === 'zh' ? '审批人：' : 'Approver: '}${st.approverName}`
                                : locale === 'zh'
                                  ? '待角色审批人处理'
                                  : 'Pending role approver'}
                          </div>
                          {st.comment && (
                            <div className="mt-1 text-[11px] text-[var(--text-3)]">
                              “{st.comment}”
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>

                  {pr.status === 'pending_approval' && (
                    <div className="flex flex-col gap-2 border-t border-[var(--separator)] pt-3 sm:flex-row sm:items-center">
                      <input
                        type="text"
                        value={approvalComment}
                        onChange={(e) => setApprovalComment(e.target.value)}
                        placeholder={
                          locale === 'zh'
                            ? '填写当前节点审批/驳回意见（可选）...'
                            : 'Enter approval or rejection comment (optional)...'
                        }
                        className="proc-input flex-1 bg-[var(--block)]"
                      />
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleAction('approve')}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white proc-hover-primary disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>
                            {locale === 'zh' ? '通过本级' : 'Approve Step'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleAction('reject')}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>{t('action.reject')}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Multi-Supplier Quote Comparison Matrix */}
              <div className="space-y-3">
                <div
                  data-section-header="quote"
                  className="flex min-h-8 items-center justify-between gap-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <ClipboardCheck className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                    <h3 className="truncate text-sm font-semibold text-[var(--text)]">
                      {t('quote.matrixTitle')}
                    </h3>
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none text-[var(--text-2)] tabular-nums">
                      <span>{quotes.length}</span>
                    </span>
                  </div>
                  {canCompare &&
                    (quoteOpen ? (
                      <button
                        type="button"
                        onClick={() => setQuoteOpen(false)}
                        className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill-button-hover)] hover:text-[var(--text)]"
                      >
                        <X className="h-3.5 w-3.5 shrink-0" />
                        <span>{t('action.collapse')}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={openQuoteForm}
                        className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
                      >
                        <Plus className="h-3.5 w-3.5 shrink-0" />
                        <span>{t('quote.addBtn')}</span>
                      </button>
                    ))}
                </div>

                {/* Inline Add Quote Form */}
                {quoteOpen && (
                  <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[var(--text)]">
                        {locale === 'zh' ? '录入供应商报价单' : 'Add Supplier Quote'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setQuoteOpen(false)}
                        className="text-xs text-[var(--text-3)] hover:text-[var(--text)]"
                      >
                        {t('action.cancel')}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div className="min-w-0 sm:col-span-2">
                        <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                          {locale === 'zh' ? '报价供应商 *' : 'Supplier *'}
                        </label>
                        <AppSelect
                          value={quoteSupplierId}
                          onValueChange={(v) => {
                            setQuoteSupplierId(v)
                            const found = activeSuppliers.find((s) => s.id === v)
                            if (found) setQuotePaymentTerms(found.paymentTerms)
                          }}
                          options={activeSuppliers.map((s) => ({
                            value: s.id,
                            label: `${s.name} (${s.computedTier}级)`,
                          }))}
                          placeholder={
                            locale === 'zh' ? '选择供应商' : 'Select supplier'
                          }
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                          {locale === 'zh' ? '税率 (%)' : 'Tax Rate (%)'}
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="any"
                          value={quoteTaxRate}
                          onChange={(e) => setQuoteTaxRate(e.target.value)}
                          className="proc-input tabular-nums"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div className="min-w-0">
                        <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                          {locale === 'zh' ? '承诺交期 (天)' : 'Lead Time (days)'}
                        </label>
                        <input
                          type="number"
                          min="1"
                          value={quoteDeliveryDays}
                          onChange={(e) => setQuoteDeliveryDays(e.target.value)}
                          className="proc-input tabular-nums"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                          {t('quote.paymentTerms')}
                        </label>
                        <input
                          type="text"
                          value={quotePaymentTerms}
                          onChange={(e) => setQuotePaymentTerms(e.target.value)}
                          className="proc-input"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                          {t('quote.warranty')}
                        </label>
                        <input
                          type="text"
                          value={quoteWarranty}
                          onChange={(e) => setQuoteWarranty(e.target.value)}
                          className="proc-input"
                        />
                      </div>
                    </div>

                    {/* Per-item unit price inputs */}
                    <div className="space-y-2 pt-1">
                      <div className="text-[11px] font-medium text-[var(--text-3)]">
                        {locale === 'zh'
                          ? '逐项未税单价 (¥)'
                          : 'Unit Prices (Excl. Tax)'}
                      </div>
                      {items.map((it) => (
                        <div
                          key={it.id}
                          className="flex items-center justify-between gap-3 rounded-lg bg-[var(--block)] px-3 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-medium text-[var(--text)]">
                              {it.itemName}
                            </div>
                            <div className="truncate text-[11px] text-[var(--text-3)] tabular-nums">
                              {it.spec} · {it.quantity} {it.unit}
                            </div>
                          </div>
                          <div className="w-32 shrink-0">
                            <input
                              type="number"
                              min="0.01"
                              step="any"
                              value={quotePrices[it.id] ?? ''}
                              onChange={(e) =>
                                setQuotePrices((prev) => ({
                                  ...prev,
                                  [it.id]: e.target.value,
                                }))
                              }
                              className="proc-input text-right tabular-nums"
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setQuoteOpen(false)}
                        className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                      >
                        {t('action.cancel')}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleAddQuote()}
                        className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white proc-hover-primary disabled:opacity-50"
                      >
                        {t('action.save')}
                      </button>
                    </div>
                  </div>
                )}

                {/* Comparison Matrix Table */}
                {quotes.length === 0 ? (
                  <div className="rounded-xl bg-[var(--block-2)] px-4 py-8 text-center text-xs text-[var(--text-3)]">
                    {t('quote.noQuotes')}
                  </div>
                ) : (
                  <div className="min-w-0 overflow-x-auto rounded-xl bg-[var(--block-2)]">
                    <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)]">
                          <th className="w-[210px] py-3 pl-4 pr-3 font-semibold text-[var(--text-2)] whitespace-nowrap align-top">
                            {locale === 'zh'
                              ? '采购物料 / 历史采购价'
                              : 'Item / Historical Price'}
                          </th>
                          {quotes.map((q) => {
                            const isLowestTotal =
                              comparison?.lowestTotalQuoteId === q.id
                            return (
                              <th
                                key={q.id}
                                className={`min-w-[165px] px-3 py-3 align-top last:pr-4 ${
                                  q.isSelected
                                    ? 'bg-[var(--primary-soft)]'
                                    : ''
                                }`}
                              >
                                <div className="flex items-start justify-between gap-1.5">
                                  <div className="min-w-0">
                                    <div className="truncate font-semibold text-[var(--text)]">
                                      {q.supplierName}
                                    </div>
                                    <div className="mt-1 flex flex-wrap items-center gap-1">
                                      {isLowestTotal && (
                                        <span className="inline-flex h-[18px] items-center rounded-full bg-[var(--primary-soft)] px-1.5 text-[10px] font-semibold leading-none text-[var(--primary-text)] whitespace-nowrap">
                                          {t('quote.lowestTotal')}
                                        </span>
                                      )}
                                      {q.isSelected && (
                                        <span className="inline-flex h-[18px] items-center gap-0.5 rounded-full bg-[var(--brand)] px-1.5 text-[10px] font-semibold leading-none text-white whitespace-nowrap">
                                          <Award className="h-2.5 w-2.5" />
                                          <span>{t('quote.winnerBadge')}</span>
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  {pr.status !== 'ordered' && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleDeleteQuote(
                                          q.id,
                                          q.supplierName,
                                        )
                                      }
                                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  )}
                                </div>
                              </th>
                            )
                          })}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {comparison?.rows.map((row) => (
                          <tr key={row.prItemId}>
                            <td className="py-3 pl-4 pr-3 align-top">
                              <div className="font-medium text-[var(--text)]">
                                {row.itemName}
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                                {row.spec ? `${row.spec} · ` : ''}
                                {row.quantity} {row.unit}
                              </div>
                              <div className="mt-1 inline-flex items-center gap-1 rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[10px] text-[var(--text-2)] tabular-nums">
                                {row.historicalPrice !== null ? (
                                  <>
                                    <span>{t('quote.historyRef')}</span>
                                    <span className="font-semibold text-[var(--text)]">
                                      {formatMoney(row.historicalPrice)}
                                    </span>
                                  </>
                                ) : (
                                  <span className="text-[var(--text-3)]">
                                    {t('quote.noHistory')}
                                  </span>
                                )}
                              </div>
                            </td>
                            {quotes.map((q) => {
                              const cell = row.cells.find(
                                (c) => c.quoteId === q.id,
                              )
                              const delta = cell?.historyDeltaPercent ?? null
                              return (
                                <td
                                  key={q.id}
                                  className={`px-3 py-3 align-top last:pr-4 ${
                                    q.isSelected
                                      ? 'bg-[var(--primary-soft)]'
                                      : ''
                                  }`}
                                >
                                  {cell && cell.unitPrice > 0 ? (
                                    <div className="space-y-1">
                                      <div className="flex items-center gap-1.5 whitespace-nowrap tabular-nums">
                                        <span className="text-[13px] font-semibold text-[var(--text)]">
                                          {formatMoney(cell.unitPrice)}
                                        </span>
                                        {cell.isLowest && (
                                          <span className="inline-flex h-[18px] items-center rounded-full bg-[var(--primary-soft)] px-1.5 text-[10px] font-semibold leading-none text-[var(--primary-text)]">
                                            {t('quote.lowestBadge')}
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[11px] text-[var(--text-3)] tabular-nums">
                                        {locale === 'zh' ? '小计 ' : 'Sub '}
                                        {formatMoney(cell.lineTotal)}
                                      </div>
                                      {delta !== null && (
                                        <div
                                          className={`inline-flex items-center gap-0.5 text-[10px] font-medium tabular-nums ${
                                            delta <= 0
                                              ? 'text-[var(--primary-text)]'
                                              : 'text-[var(--danger-text)]'
                                          }`}
                                        >
                                          {delta <= 0 ? (
                                            <TrendingDown className="h-3 w-3 shrink-0" />
                                          ) : (
                                            <TrendingUp className="h-3 w-3 shrink-0" />
                                          )}
                                          <span>
                                            {delta > 0 ? '+' : ''}
                                            {delta.toFixed(1)}%
                                            {locale === 'zh'
                                              ? ' 较历史'
                                              : ' vs hist'}
                                          </span>
                                        </div>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-[var(--text-3)]">—</span>
                                  )}
                                </td>
                              )
                            })}
                          </tr>
                        ))}

                        {/* Commercial terms rows */}
                        <tr>
                          <td className="py-2.5 pl-4 pr-3 text-[var(--text-3)] whitespace-nowrap">
                            {t('quote.deliveryDays')} / {t('quote.taxRate')}
                          </td>
                          {quotes.map((q) => (
                            <td
                              key={q.id}
                              className={`px-3 py-2.5 text-[var(--text-2)] whitespace-nowrap tabular-nums last:pr-4 ${
                                q.isSelected ? 'bg-[var(--primary-soft)]' : ''
                              }`}
                            >
                              {q.deliveryDays}
                              {t('quote.daysUnit')} · {q.taxRate}%
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2.5 pl-4 pr-3 text-[var(--text-3)] whitespace-nowrap">
                            {t('quote.paymentTerms')} / {t('quote.warranty')}
                          </td>
                          {quotes.map((q) => (
                            <td
                              key={q.id}
                              className={`px-3 py-2.5 text-[var(--text-2)] last:pr-4 ${
                                q.isSelected ? 'bg-[var(--primary-soft)]' : ''
                              }`}
                            >
                              <div>{q.paymentTerms || '—'}</div>
                              <div className="text-[11px] text-[var(--text-3)]">
                                {q.warrantyTerms || '—'}
                              </div>
                            </td>
                          ))}
                        </tr>
                        <tr className="font-semibold">
                          <td className="py-3 pl-4 pr-3 text-[var(--text)] whitespace-nowrap">
                            {t('quote.totalWithTax')}
                          </td>
                          {quotes.map((q) => {
                            const isLowestTotal =
                              comparison?.lowestTotalQuoteId === q.id
                            return (
                              <td
                                key={q.id}
                                className={`px-3 py-3 last:pr-4 ${
                                  q.isSelected ? 'bg-[var(--primary-soft)]' : ''
                                }`}
                              >
                                <div className="text-sm font-bold text-[var(--text)] tabular-nums">
                                  {formatMoney(q.totalAmount)}
                                </div>
                                <div className="text-[10px] font-normal text-[var(--text-3)] tabular-nums">
                                  {t('quote.subtotal')} {formatMoney(q.subtotal)} +{' '}
                                  {t('quote.taxAmount')} {formatMoney(q.taxAmount)}
                                </div>
                                {pr.status !== 'ordered' && (
                                  <button
                                    type="button"
                                    disabled={busy || q.isSelected}
                                    onClick={() => void handleSelectWinner(q.id)}
                                    className={`mt-2 inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                                      q.isSelected
                                        ? 'bg-[var(--brand)] text-white'
                                        : isLowestTotal
                                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]'
                                          : 'bg-[var(--fill-button)] text-[var(--text)] hover:bg-[var(--fill-button-hover)]'
                                    }`}
                                  >
                                    {q.isSelected && (
                                      <Check className="h-3 w-3" />
                                    )}
                                    <span>
                                      {q.isSelected
                                        ? t('quote.winnerBadge')
                                        : t('quote.selectWinner')}
                                    </span>
                                  </button>
                                )}
                              </td>
                            )
                          })}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Direct PO supplier selector when no quotes exist yet */}
              {pr.status === 'comparing' && quotes.length === 0 && (
                <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {locale === 'zh'
                      ? '或免比价直采：选择协议供应商直接生成订单'
                      : 'Or select a direct contract supplier to generate PO'}
                  </label>
                  <AppSelect
                    value={directSupplierId}
                    onValueChange={setDirectSupplierId}
                    options={activeSuppliers.map((s) => ({
                      value: s.id,
                      label: `${s.name} (${s.paymentTerms})`,
                    }))}
                    placeholder={
                      locale === 'zh' ? '选择供应商' : 'Select supplier'
                    }
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky footer: One-click Generate PO */}
        {pr && pr.status === 'comparing' && (
          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
            <div className="min-w-0 text-xs text-[var(--text-2)]">
              {winningQuote ? (
                <span className="truncate">
                  {locale === 'zh' ? '中标供应商：' : 'Winner: '}
                  <strong className="text-[var(--text)]">
                    {winningQuote.supplierName}
                  </strong>{' '}
                  ·{' '}
                  <span className="font-semibold text-[var(--primary-text)] tabular-nums">
                    {formatMoney(winningQuote.totalAmount)}
                  </span>
                </span>
              ) : (
                <span className="text-[var(--text-3)]">
                  {locale === 'zh'
                    ? '请先选定中标报价或直采供应商'
                    : 'Select winning quote to generate PO'}
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={busy || (!winningQuote && !directSupplierId)}
              onClick={() => void handleConvertPo()}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors proc-hover-primary disabled:opacity-50"
            >
              <ShoppingCart className="h-3.5 w-3.5" />
              <span>{t('quote.convertPo')}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
