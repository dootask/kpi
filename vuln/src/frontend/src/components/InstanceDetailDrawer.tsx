import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  GitBranch,
  Layers,
  RefreshCw,
  Scissors,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Wrench,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { PriorityBadge, StatusBadge } from '@/components/Badges'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import {
  confirmAction,
  createHostRemediationTask,
  pickHostUser,
  showToast,
} from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { TriagePreview, UserProfile, VulnInstance } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

interface InstanceDetailDrawerProps {
  open: boolean
  instanceId: string | null
  user: UserProfile | null
  onOpenChange: (open: boolean) => void
  onChanged: () => void
}

type ActionPanel =
  | null
  | 'triage'
  | 'assign'
  | 'fix'
  | 'retest'
  | 'extension'
  | 'exception'
  | 'reopen'
  | 'split'

export default function InstanceDetailDrawer({
  open,
  instanceId,
  user,
  onOpenChange,
  onChanged,
}: InstanceDetailDrawerProps) {
  const { locale, t } = useI18n()
  const [detail, setDetail] = useState<VulnInstance | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [panel, setPanel] = useState<ActionPanel>(null)
  const [triagePreview, setTriagePreview] = useState<TriagePreview | null>(null)

  // Form states
  const [priority, setPriority] = useState('high')
  const [slaDue, setSlaDue] = useState('')
  const [reason, setReason] = useState('')
  const [ownerId, setOwnerId] = useState('')
  const [ownerName, setOwnerName] = useState('')
  const [changeRef, setChangeRef] = useState('')
  const [fixEvidence, setFixEvidence] = useState('')
  const [retestResult, setRetestResult] = useState<'passed' | 'failed'>('passed')
  const [coverageManifest, setCoverageManifest] = useState('')
  const [retestNotes, setRetestNotes] = useState('')
  const [extDate, setExtDate] = useState('')
  const [excType, setExcType] = useState<'accepted_risk' | 'false_positive'>('accepted_risk')
  const [excControl, setExcControl] = useState('')
  const [excExpires, setExcExpires] = useState('')
  const [splitObsIds, setSplitObsIds] = useState<Array<string>>([])
  const [splitLocation, setSplitLocation] = useState('')

  const display = useFrozenSnapshot(detail, open)

  useEffect(() => {
    if (!open || !instanceId) return
    let cancelled = false
    setLoading(true)
    setPanel(null)
    setTriagePreview(null)
    api
      .getInstance(instanceId)
      .then((res) => {
        if (!cancelled) {
          setDetail(res)
          setPriority(res.priority === 'unknown' ? 'high' : res.priority)
          setSlaDue(res.sla_due)
          setOwnerId(res.owner_id ? String(res.owner_id) : '')
          setOwnerName(res.owner_name || '')
          setSplitObsIds([])
        }
      })
      .catch((err) => {
        if (!cancelled) void showToast('error', String(err?.message || err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, instanceId])

  async function reload() {
    if (!instanceId) return
    const fresh = await api.getInstance(instanceId)
    setDetail(fresh)
    setPanel(null)
    setReason('')
    onChanged()
  }

  async function openTriagePanel() {
    if (!display) return
    setPanel('triage')
    setPriority(display.priority === 'unknown' ? 'high' : display.priority)
    setSlaDue(display.sla_due || '')
    setReason('')
    try {
      const prev = await api.previewTriage(display.id)
      setTriagePreview(prev)
      if (display.priority === 'unknown') {
        setPriority(prev.suggested_priority)
        setSlaDue(prev.suggested_sla_due)
      }
    } catch {
      // ignore preview error
    }
  }

  async function handleTriage() {
    if (!display) return
    if (!reason.trim()) {
      void showToast('warning', locale === 'zh' ? '请填写分流分级理由' : 'Triage reason is required')
      return
    }
    setBusy(true)
    try {
      await api.triageInstance(display.id, {
        priority,
        sla_due: slaDue || undefined,
        reason: reason.trim(),
        expected_version: display.version,
      })
      void showToast('success', locale === 'zh' ? '已完成漏洞分级分流' : 'Instance triaged')
      await reload()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function handlePickOwner() {
    const picked = await pickHostUser(Number(ownerId) || undefined)
    if (picked) {
      setOwnerId(String(picked.id))
      setOwnerName(picked.name)
    }
  }

  async function handleAssign() {
    if (!display) return
    const oid = Number(ownerId)
    if (!oid || oid <= 0) {
      void showToast('warning', locale === 'zh' ? '请选择或输入有效责任人' : 'Select a valid owner')
      return
    }
    setBusy(true)
    try {
      await api.assignOwner(display.id, {
        owner_id: oid,
        owner_name: ownerName.trim() || `Member #${oid}`,
        reason: reason.trim(),
        expected_version: display.version,
      })
      void showToast('success', locale === 'zh' ? '已分派责任人' : 'Owner assigned')
      await reload()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function handleStartFix() {
    if (!display) return
    setBusy(true)
    try {
      await api.startRemediation(display.id, {
        note: locale === 'zh' ? '开始进入补丁/配置修复阶段' : 'Started remediation',
        expected_version: display.version,
      })
      void showToast('success', locale === 'zh' ? '已进入修复中状态' : 'Remediation started')
      await reload()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function handleSubmitFix() {
    if (!display) return
    if (!changeRef.trim() && !fixEvidence.trim()) {
      void showToast('warning', locale === 'zh' ? '请填写变更单号或修复证据' : 'Change reference or evidence required')
      return
    }
    setBusy(true)
    try {
      await api.submitFix(display.id, {
        change_ref: changeRef.trim(),
        fix_evidence: fixEvidence.trim(),
        expected_version: display.version,
      })
      void showToast('success', locale === 'zh' ? '已提交修复证据，等待独立复测人核验' : 'Fix submitted for independent retest')
      await reload()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function handleVerifyRetest() {
    if (!display) return
    if (!coverageManifest.trim()) {
      void showToast('warning', locale === 'zh' ? '请填写复测覆盖范围说明' : 'Coverage manifest is required')
      return
    }
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认提交独立复测结论' : 'Confirm Independent Retest',
      content:
        retestResult === 'passed'
          ? locale === 'zh'
            ? `确认将 ${display.instance_code} 标记为“已验证修复”？该结论将写入审计日志并计入周期修复耗时。`
            : `Mark ${display.instance_code} as verified resolved?`
          : locale === 'zh'
            ? `确认将 ${display.instance_code} 判为复测不通过并退回修复中？`
            : `Return ${display.instance_code} to remediating?`,
      okType: retestResult === 'passed' ? 'primary' : 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.verifyRetest(display.id, {
        coverage_manifest: coverageManifest.trim(),
        result: retestResult,
        notes: retestNotes.trim(),
        expected_version: display.version,
      })
      void showToast('success', locale === 'zh' ? '独立复测结论已记录' : 'Retest recorded')
      await reload()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function handleExtension() {
    if (!display) return
    if (!extDate || !reason.trim()) {
      void showToast('warning', locale === 'zh' ? '请填写新期限与延期理由' : 'New SLA date and reason required')
      return
    }
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认批准 SLA 延期' : 'Approve SLA Extension',
      content:
        locale === 'zh'
          ? `批准延期至 ${extDate} 后，原始冻结期限 (${display.original_sla_due}) 仍将永久保留用于准时率统计。`
          : `Original baseline (${display.original_sla_due}) remains preserved in on-time metrics.`,
      okType: 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.approveExtension(display.id, {
        new_sla_due: extDate,
        reason: reason.trim(),
        expected_version: display.version,
      })
      void showToast('success', locale === 'zh' ? '已批准 SLA 延期（原期限已保留）' : 'SLA extension approved')
      await reload()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function handleRequestException() {
    if (!display) return
    if (!reason.trim()) {
      void showToast('warning', locale === 'zh' ? '请填写申请理由' : 'Reason is required')
      return
    }
    if (excType === 'accepted_risk' && !excExpires) {
      void showToast('warning', locale === 'zh' ? '风险接受必须填写到期日' : 'Expiration date is required for accepted risk')
      return
    }
    setBusy(true)
    try {
      await api.requestException(display.id, {
        type: excType,
        reason: reason.trim(),
        compensating_control: excControl.trim(),
        expires_at: excType === 'accepted_risk' ? excExpires : undefined,
        expected_version: display.version,
      })
      void showToast('success', locale === 'zh' ? '已提交豁免/误报申请，等待独立审批' : 'Exception submitted for approval')
      await reload()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function handleReopen() {
    if (!display) return
    if (!reason.trim()) {
      void showToast('warning', locale === 'zh' ? '请填写复发依据与原因' : 'Recurrence evidence is required')
      return
    }
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认复发重开新周期' : 'Confirm Recurrence Reopen',
      content:
        locale === 'zh'
          ? `重开将开启第 ${display.cycle_no + 1} 修复周期，并永久保留第 ${display.cycle_no} 周期的历史修复耗时与首次发现时间。`
          : `Opens cycle #${display.cycle_no + 1} while preserving prior cycle metrics.`,
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.reopenInstance(display.id, {
        reason: reason.trim(),
        expected_version: display.version,
      })
      void showToast('success', locale === 'zh' ? '已开启新复发周期' : 'Reopened new cycle')
      await reload()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function handleSplit() {
    if (!display) return
    if (splitObsIds.length === 0) {
      void showToast('warning', locale === 'zh' ? '请至少勾选 1 条需拆出的扫描观察' : 'Select at least 1 observation to split')
      return
    }
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认拆分误合并观察' : 'Confirm Split Observations',
      content:
        locale === 'zh'
          ? `将选中的 ${splitObsIds.length} 条扫描观察拆分为独立漏洞实例，并记录审计别名，不会丢失任何来源行。`
          : `Split ${splitObsIds.length} observation(s) into a new instance with audit aliases.`,
      okType: 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      const created = await api.splitInstance(display.id, {
        observation_ids: splitObsIds,
        component_location: splitLocation.trim() || undefined,
        reason: reason.trim() || '拆分误合并观察',
      })
      void showToast(
        'success',
        locale === 'zh'
          ? `已拆出新实例 ${created.instance_code}`
          : `Created split instance ${created.instance_code}`,
      )
      await reload()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateTask() {
    if (!display) return
    const taskId = await createHostRemediationTask({
      name: `[${display.instance_code}] ${display.title}`,
      lines: [
        `系统：${display.system_code} ${display.system_name}`,
        `规则：${display.rule_key}${display.cve ? ` (${display.cve})` : ''}`,
        `脱敏定位：${display.locator_redacted} / ${display.component_location}`,
        `优先级：${display.priority} · SLA 期限：${display.sla_due}`,
        `说明：本任务仅作协作跟踪，漏洞关闭仍须经安全运营独立复测核验。`,
      ],
      ownerId: display.owner_id,
    })
    if (!taskId) {
      void showToast(
        'info',
        locale === 'zh'
          ? '宿主任务弹窗已取消或当前为独立运行模式'
          : 'Task dialog cancelled or unavailable in standalone mode',
      )
      return
    }
    try {
      await api.linkTask({
        entity_type: 'instance',
        entity_id: display.id,
        external_task_id: taskId,
        task_title: `[${display.instance_code}] ${display.title}`,
        assignee_name: display.owner_name,
      })
      void showToast('success', locale === 'zh' ? `已关联工作台任务 #${taskId}` : `Linked task #${taskId}`)
      await reload()
    } catch (err) {
      void showToast('error', String((err as Error).message))
    }
  }

  const actions = display?.allowed_actions ?? []
  const selfVerifyBlocked =
    Boolean(user && display && display.fix_submitter_id > 0 && user.id === display.fix_submitter_id)

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      sizeClassName="md:max-w-[680px]"
      title={display ? `${display.instance_code} · ${display.title}` : t('loading')}
      description={
        display
          ? `${display.system_code} ${display.system_name} · ${display.locator_redacted} · ${t('cycleLabel')} #${display.cycle_no}`
          : undefined
      }
      footer={
        display && (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleCreateTask}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors vn-hover-fill"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              {t('createTaskAction')}
            </button>
            <div className="flex flex-wrap items-center gap-2">
              {actions.includes('triage') && (
                <button
                  type="button"
                  onClick={openTriagePanel}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] vn-hover-fill"
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  {t('triageAction')}
                </button>
              )}
              {actions.includes('assign') && (
                <button
                  type="button"
                  onClick={() => setPanel('assign')}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] vn-hover-fill"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  {t('assignAction')}
                </button>
              )}
              {actions.includes('start_remediation') && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleStartFix}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white vn-hover-primary disabled:opacity-50"
                >
                  <Wrench className="h-3.5 w-3.5" />
                  {t('startFixAction')}
                </button>
              )}
              {actions.includes('submit_fix') && (
                <button
                  type="button"
                  onClick={() => setPanel('fix')}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white vn-hover-primary"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {t('submitFixAction')}
                </button>
              )}
              {actions.includes('verify_retest') && (
                <button
                  type="button"
                  onClick={() => {
                    setCoverageManifest(
                      display.last_retest_suggestion || `full-verify:${display.system_code}`,
                    )
                    setPanel('retest')
                  }}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white vn-hover-primary"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {t('verifyRetestAction')}
                </button>
              )}
              {actions.includes('reopen') && (
                <button
                  type="button"
                  onClick={() => setPanel('reopen')}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {t('reopenAction')}
                </button>
              )}
            </div>
          </div>
        )
      }
    >
      {loading && !display ? (
        <div className="space-y-3 py-6">
          <div className="h-5 w-2/3 animate-pulse rounded bg-[var(--fill)]" />
          <div className="h-24 w-full animate-pulse rounded-xl bg-[var(--fill)]" />
          <div className="h-32 w-full animate-pulse rounded-xl bg-[var(--fill)]" />
        </div>
      ) : display ? (
        <div className="space-y-5">
          {/* Status & Meta Strip */}
          <div className="flex flex-wrap items-center gap-2">
            <PriorityBadge priority={display.priority} />
            <StatusBadge status={display.status} />
            <span className="inline-flex h-5 items-center rounded-md bg-[var(--fill)] px-2 text-[11px] font-medium text-[var(--text-2)] tabular-nums">
              CVSS {display.cvss_version || '3.1'}: {display.cvss_score_text}
            </span>
            {display.kev_flag && (
              <span className="inline-flex h-5 items-center rounded-md bg-[var(--danger-soft)] px-2 text-[11px] font-semibold text-[var(--danger-text)]">
                KEV ({display.kev_source_date || 'offline'})
              </span>
            )}
            {display.is_overdue && (
              <span className="inline-flex h-5 items-center gap-1 rounded-md bg-[var(--danger-soft)] px-2 text-[11px] font-semibold text-[var(--danger-text)] tabular-nums">
                <AlertTriangle className="h-3 w-3" />
                {t('overdueTag')} {display.overdue_days}d
              </span>
            )}
            {display.cycle_no > 1 && (
              <span className="inline-flex h-5 items-center rounded-md bg-[var(--warning-soft)] px-2 text-[11px] font-medium text-[var(--warning-text)] tabular-nums">
                {t('cycleLabel')} #{display.cycle_no}
              </span>
            )}
          </div>

          {display.last_retest_suggestion && (
            <div className="rounded-xl bg-[var(--primary-soft)] px-3.5 py-2.5 text-xs text-[var(--primary-text)]">
              <div className="font-semibold">
                {locale === 'zh' ? '完整扫描待复测建议（尚未自动关闭）' : 'Retest Suggested by Complete Scan'}
              </div>
              <p className="mt-1 opacity-90">{display.last_retest_suggestion}</p>
            </div>
          )}

          {selfVerifyBlocked && display.status === 'pending_retest' && (
            <div className="rounded-xl bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs text-[var(--warning-text)]">
              {locale === 'zh'
                ? '双人复测约束：您是本实例的修复提交人，系统已禁止自验，请由独立复测人核验关闭。'
                : 'Dual-person rule: You submitted the fix; an independent verifier must verify closure.'}
            </div>
          )}

          {/* Secondary Action Strip */}
          <div className="flex flex-wrap gap-2">
            {actions.includes('approve_extension') && (
              <button
                type="button"
                onClick={() => {
                  setExtDate('')
                  setReason('')
                  setPanel('extension')
                }}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] vn-hover-fill hover:text-[var(--text)]"
              >
                <Clock className="h-3.5 w-3.5" />
                {t('extendSlaAction')}
              </button>
            )}
            {actions.includes('request_exception') && (
              <button
                type="button"
                onClick={() => {
                  setReason('')
                  setExcControl('')
                  setExcExpires('')
                  setPanel('exception')
                }}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] vn-hover-fill hover:text-[var(--text)]"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                {t('requestExceptionAction')}
              </button>
            )}
            {actions.includes('split') && (display.observations?.length ?? 0) > 1 && (
              <button
                type="button"
                onClick={() => {
                  setSplitObsIds([])
                  setSplitLocation('')
                  setReason('')
                  setPanel('split')
                }}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] vn-hover-fill hover:text-[var(--text)]"
              >
                <Scissors className="h-3.5 w-3.5" />
                {t('splitAction')}
              </button>
            )}
          </div>

          {/* Inline Action Forms (flat single-surface sections, never nested cards) */}
          {panel === 'triage' && (
            <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="text-xs font-semibold text-[var(--text)]">{t('triageAction')}</div>
              {triagePreview && (
                <div className="space-y-1 text-xs text-[var(--text-2)]">
                  <div>
                    {locale === 'zh' ? '系统建议优先级：' : 'Suggested Priority: '}
                    <strong className="text-[var(--text)]">{triagePreview.suggested_priority}</strong>
                    {' · '}
                    SLA: {triagePreview.suggested_sla_due}
                  </div>
                  {triagePreview.rationale.map((r, i) => (
                    <div key={i} className="text-[11px] text-[var(--text-3)]">
                      • {r}
                    </div>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">
                    {locale === 'zh' ? '业务优先级' : 'Business Priority'}
                  </label>
                  <AppSelect
                    value={priority}
                    onValueChange={setPriority}
                    options={[
                      { value: 'critical', label: t('prioCritical') },
                      { value: 'high', label: t('prioHigh') },
                      { value: 'medium', label: t('prioMedium') },
                      { value: 'low', label: t('prioLow') },
                    ]}
                  />
                </div>
                <div className="min-w-0">
                  <label className="mb-1 block text-xs text-[var(--text-2)]">
                    {locale === 'zh' ? 'SLA 到期日（降级不推迟已冻结原期限）' : 'SLA Due (downgrade keeps frozen SLA)'}
                  </label>
                  <input
                    type="date"
                    value={slaDue}
                    onChange={(e) => setSlaDue(e.target.value)}
                    className="vn-input"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  {locale === 'zh' ? '分流/调级理由（必填）' : 'Rationale (Required)'}
                </label>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="vn-textarea"
                  placeholder={locale === 'zh' ? '说明暴露面、业务关键度或补丁可用性确认依据...' : 'Document exposure, criticality, and patch status...'}
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPanel(null)}
                  className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleTriage}
                  className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white vn-hover-primary disabled:opacity-50"
                >
                  {t('confirm')}
                </button>
              </div>
            </div>
          )}

          {panel === 'assign' && (
            <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text)]">{t('assignAction')}</span>
                <button
                  type="button"
                  onClick={handlePickOwner}
                  className="h-7 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                >
                  {locale === 'zh' ? '从组织架构选择' : 'Select Member'}
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">
                    {locale === 'zh' ? '成员编号' : 'Member ID'}
                  </label>
                  <input
                    value={ownerId}
                    onChange={(e) => setOwnerId(e.target.value)}
                    className="vn-input"
                    placeholder="9002"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">
                    {locale === 'zh' ? '责任人姓名' : 'Owner Name'}
                  </label>
                  <input
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    className="vn-input"
                    placeholder="程宇"
                  />
                </div>
              </div>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="vn-input"
                placeholder={locale === 'zh' ? '分派备注（可选）' : 'Assignment note (optional)'}
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setPanel(null)} className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs">
                  {t('cancel')}
                </button>
                <button type="button" disabled={busy} onClick={handleAssign} className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white">
                  {t('confirm')}
                </button>
              </div>
            </div>
          )}

          {panel === 'fix' && (
            <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="text-xs font-semibold text-[var(--text)]">{t('submitFixAction')}</div>
              <input
                value={changeRef}
                onChange={(e) => setChangeRef(e.target.value)}
                className="vn-input"
                placeholder={locale === 'zh' ? '变更单 / PR / 发布号，如 CHG-2027-0212' : 'Change Ref / PR / Release ID'}
              />
              <textarea
                value={fixEvidence}
                onChange={(e) => setFixEvidence(e.target.value)}
                className="vn-textarea"
                placeholder={locale === 'zh' ? '描述升级版本、配置变更摘要与验证方法（严禁粘贴密钥/凭据）' : 'Describe patch version or config fix (no secrets)'}
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setPanel(null)} className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs">
                  {t('cancel')}
                </button>
                <button type="button" disabled={busy} onClick={handleSubmitFix} className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white">
                  {t('submit')}
                </button>
              </div>
            </div>
          )}

          {panel === 'retest' && (
            <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="text-xs font-semibold text-[var(--text)]">{t('verifyRetestAction')}</div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '复测结论' : 'Result'}</label>
                  <AppSelect
                    value={retestResult}
                    onValueChange={(v) => setRetestResult(v as 'passed' | 'failed')}
                    options={[
                      { value: 'passed', label: locale === 'zh' ? '通过（关闭为已验证修复）' : 'Passed (Resolve)' },
                      { value: 'failed', label: locale === 'zh' ? '不通过（退回修复中）' : 'Failed (Return to Remediating)' },
                    ]}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '覆盖证明清单（必填）' : 'Coverage Manifest (Required)'}</label>
                  <input
                    value={coverageManifest}
                    onChange={(e) => setCoverageManifest(e.target.value)}
                    className="vn-input"
                    placeholder="manifest:oms-01-full-verify"
                  />
                </div>
              </div>
              <textarea
                value={retestNotes}
                onChange={(e) => setRetestNotes(e.target.value)}
                className="vn-textarea"
                placeholder={locale === 'zh' ? '复测核验说明与证据摘要' : 'Independent verification notes'}
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setPanel(null)} className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs">
                  {t('cancel')}
                </button>
                <button type="button" disabled={busy} onClick={handleVerifyRetest} className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white">
                  {t('confirm')}
                </button>
              </div>
            </div>
          )}

          {panel === 'extension' && (
            <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="text-xs font-semibold text-[var(--text)]">
                {t('extendSlaAction')} ({locale === 'zh' ? '原期限' : 'Original'}: {display.original_sla_due})
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '新截止日期' : 'New SLA Deadline'}</label>
                <input type="date" value={extDate} onChange={(e) => setExtDate(e.target.value)} className="vn-input" />
              </div>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="vn-textarea"
                placeholder={locale === 'zh' ? '填写延期批准理由与风险缓释措施' : 'Extension justification'}
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setPanel(null)} className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs">
                  {t('cancel')}
                </button>
                <button type="button" disabled={busy} onClick={handleExtension} className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white">
                  {t('confirm')}
                </button>
              </div>
            </div>
          )}

          {panel === 'exception' && (
            <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="text-xs font-semibold text-[var(--text)]">{t('requestExceptionAction')}</div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '例外类型' : 'Exception Type'}</label>
                  <AppSelect
                    value={excType}
                    onValueChange={(v) => setExcType(v as 'accepted_risk' | 'false_positive')}
                    options={[
                      { value: 'accepted_risk', label: locale === 'zh' ? '限期风险接受' : 'Time-bound Accepted Risk' },
                      { value: 'false_positive', label: locale === 'zh' ? '误报申诉' : 'False Positive' },
                    ]}
                  />
                </div>
                {excType === 'accepted_risk' && (
                  <div className="min-w-0">
                    <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '到期日期（到期自动回流待分流）' : 'Expires On'}</label>
                    <input type="date" value={excExpires} onChange={(e) => setExcExpires(e.target.value)} className="vn-input" />
                  </div>
                )}
              </div>
              <input
                value={excControl}
                onChange={(e) => setExcControl(e.target.value)}
                className="vn-input"
                placeholder={locale === 'zh' ? '补偿控制措施说明（如 WAF 规则 / 隔离策略）' : 'Compensating control summary'}
              />
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="vn-textarea"
                placeholder={locale === 'zh' ? '详细依据与证据说明（必填）' : 'Justification & evidence (required)'}
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setPanel(null)} className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs">
                  {t('cancel')}
                </button>
                <button type="button" disabled={busy} onClick={handleRequestException} className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white">
                  {t('submit')}
                </button>
              </div>
            </div>
          )}

          {panel === 'reopen' && (
            <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="text-xs font-semibold text-[var(--text)]">{t('reopenAction')}</div>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="vn-textarea"
                placeholder={locale === 'zh' ? '填写再发现依据或扫描批次号（开启新周期并保留原修复耗时）' : 'Recurrence evidence'}
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setPanel(null)} className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs">
                  {t('cancel')}
                </button>
                <button type="button" disabled={busy} onClick={handleReopen} className="h-8 rounded-lg bg-[var(--danger)] px-3 text-xs font-medium text-white">
                  {t('confirm')}
                </button>
              </div>
            </div>
          )}

          {panel === 'split' && (
            <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="text-xs font-semibold text-[var(--text)]">
                {t('splitAction')} ({locale === 'zh' ? '勾选要拆出的部分观察，须至少保留 1 条在原实例' : 'Select a proper subset of observations'})
              </div>
              <div className="space-y-1.5">
                {(display.observations ?? []).map((obs) => {
                  const checked = splitObsIds.includes(obs.id)
                  return (
                    <label
                      key={obs.id}
                      className="flex cursor-pointer items-start gap-2 rounded-lg bg-[var(--block)] px-3 py-2 text-xs"
                    >
                      <span className="flex h-5 items-center">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSplitObsIds((prev) =>
                              e.target.checked
                                ? [...prev, obs.id]
                                : prev.filter((x) => x !== obs.id),
                            )
                          }
                          className="accent-[var(--brand)]"
                        />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="font-medium text-[var(--text)]">{obs.source_finding_key}</span>
                        <span className="ml-2 text-[var(--text-3)]">{obs.scan_source}</span>
                        <div className="truncate text-[11px] text-[var(--text-2)]">{obs.evidence_redacted}</div>
                      </span>
                    </label>
                  )
                })}
              </div>
              <input
                value={splitLocation}
                onChange={(e) => setSplitLocation(e.target.value)}
                className="vn-input"
                placeholder={locale === 'zh' ? '新实例组件定位（可选）' : 'New component location (optional)'}
              />
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="vn-input"
                placeholder={locale === 'zh' ? '拆分理由（将写入审计别名）' : 'Split rationale'}
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setPanel(null)} className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs">
                  {t('cancel')}
                </button>
                <button type="button" disabled={busy} onClick={handleSplit} className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white">
                  {t('confirm')}
                </button>
              </div>
            </div>
          )}

          {/* Core Definition & Asset Metadata */}
          <div className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--block-2)] p-3.5 text-xs">
            <div>
              <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '规则标识 / CVE / CWE' : 'Rule / CVE / CWE'}</div>
              <div className="mt-0.5 font-medium text-[var(--text)]">
                {display.rule_key}
                {display.cve ? ` · ${display.cve}` : ''}
                {display.cwe ? ` · ${display.cwe}` : ''}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '脱敏资产定位' : 'Redacted Asset'}</div>
              <div className="mt-0.5 truncate font-medium text-[var(--text)]">{display.locator_redacted}</div>
            </div>
            <div className="col-span-2">
              <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '组件 / 位置指纹' : 'Component & Fingerprint'}</div>
              <div className="mt-0.5 break-all font-mono text-[11px] text-[var(--text)]">
                {display.component_location} · <span className="text-[var(--text-3)]">{display.location_hash}</span>
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '当前 SLA / 原冻结期限' : 'Effective / Original SLA'}</div>
              <div className="mt-0.5 font-medium tabular-nums text-[var(--text)]">
                {display.sla_due || '—'}
                {display.original_sla_due && display.original_sla_due !== display.sla_due && (
                  <span className="ml-1.5 text-[11px] text-[var(--text-3)]">
                    ({locale === 'zh' ? '原' : 'Orig'} {display.original_sla_due})
                  </span>
                )}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '责任人 / 首次发现' : 'Owner / First Seen'}</div>
              <div className="mt-0.5 font-medium text-[var(--text)]">
                {display.owner_name || '—'} · <span className="tabular-nums text-[var(--text-3)]">{display.first_seen.slice(0, 10)}</span>
              </div>
            </div>
            {display.cvss_vector && (
              <div className="col-span-2">
                <div className="text-[11px] text-[var(--text-3)]">CVSS Vector</div>
                <div className="mt-0.5 break-all font-mono text-[11px] text-[var(--text-2)]">{display.cvss_vector}</div>
              </div>
            )}
            {display.advisory_summary && (
              <div className="col-span-2">
                <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '官方修复通告摘要' : 'Advisory Summary'}</div>
                <div className="mt-0.5 text-[var(--text-2)]">{display.advisory_summary}</div>
              </div>
            )}
            {display.blocked_reason && (
              <div className="col-span-2">
                <div className="text-[11px] text-[var(--warning-text)]">{locale === 'zh' ? '当前受阻原因' : 'Blocked Reason'}</div>
                <div className="mt-0.5 text-[var(--text)]">{display.blocked_reason}</div>
              </div>
            )}
            {display.fix_change_ref && (
              <div className="col-span-2">
                <div className="text-[11px] text-[var(--primary-text)]">
                  {locale === 'zh' ? '最新修复提交' : 'Latest Fix'} ({display.fix_submitter_name} · {display.fix_change_ref})
                </div>
                <div className="mt-0.5 text-[var(--text-2)]">{display.fix_evidence}</div>
              </div>
            )}
          </div>

          {/* Multi-source Observations */}
          <div>
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
              <Layers className="h-3.5 w-3.5 text-[var(--text-3)]" />
              {locale === 'zh' ? '多源扫描观察记录' : 'Multi-Source Observations'} ({display.observations?.length ?? 0})
            </div>
            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
              {(display.observations ?? []).map((obs) => (
                <div key={obs.id} className="px-3.5 py-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-[var(--text)]">
                      {obs.scan_source} · <span className="font-mono text-[11px] text-[var(--text-2)]">{obs.source_finding_key}</span>
                    </span>
                    <span className="text-[11px] tabular-nums text-[var(--text-3)]">{obs.observed_at.slice(0, 16).replace('T', ' ')}</span>
                  </div>
                  <p className="mt-1 text-[var(--text-2)]">{obs.evidence_redacted || '—'}</p>
                  {obs.fixed_version && (
                    <div className="mt-1 text-[11px] text-[var(--primary-text)]">
                      {locale === 'zh' ? '建议修复版本：' : 'Fixed version: '}
                      {obs.fixed_version}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Cycles History */}
          {(display.cycles?.length ?? 0) > 0 && (
            <div>
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                <GitBranch className="h-3.5 w-3.5 text-[var(--text-3)]" />
                {locale === 'zh' ? '生命周期与复发记录' : 'Lifecycle Cycles'} ({display.cycles?.length})
              </div>
              <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                {(display.cycles ?? []).map((cyc) => (
                  <div key={cyc.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-xs">
                    <div>
                      <span className="font-medium text-[var(--text)]">
                        {t('cycleLabel')} #{cyc.cycle_no}
                      </span>
                      <span className="ml-2 text-[var(--text-2)]">{cyc.outcome}</span>
                      {cyc.reopen_reason && (
                        <div className="text-[11px] text-[var(--danger-text)]">{cyc.reopen_reason}</div>
                      )}
                    </div>
                    <div className="text-right text-[11px] tabular-nums text-[var(--text-3)]">
                      <div>
                        {locale === 'zh' ? '原 SLA' : 'Orig SLA'}: {cyc.original_sla_due || '—'}
                      </div>
                      {cyc.duration_sec > 0 && (
                        <div className="text-[var(--primary-text)]">
                          {locale === 'zh' ? '修复耗时' : 'MTTR'}: {(cyc.duration_sec / 3600).toFixed(1)}h
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Retests */}
          {(display.retests?.length ?? 0) > 0 && (
            <div>
              <div className="mb-2 text-xs font-semibold text-[var(--text)]">
                {locale === 'zh' ? '独立复测核验记录' : 'Independent Retests'}
              </div>
              <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                {(display.retests ?? []).map((rt) => (
                  <div key={rt.id} className="px-3.5 py-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-[var(--text)]">
                        {rt.verifier_name} · {rt.result === 'passed' ? '通过' : '退回'}
                      </span>
                      <span className="text-[11px] tabular-nums text-[var(--text-3)]">{rt.verified_at.slice(0, 10)}</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--text-2)]">{rt.coverage_manifest}</div>
                    {rt.notes && <div className="mt-0.5 text-[11px] text-[var(--text-3)]">{rt.notes}</div>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Aliases & Timeline */}
          {(display.aliases?.length ?? 0) > 0 && (
            <div>
              <div className="mb-2 text-xs font-semibold text-[var(--text)]">
                {locale === 'zh' ? '归并/拆分审计别名' : 'Identity Aliases'}
              </div>
              <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                {(display.aliases ?? []).map((al) => (
                  <div key={al.id} className="px-3.5 py-2 text-xs">
                    <span className="font-medium text-[var(--text)]">[{al.alias_kind}] {al.source}</span>
                    <span className="ml-2 font-mono text-[11px] text-[var(--text-3)]">{al.fingerprint}</span>
                    <div className="text-[11px] text-[var(--text-2)]">{al.reason}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(display.task_links?.length ?? 0) > 0 && (
            <div>
              <div className="mb-2 text-xs font-semibold text-[var(--text)]">
                {locale === 'zh' ? '已关联工作台任务（不替代漏洞状态）' : 'Linked Workspace Tasks'}
              </div>
              <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                {(display.task_links ?? []).map((tl) => (
                  <div key={tl.id} className="flex items-center justify-between px-3.5 py-2 text-xs">
                    <span className="font-medium text-[var(--text)]">#{tl.external_task_id} {tl.task_title}</span>
                    <span className="text-[11px] text-[var(--text-3)]">{tl.assignee_name}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(display.events?.length ?? 0) > 0 && (
            <div>
              <div className="mb-2 text-xs font-semibold text-[var(--text)]">
                {locale === 'zh' ? '状态流转审计轨迹' : 'Audit Timeline'}
              </div>
              <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                {(display.events ?? []).slice(0, 12).map((ev) => (
                  <div key={ev.id} className="px-3.5 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[var(--text)]">{ev.actor_name || 'System'} · {ev.action}</span>
                      <span className="text-[11px] tabular-nums text-[var(--text-3)]">{ev.created_at.slice(0, 16).replace('T', ' ')}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[var(--text-2)]">{ev.reason}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : null}
    </Drawer>
  )
}
