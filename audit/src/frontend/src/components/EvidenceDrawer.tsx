import { useEffect, useState } from 'react'
import { CheckCircle2, FileUp, RotateCcw } from 'lucide-react'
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
import { hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { AuthUser, EvidenceRequest, SampleItem } from '@/lib/types'

export default function EvidenceDrawer({
  open,
  projectId,
  request,
  sampleItems,
  me,
  onClose,
  onSaved,
}: {
  open: boolean
  projectId: string
  request: EvidenceRequest | null
  sampleItems: SampleItem[]
  me: AuthUser | null
  onClose: () => void
  onSaved: () => void
}) {
  const { lang, t } = useI18n()
  const active = useFrozenSnapshot(request, open)
  const isNew = !active

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [sampleId, setSampleId] = useState('')
  const [assigneeId, setAssigneeId] = useState('1003')
  const [assigneeName, setAssigneeName] = useState('赵敏')
  const [dueDate, setDueDate] = useState('2027-01-20')

  const [file, setFile] = useState<File | null>(null)
  const [manualFilename, setManualFilename] = useState('')
  const [note, setNote] = useState('')
  const [returnReason, setReturnReason] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setFile(null)
    setManualFilename('')
    setNote('')
    setReturnReason('')
    if (!request) {
      setTitle('')
      setDescription('')
      setSampleId(sampleItems[0]?.id || '')
      setAssigneeId('1003')
      setAssigneeName('赵敏')
      setDueDate('2027-01-20')
    }
  }, [open, request, sampleItems])

  const handleCreate = async () => {
    if (!title.trim() || !dueDate) {
      await hostToast('error', lang === 'zh' ? '请填写资料标题与截止日' : 'Title & due date required')
      return
    }
    setBusy(true)
    try {
      await api.createEvidenceRequest(projectId, {
        title: title.trim(),
        description: description.trim(),
        sampleId,
        assigneeId: Number(assigneeId) || 1003,
        assigneeName: assigneeName.trim() || '赵敏',
        dueDate,
      })
      await hostToast('success', lang === 'zh' ? '资料请求已派发' : 'Evidence request created')
      onSaved()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleSubmitEvidence = async () => {
    if (!active) return
    if (!file && !manualFilename.trim()) {
      await hostToast('error', lang === 'zh' ? '请选择文件或填写附件名' : 'File or filename required')
      return
    }
    setBusy(true)
    try {
      let fileId = ''
      let filename = manualFilename.trim()
      if (file) {
        const up = await api.uploadFile(file, 'restricted')
        fileId = up.id
        filename = up.filename
      }
      const ev = await api.submitEvidenceResponse(active.id, {
        fileId,
        filename,
        note: note.trim(),
        classification: 'restricted',
      })
      await hostToast(
        'success',
        lang === 'zh'
          ? `已追加证据修订版 v${ev.revisionNo}（旧版本已保留）`
          : `Appended revision v${ev.revisionNo}`,
      )
      onSaved()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleReviewRequest = async (decision: 'accept' | 'return') => {
    if (!active) return
    if (decision === 'return' && !returnReason.trim()) {
      await hostToast('error', lang === 'zh' ? '缺件退回必须说明原因' : 'Return reason required')
      return
    }
    setBusy(true)
    try {
      await api.reviewEvidenceRequest(active.id, decision, returnReason.trim())
      await hostToast(
        'success',
        decision === 'accept'
          ? lang === 'zh'
            ? '资料已确认接收'
            : 'Evidence accepted'
          : lang === 'zh'
            ? '已退回被审方补件'
            : 'Returned for missing docs',
      )
      onSaved()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const canSubmit = Boolean(active && me && active.assigneeId === me.userid)

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={
        active
          ? active.title
          : lang === 'zh'
            ? '发起审计资料请求'
            : 'Create Evidence Request'
      }
      subtitle={
        active
          ? `${active.projectCode} · ${active.assigneeName} · ${t('dueDate')}: ${active.dueDate}`
          : lang === 'zh'
            ? '按样本向被审责任人派发资料清单与截止日期'
            : 'Request supporting documents from auditee'
      }
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('close')}</SecondaryButton>
          {isNew ? (
            <PrimaryButton onClick={handleCreate} disabled={busy}>
              {t('submit')}
            </PrimaryButton>
          ) : canSubmit ? (
            <PrimaryButton onClick={handleSubmitEvidence} disabled={busy}>
              <FileUp className="h-3.5 w-3.5" />
              {lang === 'zh' ? '提交新版本证据' : 'Submit Evidence Revision'}
            </PrimaryButton>
          ) : null}
        </>
      }
    >
      {isNew ? (
        <div className="space-y-3.5">
          <div>
            <FieldLabel required>{lang === 'zh' ? '资料清单标题' : 'Request Title'}</FieldLabel>
            <input
              className="au-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={lang === 'zh' ? '例如：CG-0088 三单原件扫描件' : 'Document request title'}
            />
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '关联样本' : 'Sample Item'}</FieldLabel>
            <AppSelect
              value={sampleId}
              onValueChange={setSampleId}
              options={[
                { value: '', label: lang === 'zh' ? '通用资料请求' : 'General request' },
                ...sampleItems
                  .filter((s) => s.id)
                  .map((s) => ({ value: s.id as string, label: s.sourceKey })),
              ]}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel required>{lang === 'zh' ? '被审责任人' : 'Assignee'}</FieldLabel>
              <input
                className="au-input"
                value={assigneeName}
                onChange={(e) => setAssigneeName(e.target.value)}
              />
            </div>
            <div className="min-w-0">
              <FieldLabel required>{t('dueDate')}</FieldLabel>
              <input
                type="date"
                className="au-input"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
          </div>
          <div>
            <FieldLabel>{lang === 'zh' ? '资料明细说明' : 'Description'}</FieldLabel>
            <textarea
              className="au-textarea"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>
      ) : active ? (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <StatusPill label={t(statusI18nKey(active.status))} tone={statusTone(active.status)} />
            {active.sampleSourceKey ? (
              <span className="rounded-md bg-[var(--fill)] px-2 py-0.5 font-mono text-xs">
                {active.sampleSourceKey}
              </span>
            ) : null}
          </div>
          {active.description ? (
            <p className="text-xs leading-relaxed text-[var(--text-2)]">{active.description}</p>
          ) : null}
          {active.returnReason ? (
            <div className="rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
              {lang === 'zh' ? '退回补件说明：' : 'Return reason: '}
              {active.returnReason}
            </div>
          ) : null}

          <div>
            <FieldLabel>
              {lang === 'zh'
                ? `已提交证据版本链（共 ${active.items.length} 版 · 不可覆盖旧版）`
                : `Evidence Revisions (${active.items.length})`}
            </FieldLabel>
            {active.items.length === 0 ? (
              <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-3)]">
                {lang === 'zh' ? '尚未提交证据文件' : 'No evidence submitted yet'}
              </div>
            ) : (
              <div className="space-y-2">
                {active.items.map((it) => (
                  <div
                    key={it.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-[var(--text)]">
                        v{it.revisionNo} · {it.filename}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                        {it.submittedByName} · {it.createdAt.slice(0, 10)} · SHA256{' '}
                        <span className="font-mono">{it.sha256.slice(0, 12)}…</span>
                      </div>
                      {it.note ? <div className="mt-1 text-[var(--text-2)]">{it.note}</div> : null}
                    </div>
                    {it.fileId ? (
                      <a
                        href={`/apps/audit/api/files/${it.fileId}/download`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-medium text-[var(--primary-text)] hover:underline"
                      >
                        {lang === 'zh' ? '限权下载' : 'Download'}
                      </a>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>

          {canSubmit ? (
            <div className="border-t border-[var(--separator)] pt-4 space-y-3">
              <div className="text-xs font-semibold text-[var(--text)]">
                {lang === 'zh' ? '上传并追加新版本证据' : 'Upload New Evidence Revision'}
              </div>
              <input
                type="file"
                className="block w-full text-xs text-[var(--text-2)]"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
              <input
                className="au-input"
                value={manualFilename}
                onChange={(e) => setManualFilename(e.target.value)}
                placeholder={lang === 'zh' ? '或输入附件名称（演示）' : 'Or filename'}
              />
              <textarea
                className="au-textarea"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={lang === 'zh' ? '补充答复说明' : 'Submission note'}
              />
            </div>
          ) : null}

          {!canSubmit && (me?.isHead || me?.isLead || me?.isAuditor) ? (
            <div className="border-t border-[var(--separator)] pt-4 space-y-2.5">
              <div className="text-xs font-semibold text-[var(--text)]">
                {lang === 'zh' ? '审计组核收 / 缺件退回' : 'Auditor Review'}
              </div>
              <input
                className="au-input"
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                placeholder={lang === 'zh' ? '缺件退回原因（退回时必填）' : 'Missing doc reason'}
              />
              <div className="flex gap-2">
                <PrimaryButton size="sm" onClick={() => handleReviewRequest('accept')} disabled={busy}>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '核收通过' : 'Accept'}
                </PrimaryButton>
                <SecondaryButton
                  size="sm"
                  danger
                  onClick={() => handleReviewRequest('return')}
                  disabled={busy}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '缺件退回' : 'Return'}
                </SecondaryButton>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </RightDrawer>
  )
}
