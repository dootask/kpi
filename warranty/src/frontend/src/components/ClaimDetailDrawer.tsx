import React, { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Download,
  FileCheck2,
  Paperclip,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Upload,
  Wrench,
} from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import { hostConfirm, hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type {
  AiBriefResponse,
  AuthUser,
  ClaimDetailResponse,
  PolicyRecord,
  RepairActionRecord,
} from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  claimStatusTone,
  FieldLabel,
  formatYuan,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
  StatusPill,
  verdictTone,
} from './CommonUI'

type DetailSection =
  | 'overview'
  | 'eligibility'
  | 'authorize'
  | 'repair'
  | 'replace'
  | 'confirm'
  | 'attachments'
  | 'ai'

export default function ClaimDetailDrawer({
  open,
  claimId,
  onClose,
  policies,
  currentUser,
  onMutated,
}: {
  open: boolean
  claimId: string | null
  onClose: () => void
  policies: PolicyRecord[]
  currentUser: AuthUser | null
  onMutated: () => void
}) {
  const { t, lang } = useI18n()
  const activeClaimId = useFrozenSnapshot(claimId, open)
  const [detail, setDetail] = useState<ClaimDetailResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [section, setSection] = useState<DetailSection>('overview')
  const [busy, setBusy] = useState(false)

  // Eligibility form
  const [elgPolicyId, setElgPolicyId] = useState('')
  const [elgPurchaseDate, setElgPurchaseDate] = useState('')
  const [elgProofStatus, setElgProofStatus] = useState('verified')
  const [elgProofRef, setElgProofRef] = useState('')
  const [elgExclusion, setElgExclusion] = useState(false)
  const [elgExclusionDetail, setElgExclusionDetail] = useState('')

  // Authorization form
  const [authServiceMode, setAuthServiceMode] = useState('onsite_repair')
  const [authType, setAuthType] = useState('visit')
  const [authItemName, setAuthItemName] = useState('')
  const [authPartCode, setAuthPartCode] = useState('')
  const [authQty, setAuthQty] = useState('1')
  const [authAmountYuan, setAuthAmountYuan] = useState('300')
  const [authConsent, setAuthConsent] = useState(true)
  const [authNotes, setAuthNotes] = useState('')

  // Repair form
  const [repAuthId, setRepAuthId] = useState('')
  const [repParentId, setRepParentId] = useState('')
  const [repDetail, setRepDetail] = useState('')
  const [repPartName, setRepPartName] = useState('')
  const [repPartSerial, setRepPartSerial] = useState('')
  const [repOldRecovered, setRepOldRecovered] = useState(true)
  const [repOldSerial, setRepOldSerial] = useState('')
  const [repConsumeQty, setRepConsumeQty] = useState('1')
  const [repLaborYuan, setRepLaborYuan] = useState('180')
  const [repPartsYuan, setRepPartsYuan] = useState('0')
  const [repTestResult, setRepTestResult] = useState('passed')
  const [repTestNotes, setRepTestNotes] = useState('')
  const [repWaiverReason, setRepWaiverReason] = useState('')

  // Replacement form
  const [rplAuthId, setRplAuthId] = useState('')
  const [rplNewSerial, setRplNewSerial] = useState('')
  const [rplReturnStatus, setRplReturnStatus] = useState('pending')
  const [rplNotes, setRplNotes] = useState('')

  // Customer confirmation form
  const [cnfName, setCnfName] = useState('')
  const [cnfChannel, setCnfChannel] = useState('phone')
  const [cnfConfirmed, setCnfConfirmed] = useState(true)
  const [cnfScore, setCnfScore] = useState('5')
  const [cnfFeedback, setCnfFeedback] = useState('')

  // AI Brief (strictly read-only)
  const [aiBrief, setAiBrief] = useState<AiBriefResponse | null>(null)

  const loadDetail = useCallback(async (id: string) => {
    setLoading(true)
    try {
      const res = await api.getClaim(id)
      setDetail(res)
      setElgPolicyId(
        res.claim.eligibilityPolicyId ||
          res.asset?.policyId ||
          policies[0]?.id ||
          '',
      )
      setElgPurchaseDate(res.claim.purchaseDate || res.asset?.purchaseDate || '')
      setElgProofRef(res.asset?.salesProofRef || '')
      setAuthServiceMode(res.claim.serviceMode || 'onsite_repair')
      setCnfName(res.claim.customerName || '')
      const usableAuth = res.authorizations.find((a) => a.remainingQty > 0)
      setRepAuthId(usableAuth ? usableAuth.id : '')
      setRplAuthId(usableAuth ? usableAuth.id : '')
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [policies])

  useEffect(() => {
    if (open && claimId) {
      setSection('overview')
      setAiBrief(null)
      setRepParentId('')
      void loadDetail(claimId)
    }
  }, [open, claimId, loadDetail])

  const loadAiBrief = async () => {
    if (!detail) return
    setBusy(true)
    try {
      const b = await api.getAiBrief(detail.claim.id)
      setAiBrief(b)
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const refreshAll = async () => {
    if (activeClaimId) {
      await loadDetail(activeClaimId)
    }
    onMutated()
  }

  const handleEligibility = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!detail) return
    setBusy(true)
    try {
      const res = await api.checkEligibility(detail.claim.id, {
        policyId: elgPolicyId,
        purchaseDate: elgPurchaseDate,
        proofStatus: elgProofStatus,
        proofRef: elgProofRef.trim(),
        exclusionTriggered: elgExclusion,
        exclusionDetail: elgExclusionDetail.trim(),
      })
      await hostToast(
        'success',
        lang === 'zh'
          ? `资格核验完成：${t(`verdict_${res.eligibilityCheck.verdict}`)}`
          : `Eligibility verdict: ${res.eligibilityCheck.verdict}`,
      )
      await refreshAll()
      setSection('overview')
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const handleAuthorize = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!detail || !authItemName.trim()) {
      await hostToast('warning', lang === 'zh' ? '请填写授权项目名称' : 'Item name required')
      return
    }
    setBusy(true)
    try {
      await api.authorizeClaim(detail.claim.id, {
        serviceMode: authServiceMode,
        authType,
        itemName: authItemName.trim(),
        partCode: authPartCode.trim(),
        approvedQty: Number(authQty) || 1,
        approvedAmountCents: Math.round((Number(authAmountYuan) || 0) * 100),
        customerConsent: authConsent,
        notes: authNotes.trim(),
      })
      await hostToast('success', lang === 'zh' ? '保修授权已批准' : 'Authorization granted')
      setAuthItemName('')
      setAuthNotes('')
      await refreshAll()
      setSection('overview')
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const handleCancelAuth = async (authId: string, authNo: string) => {
    if (!detail) return
    const ok = await hostConfirm({
      title: lang === 'zh' ? '取消授权剩余额度' : 'Cancel Remaining Quota',
      content:
        lang === 'zh'
          ? `确认取消授权单 ${authNo} 的未核销剩余额度？该操作会保留已核销历史并遵循 approved = used + cancelled + remaining 守恒。`
          : `Cancel remaining unused balance for ${authNo}?`,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.cancelAuthorization(detail.claim.id, authId, '方案变更取消剩余额度')
      await hostToast('success', lang === 'zh' ? '已取消剩余额度' : 'Remaining quota cancelled')
      await refreshAll()
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const startRevision = (rep: RepairActionRecord) => {
    setRepParentId(rep.id)
    setRepAuthId('')
    setRepConsumeQty('0')
    setRepLaborYuan('0')
    setRepPartsYuan('0')
    setRepDetail(`[修订 v${rep.revisionNo + 1}] ${rep.actionDetail}`)
    setRepPartName(rep.partName)
    setRepPartSerial(rep.partSerialNo)
    setRepTestResult(rep.testResult)
    setRepTestNotes(rep.testNotes)
    setSection('repair')
  }

  const handleRepair = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!detail || !repDetail.trim()) {
      await hostToast('warning', lang === 'zh' ? '请填写维修动作描述' : 'Repair detail required')
      return
    }
    setBusy(true)
    try {
      await api.recordRepairAction(detail.claim.id, {
        authorizationId: repAuthId,
        parentActionId: repParentId,
        actionDetail: repDetail.trim(),
        partName: repPartName.trim(),
        partSerialNo: repPartSerial.trim(),
        oldPartRecovered: repOldRecovered,
        oldPartSerialNo: repOldSerial.trim(),
        consumeQty: Number(repConsumeQty) || 0,
        laborAmountCents: Math.round((Number(repLaborYuan) || 0) * 100),
        partsAmountCents: Math.round((Number(repPartsYuan) || 0) * 100),
        testResult: repTestResult,
        testNotes: repTestNotes.trim(),
        waiverReason: repWaiverReason.trim(),
      })
      await hostToast('success', lang === 'zh' ? '维修记录已保存' : 'Repair action recorded')
      setRepDetail('')
      setRepParentId('')
      setRepWaiverReason('')
      await refreshAll()
      setSection('overview')
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const handleReplacement = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!detail || !rplNewSerial.trim()) {
      await hostToast('warning', lang === 'zh' ? '请输入换新件序列号' : 'New serial required')
      return
    }
    setBusy(true)
    try {
      await api.bindReplacement(detail.claim.id, {
        authorizationId: rplAuthId,
        oldSerialNo: detail.claim.serialNo,
        newSerialNo: rplNewSerial.trim(),
        oldUnitReturnStatus: rplReturnStatus,
        notes: rplNotes.trim(),
      })
      await hostToast(
        'success',
        lang === 'zh' ? '换新资产一对一关联成功' : '1-to-1 replacement bound',
      )
      setRplNewSerial('')
      setRplNotes('')
      await refreshAll()
      setSection('overview')
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!detail) return
    setBusy(true)
    try {
      await api.confirmCustomer(detail.claim.id, {
        confirmedByName: cnfName.trim(),
        contactChannel: cnfChannel,
        confirmed: cnfConfirmed,
        satisfactionScore: Number(cnfScore) || 5,
        feedback: cnfFeedback.trim(),
      })
      await hostToast('success', lang === 'zh' ? '客户确认已登记' : 'Customer confirmation saved')
      setCnfFeedback('')
      await refreshAll()
      setSection('overview')
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const handleCloseClaim = async () => {
    if (!detail) return
    const ok = await hostConfirm({
      title: lang === 'zh' ? '关闭保修案件' : 'Close Warranty Claim',
      content:
        lang === 'zh'
          ? `确认关闭案件 ${detail.claim.claimNo}？系统将强制校验测试结果/豁免与客户确认门禁，关闭后计入保修分析固定分母。`
          : `Close claim ${detail.claim.claimNo}? Test/waiver and customer confirmation gates will be enforced.`,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.closeClaim(detail.claim.id, {})
      await hostToast('success', lang === 'zh' ? '保修案件已关闭' : 'Claim closed')
      await refreshAll()
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const handleHoldClaim = async () => {
    if (!detail) return
    const ok = await hostConfirm({
      title: lang === 'zh' ? '挂起案件' : 'Hold Claim',
      content:
        lang === 'zh'
          ? `确认将案件 ${detail.claim.claimNo} 置为挂起状态（等待配件/客户补证）？`
          : `Put claim ${detail.claim.claimNo} on hold?`,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.holdClaim(detail.claim.id, '等待备件或客户补充资料')
      await hostToast('success', lang === 'zh' ? '案件已挂起' : 'Claim put on hold')
      await refreshAll()
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const handleReopenClaim = async () => {
    if (!detail) return
    const ok = await hostConfirm({
      title: lang === 'zh' ? '重开保修案件' : 'Reopen Claim',
      content:
        lang === 'zh'
          ? `确认重开案件 ${detail.claim.claimNo}？原测试与审批历史将完整保留。`
          : `Reopen claim ${detail.claim.claimNo}? Historical records remain immutable.`,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.reopenClaim(detail.claim.id, '客户复现或补充复检重开')
      await hostToast('success', lang === 'zh' ? '案件已重开' : 'Claim reopened')
      await refreshAll()
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!detail) return
    const file = e.target.files?.[0]
    if (!file) return
    setBusy(true)
    try {
      await api.uploadAttachment(detail.claim.id, file)
      await hostToast('success', lang === 'zh' ? `附件 ${file.name} 上传成功` : 'Attachment uploaded')
      await refreshAll()
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setBusy(false)
      e.target.value = ''
    }
  }

  const handleDownloadAttachment = async (fileKey: string) => {
    try {
      const link = await api.getAttachmentShortLink(fileKey)
      window.open(link.url, '_blank', 'noopener,noreferrer')
    } catch (err) {
      await hostToast('error', err instanceof ApiError ? err.message : String(err))
    }
  }

  const claim = detail?.claim
  const canOperate = Boolean(currentUser?.canOperateClaims)
  const canAuthorize = Boolean(currentUser?.canAuthorize)

  const navItems: Array<{ key: DetailSection; label: string }> = [
    { key: 'overview', label: lang === 'zh' ? '总览与台账' : 'Overview' },
    { key: 'eligibility', label: lang === 'zh' ? '资格核验' : 'Eligibility' },
    { key: 'authorize', label: lang === 'zh' ? '授权审批' : 'Authorize' },
    { key: 'repair', label: lang === 'zh' ? '维修/修订' : 'Repair' },
    { key: 'replace', label: lang === 'zh' ? '1对1换新' : 'Replace' },
    { key: 'confirm', label: lang === 'zh' ? '客户确认' : 'Confirm' },
    { key: 'attachments', label: lang === 'zh' ? '照片附件' : 'Files' },
    { key: 'ai', label: lang === 'zh' ? 'AI 只读助手' : 'AI Brief' },
  ]

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      widthClass="md:w-[700px]"
      title={claim ? `${claim.claimNo} · ${claim.serialNo}` : lang === 'zh' ? '保修案件详情' : 'Claim Detail'}
      subtitle={
        claim
          ? `${claim.productName} · ${lang === 'zh' ? '故障码' : 'Fault'} ${claim.faultCode} · ${claim.customerName || claim.region}`
          : undefined
      }
      footer={
        claim ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {canOperate && claim.status !== 'closed' && claim.status !== 'on_hold' ? (
                <SecondaryButton size="sm" onClick={handleHoldClaim} disabled={busy}>
                  {t('hold')}
                </SecondaryButton>
              ) : null}
              {canAuthorize && (claim.status === 'closed' || claim.status === 'ineligible' || claim.status === 'on_hold') ? (
                <SecondaryButton size="sm" onClick={handleReopenClaim} disabled={busy}>
                  {t('reopen')}
                </SecondaryButton>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <SecondaryButton onClick={onClose}>{t('cancel')}</SecondaryButton>
              {canOperate && claim.status !== 'closed' ? (
                <PrimaryButton onClick={handleCloseClaim} disabled={busy}>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '关闭案件' : 'Close Claim'}
                </PrimaryButton>
              ) : null}
            </div>
          </div>
        ) : null
      }
    >
      {loading && !detail ? (
        <div className="space-y-3 py-6 text-center text-sm text-[var(--text-3)]">
          {lang === 'zh' ? '加载案件明细...' : 'Loading claim...'}
        </div>
      ) : claim ? (
        <div className="space-y-4">
          {/* Status & repeat alert strip */}
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone={claimStatusTone(claim.status)} label={t(`status_${claim.status}`)} />
            <StatusPill
              tone={verdictTone(claim.eligibilityResult)}
              label={`${lang === 'zh' ? '资格' : 'Eligibility'}: ${t(`verdict_${claim.eligibilityResult}`)}`}
            />
            <StatusPill tone="neutral" label={t(`mode_${claim.serviceMode}`)} />
            {claim.isRepeatFault ? (
              <StatusPill
                tone="danger"
                label={`${t('repeatBadge')} · ${claim.repeatOfClaimNo}`}
              />
            ) : null}
            {claim.escalated ? (
              <StatusPill tone="warning" label={t('escalatedBadge')} />
            ) : null}
          </div>

          {claim.isRepeatFault ? (
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs text-[var(--danger-text)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                {lang === 'zh'
                  ? `90 天内检测到同序列 ${claim.serialNo} 再次出现故障码 ${claim.faultCode}（关联原案 ${claim.repeatOfClaimNo}）。系统已自动升级且未合并原案，完整保留原保修周期。`
                  : `90-day repeat fault ${claim.faultCode} linked to ${claim.repeatOfClaimNo} (escalated without merging original claim).`}
              </div>
            </div>
          ) : null}

          {/* Section switcher (flat pill row, no nested card) */}
          <div className="wr-no-scrollbar flex items-center gap-1 overflow-x-auto pb-1">
            {navItems.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setSection(item.key)
                  if (item.key === 'ai' && !aiBrief) {
                    void loadAiBrief()
                  }
                }}
                className={`h-8 shrink-0 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  section === item.key
                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    : 'bg-[var(--fill)] text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* SECTION: OVERVIEW */}
          {section === 'overview' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5 text-xs sm:grid-cols-3">
                <div>
                  <div className="text-[var(--text-3)]">{lang === 'zh' ? '产品与型号' : 'Product'}</div>
                  <div className="mt-0.5 font-medium text-[var(--text)]">
                    {claim.productName} {claim.productModel}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{lang === 'zh' ? '批次 / 供应商' : 'Batch / Supplier'}</div>
                  <div className="mt-0.5 font-medium text-[var(--text)]">
                    {claim.batchNo || '-'} / {claim.supplier || '-'}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{lang === 'zh' ? '购机日期' : 'Purchase Date'}</div>
                  <div className="mt-0.5 font-medium tabular-nums text-[var(--text)]">
                    {claim.purchaseDate || '-'}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{lang === 'zh' ? '客户 / 联系' : 'Customer'}</div>
                  <div className="mt-0.5 font-medium text-[var(--text)]">
                    {claim.customerName || '-'} · {claim.customerContact || '-'}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{lang === 'zh' ? '区域 / 渠道' : 'Region / Channel'}</div>
                  <div className="mt-0.5 font-medium text-[var(--text)]">
                    {claim.region} / {claim.channel || '-'}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{lang === 'zh' ? '外部来源引用' : 'External Ref'}</div>
                  <div className="mt-0.5 font-medium text-[var(--text)]">
                    {claim.externalSourceId
                      ? `${claim.externalSourceSystem}:${claim.externalSourceId}`
                      : lang === 'zh'
                        ? '待关联/无'
                        : 'None'}
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-1 text-xs font-medium text-[var(--text-2)]">
                  {lang === 'zh' ? '故障现象' : 'Fault Symptom'}
                </div>
                <p className="rounded-xl bg-[var(--block-2)] p-3 text-sm text-[var(--text)]">
                  {claim.faultSymptom}
                </p>
              </div>

              {/* Authorizations Ledger */}
              <div className="border-t border-[var(--separator)] pt-3">
                <div className="mb-2 flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                    <ShieldCheck className="h-4 w-4 text-[var(--primary-text)]" />
                    {lang === 'zh' ? '授权额度台账（approved = used + cancelled + remaining）' : 'Authorizations Quota Ledger'}
                  </div>
                  {canAuthorize && claim.status !== 'closed' ? (
                    <SecondaryButton size="sm" onClick={() => setSection('authorize')}>
                      {lang === 'zh' ? '+ 新增授权' : '+ Authorize'}
                    </SecondaryButton>
                  ) : null}
                </div>
                {detail.authorizations.length === 0 ? (
                  <p className="text-xs text-[var(--text-3)]">
                    {lang === 'zh' ? '暂无授权记录' : 'No authorizations yet'}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {detail.authorizations.map((a) => (
                      <div
                        key={a.id}
                        className="rounded-xl bg-[var(--block-2)] p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-medium text-[var(--text)]">
                            {a.authNo} · {a.itemName}
                            {a.partCode ? (
                              <span className="ml-1.5 text-[var(--text-3)]">
                                ({a.partCode})
                              </span>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <StatusPill
                              tone={
                                a.remainingQty > 0
                                  ? 'success'
                                  : a.status === 'cancelled' || a.status === 'superseded'
                                    ? 'neutral'
                                    : 'info'
                              }
                              label={a.status}
                            />
                            {canAuthorize && a.remainingQty > 0 ? (
                              <SecondaryButton
                                size="sm"
                                danger
                                onClick={() => handleCancelAuth(a.id, a.authNo)}
                              >
                                {lang === 'zh' ? '取消余量' : 'Cancel Rem.'}
                              </SecondaryButton>
                            ) : null}
                          </div>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 tabular-nums text-[var(--text-2)]">
                          <span>
                            {lang === 'zh' ? '次数' : 'Qty'}: {a.approvedQty} = {a.usedQty} ({lang === 'zh' ? '已用' : 'used'}) + {a.cancelledQty} ({lang === 'zh' ? '取消' : 'cncl'}) + {a.remainingQty} ({lang === 'zh' ? '余' : 'rem'})
                          </span>
                          <span>
                            {lang === 'zh' ? '金额' : 'Amt'}: {formatYuan(a.approvedAmountCents)} ({lang === 'zh' ? '余' : 'rem'} {formatYuan(a.remainingAmountCents)})
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Eligibility Checks */}
              <div className="border-t border-[var(--separator)] pt-3">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                  <FileCheck2 className="h-4 w-4 text-[var(--info-text)]" />
                  {lang === 'zh' ? '保修资格校验快照（政策版本冻结不追溯）' : 'Eligibility Checks (Frozen Policy Snapshot)'}
                </div>
                {detail.eligibilityChecks.length === 0 ? (
                  <p className="text-xs text-[var(--text-3)]">
                    {lang === 'zh' ? '尚未执行资格核验' : 'Not verified yet'}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {detail.eligibilityChecks.map((ec) => (
                      <div key={ec.id} className="rounded-xl bg-[var(--block-2)] p-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <StatusPill
                            tone={verdictTone(ec.verdict)}
                            label={t(`verdict_${ec.verdict}`)}
                          />
                          <span className="tabular-nums text-[var(--text-3)]">
                            v{ec.policyVersion} · {lang === 'zh' ? '保修至' : 'Exp'}: {ec.warrantyExpiresAt || '-'}
                          </span>
                        </div>
                        <p className="mt-1.5 text-[var(--text)]">{ec.reason}</p>
                        <div className="mt-1 text-[11px] text-[var(--text-3)]">
                          {ec.checkedByName} · {ec.checkedAt.slice(0, 16).replace('T', ' ')}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Repair Actions */}
              <div className="border-t border-[var(--separator)] pt-3">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                  <Wrench className="h-4 w-4 text-[var(--warning-text)]" />
                  {lang === 'zh' ? '维修记录与测试结果' : 'Repair Actions & Test Results'}
                </div>
                {detail.repairActions.length === 0 ? (
                  <p className="text-xs text-[var(--text-3)]">
                    {lang === 'zh' ? '暂无维修动作记录' : 'No repair actions yet'}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {detail.repairActions.map((r) => (
                      <div key={r.id} className="rounded-xl bg-[var(--block-2)] p-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 font-medium text-[var(--text)]">
                            <span>v{r.revisionNo}</span>
                            <StatusPill
                              tone={
                                r.testResult === 'passed'
                                  ? 'success'
                                  : r.testResult === 'waived'
                                    ? 'warning'
                                    : r.testResult === 'failed'
                                      ? 'danger'
                                      : 'neutral'
                              }
                              label={t(`test_${r.testResult}`)}
                            />
                            {r.partName ? <span>{r.partName} ({r.partSerialNo || '-'})</span> : null}
                          </div>
                          {canOperate && claim.status !== 'closed' ? (
                            <SecondaryButton size="sm" onClick={() => startRevision(r)}>
                              {lang === 'zh' ? '修订' : 'Revise'}
                            </SecondaryButton>
                          ) : null}
                        </div>
                        <p className="mt-1.5 text-[var(--text)]">{r.actionDetail}</p>
                        {r.testNotes || r.waiverReason ? (
                          <div className="mt-1 text-[var(--text-2)]">
                            {r.testNotes || r.waiverReason}
                          </div>
                        ) : null}
                        <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-[var(--text-3)]">
                          <span>{r.technicianName}</span>
                          <span>{lang === 'zh' ? '人工' : 'Labor'}: {formatYuan(r.laborAmountCents)}</span>
                          <span>{lang === 'zh' ? '备件' : 'Parts'}: {formatYuan(r.partsAmountCents)}</span>
                          <span>{lang === 'zh' ? '旧件回收' : 'Old Part'}: {r.oldPartRecovered ? '✓' : '-'}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Replacements & Confirmations */}
              {detail.replacements.length > 0 ? (
                <div className="border-t border-[var(--separator)] pt-3">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                    <RefreshCw className="h-4 w-4 text-[var(--primary-text)]" />
                    {lang === 'zh' ? '换新资产一对一关联' : '1-to-1 Replacement Lineage'}
                  </div>
                  {detail.replacements.map((rp) => (
                    <div key={rp.id} className="rounded-xl bg-[var(--block-2)] p-3 text-xs">
                      <div className="font-medium text-[var(--text)]">
                        {rp.oldSerialNo} → {rp.newSerialNo}
                      </div>
                      <div className="mt-1 text-[var(--text-2)]">
                        {lang === 'zh' ? '旧机回收状态' : 'Old Unit Return'}: {rp.oldUnitReturnStatus} · {rp.notes}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              {detail.confirmations.length > 0 ? (
                <div className="border-t border-[var(--separator)] pt-3">
                  <div className="mb-2 text-xs font-semibold text-[var(--text)]">
                    {lang === 'zh' ? '客户确认记录' : 'Customer Confirmations'}
                  </div>
                  {detail.confirmations.map((c) => (
                    <div key={c.id} className="rounded-xl bg-[var(--block-2)] p-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-[var(--text)]">
                          {c.confirmedByName} ({c.contactChannel})
                        </span>
                        <StatusPill
                          tone={c.confirmed ? 'success' : 'danger'}
                          label={
                            c.confirmed
                              ? `${lang === 'zh' ? '已确认' : 'Confirmed'} · ${c.satisfactionScore}/5`
                              : lang === 'zh'
                                ? '未通过'
                                : 'Rejected'
                          }
                        />
                      </div>
                      {c.feedback ? (
                        <p className="mt-1 text-[var(--text-2)]">{c.feedback}</p>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}

              {/* Audit Timeline */}
              <div className="border-t border-[var(--separator)] pt-3">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                  <ClipboardList className="h-4 w-4 text-[var(--text-3)]" />
                  {lang === 'zh' ? '追加写审计流水' : 'Append-Only Audit Trail'}
                </div>
                <div className="space-y-1.5">
                  {detail.events.slice(0, 12).map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-start justify-between gap-3 rounded-lg bg-[var(--block-2)] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="text-[var(--text)]">{ev.summary}</div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                          {ev.actorName} · {ev.eventType}
                        </div>
                      </div>
                      <span className="shrink-0 tabular-nums text-[11px] text-[var(--text-3)]">
                        {ev.createdAt.slice(5, 16).replace('T', ' ')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          {/* SECTION: ELIGIBILITY */}
          {section === 'eligibility' ? (
            <form onSubmit={handleEligibility} className="space-y-3.5">
              <div>
                <FieldLabel required>
                  {lang === 'zh' ? '适用保修政策（将冻结当前版本快照）' : 'Policy Version'}
                </FieldLabel>
                <AppSelect
                  value={elgPolicyId}
                  onValueChange={setElgPolicyId}
                  options={policies.map((p) => ({
                    value: p.id,
                    label: `${p.code} v${p.version} · ${p.name} (${p.durationMonths}m)`,
                  }))}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <FieldLabel>{lang === 'zh' ? '购机日期' : 'Purchase Date'}</FieldLabel>
                  <input
                    type="date"
                    className="wr-input"
                    value={elgPurchaseDate}
                    onChange={(e) => setElgPurchaseDate(e.target.value)}
                  />
                </div>
                <div>
                  <FieldLabel>{lang === 'zh' ? '销售凭证核验状态' : 'Proof Status'}</FieldLabel>
                  <AppSelect
                    value={elgProofStatus}
                    onValueChange={setElgProofStatus}
                    options={[
                      { value: 'verified', label: lang === 'zh' ? '已核验正规凭证' : 'Verified' },
                      { value: 'missing', label: lang === 'zh' ? '缺失凭证（待补证）' : 'Missing' },
                      { value: 'mismatch', label: lang === 'zh' ? '凭证信息不符' : 'Mismatch' },
                    ]}
                  />
                </div>
              </div>
              <div>
                <FieldLabel>{lang === 'zh' ? '发票/订单凭证编号' : 'Sales Proof Ref'}</FieldLabel>
                <input
                  className="wr-input"
                  value={elgProofRef}
                  onChange={(e) => setElgProofRef(e.target.value)}
                  placeholder="INV-20250816-8821"
                />
              </div>
              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                <span className="flex h-5 items-center">
                  <input
                    type="checkbox"
                    checked={elgExclusion}
                    onChange={(e) => setElgExclusion(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                </span>
                <span>
                  {lang === 'zh'
                    ? '命中排除条款（如私拆、人为损坏、进液等）'
                    : 'Exclusion clause triggered (tampering / misuse)'}
                </span>
              </label>
              {elgExclusion ? (
                <div>
                  <FieldLabel>{lang === 'zh' ? '排除条款明细' : 'Exclusion Detail'}</FieldLabel>
                  <input
                    className="wr-input"
                    value={elgExclusionDetail}
                    onChange={(e) => setElgExclusionDetail(e.target.value)}
                    placeholder={lang === 'zh' ? '例如：外机壳体有非授权拆机痕迹' : 'Describe exclusion'}
                  />
                </div>
              ) : null}
              <div className="pt-2">
                <PrimaryButton type="submit" disabled={busy || !canOperate}>
                  {busy ? t('saving') : lang === 'zh' ? '执行资格校验并保存快照' : 'Verify Eligibility'}
                </PrimaryButton>
              </div>
            </form>
          ) : null}

          {/* SECTION: AUTHORIZE */}
          {section === 'authorize' ? (
            <form onSubmit={handleAuthorize} className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <FieldLabel>{lang === 'zh' ? '服务方案' : 'Service Mode'}</FieldLabel>
                  <AppSelect
                    value={authServiceMode}
                    onValueChange={setAuthServiceMode}
                    options={[
                      { value: 'remote_guide', label: t('mode_remote_guide') },
                      { value: 'onsite_repair', label: t('mode_onsite_repair') },
                      { value: 'mail_in', label: t('mode_mail_in') },
                      { value: 'replacement', label: t('mode_replacement') },
                      { value: 'goodwill', label: t('mode_goodwill') },
                    ]}
                  />
                </div>
                <div>
                  <FieldLabel>{lang === 'zh' ? '授权类型' : 'Auth Type'}</FieldLabel>
                  <AppSelect
                    value={authType}
                    onValueChange={setAuthType}
                    options={[
                      { value: 'visit', label: lang === 'zh' ? '上门次数' : 'Onsite Visit' },
                      { value: 'part', label: lang === 'zh' ? '零件更换' : 'Part' },
                      { value: 'labor', label: lang === 'zh' ? '人工费' : 'Labor' },
                      { value: 'replacement', label: lang === 'zh' ? '整机换新' : 'Replacement' },
                      { value: 'goodwill', label: lang === 'zh' ? '善后授权' : 'Goodwill' },
                    ]}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <FieldLabel required>{lang === 'zh' ? '授权项目名称' : 'Item Name'}</FieldLabel>
                  <input
                    className="wr-input"
                    value={authItemName}
                    onChange={(e) => setAuthItemName(e.target.value)}
                    placeholder={lang === 'zh' ? '更换风机电容 1 件' : 'Replace fan capacitor'}
                  />
                </div>
                <div>
                  <FieldLabel>{lang === 'zh' ? '备件/服务编码' : 'Part Code'}</FieldLabel>
                  <input
                    className="wr-input"
                    value={authPartCode}
                    onChange={(e) => setAuthPartCode(e.target.value)}
                    placeholder="CAP-FAN-3.5UF"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <FieldLabel required>{lang === 'zh' ? '批准数量/次数' : 'Approved Qty'}</FieldLabel>
                  <input
                    type="number"
                    min={1}
                    className="wr-input"
                    value={authQty}
                    onChange={(e) => setAuthQty(e.target.value)}
                  />
                </div>
                <div>
                  <FieldLabel>{lang === 'zh' ? '批准额度（元）' : 'Approved Amount (¥)'}</FieldLabel>
                  <input
                    type="number"
                    min={0}
                    className="wr-input"
                    value={authAmountYuan}
                    onChange={(e) => setAuthAmountYuan(e.target.value)}
                  />
                </div>
              </div>
              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                <span className="flex h-5 items-center">
                  <input
                    type="checkbox"
                    checked={authConsent}
                    onChange={(e) => setAuthConsent(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                </span>
                <span>{lang === 'zh' ? '已取得客户方案同意' : 'Customer consent recorded'}</span>
              </label>
              <div>
                <FieldLabel>{lang === 'zh' ? '审批备注' : 'Notes'}</FieldLabel>
                <input
                  className="wr-input"
                  value={authNotes}
                  onChange={(e) => setAuthNotes(e.target.value)}
                />
              </div>
              <div className="pt-2">
                <PrimaryButton type="submit" disabled={busy || !canAuthorize}>
                  {busy ? t('saving') : lang === 'zh' ? '批准保修授权' : 'Grant Authorization'}
                </PrimaryButton>
              </div>
            </form>
          ) : null}

          {/* SECTION: REPAIR */}
          {section === 'repair' ? (
            <form onSubmit={handleRepair} className="space-y-3.5">
              {repParentId ? (
                <div className="flex items-center justify-between rounded-xl bg-[var(--warning-soft)] px-3 py-2 text-xs text-[var(--warning-text)]">
                  <span>{lang === 'zh' ? '正在创建维修记录修订版（保留原版本不覆盖）' : 'Creating revision of prior repair action'}</span>
                  <button
                    type="button"
                    className="underline"
                    onClick={() => setRepParentId('')}
                  >
                    {lang === 'zh' ? '取消修订' : 'Cancel'}
                  </button>
                </div>
              ) : null}
              <div>
                <FieldLabel>{lang === 'zh' ? '核销授权单（超次将自动拒绝）' : 'Consume Authorization'}</FieldLabel>
                <AppSelect
                  value={repAuthId}
                  onValueChange={setRepAuthId}
                  options={[
                    { value: '', label: lang === 'zh' ? '不扣减授权额度（仅记录/修订）' : 'None / Revision only' },
                    ...detail.authorizations.map((a) => ({
                      value: a.id,
                      label: `${a.authNo} · ${a.itemName} (余 ${a.remainingQty}/${a.approvedQty})`,
                    })),
                  ]}
                />
              </div>
              <div>
                <FieldLabel required>{lang === 'zh' ? '修复动作明细' : 'Repair Action Detail'}</FieldLabel>
                <textarea
                  className="wr-textarea"
                  rows={3}
                  value={repDetail}
                  onChange={(e) => setRepDetail(e.target.value)}
                  placeholder={lang === 'zh' ? '例如：上门检测电容衰减并更换原厂 3.5uF 风机电容' : 'Describe repair performed'}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <FieldLabel>{lang === 'zh' ? '更换零件名称' : 'Part Name'}</FieldLabel>
                  <input
                    className="wr-input"
                    value={repPartName}
                    onChange={(e) => setRepPartName(e.target.value)}
                  />
                </div>
                <div>
                  <FieldLabel>{lang === 'zh' ? '新件序列号' : 'New Part Serial'}</FieldLabel>
                  <input
                    className="wr-input"
                    value={repPartSerial}
                    onChange={(e) => setRepPartSerial(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <FieldLabel>{lang === 'zh' ? '核销次数' : 'Consume Qty'}</FieldLabel>
                  <input
                    type="number"
                    min={0}
                    className="wr-input"
                    value={repConsumeQty}
                    onChange={(e) => setRepConsumeQty(e.target.value)}
                  />
                </div>
                <div>
                  <FieldLabel>{lang === 'zh' ? '人工费(元)' : 'Labor (¥)'}</FieldLabel>
                  <input
                    type="number"
                    min={0}
                    className="wr-input"
                    value={repLaborYuan}
                    onChange={(e) => setRepLaborYuan(e.target.value)}
                  />
                </div>
                <div>
                  <FieldLabel>{lang === 'zh' ? '备件费(元)' : 'Parts (¥)'}</FieldLabel>
                  <input
                    type="number"
                    min={0}
                    className="wr-input"
                    value={repPartsYuan}
                    onChange={(e) => setRepPartsYuan(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <FieldLabel>{lang === 'zh' ? '维修测试结果' : 'Test Result'}</FieldLabel>
                  <AppSelect
                    value={repTestResult}
                    onValueChange={setRepTestResult}
                    options={[
                      { value: 'passed', label: t('test_passed') },
                      { value: 'waived', label: t('test_waived') },
                      { value: 'failed', label: t('test_failed') },
                      { value: 'pending', label: t('test_pending') },
                    ]}
                  />
                </div>
                <div>
                  <FieldLabel>{lang === 'zh' ? '旧件序列号' : 'Old Part Serial'}</FieldLabel>
                  <input
                    className="wr-input"
                    value={repOldSerial}
                    onChange={(e) => setRepOldSerial(e.target.value)}
                  />
                </div>
              </div>
              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
                <span className="flex h-5 items-center">
                  <input
                    type="checkbox"
                    checked={repOldRecovered}
                    onChange={(e) => setRepOldRecovered(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                </span>
                <span>{lang === 'zh' ? '已完成旧件现场回收登记' : 'Old part recovered'}</span>
              </label>
              <div>
                <FieldLabel>{lang === 'zh' ? '测试说明' : 'Test Notes'}</FieldLabel>
                <input
                  className="wr-input"
                  value={repTestNotes}
                  onChange={(e) => setRepTestNotes(e.target.value)}
                />
              </div>
              {repTestResult === 'waived' ? (
                <div>
                  <FieldLabel required>{lang === 'zh' ? '测试豁免理由' : 'Waiver Reason'}</FieldLabel>
                  <input
                    className="wr-input"
                    value={repWaiverReason}
                    onChange={(e) => setRepWaiverReason(e.target.value)}
                    placeholder={lang === 'zh' ? '填写明确测试豁免说明' : 'Explicit waiver reason'}
                  />
                </div>
              ) : null}
              <div className="pt-2">
                <PrimaryButton type="submit" disabled={busy || !canOperate}>
                  {busy ? t('saving') : lang === 'zh' ? '提交维修记录' : 'Submit Repair Action'}
                </PrimaryButton>
              </div>
            </form>
          ) : null}

          {/* SECTION: REPLACE */}
          {section === 'replace' ? (
            <form onSubmit={handleReplacement} className="space-y-3.5">
              <div className="rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs text-[var(--text-2)]">
                {lang === 'zh'
                  ? `旧资产序列号：${claim.serialNo}。换新资产与旧资产严格一一关联，旧机与新机序列均不可重复绑定。`
                  : `Old serial: ${claim.serialNo}. Strict 1-to-1 binding enforced.`}
              </div>
              <div>
                <FieldLabel>{lang === 'zh' ? '核销换新授权（可选）' : 'Replacement Authorization'}</FieldLabel>
                <AppSelect
                  value={rplAuthId}
                  onValueChange={setRplAuthId}
                  options={[
                    { value: '', label: lang === 'zh' ? '不扣减授权单' : 'None' },
                    ...detail.authorizations.map((a) => ({
                      value: a.id,
                      label: `${a.authNo} · ${a.itemName} (余 ${a.remainingQty})`,
                    })),
                  ]}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <FieldLabel required>{lang === 'zh' ? '换新件序列号' : 'New Replacement Serial'}</FieldLabel>
                  <input
                    className="wr-input"
                    value={rplNewSerial}
                    onChange={(e) => setRplNewSerial(e.target.value)}
                    placeholder={`${claim.serialNo}-R1`}
                  />
                </div>
                <div>
                  <FieldLabel>{lang === 'zh' ? '旧件回收状态' : 'Old Unit Return Status'}</FieldLabel>
                  <AppSelect
                    value={rplReturnStatus}
                    onValueChange={setRplReturnStatus}
                    options={[
                      { value: 'pending', label: lang === 'zh' ? '待回收' : 'Pending' },
                      { value: 'in_transit', label: lang === 'zh' ? '退回在途' : 'In Transit' },
                      { value: 'received', label: lang === 'zh' ? '仓库已签收' : 'Received' },
                      { value: 'scrapped', label: lang === 'zh' ? '就地核销报废' : 'Scrapped' },
                    ]}
                  />
                </div>
              </div>
              <div>
                <FieldLabel>{lang === 'zh' ? '换新说明' : 'Notes'}</FieldLabel>
                <input
                  className="wr-input"
                  value={rplNotes}
                  onChange={(e) => setRplNotes(e.target.value)}
                />
              </div>
              <div className="pt-2">
                <PrimaryButton type="submit" disabled={busy || !canOperate}>
                  {busy ? t('saving') : lang === 'zh' ? '确认一对一换新绑定' : 'Bind 1-to-1 Replacement'}
                </PrimaryButton>
              </div>
            </form>
          ) : null}

          {/* SECTION: CUSTOMER CONFIRMATION */}
          {section === 'confirm' ? (
            <form onSubmit={handleConfirm} className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <FieldLabel required>{lang === 'zh' ? '客户确认人' : 'Confirmed By'}</FieldLabel>
                  <input
                    className="wr-input"
                    value={cnfName}
                    onChange={(e) => setCnfName(e.target.value)}
                  />
                </div>
                <div>
                  <FieldLabel>{lang === 'zh' ? '确认渠道' : 'Channel'}</FieldLabel>
                  <AppSelect
                    value={cnfChannel}
                    onValueChange={setCnfChannel}
                    options={[
                      { value: 'phone', label: lang === 'zh' ? '电话回访' : 'Phone' },
                      { value: 'sms', label: lang === 'zh' ? '短信确认' : 'SMS' },
                      { value: 'wechat', label: lang === 'zh' ? '在线消息' : 'Messaging' },
                      { value: 'onsite_sign', label: lang === 'zh' ? '现场签收' : 'Onsite Sign' },
                    ]}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <FieldLabel>{lang === 'zh' ? '满意度评分' : 'Satisfaction (1-5)'}</FieldLabel>
                  <AppSelect
                    value={cnfScore}
                    onValueChange={setCnfScore}
                    options={[
                      { value: '5', label: '5 / 5' },
                      { value: '4', label: '4 / 5' },
                      { value: '3', label: '3 / 5' },
                      { value: '2', label: '2 / 5' },
                      { value: '1', label: '1 / 5' },
                    ]}
                  />
                </div>
                <div className="flex items-end pb-1.5">
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={cnfConfirmed}
                      onChange={(e) => setCnfConfirmed(e.target.checked)}
                      className="h-4 w-4 accent-[var(--brand)]"
                    />
                    <span>{lang === 'zh' ? '客户确认修复满意' : 'Customer confirmed'}</span>
                  </label>
                </div>
              </div>
              <div>
                <FieldLabel>{lang === 'zh' ? '客户反馈' : 'Feedback'}</FieldLabel>
                <textarea
                  className="wr-textarea"
                  rows={2}
                  value={cnfFeedback}
                  onChange={(e) => setCnfFeedback(e.target.value)}
                />
              </div>
              <div className="pt-2">
                <PrimaryButton type="submit" disabled={busy || !canOperate}>
                  {busy ? t('saving') : lang === 'zh' ? '登记客户确认' : 'Save Confirmation'}
                </PrimaryButton>
              </div>
            </form>
          ) : null}

          {/* SECTION: ATTACHMENTS */}
          {section === 'attachments' ? (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between rounded-xl bg-[var(--block-2)] p-3.5">
                <div className="text-xs text-[var(--text-2)]">
                  {lang === 'zh'
                    ? '支持拍照上传发票、故障图、旧件回收照（上限 20 MB，随机文件键 + SHA-256 去重 + 下载再鉴权）'
                    : 'Upload invoices & photos (<= 20 MB, random key, SHA-256 dedup, re-authorized downloads)'}
                </div>
                {canOperate ? (
                  <label className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white hover:bg-[var(--brand-hover)]">
                    <Upload className="h-3.5 w-3.5" />
                    <span>{lang === 'zh' ? '上传文件' : 'Upload'}</span>
                    <input
                      type="file"
                      accept="image/*,.pdf,.csv,.txt"
                      capture="environment"
                      className="hidden"
                      onChange={handleUploadFile}
                      disabled={busy}
                    />
                  </label>
                ) : null}
              </div>
              {detail.attachments.length === 0 ? (
                <div className="py-6 text-center text-xs text-[var(--text-3)]">
                  {lang === 'zh' ? '暂无证据附件' : 'No attachments uploaded'}
                </div>
              ) : (
                <div className="space-y-2">
                  {detail.attachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <Paperclip className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[var(--text)]">
                            {att.filename}
                          </div>
                          <div className="text-[11px] text-[var(--text-3)]">
                            {(att.sizeBytes / 1024).toFixed(1)} KB · {att.uploadedByName} · {att.scopeRegion}
                          </div>
                        </div>
                      </div>
                      <SecondaryButton
                        size="sm"
                        onClick={() => handleDownloadAttachment(att.fileKey)}
                      >
                        <Download className="h-3.5 w-3.5" />
                        {lang === 'zh' ? '下载' : 'Download'}
                      </SecondaryButton>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {/* SECTION: AI READ-ONLY BRIEF */}
          {section === 'ai' ? (
            <div className="space-y-3.5">
              <div className="flex items-start gap-2 rounded-xl bg-[var(--info-soft)] p-3 text-xs text-[var(--info-text)]">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  {aiBrief?.aiGuardrail ||
                    (lang === 'zh'
                      ? 'AI 仅提供只读核对清单、客户沟通草稿与重复故障提示，严禁自动判定保内、批准换新或关闭案件。'
                      : 'AI is strictly read-only: checklists, drafts, and alerts only. Never auto-approves or closes claims.')}
                </span>
              </div>
              {aiBrief ? (
                <>
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-[var(--text)]">
                      {lang === 'zh' ? '资格与门禁核对清单' : 'Eligibility & Gate Checklist'}
                    </div>
                    {aiBrief.checklist.map((line, idx) => (
                      <div
                        key={idx}
                        className="rounded-lg bg-[var(--block-2)] px-3 py-2 text-xs text-[var(--text)]"
                      >
                        {line}
                      </div>
                    ))}
                  </div>
                  <div>
                    <div className="mb-1.5 text-xs font-semibold text-[var(--text)]">
                      {lang === 'zh' ? '客户沟通草稿（人工审阅后发送）' : 'Customer Communication Draft'}
                    </div>
                    <textarea
                      readOnly
                      className="wr-textarea"
                      rows={4}
                      value={aiBrief.customerDraft}
                    />
                  </div>
                </>
              ) : (
                <PrimaryButton onClick={loadAiBrief} disabled={busy}>
                  <Sparkles className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '生成只读核对清单与草稿' : 'Generate Read-Only Brief'}
                </PrimaryButton>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </RightDrawer>
  )
}
