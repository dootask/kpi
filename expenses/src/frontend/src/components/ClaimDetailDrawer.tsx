import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  CheckCircle2,
  ClipboardPlus,
  CreditCard,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Pencil,
  Printer,
  Send,
  Trash2,
  X,
  XCircle,
} from 'lucide-react'
import {
  CategoryTag,
  ClaimStatusBadge,
  OverLimitBadge,
  UserChip,
} from '@/components/ExpenseBadges'
import { PrintCoverModal } from '@/components/PrintCoverModal'
import {
  approveClaimApi,
  createUploadShortLinkApi,
  deleteClaimApi,
  fetchClaimDetail,
  rejectClaimApi,
  submitClaimApi,
  transferClaimApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  formatDateTime,
  formatFileSize,
  formatMoney,
} from '@/lib/domain'
import {
  confirmAction,
  openDooTaskAddTask,
  pickDooTaskUsers,
  previewDooTaskImages,
  promptDialog,
  showToast,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  ExpenseClaim,
  MeResponse,
  UploadedFileRecord,
} from '@/lib/types'

interface ClaimDetailDrawerProps {
  claimId: string | null
  me: MeResponse | null
  onClose: () => void
  onEdit: (claim: ExpenseClaim) => void
  onMutated: () => void
}

const ACTION_TEXT: Record<string, string> = {
  submit: '提交报销审批',
  resubmit: '修改后重新提交',
  approve: '审批通过',
  reject: '驳回单据',
  transfer: '转交审批人',
  pay: '财务打款核销',
}

export function ClaimDetailDrawer({
  claimId,
  me,
  onClose,
  onEdit,
  onMutated,
}: ClaimDetailDrawerProps) {
  const { t } = useLocale()
  const open = Boolean(claimId)
  const { rendered, state } = useAnimatedPresence(open, 220)

  const [claim, setClaim] = useState<ExpenseClaim | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [printOpen, setPrintOpen] = useState(false)
  const [lightbox, setLightbox] = useState<{
    url: string
    filename: string
  } | null>(null)

  // Freeze content while closing so exit animation has zero flicker
  const frozenRef = useRef<ExpenseClaim | null>(null)
  if (claim) frozenRef.current = claim
  const display = open ? (claim ?? frozenRef.current) : frozenRef.current

  useBackLayer(open && !printOpen && !lightbox, onClose)
  useBackLayer(Boolean(lightbox), () => setLightbox(null))

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const loadDetail = useCallback(async (id: string) => {
    setLoading(true)
    try {
      const res = await fetchClaimDetail(id)
      setClaim(res.claim)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (claimId) {
      void loadDetail(claimId)
    }
  }, [claimId, loadDetail])

  async function handlePreviewFile(file: UploadedFileRecord) {
    try {
      const link = await createUploadShortLinkApi(file.id, true)
      if (file.isImage) {
        const handled = await previewDooTaskImages([link.url], 0)
        if (!handled) {
          setLightbox({ url: link.url, filename: file.filename })
        }
      } else {
        window.open(link.url, '_blank', 'noopener,noreferrer')
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleApprove() {
    if (!display) return
    const ok = await confirmAction({
      title: '批准报销单',
      content: `确认批准报销单 ${display.claimNo}（报销总额 ${formatMoney(display.totalAmount)}）吗？`,
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await approveClaimApi(display.id, '审核通过')
      setClaim(res.claim)
      onMutated()
      await showToast('success', '审批通过')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleReject() {
    if (!display) return
    const reason = await promptDialog({
      title: '请输入驳回原因（必填）',
      value: '请补充合规发票或费用说明',
      placeholder: '请输入驳回原因',
      okType: 'danger',
      multiline: true,
    })
    if (!reason || !reason.trim()) return
    setBusy(true)
    try {
      const res = await rejectClaimApi(display.id, reason.trim())
      setClaim(res.claim)
      onMutated()
      await showToast('success', '已驳回报销单')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleTransfer() {
    if (!display) return
    const picked = await pickDooTaskUsers({ max: 1 })
    if (!picked || picked.length === 0) return
    setBusy(true)
    try {
      const target = picked[0]
      const res = await transferClaimApi(display.id, {
        targetUserid: target.userid,
        targetName: target.nickname,
        targetAvatar: target.avatar || '',
        comment: `转交 ${target.nickname} 审核`,
      })
      setClaim(res.claim)
      onMutated()
      await showToast('success', `已转交审批给 ${target.nickname}`)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleSubmit() {
    if (!display) return
    setBusy(true)
    try {
      const res = await submitClaimApi(display.id)
      setClaim(res.claim)
      onMutated()
      await showToast('success', '已提交审批')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete() {
    if (!display) return
    const ok = await confirmAction({
      title: '删除报销单',
      content: `确定要永久删除报销单 ${display.claimNo} 吗？删除后关联的发票号将被释放。`,
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await deleteClaimApi(display.id)
      onMutated()
      onClose()
      await showToast('success', '报销单已删除')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateFollowUpTask() {
    if (!display) return
    const lines = [
      `关联报销单：${display.claimNo}（${display.title}）`,
      `报销人：${display.applicantName} / 报销总额：${formatMoney(display.totalAmount)}`,
      display.hasOverLimit
        ? `费用超标提醒：超标 ${formatMoney(display.overLimitAmount)}，原因：${display.overLimitReason}`
        : '',
      display.loanOffsetAmount > 0
        ? `借款冲账：关联 ${display.loanNo} 冲抵 ${formatMoney(display.loanOffsetAmount)}，实际净额 ${formatMoney(display.netPayoutAmount)}`
        : '',
      '请及时核查异常票据或补充报销凭证并反馈财务。',
    ].filter(Boolean)

    const res = await openDooTaskAddTask({
      name: `[报销核查] ${display.claimNo} ${display.title}`,
      content: lines.join('\n'),
      projectId: display.projectId,
    })
    if (res === 'unsupported') {
      await showToast('info', '请在工作台内使用一键创建任务功能')
    }
  }

  if (!rendered) return null

  const isOwner = Boolean(
    display && me?.user?.userid && display.applicantId === me.user.userid,
  )
  const canApproveNow = Boolean(
    display &&
      display.status === 'pending' &&
      (me?.isAdmin || display.currentApproverId === me?.user?.userid),
  )
  const canEdit = Boolean(
    display &&
      (display.status === 'draft' || display.status === 'rejected') &&
      (isOwner || me?.isAdmin),
  )

  return (
    <>
      <div className="fixed inset-0 z-[55] flex justify-end">
        <div
          data-state={state}
          onClick={onClose}
          className="ex-backdrop fixed inset-0 bg-[var(--mask)]"
        />
        <aside
          role="dialog"
          aria-modal="true"
          data-state={state}
          className="ex-drawer-panel relative z-10 flex h-full w-full max-w-2xl flex-col bg-[var(--block)]"
          style={{ boxShadow: 'var(--drawer-shadow)' }}
        >
          {/* Drawer Header (capsule-aware) */}
          <div className="ex-drawer-header border-b border-[var(--separator)]">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] ex-hover-fill"
              aria-label="Close"
            >
              <ArrowLeft className="h-4 w-4 md:hidden" />
              <X className="hidden h-4 w-4 md:block" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-[var(--text-3)]">
                  {display?.claimNo ?? '...'}
                </span>
                {display && <ClaimStatusBadge status={display.status} />}
                {display?.hasOverLimit && (
                  <OverLimitBadge amount={display.overLimitAmount} />
                )}
              </div>
            </div>
            {display && (
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPrintOpen(true)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] ex-hover-fill"
                  title={t('actionPrintCover')}
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">A4 封面</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCreateFollowUpTask()}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] ex-hover-fill"
                  title={t('actionCreateTask')}
                >
                  <ClipboardPlus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">跟进任务</span>
                </button>
              </div>
            )}
          </div>

          {/* Drawer Scroll Content */}
          <div className="ex-safe-bottom flex-1 space-y-4 overflow-y-auto px-4 py-4 md:px-5">
            {!display && loading ? (
              <div className="py-12 text-center text-xs text-[var(--text-3)]">
                加载报销单详情中...
              </div>
            ) : !display ? null : (
              <>
                {/* Title & Meta */}
                <div>
                  <h2 className="text-base font-bold text-[var(--text)]">
                    {display.title}
                  </h2>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-2)]">
                    <UserChip
                      userid={display.applicantId}
                      name={display.applicantName}
                    />
                    {display.department && <span>部门：{display.department}</span>}
                    {display.budgetName && (
                      <span>预算池：{display.budgetName}</span>
                    )}
                    <span>创建于 {formatDateTime(display.createdAt)}</span>
                  </div>
                </div>

                {/* Financial Summary Cards */}
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-xl bg-[var(--block-2)] p-3">
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('totalAmountLabel')}
                    </div>
                    <div className="mt-1 text-base font-bold tabular-nums text-[var(--text)]">
                      {formatMoney(display.totalAmount, display.currency)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--block-2)] p-3">
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('exclTaxLabel')}
                    </div>
                    <div className="mt-1 text-sm font-semibold tabular-nums text-[var(--text)]">
                      {formatMoney(display.netExclTax, display.currency)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--block-2)] p-3">
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('deductibleTaxLabel')}
                    </div>
                    <div className="mt-1 text-sm font-semibold tabular-nums text-[var(--primary-text)]">
                      {formatMoney(display.deductibleTax, display.currency)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--primary-soft)] p-3">
                    <div className="text-[11px] text-[var(--primary-text)]">
                      {display.netPayoutAmount < 0
                        ? t('employeeRefunds')
                        : t('companyPays')}
                    </div>
                    <div
                      className={`mt-1 text-base font-bold tabular-nums ${
                        display.netPayoutAmount < 0
                          ? 'text-[var(--danger-text)]'
                          : 'text-[var(--primary-text)]'
                      }`}
                    >
                      {formatMoney(
                        Math.abs(display.netPayoutAmount),
                        display.currency,
                      )}
                    </div>
                  </div>
                </div>

                {/* Over-limit Warning Banner */}
                {display.hasOverLimit && (
                  <div className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>
                        费用超标提醒（累计超标{' '}
                        {formatMoney(display.overLimitAmount)}）
                      </span>
                    </div>
                    <div className="mt-1 text-[var(--text)]">
                      超标说明：{display.overLimitReason || '未填写说明'}
                    </div>
                  </div>
                )}

                {/* Loan Offset & Bank Info */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs">
                    <div className="font-semibold text-[var(--text)]">
                      预支借款冲账
                    </div>
                    {display.loanOffsetAmount > 0 ? (
                      <div className="mt-1.5 space-y-1 text-[var(--text-2)]">
                        <div>
                          关联借款单：
                          <span className="font-mono text-[var(--text)]">
                            {display.loanNo}
                          </span>
                        </div>
                        <div className="tabular-nums">
                          冲抵金额：
                          <strong className="text-[var(--info-text)]">
                            {formatMoney(display.loanOffsetAmount)}
                          </strong>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-1.5 text-[var(--text-3)]">
                        本次报销未关联预支借款冲账
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs">
                    <div className="flex items-center gap-1.5 font-semibold text-[var(--text)]">
                      <CreditCard className="h-3.5 w-3.5 text-[var(--text-3)]" />
                      <span>收款账户与打款凭证</span>
                    </div>
                    <div className="mt-1.5 space-y-1 text-[var(--text-2)]">
                      <div>
                        {display.bankAccountName || display.applicantName} ·{' '}
                        {display.bankName || '未填银行'}
                      </div>
                      <div className="font-mono text-[var(--text)]">
                        {display.bankAccountNo || display.bankAccountNoMasked || '-'}
                      </div>
                      {display.bankReceiptNo && (
                        <div className="font-mono text-[var(--primary-text)]">
                          批次 {display.payoutBatchNo} · 回单{' '}
                          {display.bankReceiptNo}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Items List */}
                <div>
                  <div className="mb-2 text-xs font-semibold text-[var(--text)]">
                    费用明细与进项税 ({display.items.length} 项)
                  </div>
                  <div className="space-y-2">
                    {display.items.map((it) => (
                      <div
                        key={it.id}
                        className={`rounded-xl border p-3 text-xs ${
                          it.isOverLimit
                            ? 'border-[var(--danger)]/35 bg-[var(--danger-soft)]/30'
                            : 'border-[var(--separator)] bg-[var(--block-2)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <CategoryTag category={it.category} />
                              <span className="text-[11px] text-[var(--text-3)]">
                                {it.expenseDate}
                              </span>
                              {it.isOverLimit && (
                                <OverLimitBadge amount={it.overLimitDelta} />
                              )}
                            </div>
                            <div className="mt-1 font-medium text-[var(--text)]">
                              {it.description || t(`cat_${it.category}`)}
                            </div>
                          </div>
                          <div className="shrink-0 text-right tabular-nums">
                            <div className="text-sm font-bold text-[var(--text)]">
                              {formatMoney(it.amount, display.currency)}
                            </div>
                            <div className="text-[11px] text-[var(--text-3)]">
                              {t(`inv_${it.invoiceType}`)} {it.taxRate}%
                            </div>
                          </div>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--separator)] pt-2 text-[11px] text-[var(--text-2)]">
                          <span className="font-mono">
                            发票号：{it.invoiceNo || '无'}
                          </span>
                          <span className="tabular-nums">
                            不含税 {formatMoney(it.amountExclTax)} · 可抵扣税{' '}
                            <strong className="text-[var(--primary-text)]">
                              {formatMoney(it.deductibleTax)}
                            </strong>
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Attachments (60s one-time short link preview) */}
                {display.attachments.length > 0 && (
                  <div>
                    <div className="mb-2 text-xs font-semibold text-[var(--text)]">
                      发票附件 ({display.attachments.length}) · 60秒一次性安全短链
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {display.attachments.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => void handlePreviewFile(f)}
                          className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2.5 text-left text-xs transition ex-hover-block"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            {f.isImage ? (
                              <ImageIcon className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                            ) : (
                              <FileText className="h-4 w-4 shrink-0 text-[var(--info-text)]" />
                            )}
                            <div className="min-w-0">
                              <div className="truncate font-medium text-[var(--text)]">
                                {f.filename}
                              </div>
                              <div className="text-[11px] text-[var(--text-3)]">
                                {formatFileSize(f.size)} ·{' '}
                                {f.isImage ? '弹窗预览' : '新窗打开 PDF'}
                              </div>
                            </div>
                          </div>
                          <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Serial Approvers Chain */}
                {display.approvers.length > 0 && (
                  <div>
                    <div className="mb-2 text-xs font-semibold text-[var(--text)]">
                      多级串行审批节点
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {display.approvers.map((ap, idx) => {
                        const isDone =
                          display.status === 'approved' ||
                          display.status === 'paid' ||
                          idx < display.currentStep
                        const isCurrent =
                          display.status === 'pending' &&
                          idx === display.currentStep
                        return (
                          <div
                            key={`${ap.userid}-${idx}`}
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${
                              isCurrent
                                ? 'border-[var(--warning)] bg-[var(--warning-soft)]'
                                : isDone
                                  ? 'border-[var(--brand)]/40 bg-[var(--primary-soft)]'
                                  : 'border-[var(--separator)] bg-[var(--block-2)]'
                            }`}
                          >
                            <span className="text-[10px] font-semibold text-[var(--text-3)]">
                              第{idx + 1}级
                            </span>
                            <UserChip
                              userid={ap.userid}
                              name={ap.nickname}
                              avatar={ap.avatar}
                              size="xs"
                            />
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

                {/* Approval Timeline */}
                <div>
                  <div className="mb-2 text-xs font-semibold text-[var(--text)]">
                    审批与核销时间线
                  </div>
                  {display.approvals.length === 0 ? (
                    <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-3)]">
                      暂无审批流转记录
                    </div>
                  ) : (
                    <div className="space-y-2.5 border-l-2 border-[var(--separator)] pl-3.5">
                      {display.approvals.map((ap) => (
                        <div key={ap.id} className="relative text-xs">
                          <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-[var(--brand)] ring-4 ring-[var(--block)]" />
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <UserChip
                                userid={ap.actorId}
                                name={ap.actorName}
                                size="xs"
                              />
                              <span className="font-medium text-[var(--text)]">
                                {ACTION_TEXT[ap.action] ?? ap.action}
                              </span>
                            </div>
                            <span className="text-[11px] text-[var(--text-3)]">
                              {formatDateTime(ap.createdAt)}
                            </span>
                          </div>
                          {ap.comment && (
                            <div className="mt-1 rounded-lg bg-[var(--block-2)] px-2.5 py-1.5 text-[var(--text-2)]">
                              {ap.comment}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Action Footer */}
          {display && (canApproveNow || canEdit) && (
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(16px+var(--safe-area-bottom))] md:px-5">
              {canEdit && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDelete()}
                    className="inline-flex h-10 md:h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] hover:opacity-90"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{t('actionDelete')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onEdit(display)}
                    className="inline-flex h-10 md:h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ex-hover-fill"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>{t('actionEdit')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSubmit()}
                    className="inline-flex h-10 md:h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white ex-hover-primary"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{t('actionSubmit')}</span>
                  </button>
                </>
              )}

              {canApproveNow && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleTransfer()}
                    className="inline-flex h-10 md:h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ex-hover-fill"
                  >
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                    <span>{t('actionTransfer')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleReject()}
                    className="inline-flex h-10 md:h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] hover:opacity-90"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    <span>{t('actionReject')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApprove()}
                    className="inline-flex h-10 md:h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ex-hover-primary"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{t('actionApprove')}</span>
                  </button>
                </>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* Image Preview Lightbox (via 60s one-time short link) */}
      {lightbox && (
        <div
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-[85] flex items-center justify-center bg-black/75 px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)] backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-full max-w-[92vw] flex-col overflow-hidden rounded-2xl bg-[var(--block)]"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--separator)] px-4 py-2.5 text-xs">
              <span className="truncate font-medium text-[var(--text)]">
                {lightbox.filename}
              </span>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] ex-hover-fill"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto bg-black/5 p-3">
              <img
                src={lightbox.url}
                alt={lightbox.filename}
                className="mx-auto max-h-full max-w-full rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* A4 Cover Print Modal */}
      <PrintCoverModal
        claim={display}
        open={printOpen}
        onClose={() => setPrintOpen(false)}
      />
    </>
  )
}
