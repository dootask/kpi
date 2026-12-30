import { useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { IndicatorItem, ObservationItem, RiskItem } from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  FieldLabel,
  formatScaled,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
  StatusPill,
} from './CommonUI'

export default function KriDrawer({
  open,
  mode,
  indicator,
  risks,
  onClose,
  onSaved,
}: {
  open: boolean
  mode: 'create' | 'observe'
  indicator: IndicatorItem | null
  risks: RiskItem[]
  onClose: () => void
  onSaved: () => void
}) {
  const { t, lang } = useI18n()
  const displayInd = useFrozenSnapshot(indicator, open)
  const displayMode = useFrozenSnapshot(mode, open) ?? 'create'

  // Configure KRI state
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [unit, setUnit] = useState('%')
  const [direction, setDirection] = useState('above')
  const [upperVal, setUpperVal] = useState('60')
  const [recoveryVal, setRecoveryVal] = useState('55')
  const [consec, setConsec] = useState('2')
  const [selectedRiskIds, setSelectedRiskIds] = useState<string[]>([])

  // Observation state
  const [period, setPeriod] = useState('2027-02')
  const [quality, setQuality] = useState<'verified' | 'estimated' | 'missing' | 'unknown'>('verified')
  const [valueInput, setValueInput] = useState('54')
  const [sourceKey, setSourceKey] = useState('')
  const [note, setNote] = useState('')
  const [history, setHistory] = useState<ObservationItem[]>([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (mode === 'create') {
      setCode('')
      setName('')
      setUnit('%')
      setDirection('above')
      setUpperVal('60')
      setRecoveryVal('55')
      setConsec('2')
      setSelectedRiskIds(risks.slice(0, 1).map((r) => r.id))
    } else if (indicator) {
      setPeriod('2027-02')
      setQuality('verified')
      setValueInput('54')
      setSourceKey(`${indicator.code.toLowerCase()}:2027-02`)
      setNote('')
      api
        .listObservations(indicator.id)
        .then((res) => setHistory(res.items))
        .catch(() => setHistory([]))
    }
  }, [open, mode, indicator, risks])

  async function handleSave() {
    setSaving(true)
    try {
      if (displayMode === 'create') {
        await api.configureIndicator({
          code: code.trim(),
          name: name.trim(),
          unit: unit.trim() || '%',
          direction,
          upperLimitScaled: Math.round(Number(upperVal || 0) * 100),
          recoveryLimitScaled: Math.round(Number(recoveryVal || 0) * 100),
          consecutivePeriods: Math.max(1, Number(consec || 2)),
          riskIds: selectedRiskIds,
        })
        await hostToast('success', lang === 'zh' ? 'KRI 指标已配置' : 'KRI configured')
      } else if (displayInd) {
        const isMissing = quality === 'missing' || quality === 'unknown'
        const res = await api.recordObservation(displayInd.id, {
          period: period.trim(),
          quality,
          valueScaled: isMissing ? null : Math.round(Number(valueInput || 0) * 100),
          sourceKey: sourceKey.trim(),
          note: note.trim(),
        })
        await hostToast(
          'success',
          res.deduplicated
            ? lang === 'zh'
              ? '检测到重复来源键，已幂等跳过（未重复报警）'
              : 'Duplicate source key skipped idempotently'
            : lang === 'zh'
              ? '观察值已录入并重算预警状态'
              : 'Observation recorded & alert evaluated',
        )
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
        displayMode === 'create'
          ? t('newKri')
          : `${lang === 'zh' ? '录入观察值' : 'Record Observation'} · ${displayInd?.code}`
      }
      subtitle={displayInd?.name}
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('cancel')}</SecondaryButton>
          <PrimaryButton onClick={handleSave} disabled={saving}>
            {saving ? t('loading') : t('save')}
          </PrimaryButton>
        </>
      }
    >
      {displayMode === 'create' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel required>{lang === 'zh' ? '指标编码' : 'KRI Code'}</FieldLabel>
              <input className="rk-input" placeholder="KRI-SC-03" value={code} onChange={(e) => setCode(e.target.value)} />
            </div>
            <div>
              <FieldLabel required>{lang === 'zh' ? '单位' : 'Unit'}</FieldLabel>
              <input className="rk-input" value={unit} onChange={(e) => setUnit(e.target.value)} />
            </div>
          </div>
          <div>
            <FieldLabel required>{lang === 'zh' ? '指标名称' : 'Indicator Name'}</FieldLabel>
            <input className="rk-input" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <FieldLabel>{lang === 'zh' ? '越限方向' : 'Direction'}</FieldLabel>
              <AppSelect
                value={direction}
                onValueChange={setDirection}
                options={[
                  { value: 'above', label: lang === 'zh' ? '高于上限报警' : 'Above Upper' },
                  { value: 'below', label: lang === 'zh' ? '低于下限报警' : 'Below Lower' },
                ]}
              />
            </div>
            <div>
              <FieldLabel>{lang === 'zh' ? '报警阈值' : 'Alert Threshold'}</FieldLabel>
              <input className="rk-input" type="number" step="0.1" value={upperVal} onChange={(e) => setUpperVal(e.target.value)} />
            </div>
            <div>
              <FieldLabel>{lang === 'zh' ? '恢复阈值（防抖）' : 'Recovery Threshold'}</FieldLabel>
              <input className="rk-input" type="number" step="0.1" value={recoveryVal} onChange={(e) => setRecoveryVal(e.target.value)} />
            </div>
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '连续超限期数触发报警' : 'Consecutive Breach Periods'}</FieldLabel>
            <input className="rk-input" type="number" min="1" value={consec} onChange={(e) => setConsec(e.target.value)} />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-2)]">
            {lang === 'zh'
              ? `规则：高于 ${formatScaled(displayInd?.upperLimitScaled ?? 0, displayInd?.unit)} 连续 ${displayInd?.consecutivePeriods ?? 2} 期报警，低于 ${formatScaled(displayInd?.recoveryLimitScaled ?? 0, displayInd?.unit)} 恢复关闭。缺数不等于 0 且不触发误恢复。`
              : `Rule: breach > ${formatScaled(displayInd?.upperLimitScaled ?? 0, displayInd?.unit)} for ${displayInd?.consecutivePeriods ?? 2} periods to alert; recover < ${formatScaled(displayInd?.recoveryLimitScaled ?? 0, displayInd?.unit)}. Missing never triggers recovery.`}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel required>{lang === 'zh' ? '取数期' : 'Period'}</FieldLabel>
              <input
                className="rk-input"
                value={period}
                onChange={(e) => {
                  setPeriod(e.target.value)
                  if (displayInd) setSourceKey(`${displayInd.code.toLowerCase()}:${e.target.value}`)
                }}
              />
            </div>
            <div>
              <FieldLabel required>{lang === 'zh' ? '数据质量' : 'Data Quality'}</FieldLabel>
              <AppSelect
                value={quality}
                onValueChange={(v) => setQuality(v as typeof quality)}
                options={[
                  { value: 'verified', label: t('verifiedQuality') },
                  { value: 'estimated', label: t('estimatedQuality') },
                  { value: 'missing', label: `${t('missingQuality')} (≠ 0)` },
                  { value: 'unknown', label: `${t('unknownQuality')} (≠ 0)` },
                ]}
              />
            </div>
          </div>

          {quality !== 'missing' && quality !== 'unknown' ? (
            <div>
              <FieldLabel required>
                {lang === 'zh' ? `观察数值 (${displayInd?.unit || '%'})` : `Value (${displayInd?.unit || '%'})`}
              </FieldLabel>
              <input
                className="rk-input"
                type="number"
                step="0.01"
                value={valueInput}
                onChange={(e) => setValueInput(e.target.value)}
              />
            </div>
          ) : null}

          <div>
            <FieldLabel>{lang === 'zh' ? '来源幂等键 (source_key)' : 'Source Key (Idempotency)'}</FieldLabel>
            <input className="rk-input" value={sourceKey} onChange={(e) => setSourceKey(e.target.value)} />
          </div>

          <div>
            <FieldLabel>{lang === 'zh' ? '备注' : 'Note'}</FieldLabel>
            <input className="rk-input" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>

          <div className="space-y-2 pt-2">
            <div className="text-xs font-semibold text-[var(--text-2)]">
              {lang === 'zh' ? '历史观察值与修订链' : 'Observation History'}
            </div>
            <div className="space-y-1.5">
              {history.map((o) => (
                <div
                  key={o.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-medium text-[var(--text)]">{o.period}</span>{' '}
                    <span className="text-[11px] text-[var(--text-3)]">rev.{o.revisionNo}</span>
                    {o.note ? <div className="text-[11px] text-[var(--text-3)]">{o.note}</div> : null}
                  </div>
                  <div className="flex items-center gap-2 tabular-nums">
                    {o.quality === 'missing' || o.quality === 'unknown' ? (
                      <StatusPill
                        label={o.quality === 'missing' ? t('missingQuality') : t('unknownQuality')}
                        tone="warning"
                      />
                    ) : (
                      <span className="font-semibold text-[var(--text)]">
                        {formatScaled(o.valueScaled, displayInd?.unit)}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </RightDrawer>
  )
}
