import { useEffect, useState } from 'react'
import { CheckCircle2, RotateCcw, Send, ShieldAlert } from 'lucide-react'
import {
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
  StatusPill,
  statusI18nKey,
  statusTone,
} from './CommonUI'
import { AppSelect } from './AppSelect'
import { api } from '@/lib/api'
import { hostConfirm, hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { AuthUser, SampleItem, Workpaper } from '@/lib/types'

export default function WorkpaperDrawer({
  open,
  projectId,
  workpaper,
  sampleItems,
  me,
  onClose,
  onSaved,
}: {
  open: boolean
  projectId: string
  workpaper: Workpaper | null
  sampleItems: SampleItem[]
  me: AuthUser | null
  onClose: () => void
  onSaved: () => void
}) {
  const { lang, t } = useI18n()
  const active = useFrozenSnapshot(workpaper, open)
  const isNew = !active

  const [refCode, setRefCode] = useState('')
  const [title, setTitle] = useState('')
  const [sampleId, setSampleId] = useState('')
  const [procedureText, setProcedureText] = useState('')
  const [expectedResult, setExpectedResult] = useState('')
  const [executionNotes, setExecutionNotes] = useState('')
  const [conclusion, setConclusion] = useState('effective')
  const [reviewNote, setReviewNote] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    if (workpaper) {
      setRefCode(workpaper.refCode)
      setTitle(workpaper.title)
      setSampleId(workpaper.sampleId)
      setProcedureText(workpaper.procedureText)
      setExpectedResult(workpaper.expectedResult)
      setExecutionNotes(workpaper.executionNotes)
      setConclusion(workpaper.conclusion === 'pending' ? 'effective' : workpaper.conclusion)
      setReviewNote('')
    } else {
      setRefCode('')
      setTitle('')
      setSampleId(sampleItems[0]?.id || '')
      setProcedureText('')
      setExpectedResult('')
      setExecutionNotes('')
      setConclusion('effective')
      setReviewNote('')
    }
  }, [open, workpaper, sampleItems])

  const handleCreate = async () => {
    if (!title.trim()) {
      await hostToast('error', lang === 'zh' ? '请填写底稿标题' : 'Title required')
      return
    }
    setBusy(true)
    try {
      await api.createWorkpaper(projectId, {
        refCode: refCode.trim(),
        title: title.trim(),
        sampleId,
        procedureText: procedureText.trim(),
        expectedResult: expectedResult.trim(),
        executionNotes: executionNotes.trim(),
        conclusion,
      })
      await hostToast('success', lang === 'zh' ? '底稿草稿已保存' : 'Workpaper draft created')
      onSaved()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleSubmit = async () => {
    if (!active) return
    const ok = await hostConfirm({
      title: lang === 'zh' ? '提交底稿复核' : 'Submit Workpaper',
      content:
        lang === 'zh'
          ? '提交后将锁定所引用证据的修订版本哈希，等待独立复核人审核。'
          : 'Submitting locks referenced evidence hashes for independent review.',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.submitWorkpaper(active.id, {
        conclusion,
        executionNotes: executionNotes.trim(),
      })
      await hostToast('success', lang === 'zh' ? '底稿已提交独立复核' : 'Workpaper submitted')
      onSaved()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleReview = async (decision: 'accept' | 'return') => {
    if (!active) return
    if (decision === 'return' && !reviewNote.trim()) {
      await hostToast('error', lang === 'zh' ? '退回底稿必须填写复核理由' : 'Return reason required')
      return
    }
    const ok = await hostConfirm({
      title:
        decision === 'accept'
          ? lang === 'zh'
            ? '复核通过底稿'
            : 'Accept Workpaper'
          : lang === 'zh'
            ? '退回底稿修订'
            : 'Return Workpaper',
      content:
        decision === 'accept'
          ? lang === 'zh'
            ? `确认接受底稿 ${active.refCode}？`
            : `Accept workpaper ${active.refCode}?`
          : lang === 'zh'
            ? `确认退回底稿 ${active.refCode}？退回后版本将递增为 v${active.revisionNo + 1}。`
            : `Return ${active.refCode}? Revision will increment.`,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.reviewWorkpaper(active.id, {
        decision,
        reason: reviewNote.trim() || '独立复核通过',
      })
      await hostToast(
        'success',
        decision === 'accept'
          ? lang === 'zh'
            ? '底稿复核已通过'
            : 'Workpaper accepted'
          : lang === 'zh'
            ? '底稿已退回执行人修订'
            : 'Workpaper returned',
      )
      onSaved()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const isSelfPerformer = Boolean(active && me && active.performerId === me.userid)

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={
        active
          ? `${active.refCode} · ${active.title}`
          : lang === 'zh'
            ? '编制审计底稿'
            : 'Create Audit Workpaper'
      }
      subtitle={
        active
          ? `v${active.revisionNo} · ${lang === 'zh' ? '执行人' : 'Performer'}: ${active.performerName}`
          : lang === 'zh'
            ? '记录审计程序、预期结果、执行测试与结论'
            : 'Record procedure, expected result, testing notes & conclusion'
      }
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('cancel')}</SecondaryButton>
          {isNew ? (
            <PrimaryButton onClick={handleCreate} disabled={busy}>
              {t('save')}
            </PrimaryButton>
          ) : active?.status === 'draft' ? (
            <PrimaryButton onClick={handleSubmit} disabled={busy}>
              <Send className="h-3.5 w-3.5" />
              {lang === 'zh' ? '锁定证据并提交复核' : 'Lock Evidence & Submit'}
            </PrimaryButton>
          ) : null}
        </>
      }
    >
      <div className="space-y-4">
        {active ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--fill)] px-3.5 py-2.5 text-xs">
            <StatusPill label={t(statusI18nKey(active.status))} tone={statusTone(active.status)} />
            <span className="text-[var(--text-2)]">
              {lang === 'zh' ? '修订版本' : 'Revision'}: v{active.revisionNo}
            </span>
            {active.sampleSourceKey ? (
              <span className="rounded-md bg-[var(--block)] px-2 py-0.5 font-mono text-[11px]">
                {active.sampleSourceKey}
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel>{lang === 'zh' ? '底稿索引号' : 'Ref Code'}</FieldLabel>
            <input
              className="au-input"
              value={refCode}
              disabled={!isNew}
              onChange={(e) => setRefCode(e.target.value)}
              placeholder="WP-004"
            />
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '关联冻结样本' : 'Linked Sample'}</FieldLabel>
            <AppSelect
              value={sampleId}
              disabled={!isNew}
              onValueChange={setSampleId}
              placeholder={lang === 'zh' ? '选择关联样本' : 'Select sample'}
              options={[
                { value: '', label: lang === 'zh' ? '不绑定单一样本' : 'No single sample' },
                ...sampleItems
                  .filter((s) => s.id)
                  .map((s) => ({
                    value: s.id as string,
                    label: `${s.sourceKey} (${s.stratum})`,
                  })),
              ]}
            />
          </div>
        </div>

        <div>
          <FieldLabel required>{lang === 'zh' ? '底稿标题' : 'Workpaper Title'}</FieldLabel>
          <input
            className="au-input"
            value={title}
            disabled={!isNew}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={lang === 'zh' ? '例如：采购验收单三单匹配测试' : 'Workpaper title'}
          />
        </div>

        <div>
          <FieldLabel>{lang === 'zh' ? '审计程序说明' : 'Audit Procedure'}</FieldLabel>
          <textarea
            className="au-textarea"
            value={procedureText}
            disabled={!isNew}
            onChange={(e) => setProcedureText(e.target.value)}
          />
        </div>

        <div>
          <FieldLabel>{lang === 'zh' ? '预期控制结果' : 'Expected Control Result'}</FieldLabel>
          <input
            className="au-input"
            value={expectedResult}
            disabled={!isNew}
            onChange={(e) => setExpectedResult(e.target.value)}
          />
        </div>

        <div>
          <FieldLabel>{lang === 'zh' ? '执行过程与测试记录' : 'Execution Notes'}</FieldLabel>
          <textarea
            className="au-textarea"
            value={executionNotes}
            disabled={active ? active.status !== 'draft' : false}
            onChange={(e) => setExecutionNotes(e.target.value)}
          />
        </div>

        <div>
          <FieldLabel required>{lang === 'zh' ? '测试结论' : 'Conclusion'}</FieldLabel>
          <AppSelect
            value={conclusion}
            disabled={active ? active.status !== 'draft' : false}
            onValueChange={setConclusion}
            options={[
              { value: 'effective', label: lang === 'zh' ? '控制有效 (effective)' : 'Effective' },
              { value: 'exception', label: lang === 'zh' ? '存在例外/缺陷 (exception)' : 'Exception' },
              { value: 'na', label: lang === 'zh' ? '不适用 (N/A)' : 'Not Applicable' },
            ]}
          />
        </div>

        {active && active.lockedEvidence.length > 0 ? (
          <div>
            <FieldLabel>
              {lang === 'zh' ? '已锁定证据哈希快照（不可被新答复覆盖）' : 'Locked Evidence Digests'}
            </FieldLabel>
            <div className="space-y-1.5 rounded-xl bg-[var(--block-2)] p-3 text-xs">
              {active.lockedEvidence.map((ev, i) => (
                <div key={i} className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-[var(--text)]">
                    {ev.evidenceId} (v{ev.revisionNo}) · {ev.pageRef}
                  </span>
                  <span className="truncate font-mono text-[10px] text-[var(--text-3)]">
                    {ev.sha256.slice(0, 16)}…
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {active?.reviewNote ? (
          <div className="rounded-xl bg-[var(--fill)] p-3 text-xs">
            <div className="font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '最近复核意见' : 'Latest Review Note'} ({active.reviewerName})
            </div>
            <p className="mt-1 text-[var(--text)]">{active.reviewNote}</p>
          </div>
        ) : null}

        {active && active.status === 'submitted' ? (
          <div className="border-t border-[var(--separator)] pt-4 space-y-2.5">
            <div className="text-xs font-semibold text-[var(--text)]">
              {lang === 'zh' ? '独立复核签署' : 'Independent Review'}
            </div>
            {isSelfPerformer ? (
              <div className="flex items-center gap-2 rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                {lang === 'zh'
                  ? '自审隔离生效：您是本底稿执行人，不可复核本人底稿，请由独立复核人签署。'
                  : 'Self-review isolation: performer cannot review own workpaper.'}
              </div>
            ) : (
              <>
                <textarea
                  className="au-textarea"
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder={
                    lang === 'zh'
                      ? '填写复核意见（退回时必填理由）'
                      : 'Review note (required when returning)'
                  }
                />
                <div className="flex items-center gap-2">
                  <PrimaryButton
                    size="sm"
                    onClick={() => handleReview('accept')}
                    disabled={busy}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {lang === 'zh' ? '复核通过' : 'Accept'}
                  </PrimaryButton>
                  <SecondaryButton
                    size="sm"
                    danger
                    onClick={() => handleReview('return')}
                    disabled={busy}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {lang === 'zh' ? '退回修订' : 'Return'}
                  </SecondaryButton>
                </div>
              </>
            )}
          </div>
        ) : null}
      </div>
    </RightDrawer>
  )
}
