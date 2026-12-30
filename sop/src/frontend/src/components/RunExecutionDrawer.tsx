import { useEffect, useState } from 'react'
import {
  AlertOctagon,
  ArrowLeftRight,
  CheckCircle2,
  Download,
  FilePlus2,
  Lock,
  PauseCircle,
  PlayCircle,
  ShieldCheck,
  SkipForward,
  Upload,
} from 'lucide-react'
import { ApiError, api } from '@/lib/api'
import { hostConfirm, hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { BlockingItem, RunDetail, StepRunItem } from '@/lib/types'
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

function draftStorageKey(userId: number, runId: string, versionId: string) {
  return `sop_draft:${userId}:${runId}:${versionId}`
}

export default function RunExecutionDrawer({
  open,
  runId,
  currentUserId,
  onClose,
  onChanged,
}: {
  open: boolean
  runId: string | null
  currentUserId: number
  onClose: () => void
  onChanged: () => void
}) {
  const { lang, t } = useI18n()
  const activeId = useFrozenSnapshot(runId, open)
  const [detail, setDetail] = useState<RunDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [selectedStepKey, setSelectedStepKey] = useState<string>('')
  const [blockers, setBlockers] = useState<BlockingItem[]>([])

  // Dynamic step input state
  const [stepValues, setStepValues] = useState<Record<string, unknown>>({})
  const [stepNote, setStepNote] = useState('')
  const [uploadedFileIds, setUploadedFileIds] = useState<string[]>([])
  const [uploadedNames, setUploadedNames] = useState<string[]>([])

  // Auxiliary modals / inline action drawers
  const [subPanel, setSubPanel] = useState<
    'none' | 'handoff' | 'deviation' | 'amend' | 'pause'
  >('none')
  const [auxReason, setAuxReason] = useState('')
  const [auxTargetUser, setAuxTargetUser] = useState('1004')
  const [auxTargetName, setAuxTargetName] = useState('马辰')
  const [auxRoleKey, setAuxRoleKey] = useState('morning_baker')
  const [amendNote, setAmendNote] = useState('')
  const [offlineConflictMsg, setOfflineConflictMsg] = useState('')

  async function loadRun(id: string) {
    setLoading(true)
    setOfflineConflictMsg('')
    try {
      const d = await api.getRun(id)
      setDetail(d)
      setBlockers(d.startBlockers || [])
      // Pick first actionable step (available / in_progress / submitted), or first step
      const actionable =
        d.steps.find(
          (s) =>
            s.status === 'in_progress' ||
            s.status === 'available' ||
            s.status === 'submitted',
        ) || d.steps[0]
      if (actionable && (!selectedStepKey || !d.steps.some((s) => s.stepKey === selectedStepKey))) {
        setSelectedStepKey(actionable.stepKey)
      }
    } catch (e) {
      await hostToast('error', (e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (open && activeId) {
      setSubPanel('none')
      void loadRun(activeId)
    }
  }, [open, activeId])

  const run = detail?.run
  const currentStep: StepRunItem | undefined =
    detail?.steps.find((s) => s.stepKey === selectedStepKey) || detail?.steps[0]

  // Hydrate step form values (prefer existing values, or user+run+version scoped offline draft!)
  useEffect(() => {
    if (!currentStep || !run) return
    const key = draftStorageKey(currentUserId, run.id, run.versionId)
    let localDraft: Record<string, unknown> = {}
    try {
      const raw = localStorage.getItem(key)
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, Record<string, unknown>>
        localDraft = parsed[currentStep.stepKey] || {}
      }
    } catch {
      // Ignore storage error
    }
    setStepValues({ ...currentStep.values, ...localDraft })
    setStepNote('')
    setUploadedFileIds([])
    setUploadedNames([])
  }, [currentStep?.id, currentStep?.status, run?.id, currentUserId])

  function updateFieldValue(fieldKey: string, val: unknown) {
    const next = { ...stepValues, [fieldKey]: val }
    setStepValues(next)
    if (run && currentStep) {
      try {
        const sk = draftStorageKey(currentUserId, run.id, run.versionId)
        const existing = JSON.parse(localStorage.getItem(sk) || '{}') as Record<
          string,
          unknown
        >
        existing[currentStep.stepKey] = next
        localStorage.setItem(sk, JSON.stringify(existing))
      } catch {
        // Ignore
      }
    }
  }

  function clearStepDraft(stepKey: string) {
    if (!run) return
    try {
      const sk = draftStorageKey(currentUserId, run.id, run.versionId)
      const existing = JSON.parse(localStorage.getItem(sk) || '{}') as Record<
        string,
        unknown
      >
      delete existing[stepKey]
      localStorage.setItem(sk, JSON.stringify(existing))
    } catch {
      // Ignore
    }
  }

  function exportLocalDraft() {
    if (!run) return
    const sk = draftStorageKey(currentUserId, run.id, run.versionId)
    const raw = localStorage.getItem(sk) || '{}'
    const blob = new Blob([raw], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${run.runCode}-offline-draft.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  async function handleStartRun() {
    if (!run) return
    setBusy(true)
    try {
      await api.startRun(run.id)
      setBlockers([])
      await hostToast(
        'success',
        lang === 'zh' ? '岗位与签收核验通过，已开工' : 'Run started',
      )
      await loadRun(run.id)
      onChanged()
    } catch (e) {
      if (e instanceof ApiError && e.blockingItems.length > 0) {
        setBlockers(e.blockingItems)
      }
      await hostToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleSubmitStep() {
    if (!run || !currentStep) return
    setBusy(true)
    setOfflineConflictMsg('')
    try {
      const res = await api.submitStep(currentStep.id, {
        values: stepValues,
        evidenceFileIds: uploadedFileIds,
        note: stepNote.trim(),
        expectedVersion: currentStep.version,
      })
      clearStepDraft(currentStep.stepKey)
      if (res.run.status === 'paused' && res.run.pauseSource === 'exception') {
        await hostToast(
          'warning',
          lang === 'zh'
            ? '实测值超限！已触发异常分支并暂停开店，请完成异常处置复测'
            : 'Out-of-range reading triggered exception branch and paused run',
        )
      } else if (res.stepRun.status === 'submitted') {
        await hostToast(
          'info',
          lang === 'zh'
            ? '步骤已提交，等待独立复核人双签确认'
            : 'Submitted; awaiting independent dual sign-off',
        )
      } else {
        await hostToast(
          'success',
          lang === 'zh' ? '步骤已确认完成' : 'Step verified',
        )
      }
      await loadRun(run.id)
      onChanged()
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setOfflineConflictMsg(e.message)
      }
      await hostToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleReviewStep(decision: 'verified' | 'return') {
    if (!run || !currentStep) return
    setBusy(true)
    try {
      await api.reviewStep(currentStep.id, {
        decision,
        note:
          stepNote.trim() ||
          (decision === 'verified' ? '独立复核通过' : '请重新执行并补齐留证'),
        expectedVersion: currentStep.version,
      })
      await hostToast(
        'success',
        decision === 'verified'
          ? lang === 'zh'
            ? '独立双签复核通过'
            : 'Dual sign-off verified'
          : lang === 'zh'
            ? '已退回重做'
            : 'Step returned',
      )
      await loadRun(run.id)
      onChanged()
    } catch (e) {
      await hostToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleSkipStep() {
    if (!run || !currentStep) return
    const ok = await hostConfirm({
      title: lang === 'zh' ? '确认授权跳过非关键步骤' : 'Authorized Step Skip',
      content:
        lang === 'zh'
          ? `确认跳过非关键步骤「${currentStep.title}」？跳过理由将记入不可篡改审计日志。`
          : `Skip non-critical step "${currentStep.title}"? The reason is recorded in the audit log.`,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.skipStep(
        currentStep.id,
        stepNote.trim() || '现场班次负责人授权跳过',
      )
      await hostToast('success', lang === 'zh' ? '已授权跳过步骤' : 'Step skipped')
      await loadRun(run.id)
      onChanged()
    } catch (e) {
      await hostToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleFileUpload(file: File | undefined) {
    if (!file) return
    setBusy(true)
    try {
      const res = await api.uploadFile(file)
      setUploadedFileIds((prev) => [...prev, res.id])
      setUploadedNames((prev) => [...prev, res.originalName])
      await hostToast(
        'success',
        lang === 'zh' ? `已上传留证：${res.originalName}` : `Uploaded ${res.originalName}`,
      )
    } catch (e) {
      await hostToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleAuxSubmit() {
    if (!run) return
    setBusy(true)
    try {
      if (subPanel === 'pause') {
        await api.pauseRun(run.id, auxReason.trim() || '现场异常人工暂停')
        await hostToast('warning', lang === 'zh' ? '已暂停执行单' : 'Run paused')
      } else if (subPanel === 'deviation') {
        await api.requestDeviation(run.id, {
          stepKey: currentStep?.stepKey || '',
          reason: auxReason.trim() || '现场临时偏离申请',
          scopeNote: '仅限本次执行单范围，不豁免关键步骤',
        })
        await hostToast(
          'success',
          lang === 'zh' ? '偏离申请已提交复核' : 'Deviation submitted',
        )
      } else if (subPanel === 'handoff') {
        await api.createHandoff(run.id, {
          roleKey: auxRoleKey,
          toUser: Number(auxTargetUser) || 1004,
          toUserName: auxTargetName.trim() || '马辰',
          note: auxReason.trim() || '班次交接',
        })
        await hostToast(
          'success',
          lang === 'zh'
            ? '交班单已发起，接班人须核验岗位授权与版本签收后接班'
            : 'Handoff created; incoming user must pass role & ack checks',
        )
      } else if (subPanel === 'amend') {
        await api.amendRun(run.id, {
          reason: auxReason.trim() || '完结后备注纠错补正',
          approverName: '谢芸',
          delta: {
            stepKey: currentStep?.stepKey || 'check_fridge_temp',
            noteCorrection: amendNote.trim() || '补录仪器编号备注，原始数值不变',
          },
        })
        await hostToast(
          'success',
          lang === 'zh'
            ? '补正链已追加，原始执行与签名记录保持不可篡改'
            : 'Amendment appended without altering original record',
        )
      }
      setSubPanel('none')
      setAuxReason('')
      setAmendNote('')
      await loadRun(run.id)
      onChanged()
    } catch (e) {
      await hostToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleCompleteRun() {
    if (!run) return
    const ok = await hostConfirm({
      title: lang === 'zh' ? '最终复核并完结执行单' : 'Complete SOP Run',
      content:
        lang === 'zh'
          ? `确认 ${run.runCode} 全部适用步骤均已达标并由独立复核人完结？完结后历史记录不可覆盖，仅可追加补正链。`
          : `Finalize ${run.runCode}? Completed records are immutable and can only be amended via append-only chain.`,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.completeRun(run.id, '整单最终复核合格')
      await hostToast('success', lang === 'zh' ? '执行单已最终完结' : 'Run completed')
      await loadRun(run.id)
      onChanged()
    } catch (e) {
      await hostToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleTerminateRun() {
    if (!run) return
    const isCancel = run.status === 'planned' || run.status === 'ready'
    const ok = await hostConfirm({
      title: isCancel
        ? lang === 'zh'
          ? '确认取消执行单'
          : 'Cancel Run'
        : lang === 'zh'
          ? '确认中止执行单'
          : 'Abort Run',
      content: isCancel
        ? lang === 'zh'
          ? '取消未开工执行单后，该单将单列于统计报表，不计入完成率分母。'
          : 'Cancelling an unstarted run separates it from completion denominator.'
        : lang === 'zh'
          ? '中止运行中执行单将保留全部已录入步骤与证据记录，不可恢复继续。'
          : 'Aborting preserves all recorded steps and evidence permanently.',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.terminateRun(
        run.id,
        isCancel ? '门店临时调整取消该次执行' : '现场异常无法继续，按规程中止',
      )
      await hostToast(
        'warning',
        isCancel
          ? lang === 'zh'
            ? '已取消执行单'
            : 'Run cancelled'
          : lang === 'zh'
            ? '已中止执行单'
            : 'Run aborted',
      )
      await loadRun(run.id)
      onChanged()
    } catch (e) {
      await hostToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleExportRun() {
    if (!run) return
    try {
      const res = await api.exportCsv({ kind: 'run_record', runId: run.id })
      window.open(api.downloadUrl(res.downloadUrl), '_blank')
    } catch (e) {
      await hostToast('error', (e as Error).message)
    }
  }

  const stepIndex =
    detail && currentStep
      ? detail.steps.findIndex((s) => s.stepKey === currentStep.stepKey)
      : 0

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={
        run
          ? `${run.runCode} · ${run.procedureCode} v${run.versionNo}`
          : t('openRunner')
      }
      subtitle={
        run
          ? `${run.siteName} · ${run.businessDate} · ${t(statusI18nKey(run.status))}`
          : undefined
      }
      widthClass="md:w-[820px]"
      footer={
        run ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <SecondaryButton size="sm" onClick={handleExportRun}>
                <Download className="h-3.5 w-3.5" />
                <span>CSV</span>
              </SecondaryButton>
              {run.allowedActions.includes('pause') ? (
                <SecondaryButton
                  size="sm"
                  onClick={() =>
                    setSubPanel(subPanel === 'pause' ? 'none' : 'pause')
                  }
                >
                  <PauseCircle className="h-3.5 w-3.5" />
                  <span>{t('pauseRun')}</span>
                </SecondaryButton>
              ) : null}
              {run.allowedActions.includes('handoff') ? (
                <SecondaryButton
                  size="sm"
                  onClick={() =>
                    setSubPanel(subPanel === 'handoff' ? 'none' : 'handoff')
                  }
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  <span>{t('initiateHandoff')}</span>
                </SecondaryButton>
              ) : null}
              {run.allowedActions.includes('request_deviation') ? (
                <SecondaryButton
                  size="sm"
                  onClick={() =>
                    setSubPanel(subPanel === 'deviation' ? 'none' : 'deviation')
                  }
                >
                  {t('requestDeviation')}
                </SecondaryButton>
              ) : null}
              {run.allowedActions.includes('amend') ? (
                <SecondaryButton
                  size="sm"
                  onClick={() =>
                    setSubPanel(subPanel === 'amend' ? 'none' : 'amend')
                  }
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  <span>{t('appendAmendment')}</span>
                </SecondaryButton>
              ) : null}
              {(run.allowedActions.includes('cancel') ||
                run.allowedActions.includes('abort')) && (
                <SecondaryButton
                  size="sm"
                  danger
                  onClick={handleTerminateRun}
                  disabled={busy}
                >
                  {t('terminateRun')}
                </SecondaryButton>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {run.allowedActions.includes('start') ? (
                <PrimaryButton
                  size="sm"
                  onClick={handleStartRun}
                  disabled={busy}
                >
                  <PlayCircle className="h-3.5 w-3.5" />
                  <span>{t('startRun')}</span>
                </PrimaryButton>
              ) : null}
              {run.allowedActions.includes('resume') ? (
                <PrimaryButton
                  size="sm"
                  onClick={async () => {
                    setBusy(true)
                    try {
                      await api.resumeRun(run.id, '异常解除恢复执行')
                      await hostToast('success', lang === 'zh' ? '已恢复执行' : 'Resumed')
                      await loadRun(run.id)
                      onChanged()
                    } catch (e) {
                      await hostToast('error', (e as Error).message)
                    } finally {
                      setBusy(false)
                    }
                  }}
                  disabled={busy}
                >
                  {t('resumeRun')}
                </PrimaryButton>
              ) : null}
              {run.allowedActions.includes('complete') ? (
                <PrimaryButton
                  size="sm"
                  onClick={handleCompleteRun}
                  disabled={busy}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>{t('completeRun')}</span>
                </PrimaryButton>
              ) : null}
            </div>
          </div>
        ) : undefined
      }
    >
      {loading || !detail || !run ? (
        <div className="py-16 text-center text-xs text-[var(--text-3)]">
          {t('loading')}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Pause / Withdrawal / Blocker Banners */}
          {run.status === 'paused' ? (
            <div className="rounded-xl bg-[var(--danger-soft)] p-3.5 text-xs text-[var(--danger-text)] space-y-1.5">
              <div className="flex items-center gap-2 font-semibold">
                <AlertOctagon className="h-4 w-4 shrink-0" />
                <span>
                  {run.pauseSource === 'withdrawal'
                    ? lang === 'zh'
                      ? '版本已紧急撤回 · 实例已强制暂停（保留原版本，禁止继续提交）'
                      : 'Version Withdrawn · Run Paused'
                    : lang === 'zh'
                      ? '异常分支已触发暂停 · 请先完成异常处置步骤并复测合格'
                      : 'Exception Pause Active · Complete Remediation Step First'}
                </span>
              </div>
              {run.pauseReason ? <p>{run.pauseReason}</p> : null}
            </div>
          ) : null}

          {offlineConflictMsg ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
              <span>{offlineConflictMsg}</span>
              <SecondaryButton size="sm" onClick={exportLocalDraft}>
                <Download className="h-3.5 w-3.5" />
                <span>{t('exportOfflineDraft')}</span>
              </SecondaryButton>
            </div>
          ) : null}

          {blockers.length > 0 ? (
            <div className="rounded-xl bg-[var(--warning-soft)] p-3.5 text-xs text-[var(--warning-text)] space-y-1.5">
              <div className="font-semibold">
                {lang === 'zh'
                  ? `开工门禁阻断（${blockers.length} 项待处理）`
                  : `Start Gate Blocked (${blockers.length})`}
              </div>
              <ul className="list-disc space-y-1 pl-5">
                {blockers.map((b, i) => (
                  <li key={i}>{b.message}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Inline Sub-panel for Pause / Handoff / Deviation / Amendment */}
          {subPanel !== 'none' ? (
            <div className="rounded-xl bg-[var(--block-2)] p-4 space-y-3">
              <div className="text-xs font-semibold text-[var(--text)]">
                {subPanel === 'pause'
                  ? t('pauseRun')
                  : subPanel === 'deviation'
                    ? t('requestDeviation')
                    : subPanel === 'handoff'
                      ? t('initiateHandoff')
                      : t('appendAmendment')}
              </div>
              {subPanel === 'handoff' ? (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <div>
                    <FieldLabel>{lang === 'zh' ? '交接岗位' : 'Role'}</FieldLabel>
                    <AppSelect
                      value={auxRoleKey}
                      onValueChange={setAuxRoleKey}
                      options={[
                        { value: 'morning_baker', label: roleLabel('morning_baker', lang) },
                        { value: 'store_manager', label: roleLabel('store_manager', lang) },
                      ]}
                    />
                  </div>
                  <div>
                    <FieldLabel>{lang === 'zh' ? '接班人 ID' : 'To User ID'}</FieldLabel>
                    <input
                      className="sop-input"
                      value={auxTargetUser}
                      onChange={(e) => setAuxTargetUser(e.target.value)}
                    />
                  </div>
                  <div>
                    <FieldLabel>{lang === 'zh' ? '接班人姓名' : 'To Name'}</FieldLabel>
                    <input
                      className="sop-input"
                      value={auxTargetName}
                      onChange={(e) => setAuxTargetName(e.target.value)}
                    />
                  </div>
                </div>
              ) : null}
              <div>
                <FieldLabel required>
                  {lang === 'zh' ? '原因 / 说明' : 'Reason / Notes'}
                </FieldLabel>
                <input
                  className="sop-input"
                  value={auxReason}
                  onChange={(e) => setAuxReason(e.target.value)}
                  placeholder={
                    lang === 'zh' ? '填写明确原因...' : 'Enter reason...'
                  }
                />
              </div>
              {subPanel === 'amend' ? (
                <div>
                  <FieldLabel required>
                    {lang === 'zh' ? '补正增量内容（原记录不覆盖）' : 'Amendment Delta'}
                  </FieldLabel>
                  <input
                    className="sop-input"
                    value={amendNote}
                    onChange={(e) => setAmendNote(e.target.value)}
                    placeholder={
                      lang === 'zh'
                        ? '如：补录温度计编号 THERM-HQ-02，原始 2.8℃ 保持不变'
                        : 'e.g. Thermometer ID correction; original reading preserved'
                    }
                  />
                </div>
              ) : null}
              <div className="flex justify-end gap-2">
                <SecondaryButton size="sm" onClick={() => setSubPanel('none')}>
                  {t('cancel')}
                </SecondaryButton>
                <PrimaryButton size="sm" onClick={handleAuxSubmit} disabled={busy}>
                  {t('confirm')}
                </PrimaryButton>
              </div>
            </div>
          ) : null}

          {/* Mobile Single-Step Switcher (<768px) */}
          <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 md:hidden">
            <SecondaryButton
              size="sm"
              disabled={stepIndex <= 0}
              onClick={() => {
                if (stepIndex > 0) {
                  setSelectedStepKey(detail.steps[stepIndex - 1].stepKey)
                }
              }}
            >
              {lang === 'zh' ? '上一步' : 'Prev'}
            </SecondaryButton>
            <span className="text-xs font-medium tabular-nums text-[var(--text)]">
              {stepIndex + 1} / {detail.steps.length}
            </span>
            <SecondaryButton
              size="sm"
              disabled={stepIndex >= detail.steps.length - 1}
              onClick={() => {
                if (stepIndex < detail.steps.length - 1) {
                  setSelectedStepKey(detail.steps[stepIndex + 1].stepKey)
                }
              }}
            >
              {lang === 'zh' ? '下一步' : 'Next'}
            </SecondaryButton>
          </div>

          {/* Split-pane on desktop (left step nav + right evidence/form); single step on mobile */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[240px_minmax(0,1fr)]">
            {/* Left Step Navigation (Desktop) */}
            <div className="hidden space-y-1.5 md:block">
              {detail.steps.map((s) => {
                const selected = s.stepKey === currentStep?.stepKey
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedStepKey(s.stepKey)}
                    className={`w-full rounded-xl px-3 py-2.5 text-left transition-colors ${
                      selected
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--block-2)] text-[var(--text)] sop-hover-block'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold">
                        {s.position}. {s.title}
                      </span>
                      {s.status === 'verified' ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                      ) : s.status === 'pending' ? (
                        <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                      ) : null}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <StatusPill
                        label={t(statusI18nKey(s.status))}
                        tone={statusTone(s.status)}
                      />
                      {s.critical ? (
                        <span className="text-[10px] font-medium text-[var(--danger-text)]">
                          {t('stepCritical')}
                        </span>
                      ) : null}
                    </div>
                  </button>
                )
              })}
            </div>

            {/* Right Active Step Execution & Evidence Panel */}
            {currentStep ? (
              <div className="min-w-0 space-y-4 rounded-xl bg-[var(--block-2)] p-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[var(--text)]">
                      {currentStep.position}. {currentStep.title}
                    </span>
                    <StatusPill
                      label={t(statusI18nKey(currentStep.status))}
                      tone={statusTone(currentStep.status)}
                    />
                    <StatusPill
                      label={roleLabel(currentStep.roleKey, lang)}
                      tone="info"
                    />
                    {currentStep.critical ? (
                      <StatusPill label={t('stepCritical')} tone="danger" />
                    ) : null}
                    {currentStep.signoffMode === 'dual' ? (
                      <StatusPill label={t('stepDual')} tone="warning" />
                    ) : null}
                  </div>
                  {currentStep.instructions ? (
                    <p className="text-xs leading-relaxed text-[var(--text-2)]">
                      {currentStep.instructions}
                    </p>
                  ) : null}
                </div>

                {/* Locked / Not Applicable Notice */}
                {currentStep.status === 'pending' ? (
                  <div className="flex items-center gap-2 rounded-lg bg-[var(--fill)] px-3 py-2.5 text-xs text-[var(--text-2)]">
                    <Lock className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                    <span>
                      {lang === 'zh'
                        ? '前置步骤尚未由服务端确认通过，当前步骤门禁锁定，禁止提前勾选。'
                        : 'Predecessor steps not yet verified by server; step locked.'}
                    </span>
                  </div>
                ) : null}

                {currentStep.status === 'not_applicable' &&
                currentStep.conditionEvidence ? (
                  <div className="rounded-lg bg-[var(--fill)] px-3 py-2 text-xs text-[var(--text-2)]">
                    {currentStep.conditionEvidence}
                  </div>
                ) : null}

                {/* Dynamic Step Form Fields */}
                {(currentStep.formSchema?.fields || []).length > 0 ? (
                  <div className="space-y-3">
                    {(currentStep.formSchema.fields || []).map((f) => {
                      const canEdit =
                        currentStep.allowedActions.includes('submit')
                      const val = stepValues[f.key]
                      return (
                        <div key={f.key}>
                          <FieldLabel required={f.required}>
                            {f.label}
                            {f.min !== undefined || f.max !== undefined
                              ? ` (${lang === 'zh' ? '规范' : 'Range'}: ${f.min ?? ''}–${f.max ?? ''}${f.unit || ''})`
                              : ''}
                          </FieldLabel>
                          {f.type === 'boolean' ? (
                            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text)]">
                              <input
                                type="checkbox"
                                className="h-4 w-4 accent-[var(--brand)]"
                                disabled={!canEdit}
                                checked={Boolean(val)}
                                onChange={(e) =>
                                  updateFieldValue(f.key, e.target.checked)
                                }
                              />
                              <span>
                                {lang === 'zh' ? '确认达标' : 'Confirmed'}
                              </span>
                            </label>
                          ) : f.type === 'number' ? (
                            <input
                              type="number"
                              step="0.1"
                              className="sop-input"
                              disabled={!canEdit}
                              value={
                                val === undefined || val === null
                                  ? ''
                                  : String(val)
                              }
                              onChange={(e) =>
                                updateFieldValue(
                                  f.key,
                                  e.target.value === ''
                                    ? ''
                                    : Number(e.target.value),
                                )
                              }
                            />
                          ) : (
                            <input
                              type="text"
                              className="sop-input"
                              disabled={!canEdit}
                              value={String(val ?? '')}
                              onChange={(e) =>
                                updateFieldValue(f.key, e.target.value)
                              }
                            />
                          )}
                        </div>
                      )
                    })}
                  </div>
                ) : null}

                {/* Step Note + Photo Upload when actionable */}
                {(currentStep.allowedActions.includes('submit') ||
                  currentStep.allowedActions.includes('verify')) && (
                  <div className="space-y-3 border-t border-[var(--separator)] pt-3">
                    <div>
                      <FieldLabel>
                        {lang === 'zh' ? '执行 / 复核备注' : 'Step / Review Note'}
                      </FieldLabel>
                      <input
                        className="sop-input"
                        value={stepNote}
                        onChange={(e) => setStepNote(e.target.value)}
                        placeholder={
                          lang === 'zh'
                            ? '可选填写现场记录或复核意见...'
                            : 'Optional observation or review note...'
                        }
                      />
                    </div>
                    {currentStep.allowedActions.includes('submit') ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 py-1.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]">
                          <Upload className="h-3.5 w-3.5" />
                          <span>
                            {lang === 'zh' ? '上传留证照片' : 'Upload Evidence'}
                          </span>
                          <input
                            type="file"
                            accept="image/*,.pdf"
                            className="hidden"
                            onChange={(e) =>
                              void handleFileUpload(e.target.files?.[0])
                            }
                          />
                        </label>
                        {uploadedNames.length > 0 ? (
                          <span className="text-xs text-[var(--primary-text)]">
                            {uploadedNames.join(', ')}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {currentStep.allowedActions.includes('skip') ? (
                        <SecondaryButton
                          size="sm"
                          onClick={handleSkipStep}
                          disabled={busy}
                        >
                          <SkipForward className="h-3.5 w-3.5" />
                          <span>{t('skipStep')}</span>
                        </SecondaryButton>
                      ) : null}
                      {currentStep.allowedActions.includes('submit') ? (
                        <PrimaryButton
                          size="sm"
                          onClick={handleSubmitStep}
                          disabled={busy}
                        >
                          {t('submit')}
                        </PrimaryButton>
                      ) : null}
                      {currentStep.allowedActions.includes('return') ? (
                        <SecondaryButton
                          size="sm"
                          danger
                          onClick={() => handleReviewStep('return')}
                          disabled={busy}
                        >
                          {t('dualReturn')}
                        </SecondaryButton>
                      ) : null}
                      {currentStep.allowedActions.includes('verify') ? (
                        <PrimaryButton
                          size="sm"
                          onClick={() => handleReviewStep('verified')}
                          disabled={busy}
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          <span>{t('dualVerify')}</span>
                        </PrimaryButton>
                      ) : null}
                    </div>
                  </div>
                )}

                {/* Immutable Measurement History for this Step (retains 7℃ & 3℃!) */}
                {currentStep.valuesHistory.length > 0 ? (
                  <div className="space-y-1.5 border-t border-[var(--separator)] pt-3">
                    <div className="text-[11px] font-semibold text-[var(--text-3)]">
                      {lang === 'zh'
                        ? `不可篡改实测留痕 (${currentStep.valuesHistory.length} 次)`
                        : `Immutable Measurement History (${currentStep.valuesHistory.length})`}
                    </div>
                    {currentStep.valuesHistory.map((h, i) => (
                      <div
                        key={i}
                        className="rounded-lg bg-[var(--block)] px-2.5 py-1.5 text-xs text-[var(--text-2)]"
                      >
                        <span className="font-mono text-[11px] text-[var(--text)]">
                          {JSON.stringify(h.values)}
                        </span>
                        {h.actorName ? (
                          <span className="ml-2 text-[var(--text-3)]">
                            {h.actorName}
                          </span>
                        ) : null}
                        {h.at ? (
                          <span className="ml-2 tabular-nums text-[var(--text-3)]">
                            {h.at.slice(0, 19).replace('T', ' ')}
                          </span>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Dual Signoffs & Post-Completion Amendments Chain */}
          {detail.signoffs.length > 0 || detail.amendments.length > 0 ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {detail.signoffs.length > 0 ? (
                <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-2">
                  <div className="text-xs font-semibold text-[var(--text-2)]">
                    {lang === 'zh' ? '步骤签核记录' : 'Step Sign-offs'}
                  </div>
                  {detail.signoffs.map((so) => (
                    <div key={so.id} className="text-xs text-[var(--text-2)]">
                      <span className="font-medium text-[var(--text)]">
                        {so.userName}
                      </span>{' '}
                      ({so.kind}) → <StatusPill label={so.result} tone={statusTone(so.result)} />
                      {so.note ? <p className="mt-0.5 text-[var(--text-3)]">{so.note}</p> : null}
                    </div>
                  ))}
                </div>
              ) : null}
              {detail.amendments.length > 0 ? (
                <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-2">
                  <div className="text-xs font-semibold text-[var(--text-2)]">
                    {lang === 'zh'
                      ? '完结后追加补正链（原始记录不可改）'
                      : 'Post-Completion Amendments (Append-Only)'}
                  </div>
                  {detail.amendments.map((am) => (
                    <div key={am.id} className="text-xs text-[var(--text-2)]">
                      <div className="font-medium text-[var(--text)]">
                        {am.reason}
                      </div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        {am.authorName} · {lang === 'zh' ? '批准人' : 'Approver'}:{' '}
                        {am.approverName} · {JSON.stringify(am.delta)}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </RightDrawer>
  )
}
