import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Archive,
  ClipboardCheck,
  Download,
  PauseCircle,
  PlayCircle,
  QrCode,
  RotateCcw,
  ShieldCheck,
  Wrench,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { confirmAction, downloadFileSafe, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  AuthUser,
  CalibrationJob,
  ImpactAssessment,
  Instrument,
  InstrumentDetail,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

interface Props {
  open: boolean
  instrumentId: string | null
  me: AuthUser | null
  onClose: () => void
  onChanged: () => void
  onCreateJob: (inst: Instrument) => void
  onOpenJob: (job: CalibrationJob) => void
  onOpenLabel: (instrumentId: string) => void
  onOpenImpact: (ia: ImpactAssessment) => void
}

export default function InstrumentDetailDrawer({
  open,
  instrumentId,
  me,
  onClose,
  onChanged,
  onCreateJob,
  onOpenJob,
  onOpenLabel,
  onOpenImpact,
}: Props) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh'
  const activeId = useFrozenSnapshot(instrumentId, open)
  const [detail, setDetail] = useState<InstrumentDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  // Pre-use check form
  const [woNo, setWoNo] = useState('')
  const [prodCode, setProdCode] = useState('')
  const [lotNo, setLotNo] = useState('')
  const [useNotes, setUseNotes] = useState('')

  // Pause plan form
  const [pauseReason, setPauseReason] = useState('sealed')
  const [pauseNote, setPauseNote] = useState('')

  // Temporary release form (Quality Lead only)
  const [trUntil, setTrUntil] = useState('')
  const [trScope, setTrScope] = useState('')
  const [trReason, setTrReason] = useState('')

  const canManage = Boolean(me?.isAdmin || me?.isEngineer || me?.isQuality)
  const canQuality = Boolean(me?.isAdmin || me?.isQuality)

  async function load(id: string) {
    setLoading(true)
    try {
      const res = await api.getInstrument(id)
      setDetail(res)
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (open && activeId) {
      void load(activeId)
    }
  }, [open, activeId])

  const inst = detail?.instrument ?? null

  async function handleUsageCheck(e: React.FormEvent) {
    e.preventDefault()
    if (!inst) return
    setBusy(true)
    try {
      const res = await api.usageCheck(inst.id, {
        workOrderNo: woNo.trim() || 'WO-MANUAL',
        productCode: prodCode.trim(),
        lotNo: lotNo.trim(),
        notes: useNotes.trim(),
      })
      void showToast(
        'success',
        res.usageLog.tempReleaseUsed
          ? zh
            ? '使用前确认通过（临时放行模式）'
            : 'Pre-use check passed (Temporary Release)'
          : zh
            ? '使用前确认通过，已登记使用日志'
            : 'Pre-use check passed and logged',
      )
      setWoNo('')
      setProdCode('')
      setLotNo('')
      setUseNotes('')
      await load(inst.id)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleTogglePause() {
    if (!inst) return
    const nextPaused = !inst.paused
    const ok = await confirmAction({
      title: nextPaused
        ? zh
          ? '暂停校准计划'
          : 'Pause Calibration Plan'
        : zh
          ? '恢复校准计划'
          : 'Resume Calibration Plan',
      content: nextPaused
        ? zh
          ? `确认将 ${inst.code} 标记为暂停（${t(`pause_${pauseReason}`)}）？暂停期间将停止到期提醒并保留原因。`
          : `Pause calibration plan for ${inst.code} (${pauseReason})?`
        : zh
          ? `确认恢复 ${inst.code} 的校准计划？`
          : `Resume calibration plan for ${inst.code}?`,
      okType: nextPaused ? 'warning' : 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.updateInstrument(inst.id, {
        paused: nextPaused,
        pauseReason: nextPaused ? pauseReason : '',
        statusReason: pauseNote.trim() || (nextPaused ? '手工暂停校准计划' : '恢复正常校准计划'),
        version: inst.version,
      })
      void showToast(
        'success',
        nextPaused
          ? zh
            ? '校准计划已暂停'
            : 'Plan paused'
          : zh
            ? '校准计划已恢复'
            : 'Plan resumed',
      )
      await load(inst.id)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleRetireOrRestore() {
    if (!inst) return
    const isRestore = inst.status === 'retired'
    const ok = await confirmAction({
      title: isRestore
        ? zh
          ? '恢复已停用设备'
          : 'Restore Retired Instrument'
        : zh
          ? '停用/报废量检具'
          : 'Retire Instrument',
      content: isRestore
        ? zh
          ? `确认恢复 ${inst.code}？恢复后将进入待校准状态（due_soon），须完成复校合格后方可放行。`
          : `Restore ${inst.code}? It will enter due_soon until re-calibrated.`
        : zh
          ? `确认停用报废 ${inst.code}？停用后将禁止新的使用日志与送检任务。`
          : `Retire ${inst.code}? It will be blocked from usage and calibration jobs.`,
      okType: isRestore ? 'primary' : 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.retireInstrument(inst.id, {
        action: isRestore ? 'restore' : 'retire',
        reason: isRestore
          ? zh
            ? '管理员确认重新启用，待安排复校'
            : 'Restored for re-calibration'
          : zh
            ? '量具寿命到期/损坏，确认停用退库'
            : 'End of service life, retired',
        version: inst.version,
      })
      void showToast(
        'success',
        isRestore
          ? zh
            ? '设备已恢复至待校准状态'
            : 'Instrument restored'
          : zh
            ? '设备已停用'
            : 'Instrument retired',
      )
      await load(inst.id)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleTempRelease(e: React.FormEvent) {
    e.preventDefault()
    if (!inst || !trUntil || !trReason.trim()) return
    const ok = await confirmAction({
      title: zh ? '签发临时放行' : 'Grant Temporary Release',
      content: zh
        ? `确认为隔离设备 ${inst.code} 签发临时放行至 ${trUntil}？仅限质量负责人审批。`
        : `Grant temporary release for ${inst.code} until ${trUntil}?`,
      okType: 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.grantTempRelease(inst.id, {
        tempReleaseUntil: trUntil,
        scopeLimit: trScope.trim() || (zh ? '限定非关键工位过渡使用' : 'Limited non-critical use'),
        reason: trReason.trim(),
      })
      void showToast('success', zh ? '临时放行已生效' : 'Temporary release granted')
      setTrUntil('')
      setTrScope('')
      setTrReason('')
      await load(inst.id)
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={inst ? `${inst.code} · ${inst.name}` : zh ? '设备档案' : 'Instrument Dossier'}
      subtitle={
        inst
          ? `${inst.department || '-'} · ${inst.location || '-'} · ${zh ? '责任人' : 'Owner'} ${inst.ownerName || '-'}`
          : ''
      }
      badge={inst ? <StatusBadge status={inst.status} /> : null}
      widthClass="md:max-w-[740px]"
      footer={
        inst ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenLabel(inst.id)}
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
              >
                <QrCode className="h-3.5 w-3.5" />
                {zh ? '二维码标签' : 'QR Label'}
              </button>
              {canManage ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRetireOrRestore()}
                  className={`inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg px-3 text-xs font-medium transition-colors ${
                    inst.status === 'retired'
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                  }`}
                >
                  {inst.status === 'retired' ? (
                    <>
                      <RotateCcw className="h-3.5 w-3.5" />
                      {zh ? '恢复启用' : 'Restore'}
                    </>
                  ) : (
                    <>
                      <Archive className="h-3.5 w-3.5" />
                      {zh ? '停用报废' : 'Retire'}
                    </>
                  )}
                </button>
              ) : null}
            </div>
            {canManage && inst.status !== 'retired' ? (
              <button
                type="button"
                onClick={() => onCreateJob(inst)}
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors cal-hover-primary"
              >
                <Wrench className="h-3.5 w-3.5" />
                {zh ? '发起送检 / 校准' : 'New Cal. Job'}
              </button>
            ) : null}
          </div>
        ) : null
      }
    >
      {loading && !detail ? (
        <div className="py-12 text-center text-xs text-[var(--text-3)]">
          {t('loading')}
        </div>
      ) : !inst || !detail ? null : (
        <div className="space-y-6">
          {/* Status / Quarantine / Temp Release alert */}
          {inst.status === 'quarantined' || inst.status === 'failed' ? (
            <div className="rounded-xl bg-[var(--danger-soft)] p-3.5 text-xs text-[var(--danger-text)]">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  {zh ? '超差隔离管控中' : 'Out-of-Tolerance Quarantine Active'}
                </span>
              </div>
              <p className="mt-1">{inst.statusReason}</p>
              {inst.tempReleaseUntil ? (
                <div className="mt-2 rounded-lg bg-[var(--warning-soft)] px-2.5 py-1.5 text-[var(--warning-text)]">
                  <strong>{zh ? '有效临时放行：' : 'Temporary Release: '}</strong>
                  {zh ? '截止 ' : 'Until '}
                  <span className="tabular-nums">{inst.tempReleaseUntil}</span> ·{' '}
                  {inst.tempReleaseScope}（{inst.tempReleaseApprovedBy}）
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Key metrology summary */}
          <dl className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--fill-subtle)] p-3.5 text-xs sm:grid-cols-4">
            <div>
              <dt className="text-[var(--text-3)]">{zh ? '量程' : 'Range'}</dt>
              <dd className="mt-0.5 font-medium text-[var(--text)]">
                {inst.rangeDisplay || '-'}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--text-3)]">{zh ? '分辨率 / 精度' : 'Resolution'}</dt>
              <dd className="mt-0.5 font-medium tabular-nums text-[var(--text)]">
                {inst.resolution} {inst.unit} · {inst.accuracyClass}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--text-3)]">{zh ? '允差范围' : 'Tolerance'}</dt>
              <dd className="mt-0.5 font-medium tabular-nums text-[var(--text)]">
                {inst.toleranceDisplay || '-'}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--text-3)]">{zh ? '校准有效期' : 'Valid Until'}</dt>
              <dd className="mt-0.5 font-semibold tabular-nums text-[var(--text)]">
                {inst.nextDueDate || '-'}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--text-3)]">{zh ? '型号 / 厂商' : 'Model'}</dt>
              <dd className="mt-0.5 text-[var(--text)]">
                {inst.model || '-'} {inst.manufacturer ? `(${inst.manufacturer})` : ''}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--text-3)]">{zh ? '校准方式 / 周期' : 'Cycle'}</dt>
              <dd className="mt-0.5 tabular-nums text-[var(--text)]">
                {t(`mode_${inst.calibrationMode}`)} · {inst.cycleDays}d
              </dd>
            </div>
            <div>
              <dt className="text-[var(--text-3)]">{zh ? '上次合格日' : 'Last Passed'}</dt>
              <dd className="mt-0.5 tabular-nums text-[var(--text)]">
                {inst.lastPassedAt || '-'}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--text-3)]">{zh ? '已使用频次' : 'Usage Count'}</dt>
              <dd className="mt-0.5 tabular-nums text-[var(--text)]">
                {inst.usageCountSinceCal}
                {inst.cycleUsageLimit > 0 ? ` / ${inst.cycleUsageLimit}` : ''}
              </dd>
            </div>
          </dl>

          {/* Pre-use check & usage log */}
          <section className="space-y-3 border-t border-[var(--separator)] pt-4">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                <ClipboardCheck className="h-4 w-4 text-[var(--primary-text)]" />
                {zh ? '使用前状态确认与登记' : 'Pre-Use Check & Usage Log'}
              </h3>
              <span className="text-[11px] text-[var(--text-3)]">
                {zh ? `共 ${detail.usageLogs.length} 条记录` : `${detail.usageLogs.length} logs`}
              </span>
            </div>

            <form
              onSubmit={handleUsageCheck}
              className="grid grid-cols-1 gap-2 sm:grid-cols-12"
            >
              <input
                className="cal-input sm:col-span-3"
                placeholder={zh ? '工单号 WO-...' : 'Work Order'}
                value={woNo}
                onChange={(e) => setWoNo(e.target.value)}
              />
              <input
                className="cal-input sm:col-span-3"
                placeholder={zh ? '产品料号' : 'Product Code'}
                value={prodCode}
                onChange={(e) => setProdCode(e.target.value)}
              />
              <input
                className="cal-input sm:col-span-3"
                placeholder={zh ? '批次号 LOT-...' : 'Lot No.'}
                value={lotNo}
                onChange={(e) => setLotNo(e.target.value)}
              />
              <button
                type="submit"
                disabled={busy}
                className="inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white cal-hover-primary disabled:opacity-60 sm:col-span-3"
              >
                {zh ? '确认并登记' : 'Log Usage'}
              </button>
            </form>

            {detail.usageLogs.length > 0 ? (
              <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--fill-subtle)] px-3">
                {detail.usageLogs.slice(0, 5).map((u) => (
                  <div
                    key={u.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-medium text-[var(--text)]">
                        {u.workOrderNo || '-'}
                      </span>
                      {u.productCode ? (
                        <span className="text-[var(--text-2)]">{u.productCode}</span>
                      ) : null}
                      {u.lotNo ? (
                        <span className="text-[var(--text-3)]">{u.lotNo}</span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge
                        status={u.checkResult}
                        label={
                          u.tempReleaseUsed
                            ? zh
                              ? '临时放行'
                              : 'Temp Release'
                            : zh
                              ? '正常放行'
                              : 'Allowed'
                        }
                      />
                      <span className="tabular-nums text-[11px] text-[var(--text-3)]">
                        {u.operatorName} · {u.checkedAt.slice(0, 10)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </section>

          {/* Temporary release (Quality Lead only, when quarantined/failed/overdue) */}
          {canQuality &&
          (inst.status === 'quarantined' ||
            inst.status === 'failed' ||
            inst.daysUntilDue < 0) ? (
            <section className="space-y-2.5 border-t border-[var(--separator)] pt-4">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--warning-text)]">
                <ShieldCheck className="h-4 w-4" />
                {zh
                  ? '质量负责人临时放行审批（到期日必须早于常规周期）'
                  : 'Quality Lead Temporary Release'}
              </h3>
              <form
                onSubmit={handleTempRelease}
                className="grid grid-cols-1 gap-2 sm:grid-cols-12"
              >
                <input
                  type="date"
                  className="cal-input sm:col-span-3"
                  value={trUntil}
                  onChange={(e) => setTrUntil(e.target.value)}
                  required
                />
                <input
                  className="cal-input sm:col-span-4"
                  placeholder={zh ? '限定使用范围（如：仅限非关键工位）' : 'Scope limit'}
                  value={trScope}
                  onChange={(e) => setTrScope(e.target.value)}
                />
                <input
                  className="cal-input sm:col-span-3"
                  placeholder={zh ? '审批理由 *' : 'Reason *'}
                  value={trReason}
                  onChange={(e) => setTrReason(e.target.value)}
                  required
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)] sm:col-span-2"
                >
                  {zh ? '批准放行' : 'Grant'}
                </button>
              </form>
            </section>
          ) : null}

          {/* Pause / Resume plan (lent_out / inactive / lost / sealed) */}
          {canManage && inst.status !== 'retired' ? (
            <section className="space-y-2.5 border-t border-[var(--separator)] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[var(--text)]">
                  {zh ? '计划暂停 / 恢复（借出、封存、丢失）' : 'Pause / Resume Schedule'}
                </h3>
                {inst.paused ? (
                  <StatusBadge
                    status="paused"
                    label={`${zh ? '已暂停' : 'Paused'} · ${t(`pause_${inst.pauseReason}`)}`}
                  />
                ) : null}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                {!inst.paused ? (
                  <div className="sm:col-span-4">
                    <AppSelect
                      value={pauseReason}
                      onValueChange={setPauseReason}
                      options={[
                        { value: 'sealed', label: t('pause_sealed') },
                        { value: 'lent_out', label: t('pause_lent_out') },
                        { value: 'inactive', label: t('pause_inactive') },
                        { value: 'lost', label: t('pause_lost') },
                      ]}
                    />
                  </div>
                ) : null}
                <input
                  className={`cal-input ${inst.paused ? 'sm:col-span-9' : 'sm:col-span-5'}`}
                  placeholder={zh ? '备注说明…' : 'Reason note...'}
                  value={pauseNote}
                  onChange={(e) => setPauseNote(e.target.value)}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleTogglePause()}
                  className="inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] sm:col-span-3"
                >
                  {inst.paused ? (
                    <>
                      <PlayCircle className="h-3.5 w-3.5" />
                      {zh ? '恢复计划' : 'Resume'}
                    </>
                  ) : (
                    <>
                      <PauseCircle className="h-3.5 w-3.5" />
                      {zh ? '暂停计划' : 'Pause'}
                    </>
                  )}
                </button>
              </div>
            </section>
          ) : null}

          {/* Calibration Jobs & Certificates */}
          <section className="space-y-2.5 border-t border-[var(--separator)] pt-4">
            <h3 className="text-xs font-semibold text-[var(--text)]">
              {zh
                ? `校准记录与证书（${detail.jobs.length}）`
                : `Calibration Jobs & Certificates (${detail.jobs.length})`}
            </h3>
            {detail.jobs.length === 0 ? (
              <p className="text-xs text-[var(--text-3)]">
                {zh ? '暂无校准任务记录' : 'No calibration jobs yet'}
              </p>
            ) : (
              <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--fill-subtle)] px-3">
                {detail.jobs.map((j) => (
                  <div
                    key={j.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenJob(j)}
                          className="font-mono font-semibold text-[var(--link)] hover:underline"
                        >
                          {j.jobNo}
                        </button>
                        <StatusBadge status={j.status} prefix="job_" />
                        {j.certificateNo ? (
                          <span className="font-mono text-[var(--text-2)]">
                            {j.certificateNo}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                        {j.labName || t(`mode_${j.mode}`)} ·{' '}
                        {j.calibrationDate || j.expectedReturnDate || '-'}
                        {j.validUntil ? ` → ${j.validUntil}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {j.hasCertificateFile && j.certificateId && canManage ? (
                        <button
                          type="button"
                          onClick={() =>
                            void downloadFileSafe(
                              api.certificateDownloadUrl(j.certificateId),
                              `${j.certificateNo}.pdf`,
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2 py-1 text-[11px] font-medium text-[var(--text)]"
                        >
                          <Download className="h-3 w-3" />
                          PDF
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => onOpenJob(j)}
                        className="inline-flex rounded-lg bg-[var(--fill-button)] px-2.5 py-1 text-[11px] font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                      >
                        {j.status === 'awaiting_review'
                          ? zh
                            ? '去审核'
                            : 'Review'
                          : zh
                            ? '查看/处理'
                            : 'Open'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Linked Impact Assessments */}
          {detail.impactAssessments.length > 0 ? (
            <section className="space-y-2 border-t border-[var(--separator)] pt-4">
              <h3 className="text-xs font-semibold text-[var(--danger-text)]">
                {zh
                  ? `关联超差影响评估（${detail.impactAssessments.length}）`
                  : `Impact Assessments (${detail.impactAssessments.length})`}
              </h3>
              <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--danger-soft)] px-3">
                {detail.impactAssessments.map((ia) => (
                  <div
                    key={ia.id}
                    className="flex items-center justify-between gap-2 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-semibold text-[var(--danger-text)]">
                        {ia.assessmentNo}
                      </span>
                      <span className="ml-2 text-[var(--text-2)]">
                        {zh
                          ? `受影响 ${ia.affectedUsageCount} 次使用`
                          : `${ia.affectedUsageCount} usages affected`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenImpact(ia)}
                      className="rounded-lg bg-[var(--block)] px-2.5 py-1 text-[11px] font-medium text-[var(--text)]"
                    >
                      {zh ? '查看评估' : 'Open'}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {/* Status History */}
          {detail.statusChanges.length > 0 ? (
            <section className="space-y-2 border-t border-[var(--separator)] pt-4">
              <h3 className="text-xs font-semibold text-[var(--text-2)]">
                {zh ? '状态变更审计记录' : 'Status Change History'}
              </h3>
              <div className="space-y-1.5 text-xs">
                {detail.statusChanges.slice(0, 8).map((sc) => (
                  <div
                    key={sc.id}
                    className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg bg-[var(--fill-subtle)] px-3 py-2"
                  >
                    <span className="text-[var(--text)]">
                      <span className="font-medium">{sc.operatorName}</span>：{sc.reason}
                    </span>
                    <span className="tabular-nums text-[11px] text-[var(--text-3)]">
                      {sc.createdAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      )}
    </DrawerShell>
  )
}
