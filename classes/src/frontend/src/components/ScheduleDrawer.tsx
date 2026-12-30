import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Clock, Sparkles } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { formatSessionRange } from '@/components/ClassBadges'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  ResourcesResponse,
  SchedulePreviewResponse,
  SessionItem,
  TeachingClassItem,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export type ScheduleDrawerMode =
  | { kind: 'create' }
  | { kind: 'reschedule'; session: SessionItem }
  | { kind: 'substitute'; session: SessionItem }

export interface ScheduleDrawerProps {
  open: boolean
  mode: ScheduleDrawerMode | null
  resources: ResourcesResponse | null
  classes: Array<TeachingClassItem>
  onClose: () => void
  onChanged: () => void
}

export default function ScheduleDrawer({
  open,
  mode,
  resources,
  classes,
  onClose,
  onChanged,
}: ScheduleDrawerProps) {
  const { t } = useI18n()
  const activeMode = useFrozenSnapshot(mode, open)

  const [classId, setClassId] = useState('')
  const [campusId, setCampusId] = useState('')
  const [roomId, setRoomId] = useState('')
  const [teacherId, setTeacherId] = useState('')
  const [timezone, setTimezone] = useState('Asia/Shanghai')
  const [localStart, setLocalStart] = useState('2027-03-04T09:00')
  const [durationMinutes, setDurationMinutes] = useState('45')
  const [repeatWeeks, setRepeatWeeks] = useState('1')
  const [utcOffset, setUtcOffset] = useState('')
  const [autoPublish, setAutoPublish] = useState(true)
  const [reason, setReason] = useState('')

  const [preview, setPreview] = useState<SchedulePreviewResponse | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open || !mode) return
    setPreview(null)
    setReason('')
    setUtcOffset('')
    if (mode.kind === 'create') {
      const firstCls = classes[0]
      setClassId(firstCls?.id ?? '')
      setCampusId(firstCls?.campus_id ?? resources?.campuses[0]?.id ?? '')
      setRoomId(firstCls?.default_room_id ?? resources?.rooms[0]?.id ?? '')
      setTeacherId(
        firstCls?.default_teacher_id ?? resources?.teachers[0]?.id ?? '',
      )
      setTimezone('Asia/Shanghai')
      setLocalStart('2027-03-04T09:00')
      setDurationMinutes(String(firstCls?.standard_minutes ?? 45))
      setRepeatWeeks('1')
      setAutoPublish(true)
    } else if (mode.kind === 'reschedule') {
      setClassId(mode.session.class_id)
      setCampusId(mode.session.campus_id)
      setRoomId(mode.session.room_id)
      setTeacherId(mode.session.teacher_id)
      setTimezone(mode.session.timezone || 'Asia/Shanghai')
      setLocalStart('2027-03-04T10:30')
      setDurationMinutes(String(mode.session.standard_minutes || 45))
      setReason(t('教务调课安排', 'Academic reschedule'))
    } else if (mode.kind === 'substitute') {
      setTeacherId(mode.session.teacher_id)
      setReason(t('临时安排代课教师', 'Substitute instructor assignment'))
    }
  }, [open, mode, classes, resources, t])

  const filteredRooms = (resources?.rooms ?? []).filter(
    (r) => !campusId || r.campus_id === campusId,
  )

  const handleClassChange = (nextClassId: string) => {
    setClassId(nextClassId)
    setPreview(null)
    const cls = classes.find((c) => c.id === nextClassId)
    if (cls) {
      setCampusId(cls.campus_id)
      if (cls.default_room_id) setRoomId(cls.default_room_id)
      if (cls.default_teacher_id) setTeacherId(cls.default_teacher_id)
      setDurationMinutes(String(cls.standard_minutes))
    }
  }

  const buildPayload = () => {
    const body: Record<string, unknown> = {
      class_id: classId,
      campus_id: campusId,
      room_id: roomId,
      teacher_id: teacherId,
      timezone,
      local_start: localStart,
      duration_minutes: Number(durationMinutes) || 45,
      repeat_weeks: Number(repeatWeeks) || 1,
      auto_publish: autoPublish,
    }
    if (utcOffset.trim() !== '') {
      body.utc_offset_minutes = Number(utcOffset)
    }
    if (preview?.preview_digest) {
      body.preview_digest = preview.preview_digest
    }
    return body
  }

  const handlePreview = async () => {
    setBusy(true)
    try {
      const res = await api.previewSchedule(buildPayload())
      setPreview(res)
      if (res.can_commit) {
        void showToast(
          'success',
          t('预检通过，无资源冲突', 'Preview passed with zero conflicts'),
        )
      } else {
        void showToast(
          'warning',
          t('检测到排课冲突，请查看下方解释', 'Schedule conflicts detected'),
        )
      }
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleCommit = async () => {
    if (!activeMode) return
    setBusy(true)
    try {
      if (activeMode.kind === 'create') {
        const res = await api.commitSchedule(buildPayload())
        void showToast(
          'success',
          t(
            `已生成 ${res.created_count} 节正式课次`,
            `Created ${res.created_count} session(s)`,
          ),
        )
      } else if (activeMode.kind === 'reschedule') {
        const body: Record<string, unknown> = {
          campus_id: campusId,
          room_id: roomId,
          teacher_id: teacherId,
          timezone,
          local_start: localStart,
          duration_minutes: Number(durationMinutes) || 45,
          reason: reason.trim() || t('教务调课', 'Reschedule'),
          expected_version: activeMode.session.version,
        }
        if (utcOffset.trim() !== '') {
          body.utc_offset_minutes = Number(utcOffset)
        }
        await api.rescheduleSession(activeMode.session.id, body)
        void showToast(
          'success',
          t('调课已完成，保留原课次替代链', 'Session rescheduled'),
        )
      } else if (activeMode.kind === 'substitute') {
        await api.substituteTeacher(activeMode.session.id, {
          teacher_id: teacherId,
          reason: reason.trim() || t('教务代课', 'Substitute teacher'),
          expected_version: activeMode.session.version,
        })
        void showToast(
          'success',
          t(
            '代课教师已指派，原教师快照已保留',
            'Substitute assigned with snapshot preserved',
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
    activeMode?.kind === 'reschedule'
      ? t('调课与冲突复核', 'Reschedule Session')
      : activeMode?.kind === 'substitute'
        ? t('安排代课教师', 'Assign Substitute Teacher')
        : t('排课预检与落库', 'Schedule Preview & Commit')

  const subtitle =
    activeMode && activeMode.kind !== 'create'
      ? `${activeMode.session.class_code} · ${activeMode.session.class_name}`
      : t(
          '半开区间 [start,end) · 跨校区 90 分钟交通缓冲 · 夏令时校验',
          'Half-open [start,end) · 90m cross-campus buffer · DST safe',
        )

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      widthClass="md:w-[560px]"
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3.5 text-[13px] font-medium text-[var(--text)] cl-hover-fill transition-colors"
          >
            {t('取消', 'Cancel')}
          </button>
          {activeMode?.kind === 'create' ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePreview()}
              className="inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3.5 text-[13px] font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] transition-colors disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {t('冲突预检', 'Preview')}
            </button>
          ) : null}
          <button
            type="button"
            disabled={busy || (activeMode?.kind === 'create' && preview !== null && !preview.can_commit)}
            onClick={() => void handleCommit()}
            className="inline-flex h-10 md:h-8 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white cl-hover-primary transition-colors disabled:opacity-50"
          >
            {busy
              ? t('处理中...', 'Saving...')
              : activeMode?.kind === 'create'
                ? t('确认落库排课', 'Commit Schedule')
                : activeMode?.kind === 'reschedule'
                  ? t('确认调课', 'Confirm Reschedule')
                  : t('确认代课', 'Confirm Substitute')}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {activeMode?.kind === 'substitute' ? (
          <>
            <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-2)] space-y-1">
              <div>
                {t('原授课教师快照：', 'Original teacher snapshot: ')}
                <span className="font-medium text-[var(--text)]">
                  {activeMode.session.original_teacher_name ||
                    activeMode.session.teacher_snapshot_name}
                </span>
              </div>
              <div>
                {t('当前课次时间：', 'Session window: ')}
                <span className="font-medium text-[var(--text)] tabular-nums">
                  {formatSessionRange(
                    activeMode.session.start_at,
                    activeMode.session.end_at,
                    activeMode.session.timezone,
                  )}
                </span>
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('选择代课教师（自动校验课程资质与时间冲突）', 'Substitute Instructor (qualification & conflict checked)')}
              </label>
              <AppSelect
                value={teacherId}
                onValueChange={setTeacherId}
                options={(resources?.teachers ?? [])
                  .filter((tc) => tc.status === 'active')
                  .map((tc) => ({
                    value: tc.id,
                    label: `${tc.name} (${tc.qualifications.join(', ')})`,
                  }))}
                placeholder={t('请选择代课教师', 'Select instructor')}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('代课原因', 'Reason')}
              </label>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="cl-textarea"
                placeholder={t('例如：原教师请假/离职，由具备资质的教师代课', 'Reason for substitution')}
              />
            </div>
          </>
        ) : (
          <>
            {activeMode?.kind === 'create' ? (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('授课班级', 'Class')}
                </label>
                <AppSelect
                  value={classId}
                  onValueChange={handleClassChange}
                  options={classes.map((c) => ({
                    value: c.id,
                    label: `${c.code} ${c.name} (${c.standard_minutes}m · ${c.active_enrollment_count}/${c.capacity})`,
                  }))}
                  placeholder={t('请选择班级', 'Select class')}
                />
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('授课校区', 'Campus')}
                </label>
                <AppSelect
                  value={campusId}
                  onValueChange={(v) => {
                    setCampusId(v)
                    setPreview(null)
                    const rm = (resources?.rooms ?? []).find(
                      (r) => r.campus_id === v,
                    )
                    if (rm) setRoomId(rm.id)
                  }}
                  options={(resources?.campuses ?? []).map((c) => ({
                    value: c.id,
                    label: `${c.name} (${c.code})`,
                  }))}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('教室', 'Classroom')}
                </label>
                <AppSelect
                  value={roomId}
                  onValueChange={(v) => {
                    setRoomId(v)
                    setPreview(null)
                  }}
                  options={filteredRooms.map((r) => ({
                    value: r.id,
                    label: `${r.name} (${t('容', 'Cap')} ${r.capacity})`,
                  }))}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('授课教师', 'Instructor')}
                </label>
                <AppSelect
                  value={teacherId}
                  onValueChange={(v) => {
                    setTeacherId(v)
                    setPreview(null)
                  }}
                  options={(resources?.teachers ?? [])
                    .filter((tc) => tc.status === 'active')
                    .map((tc) => ({
                      value: tc.id,
                      label: `${tc.name} (${tc.qualifications.join(', ')})`,
                    }))}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('校区时区（IANA）', 'Timezone (IANA)')}
                </label>
                <AppSelect
                  value={timezone}
                  onValueChange={(v) => {
                    setTimezone(v)
                    setPreview(null)
                  }}
                  options={[
                    { value: 'Asia/Shanghai', label: 'Asia/Shanghai (UTC+8)' },
                    { value: 'America/New_York', label: 'America/New_York (DST)' },
                    { value: 'Europe/London', label: 'Europe/London (DST)' },
                    { value: 'UTC', label: 'UTC (UTC+0)' },
                  ]}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('本地开课时间', 'Local Start Time')}
                </label>
                <input
                  type="datetime-local"
                  value={localStart}
                  onChange={(e) => {
                    setLocalStart(e.target.value)
                    setPreview(null)
                  }}
                  className="cl-input"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('时长（分钟）', 'Duration (min)')}
                  </label>
                  <input
                    type="number"
                    min={15}
                    max={240}
                    value={durationMinutes}
                    onChange={(e) => {
                      setDurationMinutes(e.target.value)
                      setPreview(null)
                    }}
                    className="cl-input tabular-nums"
                  />
                </div>
                {activeMode?.kind === 'create' ? (
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                      {t('重复周数', 'Weeks')}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      value={repeatWeeks}
                      onChange={(e) => {
                        setRepeatWeeks(e.target.value)
                        setPreview(null)
                      }}
                      className="cl-input tabular-nums"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                      {t('UTC 偏移(选填)', 'UTC Offset')}
                    </label>
                    <input
                      type="number"
                      value={utcOffset}
                      onChange={(e) => setUtcOffset(e.target.value)}
                      placeholder="480"
                      className="cl-input tabular-nums"
                    />
                  </div>
                )}
              </div>
            </div>

            {activeMode?.kind === 'create' ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-end">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('夏令时歧义显式偏移（分钟，选填）', 'Explicit DST Offset (min, opt)')}
                  </label>
                  <input
                    type="number"
                    value={utcOffset}
                    onChange={(e) => {
                      setUtcOffset(e.target.value)
                      setPreview(null)
                    }}
                    placeholder={t('例如 -240 或 -300', 'e.g. -240 or -300')}
                    className="cl-input tabular-nums"
                  />
                </div>
                <label className="flex h-10 md:h-8 cursor-pointer items-center gap-2 text-xs text-[var(--text)] select-none">
                  <input
                    type="checkbox"
                    checked={autoPublish}
                    onChange={(e) => setAutoPublish(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                  <span>{t('落库后立即发布并冻结名单', 'Publish & freeze roster immediately')}</span>
                </label>
              </div>
            ) : (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('调课原因（写入变更与通知清单）', 'Reschedule Reason')}
                </label>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="cl-textarea"
                />
              </div>
            )}

            {preview ? (
              <div className="space-y-2.5 pt-2 border-t border-[var(--separator)]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    {preview.can_commit ? (
                      <>
                        <CheckCircle2 className="h-4 w-4 text-[var(--primary-text)]" />
                        <span className="text-[var(--primary-text)]">
                          {t('预检通过，可安全落库', 'Conflict-free, ready to commit')}
                        </span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="h-4 w-4 text-[var(--danger-text)]" />
                        <span className="text-[var(--danger-text)]">
                          {t(
                            `存在 ${preview.conflicts.length} 项冲突，已阻断提交`,
                            `${preview.conflicts.length} conflict(s) detected`,
                          )}
                        </span>
                      </>
                    )}
                  </div>
                  <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                    {t('跨校缓冲', 'Buffer')}: {preview.travel_buffer_minutes}m
                  </span>
                </div>

                {preview.slots.map((slot, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[var(--text)] tabular-nums flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-[var(--text-3)]" />
                        {formatSessionRange(
                          slot.start_at,
                          slot.end_at,
                          slot.timezone,
                        )}
                      </span>
                      <span
                        className={
                          slot.ok
                            ? 'text-[var(--primary-text)] font-medium'
                            : 'text-[var(--danger-text)] font-medium'
                        }
                      >
                        {slot.ok ? t('可用', 'OK') : t('冲突', 'Conflict')}
                      </span>
                    </div>
                    {slot.conflicts.map((c, ci) => (
                      <div
                        key={ci}
                        className="rounded-lg bg-[var(--danger-soft)] px-2.5 py-1.5 text-[var(--danger-text)]"
                      >
                        {c.message}
                      </div>
                    ))}
                    {slot.suggested_slots.length > 0 ? (
                      <div className="pt-1 text-[11px] text-[var(--text-2)]">
                        {t('可用时间候选：', 'Suggested slots: ')}
                        {slot.suggested_slots
                          .map((s) =>
                            formatSessionRange(s.start_at, s.end_at, slot.timezone),
                          )
                          .join(' / ')}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}
          </>
        )}
      </div>
    </DrawerShell>
  )
}
