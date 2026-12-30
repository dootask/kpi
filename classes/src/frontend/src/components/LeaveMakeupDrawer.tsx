import { useEffect, useState } from 'react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { formatSessionRange } from '@/components/ClassBadges'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { SessionDetail, SessionItem, StudentItem } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export type LeaveMakeupDrawerMode =
  | { kind: 'leave' }
  | { kind: 'makeup' }
  | {
      kind: 'correct_attendance'
      attendanceId: string
      studentName: string
      currentResult: string
      actualMinutes: number
      version: number
    }

export interface LeaveMakeupDrawerProps {
  open: boolean
  mode: LeaveMakeupDrawerMode | null
  students: Array<StudentItem>
  sessions: Array<SessionItem>
  onClose: () => void
  onChanged: () => void
}

export default function LeaveMakeupDrawer({
  open,
  mode,
  students,
  sessions,
  onClose,
  onChanged,
}: LeaveMakeupDrawerProps) {
  const { t } = useI18n()
  const activeMode = useFrozenSnapshot(mode, open)
  const [busy, setBusy] = useState(false)

  // Leave form
  const [studentId, setStudentId] = useState('')
  const [sessionId, setSessionId] = useState('')
  const [reason, setReason] = useState('')

  // Makeup form
  const [origSessionId, setOrigSessionId] = useState('')
  const [origSessionDetail, setOrigSessionDetail] =
    useState<SessionDetail | null>(null)
  const [origAttendanceId, setOrigAttendanceId] = useState('')
  const [makeupSessionId, setMakeupSessionId] = useState('')
  const [chargePolicy, setChargePolicy] = useState('auto')

  // Correction form
  const [corrResult, setCorrResult] = useState('excused_leave')
  const [corrMinutes, setCorrMinutes] = useState('0')

  useEffect(() => {
    if (!open || !mode) return
    setReason('')
    if (mode.kind === 'leave') {
      setStudentId(students[0]?.id ?? '')
      const activeSes = sessions.find(
        (s) => s.status === 'published' || s.status === 'planned',
      )
      setSessionId(activeSes?.id ?? sessions[0]?.id ?? '')
      setReason(t('提前请假报备', 'Advance leave notice'))
    } else if (mode.kind === 'makeup') {
      const settledOrPending = sessions.filter(
        (s) => s.status === 'settled' || s.status === 'attendance_pending',
      )
      const firstOrig = settledOrPending[0] ?? sessions[0]
      setOrigSessionId(firstOrig?.id ?? '')
      const targetSes = sessions.find(
        (s) =>
          s.id !== firstOrig?.id &&
          (s.status === 'published' || s.status === 'planned'),
      )
      setMakeupSessionId(targetSes?.id ?? '')
      setChargePolicy('auto')
    } else if (mode.kind === 'correct_attendance') {
      setCorrResult(
        mode.currentResult === 'present' ? 'excused_leave' : 'present',
      )
      setCorrMinutes(
        mode.currentResult === 'present' ? '0' : String(mode.actualMinutes || 45),
      )
      setReason(t('独立复核通过考勤更正并精确冲回原包', 'Independently approved correction'))
    }
  }, [open, mode, students, sessions, t])

  useEffect(() => {
    if (!open || activeMode?.kind !== 'makeup' || !origSessionId) return
    let cancelled = false
    api
      .getSession(origSessionId)
      .then((detail) => {
        if (cancelled) return
        setOrigSessionDetail(detail)
        const withAtt = detail.students.find((s) => s.attendance_id)
        setOrigAttendanceId(withAtt?.attendance_id ?? '')
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [open, activeMode, origSessionId])

  const handleSubmit = async () => {
    if (!activeMode) return
    setBusy(true)
    try {
      if (activeMode.kind === 'leave') {
        await api.requestLeave({
          student_id: studentId,
          session_id: sessionId,
          reason: reason.trim() || t('学员请假', 'Leave request'),
        })
        void showToast('success', t('请假申请已提交', 'Leave request submitted'))
      } else if (activeMode.kind === 'makeup') {
        if (!origAttendanceId || !makeupSessionId) {
          void showToast(
            'warning',
            t(
              '请选择包含已记录出勤的原课次与目标补课课次',
              'Select an original attendance record and target makeup session',
            ),
          )
          setBusy(false)
          return
        }
        const res = await api.arrangeMakeup({
          original_attendance_id: origAttendanceId,
          makeup_session_id: makeupSessionId,
          charge_policy: chargePolicy,
        })
        void showToast(
          'success',
          res.charge_policy === 'free_makeup'
            ? t(
                '补课已关联原出勤并锁定免费补课（防双扣）',
                'Makeup linked as free_makeup (anti-double-charge)',
              )
            : t('补课已关联安排', 'Makeup scheduled'),
        )
      } else if (activeMode.kind === 'correct_attendance') {
        await api.correctAttendance(activeMode.attendanceId, {
          result: corrResult,
          actual_minutes: Number(corrMinutes) || 0,
          reason: reason.trim() || t('考勤更正', 'Correction'),
          expected_version: activeMode.version,
        })
        void showToast(
          'success',
          t(
            '考勤已更正：已先精确冲回原包并按新结果重算',
            'Corrected: original package reversed and re-settled',
          ),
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

  const title =
    activeMode?.kind === 'leave'
      ? t('提交学员请假', 'Submit Student Leave')
      : activeMode?.kind === 'makeup'
        ? t('安排补课（绑定原出勤防双扣）', 'Arrange Makeup Session')
        : t('独立审批考勤更正', 'Correct Attendance (Exact Reversal)')

  const subtitle =
    activeMode?.kind === 'correct_attendance'
      ? `${activeMode.studentName} · ${t('过期原包冲回受限余额，绝不无声续期', 'Expired packages reverse to restricted balance')}`
      : t(
          '所有请假与补课记录均关联原课次并写入不可变审计日志',
          'All leave & makeup actions tie to original sessions with audit trail',
        )

  const attendanceOptions = (origSessionDetail?.students ?? [])
    .filter((s) => s.attendance_id)
    .map((s) => ({
      value: s.attendance_id,
      label: `${s.student_name} (${s.result} · ${t('已扣', 'Charged')} ${s.charged_minutes}m)`,
    }))

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      widthClass="md:w-[520px]"
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3.5 text-[13px] font-medium text-[var(--text)] cl-hover-fill transition-colors"
          >
            {t('取消', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSubmit()}
            className="inline-flex h-10 md:h-8 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white cl-hover-primary transition-colors disabled:opacity-50"
          >
            {busy ? t('处理中...', 'Saving...') : t('确认提交', 'Confirm')}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {activeMode?.kind === 'leave' ? (
          <>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('请假学员', 'Student')}
              </label>
              <AppSelect
                value={studentId}
                onValueChange={setStudentId}
                options={students.map((s) => ({
                  value: s.id,
                  label: `${s.name} (${s.code})`,
                }))}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('请假课次', 'Session')}
              </label>
              <AppSelect
                value={sessionId}
                onValueChange={setSessionId}
                options={sessions
                  .filter((s) => s.status !== 'cancelled' && s.status !== 'rescheduled')
                  .map((s) => ({
                    value: s.id,
                    label: `${s.class_code} · ${formatSessionRange(s.start_at, s.end_at, s.timezone)}`,
                  }))}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('请假原因', 'Reason')}
              </label>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="cl-textarea"
              />
            </div>
          </>
        ) : null}

        {activeMode?.kind === 'makeup' ? (
          <>
            <div className="rounded-xl bg-[var(--primary-soft)] px-3 py-2 text-xs text-[var(--primary-text)]">
              {t(
                '防双扣规则：若原出勤（如未请假缺席）已扣减课时，系统自动锁定为免费补课（free_makeup），原课 + 补课净消耗不重复扣费。',
                'Anti-double-charge: if original attendance already deducted hours, makeup automatically resolves to free_makeup.',
              )}
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('原课次', 'Original Session')}
              </label>
              <AppSelect
                value={origSessionId}
                onValueChange={setOrigSessionId}
                options={sessions
                  .filter((s) => s.status !== 'cancelled')
                  .map((s) => ({
                    value: s.id,
                    label: `${s.class_code} · ${formatSessionRange(s.start_at, s.end_at, s.timezone)}`,
                  }))}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('原出勤记录', 'Original Attendance Record')}
              </label>
              <AppSelect
                value={origAttendanceId}
                onValueChange={setOrigAttendanceId}
                options={attendanceOptions}
                placeholder={t(
                  '该课次暂无已提交出勤记录',
                  'No attendance records in selected session',
                )}
                disabled={attendanceOptions.length === 0}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('目标补课课次', 'Target Makeup Session')}
              </label>
              <AppSelect
                value={makeupSessionId}
                onValueChange={setMakeupSessionId}
                options={sessions
                  .filter(
                    (s) =>
                      s.id !== origSessionId &&
                      s.status !== 'cancelled' &&
                      s.status !== 'rescheduled',
                  )
                  .map((s) => ({
                    value: s.id,
                    label: `${s.class_code} ${s.room_name} · ${formatSessionRange(s.start_at, s.end_at, s.timezone)}`,
                  }))}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('补课扣费策略', 'Makeup Charge Policy')}
              </label>
              <AppSelect
                value={chargePolicy}
                onValueChange={setChargePolicy}
                options={[
                  {
                    value: 'auto',
                    label: t('自动判定（原课已扣则免费补课）', 'Auto (free if original charged)'),
                  },
                  {
                    value: 'free_makeup',
                    label: t('免费补课（0 扣减）', 'Free Makeup (0 min)'),
                  },
                  {
                    value: 'charge_once',
                    label: t('按次计费（仅原课未扣时允许）', 'Charge Once (only if original 0)'),
                  },
                ]}
              />
            </div>
          </>
        ) : null}

        {activeMode?.kind === 'correct_attendance' ? (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('更正后出勤结果', 'Corrected Result')}
                </label>
                <AppSelect
                  value={corrResult}
                  onValueChange={(v) => {
                    setCorrResult(v)
                    if (v === 'excused_leave' || v === 'unexcused_absent') {
                      setCorrMinutes('0')
                    } else if (corrMinutes === '0') {
                      setCorrMinutes('45')
                    }
                  }}
                  options={[
                    { value: 'present', label: t('正常出勤', 'Present') },
                    { value: 'late', label: t('迟到', 'Late') },
                    { value: 'early_leave', label: t('早退', 'Early Leave') },
                    { value: 'excused_leave', label: t('批准请假（免扣）', 'Excused Leave (0m)') },
                    { value: 'unexcused_absent', label: t('未请假缺席', 'Unexcused Absent') },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('更正后实上分钟', 'Corrected Minutes')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={240}
                  value={corrMinutes}
                  onChange={(e) => setCorrMinutes(e.target.value)}
                  className="cl-input tabular-nums"
                />
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('更正原因（必填，记入审计与冲回流水）', 'Correction Reason')}
              </label>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="cl-textarea"
              />
            </div>
          </>
        ) : null}
      </div>
    </DrawerShell>
  )
}
