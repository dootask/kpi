import { useCallback, useEffect, useState } from 'react'
import {
  CalendarPlus,
  CheckCircle2,
  Eye,
  Lock,
  Play,
  Plus,
  Shield,
  Trash2,
} from 'lucide-react'
import { apiDelete, apiGet, apiPost } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { fmtMinutes, useLocale, useT } from '@/lib/i18n'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { UserPickerField } from '@/components/UserPickerField'
import type {
  AuditLogRecord,
  CalendarOverride,
  CloseRunRecord,
  DepartmentLite,
  EmployeeProfile,
  LeaveType,
  PolicyRecord,
  RoleBinding,
  ShiftDefinition,
  YearCloseUserItem,
} from '@/lib/types'

interface PolicyCloseTabProps {
  isAdmin: boolean
  employees: EmployeeProfile[]
  departments: DepartmentLite[]
  leaveTypes: LeaveType[]
  shifts: ShiftDefinition[]
  onRefreshAll: () => void
}

type SubTab = 'policies' | 'calendar' | 'close' | 'roles'

interface PolicyImpactResponse {
  policy: PolicyRecord
  period_key: string
  closed_period_protected: boolean
  affected_count: number
  items: Array<{
    userid: number
    employee_name: string
    department_name: string
    current_minutes: number
    proposed_minutes: number
    delta_minutes: number
    closed_period_protected: boolean
    note: string
  }>
}

export function PolicyCloseTab({
  isAdmin,
  employees,
  departments,
  leaveTypes,
  shifts,
  onRefreshAll,
}: PolicyCloseTabProps) {
  const t = useT()
  const locale = useLocale()
  const [sub, setSub] = useState<SubTab>('policies')
  const [policies, setPolicies] = useState<PolicyRecord[]>([])
  const [overrides, setOverrides] = useState<CalendarOverride[]>([])
  const [closeRuns, setCloseRuns] = useState<CloseRunRecord[]>([])
  const [roles, setRoles] = useState<RoleBinding[]>([])
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([])

  // Policy Create Drawer
  const [polOpen, setPolOpen] = useState(false)
  const [pType, setPType] = useState('annual')
  const [pName, setPName] = useState('')
  const [pScope, setPScope] = useState('global')
  const [pScopeTarget, setPScopeTarget] = useState('')
  const [pCycle, setPCycle] = useState('calendar_year')
  const [pAccrual, setPAccrual] = useState('lump_sum')
  const [pCarryCap, setPCarryCap] = useState('2400')
  const [pCarryDays, setPCarryDays] = useState('90')
  const [pNegLimit, setPNegLimit] = useState('480')
  const [pDays0, setPDays0] = useState('5')
  const [pDays10, setPDays10] = useState('10')
  const [pDays20, setPDays20] = useState('15')

  // Policy Impact Preview Drawer
  const [impactOpen, setImpactOpen] = useState(false)
  const [impactData, setImpactData] = useState<PolicyImpactResponse | null>(null)

  // Calendar Override form
  const [calDate, setCalDate] = useState('2026-09-25')
  const [calType, setCalType] = useState('holiday')
  const [calName, setCalName] = useState('中秋节')

  // Year Close state
  const [closePeriod, setClosePeriod] = useState('2026')
  const [closeType, setCloseType] = useState('')
  const [closePreview, setClosePreview] = useState<{
    already_closed: boolean
    affected_users: number
    total_carryover_minutes: number
    total_expired_minutes: number
    items: YearCloseUserItem[]
  } | null>(null)

  // Role Binding form
  const [rbUser, setRbUser] = useState(employees[0]?.userid ?? 0)
  const [rbRole, setRbRole] = useState('reviewer')
  const [rbDept, setRbDept] = useState('0')

  const load = useCallback(async () => {
    try {
      const [pRes, oRes, cRes, rRes, aRes] = await Promise.all([
        apiGet<{ policies: PolicyRecord[] }>('/policies'),
        apiGet<{ overrides: CalendarOverride[] }>('/calendar-overrides'),
        apiGet<{ runs: CloseRunRecord[] }>('/year-close'),
        apiGet<{ roles: RoleBinding[] }>('/roles'),
        apiGet<{ logs: AuditLogRecord[] }>('/audit-logs'),
      ])
      setPolicies(pRes.policies ?? [])
      setOverrides(oRes.overrides ?? [])
      setCloseRuns(cRes.runs ?? [])
      setRoles(rRes.roles ?? [])
      setAuditLogs(aRes.logs ?? [])
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const empName = (uid: number) =>
    employees.find((e) => e.userid === uid)?.name || `#${uid}`

  async function handleCreatePolicy() {
    if (!pName.trim()) {
      await showToast('warning', t('请填写政策名称', 'Policy name is required'))
      return
    }
    try {
      await apiPost('/policies', {
        leave_type_code: pType,
        name: pName.trim(),
        scope_type: pScope,
        scope_target: pScope === 'global' ? '' : pScopeTarget,
        cycle_type: pCycle,
        accrual_mode: pAccrual,
        tenure_tiers: [
          { min_years: 0, max_years: 10, days: Number(pDays0) || 5 },
          { min_years: 10, max_years: 20, days: Number(pDays10) || 10 },
          { min_years: 20, max_years: 99, days: Number(pDays20) || 15 },
        ],
        carryover_cap_minutes: Number(pCarryCap) || 0,
        carryover_expiry_days: Number(pCarryDays) || 90,
        negative_limit_minutes: Number(pNegLimit) || 0,
        status: 'draft',
      })
      await showToast('success', t('已创建草稿政策版本，请先试算影响再激活', 'Draft policy created'))
      setPName('')
      setPolOpen(false)
      void load()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handlePreviewPolicy(p: PolicyRecord) {
    try {
      const res = await apiPost<PolicyImpactResponse>(`/policies/${p.id}/preview`, {})
      setImpactData(res)
      setImpactOpen(true)
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleActivatePolicy(p: PolicyRecord) {
    const ok = await confirmAction({
      title: t('确认激活新政策版本', 'Activate Policy Version'),
      content: t(
        `将激活「${p.name}」v${p.version} 并归档同范围旧版本。已关账的历史年度将严格保持不变，不会被追溯重算。`,
        `Activate "${p.name}" v${p.version}? Closed historical periods will never be recalculated.`,
      ),
      okType: 'primary',
    })
    if (!ok) return
    try {
      await apiPost(`/policies/${p.id}/activate`, {})
      await showToast('success', t('政策版本已生效（已关账期保持不变）', 'Policy activated; closed periods preserved'))
      setImpactOpen(false)
      void load()
      onRefreshAll()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleAddOverride() {
    try {
      await apiPost('/calendar-overrides', {
        calendar_date: calDate,
        day_type: calType,
        name: calName,
      })
      await showToast('success', t('已保存日历例外', 'Calendar override saved'))
      void load()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleDeleteOverride(date: string) {
    try {
      await apiDelete(`/calendar-overrides/${date}`)
      await showToast('success', t('已删除日历例外', 'Removed override'))
      void load()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleYearClosePreview() {
    try {
      const res = await apiPost<{
        already_closed: boolean
        affected_users: number
        total_carryover_minutes: number
        total_expired_minutes: number
        items: YearCloseUserItem[]
      }>('/year-close/preview', {
        period_key: closePeriod,
        leave_type_code: closeType,
      })
      setClosePreview(res)
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleYearCloseCommit() {
    const ok = await confirmAction({
      title: t(`确认正式批结 ${closePeriod} 年度并锁账`, `Commit & Lock ${closePeriod} Year-End Close`),
      content: t(
        `正式批结后，将按政策结转上限生成下年度结转桶、清理超限失效余额，并永久锁定 ${closePeriod} 期间（后续换政策绝不重算）。确认执行？`,
        `Commit will create next-year carryover buckets, expire excess balances, and permanently lock period ${closePeriod}. Continue?`,
      ),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await apiPost('/year-close/commit', {
        period_key: closePeriod,
        leave_type_code: closeType,
      })
      await showToast('success', t(`期间 ${closePeriod} 已完成批结锁账`, `Period ${closePeriod} closed and locked`))
      setClosePreview(null)
      void load()
      onRefreshAll()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleAddRole() {
    if (!rbUser) return
    try {
      await apiPost('/roles', {
        userid: rbUser,
        role: rbRole,
        dept_id: Number(rbDept) || 0,
      })
      await showToast('success', t('已授予角色权限', 'Role granted'))
      void load()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleDeleteRole(id: string) {
    try {
      await apiDelete(`/roles/${id}`)
      await showToast('success', t('已撤销角色', 'Role revoked'))
      void load()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 overflow-x-auto lv-no-scrollbar max-w-full">
          {(
            [
              ['policies', t('假种与政策', 'Policies')],
              ['calendar', t('日历与班段', 'Calendar & Shifts')],
              ['close', t('年度批结', 'Year-End Close')],
              ['roles', t('权限与审计', 'Roles & Audit')],
            ] as Array<[SubTab, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSub(key)}
              className={`inline-flex h-[28px] items-center rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                sub === key ? 'bg-[var(--segment)] text-[var(--text)]' : 'text-[var(--text-2)]'
              }`}
              style={sub === key ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              {label}
            </button>
          ))}
        </div>

        {sub === 'policies' && (
          <button
            type="button"
            onClick={() => setPolOpen(true)}
            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white lv-hover-primary"
          >
            <Plus className="size-3.5" />
            <span>{t('新建政策版本', 'New Policy Version')}</span>
          </button>
        )}
      </div>

      {/* Sub 1: Policies */}
      {sub === 'policies' && (
        <div className="space-y-3">
          <div className="rounded-xl bg-[var(--primary-soft)] px-3.5 py-2.5 text-xs text-[var(--primary-text)]">
            {t(
              '例外优先级严格遵循：个人例外 > 部门例外 > 全局政策；新版本生效前可试算影响名单，且切换版本绝不重算已关账期。',
              'Priority: User > Department > Global. Simulate impact before activation; policy changes never recalculate closed periods.',
            )}
          </div>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {policies.map((p) => (
              <div key={p.id} className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold">{p.name}</span>
                      <span className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-mono">
                        v{p.version}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-x-2 text-[11px] text-[var(--text-3)]">
                      <span>{p.leave_type_code}</span>
                      <span>{p.scope_type}{p.scope_target ? `:${p.scope_target}` : ''}</span>
                      <span>{p.cycle_type} / {p.accrual_mode}</span>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      p.status === 'active'
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : p.status === 'draft'
                          ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                          : 'bg-[var(--fill)] text-[var(--text-3)]'
                    }`}
                  >
                    {p.status}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2 text-[11px] text-[var(--text-2)] tabular-nums">
                  <span className="rounded-lg bg-[var(--block-2)] px-2 py-1">
                    {t('结转上限', 'Carryover Cap')}: {p.carryover_cap_minutes}m ({p.carryover_expiry_days}d)
                  </span>
                  <span className="rounded-lg bg-[var(--block-2)] px-2 py-1">
                    {t('负额上限', 'Negative Cap')}: {p.negative_limit_minutes}m
                  </span>
                  <span className="rounded-lg bg-[var(--block-2)] px-2 py-1">
                    {t('司龄阶梯', 'Tiers')}: {p.tenure_tiers.map((ti) => `${ti.min_years}y:${ti.days}d`).join(' / ')}
                  </span>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handlePreviewPolicy(p)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] lv-hover-fill"
                  >
                    <Eye className="size-3.5" />
                    {t('影响试算', 'Simulate Impact')}
                  </button>
                  {p.status !== 'active' && (
                    <button
                      type="button"
                      onClick={() => handleActivatePolicy(p)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white lv-hover-primary"
                    >
                      <CheckCircle2 className="size-3.5" />
                      {t('激活生效', 'Activate')}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Sub 2: Work Calendar & Shifts */}
      {sub === 'calendar' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
            <h3 className="text-xs font-semibold">{t('班次与跨夜班段配置', 'Shift Segments (Day / Half-Day / Overnight)')}</h3>
            <div className="space-y-2">
              {shifts.map((s) => (
                <div key={s.id} className="rounded-xl bg-[var(--block-2)] p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">{s.name}</span>
                    <span className="font-mono text-[11px] text-[var(--text-3)]">
                      {s.shift_code} · {s.daily_minutes}m
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[11px] text-[var(--text-2)] tabular-nums">
                    {s.segments.map((seg, i) => (
                      <span key={i} className="rounded bg-[var(--fill)] px-1.5 py-0.5">
                        {seg.start}–{seg.end}{seg.day_offset > 0 ? ` (+${seg.day_offset}d)` : ''}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
            <h3 className="text-xs font-semibold">{t('法定节假日与调班日管理', 'Statutory Holidays & Compensatory Workdays')}</h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input type="date" value={calDate} onChange={(e) => setCalDate(e.target.value)} className="lv-input" />
              <AppSelect
                value={calType}
                onValueChange={setCalType}
                options={[
                  { value: 'holiday', label: t('法定假日', 'Holiday') },
                  { value: 'workday', label: t('调班工作日', 'Comp Workday') },
                  { value: 'company_off', label: t('公司休息日', 'Company Off') },
                ]}
              />
              <div className="flex gap-1.5">
                <input type="text" value={calName} onChange={(e) => setCalName(e.target.value)} placeholder={t('名称', 'Label')} className="lv-input" />
                <button
                  type="button"
                  onClick={handleAddOverride}
                  className="inline-flex h-10 md:h-8 shrink-0 items-center justify-center rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white lv-hover-primary"
                >
                  <CalendarPlus className="size-4" />
                </button>
              </div>
            </div>
            <div className="divide-y divide-[var(--separator)] max-h-72 overflow-y-auto">
              {overrides.map((o) => (
                <div key={o.id} className="flex items-center justify-between py-2 text-xs">
                  <div className="flex items-center gap-2 tabular-nums">
                    <span className="font-semibold">{o.calendar_date}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        o.day_type === 'workday'
                          ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                          : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      }`}
                    >
                      {o.day_type === 'workday' ? t('调班', 'Workday') : t('节假', 'Holiday')}
                    </span>
                    <span className="text-[var(--text-2)]">{o.name}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteOverride(o.calendar_date)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-3)] hover:text-[var(--danger-text)] lv-hover-fill"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Sub 3: Year-End Close */}
      {sub === 'close' && (
        <div className="space-y-4">
          <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-32">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{t('目标年度', 'Period Year')}</label>
                <input type="text" value={closePeriod} onChange={(e) => setClosePeriod(e.target.value)} className="lv-input tabular-nums" />
              </div>
              <div className="w-44">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">{t('假种范围', 'Leave Type')}</label>
                <AppSelect
                  value={closeType}
                  onValueChange={setCloseType}
                  options={[
                    { value: '', label: t('全部假种', 'All Types') },
                    ...leaveTypes.map((lt) => ({ value: lt.code, label: locale === 'zh' ? lt.name_zh : lt.name_en })),
                  ]}
                />
              </div>
              <button
                type="button"
                onClick={handleYearClosePreview}
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
              >
                <Play className="size-3.5" />
                <span>{t('年结试跑预览', 'Dry-Run Preview')}</span>
              </button>
              {closePreview && !closePreview.already_closed && (
                <button
                  type="button"
                  onClick={handleYearCloseCommit}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white lv-hover-primary"
                >
                  <Lock className="size-3.5" />
                  <span>{t('正式批结并锁账', 'Commit & Lock Period')}</span>
                </button>
              )}
            </div>

            {closePreview && (
              <div className="space-y-3 pt-2 border-t border-[var(--separator)]">
                <div className="flex flex-wrap gap-3 text-xs tabular-nums">
                  <span className="rounded-lg bg-[var(--block-2)] px-3 py-1.5">
                    {t('影响账户', 'Accounts')}: <strong>{closePreview.affected_users}</strong>
                  </span>
                  <span className="rounded-lg bg-[var(--primary-soft)] px-3 py-1.5 text-[var(--primary-text)]">
                    {t('预计结转', 'Carryover')}: <strong>{fmtMinutes(closePreview.total_carryover_minutes, locale)}</strong>
                  </span>
                  <span className="rounded-lg bg-[var(--warning-soft)] px-3 py-1.5 text-[var(--warning-text)]">
                    {t('预计失效', 'Will Expire')}: <strong>{fmtMinutes(closePreview.total_expired_minutes, locale)}</strong>
                  </span>
                  {closePreview.already_closed && (
                    <span className="rounded-lg bg-[var(--danger-soft)] px-3 py-1.5 text-[var(--danger-text)] font-semibold">
                      {t('该期间已关账锁定', 'Period Already Closed')}
                    </span>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                        <th className="py-2 pl-3 pr-2 font-medium">{t('成员', 'Member')}</th>
                        <th className="py-2 px-2 font-medium">{t('假种', 'Type')}</th>
                        <th className="py-2 px-2 font-medium text-right">{t('结余(分)', 'Rem')}</th>
                        <th className="py-2 px-2 font-medium text-right">{t('结转(分)', 'Carry')}</th>
                        <th className="py-2 px-2 font-medium text-right">{t('失效(分)', 'Expire')}</th>
                        <th className="py-2 pl-2 pr-3 font-medium">{t('结转有效期至', 'Next Expiry')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--separator)] tabular-nums">
                      {closePreview.items.map((it, i) => (
                        <tr key={i}>
                          <td className="py-2 pl-3 pr-2 font-medium">{it.employee_name}</td>
                          <td className="py-2 px-2">{it.leave_type_code}</td>
                          <td className="py-2 px-2 text-right">{it.remaining_minutes}m</td>
                          <td className="py-2 px-2 text-right font-semibold text-[var(--primary-text)]">{it.carryover_minutes}m</td>
                          <td className="py-2 px-2 text-right text-[var(--warning-text)]">{it.expire_minutes}m</td>
                          <td className="py-2 pl-2 pr-3 text-[var(--text-3)]">{it.next_expiry_date || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>

          <section className="overflow-hidden rounded-2xl bg-[var(--block)]">
            <div className="px-4 py-3 border-b border-[var(--separator)] text-xs font-semibold">
              {t('已关账期与年结批次历史', 'Year-End Close History')}
            </div>
            {closeRuns.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-3)]">{t('尚无年结记录', 'No close runs yet')}</div>
            ) : (
              <div className="divide-y divide-[var(--separator)]">
                {closeRuns.map((cr) => (
                  <div key={cr.id} className="p-4 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                    <div>
                      <span className="font-semibold">{cr.period_key}</span>
                      <span className="ml-2 text-[var(--text-3)]">{cr.leave_type_code || t('全假种', 'All')}</span>
                      <span className="ml-2 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] text-[var(--primary-text)]">
                        {cr.status}
                      </span>
                    </div>
                    <div className="flex gap-4 text-[var(--text-2)]">
                      <span>{t('结转', 'Carry')}: {cr.total_carryover_minutes}m</span>
                      <span>{t('失效', 'Expired')}: {cr.total_expired_minutes}m</span>
                      <span className="text-[var(--text-3)]">{cr.committed_at.slice(0, 10) || cr.created_at.slice(0, 10)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Sub 4: Roles & Audit */}
      {sub === 'roles' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <Shield className="size-4 text-[var(--primary-text)]" />
              <span>{t('角色授权（HR / 独立复核人 / 主管）', 'Role Bindings (HR / Reviewer / Manager)')}</span>
            </div>
            {isAdmin && (
              <div className="space-y-2.5">
                <UserPickerField value={rbUser} employees={employees} onChange={(id) => setRbUser(id)} />
                <div className="grid grid-cols-2 gap-2">
                  <AppSelect
                    value={rbRole}
                    onValueChange={setRbRole}
                    options={[
                      { value: 'reviewer', label: t('调账独立复核人', 'Adjustment Reviewer') },
                      { value: 'hr', label: t('HR 假期管理员', 'HR Manager') },
                      { value: 'manager', label: t('团队主管', 'Team Manager') },
                      { value: 'admin', label: t('系统管理员', 'System Admin') },
                    ]}
                  />
                  <AppSelect
                    value={rbDept}
                    onValueChange={setRbDept}
                    options={[
                      { value: '0', label: t('全范围', 'All Depts') },
                      ...departments.map((d) => ({ value: String(d.id), label: d.name })),
                    ]}
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddRole}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white lv-hover-primary"
                >
                  <Plus className="size-3.5" />
                  {t('授予角色', 'Grant Role')}
                </button>
              </div>
            )}

            <div className="divide-y divide-[var(--separator)]">
              {roles.map((r) => (
                <div key={r.id} className="flex items-center justify-between py-2 text-xs">
                  <div>
                    <span className="font-semibold">{empName(r.userid)}</span>
                    <span className="ml-2 rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px]">{r.role}</span>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => handleDeleteRole(r.id)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-3)] hover:text-[var(--danger-text)] lv-hover-fill"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
            <h3 className="text-xs font-semibold">{t('最近审计轨迹', 'Recent Audit Trail')}</h3>
            <div className="divide-y divide-[var(--separator)] max-h-96 overflow-y-auto">
              {auditLogs.map((l) => (
                <div key={l.id} className="py-2 space-y-0.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-[var(--primary-text)]">{l.action}</span>
                    <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                      {l.created_at.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-2)]">
                    {empName(l.actor_userid)} → {l.target_type}:{l.target_id} {l.reason ? `· ${l.reason}` : ''}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Drawer: Create Policy Version */}
      <Drawer
        open={polOpen}
        onOpenChange={setPolOpen}
        title={t('新建版本化假期政策', 'New Versioned Leave Policy')}
        description={t('新建为草稿版本，支持先试算影响范围再激活生效', 'Created as draft for impact simulation before activation')}
        footer={
          <>
            <button type="button" onClick={() => setPolOpen(false)} className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text-2)]">{t('取消', 'Cancel')}</button>
            <button type="button" onClick={handleCreatePolicy} className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white lv-hover-primary">{t('保存草稿', 'Save Draft')}</button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">{t('适用假种', 'Leave Type')}</label>
              <AppSelect value={pType} onValueChange={setPType} options={leaveTypes.map((lt) => ({ value: lt.code, label: locale === 'zh' ? lt.name_zh : lt.name_en }))} />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">{t('生效范围', 'Scope Priority')}</label>
              <AppSelect
                value={pScope}
                onValueChange={setPScope}
                options={[
                  { value: 'global', label: t('全局默认', 'Global') },
                  { value: 'department', label: t('部门例外', 'Department') },
                  { value: 'user', label: t('个人例外（最高优先）', 'User (Highest)') },
                ]}
              />
            </div>
          </div>
          {pScope !== 'global' && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {pScope === 'department' ? t('选择部门', 'Department') : t('选择成员', 'Member')}
              </label>
              {pScope === 'department' ? (
                <AppSelect
                  value={pScopeTarget}
                  onValueChange={setPScopeTarget}
                  options={departments.map((d) => ({ value: String(d.id), label: d.name }))}
                />
              ) : (
                <UserPickerField
                  value={Number(pScopeTarget) || 0}
                  employees={employees}
                  onChange={(id) => setPScopeTarget(String(id))}
                />
              )}
            </div>
          )}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">{t('政策名称', 'Policy Name')}</label>
            <input type="text" value={pName} onChange={(e) => setPName(e.target.value)} className="lv-input" placeholder={t('例如：2027 司龄年假升级政策', 'e.g. 2027 Annual Leave Policy')} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">{t('计算周期', 'Cycle')}</label>
              <AppSelect value={pCycle} onValueChange={setPCycle} options={[{ value: 'calendar_year', label: t('自然年', 'Calendar Year') }, { value: 'anniversary', label: t('入职周年', 'Anniversary') }]} />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">{t('累计方式', 'Accrual')}</label>
              <AppSelect value={pAccrual} onValueChange={setPAccrual} options={[{ value: 'lump_sum', label: t('整笔发放', 'Lump Sum') }, { value: 'monthly', label: t('逐月累计', 'Monthly') }]} />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-2)]">0–10y ({t('天', 'd')})</label>
              <input type="number" value={pDays0} onChange={(e) => setPDays0(e.target.value)} className="lv-input" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-2)]">10–20y ({t('天', 'd')})</label>
              <input type="number" value={pDays10} onChange={(e) => setPDays10(e.target.value)} className="lv-input" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-2)]">20y+ ({t('天', 'd')})</label>
              <input type="number" value={pDays20} onChange={(e) => setPDays20(e.target.value)} className="lv-input" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-2)]">{t('结转上限(分)', 'Carry Cap(m)')}</label>
              <input type="number" value={pCarryCap} onChange={(e) => setPCarryCap(e.target.value)} className="lv-input" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-2)]">{t('结转有效(天)', 'Expiry(d)')}</label>
              <input type="number" value={pCarryDays} onChange={(e) => setPCarryDays(e.target.value)} className="lv-input" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-2)]">{t('负额上限(分)', 'Neg Limit(m)')}</label>
              <input type="number" value={pNegLimit} onChange={(e) => setPNegLimit(e.target.value)} className="lv-input" />
            </div>
          </div>
        </div>
      </Drawer>

      {/* Drawer: Pre-Activation Policy Impact Preview */}
      <Drawer
        open={impactOpen}
        onOpenChange={setImpactOpen}
        title={t('政策生效前影响名单试算', 'Pre-Activation Policy Impact Preview')}
        description={impactData ? `${impactData.policy.name} v${impactData.policy.version} · ${impactData.period_key}` : undefined}
        sizeClassName="md:max-w-[640px]"
        footer={
          impactData && impactData.policy.status !== 'active' ? (
            <button
              type="button"
              onClick={() => handleActivatePolicy(impactData.policy)}
              className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white lv-hover-primary"
            >
              <CheckCircle2 className="size-3.5" />
              {t('确认激活生效', 'Confirm Activation')}
            </button>
          ) : undefined
        }
      >
        {impactData && (
          <div className="space-y-3">
            {impactData.closed_period_protected && (
              <div className="rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
                {t(
                  `期间 ${impactData.period_key} 已完成年结关账，激活新政策将严格保护已关账期不被重算。`,
                  `Period ${impactData.period_key} is closed and protected from recalculation.`,
                )}
              </div>
            )}
            <div className="overflow-x-auto rounded-xl bg-[var(--block-2)]">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                    <th className="py-2 pl-3 pr-2 font-medium">{t('成员', 'Member')}</th>
                    <th className="py-2 px-2 font-medium text-right">{t('现行', 'Current')}</th>
                    <th className="py-2 px-2 font-medium text-right">{t('新政', 'Proposed')}</th>
                    <th className="py-2 px-2 font-medium text-right">{t('差额', 'Delta')}</th>
                    <th className="py-2 pl-2 pr-3 font-medium">{t('说明', 'Note')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)] tabular-nums">
                  {impactData.items.map((it) => (
                    <tr key={it.userid}>
                      <td className="py-2 pl-3 pr-2 font-medium whitespace-nowrap">{it.employee_name}</td>
                      <td className="py-2 px-2 text-right whitespace-nowrap">{it.current_minutes}m</td>
                      <td className="py-2 px-2 text-right whitespace-nowrap">{it.proposed_minutes}m</td>
                      <td
                        className={`py-2 px-2 text-right font-semibold whitespace-nowrap ${
                          it.delta_minutes > 0
                            ? 'text-[var(--primary-text)]'
                            : it.delta_minutes < 0
                              ? 'text-[var(--danger-text)]'
                              : 'text-[var(--text-3)]'
                        }`}
                      >
                        {it.delta_minutes > 0 ? `+${it.delta_minutes}m` : `${it.delta_minutes}m`}
                      </td>
                      <td className="py-2 pl-2 pr-3 text-[var(--text-2)]">{it.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  )
}
