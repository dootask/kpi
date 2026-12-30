import { useEffect, useState } from 'react'
import { AlertTriangle, Paperclip, Upload } from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import { hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { EmployeeRecord, ShiftAssignmentRecord } from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
} from './CommonUI'

export interface AttendanceDrawerProps {
  open: boolean
  onClose: () => void
  assignments: ShiftAssignmentRecord[]
  employees: EmployeeRecord[]
  onCreated: () => void
}

export default function AttendanceDrawer({
  open,
  onClose,
  assignments,
  employees,
  onCreated,
}: AttendanceDrawerProps) {
  const { lang, t } = useI18n()
  const [assignmentId, setAssignmentId] = useState('')
  const [status, setStatus] = useState('present')
  const [checkInAt, setCheckInAt] = useState('09:00')
  const [checkOutAt, setCheckOutAt] = useState('17:00')
  const [actualMinutes, setActualMinutes] = useState('420')
  const [replacementEmployeeId, setReplacementEmployeeId] = useState('')
  const [notes, setNotes] = useState('')
  const [evidenceId, setEvidenceId] = useState('')
  const [evidenceName, setEvidenceName] = useState('')
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errMsg, setErrMsg] = useState('')

  const selectedAsg = assignments.find((a) => a.id === assignmentId)

  useEffect(() => {
    if (!open) return
    setErrMsg('')
    const first = assignments[0]
    setAssignmentId(first?.id || '')
    setStatus('present')
    setCheckInAt(first?.startTime || '09:00')
    setCheckOutAt(first?.endTime || '17:00')
    setActualMinutes(String(Math.round((first?.totalHours || 7) * 60)))
    setReplacementEmployeeId('')
    setNotes('')
    setEvidenceId('')
    setEvidenceName('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const handleAssignmentChange = (id: string) => {
    setAssignmentId(id)
    const found = assignments.find((a) => a.id === id)
    if (found) {
      setCheckInAt(found.startTime)
      setCheckOutAt(found.endTime)
      setActualMinutes(String(Math.round(found.totalHours * 60)))
    }
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    try {
      const up = await api.uploadEvidence(file, {
        storeId: selectedAsg?.storeId || '',
        entityType: 'attendance',
        entityId: assignmentId,
      })
      setEvidenceId(up.id)
      setEvidenceName(up.filename)
      await hostToast(
        'success',
        lang === 'en' ? 'Evidence uploaded' : '出勤证明附件已上传',
      )
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : String(err)
      await hostToast('error', msg)
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!assignmentId) {
      setErrMsg(lang === 'en' ? 'Select a shift' : '请选择关联班次')
      return
    }
    setSubmitting(true)
    setErrMsg('')
    try {
      await api.recordAttendance(
        {
          assignmentId,
          status,
          checkInAt,
          checkOutAt,
          actualMinutes: status === 'absent' ? 0 : Number(actualMinutes) || 0,
          replacementEmployeeId:
            status === 'replaced' ? replacementEmployeeId : '',
          notes,
          evidenceUploadId: evidenceId,
        },
        `att-${assignmentId}-${Date.now()}`,
      )
      await hostToast(
        'success',
        lang === 'en' ? 'Attendance confirmed' : '出勤记录已确认',
      )
      onCreated()
      onClose()
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : String(err)
      setErrMsg(msg)
      await hostToast('error', msg)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={t('confirmAttendance')}
      subtitle={t('payrollBoundaryHint')}
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('btnCancel')}</SecondaryButton>
          <PrimaryButton
            disabled={submitting || uploading}
            onClick={() => {
              const f = document.getElementById(
                'attendance-form',
              ) as HTMLFormElement | null
              f?.requestSubmit()
            }}
          >
            {submitting ? t('loading') : t('btnSave')}
          </PrimaryButton>
        </>
      }
    >
      <form id="attendance-form" onSubmit={handleSubmit} className="space-y-4">
        {errMsg ? (
          <div className="flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] px-3 py-2.5 text-xs text-[var(--danger-text)]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errMsg}</span>
          </div>
        ) : null}

        <div>
          <FieldLabel required>
            {lang === 'en' ? 'Shift Assignment' : '关联班次'}
          </FieldLabel>
          <AppSelect
            value={assignmentId}
            onValueChange={handleAssignmentChange}
            options={assignments.map((a) => ({
              value: a.id,
              label: `${a.workDate} · ${a.employeeName} (${a.startTime}-${a.endTime} ${a.position})`,
            }))}
          />
        </div>

        <div>
          <FieldLabel required>
            {lang === 'en' ? 'Attendance Status' : '实际到岗状态'}
          </FieldLabel>
          <AppSelect
            value={status}
            onValueChange={setStatus}
            options={[
              { value: 'present', label: t('attPresent') },
              { value: 'late', label: t('attLate') },
              { value: 'early_leave', label: t('attEarlyLeave') },
              { value: 'absent', label: t('attAbsent') },
              { value: 'replaced', label: t('attReplaced') },
            ]}
          />
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="min-w-0">
            <FieldLabel>{lang === 'en' ? 'Check-In' : '实际签到'}</FieldLabel>
            <input
              type="time"
              className="sh-input"
              value={checkInAt}
              onChange={(e) => setCheckInAt(e.target.value)}
            />
          </div>
          <div className="min-w-0">
            <FieldLabel>{lang === 'en' ? 'Check-Out' : '实际签退'}</FieldLabel>
            <input
              type="time"
              className="sh-input"
              value={checkOutAt}
              onChange={(e) => setCheckOutAt(e.target.value)}
            />
          </div>
          <div className="min-w-0">
            <FieldLabel>
              {lang === 'en' ? 'Minutes' : '实际工时(分)'}
            </FieldLabel>
            <input
              type="number"
              min={0}
              max={1440}
              className="sh-input tabular-nums"
              value={actualMinutes}
              onChange={(e) => setActualMinutes(e.target.value)}
            />
          </div>
        </div>

        {status === 'replaced' ? (
          <div>
            <FieldLabel>
              {lang === 'en' ? 'Replacement Staff' : '实际替班员工'}
            </FieldLabel>
            <AppSelect
              value={replacementEmployeeId}
              onValueChange={setReplacementEmployeeId}
              placeholder={lang === 'en' ? 'Select colleague' : '选择替班人'}
              options={employees
                .filter((e) => e.employmentStatus === 'active')
                .map((e) => ({
                  value: e.id,
                  label: `${e.name} (${e.empCode})`,
                }))}
            />
          </div>
        ) : null}

        <div>
          <FieldLabel>
            {lang === 'en'
              ? 'Evidence Attachment (PNG/JPG/PDF, ≤20MB)'
              : '出勤证明附件（支持图片/PDF，最大 20MB，摘要去重）'}
          </FieldLabel>
          <div className="flex items-center gap-2">
            <label className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] cursor-pointer transition-colors">
              <Upload className="h-3.5 w-3.5" />
              <span>
                {uploading
                  ? t('loading')
                  : lang === 'en'
                    ? 'Upload File'
                    : '选择附件'}
              </span>
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.pdf"
                className="hidden"
                onChange={handleFileChange}
              />
            </label>
            {evidenceName ? (
              <span className="inline-flex items-center gap-1 truncate text-xs text-[var(--primary-text)]">
                <Paperclip className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{evidenceName}</span>
              </span>
            ) : null}
          </div>
        </div>

        <div>
          <FieldLabel>{lang === 'en' ? 'Notes' : '核验备注'}</FieldLabel>
          <textarea
            className="sh-textarea"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={
              lang === 'en'
                ? 'Late reason, supervisor remarks...'
                : '记录迟到/早退/替班原因与主管确认意见'
            }
          />
        </div>
      </form>
    </RightDrawer>
  )
}
