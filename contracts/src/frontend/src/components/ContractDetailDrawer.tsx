import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Download,
  Edit3,
  FolderKanban,
  Paperclip,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import {
  ContractStatusBadge,
  DirectionBadge,
  InvoiceStatusBadge,
  PlanStatusBadge,
  ProgressBar,
  UserChip,
} from '@/components/ContractBadges'
import { PlanFormModal } from '@/components/PlanFormModal'
import {
  deleteContractApi,
  deletePlanApi,
  fetchContractDetail,
  renewContractApi,
  signFileDownload,
  updateContractApi,
  uploadContractFile,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { formatMoney } from '@/lib/domain'
import {
  confirmAction,
  downloadDooTaskFile,
  openDooTaskAddTask,
  showToast,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  AuthUser,
  Contract,
  PaymentPlan,
  UploadedFileRef,
} from '@/lib/types'

interface ContractDetailDrawerProps {
  contractId: string | null
  refreshKey?: number
  currentUser: AuthUser | null
  onClose: () => void
  onEdit: (contract: Contract) => void
  onChanged: () => void
  onSelectContract: (id: string) => void
}

export function ContractDetailDrawer({
  contractId,
  refreshKey = 0,
  currentUser,
  onClose,
  onEdit,
  onChanged,
  onSelectContract,
}: ContractDetailDrawerProps) {
  const { t } = useLocale()
  const open = Boolean(contractId)
  const { rendered, state: animState } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  // 退场期间保持已加载的 contract 内容冻结，不清空、不切回 loading
  const [contract, setContract] = useState<Contract | null>(null)
  const [loading, setLoading] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [planModal, setPlanModal] = useState<{
    open: boolean
    mode: 'create' | 'edit' | 'record_payment'
    plan?: PaymentPlan | null
  }>({ open: false, mode: 'create', plan: null })

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!contractId) return
    let cancelled = false
    // 切换不同合同时才显示首次加载态，同合同刷新走静默 SWR 更新
    setLoading((prev) => (contract?.id === contractId ? prev : true))
    void fetchContractDetail(contractId)
      .then((res) => {
        if (!cancelled) setContract(res.contract)
      })
      .catch(async (err) => {
        if (!cancelled) {
          await showToast('error', (err as Error).message)
          onClose()
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [contractId, refreshKey, onClose])

  if (!rendered) return null

  const showInitialLoading = open && loading && (!contract || contract.id !== contractId)

  const canEdit = Boolean(
    currentUser &&
      contract &&
      (currentUser.isAdmin ||
        contract.ownerId === currentUser.userid ||
        contract.createdBy === currentUser.userid),
  )

  async function handleStatusAction(
    nextStatus: 'active' | 'completed' | 'terminated',
  ) {
    if (!contract) return
    const cfg =
      nextStatus === 'active'
        ? {
            title: t('confirmActivateTitle'),
            content: t('confirmActivateContent', { no: contract.contractNo }),
            okType: 'primary' as const,
          }
        : nextStatus === 'completed'
          ? {
              title: t('confirmCompleteTitle'),
              content: t('confirmCompleteContent', { no: contract.contractNo }),
              okType: 'primary' as const,
            }
          : {
              title: t('confirmTerminateTitle'),
              content: t('confirmTerminateContent', {
                no: contract.contractNo,
              }),
              okType: 'danger' as const,
            }
    const ok = await confirmAction(cfg)
    if (!ok) return
    try {
      const res = await updateContractApi(contract.id, { status: nextStatus })
      setContract(res.contract)
      onChanged()
      await showToast('success', t('savedSuccess'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleRenew() {
    if (!contract) return
    const ok = await confirmAction({
      title: t('confirmRenewTitle'),
      content: t('confirmRenewContent', { no: contract.contractNo }),
      okType: 'primary',
    })
    if (!ok) return
    try {
      const res = await renewContractApi(contract.id)
      onChanged()
      await showToast('success', `${res.contract.contractNo} 已生成`)
      onSelectContract(res.contract.id)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleDelete() {
    if (!contract) return
    const ok = await confirmAction({
      title: t('confirmDeleteTitle'),
      content: t('confirmDeleteContent', { no: contract.contractNo }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteContractApi(contract.id)
      onChanged()
      onClose()
      await showToast('success', t('delete'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleDeletePlan(plan: PaymentPlan) {
    const ok = await confirmAction({
      title: t('confirmDeletePlanTitle'),
      content: t('confirmDeletePlanContent', { stage: plan.stageName }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      const res = await deletePlanApi(plan.id)
      setContract(res.contract)
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleUploadAttachment(
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !contract) return
    setUploading(true)
    try {
      const uploaded = await uploadContractFile(file, contract.id)
      const next = [...contract.attachments, uploaded]
      const res = await updateContractApi(contract.id, { attachments: next })
      setContract(res.contract)
      onChanged()
      await showToast('success', t('savedSuccess'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setUploading(false)
    }
  }

  async function handleRemoveAttachment(fileId: string) {
    if (!contract) return
    const ok = await confirmAction({
      title: '移除附件',
      content: '确认移除该归档扫描件吗？',
      okType: 'danger',
    })
    if (!ok) return
    const next = contract.attachments.filter((f) => f.id !== fileId)
    try {
      const res = await updateContractApi(contract.id, { attachments: next })
      setContract(res.contract)
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleDownloadFile(file: UploadedFileRef) {
    try {
      const signed = await signFileDownload(file.id)
      await downloadDooTaskFile(signed.url, signed.filename)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleTriggerTask(kind: 'collection' | 'renewal') {
    if (!contract) return
    const overdueLines = (contract.plans ?? [])
      .filter((p) => p.effectiveStatus === 'overdue')
      .map(
        (p) =>
          `- ${p.stageName}：${formatMoney(p.plannedAmount, contract.currency)}（计划日期 ${p.plannedDate}，已逾期 ${p.daysOverdue} 天）`,
      )

    const counterpartyLine = [
      contract.counterpartyName,
      contract.counterpartyContact,
    ]
      .filter(Boolean)
      .join(' ')

    const name =
      kind === 'collection'
        ? `【催款跟进】${contract.contractNo} ${contract.counterpartyName}`
        : `【合同续签】${contract.contractNo} ${contract.title}`

    const content =
      kind === 'collection'
        ? [
            `合同名称：${contract.title}`,
            `相对方：${counterpartyLine}`,
            `合同总额：${formatMoney(contract.totalAmount, contract.currency)}（待收付：${formatMoney(contract.metrics.unpaidAmount, contract.currency)}）`,
            ...(overdueLines.length > 0 ? ['逾期节点：', ...overdueLines] : []),
          ].join('\n')
        : [
            `合同编号：${contract.contractNo}`,
            `合同名称：${contract.title}`,
            `相对方：${counterpartyLine}`,
            `到期日期：${contract.endDate ?? '长期有效'}`,
            `自动续约：${contract.autoRenew ? '是' : '否'}`,
            ...(contract.notes ? [`备注：${contract.notes}`] : []),
          ].join('\n')

    const res = await openDooTaskAddTask({
      name,
      content,
      projectId: contract.projectId,
    })
    if (res === 'unsupported') {
      await showToast('info', t('taskStandaloneHint'))
    }
  }

  return (
    <div
      data-state={animState}
      className="ct-backdrop fixed inset-0 z-40 flex justify-end bg-[var(--mask)]"
      onClick={onClose}
    >
      <div
        role="dialog"
        data-state={animState}
        aria-modal="true"
        className="ct-drawer-panel flex h-full w-full flex-col bg-[var(--block)] shadow-[var(--drawer-shadow)] md:max-w-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 抽屉顶栏：左侧关闭按钮，右侧避让胶囊 */}
        <div className="ct-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] ct-hover-fill"
            aria-label={t('close')}
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate text-sm font-semibold text-[var(--text)]">
                {contract?.contractNo ?? t('loading')}
              </span>
              {contract && <DirectionBadge direction={contract.direction} />}
              {contract && <ContractStatusBadge contract={contract} />}
            </div>
          </div>
          {canEdit && contract && (
            <button
              type="button"
              onClick={() => onEdit(contract)}
              className="ct-capsule-btn inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] ct-hover-fill"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('editContract')}</span>
            </button>
          )}
        </div>

        {/* 内容区 */}
        <div className="ct-safe-bottom min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 space-y-5 md:px-5">
          {showInitialLoading || !contract ? (
            <div className="p-8 text-center text-sm text-[var(--text-3)]">
              {t('loading')}
            </div>
          ) : (
            <>
              {/* 标题与履约进度 */}
              <div className="space-y-3">
                <div>
                  <h2 className="text-base font-semibold text-[var(--text)] leading-snug">
                    {contract.title}
                  </h2>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                    <span>{t(`cat_${contract.category}`)}</span>
                    <span>{contract.counterpartyName}</span>
                    {contract.autoRenew && (
                      <span className="rounded bg-[var(--primary-soft)] px-1.5 py-0.5 text-[11px] text-[var(--primary-text)]">
                        {t('autoRenewTag')}
                      </span>
                    )}
                    {contract.renewedFromNo && (
                      <span className="rounded bg-[var(--info-soft)] px-1.5 py-0.5 text-[11px] text-[var(--info-text)]">
                        {t('renewedFrom', { no: contract.renewedFromNo })}
                      </span>
                    )}
                  </div>
                </div>

                {contract.direction !== 'framework' && (
                  <div className="rounded-xl bg-[var(--block-2)] p-3 space-y-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-lg font-bold text-[var(--text)]">
                        {formatMoney(contract.totalAmount, contract.currency)}
                      </span>
                      <span className="text-xs text-[var(--text-2)]">
                        {t('paidSummary', {
                          paid: formatMoney(
                            contract.metrics.paidAmount,
                            contract.currency,
                          ),
                          total: formatMoney(
                            contract.totalAmount,
                            contract.currency,
                          ),
                          pct: contract.metrics.progressPercent,
                        })}
                      </span>
                    </div>
                    <ProgressBar percent={contract.metrics.progressPercent} />
                  </div>
                )}

                {/* DooTask 协同与状态流转按钮 */}
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleTriggerTask('collection')}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                  >
                    <Send className="h-3.5 w-3.5 shrink-0" />
                    {t('taskFollowUp')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTriggerTask('renewal')}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--info-soft)] px-3 text-xs font-medium text-[var(--info-text)]"
                  >
                    <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                    {t('taskRenewal')}
                  </button>
                  {canEdit && (
                    <>
                      {contract.status === 'draft' && (
                        <button
                          type="button"
                          onClick={() => void handleStatusAction('active')}
                          className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white ct-hover-primary"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          {t('actionActivate')}
                        </button>
                      )}
                      {contract.status === 'active' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleRenew()}
                            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ct-hover-fill"
                          >
                            <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                            {t('actionRenew')}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleStatusAction('completed')}
                            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ct-hover-fill"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                            {t('actionComplete')}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleStatusAction('terminated')
                            }
                            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                          >
                            {t('actionTerminate')}
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDelete()}
                        className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--danger-text)] ct-hover-fill"
                      >
                        <Trash2 className="h-3.5 w-3.5 shrink-0" />
                        {t('actionDelete')}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* 合同档案元数据 */}
              <div className="border-t border-[var(--separator)] pt-4 space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
                  {t('detailInfo')}
                </h3>
                <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 text-xs sm:grid-cols-2">
                  <div>
                    <div className="text-[var(--text-3)]">
                      {t('fieldCounterparty')}
                    </div>
                    <div className="mt-0.5 font-medium text-[var(--text)]">
                      {contract.counterpartyName || '-'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-3)]">
                      {t('fieldContact')}
                    </div>
                    <div className="mt-0.5 font-medium text-[var(--text)]">
                      {contract.counterpartyContact || '-'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-3)]">
                      {t('fieldOurEntity')}
                    </div>
                    <div className="mt-0.5 font-medium text-[var(--text)]">
                      {contract.ourEntity || '-'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-3)]">
                      {t('fieldProject')}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1 font-medium text-[var(--text)]">
                      {contract.projectName ? (
                        <>
                          <FolderKanban className="h-3.5 w-3.5 text-[var(--brand)] shrink-0" />
                          <span className="truncate">
                            {contract.projectName}
                          </span>
                        </>
                      ) : (
                        <span className="text-[var(--text-3)]">-</span>
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-3)]">
                      {t('fieldSignDate')} / {t('fieldStartDate')}
                    </div>
                    <div className="mt-0.5 font-medium text-[var(--text)]">
                      {contract.signDate || '-'} / {contract.startDate || '-'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-3)]">
                      {t('colExpiry')}
                    </div>
                    <div className="mt-0.5 font-medium text-[var(--text)]">
                      {contract.endDate ?? t('longTerm')}
                      {contract.metrics.daysUntilExpiry !== null && (
                        <span
                          className={`ml-1.5 text-[11px] ${
                            contract.metrics.daysUntilExpiry < 0
                              ? 'text-[var(--danger-text)]'
                              : contract.metrics.isExpiringSoon
                                ? 'text-[var(--warning-text)]'
                                : 'text-[var(--text-3)]'
                          }`}
                        >
                          (
                          {contract.metrics.daysUntilExpiry < 0
                            ? t('daysExpired', {
                                n: Math.abs(contract.metrics.daysUntilExpiry),
                              })
                            : t('daysLeft', {
                                n: contract.metrics.daysUntilExpiry,
                              })}
                          )
                        </span>
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-3)]">
                      {t('fieldOwner')}
                    </div>
                    <div className="mt-1">
                      <UserChip
                        userid={contract.ownerId}
                        name={contract.ownerName}
                        avatar={contract.ownerAvatar}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-3)]">
                      {t('fieldCcUsers')}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {contract.ccUsers.length > 0 ? (
                        contract.ccUsers.map((u) => (
                          <UserChip
                            key={u.userid}
                            userid={u.userid}
                            name={u.nickname}
                            avatar={u.avatar}
                          />
                        ))
                      ) : (
                        <span className="text-[var(--text-3)]">-</span>
                      )}
                    </div>
                  </div>
                </div>
                {contract.notes && (
                  <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-2)] whitespace-pre-wrap">
                    {contract.notes}
                  </div>
                )}
              </div>

              {/* 分期收付款计划 */}
              <div className="border-t border-[var(--separator)] pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
                    {t('detailPlans')} ({contract.plans?.length ?? 0})
                  </h3>
                  {canEdit && contract.direction !== 'framework' && (
                    <button
                      type="button"
                      onClick={() =>
                        setPlanModal({
                          open: true,
                          mode: 'create',
                          plan: null,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 py-1 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t('addPlan')}
                    </button>
                  )}
                </div>

                {!contract.plans || contract.plans.length === 0 ? (
                  <div className="rounded-xl bg-[var(--block-2)] p-4 text-center text-xs text-[var(--text-3)]">
                    {t('emptyPlans')}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {contract.plans.map((p) => (
                      <div
                        key={p.id}
                        className="rounded-xl bg-[var(--block-2)] p-3 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-sm font-medium text-[var(--text)] truncate">
                              {p.stageName}
                            </span>
                            <PlanStatusBadge
                              status={p.effectiveStatus}
                              daysOverdue={p.daysOverdue}
                            />
                            <InvoiceStatusBadge status={p.invoiceStatus} />
                          </div>
                          <span className="text-sm font-semibold text-[var(--text)]">
                            {formatMoney(p.plannedAmount, contract.currency)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-2)]">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span>
                              {t('plannedDate')}: {p.plannedDate}
                            </span>
                            {p.status === 'paid' && (
                              <span className="text-[var(--primary-text)]">
                                {t('actualDate')}: {p.actualDate} (
                                {formatMoney(
                                  p.actualAmount ?? p.plannedAmount,
                                  contract.currency,
                                )}
                                )
                              </span>
                            )}
                            {p.invoiceNo && <span>#{p.invoiceNo}</span>}
                          </div>

                          {canEdit && (
                            <div className="flex items-center gap-1.5">
                              {p.status !== 'paid' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPlanModal({
                                      open: true,
                                      mode: 'record_payment',
                                      plan: p,
                                    })
                                  }
                                  className="rounded-md bg-[var(--brand)] px-2.5 py-1 text-[11px] font-medium text-white ct-hover-primary"
                                >
                                  {t('recordPayment')}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setPlanModal({
                                    open: true,
                                    mode: 'edit',
                                    plan: p,
                                  })
                                }
                                className="rounded-md bg-[var(--fill-button)] px-2 py-1 text-[11px] text-[var(--text)] ct-hover-fill"
                              >
                                {t('editPlan')}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeletePlan(p)}
                                className="rounded-md p-1 text-[var(--text-3)] hover:text-[var(--danger-text)]"
                                aria-label={t('delete')}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                        {p.notes && (
                          <div className="text-xs text-[var(--text-3)]">
                            {p.notes}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 合同扫描件与附件 */}
              <div className="border-t border-[var(--separator)] pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
                    {t('detailAttachments')} ({contract.attachments.length})
                  </h3>
                  {canEdit && (
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 py-1 text-xs font-medium text-[var(--text)] ct-hover-fill">
                      <Upload className="h-3.5 w-3.5" />
                      <span>
                        {uploading ? t('uploading') : t('uploadFile')}
                      </span>
                      <input
                        type="file"
                        className="hidden"
                        accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.doc,.docx,.xls,.xlsx"
                        disabled={uploading}
                        onChange={handleUploadAttachment}
                      />
                    </label>
                  )}
                </div>

                {contract.attachments.length === 0 ? (
                  <div className="rounded-xl bg-[var(--block-2)] p-4 text-center text-xs text-[var(--text-3)]">
                    暂无归档扫描件
                  </div>
                ) : (
                  <div className="space-y-2">
                    {contract.attachments.map((f) => (
                      <div
                        key={f.id}
                        className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Paperclip className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                          <span className="truncate font-medium text-[var(--text)]">
                            {f.name}
                          </span>
                          <span className="shrink-0 text-[var(--text-3)]">
                            {(f.size / 1024).toFixed(1)} KB
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 ml-2">
                          <button
                            type="button"
                            onClick={() => void handleDownloadFile(f)}
                            className="inline-flex items-center gap-1 rounded-md bg-[var(--fill-button)] px-2 py-1 text-[11px] font-medium text-[var(--text)] ct-hover-fill"
                          >
                            <Download className="h-3 w-3" />
                            {t('download')}
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => void handleRemoveAttachment(f.id)}
                              className="p-1 text-[var(--text-3)] hover:text-[var(--danger-text)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {contract && (
        <PlanFormModal
          open={planModal.open}
          mode={planModal.mode}
          contractId={contract.id}
          plan={planModal.plan}
          onClose={() =>
            setPlanModal({ open: false, mode: 'create', plan: null })
          }
          onSaved={(updatedContract) => {
            setContract(updatedContract)
            onChanged()
          }}
        />
      )}
    </div>
  )
}
