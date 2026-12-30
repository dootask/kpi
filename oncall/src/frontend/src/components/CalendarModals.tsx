import { useState } from 'react'
import {
  ArrowLeftRight,
  Calendar as CalendarIcon,
  ClipboardList,
  Trash2,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/ui/AppSelect'
import { UserChip } from '@/components/UserChip'
import { UserPickerField } from '@/components/UserPickerField'
import type { SelectedUserValue } from '@/components/UserPickerField'
import { api } from '@/lib/api'
import { addDaysYmd, todayYmd } from '@/lib/dates'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  AuthUser,
  AutoGeneratePreviewItem,
  DutyAssignment,
  ScheduleGroup,
} from '@/lib/types'

export function DayOverrideModalContent({
  user,
  schedules,
  initial,
  onClose,
  onSaved,
  onRequestSwap,
  onWriteHandover,
}: {
  user: AuthUser
  schedules: Array<ScheduleGroup>
  initial: {
    date: string
    assignment?: DutyAssignment
    scheduleId?: string
    shiftId?: string
  }
  onClose: () => void
  onSaved: () => Promise<void>
  onRequestSwap: (assignment: DutyAssignment) => void
  onWriteHandover: (assignment: DutyAssignment) => void
}) {
  const { t } = useLocale()
  const existing = initial.assignment

  const [scheduleId, setScheduleId] = useState(
    initial.scheduleId || schedules[0]?.id || '',
  )
  const activeSchedule =
    schedules.find((s) => s.id === scheduleId) ?? schedules[0]

  const [shiftId, setShiftId] = useState(
    initial.shiftId || activeSchedule?.shifts[0]?.id || '',
  )
  const [primaryUser, setPrimaryUser] = useState<SelectedUserValue | null>(
    existing
      ? {
          userid: existing.primaryUserId,
          userName: existing.primaryName,
          userAvatar: existing.primaryAvatar,
        }
      : null,
  )
  const [backupUser, setBackupUser] = useState<SelectedUserValue | null>(
    existing && existing.backupUserId
      ? {
          userid: existing.backupUserId,
          userName: existing.backupName,
          userAvatar: existing.backupAvatar,
        }
      : null,
  )
  const [note, setNote] = useState(existing?.note ?? '')
  const [saving, setSaving] = useState(false)

  const handleSave = async () => {
    if (!scheduleId || !shiftId || !primaryUser) {
      await showToast('warning', '请选择排班组、班次与主值班人')
      return
    }
    setSaving(true)
    try {
      await api.upsertAssignment({
        scheduleId,
        shiftId,
        dutyDate: initial.date,
        primaryUserId: primaryUser.userid,
        primaryName: primaryUser.userName,
        primaryAvatar: primaryUser.userAvatar,
        backupUserId: backupUser?.userid ?? null,
        backupName: backupUser?.userName ?? '',
        backupAvatar: backupUser?.userAvatar ?? '',
        note,
      })
      await showToast('success', t('assignmentSaved'))
      await onSaved()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!existing) return
    const ok = await confirmAction({
      title: t('deleteAssignmentConfirmTitle'),
      content: t('deleteAssignmentConfirmContent', {
        date: existing.dutyDate,
        shift: existing.shiftName || '',
      }),
      okType: 'danger',
    })
    if (!ok) return
    setSaving(true)
    try {
      await api.deleteAssignment(existing.id)
      await showToast('success', t('assignmentDeleted'))
      await onSaved()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '删除失败')
    } finally {
      setSaving(false)
    }
  }

  const canRequestSwap =
    existing &&
    (user.isAdmin ||
      existing.primaryUserId === user.userid ||
      existing.backupUserId === user.userid)

  return (
    <>
      <div className="flex items-center justify-between border-b border-separator px-4 py-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-text-2 oc-hover-fill"
            aria-label={t('close')}
          >
            <X className="h-4 w-4" />
          </button>
          <h3 className="text-sm font-semibold text-foreground">
            {t('dayOverrideTitle')} · {initial.date}
          </h3>
        </div>
      </div>

      <div className="space-y-4 overflow-y-auto p-4">
        {/* 非管理员或已有排班时提供快捷入口：换班/代班 + 写交接 */}
        {existing ? (
          <div className="flex flex-wrap gap-2">
            {canRequestSwap ? (
              <button
                type="button"
                onClick={() => onRequestSwap(existing)}
                className="oc-btn-secondary flex-1"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                <span>{t('requestSwapFromCell')}</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => onWriteHandover(existing)}
              className="oc-btn-secondary flex-1"
            >
              <ClipboardList className="h-3.5 w-3.5" />
              <span>{t('writeHandoverFromCell')}</span>
            </button>
          </div>
        ) : null}

        {user.isAdmin ? (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-text-2">
                  {t('scheduleGroupLabel')}
                </label>
                <AppSelect
                  value={scheduleId}
                  disabled={Boolean(existing)}
                  options={schedules.map((s) => ({
                    value: s.id,
                    label: s.name,
                  }))}
                  onValueChange={(nextId) => {
                    setScheduleId(nextId)
                    const sc = schedules.find((s) => s.id === nextId)
                    setShiftId(sc?.shifts[0]?.id || '')
                  }}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-text-2">
                  {t('shiftTemplateLabel')}
                </label>
                <AppSelect
                  value={shiftId}
                  disabled={Boolean(existing)}
                  options={(activeSchedule?.shifts ?? []).map((sh) => ({
                    value: sh.id,
                    label: `${sh.name} (${sh.startTime}-${sh.endTime})`,
                  }))}
                  onValueChange={(val) => setShiftId(val)}
                />
              </div>
            </div>

            {/* 主值班人 */}
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-text-2">
                {t('primaryMemberLabel')}
              </label>
              <UserPickerField
                value={primaryUser}
                onChange={setPrimaryUser}
                placeholder={t('selectPrimaryPlaceholder')}
                clearable
              />
            </div>

            {/* 备值班人 */}
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-text-2">
                {t('backupMemberLabel')}
              </label>
              <UserPickerField
                value={backupUser}
                onChange={setBackupUser}
                placeholder={t('selectBackupPlaceholder')}
                clearable
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-text-2">
                {t('noteLabel')}
              </label>
              <textarea
                className="oc-textarea"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t('notePlaceholder')}
                rows={2}
              />
            </div>
          </>
        ) : existing ? (
          <div className="space-y-2 rounded-xl bg-block-2 p-3 text-sm">
            <div className="font-medium text-foreground">
              {existing.scheduleName} · {existing.shiftName} (
              {existing.startTime}-{existing.endTime})
            </div>
            <div className="flex flex-wrap gap-2">
              <UserChip
                userid={existing.primaryUserId}
                name={existing.primaryName}
                avatar={existing.primaryAvatar}
                roleBadge={t('primaryRole')}
                size="md"
              />
              {existing.backupUserId ? (
                <UserChip
                  userid={existing.backupUserId}
                  name={existing.backupName}
                  avatar={existing.backupAvatar}
                  roleBadge={t('backupRole')}
                  size="md"
                />
              ) : null}
            </div>
            {existing.note ? (
              <p className="text-xs text-text-2">{existing.note}</p>
            ) : null}
          </div>
        ) : null}
      </div>

      {user.isAdmin ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator px-4 py-3">
          {existing ? (
            <button
              type="button"
              onClick={handleDelete}
              disabled={saving}
              className="oc-btn-danger"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t('deleteAssignment')}</span>
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="oc-btn-secondary"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="oc-btn-primary"
            >
              {saving ? t('saving') : t('save')}
            </button>
          </div>
        </div>
      ) : null}
    </>
  )
}

export function AutoGenerateModalContent({
  schedules,
  defaultScheduleId,
  onClose,
  onApplied,
}: {
  schedules: Array<ScheduleGroup>
  defaultScheduleId: string
  onClose: () => void
  onApplied: () => Promise<void>
}) {
  const { t } = useLocale()
  const today = todayYmd()

  const [scheduleId, setScheduleId] = useState(
    defaultScheduleId || schedules[0]?.id || '',
  )
  const [startDate, setStartDate] = useState(today)
  const [endDate, setEndDate] = useState(addDaysYmd(today, 13))
  const [startMemberIndex, setStartMemberIndex] = useState(0)
  const [mode, setMode] = useState<'fill_empty' | 'overwrite'>('fill_empty')

  const [preview, setPreview] = useState<{
    items: Array<AutoGeneratePreviewItem>
    created: number
    overwritten: number
    skipped: number
  } | null>(null)
  const [busy, setBusy] = useState(false)

  const activeSchedule = schedules.find((s) => s.id === scheduleId)

  const handlePreview = async () => {
    if (!scheduleId) return
    setBusy(true)
    try {
      const res = await api.autoGenerateSchedule(scheduleId, {
        startDate,
        endDate,
        startMemberIndex,
        mode,
        preview: true,
      })
      setPreview(res)
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '预览失败')
    } finally {
      setBusy(false)
    }
  }

  const handleApply = async () => {
    if (!scheduleId) return
    // If mode is overwrite and there are overwrites, confirm via host dialog.confirm
    if (mode === 'overwrite') {
      const overwriteCount = preview?.overwritten ?? 0
      const ok = await confirmAction({
        title: t('overwriteConfirmTitle'),
        content: t('overwriteConfirmContent', {
          n: overwriteCount > 0 ? overwriteCount : '全部',
        }),
        okType: 'warning',
      })
      if (!ok) return
    }

    setBusy(true)
    try {
      const res = await api.autoGenerateSchedule(scheduleId, {
        startDate,
        endDate,
        startMemberIndex,
        mode,
        preview: false,
      })
      await showToast(
        'success',
        t('autoGenSuccess', {
          create: res.created,
          overwrite: res.overwritten,
        }),
      )
      await onApplied()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '排班失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="flex items-center justify-between border-b border-separator px-4 py-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-text-2 oc-hover-fill"
          >
            <X className="h-4 w-4" />
          </button>
          <h3 className="text-sm font-semibold text-foreground">
            {t('autoGenTitle')}
          </h3>
        </div>
        <CalendarIcon className="h-4 w-4 text-text-3" />
      </div>

      <div className="space-y-3 overflow-y-auto p-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-text-2">
            {t('scheduleGroupLabel')}
          </label>
          <AppSelect
            value={scheduleId}
            options={schedules.map((s) => ({
              value: s.id,
              label: `${s.name} (${s.rotationType === 'weekly' ? t('rotationWeekly') : t('rotationDaily')})`,
            }))}
            onValueChange={(val) => {
              setScheduleId(val)
              setStartMemberIndex(0)
              setPreview(null)
            }}
          />
        </div>

        {activeSchedule && activeSchedule.members.length === 0 ? (
          <p className="rounded-xl bg-warning-soft p-3 text-xs text-warning-text">
            {t('noMembersHint')}
          </p>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-medium text-text-2">
              {t('startDate')}
            </label>
            <input
              type="date"
              className="oc-input"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value)
                setPreview(null)
              }}
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-medium text-text-2">
              {t('endDate')}
            </label>
            <input
              type="date"
              className="oc-input"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value)
                setPreview(null)
              }}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-medium text-text-2">
              {t('startMember')}
            </label>
            <AppSelect
              value={String(startMemberIndex)}
              options={(activeSchedule?.members ?? []).map((m, idx) => ({
                value: String(idx),
                label: `#${idx + 1} ${m.userName}`,
              }))}
              onValueChange={(val) => {
                setStartMemberIndex(Number(val))
                setPreview(null)
              }}
            />
          </div>

          <div className="min-w-0">
            <label className="mb-1 block text-xs font-medium text-text-2">
              {t('fillMode')}
            </label>
            <AppSelect
              value={mode}
              options={[
                { value: 'fill_empty', label: t('modeFillEmpty') },
                { value: 'overwrite', label: t('modeOverwrite') },
              ]}
              onValueChange={(val) => {
                setMode(val as 'fill_empty' | 'overwrite')
                setPreview(null)
              }}
            />
          </div>
        </div>

        {preview ? (
          <div className="space-y-2 rounded-xl bg-block-2 p-3">
            <p className="text-xs font-medium text-primary-text">
              {t('previewSummary', {
                create: preview.created,
                overwrite: preview.overwritten,
                skip: preview.skipped,
              })}
            </p>
            <div className="max-h-48 space-y-1 overflow-y-auto text-xs">
              {preview.items.slice(0, 40).map((it) => (
                <div
                  key={`${it.dutyDate}-${it.shiftId}`}
                  className="flex items-center justify-between gap-2 rounded-lg bg-block px-2.5 py-1.5"
                >
                  <span className="font-medium text-foreground">
                    {it.dutyDate} · {it.shiftName}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-text-2">
                      {it.primaryName}
                      {it.backupName ? ` / 备:${it.backupName}` : ''}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        it.action === 'create'
                          ? 'bg-primary-soft text-primary-text'
                          : it.action === 'overwrite'
                            ? 'bg-warning-soft text-warning-text'
                            : 'bg-fill text-text-3'
                      }`}
                    >
                      {it.action === 'create'
                        ? '新增'
                        : it.action === 'overwrite'
                          ? '覆盖'
                          : '跳过'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-separator px-4 py-3">
        <button type="button" onClick={onClose} className="oc-btn-secondary">
          {t('cancel')}
        </button>
        <button
          type="button"
          onClick={handlePreview}
          disabled={busy || !activeSchedule?.members.length}
          className="oc-btn-secondary"
        >
          {t('previewBtn')}
        </button>
        <button
          type="button"
          onClick={handleApply}
          disabled={busy || !activeSchedule?.members.length}
          className="oc-btn-primary"
        >
          {t('applyBtn')}
        </button>
      </div>
    </>
  )
}
