import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, ShieldCheck } from 'lucide-react'
import { apiGet } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import { AppSelect } from '@/components/AppSelect'
import type { DepartmentLite, TeamCalendarResponse } from '@/lib/types'

interface TeamCalendarTabProps {
  departments: DepartmentLite[]
}

function formatMonth(y: number, m: number): string {
  return `${y}-${String(m).padStart(2, '0')}`
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number)
  const total = y * 12 + (m - 1) + delta
  return formatMonth(Math.floor(total / 12), (total % 12) + 1)
}

export function TeamCalendarTab({ departments }: TeamCalendarTabProps) {
  const t = useT()
  const now = new Date()
  const [month, setMonth] = useState(() =>
    formatMonth(now.getFullYear(), now.getMonth() + 1),
  )
  const [deptId, setDeptId] = useState('')
  const [data, setData] = useState<TeamCalendarResponse | null>(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const qs = new URLSearchParams({ month })
      if (deptId) qs.set('department_id', deptId)
      const res = await apiGet<TeamCalendarResponse>(`/team/calendar?${qs.toString()}`)
      setData(res)
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [month, deptId])

  useEffect(() => {
    void load()
  }, [load])

  const overrideMap = useMemo(() => {
    const m = new Map<string, { day_type: string; name: string }>()
    for (const o of data?.overrides ?? []) {
      m.set(o.calendar_date, { day_type: o.day_type, name: o.name })
    }
    return m
  }, [data])

  const days = useMemo(() => {
    const count = data?.days_in_month ?? 30
    return Array.from({ length: count }, (_, i) => {
      const dayNum = i + 1
      const ymd = `${month}-${String(dayNum).padStart(2, '0')}`
      const dt = new Date(`${ymd}T00:00:00`)
      const wd = dt.getDay() // 0 Sun, 6 Sat
      const ov = overrideMap.get(ymd)
      const isWeekend = wd === 0 || wd === 6
      const isOff = ov ? ov.day_type === 'holiday' || ov.day_type === 'company_off' : isWeekend
      const isCompWorkday = ov?.day_type === 'workday'
      return { dayNum, ymd, isOff, isCompWorkday, label: ov?.name || '' }
    })
  }, [data, month, overrideMap])

  // Agenda items for mobile (<768px)
  const agenda = useMemo(() => {
    if (!data) return []
    const items: Array<{ date: string; members: Array<{ name: string; status: string; mins: number; type: string }> }> = []
    for (const d of days) {
      const away: Array<{ name: string; status: string; mins: number; type: string }> = []
      for (const mem of data.members) {
        for (const s of mem.slots) {
          if (s.start_at.slice(0, 10) <= d.ymd && s.end_at.slice(0, 10) >= d.ymd) {
            away.push({ name: mem.name, status: s.status, mins: s.net_minutes, type: s.leave_type_code })
            break
          }
        }
      }
      if (away.length > 0 || d.label) {
        items.push({ date: d.ymd, members: away })
      }
    }
    return items
  }, [data, days])

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--block)] p-0.5">
            <button
              type="button"
              onClick={() => setMonth((m) => shiftMonth(m, -1))}
              className="inline-flex h-full w-8 items-center justify-center rounded-md text-[var(--text-2)] lv-hover-fill"
              aria-label="Prev month"
            >
              <ChevronLeft className="size-4" />
            </button>
            <span className="px-2.5 text-xs font-semibold tabular-nums">{month}</span>
            <button
              type="button"
              onClick={() => setMonth((m) => shiftMonth(m, 1))}
              className="inline-flex h-full w-8 items-center justify-center rounded-md text-[var(--text-2)] lv-hover-fill"
              aria-label="Next month"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>

          <AppSelect
            variant="pill"
            value={deptId}
            onValueChange={setDeptId}
            options={[
              { value: '', label: t('全部部门', 'All Departments') },
              ...departments.map((d) => ({ value: String(d.id), label: d.name })),
            ]}
          />
        </div>

        <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--primary-soft)] px-3 py-1 text-[11px] font-medium text-[var(--primary-text)]">
          <ShieldCheck className="size-3.5 shrink-0" />
          <span>{t('隐私保护：仅展示忙闲，隐藏请假原因', 'Privacy-safe: busy/free only, reasons hidden')}</span>
        </div>
      </div>

      {/* Wide Screen Monthly Matrix */}
      <div className="hidden md:block overflow-hidden rounded-2xl bg-[var(--block)]">
        <div className="min-w-0 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                <th className="sticky left-0 z-10 min-w-[140px] bg-[var(--block)] py-2.5 pl-4 pr-3 font-medium whitespace-nowrap">
                  {t('成员', 'Member')}
                </th>
                {days.map((d) => (
                  <th
                    key={d.ymd}
                    title={d.label || d.ymd}
                    className={`min-w-[30px] py-2 text-center text-[11px] font-medium tabular-nums whitespace-nowrap ${
                      d.isOff
                        ? 'bg-[var(--fill-subtle)] text-[var(--text-3)]'
                        : d.isCompWorkday
                          ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                          : ''
                    }`}
                  >
                    <div>{d.dayNum}</div>
                    {d.label && (
                      <div className="text-[9px] leading-tight truncate max-w-[30px]">
                        {d.label.slice(0, 2)}
                      </div>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--separator)]">
              {(data?.members ?? []).length === 0 ? (
                <tr>
                  <td colSpan={days.length + 1} className="py-12 text-center text-[var(--text-3)]">
                    {loading ? t('加载中...', 'Loading...') : t('暂无团队成员数据', 'No team members')}
                  </td>
                </tr>
              ) : (
                (data?.members ?? []).map((mem) => (
                  <tr key={mem.userid} className="lv-hover-block">
                    <td className="sticky left-0 z-10 bg-[var(--block)] py-2.5 pl-4 pr-3 whitespace-nowrap">
                      <div className="font-medium text-[var(--text)]">{mem.name}</div>
                      <div className="text-[11px] text-[var(--text-3)]">{mem.department_name}</div>
                    </td>
                    {days.map((d) => {
                      const slot = mem.slots.find(
                        (s) => s.start_at.slice(0, 10) <= d.ymd && s.end_at.slice(0, 10) >= d.ymd,
                      )
                      return (
                        <td
                          key={d.ymd}
                          className={`p-1 text-center ${
                            d.isOff ? 'bg-[var(--fill-subtle)]' : ''
                          }`}
                        >
                          {slot && !d.isOff ? (
                            <span
                              title={`${slot.status} · ${Math.round(slot.net_minutes / 60 * 10) / 10}h`}
                              className={`inline-flex h-6 w-6 items-center justify-center rounded-md text-[10px] font-semibold ${
                                slot.status === 'held'
                                  ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                                  : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              }`}
                            >
                              {t('休', 'Off')}
                            </span>
                          ) : (
                            <span className="inline-block h-6 w-6" />
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Agenda Stream (< 768px) */}
      <div className="md:hidden space-y-2.5">
        {agenda.length === 0 ? (
          <div className="rounded-2xl bg-[var(--block)] py-10 text-center text-xs text-[var(--text-3)]">
            {t('本月暂无休假安排或节假日标注', 'No absences or holidays this month')}
          </div>
        ) : (
          agenda.map((item) => {
            const ov = overrideMap.get(item.date)
            return (
              <div key={item.date} className="rounded-2xl bg-[var(--block)] p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold tabular-nums">{item.date}</span>
                  {ov && (
                    <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                      {ov.name || ov.day_type}
                    </span>
                  )}
                </div>
                {item.members.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {item.members.map((m, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2 py-1 text-xs font-medium text-[var(--primary-text)]"
                      >
                        {m.name} ({m.status === 'held' ? t('冻结', 'Held') : t('休假', 'Away')})
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
