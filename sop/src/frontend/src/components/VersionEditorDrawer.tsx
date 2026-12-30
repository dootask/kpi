import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  CopyPlus,
  GitBranch,
  Play,
  Plus,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react'
import { api } from '@/lib/api'
import { hostConfirm, hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type {
  DagValidation,
  ProcedureVersionDetail,
  StepEdgeItem,
  StepItem,
} from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
  StatusPill,
  roleLabel,
  statusI18nKey,
  statusTone,
} from './CommonUI'

interface EditableStep {
  stepKey: string
  position: number
  title: string
  roleKey: string
  reviewerRoleKey: string
  instructions: string
  critical: boolean
  signoffMode: 'single' | 'dual'
  expectedMinutes: number
  formSchemaRaw: string
}

interface EditableEdge {
  fromKey: string
  toKey: string
  conditionJson: string
  label: string
}

export default function VersionEditorDrawer({
  open,
  versionId,
  onClose,
  onChanged,
  onLaunchRun,
}: {
  open: boolean
  versionId: string | null
  onClose: () => void
  onChanged: () => void
  onLaunchRun: (versionId: string) => void
}) {
  const { lang, t } = useI18n()
  const activeId = useFrozenSnapshot(versionId, open)
  const [detail, setDetail] = useState<ProcedureVersionDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [validation, setValidation] = useState<DagValidation | null>(null)

  const [editSteps, setEditSteps] = useState<EditableStep[]>([])
  const [editEdges, setEditEdges] = useState<EditableEdge[]>([])
  const [changeSummary, setChangeSummary] = useState('')
  const [changeLevel, setChangeLevel] = useState<'initial' | 'minor' | 'major'>('major')
  const [actionNote, setActionNote] = useState('')

  async function loadDetail(id: string) {
    setLoading(true)
    try {
      const d = await api.getProcedureVersion(id)
      setDetail(d)
      setValidation(d.validation)
      setChangeSummary(d.version.changeSummary || '')
      setChangeLevel((d.version.changeLevel as 'initial' | 'minor' | 'major') || 'major')
      setEditSteps(
        d.steps.map((s: StepItem) => ({
          stepKey: s.stepKey,
          position: s.position,
          title: s.title,
          roleKey: s.roleKey,
          reviewerRoleKey: s.reviewerRoleKey,
          instructions: s.instructions,
          critical: s.critical,
          signoffMode: s.signoffMode === 'dual' ? 'dual' : 'single',
          expectedMinutes: s.expectedMinutes || 5,
          formSchemaRaw: s.formSchemaRaw || JSON.stringify(s.formSchema || {}),
        })),
      )
      setEditEdges(
        d.edges.map((e: StepEdgeItem) => ({
          fromKey: e.fromKey,
          toKey: e.toKey,
          conditionJson: e.conditionJson || JSON.stringify(e.condition || { op: 'always' }),
          label: e.label || '',
        })),
      )
    } catch (e) {
      await hostToast('error', (e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (open && activeId) {
      void loadDetail(activeId)
    }
  }, [open, activeId])

  const ver = detail?.version
  const isDraft = ver?.status === 'draft'

  async function handleSaveSteps() {
    if (!ver) return
    setBusy(true)
    try {
      const res = await api.saveProcedureSteps(ver.id, {
        expectedVersion: ver.version,
        steps: editSteps.map((s, idx) => ({
          stepKey: s.stepKey,
          position: idx + 1,
          title: s.title,
          roleKey: s.roleKey,
          reviewerRoleKey: s.reviewerRoleKey,
          instructions: s.instructions,
          critical: s.critical,
          signoffMode: s.signoffMode,
          expectedMinutes: s.expectedMinutes,
          formSchemaRaw: s.formSchemaRaw,
        })),
        edges: editEdges.map((e) => ({
          fromKey: e.fromKey,
          toKey: e.toKey,
          conditionJson: e.conditionJson,
          label: e.label,
        })),
      })
      setValidation(res.validation)
      await hostToast(
        res.validation.valid ? 'success' : 'warning',
        res.validation.valid
          ? lang === 'zh'
            ? '步骤图已保存且 DAG 校验通过'
            : 'Steps saved & DAG valid'
          : res.validation.errors[0]?.message || 'Validation warnings',
      )
      await loadDetail(ver.id)
      onChanged()
    } catch (e) {
      await hostToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleValidate() {
    if (!ver) return
    setBusy(true)
    try {
      const res = await api.validateProcedure(ver.id)
      setValidation(res)
      await hostToast(
        res.valid ? 'success' : 'warning',
        res.valid
          ? lang === 'zh'
            ? 'DAG 环路、可达性与关键岗位校验全部通过'
            : 'DAG validation passed'
          : res.errors[0]?.message || 'Validation failed',
      )
    } catch (e) {
      await hostToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleSubmitReview() {
    if (!ver) return
    setBusy(true)
    try {
      await api.submitVersion(ver.id, {
        changeLevel,
        changeSummary,
        expectedVersion: ver.version,
      })
      await hostToast(
        'success',
        lang === 'zh' ? '已提交独立审核' : 'Submitted for review',
      )
      await loadDetail(ver.id)
      onChanged()
    } catch (e) {
      await hostToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleReview(decision: 'approve' | 'return') {
    if (!ver) return
    setBusy(true)
    try {
      await api.reviewVersion(ver.id, {
        decision,
        note:
          actionNote.trim() ||
          (decision === 'approve' ? '独立审核通过' : '退回补充步骤细节'),
        expectedVersion: ver.version,
      })
      await hostToast(
        'success',
        decision === 'approve'
          ? lang === 'zh'
            ? '已独立批准该版本'
            : 'Version approved'
          : lang === 'zh'
            ? '已退回草稿修改'
            : 'Returned to draft',
      )
      setActionNote('')
      await loadDetail(ver.id)
      onChanged()
    } catch (e) {
      await hostToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handlePublish() {
    if (!ver) return
    const ok = await hostConfirm({
      title: lang === 'zh' ? '确认发布作业版本' : 'Publish SOP Version',
      content:
        lang === 'zh'
          ? `发布 ${ver.procedureCode} v${ver.versionNo} 为生效版本？重大变更将自动向相关站点岗位发放必签收要求，正在运行中的旧版实例保持旧版不变。`
          : `Publish ${ver.procedureCode} v${ver.versionNo}? Major changes require re-acknowledgement while running old instances stay frozen on their version.`,
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await api.publishVersion(ver.id, {
        requiresReack: ver.changeLevel === 'major' || ver.requiresReack,
        siteIds: ['site-hq'],
        expectedVersion: ver.version,
      })
      await hostToast(
        'success',
        lang === 'zh'
          ? `版本已生效，已生成 ${res.createdAckRequirements} 条岗位签收任务`
          : `Published (${res.createdAckRequirements} ack tasks issued)`,
      )
      await loadDetail(ver.id)
      onChanged()
    } catch (e) {
      await hostToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleWithdraw() {
    if (!ver) return
    setBusy(true)
    try {
      const prev = await api.withdrawVersion(ver.id, {
        previewOnly: true,
        reason: '',
        replacementNote: '',
      })
      const ok = await hostConfirm({
        title: lang === 'zh' ? '确认紧急撤版' : 'Emergency Version Withdrawal',
        content:
          lang === 'zh'
            ? `撤回 ${ver.procedureCode} v${ver.versionNo} 将立即暂停 ${prev.pausedRunCount} 个运行中的实例（不无声升级其版本），且禁止后续继续提交。是否继续？`
            : `Withdrawing ${ver.procedureCode} v${ver.versionNo} will immediately pause ${prev.pausedRunCount} active run(s) without silent upgrade. Continue?`,
      })
      if (!ok) return
      const res = await api.withdrawVersion(ver.id, {
        previewOnly: false,
        reason:
          actionNote.trim() || '紧急发现食安或合规偏差，立即撤回当前版本',
        replacementNote: '请等待新合规版本发布并完成岗位重签后再重启执行',
      })
      await hostToast(
        'warning',
        lang === 'zh'
          ? `已紧急撤版，已暂停 ${res.pausedRunCount} 个运行实例`
          : `Withdrawn; ${res.pausedRunCount} active run(s) paused`,
      )
      setActionNote('')
      await loadDetail(ver.id)
      onChanged()
    } catch (e) {
      await hostToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateNewVersion() {
    if (!ver) return
    setBusy(true)
    try {
      const next = await api.createVersionDraft(ver.procedureId, {
        changeLevel: 'major',
        changeSummary:
          lang === 'zh'
            ? `基于 v${ver.versionNo} 发起修订草稿`
            : `Draft revision cloned from v${ver.versionNo}`,
      })
      await hostToast(
        'success',
        lang === 'zh'
          ? `已复制生成 v${next.versionNo} 草稿`
          : `Created draft v${next.versionNo}`,
      )
      await loadDetail(next.id)
      onChanged()
    } catch (e) {
      await hostToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function addStepRow() {
    const idx = editSteps.length + 1
    const key = `step_${idx}`
    const prevKey = editSteps[editSteps.length - 1]?.stepKey
    setEditSteps([
      ...editSteps,
      {
        stepKey: key,
        position: idx,
        title: lang === 'zh' ? `新增步骤 ${idx}` : `New Step ${idx}`,
        roleKey: 'morning_baker',
        reviewerRoleKey: '',
        instructions: '',
        critical: false,
        signoffMode: 'single',
        expectedMinutes: 5,
        formSchemaRaw: '{}',
      },
    ])
    if (prevKey) {
      setEditEdges([
        ...editEdges,
        {
          fromKey: prevKey,
          toKey: key,
          conditionJson: '{"op":"always"}',
          label: lang === 'zh' ? '顺序' : 'Next',
        },
      ])
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={
        ver
          ? `${ver.procedureCode} v${ver.versionNo} · ${ver.procedureTitle}`
          : t('viewVersion')
      }
      subtitle={
        ver
          ? `${t(statusI18nKey(ver.status))} · ${ver.changeLevel === 'major' ? t('lvlMajor') : ver.changeLevel === 'minor' ? t('lvlMinor') : t('lvlInitial')}${ver.contentDigest ? ` · ${ver.contentDigest.slice(0, 10)}` : ''}`
          : undefined
      }
      widthClass="md:w-[740px]"
      footer={
        ver ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {isDraft ? (
                <>
                  <SecondaryButton
                    size="sm"
                    onClick={handleValidate}
                    disabled={busy}
                  >
                    {t('validateDag')}
                  </SecondaryButton>
                  <SecondaryButton
                    size="sm"
                    onClick={handleSaveSteps}
                    disabled={busy}
                  >
                    {t('saveSteps')}
                  </SecondaryButton>
                </>
              ) : null}
              {ver.allowedActions.includes('withdraw') ? (
                <SecondaryButton
                  size="sm"
                  danger
                  onClick={handleWithdraw}
                  disabled={busy}
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  <span>{t('withdrawVersion')}</span>
                </SecondaryButton>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {ver.allowedActions.includes('create_new_version') ? (
                <SecondaryButton
                  size="sm"
                  onClick={handleCreateNewVersion}
                  disabled={busy}
                >
                  <CopyPlus className="h-3.5 w-3.5" />
                  <span>{t('newVersionDraft')}</span>
                </SecondaryButton>
              ) : null}
              {ver.status === 'effective' ? (
                <PrimaryButton
                  size="sm"
                  onClick={() => {
                    onClose()
                    onLaunchRun(ver.id)
                  }}
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{t('launchRun')}</span>
                </PrimaryButton>
              ) : null}
              {ver.allowedActions.includes('submit') ? (
                <PrimaryButton
                  size="sm"
                  onClick={handleSubmitReview}
                  disabled={busy}
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{t('submitReview')}</span>
                </PrimaryButton>
              ) : null}
              {ver.allowedActions.includes('return') ? (
                <SecondaryButton
                  size="sm"
                  danger
                  onClick={() => handleReview('return')}
                  disabled={busy}
                >
                  {t('returnVersion')}
                </SecondaryButton>
              ) : null}
              {ver.allowedActions.includes('approve') ? (
                <PrimaryButton
                  size="sm"
                  onClick={() => handleReview('approve')}
                  disabled={busy}
                >
                  {t('approveVersion')}
                </PrimaryButton>
              ) : null}
              {ver.allowedActions.includes('publish') ? (
                <PrimaryButton
                  size="sm"
                  onClick={handlePublish}
                  disabled={busy}
                >
                  {t('publishVersion')}
                </PrimaryButton>
              ) : null}
            </div>
          </div>
        ) : undefined
      }
    >
      {loading || !detail || !ver ? (
        <div className="py-16 text-center text-xs text-[var(--text-3)]">
          {t('loading')}
        </div>
      ) : (
        <div className="space-y-5">
          {/* Status & Summary Strip */}
          <div className="rounded-xl bg-[var(--block-2)] p-4 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill
                label={t(statusI18nKey(ver.status))}
                tone={statusTone(ver.status)}
              />
              <StatusPill
                label={
                  ver.changeLevel === 'major'
                    ? t('lvlMajor')
                    : ver.changeLevel === 'minor'
                      ? t('lvlMinor')
                      : t('lvlInitial')
                }
                tone={ver.changeLevel === 'major' ? 'warning' : 'neutral'}
              />
              {ver.requiresReack ? (
                <StatusPill
                  label={lang === 'zh' ? '强制重新签收' : 'Re-ack Required'}
                  tone="info"
                />
              ) : null}
              <span className="text-xs text-[var(--text-3)]">
                {lang === 'zh' ? '作者' : 'Author'}: {ver.authorName}
                {ver.reviewerName
                  ? ` · ${lang === 'zh' ? '审核人' : 'Reviewer'}: ${ver.reviewerName}`
                  : ''}
              </span>
            </div>
            {ver.changeSummary ? (
              <p className="text-[13px] text-[var(--text)]">
                {ver.changeSummary}
              </p>
            ) : null}
            {ver.status === 'withdrawn' && ver.withdrawReason ? (
              <div className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger-text)]">
                <strong>{lang === 'zh' ? '撤版说明：' : 'Withdrawal: '}</strong>
                {ver.withdrawReason}
                {ver.replacementNote ? ` — ${ver.replacementNote}` : ''}
              </div>
            ) : null}
          </div>

          {/* Structured Diff vs Previous Version */}
          {detail.diff.length > 0 ? (
            <div className="rounded-xl bg-[var(--warning-soft)] p-4 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--warning-text)]">
                <GitBranch className="h-4 w-4" />
                <span>
                  {t('diffTitle')} (v{detail.diffFromVersionNo} → v{ver.versionNo})
                </span>
              </div>
              <div className="space-y-1.5">
                {detail.diff.map((d) => (
                  <div
                    key={d.stepKey}
                    className="rounded-lg bg-[var(--block)] px-3 py-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2 font-medium text-[var(--text)]">
                      <StatusPill
                        label={d.changeType}
                        tone={d.changeType === 'removed' ? 'danger' : 'warning'}
                      />
                      <span>
                        {d.title} ({d.stepKey})
                      </span>
                    </div>
                    <p className="mt-1 text-[var(--text-2)]">{d.summary}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* DAG Validation Result */}
          {validation ? (
            <div
              className={`rounded-xl p-3.5 text-xs ${
                validation.valid
                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                  : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
              }`}
            >
              <div className="flex items-center gap-2 font-medium">
                {validation.valid ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                )}
                <span>
                  {validation.valid
                    ? lang === 'zh'
                      ? `DAG 校验通过（${validation.reachableCount} 节点可达，拓扑序：${validation.topologicalOrder.join(' → ')}）`
                      : `DAG valid (${validation.reachableCount} reachable)`
                    : lang === 'zh'
                      ? `发现 ${validation.errors.length} 项编排阻断错误`
                      : `${validation.errors.length} validation error(s)`}
                </span>
              </div>
              {!validation.valid ? (
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {validation.errors.map((err, i) => (
                    <li key={i}>
                      [{err.code}] {err.message}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {/* Steps List / Editor */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-2)]">
                {lang === 'zh'
                  ? `可执行步骤 (${editSteps.length})`
                  : `Executable Steps (${editSteps.length})`}
              </h3>
              {isDraft ? (
                <SecondaryButton size="sm" onClick={addStepRow}>
                  <Plus className="h-3.5 w-3.5" />
                  <span>{lang === 'zh' ? '添加步骤' : 'Add Step'}</span>
                </SecondaryButton>
              ) : null}
            </div>

            {isDraft ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <FieldLabel>
                      {lang === 'zh' ? '变更级别' : 'Change Level'}
                    </FieldLabel>
                    <AppSelect
                      value={changeLevel}
                      onValueChange={(v) =>
                        setChangeLevel(v as 'initial' | 'minor' | 'major')
                      }
                      options={[
                        { value: 'major', label: t('lvlMajor') },
                        { value: 'minor', label: t('lvlMinor') },
                        { value: 'initial', label: t('lvlInitial') },
                      ]}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <FieldLabel>
                      {lang === 'zh' ? '变更摘要' : 'Change Summary'}
                    </FieldLabel>
                    <input
                      className="sop-input"
                      value={changeSummary}
                      onChange={(e) => setChangeSummary(e.target.value)}
                    />
                  </div>
                </div>

                {editSteps.map((st, idx) => (
                  <div
                    key={`${st.stepKey}-${idx}`}
                    className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--text)]">
                        #{idx + 1} · {st.stepKey}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setEditSteps(editSteps.filter((_, i) => i !== idx))
                        }
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div>
                        <FieldLabel>step_key</FieldLabel>
                        <input
                          className="sop-input"
                          value={st.stepKey}
                          onChange={(e) => {
                            const next = [...editSteps]
                            next[idx] = { ...st, stepKey: e.target.value }
                            setEditSteps(next)
                          }}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <FieldLabel>
                          {lang === 'zh' ? '步骤名称' : 'Step Title'}
                        </FieldLabel>
                        <input
                          className="sop-input"
                          value={st.title}
                          onChange={(e) => {
                            const next = [...editSteps]
                            next[idx] = { ...st, title: e.target.value }
                            setEditSteps(next)
                          }}
                        />
                      </div>
                      <div>
                        <FieldLabel>
                          {lang === 'zh' ? '执行岗位' : 'Executor Role'}
                        </FieldLabel>
                        <AppSelect
                          value={st.roleKey}
                          onValueChange={(v) => {
                            const next = [...editSteps]
                            next[idx] = { ...st, roleKey: v }
                            setEditSteps(next)
                          }}
                          options={[
                            { value: '', label: lang === 'zh' ? '（未指定）' : '(Unassigned)' },
                            { value: 'morning_baker', label: roleLabel('morning_baker', lang) },
                            { value: 'store_manager', label: roleLabel('store_manager', lang) },
                            { value: 'quality_reviewer', label: roleLabel('quality_reviewer', lang) },
                            { value: 'closing_lead', label: roleLabel('closing_lead', lang) },
                          ]}
                        />
                      </div>
                      <div>
                        <FieldLabel>
                          {lang === 'zh' ? '签核方式' : 'Signoff Mode'}
                        </FieldLabel>
                        <AppSelect
                          value={st.signoffMode}
                          onValueChange={(v) => {
                            const next = [...editSteps]
                            next[idx] = {
                              ...st,
                              signoffMode: v === 'dual' ? 'dual' : 'single',
                              reviewerRoleKey:
                                v === 'dual' ? 'quality_reviewer' : '',
                            }
                            setEditSteps(next)
                          }}
                          options={[
                            { value: 'single', label: t('stepSingle') },
                            { value: 'dual', label: t('stepDual') },
                          ]}
                        />
                      </div>
                      <div className="flex items-end pb-1">
                        <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text)]">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-[var(--brand)]"
                            checked={st.critical}
                            onChange={(e) => {
                              const next = [...editSteps]
                              next[idx] = { ...st, critical: e.target.checked }
                              setEditSteps(next)
                            }}
                          />
                          <span>{t('stepCritical')}</span>
                        </label>
                      </div>
                    </div>
                    <div>
                      <FieldLabel>
                        {lang === 'zh' ? '操作指引' : 'Instructions'}
                      </FieldLabel>
                      <textarea
                        className="sop-textarea min-h-[56px]"
                        value={st.instructions}
                        onChange={(e) => {
                          const next = [...editSteps]
                          next[idx] = { ...st, instructions: e.target.value }
                          setEditSteps(next)
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2.5">
                {detail.steps.map((s) => (
                  <div
                    key={s.id}
                    className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--fill)] text-[11px] font-semibold tabular-nums text-[var(--text-2)]">
                          {s.position}
                        </span>
                        <span className="text-[13px] font-semibold text-[var(--text)]">
                          {s.title}
                        </span>
                        <StatusPill
                          label={roleLabel(s.roleKey, lang)}
                          tone="info"
                        />
                        {s.critical ? (
                          <StatusPill label={t('stepCritical')} tone="danger" />
                        ) : null}
                        {s.signoffMode === 'dual' ? (
                          <StatusPill label={t('stepDual')} tone="warning" />
                        ) : null}
                      </div>
                      <span className="text-xs tabular-nums text-[var(--text-3)]">
                        ~{s.expectedMinutes}m
                      </span>
                    </div>
                    {s.instructions ? (
                      <p className="text-xs leading-relaxed text-[var(--text-2)]">
                        {s.instructions}
                      </p>
                    ) : null}
                    {(s.formSchema?.fields || []).length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {(s.formSchema.fields || []).map((f) => (
                          <span
                            key={f.key}
                            className="rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]"
                          >
                            {f.label}
                            {f.min !== undefined || f.max !== undefined
                              ? ` (${f.min ?? ''}–${f.max ?? ''}${f.unit || ''})`
                              : ''}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Edges / Conditional Branches */}
          {detail.edges.length > 0 ? (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-2)]">
                {lang === 'zh' ? '前置与条件分支连线' : 'Dependency & Branch Edges'}
              </h3>
              <div className="flex flex-wrap gap-2">
                {detail.edges.map((e) => (
                  <div
                    key={e.id}
                    className="rounded-lg bg-[var(--block-2)] px-2.5 py-1.5 text-xs text-[var(--text-2)]"
                  >
                    <span className="font-medium text-[var(--text)]">
                      {e.fromKey} → {e.toKey}
                    </span>
                    {e.label ? (
                      <span className="ml-1.5 text-[var(--text-3)]">
                        ({e.label})
                      </span>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Review / Withdraw Reason Note when applicable */}
          {(ver.allowedActions.includes('approve') ||
            ver.allowedActions.includes('withdraw')) && (
            <div>
              <FieldLabel>
                {lang === 'zh' ? '审核 / 撤版备注' : 'Review / Withdrawal Note'}
              </FieldLabel>
              <input
                className="sop-input"
                placeholder={
                  lang === 'zh'
                    ? '填写审批意见或紧急撤版原因...'
                    : 'Enter review note or withdrawal reason...'
                }
                value={actionNote}
                onChange={(e) => setActionNote(e.target.value)}
              />
            </div>
          )}

          {/* Version Acknowledgements Table */}
          {detail.ackRequirements.length > 0 ? (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-2)]">
                {lang === 'zh'
                  ? `版本岗位签收清单 (${detail.ackRequirements.filter((a) => a.status === 'acknowledged').length}/${detail.ackRequirements.length})`
                  : `Version Acknowledgements (${detail.ackRequirements.filter((a) => a.status === 'acknowledged').length}/${detail.ackRequirements.length})`}
              </h3>
              <div className="space-y-1.5">
                {detail.ackRequirements.map((a) => (
                  <div
                    key={a.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-[var(--text)]">
                        {a.userName}
                      </span>
                      <span className="text-[var(--text-3)]">
                        {roleLabel(a.roleKey, lang)}
                      </span>
                    </div>
                    <StatusPill
                      label={t(statusI18nKey(a.status))}
                      tone={statusTone(a.status)}
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </RightDrawer>
  )
}
