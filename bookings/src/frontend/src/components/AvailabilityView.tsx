import { useCallback, useEffect, useState } from 'react'
import { CalendarOff, Clock, Plus, RotateCcw, Save, Trash2 } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { bookingsApi } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import {
  DEFAULT_TIMEZONE,
  SUPPORTED_TIMEZONES,
  defaultWeeklyHours,
} from '@/lib/slots'
import type { AvailabilityException, WeeklyHours } from '@/lib/types'

const WEEKDAYS = [
  { key: '1', label: '周一' },
  { key: '2', label: '周二' },
  { key: '3', label: '周三' },
  { key: '4', label: '周四' },
  { key: '5', label: '周五' },
  { key: '6', label: '周六' },
  { key: '0', label: '周日' },
]

const TIME_OPTIONS = Array.from({ length: 48 }, (_, i) => {
  const h = String(Math.floor(i / 2)).padStart(2, '0')
  const m = i % 2 === 0 ? '00' : '30'
  const val = `${h}:${m}`
  return { value: val, label: val }
})

let cachedAvailability: {
  timezone: string
  weeklyHours: WeeklyHours
  exceptions: Array<AvailabilityException>
} | null = null

export function AvailabilityView() {
  const [loading, setLoading] = useState(!cachedAvailability)
  const [saving, setSaving] = useState(false)
  const [timezone, setTimezone] = useState(
    () => cachedAvailability?.timezone || DEFAULT_TIMEZONE,
  )
  const [weeklyHours, setWeeklyHours] = useState<WeeklyHours>(
    () => cachedAvailability?.weeklyHours || defaultWeeklyHours(),
  )
  const [exceptions, setExceptions] = useState<Array<AvailabilityException>>(
    () => cachedAvailability?.exceptions || [],
  )

  const [newExcDate, setNewExcDate] = useState('')
  const [newExcReason, setNewExcReason] = useState('')
  const [addingExc, setAddingExc] = useState(false)

  const load = useCallback(async () => {
    if (!cachedAvailability) {
      setLoading(true)
    }
    try {
      const res = await bookingsApi.getAvailability()
      const nextTz = res.schedule.timezone || DEFAULT_TIMEZONE
      cachedAvailability = {
        timezone: nextTz,
        weeklyHours: res.schedule.weeklyHours,
        exceptions: res.exceptions,
      }
      setTimezone(nextTz)
      setWeeklyHours(res.schedule.weeklyHours)
      setExceptions(res.exceptions)
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const toggleDay = (dayKey: string) => {
    setWeeklyHours((prev) => {
      const cur = prev[dayKey] ?? []
      if (cur.length > 0) {
        return { ...prev, [dayKey]: [] }
      }
      return {
        ...prev,
        [dayKey]: [
          { start: '09:30', end: '12:00' },
          { start: '14:00', end: '18:00' },
        ],
      }
    })
  }

  const updateRange = (
    dayKey: string,
    idx: number,
    field: 'start' | 'end',
    val: string,
  ) => {
    setWeeklyHours((prev) => {
      const list = [...(prev[dayKey] ?? [])]
      list[idx] = { ...list[idx], [field]: val }
      return { ...prev, [dayKey]: list }
    })
  }

  const addRange = (dayKey: string) => {
    setWeeklyHours((prev) => ({
      ...prev,
      [dayKey]: [...(prev[dayKey] ?? []), { start: '14:00', end: '18:00' }],
    }))
  }

  const removeRange = (dayKey: string, idx: number) => {
    setWeeklyHours((prev) => ({
      ...prev,
      [dayKey]: (prev[dayKey] ?? []).filter((_, i) => i !== idx),
    }))
  }

  const handleSaveSchedule = async () => {
    setSaving(true)
    try {
      const res = await bookingsApi.saveAvailability({ timezone, weeklyHours })
      setWeeklyHours(res.schedule.weeklyHours)
      setTimezone(res.schedule.timezone)
      cachedAvailability = {
        timezone: res.schedule.timezone,
        weeklyHours: res.schedule.weeklyHours,
        exceptions,
      }
      await showToast('success', '个人可用时段已保存')
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const handleAddException = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newExcDate) {
      await showToast('warning', '请选择不可用日期')
      return
    }
    setAddingExc(true)
    try {
      const res = await bookingsApi.addException({
        date: newExcDate,
        isUnavailable: true,
        reason: newExcReason.trim() || '不可预约（封锁日）',
      })
      setExceptions((prev) => {
        const next = [
          ...prev.filter((x) => x.date !== res.exception.date),
          res.exception,
        ].sort((a, b) => a.date.localeCompare(b.date))
        if (cachedAvailability) {
          cachedAvailability = { ...cachedAvailability, exceptions: next }
        }
        return next
      })
      setNewExcDate('')
      setNewExcReason('')
      await showToast('success', '已添加例外不可用日期')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setAddingExc(false)
    }
  }

  const handleDeleteException = async (id: string) => {
    try {
      await bookingsApi.deleteException(id)
      setExceptions((prev) => {
        const next = prev.filter((x) => x.id !== id)
        if (cachedAvailability) {
          cachedAvailability = { ...cachedAvailability, exceptions: next }
        }
        return next
      })
      await showToast('success', '已移除例外日期')
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  if (loading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-2xl bg-[var(--block)] p-5 h-72 animate-pulse" />
        <div className="rounded-2xl bg-[var(--block)] p-5 h-72 animate-pulse" />
      </div>
    )
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      {/* 每周工作日可用时段 */}
      <section className="lg:col-span-2 min-w-0 rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Clock className="w-4 h-4 text-[var(--primary-text)] shrink-0" />
            <h2 className="text-sm font-semibold">每周可预约时间段</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <AppSelect
              variant="pill"
              className="max-w-[200px]"
              value={timezone}
              onValueChange={setTimezone}
              options={SUPPORTED_TIMEZONES.map((tz) => ({
                value: tz,
                label: tz,
              }))}
              aria-label="时区"
            />
            <button
              type="button"
              onClick={() => setWeeklyHours(defaultWeeklyHours())}
              className="h-9 md:h-8 px-3 rounded-full bg-[var(--fill)] text-xs font-medium inline-flex items-center gap-1.5 text-[var(--text-2)] whitespace-nowrap shrink-0 bk-hover-fill"
              title="恢复工作日标准模板"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>默认模板</span>
            </button>
          </div>
        </div>

        <div className="divide-y divide-[var(--separator)]">
          {WEEKDAYS.map((day) => {
            const ranges = weeklyHours[day.key] ?? []
            const enabled = ranges.length > 0
            return (
              <div
                key={day.key}
                className="py-3 flex flex-col sm:flex-row sm:items-start gap-2.5"
              >
                <div className="flex items-center gap-2.5 sm:w-28 shrink-0 pt-0.5">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    onClick={() => toggleDay(day.key)}
                    className="bk-switch"
                  />
                  <span
                    className={`text-sm font-medium ${enabled ? 'text-[var(--text)]' : 'text-[var(--text-3)]'}`}
                  >
                    {day.label}
                  </span>
                </div>

                <div className="flex-1 space-y-2 min-w-0">
                  {!enabled ? (
                    <div className="text-xs text-[var(--text-3)] py-1.5">
                      不可预约
                    </div>
                  ) : (
                    ranges.map((r, idx) => (
                      <div
                        key={idx}
                        className="flex flex-wrap items-center gap-2"
                      >
                        <AppSelect
                          variant="field"
                          className="!w-28"
                          value={r.start}
                          onValueChange={(v) =>
                            updateRange(day.key, idx, 'start', v)
                          }
                          options={TIME_OPTIONS}
                          aria-label={`${day.label}开始时间`}
                        />
                        <span className="text-xs text-[var(--text-3)]">至</span>
                        <AppSelect
                          variant="field"
                          className="!w-28"
                          value={r.end}
                          onValueChange={(v) =>
                            updateRange(day.key, idx, 'end', v)
                          }
                          options={TIME_OPTIONS}
                          aria-label={`${day.label}结束时间`}
                        />
                        {idx === 0 ? (
                          <button
                            type="button"
                            onClick={() => addRange(day.key)}
                            className="h-10 w-10 md:h-8 md:w-8 rounded-[10px] md:rounded-lg bg-[var(--fill)] text-[var(--text-2)] flex items-center justify-center shrink-0 bk-hover-fill"
                            title="添加时间段"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => removeRange(day.key, idx)}
                            className="h-10 w-10 md:h-8 md:w-8 rounded-[10px] md:rounded-lg bg-[var(--fill)] text-[var(--text-3)] hover:text-[var(--danger-text)] flex items-center justify-center shrink-0 bk-hover-fill"
                            title="删除时间段"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )
          })}
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveSchedule}
            className="h-10 md:h-8 px-4 rounded-[10px] md:rounded-lg bg-[var(--brand)] text-white text-sm md:text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap bk-hover-primary disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5 shrink-0" />
            <span>{saving ? '保存中…' : '保存可用时段'}</span>
          </button>
        </div>
      </section>

      {/* 例外不可用日期（休假/封锁日） */}
      <section className="min-w-0 rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-4">
        <div className="flex items-center gap-2">
          <CalendarOff className="w-4 h-4 text-[var(--warning-text)] shrink-0" />
          <h2 className="text-sm font-semibold">例外不可用日期</h2>
        </div>
        <p className="text-xs text-[var(--text-2)] leading-relaxed">
          添加休假、出差或全天封锁日后，冲突引擎将自动屏蔽当日全部可约时间槽。
        </p>

        <form onSubmit={handleAddException} className="space-y-2.5 min-w-0">
          <div className="min-w-0">
            <input
              type="date"
              value={newExcDate}
              onChange={(e) => setNewExcDate(e.target.value)}
              className="bk-input"
              required
            />
          </div>
          <input
            value={newExcReason}
            onChange={(e) => setNewExcReason(e.target.value)}
            placeholder="原因备注（如：年假、外地出差）"
            className="bk-input"
            maxLength={120}
          />
          <button
            type="submit"
            disabled={addingExc || !newExcDate}
            className="w-full h-10 md:h-8 px-4 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] text-sm md:text-[13px] font-medium text-[var(--text)] bk-hover-fill disabled:opacity-50"
          >
            {addingExc ? '添加中…' : '添加封锁日'}
          </button>
        </form>

        <div className="divide-y divide-[var(--separator)] pt-1">
          {exceptions.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--text-3)]">
              暂无例外不可用日期
            </div>
          ) : (
            exceptions.map((exc) => (
              <div
                key={exc.id}
                className="py-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium font-mono">
                    {exc.date}
                  </div>
                  <div className="text-xs text-[var(--text-2)] truncate">
                    {exc.reason || '全天不可约'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteException(exc.id)}
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-3)] hover:text-[var(--danger-text)] bk-hover-fill shrink-0"
                  title="移除"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  )
}
