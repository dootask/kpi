import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Archive,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  FileCheck2,
  FileText,
  History,
  ListTodo,
  MapPin,
  Printer,
  RotateCcw,
  ShieldAlert,
  Stamp,
  Upload,
  X,
  XCircle,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { PrintReceiptModal } from '@/components/PrintReceiptModal'
import {
  DocTypeTag,
  ModeBadge,
  OverdueBadge,
  ProofStatusBadge,
  RequestStatusBadge,
  UsageNoBadge,
  UserChip,
} from '@/components/SealBadges'
import {
  approveRequestApi,
  archiveRequestApi,
  attachProofFilesApi,
  createUploadShortLinkApi,
  executeRequestApi,
  fetchRequestDetail,
  rejectRequestApi,
  returnOutingApi,
  uploadAttachmentApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  formatDateTimeShort,
  formatDurationHours,
  formatFileSize,
  formatMoney,
  isPreviewableImage,
} from '@/lib/domain'
import {
  confirmAction,
  downloadDooTaskFile,
  openDooTaskAddTask,
  previewDooTaskImage,
  showToast,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  AuditLogRecord,
  MeResponse,
  ReturnCondition,
  SealRequestRecord,
  UploadedFileRecord,
} from '@/lib/types'

export function RequestDetailDrawer({
  requestId,
  me,
  onClose,
  onMutated,
}: {
  requestId: string | null
  me: MeResponse | null
  onClose: () => void
  onMutated: () => void
}) {
  const { locale, t } = useLocale()
  const open = requestId !== null
  const { rendered, state } = useAnimatedPresence(open, 220)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const [detail, setDetail] = useState<SealRequestRecord | null>(null)
  const [auditLogs, setAuditLogs] = useState<Array<AuditLogRecord>>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  // Interactive panels
  const [approveComment, setApproveComment] = useState('')
  const [rejectOpen, setRejectOpen] = useState(false)
  const [rejectReason, setRejectReason] = useState('')
  const [returnOpen, setReturnOpen] = useState(false)
  const [returnCondition, setReturnCondition] =
    useState<ReturnCondition>('intact')
  const [returnNote, setReturnNote] = useState('')
  const [uploadingProof, setUploadingProof] = useState(false)
  const [printOpen, setPrintOpen] = useState(false)
  const [previewImg, setPreviewImg] = useState<{
    url: string
    name: string
  } | null>(null)
  const previewPresence = useAnimatedPresence(Boolean(previewImg), 180)
  const retainedPreviewRef = useRef<{ url: string; name: string } | null>(null)
  if (previewImg) retainedPreviewRef.current = previewImg
  const activePreviewImg = previewImg ?? retainedPreviewRef.current

  useBackLayer(open && Boolean(previewImg), () => setPreviewImg(null))
  useBackLayer(open && !previewImg, onClose)

  // Freeze content while closing so exit animation never flashes blank
  const currentDetail = detail && detail.id === requestId ? detail : null
  const frozenDetailRef = useRef<SealRequestRecord | null>(null)
  if (open && currentDetail) frozenDetailRef.current = currentDetail
  const active = open ? currentDetail : frozenDetailRef.current

  const loadDetail = useCallback(async (id: string) => {
    setLoading(true)
    try {
      const res = await fetchRequestDetail(id)
      setDetail(res.request)
      setAuditLogs(res.auditLogs ?? [])
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!requestId) return
    setApproveComment('')
    setRejectOpen(false)
    setRejectReason('')
    setReturnOpen(false)
    setReturnCondition('intact')
    setReturnNote('')
    void loadDetail(requestId)
  }, [requestId, loadDetail])

  if (!rendered) return null

  const currentUserId = me?.user.userid ?? 0
  const isAdmin = me?.isAdmin ?? false
  const isSealKeeper =
    isAdmin ||
    (active?.seals.some((s) => s.keeperId === currentUserId) ?? false)
  const canApprove =
    active?.status === 'pending' &&
    (isAdmin || active.currentApproverId === currentUserId)
  const canExecute = active?.status === 'approved' && isSealKeeper
  const canReturn = active?.status === 'checked_out' && isSealKeeper
  const canUploadProof =
    active !== null &&
    (active.status === 'stamped' || active.status === 'checked_out') &&
    (isSealKeeper || active.applicantId === currentUserId)
  const canArchive = active?.status === 'stamped' && isSealKeeper

  async function handleApprove() {
    if (!active) return
    setBusy(true)
    try {
      const res = await approveRequestApi(active.id, approveComment)
      setDetail(res.request)
      await loadDetail(active.id)
      onMutated()
      await showToast('success', '审批已通过')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleReject() {
    if (!active) return
    if (!rejectReason.trim()) {
      await showToast('warning', '请填写驳回原因')
      return
    }
    setBusy(true)
    try {
      const res = await rejectRequestApi(active.id, rejectReason.trim())
      setDetail(res.request)
      setRejectOpen(false)
      await loadDetail(active.id)
      onMutated()
      await showToast('success', '已驳回该用印申请')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleExecute() {
    if (!active) return
    const ok = await confirmAction({
      title:
        active.mode === 'outing' ? '确认外带借出印章？' : '确认已完成现场盖章？',
      content:
        active.mode === 'outing'
          ? '确认后将自动生成全年连续唯一防伪用印编号，并锁定所选印章为「已外带借出」状态（防止他人重复外带）。'
          : '确认后将自动生成全年连续唯一防伪用印编号（SEAL-YYYY-NNNN）。',
      okType: 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await executeRequestApi(active.id)
      setDetail(res.request)
      await loadDetail(active.id)
      onMutated()
      await showToast('success', `已生成防伪编号 ${res.request.usageNo}`)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleReturnOuting() {
    if (!active) return
    setBusy(true)
    try {
      const res = await returnOutingApi(active.id, {
        returnCondition,
        returnNote: returnNote.trim(),
      })
      setDetail(res.request)
      setReturnOpen(false)
      await loadDetail(active.id)
      onMutated()
      await showToast(
        'success',
        res.request.status === 'archived'
          ? '印章已验还入库并自动归档'
          : '印章已验还入库，请补传留底扫描件后完成归档',
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleUploadProof(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files
    if (!files || files.length === 0 || !active) return
    setUploadingProof(true)
    try {
      const uploadedIds: Array<string> = []
      for (const f of Array.from(files)) {
        const up = await uploadAttachmentApi(f, 'proof', active.id)
        uploadedIds.push(up.file.id)
      }
      const res = await attachProofFilesApi(active.id, uploadedIds)
      setDetail(res.request)
      await loadDetail(active.id)
      onMutated()
      await showToast('success', `已上传 ${uploadedIds.length} 份盖章留底扫描件`)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setUploadingProof(false)
      e.target.value = ''
    }
  }

  async function handleArchive() {
    if (!active) return
    const ok = await confirmAction({
      title: '确认完成用印合规归档？',
      content: `归档后单据「${active.docTitle}」（${active.requestNo}）将锁定为终态，无法再修改留底附件。`,
      okType: 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await archiveRequestApi(active.id)
      setDetail(res.request)
      await loadDetail(active.id)
      onMutated()
      await showToast('success', '已完成合规留底归档')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleOpenFile(file: UploadedFileRecord, inline: boolean) {
    try {
      const signed = await createUploadShortLinkApi(file.id, inline)
      if (inline && isPreviewableImage(file.mime)) {
        const handledByHost = await previewDooTaskImage(signed.url)
        if (!handledByHost) {
          setPreviewImg({ url: signed.url, name: file.originalName })
        }
      } else {
        await downloadDooTaskFile(signed.url, signed.filename)
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleCreateTask() {
    if (!active) return
    const lines = [
      `防伪用印编号：${active.usageNo || '待生成'}`,
      `申请单号：${active.requestNo}`,
      `文件名称：${active.docTitle}`,
      `所用印章：${active.seals.map((s) => `${s.name}(${s.sealCode})`).join('、')}`,
      `申请人：${active.applicantName}`,
      active.mode === 'outing'
        ? `外带地点：${active.outingLocation}｜预计归还：${formatDateTimeShort(active.expectedReturnAt)}`
        : `用印份数：${active.copies} 份`,
    ]
    const res = await openDooTaskAddTask({
      name: `[用印跟进] ${active.docTitle}`,
      content: lines.join('\n'),
      projectId: active.projectId,
    })
    if (res === 'unsupported') {
      await showToast('info', '请在工作台内打开以直接创建待办任务')
    }
  }

  return createPortal(
    <>
      <div className="fixed inset-0 z-[60] flex justify-end">
        <div
          data-state={state}
          onClick={onClose}
          className="sl-backdrop fixed inset-0 bg-[var(--mask)]"
        />
        <aside
          role="dialog"
          aria-modal="true"
          data-state={state}
          className="sl-drawer-panel relative z-10 flex h-full w-full max-w-[580px] flex-col bg-[var(--block)]"
          style={{ boxShadow: 'var(--drawer-shadow)' }}
        >
          {/* Drawer Header (capsule-aware) */}
          <div className="sl-drawer-header border-b border-[var(--separator)]">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] sl-hover-fill"
              aria-label="关闭"
            >
              <ArrowLeft className="h-4 w-4 md:hidden" />
              <X className="hidden h-4 w-4 md:block" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[15px] font-semibold text-[var(--text)]">
                  {active?.docTitle ?? '加载中...'}
                </span>
              </div>
              {active && (
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-3)]">
                  <span className="font-mono">{active.requestNo}</span>
                  {active.usageNo && <UsageNoBadge usageNo={active.usageNo} />}
                </div>
              )}
            </div>
            {active && (
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCreateTask()}
                  title={t('createTask')}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] sl-hover-fill"
                >
                  <ListTodo className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPrintOpen(true)}
                  title={t('printReceipt')}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] sl-hover-fill"
                >
                  <Printer className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Drawer Scroll Content (单一 --block 表面平铺，禁卡片套卡片) */}
          <div className="sl-safe-bottom min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
            {loading && !active ? (
              <div className="space-y-3">
                <div className="h-6 w-1/2 animate-pulse rounded bg-[var(--fill)]" />
                <div className="h-24 animate-pulse rounded-xl bg-[var(--fill)]" />
              </div>
            ) : active ? (
              <>
                {/* Status Banner */}
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <RequestStatusBadge status={active.status} />
                    <ModeBadge mode={active.mode} />
                    <DocTypeTag docType={active.docType} />
                    {active.isOverdue && (
                      <OverdueBadge hours={active.overdueHours} />
                    )}
                    <ProofStatusBadge
                      requireProof={active.requireProof}
                      proofCount={active.proofFileIds.length}
                    />
                  </div>

                  {active.status === 'rejected' && active.rejectReason && (
                    <div className="mt-3 flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <div className="font-semibold">驳回原因</div>
                        <div className="mt-0.5">{active.rejectReason}</div>
                      </div>
                    </div>
                  )}

                  {active.status === 'stamped' &&
                    active.requireProof &&
                    active.proofFileIds.length === 0 && (
                      <div className="mt-3 flex items-start gap-2 rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
                        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                        <div>
                          <div className="font-semibold">
                            强制留底归档门禁未满足
                          </div>
                          <div className="mt-0.5">
                            请上传盖章后的照片或 PDF 扫描件，方可点击「标记已用印归档」。
                          </div>
                        </div>
                      </div>
                    )}

                  {/* Metadata Grid */}
                  <div className="mt-3.5 grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
                    <div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        申请人 / 部门
                      </div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <UserChip
                          userid={active.applicantId}
                          name={active.applicantName}
                          avatar={active.applicantAvatar}
                        />
                        {active.department && (
                          <span className="truncate text-[11px] text-[var(--text-3)]">
                            · {active.department}
                          </span>
                        )}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        对方单位
                      </div>
                      <div className="mt-1 font-medium text-[var(--text)]">
                        {active.counterparty || '-'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        涉及金额
                      </div>
                      <div className="mt-1 font-mono font-semibold text-[var(--text)]">
                        {formatMoney(active.amount)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        用印份数 / 方式
                      </div>
                      <div className="mt-1 font-medium text-[var(--text)]">
                        {t('copiesUnit', { n: active.copies })} ·{' '}
                        {t(`method_${active.stampMethod}`)}
                      </div>
                    </div>
                  </div>

                  {/* Seals Used */}
                  <div className="mt-3.5 border-t border-[var(--separator)] pt-3">
                    <div className="text-[11px] text-[var(--text-3)]">
                      申请使用的印章
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {active.seals.map((s) => (
                        <span
                          key={s.id}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 py-1 text-xs font-medium text-[var(--text)]"
                        >
                          <Stamp className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                          <span>{s.name}</span>
                          <span className="font-mono text-[11px] text-[var(--text-3)]">
                            {s.sealCode}
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Outing Details */}
                  {active.mode === 'outing' && (
                    <div className="mt-3.5 space-y-1.5 rounded-xl bg-[var(--fill-subtle)] p-3 text-xs">
                      <div className="flex items-center gap-1.5 font-semibold text-[var(--text)]">
                        <MapPin className="h-3.5 w-3.5 text-[var(--warning-text)]" />
                        <span>外带借出详情</span>
                        {active.status === 'checked_out' && (
                          <span className="ml-auto text-[11px] font-normal text-[var(--text-3)]">
                            {t('borrowedDuration', {
                              d: formatDurationHours(
                                active.borrowedHours,
                                locale,
                              ),
                            })}
                          </span>
                        )}
                      </div>
                      <div className="text-[var(--text-2)]">
                        地点：{active.outingLocation || '-'}
                      </div>
                      <div className="flex items-center gap-1.5 text-[var(--text-2)]">
                        <span>同行监督人：</span>
                        <UserChip
                          userid={active.companionId}
                          name={active.companionName}
                          avatar={active.companionAvatar}
                          size="xs"
                        />
                      </div>
                      <div className="text-[var(--text-2)]">
                        预计归还：{formatDateTimeShort(active.expectedReturnAt)}
                      </div>
                      {active.returnedAt && (
                        <div className="text-[var(--primary-text)]">
                          已验章归还：{formatDateTimeShort(active.returnedAt)}（
                          {t(`cond_${active.returnCondition || 'intact'}`)}
                          {active.returnNote ? ` · ${active.returnNote}` : ''}）
                        </div>
                      )}
                    </div>
                  )}

                  {active.reason && (
                    <div className="mt-3 text-xs text-[var(--text-2)]">
                      <span className="text-[var(--text-3)]">用印事由：</span>
                      {active.reason}
                    </div>
                  )}
                </div>

                {/* Action Panel: Approve / Reject */}
                {canApprove && (
                  <div className="border-t border-[var(--separator)] pt-4">
                    <div className="text-xs font-semibold text-[var(--text)]">
                      审批处理
                    </div>
                    {!rejectOpen ? (
                      <div className="mt-2.5 space-y-2.5">
                        <input
                          type="text"
                          value={approveComment}
                          onChange={(e) => setApproveComment(e.target.value)}
                          placeholder="审批意见（选填）..."
                          className="sl-input"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleApprove()}
                            className="inline-flex h-9 md:h-8 flex-1 items-center justify-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground sl-hover-primary disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>{t('approve')}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setRejectOpen(true)}
                            className="inline-flex h-9 md:h-8 items-center justify-center gap-1 rounded-full bg-[var(--danger-soft)] px-4 text-xs font-medium text-[var(--danger-text)] hover:opacity-90 disabled:opacity-50"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>{t('reject')}</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-2.5 space-y-2.5">
                        <textarea
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="请填写驳回原因（必填）..."
                          className="sl-textarea"
                          rows={2}
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setRejectOpen(false)}
                            className="inline-flex h-8 items-center rounded-full bg-[var(--fill-button)] px-3.5 text-xs text-[var(--text-2)]"
                          >
                            {t('cancel')}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReject()}
                            className="inline-flex h-8 items-center rounded-full bg-[var(--danger)] px-4 text-xs font-medium text-white disabled:opacity-50"
                          >
                            确认驳回
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Action Panel: Custodian Execute (Confirm Stamping / Checkout) */}
                {canExecute && (
                  <div className="border-t border-[var(--separator)] pt-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-semibold text-[var(--text)]">
                          印章保管人操作
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                          执行后自动分配全年连续防伪用印编号（SEAL-YYYY-NNNN）
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleExecute()}
                        className="inline-flex h-9 md:h-8 shrink-0 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground sl-hover-primary disabled:opacity-50"
                      >
                        <Stamp className="h-3.5 w-3.5" />
                        <span>
                          {active.mode === 'outing'
                            ? t('confirmCheckout')
                            : t('confirmStamp')}
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Action Panel: Return Outing Seal */}
                {canReturn && (
                  <div className="border-t border-[var(--separator)] pt-4">
                    {!returnOpen ? (
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="text-xs font-semibold text-[var(--text)]">
                            外带印章验章归还
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                            确认章体完好归还后，立即释放印章锁定回到在库状态
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setReturnOpen(true)}
                          className="inline-flex h-9 md:h-8 shrink-0 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground sl-hover-primary"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>{t('confirmReturn')}</span>
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="text-xs font-semibold text-[var(--text)]">
                          验章归还登记
                        </div>
                        <div>
                          <label className="mb-1 block text-xs text-[var(--text-2)]">
                            印章验还状态
                          </label>
                          <AppSelect
                            value={returnCondition}
                            onValueChange={(v) =>
                              setReturnCondition(v as ReturnCondition)
                            }
                            options={[
                              { value: 'intact', label: t('cond_intact') },
                              { value: 'damaged', label: t('cond_damaged') },
                              { value: 'abnormal', label: t('cond_abnormal') },
                            ]}
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs text-[var(--text-2)]">
                            归还验章备注
                          </label>
                          <input
                            type="text"
                            value={returnNote}
                            onChange={(e) => setReturnNote(e.target.value)}
                            placeholder="如 印章封签完整，已核对入保险柜"
                            className="sl-input"
                          />
                        </div>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setReturnOpen(false)}
                            className="inline-flex h-8 items-center rounded-full bg-[var(--fill-button)] px-3.5 text-xs text-[var(--text-2)]"
                          >
                            {t('cancel')}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReturnOuting()}
                            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground disabled:opacity-50"
                          >
                            <ClipboardCheck className="h-3.5 w-3.5" />
                            <span>确认验章入库</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Proof Scans & Mandatory Archiving Gate */}
                <div className="border-t border-[var(--separator)] pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                      <FileCheck2 className="h-4 w-4 text-[var(--primary-text)]" />
                      <span>盖章后留底扫描件与归档</span>
                    </div>
                    {canUploadProof && (
                      <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full bg-[var(--primary-soft)] px-3 text-[11px] font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]">
                        <Upload className="h-3 w-3" />
                        <span>
                          {uploadingProof ? '上传中...' : t('uploadProof')}
                        </span>
                        <input
                          type="file"
                          accept=".jpg,.jpeg,.png,.webp,.pdf"
                          multiple
                          onChange={(e) => void handleUploadProof(e)}
                          className="hidden"
                          disabled={uploadingProof}
                        />
                      </label>
                    )}
                  </div>

                  {active.proofFiles.length === 0 ? (
                    <div className="mt-2.5 rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5 text-xs text-[var(--text-3)]">
                      尚未上传盖章后留底照片或 PDF 扫描件
                    </div>
                  ) : (
                    <div className="mt-2.5 space-y-1.5">
                      {active.proofFiles.map((f) => (
                        <div
                          key={f.id}
                          className="flex items-center justify-between gap-2 rounded-xl bg-[var(--fill-subtle)] px-3 py-2 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <FileText className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                            <div className="min-w-0">
                              <div className="truncate font-medium text-[var(--text)]">
                                {f.originalName}
                              </div>
                              <div className="text-[11px] text-[var(--text-3)]">
                                {formatFileSize(f.sizeBytes)} ·{' '}
                                {f.uploadedByName}
                              </div>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleOpenFile(f, true)}
                              className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--block)] px-2.5 text-[11px] font-medium text-[var(--text-2)] sl-hover-block"
                            >
                              <Eye className="h-3 w-3" />
                              <span>预览</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleOpenFile(f, false)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--block)] text-[var(--text-2)] sl-hover-block"
                              title="下载"
                            >
                              <Download className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {canArchive && (
                    <div className="mt-3 flex items-center justify-between gap-3 border-t border-[var(--separator)] pt-3">
                      <div className="text-[11px] text-[var(--text-3)]">
                        {active.requireProof && active.proofFileIds.length === 0
                          ? '该印章强制留底：未上传扫描件时系统将拦截归档'
                          : '核对扫描件无误后可标记为「已用印归档」'}
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleArchive()}
                        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground sl-hover-primary disabled:opacity-50"
                      >
                        <Archive className="h-3.5 w-3.5" />
                        <span>{t('markArchived')}</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Draft Files */}
                {active.draftFiles.length > 0 && (
                  <div className="border-t border-[var(--separator)] pt-4">
                    <div className="text-xs font-semibold text-[var(--text)]">
                      待盖章原文件预览（{active.draftFiles.length}）
                    </div>
                    <div className="mt-2 space-y-1.5">
                      {active.draftFiles.map((f) => (
                        <div
                          key={f.id}
                          className="flex items-center justify-between gap-2 rounded-xl bg-[var(--fill-subtle)] px-3 py-2 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <FileText className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                            <span className="truncate text-[var(--text)]">
                              {f.originalName}
                            </span>
                            <span className="shrink-0 text-[11px] text-[var(--text-3)]">
                              {formatFileSize(f.sizeBytes)}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleOpenFile(f, true)}
                            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-[var(--block)] px-2.5 text-[11px] font-medium text-[var(--text-2)] sl-hover-block"
                          >
                            <Eye className="h-3 w-3" />
                            <span>查看</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Approval Chain */}
                <div className="border-t border-[var(--separator)] pt-4">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    审批流程
                  </div>
                  <div className="mt-3 space-y-2.5">
                    {active.approvalSteps.map((st) => (
                      <div
                        key={st.step}
                        className="flex items-start justify-between gap-3 rounded-xl bg-[var(--fill-subtle)] p-2.5 text-xs"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--fill)] text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                              <span>{st.step}</span>
                            </span>
                            <span className="font-medium text-[var(--text)]">
                              {st.roleLabel}
                            </span>
                            <UserChip
                              userid={st.approverId}
                              name={st.approverName}
                              avatar={st.approverAvatar}
                              size="xs"
                            />
                          </div>
                          {st.comment && (
                            <div className="pl-7 text-[11px] text-[var(--text-2)]">
                              {st.comment}
                            </div>
                          )}
                        </div>
                        <div className="shrink-0 text-right">
                          <span
                            className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${
                              st.status === 'approved'
                                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                : st.status === 'rejected'
                                  ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                                  : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                            }`}
                          >
                            {st.status === 'approved'
                              ? '已同意'
                              : st.status === 'rejected'
                                ? '已驳回'
                                : '待审批'}
                          </span>
                          {st.actedAt && (
                            <div className="mt-0.5 text-[10px] text-[var(--text-3)]">
                              {formatDateTimeShort(st.actedAt)}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Per-Request Immutable Audit Trail */}
                {auditLogs.length > 0 && (
                  <div className="border-t border-[var(--separator)] pt-4">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                      <History className="h-3.5 w-3.5 text-[var(--text-3)]" />
                      <span>本单审计存证流水</span>
                    </div>
                    <div className="mt-2.5 space-y-2">
                      {auditLogs.map((log) => (
                        <div
                          key={log.id}
                          className="border-l-2 border-[var(--brand)]/50 pl-3 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-[var(--text)]">
                              {log.actorName} ·{' '}
                              {t(`action_${log.action}`)}
                            </span>
                            <span className="shrink-0 text-[11px] text-[var(--text-3)]">
                              {formatDateTimeShort(log.createdAt)}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-2)]">
                            {log.detail}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </div>
        </aside>
      </div>

      {/* Image Lightbox Modal */}
      {previewPresence.rendered && activePreviewImg && (
        <div
          data-state={previewPresence.state}
          className="sl-backdrop fixed inset-0 z-[95] flex items-center justify-center bg-[var(--mask)] px-4 pt-[calc(var(--overlay-top,0px)+12px)] pb-[calc(var(--safe-area-bottom,0px)+12px)]"
          onClick={() => setPreviewImg(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            data-state={previewPresence.state}
            className="sl-modal-panel relative flex max-h-full max-w-[92vw] flex-col overflow-hidden rounded-2xl bg-[var(--block)] p-2"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex shrink-0 items-center justify-between gap-4 px-2 pt-1">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewImg(null)}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] sl-hover-fill"
                  aria-label="关闭"
                >
                  <X className="h-4 w-4" />
                </button>
                <span className="truncate text-xs font-medium text-[var(--text)]">
                  {activePreviewImg.name}
                </span>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              <img
                src={activePreviewImg.url}
                alt={activePreviewImg.name}
                className="max-h-full max-w-[86vw] rounded-xl object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* A4 Print Receipt Modal */}
      <PrintReceiptModal
        open={printOpen}
        request={active}
        onClose={() => setPrintOpen(false)}
      />
    </>,
    document.body,
  )
}
