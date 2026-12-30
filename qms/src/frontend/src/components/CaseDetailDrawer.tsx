import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Download,
  GitBranch,
  Link2,
  MessageSquare,
  Paperclip,
  RotateCcw,
  ShieldAlert,
  Upload,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { SeverityBadge, StatusBadge } from '@/components/Badges'
import { RightDrawer } from '@/components/RightDrawer'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  CAPAType,
  CaseDetailResponse,
  Containment,
  MeResponse,
  Severity,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export type CaseDetailTab =
  | 'overview'
  | 'containment'
  | 'root_cause'
  | 'capa'
  | 'verification'
  | 'audit'

interface Props {
  caseId: string | null
  initialTab?: CaseDetailTab
  highlightActionId?: string | null
  highlightRcaId?: string | null
  me: MeResponse | null
  onClose: () => void
  onChanged: () => void
  onOpenOtherCase: (id: string) => void
}

type InnerTab = CaseDetailTab

export default function CaseDetailDrawer({
  caseId,
  initialTab = 'overview',
  highlightActionId = null,
  highlightRcaId = null,
  me,
  onClose,
  onChanged,
  onOpenOtherCase,
}: Props) {
  const { t, locale } = useI18n()
  const open = caseId !== null
  const [detail, setDetail] = useState<CaseDetailResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [tab, setTab] = useState<InnerTab>(initialTab)

  // Triage form
  const [triageSev, setTriageSev] = useState<Severity>('S2')
  const [downgradeReason, setDowngradeReason] = useState('')
  const [triageDue, setTriageDue] = useState('')
  const [triageScope, setTriageScope] = useState('')

  // Containment form
  const [contType, setContType] = useState('freeze_lot')
  const [contScope, setContScope] = useState('')
  const [contQty, setContQty] = useState('100')
  const [contNote, setContNote] = useState('')

  // Inline release state
  const [releaseTarget, setReleaseTarget] = useState<Containment | null>(null)
  const [releaseQty, setReleaseQty] = useState('')
  const [scrapQty, setScrapQty] = useState('0')
  const [releaseReason, setReleaseReason] = useState('')

  // Root cause form
  const [rcMethod, setRcMethod] = useState('five_why')
  const [rcCat, setRcCat] = useState('material')
  const [rcSummary, setRcSummary] = useState('')
  const [rcWhys, setRcWhys] = useState('')
  const [rcMeas, setRcMeas] = useState('')

  // CAPA form
  const [capaType, setCapaType] = useState<CAPAType>('corrective')
  const [capaTitle, setCapaTitle] = useState('')
  const [capaDue, setCapaDue] = useState('')
  const [capaOwner, setCapaOwner] = useState('')
  const [capaDeps, setCapaDeps] = useState<string[]>([])
  const [capaDesc, setCapaDesc] = useState('')

  // Verification plan & verify form
  const [planSamples, setPlanSamples] = useState('30')
  const [planWindow, setPlanWindow] = useState('7')
  const [planThreshold, setPlanThreshold] = useState('100')
  const [planMethod, setPlanMethod] = useState('')
  const [obsQty, setObsQty] = useState('30')
  const [passQty, setPassQty] = useState('30')
  const [failQty, setFailQty] = useState('0')
  const [invQty, setInvQty] = useState('0')
  const [verNote, setVerNote] = useState('')

  // Close / Reopen / Comment
  const [closeReason, setCloseReason] = useState('')
  const [reopenReason, setReopenReason] = useState('')
  const [commentText, setCommentText] = useState('')
  const [busy, setBusy] = useState(false)

  const loadDetail = async (id: string) => {
    setLoading(true)
    try {
      const res = await api.getCase(id)
      setDetail(res)
      setTriageSev(res.case.severity)
      setTriageDue(res.case.due_date || '')
      setTriageScope(res.case.containment_scope || '')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!caseId) return
    setTab(initialTab)
    setReleaseTarget(null)
    setDowngradeReason('')
    setCloseReason('')
    setReopenReason('')
    void loadDetail(caseId)
  }, [caseId, initialTab])

  const display = useFrozenSnapshot(detail, open)
  const c = display?.case

  const mutateAndReload = async (fn: () => Promise<void>, successMsg: string) => {
    if (!caseId) return
    setBusy(true)
    try {
      await fn()
      await showToast('success', successMsg)
      await loadDetail(caseId)
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleTriage = async () => {
    if (!c) return
    await mutateAndReload(
      async () => {
        await api.triageCase(c.id, {
          severity: triageSev,
          downgrade_reason: downgradeReason.trim(),
          due_date: triageDue,
          containment_scope: triageScope.trim(),
          version: c.version,
        })
        setDowngradeReason('')
      },
      locale === 'zh' ? '已更新分诊与定级' : 'Triage updated',
    )
  }

  const handleAddContainment = async () => {
    if (!c) return
    await mutateAndReload(
      async () => {
        await api.createContainment(c.id, {
          action_type: contType,
          scope_object: contScope.trim(),
          quarantined_qty: Number(contQty) || 0,
          evidence_note: contNote.trim(),
        })
        setContScope('')
        setContNote('')
      },
      locale === 'zh' ? '已新增遏制隔离记录' : 'Containment added',
    )
  }

  const handleReleaseSubmit = async () => {
    if (!releaseTarget) return
    const rel = Math.max(0, Number(releaseQty) || 0)
    const scr = Math.max(0, Number(scrapQty) || 0)
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认解除/报废隔离数量' : 'Confirm Quarantine Release',
      message:
        locale === 'zh'
          ? `范围：${releaseTarget.scope_object}\n放行 ${rel} ${releaseTarget.unit}，报废 ${scr} ${releaseTarget.unit}，剩余隔离将变为 ${releaseTarget.remaining_qty - rel - scr} ${releaseTarget.unit}。确认执行？`
          : `Release ${rel} and scrap ${scr} ${releaseTarget.unit} from ${releaseTarget.scope_object}?`,
      danger: scr > 0,
    })
    if (!ok) return
    await mutateAndReload(
      async () => {
        await api.releaseContainment(releaseTarget.id, {
          release_qty: rel,
          scrap_qty: scr,
          reason: releaseReason.trim(),
          version: releaseTarget.version,
        })
        setReleaseTarget(null)
        setReleaseQty('')
        setScrapQty('0')
        setReleaseReason('')
      },
      locale === 'zh' ? '已更新隔离守恒台账' : 'Quarantine ledger updated',
    )
  }

  const handleAddRootCause = async () => {
    if (!c) return
    const whys = rcWhys
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
    const meas = rcMeas
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
    await mutateAndReload(
      async () => {
        await api.createRootCause(c.id, {
          method: rcMethod,
          category: rcCat,
          summary: rcSummary.trim(),
          whys,
          measurements: meas,
          is_confirmed: true,
        })
        setRcSummary('')
        setRcWhys('')
        setRcMeas('')
      },
      locale === 'zh' ? '已保存根因分析版本' : 'Root cause saved',
    )
  }

  const handleAddCapa = async () => {
    if (!c) return
    await mutateAndReload(
      async () => {
        await api.createAction(c.id, {
          action_type: capaType,
          title: capaTitle.trim(),
          description: capaDesc.trim(),
          due_date: capaDue || c.due_date,
          owner_name: capaOwner.trim(),
          depends_on_ids: capaDeps,
        })
        setCapaTitle('')
        setCapaDesc('')
        setCapaDeps([])
      },
      locale === 'zh' ? '已新增 CAPA 行动' : 'CAPA action added',
    )
  }

  const handleCompleteCapa = async (actionId: string, actionNo: string, version: number) => {
    const ok = await confirmAction({
      title: locale === 'zh' ? `确认完成 ${actionNo}` : `Complete ${actionNo}`,
      message:
        locale === 'zh'
          ? `确认将 CAPA 行动 ${actionNo} 标记为已完成？系统将校验所有前置依赖已完成。`
          : `Mark CAPA action ${actionNo} as completed?`,
    })
    if (!ok) return
    await mutateAndReload(
      async () => {
        await api.completeAction(actionId, {
          completion_note: locale === 'zh' ? '已完成执行并留存现场记录' : 'Completed with evidence',
          version,
        })
      },
      locale === 'zh' ? `已完成 ${actionNo}` : `Completed ${actionNo}`,
    )
  }

  const handleCreatePlan = async () => {
    if (!c) return
    await mutateAndReload(
      async () => {
        await api.createVerificationPlan(c.id, {
          plan_sample_size: Number(planSamples) || 30,
          observation_window_days: Number(planWindow) || 7,
          pass_threshold_pct: Number(planThreshold) || 100,
          sampling_method: planMethod.trim(),
        })
      },
      locale === 'zh' ? '已制定验证计划并冻结抽样分母' : 'Verification plan created',
    )
  }

  const handleVerifyResult = async () => {
    if (!c) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认提交效果验证判定' : 'Submit Verification Result',
      message:
        locale === 'zh'
          ? `观察 ${obsQty} 件（合格 ${passQty} / 不合格 ${failQty} / 无效 ${invQty}）。若未达冻结通过门槛，系统将自动判失败并退回 CAPA 行动中。`
          : `Observed ${obsQty} (Pass ${passQty} / Fail ${failQty} / Invalid ${invQty}). Failing threshold auto-reverts to CAPA actioning.`,
    })
    if (!ok) return
    await mutateAndReload(
      async () => {
        await api.verifyCase(c.id, {
          observed_qty: Number(obsQty) || 0,
          pass_qty: Number(passQty) || 0,
          fail_qty: Number(failQty) || 0,
          invalid_qty: Number(invQty) || 0,
          result_note: verNote.trim(),
        })
        setVerNote('')
      },
      locale === 'zh' ? '已录入效果验证结果' : 'Verification result recorded',
    )
  }

  const handleCloseCase = async () => {
    if (!c) return
    if (!closeReason.trim()) {
      await showToast('warning', locale === 'zh' ? '请填写关闭理由' : 'Close reason required')
      return
    }
    const ok = await confirmAction({
      title: locale === 'zh' ? `复核关闭 ${c.case_no}` : `Close ${c.case_no}`,
      message:
        locale === 'zh'
          ? `关闭后记录将锁定，仅能通过重开事件处理。\n关闭理由：${closeReason.trim()}`
          : `Closing locks this case. Close reason: ${closeReason.trim()}`,
    })
    if (!ok) return
    await mutateAndReload(
      async () => {
        await api.closeCase(c.id, { close_reason: closeReason.trim(), version: c.version })
        setCloseReason('')
      },
      locale === 'zh' ? `已复核关闭 ${c.case_no}` : `Closed ${c.case_no}`,
    )
  }

  const handleReopenCase = async () => {
    if (!c) return
    if (!reopenReason.trim()) {
      await showToast('warning', locale === 'zh' ? '请填写重开理由' : 'Reopen reason required')
      return
    }
    const ok = await confirmAction({
      title: locale === 'zh' ? `重开质量单 ${c.case_no}` : `Reopen ${c.case_no}`,
      message:
        locale === 'zh'
          ? `重开将累加复发计数并保留原闭环审计链。\n重开理由：${reopenReason.trim()}`
          : `Reopening increments recurrence count. Reason: ${reopenReason.trim()}`,
      danger: true,
    })
    if (!ok) return
    await mutateAndReload(
      async () => {
        await api.reopenCase(c.id, { reopen_reason: reopenReason.trim(), version: c.version })
        setReopenReason('')
      },
      locale === 'zh' ? `已重开 ${c.case_no}` : `Reopened ${c.case_no}`,
    )
  }

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !c) return
    await mutateAndReload(
      async () => {
        await api.uploadAttachment(c.id, file, 'case')
      },
      locale === 'zh' ? `已上传附件 ${file.name}` : `Uploaded ${file.name}`,
    )
  }

  const handleAddComment = async () => {
    if (!c || !commentText.trim()) return
    await mutateAndReload(
      async () => {
        await api.addComment(c.id, commentText.trim())
        setCommentText('')
      },
      locale === 'zh' ? '已添加备注' : 'Comment added',
    )
  }

  const isClosed = c?.status === 'closed' || c?.status === 'rejected'
  const isReporterSelf = Boolean(me && c && c.reporter_id > 0 && me.user.id === c.reporter_id)
  const sevRank: Record<Severity, number> = { S1: 1, S2: 2, S3: 3, S4: 4 }
  const isDowngrade = c ? sevRank[triageSev] > sevRank[c.severity] : false

  const innerTabs: Array<{ key: InnerTab; label: string; count?: number }> = [
    { key: 'overview', label: t.detail.overview },
    { key: 'containment', label: t.detail.containment, count: display?.containments.length },
    { key: 'root_cause', label: t.detail.rootCause, count: display?.root_causes.length },
    { key: 'capa', label: t.detail.capa, count: display?.actions.length },
    { key: 'verification', label: t.detail.verification, count: display?.verifications.length },
    { key: 'audit', label: t.detail.audit, count: (display?.attachments.length ?? 0) + (display?.events.length ?? 0) },
  ]

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={c ? `${c.case_no} · ${c.title}` : t.app.loading}
      subtitle={
        c
          ? [c.factory_name, c.product_code, c.lot_no, `${t.table.owner}: ${c.owner_name || '—'}`]
              .filter(Boolean)
              .join(' / ')
          : undefined
      }
      widthClass="md:w-[720px]"
    >
      {loading && !display ? (
        <div className="py-12 text-center text-sm text-[var(--text-3)]">{t.app.loading}</div>
      ) : !c || !display ? null : (
        <div className="space-y-4">
          {/* Status Strip */}
          <div className="flex flex-wrap items-center gap-2">
            <SeverityBadge severity={c.severity} />
            <StatusBadge status={c.status} />
            <span className="inline-flex h-5 items-center rounded-full bg-[var(--fill)] px-2 text-[11px] text-[var(--text-2)]">
              {t.source[c.source_type]}
            </span>
            {c.sla_escalated ? (
              <span className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2 text-[11px] font-medium text-[var(--danger-text)]">
                <AlertTriangle className="h-3 w-3" />
                SLA L{c.sla_escalation_level}
              </span>
            ) : null}
            {c.urgent_fast_track ? (
              <span className="inline-flex h-5 items-center rounded-full bg-[var(--warning-soft)] px-2 text-[11px] font-medium text-[var(--warning-text)]">
                {locale === 'zh' ? '先遏制后补证据' : 'Contain-First'}
              </span>
            ) : null}
            {c.reopen_count > 0 ? (
              <span className="inline-flex h-5 items-center rounded-full bg-[var(--danger-soft)] px-2 text-[11px] font-medium text-[var(--danger-text)]">
                {locale === 'zh' ? `重开 ${c.reopen_count} 次` : `Reopened ×${c.reopen_count}`}
              </span>
            ) : null}
          </div>

          {/* Segmented Inner Tabs (concentric rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
          <div className="overflow-x-auto qms-no-scrollbar">
            <div className="inline-flex items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5">
              {innerTabs.map((it) => {
                const active = tab === it.key
                return (
                  <button
                    key={it.key}
                    type="button"
                    onClick={() => setTab(it.key)}
                    className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-[var(--segment)] text-[var(--text)]'
                        : 'text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                    style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                  >
                    <span className="leading-none">{it.label}</span>
                    {it.count !== undefined && it.count > 0 ? (
                      <span className="inline-flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[10px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                        <span>{it.count}</span>
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          </div>

          {/* TAB 1: Overview & Triage */}
          {tab === 'overview' ? (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5 text-xs sm:grid-cols-3">
                <div>
                  <div className="text-[var(--text-3)]">{locale === 'zh' ? '产品' : 'Product'}</div>
                  <div className="mt-0.5 font-medium text-[var(--text)]">
                    {c.product_code || '—'} {c.product_name}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{locale === 'zh' ? '批次号' : 'Lot'}</div>
                  <div className="mt-0.5 font-mono font-medium text-[var(--text)]">{c.lot_no || '—'}</div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{locale === 'zh' ? '工厂 / 地点' : 'Location'}</div>
                  <div className="mt-0.5 font-medium text-[var(--text)]">
                    {[c.factory_name, c.location_found].filter(Boolean).join(' · ') || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{locale === 'zh' ? '供应商' : 'Supplier'}</div>
                  <div className="mt-0.5 font-medium text-[var(--text)]">{c.supplier_name || '—'}</div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{locale === 'zh' ? '发起人 / 责任人' : 'Reporter / Owner'}</div>
                  <div className="mt-0.5 font-medium text-[var(--text)]">
                    {c.reporter_name || '—'} → {c.owner_name || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{locale === 'zh' ? 'CAPA 截止日' : 'CAPA Due'}</div>
                  <div className="mt-0.5 font-medium tabular-nums text-[var(--text)]">{c.due_date || '—'}</div>
                </div>
              </div>

              {c.description ? (
                <div className="text-sm leading-relaxed text-[var(--text-2)]">{c.description}</div>
              ) : null}

              {/* Duplicate Suggestions / Links */}
              {display.links.length > 0 ? (
                <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-2)]">
                    <Link2 className="h-3.5 w-3.5" />
                    {locale === 'zh' ? '关联与疑似重复提示（保留原始记录不自动合并）' : 'Linked & Duplicate Suggestions'}
                  </div>
                  <div className="space-y-1.5">
                    {display.links.map((lk) => (
                      <button
                        key={lk.id}
                        type="button"
                        onClick={() => onOpenOtherCase(lk.linked_case_id)}
                        className="flex w-full items-start justify-between gap-3 rounded-xl bg-[var(--fill-subtle)] px-3 py-2 text-left text-xs transition-colors hover:bg-[var(--fill)]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-[var(--text)]">
                            {lk.linked_case_no} · {lk.linked_title}
                          </div>
                          <div className="mt-0.5 text-[var(--text-3)]">{lk.reason}</div>
                        </div>
                        <span className="shrink-0 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--warning-text)]">
                          {lk.link_type === 'duplicate_suggestion'
                            ? locale === 'zh'
                              ? '疑似重复'
                              : 'Dup Hint'
                            : lk.link_type}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Triage & Severity Control */}
              {!isClosed ? (
                <div className="space-y-3 border-t border-[var(--separator)] pt-4">
                  <div className="text-xs font-semibold text-[var(--text)]">{t.detail.triageAction}</div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-3)]">{t.table.severity}</label>
                      <AppSelect
                        value={triageSev}
                        onValueChange={(v) => setTriageSev(v as Severity)}
                        options={[
                          { value: 'S1', label: t.severity.S1 },
                          { value: 'S2', label: t.severity.S2 },
                          { value: 'S3', label: t.severity.S3 },
                          { value: 'S4', label: t.severity.S4 },
                        ]}
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-xs text-[var(--text-3)]">{t.table.dueDate}</label>
                      <input
                        type="date"
                        className="qms-input"
                        value={triageDue}
                        onChange={(e) => setTriageDue(e.target.value)}
                      />
                    </div>
                  </div>
                  {isDowngrade ? (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--warning-text)]">
                        {t.detail.downgradeHint} *
                      </label>
                      <input
                        className="qms-input"
                        value={downgradeReason}
                        onChange={(e) => setDowngradeReason(e.target.value)}
                        placeholder={locale === 'zh' ? '请填写独立严重度降级理由…' : 'Independent downgrade reason…'}
                      />
                    </div>
                  ) : null}
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-3)]">
                      {locale === 'zh' ? '遏制范围说明' : 'Containment Scope'}
                    </label>
                    <input
                      className="qms-input"
                      value={triageScope}
                      onChange={(e) => setTriageScope(e.target.value)}
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleTriage}
                      className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)] disabled:opacity-50"
                    >
                      {t.detail.save}
                    </button>
                  </div>
                </div>
              ) : null}

              {/* Closure / Reopen Section */}
              <div className="space-y-3 border-t border-[var(--separator)] pt-4">
                {c.status === 'closed' ? (
                  <div className="space-y-3">
                    <div className="rounded-xl bg-[var(--primary-soft)] p-3 text-xs text-[var(--primary-text)]">
                      <div className="font-semibold">
                        {locale === 'zh' ? `已由 ${c.closed_by_name} 复核关闭` : `Closed by ${c.closed_by_name}`}
                      </div>
                      <div className="mt-1">{c.close_reason}</div>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        className="qms-input flex-1"
                        value={reopenReason}
                        onChange={(e) => setReopenReason(e.target.value)}
                        placeholder={locale === 'zh' ? '如复发需重开，请输入重开理由…' : 'Reason to reopen…'}
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleReopenCase}
                        className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3.5 text-xs font-medium text-[var(--danger-text)] hover:opacity-90"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {t.detail.reopenCase}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold text-[var(--text)]">{t.detail.closeCase}</div>
                    {isReporterSelf ? (
                      <div className="flex items-start gap-2 rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
                        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{t.detail.selfCloseWarn}</span>
                      </div>
                    ) : null}
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        className="qms-input flex-1"
                        value={closeReason}
                        onChange={(e) => setCloseReason(e.target.value)}
                        placeholder={
                          locale === 'zh'
                            ? '验证通过后填写最终关闭理由（仅独立质量复核人可关闭）…'
                            : 'Final closure rationale after verification passes…'
                        }
                      />
                      <button
                        type="button"
                        disabled={busy || isReporterSelf}
                        onClick={handleCloseCase}
                        className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)] disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {t.detail.closeCase}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {/* TAB 2: Containment & Quantity Conservation */}
          {tab === 'containment' ? (
            <div className="space-y-4">
              {display.containments.length === 0 ? (
                <div className="py-6 text-center text-xs text-[var(--text-3)]">{t.common.noData}</div>
              ) : (
                <div className="space-y-2.5">
                  {display.containments.map((ct) => {
                    const pct =
                      ct.quarantined_qty > 0
                        ? Math.round(((ct.released_qty + ct.scrapped_qty) * 100) / ct.quarantined_qty)
                        : 100
                    return (
                      <div key={ct.id} className="rounded-xl bg-[var(--block-2)] p-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-[var(--text)]">{ct.scope_object}</div>
                            <div className="mt-0.5 text-xs text-[var(--text-3)]">
                              {t.containmentType[ct.action_type as keyof typeof t.containmentType] || ct.action_type}
                              {' · '}
                              {ct.owner_name}
                            </div>
                          </div>
                          {ct.remaining_qty > 0 && !isClosed ? (
                            <button
                              type="button"
                              onClick={() => {
                                setReleaseTarget(ct)
                                setReleaseQty(String(ct.remaining_qty))
                                setScrapQty('0')
                                setReleaseReason('')
                              }}
                              className="inline-flex h-7 shrink-0 items-center rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                            >
                              {t.detail.releaseAction}
                            </button>
                          ) : null}
                        </div>

                        <div className="mt-3 grid grid-cols-4 gap-2 text-center text-xs tabular-nums">
                          <div className="rounded-lg bg-[var(--block)] py-1.5">
                            <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '隔离总数' : 'Total'}</div>
                            <div className="font-semibold text-[var(--text)]">{ct.quarantined_qty}</div>
                          </div>
                          <div className="rounded-lg bg-[var(--block)] py-1.5">
                            <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '已放行' : 'Released'}</div>
                            <div className="font-semibold text-[var(--primary-text)]">{ct.released_qty}</div>
                          </div>
                          <div className="rounded-lg bg-[var(--block)] py-1.5">
                            <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '报废' : 'Scrap'}</div>
                            <div className="font-semibold text-[var(--danger-text)]">{ct.scrapped_qty}</div>
                          </div>
                          <div className="rounded-lg bg-[var(--block)] py-1.5">
                            <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '仍在隔离' : 'Remaining'}</div>
                            <div className="font-semibold text-[var(--warning-text)]">{ct.remaining_qty}</div>
                          </div>
                        </div>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                          <div
                            className="h-full rounded-full bg-[var(--brand)] transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {/* Inline Release Form */}
              {releaseTarget ? (
                <div className="space-y-3 rounded-xl bg-[var(--warning-soft)] p-3.5">
                  <div className="text-xs font-semibold text-[var(--warning-text)]">
                    {locale === 'zh'
                      ? `解除隔离：${releaseTarget.scope_object}（当前剩余 ${releaseTarget.remaining_qty} ${releaseTarget.unit}）`
                      : `Release: ${releaseTarget.scope_object} (Remaining ${releaseTarget.remaining_qty})`}
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-2)]">
                        {locale === 'zh' ? '合格放行数量' : 'Release Qty'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={releaseTarget.remaining_qty}
                        className="qms-input tabular-nums"
                        value={releaseQty}
                        onChange={(e) => setReleaseQty(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-2)]">
                        {locale === 'zh' ? '报废处置数量' : 'Scrap Qty'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={releaseTarget.remaining_qty}
                        className="qms-input tabular-nums"
                        value={scrapQty}
                        onChange={(e) => setScrapQty(e.target.value)}
                      />
                    </div>
                  </div>
                  <input
                    className="qms-input"
                    value={releaseReason}
                    onChange={(e) => setReleaseReason(e.target.value)}
                    placeholder={locale === 'zh' ? '填写放行/报废检验依据与理由 *' : 'Release/scrap rationale *'}
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setReleaseTarget(null)}
                      className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                    >
                      {t.common.cancel}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleReleaseSubmit}
                      className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white"
                    >
                      {t.common.confirm}
                    </button>
                  </div>
                </div>
              ) : null}

              {/* Add new containment */}
              {!isClosed ? (
                <div className="space-y-3 border-t border-[var(--separator)] pt-4">
                  <div className="text-xs font-semibold text-[var(--text)]">{t.detail.addContainment}</div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <AppSelect
                      value={contType}
                      onValueChange={setContType}
                      options={[
                        { value: 'freeze_lot', label: t.containmentType.freeze_lot },
                        { value: 'hold_release', label: t.containmentType.hold_release },
                        { value: 'quarantine_wip', label: t.containmentType.quarantine_wip },
                        { value: 'sort_inspect', label: t.containmentType.sort_inspect },
                      ]}
                    />
                    <input
                      className="qms-input sm:col-span-2"
                      value={contScope}
                      onChange={(e) => setContScope(e.target.value)}
                      placeholder={locale === 'zh' ? '范围对象（批次/在制/仓位，必填）' : 'Scope object (required)'}
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <input
                      type="number"
                      min={1}
                      className="qms-input tabular-nums"
                      value={contQty}
                      onChange={(e) => setContQty(e.target.value)}
                      placeholder={locale === 'zh' ? '隔离数量' : 'Qty'}
                    />
                    <input
                      className="qms-input sm:col-span-2"
                      value={contNote}
                      onChange={(e) => setContNote(e.target.value)}
                      placeholder={locale === 'zh' ? '现场隔离标签 / 证据说明' : 'Evidence note'}
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleAddContainment}
                      className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
                    >
                      {t.detail.addContainment}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* TAB 3: Root Cause (5 Why / Fishbone) */}
          {tab === 'root_cause' ? (
            <div className="space-y-4">
              {display.root_causes.map((rc) => {
                const isHighlighted = Boolean(highlightRcaId && rc.id === highlightRcaId)
                return (
                <div
                  key={rc.id}
                  className={`space-y-2 rounded-xl p-3.5 text-xs ${
                    isHighlighted ? 'bg-[var(--primary-soft)]' : 'bg-[var(--block-2)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--text)]">
                      R{rc.revision} · {rc.method === 'five_why' ? '5 Why' : rc.method} ({rc.category})
                    </span>
                    <span className="text-[var(--text-3)]">{rc.created_by_name}</span>
                  </div>
                  <div className="text-sm font-medium text-[var(--text)]">{rc.summary}</div>
                  {rc.whys.length > 0 ? (
                    <ol className="space-y-1 pl-4 text-[var(--text-2)] list-decimal">
                      {rc.whys.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ol>
                  ) : null}
                  {rc.measurements.length > 0 ? (
                    <div className="rounded-lg bg-[var(--block)] p-2 text-[var(--text-2)]">
                      <div className="font-medium text-[var(--text)]">
                        {locale === 'zh' ? '实测数据证据' : 'Measurements'}
                      </div>
                      {rc.measurements.map((m, i) => (
                        <div key={i} className="mt-0.5">• {m}</div>
                      ))}
                    </div>
                  ) : null}
                </div>
                )
              })}

              {!isClosed ? (
                <div className="space-y-3 border-t border-[var(--separator)] pt-4">
                  <div className="text-xs font-semibold text-[var(--text)]">{t.detail.addRootCause}</div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <AppSelect
                      value={rcMethod}
                      onValueChange={setRcMethod}
                      options={[
                        { value: 'five_why', label: '5 Why 追问法' },
                        { value: 'fishbone', label: '鱼骨图 (6M)' },
                        { value: 'custom', label: locale === 'zh' ? '自定义模板' : 'Custom' },
                      ]}
                    />
                    <AppSelect
                      value={rcCat}
                      onValueChange={setRcCat}
                      options={[
                        { value: 'material', label: locale === 'zh' ? '料 (Material)' : 'Material' },
                        { value: 'machine', label: locale === 'zh' ? '机 (Machine)' : 'Machine' },
                        { value: 'method', label: locale === 'zh' ? '法 (Method)' : 'Method' },
                        { value: 'man', label: locale === 'zh' ? '人 (Man)' : 'Man' },
                        { value: 'measurement', label: locale === 'zh' ? '测 (Measurement)' : 'Measurement' },
                        { value: 'environment', label: locale === 'zh' ? '环 (Environment)' : 'Environment' },
                      ]}
                    />
                  </div>
                  <input
                    className="qms-input"
                    value={rcSummary}
                    onChange={(e) => setRcSummary(e.target.value)}
                    placeholder={locale === 'zh' ? '根本原因结论摘要 *' : 'Root cause summary *'}
                  />
                  <textarea
                    rows={3}
                    className="qms-textarea"
                    value={rcWhys}
                    onChange={(e) => setRcWhys(e.target.value)}
                    placeholder={locale === 'zh' ? '每行输入一层 Why 追问链…' : 'One Why step per line…'}
                  />
                  <textarea
                    rows={2}
                    className="qms-textarea"
                    value={rcMeas}
                    onChange={(e) => setRcMeas(e.target.value)}
                    placeholder={locale === 'zh' ? '实测数值/检验读数证据（每行一条）…' : 'Measurements (one per line)…'}
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleAddRootCause}
                      className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
                    >
                      {t.detail.save}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* TAB 4: CAPA Actions & DAG Prerequisites */}
          {tab === 'capa' ? (
            <div className="space-y-4">
              {display.actions.length === 0 ? (
                <div className="py-6 text-center text-xs text-[var(--text-3)]">{t.common.noData}</div>
              ) : (
                <div className="space-y-2.5">
                  {display.actions.map((act) => {
                    const depLabels = act.depends_on_ids.map((did) => {
                      const found = display.actions.find((a) => a.id === did)
                      return found ? found.action_no : did
                    })
                    const isHighlighted = Boolean(highlightActionId && act.id === highlightActionId)
                    return (
                      <div
                        key={act.id}
                        className={`rounded-xl p-3.5 text-xs ${
                          isHighlighted ? 'bg-[var(--primary-soft)]' : 'bg-[var(--block-2)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono font-semibold text-[var(--text)]">{act.action_no}</span>
                              <span className="rounded-md bg-[var(--info-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--info-text)]">
                                {t.capaType[act.action_type]}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                  act.status === 'completed'
                                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                    : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                                }`}
                              >
                                {t.capaStatus[act.status]}
                              </span>
                            </div>
                            <div className="mt-1 text-sm font-medium text-[var(--text)]">{act.title}</div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--text-3)]">
                              <span>{t.table.owner}: {act.owner_name || '—'}</span>
                              <span>{t.table.dueDate}: {act.due_date || '—'}</span>
                              {depLabels.length > 0 ? (
                                <span className="inline-flex items-center gap-1 text-[var(--info-text)]">
                                  <GitBranch className="h-3 w-3" />
                                  {locale === 'zh' ? '前置' : 'Depends'}: {depLabels.join(', ')}
                                </span>
                              ) : null}
                            </div>
                            {act.completion_note ? (
                              <div className="mt-1.5 text-[var(--primary-text)]">{act.completion_note}</div>
                            ) : null}
                          </div>
                          {act.status !== 'completed' && act.status !== 'cancelled' && !isClosed ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleCompleteCapa(act.id, act.action_no, act.version)}
                              className="inline-flex h-7 shrink-0 items-center rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
                            >
                              {t.detail.completeCapa}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {!isClosed ? (
                <div className="space-y-3 border-t border-[var(--separator)] pt-4">
                  <div className="text-xs font-semibold text-[var(--text)]">{t.detail.addCapa}</div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <AppSelect
                      value={capaType}
                      onValueChange={(v) => setCapaType(v as CAPAType)}
                      options={[
                        { value: 'corrective', label: t.capaType.corrective },
                        { value: 'preventive', label: t.capaType.preventive },
                        { value: 'doc_change', label: t.capaType.doc_change },
                        { value: 'training', label: t.capaType.training },
                      ]}
                    />
                    <input
                      className="qms-input sm:col-span-2"
                      value={capaTitle}
                      onChange={(e) => setCapaTitle(e.target.value)}
                      placeholder={locale === 'zh' ? 'CAPA 行动标题 *' : 'CAPA action title *'}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      className="qms-input"
                      value={capaOwner}
                      onChange={(e) => setCapaOwner(e.target.value)}
                      placeholder={locale === 'zh' ? '责任人（默认当前用户）' : 'Owner'}
                    />
                    <div className="min-w-0">
                      <input
                        type="date"
                        className="qms-input"
                        value={capaDue}
                        onChange={(e) => setCapaDue(e.target.value)}
                      />
                    </div>
                  </div>
                  {display.actions.length > 0 ? (
                    <div>
                      <div className="mb-1 text-xs text-[var(--text-3)]">
                        {locale === 'zh' ? '前置依赖行动（后端自动校验 DAG 无环）' : 'Prerequisite Actions (DAG verified)'}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {display.actions.map((a) => {
                          const checked = capaDeps.includes(a.id)
                          return (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() =>
                                setCapaDeps((prev) =>
                                  checked ? prev.filter((x) => x !== a.id) : [...prev, a.id],
                                )
                              }
                              className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs transition-colors ${
                                checked
                                  ? 'bg-[var(--primary-soft)] font-medium text-[var(--primary-text)]'
                                  : 'bg-[var(--fill)] text-[var(--text-2)]'
                              }`}
                            >
                              <GitBranch className="h-3 w-3" />
                              {a.action_no}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ) : null}
                  <textarea
                    rows={2}
                    className="qms-textarea"
                    value={capaDesc}
                    onChange={(e) => setCapaDesc(e.target.value)}
                    placeholder={locale === 'zh' ? '执行细节与验证交付物…' : 'Execution details…'}
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleAddCapa}
                      className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
                    >
                      {t.detail.addCapa}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* TAB 5: Effectiveness Verification */}
          {tab === 'verification' ? (
            <div className="space-y-4">
              {display.verifications.map((v) => (
                <div key={v.id} className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--text)]">
                      {locale === 'zh' ? `第 ${v.round_no} 轮效果验证` : `Verification Round #${v.round_no}`}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        v.status === 'passed'
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : v.status === 'failed'
                            ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                            : 'bg-[var(--info-soft)] text-[var(--info-text)]'
                      }`}
                    >
                      {t.verifyStatus[v.status]}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 tabular-nums">
                    <div>
                      <span className="text-[var(--text-3)]">{locale === 'zh' ? '冻结分母: ' : 'Denominator: '}</span>
                      <span className="font-semibold text-[var(--text)]">{v.plan_sample_size}</span>
                    </div>
                    <div>
                      <span className="text-[var(--text-3)]">{locale === 'zh' ? '门槛: ' : 'Threshold: '}</span>
                      <span className="font-semibold text-[var(--text)]">{v.pass_threshold_pct.toFixed(1)}%</span>
                    </div>
                    <div>
                      <span className="text-[var(--text-3)]">{locale === 'zh' ? '观察窗: ' : 'Window: '}</span>
                      <span className="font-semibold text-[var(--text)]">{v.observation_window_days}d</span>
                    </div>
                  </div>
                  {v.status !== 'planned' ? (
                    <div className="rounded-lg bg-[var(--block)] p-2.5 tabular-nums">
                      <div>
                        {locale === 'zh'
                          ? `观察 ${v.observed_qty} = 合格 ${v.pass_qty} + 不合格 ${v.fail_qty} + 无效 ${v.invalid_qty} · 通过率 ${v.pass_rate_pct.toFixed(2)}%`
                          : `Observed ${v.observed_qty} = Pass ${v.pass_qty} + Fail ${v.fail_qty} + Invalid ${v.invalid_qty} · Pass Rate ${v.pass_rate_pct.toFixed(2)}%`}
                      </div>
                      {v.result_note ? <div className="mt-1 text-[var(--text-2)]">{v.result_note}</div> : null}
                    </div>
                  ) : null}
                </div>
              ))}

              {/* Record Result if a planned round exists */}
              {!isClosed && display.verifications.some((v) => v.status === 'planned') ? (
                <div className="space-y-3 border-t border-[var(--separator)] pt-4">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                    <ClipboardCheck className="h-4 w-4 text-[var(--primary-text)]" />
                    {t.detail.recordVerify}
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-3)]">{locale === 'zh' ? '观察总数' : 'Observed'}</label>
                      <input type="number" min={1} className="qms-input tabular-nums" value={obsQty} onChange={(e) => setObsQty(e.target.value)} />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-3)]">{locale === 'zh' ? '合格数' : 'Pass'}</label>
                      <input type="number" min={0} className="qms-input tabular-nums" value={passQty} onChange={(e) => setPassQty(e.target.value)} />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-3)]">{locale === 'zh' ? '不合格数' : 'Fail'}</label>
                      <input type="number" min={0} className="qms-input tabular-nums" value={failQty} onChange={(e) => setFailQty(e.target.value)} />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-3)]">{locale === 'zh' ? '无效数' : 'Invalid'}</label>
                      <input type="number" min={0} className="qms-input tabular-nums" value={invQty} onChange={(e) => setInvQty(e.target.value)} />
                    </div>
                  </div>
                  <input
                    className="qms-input"
                    value={verNote}
                    onChange={(e) => setVerNote(e.target.value)}
                    placeholder={locale === 'zh' ? '抽样结论与现场复核说明…' : 'Verification notes…'}
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleVerifyResult}
                      className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
                    >
                      {t.detail.recordVerify}
                    </button>
                  </div>
                </div>
              ) : null}

              {/* Create new plan */}
              {!isClosed && !display.verifications.some((v) => v.status === 'planned') ? (
                <div className="space-y-3 border-t border-[var(--separator)] pt-4">
                  <div className="text-xs font-semibold text-[var(--text)]">{t.detail.createPlan}</div>
                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-3)]">{locale === 'zh' ? '冻结样本量' : 'Sample Size'}</label>
                      <input type="number" min={1} className="qms-input tabular-nums" value={planSamples} onChange={(e) => setPlanSamples(e.target.value)} />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-3)]">{locale === 'zh' ? '观察窗(天)' : 'Window (d)'}</label>
                      <input type="number" min={1} className="qms-input tabular-nums" value={planWindow} onChange={(e) => setPlanWindow(e.target.value)} />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-3)]">{locale === 'zh' ? '通过门槛(%)' : 'Threshold (%)'}</label>
                      <input type="number" min={1} max={100} step="0.5" className="qms-input tabular-nums" value={planThreshold} onChange={(e) => setPlanThreshold(e.target.value)} />
                    </div>
                  </div>
                  <input
                    className="qms-input"
                    value={planMethod}
                    onChange={(e) => setPlanMethod(e.target.value)}
                    placeholder={locale === 'zh' ? '抽样方法与合格判据…' : 'Sampling method & criteria…'}
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleCreatePlan}
                      className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
                    >
                      {t.detail.createPlan}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* TAB 6: Attachments, Comments & Audit Timeline */}
          {tab === 'audit' ? (
            <div className="space-y-5">
              {/* Attachments */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                    <Paperclip className="h-3.5 w-3.5" />
                    {locale === 'zh' ? '受控证据附件（魔数校验 · 权限复核 · ≤20MB）' : 'Controlled Evidence Attachments'}
                  </div>
                  {!isClosed ? (
                    <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]">
                      <Upload className="h-3.5 w-3.5" />
                      <span>{t.detail.uploadAttachment}</span>
                      <input type="file" className="hidden" onChange={handleUploadFile} />
                    </label>
                  ) : null}
                </div>
                {display.attachments.length === 0 ? (
                  <div className="text-xs text-[var(--text-3)]">{t.common.noData}</div>
                ) : (
                  <div className="space-y-1.5">
                    {display.attachments.map((att) => (
                      <div
                        key={att.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium text-[var(--text)]">{att.file_name}</div>
                          <div className="text-[11px] text-[var(--text-3)]">
                            {(att.size_bytes / 1024).toFixed(1)} KB · {att.uploaded_by_name}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void api.downloadAttachment(att.id, att.file_name)}
                          className="inline-flex h-7 items-center gap-1 rounded-md bg-[var(--fill)] px-2 text-xs text-[var(--text)] hover:bg-[var(--fill-hover)]"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Comments */}
              <div className="space-y-2.5 border-t border-[var(--separator)] pt-4">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                  <MessageSquare className="h-3.5 w-3.5" />
                  {locale === 'zh' ? '协作讨论' : 'Comments'}
                </div>
                <div className="space-y-2">
                  {display.comments.map((cm) => (
                    <div key={cm.id} className="rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs">
                      <div className="flex items-center justify-between text-[var(--text-3)]">
                        <span className="font-medium text-[var(--text)]">{cm.author_name}</span>
                        <span>{cm.created_at.slice(0, 16).replace('T', ' ')}</span>
                      </div>
                      <div className="mt-1 text-[var(--text-2)]">{cm.content}</div>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    className="qms-input flex-1"
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder={t.detail.addComment}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault()
                        void handleAddComment()
                      }
                    }}
                  />
                  <button
                    type="button"
                    disabled={busy || !commentText.trim()}
                    onClick={handleAddComment}
                    className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white disabled:opacity-50"
                  >
                    {t.detail.submit}
                  </button>
                </div>
              </div>

              {/* Append-only Audit Events */}
              <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                <div className="text-xs font-semibold text-[var(--text)]">
                  {locale === 'zh' ? '追加式审计日志' : 'Append-Only Audit Trail'}
                </div>
                <div className="space-y-1.5">
                  {display.events.map((ev) => (
                    <div key={ev.id} className="rounded-lg bg-[var(--fill-subtle)] px-3 py-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-medium text-[var(--text)]">{ev.event_type}</span>
                        <span className="tabular-nums text-[var(--text-3)]">
                          {ev.actor_name} · {ev.created_at.slice(0, 16).replace('T', ' ')}
                        </span>
                      </div>
                      {ev.reason ? <div className="mt-0.5 text-[var(--text-2)]">{ev.reason}</div> : null}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </RightDrawer>
  )
}
