import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Clock,
  FileCheck,
  FilePlus2,
  Lock,
  RotateCcw,
  Scale,
  Send,
  ShieldAlert,
  Wallet,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { ClaimStatusBadge, DeadlineStatusBadge, StatusPill } from '@/components/InsBadges'
import { api } from '@/lib/api'
import { confirmAction, openHostAddTask, promptDialog, showToast } from '@/lib/dootask'
import { formatDateShort, formatDateTimeShort, formatMoney, useI18n } from '@/lib/i18n'
import type { ClaimDetail, CurrentUser } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export interface ClaimDetailDrawerProps {
  open: boolean
  claimId: string | null
  user: CurrentUser | null
  onClose: () => void
  onChanged: () => void
}

type InnerTab = 'overview' | 'docs' | 'finance'

export default function ClaimDetailDrawer({
  open,
  claimId,
  user,
  onClose,
  onChanged,
}: ClaimDetailDrawerProps) {
  const { locale, t } = useI18n()
  const activeId = useFrozenSnapshot(claimId, open)
  const [detail, setDetail] = useState<ClaimDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [tab, setTab] = useState<InnerTab>('overview')
  const [busy, setBusy] = useState(false)

  // Quick action inline forms
  const [docKey, setDocKey] = useState('loss_list')
  const [docTitle, setDocTitle] = useState('')
  const [docFileName, setDocFileName] = useState('')

  const [subChannel, setSubChannel] = useState('经纪人理赔专窗')
  const [subReceipt, setSubReceipt] = useState('')

  const [dlTitle, setDlTitle] = useState('')
  const [dlDueDate, setDlDueDate] = useState('2027-04-05')
  const [dlBasis, setDlBasis] = useState('')

  const [stlYuan, setStlYuan] = useState('28000')
  const [stlDocId, setStlDocId] = useState('')
  const [stlReason, setStlReason] = useState('')

  const [rcpYuan, setRcpYuan] = useState('18000')
  const [rcpSourceKey, setRcpSourceKey] = useState('')
  const [rcpBankRef, setRcpBankRef] = useState('')
  const [rcpKind, setRcpKind] = useState<'payout' | 'fee' | 'recovery'>('payout')

  const [closeType, setCloseType] = useState<'settled' | 'denied' | 'withdrawn'>('settled')
  const [closeReason, setCloseReason] = useState('')

  const loadDetail = useCallback(async (id: string) => {
    setLoading(true)
    try {
      const res = await api.getClaim(id)
      setDetail(res)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (open && claimId) {
      setTab('overview')
      void loadDetail(claimId)
    }
  }, [open, claimId, loadDetail])

  const displayDetail = useFrozenSnapshot(detail, open)

  async function refresh() {
    if (activeId) await loadDetail(activeId)
    onChanged()
  }

  async function handleEstimate() {
    if (!displayDetail) return
    setBusy(true)
    try {
      await api.previewEstimate(displayDetail.id, {})
      await showToast(
        'success',
        locale === 'zh'
          ? '已生成透明估赔快照（估算待保险人核定，未占用保单额度）'
          : 'Transparent estimate generated (no limit consumed)',
      )
      await refresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleAddDoc() {
    if (!displayDetail || !docTitle.trim()) {
      await showToast('warning', locale === 'zh' ? '请填写材料名称' : 'Enter document title')
      return
    }
    setBusy(true)
    try {
      await api.addDocument(displayDetail.id, {
        requirement_key: docKey,
        title: docTitle.trim(),
        file_name: docFileName.trim() || `${docKey}_rev.pdf`,
        copy_type: 'copy',
        classification: 'standard',
      })
      setDocTitle('')
      setDocFileName('')
      await showToast('success', locale === 'zh' ? '已新增修订版本，未覆盖既有已提交材料' : 'New document revision added')
      await refresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleCheckDoc(docId: string) {
    setBusy(true)
    try {
      await api.checkDocument(docId, { result: 'checked', notes: '独立复核一致' })
      await showToast('success', locale === 'zh' ? '材料已核验通过' : 'Document checked')
      await refresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleRecordSubmission() {
    if (!displayDetail) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认登记材料提交回执' : 'Record Submission Receipt',
      content:
        locale === 'zh'
          ? '登记后将永久冻结本次已核验材料的版本清单，后续补件修订版不会覆盖本次提交记录。'
          : 'This freezes an immutable submission manifest; future revisions will never overwrite this record.',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.recordSubmission(displayDetail.id, {
        channel: subChannel.trim(),
        external_receipt: subReceipt.trim() || `SUB-${Date.now()}`,
        notes: '已核验材料正式递交回执留痕',
      })
      setSubReceipt('')
      await showToast('success', locale === 'zh' ? '提交回执已冻结留痕' : 'Submission receipt frozen')
      await refresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleAddDeadline() {
    if (!displayDetail || !dlTitle.trim() || !dlBasis.trim()) {
      await showToast('warning', locale === 'zh' ? '请填写期限标题与条款/通知规则依据' : 'Deadline title and rule basis are required')
      return
    }
    setBusy(true)
    try {
      await api.configureDeadline(displayDetail.id, {
        kind: 'supplement',
        title: dlTitle.trim(),
        due_at: `${dlDueDate}T10:00:00Z`,
        timezone: 'Asia/Shanghai',
        rule_basis: dlBasis.trim(),
      })
      setDlTitle('')
      setDlBasis('')
      await showToast('success', locale === 'zh' ? '人工核验期限已登记' : 'Deadline configured')
      await refresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleExtendDeadline(deadlineId: string, currentDue: string) {
    if (!displayDetail) return
    const nextDate = await promptDialog({
      title:
        locale === 'zh'
          ? `延期截止日期（原截止 ${currentDue.slice(0, 10)}）`
          : `New Due Date (Current: ${currentDue.slice(0, 10)})`,
      value: '2027-04-15',
      placeholder: 'YYYY-MM-DD',
    })
    if (!nextDate?.trim()) return
    const reason = await promptDialog({
      title:
        locale === 'zh'
          ? '请输入延期批准依据（必填）'
          : 'Extension basis / approval reason',
      value: '保险人书面同意延期',
      multiline: true,
    })
    if (!reason?.trim()) return
    setBusy(true)
    try {
      await api.extendDeadline(displayDetail.id, deadlineId, {
        new_due_at: `${nextDate.trim()}T10:00:00Z`,
        reason: reason.trim(),
      })
      await showToast('success', locale === 'zh' ? '期限已延期并保留原截止日留痕' : 'Deadline extended with history preserved')
      await refresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleRecordSettlement() {
    if (!displayDetail || !stlDocId.trim()) {
      await showToast('warning', locale === 'zh' ? '请填写保险人正式核赔文件号' : 'Insurer settlement document ID is required')
      return
    }
    setBusy(true)
    try {
      await api.recordSettlement(displayDetail.id, {
        approved_minor: Math.round((Number(stlYuan) || 0) * 100),
        insurer_document_id: stlDocId.trim(),
        reason: stlReason.trim() || '保险人正式核赔决定书',
      })
      setStlDocId('')
      setStlReason('')
      await showToast('success', locale === 'zh' ? '核赔草稿已录入，待独立复核人双人确认占额' : 'Settlement draft saved for dual review')
      await refresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleConfirmSettlement(stlId: string, amountMinor: number) {
    if (!displayDetail) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '双人独立核赔确认与原子占额' : 'Dual-Review Settlement Confirmation',
      content:
        locale === 'zh'
          ? `确认保险人核赔 ${formatMoney(amountMinor, displayDetail.currency)} 并原子扣减保单剩余额度？如超出本地剩余额度，系统将保留外部核赔事实并转入待核异常，绝不篡改保单上限。`
          : `Confirm settlement ${formatMoney(amountMinor, displayDetail.currency)} and consume policy limit atomically?`,
      okType: 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.confirmSettlement(stlId, {})
      await showToast('success', locale === 'zh' ? '双人确认完成，保单额度已原子占用' : 'Settlement confirmed & limit consumed')
      await refresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  async function handleRecordReceipt() {
    if (!displayDetail || !rcpSourceKey.trim()) {
      await showToast('warning', locale === 'zh' ? '请填写唯一银行/财务来源键以防重复计款' : 'Unique bank source key is required')
      return
    }
    setBusy(true)
    try {
      await api.recordReceipt(displayDetail.id, {
        source_key: rcpSourceKey.trim(),
        bank_reference: rcpBankRef.trim(),
        amount_minor: Math.round((Number(rcpYuan) || 0) * 100),
        kind: rcpKind,
      })
      setRcpSourceKey('')
      setRcpBankRef('')
      await showToast('success', locale === 'zh' ? '分批到账已登记，待财务独立核验' : 'Receipt recorded for finance verification')
      await refresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleVerifyReceipt(rcpId: string, amountMinor: number) {
    if (!displayDetail) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '财务独立到账核验' : 'Verify Payout Receipt',
      content:
        locale === 'zh'
          ? `确认核验实际到账 ${formatMoney(amountMinor, displayDetail.currency)}？到账核验仅结清核赔应收余额，不重复占用保单额度。`
          : `Verify receipt ${formatMoney(amountMinor, displayDetail.currency)}? This settles receivable only without double-consuming policy limits.`,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.verifyReceipt(rcpId, {})
      await showToast('success', locale === 'zh' ? '到账核验完成，应收已更新（保单额度未重复扣减）' : 'Receipt verified')
      await refresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleReverseReceipt(rcpId: string) {
    const yuan = await promptDialog({
      title:
        locale === 'zh'
          ? '请输入银行退回冲回金额（元，不得超过原核验金额）'
          : 'Reversal amount (cannot exceed original verified)',
      value: '3000',
      numeric: true,
    })
    if (!yuan?.trim()) return
    const reason = await promptDialog({
      title:
        locale === 'zh'
          ? '请输入退回凭证与原因（必填）'
          : 'Reversal evidence & reason',
      value: '银行退汇冲回',
      okType: 'danger',
      multiline: true,
    })
    if (!reason?.trim()) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认退回冲回' : 'Confirm Receipt Reversal',
      content:
        locale === 'zh'
          ? `确认冲回 ${yuan} 元？退回将恢复对应核赔应收余额，且不自动回补保单已占额度。`
          : `Reverse ${yuan}? Receivable will increase and policy limits will NOT auto-restore.`,
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.reverseReceipt(rcpId, {
        amount_minor: Math.round((Number(yuan) || 0) * 100),
        evidence_ref: `REV-${Date.now()}`,
        reason: reason.trim(),
      })
      await showToast('success', locale === 'zh' ? '退回冲回已生效，应收已回升，保单额度未自动回补' : 'Reversal recorded')
      await refresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleOpenDispute() {
    if (!displayDetail) return
    const reason = await promptDialog({
      title:
        locale === 'zh'
          ? '请输入争议/复议依据（发起后将自动开启证据冻结保全）'
          : 'Dispute / reconsideration reason (activates retention hold)',
      value: '对免赔及除外解释有异议，申请复议并保全证据',
      okType: 'warning',
      multiline: true,
    })
    if (!reason?.trim()) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '发起争议与证据冻结保全' : 'Open Dispute & Retention Hold',
      content:
        locale === 'zh'
          ? '发起争议后将自动对该案件全部证据施加冻结保全，清理任务将跳过受保全附件。'
          : 'Opening a dispute places a retention hold preventing cleanup jobs from purging claim evidence.',
      okType: 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.openDispute(displayDetail.id, {
        dispute_type: 'reconsideration',
        reason: reason.trim(),
        external_case_ref: `FY-${Date.now() % 100000}`,
      })
      await showToast('success', locale === 'zh' ? '争议已登记并开启证据冻结保全' : 'Dispute opened with retention hold')
      await refresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleCloseClaim() {
    if (!displayDetail || !closeReason.trim()) {
      await showToast('warning', locale === 'zh' ? '请填写结案结论与依据' : 'Closure reason is required')
      return
    }
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认执行案件结案' : 'Confirm Claim Closure',
      content:
        locale === 'zh'
          ? `确认按「${closeType === 'settled' ? '赔付结案' : closeType === 'denied' ? '拒赔结案' : '撤案结案'}」关闭案件 ${displayDetail.claim_code}？`
          : `Close claim ${displayDetail.claim_code} as ${closeType}?`,
      okType: closeType === 'settled' ? 'primary' : 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.closeClaim(displayDetail.id, {
        closure_type: closeType,
        reason: closeReason.trim(),
      })
      setCloseReason('')
      await showToast('success', locale === 'zh' ? '案件已按门禁结案归档' : 'Claim closed')
      await refresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleReopenClaim() {
    if (!displayDetail) return
    const reason = await promptDialog({
      title:
        locale === 'zh'
          ? '请输入复开理由与新证据说明（将关联原结案结论，不释放原已占额度）'
          : 'Reopen reason & new evidence (preserves original limits)',
      value: '补充新证据申请复开核查',
      multiline: true,
    })
    if (!reason?.trim()) return
    setBusy(true)
    try {
      await api.reopenClaim(displayDetail.id, {
        reason: reason.trim(),
        new_evidence_ref: `NEW-EV-${Date.now() % 10000}`,
      })
      await showToast('success', locale === 'zh' ? '案件已复开，原结案结论与原占额均保留留痕' : 'Claim reopened')
      await refresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const title = displayDetail
    ? `${displayDetail.claim_code} · ${displayDetail.incident_title}`
    : locale === 'zh'
      ? '理赔案件详情'
      : 'Claim Detail'
  const subtitle = displayDetail
    ? `${displayDetail.policy_code} · ${displayDetail.insurer}${displayDetail.external_case_no ? ` · ${displayDetail.external_case_no}` : ''}`
    : ''

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      widthClass="md:w-[700px]"
      footer={
        displayDetail ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void openHostAddTask({
                    name: `跟进理赔 ${displayDetail.claim_code} - ${displayDetail.incident_title}`,
                    content: `保单：${displayDetail.policy_code}\n外部案号：${displayDetail.external_case_no || '待补录'}\n状态：${displayDetail.status}\n应收余额：${formatMoney(displayDetail.financials.receivable_minor, displayDetail.currency)}`,
                  })
                }
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
              >
                <Send className="h-3.5 w-3.5" />
                {t('createTask')}
              </button>
              {displayDetail.status !== 'closed' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleOpenDispute}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                >
                  <Scale className="h-3.5 w-3.5" />
                  {t('openDispute')}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleReopenClaim}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {t('reopenClaim')}
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
            >
              {t('close')}
            </button>
          </div>
        ) : undefined
      }
    >
      {loading && !displayDetail ? (
        <div className="py-10 text-center text-xs text-[var(--text-3)]">{t('loading')}</div>
      ) : displayDetail ? (
        <div className="space-y-4">
          {/* Status & flags */}
          <div className="flex flex-wrap items-center gap-2">
            <ClaimStatusBadge status={displayDetail.status} closureType={displayDetail.closure_type} />
            {displayDetail.financials.has_retention_hold ? (
              <StatusPill label={t('retentionHoldBadge')} tone="danger" />
            ) : null}
            {displayDetail.coverage_check_status === 'outside_coverage_manual_review' ? (
              <StatusPill label={t('outsideTermHint')} tone="warning" />
            ) : null}
            {displayDetail.coverage_check_status === 'in_coverage_expired_policy' ? (
              <StatusPill label={t('expiredInTermHint')} tone="info" />
            ) : null}
          </div>

          {/* Inner segmented tabs (concentric radii: rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
          <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
            {(
              [
                ['overview', locale === 'zh' ? '案情与估赔' : 'Overview & Estimate'],
                ['docs', locale === 'zh' ? '材料与期限' : 'Docs & Deadlines'],
                ['finance', locale === 'zh' ? '核赔与到账' : 'Settlement & Payouts'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`inline-flex h-[28px] items-center rounded-[10px] px-3 text-xs font-medium transition-colors ${
                  tab === k
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={tab === k ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                {lbl}
              </button>
            ))}
          </div>

          {tab === 'overview' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--block-2)] p-3.5 text-xs sm:grid-cols-4">
                <div>
                  <div className="text-[var(--text-3)]">{locale === 'zh' ? '符合范围损失' : 'Eligible Loss'}</div>
                  <div className="mt-0.5 font-semibold tabular-nums text-[var(--text)]">
                    {formatMoney(displayDetail.eligible_minor, displayDetail.currency)}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{locale === 'zh' ? '保单剩余累计' : 'Policy Remaining'}</div>
                  <div className="mt-0.5 font-semibold tabular-nums text-[var(--primary-text)]">
                    {formatMoney(displayDetail.coverage_aggregate_remaining_minor, displayDetail.currency)}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{locale === 'zh' ? '已确认核赔' : 'Confirmed'}</div>
                  <div className="mt-0.5 font-semibold tabular-nums text-[var(--text)]">
                    {formatMoney(displayDetail.financials.confirmed_settlement_minor, displayDetail.currency)}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{locale === 'zh' ? '待收应收余额' : 'Receivable'}</div>
                  <div className="mt-0.5 font-semibold tabular-nums text-[var(--warning-text)]">
                    {formatMoney(displayDetail.financials.receivable_minor, displayDetail.currency)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
                <div>
                  <span className="text-[var(--text-3)]">{locale === 'zh' ? '事发时间：' : 'Occurred: '}</span>
                  <span className="text-[var(--text)] tabular-nums">{formatDateTimeShort(displayDetail.occurred_at)}</span>
                </div>
                <div>
                  <span className="text-[var(--text-3)]">{locale === 'zh' ? '事发地点（脱敏）：' : 'Location: '}</span>
                  <span className="text-[var(--text)]">{displayDetail.location_redacted || '—'}</span>
                </div>
                <div>
                  <span className="text-[var(--text-3)]">{locale === 'zh' ? '涉事标的：' : 'Subject: '}</span>
                  <span className="text-[var(--text)]">{displayDetail.subject_ref || '—'}</span>
                </div>
                <div>
                  <span className="text-[var(--text-3)]">{locale === 'zh' ? '经办人：' : 'Owner: '}</span>
                  <span className="text-[var(--text)]">{displayDetail.owner_name}</span>
                </div>
              </div>

              {displayDetail.coverage_check_notes ? (
                <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-2)]">
                  <span className="font-medium text-[var(--text)]">{locale === 'zh' ? '保障匹配说明：' : 'Coverage Note: '}</span>
                  {displayDetail.coverage_check_notes}
                </div>
              ) : null}

              {/* Privacy partition */}
              <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text)]">
                    <Lock className="h-3.5 w-3.5 text-[var(--text-3)]" />
                    {locale === 'zh' ? '伤情摘要与受益人独立隐私区' : 'Protected Injury & Beneficiary Scope'}
                  </span>
                  <StatusPill
                    label={displayDetail.privacy_redacted ? t('privacyRedactedBadge') : locale === 'zh' ? '已授权可见' : 'Authorized'}
                    tone={displayDetail.privacy_redacted ? 'warning' : 'success'}
                  />
                </div>
                {displayDetail.privacy_redacted ? (
                  <p className="mt-1 text-[var(--text-3)]">
                    {locale === 'zh'
                      ? '当前账号无独立伤情/受益信息授权，敏感字段与限权附件已在服务端完全过滤且不泄漏数量。'
                      : 'Restricted fields and sensitive attachments are filtered server-side without leaking counts.'}
                  </p>
                ) : (
                  <div className="mt-1.5 space-y-1 text-[var(--text-2)]">
                    <div>{locale === 'zh' ? '伤情摘要：' : 'Injury: '}{displayDetail.injury_summary || '无'}</div>
                    <div>{locale === 'zh' ? '受益信息：' : 'Beneficiary: '}{displayDetail.beneficiary_info || '无'}</div>
                  </div>
                )}
              </div>

              {/* Transparent Estimate section */}
              <div className="space-y-2.5 border-t border-[var(--separator)] pt-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
                    {locale === 'zh' ? '透明估赔测算（不占额、不生成到账）' : 'Transparent Recovery Estimate'}
                  </h3>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleEstimate}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white ins-hover-primary disabled:opacity-50"
                  >
                    <Calculator className="h-3.5 w-3.5" />
                    {t('runEstimate')}
                  </button>
                </div>

                {displayDetail.estimates.length === 0 ? (
                  <p className="text-xs text-[var(--text-3)]">{t('noData')}</p>
                ) : (
                  displayDetail.estimates.map((est) => (
                    <div key={est.id} className="space-y-1.5 rounded-xl bg-[var(--block-2)] p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-semibold text-sm tabular-nums text-[var(--text)]">
                          {est.result.manual_assessment_required
                            ? t('manualAssessmentBadge')
                            : formatMoney(est.result.estimated_minor ?? 0, displayDetail.currency)}
                        </div>
                        <StatusPill
                          label={est.result.manual_assessment_required ? t('manualAssessmentBadge') : t('estimateBadge')}
                          tone="warning"
                        />
                      </div>
                      <div className="font-mono text-[11px] text-[var(--text-2)]">{est.result.formula_display}</div>
                      {est.result.manual_reason ? (
                        <div className="text-[var(--warning-text)]">{est.result.manual_reason}</div>
                      ) : null}
                      <div className="text-[11px] text-[var(--text-3)]">{est.result.disclaimer}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : null}

          {tab === 'docs' ? (
            <div className="space-y-4">
              {/* Add document revision */}
              <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3">
                <div className="text-xs font-medium text-[var(--text)]">
                  {t('addDocument')}（{locale === 'zh' ? '自动递增修订版，不覆盖已提交清单' : 'Auto-increments revision'}）
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <AppSelect
                    value={docKey}
                    onValueChange={setDocKey}
                    options={[
                      { value: 'claim_form', label: 'claim_form · 索赔申请书' },
                      { value: 'loss_list', label: 'loss_list · 损失清单' },
                      { value: 'scene_photos', label: 'scene_photos · 现场照片' },
                      { value: 'cause_report', label: 'cause_report · 原因证明' },
                    ]}
                  />
                  <input
                    className="ins-input"
                    value={docTitle}
                    onChange={(e) => setDocTitle(e.target.value)}
                    placeholder={locale === 'zh' ? '材料说明' : 'Document title'}
                  />
                  <input
                    className="ins-input"
                    value={docFileName}
                    onChange={(e) => setDocFileName(e.target.value)}
                    placeholder="revision.pdf"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleAddDoc}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                  >
                    <FilePlus2 className="h-3.5 w-3.5" />
                    {t('addDocument')}
                  </button>
                </div>
              </div>

              {/* Document revisions list */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-[var(--text-3)]">
                  {locale === 'zh' ? '材料版本清单' : 'Document Revisions'} ({displayDetail.documents.length})
                </h4>
                {displayDetail.documents.map((doc) => (
                  <div key={doc.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-[var(--text)]">
                        [{doc.requirement_key} · v{doc.revision_no}] {doc.title}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                        {doc.file_name || '—'} · {doc.uploaded_by_name}
                        {doc.checked_by_name ? ` · 核验：${doc.checked_by_name}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusPill
                        label={doc.status}
                        tone={doc.status === 'submitted' || doc.status === 'accepted' ? 'success' : doc.status === 'checked' ? 'info' : 'neutral'}
                      />
                      {doc.status === 'draft' && (user?.is_reviewer || user?.is_admin) ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleCheckDoc(doc.id)}
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-[11px] font-medium text-[var(--text)]"
                        >
                          <FileCheck className="h-3 w-3" />
                          {t('checkDocument')}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>

              {/* Immutable submission receipts */}
              <div className="space-y-2 border-t border-[var(--separator)] pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-[var(--text-3)]">
                    {locale === 'zh' ? '已冻结提交回执（不可被新版本覆盖）' : 'Frozen Submission Manifests'}
                  </h4>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input className="ins-input" value={subChannel} onChange={(e) => setSubChannel(e.target.value)} placeholder="提交渠道" />
                  <input className="ins-input" value={subReceipt} onChange={(e) => setSubReceipt(e.target.value)} placeholder="外部回执号" />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleRecordSubmission}
                    className="inline-flex h-10 md:h-8 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                  >
                    {t('recordSubmission')}
                  </button>
                </div>
                {displayDetail.submissions.map((sub) => (
                  <div key={sub.id} className="rounded-xl bg-[var(--block-2)] p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--text)]">
                        {sub.external_receipt || sub.id} · {sub.channel}
                      </span>
                      <span className="text-[var(--text-3)] tabular-nums">{formatDateTimeShort(sub.submitted_at)}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {sub.manifest.map((m, idx) => (
                        <StatusPill key={idx} label={`${m.requirement_key} v${m.revision_no}`} tone="info" />
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {/* Deadlines with timezone, rule_basis & last_verified_on */}
              <div className="space-y-2 border-t border-[var(--separator)] pt-3">
                <h4 className="text-xs font-semibold text-[var(--text-3)]">
                  {locale === 'zh' ? '人工核验期限与延期留痕' : 'Manually Verified Deadlines'}
                </h4>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input className="ins-input" value={dlTitle} onChange={(e) => setDlTitle(e.target.value)} placeholder="期限事项" />
                  <input type="date" className="ins-input" value={dlDueDate} onChange={(e) => setDlDueDate(e.target.value)} />
                  <input className="ins-input" value={dlBasis} onChange={(e) => setDlBasis(e.target.value)} placeholder="规则依据（条款/补件函）" />
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleAddDeadline}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                  >
                    <Clock className="h-3.5 w-3.5" />
                    {t('addDeadline')}
                  </button>
                </div>
                {displayDetail.deadlines.map((dl) => (
                  <div key={dl.id} className="space-y-1 rounded-xl bg-[var(--block-2)] p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--text)]">{dl.title}</span>
                      <div className="flex items-center gap-1.5">
                        <DeadlineStatusBadge status={dl.status} />
                        <button
                          type="button"
                          onClick={() => handleExtendDeadline(dl.id, dl.due_at)}
                          className="inline-flex h-6 items-center rounded-md bg-[var(--fill-button)] px-2 text-[11px] text-[var(--text)]"
                        >
                          {t('extendDeadline')}
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-2)] tabular-nums">
                      <span>{t('currentDueLabel')}: {formatDateShort(dl.due_at)}</span>
                      <span>{t('originalDueLabel')}: {formatDateShort(dl.original_due_at)}</span>
                      <span>{t('timezoneLabel')}: {dl.timezone}</span>
                      <span>{t('lastVerifiedLabel')}: {dl.last_verified_on || '—'} ({dl.verified_by_name})</span>
                    </div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('ruleBasisLabel')}: {dl.rule_basis}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {tab === 'finance' ? (
            <div className="space-y-4">
              {/* Record settlement */}
              <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3">
                <div className="text-xs font-medium text-[var(--text)]">
                  {t('recordSettlement')}（{locale === 'zh' ? '须附保险人正式文件，待双人复核原子占额' : 'Requires insurer doc + dual review'}）
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input type="number" className="ins-input" value={stlYuan} onChange={(e) => setStlYuan(e.target.value)} placeholder="核赔金额(元)" />
                  <input className="ins-input" value={stlDocId} onChange={(e) => setStlDocId(e.target.value)} placeholder="保险人核赔文件号 *" />
                  <input className="ins-input" value={stlReason} onChange={(e) => setStlReason(e.target.value)} placeholder="核赔理由与扣减说明" />
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleRecordSettlement}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {t('recordSettlement')}
                  </button>
                </div>
              </div>

              {/* Settlements list */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-[var(--text-3)]">
                  {locale === 'zh' ? '核赔记录与双人占额' : 'Settlements & Dual Review'}
                </h4>
                {displayDetail.settlements.length === 0 ? (
                  <p className="text-xs text-[var(--text-3)]">{t('noData')}</p>
                ) : (
                  displayDetail.settlements.map((stl) => (
                    <div key={stl.id} className="space-y-1.5 rounded-xl bg-[var(--block-2)] p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold tabular-nums text-[var(--text)]">
                          v{stl.revision_no} · {formatMoney(stl.approved_minor, stl.currency)}
                        </span>
                        <div className="flex items-center gap-2">
                          <StatusPill
                            label={stl.status}
                            tone={
                              stl.status === 'confirmed' || stl.status === 'adjusted'
                                ? 'success'
                                : stl.status === 'pending_limit_exception'
                                  ? 'danger'
                                  : 'warning'
                            }
                          />
                          {stl.status === 'draft' && (user?.is_reviewer || user?.is_admin) ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleConfirmSettlement(stl.id, stl.approved_minor)}
                              className="inline-flex h-7 items-center rounded-lg bg-[var(--brand)] px-2.5 text-[11px] font-medium text-white"
                            >
                              {t('confirmSettlement')}
                            </button>
                          ) : null}
                        </div>
                      </div>
                      <div className="text-[11px] text-[var(--text-2)]">
                        {locale === 'zh' ? '文件：' : 'Doc: '}{stl.insurer_document_id} · {locale === 'zh' ? '起草：' : 'Drafted: '}{stl.drafted_by_name}
                        {stl.confirmed_by_name ? ` · 复核：${stl.confirmed_by_name}` : ''}
                      </div>
                      {stl.exception_reason ? (
                        <div className="flex items-start gap-1.5 rounded-lg bg-[var(--danger-soft)] p-2 text-[11px] text-[var(--danger-text)]">
                          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>{stl.exception_reason}</span>
                        </div>
                      ) : null}
                    </div>
                  ))
                )}
              </div>

              {/* Record phased receipt */}
              <div className="space-y-2 border-t border-[var(--separator)] pt-3">
                <h4 className="text-xs font-semibold text-[var(--text-3)]">
                  {locale === 'zh' ? '分批到账核验（仅结应收，不重复占额）' : 'Phased Receipts (Settles Receivable Only)'}
                </h4>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                  <input type="number" className="ins-input" value={rcpYuan} onChange={(e) => setRcpYuan(e.target.value)} placeholder="到账金额(元)" />
                  <input className="ins-input" value={rcpSourceKey} onChange={(e) => setRcpSourceKey(e.target.value)} placeholder="银行来源键(防重) *" />
                  <input className="ins-input" value={rcpBankRef} onChange={(e) => setRcpBankRef(e.target.value)} placeholder="银行回单号" />
                  <AppSelect
                    value={rcpKind}
                    onValueChange={(v) => setRcpKind(v as 'payout' | 'fee' | 'recovery')}
                    options={[
                      { value: 'payout', label: locale === 'zh' ? '赔款到账' : 'Payout' },
                      { value: 'fee', label: locale === 'zh' ? '理赔费用（分列）' : 'Fee (Separate)' },
                      { value: 'recovery', label: locale === 'zh' ? '追偿款' : 'Recovery' },
                    ]}
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleRecordReceipt}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                  >
                    <Wallet className="h-3.5 w-3.5" />
                    {t('recordReceipt')}
                  </button>
                </div>

                {displayDetail.receipts.map((rcp) => (
                  <div key={rcp.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs">
                    <div>
                      <div className="font-semibold tabular-nums text-[var(--text)]">
                        {formatMoney(rcp.amount_minor, rcp.currency)} · {rcp.kind}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                        {rcp.source_key} · {rcp.bank_reference || '—'} · {rcp.received_on}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <StatusPill
                        label={rcp.status}
                        tone={rcp.status === 'verified' ? 'success' : rcp.status === 'pending_allocation_exception' ? 'danger' : 'warning'}
                      />
                      {rcp.status === 'recorded' && (user?.is_finance || user?.is_admin) ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleVerifyReceipt(rcp.id, rcp.amount_minor)}
                          className="inline-flex h-7 items-center rounded-lg bg-[var(--brand)] px-2.5 text-[11px] font-medium text-white"
                        >
                          {t('verifyReceipt')}
                        </button>
                      ) : null}
                      {rcp.status === 'verified' && rcp.kind === 'payout' && (user?.is_finance || user?.is_reviewer || user?.is_admin) ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleReverseReceipt(rcp.id)}
                          className="inline-flex h-7 items-center rounded-lg bg-[var(--danger-soft)] px-2.5 text-[11px] font-medium text-[var(--danger-text)]"
                        >
                          {t('reverseReceipt')}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>

              {/* Closure gate */}
              {displayDetail.status !== 'closed' && (user?.is_reviewer || user?.is_admin) ? (
                <div className="space-y-2 border-t border-[var(--separator)] pt-3">
                  <h4 className="text-xs font-semibold text-[var(--text-3)]">
                    {locale === 'zh' ? '结案门禁归档（赔付须应收为 0 且无未决争议）' : 'Gated Claim Closure'}
                  </h4>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <AppSelect
                      value={closeType}
                      onValueChange={(v) => setCloseType(v as 'settled' | 'denied' | 'withdrawn')}
                      options={[
                        { value: 'settled', label: locale === 'zh' ? '赔付结案（须应收=0）' : 'Settled (Receivable=0)' },
                        { value: 'denied', label: locale === 'zh' ? '拒赔结案（不计已获赔）' : 'Denied (Excluded)' },
                        { value: 'withdrawn', label: locale === 'zh' ? '撤案结案' : 'Withdrawn' },
                      ]}
                    />
                    <input
                      className="ins-input sm:col-span-2"
                      value={closeReason}
                      onChange={(e) => setCloseReason(e.target.value)}
                      placeholder={locale === 'zh' ? '结案结论与书面依据 *' : 'Closure conclusion *'}
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleCloseClaim}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {t('closeClaim')}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </DrawerShell>
  )
}
