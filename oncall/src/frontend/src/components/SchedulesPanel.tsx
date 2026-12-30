import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bell,
  Code2,
  Edit3,
  Plus,
  Send,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { AnimatedModal } from '@/components/AnimatedModal'
import { AppSelect } from '@/components/ui/AppSelect'
import { UserAvatar } from '@/components/UserAvatar'
import { UserChip } from '@/components/UserChip'
import { api } from '@/lib/api'
import { swrCache } from '@/lib/swr-cache'
import { confirmAction, pickDooTaskUsers, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import {
  getCachedUserProfile,
  seedUserProfiles,
  useHydrateUsers,
  useUserProfile,
} from '@/lib/user-profiles'
import type {
  AuthUser,
  ReminderConfig,
  ReminderMode,
  RotationType,
  ScheduleGroup,
} from '@/lib/types'

interface SchedulesPanelProps {
  user: AuthUser
  schedules: Array<ScheduleGroup>
  createScheduleTrigger?: number
  onRefresh: () => Promise<void>
}

const COLOR_PRESETS = ['#84c56a', '#2f7ae5', '#f5a524', '#8b5cf6', '#ec4899', '#14b8a6']

export function SchedulesPanel({
  user,
  schedules,
  createScheduleTrigger,
  onRefresh,
}: SchedulesPanelProps) {
  const { t } = useLocale()
  const [editorTarget, setEditorTarget] = useState<
    { mode: 'create' } | { mode: 'edit'; schedule: ScheduleGroup } | null
  >(null)
  const [lastEditorTarget, setLastEditorTarget] = useState<
    { mode: 'create' } | { mode: 'edit'; schedule: ScheduleGroup } | null
  >(null)

  useEffect(() => {
    if (editorTarget) setLastEditorTarget(editorTarget)
  }, [editorTarget])

  const activeEditorTarget = editorTarget ?? lastEditorTarget

  useEffect(() => {
    if (createScheduleTrigger && createScheduleTrigger > 0 && user.isAdmin) {
      setEditorTarget({ mode: 'create' })
    }
  }, [createScheduleTrigger, user.isAdmin])

  const [reminder, setReminder] = useState<ReminderConfig>(
    () =>
      swrCache.reminder?.config ?? {
        enabled: false,
        mode: 'daily',
        dailyTime: '08:30',
        minutesBefore: 30,
        lastSentAt: null,
      },
  )
  const [botReady, setBotReady] = useState(
    () => swrCache.reminder?.botReady ?? false,
  )
  const [savingReminder, setSavingReminder] = useState(false)
  const [testingReminder, setTestingReminder] = useState(false)

  const loadReminder = useCallback(async () => {
    if (!user.isAdmin) return
    try {
      const res = await api.getReminderSettings()
      swrCache.reminder = res
      setReminder(res.config)
      setBotReady(res.botReady)
    } catch {
      // ignore
    }
  }, [user.isAdmin])

  useEffect(() => {
    void loadReminder()
  }, [loadReminder])

  const allMemberIds = useMemo(() => {
    const ids: Array<number> = []
    for (const s of schedules) {
      for (const m of s.members) ids.push(m.userid)
    }
    return ids
  }, [schedules])
  useHydrateUsers(allMemberIds)

  const handleDeleteSchedule = async (s: ScheduleGroup) => {
    const ok = await confirmAction({
      title: t('deleteScheduleConfirmTitle'),
      content: t('deleteScheduleConfirmContent', { name: s.name }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.deleteSchedule(s.id)
      await showToast('success', t('scheduleDeletedToast'))
      await onRefresh()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '删除失败')
    }
  }

  const handleSaveReminder = async () => {
    setSavingReminder(true)
    try {
      const res = await api.saveReminderSettings({
        enabled: reminder.enabled,
        mode: reminder.mode,
        dailyTime: reminder.dailyTime,
        minutesBefore: reminder.minutesBefore,
      })
      swrCache.reminder = res
      setReminder(res.config)
      setBotReady(res.botReady)
      await showToast('success', t('reminderSavedToast'))
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '保存失败')
    } finally {
      setSavingReminder(false)
    }
  }

  const handleTestReminder = async () => {
    setTestingReminder(true)
    try {
      const res = await api.sendTestReminder()
      setBotReady(res.botReady)
      if (res.sent) {
        await showToast('success', t('testReminderSent'))
      } else {
        await showToast('info', t('testReminderStandalone'))
      }
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '发送失败')
    } finally {
      setTestingReminder(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* 1. 排班组列表 */}
      <section className="oc-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-primary-text" />
            <h2 className="text-sm font-semibold text-foreground">
              {t('tabSchedules')}
            </h2>
          </div>
          {user.isAdmin ? (
            <button
              type="button"
              onClick={() => setEditorTarget({ mode: 'create' })}
              className="oc-btn-primary !h-9 md:!h-8 !px-3.5 !text-xs whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('newScheduleBtn')}</span>
            </button>
          ) : (
            <span className="text-xs text-text-3">{t('adminOnlyHint')}</span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {schedules.map((s) => (
            <div
              key={s.id}
              className="rounded-xl bg-block-2 p-3.5 space-y-3"
              style={{ borderLeft: `3px solid ${s.color || '#84c56a'}` }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-foreground">
                      {s.name}
                    </h3>
                    <code className="rounded bg-fill px-1.5 py-0.5 text-[11px] text-text-2">
                      {s.slug}
                    </code>
                  </div>
                  {s.description ? (
                    <p className="mt-1 text-xs text-text-2">{s.description}</p>
                  ) : null}
                </div>
                {user.isAdmin ? (
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setEditorTarget({ mode: 'edit', schedule: s })
                      }
                      className="rounded-lg p-1.5 text-text-2 oc-hover-fill"
                      aria-label={t('edit')}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSchedule(s)}
                      className="rounded-lg p-1.5 text-danger-text oc-hover-fill"
                      aria-label={t('delete')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : null}
              </div>

              {/* 策略标签 */}
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-primary-soft px-2 py-0.5 font-medium text-primary-text">
                  {s.rotationType === 'weekly'
                    ? t('rotationWeekly')
                    : t('rotationDaily')}
                </span>
                <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-fill px-2 py-0.5 text-text-2">
                  {s.hasBackup ? t('backupEnabled') : t('backupDisabled')}
                </span>
                <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-fill px-2 py-0.5 text-text-2">
                  {s.skipWeekends ? t('skipWeekendsOn') : t('skipWeekendsOff')}
                </span>
              </div>

              {/* 班次模板 */}
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-text-3">
                  {t('shiftTemplatesTitle')}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {s.shifts.map((sh) => (
                    <span
                      key={sh.id}
                      className="rounded-lg bg-block px-2 py-1 text-xs text-foreground"
                    >
                      {sh.name}{' '}
                      <span className="text-text-3">
                        {sh.startTime}-{sh.endTime}
                      </span>
                    </span>
                  ))}
                </div>
              </div>

              {/* 轮值成员顺序 */}
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-text-3">
                  {t('rotationMembersTitle')} ({s.members.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {s.members.map((m, idx) => (
                    <UserChip
                      key={m.id}
                      userid={m.userid}
                      prefix={`${idx + 1}. `}
                      name={m.userName}
                      avatar={m.userAvatar}
                    />
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 2. 机器人值班提醒设置（仅管理员） */}
      {user.isAdmin ? (
        <section className="oc-card space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-primary-text" />
              <h2 className="text-sm font-semibold text-foreground">
                {t('reminderTitle')}
              </h2>
            </div>
            <span
              className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                botReady
                  ? 'bg-primary-soft text-primary-text'
                  : 'bg-fill text-text-3'
              }`}
            >
              {botReady ? t('botReady') : t('botPending')}
            </span>
          </div>
          <p className="text-xs text-text-2">{t('reminderDesc')}</p>

          <div className="flex items-center justify-between rounded-xl bg-block-2 px-3.5 py-2.5">
            <span className="text-sm font-medium text-foreground">
              {t('reminderEnable')}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={reminder.enabled}
              onClick={() =>
                setReminder((prev) => ({ ...prev, enabled: !prev.enabled }))
              }
              className="oc-switch"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-text-2">
                {t('reminderModeLabel')}
              </label>
              <AppSelect
                value={reminder.mode}
                options={[
                  { value: 'daily', label: t('reminderModeDaily') },
                  { value: 'before_shift', label: t('reminderModeBefore') },
                ]}
                onValueChange={(val) =>
                  setReminder((prev) => ({
                    ...prev,
                    mode: val as ReminderMode,
                  }))
                }
              />
            </div>

            {reminder.mode === 'daily' ? (
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-text-2">
                  {t('reminderDailyTime')}
                </label>
                <input
                  type="time"
                  className="oc-input"
                  value={reminder.dailyTime}
                  onChange={(e) =>
                    setReminder((prev) => ({
                      ...prev,
                      dailyTime: e.target.value,
                    }))
                  }
                />
              </div>
            ) : (
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-text-2">
                  {t('reminderMinutesBefore')}
                </label>
                <input
                  type="number"
                  min={5}
                  max={240}
                  className="oc-input"
                  value={reminder.minutesBefore}
                  onChange={(e) =>
                    setReminder((prev) => ({
                      ...prev,
                      minutesBefore: Number(e.target.value) || 30,
                    }))
                  }
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={handleTestReminder}
              disabled={testingReminder}
              className="oc-btn-secondary"
            >
              <Send className="h-3.5 w-3.5" />
              <span>
                {testingReminder ? t('sendingTest') : t('sendTestReminder')}
              </span>
            </button>
            <button
              type="button"
              onClick={handleSaveReminder}
              disabled={savingReminder}
              className="oc-btn-primary"
            >
              {savingReminder ? t('saving') : t('save')}
            </button>
          </div>
        </section>
      ) : null}

      {/* 3. 生态开放查询接口说明 */}
      <section className="oc-card space-y-2">
        <div className="flex items-center gap-2">
          <Code2 className="h-4 w-4 text-primary-text" />
          <h2 className="text-sm font-semibold text-foreground">
            {t('apiHintTitle')}
          </h2>
        </div>
        <p className="text-xs text-text-2">{t('apiHintDesc')}</p>
        <div className="overflow-x-auto rounded-xl bg-block-2 px-3 py-2">
          <code className="text-xs text-primary-text">
            GET /apps/oncall/api/current-oncall?schedule=
            {schedules[0]?.slug || 'ops-oncall'}
          </code>
        </div>
      </section>

      <AnimatedModal
        open={Boolean(editorTarget)}
        onClose={() => setEditorTarget(null)}
        variant="drawer"
        maxWidthClass="max-w-lg"
      >
        {activeEditorTarget ? (
          <ScheduleEditorContent
            key={
              activeEditorTarget.mode === 'edit'
                ? activeEditorTarget.schedule.id
                : 'create'
            }
            initial={
              activeEditorTarget.mode === 'edit'
                ? activeEditorTarget.schedule
                : undefined
            }
            onClose={() => setEditorTarget(null)}
            onSaved={async () => {
              setEditorTarget(null)
              await onRefresh()
            }}
          />
        ) : null}
      </AnimatedModal>
    </div>
  )
}

function ScheduleEditorContent({
  initial,
  onClose,
  onSaved,
}: {
  initial?: ScheduleGroup
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const { t } = useLocale()
  const [name, setName] = useState(initial?.name ?? '')
  const [slug, setSlug] = useState(initial?.slug ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [color, setColor] = useState(initial?.color ?? '#84c56a')
  const [rotationType, setRotationType] = useState<RotationType>(
    initial?.rotationType ?? 'weekly',
  )
  const [hasBackup, setHasBackup] = useState(initial?.hasBackup ?? true)
  const [skipWeekends, setSkipWeekends] = useState(
    initial?.skipWeekends ?? false,
  )
  const [shifts, setShifts] = useState<
    Array<{ id?: string; name: string; startTime: string; endTime: string }>
  >(
    initial?.shifts.length
      ? initial.shifts.map((s) => ({
          id: s.id,
          name: s.name,
          startTime: s.startTime,
          endTime: s.endTime,
        }))
      : [{ name: '全天值守', startTime: '00:00', endTime: '24:00' }],
  )
  const [members, setMembers] = useState<
    Array<{ userid: number; userName: string; userAvatar: string }>
  >(
    initial?.members.map((m) => ({
      userid: m.userid,
      userName: m.userName,
      userAvatar: m.userAvatar,
    })) ?? [],
  )
  const [saving, setSaving] = useState(false)

  useHydrateUsers(members.map((m) => m.userid))

  const handlePickMembers = async () => {
    const picked = await pickDooTaskUsers(members.map((m) => m.userid))
    if (picked) {
      seedUserProfiles(
        picked.map((p) => ({
          userid: p.userid,
          nickname: p.userName,
          avatar: p.userAvatar,
        })),
      )
      // Preserve existing order for already-selected users, append new ones
      const existingById = new Map(members.map((m) => [m.userid, m]))
      const pickedById = new Map(picked.map((p) => [p.userid, p]))
      const next: Array<{
        userid: number
        userName: string
        userAvatar: string
      }> = []
      for (const m of members) {
        const refreshed = pickedById.get(m.userid)
        if (refreshed) next.push(refreshed)
      }
      for (const p of picked) {
        if (!existingById.has(p.userid)) next.push(p)
      }
      setMembers(next)
    }
  }

  const moveMember = (index: number, delta: -1 | 1) => {
    const target = index + delta
    if (target < 0 || target >= members.length) return
    setMembers((prev) => {
      const arr = [...prev]
      const tmp = arr[index]
      arr[index] = arr[target]
      arr[target] = tmp
      return arr
    })
  }

  const handleSave = async () => {
    if (!name.trim()) {
      await showToast('warning', '请填写排班组名称')
      return
    }
    const validShifts = shifts.filter((s) => s.name.trim())
    if (validShifts.length === 0) {
      await showToast('warning', '至少需要配置一个班次模板')
      return
    }
    setSaving(true)
    const hydratedMembers = members.map((m) => {
      const cached = getCachedUserProfile(m.userid)
      return {
        userid: m.userid,
        userName: cached?.nickname || m.userName,
        userAvatar: cached?.avatar || m.userAvatar,
      }
    })
    try {
      if (initial) {
        await api.updateSchedule(initial.id, {
          slug: slug.trim() || undefined,
          name: name.trim(),
          description,
          color,
          rotationType,
          hasBackup,
          skipWeekends,
          shifts: validShifts,
          members: hydratedMembers,
        })
      } else {
        await api.createSchedule({
          slug: slug.trim() || undefined,
          name: name.trim(),
          description,
          color,
          rotationType,
          hasBackup,
          skipWeekends,
          shifts: validShifts,
          members: hydratedMembers,
        })
      }
      await showToast('success', t('scheduleSavedToast'))
      await onSaved()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
        <div className="oc-drawer-header border-b border-separator">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-2 oc-hover-fill"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h3 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-foreground">
            {initial ? t('edit') : t('newScheduleBtn')}
          </h3>
        </div>

        <div className="flex min-h-0 flex-1 flex-col space-y-3 overflow-y-auto px-4 py-4 md:px-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-text-2">
                {t('scheduleNameLabel')}
              </label>
              <input
                className="oc-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="如：线上运维 On-Call"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-2">
                {t('scheduleSlugLabel')}
              </label>
              <input
                className="oc-input"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="如：ops-oncall"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-text-2">
              {t('scheduleDescLabel')}
            </label>
            <input
              className="oc-input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="排班职责范围说明（选填）"
            />
          </div>

          {/* 颜色与轮转选项 */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-text-2">
                {t('scheduleColorLabel')}
              </label>
              <div className="flex items-center gap-2 pt-1">
                {COLOR_PRESETS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`h-6 w-6 rounded-full transition-transform ${
                      color === c
                        ? 'scale-110 ring-2 ring-foreground ring-offset-2 ring-offset-[var(--block)]'
                        : ''
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={c}
                  />
                ))}
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-text-2">
                轮转周期
              </label>
              <AppSelect
                value={rotationType}
                options={[
                  { value: 'weekly', label: t('rotationWeekly') },
                  { value: 'daily', label: t('rotationDaily') },
                ]}
                onValueChange={(val) => setRotationType(val as RotationType)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="flex items-center justify-between rounded-xl bg-block-2 px-3 py-2">
              <span className="text-xs font-medium text-foreground">
                {t('backupEnabled')}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={hasBackup}
                onClick={() => setHasBackup((v) => !v)}
                className="oc-switch"
              />
            </div>
            <div className="flex items-center justify-between rounded-xl bg-block-2 px-3 py-2">
              <span className="text-xs font-medium text-foreground">
                {t('skipWeekendsOn')}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={skipWeekends}
                onClick={() => setSkipWeekends((v) => !v)}
                className="oc-switch"
              />
            </div>
          </div>

          {/* 班次模板 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-text-2">
                {t('shiftTemplatesTitle')}
              </label>
              <button
                type="button"
                onClick={() =>
                  setShifts((prev) => [
                    ...prev,
                    { name: '新班次', startTime: '09:00', endTime: '18:00' },
                  ])
                }
                className="oc-btn-secondary !h-9 md:!h-8 !px-3 !text-xs whitespace-nowrap shrink-0"
              >
                <Plus className="h-3 w-3" />
                <span>{t('addShiftTemplate')}</span>
              </button>
            </div>
            <div className="space-y-2">
              {shifts.map((sh, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-12 items-center gap-1.5 rounded-xl bg-block-2 p-2"
                >
                  <input
                    className="oc-input col-span-5"
                    value={sh.name}
                    onChange={(e) =>
                      setShifts((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, name: e.target.value } : x,
                        ),
                      )
                    }
                    placeholder="班次名"
                  />
                  <input
                    className="oc-input col-span-3"
                    value={sh.startTime}
                    onChange={(e) =>
                      setShifts((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, startTime: e.target.value } : x,
                        ),
                      )
                    }
                    placeholder="00:00"
                  />
                  <input
                    className="oc-input col-span-3"
                    value={sh.endTime}
                    onChange={(e) =>
                      setShifts((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, endTime: e.target.value } : x,
                        ),
                      )
                    }
                    placeholder="24:00"
                  />
                  <button
                    type="button"
                    disabled={shifts.length <= 1}
                    onClick={() =>
                      setShifts((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="col-span-1 flex justify-center text-text-3 disabled:opacity-30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* 轮值成员顺序 */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-text-2">
                {t('rotationMembersTitle')} ({members.length})
              </label>
              <button
                type="button"
                onClick={() => void handlePickMembers()}
                className="oc-btn-secondary !h-9 md:!h-8 !px-3 !text-xs whitespace-nowrap shrink-0"
              >
                <UserPlus className="h-3.5 w-3.5 shrink-0" />
                <span>{t('selectMembersBtn')}</span>
              </button>
            </div>
            <div className="space-y-1.5">
              {members.map((m, idx) => (
                <RotationMemberRow
                  key={m.userid}
                  index={idx}
                  total={members.length}
                  member={m}
                  onMoveUp={() => moveMember(idx, -1)}
                  onMoveDown={() => moveMember(idx, 1)}
                  onRemove={() =>
                    setMembers((prev) =>
                      prev.filter((x) => x.userid !== m.userid),
                    )
                  }
                />
              ))}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 justify-end gap-2 border-t border-separator px-4 py-3 md:px-5">
          <button type="button" onClick={onClose} className="oc-btn-secondary">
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
    </>
  )
}

function RotationMemberRow({
  index,
  total,
  member,
  onMoveUp,
  onMoveDown,
  onRemove,
}: {
  index: number
  total: number
  member: { userid: number; userName: string; userAvatar: string }
  onMoveUp: () => void
  onMoveDown: () => void
  onRemove: () => void
}) {
  const cached = useUserProfile(member.userid)
  const displayName = cached?.nickname || member.userName
  const displayAvatar = cached?.avatar || member.userAvatar

  return (
    <div className="flex min-h-10 md:min-h-8 items-center justify-between gap-2 rounded-[10px] md:rounded-lg bg-block-2 px-3 py-1">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <span className="w-5 shrink-0 text-xs tabular-nums text-text-3">
          #{index + 1}
        </span>
        <UserAvatar
          userid={member.userid}
          name={displayName}
          avatar={displayAvatar}
          size="xs"
        />
        <span className="truncate text-[14px] md:text-[13px] font-medium text-foreground">
          {displayName}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          disabled={index === 0}
          onClick={onMoveUp}
          className="rounded-md p-1 text-text-2 oc-hover-fill disabled:opacity-30"
        >
          <ArrowUp className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={index === total - 1}
          onClick={onMoveDown}
          className="rounded-md p-1 text-text-2 oc-hover-fill disabled:opacity-30"
        >
          <ArrowDown className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onRemove}
          className="rounded-md p-1 text-danger-text oc-hover-fill"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
}
