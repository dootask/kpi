import { useEffect, useRef, useState } from 'react'
import {
  Activity,
  CalendarPlus,
  Download,
  FileCheck2,
  FilePenLine,
  Lock,
  Paperclip,
  RefreshCw,
  ShieldAlert,
  Upload,
} from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { AppSelect } from '@/components/AppSelect'
import { StatusBadge, toneForEncounterStatus } from '@/components/StatusBadge'
import { clinicApi, ApiError } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { formatClinicDateTime, useT } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { CurrentUser, Encounter } from '@/lib/types'

export interface EncounterDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  encounterId: string | null
  user: CurrentUser | null
  onUpdated: () => void
}

interface DraftSnapshot {
  chief_complaint: string
  history_present_illness: string
  physical_exam: string
  diagnosis: string
  procedure_disposition: string
  followup_advice: string
  followup_days: number
  savedAt: string
}

const draftKey = (id: string) => `clinic:emr-draft:${id}`

export default function EncounterDrawer({
  open,
  onOpenChange,
  encounterId,
  user,
  onUpdated,
}: EncounterDrawerProps) {
  const { t, locale } = useT()
  const activeId = useFrozenSnapshot(encounterId, open)

  const [encounter, setEncounter] = useState<Encounter | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  // Note form state
  const [chief, setChief] = useState('')
  const [hpi, setHpi] = useState('')
  const [exam, setExam] = useState('')
  const [diagnosis, setDiagnosis] = useState('')
  const [procedure, setProcedure] = useState('')
  const [followupAdvice, setFollowupAdvice] = useState('')
  const [followupDays, setFollowupDays] = useState('14')

  // Offline recovered draft banner
  const [offlineDraft, setOfflineDraft] = useState<DraftSnapshot | null>(null)

  // Quick vitals input
  const [tempC, setTempC] = useState('')
  const [sbp, setSbp] = useState('')
  const [dbp, setDbp] = useState('')
  const [hr, setHr] = useState('')
  const [spo2, setSpo2] = useState('')

  // Amendment panel
  const [amending, setAmending] = useState(false)
  const [amendReason, setAmendReason] = useState('')

  // Quick follow-up scheduler
  const [fupChannel, setFupChannel] = useState('app_message')
  const [fupDueDate, setFupDueDate] = useState('')
  const [fupNote, setFupNote] = useState('')

  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const loadDetail = async (id: string) => {
    setLoading(true)
    try {
      const data = await clinicApi.getEncounter(id)
      setEncounter(data)
      if (data.latest_note) {
        setChief(data.latest_note.chief_complaint || '')
        setHpi(data.latest_note.history_present_illness || '')
        setExam(data.latest_note.physical_exam || '')
        setDiagnosis(data.latest_note.diagnosis || '')
        setProcedure(data.latest_note.procedure_disposition || '')
        setFollowupAdvice(data.latest_note.followup_advice || '')
        setFollowupDays(String(data.latest_note.followup_days || 14))
        // Compute default followup due date
        const d = new Date()
        d.setDate(d.getDate() + (data.latest_note.followup_days || 14))
        setFupDueDate(d.toISOString().slice(0, 10))
        setFupNote(data.latest_note.followup_advice || '')
      }
      // Check offline local draft recovery
      if (data.status === 'draft' && !data.clinical_restricted) {
        try {
          const raw = localStorage.getItem(draftKey(id))
          if (raw) {
            const parsed = JSON.parse(raw) as DraftSnapshot
            const serverTime = new Date(data.updated_at).getTime()
            const localTime = new Date(parsed.savedAt).getTime()
            if (localTime > serverTime) {
              setOfflineDraft(parsed)
            } else {
              localStorage.removeItem(draftKey(id))
              setOfflineDraft(null)
            }
          } else {
            setOfflineDraft(null)
          }
        } catch {
          setOfflineDraft(null)
        }
      } else {
        setOfflineDraft(null)
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : String(err)
      void showToast('error', msg)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!open || !encounterId) return
    setAmending(false)
    setAmendReason('')
    setTempC('')
    setSbp('')
    setDbp('')
    setHr('')
    setSpo2('')
    void loadDetail(encounterId)
  }, [open, encounterId])

  // Persist local draft snapshot automatically on change while editing draft
  useEffect(() => {
    if (!open || !encounter || encounter.status !== 'draft' || encounter.clinical_restricted) return
    const timer = window.setTimeout(() => {
      try {
        const snap: DraftSnapshot = {
          chief_complaint: chief,
          history_present_illness: hpi,
          physical_exam: exam,
          diagnosis,
          procedure_disposition: procedure,
          followup_advice: followupAdvice,
          followup_days: Number(followupDays) || 0,
          savedAt: new Date().toISOString(),
        }
        localStorage.setItem(draftKey(encounter.id), JSON.stringify(snap))
      } catch {
        // ignore storage quota
      }
    }, 500)
    return () => window.clearTimeout(timer)
  }, [open, encounter, chief, hpi, exam, diagnosis, procedure, followupAdvice, followupDays])

  const restoreOfflineDraft = () => {
    if (!offlineDraft) return
    setChief(offlineDraft.chief_complaint)
    setHpi(offlineDraft.history_present_illness)
    setExam(offlineDraft.physical_exam)
    setDiagnosis(offlineDraft.diagnosis)
    setProcedure(offlineDraft.procedure_disposition)
    setFollowupAdvice(offlineDraft.followup_advice)
    setFollowupDays(String(offlineDraft.followup_days || 14))
    setOfflineDraft(null)
    void showToast('info', locale === 'zh' ? '已恢复本地断线草稿' : 'Offline draft restored')
  }

  const handleSaveDraft = async () => {
    if (!encounter) return
    setSaving(true)
    try {
      const updated = await clinicApi.saveEncounterNote(encounter.id, {
        chief_complaint: chief,
        history_present_illness: hpi,
        physical_exam: exam,
        diagnosis,
        procedure_disposition: procedure,
        followup_advice: followupAdvice,
        followup_days: Number(followupDays) || 0,
      })
      localStorage.removeItem(draftKey(encounter.id))
      setOfflineDraft(null)
      setEncounter(updated)
      void showToast('success', locale === 'zh' ? '接诊草稿已保存' : 'Clinical draft saved')
      onUpdated()
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleRecordVitals = async () => {
    if (!encounter) return
    const payload: Record<string, number | null> = {}
    if (tempC.trim()) payload.temperature_c = Number(tempC)
    if (sbp.trim()) payload.systolic_bp = Number(sbp)
    if (dbp.trim()) payload.diastolic_bp = Number(dbp)
    if (hr.trim()) payload.heart_rate = Number(hr)
    if (spo2.trim()) payload.spo2 = Number(spo2)
    if (Object.keys(payload).length === 0) {
      void showToast('warning', locale === 'zh' ? '请至少填写一项体征数值' : 'Enter at least one vital sign')
      return
    }
    setSaving(true)
    try {
      const updated = await clinicApi.recordVitals(encounter.id, payload)
      setEncounter(updated)
      setTempC('')
      setSbp('')
      setDbp('')
      setHr('')
      setSpo2('')
      void showToast('success', locale === 'zh' ? '生命体征已追加记录' : 'Vitals recorded')
      onUpdated()
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleSign = async () => {
    if (!encounter) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认签署接诊病历？' : 'Sign Clinical Encounter?',
      content:
        locale === 'zh'
          ? '签署后病历内容将被锁定不可删除或覆盖，且本次预约将标记为已完成。后续修改需通过「签署修订」追加新版本。'
          : 'Once signed, clinical notes become immutable and the appointment is completed. Future edits require an amendment.',
      okType: 'primary',
    })
    if (!ok) return
    setSaving(true)
    try {
      await clinicApi.saveEncounterNote(encounter.id, {
        chief_complaint: chief,
        history_present_illness: hpi,
        physical_exam: exam,
        diagnosis,
        procedure_disposition: procedure,
        followup_advice: followupAdvice,
        followup_days: Number(followupDays) || 0,
      })
      const signed = await clinicApi.signEncounter(encounter.id)
      localStorage.removeItem(draftKey(encounter.id))
      setEncounter(signed)
      void showToast('success', locale === 'zh' ? '病历已正式签署并锁定' : 'Encounter signed and locked')
      onUpdated()
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleAmend = async () => {
    if (!encounter) return
    if (!amendReason.trim()) {
      void showToast('warning', locale === 'zh' ? '请填写修订理由' : 'Amendment reason is required')
      return
    }
    setSaving(true)
    try {
      const updated = await clinicApi.amendEncounter(encounter.id, {
        amendment_reason: amendReason.trim(),
        chief_complaint: chief,
        history_present_illness: hpi,
        physical_exam: exam,
        diagnosis,
        procedure_disposition: procedure,
        followup_advice: followupAdvice,
        followup_days: Number(followupDays) || 0,
      })
      setEncounter(updated)
      setAmending(false)
      setAmendReason('')
      void showToast('success', locale === 'zh' ? `已生成修订版本 v${updated.current_version}` : `Amendment v${updated.current_version} created`)
      onUpdated()
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleScheduleFollowup = async () => {
    if (!encounter || !fupDueDate) return
    setSaving(true)
    try {
      await clinicApi.createFollowup({
        encounter_id: encounter.id,
        patient_id: encounter.patient_id,
        provider_id: encounter.provider_id,
        due_date: fupDueDate,
        channel: fupChannel,
        reminder_note: fupNote.trim() || followupAdvice.trim() || (locale === 'zh' ? '诊后复诊提醒' : 'Follow-up reminder'),
      })
      void showToast('success', locale === 'zh' ? '复诊提醒已加入防重外发队列' : 'Follow-up reminder scheduled')
      await loadDetail(encounter.id)
      onUpdated()
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !encounter) return
    const form = new FormData()
    form.append('file', file)
    form.append('patient_id', encounter.patient_id)
    form.append('encounter_id', encounter.id)
    form.append('sensitivity', 'clinical')
    setSaving(true)
    try {
      await clinicApi.uploadAttachment(form)
      void showToast('success', locale === 'zh' ? '附件已加密键与摘要去重上传' : 'Attachment uploaded')
      await loadDetail(encounter.id)
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleDownloadAttachment = async (attId: string) => {
    try {
      const { blob, filename } = await clinicApi.downloadAttachmentBlob(attId)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    }
  }

  const isDraft = encounter?.status === 'draft'
  const isLocked = encounter?.status === 'signed' || encounter?.status === 'amended'
  const canEditFields = Boolean(user?.permissions.clinical_write && (isDraft || amending))

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      sizeClassName="md:max-w-[680px]"
      title={
        encounter
          ? `${encounter.encounter_no} · ${encounter.patient_code ?? ''}`
          : activeId
            ? `${locale === 'zh' ? '接诊病历' : 'Encounter'} · ${activeId}`
            : locale === 'zh'
              ? '接诊病历'
              : 'Clinical Encounter'
      }
      description={
        encounter
          ? `${encounter.department} · ${encounter.provider_name ?? ''} · ${encounter.patient_name || encounter.patient_masked_name || ''}`
          : undefined
      }
      footer={
        encounter && !encounter.clinical_restricted ? (
          <>
            {isDraft && user?.permissions.clinical_write && (
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveDraft}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] disabled:opacity-50"
              >
                {t('saveDraft')}
              </button>
            )}
            {isDraft && user?.permissions.clinical_sign && (
              <button
                type="button"
                disabled={saving}
                onClick={handleSign}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors cl-hover-primary disabled:opacity-50"
              >
                <FileCheck2 className="h-3.5 w-3.5" />
                {t('signEncounter')}
              </button>
            )}
            {isLocked && user?.permissions.clinical_sign && !amending && (
              <button
                type="button"
                onClick={() => setAmending(true)}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-lg bg-[var(--info-soft)] px-3.5 text-xs font-medium text-[var(--info-text)] transition-colors"
              >
                <FilePenLine className="h-3.5 w-3.5" />
                {t('submitAmendment')}
              </button>
            )}
            {isLocked && amending && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setAmending(false)
                    setAmendReason('')
                  }}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleAmend}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors cl-hover-primary disabled:opacity-50"
                >
                  <FileCheck2 className="h-3.5 w-3.5" />
                  {locale === 'zh' ? '确认生成新修订版' : 'Save Amendment'}
                </button>
              </>
            )}
          </>
        ) : undefined
      }
    >
      {loading && !encounter ? (
        <div className="py-12 text-center text-xs text-[var(--text-3)]">{t('loading')}</div>
      ) : !encounter ? (
        <div className="py-12 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
      ) : (
        <div className="space-y-5">
          {/* Operational status strip */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs">
            <StatusBadge
              label={
                encounter.status === 'signed'
                  ? t('eSigned')
                  : encounter.status === 'amended'
                    ? t('eAmended')
                    : t('eDraft')
              }
              tone={toneForEncounterStatus(encounter.status)}
            />
            <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-2)]">
              v{encounter.current_version}
            </span>
            {encounter.queue_ticket && (
              <span className="text-[var(--text-2)]">
                {locale === 'zh' ? '候诊号' : 'Ticket'} {encounter.queue_ticket}
              </span>
            )}
            <span className="text-[var(--text-3)]">
              {locale === 'zh' ? '外部收费引用：' : 'Billing Ref: '}
              {encounter.billing_status_ref}
              {encounter.billing_external_ref ? ` (${encounter.billing_external_ref})` : ''}
            </span>
          </div>

          {encounter.clinical_restricted ? (
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--warning-soft)] p-3.5 text-xs text-[var(--warning-text)]">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="space-y-1">
                <div className="font-semibold">
                  {locale === 'zh' ? '病历正文已按最小权限隔离' : 'Clinical Content Restricted'}
                </div>
                <p>{t('restrictedBanner')}</p>
              </div>
            </div>
          ) : (
            <>
              {offlineDraft && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--info-soft)] p-3 text-xs text-[var(--info-text)]">
                  <div className="flex items-center gap-2">
                    <RefreshCw className="h-4 w-4 shrink-0" />
                    <span>{t('offlineDraftBanner')}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={restoreOfflineDraft}
                      className="rounded-lg bg-[var(--brand)] px-2.5 py-1 text-[11px] font-medium text-white"
                    >
                      {t('restoreDraft')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        localStorage.removeItem(draftKey(encounter.id))
                        setOfflineDraft(null)
                      }}
                      className="rounded-lg bg-[var(--fill)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-2)]"
                    >
                      {t('discardDraft')}
                    </button>
                  </div>
                </div>
              )}

              {isLocked && (
                <div className="flex items-start gap-2 rounded-xl bg-[var(--primary-soft)] p-3 text-xs text-[var(--primary-text)]">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    {t('signedImmutableTip')}
                    {encounter.signed_at && (
                      <div className="mt-1 text-[11px] opacity-85">
                        {locale === 'zh' ? '签署人：' : 'Signed by: '}
                        {encounter.signed_by_name} · {formatClinicDateTime(encounter.signed_at, locale)}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Vitals Section */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                  <Activity className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                  <span>{locale === 'zh' ? '生命体征' : 'Vital Signs'}</span>
                </div>
                {encounter.vitals && encounter.vitals.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {encounter.vitals.map((v) => (
                      <div
                        key={v.id}
                        className="rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs text-[var(--text-2)] tabular-nums"
                      >
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 font-medium text-[var(--text)]">
                          {v.temperature_c != null && <span>T {v.temperature_c}℃</span>}
                          {v.systolic_bp != null && v.diastolic_bp != null && (
                            <span>BP {v.systolic_bp}/{v.diastolic_bp} mmHg</span>
                          )}
                          {v.heart_rate != null && <span>HR {v.heart_rate} bpm</span>}
                          {v.spo2 != null && <span>SpO2 {v.spo2}%</span>}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                          {v.recorded_by_name} · {formatClinicDateTime(v.recorded_at, locale)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {user?.permissions.clinical_write && (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
                    <input
                      type="number"
                      step="0.1"
                      value={tempC}
                      onChange={(e) => setTempC(e.target.value)}
                      placeholder={locale === 'zh' ? '体温 ℃' : 'Temp ℃'}
                      className="cl-input"
                    />
                    <input
                      type="number"
                      value={sbp}
                      onChange={(e) => setSbp(e.target.value)}
                      placeholder={locale === 'zh' ? '收缩压' : 'SBP'}
                      className="cl-input"
                    />
                    <input
                      type="number"
                      value={dbp}
                      onChange={(e) => setDbp(e.target.value)}
                      placeholder={locale === 'zh' ? '舒张压' : 'DBP'}
                      className="cl-input"
                    />
                    <input
                      type="number"
                      value={hr}
                      onChange={(e) => setHr(e.target.value)}
                      placeholder={locale === 'zh' ? '心率' : 'HR'}
                      className="cl-input"
                    />
                    <input
                      type="number"
                      value={spo2}
                      onChange={(e) => setSpo2(e.target.value)}
                      placeholder="SpO2 %"
                      className="cl-input"
                    />
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleRecordVitals}
                      className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                    >
                      {locale === 'zh' ? '追加体征' : 'Add'}
                    </button>
                  </div>
                )}
              </div>

              {/* Amendment reason input when amending */}
              {amending && (
                <div className="rounded-xl bg-[var(--info-soft)] p-3 space-y-2">
                  <label className="block text-xs font-semibold text-[var(--info-text)]">
                    {locale === 'zh' ? '修订理由（必填，追加至不可变版本链）' : 'Amendment Reason (Required)'}
                  </label>
                  <input
                    type="text"
                    value={amendReason}
                    onChange={(e) => setAmendReason(e.target.value)}
                    placeholder={locale === 'zh' ? '例如：补充检验回报结果或修正体格检查描述' : 'Explain why this signed record is being amended'}
                    className="cl-input"
                  />
                </div>
              )}

              {/* Clinical Note Fields */}
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--text)]">
                    {locale === 'zh' ? '门诊病历正文' : 'Clinical Note'}
                  </span>
                  {isDraft && (
                    <span className="text-[11px] text-[var(--text-3)]">{t('autoSaveReady')}</span>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">
                    {locale === 'zh' ? '主诉' : 'Chief Complaint'}
                  </label>
                  <input
                    type="text"
                    disabled={!canEditFields}
                    value={chief}
                    onChange={(e) => setChief(e.target.value)}
                    className="cl-input disabled:opacity-75"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">
                    {locale === 'zh' ? '现病史' : 'History of Present Illness'}
                  </label>
                  <textarea
                    disabled={!canEditFields}
                    value={hpi}
                    onChange={(e) => setHpi(e.target.value)}
                    className="cl-textarea disabled:opacity-75"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">
                    {locale === 'zh' ? '体格检查' : 'Physical Exam'}
                  </label>
                  <textarea
                    disabled={!canEditFields}
                    value={exam}
                    onChange={(e) => setExam(e.target.value)}
                    className="cl-textarea disabled:opacity-75"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">
                    {locale === 'zh' ? '初步诊断' : 'Diagnosis'}
                  </label>
                  <input
                    type="text"
                    disabled={!canEditFields}
                    value={diagnosis}
                    onChange={(e) => setDiagnosis(e.target.value)}
                    className="cl-input disabled:opacity-75"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">
                    {locale === 'zh' ? '处置与建议（不做电子处方外发）' : 'Procedure & Disposition'}
                  </label>
                  <textarea
                    disabled={!canEditFields}
                    value={procedure}
                    onChange={(e) => setProcedure(e.target.value)}
                    className="cl-textarea disabled:opacity-75"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-xs text-[var(--text-2)]">
                      {locale === 'zh' ? '复诊建议' : 'Follow-up Advice'}
                    </label>
                    <input
                      type="text"
                      disabled={!canEditFields}
                      value={followupAdvice}
                      onChange={(e) => setFollowupAdvice(e.target.value)}
                      className="cl-input disabled:opacity-75"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-2)]">
                      {locale === 'zh' ? '建议复诊天数' : 'Days'}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={365}
                      disabled={!canEditFields}
                      value={followupDays}
                      onChange={(e) => setFollowupDays(e.target.value)}
                      className="cl-input disabled:opacity-75"
                    />
                  </div>
                </div>
              </div>

              {/* Follow-up Quick Schedule */}
              <div className="space-y-2.5 border-t border-[var(--separator)] pt-4">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                  <CalendarPlus className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                  <span>{locale === 'zh' ? '安排复诊提醒' : 'Schedule Follow-up Reminder'}</span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="date"
                    value={fupDueDate}
                    onChange={(e) => setFupDueDate(e.target.value)}
                    className="cl-input"
                  />
                  <AppSelect
                    value={fupChannel}
                    onValueChange={setFupChannel}
                    options={[
                      { value: 'app_message', label: t('chApp') },
                      { value: 'sms', label: t('chSms') },
                      { value: 'phone', label: t('chPhone') },
                      { value: 'wechat', label: t('chWechat') },
                    ]}
                  />
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleScheduleFollowup}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                  >
                    {locale === 'zh' ? '创建复诊提醒' : 'Create Reminder'}
                  </button>
                </div>
                {encounter.followups && encounter.followups.length > 0 && (
                  <div className="space-y-1.5">
                    {encounter.followups.map((f) => (
                      <div
                        key={f.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                      >
                        <span className="text-[var(--text)]">
                          {f.due_date} · {f.reminder_note}
                        </span>
                        <StatusBadge
                          label={`${f.channel} · ${f.status}`}
                          tone={f.status === 'completed' ? 'primary' : 'info'}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Attachments (Secondary Auth + Consent Check) */}
              <div className="space-y-2.5 border-t border-[var(--separator)] pt-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                    <Paperclip className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                    <span>{locale === 'zh' ? '检查报告与附件（二次鉴权）' : 'Attachments (Secondary Auth)'}</span>
                  </div>
                  {user?.permissions.clinical_write && (
                    <>
                      <input
                        ref={fileInputRef}
                        type="file"
                        className="hidden"
                        onChange={handleUploadFile}
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        {locale === 'zh' ? '上传附件' : 'Upload'}
                      </button>
                    </>
                  )}
                </div>
                {encounter.attachments && encounter.attachments.length > 0 ? (
                  <div className="space-y-1.5">
                    {encounter.attachments.map((att) => (
                      <div
                        key={att.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium text-[var(--text)]">{att.filename}</div>
                          <div className="text-[11px] text-[var(--text-3)] tabular-nums">
                            {(att.size_bytes / 1024).toFixed(1)} KB · SHA256 {att.sha256.slice(0, 10)}…
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDownloadAttachment(att.id)}
                          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] cl-hover-fill"
                        >
                          <Download className="h-3.5 w-3.5" />
                          {locale === 'zh' ? '鉴权下载' : 'Download'}
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs text-[var(--text-3)]">
                    {locale === 'zh' ? '暂无关联检查附件（上限 20 MB，按摘要去重）' : 'No attachments yet (max 20 MB, SHA-256 deduplicated)'}
                  </div>
                )}
              </div>

              {/* Version Chain History */}
              {encounter.notes && encounter.notes.length > 0 && (
                <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {locale === 'zh' ? '病历版本历史（不可删除）' : 'Immutable Version History'}
                  </div>
                  <div className="space-y-2">
                    {encounter.notes.map((n) => (
                      <div key={n.id} className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[var(--text)]">v{n.version_no}</span>
                            <StatusBadge
                              label={
                                n.note_type === 'amendment'
                                  ? locale === 'zh'
                                    ? '签署修订'
                                    : 'Amendment'
                                  : n.is_signed
                                    ? t('eSigned')
                                    : t('eDraft')
                              }
                              tone={n.note_type === 'amendment' ? 'info' : n.is_signed ? 'primary' : 'warning'}
                            />
                            <span className="text-[var(--text-3)]">{n.author_name}</span>
                          </div>
                          <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                            {formatClinicDateTime(n.updated_at, locale)}
                          </span>
                        </div>
                        {n.amendment_reason && (
                          <div className="text-[var(--info-text)]">
                            {locale === 'zh' ? '修订理由：' : 'Reason: '}
                            {n.amendment_reason}
                          </div>
                        )}
                        <div className="text-[var(--text-2)]">
                          {locale === 'zh' ? '主诉：' : 'CC: '}
                          {n.chief_complaint || '—'} · {locale === 'zh' ? '诊断：' : 'Dx: '}
                          {n.diagnosis || '—'}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </Drawer>
  )
}
