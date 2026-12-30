import { useEffect, useState } from 'react'
import { AlertTriangle, Calculator, CheckCircle2, Clock } from 'lucide-react'
import { apiPost } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { fmtMinutes, useLocale, useT } from '@/lib/i18n'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { UserPickerField } from '@/components/UserPickerField'
import type {
  EmployeeProfile,
  LeaveType,
  ShiftDefinition,
  SimulationResult,
} from '@/lib/types'

interface SimulateDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  currentUserId: number
  isHr: boolean
  leaveTypes: LeaveType[]
  shifts: ShiftDefinition[]
  employees: EmployeeProfile[]
  onHoldCreated: () => void
}

export function SimulateDrawer({
  open,
  onOpenChange,
  currentUserId,
  isHr,
  leaveTypes,
  shifts,
  employees,
  onHoldCreated,
}: SimulateDrawerProps) {
  const t = useT()
  const locale = useLocale()
  const [userid, setUserid] = useState(currentUserId)
  const [leaveType, setLeaveType] = useState('annual')
  const [shiftCode, setShiftCode] = useState('')
  const [startAt, setStartAt] = useState('2026-06-05T14:00')
  const [endAt, setEndAt] = useState('2026-06-08T13:00')
  const [reason, setReason] = useState('')
  const [autoConsume, setAutoConsume] = useState(false)
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<SimulationResult | null>(null)

  useEffect(() => {
    if (open) {
      setUserid(currentUserId)
    }
  }, [open, currentUserId])

  async function handleSimulate() {
    if (!startAt || !endAt) {
      await showToast('warning', t('请先选择起止时间', 'Please select start and end time'))
      return
    }
    setLoading(true)
    try {
      const res = await apiPost<SimulationResult>('/simulate', {
        userid,
        leave_type_code: leaveType,
        start_at: startAt,
        end_at: endAt,
        shift_code: shiftCode,
      })
      setResult(res)
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  async function handleCreateHold() {
    if (!result || result.rounded_minutes <= 0) {
      await showToast('warning', t('请先执行试算并确认扣减时长大于 0', 'Please simulate first'))
      return
    }
    const ok = await confirmAction({
      title: autoConsume
        ? t('确认直接核销假期', 'Confirm Direct Deduction')
        : t('确认冻结假期额度', 'Confirm Leave Hold'),
      content: t(
        `将按先到期先用（FEFO）顺序${autoConsume ? '正式核销' : '冻结占用'} ${result.rounded_minutes} 分钟（${result.hours} 小时 / ${result.days} 天），是否继续？`,
        `This will ${autoConsume ? 'consume' : 'hold'} ${result.rounded_minutes} minutes (${result.hours}h / ${result.days}d) in FEFO bucket order. Continue?`,
      ),
      okType: autoConsume ? 'warning' : 'primary',
    })
    if (!ok) return
    setSubmitting(true)
    try {
      await apiPost('/holds', {
        userid,
        leave_type_code: leaveType,
        start_at: startAt,
        end_at: endAt,
        reason,
        auto_consume: isHr ? autoConsume : false,
      })
      await showToast(
        'success',
        autoConsume
          ? t('已核销并写入台账', 'Deducted and recorded in ledger')
          : t('已冻结额度，待审批核销或释放', 'Balance held pending approval'),
      )
      onHoldCreated()
      onOpenChange(false)
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('请假时长试算与冻结', 'Leave Duration Simulation & Hold')}
      description={t(
        '分钟级核算：自动剔除周末、法定假日、班间休息与已占时段',
        'Minute-accurate calculation excluding weekends, holidays, breaks & occupied slots',
      )}
      sizeClassName="md:max-w-[640px]"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg px-3.5 text-xs font-medium text-[var(--text-2)] bg-[var(--fill)] lv-hover-fill"
          >
            {t('关闭', 'Close')}
          </button>
          <button
            type="button"
            onClick={handleSimulate}
            disabled={loading}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg px-3.5 text-xs font-medium bg-[var(--fill-button)] text-[var(--text)] hover:bg-[var(--fill-button-hover)] disabled:opacity-50"
          >
            <Calculator className="size-3.5 shrink-0" />
            <span>{loading ? t('试算中...', 'Simulating...') : t('开始试算', 'Simulate')}</span>
          </button>
          {result && result.rounded_minutes > 0 && result.sufficient && (
            <button
              type="button"
              onClick={handleCreateHold}
              disabled={submitting}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg px-4 text-xs font-medium bg-[var(--brand)] text-white lv-hover-primary disabled:opacity-50"
            >
              <span>
                {submitting
                  ? t('提交中...', 'Submitting...')
                  : autoConsume && isHr
                    ? t('直接核销', 'Consume Now')
                    : t('冻结额度', 'Place Hold')}
              </span>
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {isHr && (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('试算成员', 'Employee')}
            </label>
            <UserPickerField
              value={userid}
              employees={employees}
              onChange={(id) => setUserid(id)}
            />
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('假期类型', 'Leave Type')}
            </label>
            <AppSelect
              value={leaveType}
              onValueChange={setLeaveType}
              options={leaveTypes
                .filter((lt) => lt.active)
                .map((lt) => ({
                  value: lt.code,
                  label: locale === 'zh' ? lt.name_zh : lt.name_en,
                }))}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('班次覆写（可选）', 'Shift Override (Optional)')}
            </label>
            <AppSelect
              value={shiftCode}
              onValueChange={setShiftCode}
              options={[
                { value: '', label: t('跟随成员默认班次', 'Employee default shift') },
                ...shifts.map((s) => ({ value: s.shift_code, label: s.name })),
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('开始时间', 'Start Date & Time')}
            </label>
            <input
              type="datetime-local"
              value={startAt}
              onChange={(e) => setStartAt(e.target.value)}
              className="lv-input"
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('结束时间', 'End Date & Time')}
            </label>
            <input
              type="datetime-local"
              value={endAt}
              onChange={(e) => setEndAt(e.target.value)}
              className="lv-input"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {t('说明（仅本人与 HR 可见，团队日历严禁展示）', 'Note (private — hidden on team calendar)')}
          </label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t('例如：休年假外出', 'e.g. Family trip')}
            className="lv-input"
          />
        </div>

        {isHr && (
          <label className="flex items-start gap-2.5 text-xs text-[var(--text-2)] select-none">
            <span className="flex h-5 items-center">
              <input
                type="checkbox"
                checked={autoConsume}
                onChange={(e) => setAutoConsume(e.target.checked)}
                className="h-4 w-4 rounded accent-[var(--brand)]"
              />
            </span>
            <span className="leading-5">
              {t(
                '直接核销（跳过待审冻结阶段，适用于线下已审批单补扣）',
                'Direct consume (skip hold state for already-approved leave)',
              )}
            </span>
          </label>
        )}

        {result && (
          <div className="space-y-4 pt-2 border-t border-[var(--separator)]">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl bg-[var(--block-2)] p-3">
                <div className="text-[11px] text-[var(--text-3)]">
                  {t('精确扣减', 'Deducted')}
                </div>
                <div className="mt-1 text-base font-semibold tabular-nums text-[var(--text)]">
                  {result.rounded_minutes} {t('分', 'm')}
                </div>
                <div className="text-[11px] text-[var(--text-2)] tabular-nums">
                  {result.hours}h · {result.days}{t('天', 'd')}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--block-2)] p-3">
                <div className="text-[11px] text-[var(--text-3)]">
                  {t('当前可用', 'Available')}
                </div>
                <div className="mt-1 text-base font-semibold tabular-nums text-[var(--primary-text)]">
                  {fmtMinutes(result.available_minutes, locale, result.unit_minutes)}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--block-2)] p-3">
                <div className="text-[11px] text-[var(--text-3)]">
                  {t('负额上限', 'Overdraft Limit')}
                </div>
                <div className="mt-1 text-base font-semibold tabular-nums text-[var(--text)]">
                  {result.negative_limit_minutes} {t('分', 'm')}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--block-2)] p-3">
                <div className="text-[11px] text-[var(--text-3)]">
                  {t('校验结果', 'Eligibility')}
                </div>
                <div className="mt-1 flex items-center gap-1 text-xs font-semibold">
                  {result.sufficient ? (
                    <>
                      <CheckCircle2 className="size-4 text-[var(--primary-text)] shrink-0" />
                      <span className="text-[var(--primary-text)]">{t('余额充足', 'Sufficient')}</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="size-4 text-[var(--danger-text)] shrink-0" />
                      <span className="text-[var(--danger-text)]">{t('余额不足', 'Insufficient')}</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {result.warnings.length > 0 && (
              <div className="rounded-xl bg-[var(--warning-soft)] px-3 py-2.5 text-xs text-[var(--warning-text)] space-y-1">
                {result.warnings.map((w, i) => (
                  <div key={i} className="flex items-start gap-1.5">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Day-by-day breakdown with excluded reasons */}
            <div>
              <h3 className="mb-2 text-xs font-semibold text-[var(--text-2)]">
                {t('逐日核算与不计原因明细', 'Day-by-Day Calculation & Exclusions')}
              </h3>
              <div className="overflow-x-auto rounded-xl bg-[var(--block-2)]">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                      <th className="py-2 pl-3 pr-2 font-medium whitespace-nowrap">{t('日期', 'Date')}</th>
                      <th className="py-2 px-2 font-medium whitespace-nowrap">{t('日历状态', 'Day Type')}</th>
                      <th className="py-2 px-2 font-medium whitespace-nowrap text-right">{t('计扣(分)', 'Counted')}</th>
                      <th className="py-2 pl-2 pr-3 font-medium">{t('不计原因说明', 'Excluded Reasons')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {result.daily_breakdown.map((d) => (
                      <tr key={d.date}>
                        <td className="py-2 pl-3 pr-2 font-medium tabular-nums whitespace-nowrap">
                          {d.date}
                        </td>
                        <td className="py-2 px-2 whitespace-nowrap text-[var(--text-2)]">
                          {d.day_label}
                        </td>
                        <td className="py-2 px-2 text-right font-semibold tabular-nums whitespace-nowrap">
                          <span className={d.counted_minutes > 0 ? 'text-[var(--primary-text)]' : 'text-[var(--text-3)]'}>
                            {d.counted_minutes}m
                          </span>
                        </td>
                        <td className="py-2 pl-2 pr-3 text-[var(--text-2)]">
                          {d.excluded_reasons.length === 0 ? (
                            <span className="text-[var(--text-3)]">—</span>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {d.excluded_reasons.map((r, idx) => (
                                <span
                                  key={idx}
                                  className="inline-flex items-center rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] text-[var(--text-2)]"
                                >
                                  {locale === 'zh' ? r.label_zh : r.label_en} ({r.minutes}m)
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* FEFO Bucket Allocation Preview */}
            {result.bucket_plan.length > 0 && (
              <div>
                <h3 className="mb-2 text-xs font-semibold text-[var(--text-2)]">
                  {t('先到期先用（FEFO）预计分摊顺序', 'Planned FEFO Bucket Allocation')}
                </h3>
                <div className="space-y-1.5">
                  {result.bucket_plan.map((b, i) => (
                    <div
                      key={b.grant_id}
                      className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                          <span>{i + 1}</span>
                        </span>
                        <span className="truncate font-mono text-[11px] text-[var(--text-2)]">
                          {b.grant_id}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-3)] whitespace-nowrap">
                          <Clock className="size-3 shrink-0" />
                          {b.expiry_date || t('长期有效', 'No expiry')}
                        </span>
                      </div>
                      <span className="font-semibold tabular-nums whitespace-nowrap text-[var(--text)]">
                        -{b.minutes} {t('分', 'm')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Drawer>
  )
}
