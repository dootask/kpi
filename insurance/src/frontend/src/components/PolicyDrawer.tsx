import { useEffect, useState } from 'react'
import { CheckCircle2, FilePlus2, ShieldCheck } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { PolicyStatusBadge, StatusPill } from '@/components/InsBadges'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { formatDateShort, formatMoney, useI18n } from '@/lib/i18n'
import type { CurrentUser, PolicyTerm } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export interface PolicyDrawerProps {
  open: boolean
  mode: 'create' | 'renew' | 'detail'
  policy: PolicyTerm | null
  user: CurrentUser | null
  onClose: () => void
  onChanged: () => void
}

export default function PolicyDrawer({
  open,
  mode,
  policy,
  user,
  onClose,
  onChanged,
}: PolicyDrawerProps) {
  const { locale, t } = useI18n()
  const displayPolicy = useFrozenSnapshot(policy, open)
  const displayMode = useFrozenSnapshot(mode, open) ?? 'create'

  const [policyCode, setPolicyCode] = useState('')
  const [policyName, setPolicyName] = useState('')
  const [insurer, setInsurer] = useState('')
  const [broker, setBroker] = useState('')
  const [insuredRef, setInsuredRef] = useState('澜川设备制造有限公司')
  const [subjectSummary, setSubjectSummary] = useState('')
  const [startAt, setStartAt] = useState('2027-01-01')
  const [endAt, setEndAt] = useState('2027-12-31')
  const [currency, setCurrency] = useState('CNY')
  const [coverageType, setCoverageType] = useState('property')
  const [perEventYuan, setPerEventYuan] = useState('50000')
  const [aggregateYuan, setAggregateYuan] = useState('50000')
  const [deductibleMode, setDeductibleMode] = useState('fixed_before_ratio')
  const [deductibleYuan, setDeductibleYuan] = useState('1000')
  const [payoutPct, setPayoutPct] = useState('80')
  const [submitting, setSubmitting] = useState(false)

  // Endorsement form inside detail mode
  const [showEndorse, setShowEndorse] = useState(false)
  const [endorseNo, setEndorseNo] = useState('')
  const [endorseDeltaYuan, setEndorseDeltaYuan] = useState('0')
  const [endorseReason, setEndorseReason] = useState('')

  useEffect(() => {
    if (!open) return
    setShowEndorse(false)
    setEndorseNo('')
    setEndorseDeltaYuan('0')
    setEndorseReason('')
    if (mode === 'renew' && policy) {
      setPolicyCode(policy.policy_code)
      setPolicyName(`${policy.policy_name} (续保期 #${policy.term_no + 1})`)
      setInsurer(policy.insurer)
      setBroker(policy.broker)
      setInsuredRef(policy.insured_ref)
      setSubjectSummary(policy.subject_summary)
      setStartAt('2028-01-01')
      setEndAt('2028-12-31')
      setCurrency(policy.currency)
      const c0 = policy.coverages[0]
      if (c0) {
        setCoverageType(c0.coverage_type)
        setPerEventYuan(String(Math.round(c0.per_event_limit_minor / 100)))
        setAggregateYuan(String(Math.round(c0.aggregate_limit_minor / 100)))
        setDeductibleMode(c0.deductible_mode)
        setDeductibleYuan(String(Math.round(c0.fixed_deductible_minor / 100)))
        setPayoutPct(String(Math.round(c0.payout_ratio_scaled / 100)))
      }
    } else if (mode === 'create') {
      setPolicyCode('')
      setPolicyName('')
      setInsurer('')
      setBroker('')
      setInsuredRef('澜川设备制造有限公司')
      setSubjectSummary('')
      setStartAt('2027-01-01')
      setEndAt('2027-12-31')
      setCurrency('CNY')
      setCoverageType('property')
      setPerEventYuan('50000')
      setAggregateYuan('50000')
      setDeductibleMode('fixed_before_ratio')
      setDeductibleYuan('1000')
      setPayoutPct('80')
    }
  }, [open, mode, policy])

  async function handleSubmitPolicy() {
    if (!policyCode.trim() || !insurer.trim() || !insuredRef.trim()) {
      await showToast('warning', locale === 'zh' ? '请填写保单号、保险人与被保险主体' : 'Policy code, insurer, and insured are required')
      return
    }
    setSubmitting(true)
    try {
      await api.createPolicy({
        policy_code: policyCode.trim(),
        policy_name: policyName.trim() || policyCode.trim(),
        insurer: insurer.trim(),
        broker: broker.trim(),
        insured_ref: insuredRef.trim(),
        subject_summary: subjectSummary.trim(),
        start_at: `${startAt}T00:00:00Z`,
        end_at: `${endAt}T23:59:59Z`,
        timezone: 'Asia/Shanghai',
        currency,
        renew: displayMode === 'renew',
        coverage_type: coverageType,
        coverage_name:
          coverageType === 'property'
            ? '财产综合险主险'
            : coverageType === 'vehicle'
              ? '企业车辆险主险'
              : '雇主责任/团体险主险',
        per_event_limit_minor: Math.round((Number(perEventYuan) || 0) * 100),
        aggregate_limit_minor: Math.round((Number(aggregateYuan) || 0) * 100),
        deductible_mode: deductibleMode,
        fixed_deductible_minor: Math.round((Number(deductibleYuan) || 0) * 100),
        payout_ratio_scaled: Math.round((Number(payoutPct) || 100) * 100),
      })
      await showToast(
        'success',
        displayMode === 'renew'
          ? locale === 'zh'
            ? '续保新期草稿已创建，原历史保单保持不变'
            : 'Renewal term draft created; historical term unchanged'
          : locale === 'zh'
            ? '保单草稿已保存，请由独立复核人核对原单后生效'
            : 'Policy draft saved; awaiting independent verification',
      )
      onChanged()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleVerify() {
    if (!displayPolicy) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认双人核对保单原单' : 'Verify Policy Term',
      content:
        locale === 'zh'
          ? `确认已核对 ${displayPolicy.policy_code} 第 ${displayPolicy.term_no} 期原单条款与限额并设为保障中？`
          : `Confirm policy ${displayPolicy.policy_code} Term #${displayPolicy.term_no} wording & limits and activate?`,
    })
    if (!ok) return
    setSubmitting(true)
    try {
      await api.verifyPolicy(displayPolicy.id, {
        expected_version: displayPolicy.version,
        target_status: 'active',
        reason: '独立核对原单条款与限额通过',
      })
      await showToast('success', locale === 'zh' ? '保单已双人核对并生效' : 'Policy verified and activated')
      onChanged()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleEndorse() {
    if (!displayPolicy || !endorseReason.trim()) {
      await showToast('warning', locale === 'zh' ? '请填写批单依据说明' : 'Please enter endorsement reason')
      return
    }
    setSubmitting(true)
    try {
      const cov = displayPolicy.coverages[0]
      await api.recordEndorsement(displayPolicy.id, {
        coverage_id: cov?.id ?? '',
        endorsement_no: endorseNo.trim(),
        aggregate_limit_delta_minor: Math.round((Number(endorseDeltaYuan) || 0) * 100),
        per_event_limit_delta_minor: Math.round((Number(endorseDeltaYuan) || 0) * 100),
        reason: endorseReason.trim(),
      })
      await showToast('success', locale === 'zh' ? '批单版本已登记并记录审计' : 'Endorsement recorded')
      setShowEndorse(false)
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  const title =
    displayMode === 'detail' && displayPolicy
      ? `${displayPolicy.policy_code} · ${locale === 'zh' ? `第 ${displayPolicy.term_no} 期` : `Term ${displayPolicy.term_no}`}`
      : displayMode === 'renew'
        ? t('renewPolicy')
        : t('newPolicy')

  const subtitle =
    displayMode === 'detail' && displayPolicy
      ? `${displayPolicy.policy_name} · ${displayPolicy.insurer}`
      : locale === 'zh'
        ? '续保始终新建独立期间，不覆盖历史保单'
        : 'Renewals always create a new term without mutating historical records'

  const footer =
    displayMode === 'detail' && displayPolicy ? (
      <div className="flex flex-wrap items-center justify-end gap-2">
        {displayPolicy.status === 'draft' &&
        (user?.is_reviewer || user?.is_admin) &&
        displayPolicy.created_by !== user?.userid ? (
          <button
            type="button"
            disabled={submitting}
            onClick={handleVerify}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white ins-hover-primary transition-colors disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {t('verifyPolicy')}
          </button>
        ) : null}
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] transition-colors"
        >
          {t('close')}
        </button>
      </div>
    ) : (
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] transition-colors"
        >
          {t('cancel')}
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={handleSubmitPolicy}
          className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ins-hover-primary transition-colors disabled:opacity-50"
        >
          {t('save')}
        </button>
      </div>
    )

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      footer={footer}
    >
      {displayMode === 'detail' && displayPolicy ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <PolicyStatusBadge status={displayPolicy.status} />
            <StatusPill label={`${displayPolicy.currency} · ${displayPolicy.timezone}`} tone="info" />
            {displayPolicy.status === 'expired' ? (
              <StatusPill label={t('expiredInTermHint')} tone="warning" />
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <div className="text-xs text-[var(--text-3)]">{locale === 'zh' ? '被保险主体' : 'Insured Entity'}</div>
              <div className="mt-0.5 text-sm font-medium text-[var(--text)]">{displayPolicy.insured_ref}</div>
            </div>
            <div>
              <div className="text-xs text-[var(--text-3)]">{locale === 'zh' ? '保险期间' : 'Coverage Term'}</div>
              <div className="mt-0.5 text-sm font-medium tabular-nums text-[var(--text)]">
                {formatDateShort(displayPolicy.start_at)} ~ {formatDateShort(displayPolicy.end_at)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--text-3)]">{locale === 'zh' ? '经纪人与报案窗口' : 'Broker & Notice Window'}</div>
              <div className="mt-0.5 text-sm text-[var(--text)]">
                {displayPolicy.broker || '—'} · {displayPolicy.report_window_hours}h
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--text-3)]">{locale === 'zh' ? '核对留痕' : 'Verification'}</div>
              <div className="mt-0.5 text-sm text-[var(--text)]">
                {displayPolicy.verified_by_name
                  ? `${displayPolicy.verified_by_name} (${formatDateShort(displayPolicy.verified_at)})`
                  : locale === 'zh'
                    ? '待独立复核'
                    : 'Pending review'}
              </div>
            </div>
          </div>

          <div>
            <div className="text-xs text-[var(--text-3)]">{locale === 'zh' ? '保障标的摘要' : 'Covered Subject'}</div>
            <p className="mt-1 text-sm text-[var(--text-2)]">{displayPolicy.subject_summary || '—'}</p>
          </div>

          <div className="rounded-xl bg-[var(--block-2)] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '受益人信息（独立隐私分区）' : 'Beneficiary Information (Isolated Privacy)'}
              </span>
              {displayPolicy.beneficiary_redacted ? (
                <StatusPill label={t('privacyRedactedBadge')} tone="warning" />
              ) : (
                <StatusPill label={locale === 'zh' ? '已获隐私授权' : 'Authorized'} tone="success" />
              )}
            </div>
            <p className="mt-1 text-xs text-[var(--text-2)]">{displayPolicy.beneficiary_info}</p>
          </div>

          <div className="space-y-3 border-t border-[var(--separator)] pt-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
                {locale === 'zh' ? '险别与实时额度台账' : 'Coverages & Live Limit Ledger'}
              </h3>
            </div>
            {displayPolicy.coverages.map((cov) => {
              const pct =
                cov.aggregate_limit_minor > 0
                  ? Math.min(100, Math.round((cov.aggregate_used_minor / cov.aggregate_limit_minor) * 100))
                  : 0
              return (
                <div key={cov.id} className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-medium text-sm text-[var(--text)]">
                      {cov.coverage_name || cov.coverage_type}
                    </div>
                    <StatusPill
                      label={
                        cov.deductible_mode === 'fixed_before_ratio'
                          ? `${locale === 'zh' ? '固定免赔' : 'Fixed Deductible'} ${formatMoney(cov.fixed_deductible_minor, displayPolicy.currency)} · ${cov.payout_ratio_scaled / 100}%`
                          : locale === 'zh'
                            ? `复杂条款 (${cov.deductible_mode})`
                            : `Complex (${cov.deductible_mode})`
                      }
                      tone={cov.deductible_mode === 'fixed_before_ratio' ? 'info' : 'warning'}
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                    <div>
                      <span className="text-[var(--text-3)]">{locale === 'zh' ? '累计限额' : 'Aggregate'}</span>
                      <div className="font-semibold text-[var(--text)]">
                        {formatMoney(cov.aggregate_limit_minor, displayPolicy.currency)}
                      </div>
                    </div>
                    <div>
                      <span className="text-[var(--text-3)]">{locale === 'zh' ? '已确认占额' : 'Consumed'}</span>
                      <div className="font-semibold text-[var(--warning-text)]">
                        {formatMoney(cov.aggregate_used_minor, displayPolicy.currency)}
                      </div>
                    </div>
                    <div>
                      <span className="text-[var(--text-3)]">{locale === 'zh' ? '剩余可用' : 'Remaining'}</span>
                      <div className="font-semibold text-[var(--primary-text)]">
                        {formatMoney(cov.aggregate_remaining_minor, displayPolicy.currency)}
                      </div>
                    </div>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                    <div
                      className="h-full rounded-full bg-[var(--brand)] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {locale === 'zh' ? '每次事故限额：' : 'Per-event limit: '}
                    {formatMoney(cov.per_event_limit_minor, displayPolicy.currency)} · {cov.wording_ref || '—'}
                  </div>
                </div>
              )
            })}
          </div>

          <div className="space-y-3 border-t border-[var(--separator)] pt-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
                {locale === 'zh' ? '批单版本历史' : 'Endorsement History'}
              </h3>
              {(user?.is_reviewer || user?.is_admin) && displayPolicy.status !== 'draft' ? (
                <button
                  type="button"
                  onClick={() => setShowEndorse((v) => !v)}
                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  {t('addEndorsement')}
                </button>
              ) : null}
            </div>

            {showEndorse ? (
              <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-2)]">
                      {locale === 'zh' ? '批单编号' : 'Endorsement No.'}
                    </label>
                    <input
                      className="ins-input"
                      value={endorseNo}
                      onChange={(e) => setEndorseNo(e.target.value)}
                      placeholder="PD-2027-002"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-2)]">
                      {locale === 'zh' ? '累计限额增减（元）' : 'Aggregate Limit Delta'}
                    </label>
                    <input
                      type="number"
                      className="ins-input"
                      value={endorseDeltaYuan}
                      onChange={(e) => setEndorseDeltaYuan(e.target.value)}
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">
                    {locale === 'zh' ? '批单依据说明 *' : 'Endorsement Basis *'}
                  </label>
                  <textarea
                    className="ins-textarea"
                    value={endorseReason}
                    onChange={(e) => setEndorseReason(e.target.value)}
                    placeholder={locale === 'zh' ? '如：保险人书面批单调增2027年度累计限额' : 'Insurer endorsement rationale'}
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowEndorse(false)}
                    className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs text-[var(--text)]"
                  >
                    {t('cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleEndorse}
                    className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                  >
                    {t('save')}
                  </button>
                </div>
              </div>
            ) : null}

            {displayPolicy.endorsements.length === 0 ? (
              <p className="text-xs text-[var(--text-3)]">{t('noData')}</p>
            ) : (
              <div className="space-y-2">
                {displayPolicy.endorsements.map((end) => (
                  <div key={end.id} className="rounded-xl bg-[var(--block-2)] p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--text)]">
                        v{end.version_no} · {end.endorsement_no || end.id}
                      </span>
                      <span className="text-[var(--text-3)]">
                        {formatDateShort(end.effective_at)} · {end.approved_by_name}
                      </span>
                    </div>
                    <p className="mt-1 text-[var(--text-2)]">{end.reason}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '保单号 *' : 'Policy Code *'}
              </label>
              <input
                className="ins-input"
                value={policyCode}
                onChange={(e) => setPolicyCode(e.target.value)}
                disabled={displayMode === 'renew'}
                placeholder="BX-2027-C02"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '保单名称' : 'Policy Name'}
              </label>
              <input
                className="ins-input"
                value={policyName}
                onChange={(e) => setPolicyName(e.target.value)}
                placeholder={locale === 'zh' ? '2027年度财产综合险' : '2027 Commercial Property'}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '保险人 *' : 'Insurer *'}
              </label>
              <input
                className="ins-input"
                value={insurer}
                onChange={(e) => setInsurer(e.target.value)}
                placeholder={locale === 'zh' ? '东海财产保险（演示）' : 'Insurer Name'}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '被保险主体 *' : 'Insured Entity *'}
              </label>
              <input
                className="ins-input"
                value={insuredRef}
                onChange={(e) => setInsuredRef(e.target.value)}
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '保障开始日 *' : 'Start Date *'}
              </label>
              <input
                type="date"
                className="ins-input"
                value={startAt}
                onChange={(e) => setStartAt(e.target.value)}
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '保障结束日 *' : 'End Date *'}
              </label>
              <input
                type="date"
                className="ins-input"
                value={endAt}
                onChange={(e) => setEndAt(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '险别类型' : 'Coverage Type'}
              </label>
              <AppSelect
                value={coverageType}
                onValueChange={setCoverageType}
                options={[
                  { value: 'property', label: locale === 'zh' ? '财产综合险' : 'Property' },
                  { value: 'vehicle', label: locale === 'zh' ? '企业车辆险' : 'Vehicle' },
                  { value: 'employer_liability', label: locale === 'zh' ? '雇主责任/团体险' : 'Employer Liability' },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '币种' : 'Currency'}
              </label>
              <AppSelect
                value={currency}
                onValueChange={setCurrency}
                options={[
                  { value: 'CNY', label: 'CNY' },
                  { value: 'USD', label: 'USD' },
                  { value: 'EUR', label: 'EUR' },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '每次事故限额（元）' : 'Per-Event Limit'}
              </label>
              <input
                type="number"
                className="ins-input"
                value={perEventYuan}
                onChange={(e) => setPerEventYuan(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '累计限额（元）' : 'Aggregate Limit'}
              </label>
              <input
                type="number"
                className="ins-input"
                value={aggregateYuan}
                onChange={(e) => setAggregateYuan(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '免赔计算规则' : 'Deductible Mode'}
              </label>
              <AppSelect
                value={deductibleMode}
                onValueChange={setDeductibleMode}
                options={[
                  { value: 'fixed_before_ratio', label: locale === 'zh' ? '固定免赔后乘赔付比例（默认）' : 'Fixed deductible before ratio' },
                  { value: 'percentage_deductible', label: locale === 'zh' ? '按损失比例免赔' : 'Percentage deductible' },
                  { value: 'limit_before_deductible', label: locale === 'zh' ? '先限额后扣免赔' : 'Limit before deductible' },
                  { value: 'manual_required', label: locale === 'zh' ? '复杂免赔顺序（强制人工核赔）' : 'Complex order (Manual only)' },
                ]}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '固定免赔（元）' : 'Fixed Deductible'}
                </label>
                <input
                  type="number"
                  className="ins-input"
                  value={deductibleYuan}
                  onChange={(e) => setDeductibleYuan(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '赔付比例 (%)' : 'Payout %'}
                </label>
                <input
                  type="number"
                  className="ins-input"
                  value={payoutPct}
                  onChange={(e) => setPayoutPct(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '标的与承保说明' : 'Covered Subject Notes'}
            </label>
            <textarea
              className="ins-textarea"
              value={subjectSummary}
              onChange={(e) => setSubjectSummary(e.target.value)}
              placeholder={locale === 'zh' ? '厂房、货架、设备、车辆或人员范围' : 'Covered assets or scope'}
            />
          </div>

          <div className="flex items-start gap-2 rounded-xl bg-[var(--info-soft)] p-3 text-xs text-[var(--info-text)]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {locale === 'zh'
                ? '新建或续保保单保存为草稿态，须由独立复核人核对原单条款后激活，不可自建自核。'
                : 'New or renewed policy terms start in draft and require independent verification before activation.'}
            </span>
          </div>
        </div>
      )}
    </DrawerShell>
  )
}
