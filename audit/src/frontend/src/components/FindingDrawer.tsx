import { useEffect, useState } from 'react'
import {
  CalendarClock,
  CheckCircle2,
  ClipboardPlus,
  ExternalLink,
  MessageSquare,
  RotateCcw,
  ShieldCheck,
  ShieldOff,
  XCircle,
} from 'lucide-react'
import {
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
  StatusPill,
  severityI18nKey,
  severityTone,
  statusI18nKey,
  statusTone,
} from './CommonUI'
import { AppSelect } from './AppSelect'
import { api } from '@/lib/api'
import { hostAddTask, hostConfirm, hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { AuditFinding, AuthUser, RemediationAction } from '@/lib/types'

export default function FindingDrawer({
  open,
  projectId,
  finding,
  highlightActionId,
  me,
  onClose,
  onSaved,
}: {
  open: boolean
  projectId: string
  finding: AuditFinding | null
  highlightActionId?: string
  me: AuthUser | null
  onClose: () => void
  onSaved: () => void
}) {
  const { lang, t } = useI18n()
  const active = useFrozenSnapshot(finding, open)
  const isNew = !active

  // New finding draft fields
  const [title, setTitle] = useState('')
  const [severity, setSeverity] = useState('high')
  const [facts, setFacts] = useState('')
  const [criteria, setCriteria] = useState('')
  const [impact, setImpact] = useState('')
  const [recommendation, setRecommendation] = useState('')
  const [auditeeId, setAuditeeId] = useState('1003')
  const [auditeeName, setAuditeeName] = useState('赵敏')

  // Auditee response
  const [respKind, setRespKind] = useState<'confirm' | 'objection'>('confirm')
  const [respText, setRespText] = useState('')

  // New remediation action
  const [actTitle, setActTitle] = useState('')
  const [actType, setActType] = useState('long_term')
  const [actOwnerId, setActOwnerId] = useState('1003')
  const [actOwnerName, setActOwnerName] = useState('赵敏')
  const [actDue, setActDue] = useState('2027-02-15')

  // Action inline sub-forms
  const [activeActionId, setActiveActionId] = useState('')
  const [subMode, setSubMode] = useState<'' | 'submit' | 'verify' | 'extend'>('')
  const [subNote, setSubNote] = useState('')
  const [extDue, setExtDue] = useState('')

  // Risk acceptance & Reopen
  const [raReason, setRaReason] = useState('')
  const [raExpires, setRaExpires] = useState('2027-06-30')
  const [reopenReason, setReopenReason] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setRespText('')
    setActTitle('')
    setActiveActionId('')
    setSubMode('')
    setSubNote('')
    setExtDue('')
    setRaReason('')
    setReopenReason('')
    if (!finding) {
      setTitle('')
      setSeverity('high')
      setFacts('')
      setCriteria('')
      setImpact('')
      setRecommendation('')
      setAuditeeId('1003')
      setAuditeeName('赵敏')
    }
  }, [open, finding])

  useEffect(() => {
    if (!open || !highlightActionId) return
    const timer = window.setTimeout(() => {
      const el = document.querySelector<HTMLElement>(
        `[data-audit-action-id="${CSS.escape(highlightActionId)}"]`,
      )
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 80)
    return () => window.clearTimeout(timer)
  }, [open, highlightActionId, finding])

  const handleCreateFinding = async () => {
    if (!title.trim() || !facts.trim()) {
      await hostToast('error', lang === 'zh' ? '请填写发现标题与事实描述' : 'Title and facts required')
      return
    }
    setBusy(true)
    try {
      await api.createFinding(projectId, {
        title: title.trim(),
        severity,
        facts: facts.trim(),
        criteria: criteria.trim(),
        impact: impact.trim(),
        recommendation: recommendation.trim(),
        auditeeId: Number(auditeeId) || 0,
        auditeeName: auditeeName.trim(),
        status: 'fact_check',
      })
      await hostToast('success', lang === 'zh' ? '审计发现已起草' : 'Finding created')
      onSaved()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleRespond = async () => {
    if (!active || !respText.trim()) return
    setBusy(true)
    try {
      await api.respondFinding(active.id, { kind: respKind, text: respText.trim() })
      await hostToast('success', lang === 'zh' ? '已记录被审方反馈（不影响审计原结论）' : 'Response recorded')
      setRespText('')
      onSaved()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleIssue = async () => {
    if (!active) return
    const ok = await hostConfirm({
      title: lang === 'zh' ? '正式下发发现' : 'Issue Finding',
      content:
        lang === 'zh'
          ? `确认正式下发「${active.code}」并通知被审责任人整改？`
          : `Issue finding ${active.code}?`,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.issueFinding(active.id, {})
      await hostToast('success', lang === 'zh' ? '发现已正式下发' : 'Finding issued')
      onSaved()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleAddAction = async () => {
    if (!active || !actTitle.trim() || !actDue) {
      await hostToast('error', lang === 'zh' ? '请填写整改措施与原期限' : 'Action title & due date required')
      return
    }
    setBusy(true)
    try {
      await api.assignAction(active.id, {
        title: actTitle.trim(),
        actionType: actType,
        ownerId: Number(actOwnerId) || 1003,
        ownerName: actOwnerName.trim() || '赵敏',
        dueDate: actDue,
      })
      await hostToast('success', lang === 'zh' ? '整改措施已分派' : 'Action assigned')
      setActTitle('')
      onSaved()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleSubmitAction = async (act: RemediationAction) => {
    if (!subNote.trim()) {
      await hostToast('error', lang === 'zh' ? '请填写整改完成说明' : 'Completion note required')
      return
    }
    setBusy(true)
    try {
      await api.submitAction(act.id, { completionNote: subNote.trim() })
      await hostToast('success', lang === 'zh' ? '整改完成证明已提交，等待独立验证' : 'Submitted for verification')
      setSubMode('')
      setSubNote('')
      onSaved()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleVerifyAction = async (
    act: RemediationAction,
    result: 'passed' | 'failed',
  ) => {
    if (result === 'failed' && !subNote.trim()) {
      await hostToast('error', lang === 'zh' ? '验证不通过必须填写退回原因' : 'Reason required for failed verification')
      return
    }
    const ok = await hostConfirm({
      title:
        result === 'passed'
          ? lang === 'zh'
            ? '确认验证通过'
            : 'Verify Passed'
          : lang === 'zh'
            ? '退回重新整改'
            : 'Verify Failed',
      content:
        result === 'passed'
          ? lang === 'zh'
            ? '验证通过后若全部措施满足门禁，系统将自动关闭该发现。'
            : 'Passing may auto-close the finding if all actions pass.'
          : lang === 'zh'
            ? '退回后措施将回到待整改状态。'
            : 'Action will return to remediating.',
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await api.verifyAction(act.id, {
        result,
        note: subNote.trim() || '独立抽验证据通过',
      })
      await hostToast(
        'success',
        res.findingClosed
          ? lang === 'zh'
            ? '验证通过，全部措施闭环，发现已自动关闭'
            : 'Verified & finding auto-closed'
          : result === 'passed'
            ? lang === 'zh'
              ? '措施已验证通过'
              : 'Action verified'
            : lang === 'zh'
              ? '已退回被审方重新整改'
              : 'Returned to remediating',
      )
      setSubMode('')
      setSubNote('')
      onSaved()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleExtendAction = async (act: RemediationAction) => {
    if (!extDue || !subNote.trim()) {
      await hostToast('error', lang === 'zh' ? '请填写新期限与延期理由' : 'New due date and reason required')
      return
    }
    const ok = await hostConfirm({
      title: lang === 'zh' ? '批准整改延期' : 'Approve Extension',
      content:
        lang === 'zh'
          ? `将当前期限延至 ${extDue}，原期限 ${act.originalDue} 将永久保留且不回写按期整改率分母。`
          : `Extend current due to ${extDue}. Original due ${act.originalDue} remains unchanged.`,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.approveExtension(act.id, { newDue: extDue, reason: subNote.trim() })
      await hostToast('success', lang === 'zh' ? '延期已批准，原期限保持不变' : 'Extension approved')
      setSubMode('')
      setSubNote('')
      setExtDue('')
      onSaved()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleRiskAccept = async () => {
    if (!active || !raReason.trim() || !raExpires) {
      await hostToast('error', lang === 'zh' ? '请填写书面风险接受理由与到期日' : 'Reason & expiry required')
      return
    }
    const ok = await hostConfirm({
      title: lang === 'zh' ? '签署书面风险接受' : 'Accept Finding Risk',
      content:
        lang === 'zh'
          ? '风险接受将关闭发现并单列标记，不计入整改完成数，确认签署？'
          : 'Risk acceptance closes the finding separately and does not count as remediated.',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.acceptFindingRisk(active.id, {
        reason: raReason.trim(),
        expiresOn: raExpires,
      })
      await hostToast('success', lang === 'zh' ? '风险接受已生效（单列统计）' : 'Risk accepted')
      onSaved()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleReopen = async () => {
    if (!active || !reopenReason.trim()) {
      await hostToast('error', lang === 'zh' ? '请填写复发证据与复开理由' : 'Reopen reason required')
      return
    }
    const ok = await hostConfirm({
      title: lang === 'zh' ? '复发复开发现' : 'Reopen Finding',
      content:
        lang === 'zh'
          ? '复开将保留原关闭结论并追加复开事件记录，确认继续？'
          : 'Reopening preserves the prior conclusion and logs a reopen event.',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.reopenFinding(active.id, { reason: reopenReason.trim() })
      await hostToast('success', lang === 'zh' ? '发现已复开并保留原结论' : 'Finding reopened')
      onSaved()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleCreateHostTask = async (act: RemediationAction) => {
    const taskId = await hostAddTask({
      name: `[内审整改] ${act.title}`,
      content: `关联发现：${active?.code} ${active?.title}\n原期限：${act.originalDue}\n当前期限：${act.currentDue}`,
      owner: act.ownerId > 0 ? [act.ownerId] : undefined,
    })
    if (taskId) {
      await api.recordTaskLink({
        entityType: 'action',
        entityId: act.id,
        hostTaskId: taskId,
        title: act.title,
      })
      await hostToast('success', lang === 'zh' ? `已关联工作台任务 #${taskId}` : `Linked task #${taskId}`)
    } else {
      await hostToast('info', lang === 'zh' ? '已取消或当前非宿主窗口环境' : 'Cancelled or standalone mode')
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      widthClass="md:w-[660px]"
      title={
        active
          ? `${active.code} · ${active.title}`
          : lang === 'zh'
            ? '起草审计发现'
            : 'Draft Audit Finding'
      }
      subtitle={
        active
          ? `${active.projectCode} · ${active.auditeeName || '-'}`
          : lang === 'zh'
            ? '记录事实、依据、影响、建议与风险等级'
            : 'Document facts, criteria, impact & severity'
      }
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('close')}</SecondaryButton>
          {isNew ? (
            <PrimaryButton onClick={handleCreateFinding} disabled={busy}>
              {t('save')}
            </PrimaryButton>
          ) : null}
        </>
      }
    >
      {isNew ? (
        <div className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel required>{lang === 'zh' ? '风险等级' : 'Severity'}</FieldLabel>
              <AppSelect
                value={severity}
                onValueChange={setSeverity}
                options={[
                  { value: 'low', label: t('riskLow') },
                  { value: 'medium', label: t('riskMedium') },
                  { value: 'high', label: t('riskHigh') },
                  { value: 'critical', label: t('riskCritical') },
                ]}
              />
            </div>
            <div>
              <FieldLabel>{lang === 'zh' ? '被审责任人姓名' : 'Auditee Contact'}</FieldLabel>
              <input
                className="au-input"
                value={auditeeName}
                onChange={(e) => setAuditeeName(e.target.value)}
              />
            </div>
          </div>
          <div>
            <FieldLabel required>{lang === 'zh' ? '发现标题' : 'Finding Title'}</FieldLabel>
            <input
              className="au-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel required>{lang === 'zh' ? '审计事实' : 'Facts'}</FieldLabel>
            <textarea className="au-textarea" value={facts} onChange={(e) => setFacts(e.target.value)} />
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '依据标准' : 'Criteria'}</FieldLabel>
            <input className="au-input" value={criteria} onChange={(e) => setCriteria(e.target.value)} />
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '风险影响与整改建议' : 'Impact & Recommendation'}</FieldLabel>
            <textarea
              className="au-textarea"
              value={recommendation}
              onChange={(e) => setRecommendation(e.target.value)}
            />
          </div>
        </div>
      ) : active ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--fill)] px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusPill label={t(severityI18nKey(active.severity))} tone={severityTone(active.severity)} />
              <StatusPill label={t(statusI18nKey(active.status))} tone={statusTone(active.status)} />
              <StatusPill
                label={
                  active.factStatus === 'confirmed'
                    ? t('factConfirmed')
                    : active.factStatus === 'disputed'
                      ? t('factDisputed')
                      : t('factPending')
                }
                tone={statusTone(active.factStatus)}
              />
              {active.riskAccepted ? (
                <StatusPill label={t('riskAcceptedTag')} tone="warning" />
              ) : null}
              {active.reopenCount > 0 ? (
                <StatusPill label={`${t('reopenedTag')} ×${active.reopenCount}`} tone="danger" />
              ) : null}
            </div>
            {active.allowedActions.includes('issue') ? (
              <PrimaryButton size="sm" onClick={handleIssue} disabled={busy}>
                {lang === 'zh' ? '正式下发整改' : 'Issue Finding'}
              </PrimaryButton>
            ) : null}
          </div>

          <div className="space-y-2 text-xs leading-relaxed">
            <div>
              <span className="font-semibold text-[var(--text-2)]">
                {lang === 'zh' ? '事实：' : 'Facts: '}
              </span>
              <span>{active.facts}</span>
            </div>
            {active.criteria ? (
              <div>
                <span className="font-semibold text-[var(--text-2)]">
                  {lang === 'zh' ? '依据：' : 'Criteria: '}
                </span>
                <span>{active.criteria}</span>
              </div>
            ) : null}
            {active.recommendation ? (
              <div>
                <span className="font-semibold text-[var(--text-2)]">
                  {lang === 'zh' ? '建议：' : 'Recommendation: '}
                </span>
                <span>{active.recommendation}</span>
              </div>
            ) : null}
          </div>

          {/* Remediation Actions */}
          <div className="border-t border-[var(--separator)] pt-4 space-y-3">
            <div className="text-xs font-semibold text-[var(--text)]">
              {lang === 'zh'
                ? `整改措施（${active.actions.length} 项）`
                : `Remediation Actions (${active.actions.length})`}
            </div>
            {active.actions.map((act) => (
              <div
                key={act.id}
                data-audit-action-id={act.id}
                className={`rounded-xl p-3 space-y-2 transition-colors ${
                  highlightActionId === act.id ? 'bg-[var(--primary-soft)]' : 'bg-[var(--block-2)]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium text-[var(--text)]">{act.title}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-2)]">
                      <span>{act.ownerName}</span>
                      <span className="tabular-nums">
                        {t('originalDue')}: {act.originalDue}
                      </span>
                      {act.extended ? (
                        <span className="font-medium text-[var(--warning-text)] tabular-nums">
                          {t('currentDue')}: {act.currentDue} ({t('extendedTag')})
                        </span>
                      ) : null}
                      {act.verifiedAt ? (
                        <span className="tabular-nums text-[var(--primary-text)]">
                          {lang === 'zh' ? '验证' : 'Verified'}: {act.verifiedAt.slice(0, 10)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <StatusPill label={t(statusI18nKey(act.status))} tone={statusTone(act.status)} />
                </div>

                {act.completionNote ? (
                  <p className="text-xs text-[var(--text-2)]">
                    {lang === 'zh' ? '完成证明：' : 'Completion: '}
                    {act.completionNote}
                  </p>
                ) : null}

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {act.status === 'open' && me?.userid === act.ownerId ? (
                    <PrimaryButton
                      size="sm"
                      onClick={() => {
                        setActiveActionId(act.id)
                        setSubMode('submit')
                        setSubNote('')
                      }}
                    >
                      {lang === 'zh' ? '提交整改证明' : 'Submit Evidence'}
                    </PrimaryButton>
                  ) : null}
                  {act.status === 'submitted' &&
                  me &&
                  me.userid !== act.ownerId &&
                  (me.isReviewer || me.isHead || me.isLead) ? (
                    <PrimaryButton
                      size="sm"
                      onClick={() => {
                        setActiveActionId(act.id)
                        setSubMode('verify')
                        setSubNote('')
                      }}
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {lang === 'zh' ? '独立验证' : 'Verify'}
                    </PrimaryButton>
                  ) : null}
                  {act.status !== 'verified' && (me?.isHead || me?.isLead) ? (
                    <SecondaryButton
                      size="sm"
                      onClick={() => {
                        setActiveActionId(act.id)
                        setSubMode('extend')
                        setExtDue(act.currentDue)
                        setSubNote('')
                      }}
                    >
                      <CalendarClock className="h-3.5 w-3.5" />
                      {lang === 'zh' ? '批准延期' : 'Extend'}
                    </SecondaryButton>
                  ) : null}
                  <SecondaryButton size="sm" onClick={() => handleCreateHostTask(act)}>
                    <ExternalLink className="h-3.5 w-3.5" />
                    {t('createTask')}
                  </SecondaryButton>
                </div>

                {activeActionId === act.id && subMode === 'submit' ? (
                  <div className="mt-2 space-y-2 border-t border-[var(--separator)] pt-2">
                    <textarea
                      className="au-textarea"
                      value={subNote}
                      onChange={(e) => setSubNote(e.target.value)}
                      placeholder={lang === 'zh' ? '填写整改落实说明与证据摘要' : 'Completion proof'}
                    />
                    <div className="flex gap-2">
                      <PrimaryButton size="sm" onClick={() => handleSubmitAction(act)} disabled={busy}>
                        {t('submit')}
                      </PrimaryButton>
                      <SecondaryButton size="sm" onClick={() => setSubMode('')}>
                        {t('cancel')}
                      </SecondaryButton>
                    </div>
                  </div>
                ) : null}

                {activeActionId === act.id && subMode === 'verify' ? (
                  <div className="mt-2 space-y-2 border-t border-[var(--separator)] pt-2">
                    <textarea
                      className="au-textarea"
                      value={subNote}
                      onChange={(e) => setSubNote(e.target.value)}
                      placeholder={lang === 'zh' ? '填写独立抽验结论（退回必填原因）' : 'Verification note'}
                    />
                    <div className="flex gap-2">
                      <PrimaryButton
                        size="sm"
                        onClick={() => handleVerifyAction(act, 'passed')}
                        disabled={busy}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {lang === 'zh' ? '验证通过' : 'Pass'}
                      </PrimaryButton>
                      <SecondaryButton
                        size="sm"
                        danger
                        onClick={() => handleVerifyAction(act, 'failed')}
                        disabled={busy}
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        {lang === 'zh' ? '不通过退回' : 'Fail'}
                      </SecondaryButton>
                    </div>
                  </div>
                ) : null}

                {activeActionId === act.id && subMode === 'extend' ? (
                  <div className="mt-2 space-y-2 border-t border-[var(--separator)] pt-2">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="min-w-0">
                        <input
                          type="date"
                          className="au-input"
                          value={extDue}
                          onChange={(e) => setExtDue(e.target.value)}
                        />
                      </div>
                      <input
                        className="au-input"
                        value={subNote}
                        onChange={(e) => setSubNote(e.target.value)}
                        placeholder={lang === 'zh' ? '延期理由（必填）' : 'Extension reason'}
                      />
                    </div>
                    <div className="flex gap-2">
                      <PrimaryButton size="sm" onClick={() => handleExtendAction(act)} disabled={busy}>
                        {t('confirm')}
                      </PrimaryButton>
                      <SecondaryButton size="sm" onClick={() => setSubMode('')}>
                        {t('cancel')}
                      </SecondaryButton>
                    </div>
                  </div>
                ) : null}
              </div>
            ))}

            {active.allowedActions.includes('assign_action') ? (
              <div className="rounded-xl bg-[var(--fill)] p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-2)]">
                  <ClipboardPlus className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '新增整改措施' : 'Add Remediation Action'}
                </div>
                <input
                  className="au-input"
                  value={actTitle}
                  onChange={(e) => setActTitle(e.target.value)}
                  placeholder={lang === 'zh' ? '措施描述' : 'Action description'}
                />
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <AppSelect
                    value={actType}
                    onValueChange={setActType}
                    options={[
                      { value: 'interim', label: lang === 'zh' ? '临时措施' : 'Interim' },
                      { value: 'long_term', label: lang === 'zh' ? '长期整改' : 'Long-Term' },
                    ]}
                  />
                  <input
                    className="au-input"
                    value={actOwnerName}
                    onChange={(e) => setActOwnerName(e.target.value)}
                    placeholder={lang === 'zh' ? '责任人姓名' : 'Owner'}
                  />
                  <div className="min-w-0">
                    <input
                      type="date"
                      className="au-input"
                      value={actDue}
                      onChange={(e) => setActDue(e.target.value)}
                    />
                  </div>
                </div>
                <PrimaryButton size="sm" onClick={handleAddAction} disabled={busy}>
                  {lang === 'zh' ? '分派措施' : 'Assign Action'}
                </PrimaryButton>
              </div>
            ) : null}
          </div>

          {/* Auditee Fact Confirmation / Objection */}
          <div className="border-t border-[var(--separator)] pt-4 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
              <MessageSquare className="h-3.5 w-3.5" />
              {lang === 'zh'
                ? `事实确认与被审方反馈（${active.responses.length} 条）`
                : `Auditee Responses (${active.responses.length})`}
            </div>
            {active.responses.map((r) => (
              <div key={r.id} className="rounded-xl bg-[var(--block-2)] p-2.5 text-xs">
                <div className="flex items-center justify-between text-[var(--text-3)]">
                  <span>
                    {r.authorName} · v{r.revisionNo} ({r.kind})
                  </span>
                  <span>{r.createdAt.slice(0, 10)}</span>
                </div>
                <p className="mt-1 text-[var(--text)]">{r.text}</p>
              </div>
            ))}
            {active.status !== 'draft' ? (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <AppSelect
                    value={respKind}
                    onValueChange={(v) => setRespKind(v as 'confirm' | 'objection')}
                    className="w-40"
                    options={[
                      { value: 'confirm', label: lang === 'zh' ? '确认事实' : 'Confirm Facts' },
                      { value: 'objection', label: lang === 'zh' ? '提出异议/补证' : 'Objection' },
                    ]}
                  />
                  <input
                    className="au-input flex-1"
                    value={respText}
                    onChange={(e) => setRespText(e.target.value)}
                    placeholder={
                      lang === 'zh'
                        ? '填写管理层回应或异议说明（不修改审计结论）'
                        : 'Response or objection note'
                    }
                  />
                  <SecondaryButton size="sm" onClick={handleRespond} disabled={busy}>
                    {t('submit')}
                  </SecondaryButton>
                </div>
              </div>
            ) : null}
          </div>

          {/* Risk Acceptance */}
          {active.allowedActions.includes('accept_risk') ? (
            <div className="border-t border-[var(--separator)] pt-4 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--warning-text)]">
                <ShieldOff className="h-3.5 w-3.5" />
                {lang === 'zh'
                  ? '授权书面风险接受（单列统计，不计入整改完成）'
                  : 'Authorized Risk Acceptance (Separate Bucket)'}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  className="au-input"
                  value={raReason}
                  onChange={(e) => setRaReason(e.target.value)}
                  placeholder={lang === 'zh' ? '书面风险接受理由' : 'Written rationale'}
                />
                <div className="min-w-0">
                  <input
                    type="date"
                    className="au-input"
                    value={raExpires}
                    onChange={(e) => setRaExpires(e.target.value)}
                  />
                </div>
              </div>
              <SecondaryButton size="sm" onClick={handleRiskAccept} disabled={busy}>
                {lang === 'zh' ? '签署风险接受' : 'Sign Risk Acceptance'}
              </SecondaryButton>
            </div>
          ) : null}

          {/* Reopen closed finding */}
          {active.allowedActions.includes('reopen') ? (
            <div className="border-t border-[var(--separator)] pt-4 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--danger-text)]">
                <RotateCcw className="h-3.5 w-3.5" />
                {lang === 'zh' ? '复发复开（保留原关闭结论）' : 'Reopen on Recurrence'}
              </div>
              <div className="flex gap-2">
                <input
                  className="au-input flex-1"
                  value={reopenReason}
                  onChange={(e) => setReopenReason(e.target.value)}
                  placeholder={lang === 'zh' ? '填写复发证据与复开原因' : 'Recurrence evidence & reason'}
                />
                <SecondaryButton size="sm" danger onClick={handleReopen} disabled={busy}>
                  {lang === 'zh' ? '执行复开' : 'Reopen'}
                </SecondaryButton>
              </div>
            </div>
          ) : null}

          {active.reopens.length > 0 ? (
            <div className="rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)] space-y-1">
              <div className="font-semibold">
                {lang === 'zh' ? '复开历史（保留原结论）' : 'Reopen History'}
              </div>
              {active.reopens.map((ro) => (
                <div key={ro.id}>
                  • {ro.createdAt.slice(0, 10)} ({ro.actorName}): {ro.reason} [{ro.priorConclusion}]
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </RightDrawer>
  )
}
