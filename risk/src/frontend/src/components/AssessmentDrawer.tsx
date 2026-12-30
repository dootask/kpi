import { useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2 } from 'lucide-react'
import { api } from '@/lib/api'
import { hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { AssessmentPreviewResult, RiskItem } from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  bandI18nKey,
  bandTone,
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
  StatusPill,
} from './CommonUI'

const SCALE_OPTS = [
  { value: '1', label: '1' },
  { value: '2', label: '2' },
  { value: '3', label: '3' },
  { value: '4', label: '4' },
  { value: '5', label: '5' },
]

export default function AssessmentDrawer({
  open,
  risk,
  onClose,
  onSaved,
}: {
  open: boolean
  risk: RiskItem | null
  onClose: () => void
  onSaved: () => void
}) {
  const { t, lang } = useI18n()
  const displayRisk = useFrozenSnapshot(risk, open)

  const [period, setPeriod] = useState('2027-Q2')
  const [inherentL, setInherentL] = useState('4')
  const [impactFin, setImpactFin] = useState('5')
  const [impactComp, setImpactComp] = useState('3')
  const [impactOps, setImpactOps] = useState('5')
  const [residualL, setResidualL] = useState('2')
  const [resFin, setResFin] = useState('4')
  const [resComp, setResComp] = useState('2')
  const [resOps, setResOps] = useState('4')
  const [rationale, setRationale] = useState('')
  const [preview, setPreview] = useState<AssessmentPreviewResult | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open || !risk) return
    const latest = risk.latestAssessment
    setInherentL(String(latest?.inherentL ?? 4))
    setImpactFin(String(latest?.impactFinance ?? latest?.inherentI ?? 4))
    setImpactComp(String(latest?.impactCompliance ?? 2))
    setImpactOps(String(latest?.impactOperations ?? latest?.inherentI ?? 4))
    setResidualL(String(latest?.residualL ?? 3))
    setResFin(String(latest?.residualImpactFinance ?? latest?.residualI ?? 3))
    setResComp(String(latest?.residualImpactCompliance ?? 2))
    setResOps(String(latest?.residualImpactOperations ?? latest?.residualI ?? 3))
    setRationale('')
  }, [open, risk])

  useEffect(() => {
    if (!open || !risk) return
    const timer = window.setTimeout(() => {
      const inI = Math.max(Number(impactFin), Number(impactComp), Number(impactOps))
      const resI = Math.max(Number(resFin), Number(resComp), Number(resOps))
      api
        .previewAssessment(risk.id, {
          period,
          inherentL: Number(inherentL),
          inherentI: inI,
          impactFinance: Number(impactFin),
          impactCompliance: Number(impactComp),
          impactOperations: Number(impactOps),
          residualL: Number(residualL),
          residualI: resI,
          residualImpactFinance: Number(resFin),
          residualImpactCompliance: Number(resComp),
          residualImpactOperations: Number(resOps),
          rationale,
        })
        .then(setPreview)
        .catch(() => {})
    }, 150)
    return () => window.clearTimeout(timer)
  }, [
    open,
    risk,
    period,
    inherentL,
    impactFin,
    impactComp,
    impactOps,
    residualL,
    resFin,
    resComp,
    resOps,
    rationale,
  ])

  async function saveAssessment(andSubmit: boolean) {
    if (!risk) return
    setSaving(true)
    try {
      const inI = Math.max(Number(impactFin), Number(impactComp), Number(impactOps))
      const resI = Math.max(Number(resFin), Number(resComp), Number(resOps))
      const draft = await api.saveAssessmentDraft(risk.id, {
        period,
        inherentL: Number(inherentL),
        inherentI: inI,
        impactFinance: Number(impactFin),
        impactCompliance: Number(impactComp),
        impactOperations: Number(impactOps),
        residualL: Number(residualL),
        residualI: resI,
        residualImpactFinance: Number(resFin),
        residualImpactCompliance: Number(resComp),
        residualImpactOperations: Number(resOps),
        controlIds: preview?.passedControlIds ?? [],
        rationale: rationale.trim(),
      })
      if (andSubmit) {
        await api.submitAssessment(draft.id, draft.version)
        await hostToast('success', lang === 'zh' ? '评估已提交等待独立复核' : 'Assessment submitted')
      } else {
        await hostToast('success', lang === 'zh' ? '评估草稿已保存' : 'Assessment draft saved')
      }
      onSaved()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={
        displayRisk
          ? `${lang === 'zh' ? '风险评估' : 'Assess'} · ${displayRisk.code}`
          : t('assess')
      }
      subtitle={displayRisk?.title}
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('cancel')}</SecondaryButton>
          <SecondaryButton disabled={saving} onClick={() => saveAssessment(false)}>
            {lang === 'zh' ? '存草稿' : 'Save Draft'}
          </SecondaryButton>
          <PrimaryButton disabled={saving} onClick={() => saveAssessment(true)}>
            {lang === 'zh' ? '保存并送审' : 'Save & Submit'}
          </PrimaryButton>
        </>
      }
    >
      <div className="space-y-4">
        {/* Live Preview Summary */}
        {preview ? (
          <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[var(--text)]">
                {preview.matrixCode} v{preview.matrixVersionNo} · max({lang === 'zh' ? '多维影响取最大值' : 'Max Impact'})
              </span>
              {preview.appetiteExceeded ? (
                <StatusPill
                  label={lang === 'zh' ? `超出偏好上限(${t(bandI18nKey(preview.appetiteMaxBand))})` : 'Exceeds Appetite'}
                  tone="danger"
                />
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-3 tabular-nums">
              <div className="rounded-lg bg-[var(--block)] p-2.5">
                <div className="text-[11px] text-[var(--text-3)]">{t('inherent')}</div>
                <div className="mt-1 flex items-center gap-2">
                  <span className="text-lg font-bold text-[var(--text)]">{preview.inherentScore}</span>
                  <StatusPill
                    label={t(bandI18nKey(preview.inherentBand))}
                    tone={bandTone(preview.inherentBand)}
                  />
                </div>
                <div className="text-[11px] text-[var(--text-3)]">
                  L{preview.inherentL} × I{preview.inherentI}
                </div>
              </div>
              <div className="rounded-lg bg-[var(--block)] p-2.5">
                <div className="text-[11px] text-[var(--text-3)]">{t('residual')}</div>
                <div className="mt-1 flex items-center gap-2">
                  <span className="text-lg font-bold text-[var(--text)]">{preview.residualScore}</span>
                  <StatusPill
                    label={t(bandI18nKey(preview.residualBand))}
                    tone={bandTone(preview.residualBand)}
                  />
                </div>
                <div className="text-[11px] text-[var(--text-3)]">
                  L{preview.residualL} × I{preview.residualI}
                </div>
              </div>
            </div>
            {preview.missingEvidenceWarnings.length > 0 ? (
              <div className="space-y-1 rounded-lg bg-[var(--danger-soft)] p-2.5 text-[var(--danger-text)]">
                {preview.missingEvidenceWarnings.map((w, idx) => (
                  <div key={idx} className="flex items-start gap-1.5">
                    <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-[var(--primary-text)]">
                <CheckCircle2 className="size-3.5 shrink-0" />
                <span>
                  {lang === 'zh'
                    ? '满足送审条件，送审后将交由独立复核人审批（不可自审）'
                    : 'Ready to submit for independent review'}
                </span>
              </div>
            )}
          </div>
        ) : null}

        <div>
          <FieldLabel required>{lang === 'zh' ? '评估周期' : 'Assessment Period'}</FieldLabel>
          <input className="rk-input" value={period} onChange={(e) => setPeriod(e.target.value)} />
        </div>

        <div className="space-y-2.5">
          <div className="text-xs font-semibold text-[var(--text)]">
            {lang === 'zh' ? '1. 固有评估（无控制前敞口）' : '1. Inherent Assessment'}
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div>
              <FieldLabel>{lang === 'zh' ? '可能性 L' : 'Likelihood'}</FieldLabel>
              <AppSelect value={inherentL} onValueChange={setInherentL} options={SCALE_OPTS} />
            </div>
            <div>
              <FieldLabel>{lang === 'zh' ? '财务影响' : 'Finance I'}</FieldLabel>
              <AppSelect value={impactFin} onValueChange={setImpactFin} options={SCALE_OPTS} />
            </div>
            <div>
              <FieldLabel>{lang === 'zh' ? '合规影响' : 'Compliance I'}</FieldLabel>
              <AppSelect value={impactComp} onValueChange={setImpactComp} options={SCALE_OPTS} />
            </div>
            <div>
              <FieldLabel>{lang === 'zh' ? '运营影响' : 'Ops I'}</FieldLabel>
              <AppSelect value={impactOps} onValueChange={setImpactOps} options={SCALE_OPTS} />
            </div>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="text-xs font-semibold text-[var(--text)]">
            {lang === 'zh' ? '2. 剩余评估（须关联已通过测试控制依据）' : '2. Residual Assessment'}
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div>
              <FieldLabel>{lang === 'zh' ? '剩余 L' : 'Residual L'}</FieldLabel>
              <AppSelect value={residualL} onValueChange={setResidualL} options={SCALE_OPTS} />
            </div>
            <div>
              <FieldLabel>{lang === 'zh' ? '剩余财务' : 'Res. Fin'}</FieldLabel>
              <AppSelect value={resFin} onValueChange={setResFin} options={SCALE_OPTS} />
            </div>
            <div>
              <FieldLabel>{lang === 'zh' ? '剩余合规' : 'Res. Comp'}</FieldLabel>
              <AppSelect value={resComp} onValueChange={setResComp} options={SCALE_OPTS} />
            </div>
            <div>
              <FieldLabel>{lang === 'zh' ? '剩余运营' : 'Res. Ops'}</FieldLabel>
              <AppSelect value={resOps} onValueChange={setResOps} options={SCALE_OPTS} />
            </div>
          </div>
        </div>

        <div>
          <FieldLabel required>{lang === 'zh' ? '评估理由与控制有效性依据' : 'Rationale & Control Evidence'}</FieldLabel>
          <textarea
            className="rk-textarea"
            rows={3}
            placeholder={
              lang === 'zh'
                ? '说明固有打分依据以及哪些已通过独立测试的控制支撑了剩余分值变化'
                : 'Explain scoring basis and passed controls supporting residual score'
            }
            value={rationale}
            onChange={(e) => setRationale(e.target.value)}
          />
        </div>
      </div>
    </RightDrawer>
  )
}
