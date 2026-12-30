import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Search } from 'lucide-react'
import { DrawerShell } from '@/components/DrawerShell'
import { PolicyStatusBadge, StatusPill } from '@/components/InsBadges'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { formatDateShort, formatMoney, useI18n } from '@/lib/i18n'
import type { CoveragePreviewResponse } from '@/lib/types'

export interface IncidentDrawerProps {
  open: boolean
  onClose: () => void
  onCreatedClaim: (claimId: string) => void
}

export default function IncidentDrawer({
  open,
  onClose,
  onCreatedClaim,
}: IncidentDrawerProps) {
  const { locale, t } = useI18n()
  const [step, setStep] = useState<'incident' | 'coverage'>('incident')
  const [code, setCode] = useState('')
  const [title, setTitle] = useState('')
  const [occurredDate, setOccurredDate] = useState('2027-03-15')
  const [locationRedacted, setLocationRedacted] = useState('')
  const [subjectRef, setSubjectRef] = useState('')
  const [causeSummary, setCauseSummary] = useState('')
  const [initialLossYuan, setInitialLossYuan] = useState('15000')
  const [submitting, setSubmitting] = useState(false)

  const [preview, setPreview] = useState<CoveragePreviewResponse | null>(null)
  const [selectedCoverageId, setSelectedCoverageId] = useState('')
  const [allocationNotes, setAllocationNotes] = useState('')

  useEffect(() => {
    if (!open) return
    setStep('incident')
    setCode(`SG-2027-${String(Math.floor(100 + Math.random() * 899))}`)
    setTitle('')
    setOccurredDate('2027-03-15')
    setLocationRedacted('')
    setSubjectRef('')
    setCauseSummary('')
    setInitialLossYuan('15000')
    setPreview(null)
    setSelectedCoverageId('')
    setAllocationNotes('')
  }, [open])

  async function handleCreateIncidentAndPreview() {
    if (!title.trim() || !occurredDate) {
      await showToast('warning', locale === 'zh' ? '请填写事故标题与事发日期' : 'Incident title and date are required')
      return
    }
    setSubmitting(true)
    try {
      const inc = await api.createIncident({
        code: code.trim(),
        title: title.trim(),
        occurred_at: `${occurredDate}T08:00:00Z`,
        timezone: 'Asia/Shanghai',
        location_redacted: locationRedacted.trim(),
        subject_ref: subjectRef.trim(),
        cause_summary: causeSummary.trim(),
        initial_loss_minor: Math.round((Number(initialLossYuan) || 0) * 100),
        currency: 'CNY',
      })
      const covPrev = await api.previewCoverage(inc.id)
      setPreview(covPrev)
      const firstInWin = covPrev.candidates.find((c) => c.in_coverage_window) ?? covPrev.candidates[0]
      if (firstInWin) setSelectedCoverageId(firstInWin.coverage_id)
      setStep('coverage')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleCreateClaim() {
    if (!preview || !selectedCoverageId) {
      await showToast('warning', locale === 'zh' ? '请选择一个保单险别以立项' : 'Select a candidate coverage')
      return
    }
    setSubmitting(true)
    try {
      const lossMinor = Math.round((Number(initialLossYuan) || 0) * 100)
      const claim = await api.createClaim({
        incident_id: preview.incident_id,
        coverage_id: selectedCoverageId,
        allocation_notes: allocationNotes.trim(),
        loss_items:
          lossMinor > 0
            ? [
                {
                  category: 'water_damage',
                  description: title.trim() || '初步受损项目',
                  claimed_minor: lossMinor,
                  eligible_minor: lossMinor,
                  evidence_ref: '报案初估',
                },
              ]
            : [],
      })
      await showToast('success', locale === 'zh' ? `已创建理赔案件 ${claim.claim_code}` : `Claim ${claim.claim_code} created`)
      onCreatedClaim(claim.id)
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  const footer =
    step === 'incident' ? (
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
        >
          {t('cancel')}
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={handleCreateIncidentAndPreview}
          className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ins-hover-primary disabled:opacity-50"
        >
          <Search className="h-3.5 w-3.5" />
          {locale === 'zh' ? '下一步：匹配多保单候选' : 'Next: Match Policies'}
        </button>
      </div>
    ) : (
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
        >
          {t('close')}
        </button>
        <button
          type="button"
          disabled={submitting || !selectedCoverageId}
          onClick={handleCreateClaim}
          className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ins-hover-primary disabled:opacity-50"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          {locale === 'zh' ? '确认建立理赔案件' : 'Create Claim'}
        </button>
      </div>
    )

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={step === 'incident' ? t('newIncident') : locale === 'zh' ? '多保单保障期候选匹配' : 'Candidate Coverage Matching'}
      subtitle={
        locale === 'zh'
          ? '按事发时间匹配有效及已届满保单；期外或晚报仅标待核、绝不自动拒赔'
          : 'Matches active & expired policies by incident date; out-of-term is flagged for review, never auto-denied'
      }
      footer={footer}
    >
      {step === 'incident' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '事故编号' : 'Incident Code'}
              </label>
              <input className="ins-input" value={code} onChange={(e) => setCode(e.target.value)} />
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '事故发生日期 *' : 'Occurred Date *'}
              </label>
              <input
                type="date"
                className="ins-input"
                value={occurredDate}
                onChange={(e) => setOccurredDate(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '事故标题 *' : 'Incident Title *'}
            </label>
            <input
              className="ins-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={locale === 'zh' ? '如：三号库房配电箱进水短路' : 'e.g. Warehouse water damage'}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '事发地点（脱敏）' : 'Location (Redacted)'}
              </label>
              <input
                className="ins-input"
                value={locationRedacted}
                onChange={(e) => setLocationRedacted(e.target.value)}
                placeholder={locale === 'zh' ? '苏州二号成品库东区' : 'Plant Warehouse East'}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '受损初估（CNY 元）' : 'Initial Loss Estimate (CNY)'}
              </label>
              <input
                type="number"
                className="ins-input"
                value={initialLossYuan}
                onChange={(e) => setInitialLossYuan(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '涉事资产/标的引用' : 'Affected Asset / Subject'}
            </label>
            <input
              className="ins-input"
              value={subjectRef}
              onChange={(e) => setSubjectRef(e.target.value)}
              placeholder={locale === 'zh' ? '资产编号、设备名称或车牌（脱敏）' : 'Asset ref or subject'}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '事故经过与原因事实' : 'Incident Facts & Cause'}
            </label>
            <textarea
              className="ins-textarea"
              value={causeSummary}
              onChange={(e) => setCauseSummary(e.target.value)}
              placeholder={locale === 'zh' ? '请客观描述事故经过与初步损失事实，避免写入非必要个人隐私' : 'Factual summary'}
            />
          </div>
        </div>
      ) : preview ? (
        <div className="space-y-4">
          <div className="rounded-xl bg-[var(--info-soft)] p-3 text-xs text-[var(--info-text)]">
            {preview.multi_policy_note}
          </div>

          <div className="space-y-2.5">
            {preview.candidates.map((cand) => {
              const active = selectedCoverageId === cand.coverage_id
              return (
                <button
                  key={cand.coverage_id}
                  type="button"
                  onClick={() => setSelectedCoverageId(cand.coverage_id)}
                  className={`w-full rounded-xl p-3.5 text-left transition-all ${
                    active
                      ? 'bg-[var(--primary-soft)] ring-1 ring-inset ring-[var(--brand)]'
                      : 'bg-[var(--block-2)] ins-hover-fill'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-sm text-[var(--text)]">
                      {cand.policy_code} · {cand.coverage_name || cand.coverage_type}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <PolicyStatusBadge status={cand.policy_status} />
                      <StatusPill
                        label={
                          cand.in_coverage_window
                            ? locale === 'zh'
                              ? '在保障期内'
                              : 'In Window'
                            : locale === 'zh'
                              ? '期外待人工核查'
                              : 'Outside · Manual Review'
                        }
                        tone={cand.in_coverage_window ? 'success' : 'warning'}
                      />
                    </div>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-2)] tabular-nums">
                    <span>{cand.insurer}</span>
                    <span>
                      {formatDateShort(cand.start_at)} ~ {formatDateShort(cand.end_at)}
                    </span>
                    <span>
                      {locale === 'zh' ? '剩余累计额度：' : 'Remaining: '}
                      {formatMoney(cand.aggregate_remaining_minor, cand.currency)}
                    </span>
                  </div>
                  {cand.warnings.length > 0 ? (
                    <div className="mt-2 space-y-1">
                      {cand.warnings.map((w, i) => (
                        <div key={i} className="flex items-start gap-1.5 text-[11px] text-[var(--warning-text)]">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>{w}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </button>
              )
            })}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '多保单分摊说明（如适用）' : 'Multi-Policy Allocation Notes (if applicable)'}
            </label>
            <input
              className="ins-input"
              value={allocationNotes}
              onChange={(e) => setAllocationNotes(e.target.value)}
              placeholder={locale === 'zh' ? '同一事故涉及多张保单时填写分摊比例及专业确认依据' : 'Allocation notes'}
            />
          </div>
        </div>
      ) : null}
    </DrawerShell>
  )
}
