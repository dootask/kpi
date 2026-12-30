import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  Bookmark,
  CalendarClock,
  Download,
  FileSpreadsheet,
  MessageSquare,
  Plus,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { UserAvatarChip } from '#/components/UserAvatarChip'
import { AppSelect } from '#/components/ui/AppSelect'
import {
  createWeeklyScheduleApi,
  deleteSavedViewApi,
  deleteWeeklyScheduleApi,
  fetchWeeklySchedules,
  sendTestWeeklyReportApi,
  updateWeeklyScheduleApi,
} from '#/lib/api'
import { useBackLayer } from '#/lib/back-intercept'
import {
  confirmAction,
  pickDooTaskGroups,
  pickDooTaskUsers,
  showToast,
} from '#/lib/dootask'
import { holdDrawerCapsule } from '#/lib/host-layout'
import { useLocale } from '#/lib/i18n'
import type {
  ProjectRecord,
  SavedViewRecord,
  WeeklyReportSchedule,
} from '#/lib/types'
import { useAnimatedPresence } from '#/lib/use-animated-presence'

export interface ReportsViewProps {
  views: Array<SavedViewRecord>
  availableProjects: Array<ProjectRecord>
  exporting: boolean
  onOpenSaveView: () => void
  onApplyView: (view: SavedViewRecord) => void
  onViewsChanged: () => void
  onExportExcel: () => void
}

function WeeklyScheduleModal({
  open,
  availableProjects,
  onClose,
  onCreated,
}: {
  open: boolean
  availableProjects: Array<ProjectRecord>
  onClose: () => void
  onCreated: () => void
}) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)

  const [name, setName] = useState('')
  const [dayOfWeek, setDayOfWeek] = useState('5')
  const [sendTime, setSendTime] = useState('17:00')
  const [targetDialogIds, setTargetDialogIds] = useState<Array<number>>([])
  const [targetUserIds, setTargetUserIds] = useState<Array<number>>([])
  const [selectedProjectIds, setSelectedProjectIds] = useState<Array<number>>(
    [],
  )
  const [includeOverload, setIncludeOverload] = useState(true)
  const [includeRisks, setIncludeRisks] = useState(true)
  const [saving, setSaving] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (open) {
      setName('')
      setDayOfWeek('5')
      setSendTime('17:00')
      setTargetDialogIds([])
      setTargetUserIds([])
      setSelectedProjectIds([])
      setIncludeOverload(true)
      setIncludeRisks(true)
    }
  }, [open])

  if (!rendered) return null

  async function handlePickGroups() {
    const res = await pickDooTaskGroups({
      selected: targetDialogIds,
      title: t('pickGroupsBtn'),
    })
    if (res.status === 'picked') {
      setTargetDialogIds(res.groupIds)
    } else if (res.status === 'unsupported') {
      await showToast('info', t('authRequiredTitle'))
    }
  }

  async function handlePickUsers() {
    const res = await pickDooTaskUsers({
      selected: targetUserIds,
      title: t('pickUsersBtn'),
    })
    if (res) {
      setTargetUserIds(res.map((u) => u.userid))
    }
  }

  function toggleProject(pid: number) {
    setSelectedProjectIds((prev) =>
      prev.includes(pid) ? prev.filter((id) => id !== pid) : [...prev, pid],
    )
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    try {
      await createWeeklyScheduleApi({
        name: name.trim(),
        enabled: true,
        dayOfWeek: Number(dayOfWeek),
        sendTime,
        targetDialogIds,
        targetUserIds,
        projectIds: selectedProjectIds,
        includeOverload,
        includeRisks,
      })
      await showToast('success', t('savedToast'))
      onCreated()
      onClose()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      data-state={state}
    >
      <div
        className="bi-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <aside
        className="bi-drawer-panel relative z-10 flex h-full w-full max-w-lg flex-col bg-[var(--block)]"
        data-state={state}
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="bi-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)]"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h3 className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-[15px] font-semibold text-[var(--text)]">
            <CalendarClock className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
            <span className="truncate">{t('newScheduleBtn')}</span>
          </h3>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('scheduleNameLabel')}
            </label>
            <input
              type="text"
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('scheduleNamePlaceholder')}
              className="bi-input"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('scheduleDayLabel')}
              </label>
              <AppSelect
                value={dayOfWeek}
                onValueChange={setDayOfWeek}
                options={[1, 2, 3, 4, 5, 6, 7].map((d) => ({
                  value: String(d),
                  label: t(`day_${d}`),
                }))}
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('scheduleTimeLabel')}
              </label>
              <input
                type="time"
                value={sendTime}
                onChange={(e) => setSendTime(e.target.value)}
                className="bi-input"
                required
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('scheduleGroupsLabel')}
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handlePickGroups()}
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
              >
                <MessageSquare className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                {t('pickGroupsBtn')}
                {targetDialogIds.length > 0 && ` (${targetDialogIds.length})`}
              </button>
              <button
                type="button"
                onClick={() => void handlePickUsers()}
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
              >
                <Users className="h-3.5 w-3.5 text-[var(--info-text)]" />
                {t('pickUsersBtn')}
                {targetUserIds.length > 0 && ` (${targetUserIds.length})`}
              </button>
            </div>
            {(targetDialogIds.length > 0 || targetUserIds.length > 0) && (
              <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                {targetDialogIds.map((gid) => (
                  <span
                    key={`g-${gid}`}
                    className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[var(--primary-text)]"
                  >
                    群聊 #{gid}
                  </span>
                ))}
                {targetUserIds.map((uid) => (
                  <span
                    key={`u-${uid}`}
                    className="inline-flex items-center gap-1 rounded-full bg-[var(--info-soft)] py-0.5 pl-1 pr-2 text-[var(--info-text)]"
                  >
                    <UserAvatarChip userid={uid} size="sm" clickable={false} />
                  </span>
                ))}
              </div>
            )}
          </div>

          {availableProjects.length > 0 && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('scheduleProjectsLabel')}
              </label>
              <p className="mb-2 text-[11px] text-[var(--text-3)]">
                {t('scheduleAllProjectsHint')}
              </p>
              <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto rounded-xl bg-[var(--block-2)] p-2">
                {availableProjects.map((p) => {
                  const active = selectedProjectIds.includes(p.projectId)
                  return (
                    <button
                      key={p.projectId}
                      type="button"
                      onClick={() => toggleProject(p.projectId)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'bg-[var(--block)] text-[var(--text-2)] hover:text-[var(--text)]'
                      }`}
                    >
                      {p.name}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div className="space-y-2 pt-1">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-2)] select-none">
              <input
                type="checkbox"
                checked={includeOverload}
                onChange={(e) => setIncludeOverload(e.target.checked)}
                className="h-4 w-4 rounded accent-[var(--brand)]"
              />
              {t('includeOverloadLabel')}
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-2)] select-none">
              <input
                type="checkbox"
                checked={includeRisks}
                onChange={(e) => setIncludeRisks(e.target.checked)}
                className="h-4 w-4 rounded accent-[var(--brand)]"
              />
              {t('includeRisksLabel')}
            </label>
          </div>
        </div>

        <div className="bi-safe-bottom flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 md:px-5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            disabled={saving || !name.trim()}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-primary px-4 text-xs font-medium text-primary-foreground transition bi-hover-primary disabled:opacity-60"
          >
            {saving ? t('saving') : t('save')}
          </button>
        </div>
        </form>
      </aside>
    </div>
  )
}

export function ReportsView({
  views,
  availableProjects,
  exporting,
  onOpenSaveView,
  onApplyView,
  onViewsChanged,
  onExportExcel,
}: ReportsViewProps) {
  const { t } = useLocale()
  const [schedules, setSchedules] = useState<Array<WeeklyReportSchedule>>([])
  const [createScheduleOpen, setCreateScheduleOpen] = useState(false)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [previewMd, setPreviewMd] = useState<string | null>(null)

  async function loadSchedules() {
    try {
      const res = await fetchWeeklySchedules()
      setSchedules(res.items ?? [])
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void loadSchedules()
  }, [])

  async function handleDeleteView(v: SavedViewRecord) {
    const ok = await confirmAction({
      title: t('delete'),
      content: t('confirmDeleteView', { name: v.name }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteSavedViewApi(v.id)
      await showToast('success', t('deletedToast'))
      onViewsChanged()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '删除失败')
    }
  }

  async function handleToggleSchedule(s: WeeklyReportSchedule) {
    try {
      await updateWeeklyScheduleApi(s.id, { enabled: !s.enabled })
      void loadSchedules()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '更新失败')
    }
  }

  async function handleDeleteSchedule(s: WeeklyReportSchedule) {
    const ok = await confirmAction({
      title: t('delete'),
      content: t('confirmDeleteSchedule', { name: s.name }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteWeeklyScheduleApi(s.id)
      await showToast('success', t('deletedToast'))
      void loadSchedules()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '删除失败')
    }
  }

  async function handleSendTest(s: WeeklyReportSchedule) {
    setTestingId(s.id)
    try {
      const res = await sendTestWeeklyReportApi(s.id)
      setPreviewMd(res.preview)
      if (res.ok) {
        await showToast(
          'success',
          t('testSentToast', { g: res.sentGroups, u: res.sentUsers }),
        )
      } else {
        await showToast('info', t('testPreviewOnlyToast'))
      }
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '发送失败')
    } finally {
      setTestingId(null)
    }
  }

  return (
    <div className="space-y-4">
      {/* 1. Multi-sheet Excel Export Card */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[var(--block)] p-4">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
            <FileSpreadsheet className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-[var(--text)]">
              {t('exportSectionTitle')}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-3)]">
              {t('exportSectionSub')}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={exporting}
          onClick={onExportExcel}
          className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground transition bi-hover-primary disabled:opacity-60"
        >
          <Download className="h-3.5 w-3.5" />
          {exporting ? t('exporting') : t('exportXlsx')}
        </button>
      </section>

      {/* 2. Saved Custom Report Views */}
      <section className="rounded-2xl bg-[var(--block)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
              <Bookmark className="h-4 w-4 text-[var(--primary-text)]" />
              {t('savedViewsTitle')}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-3)]">
              {t('savedViewsSub')}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenSaveView}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
          >
            <Plus className="h-3.5 w-3.5" />
            {t('newViewBtn')}
          </button>
        </div>

        {views.length === 0 ? (
          <div className="mt-4 rounded-xl bg-[var(--block-2)] py-8 text-center text-xs text-[var(--text-3)]">
            {t('noData')}
          </div>
        ) : (
          <div className="mt-3.5 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {views.map((v) => (
              <div
                key={v.id}
                className="flex flex-col justify-between rounded-xl border border-[var(--separator)] bg-[var(--block-2)] p-3.5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[13px] font-semibold text-[var(--text)]">
                      {v.name}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium whitespace-nowrap shrink-0 ${
                        v.isShared
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'bg-[var(--fill)] text-[var(--text-3)]'
                      }`}
                    >
                      {v.isShared ? t('sharedBadge') : t('personalBadge')}
                    </span>
                  </div>
                  {v.description && (
                    <p className="mt-1 line-clamp-2 text-xs text-[var(--text-3)]">
                      {v.description}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-[var(--text-2)]">
                    <span className="rounded bg-[var(--block)] px-2 py-0.5">
                      {v.projectIds.length > 0
                        ? t('projectsSelected', { n: v.projectIds.length })
                        : t('allProjects')}
                    </span>
                    <span className="rounded bg-[var(--block)] px-2 py-0.5">
                      {v.dateRangePreset === 'custom'
                        ? `${v.startDate} ~ ${v.endDate}`
                        : v.dateRangePreset.toUpperCase()}
                    </span>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-[var(--separator)] pt-2.5">
                  <button
                    type="button"
                    onClick={() => onApplyView(v)}
                    className="inline-flex h-7 items-center rounded-full bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                  >
                    {t('applyView')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteView(v)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                    aria-label={t('delete')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Scheduled Weekly Management Reports */}
      <section className="rounded-2xl bg-[var(--block)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
              <CalendarClock className="h-4 w-4 text-[var(--info-text)]" />
              {t('weeklyReportsTitle')}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-3)]">
              {t('weeklyReportsSub')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCreateScheduleOpen(true)}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground transition bi-hover-primary"
          >
            <Plus className="h-3.5 w-3.5" />
            {t('newScheduleBtn')}
          </button>
        </div>

        {schedules.length === 0 ? (
          <div className="mt-4 rounded-xl bg-[var(--block-2)] py-8 text-center text-xs text-[var(--text-3)]">
            {t('noData')}
          </div>
        ) : (
          <div className="mt-3.5 space-y-2.5">
            {schedules.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--separator)] bg-[var(--block-2)] p-3.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[13px] font-semibold text-[var(--text)]">
                      {s.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleToggleSchedule(s)}
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        s.enabled
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'bg-[var(--fill)] text-[var(--text-3)]'
                      }`}
                    >
                      {s.enabled ? t('enabledLabel') : t('disabledLabel')}
                    </button>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2.5 text-[11px] text-[var(--text-3)]">
                    <span className="font-medium text-[var(--text-2)]">
                      {t(`day_${s.dayOfWeek}`)} {s.sendTime}
                    </span>
                    <span>
                      群聊 {s.targetDialogIds.length} · 成员{' '}
                      {s.targetUserIds.length}
                    </span>
                    <span>
                      {t('lastSentLabel')}：
                      {s.lastSentWeek ? s.lastSentWeek : t('neverSent')}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={testingId === s.id}
                    onClick={() => void handleSendTest(s)}
                    className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--primary-soft)] hover:text-[var(--primary-text)] disabled:opacity-60"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {testingId === s.id ? t('sending') : t('sendTestNow')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteSchedule(s)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                    aria-label={t('delete')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {previewMd && (
          <div className="mt-3.5 rounded-xl border border-[var(--separator)] bg-[var(--block-2)] p-3.5">
            <div className="mb-2 flex items-center justify-between text-xs font-semibold text-[var(--text-2)]">
              <span>Markdown Preview</span>
              <button
                type="button"
                onClick={() => setPreviewMd(null)}
                className="text-[var(--text-3)] hover:text-[var(--text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-[var(--text)]">
              {previewMd}
            </pre>
          </div>
        )}
      </section>

      <WeeklyScheduleModal
        open={createScheduleOpen}
        availableProjects={availableProjects}
        onClose={() => setCreateScheduleOpen(false)}
        onCreated={() => void loadSchedules()}
      />
    </div>
  )
}
