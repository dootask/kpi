import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Lock,
  Paperclip,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react'
import { DrawerShell } from '@/components/DrawerShell'
import {
  activateBom,
  ApiError,
  approveBom,
  deleteBomLine,
  fetchBomAudit,
  fetchBomDetail,
  formatMoneyCents,
  submitBom,
  uploadBomAttachment,
  validateBom,
  withdrawBom,
} from '@/lib/api'
import { confirmAction, downloadFileSafe, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  AuthUser,
  BomDetail,
  BomEvent,
  BomLine,
  BomSummary,
  ValidationReport,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

interface BomDetailDrawerProps {
  open: boolean
  bomId: string | null
  user: AuthUser | null
  onClose: () => void
  onChanged: () => void
  onCopy: (summary: BomSummary) => void
  onEditLine: (bom: BomDetail, line: BomLine | null) => void
  onExplode: (summary: BomSummary) => void
  refreshNonce: number
}

function statusPillClass(status: string): string {
  switch (status) {
    case 'effective':
      return 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
    case 'approved':
      return 'bg-[var(--info-soft)] text-[var(--info-text)]'
    case 'reviewing':
      return 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
    case 'superseded':
      return 'bg-[var(--fill)] text-[var(--text-3)]'
    default:
      return 'bg-[var(--fill)] text-[var(--text-2)]'
  }
}

export default function BomDetailDrawer({
  open,
  bomId,
  user,
  onClose,
  onChanged,
  onCopy,
  onEditLine,
  onExplode,
  refreshNonce,
}: BomDetailDrawerProps) {
  const { t, locale } = useI18n()
  const [detail, setDetail] = useState<BomDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [subTab, setSubTab] = useState<'structure' | 'workflow' | 'audit'>('structure')
  const [validation, setValidation] = useState<ValidationReport | null>(null)
  const [auditEvents, setAuditEvents] = useState<Array<BomEvent>>([])
  const [busy, setBusy] = useState(false)
  const [effFrom, setEffFrom] = useState('')
  const [effTo, setEffTo] = useState('')
  const [supersedeExisting, setSupersedeExisting] = useState(true)
  const [approveComment, setApproveComment] = useState('')

  const displayDetail = useFrozenSnapshot(detail, open)

  useEffect(() => {
    if (!open || !bomId) return
    let active = true
    setLoading(true)
    setValidation(null)
    Promise.all([fetchBomDetail(bomId), fetchBomAudit(bomId)])
      .then(([d, a]) => {
        if (!active) return
        setDetail(d)
        setAuditEvents(a.events)
        setEffFrom(
          d.revision.effectiveFrom || new Date().toISOString().slice(0, 10),
        )
        setEffTo(d.revision.effectiveTo || '')
      })
      .catch((err) => {
        if (active) void showToast('error', (err as Error).message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [open, bomId, refreshNonce])

  const rev = displayDetail?.revision
  const isDraft = rev?.status === 'draft'
  const isReviewing = rev?.status === 'reviewing'
  const isApproved = rev?.status === 'approved'
  const isReadOnly = Boolean(rev?.isReadOnly)
  const canEdit = Boolean(user?.canEditBom && isDraft)
  const canViewCost = Boolean(user?.canViewCost)

  function statusLabel(s: string): string {
    switch (s) {
      case 'draft':
        return t('statusDraft')
      case 'reviewing':
        return t('statusReviewing')
      case 'approved':
        return t('statusApproved')
      case 'effective':
        return t('statusEffective')
      case 'superseded':
        return t('statusSuperseded')
      default:
        return s
    }
  }

  function roleLabel(r: string): string {
    switch (r) {
      case 'quality':
        return t('roleQuality')
      case 'manufacturing':
        return t('roleManufacturing')
      case 'cost':
        return t('roleCost')
      default:
        return r
    }
  }

  async function refreshCurrent(id: string) {
    const [d, a] = await Promise.all([fetchBomDetail(id), fetchBomAudit(id)])
    setDetail(d)
    setAuditEvents(a.events)
    onChanged()
  }

  async function handleValidate() {
    if (!rev) return
    setBusy(true)
    try {
      const rep = await validateBom(rev.id)
      setValidation(rep)
      setSubTab('workflow')
      if (rep.valid) {
        void showToast('success', t('validationPassed'))
      } else {
        void showToast('warning', t('validationFailed'))
      }
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleSubmitReview() {
    if (!rev) return
    const ok = await confirmAction({
      title: t('confirmSubmitTitle'),
      content: t('confirmSubmitBody'),
      okType: 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await submitBom(rev.id, rev.version)
      setDetail(res.bom)
      setValidation(res.validation)
      void showToast(
        'success',
        locale === 'en' ? 'Submitted for parallel review' : '已提交质量/制造/成本并行会签',
      )
      await refreshCurrent(rev.id)
    } catch (err) {
      const ae = err as ApiError
      if (ae.status === 422 && ae.data && typeof ae.data === 'object' && 'report' in ae.data) {
        setValidation((ae.data as { report: ValidationReport }).report)
        setSubTab('workflow')
      }
      void showToast('error', ae.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleWithdraw() {
    if (!rev) return
    const ok = await confirmAction({
      title: t('confirmWithdrawTitle'),
      content: t('confirmWithdrawBody'),
      okType: 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      await withdrawBom(rev.id, rev.version, '撤回修改')
      void showToast('success', locale === 'en' ? 'Returned to draft' : '已撤回至草稿状态')
      await refreshCurrent(rev.id)
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleApprove(
    role: 'quality' | 'manufacturing' | 'cost',
    decision: 'approved' | 'rejected',
  ) {
    if (!rev) return
    if (decision === 'rejected') {
      const ok = await confirmAction({
        title: locale === 'en' ? 'Confirm Reject to Draft' : '确认驳回至草稿',
        content:
          locale === 'en'
            ? 'Rejecting returns this revision to draft so the engineer can revise it.'
            : '驳回后该版本将退回草稿状态，需工程师修订并重新提交会签。',
        okType: 'danger',
      })
      if (!ok) return
    }
    setBusy(true)
    try {
      await approveBom(rev.id, {
        role,
        decision,
        comment:
          approveComment.trim() ||
          (decision === 'approved' ? '符合规范，同意放行' : '请按批注修订'),
        version: rev.version,
      })
      setApproveComment('')
      void showToast(
        'success',
        decision === 'approved'
          ? locale === 'en'
            ? `${roleLabel(role)} approved`
            : `${roleLabel(role)}已通过`
          : locale === 'en'
            ? 'Rejected back to draft'
            : '已驳回至草稿',
      )
      await refreshCurrent(rev.id)
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleActivate() {
    if (!rev) return
    const ok = await confirmAction({
      title: t('confirmEffectiveTitle'),
      content: t('confirmEffectiveBody'),
      okType: 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      await activateBom(rev.id, {
        effectiveFrom: effFrom,
        effectiveTo: effTo,
        version: rev.version,
        supersedeExisting,
      })
      void showToast(
        'success',
        locale === 'en'
          ? 'Revision activated & snapshot frozen'
          : '版本已正式生效并冻结结构快照',
      )
      await refreshCurrent(rev.id)
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteLine(line: BomLine) {
    if (!rev) return
    const ok = await confirmAction({
      title: t('confirmDeleteLineTitle'),
      content: `${t('confirmDeleteLineBody')} (L${line.lineNo} · ${line.componentCode})`,
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      const next = await deleteBomLine(rev.id, line.id, rev.version)
      setDetail(next)
      onChanged()
      void showToast('success', locale === 'en' ? 'Line deleted' : '已删除结构行')
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleAttachmentUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !rev) return
    setBusy(true)
    try {
      await uploadBomAttachment(rev.id, file)
      void showToast('success', locale === 'en' ? 'Attachment uploaded' : '工程附件上传成功')
      await refreshCurrent(rev.id)
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  // Compute indentation depth for intra-BOM parent_line_id hierarchy
  const lineDepthMap = new Map<string, number>()
  if (displayDetail) {
    const byId = new Map(displayDetail.lines.map((l) => [l.id, l]))
    for (const l of displayDetail.lines) {
      let d = 0
      let cur = l.parentLineId
      let guard = 0
      while (cur && guard < 12) {
        d += 1
        cur = byId.get(cur)?.parentLineId ?? ''
        guard += 1
      }
      lineDepthMap.set(l.id, d)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={rev ? `${rev.productCode} · ${rev.productName}` : t('loading')}
      subtitle={
        rev
          ? `${rev.revisionCode} · ${rev.bomType} · ${rev.factoryName} · v${rev.version}`
          : ''
      }
      badge={
        rev ? (
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${statusPillClass(rev.status)}`}
          >
            {statusLabel(rev.status)}
          </span>
        ) : null
      }
      widthClass="md:max-w-[760px]"
      footer={
        rev ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleValidate}
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {t('validateBom')}
              </button>
              <button
                type="button"
                onClick={() => onExplode(rev)}
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
              >
                <Play className="h-3.5 w-3.5" />
                {t('tabExplode')}
              </button>
              <button
                type="button"
                onClick={() =>
                  void downloadFileSafe(
                    `/apps/bom/api/boms/${encodeURIComponent(rev.id)}/export`,
                    `bom-${rev.productCode}-${rev.revisionCode}.csv`,
                  )
                }
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
              >
                <Download className="h-3.5 w-3.5" />
                CSV
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {user?.canEditBom ? (
                <button
                  type="button"
                  onClick={() => onCopy(rev)}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {t('copyRevision')}
                </button>
              ) : null}
              {isDraft && user?.canEditBom ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSubmitReview}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white bom-hover-primary disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {t('submitReview')}
                </button>
              ) : null}
              {(isReviewing || isApproved) && user?.canEditBom ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleWithdraw}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {t('withdrawDraft')}
                </button>
              ) : null}
            </div>
          </div>
        ) : null
      }
    >
      {loading && !displayDetail ? (
        <div className="py-12 text-center text-sm text-[var(--text-3)]">
          {t('loading')}
        </div>
      ) : displayDetail && rev ? (
        <div className="space-y-4">
          {isReadOnly ? (
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--info-soft)] px-3.5 py-2.5 text-xs text-[var(--info-text)]">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1 leading-relaxed">{t('frozenNotice')}</div>
            </div>
          ) : null}

          {/* Summary metadata strip (flat, no nested cards) */}
          <div className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--block-2)] p-3.5 sm:grid-cols-4">
            <div>
              <div className="text-[11px] text-[var(--text-3)]">{t('colFactory')}</div>
              <div className="mt-0.5 text-xs font-semibold text-[var(--text)]">
                {rev.factoryName}
              </div>
              <div className="text-[11px] text-[var(--text-3)] tabular-nums">
                {rev.effectiveFrom || '—'} ~ {rev.effectiveTo || t('longTerm')}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-3)]">{t('colLines')}</div>
              <div className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text)]">
                {displayDetail.lines.length}
              </div>
              <div className="text-[11px] text-[var(--text-3)]">
                {displayDetail.altGroups.length > 0
                  ? `${displayDetail.altGroups.length} 替代组`
                  : '标准结构'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-3)]">{t('colStatus')}</div>
              <div className="mt-0.5 text-xs font-semibold text-[var(--text)]">
                {statusLabel(rev.status)}
              </div>
              <div className="text-[11px] text-[var(--text-3)] tabular-nums">
                {rev.approvalsDone}/{rev.approvalsTotal || 3} {locale === 'en' ? 'signed' : '已会签'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-3)]">{t('colCost')}</div>
              <div className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text)]">
                {canViewCost ? formatMoneyCents(rev.estimatedCostCents) : t('costHidden')}
              </div>
              <div className="text-[11px] text-[var(--text-3)]">
                / {rev.baseQtyNum} {rev.baseUomCode}
              </div>
            </div>
          </div>

          {rev.changeSummary ? (
            <div className="text-xs leading-relaxed text-[var(--text-2)]">
              <span className="font-medium text-[var(--text)]">
                {locale === 'en' ? 'Change Note: ' : '修订说明：'}
              </span>
              {rev.changeSummary}
            </div>
          ) : null}

          {/* Drawer sub-tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
              {(
                [
                  ['structure', locale === 'en' ? 'Structure' : '结构明细'],
                  ['workflow', locale === 'en' ? 'Validation & Sign-off' : '校验与会签'],
                  ['audit', locale === 'en' ? 'Files & Audit' : '附件与审计'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSubTab(key)}
                  className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
                    subTab === key
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={subTab === key ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  {label}
                </button>
              ))}
            </div>
            {subTab === 'structure' && canEdit ? (
              <button
                type="button"
                onClick={() => onEditLine(displayDetail, null)}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
              >
                <Plus className="h-3.5 w-3.5" />
                {t('addLine')}
              </button>
            ) : null}
          </div>

          {/* Sub-tab 1: Structure */}
          {subTab === 'structure' ? (
            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
              {displayDetail.lines.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-[var(--text-3)]">
                  {t('noData')}
                </div>
              ) : (
                displayDetail.lines.map((ln) => {
                  const depth = lineDepthMap.get(ln.id) ?? 0
                  return (
                    <div
                      key={ln.id}
                      className="flex flex-col gap-1.5 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                      style={{ paddingLeft: `${14 + depth * 18}px` }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[11px] text-[var(--text-3)] tabular-nums">
                            L{ln.lineNo}
                          </span>
                          <span className="font-mono text-xs font-semibold text-[var(--text)]">
                            {ln.componentCode}
                          </span>
                          <span className="truncate text-xs text-[var(--text)]">
                            {ln.componentName}
                          </span>
                          {ln.lineKind === 'phantom' ? (
                            <span className="rounded-full bg-[var(--info-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--info-text)]">
                              虚拟件
                            </span>
                          ) : null}
                          {ln.altGroupCode ? (
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                                ln.isPrimaryAlt
                                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                  : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                              }`}
                            >
                              {ln.altGroupCode} · {ln.isPrimaryAlt ? '主料' : '替代料'}
                            </span>
                          ) : null}
                          {ln.featureGroup ? (
                            <span className="rounded-full bg-[var(--fill)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-2)]">
                              {ln.featureGroup}={ln.featureOption}
                              {ln.isDefaultOption ? ' (默认)' : ''}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                          <span>
                            用量 <strong className="text-[var(--text)]">{ln.qtyFraction}</strong>{' '}
                            {ln.uomCode}
                          </span>
                          {ln.scrapRateBps > 0 ? (
                            <span>损耗 {(ln.scrapRateBps / 100).toFixed(2)}%</span>
                          ) : null}
                          {ln.referenceDesignator ? (
                            <span>位号 {ln.referenceDesignator}</span>
                          ) : null}
                          {canViewCost && ln.componentUnitCostCents !== null ? (
                            <span>单价 {formatMoneyCents(ln.componentUnitCostCents)}</span>
                          ) : null}
                        </div>
                      </div>
                      {canEdit ? (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onEditLine(displayDetail, ln)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] bom-hover-fill hover:text-[var(--text)]"
                            title={t('editLine')}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteLine(ln)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                            title={t('deleteLine')}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : null}
                    </div>
                  )
                })
              )}
            </div>
          ) : null}

          {/* Sub-tab 2: Validation & Parallel Sign-off & Effectivity */}
          {subTab === 'workflow' ? (
            <div className="space-y-4">
              {validation ? (
                <div
                  className={`rounded-xl p-3.5 text-xs ${
                    validation.valid
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-semibold">
                    <div className="flex items-center gap-1.5">
                      {validation.valid ? (
                        <CheckCircle2 className="h-4 w-4" />
                      ) : (
                        <AlertTriangle className="h-4 w-4" />
                      )}
                      {validation.valid ? t('validationPassed') : t('validationFailed')}
                    </div>
                    {validation.errorCsvUrl ? (
                      <button
                        type="button"
                        onClick={() =>
                          void downloadFileSafe(
                            validation.errorCsvUrl!,
                            `bom-errors-${rev.revisionCode}.csv`,
                          )
                        }
                        className="inline-flex items-center gap-1 underline"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {t('downloadErrorCsv')}
                      </button>
                    ) : null}
                  </div>
                  {validation.issues.length > 0 ? (
                    <ul className="mt-2 space-y-1.5">
                      {validation.issues.map((iss, idx) => (
                        <li
                          key={`${iss.code}-${idx}`}
                          className="rounded-lg bg-[var(--block)] px-2.5 py-1.5 text-[var(--text)]"
                        >
                          <div className="font-medium text-[var(--danger-text)]">
                            [{iss.code}] {locale === 'en' ? iss.messageEn : iss.messageZh}
                          </div>
                          {iss.path ? (
                            <div className="mt-0.5 font-mono text-[11px] text-[var(--text-3)]">
                              {iss.path}
                            </div>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}

              <div>
                <h3 className="mb-2 text-xs font-semibold text-[var(--text-2)]">
                  {t('approvalSection')}
                </h3>
                {displayDetail.approvals.length === 0 ? (
                  <div className="rounded-xl bg-[var(--block-2)] px-3.5 py-4 text-xs text-[var(--text-3)]">
                    {locale === 'en'
                      ? 'Submit the draft to create parallel Quality, Manufacturing, and Cost sign-off tasks.'
                      : '当前为草稿状态，点击底部「提交会签」将生成质量、制造、成本并行会签任务。'}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {isReviewing ? (
                      <input
                        value={approveComment}
                        onChange={(e) => setApproveComment(e.target.value)}
                        placeholder={
                          locale === 'en'
                            ? 'Optional review comment before signing...'
                            : '填写会签意见（选填）...'
                        }
                        className="bom-input"
                      />
                    ) : null}
                    <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                      {displayDetail.approvals.map((ap) => {
                        const canSignThis =
                          isReviewing &&
                          ap.status === 'pending' &&
                          Boolean(
                            user?.isAdmin ||
                              (ap.role === 'quality' && user?.isQuality) ||
                              (ap.role === 'manufacturing' && user?.isManufacturing) ||
                              (ap.role === 'cost' && user?.isCost),
                          )
                        return (
                          <div
                            key={ap.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                          >
                            <div>
                              <div className="font-medium text-[var(--text)]">
                                {roleLabel(ap.role)}
                              </div>
                              <div className="text-[11px] text-[var(--text-3)]">
                                {ap.approverName || (locale === 'en' ? 'Awaiting sign-off' : '待签核')}
                                {ap.comment ? ` · ${ap.comment}` : ''}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {canSignThis ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleApprove(ap.role, 'rejected')}
                                    className="rounded-lg bg-[var(--danger-soft)] px-2.5 py-1 text-xs font-medium text-[var(--danger-text)]"
                                  >
                                    {t('approveReject')}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleApprove(ap.role, 'approved')}
                                    className="rounded-lg bg-[var(--brand)] px-2.5 py-1 text-xs font-medium text-white bom-hover-primary"
                                  >
                                    {t('approvePass')}
                                  </button>
                                </>
                              ) : (
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                    ap.status === 'approved'
                                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                      : ap.status === 'rejected'
                                        ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                                        : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                                  }`}
                                >
                                  {ap.status}
                                </span>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>

              {isApproved ? (
                <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {locale === 'en' ? 'Effectivity Activation Window' : '配置生效区间并冻结快照'}
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                        {locale === 'en' ? 'Effective From' : '生效起始日'} *
                      </label>
                      <input
                        type="date"
                        value={effFrom}
                        onChange={(e) => setEffFrom(e.target.value)}
                        className="bom-input"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                        {locale === 'en' ? 'Effective To' : '失效日期（留空长期）'}
                      </label>
                      <input
                        type="date"
                        value={effTo}
                        onChange={(e) => setEffTo(e.target.value)}
                        className="bom-input"
                      />
                    </div>
                  </div>
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-2)]">
                    <input
                      type="checkbox"
                      checked={supersedeExisting}
                      onChange={(e) => setSupersedeExisting(e.target.checked)}
                      className="h-4 w-4 accent-[var(--brand)]"
                    />
                    {locale === 'en'
                      ? 'Automatically supersede overlapping effective revision at same factory'
                      : '若同工厂生效区间重叠，自动将旧生效版本标记为已替代（superseded）'}
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleActivate()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white bom-hover-primary disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {t('activateEffective')}
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Sub-tab 3: Attachments & Audit */}
          {subTab === 'audit' ? (
            <div className="space-y-4">
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[var(--text-2)]">
                    {t('attachments')}
                  </h3>
                  {user?.canEditBom ? (
                    <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]">
                      <Upload className="h-3.5 w-3.5" />
                      {t('uploadAttachment')}
                      <input
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.txt"
                        onChange={handleAttachmentUpload}
                        className="hidden"
                      />
                    </label>
                  ) : null}
                </div>
                {displayDetail.attachments.length === 0 ? (
                  <div className="rounded-xl bg-[var(--block-2)] px-3.5 py-3 text-xs text-[var(--text-3)]">
                    {locale === 'en'
                      ? 'No engineering drawings or spec attachments yet (max 20 MB, magic-byte verified).'
                      : '暂无工程图纸或规格书附件（单件上限 20 MB，校验文件魔数）。'}
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                    {displayDetail.attachments.map((att) => (
                      <div
                        key={att.id}
                        className="flex items-center justify-between gap-2 px-3.5 py-2 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <Paperclip className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                          <span className="truncate font-medium text-[var(--text)]">
                            {att.filename}
                          </span>
                          <span className="shrink-0 text-[11px] text-[var(--text-3)] tabular-nums">
                            {(att.sizeBytes / 1024).toFixed(1)} KB
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void downloadFileSafe(
                              `/apps/bom/api/attachments/${encodeURIComponent(att.id)}`,
                              att.filename,
                            )
                          }
                          className="shrink-0 text-xs font-medium text-[var(--primary-text)] hover:underline"
                        >
                          {locale === 'en' ? 'Download' : '下载'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 className="mb-2 text-xs font-semibold text-[var(--text-2)]">
                  {t('auditLog')}
                </h3>
                <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                  {auditEvents.map((ev) => (
                    <div key={ev.id} className="px-3.5 py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text)]">
                          <FileText className="h-3.5 w-3.5 text-[var(--text-3)]" />
                          {ev.eventType}
                        </span>
                        <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                          {ev.createdAt.slice(0, 19).replace('T', ' ')}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-2)]">
                        {ev.actorName} · <span className="font-mono">{ev.payloadJson}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </DrawerShell>
  )
}
