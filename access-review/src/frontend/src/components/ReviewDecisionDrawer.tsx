import { useEffect, useState } from 'react'
import { AlertTriangle, GitBranch, ShieldAlert, UserCheck } from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import { hostConfirm, hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { ReviewItem } from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  decisionI18nKey,
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  riskI18nKey,
  routingI18nKey,
  SecondaryButton,
  statusI18nKey,
  StatusPill,
  statusTone,
} from './CommonUI'

export default function ReviewDecisionDrawer({
  open,
  item,
  onClose,
  onSuccess,
}: {
  open: boolean
  item: ReviewItem | null
  onClose: () => void
  onSuccess: () => void
}) {
  const { t, lang } = useI18n()
  const display = useFrozenSnapshot(item, open)

  const [tab, setTab] = useState<'decide' | 'delegate' | 'conflict' | 'reopen'>(
    'decide',
  )
  const [decision, setDecision] = useState('retain')
  const [stage, setStage] = useState('manager')
  const [reason, setReason] = useState('')
  const [targetPerm, setTargetPerm] = useState('')
  const [validUntil, setValidUntil] = useState('2027-06-30')
  const [delegateTo, setDelegateTo] = useState('1001')
  const [delegateReason, setDelegateReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open || !item) return
    if (item.status === 'conflict') {
      setTab('conflict')
      setDecision('revoke')
    } else if (
      item.routingStatus === 'self_review_blocked' ||
      item.routingStatus === 'needs_owner'
    ) {
      setTab('delegate')
    } else if (item.status === 'decided') {
      setTab('reopen')
    } else {
      setTab('decide')
      setDecision(item.employmentStatus === 'terminated' ? 'revoke' : 'retain')
    }
    setStage(item.stage1Decision ? 'resource_owner' : 'manager')
    setReason('')
    setTargetPerm('')
    setDelegateReason('')
  }, [open, item])

  async function handleSubmit() {
    if (!display) return
    setSubmitting(true)
    try {
      if (tab === 'decide') {
        if (!reason.trim()) {
          hostToast(
            'warning',
            lang === 'zh' ? '必须填写业务用途或决策理由' : 'Business rationale is required',
          )
          return
        }
        if (decision === 'revoke' || decision === 'downgrade') {
          const ok = await hostConfirm({
            title: lang === 'zh' ? '确认权限回收决定' : 'Confirm Revocation Decision',
            content:
              lang === 'zh'
                ? `将为 ${display.displayName} 的「${display.entitlementTitle}」记录「${t(decisionI18nKey(decision))}」决定。最终生效后将进入 IT 回收清单，需经独立复验确认。`
                : `Record ${decision} decision for ${display.displayName} (${display.entitlementTitle}).`,
          })
          if (!ok) return
        }
        const res = await api.decideReview(display.id, {
          decision,
          stage,
          reason: reason.trim(),
          targetPermission: decision === 'downgrade' ? targetPerm.trim() : '',
          validUntil: decision === 'exception' ? validUntil : '',
          expectedVersion: display.version,
        })
        const nextSt = String(res.status || '')
        if (nextSt === 'conflict') {
          hostToast(
            'warning',
            lang === 'zh'
              ? '两阶段结论存在矛盾，已转入冲突队列（暂不生成回收任务）'
              : 'Stage contradiction detected; routed to conflict queue',
          )
        } else {
          hostToast(
            'success',
            lang === 'zh' ? '复核决定已记录' : 'Review decision recorded',
          )
        }
        onSuccess()
        onClose()
      } else if (tab === 'delegate') {
        if (!delegateReason.trim()) {
          hostToast(
            'warning',
            lang === 'zh' ? '请填写转交/替补原因' : 'Delegation reason required',
          )
          return
        }
        const uid = Number(delegateTo)
        const uname =
          uid === 1001
            ? '卢燕'
            : uid === 1002
              ? '周明'
              : uid === 1004
                ? '叶乔'
                : `成员#${uid}`
        await api.delegateReview(display.id, {
          toUserId: uid,
          toUserName: uname,
          reason: delegateReason.trim(),
        })
        hostToast(
          'success',
          lang === 'zh' ? `已指派替补复核人 ${uname}` : `Assigned substitute ${uname}`,
        )
        onSuccess()
        onClose()
      } else if (tab === 'conflict') {
        if (!reason.trim()) {
          hostToast(
            'warning',
            lang === 'zh' ? '冲突裁定必须填写书面理由' : 'Conflict rationale required',
          )
          return
        }
        await api.resolveConflict(display.id, {
          finalDecision: decision,
          reason: reason.trim(),
          targetPermission: decision === 'downgrade' ? targetPerm.trim() : '',
          validUntil: decision === 'exception' ? validUntil : '',
        })
        hostToast(
          'success',
          lang === 'zh' ? '阶段冲突已独立裁定' : 'Conflict resolved independently',
        )
        onSuccess()
        onClose()
      } else if (tab === 'reopen') {
        if (!reason.trim()) {
          hostToast(
            'warning',
            lang === 'zh' ? '重开复核项必须说明原因' : 'Reopen reason required',
          )
          return
        }
        const ok = await hostConfirm({
          title: lang === 'zh' ? '确认重开复核项' : 'Confirm Reopen',
          content:
            lang === 'zh'
              ? '原复核决定将保留在审计历史中并标记失效，该项将重新回到待复核状态。'
              : 'The previous decision will be invalidated in audit history and reopened.',
        })
        if (!ok) return
        await api.reopenReview(display.id, reason.trim())
        hostToast('success', lang === 'zh' ? '复核项已重开' : 'Review item reopened')
        onSuccess()
        onClose()
      }
    } catch (err) {
      hostToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={display ? `${display.displayName} · ${display.entitlementTitle}` : ''}
      subtitle={
        display
          ? `${display.systemCode} · ${display.externalAccountId} · ${display.resourceKey}:${display.permissionKey}`
          : ''
      }
      footer={
        <>
          <SecondaryButton onClick={onClose} disabled={submitting}>
            {t('cancel')}
          </SecondaryButton>
          <PrimaryButton onClick={handleSubmit} disabled={submitting || !display}>
            {tab === 'delegate'
              ? t('delegate')
              : tab === 'conflict'
                ? t('resolveConflict')
                : tab === 'reopen'
                  ? t('reopen')
                  : t('decide')}
          </PrimaryButton>
        </>
      }
    >
      {display ? (
        <div className="space-y-4">
          {/* Status & Metadata Summary (flat surface, no nested card border) */}
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill
              tone={statusTone(display.status)}
              label={t(statusI18nKey(display.status))}
            />
            <StatusPill
              tone={statusTone(display.riskLevel)}
              label={t(riskI18nKey(display.riskLevel))}
            />
            <StatusPill
              tone={statusTone(display.routingStatus)}
              label={t(routingI18nKey(display.routingStatus))}
            />
            {display.finalDecision ? (
              <StatusPill
                tone={statusTone(display.finalDecision)}
                label={`${lang === 'zh' ? '结论' : 'Final'}: ${t(decisionI18nKey(display.finalDecision))}`}
              />
            ) : null}
          </div>

          {/* Grant inheritance paths */}
          <div className="rounded-xl bg-[var(--fill-subtle)] p-3 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-2)]">
              <GitBranch className="h-3.5 w-3.5 text-[var(--text-3)]" />
              <span>
                {t('inheritancePaths')} ({display.grantPaths.length})
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {display.grantPaths.map((p) => (
                <span
                  key={p}
                  className="inline-flex items-center rounded-md bg-[var(--fill)] px-2 py-0.5 text-xs font-mono text-[var(--text)]"
                >
                  {p}
                </span>
              ))}
            </div>
            {display.grantPaths.length > 1 ? (
              <p className="text-[11px] text-[var(--warning-text)]">
                {lang === 'zh'
                  ? '存在多条组继承路径：撤销时必须全部移除并经完整新快照确认方可通过复验。'
                  : 'Multiple inheritance paths detected: all paths must be removed and verified.'}
              </p>
            ) : null}
          </div>

          {/* Two-stage progress display */}
          {display.stage1Decision || display.stage2Decision ? (
            <div className="rounded-xl bg-[var(--fill-subtle)] p-3 space-y-2 text-xs">
              {display.stage1Decision ? (
                <div>
                  <span className="font-medium text-[var(--text)]">
                    {lang === 'zh' ? '第一阶段（经理）' : 'Stage 1 (Manager)'}:{' '}
                    {t(decisionI18nKey(display.stage1Decision))}
                  </span>
                  <span className="ml-2 text-[var(--text-3)]">
                    {display.stage1DeciderName}
                  </span>
                  <div className="mt-0.5 text-[var(--text-2)]">
                    {display.stage1Reason}
                  </div>
                </div>
              ) : null}
              {display.stage2Decision ? (
                <div>
                  <span className="font-medium text-[var(--text)]">
                    {lang === 'zh' ? '第二阶段（资源负责人）' : 'Stage 2 (Resource Owner)'}:{' '}
                    {t(decisionI18nKey(display.stage2Decision))}
                  </span>
                  <span className="ml-2 text-[var(--text-3)]">
                    {display.stage2DeciderName}
                  </span>
                  <div className="mt-0.5 text-[var(--text-2)]">
                    {display.stage2Reason}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {display.selfReviewBlockedForActor ||
          display.routingStatus === 'self_review_blocked' ? (
            <div className="flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t('selfReviewBanner')}</span>
            </div>
          ) : null}

          {display.routingStatus === 'needs_owner' ? (
            <div className="flex items-start gap-2 rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {lang === 'zh'
                  ? '该服务账号缺少责任人，请先在下方指派非本人替补复核人或前往「账号与漂移」认领责任人。'
                  : 'Ownerless service account: assign a substitute reviewer or claim an owner first.'}
              </span>
            </div>
          ) : null}

          {/* Action Mode Switcher (concentric rounded-[12px] p-0.5 + rounded-[10px]) */}
          <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
            {display.status === 'conflict' ? (
              <button
                type="button"
                onClick={() => setTab('conflict')}
                className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
                  tab === 'conflict'
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                {t('resolveConflict')}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setTab('decide')}
                  className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
                    tab === 'decide'
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)]'
                  }`}
                >
                  {t('decide')}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('delegate')}
                  className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
                    tab === 'delegate'
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)]'
                  }`}
                >
                  {t('delegate')}
                </button>
                {display.status === 'decided' ? (
                  <button
                    type="button"
                    onClick={() => setTab('reopen')}
                    className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
                      tab === 'reopen'
                        ? 'bg-[var(--segment)] text-[var(--text)]'
                        : 'text-[var(--text-2)]'
                    }`}
                  >
                    {t('reopen')}
                  </button>
                ) : null}
              </>
            )}
          </div>

          {tab === 'decide' || tab === 'conflict' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <FieldLabel required>
                    {lang === 'zh' ? '复核决定' : 'Decision'}
                  </FieldLabel>
                  <AppSelect
                    value={decision}
                    onValueChange={setDecision}
                    options={[
                      { value: 'retain', label: t('decRetain') },
                      { value: 'revoke', label: t('decRevoke') },
                      { value: 'downgrade', label: t('decDowngrade') },
                      { value: 'exception', label: t('decException') },
                    ]}
                  />
                </div>
                {tab === 'decide' && display.twoStage && display.isHighRisk ? (
                  <div>
                    <FieldLabel>
                      {lang === 'zh' ? '复核阶段' : 'Review Stage'}
                    </FieldLabel>
                    <AppSelect
                      value={stage}
                      onValueChange={setStage}
                      options={[
                        {
                          value: 'manager',
                          label: lang === 'zh' ? '第一阶段 · 部门经理' : 'Stage 1 · Manager',
                        },
                        {
                          value: 'resource_owner',
                          label:
                            lang === 'zh'
                              ? '第二阶段 · 资源负责人'
                              : 'Stage 2 · Resource Owner',
                        },
                      ]}
                    />
                  </div>
                ) : null}
              </div>

              {decision === 'downgrade' ? (
                <div>
                  <FieldLabel required>
                    {lang === 'zh' ? '降权目标权限' : 'Target Permission'}
                  </FieldLabel>
                  <input
                    className="ar-input"
                    value={targetPerm}
                    onChange={(e) => setTargetPerm(e.target.value)}
                    placeholder="erp.purchase_order:read"
                  />
                </div>
              ) : null}

              {decision === 'exception' ? (
                <div className="min-w-0">
                  <FieldLabel required>
                    {lang === 'zh' ? '限期例外到期日' : 'Exception Expiry Date'}
                  </FieldLabel>
                  <input
                    type="date"
                    className="ar-input"
                    value={validUntil}
                    onChange={(e) => setValidUntil(e.target.value)}
                  />
                </div>
              ) : null}

              <div>
                <FieldLabel required>
                  {lang === 'zh' ? '业务用途与复核理由' : 'Business Justification'}
                </FieldLabel>
                <textarea
                  className="ar-textarea"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={
                    lang === 'zh'
                      ? '请说明保留业务场景、撤销依据或例外到期复评计划'
                      : 'Explain business need, revocation basis, or exception review plan'
                  }
                />
              </div>
            </div>
          ) : null}

          {tab === 'delegate' ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-xs text-[var(--text-2)]">
                <UserCheck className="h-4 w-4 text-[var(--primary-text)]" />
                <span>
                  {lang === 'zh'
                    ? '当前路由：'
                    : 'Current route: '}
                  {display.substituteReviewerName
                    ? `${display.substituteReviewerName} (${lang === 'zh' ? '替补' : 'Substitute'})`
                    : display.reviewerName || (lang === 'zh' ? '待认领' : 'Unassigned')}
                </span>
              </div>
              <div>
                <FieldLabel required>
                  {lang === 'zh' ? '受托 / 替补复核人' : 'Substitute Reviewer'}
                </FieldLabel>
                <AppSelect
                  value={delegateTo}
                  onValueChange={setDelegateTo}
                  options={[
                    { value: '1001', label: '卢燕 (UID 1001 · 复核负责人/资源负责人)' },
                    { value: '1002', label: '周明 (UID 1002 · 采购部经理)' },
                    { value: '1004', label: '叶乔 (UID 1004 · 独立复验人)' },
                  ]}
                />
              </div>
              <div>
                <FieldLabel required>
                  {lang === 'zh' ? '转交 / 回避原因' : 'Delegation Reason'}
                </FieldLabel>
                <textarea
                  className="ar-textarea"
                  value={delegateReason}
                  onChange={(e) => setDelegateReason(e.target.value)}
                  placeholder={
                    lang === 'zh'
                      ? '例如：严禁自审本人审批权限，由替补负责人接办'
                      : 'e.g., Self-review avoidance; routed to substitute owner'
                  }
                />
              </div>
            </div>
          ) : null}

          {tab === 'reopen' ? (
            <div className="space-y-4">
              <div>
                <FieldLabel required>
                  {lang === 'zh' ? '重开原因' : 'Reopen Reason'}
                </FieldLabel>
                <textarea
                  className="ar-textarea"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={
                    lang === 'zh'
                      ? '说明为何作废原结论并重新进入复核流程'
                      : 'Explain why the prior decision must be invalidated'
                  }
                />
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </RightDrawer>
  )
}
