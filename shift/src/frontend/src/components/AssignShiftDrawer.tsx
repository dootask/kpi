import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import { hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type {
  EmployeeRecord,
  RosterRecord,
  ShiftTemplateRecord,
} from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
} from './CommonUI'

export interface AssignShiftDrawerProps {
  open: boolean
  onClose: () => void
  roster: RosterRecord | null
  defaultDate?: string
  employees: EmployeeRecord[]
  templates: ShiftTemplateRecord[]
  onCreated: () => void
}

export default function AssignShiftDrawer({
  open,
  onClose,
  roster,
  defaultDate,
  employees,
  templates,
  onCreated,
}: AssignShiftDrawerProps) {
  const { lang, t } = useI18n()
  const snapRoster = useFrozenSnapshot(roster, open)
  const [employeeId, setEmployeeId] = useState('')
  const [templateId, setTemplateId] = useState('')
  const [position, setPosition] = useState('收银')
  const [workDate, setWorkDate] = useState('')
  const [startTime, setStartTime] = useState('09:00')
  const [endTime, setEndTime] = useState('17:00')
  const [breakMinutes, setBreakMinutes] = useState('60')
  const [isTempCover, setIsTempCover] = useState(false)
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [conflictMsg, setConflictMsg] = useState('')

  const storeEmps = employees.filter(
    (e) =>
      e.employmentStatus === 'active' &&
      (!snapRoster || e.storeId === snapRoster.storeId),
  )
  const storeTpls = templates.filter(
    (tpl) => !snapRoster || tpl.storeId === snapRoster.storeId,
  )

  useEffect(() => {
    if (!open) return
    setConflictMsg('')
    setWorkDate(defaultDate || roster?.weekStart || '2026-05-11')
    const firstEmp = storeEmps[0]
    setEmployeeId(firstEmp?.id || '')
    const firstTpl = storeTpls[0]
    if (firstTpl) {
      setTemplateId(firstTpl.id)
      setPosition(firstTpl.position)
      setStartTime(firstTpl.startTime)
      setEndTime(firstTpl.endTime)
      setBreakMinutes(String(firstTpl.breakMinutes))
    } else {
      setTemplateId('')
      setPosition('收银')
      setStartTime('09:00')
      setEndTime('17:00')
      setBreakMinutes('60')
    }
    setIsTempCover(false)
    setNotes('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultDate, roster?.id])

  const handleTemplateChange = (id: string) => {
    setTemplateId(id)
    const found = storeTpls.find((tpl) => tpl.id === id)
    if (found) {
      setPosition(found.position)
      setStartTime(found.startTime)
      setEndTime(found.endTime)
      setBreakMinutes(String(found.breakMinutes))
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!snapRoster) return
    if (!employeeId || !workDate) {
      setConflictMsg(
        lang === 'en'
          ? 'Please select employee and date'
          : '请选择员工与排班日期',
      )
      return
    }
    setSubmitting(true)
    setConflictMsg('')
    try {
      await api.addAssignment(
        snapRoster.id,
        {
          employeeId,
          shiftTemplateId: templateId,
          position,
          workDate,
          startTime,
          endTime,
          breakMinutes: Number(breakMinutes) || 0,
          isTempCover,
          notes,
        },
        `asg-${snapRoster.id}-${employeeId}-${workDate}-${startTime}-${Date.now()}`,
      )
      await hostToast(
        'success',
        lang === 'en' ? 'Shift assigned' : '班次排入成功',
      )
      onCreated()
      onClose()
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : String(err || '排班失败')
      setConflictMsg(msg)
      await hostToast('error', msg)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={t('addShift')}
      subtitle={
        snapRoster
          ? `${snapRoster.storeName} · ${snapRoster.weekStart} v${snapRoster.version} (${snapRoster.timezone})`
          : undefined
      }
      footer={
        <>
          <SecondaryButton onClick={onClose} disabled={submitting}>
            {t('btnCancel')}
          </SecondaryButton>
          <PrimaryButton
            type="submit"
            disabled={submitting}
            onClick={() => {
              const form = document.getElementById(
                'assign-shift-form',
              ) as HTMLFormElement | null
              form?.requestSubmit()
            }}
          >
            {submitting ? t('loading') : t('btnSave')}
          </PrimaryButton>
        </>
      }
    >
      <form
        id="assign-shift-form"
        onSubmit={handleSubmit}
        className="space-y-4"
      >
        {conflictMsg ? (
          <div className="flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] px-3 py-2.5 text-xs text-[var(--danger-text)]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1 leading-relaxed">{conflictMsg}</div>
          </div>
        ) : null}

        <div>
          <FieldLabel required>
            {lang === 'en' ? 'Employee' : '排班员工'}
          </FieldLabel>
          <AppSelect
            value={employeeId}
            onValueChange={setEmployeeId}
            placeholder={lang === 'en' ? 'Select employee' : '请选择员工'}
            options={storeEmps.map((e) => ({
              value: e.id,
              label: `${e.name} (${e.empCode} · ${e.primaryPosition})`,
            }))}
          />
        </div>

        <div>
          <FieldLabel>
            {lang === 'en' ? 'Shift Template' : '快捷班次模板'}
          </FieldLabel>
          <AppSelect
            value={templateId}
            onValueChange={handleTemplateChange}
            placeholder={
              lang === 'en' ? 'Custom time range' : '自定义班次时间'
            }
            options={[
              {
                value: '',
                label: lang === 'en' ? 'Custom shift' : '自定义班次',
              },
              ...storeTpls.map((tpl) => ({
                value: tpl.id,
                label: `${tpl.name} (${tpl.startTime}-${tpl.endTime}${tpl.crossesMidnight ? ' +1d' : ''} · ${tpl.position})`,
              })),
            ]}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <FieldLabel required>
              {lang === 'en' ? 'Position / Role' : '岗位'}
            </FieldLabel>
            <AppSelect
              value={position}
              onValueChange={setPosition}
              options={[
                { value: '收银', label: lang === 'en' ? 'Cashier (收银)' : '收银' },
                {
                  value: '服务台',
                  label: lang === 'en' ? 'Service Desk (服务台)' : '服务台',
                },
                {
                  value: '夜班补货',
                  label: lang === 'en' ? 'Night Stocking (夜班补货)' : '夜班补货',
                },
                { value: '导购', label: lang === 'en' ? 'Sales (导购)' : '导购' },
              ]}
            />
          </div>
          <div className="min-w-0">
            <FieldLabel required>
              {lang === 'en' ? 'Work Date' : '排班日期'}
            </FieldLabel>
            <input
              type="date"
              className="sh-input"
              value={workDate}
              onChange={(e) => setWorkDate(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="min-w-0">
            <FieldLabel required>
              {lang === 'en' ? 'Start' : '开始时间'}
            </FieldLabel>
            <input
              type="time"
              className="sh-input"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              required
            />
          </div>
          <div className="min-w-0">
            <FieldLabel required>
              {lang === 'en' ? 'End' : '结束时间'}
            </FieldLabel>
            <input
              type="time"
              className="sh-input"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              required
            />
          </div>
          <div className="min-w-0">
            <FieldLabel>
              {lang === 'en' ? 'Break (min)' : '午休(分钟)'}
            </FieldLabel>
            <input
              type="number"
              min={0}
              max={240}
              className="sh-input tabular-nums"
              value={breakMinutes}
              onChange={(e) => setBreakMinutes(e.target.value)}
            />
          </div>
        </div>

        {endTime && startTime && endTime <= startTime ? (
          <div className="rounded-xl bg-[var(--info-soft)] px-3 py-2 text-xs text-[var(--info-text)]">
            {lang === 'en'
              ? 'Overnight shift detected: hours will be split across work date and next day in store timezone.'
              : '检测到跨午夜班次：系统将按门店时区自动把工时拆分统计至当日与次日。'}
          </div>
        ) : null}

        <label className="flex items-start gap-2.5 text-xs text-[var(--text-2)] select-none cursor-pointer">
          <span className="flex h-5 items-center">
            <input
              type="checkbox"
              checked={isTempCover}
              onChange={(e) => setIsTempCover(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)] rounded"
            />
          </span>
          <span className="leading-5">
            {lang === 'en'
              ? 'Mark as approved temporary cover (counts toward coverage: assigned + approved_temp = required)'
              : '标记为已批准临时顶班（计入岗位覆盖：常规排班 + 临时顶班 = 需求人数）'}
          </span>
        </label>

        <div>
          <FieldLabel>{lang === 'en' ? 'Notes' : '班次备注'}</FieldLabel>
          <textarea
            className="sh-textarea"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={
              lang === 'en'
                ? 'Optional handoff instructions...'
                : '可选：填写交接要求或临时调配说明'
            }
          />
        </div>
      </form>
    </RightDrawer>
  )
}
