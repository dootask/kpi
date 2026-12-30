import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Download,
  Eye,
  FileText,
  Mail,
  MapPin,
  Phone,
  Plus,
  RotateCcw,
  Star,
  Upload,
  Users,
  X,
} from 'lucide-react'
import {
  RecommendationBadge,
  SourceBadge,
  StageBadge,
  StarRating,
  UserChip,
} from '@/components/RecruitingBadges'
import { AppSelect } from '@/components/ui/AppSelect'
import {
  fetchCandidateDetail,
  scheduleInterviewApi,
  signResumeDownloadApi,
  submitEvaluationApi,
  updateCandidateApi,
  updateInterviewApi,
  uploadCandidateResumeApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  ACTIVE_STAGES,
  formatFileSize,
  getNextStage,
} from '@/lib/domain'
import {
  confirmAction,
  downloadDooTaskFile,
  openDooTaskAddTask,
  pickDooTaskUsers,
  showToast,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { type MessageKey, useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  Candidate,
  CandidateStage,
  EvaluationRecommendation,
  InterviewRecord,
  UserLite,
} from '@/lib/types'

interface CandidateDetailDrawerProps {
  candidateId: string | null
  currentUser?: UserLite | null
  onClose: () => void
  onChanged: () => void
}

function defaultInterviewTime(): string {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}T14:30`
}

export function CandidateDetailDrawer({
  candidateId,
  currentUser,
  onClose,
  onChanged,
}: CandidateDetailDrawerProps) {
  const { t } = useLocale()
  const open = Boolean(candidateId)
  const { rendered, state } = useAnimatedPresence(open, 220)

  const [candidate, setCandidate] = useState<Candidate | null>(null)
  const [loading, setLoading] = useState(false)
  const [busyAction, setBusyAction] = useState(false)

  // 安全 PDF 预览浮层（60 秒一次性短链）
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null)
  const [pdfPreviewTitle, setPdfPreviewTitle] = useState('')
  const pdfPresence = useAnimatedPresence(Boolean(pdfPreviewUrl), 180)
  const retainedPdfRef = useRef<{ url: string; title: string } | null>(null)
  if (pdfPreviewUrl) {
    retainedPdfRef.current = { url: pdfPreviewUrl, title: pdfPreviewTitle }
  }
  const activePdf = pdfPreviewUrl
    ? { url: pdfPreviewUrl, title: pdfPreviewTitle }
    : retainedPdfRef.current

  const retainedCandidateRef = useRef<Candidate | null>(candidate)
  if (open && candidate && candidate.id === candidateId) {
    retainedCandidateRef.current = candidate
  }
  const displayCandidate = open
    ? candidate && candidate.id === candidateId
      ? candidate
      : null
    : retainedCandidateRef.current

  // 备注编辑
  const [notesDraft, setNotesDraft] = useState('')
  const [notesDirty, setNotesDirty] = useState(false)

  // 安排面试表单
  const [showInterviewForm, setShowInterviewForm] = useState(false)
  const [ivRound, setIvRound] = useState('一面')
  const [ivTime, setIvTime] = useState(defaultInterviewTime)
  const [ivLocation, setIvLocation] = useState('')
  const [ivInterviewers, setIvInterviewers] = useState<Array<UserLite>>([])
  const [ivNotes, setIvNotes] = useState('')

  // 结构化面评表单
  const [showEvalForm, setShowEvalForm] = useState(false)
  const [evInterviewId, setEvInterviewId] = useState('')
  const [scoreSkill, setScoreSkill] = useState(4)
  const [scoreCommunication, setScoreCommunication] = useState(4)
  const [scoreCulture, setScoreCulture] = useState(4)
  const [recommendation, setRecommendation] =
    useState<EvaluationRecommendation>('recommend')
  const [evComment, setEvComment] = useState('')

  useBackLayer(open && Boolean(pdfPreviewUrl), () => setPdfPreviewUrl(null))
  useBackLayer(open && !pdfPreviewUrl, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const loadDetail = useCallback(async (id: string) => {
    setLoading(true)
    try {
      const res = await fetchCandidateDetail(id)
      setCandidate(res.candidate)
      setNotesDraft(res.candidate.notes || '')
      setNotesDirty(false)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!candidateId) return
    setPdfPreviewUrl(null)
    setShowInterviewForm(false)
    setShowEvalForm(false)
    void loadDetail(candidateId)
  }, [candidateId, loadDetail])

  // 退出动画期间冻结子面板状态，待抽屉彻底卸载后再重置，避免 240ms 滑出中途塌陷抖动
  useEffect(() => {
    if (rendered) return
    setPdfPreviewUrl(null)
    setShowInterviewForm(false)
    setShowEvalForm(false)
  }, [rendered])

  if (!rendered) return null

  const active = displayCandidate
  const nextStage = active ? getNextStage(active.stage) : null

  const handleStageChange = async (targetStage: CandidateStage) => {
    if (!candidate || busyAction) return

    if (targetStage === 'offer') {
      const ok = await confirmAction({
        title: '确认向候选人发放 Offer？',
        content: `将把「${candidate.name}」（${candidate.jobTitle}）推进至 Offer 阶段，确认继续吗？`,
        okType: 'primary',
      })
      if (!ok) return
    } else if (targetStage === 'rejected') {
      const ok = await confirmAction({
        title: '确认淘汰并归档该候选人？',
        content: `「${candidate.name}」将被移入淘汰归档区（后续仍可恢复跟进）。`,
        okType: 'danger',
      })
      if (!ok) return
    }

    setBusyAction(true)
    try {
      const res = await updateCandidateApi(candidate.id, {
        stage: targetStage,
      })
      setCandidate(res.candidate)
      await showToast(
        'success',
        `已更新为「${t(`stage_${targetStage}` as MessageKey)}」`,
      )
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusyAction(false)
    }
  }

  const handleSaveNotes = async () => {
    if (!candidate) return
    setBusyAction(true)
    try {
      const res = await updateCandidateApi(candidate.id, {
        notes: notesDraft,
      })
      setCandidate(res.candidate)
      setNotesDirty(false)
      await showToast('success', '备注已保存')
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusyAction(false)
    }
  }

  const handlePreviewPdf = async () => {
    if (!candidate?.resumeFileId) return
    try {
      const signed = await signResumeDownloadApi(candidate.resumeFileId, true)
      setPdfPreviewTitle(signed.filename)
      setPdfPreviewUrl(signed.url)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const handleDownloadResume = async () => {
    if (!candidate?.resumeFileId) return
    try {
      const signed = await signResumeDownloadApi(candidate.resumeFileId, false)
      await downloadDooTaskFile(signed.url, signed.filename)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const handleUploadResume = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!candidate) return
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''
    setBusyAction(true)
    try {
      const res = await uploadCandidateResumeApi(candidate.id, file)
      setCandidate(res.candidate)
      await showToast('success', '简历已安全上传')
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusyAction(false)
    }
  }

  const handlePickInterviewers = async () => {
    const picked = await pickDooTaskUsers({
      selected: ivInterviewers.map((u) => u.userid),
      max: 8,
    })
    if (picked.status === 'unsupported') {
      await showToast('info', '请在工作台内使用组织选人器')
      return
    }
    if (picked.status === 'picked') {
      setIvInterviewers(picked.users)
    }
  }

  const handleScheduleInterview = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!candidate) return
    if (!ivRound.trim() || !ivTime.trim()) {
      await showToast('warning', '请填写面试轮次与时间')
      return
    }
    setBusyAction(true)
    try {
      const formattedTime = ivTime.replace('T', ' ')
      const interviewersToSend =
        ivInterviewers.length > 0
          ? ivInterviewers
          : currentUser
            ? [currentUser]
            : []
      const res = await scheduleInterviewApi(candidate.id, {
        roundName: ivRound.trim(),
        scheduledAt: formattedTime,
        locationOrLink: ivLocation.trim(),
        interviewers: interviewersToSend,
        notes: ivNotes.trim(),
      })
      setCandidate(res.candidate)
      setShowInterviewForm(false)
      setIvLocation('')
      setIvNotes('')
      await showToast('success', '已安排面试并向面试官推送机器人通知')
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusyAction(false)
    }
  }

  const handleCreateInterviewTask = async (iv: InterviewRecord) => {
    if (!candidate) return
    const ownerIds = iv.interviewers
      .map((u) => u.userid)
      .filter((id) => id > 0)
    const content = [
      `候选人：${candidate.name}（${candidate.applicationCode}）`,
      `应聘职位：${candidate.jobTitle}`,
      `面试轮次：${iv.roundName}`,
      `面试时间：${iv.scheduledAt}`,
      `地点/链接：${iv.locationOrLink || '待定'}`,
      iv.notes ? `备注：${iv.notes}` : '',
    ]
      .filter(Boolean)
      .join('\n')

    const result = await openDooTaskAddTask({
      name: `【面试】${candidate.name} - ${candidate.jobTitle}（${iv.roundName}）`,
      content,
      owner: ownerIds,
    })
    if (result === 'opened') {
      await showToast('success', '已唤起新建面试待办任务')
    } else {
      await showToast('info', '请在工作台内使用一键创建待办任务')
    }
  }

  const handleMarkInterviewStatus = async (
    iv: InterviewRecord,
    status: 'completed' | 'cancelled',
  ) => {
    if (!candidate) return
    setBusyAction(true)
    try {
      await updateInterviewApi(iv.id, { status })
      await loadDetail(candidate.id)
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusyAction(false)
    }
  }

  const handleSubmitEval = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!candidate) return
    setBusyAction(true)
    try {
      const res = await submitEvaluationApi(candidate.id, {
        interviewId: evInterviewId || null,
        scoreSkill,
        scoreCommunication,
        scoreCulture,
        recommendation,
        comment: evComment.trim(),
      })
      setCandidate(res.candidate)
      setShowEvalForm(false)
      setEvComment('')
      setEvInterviewId('')
      await showToast('success', '结构化面评已提交')
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusyAction(false)
    }
  }

  const isPdfResume =
    active?.resumeMimeType === 'application/pdf' ||
    active?.resumeFileName.toLowerCase().endsWith('.pdf')

  const interviewOptions = [
    { value: '', label: '不关联具体场次（综合面评）' },
    ...(active?.interviews ?? []).map((iv) => ({
      value: iv.id,
      label: `${iv.roundName} · ${iv.scheduledAt}`,
    })),
  ]

  return createPortal(
    <>
      <div
        data-state={state}
        className="rc-backdrop fixed inset-0 z-40 flex justify-end bg-[var(--mask)]"
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          data-state={state}
          className="rc-drawer-panel flex h-full w-full flex-col bg-[var(--block)] md:w-[580px] lg:w-[640px]"
          style={{ boxShadow: 'var(--drawer-shadow)' }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* 抽屉顶部：关闭按钮放左侧，右侧避让胶囊 */}
          <div className="rc-drawer-header border-b border-[var(--separator)] bg-transparent">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] rc-hover-fill"
              aria-label="关闭"
            >
              <ArrowLeft className="h-4 w-4 md:hidden" />
              <X className="hidden h-4 w-4 md:block" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-[15px] font-semibold text-[var(--text)]">
                  {displayCandidate?.name || t('loading')}
                </h2>
                {displayCandidate && (
                  <StageBadge stage={displayCandidate.stage} compact />
                )}
              </div>
              {displayCandidate && (
                <p className="truncate text-[11px] text-[var(--text-3)]">
                  {displayCandidate.applicationCode} · {displayCandidate.jobTitle}
                </p>
              )}
            </div>
          </div>

          {/* 抽屉滚动正文（单一 --block 表面平铺，禁卡片套卡片） */}
          <div className="rc-safe-bottom min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
            {loading && !active ? (
              <div className="space-y-3 animate-pulse">
                <div className="h-24 rounded-xl bg-[var(--fill)]" />
                <div className="h-32 rounded-xl bg-[var(--fill)]" />
                <div className="h-40 rounded-xl bg-[var(--fill)]" />
              </div>
            ) : active ? (
              <>
                {/* 阶段流转条 + 快捷操作 */}
                <section className="space-y-3">
                  <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                    {ACTIVE_STAGES.map((st) => {
                      const isCurrent = active.stage === st
                      return (
                        <button
                          key={st}
                          type="button"
                          disabled={busyAction || isCurrent}
                          onClick={() => handleStageChange(st)}
                          className={`rounded-lg px-2 py-1.5 text-[11px] font-medium transition ${
                            isCurrent
                              ? 'bg-[var(--brand)] text-white shadow-xs'
                              : 'bg-[var(--block-2)] text-[var(--text-2)] rc-hover-fill'
                          }`}
                        >
                          {t(`stage_${st}` as MessageKey)}
                        </button>
                      )
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {nextStage && active.stage !== 'rejected' && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => handleStageChange(nextStage)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition rc-hover-primary disabled:opacity-60"
                      >
                        <ArrowRight className="h-3.5 w-3.5" />
                        <span>
                          {nextStage === 'offer'
                            ? t('sendOffer')
                            : `${t('advanceStage')}${t(`stage_${nextStage}` as MessageKey)}`}
                        </span>
                      </button>
                    )}

                    {active.stage !== 'rejected' &&
                      active.stage !== 'hired' && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => handleStageChange('rejected')}
                          className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] transition hover:opacity-90 disabled:opacity-60"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          <span>{t('rejectArchive')}</span>
                        </button>
                      )}

                    {active.stage === 'rejected' && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => handleStageChange('screening')}
                        className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] transition"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>{t('restoreCandidate')}</span>
                      </button>
                    )}
                  </div>
                </section>

                {/* 基本资料与联系方式 */}
                <section className="space-y-3 border-t border-[var(--separator)] pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <SourceBadge source={active.source} />
                      {active.expectedSalary && (
                        <span className="rounded-md bg-[var(--primary-soft)] px-2 py-0.5 text-xs font-medium text-[var(--primary-text)]">
                          期望 {active.expectedSalary}
                        </span>
                      )}
                      {active.avgScore !== null && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[var(--warning-soft)] px-2 py-0.5 text-xs font-semibold tabular-nums text-[var(--warning-text)]">
                          <Star className="h-3 w-3 fill-current" />
                          {active.avgScore}
                        </span>
                      )}
                    </div>
                    <UserChip
                      userid={active.ownerId}
                      name={active.ownerName}
                      avatar={active.ownerAvatar}
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-2 text-xs text-[var(--text-2)] sm:grid-cols-2">
                    <div className="flex items-center gap-1.5">
                      <Phone className="h-3.5 w-3.5 text-[var(--text-3)]" />
                      <span>{active.phone || '未填写手机号'}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Mail className="h-3.5 w-3.5 text-[var(--text-3)]" />
                      <span className="truncate">
                        {active.email || '未填写邮箱'}
                      </span>
                    </div>
                  </div>

                  {active.intro && (
                    <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs leading-relaxed text-[var(--text)]">
                      {active.intro}
                    </div>
                  )}

                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[var(--text-2)]">
                        内部跟进备注
                      </span>
                      {notesDirty && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={handleSaveNotes}
                          className="rounded-md bg-[var(--brand)] px-2.5 py-1 text-[11px] font-medium text-white"
                        >
                          保存备注
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={2}
                      value={notesDraft}
                      onChange={(e) => {
                        setNotesDraft(e.target.value)
                        setNotesDirty(true)
                      }}
                      placeholder="记录电话沟通要点、薪资预期或到岗时间..."
                      className="rc-textarea min-h-[64px]"
                    />
                  </div>
                </section>

                {/* 简历安全预览与下载（60 秒一次性加密短链） */}
                <section className="space-y-3 border-t border-[var(--separator)] pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                      <FileText className="h-4 w-4 text-[var(--primary-text)]" />
                      <span>{t('resumeTitle')}</span>
                    </div>
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 py-1 text-[11px] font-medium text-[var(--text)] rc-hover-fill">
                      <Upload className="h-3 w-3" />
                      <span>{t('uploadResume')}</span>
                      <input
                        type="file"
                        accept=".pdf,.doc,.docx"
                        onChange={handleUploadResume}
                        className="hidden"
                      />
                    </label>
                  </div>

                  {active.hasResume ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium text-[var(--text)]">
                          {active.resumeFileName}
                        </div>
                        <div className="text-[11px] text-[var(--text-3)]">
                          {formatFileSize(active.resumeFileSize)} · 60
                          秒一次性鉴权短链保护隐私
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {isPdfResume && (
                          <button
                            type="button"
                            onClick={handlePreviewPdf}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>{t('previewPdf')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleDownloadResume}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] rc-hover-fill"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>{t('downloadResume')}</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl bg-[var(--block-2)] px-3.5 py-3 text-xs text-[var(--text-3)]">
                      {t('noResumeYet')}（{t('resumePolicyHint')}）
                    </div>
                  )}
                </section>

                {/* 面试安排与一键创建待办 */}
                <section className="min-w-0 space-y-3 border-t border-[var(--separator)] pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                      <CalendarClock className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                      <span className="truncate">
                        {t('interviewsTitle')} (
                        {active.interviews?.length ?? 0})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowInterviewForm((v) => !v)
                        if (ivInterviewers.length === 0 && currentUser) {
                          setIvInterviewers([currentUser])
                        }
                      }}
                      className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                    >
                      <Plus className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('scheduleInterview')}</span>
                    </button>
                  </div>

                  {showInterviewForm && (
                    <form
                      onSubmit={handleScheduleInterview}
                      className="min-w-0 space-y-3 rounded-xl bg-[var(--block-2)] p-3.5"
                    >
                      <div className="grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <div className="min-w-0 space-y-1">
                          <label className="text-[11px] font-medium text-[var(--text-2)]">
                            面试轮次 *
                          </label>
                          <input
                            required
                            value={ivRound}
                            onChange={(e) => setIvRound(e.target.value)}
                            placeholder="如：技术一面 / 复试 / HR面"
                            className="rc-input"
                          />
                        </div>
                        <div className="min-w-0 space-y-1">
                          <label className="text-[11px] font-medium text-[var(--text-2)]">
                            面试时间 *
                          </label>
                          <input
                            required
                            type="datetime-local"
                            value={ivTime}
                            onChange={(e) => setIvTime(e.target.value)}
                            className="rc-input"
                          />
                        </div>
                      </div>
                      <div className="min-w-0 space-y-1">
                        <label className="text-[11px] font-medium text-[var(--text-2)]">
                          面试地点 / 视频会议链接
                        </label>
                        <input
                          value={ivLocation}
                          onChange={(e) => setIvLocation(e.target.value)}
                          placeholder="如：3F 会议室 A 或 https://meet..."
                          className="rc-input"
                        />
                      </div>
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[11px] font-medium text-[var(--text-2)]">
                            面试官（提交后自动机器人通知）
                          </span>
                          <button
                            type="button"
                            onClick={handlePickInterviewers}
                            className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-[var(--fill-button)] px-2.5 text-[11px] font-medium text-[var(--text)] transition rc-hover-fill"
                          >
                            <Users className="h-3 w-3 shrink-0" />
                            <span>选择面试官</span>
                          </button>
                        </div>
                        <div className="flex min-h-10 md:min-h-8 flex-wrap items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill)] px-2.5 py-1.5">
                          {ivInterviewers.length > 0 ? (
                            ivInterviewers.map((u) => (
                              <UserChip
                                key={u.userid}
                                userid={u.userid}
                                name={u.nickname}
                                avatar={u.avatar}
                                size="xs"
                                onRemove={() =>
                                  setIvInterviewers((prev) =>
                                    prev.filter((item) => item.userid !== u.userid),
                                  )
                                }
                              />
                            ))
                          ) : (
                            <span className="text-xs text-[var(--text-3)]">
                              未选择面试官（默认当前操作人）
                            </span>
                          )}
                        </div>
                      </div>
                      <input
                        value={ivNotes}
                        onChange={(e) => setIvNotes(e.target.value)}
                        placeholder="面试考察重点或备注（可选）"
                        className="rc-input"
                      />
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setShowInterviewForm(false)}
                          className="inline-flex h-10 md:h-8 shrink-0 items-center justify-center whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-4 text-sm md:text-[13px] font-medium text-[var(--text)] transition rc-hover-fill"
                        >
                          {t('cancel')}
                        </button>
                        <button
                          type="submit"
                          disabled={busyAction}
                          className="inline-flex h-10 md:h-8 shrink-0 items-center justify-center whitespace-nowrap rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-medium text-white transition rc-hover-primary disabled:opacity-60"
                        >
                          确认安排并通知
                        </button>
                      </div>
                    </form>
                  )}

                  {(active.interviews?.length ?? 0) === 0 ? (
                    <p className="text-xs text-[var(--text-3)]">
                      暂未安排面试，点击右上角「安排面试」通知面试官。
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {active.interviews?.map((iv) => (
                        <div
                          key={iv.id}
                          className="rounded-xl bg-[var(--block-2)] p-3 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-[var(--text)]">
                                {iv.roundName}
                              </span>
                              <span
                                className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                                  iv.status === 'completed'
                                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                    : iv.status === 'cancelled'
                                      ? 'bg-[var(--fill)] text-[var(--text-3)]'
                                      : 'bg-[var(--info-soft)] text-[var(--info-text)]'
                                }`}
                              >
                                {iv.status === 'completed'
                                  ? '已完成'
                                  : iv.status === 'cancelled'
                                    ? '已取消'
                                    : '待面试'}
                              </span>
                            </div>
                            <span className="text-xs font-medium tabular-nums text-[var(--text-2)]">
                              {iv.scheduledAt}
                            </span>
                          </div>

                          {iv.locationOrLink && (
                            <div className="flex items-center gap-1.5 text-xs text-[var(--text-2)]">
                              <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                              <span className="truncate">
                                {iv.locationOrLink}
                              </span>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {iv.interviewers.map((u) => (
                                <UserChip
                                  key={u.userid}
                                  userid={u.userid}
                                  name={u.nickname}
                                  avatar={u.avatar}
                                  size="xs"
                                />
                              ))}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleCreateInterviewTask(iv)}
                                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--block)] px-2 text-[11px] font-medium text-[var(--text)] rc-hover-fill"
                              >
                                <ClipboardList className="h-3 w-3 text-[var(--primary-text)]" />
                                <span>{t('createTask')}</span>
                              </button>
                              {iv.status === 'scheduled' && (
                                <button
                                  type="button"
                                  disabled={busyAction}
                                  onClick={() =>
                                    handleMarkInterviewStatus(iv, 'completed')
                                  }
                                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)]"
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  <span>标记完成</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* 结构化面评 */}
                <section className="space-y-3 border-t border-[var(--separator)] pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                      <Star className="h-4 w-4 shrink-0 text-[var(--warning)]" />
                      <span className="truncate">
                        {t('evaluationsTitle')} (
                        {active.evaluations?.length ?? 0})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowEvalForm((v) => !v)}
                      className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                    >
                      <Plus className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('submitEvaluation')}</span>
                    </button>
                  </div>

                  {showEvalForm && (
                    <form
                      onSubmit={handleSubmitEval}
                      className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5"
                    >
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-[var(--text-2)]">
                          关联面试场次
                        </label>
                        <AppSelect
                          value={evInterviewId}
                          onValueChange={setEvInterviewId}
                          options={interviewOptions}
                        />
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <div className="rounded-lg bg-[var(--block)] p-2.5 space-y-1">
                          <div className="text-[11px] text-[var(--text-2)]">
                            {t('scoreSkill')}
                          </div>
                          <StarRating
                            value={scoreSkill}
                            onChange={setScoreSkill}
                          />
                        </div>
                        <div className="rounded-lg bg-[var(--block)] p-2.5 space-y-1">
                          <div className="text-[11px] text-[var(--text-2)]">
                            {t('scoreCommunication')}
                          </div>
                          <StarRating
                            value={scoreCommunication}
                            onChange={setScoreCommunication}
                          />
                        </div>
                        <div className="rounded-lg bg-[var(--block)] p-2.5 space-y-1">
                          <div className="text-[11px] text-[var(--text-2)]">
                            {t('scoreCulture')}
                          </div>
                          <StarRating
                            value={scoreCulture}
                            onChange={setScoreCulture}
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[11px] font-medium text-[var(--text-2)]">
                          {t('recommendationLabel')}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                          {(
                            [
                              'strong_yes',
                              'recommend',
                              'undecided',
                              'no',
                            ] as const
                          ).map((rec) => (
                            <button
                              key={rec}
                              type="button"
                              onClick={() => setRecommendation(rec)}
                              className={`h-8 rounded-lg text-xs font-medium transition ${
                                recommendation === rec
                                  ? 'bg-[var(--brand)] text-white'
                                  : 'bg-[var(--block)] text-[var(--text-2)] rc-hover-fill'
                              }`}
                            >
                              {t(`rec_${rec}` as MessageKey)}
                            </button>
                          ))}
                        </div>
                      </div>

                      <textarea
                        rows={3}
                        value={evComment}
                        onChange={(e) => setEvComment(e.target.value)}
                        placeholder={t('commentPlaceholder')}
                        className="rc-textarea"
                      />

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setShowEvalForm(false)}
                          className="inline-flex h-10 md:h-8 shrink-0 items-center justify-center whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-4 text-sm md:text-[13px] font-medium text-[var(--text)] transition rc-hover-fill"
                        >
                          {t('cancel')}
                        </button>
                        <button
                          type="submit"
                          disabled={busyAction}
                          className="inline-flex h-10 md:h-8 shrink-0 items-center justify-center whitespace-nowrap rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-medium text-white transition rc-hover-primary disabled:opacity-60"
                        >
                          提交面评
                        </button>
                      </div>
                    </form>
                  )}

                  {(active.evaluations?.length ?? 0) === 0 ? (
                    <p className="text-xs text-[var(--text-3)]">
                      暂无结构化面评记录。
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {active.evaluations?.map((ev) => (
                        <div
                          key={ev.id}
                          className="rounded-xl bg-[var(--block-2)] p-3 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <UserChip
                              userid={ev.reviewerId}
                              name={ev.reviewerName}
                              avatar={ev.reviewerAvatar}
                              size="xs"
                            />
                            <div className="flex items-center gap-2">
                              <RecommendationBadge
                                recommendation={ev.recommendation}
                              />
                              <span className="text-xs font-semibold tabular-nums text-[var(--warning-text)]">
                                {ev.avgScore} 分
                              </span>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-3 text-[11px] text-[var(--text-2)]">
                            <span className="inline-flex items-center gap-0.5 tabular-nums">
                              {t('scoreSkill')}: {ev.scoreSkill}
                              <Star className="h-3 w-3 fill-current text-[var(--warning)]" />
                            </span>
                            <span className="inline-flex items-center gap-0.5 tabular-nums">
                              {t('scoreCommunication')}: {ev.scoreCommunication}
                              <Star className="h-3 w-3 fill-current text-[var(--warning)]" />
                            </span>
                            <span className="inline-flex items-center gap-0.5 tabular-nums">
                              {t('scoreCulture')}: {ev.scoreCulture}
                              <Star className="h-3 w-3 fill-current text-[var(--warning)]" />
                            </span>
                          </div>
                          {ev.comment && (
                            <p className="text-xs leading-relaxed text-[var(--text)]">
                              {ev.comment}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </>
            ) : null}
          </div>
        </div>
      </div>

      {/* 60秒一次性加密短链 PDF 简历预览浮层 */}
      {pdfPresence.rendered && activePdf && (
        <div
          data-state={pdfPresence.state}
          className="rc-backdrop fixed inset-0 z-[70] flex items-center justify-center bg-[var(--mask)] px-4 pt-[calc(var(--overlay-top,0px)+12px)] pb-[calc(var(--safe-area-bottom,0px)+12px)]"
          onClick={() => setPdfPreviewUrl(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            data-state={pdfPresence.state}
            className="rc-modal-panel flex h-full max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-[var(--block)]"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--separator)] px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPdfPreviewUrl(null)}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] rc-hover-fill"
                  aria-label="关闭"
                >
                  <X className="h-4 w-4" />
                </button>
                <FileText className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                <span className="truncate text-xs font-semibold text-[var(--text)]">
                  {activePdf.title}（一次性鉴权预览）
                </span>
              </div>
            </div>
            <iframe
              src={activePdf.url}
              title={activePdf.title}
              className="min-h-0 w-full flex-1 border-0 bg-white"
            />
          </div>
        </div>
      )}
    </>,
    document.body,
  )
}
