import { useEffect, useState } from 'react'
import { Upload } from 'lucide-react'
import { api } from '@/lib/api'
import { hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { ControlRunItem, RiskItem } from '@/lib/types'
import { AppSelect } from './AppSelect'
import { FieldLabel, PrimaryButton, RightDrawer, SecondaryButton } from './CommonUI'

export default function ControlDrawer({
  open,
  mode,
  run,
  risks,
  onClose,
  onSaved,
}: {
  open: boolean
  mode: 'create' | 'submit' | 'test'
  run: ControlRunItem | null
  risks: RiskItem[]
  onClose: () => void
  onSaved: () => void
}) {
  const { t, lang } = useI18n()
  const displayRun = useFrozenSnapshot(run, open)
  const displayMode = useFrozenSnapshot(mode, open) ?? 'create'

  // Create control form
  const [code, setCode] = useState('')
  const [title, setTitle] = useState('')
  const [controlType, setControlType] = useState('preventive')
  const [frequency, setFrequency] = useState('quarterly')
  const [period, setPeriod] = useState('2027-Q1')
  const [dueDate, setDueDate] = useState('2027-03-31')
  const [selectedRiskIds, setSelectedRiskIds] = useState<string[]>([])
  const [desc, setDesc] = useState('')

  // Submit evidence form
  const [notes, setNotes] = useState('')
  const [evidenceIds, setEvidenceIds] = useState<string[]>([])
  const [uploading, setUploading] = useState(false)

  // Test form
  const [testResult, setTestResult] = useState<'passed' | 'failed'>('passed')
  const [testReason, setTestReason] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (mode === 'create') {
      setCode('')
      setTitle('')
      setControlType('preventive')
      setFrequency('quarterly')
      setPeriod('2027-Q1')
      setDueDate('2027-03-31')
      setSelectedRiskIds(risks.slice(0, 2).map((r) => r.id))
      setDesc('')
    } else if (mode === 'submit') {
      setNotes(run?.notes || '')
      setEvidenceIds(run?.evidenceManifest || [])
    } else {
      setTestResult('passed')
      setTestReason('')
    }
  }, [open, mode, run, risks])

  function toggleRisk(rid: string) {
    setSelectedRiskIds((prev) =>
      prev.includes(rid) ? prev.filter((x) => x !== rid) : [...prev, rid],
    )
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    try {
      const uploaded = await api.uploadFile(file)
      setEvidenceIds((prev) => [...prev, `${uploaded.fileName} (${uploaded.id})`])
      await hostToast('success', lang === 'zh' ? '证据文件已上传' : 'Evidence uploaded')
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  async function handleSave() {
    setSaving(true)
    try {
      if (displayMode === 'create') {
        await api.createControl({
          code: code.trim(),
          title: title.trim(),
          controlType,
          frequency,
          ownerId: 2002,
          ownerName: '孙越',
          period,
          dueDate,
          riskIds: selectedRiskIds,
          description: desc.trim(),
        })
        await hostToast(
          'success',
          lang === 'zh'
            ? '控制已创建并生成唯一一条当期执行单'
            : 'Control created with single periodic run',
        )
      } else if (displayMode === 'submit' && displayRun) {
        await api.submitControlEvidence(
          displayRun.id,
          evidenceIds,
          notes.trim(),
          displayRun.version,
        )
        await hostToast(
          'success',
          lang === 'zh'
            ? '证据已提交，待独立测试人核验（上传不自动判有效）'
            : 'Evidence submitted for independent test',
        )
      } else if (displayMode === 'test' && displayRun) {
        await api.testControlRun(
          displayRun.id,
          testResult,
          testReason.trim(),
          displayRun.version,
        )
        await hostToast(
          'success',
          lang === 'zh' ? '控制独立测试结论已记录' : 'Control test recorded',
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

  const drawerTitle =
    displayMode === 'create'
      ? t('newControl')
      : displayMode === 'submit'
        ? `${lang === 'zh' ? '提交控制证据' : 'Submit Evidence'} · ${displayRun?.controlCode}`
        : `${lang === 'zh' ? '独立控制测试' : 'Independent Test'} · ${displayRun?.controlCode}`

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={drawerTitle}
      subtitle={displayRun?.controlTitle}
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('cancel')}</SecondaryButton>
          <PrimaryButton onClick={handleSave} disabled={saving || uploading}>
            {saving ? t('loading') : t('confirm')}
          </PrimaryButton>
        </>
      }
    >
      {displayMode === 'create' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel required>{lang === 'zh' ? '控制编码' : 'Control Code'}</FieldLabel>
              <input
                className="rk-input"
                placeholder="CTL-SC-03"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel>{lang === 'zh' ? '控制性质' : 'Type'}</FieldLabel>
              <AppSelect
                value={controlType}
                onValueChange={setControlType}
                options={[
                  { value: 'preventive', label: lang === 'zh' ? '预防性 (Preventive)' : 'Preventive' },
                  { value: 'detective', label: lang === 'zh' ? '侦测性 (Detective)' : 'Detective' },
                ]}
              />
            </div>
          </div>
          <div>
            <FieldLabel required>{lang === 'zh' ? '控制名称' : 'Control Title'}</FieldLabel>
            <input className="rk-input" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <FieldLabel>{lang === 'zh' ? '执行频次' : 'Frequency'}</FieldLabel>
              <AppSelect
                value={frequency}
                onValueChange={setFrequency}
                options={[
                  { value: 'monthly', label: lang === 'zh' ? '月度' : 'Monthly' },
                  { value: 'quarterly', label: lang === 'zh' ? '季度' : 'Quarterly' },
                  { value: 'semiannual', label: lang === 'zh' ? '半年度' : 'Semiannual' },
                  { value: 'annual', label: lang === 'zh' ? '年度' : 'Annual' },
                ]}
              />
            </div>
            <div>
              <FieldLabel>{lang === 'zh' ? '首期周期' : 'Initial Period'}</FieldLabel>
              <input className="rk-input" value={period} onChange={(e) => setPeriod(e.target.value)} />
            </div>
            <div className="min-w-0">
              <FieldLabel>{lang === 'zh' ? '截止日期' : 'Due Date'}</FieldLabel>
              <input
                type="date"
                className="rk-input"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
          </div>
          <div>
            <FieldLabel>
              {lang === 'zh'
                ? '覆盖风险（支持共享控制，当期仅计 1 次执行分母）'
                : 'Covered Risks (Shared control counts once per period)'}
            </FieldLabel>
            <div className="max-h-44 space-y-1.5 overflow-y-auto rounded-xl bg-[var(--block-2)] p-2.5">
              {risks
                .filter((r) => r.status !== 'merged')
                .map((r) => (
                  <label
                    key={r.id}
                    className="flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 text-xs hover:bg-[var(--fill)]"
                  >
                    <span className="flex h-5 items-center">
                      <input
                        type="checkbox"
                        className="accent-[var(--brand)]"
                        checked={selectedRiskIds.includes(r.id)}
                        onChange={() => toggleRisk(r.id)}
                      />
                    </span>
                    <span className="leading-5 text-[var(--text)]">
                      <strong>{r.code}</strong> · {r.title}
                    </span>
                  </label>
                ))}
            </div>
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '控制说明' : 'Description'}</FieldLabel>
            <textarea className="rk-textarea" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} />
          </div>
        </div>
      ) : displayMode === 'submit' ? (
        <div className="space-y-4">
          <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-2)]">
            {lang === 'zh'
              ? '上传证据仅代表已提交执行记录，不会自动判定控制有效，需经独立测试人核验通过。'
              : 'Uploading evidence submits the run for independent testing and never auto-marks the control effective.'}
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '上传证据附件（单件 ≤ 20MB）' : 'Upload Evidence File'}</FieldLabel>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[var(--fill-button)] px-3 py-2 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]">
              <Upload className="size-3.5" />
              {uploading ? t('loading') : lang === 'zh' ? '选择附件上传' : 'Choose File'}
              <input type="file" className="hidden" onChange={handleFileUpload} />
            </label>
            {evidenceIds.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {evidenceIds.map((ev, idx) => (
                  <span key={idx} className="rounded-full bg-[var(--fill)] px-2.5 py-0.5 text-[11px] text-[var(--text-2)]">
                    {ev}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div>
            <FieldLabel required>{lang === 'zh' ? '执行记录说明' : 'Execution Notes'}</FieldLabel>
            <textarea
              className="rk-textarea"
              rows={4}
              placeholder={lang === 'zh' ? '记录当期控制执行范围、抽检批次与结果摘要' : 'Describe execution evidence'}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1">
            <div className="text-[var(--text-3)]">
              {lang === 'zh' ? '提交人：' : 'Submitted by: '}
              {displayRun?.submittedByName || '-'}
            </div>
            <div className="text-[var(--text)]">{displayRun?.notes || '—'}</div>
          </div>
          <div>
            <FieldLabel required>{lang === 'zh' ? '独立测试结论（提交人不可自测）' : 'Test Conclusion'}</FieldLabel>
            <AppSelect
              value={testResult}
              onValueChange={(v) => setTestResult(v as 'passed' | 'failed')}
              options={[
                { value: 'passed', label: lang === 'zh' ? '通过（控制有效）' : 'Passed (Effective)' },
                { value: 'failed', label: lang === 'zh' ? '失败（控制失效/退回补证）' : 'Failed (Ineffective)' },
              ]}
            />
          </div>
          <div>
            <FieldLabel required>{lang === 'zh' ? '测试依据与核验意见' : 'Testing Basis'}</FieldLabel>
            <textarea
              className="rk-textarea"
              rows={4}
              value={testReason}
              onChange={(e) => setTestReason(e.target.value)}
            />
          </div>
        </div>
      )}
    </RightDrawer>
  )
}
