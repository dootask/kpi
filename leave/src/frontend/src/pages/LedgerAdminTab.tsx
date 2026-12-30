import { useCallback, useEffect, useState } from 'react'
import {
  BellRing,
  Check,
  Download,
  ExternalLink,
  Plus,
  RefreshCw,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react'
import { apiGet, apiPatch, apiPost, downloadCsvAuth } from '@/lib/api'
import { confirmAction, createDisputeTaskSafe, showToast } from '@/lib/dootask'
import { fmtMinutes, useLocale, useT } from '@/lib/i18n'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { UserPickerField } from '@/components/UserPickerField'
import type {
  AdjustmentRequest,
  DepartmentLite,
  DepartmentReportRow,
  DisputeRecord,
  EmployeeProfile,
  LeaveType,
  SourceEventRecord,
} from '@/lib/types'

interface LedgerAdminTabProps {
  currentUserId: number
  isHr: boolean
  isReviewer: boolean
  employees: EmployeeProfile[]
  departments: DepartmentLite[]
  leaveTypes: LeaveType[]
  onRefreshAll: () => void
}

type SubTab = 'balances' | 'adjustments' | 'external' | 'disputes'

export function LedgerAdminTab({
  currentUserId,
  isHr,
  isReviewer,
  employees,
  departments,
  leaveTypes,
  onRefreshAll,
}: LedgerAdminTabProps) {
  const t = useT()
  const locale = useLocale()
  const [sub, setSub] = useState<SubTab>(isHr ? 'balances' : 'adjustments')
  const [deptFilter, setDeptFilter] = useState('')
  const [reportRows, setReportRows] = useState<DepartmentReportRow[]>([])
  const [adjustments, setAdjustments] = useState<AdjustmentRequest[]>([])
  const [events, setEvents] = useState<SourceEventRecord[]>([])
  const [disputes, setDisputes] = useState<DisputeRecord[]>([])

  // Drawers
  const [grantOpen, setGrantOpen] = useState(false)
  const [importGrantOpen, setImportGrantOpen] = useState(false)
  const [adjOpen, setAdjOpen] = useState(false)
  const [extImportOpen, setExtImportOpen] = useState(false)

  // Grant / Comp-Off form
  const [gUser, setGUser] = useState(employees[0]?.userid ?? 0)
  const [gType, setGType] = useState('comp_off')
  const [gSource, setGSource] = useState('comp_off')
  const [gMins, setGMins] = useState('240')
  const [gMult, setGMult] = useState('1.0')
  const [gExp, setGExp] = useState('2027-06-30')
  const [gNotes, setGNotes] = useState('')

  // Adjustment form
  const [aUser, setAUser] = useState(employees[0]?.userid ?? 0)
  const [aType, setAType] = useState('annual')
  const [aDelta, setADelta] = useState('480')
  const [aExp, setAExp] = useState('2026-12-31')
  const [aReason, setAReason] = useState('')

  // CSV Import Opening Grants
  const [grantCsv, setGrantCsv] = useState(
    'user_key,leave_type_code,minutes,effective_date,expiry_date,source_ref,notes\nEMP-1002,annual,480,2026-01-01,2026-12-31,INIT-2026,期初导入年假1天',
  )
  const [grantPreview, setGrantPreview] = useState<{ imported: number; failed: number; rows: Array<Record<string, unknown>> } | null>(null)

  // CSV Import External Approved Leave
  const [extCsv, setExtCsv] = useState(
    'external_id,external_version,user_key,leave_type_code,start_at,end_at,minutes,event_type\nAPR-2026-101,v1,EMP-1001,annual,2026-06-05T14:00,2026-06-08T13:00,0,approve',
  )
  const [extPreview, setExtPreview] = useState<{ applied: number; duplicates: number; exceptions: number } | null>(null)

  const loadData = useCallback(async () => {
    try {
      const jobs: Promise<unknown>[] = []
      if (isHr) {
        const qs = deptFilter ? `?department_id=${deptFilter}` : ''
        jobs.push(
          apiGet<{ rows: DepartmentReportRow[] }>(`/reports/department${qs}`).then((r) =>
            setReportRows(r.rows ?? []),
          ),
        )
        jobs.push(
          apiGet<{ events: SourceEventRecord[] }>('/source-events').then((r) =>
            setEvents(r.events ?? []),
          ),
        )
        jobs.push(
          apiGet<{ disputes: DisputeRecord[] }>('/disputes').then((r) =>
            setDisputes(r.disputes ?? []),
          ),
        )
      }
      if (isHr || isReviewer) {
        jobs.push(
          apiGet<{ adjustments: AdjustmentRequest[] }>('/adjustments').then((r) =>
            setAdjustments(r.adjustments ?? []),
          ),
        )
      }
      await Promise.all(jobs)
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }, [isHr, isReviewer, deptFilter])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const empName = (uid: number) =>
    employees.find((e) => e.userid === uid)?.name || `#${uid}`

  async function handleCreateGrant() {
    try {
      await apiPost('/grants', {
        userid: gUser,
        leave_type_code: gType,
        source_type: gSource,
        minutes: Number(gMins) || 0,
        multiplier: Number(gMult) || 1.0,
        expiry_date: gExp,
        notes: gNotes,
      })
      await showToast('success', t('已发放额度分桶', 'Bucket granted'))
      setGrantOpen(false)
      void loadData()
      onRefreshAll()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleImportGrants(commit: boolean) {
    try {
      const res = await apiPost<{ imported: number; failed: number; rows: Array<Record<string, unknown>> }>(
        '/grants/import-csv',
        { csv: grantCsv, commit },
      )
      setGrantPreview(res)
      if (commit) {
        await showToast('success', t(`导入完成：成功 ${res.imported} 条，失败 ${res.failed} 条`, `Imported ${res.imported}, failed ${res.failed}`))
        setImportGrantOpen(false)
        void loadData()
        onRefreshAll()
      }
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleInitiateAdjustment() {
    if (!aReason.trim()) {
      await showToast('warning', t('请填写调账原因', 'Reason is required'))
      return
    }
    try {
      await apiPost('/adjustments', {
        userid: aUser,
        leave_type_code: aType,
        delta_minutes: Number(aDelta) || 0,
        expiry_date: aExp,
        reason: aReason.trim(),
      })
      await showToast('success', t('已提交调账单，等待其他复核人审批', 'Adjustment submitted for independent review'))
      setAReason('')
      setAdjOpen(false)
      void loadData()
      onRefreshAll()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleReviewAdjustment(adj: AdjustmentRequest, decision: 'approve' | 'reject') {
    if (adj.initiator_userid === currentUserId) {
      await showToast('error', t('双人复核禁止发起人自审', 'Initiator cannot self-review'))
      return
    }
    const ok = await confirmAction({
      title: decision === 'approve' ? t('确认批准调账', 'Approve Adjustment') : t('确认驳回调账', 'Reject Adjustment'),
      content: t(
        `成员：${empName(adj.userid)}，假种：${adj.leave_type_code}，变动：${adj.delta_minutes > 0 ? '+' : ''}${adj.delta_minutes} 分钟。原因：${adj.reason}`,
        `Member: ${empName(adj.userid)}, Type: ${adj.leave_type_code}, Delta: ${adj.delta_minutes}m. Reason: ${adj.reason}`,
      ),
      okType: decision === 'approve' ? 'primary' : 'danger',
    })
    if (!ok) return
    try {
      await apiPost(`/adjustments/${adj.id}/review`, {
        decision,
        review_note: decision === 'approve' ? t('双人复核通过', 'Approved') : t('复核驳回', 'Rejected'),
      })
      await showToast('success', decision === 'approve' ? t('已复核入账', 'Approved & posted') : t('已驳回', 'Rejected'))
      void loadData()
      onRefreshAll()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleExtImport(commit: boolean) {
    try {
      const res = await apiPost<{ applied: number; duplicates: number; exceptions: number }>(
        '/source-events/import-csv',
        { csv: extCsv, source_system: 'approve_csv', commit },
      )
      setExtPreview(res)
      if (commit) {
        await showToast(
          'success',
          t(
            `对账完成：入账 ${res.applied}，重复跳过 ${res.duplicates}，异常 ${res.exceptions}`,
            `Done: applied ${res.applied}, duplicates ${res.duplicates}, exceptions ${res.exceptions}`,
          ),
        )
        setExtImportOpen(false)
        void loadData()
        onRefreshAll()
      }
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleResolveEvent(ev: SourceEventRecord) {
    try {
      await apiPost(`/source-events/${ev.id}/resolve`, {
        resolution: t('HR 已人工核对处理', 'Manually resolved by HR'),
      })
      await showToast('success', t('已标记为已解决', 'Marked resolved'))
      void loadData()
      onRefreshAll()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleDisputeToTask(d: DisputeRecord) {
    const created = await createDisputeTaskSafe({
      name: `[假期异议] ${empName(d.userid)} - ${d.title}`,
      lines: [
        `异议编号：${d.id}`,
        `提交人：${empName(d.userid)}`,
        `涉及假种：${d.leave_type_code}`,
        `期望更正：${d.expected_minutes} 分钟`,
        '',
        `详细说明：${d.description || '无'}`,
      ],
      owner: [currentUserId],
    })
    if (!created) {
      await showToast('info', t('未创建任务（已取消或当前不在工作台宿主内）', 'Task not created (cancelled or standalone)'))
      return
    }
    try {
      await apiPatch(`/disputes/${d.id}`, {
        status: 'in_progress',
        resolution_note: t(`已关联工作台任务 #${created.taskId}`, `Linked task #${created.taskId}`),
        task_id: created.taskId,
        task_name: created.taskName,
      })
      await showToast('success', t(`已转任务 #${created.taskId}`, `Created task #${created.taskId}`))
      void loadData()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleResolveDispute(d: DisputeRecord) {
    try {
      await apiPatch(`/disputes/${d.id}`, {
        status: 'resolved',
        resolution_note: t('已核查并完成处理', 'Verified and resolved'),
      })
      await showToast('success', t('异议已标记解决', 'Dispute resolved'))
      void loadData()
      onRefreshAll()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleExpiryScan() {
    try {
      const res = await apiPost<{ expired_buckets: number; reminders_sent: number }>('/alerts/scan', {})
      await showToast(
        'success',
        t(
          `巡检完成：到期清理 ${res.expired_buckets} 桶，发送预警 ${res.reminders_sent} 条`,
          `Scan done: ${res.expired_buckets} expired, ${res.reminders_sent} reminders sent`,
        ),
      )
      void loadData()
      onRefreshAll()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleSyncOrg() {
    try {
      const res = await apiPost<{ created: number; updated: number }>('/org/sync', {})
      await showToast('success', t(`同步完成：新增 ${res.created}，更新 ${res.updated}`, `Synced: +${res.created}, ~${res.updated}`))
      void loadData()
      onRefreshAll()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  const pendingAdjCount = adjustments.filter((a) => a.status === 'pending').length
  const exceptionCount = events.filter((e) => e.status === 'exception' || e.status === 'pending_order').length
  const openDisputeCount = disputes.filter((d) => d.status === 'open' || d.status === 'in_progress').length

  return (
    <div className="space-y-4">
      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 overflow-x-auto lv-no-scrollbar max-w-full">
          {isHr && (
            <button
              type="button"
              onClick={() => setSub('balances')}
              className={`inline-flex h-[28px] items-center rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                sub === 'balances' ? 'bg-[var(--segment)] text-[var(--text)]' : 'text-[var(--text-2)]'
              }`}
              style={sub === 'balances' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              {t('余额与预警', 'Balances & Expiry')}
            </button>
          )}
          <button
            type="button"
            onClick={() => setSub('adjustments')}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
              sub === 'adjustments' ? 'bg-[var(--segment)] text-[var(--text)]' : 'text-[var(--text-2)]'
            }`}
            style={sub === 'adjustments' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            <span className="leading-none">{t('调账复核', 'Adjustments')}</span>
            {pendingAdjCount > 0 && (
              <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                <span>{pendingAdjCount}</span>
              </span>
            )}
          </button>
          {isHr && (
            <>
              <button
                type="button"
                onClick={() => setSub('external')}
                className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                  sub === 'external' ? 'bg-[var(--segment)] text-[var(--text)]' : 'text-[var(--text-2)]'
                }`}
                style={sub === 'external' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <span className="leading-none">{t('外部对账', 'External Sync')}</span>
                {exceptionCount > 0 && (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
                    <span>{exceptionCount}</span>
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setSub('disputes')}
                className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                  sub === 'disputes' ? 'bg-[var(--segment)] text-[var(--text)]' : 'text-[var(--text-2)]'
                }`}
                style={sub === 'disputes' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <span className="leading-none">{t('员工异议', 'Disputes')}</span>
                {openDisputeCount > 0 && (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--info-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--info-text)]">
                    <span>{openDisputeCount}</span>
                  </span>
                )}
              </button>
            </>
          )}
        </div>

        {/* Context Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {sub === 'balances' && isHr && (
            <>
              <AppSelect
                variant="pill"
                value={deptFilter}
                onValueChange={setDeptFilter}
                options={[
                  { value: '', label: t('全部部门', 'All Depts') },
                  ...departments.map((d) => ({ value: String(d.id), label: d.name })),
                ]}
              />
              <button
                type="button"
                onClick={() => setGrantOpen(true)}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white lv-hover-primary whitespace-nowrap"
              >
                <Plus className="size-3.5" />
                <span>{t('补发 / 换休', 'Grant / Comp-Off')}</span>
              </button>
              <button
                type="button"
                onClick={() => setImportGrantOpen(true)}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] lv-hover-block whitespace-nowrap"
              >
                <Upload className="size-3.5" />
                <span>{t('期初 CSV', 'Import CSV')}</span>
              </button>
              <button
                type="button"
                onClick={handleExpiryScan}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] lv-hover-block whitespace-nowrap"
              >
                <BellRing className="size-3.5" />
                <span>{t('到期巡检', 'Expiry Scan')}</span>
              </button>
              <button
                type="button"
                onClick={handleSyncOrg}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] lv-hover-block whitespace-nowrap"
              >
                <RefreshCw className="size-3.5" />
                <span>{t('同步组织', 'Sync Org')}</span>
              </button>
              <button
                type="button"
                onClick={() => downloadCsvAuth('/reports/department?format=csv', 'department-leave-report.csv')}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] lv-hover-block whitespace-nowrap"
              >
                <Download className="size-3.5" />
                <span>CSV</span>
              </button>
            </>
          )}
          {sub === 'adjustments' && isHr && (
            <button
              type="button"
              onClick={() => setAdjOpen(true)}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white lv-hover-primary whitespace-nowrap"
            >
              <Plus className="size-3.5" />
              <span>{t('发起调账', 'New Adjustment')}</span>
            </button>
          )}
          {sub === 'external' && isHr && (
            <button
              type="button"
              onClick={() => setExtImportOpen(true)}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white lv-hover-primary whitespace-nowrap"
            >
              <Upload className="size-3.5" />
              <span>{t('导入外部已批单 CSV', 'Import Approved CSV')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Sub-view 1: Department Balances & Expiry */}
      {sub === 'balances' && (
        <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                  <th className="py-2.5 pl-4 pr-2 font-medium whitespace-nowrap">{t('成员', 'Employee')}</th>
                  <th className="py-2.5 px-2 font-medium whitespace-nowrap">{t('部门', 'Department')}</th>
                  <th className="py-2.5 px-2 font-medium whitespace-nowrap">{t('假种', 'Leave Type')}</th>
                  <th className="py-2.5 px-2 font-medium text-right whitespace-nowrap">{t('可用余额', 'Available')}</th>
                  <th className="py-2.5 px-2 font-medium text-right whitespace-nowrap">{t('冻结', 'Held')}</th>
                  <th className="py-2.5 px-2 font-medium text-right whitespace-nowrap">{t('30天内到期', 'Expiring 30d')}</th>
                  <th className="py-2.5 pl-2 pr-4 font-medium whitespace-nowrap">{t('最近到期日', 'Next Expiry')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)]">
                {reportRows.map((r, i) => (
                  <tr key={`${r.userid}_${r.balance.leave_type_code}_${i}`} className="lv-hover-block">
                    <td className="py-2.5 pl-4 pr-2 font-medium whitespace-nowrap">
                      {r.name} <span className="text-[var(--text-3)] font-normal">{r.employee_no}</span>
                    </td>
                    <td className="py-2.5 px-2 text-[var(--text-2)] whitespace-nowrap">{r.department_name}</td>
                    <td className="py-2.5 px-2 whitespace-nowrap">
                      {locale === 'zh' ? r.balance.leave_type_name_zh : r.balance.leave_type_name_en}
                    </td>
                    <td className="py-2.5 px-2 text-right font-semibold tabular-nums whitespace-nowrap text-[var(--primary-text)]">
                      {fmtMinutes(r.balance.available_minutes, locale, r.balance.unit_minutes)}
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap text-[var(--text-2)]">
                      {r.balance.held_minutes}m
                    </td>
                    <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap">
                      {r.balance.expiring_30d_minutes > 0 ? (
                        <span className="font-semibold text-[var(--warning-text)]">
                          {r.balance.expiring_30d_minutes}m
                        </span>
                      ) : (
                        <span className="text-[var(--text-3)]">—</span>
                      )}
                    </td>
                    <td className="py-2.5 pl-2 pr-4 tabular-nums whitespace-nowrap text-[var(--text-3)]">
                      {r.balance.next_expiry_date || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="md:hidden divide-y divide-[var(--separator)]">
            {reportRows.map((r, i) => (
              <div key={`${r.userid}_${r.balance.leave_type_code}_${i}`} className="p-3.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">{r.name} · {locale === 'zh' ? r.balance.leave_type_name_zh : r.balance.leave_type_name_en}</span>
                  <span className="text-xs font-semibold tabular-nums text-[var(--primary-text)]">
                    {fmtMinutes(r.balance.available_minutes, locale, r.balance.unit_minutes)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-x-3 text-[11px] text-[var(--text-3)] tabular-nums">
                  <span>{r.department_name}</span>
                  <span>{t('冻结', 'Held')} {r.balance.held_minutes}m</span>
                  {r.balance.expiring_30d_minutes > 0 && (
                    <span className="text-[var(--warning-text)]">
                      {t('30天到期', 'Exp 30d')} {r.balance.expiring_30d_minutes}m
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Sub-view 2: Dual-Review Adjustments */}
      {sub === 'adjustments' && (
        <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          <div className="px-4 py-3 border-b border-[var(--separator)] flex items-center justify-between">
            <span className="text-xs font-semibold">{t('手工调账双人复核队列', 'Dual-Review Adjustment Queue')}</span>
            <span className="text-[11px] text-[var(--warning-text)]">
              {t('严禁发起人自审，需独立复核人批准后生效', 'Initiator self-review strictly forbidden')}
            </span>
          </div>
          {adjustments.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--text-3)]">{t('暂无调账记录', 'No adjustments')}</div>
          ) : (
            <div className="divide-y divide-[var(--separator)]">
              {adjustments.map((a) => {
                const isSelf = a.initiator_userid === currentUserId
                return (
                  <div key={a.id} className="p-4 flex flex-wrap items-center justify-between gap-3 lv-hover-block">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold">{empName(a.userid)}</span>
                        <span className="rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px]">{a.leave_type_code}</span>
                        <span
                          className={`text-xs font-bold tabular-nums ${
                            a.delta_minutes > 0 ? 'text-[var(--primary-text)]' : 'text-[var(--danger-text)]'
                          }`}
                        >
                          {a.delta_minutes > 0 ? `+${a.delta_minutes}m` : `${a.delta_minutes}m`}
                        </span>
                        <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                          {a.status}
                        </span>
                      </div>
                      <div className="text-xs text-[var(--text-2)]">{a.reason}</div>
                      <div className="flex flex-wrap gap-x-3 text-[11px] text-[var(--text-3)] tabular-nums">
                        <span>{t('发起人', 'Initiator')}: {empName(a.initiator_userid)}</span>
                        {a.reviewer_userid > 0 && (
                          <span>{t('复核人', 'Reviewer')}: {empName(a.reviewer_userid)}</span>
                        )}
                        {a.expiry_date && <span>{t('有效期至', 'Expires')}: {a.expiry_date}</span>}
                      </div>
                    </div>

                    {a.status === 'pending' && isReviewer && (
                      <div className="flex items-center gap-2 shrink-0">
                        {isSelf ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-[var(--warning-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--warning-text)]">
                            <ShieldAlert className="size-3.5" />
                            {t('本人发起 · 禁止自审', 'Own request · No self-review')}
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleReviewAdjustment(a, 'approve')}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white lv-hover-primary"
                            >
                              <Check className="size-3.5" />
                              {t('批准', 'Approve')}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReviewAdjustment(a, 'reject')}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                            >
                              <X className="size-3.5" />
                              {t('驳回', 'Reject')}
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Sub-view 3: External Approved Leave Sync & Exceptions */}
      {sub === 'external' && (
        <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          <div className="px-4 py-3 border-b border-[var(--separator)] flex items-center justify-between">
            <span className="text-xs font-semibold">{t('外部审批单对账与异常队列', 'External Leave Reconciliation & Exceptions')}</span>
            <span className="text-[11px] text-[var(--text-3)]">
              {t('来源+单号+版本幂等防重；余额不足/离职自动拦截不透支', 'Idempotent deduplication; blocks silent overdraft')}
            </span>
          </div>
          {events.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--text-3)]">{t('暂无外部同步记录', 'No external sync events')}</div>
          ) : (
            <div className="divide-y divide-[var(--separator)]">
              {events.map((ev) => (
                <div key={ev.id} className="p-4 flex flex-wrap items-center justify-between gap-3 lv-hover-block">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold">
                        {ev.source_system}:{ev.external_id}:{ev.external_version}
                      </span>
                      <span className="rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px]">{ev.event_type}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          ev.status === 'applied' || ev.status === 'resolved'
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : ev.status === 'pending_order'
                              ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                              : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                        }`}
                      >
                        {ev.status}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--text-2)] tabular-nums">
                      {ev.userid > 0 ? empName(ev.userid) : ev.employee_no || '—'} · {ev.leave_type_code} · {ev.start_at} → {ev.end_at} ({ev.requested_minutes}m)
                    </div>
                    {ev.exception_message && (
                      <div className="text-[11px] text-[var(--danger-text)]">
                        [{ev.exception_code}] {ev.exception_message}
                      </div>
                    )}
                  </div>
                  {(ev.status === 'exception' || ev.status === 'pending_order') && (
                    <button
                      type="button"
                      onClick={() => handleResolveEvent(ev)}
                      className="inline-flex h-8 shrink-0 items-center rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] lv-hover-fill"
                    >
                      {t('标记已解决', 'Resolve')}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Sub-view 4: Employee Disputes */}
      {sub === 'disputes' && (
        <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          <div className="px-4 py-3 border-b border-[var(--separator)]">
            <span className="text-xs font-semibold">{t('员工余额异议处理台', 'Employee Balance Disputes')}</span>
          </div>
          {disputes.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--text-3)]">{t('暂无待处理异议', 'No disputes')}</div>
          ) : (
            <div className="divide-y divide-[var(--separator)]">
              {disputes.map((d) => (
                <div key={d.id} className="p-4 flex flex-wrap items-center justify-between gap-3 lv-hover-block">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold">{d.title}</span>
                      <span className="text-[11px] text-[var(--text-3)]">{empName(d.userid)} · {d.leave_type_code}</span>
                      <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px]">{d.status}</span>
                      {d.task_id > 0 && (
                        <span className="rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[11px] text-[var(--info-text)]">
                          Task #{d.task_id}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--text-2)]">{d.description || '—'}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {d.task_id === 0 && d.status !== 'resolved' && (
                      <button
                        type="button"
                        onClick={() => handleDisputeToTask(d)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--info-soft)] px-3 text-xs font-medium text-[var(--info-text)]"
                      >
                        <ExternalLink className="size-3.5" />
                        {t('转工作台任务', 'Create Task')}
                      </button>
                    )}
                    {d.status !== 'resolved' && (
                      <button
                        type="button"
                        onClick={() => handleResolveDispute(d)}
                        className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white lv-hover-primary"
                      >
                        {t('解决', 'Resolve')}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Drawer: Manual Grant / Comp-Off */}
      <Drawer
        open={grantOpen}
        onOpenChange={setGrantOpen}
        title={t('补发额度 / 加班换休', 'Grant Balance / Comp-Off')}
        footer={
          <>
            <button type="button" onClick={() => setGrantOpen(false)} className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text-2)]">{t('取消', 'Cancel')}</button>
            <button type="button" onClick={handleCreateGrant} className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white lv-hover-primary">{t('确认发放', 'Grant')}</button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">{t('目标成员', 'Member')}</label>
            <UserPickerField value={gUser} employees={employees} onChange={(id) => setGUser(id)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">{t('假种', 'Leave Type')}</label>
              <AppSelect value={gType} onValueChange={setGType} options={leaveTypes.map((lt) => ({ value: lt.code, label: locale === 'zh' ? lt.name_zh : lt.name_en }))} />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">{t('来源类型', 'Source')}</label>
              <AppSelect value={gSource} onValueChange={setGSource} options={[{ value: 'comp_off', label: t('加班换休', 'Comp-Off') }, { value: 'grant', label: t('人工补发', 'Manual Grant') }, { value: 'opening', label: t('期初余额', 'Opening') }]} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">{t('原始时长（分钟）', 'Minutes')}</label>
              <input type="number" value={gMins} onChange={(e) => setGMins(e.target.value)} className="lv-input" />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">{t('调休倍率', 'Multiplier')}</label>
              <input type="number" step="0.5" value={gMult} onChange={(e) => setGMult(e.target.value)} className="lv-input" />
            </div>
          </div>
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">{t('到期日（留空长期有效）', 'Expiry Date')}</label>
            <input type="date" value={gExp} onChange={(e) => setGExp(e.target.value)} className="lv-input" />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">{t('备注', 'Notes')}</label>
            <input type="text" value={gNotes} onChange={(e) => setGNotes(e.target.value)} className="lv-input" placeholder={t('例如：周末发版值班换休', 'e.g. Weekend release comp-off')} />
          </div>
        </div>
      </Drawer>

      {/* Drawer: Opening Balance CSV Import */}
      <Drawer
        open={importGrantOpen}
        onOpenChange={setImportGrantOpen}
        title={t('期初分桶 CSV 批量导入', 'Opening Balance CSV Import')}
        description={t('格式：user_key,leave_type_code,minutes,effective_date,expiry_date,source_ref,notes', 'Columns: user_key,leave_type_code,minutes,effective_date,expiry_date,source_ref,notes')}
        footer={
          <>
            <button type="button" onClick={() => handleImportGrants(false)} className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]">{t('校验预览', 'Preview')}</button>
            <button type="button" onClick={() => handleImportGrants(true)} className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white lv-hover-primary">{t('确认导入', 'Commit Import')}</button>
          </>
        }
      >
        <div className="space-y-3">
          <textarea value={grantCsv} onChange={(e) => setGrantCsv(e.target.value)} rows={8} className="lv-textarea font-mono text-xs" />
          {grantPreview && (
            <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1">
              <div className="font-semibold">
                {t(`预览结果：有效 ${grantPreview.imported} 条，错误 ${grantPreview.failed} 条`, `Preview: ${grantPreview.imported} valid, ${grantPreview.failed} errors`)}
              </div>
            </div>
          )}
        </div>
      </Drawer>

      {/* Drawer: Initiate Dual-Review Adjustment */}
      <Drawer
        open={adjOpen}
        onOpenChange={setAdjOpen}
        title={t('发起调账申请（双人复核）', 'Initiate Dual-Review Adjustment')}
        description={t('提交后需由另一位独立复核人审批生效，本人不可自审', 'Requires an independent reviewer; initiator cannot self-review')}
        footer={
          <>
            <button type="button" onClick={() => setAdjOpen(false)} className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text-2)]">{t('取消', 'Cancel')}</button>
            <button type="button" onClick={handleInitiateAdjustment} className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white lv-hover-primary">{t('提交复核', 'Submit')}</button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">{t('调账成员', 'Member')}</label>
            <UserPickerField value={aUser} employees={employees} onChange={(id) => setAUser(id)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">{t('假种', 'Leave Type')}</label>
              <AppSelect value={aType} onValueChange={setAType} options={leaveTypes.map((lt) => ({ value: lt.code, label: locale === 'zh' ? lt.name_zh : lt.name_en }))} />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">{t('增减分钟（正增负减）', 'Delta Minutes (+/-)')}</label>
              <input type="number" value={aDelta} onChange={(e) => setADelta(e.target.value)} className="lv-input" />
            </div>
          </div>
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">{t('调增有效期至（可选）', 'Expiry Date (if positive)')}</label>
            <input type="date" value={aExp} onChange={(e) => setAExp(e.target.value)} className="lv-input" />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">{t('调账原因（必填）', 'Reason (Required)')}</label>
            <textarea value={aReason} onChange={(e) => setAReason(e.target.value)} className="lv-textarea" placeholder={t('请写明调账依据与核算说明', 'Explain audit basis for adjustment')} />
          </div>
        </div>
      </Drawer>

      {/* Drawer: External Approved Leave CSV Import */}
      <Drawer
        open={extImportOpen}
        onOpenChange={setExtImportOpen}
        title={t('外部已批单 CSV 对账导入', 'External Approved Leave CSV Sync')}
        description={t('按 来源+外部单号+版本 幂等防重；余额不足与离职单自动进异常队列', 'Idempotent by source+id+version; anomalies route to exception queue')}
        footer={
          <>
            <button type="button" onClick={() => handleExtImport(false)} className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]">{t('预检去重', 'Dry-Run Check')}</button>
            <button type="button" onClick={() => handleExtImport(true)} className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white lv-hover-primary">{t('执行对账入账', 'Commit Sync')}</button>
          </>
        }
      >
        <div className="space-y-3">
          <textarea value={extCsv} onChange={(e) => setExtCsv(e.target.value)} rows={8} className="lv-textarea font-mono text-xs" />
          {extPreview && (
            <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs">
              {t(
                `预检结果：待入账 ${extPreview.applied}，重复跳过 ${extPreview.duplicates}，异常 ${extPreview.exceptions}`,
                `Result: ready ${extPreview.applied}, duplicates ${extPreview.duplicates}, exceptions ${extPreview.exceptions}`,
              )}
            </div>
          )}
        </div>
      </Drawer>
    </div>
  )
}
