import { useEffect, useState } from 'react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  EnrollmentItem,
  ResourcesResponse,
  StudentItem,
  TeachingClassItem,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export type ClassStudentDrawerMode =
  | { kind: 'new_class' }
  | { kind: 'new_student' }
  | { kind: 'enroll'; cls: TeachingClassItem }
  | { kind: 'transfer'; cls: TeachingClassItem; enrollment: EnrollmentItem }
  | { kind: 'block' }

export interface ClassStudentDrawerProps {
  open: boolean
  mode: ClassStudentDrawerMode | null
  resources: ResourcesResponse | null
  classes: Array<TeachingClassItem>
  students: Array<StudentItem>
  onClose: () => void
  onChanged: () => void
}

export default function ClassStudentDrawer({
  open,
  mode,
  resources,
  classes,
  students,
  onClose,
  onChanged,
}: ClassStudentDrawerProps) {
  const { t } = useI18n()
  const activeMode = useFrozenSnapshot(mode, open)
  const [busy, setBusy] = useState(false)

  // Class fields
  const [clsCode, setClsCode] = useState('')
  const [clsName, setClsName] = useState('')
  const [courseId, setCourseId] = useState('')
  const [campusId, setCampusId] = useState('')
  const [roomId, setRoomId] = useState('')
  const [teacherId, setTeacherId] = useState('')
  const [capacity, setCapacity] = useState('4')
  const [clsStatus, setClsStatus] = useState('enrolling')

  // Student fields
  const [stuCode, setStuCode] = useState('')
  const [stuName, setStuName] = useState('')
  const [guardianName, setGuardianName] = useState('')
  const [guardianRel, setGuardianRel] = useState('母亲')
  const [guardianContact, setGuardianContact] = useState('')
  const [stuNote, setStuNote] = useState('')

  // Enroll / transfer fields
  const [studentId, setStudentId] = useState('')
  const [targetClassId, setTargetClassId] = useState('')
  const [effectiveOn, setEffectiveOn] = useState('2027-03-01')
  const [syncFuture, setSyncFuture] = useState(true)
  const [reason, setReason] = useState('')

  // Resource block fields
  const [blockType, setBlockType] = useState('teacher')
  const [blockResId, setBlockResId] = useState('')
  const [blockStart, setBlockStart] = useState('2027-03-05T14:00')
  const [blockDuration, setBlockDuration] = useState('120')

  useEffect(() => {
    if (!open || !mode) return
    setReason('')
    if (mode.kind === 'new_class') {
      setClsCode(`CL-P0${classes.length + 2}`)
      setClsName('')
      setCourseId(resources?.courses[0]?.id ?? '')
      const cmp = resources?.campuses[0]?.id ?? ''
      setCampusId(cmp)
      setRoomId(
        resources?.rooms.find((r) => r.campus_id === cmp)?.id ??
          resources?.rooms[0]?.id ??
          '',
      )
      setTeacherId(resources?.teachers[0]?.id ?? '')
      setCapacity('4')
      setClsStatus('enrolling')
    } else if (mode.kind === 'new_student') {
      setStuCode(`ST-2027-00${students.length + 1}`)
      setStuName('')
      setCampusId(resources?.campuses[0]?.id ?? 'cmp_sh')
      setGuardianName('')
      setGuardianRel(t('母亲', 'Mother'))
      setGuardianContact('')
      setStuNote('')
    } else if (mode.kind === 'enroll') {
      const enrolledIds = new Set(mode.cls.enrollments.map((e) => e.student_id))
      const firstAvail = students.find((s) => !enrolledIds.has(s.id))
      setStudentId(firstAvail?.id ?? students[0]?.id ?? '')
      setEffectiveOn('2027-03-01')
      setSyncFuture(true)
    } else if (mode.kind === 'transfer') {
      const other = classes.find((c) => c.id !== mode.cls.id)
      setTargetClassId(other?.id ?? '')
      setEffectiveOn('2027-03-01')
      setReason(t('根据进度申请调班', 'Level adjustment transfer'))
    } else if (mode.kind === 'block') {
      setBlockType('teacher')
      setBlockResId(resources?.teachers[0]?.id ?? '')
      setBlockStart('2027-03-05T14:00')
      setBlockDuration('120')
      setReason(t('教师教研/教室维护不可排课', 'Teacher leave / room maintenance'))
    }
  }, [open, mode, classes, students, resources, t])

  const handleSubmit = async () => {
    if (!activeMode) return
    setBusy(true)
    try {
      if (activeMode.kind === 'new_class') {
        await api.createClass({
          code: clsCode.trim(),
          name: clsName.trim(),
          course_id: courseId,
          campus_id: campusId,
          default_room_id: roomId,
          default_teacher_id: teacherId,
          capacity: Number(capacity) || 4,
          status: clsStatus,
        })
        void showToast('success', t('班级已创建', 'Class created'))
      } else if (activeMode.kind === 'new_student') {
        await api.createStudent({
          code: stuCode.trim(),
          name: stuName.trim(),
          campus_id: campusId,
          guardian_name: guardianName.trim(),
          guardian_relationship: guardianRel.trim(),
          guardian_contact: guardianContact.trim(),
          note: stuNote.trim(),
        })
        void showToast('success', t('学员档案已创建', 'Student created'))
      } else if (activeMode.kind === 'enroll') {
        await api.enrollStudent(activeMode.cls.id, {
          student_id: studentId,
          start_on: effectiveOn,
          sync_future_sessions: syncFuture,
        })
        void showToast('success', t('学员入班成功', 'Student enrolled'))
      } else if (activeMode.kind === 'transfer') {
        const res = await api.transferEnrollment(activeMode.enrollment.id, {
          target_class_id: targetClassId,
          effective_on: effectiveOn,
          reason: reason.trim(),
          expected_version: activeMode.enrollment.version,
        })
        const needsConv = Boolean(res.needs_hour_conversion_review)
        void showToast(
          needsConv ? 'warning' : 'success',
          needsConv
            ? t(
                '转班完成；新旧课程标准时长不同，请在课时页另行发起换算审批',
                'Transferred; standard minutes differ, request hour conversion separately',
              )
            : t('转班已在事务内原子完成', 'Student transferred atomically'),
        )
      } else if (activeMode.kind === 'block') {
        await api.createResourceBlock({
          resource_type: blockType,
          resource_id: blockResId,
          timezone: 'Asia/Shanghai',
          local_start: blockStart,
          duration_minutes: Number(blockDuration) || 60,
          reason: reason.trim(),
          source_ref: 'MANUAL-BLOCK',
        })
        void showToast(
          'success',
          t('资源不可用时段已登记，排课将自动拦截', 'Resource block added'),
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
    activeMode?.kind === 'new_class'
      ? t('新建教学班级', 'New Teaching Class')
      : activeMode?.kind === 'new_student'
        ? t('新增学员与监护授权', 'New Student & Guardian')
        : activeMode?.kind === 'enroll'
          ? t('办理学员入班', 'Enroll Student')
          : activeMode?.kind === 'transfer'
            ? t('原子转班办理', 'Atomic Class Transfer')
            : t('登记教师/教室不可用时段', 'Add Resource Block')

  const subtitle =
    activeMode?.kind === 'enroll'
      ? `${activeMode.cls.code} · ${activeMode.cls.name} (${activeMode.cls.active_enrollment_count}/${activeMode.cls.capacity})`
      : activeMode?.kind === 'transfer'
        ? `${activeMode.enrollment.student_name} · ${activeMode.cls.code}`
        : t(
            '服务端严格校验容量、资质与最小隐私范围',
            'Server-enforced capacity, qualification & minimal privacy',
          )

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
            {busy ? t('提交中...', 'Saving...') : t('确认提交', 'Submit')}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {activeMode?.kind === 'new_class' ? (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('班级编号', 'Class Code')}
                </label>
                <input
                  value={clsCode}
                  onChange={(e) => setClsCode(e.target.value)}
                  className="cl-input"
                  placeholder="CL-P03"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('班级名称', 'Class Name')}
                </label>
                <input
                  value={clsName}
                  onChange={(e) => setClsName(e.target.value)}
                  className="cl-input"
                  placeholder={t('例如：少儿钢琴提高 B 班', 'e.g. Junior Piano B')}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('所属课程', 'Course')}
                </label>
                <AppSelect
                  value={courseId}
                  onValueChange={setCourseId}
                  options={(resources?.courses ?? []).map((c) => ({
                    value: c.id,
                    label: `${c.name} (${c.standard_minutes}m)`,
                  }))}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('校区', 'Campus')}
                </label>
                <AppSelect
                  value={campusId}
                  onValueChange={setCampusId}
                  options={(resources?.campuses ?? []).map((c) => ({
                    value: c.id,
                    label: c.name,
                  }))}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('默认教室', 'Default Room')}
                </label>
                <AppSelect
                  value={roomId}
                  onValueChange={setRoomId}
                  options={(resources?.rooms ?? [])
                    .filter((r) => !campusId || r.campus_id === campusId)
                    .map((r) => ({
                      value: r.id,
                      label: `${r.name} (${t('容', 'Cap')} ${r.capacity})`,
                    }))}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('默认授课老师', 'Default Instructor')}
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
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('人数上限（不得超教室容量）', 'Capacity Limit')}
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={capacity}
                  onChange={(e) => setCapacity(e.target.value)}
                  className="cl-input tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('初始状态', 'Status')}
                </label>
                <AppSelect
                  value={clsStatus}
                  onValueChange={setClsStatus}
                  options={[
                    { value: 'draft', label: t('草稿', 'Draft') },
                    { value: 'enrolling', label: t('招生中', 'Enrolling') },
                    { value: 'active', label: t('开班中', 'Active') },
                  ]}
                />
              </div>
            </div>
          </>
        ) : null}

        {activeMode?.kind === 'new_student' ? (
          <>
            <div className="rounded-xl bg-[var(--info-soft)] px-3 py-2 text-xs text-[var(--info-text)]">
              {t(
                '未成年人最小隐私采集：仅采集必要建档信息，监护人联系方式默认对未授权角色自动脱敏。',
                'Minimal privacy policy: guardian contacts remain masked for unauthorized roles.',
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('学员编号', 'Student Code')}
                </label>
                <input
                  value={stuCode}
                  onChange={(e) => setStuCode(e.target.value)}
                  className="cl-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('学员姓名', 'Student Name')}
                </label>
                <input
                  value={stuName}
                  onChange={(e) => setStuName(e.target.value)}
                  className="cl-input"
                  placeholder={t('例如：周予安', 'e.g. Zhou Yu-an')}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('监护人称呼', 'Guardian Name')}
                </label>
                <input
                  value={guardianName}
                  onChange={(e) => setGuardianName(e.target.value)}
                  className="cl-input"
                  placeholder={t('周女士', 'Ms. Zhou')}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('关系', 'Relationship')}
                </label>
                <input
                  value={guardianRel}
                  onChange={(e) => setGuardianRel(e.target.value)}
                  className="cl-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('授权联系号', 'Contact Ref')}
                </label>
                <input
                  value={guardianContact}
                  onChange={(e) => setGuardianContact(e.target.value)}
                  className="cl-input tabular-nums"
                  placeholder="13800011005"
                />
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('教学备注（选填）', 'Teaching Note (optional)')}
              </label>
              <textarea
                value={stuNote}
                onChange={(e) => setStuNote(e.target.value)}
                className="cl-textarea"
              />
            </div>
          </>
        ) : null}

        {activeMode?.kind === 'enroll' ? (
          <>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('选择入班学员', 'Select Student')}
              </label>
              <AppSelect
                value={studentId}
                onValueChange={setStudentId}
                options={students.map((s) => ({
                  value: s.id,
                  label: `${s.name} (${s.code})`,
                }))}
                placeholder={t('请选择学员', 'Choose student')}
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('生效入班日期', 'Effective Date')}
              </label>
              <input
                type="date"
                value={effectiveOn}
                onChange={(e) => setEffectiveOn(e.target.value)}
                className="cl-input"
              />
            </div>
            <label className="flex items-start gap-2.5 text-xs text-[var(--text)] cursor-pointer select-none">
              <span className="flex h-5 items-center">
                <input
                  type="checkbox"
                  checked={syncFuture}
                  onChange={(e) => setSyncFuture(e.target.checked)}
                  className="h-4 w-4 accent-[var(--brand)]"
                />
              </span>
              <span className="leading-5">
                {t(
                  '同步加入该班尚未开始的未来课次名单（绝不追溯修改已结算课次）',
                  'Add to upcoming unstarted sessions (never alters settled sessions)',
                )}
              </span>
            </label>
          </>
        ) : null}

        {activeMode?.kind === 'transfer' ? (
          <>
            <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-2)] space-y-1">
              <div>
                {t('转出班级：', 'From class: ')}
                <span className="font-medium text-[var(--text)]">
                  {activeMode.cls.code} {activeMode.cls.name} (
                  {activeMode.cls.standard_minutes}m)
                </span>
              </div>
              <div>
                {t('转班学员：', 'Student: ')}
                <span className="font-medium text-[var(--text)]">
                  {activeMode.enrollment.student_name}
                </span>
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('目标班级（单事务校验目标容量）', 'Target Class (capacity verified atomically)')}
              </label>
              <AppSelect
                value={targetClassId}
                onValueChange={setTargetClassId}
                options={classes
                  .filter((c) => c.id !== activeMode.cls.id)
                  .map((c) => ({
                    value: c.id,
                    label: `${c.code} ${c.name} (${c.active_enrollment_count}/${c.capacity} · ${c.standard_minutes}m)`,
                  }))}
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('转班生效日期', 'Effective Date')}
              </label>
              <input
                type="date"
                value={effectiveOn}
                onChange={(e) => setEffectiveOn(e.target.value)}
                className="cl-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('转班原因', 'Reason')}
              </label>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="cl-textarea"
              />
            </div>
          </>
        ) : null}

        {activeMode?.kind === 'block' ? (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('资源类型', 'Resource Type')}
                </label>
                <AppSelect
                  value={blockType}
                  onValueChange={(v) => {
                    setBlockType(v)
                    setBlockResId(
                      v === 'teacher'
                        ? (resources?.teachers[0]?.id ?? '')
                        : (resources?.rooms[0]?.id ?? ''),
                    )
                  }}
                  options={[
                    { value: 'teacher', label: t('授课教师', 'Instructor') },
                    { value: 'room', label: t('教室', 'Classroom') },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('阻塞对象', 'Resource')}
                </label>
                <AppSelect
                  value={blockResId}
                  onValueChange={setBlockResId}
                  options={
                    blockType === 'teacher'
                      ? (resources?.teachers ?? []).map((tc) => ({
                          value: tc.id,
                          label: tc.name,
                        }))
                      : (resources?.rooms ?? []).map((rm) => ({
                          value: rm.id,
                          label: `${rm.name} (${rm.campus_name})`,
                        }))
                  }
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('开始时间（上海时区）', 'Start Time')}
                </label>
                <input
                  type="datetime-local"
                  value={blockStart}
                  onChange={(e) => setBlockStart(e.target.value)}
                  className="cl-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('阻塞时长（分钟）', 'Duration (min)')}
                </label>
                <input
                  type="number"
                  min={15}
                  max={1440}
                  value={blockDuration}
                  onChange={(e) => setBlockDuration(e.target.value)}
                  className="cl-input tabular-nums"
                />
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('不可用原因', 'Reason')}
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
