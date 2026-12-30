import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  Plus,
  Send,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { AuthUser, CalibrationJob, Instrument } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

interface PointDraft {
  label: string
  unit: string
  standardValue: string
  measuredValue: string
  toleranceLimit: string
  conversionUnit: string
  conversionFactor: string
  uncertainty: string
}

interface Props {
  open: boolean
  job: CalibrationJob | null
  createForInstrument: Instrument | null
  me: AuthUser | null
  onClose: () => void
  onChanged: () => void
}

function defaultPoints(inst?: Instrument | null): PointDraft[] {
  const unit = inst?.unit || 'mm'
  return [
    {
      label: '25% 量程点',
      unit,
      standardValue: '25.00',
      measuredValue: '25.01',
      toleranceLimit: '0.03',
      conversionUnit: unit === 'mm' ? 'um' : '',
      conversionFactor: unit === 'mm' ? '1000' : '1',
      uncertainty: `0.01 ${unit}`,
    },
    {
      label: '50% 量程点',
      unit,
      standardValue: '75.00',
      measuredValue: '75.02',
      toleranceLimit: '0.03',
      conversionUnit: unit === 'mm' ? 'um' : '',
      conversionFactor: unit === 'mm' ? '1000' : '1',
      uncertainty: `0.01 ${unit}`,
    },
    {
      label: '100% 满量程点',
      unit,
      standardValue: '150.00',
      measuredValue: '150.01',
      toleranceLimit: '0.03',
      conversionUnit: unit === 'mm' ? 'um' : '',
      conversionFactor: unit === 'mm' ? '1000' : '1',
      uncertainty: `0.01 ${unit}`,
    },
  ]
}

export default function CalibrationJobDrawer({
  open,
  job,
  createForInstrument,
  me,
  onClose,
  onChanged,
}: Props) {
  const { locale } = useI18n()
  const zh = locale === 'zh'
  const activeJob = useFrozenSnapshot(job, open)
  const targetInst = useFrozenSnapshot(createForInstrument, open)

  const [mode, setMode] = useState<'internal' | 'external'>('external')
  const [labName, setLabName] = useState('华南计量检测研究院')
  const [labContact, setLabContact] = useState('')
  const [expectedReturnDate, setExpectedReturnDate] = useState('2027-01-15')
  const [costYuan, setCostYuan] = useState('380')
  const [costNote, setCostNote] = useState('')

  const [certNo, setCertNo] = useState('')
  const [calDate, setCalDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [validUntil, setValidUntil] = useState('2027-12-29')
  const [uncertaintyDisplay, setUncertaintyDisplay] = useState('U = 0.01 mm (k=2)')
  const [points, setPoints] = useState<PointDraft[]>(() => defaultPoints(null))

  const [reviewComment, setReviewComment] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    if (activeJob) {
      setLabName(activeJob.labName || '华南计量检测研究院')
      setLabContact(activeJob.labContact || '')
      setExpectedReturnDate(activeJob.expectedReturnDate || '2027-01-15')
      setCostYuan(String(Math.round((activeJob.costCents || 0) / 100)))
      setCostNote(activeJob.costNote || '')
      setCertNo(activeJob.certificateNo || `CERT-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`)
      setCalDate(activeJob.calibrationDate || new Date().toISOString().slice(0, 10))
      setValidUntil(activeJob.validUntil || '2027-12-29')
      setUncertaintyDisplay(activeJob.uncertaintyDisplay || 'U = 0.01 mm (k=2)')
      if (activeJob.points.length > 0) {
        setPoints(
          activeJob.points.map((p) => ({
            label: p.label,
            unit: p.unit,
            standardValue: p.standardValue,
            measuredValue: p.measuredValue,
            toleranceLimit: p.toleranceLimit,
            conversionUnit: p.conversionUnit,
            conversionFactor: p.conversionFactor,
            uncertainty: p.uncertainty,
          })),
        )
      } else {
        setPoints(defaultPoints(null))
      }
      setReviewComment('')
    } else if (targetInst) {
      setMode(targetInst.calibrationMode || 'external')
      setLabName(
        targetInst.calibrationMode === 'internal'
          ? '企业内部计量室'
          : '华南计量检测研究院',
      )
      setLabContact('')
      setExpectedReturnDate('2027-01-15')
      setCostYuan(targetInst.calibrationMode === 'internal' ? '0' : '380')
      setCostNote('')
      setPoints(defaultPoints(targetInst))
    }
  }, [open, activeJob, targetInst])

  const canReviewQuality = Boolean(me?.isAdmin || me?.isQuality)

  async function handleCreateJob(e: React.FormEvent) {
    e.preventDefault()
    if (!targetInst) return
    setBusy(true)
    try {
      const res = await api.createJob(targetInst.id, {
        mode,
        labName: labName.trim(),
        labContact: labContact.trim(),
        expectedReturnDate: expectedReturnDate.trim(),
        costCents: Math.round((Number(costYuan) || 0) * 100),
        costNote: costNote.trim(),
      })
      void showToast(
        'success',
        zh ? `已创建校准任务 ${res.job.jobNo}` : `Created ${res.job.jobNo}`,
      )
      onChanged()
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleSend() {
    if (!activeJob) return
    setBusy(true)
    try {
      await api.sendJob(activeJob.id, {
        labName: labName.trim(),
        labContact: labContact.trim(),
        expectedReturnDate: expectedReturnDate.trim(),
        costCents: Math.round((Number(costYuan) || 0) * 100),
        costNote: costNote.trim(),
        version: activeJob.version,
      })
      void showToast('success', zh ? '已登记送检，设备状态更新为已送检' : 'Marked as sent out')
      onChanged()
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleSubmitResults(e: React.FormEvent) {
    e.preventDefault()
    if (!activeJob) return
    setBusy(true)
    try {
      const res = await api.submitJobResults(activeJob.id, {
        certificateNo: certNo.trim(),
        calibrationDate: calDate.trim(),
        validUntil: validUntil.trim(),
        uncertaintyDisplay: uncertaintyDisplay.trim(),
        conclusion: 'pass',
        version: activeJob.version,
        points,
      })
      if (res.impactAssessment) {
        void showToast(
          'warning',
          zh
            ? `检测到超差！设备已自动隔离并生成影响评估 ${res.impactAssessment.assessmentNo}`
            : `Out-of-tolerance detected! Quarantined with ${res.impactAssessment.assessmentNo}`,
        )
      } else {
        void showToast(
          'success',
          zh ? '校准多点数据与证书已提交，等待质量负责人审核' : 'Results submitted for review',
        )
      }
      onChanged()
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleReview(decision: 'approve_pass' | 'approve_fail') {
    if (!activeJob) return
    const ok = await confirmAction({
      title:
        decision === 'approve_pass'
          ? zh
            ? '确认审核合格并放行设备'
            : 'Approve Passing Calibration'
          : zh
            ? '确认超差不合格并强制隔离'
            : 'Confirm Failure & Quarantine',
      content:
        decision === 'approve_pass'
          ? zh
            ? `确认签核证书 ${activeJob.certificateNo} 合格，将 ${activeJob.instrumentCode} 标记为有效至 ${activeJob.validUntil}？`
            : `Approve ${activeJob.certificateNo} and mark ${activeJob.instrumentCode} calibrated until ${activeJob.validUntil}?`
          : zh
            ? `确认将 ${activeJob.instrumentCode} 判定不合格并立即隔离？系统将阻止新使用日志并生成影响评估单。`
            : `Reject and quarantine ${activeJob.instrumentCode}? New usage logs will be blocked and an impact assessment generated.`,
      okType: decision === 'approve_pass' ? 'primary' : 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await api.reviewJob(activeJob.id, {
        decision,
        comment: reviewComment.trim(),
        version: activeJob.version,
      })
      void showToast(
        decision === 'approve_pass' ? 'success' : 'warning',
        decision === 'approve_pass'
          ? zh
            ? '审核签核通过，设备已恢复有效状态'
            : 'Calibration approved'
          : zh
            ? `已判定超差隔离${res.impactAssessment ? `（${res.impactAssessment.assessmentNo}）` : ''}`
            : 'Quarantined and impact assessment created',
      )
      onChanged()
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleUploadCert(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file || !activeJob) return
    setBusy(true)
    try {
      await api.uploadCertificateFile(activeJob.id, file)
      void showToast('success', zh ? `证书文件 ${file.name} 上传成功` : `Uploaded ${file.name}`)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
      e.target.value = ''
    }
  }

  const isCreate = !activeJob && Boolean(targetInst)
  const title = isCreate
    ? `${zh ? '发起校准任务' : 'New Calibration Job'} · ${targetInst?.code ?? ''}`
    : activeJob
      ? `${activeJob.jobNo} · ${activeJob.instrumentCode}`
      : ''

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={title}
      subtitle={
        isCreate
          ? targetInst?.name
          : activeJob
            ? `${activeJob.instrumentName} · ${activeJob.labName || (activeJob.mode === 'internal' ? '内部计量室' : '外送实验室')}`
            : ''
      }
      badge={
        activeJob ? <StatusBadge status={activeJob.status} prefix="job_" /> : null
      }
      widthClass="md:max-w-[700px]"
    >
      {isCreate && targetInst ? (
        <form onSubmit={handleCreateJob} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '校准方式' : 'Calibration Mode'}
              </span>
              <AppSelect
                value={mode}
                onValueChange={(v) => setMode(v as 'internal' | 'external')}
                options={[
                  { value: 'external', label: zh ? '外送校准' : 'External Lab' },
                  { value: 'internal', label: zh ? '内部校准' : 'Internal' },
                ]}
              />
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '校准实验室 / 计量室' : 'Laboratory'}
              </span>
              <input
                className="cal-input"
                value={labName}
                onChange={(e) => setLabName(e.target.value)}
                required
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '实验室联系人' : 'Lab Contact'}
              </span>
              <input
                className="cal-input"
                value={labContact}
                onChange={(e) => setLabContact(e.target.value)}
              />
            </label>
            <label className="block min-w-0 space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '预计回收日期' : 'Expected Return Date'}
              </span>
              <input
                type="date"
                className="cal-input"
                value={expectedReturnDate}
                onChange={(e) => setExpectedReturnDate(e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '预估费用（元）' : 'Est. Fee (CNY)'}
              </span>
              <input
                type="number"
                min={0}
                className="cal-input"
                value={costYuan}
                onChange={(e) => setCostYuan(e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {zh ? '费用与送检备注' : 'Remarks'}
              </span>
              <input
                className="cal-input"
                value={costNote}
                onChange={(e) => setCostNote(e.target.value)}
              />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
            >
              {zh ? '取消' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white cal-hover-primary disabled:opacity-60"
            >
              {zh ? '创建校准任务' : 'Create Job'}
            </button>
          </div>
        </form>
      ) : activeJob ? (
        <div className="space-y-5">
          {/* Step 1: Dispatch action if planned */}
          {activeJob.status === 'planned' ? (
            <section className="space-y-3 rounded-xl bg-[var(--fill-subtle)] p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[var(--text)]">
                  {zh ? '步骤 1：送检登记' : 'Step 1: Dispatch for Calibration'}
                </h3>
                <button
                  type="button"
                  onClick={handleSend}
                  disabled={busy}
                  className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white cal-hover-primary disabled:opacity-60"
                >
                  <Send className="h-3.5 w-3.5" />
                  {zh ? '确认送出' : 'Mark Sent Out'}
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <input
                  className="cal-input"
                  placeholder={zh ? '实验室名称' : 'Lab name'}
                  value={labName}
                  onChange={(e) => setLabName(e.target.value)}
                />
                <input
                  className="cal-input"
                  placeholder={zh ? '联系人' : 'Contact'}
                  value={labContact}
                  onChange={(e) => setLabContact(e.target.value)}
                />
                <input
                  type="date"
                  className="cal-input"
                  value={expectedReturnDate}
                  onChange={(e) => setExpectedReturnDate(e.target.value)}
                />
              </div>
            </section>
          ) : null}

          {/* Step 2: Record multi-point results */}
          {activeJob.status === 'planned' ||
          activeJob.status === 'sent_out' ||
          activeJob.status === 'results_entered' ? (
            <form onSubmit={handleSubmitResults} className="space-y-4">
              <h3 className="text-xs font-semibold text-[var(--text-2)]">
                {zh
                  ? '回证数据录入（多点误差自动按 实测 - 标准 精确计算）'
                  : 'Record Multi-Point Results (error = measured - standard)'}
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {zh ? '证书编号 *（全局唯一）' : 'Certificate No. * (Unique)'}
                  </span>
                  <input
                    className="cal-input font-mono"
                    value={certNo}
                    onChange={(e) => setCertNo(e.target.value)}
                    required
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {zh ? '扩展不确定度' : 'Expanded Uncertainty'}
                  </span>
                  <input
                    className="cal-input"
                    value={uncertaintyDisplay}
                    onChange={(e) => setUncertaintyDisplay(e.target.value)}
                  />
                </label>
                <label className="block min-w-0 space-y-1">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {zh ? '校准日期 *' : 'Calibration Date *'}
                  </span>
                  <input
                    type="date"
                    className="cal-input"
                    value={calDate}
                    onChange={(e) => setCalDate(e.target.value)}
                    required
                  />
                </label>
                <label className="block min-w-0 space-y-1">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {zh ? '有效期至 *（不得早于校准日）' : 'Valid Until *'}
                  </span>
                  <input
                    type="date"
                    className="cal-input"
                    value={validUntil}
                    onChange={(e) => setValidUntil(e.target.value)}
                    required
                  />
                </label>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {zh ? '多点测量值' : 'Calibration Points'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setPoints((prev) => [
                        ...prev,
                        {
                          label: `点位 ${prev.length + 1}`,
                          unit: prev[0]?.unit || 'mm',
                          standardValue: '50.00',
                          measuredValue: '50.01',
                          toleranceLimit: prev[0]?.toleranceLimit || '0.03',
                          conversionUnit: prev[0]?.conversionUnit || '',
                          conversionFactor: prev[0]?.conversionFactor || '1',
                          uncertainty: prev[0]?.uncertainty || '',
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)] hover:underline"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {zh ? '添加点位' : 'Add Point'}
                  </button>
                </div>

                <div className="space-y-2">
                  {points.map((pt, idx) => {
                    const stdN = Number(pt.standardValue)
                    const measN = Number(pt.measuredValue)
                    const tolN = Math.abs(Number(pt.toleranceLimit) || 0.03)
                    const errVal =
                      Number.isFinite(stdN) && Number.isFinite(measN)
                        ? measN - stdN
                        : null
                    const oot = errVal !== null && Math.abs(errVal) > tolN + 1e-9
                    return (
                      <div
                        key={idx}
                        className={`grid grid-cols-2 gap-2 rounded-xl p-2.5 sm:grid-cols-12 ${
                          oot ? 'bg-[var(--danger-soft)]' : 'bg-[var(--fill-subtle)]'
                        }`}
                      >
                        <input
                          className="cal-input col-span-2 sm:col-span-3"
                          placeholder={zh ? '点位名称' : 'Label'}
                          value={pt.label}
                          onChange={(e) =>
                            setPoints((prev) =>
                              prev.map((x, i) =>
                                i === idx ? { ...x, label: e.target.value } : x,
                              ),
                            )
                          }
                        />
                        <input
                          className="cal-input sm:col-span-2 tabular-nums"
                          placeholder={zh ? '标准值' : 'Std'}
                          value={pt.standardValue}
                          onChange={(e) =>
                            setPoints((prev) =>
                              prev.map((x, i) =>
                                i === idx
                                  ? { ...x, standardValue: e.target.value }
                                  : x,
                              ),
                            )
                          }
                        />
                        <input
                          className="cal-input sm:col-span-2 tabular-nums"
                          placeholder={zh ? '实测值' : 'Meas'}
                          value={pt.measuredValue}
                          onChange={(e) =>
                            setPoints((prev) =>
                              prev.map((x, i) =>
                                i === idx
                                  ? { ...x, measuredValue: e.target.value }
                                  : x,
                              ),
                            )
                          }
                        />
                        <input
                          className="cal-input sm:col-span-2 tabular-nums"
                          placeholder={zh ? '允差' : 'Tol'}
                          value={pt.toleranceLimit}
                          onChange={(e) =>
                            setPoints((prev) =>
                              prev.map((x, i) =>
                                i === idx
                                  ? { ...x, toleranceLimit: e.target.value }
                                  : x,
                              ),
                            )
                          }
                        />
                        <div className="col-span-2 flex items-center justify-between gap-1 sm:col-span-3">
                          <span
                            className={`text-xs font-semibold tabular-nums ${
                              oot
                                ? 'text-[var(--danger-text)]'
                                : 'text-[var(--primary-text)]'
                            }`}
                          >
                            {errVal !== null
                              ? `${errVal > 0 ? '+' : ''}${errVal.toFixed(2)} ${pt.unit}`
                              : '-'}
                          </span>
                          {points.length > 1 ? (
                            <button
                              type="button"
                              onClick={() =>
                                setPoints((prev) =>
                                  prev.filter((_, i) => i !== idx),
                                )
                              }
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:text-[var(--danger-text)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white cal-hover-primary disabled:opacity-60"
                >
                  {zh ? '保存测量数据并提交审核' : 'Submit Results for Review'}
                </button>
              </div>
            </form>
          ) : (
            /* Read-only points table & certificate summary */
            <div className="space-y-4">
              <dl className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--fill-subtle)] p-3.5 text-xs sm:grid-cols-3">
                <div>
                  <dt className="text-[var(--text-3)]">{zh ? '证书编号' : 'Cert No.'}</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-[var(--text)]">
                    {activeJob.certificateNo || '-'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-3)]">{zh ? '校准日期' : 'Cal Date'}</dt>
                  <dd className="mt-0.5 tabular-nums text-[var(--text)]">
                    {activeJob.calibrationDate || '-'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-3)]">{zh ? '有效期至' : 'Valid Until'}</dt>
                  <dd className="mt-0.5 tabular-nums font-medium text-[var(--text)]">
                    {activeJob.validUntil || '-'}
                  </dd>
                </div>
                <div className="col-span-2 sm:col-span-3">
                  <dt className="text-[var(--text-3)]">{zh ? '扩展不确定度' : 'Uncertainty'}</dt>
                  <dd className="mt-0.5 text-[var(--text)]">
                    {activeJob.uncertaintyDisplay || '-'}
                  </dd>
                </div>
              </dl>

              {activeJob.points.length > 0 ? (
                <div className="overflow-x-auto rounded-xl bg-[var(--fill-subtle)]">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                        <th className="py-2 pl-3 pr-2 whitespace-nowrap">{zh ? '点位' : 'Point'}</th>
                        <th className="py-2 px-2 whitespace-nowrap">{zh ? '标准值' : 'Std'}</th>
                        <th className="py-2 px-2 whitespace-nowrap">{zh ? '实测值' : 'Meas'}</th>
                        <th className="py-2 px-2 whitespace-nowrap">{zh ? '误差' : 'Error'}</th>
                        <th className="py-2 px-2 whitespace-nowrap">{zh ? '换算误差' : 'Converted'}</th>
                        <th className="py-2 pl-2 pr-3 whitespace-nowrap">{zh ? '判定' : 'Verdict'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--separator)]">
                      {activeJob.points.map((pt) => (
                        <tr key={pt.id}>
                          <td className="py-2 pl-3 pr-2 font-medium">{pt.label}</td>
                          <td className="py-2 px-2 tabular-nums">
                            {pt.standardValue} {pt.unit}
                          </td>
                          <td className="py-2 px-2 tabular-nums">
                            {pt.measuredValue} {pt.unit}
                          </td>
                          <td
                            className={`py-2 px-2 font-semibold tabular-nums ${
                              pt.inTolerance
                                ? 'text-[var(--primary-text)]'
                                : 'text-[var(--danger-text)]'
                            }`}
                          >
                            {pt.errorValue} {pt.unit}
                          </td>
                          <td className="py-2 px-2 tabular-nums text-[var(--text-2)]">
                            {pt.convertedError
                              ? `${pt.convertedError} ${pt.conversionUnit}`
                              : '-'}
                          </td>
                          <td className="py-2 pl-2 pr-3">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                pt.inTolerance
                                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                  : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                              }`}
                            >
                              {pt.inTolerance
                                ? zh
                                  ? '合格'
                                  : 'Pass'
                                : zh
                                  ? '超差'
                                  : 'OOT'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}

              {/* Certificate PDF/image upload */}
              {activeJob.certificateNo ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--fill-subtle)] px-3.5 py-2.5 text-xs">
                  <span className="text-[var(--text-2)]">
                    {activeJob.hasCertificateFile
                      ? zh
                        ? '已归档电子证书原件（PDF/图片）'
                        : 'Certificate file attached'
                      : zh
                        ? '可上传 PDF/图片 电子证书（魔数校验，单件上限 20 MB）'
                        : 'Upload PDF/image certificate (magic-byte validated, max 20 MB)'}
                  </span>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-2.5 py-1.5 font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]">
                    <Upload className="h-3.5 w-3.5" />
                    <span>{zh ? '上传证书 PDF' : 'Upload PDF'}</span>
                    <input
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg,.webp"
                      className="hidden"
                      onChange={handleUploadCert}
                    />
                  </label>
                </div>
              ) : null}

              {/* Step 3: Atomic Quality Review */}
              {activeJob.status === 'awaiting_review' ? (
                <section className="space-y-3 border-t border-[var(--separator)] pt-4">
                  <h3 className="text-xs font-semibold text-[var(--text)]">
                    {zh
                      ? `质量负责人审核签核（乐观锁版本 v${activeJob.version}）`
                      : `Quality Lead Review (Optimistic Lock v${activeJob.version})`}
                  </h3>
                  <textarea
                    className="cal-textarea"
                    placeholder={
                      zh
                        ? '填写审核意见（如：三点误差均在允差范围内，同意放行）…'
                        : 'Review remarks...'
                    }
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                  />
                  {canReviewQuality ? (
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReview('approve_fail')}
                        className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--danger-soft)] px-3.5 text-xs font-medium text-[var(--danger-text)] transition-colors hover:opacity-90 disabled:opacity-50"
                      >
                        <ShieldAlert className="h-3.5 w-3.5" />
                        {zh ? '判定超差并隔离' : 'Reject & Quarantine'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReview('approve_pass')}
                        className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white cal-hover-primary disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {zh ? '审核合格放行' : 'Approve Pass'}
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--warning-text)]">
                      {zh
                        ? '当前账号无质量负责人权限，仅支持查看测量数据。'
                        : 'Quality lead permission required to approve or reject.'}
                    </p>
                  )}
                </section>
              ) : activeJob.reviewedByName ? (
                <div className="rounded-xl bg-[var(--fill-subtle)] p-3 text-xs text-[var(--text-2)]">
                  <div className="font-medium text-[var(--text)]">
                    {zh ? '质量签核记录：' : 'Reviewed by: '}
                    {activeJob.reviewedByName} ({activeJob.reviewedAt.slice(0, 16).replace('T', ' ')})
                  </div>
                  {activeJob.reviewComment ? (
                    <p className="mt-1">{activeJob.reviewComment}</p>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </DrawerShell>
  )
}
