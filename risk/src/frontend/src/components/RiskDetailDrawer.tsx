import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPlus,
  GitMerge,
  Lock,
  Play,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { ApiError, api } from '@/lib/api'
import { hostAddTask, hostConfirm, hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { AuthUser, RiskDetailResponse, RiskItem } from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  bandI18nKey,
  bandTone,
  categoryI18nKey,
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
  statusI18nKey,
  StatusPill,
  statusTone,
} from './CommonUI'

type SubTab = 'overview' | 'assessments' | 'responses' | 'acceptances'

export default function RiskDetailDrawer({
  open,
  riskId,
  allRisks,
  me,
  onClose,
  onOpenAssess,
  onEditDraft,
  onChanged,
}: {
  open: boolean
  riskId: string | null
  allRisks: RiskItem[]
  me: AuthUser | null
  onClose: () => void
  onOpenAssess: (risk: RiskItem) => void
  onEditDraft: (risk: RiskItem) => void
  onChanged: () => void
}) {
  const { t, lang } = useI18n()
  const activeId = useFrozenSnapshot(riskId, open)
  const [detail, setDetail] = useState<RiskDetailResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [subTab, setSubTab] = useState<SubTab>('overview')

  // Merge panel state
  const [mergeOpen, setMergeOpen] = useState(false)
  const [mergeTargetId, setMergeTargetId] = useState('')
  const [mergeReason, setMergeReason] = useState('')

  // Response quick create
  const [respTitle, setRespTitle] = useState('')
  const [respType, setRespType] = useState('reduce')
  const [respDue, setRespDue] = useState('2027-06-30')

  // Acceptance quick request
  const [accExpires, setAccExpires] = useState('2027-06-30')
  const [accRationale, setAccRationale] = useState('')

  // Review comment for submitted assessment
  const [reviewComment, setReviewComment] = useState('')

  const fetchDetail = useCallback(async () => {
    if (!activeId) return
    setLoading(true)
    try {
      const res = await api.getRisk(activeId)
      setDetail(res)
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [activeId])

  useEffect(() => {
    if (open && activeId) {
      setSubTab('overview')
      setMergeOpen(false)
      void fetchDetail()
    }
  }, [open, activeId, fetchDetail])

  const r = detail?.risk ?? null

  async function handleActivate() {
    if (!r) return
    const ok = await hostConfirm({
      title: lang === 'zh' ? '激活风险' : 'Activate Risk',
      content:
        lang === 'zh'
          ? `确认激活风险 ${r.code}「${r.title}」进入正式风控台账？`
          : `Activate risk ${r.code} (${r.title})?`,
    })
    if (!ok) return
    try {
      await api.activateRisk(r.id, r.version)
      await hostToast('success', lang === 'zh' ? '风险已激活' : 'Risk activated')
      await fetchDetail()
      onChanged()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  async function handleMerge() {
    if (!r || !mergeTargetId || !mergeReason.trim()) {
      await hostToast(
        'warning',
        lang === 'zh' ? '请选择目标风险并填写合并理由' : 'Select target risk and provide reason',
      )
      return
    }
    const ok = await hostConfirm({
      title: lang === 'zh' ? '确认合并风险' : 'Confirm Risk Merge',
      content:
        lang === 'zh'
          ? `将 ${r.code} 合并入所选目标风险并保留旧编号别名？合并后不可逆且拒绝循环合并。`
          : `Merge ${r.code} into target risk and preserve code as alias?`,
    })
    if (!ok) return
    try {
      await api.mergeRisks(r.id, mergeTargetId, mergeReason.trim(), r.version)
      await hostToast('success', lang === 'zh' ? '风险已合并并保留别名' : 'Risk merged with alias')
      setMergeOpen(false)
      await fetchDetail()
      onChanged()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  async function handleCloseRisk() {
    if (!r) return
    const ok = await hostConfirm({
      title: lang === 'zh' ? '关闭风险' : 'Close Risk',
      content:
        lang === 'zh'
          ? `关闭 ${r.code} 需要全部应对措施已独立验证且无活跃 KRI 警报，确认执行？`
          : `Close ${r.code}? Requires zero active alerts and all responses verified.`,
    })
    if (!ok) return
    try {
      await api.closeRisk(
        r.id,
        lang === 'zh' ? '独立复核确认关闭' : 'Closed after verification',
        r.version,
      )
      await hostToast('success', lang === 'zh' ? '风险已关闭' : 'Risk closed')
      await fetchDetail()
      onChanged()
    } catch (err) {
      if (err instanceof ApiError && err.blockingItems?.length) {
        await hostToast(
          'error',
          `${err.message} (${err.blockingItems.length} ${lang === 'zh' ? '项阻断' : 'blockers'})`,
        )
      } else {
        await hostToast('error', (err as Error).message)
      }
    }
  }

  async function handleReopenRisk() {
    if (!r) return
    const ok = await hostConfirm({
      title: lang === 'zh' ? '复开风险' : 'Reopen Risk',
      content:
        lang === 'zh' ? `确认因风险复发重新激活 ${r.code}？` : `Reopen closed risk ${r.code}?`,
    })
    if (!ok) return
    try {
      await api.reopenRisk(
        r.id,
        lang === 'zh' ? '监控发现风险因素复发，重新跟踪' : 'Risk factors recurred',
        r.version,
      )
      await hostToast('success', lang === 'zh' ? '风险已复开' : 'Risk reopened')
      await fetchDetail()
      onChanged()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  async function handleDeleteDraft() {
    if (!r) return
    const ok = await hostConfirm({
      title: t('deleteDraft'),
      content:
        lang === 'zh' ? `确认永久删除未生效草稿 ${r.code}？` : `Delete draft ${r.code}?`,
    })
    if (!ok) return
    try {
      await api.deleteDraft('risk', r.id)
      await hostToast('success', lang === 'zh' ? '草稿已删除' : 'Draft deleted')
      onChanged()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  async function handleAddResponse() {
    if (!r || !respTitle.trim() || !respDue) return
    try {
      await api.createResponse(r.id, {
        type: respType,
        title: respTitle.trim(),
        ownerId: me?.userid || 2001,
        ownerName: me?.nickname || '许岚',
        dueDate: respDue,
      })
      setRespTitle('')
      await hostToast('success', lang === 'zh' ? '应对措施已创建' : 'Response created')
      await fetchDetail()
      onChanged()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  async function handleRequestAcceptance() {
    if (!r || !r.latestAssessment) {
      await hostToast(
        'warning',
        lang === 'zh' ? '需先有已批准评估才能发起风险接受' : 'Approved assessment required first',
      )
      return
    }
    if (!accRationale.trim() || !accExpires) {
      await hostToast(
        'warning',
        lang === 'zh' ? '请填写接受理由与失效日期' : 'Provide rationale and expiry date',
      )
      return
    }
    try {
      await api.requestAcceptance(r.id, {
        assessmentId: r.latestAssessment.id,
        approverId: 2003,
        approverName: '韩静',
        expiresOn: accExpires,
        reviewFrequency: 'quarterly',
        rationale: accRationale.trim(),
      })
      setAccRationale('')
      await hostToast('success', lang === 'zh' ? '已发起风险接受审批' : 'Acceptance requested')
      await fetchDetail()
      onChanged()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  async function handleCreateHostTask(respId: string, respName: string, ownerId: number) {
    if (!r) return
    const taskId = await hostAddTask({
      name: `[${r.code}] ${respName}`,
      content: `${r.title}\n应对措施：${respName}`,
      owner: ownerId ? [ownerId] : undefined,
    })
    if (taskId) {
      await api.linkHostTask('response', respId, taskId, respName)
      await hostToast(
        'success',
        lang === 'zh' ? `已关联工作台任务 #${taskId}` : `Linked workspace task #${taskId}`,
      )
    } else {
      await hostToast(
        'info',
        lang === 'zh' ? '未创建任务（仅工作台内嵌环境支持预填创建）' : 'Task creation cancelled or unavailable',
      )
    }
  }

  const mergeCandidates = allRisks.filter(
    (x) => r && x.id !== r.id && x.status !== 'merged' && x.domainId === r.domainId,
  )

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      widthClass="md:w-[640px]"
      title={r ? `${r.code} · ${r.title}` : t('detail')}
      subtitle={
        r
          ? `${t(categoryI18nKey(r.category))} · ${r.ownerName || '-'} · ${r.applicablePeriod}`
          : undefined
      }
      footer={
        r ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {r.status === 'draft' ? (
                <>
                  <SecondaryButton onClick={() => onEditDraft(r)}>
                    {lang === 'zh' ? '编辑草稿' : 'Edit Draft'}
                  </SecondaryButton>
                  <SecondaryButton danger onClick={handleDeleteDraft}>
                    <Trash2 className="size-3.5" />
                    {t('deleteDraft')}
                  </SecondaryButton>
                </>
              ) : null}
              {(r.status === 'active' || r.status === 'monitoring') && (
                <>
                  <SecondaryButton onClick={() => setMergeOpen((v) => !v)}>
                    <GitMerge className="size-3.5" />
                    {t('merge')}
                  </SecondaryButton>
                  <SecondaryButton danger onClick={handleCloseRisk}>
                    <Lock className="size-3.5" />
                    {t('closeRisk')}
                  </SecondaryButton>
                </>
              )}
              {r.status === 'closed' && (
                <SecondaryButton onClick={handleReopenRisk}>
                  <RotateCcw className="size-3.5" />
                  {t('reopenRisk')}
                </SecondaryButton>
              )}
            </div>
            <div className="flex items-center gap-2">
              {r.status === 'draft' ? (
                <PrimaryButton onClick={handleActivate}>
                  <Play className="size-3.5" />
                  {t('activate')}
                </PrimaryButton>
              ) : r.status !== 'merged' ? (
                <PrimaryButton onClick={() => onOpenAssess(r)}>
                  <ShieldCheck className="size-3.5" />
                  {t('assess')}
                </PrimaryButton>
              ) : null}
            </div>
          </div>
        ) : undefined
      }
    >
      {loading && !r ? (
        <div className="py-12 text-center text-xs text-[var(--text-3)]">{t('loading')}</div>
      ) : !r ? null : (
        <div className="space-y-4">
          {/* Status bar & aliases */}
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill label={t(statusI18nKey(r.status))} tone={statusTone(r.status)} />
            {r.latestAssessment ? (
              <>
                <StatusPill
                  label={`${t('inherent')} ${r.latestAssessment.inherentScore} (${t(bandI18nKey(r.latestAssessment.inherentBand))})`}
                  tone={bandTone(r.latestAssessment.inherentBand)}
                />
                <StatusPill
                  label={`${t('residual')} ${r.latestAssessment.residualScore} (${t(bandI18nKey(r.latestAssessment.residualBand))})`}
                  tone={bandTone(r.latestAssessment.residualBand)}
                />
              </>
            ) : (
              <StatusPill label={t('bandUnassessed')} tone="neutral" />
            )}
            {r.activeAcceptance ? (
              <StatusPill
                label={`${t('acceptedTag')} · ${r.activeAcceptance.expiresOn}`}
                tone="warning"
              />
            ) : null}
            {r.aliases.length > 0 ? (
              <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                {lang === 'zh' ? '历史别名：' : 'Aliases: '}
                {r.aliases.join(', ')}
              </span>
            ) : null}
          </div>

          {/* Inline merge panel */}
          {mergeOpen ? (
            <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="text-xs font-semibold text-[var(--text)]">
                {lang === 'zh' ? '合并到目标风险（保留旧编号别名、拒绝环）' : 'Merge into target risk'}
              </div>
              <AppSelect
                value={mergeTargetId}
                onValueChange={setMergeTargetId}
                placeholder={lang === 'zh' ? '选择合并目标风险' : 'Select target risk'}
                options={mergeCandidates.map((x) => ({
                  value: x.id,
                  label: `${x.code} · ${x.title}`,
                }))}
              />
              <input
                className="rk-input"
                placeholder={lang === 'zh' ? '合并理由（必填）' : 'Merge reason (required)'}
                value={mergeReason}
                onChange={(e) => setMergeReason(e.target.value)}
              />
              <div className="flex justify-end gap-2">
                <SecondaryButton size="sm" onClick={() => setMergeOpen(false)}>
                  {t('cancel')}
                </SecondaryButton>
                <PrimaryButton size="sm" onClick={handleMerge}>
                  {t('confirm')}
                </PrimaryButton>
              </div>
            </div>
          ) : null}

          {/* Concentric segmented sub-tabs */}
          <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
            {(
              [
                ['overview', lang === 'zh' ? '风险陈述' : 'Overview'],
                ['assessments', `${lang === 'zh' ? '评估历史' : 'Assessments'} (${detail?.assessments.length ?? 0})`],
                ['responses', `${lang === 'zh' ? '应对措施' : 'Responses'} (${detail?.responses.length ?? 0})`],
                ['acceptances', `${lang === 'zh' ? '风险接受' : 'Acceptances'} (${detail?.acceptances.length ?? 0})`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSubTab(k)}
                className={`h-[28px] rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                  subTab === k
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={subTab === k ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                {label}
              </button>
            ))}
          </div>

          {subTab === 'overview' && (
            <div className="space-y-3 text-[13px]">
              <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-2.5">
                <div>
                  <div className="text-[11px] font-medium text-[var(--text-3)]">
                    {lang === 'zh' ? '业务目标' : 'Business Objective'}
                  </div>
                  <div className="mt-0.5 text-[var(--text)]">{r.objective || '—'}</div>
                </div>
                <div>
                  <div className="text-[11px] font-medium text-[var(--text-3)]">
                    {lang === 'zh' ? '风险事件' : 'Risk Event'}
                  </div>
                  <div className="mt-0.5 text-[var(--text)]">{r.eventDesc}</div>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <div className="text-[11px] font-medium text-[var(--text-3)]">
                      {lang === 'zh' ? '成因' : 'Cause'}
                    </div>
                    <div className="mt-0.5 text-[var(--text)]">{r.cause}</div>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-[var(--text-3)]">
                      {lang === 'zh' ? '后果' : 'Consequence'}
                    </div>
                    <div className="mt-0.5 text-[var(--text)]">{r.consequence}</div>
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-2 text-xs font-semibold text-[var(--text-2)]">
                  {lang === 'zh'
                    ? `关联控制 (${detail?.controls.length ?? 0})`
                    : `Linked Controls (${detail?.controls.length ?? 0})`}
                </div>
                {(detail?.controls.length ?? 0) === 0 ? (
                  <div className="rounded-xl bg-[var(--fill-subtle)] px-3.5 py-3 text-xs text-[var(--text-3)]">
                    {lang === 'zh'
                      ? '暂无关联控制；无测试通过控制依据时剩余评估不得降分送审。'
                      : 'No linked controls yet; residual reduction requires passed control evidence.'}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {detail?.controls.map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[var(--text)]">
                            {c.code} · {c.title}
                          </div>
                          <div className="text-xs text-[var(--text-3)]">
                            {c.ownerName} · {c.linkedRiskCodes.join(', ')}
                          </div>
                        </div>
                        <StatusPill
                          label={
                            c.effectiveness === 'effective'
                              ? lang === 'zh'
                                ? '有效'
                                : 'Effective'
                              : c.effectiveness === 'ineffective'
                                ? lang === 'zh'
                                  ? '无效'
                                  : 'Ineffective'
                                : lang === 'zh'
                                  ? '待测'
                                  : 'Untested'
                          }
                          tone={statusTone(c.effectiveness)}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {subTab === 'assessments' && (
            <div className="space-y-3">
              {(detail?.assessments.length ?? 0) === 0 ? (
                <div className="py-6 text-center text-xs text-[var(--text-3)]">
                  {lang === 'zh' ? '暂无评估记录，点击右下角“评估”创建' : 'No assessments yet'}
                </div>
              ) : (
                detail?.assessments.map((a) => (
                  <div key={a.id} className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--text)]">
                        {a.period} · rev.{a.revisionNo} · {a.matrixCode} v{a.matrixVersionNo}
                      </span>
                      <StatusPill label={t(statusI18nKey(a.status))} tone={statusTone(a.status)} />
                    </div>
                    <div className="flex flex-wrap gap-3 tabular-nums text-[var(--text-2)]">
                      <span>
                        {t('inherent')}: L{a.inherentL}×I{a.inherentI} = <strong>{a.inherentScore}</strong> (
                        {t(bandI18nKey(a.inherentBand))})
                      </span>
                      <span>
                        {t('residual')}: L{a.residualL}×I{a.residualI} = <strong>{a.residualScore}</strong> (
                        {t(bandI18nKey(a.residualBand))})
                      </span>
                    </div>
                    <p className="text-[var(--text-2)]">{a.rationale}</p>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {lang === 'zh' ? '评估人：' : 'Assessor: '}
                      {a.assessorName || '-'}
                      {a.reviewerName
                        ? ` · ${lang === 'zh' ? '复核人：' : 'Reviewer: '}${a.reviewerName} (${a.reviewComment})`
                        : ''}
                    </div>
                    {a.status === 'draft' && (
                      <div className="pt-1">
                        <PrimaryButton
                          size="sm"
                          onClick={async () => {
                            try {
                              await api.submitAssessment(a.id, a.version)
                              await hostToast('success', lang === 'zh' ? '已送审等待独立复核' : 'Submitted for review')
                              await fetchDetail()
                              onChanged()
                            } catch (err) {
                              await hostToast('error', (err as Error).message)
                            }
                          }}
                        >
                          {lang === 'zh' ? '送审复核' : 'Submit for Review'}
                        </PrimaryButton>
                      </div>
                    )}
                    {a.status === 'submitted' && (
                      <div className="space-y-2 pt-1">
                        <input
                          className="rk-input"
                          placeholder={lang === 'zh' ? '独立复核意见（退回必填）' : 'Independent review comment'}
                          value={reviewComment}
                          onChange={(e) => setReviewComment(e.target.value)}
                        />
                        <div className="flex items-center gap-2">
                          <PrimaryButton
                            size="sm"
                            onClick={async () => {
                              try {
                                await api.reviewAssessment(
                                  a.id,
                                  'approve',
                                  reviewComment || (lang === 'zh' ? '独立复核批准' : 'Approved'),
                                  a.version,
                                )
                                setReviewComment('')
                                await hostToast('success', lang === 'zh' ? '评估已批准' : 'Assessment approved')
                                await fetchDetail()
                                onChanged()
                              } catch (err) {
                                await hostToast('error', (err as Error).message)
                              }
                            }}
                          >
                            <CheckCircle2 className="size-3.5" />
                            {lang === 'zh' ? '独立批准' : 'Approve'}
                          </PrimaryButton>
                          <SecondaryButton
                            size="sm"
                            danger
                            onClick={async () => {
                              try {
                                await api.reviewAssessment(
                                  a.id,
                                  'return',
                                  reviewComment,
                                  a.version,
                                )
                                setReviewComment('')
                                await hostToast('info', lang === 'zh' ? '已退回修改' : 'Returned')
                                await fetchDetail()
                                onChanged()
                              } catch (err) {
                                await hostToast('error', (err as Error).message)
                              }
                            }}
                          >
                            {lang === 'zh' ? '退回' : 'Return'}
                          </SecondaryButton>
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {subTab === 'responses' && (
            <div className="space-y-3">
              <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
                <div className="text-xs font-semibold text-[var(--text)]">
                  {lang === 'zh' ? '新增应对措施' : 'Add Response Action'}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <AppSelect
                    value={respType}
                    onValueChange={setRespType}
                    options={[
                      { value: 'reduce', label: lang === 'zh' ? '降低 (Reduce)' : 'Reduce' },
                      { value: 'avoid', label: lang === 'zh' ? '规避 (Avoid)' : 'Avoid' },
                      { value: 'transfer', label: lang === 'zh' ? '转移 (Transfer)' : 'Transfer' },
                      { value: 'accept', label: lang === 'zh' ? '接受 (Accept)' : 'Accept' },
                    ]}
                  />
                  <input
                    className="rk-input sm:col-span-2"
                    placeholder={lang === 'zh' ? '措施标题' : 'Response action title'}
                    value={respTitle}
                    onChange={(e) => setRespTitle(e.target.value)}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <input
                      type="date"
                      className="rk-input"
                      value={respDue}
                      onChange={(e) => setRespDue(e.target.value)}
                    />
                  </div>
                  <PrimaryButton size="sm" onClick={handleAddResponse}>
                    {lang === 'zh' ? '添加措施' : 'Add Action'}
                  </PrimaryButton>
                </div>
              </div>

              {detail?.responses.map((rp) => (
                <div key={rp.id} className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[var(--text)]">
                      [{rp.type.toUpperCase()}] {rp.title}
                    </span>
                    <StatusPill label={t(statusI18nKey(rp.status))} tone={statusTone(rp.status)} />
                  </div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {rp.ownerName} · {lang === 'zh' ? '截止' : 'Due'} {rp.dueDate}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {(rp.status === 'open' || rp.status === 'returned') && (
                      <PrimaryButton
                        size="sm"
                        onClick={async () => {
                          try {
                            await api.submitResponse(
                              rp.id,
                              lang === 'zh' ? '已完成应对措施落实并附证明' : 'Completed with proof',
                              [],
                              rp.version,
                            )
                            await hostToast('success', lang === 'zh' ? '已提交完成证明' : 'Submitted')
                            await fetchDetail()
                            onChanged()
                          } catch (err) {
                            await hostToast('error', (err as Error).message)
                          }
                        }}
                      >
                        {lang === 'zh' ? '提交完成' : 'Submit Proof'}
                      </PrimaryButton>
                    )}
                    {rp.status === 'submitted' && (
                      <PrimaryButton
                        size="sm"
                        onClick={async () => {
                          try {
                            await api.verifyResponse(
                              rp.id,
                              'verified',
                              lang === 'zh' ? '独立验证通过' : 'Independently verified',
                              rp.version,
                            )
                            await hostToast('success', lang === 'zh' ? '已独立验证通过' : 'Verified')
                            await fetchDetail()
                            onChanged()
                          } catch (err) {
                            await hostToast('error', (err as Error).message)
                          }
                        }}
                      >
                        {lang === 'zh' ? '独立验证通过' : 'Verify'}
                      </PrimaryButton>
                    )}
                    <SecondaryButton
                      size="sm"
                      onClick={() => handleCreateHostTask(rp.id, rp.title, rp.ownerId)}
                    >
                      <ClipboardPlus className="size-3.5" />
                      {t('toTask')}
                    </SecondaryButton>
                  </div>
                </div>
              ))}
            </div>
          )}

          {subTab === 'acceptances' && (
            <div className="space-y-3">
              <div className="flex items-start gap-2 rounded-xl bg-[var(--warning-soft)] px-3 py-2.5 text-xs text-[var(--warning-text)]">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <span>
                  {lang === 'zh'
                    ? '风险接受绝不降低热图固有或剩余评分，仅在原分格旁标注接受状态；到期后自动标为已失效并生成唯一复评待办。'
                    : 'Risk acceptance never lowers heatmap scores; expiry marks status as expired and queues a single review task.'}
                </span>
              </div>

              <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
                <FieldLabel>{lang === 'zh' ? '发起限时风险接受申请' : 'Request Time-Boxed Acceptance'}</FieldLabel>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="min-w-0">
                    <FieldLabel required>{lang === 'zh' ? '失效日期' : 'Expires On'}</FieldLabel>
                    <input
                      type="date"
                      className="rk-input"
                      value={accExpires}
                      onChange={(e) => setAccExpires(e.target.value)}
                    />
                  </div>
                  <div className="flex items-end">
                    <PrimaryButton className="w-full" onClick={handleRequestAcceptance}>
                      {lang === 'zh' ? '提交接受申请' : 'Request Acceptance'}
                    </PrimaryButton>
                  </div>
                </div>
                <textarea
                  className="rk-textarea"
                  rows={2}
                  placeholder={lang === 'zh' ? '说明限时接受理由与补偿监控方案（必填）' : 'Acceptance rationale (required)'}
                  value={accRationale}
                  onChange={(e) => setAccRationale(e.target.value)}
                />
              </div>

              {detail?.acceptances.map((ac) => (
                <div key={ac.id} className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--text)]">
                      {lang === 'zh' ? '评分' : 'Score'} {ac.assessmentScore} · {lang === 'zh' ? '至' : 'Until'} {ac.expiresOn}
                    </span>
                    <StatusPill label={t(statusI18nKey(ac.status))} tone={statusTone(ac.status)} />
                  </div>
                  <p className="text-[var(--text-2)]">{ac.rationale}</p>
                  <div className="flex flex-wrap gap-2">
                    {ac.status === 'proposed' && (
                      <>
                        <PrimaryButton
                          size="sm"
                          onClick={async () => {
                            const ok = await hostConfirm({
                              title: lang === 'zh' ? '批准风险接受' : 'Approve Acceptance',
                              content:
                                lang === 'zh'
                                  ? `批准至 ${ac.expiresOn} 的限时风险接受（原分 ${ac.assessmentScore} 不变）？`
                                  : `Approve risk acceptance until ${ac.expiresOn}?`,
                            })
                            if (!ok) return
                            try {
                              await api.reviewAcceptance(ac.id, 'approve', '委员会批准', ac.version)
                              await hostToast('success', lang === 'zh' ? '已批准限时接受' : 'Approved')
                              await fetchDetail()
                              onChanged()
                            } catch (err) {
                              await hostToast('error', (err as Error).message)
                            }
                          }}
                        >
                          {lang === 'zh' ? '批准' : 'Approve'}
                        </PrimaryButton>
                        <SecondaryButton
                          size="sm"
                          danger
                          onClick={async () => {
                            try {
                              await api.reviewAcceptance(ac.id, 'reject', '理由不充分', ac.version)
                              await fetchDetail()
                              onChanged()
                            } catch (err) {
                              await hostToast('error', (err as Error).message)
                            }
                          }}
                        >
                          {lang === 'zh' ? '驳回' : 'Reject'}
                        </SecondaryButton>
                      </>
                    )}
                    {ac.status === 'approved' && (
                      <SecondaryButton
                        size="sm"
                        danger
                        onClick={async () => {
                          const ok = await hostConfirm({
                            title: lang === 'zh' ? '撤销风险接受' : 'Revoke Acceptance',
                            content: lang === 'zh' ? '确认立即撤销该风险接受？' : 'Revoke this risk acceptance?',
                          })
                          if (!ok) return
                          try {
                            await api.reviewAcceptance(ac.id, 'revoke', '条件变化提前撤销', ac.version)
                            await fetchDetail()
                            onChanged()
                          } catch (err) {
                            await hostToast('error', (err as Error).message)
                          }
                        }}
                      >
                        {lang === 'zh' ? '撤销' : 'Revoke'}
                      </SecondaryButton>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </RightDrawer>
  )
}
