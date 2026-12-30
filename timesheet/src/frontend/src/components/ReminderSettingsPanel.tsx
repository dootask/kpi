import { useCallback, useEffect, useState } from 'react'
import {
  Bell,
  CalendarDays,
  CheckCircle2,
  Loader2,
  Plus,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/common'
import { api } from '@/lib/api'
import { todayYmd } from '@/lib/dates'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { swrCache } from '@/lib/swr-cache'
import type {
  CalendarOverrideKind,
  ReminderConfig,
  WorkCalendarOverride,
} from '@/lib/types'

export function ReminderSettingsPanel() {
  const { t } = useLocale()
  const [loading, setLoading] = useState(() => !swrCache.reminder)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [botReady, setBotReady] = useState(
    () => swrCache.reminder?.botReady ?? false,
  )
  const [config, setConfig] = useState<ReminderConfig>(
    () =>
      swrCache.reminder?.config ?? {
        enabled: false,
        dayOfWeek: 5,
        time: '17:00',
        minHours: 32,
        lastSentWeek: null,
        lastSentAt: null,
      },
  )

  const [calYear, setCalYear] = useState<number>(2026)
  const [calItems, setCalItems] = useState<Array<WorkCalendarOverride>>(
    () => swrCache.calendar.get(2026) ?? [],
  )
  const [calLoading, setCalLoading] = useState(
    () => !swrCache.calendar.has(2026),
  )
  const [calBusy, setCalBusy] = useState(false)
  const [newDate, setNewDate] = useState<string>(() => todayYmd())
  const [newKind, setNewKind] = useState<CalendarOverrideKind>('holiday')
  const [newName, setNewName] = useState('')

  useEffect(() => {
    let cancelled = false
    if (!swrCache.reminder) setLoading(true)
    api
      .getReminderSettings()
      .then((res) => {
        if (!cancelled) {
          swrCache.reminder = res
          setConfig(res.config)
          setBotReady(res.botReady)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          void showToast('error', err instanceof Error ? err.message : '加载失败')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const loadCalendar = useCallback(async (year: number) => {
    const cached = swrCache.calendar.get(year)
    if (cached) {
      setCalItems(cached)
      setCalLoading(false)
    } else {
      setCalLoading(true)
    }
    try {
      const res = await api.listCalendar(year)
      swrCache.calendar.set(year, res.items)
      setCalItems(res.items)
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '加载日历失败')
    } finally {
      setCalLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadCalendar(calYear)
  }, [calYear, loadCalendar])

  async function handleSave() {
    setSaving(true)
    try {
      const res = await api.saveReminderSettings({
        enabled: config.enabled,
        dayOfWeek: config.dayOfWeek,
        time: config.time,
        minHours: config.minHours,
      })
      swrCache.reminder = res
      setConfig(res.config)
      setBotReady(res.botReady)
      await showToast('success', t('saved'))
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  async function handleTest() {
    setTesting(true)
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
      setTesting(false)
    }
  }

  async function handleAddCalendar() {
    if (!newDate) return
    setCalBusy(true)
    try {
      await api.saveCalendarOverride({
        date: newDate,
        kind: newKind,
        name: newName.trim(),
        hours: newKind === 'workday' ? 8 : 0,
      })
      setNewName('')
      const y = Number.parseInt(newDate.slice(0, 4), 10)
      if (Number.isInteger(y) && y !== calYear) {
        setCalYear(y)
      } else {
        void loadCalendar(calYear)
      }
      await showToast('success', t('calendarSavedToast'))
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '保存失败')
    } finally {
      setCalBusy(false)
    }
  }

  async function handleDeleteCalendar(item: WorkCalendarOverride) {
    const ok = await confirmAction({
      title: t('calendarDeleteConfirmTitle'),
      content: t('calendarDeleteConfirmContent', {
        date: item.date,
        name: item.name || item.kind,
      }),
      okType: 'danger',
    })
    if (!ok) return
    setCalBusy(true)
    try {
      await api.deleteCalendarOverride(item.date)
      await showToast('success', t('calendarDeletedToast'))
      void loadCalendar(calYear)
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '删除失败')
    } finally {
      setCalBusy(false)
    }
  }

  async function handleImportPreset2026() {
    const ok = await confirmAction({
      title: t('calendarImportConfirmTitle'),
      content: t('calendarImportConfirmContent'),
    })
    if (!ok) return
    setCalBusy(true)
    try {
      const res = await api.importPreset2026Calendar()
      swrCache.calendar.set(2026, res.items)
      setCalYear(2026)
      setCalItems(res.items)
      if (res.inserted > 0) {
        await showToast('success', t('calendarImportSuccess', { n: res.inserted }))
      } else {
        await showToast('info', t('calendarImportNoop'))
      }
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '导入失败')
    } finally {
      setCalBusy(false)
    }
  }

  const weekdayOptions = [1, 2, 3, 4, 5, 6, 7].map((d) => ({
    value: String(d),
    label: t(`weekday${d}`),
  }))

  const yearOptions = [2025, 2026, 2027].map((y) => ({
    value: String(y),
    label: `${y}`,
  }))

  const kindOptions = [
    { value: 'holiday', label: t('calendarKindHoliday') },
    { value: 'workday', label: t('calendarKindWorkday') },
  ]

  if (loading) {
    return <div className="ts-card h-56 animate-pulse" />
  }

  return (
    <div className="space-y-3">
      <div className="ts-card space-y-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-base font-semibold text-foreground">
              <Bell className="h-4 w-4 text-primary-text" />
              <span>{t('reminderTitle')}</span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-text-2">
              {t('reminderDesc')}
            </p>
          </div>

          <span
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
              botReady
                ? 'bg-primary-soft text-primary-text'
                : 'bg-fill text-text-2'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>{botReady ? t('botReady') : t('botPending')}</span>
          </span>
        </div>

        <div className="flex items-center justify-between rounded-xl bg-fill p-3.5">
          <span className="text-sm font-medium text-foreground">
            {t('reminderEnable')}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={config.enabled}
            onClick={() =>
              setConfig((prev) => ({ ...prev, enabled: !prev.enabled }))
            }
            className="ts-switch"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-text-2">
              {t('reminderDayLabel')}
            </label>
            <AppSelect
              value={String(config.dayOfWeek)}
              onValueChange={(v) =>
                setConfig((prev) => ({ ...prev, dayOfWeek: Number(v) || 5 }))
              }
              options={weekdayOptions}
            />
          </div>

          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-text-2">
              {t('reminderTimeLabel')}
            </label>
            <input
              type="time"
              value={config.time}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  time: e.target.value || '17:00',
                }))
              }
              className="ts-input"
            />
          </div>

          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-text-2">
              {t('reminderMinHoursLabel')}
            </label>
            <input
              type="number"
              min="0"
              max="168"
              step="1"
              value={config.minHours}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  minHours: Number.parseFloat(e.target.value) || 0,
                }))
              }
              className="ts-input"
            />
            <p className="mt-1 text-[11px] text-text-3">
              {t('reminderMinHoursHint')}
            </p>
          </div>
        </div>

        {config.lastSentAt ? (
          <div className="text-xs text-text-3">
            {t('lastSentLabel', {
              time: config.lastSentAt.slice(0, 16).replace('T', ' '),
            })}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={testing}
            onClick={() => void handleTest()}
            className="ts-btn-secondary h-10 px-4 text-sm whitespace-nowrap shrink-0 md:h-8 md:text-[13px]"
          >
            {testing ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{testing ? t('sendingTest') : t('sendTestReminder')}</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="ts-btn-primary h-10 min-w-[84px] px-4 text-sm whitespace-nowrap shrink-0 md:h-8 md:text-[13px]"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              t('save')
            )}
          </button>
        </div>
      </div>

      <div className="ts-card space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-base font-semibold text-foreground">
              <CalendarDays className="h-4 w-4 text-primary-text" />
              <span>{t('calendarTitle')}</span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-text-2">
              {t('calendarDesc')}
            </p>
          </div>

          <div className="flex flex-wrap shrink-0 items-center gap-2">
            <div className="min-w-[104px] shrink-0">
              <AppSelect
                value={String(calYear)}
                onValueChange={(v) => setCalYear(Number(v) || 2026)}
                options={yearOptions}
                className="h-10 md:h-8"
              />
            </div>
            <button
              type="button"
              disabled={calBusy}
              onClick={() => void handleImportPreset2026()}
              className="ts-btn-secondary h-10 whitespace-nowrap shrink-0 md:h-8"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary-text" />
              <span>{t('calendarImport2026')}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 rounded-xl bg-fill p-3 md:grid-cols-12 md:items-end">
          <div className="min-w-0 md:col-span-3">
            <label className="mb-1 block text-xs text-text-3">
              {t('calendarDateLabel')}
            </label>
            <input
              type="date"
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
              className="ts-input bg-block"
            />
          </div>
          <div className="min-w-0 md:col-span-4">
            <label className="mb-1 block text-xs text-text-3">
              {t('calendarKindLabel')}
            </label>
            <AppSelect
              value={newKind}
              onValueChange={(v) =>
                setNewKind(v === 'workday' ? 'workday' : 'holiday')
              }
              options={kindOptions}
              className="bg-block"
            />
          </div>
          <div className="min-w-0 md:col-span-3">
            <label className="mb-1 block text-xs text-text-3">
              {t('calendarNameLabel')}
            </label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={t('calendarNamePlaceholder')}
              className="ts-input bg-block"
            />
          </div>
          <div className="min-w-0 md:col-span-2">
            <button
              type="button"
              disabled={calBusy || !newDate}
              onClick={() => void handleAddCalendar()}
              className="ts-btn-primary h-10 w-full px-4 text-sm whitespace-nowrap md:h-8 md:text-[13px]"
            >
              {calBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('calendarAddBtn')}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {calLoading ? (
          <div className="h-16 animate-pulse rounded-xl bg-fill" />
        ) : calItems.length === 0 ? (
          <div className="rounded-xl bg-fill py-6 text-center text-xs text-text-3">
            {t('calendarEmpty')}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {calItems.map((item) => (
              <div
                key={item.date}
                className="flex items-center justify-between gap-2 rounded-xl bg-block-2 px-3 py-2 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[11px] font-semibold ${
                      item.kind === 'holiday'
                        ? 'bg-warning-soft text-warning-text'
                        : 'bg-info-soft text-info-text'
                    }`}
                  >
                    {item.kind === 'holiday'
                      ? t('holidayShort')
                      : t('workdayShort')}
                  </span>
                  <div className="min-w-0">
                    <div className="font-mono font-medium text-foreground">
                      {item.date}
                    </div>
                    <div className="truncate text-[11px] text-text-3">
                      {item.name} · {item.hours}h
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={calBusy}
                  onClick={() => void handleDeleteCalendar(item)}
                  aria-label={t('delete')}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-text-3 transition-colors hover:bg-danger-soft hover:text-danger-text"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
