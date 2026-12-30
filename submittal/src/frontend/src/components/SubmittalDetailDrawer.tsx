import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  GitBranch,
  ListChecks,
  MessageSquare,
  Pause,
  Play,
  Send,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react'
import {
  acknowledgeDistribution,
  addReviewComment,
  ApiClientError,
  closeCondition,
  controlWorkdayClock,
  createRevision,
  deleteSubmittal,
  distributeSubmittal,
  downloadDocumentFile,
  downloadPackagePDF,
  fetchAISummary,
  fetchSubmittalDetail,
  runPrecheck,
  submitForReview,
  submitReviewDecision,
  triggerBlobDownload,
  uploadSubmittalFile,
} from '@/lib/api'
import {
  confirmAction,
  createFollowupTaskSafe,
  pickUsersSafe,
  showToast,
} from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  AISummary,
  Condition,
  Recipient,
  SubmittalDetail,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { StatusBadge } from '@/components/StatusBadge'

interface Props {
  open: boolean
  submittalId: number | null
  initialTab?: DetailTab
  highlightRevisionId?: number | null
  onClose: () => void
  onChanged: () => void
  onOpenShare: (detail: SubmittalDetail) => void
}

export type DetailTab = 'overview' | 'revisions' | 'review' | 'conditions' | 'distribute'

export default function SubmittalDetailDrawer({
  open,
  submittalId,
  initialTab = 'overview',
  highlightRevisionId = null,
  onClose,
  onChanged,
  onOpenShare,
}: Props) {
  const { locale, t } = useI18n()
  const [detail, setDetail] = useState<SubmittalDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState<DetailTab>('overview')
  const [aiSummary, setAiSummary] = useState<AISummary | null>(null)
  const [supersededNotice, setSupersededNotice] = useState('')

  // Form states
  const [clockReason, setClockReason] = useState('')
  const [precheckNotes, setPrecheckNotes] = useState('')
  const [requireTestReport, setRequireTestReport] = useState(false)
  const [revSummary, setRevSummary] = useState('')
  const [revDrawingRef, setRevDrawingRef] = useState('')
  const [uploadCat, setUploadCat] = useState('submittal_doc')
  const [uploadPages, setUploadPages] = useState('')

  // Comment state
  const [commentStepId, setCommentStepId] = useState('')
  const [commentFileId, setCommentFileId] = useState('')
  const [commentPage, setCommentPage] = useState('1')
  const [commentCategory, setCommentCategory] = useState('clarification')
  const [commentContent, setCommentContent] = useState('')

  // Decision state
  const [decisionStepId, setDecisionStepId] = useState('')
  const [decisionValue, setDecisionValue] = useState<
    'approved' | 'approved_with_conditions' | 'revise_required'
  >('approved')
  const [decisionNotes, setDecisionNotes] = useState('')
  const [newCondTitle, setNewCondTitle] = useState('')
  const [newCondOwner, setNewCondOwner] = useState('')

  // Condition close state
  const [closingCondId, setClosingCondId] = useState<number | null>(null)
  const [closeEvidenceFileId, setCloseEvidenceFileId] = useState('')
  const [closeFieldRef, setCloseFieldRef] = useState('')
  const [closeNotes, setCloseNotes] = useState('')

  // Distribute state
  const [watermarkText, setWatermarkText] = useState('')
  const [distRecipients, setDistRecipients] = useState<Recipient[]>([])
  const [ackOrg, setAckOrg] = useState('')
  const [ackNotes, setAckNotes] = useState('')

  const reload = async (id: number) => {
    setLoading(true)
    setSupersededNotice('')
    try {
      const data = await fetchSubmittalDetail(id)
      setDetail(data)
      // Pre-select first active review step
      const activeStep = data.routes
        .flatMap((r) => r.steps)
        .find((s) => s.status === 'active')
      const anyStep = data.routes.flatMap((r) => r.steps)[0]
      if (activeStep) {
        setDecisionStepId(String(activeStep.id))
        setCommentStepId(String(activeStep.id))
      } else if (anyStep) {
        setCommentStepId(String(anyStep.id))
      }
      const curFiles = data.files.filter(
        (f) => f.revisionId === data.submittal.currentRevisionId,
      )
      if (curFiles[0]) {
        setCommentFileId(String(curFiles[0].id))
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (open && submittalId) {
      setTab(initialTab)
      setAiSummary(null)
      setClosingCondId(null)
      setSupersededNotice('')
      void reload(submittalId)
    }
  }, [open, submittalId, initialTab])

  const frozenDetail = useFrozenSnapshot(detail, open)
  const sub = frozenDetail?.submittal

  const handleClock = async (action: 'pause' | 'resume') => {
    if (!sub) return
    if (action === 'pause' && !clockReason.trim()) {
      await showToast(
        'warning',
        locale === 'zh' ? '暂停工作日时钟必须填写暂停原因' : 'Pause reason is required',
      )
      return
    }
    setBusy(true)
    try {
      const updated = await controlWorkdayClock(sub.id, {
        action,
        reason: clockReason.trim(),
        version: sub.version,
      })
      setDetail(updated)
      setClockReason('')
      onChanged()
      await showToast(
        'success',
        action === 'pause'
          ? locale === 'zh'
            ? '工作日时钟已暂停'
            : 'Workday clock paused'
          : locale === 'zh'
            ? '工作日时钟已恢复'
            : 'Workday clock resumed',
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handlePrecheck = async (passed: boolean) => {
    if (!sub) return
    setBusy(true)
    try {
      const updated = await runPrecheck(sub.id, {
        passed,
        notes: precheckNotes.trim(),
        requireTestReport,
        missingItems:
          !passed && !precheckNotes.trim()
            ? [locale === 'zh' ? '资料缺项退回补充' : 'Missing required documents']
            : [],
        version: sub.version,
      })
      setDetail(updated)
      setPrecheckNotes('')
      onChanged()
      await showToast(
        'success',
        passed
          ? locale === 'zh'
            ? '预检通过，可发起正式审查'
            : 'Precheck passed'
          : locale === 'zh'
            ? '已退回预检（不计入正式审查轮次）'
            : 'Returned to precheck (formal round not incremented)',
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleSubmitReview = async () => {
    if (!sub) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '发起正式审查' : 'Submit for Formal Review',
      content:
        locale === 'zh'
          ? `确认将 ${sub.submittalNo} (${sub.currentRevisionCode}) 提请正式审查并启动工作日时钟？`
          : `Submit ${sub.submittalNo} (${sub.currentRevisionCode}) for formal review?`,
    })
    if (!ok) return
    setBusy(true)
    try {
      const updated = await submitForReview(sub.id, { version: sub.version })
      setDetail(updated)
      onChanged()
      setTab('review')
      await showToast('success', locale === 'zh' ? '已进入正式审查流程' : 'Submitted for review')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleNewRevision = async () => {
    if (!sub) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '创建下一修订版' : 'Create Next Revision',
      content:
        locale === 'zh'
          ? `将为 ${sub.submittalNo} 创建严格递增的新版本 R${sub.currentRevisionNo + 1}。`
          : `Create strictly increasing revision R${sub.currentRevisionNo + 1}?`,
    })
    if (!ok) return
    setBusy(true)
    try {
      const updated = await createRevision(sub.id, {
        summary: revSummary.trim() || `修订版 R${sub.currentRevisionNo + 1}`,
        drawingRef: revDrawingRef.trim() || undefined,
        version: sub.version,
      })
      setDetail(updated)
      setRevSummary('')
      onChanged()
      await showToast(
        'success',
        locale === 'zh'
          ? `已创建新版本 ${updated.submittal.currentRevisionCode}`
          : `Created ${updated.submittal.currentRevisionCode}`,
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !sub) return
    setBusy(true)
    try {
      await uploadSubmittalFile(sub.id, file, {
        revisionId: sub.currentRevisionId,
        fileCategory: uploadCat,
        pageCount: Number(uploadPages) || undefined,
      })
      await reload(sub.id)
      onChanged()
      await showToast('success', locale === 'zh' ? `已上传 ${file.name}` : `Uploaded ${file.name}`)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleAddComment = async () => {
    if (!sub) return
    const stepId = Number(commentStepId)
    if (!stepId) {
      await showToast('warning', locale === 'zh' ? '请先发起审查以选择审查节点' : 'Select a review step')
      return
    }
    if (!commentContent.trim()) {
      await showToast('warning', locale === 'zh' ? '请填写批注内容' : 'Comment content is required')
      return
    }
    setBusy(true)
    try {
      await addReviewComment(stepId, {
        documentFileId: Number(commentFileId) || undefined,
        pageNumber: Number(commentPage) || 1,
        category: commentCategory,
        content: commentContent.trim(),
      })
      setCommentContent('')
      await reload(sub.id)
      await showToast('success', locale === 'zh' ? '已添加页码批注' : 'Page comment added')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleDecision = async () => {
    if (!sub) return
    const stepId = Number(decisionStepId)
    if (!stepId) {
      await showToast('warning', locale === 'zh' ? '暂无待决审查步骤' : 'No active step selected')
      return
    }
    if (decisionValue === 'revise_required') {
      const ok = await confirmAction({
        title: locale === 'zh' ? '退回修订确认' : 'Confirm Return for Revision',
        content:
          locale === 'zh'
            ? '并行审查中任一审查人退回将立即使本轮进入退回修订状态，确认提交？'
            : 'Returning for revision immediately halts this review round. Proceed?',
        okType: 'danger',
      })
      if (!ok) return
    }
    setBusy(true)
    try {
      const updated = await submitReviewDecision(stepId, {
        decision: decisionValue,
        notes: decisionNotes.trim(),
        conditions:
          decisionValue === 'approved_with_conditions' && newCondTitle.trim()
            ? [{ title: newCondTitle.trim(), ownerName: newCondOwner.trim() || undefined }]
            : [],
        version: sub.version,
      })
      setDetail(updated)
      setDecisionNotes('')
      setNewCondTitle('')
      onChanged()
      await showToast('success', locale === 'zh' ? '审查结论已提交' : 'Decision recorded')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleCloseCondition = async (cond: Condition) => {
    if (!sub) return
    setBusy(true)
    try {
      await closeCondition(cond.id, {
        evidenceFileId: Number(closeEvidenceFileId) || undefined,
        fieldRecordRef: closeFieldRef.trim() || undefined,
        closureNotes: closeNotes.trim(),
      })
      setClosingCondId(null)
      setCloseEvidenceFileId('')
      setCloseFieldRef('')
      setCloseNotes('')
      await reload(sub.id)
      onChanged()
      await showToast('success', locale === 'zh' ? '条件项已闭环关闭' : 'Condition closed')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handlePickRecipients = async () => {
    const res = await pickUsersSafe({
      selected: distRecipients.map((r) => r.userId).filter((id) => id > 0),
      title: locale === 'zh' ? '选择受控发行收件人' : 'Select Distribution Recipients',
    })
    if (res.status === 'picked') {
      setDistRecipients(
        res.users.map((u) => ({
          userId: u.userid,
          name: u.nickname,
          org: locale === 'zh' ? '项目部' : 'Project Team',
          role: locale === 'zh' ? '现场收件人' : 'Recipient',
        })),
      )
    }
  }

  const handleDistribute = async () => {
    if (!sub) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '受控发行确认' : 'Confirm Controlled Distribution',
      content:
        locale === 'zh'
          ? `确认发行 ${sub.submittalNo} ${sub.currentRevisionCode} 带水印受控包？此前已发行的旧版本将自动标记为“已替代失效”且不可删除。`
          : `Distribute ${sub.submittalNo} ${sub.currentRevisionCode}? Previous distributed revisions will be marked superseded.`,
      okType: 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      const updated = await distributeSubmittal(sub.id, {
        watermarkText: watermarkText.trim() || undefined,
        recipients: distRecipients.length > 0 ? distRecipients : undefined,
        version: sub.version,
      })
      setDetail(updated)
      onChanged()
      await showToast('success', locale === 'zh' ? '已生成带水印发行包并完成分发' : 'Watermarked package distributed')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleDownloadPackage = async (revisionId?: number) => {
    if (!sub) return
    setSupersededNotice('')
    try {
      const { blob, filename } = await downloadPackagePDF(sub.id, revisionId)
      triggerBlobDownload(blob, filename)
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'revision_superseded') {
        setSupersededNotice(err.message)
        await showToast('warning', err.message)
        return
      }
      await showToast('error', (err as Error).message)
    }
  }

  const handleDownloadFile = async (fileId: number, origName: string) => {
    setSupersededNotice('')
    try {
      const { blob, filename } = await downloadDocumentFile(fileId, origName)
      triggerBlobDownload(blob, filename)
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'revision_superseded') {
        setSupersededNotice(err.message)
        await showToast('warning', err.message)
        return
      }
      await showToast('error', (err as Error).message)
    }
  }

  const handleAcknowledge = async (distId: number) => {
    if (!sub) return
    setBusy(true)
    try {
      await acknowledgeDistribution({
        distributionSetId: distId,
        recipientOrg: ackOrg.trim() || undefined,
        notes: ackNotes.trim() || undefined,
      })
      setAckNotes('')
      await reload(sub.id)
      onChanged()
      await showToast('success', locale === 'zh' ? '已确认签收受控发行包' : 'Distribution acknowledged')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async () => {
    if (!sub) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '删除技术报审' : 'Delete Submittal',
      content:
        locale === 'zh'
          ? `确定删除草稿报审 ${sub.submittalNo}？此操作不可恢复（已发行版本受系统保护不可删除）。`
          : `Delete draft submittal ${sub.submittalNo}? Distributed revisions are immutable.`,
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await deleteSubmittal(sub.id)
      await showToast('success', locale === 'zh' ? '已删除报审记录' : 'Submittal deleted')
      onChanged()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleAICheck = async () => {
    if (!sub) return
    setBusy(true)
    try {
      const res = await fetchAISummary(sub.id)
      setAiSummary(res)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleAddTask = async () => {
    if (!sub) return
    const res = await createFollowupTaskSafe({
      name: `[技术报审] ${sub.submittalNo} ${sub.title} (${sub.currentRevisionCode})`,
      lines: [
        `项目：${sub.projectName} (${sub.projectCode})`,
        `适用区域：${sub.applicableZones || '—'} | 适用图纸：${sub.drawingRef || '—'}`,
        `当前状态：${t(`status_${sub.status}`)} | 未闭条件：${sub.openConditionCount} 项`,
      ],
    })
    if (res) {
      await showToast('success', locale === 'zh' ? '已发起系统跟进任务' : 'Follow-up task created')
    } else {
      await showToast('info', locale === 'zh' ? '请在工作台内打开以发起跟进任务' : 'Open inside workspace to create tasks')
    }
  }

  const tabs: Array<{ key: DetailTab; label: string; count?: number }> = [
    { key: 'overview', label: t('detailOverview') },
    {
      key: 'revisions',
      label: t('detailRevisions'),
      count: frozenDetail?.revisions.length,
    },
    {
      key: 'review',
      label: t('detailReview'),
      count: frozenDetail?.comments.length,
    },
    {
      key: 'conditions',
      label: t('detailConditions'),
      count: sub?.openConditionCount,
    },
    {
      key: 'distribute',
      label: t('detailDistribute'),
      count: frozenDetail?.distributionSets.length,
    },
  ]

  const currentRevFiles =
    frozenDetail?.files.filter((f) => f.revisionId === sub?.currentRevisionId) ?? []
  const allSteps = frozenDetail?.routes.flatMap((r) => r.steps) ?? []
  const activeSteps = allSteps.filter((s) => s.status === 'active')

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={sub ? `${sub.submittalNo} · ${sub.title}` : t('loading')}
      subtitle={
        sub
          ? `${sub.projectName} · ${t(`disc_${sub.discipline}`)} · ${sub.currentRevisionCode} · ${sub.applicableZones || '—'}`
          : undefined
      }
      widthClass="md:w-[700px]"
      footer={
        sub && (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {sub.status !== 'distributed' && sub.status !== 'superseded' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDelete}
                  className="sub-btn-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {t('delete')}
                </button>
              )}
              <button
                type="button"
                onClick={() => frozenDetail && onOpenShare(frozenDetail)}
                className="sub-btn-secondary"
              >
                <Share2 className="h-3.5 w-3.5" />
                {t('share')}
              </button>
              <button
                type="button"
                onClick={handleAddTask}
                className="sub-btn-secondary"
              >
                <ListChecks className="h-3.5 w-3.5" />
                {t('addTask')}
              </button>
            </div>
            <button type="button" onClick={onClose} className="sub-btn-secondary">
              {t('close')}
            </button>
          </div>
        )
      }
    >
      {loading && !sub ? (
        <div className="py-12 text-center text-sm text-[var(--text-3)]">
          {t('loading')}
        </div>
      ) : !sub || !frozenDetail ? null : (
        <div className="space-y-4">
          {/* Status strip + sub-tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={sub.status} />
              <span className="rounded-md bg-[var(--fill)] px-2 py-0.5 font-mono text-xs font-medium text-[var(--text)]">
                {sub.currentRevisionCode}
              </span>
              <span className="text-xs text-[var(--text-3)]">
                {t(`type_${sub.submittalType}`)} · {t(`disc_${sub.discipline}`)}
              </span>
              {sub.clockPausedAt && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                  <Pause className="h-3 w-3" />
                  {t('pausedTag')}
                </span>
              )}
            </div>
            <span className="inline-flex items-center gap-1 text-xs tabular-nums text-[var(--text-2)]">
              <Clock className="h-3.5 w-3.5 text-[var(--text-3)]" />
              {sub.workdayClockDays} {t('workdaysUnit')}
            </span>
          </div>

          {supersededNotice && (
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs text-[var(--warning-text)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{supersededNotice}</span>
            </div>
          )}

          {/* Segmented Drawer Tabs */}
          <div className="sub-no-scrollbar flex overflow-x-auto">
            <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
              {tabs.map((tb) => (
                <button
                  key={tb.key}
                  type="button"
                  onClick={() => setTab(tb.key)}
                  className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    tab === tb.key
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={
                    tab === tb.key
                      ? { boxShadow: 'var(--segment-shadow)' }
                      : undefined
                  }
                >
                  <span className="leading-none">{tb.label}</span>
                  {typeof tb.count === 'number' && tb.count > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                      <span>{tb.count}</span>
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* TAB 1: OVERVIEW */}
          {tab === 'overview' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl bg-[var(--block-2)] p-3.5 text-xs sm:grid-cols-3">
                <div>
                  <div className="text-[var(--text-3)]">{locale === 'zh' ? '项目' : 'Project'}</div>
                  <div className="mt-0.5 font-medium text-[var(--text)]">
                    {sub.projectName} ({sub.projectCode})
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{locale === 'zh' ? '适用图纸及版本' : 'Drawing Ref'}</div>
                  <div className="mt-0.5 font-medium text-[var(--text)]">
                    {sub.drawingRef || '—'}
                    {sub.drawingStatus === 'superseded' && (
                      <span className="ml-1 text-[var(--danger-text)]">(已废止)</span>
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{locale === 'zh' ? '适用楼栋/区域' : 'Applicable Zones'}</div>
                  <div className="mt-0.5 font-medium text-[var(--text)]">
                    {sub.applicableZones || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{locale === 'zh' ? '规范条款' : 'Spec Section'}</div>
                  <div className="mt-0.5 font-medium text-[var(--text)]">
                    {sub.specSection || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{locale === 'zh' ? '供货商' : 'Supplier'}</div>
                  <div className="mt-0.5 font-medium text-[var(--text)]">
                    {sub.supplier || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-3)]">{locale === 'zh' ? '正式审查轮次' : 'Formal Rounds'}</div>
                  <div className="mt-0.5 font-medium tabular-nums text-[var(--text)]">
                    {sub.formalRoundCount} {t('roundsUnit')}
                  </div>
                </div>
                <div className="col-span-2 sm:col-span-3">
                  <div className="text-[var(--text-3)]">{locale === 'zh' ? '规格型号' : 'Specification'}</div>
                  <div className="mt-0.5 text-[var(--text)]">{sub.specification || '—'}</div>
                </div>
                <div className="col-span-2 sm:col-span-3">
                  <div className="text-[var(--text-3)]">{locale === 'zh' ? '差异说明' : 'Deviation Notes'}</div>
                  <div className="mt-0.5 text-[var(--text)]">{sub.deviationNotes || '—'}</div>
                </div>
                {sub.externalRefNo && (
                  <div className="col-span-2 sm:col-span-3">
                    <div className="text-[var(--text-3)]">{locale === 'zh' ? '外部引用（只存编号不跨库）' : 'External Reference'}</div>
                    <div className="mt-0.5 font-mono text-[var(--text-2)]">
                      {sub.externalRefSystem.toUpperCase()} / {sub.externalRefNo} {sub.externalRefVersion}
                    </div>
                  </div>
                )}
              </div>

              {/* Workday clock control */}
              <div className="space-y-2 border-t border-[var(--separator)] pt-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--text)]">
                    {locale === 'zh' ? '工作日时钟与暂停记录' : 'Workday Clock'}
                  </span>
                  <span className="tabular-nums text-[var(--text-2)]">
                    {locale === 'zh' ? '累计' : 'Net'} {sub.workdayClockDays} {t('workdaysUnit')}
                    {sub.clockPausedDays > 0
                      ? ` (${locale === 'zh' ? '已扣暂停' : 'paused'} ${sub.clockPausedDays}d)`
                      : ''}
                  </span>
                </div>
                {sub.clockPausedAt ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--warning-soft)] px-3 py-2 text-xs text-[var(--warning-text)]">
                    <span>
                      {locale === 'zh' ? '暂停原因：' : 'Paused: '}
                      {sub.clockPauseReason}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleClock('resume')}
                      className="sub-btn-secondary h-7 text-xs"
                    >
                      <Play className="h-3.5 w-3.5" />
                      {t('resumeClock')}
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      className="sub-input flex-1"
                      value={clockReason}
                      onChange={(e) => setClockReason(e.target.value)}
                      placeholder={
                        locale === 'zh'
                          ? '填写暂停原因（如：等待第三方试验室耐火复测）'
                          : 'Pause reason (e.g. awaiting lab test report)'
                      }
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleClock('pause')}
                      className="sub-btn-secondary shrink-0"
                    >
                      <Pause className="h-3.5 w-3.5" />
                      {t('pauseClock')}
                    </button>
                  </div>
                )}
              </div>

              {/* AI Read-Only Compliance Check */}
              <div className="space-y-2 border-t border-[var(--separator)] pt-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text)]">
                    {t('aiCheck')}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleAICheck}
                    className="sub-btn-secondary h-7 text-xs"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                    {locale === 'zh' ? '生成只读核查摘要' : 'Run Check'}
                  </button>
                </div>
                {aiSummary && (
                  <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3 text-xs">
                    <div className="text-[11px] text-[var(--text-3)]">{aiSummary.notice}</div>
                    {aiSummary.specGaps.length === 0 && aiSummary.namingWarnings.length === 0 ? (
                      <div className="flex items-center gap-1.5 text-[var(--primary-text)]">
                        <CheckCircle2 className="h-4 w-4" />
                        <span>{locale === 'zh' ? '未发现规范条款或命名缺口。' : 'No spec or naming gaps detected.'}</span>
                      </div>
                    ) : (
                      <ul className="list-disc space-y-1 pl-4 text-[var(--text-2)]">
                        {aiSummary.specGaps.map((g) => (
                          <li key={g}>{g}</li>
                        ))}
                        {aiSummary.namingWarnings.map((w) => (
                          <li key={w}>{w}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>

              {/* Audit Timeline */}
              <div className="space-y-2 border-t border-[var(--separator)] pt-3.5">
                <div className="text-xs font-semibold text-[var(--text)]">
                  {locale === 'zh' ? '不可变审计时间线' : 'Audit Timeline'}
                </div>
                <div className="space-y-2">
                  {frozenDetail.events.slice(0, 8).map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-start justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="font-medium text-[var(--text)]">{ev.actorName}</span>
                        <span className="ml-1.5 text-[var(--text-2)]">{ev.summary}</span>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-[var(--text-3)]">
                        {ev.createdAt.slice(0, 16).replace('T', ' ')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: PRECHECK & REVISIONS */}
          {tab === 'revisions' && (
            <div className="space-y-4">
              {(sub.status === 'draft' || sub.status === 'precheck') && (
                <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {locale === 'zh' ? '资料员完整性预检' : 'Document Controller Precheck'}
                  </div>
                  <p className="text-xs text-[var(--text-3)]">
                    {locale === 'zh'
                      ? '检查必填项、文件页数、重复文件、是否引用已废止图纸。缺项退回停在预检，不占用正式审查轮次。'
                      : 'Check required fields, page count, duplicates, and active drawings. Precheck rejection does not consume a formal review round.'}
                  </p>
                  <label className="flex items-center gap-2 text-xs text-[var(--text)]">
                    <input
                      type="checkbox"
                      checked={requireTestReport}
                      onChange={(e) => setRequireTestReport(e.target.checked)}
                      className="h-4 w-4 accent-[var(--brand)]"
                    />
                    {locale === 'zh'
                      ? '强制要求附带检测报告（test_report）'
                      : 'Require test_report attachment'}
                  </label>
                  <input
                    className="sub-input"
                    value={precheckNotes}
                    onChange={(e) => setPrecheckNotes(e.target.value)}
                    placeholder={
                      locale === 'zh'
                        ? '预检意见或缺失项说明（如：缺耐火检测报告）'
                        : 'Precheck remarks or missing items'
                    }
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handlePrecheck(false)}
                      className="sub-btn-danger"
                    >
                      {t('precheckReject')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handlePrecheck(true)}
                      className="sub-btn-secondary"
                    >
                      {t('precheckPass')}
                    </button>
                    {frozenDetail.revisions[0]?.precheckPassed && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleSubmitReview}
                        className="sub-btn-primary"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {t('submitReview')}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {sub.status !== 'under_review' && (
                <div className="space-y-2.5 border-t border-[var(--separator)] pt-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                    <GitBranch className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                    {t('newRevision')} (R{sub.currentRevisionNo + 1})
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      className="sub-input"
                      value={revSummary}
                      onChange={(e) => setRevSummary(e.target.value)}
                      placeholder={locale === 'zh' ? '新版本变更说明' : 'Revision summary'}
                    />
                    <input
                      className="sub-input"
                      value={revDrawingRef}
                      onChange={(e) => setRevDrawingRef(e.target.value)}
                      placeholder={sub.drawingRef || 'A-104 Rev.C'}
                    />
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleNewRevision}
                    className="sub-btn-secondary"
                  >
                    {t('newRevision')}
                  </button>
                </div>
              )}

              <div className="space-y-2 border-t border-[var(--separator)] pt-3.5">
                <div className="text-xs font-semibold text-[var(--text)]">
                  {locale === 'zh' ? '版本演化链（版本号严格递增）' : 'Revision History'}
                </div>
                {frozenDetail.revisions.map((rev) => (
                  <div
                    key={rev.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs ${
                      highlightRevisionId === rev.id
                        ? 'bg-[var(--primary-soft)] ring-1 ring-[var(--brand)]'
                        : 'bg-[var(--block-2)]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-[var(--text)]">
                          {rev.revisionCode}
                        </span>
                        <StatusBadge status={rev.status} />
                        <span className="text-[11px] text-[var(--text-3)]">
                          {rev.drawingRef} · {rev.applicableZones}
                        </span>
                      </div>
                      <div className="mt-1 text-[var(--text-2)]">{rev.summary}</div>
                      {rev.precheckNotes && (
                        <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                          {locale === 'zh' ? '预检：' : 'Precheck: '}
                          {rev.precheckNotes}
                        </div>
                      )}
                    </div>
                    {(rev.status === 'distributed' || rev.status === 'superseded') && (
                      <button
                        type="button"
                        onClick={() => handleDownloadPackage(rev.id)}
                        className="sub-btn-secondary h-7 text-xs"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {rev.status === 'superseded'
                          ? locale === 'zh'
                            ? '检验旧版下载'
                            : 'Check Old Pkg'
                          : locale === 'zh'
                            ? '下载发行包'
                            : 'Package PDF'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: REVIEW ROUTE & PAGE COMMENTS */}
          {tab === 'review' && (
            <div className="space-y-4">
              {frozenDetail.routes.length === 0 ? (
                <div className="rounded-xl bg-[var(--block-2)] p-4 text-xs text-[var(--text-3)]">
                  {locale === 'zh'
                    ? '当前版本尚未进入正式审查。请在「预检与版本」完成预检后发起正式审查。'
                    : 'No formal review route started yet.'}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {locale === 'zh' ? '串并行审查步骤' : 'Serial & Parallel Review Steps'}
                  </div>
                  {allSteps.map((st) => (
                    <div
                      key={st.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-2)]">
                            #{st.stepOrder} {st.stepMode === 'parallel' ? (locale === 'zh' ? '并行' : 'Parallel') : (locale === 'zh' ? '串行' : 'Serial')}
                          </span>
                          <span className="font-medium text-[var(--text)]">
                            {t(`role_${st.roleName}`)} · {st.reviewerName}
                          </span>
                        </div>
                        {st.decisionNotes && (
                          <div className="mt-1 text-[var(--text-2)]">{st.decisionNotes}</div>
                        )}
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          st.status === 'active'
                            ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                            : st.status === 'approved'
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              : st.status === 'approved_with_conditions'
                                ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                                : st.status === 'revise_required'
                                  ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                                  : 'bg-[var(--fill)] text-[var(--text-3)]'
                        }`}
                      >
                        {st.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {activeSteps.length > 0 && sub.status === 'under_review' && (
                <div className="space-y-3 border-t border-[var(--separator)] pt-3.5">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {t('submitDecision')}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <AppSelect
                      value={decisionStepId}
                      onValueChange={setDecisionStepId}
                      options={activeSteps.map((s) => ({
                        value: String(s.id),
                        label: `#${s.stepOrder} ${s.reviewerName} (${t(`role_${s.roleName}`)})`,
                      }))}
                    />
                    <AppSelect
                      value={decisionValue}
                      onValueChange={(v) =>
                        setDecisionValue(
                          v as 'approved' | 'approved_with_conditions' | 'revise_required',
                        )
                      }
                      options={[
                        { value: 'approved', label: t('status_approved') },
                        {
                          value: 'approved_with_conditions',
                          label: t('status_approved_with_conditions'),
                        },
                        {
                          value: 'revise_required',
                          label: t('status_revise_required'),
                        },
                      ]}
                    />
                  </div>
                  {decisionValue === 'approved_with_conditions' && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        className="sub-input"
                        value={newCondTitle}
                        onChange={(e) => setNewCondTitle(e.target.value)}
                        placeholder={
                          locale === 'zh'
                            ? '条件项标题（如：补充耐火检测报告）'
                            : 'Condition title'
                        }
                      />
                      <input
                        className="sub-input"
                        value={newCondOwner}
                        onChange={(e) => setNewCondOwner(e.target.value)}
                        placeholder={locale === 'zh' ? '责任人姓名' : 'Owner name'}
                      />
                    </div>
                  )}
                  <textarea
                    rows={2}
                    className="sub-textarea"
                    value={decisionNotes}
                    onChange={(e) => setDecisionNotes(e.target.value)}
                    placeholder={locale === 'zh' ? '填写审查意见' : 'Decision notes'}
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleDecision}
                    className="sub-btn-primary"
                  >
                    {t('submitDecision')}
                  </button>
                </div>
              )}

              {/* Page-level comment section */}
              <div className="space-y-3 border-t border-[var(--separator)] pt-3.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                  <MessageSquare className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                  {t('addComment')}
                </div>
                {allSteps.length > 0 && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <AppSelect
                        value={commentFileId}
                        onValueChange={setCommentFileId}
                        placeholder={locale === 'zh' ? '选择附件' : 'Select file'}
                        options={currentRevFiles.map((f) => ({
                          value: String(f.id),
                          label: `${f.originalName} (${f.pageCount}p)`,
                        }))}
                      />
                      <input
                        type="number"
                        min={1}
                        className="sub-input"
                        value={commentPage}
                        onChange={(e) => setCommentPage(e.target.value)}
                        placeholder={locale === 'zh' ? '页码（不可超总页数）' : 'Page #'}
                      />
                      <AppSelect
                        value={commentCategory}
                        onValueChange={setCommentCategory}
                        options={[
                          { value: 'clarification', label: locale === 'zh' ? '澄清问题' : 'Clarification' },
                          { value: 'compliance', label: locale === 'zh' ? '规范符合性' : 'Compliance' },
                          { value: 'defect', label: locale === 'zh' ? '缺陷整改' : 'Defect' },
                        ]}
                      />
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        className="sub-input flex-1"
                        value={commentContent}
                        onChange={(e) => setCommentContent(e.target.value)}
                        placeholder={locale === 'zh' ? '输入逐页批注内容' : 'Enter page annotation comment'}
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleAddComment}
                        className="sub-btn-secondary shrink-0"
                      >
                        {t('addComment')}
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  {frozenDetail.comments.length === 0 ? (
                    <div className="text-xs text-[var(--text-3)]">
                      {locale === 'zh' ? '暂无逐页批注' : 'No page comments yet'}
                    </div>
                  ) : (
                    frozenDetail.comments.map((cm) => (
                      <div
                        key={cm.id}
                        className="rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[var(--text)]">
                            {cm.authorName}
                            <span className="ml-2 rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--primary-text)]">
                              P.{cm.pageNumber}
                            </span>
                          </span>
                          <span className="truncate text-[11px] text-[var(--text-3)]">
                            {cm.documentName}
                          </span>
                        </div>
                        <p className="mt-1 text-[var(--text-2)]">{cm.content}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: CONDITIONS & FILES */}
          {tab === 'conditions' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--text)]">
                  {locale === 'zh' ? '批准条件项（全部闭环后方可受控发行）' : 'Approval Conditions'}
                </div>
                {frozenDetail.conditions.length === 0 ? (
                  <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-3)]">
                    {locale === 'zh' ? '当前报审无附加条件项。' : 'No approval conditions.'}
                  </div>
                ) : (
                  frozenDetail.conditions.map((cond) => (
                    <div
                      key={cond.id}
                      className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5 text-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold text-[var(--text)]">{cond.title}</div>
                          <div className="mt-0.5 text-[var(--text-2)]">{cond.description}</div>
                          <div className="mt-1 text-[11px] text-[var(--text-3)]">
                            {locale === 'zh' ? '责任人：' : 'Owner: '}
                            {cond.ownerName}
                            {cond.dueDate ? ` · ${cond.dueDate}` : ''}
                          </div>
                        </div>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            cond.status === 'open'
                              ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                              : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          }`}
                        >
                          {cond.status === 'open'
                            ? locale === 'zh'
                              ? '待关闭'
                              : 'Open'
                            : locale === 'zh'
                              ? '已闭环'
                              : 'Closed'}
                        </span>
                      </div>

                      {cond.status === 'closed' ? (
                        <div className="text-[11px] text-[var(--primary-text)]">
                          {locale === 'zh' ? '闭环依据：' : 'Evidence: '}
                          {cond.evidenceFileId > 0 ? `File #${cond.evidenceFileId} ` : ''}
                          {cond.fieldRecordRef ? `${cond.fieldRecordRef} ` : ''}
                          {cond.closureNotes ? `— ${cond.closureNotes}` : ''}
                        </div>
                      ) : closingCondId === cond.id ? (
                        <div className="space-y-2 border-t border-[var(--separator)] pt-2.5">
                          <div className="text-[11px] text-[var(--text-3)]">
                            {locale === 'zh'
                              ? '必须关联证据文件或填写现场见证记录编号（二选一或同时填写）：'
                              : 'Must link an evidence file or provide a field record reference:'}
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <AppSelect
                              value={closeEvidenceFileId}
                              onValueChange={setCloseEvidenceFileId}
                              placeholder={locale === 'zh' ? '选择证据附件（可选）' : 'Evidence file (optional)'}
                              options={[
                                { value: '', label: locale === 'zh' ? '不关联文件' : 'No file' },
                                ...currentRevFiles.map((f) => ({
                                  value: String(f.id),
                                  label: f.originalName,
                                })),
                              ]}
                            />
                            <input
                              className="sub-input"
                              value={closeFieldRef}
                              onChange={(e) => setCloseFieldRef(e.target.value)}
                              placeholder={
                                locale === 'zh'
                                  ? '现场见证记录编号（如 FIELD-2605-09）'
                                  : 'Field record ref'
                              }
                            />
                          </div>
                          <input
                            className="sub-input"
                            value={closeNotes}
                            onChange={(e) => setCloseNotes(e.target.value)}
                            placeholder={locale === 'zh' ? '闭环验证说明' : 'Closure notes'}
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setClosingCondId(null)}
                              className="sub-btn-secondary h-7 text-xs"
                            >
                              {t('cancel')}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleCloseCondition(cond)}
                              className="sub-btn-primary h-7 text-xs"
                            >
                              {t('closeCondition')}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setClosingCondId(cond.id)}
                          className="sub-btn-secondary h-7 text-xs"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {t('closeCondition')}
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>

              {/* Files upload & list */}
              <div className="space-y-3 border-t border-[var(--separator)] pt-3.5">
                <div className="text-xs font-semibold text-[var(--text)]">
                  {locale === 'zh' ? '报审附件与证据文件（魔数校验 + SHA-256 绑定）' : 'Document Files'}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <AppSelect
                    value={uploadCat}
                    onValueChange={setUploadCat}
                    options={[
                      { value: 'submittal_doc', label: locale === 'zh' ? '报审主文件' : 'Submittal Doc' },
                      { value: 'test_report', label: locale === 'zh' ? '检测报告' : 'Test Report' },
                      { value: 'drawing', label: locale === 'zh' ? '深化图纸' : 'Drawing' },
                      { value: 'condition_evidence', label: locale === 'zh' ? '条件关闭证据' : 'Condition Evidence' },
                    ]}
                  />
                  <input
                    type="number"
                    min={1}
                    className="sub-input"
                    value={uploadPages}
                    onChange={(e) => setUploadPages(e.target.value)}
                    placeholder={locale === 'zh' ? '页数（留空自动识别）' : 'Pages (auto)'}
                  />
                  <label className="sub-btn-secondary cursor-pointer">
                    <Upload className="h-3.5 w-3.5" />
                    {t('uploadFile')}
                    <input
                      type="file"
                      className="hidden"
                      accept=".pdf,.png,.jpg,.jpeg,.webp,.dwg,.docx,.xlsx,.txt"
                      onChange={handleUploadFile}
                    />
                  </label>
                </div>

                <div className="space-y-1.5">
                  {frozenDetail.files.map((f) => (
                    <div
                      key={f.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <FileText className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[var(--text)]">
                            {f.originalName}
                          </div>
                          <div className="text-[11px] text-[var(--text-3)]">
                            {f.revisionCode} · {f.fileCategory} · {f.pageCount}p · SHA256:{f.sha256.slice(0, 10)}
                            {f.isSuperseded ? (locale === 'zh' ? ' · 已失效' : ' · Superseded') : ''}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDownloadFile(f.id, f.originalName)}
                        className="sub-btn-secondary h-7 shrink-0 text-xs"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: DISTRIBUTION & ACKNOWLEDGEMENTS */}
          {tab === 'distribute' && (
            <div className="space-y-4">
              {(sub.status === 'approved' || sub.status === 'approved_with_conditions') && (
                <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {t('distributeNow')}
                  </div>
                  {sub.openConditionCount > 0 ? (
                    <div className="flex items-center gap-2 text-xs text-[var(--warning-text)]">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>
                        {locale === 'zh'
                          ? `当前仍有 ${sub.openConditionCount} 项批准条件未关闭，须先在「条件与附件」提交证据闭环后方可发行。`
                          : `${sub.openConditionCount} open condition(s) block distribution.`}
                      </span>
                    </div>
                  ) : (
                    <>
                      <input
                        className="sub-input"
                        value={watermarkText}
                        onChange={(e) => setWatermarkText(e.target.value)}
                        placeholder={`CONTROLLED ISSUE | ${sub.submittalNo} ${sub.currentRevisionCode} | ${sub.projectCode}`}
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handlePickRecipients}
                          className="sub-btn-secondary"
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          {locale === 'zh'
                            ? `选择收件人 (${distRecipients.length})`
                            : `Pick Recipients (${distRecipients.length})`}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleDistribute}
                          className="sub-btn-primary"
                        >
                          <Send className="h-3.5 w-3.5" />
                          {t('distributeNow')}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--text)]">
                  {locale === 'zh' ? '发行清单与水印包' : 'Distribution Sets'}
                </div>
                {frozenDetail.distributionSets.length === 0 ? (
                  <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-3)]">
                    {locale === 'zh' ? '尚未发行受控版本包。' : 'Not distributed yet.'}
                  </div>
                ) : (
                  frozenDetail.distributionSets.map((ds) => (
                    <div
                      key={ds.id}
                      className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-[var(--text)]">
                              {ds.revisionCode}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                ds.isActive
                                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                  : 'bg-[var(--fill)] text-[var(--text-3)] line-through'
                              }`}
                            >
                              {ds.isActive
                                ? locale === 'zh'
                                  ? '当前有效版本'
                                  : 'Active'
                                : locale === 'zh'
                                  ? '已替代失效'
                                  : 'Superseded'}
                            </span>
                          </div>
                          <div className="mt-1 font-mono text-[11px] text-[var(--text-3)]">
                            {ds.watermarkText} · SHA256:{ds.packageSha256.slice(0, 12)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDownloadPackage(ds.revisionId)}
                          className="sub-btn-secondary h-7 text-xs"
                        >
                          <Download className="h-3.5 w-3.5" />
                          {t('downloadPackage')}
                        </button>
                      </div>

                      {ds.isActive && (
                        <div className="flex flex-col gap-2 border-t border-[var(--separator)] pt-2.5 sm:flex-row">
                          <input
                            className="sub-input flex-1"
                            value={ackOrg}
                            onChange={(e) => setAckOrg(e.target.value)}
                            placeholder={locale === 'zh' ? '签收单位（可选）' : 'Organization'}
                          />
                          <input
                            className="sub-input flex-1"
                            value={ackNotes}
                            onChange={(e) => setAckNotes(e.target.value)}
                            placeholder={locale === 'zh' ? '签收备注（如：已交底至现场班组）' : 'Ack notes'}
                          />
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleAcknowledge(ds.id)}
                            className="sub-btn-primary shrink-0"
                          >
                            {t('acknowledgeNow')}
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              {frozenDetail.acknowledgements.length > 0 && (
                <div className="space-y-2 border-t border-[var(--separator)] pt-3.5">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {locale === 'zh' ? '收件已阅签收记录' : 'Acknowledgements'}
                  </div>
                  {frozenDetail.acknowledgements.map((ack) => (
                    <div
                      key={ack.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-medium text-[var(--text)]">{ack.recipientName}</span>
                        {ack.recipientOrg && (
                          <span className="ml-1.5 text-[var(--text-3)]">({ack.recipientOrg})</span>
                        )}
                        {ack.notes && (
                          <div className="mt-0.5 text-[var(--text-2)]">{ack.notes}</div>
                        )}
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-[var(--text-3)]">
                        {ack.acknowledgedAt.slice(0, 16).replace('T', ' ')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Drawer>
  )
}
