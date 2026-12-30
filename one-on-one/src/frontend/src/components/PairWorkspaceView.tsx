import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Archive,
  ArrowLeft,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Copy,
  ExternalLink,
  FileBarChart2,
  Lock,
  MoreHorizontal,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { AppSelect } from '@/components/AppSelect'
import {
  CountPill,
  GrowthCategoryBadge,
  MoodBadge,
  MoodIcon,
  PairRoleBadge,
  PairStatusBadge,
  SessionStatusBadge,
  UserAvatar,
  WorkloadBadge,
  moodToneClasses,
} from '@/components/Badges'
import { GrowthFormDrawer } from '@/components/GrowthFormDrawer'
import { PulseChart } from '@/components/PulseChart'
import { ReviewReportDrawer } from '@/components/ReviewReportDrawer'
import { SessionFormDrawer } from '@/components/SessionFormDrawer'
import {
  createActionApi,
  createAgendaApi,
  deleteActionApi,
  deleteAgendaApi,
  deleteGrowthRecordApi,
  deletePairApi,
  deleteSessionApi,
  fetchPairDetailApi,
  fetchSessionDetailApi,
  markActionTaskConvertedApi,
  savePrivateNoteApi,
  savePulseCheckinApi,
  sendCheckinReminderApi,
  sendSessionReminderApi,
  submitSessionCheckinApi,
  updateActionApi,
  updateAgendaApi,
  updateCheckinQuestionsApi,
  updatePairApi,
  updateSessionApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  confirmAction,
  openHostAddTask,
  openUserCardSafe,
  showToast,
} from '@/lib/dootask'
import {
  copyTextToClipboard,
  formatSessionMinutesMarkdown,
} from '@/lib/export-utils'
import { overlayCollisionPadding } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type {
  ActionItem,
  AgendaItem,
  AgendaTemplate,
  GrowthCategory,
  GrowthRecord,
  PairDetailResponse,
  PairSummary,
  SessionDetailResponse,
  WorkloadLevel,
} from '@/lib/types'

export type WorkspaceTab = 'sessions' | 'pulse' | 'growth'

export function PairWorkspaceView({
  pairId,
  initialSessionId,
  initialWsTab,
  autoOpenNewSession,
  onAutoOpenConsumed,
  currentUserId,
  templates,
  onBack,
  onEditPair,
  onPairChanged,
}: {
  pairId: string
  initialSessionId?: string | null
  initialWsTab?: WorkspaceTab
  autoOpenNewSession?: boolean
  onAutoOpenConsumed?: () => void
  currentUserId: number
  templates: Array<AgendaTemplate>
  onBack: () => void
  onEditPair: (pair: PairSummary) => void
  onPairChanged: () => void
}) {
  const { locale, t } = useLocale()
  const [wsTab, setWsTab] = useState<WorkspaceTab>(initialWsTab ?? 'sessions')
  const [detail, setDetail] = useState<PairDetailResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [selectedSessionId, setSelectedSessionId] = useState<string>(
    initialSessionId || '',
  )
  const [sessionDetail, setSessionDetail] =
    useState<SessionDetailResponse | null>(null)
  const [sessionLoading, setSessionLoading] = useState(false)

  // Agenda inputs
  const [newAgendaTitle, setNewAgendaTitle] = useState('')
  const [addingAgenda, setAddingAgenda] = useState(false)
  const [editingAgendaId, setEditingAgendaId] = useState<string | null>(null)
  const [editingAgendaNotes, setEditingAgendaNotes] = useState('')

  // Action inputs
  const [newActionTitle, setNewActionTitle] = useState('')
  const [newActionOwnerId, setNewActionOwnerId] = useState<number>(0)
  const [newActionDueDate, setNewActionDueDate] = useState('')
  const [addingAction, setAddingAction] = useState(false)

  // Session summary
  const [summaryDraft, setSummaryDraft] = useState('')
  const [summaryDirty, setSummaryDirty] = useState(false)
  const [savingSummary, setSavingSummary] = useState(false)

  // Private note (author-only, auto-save + manual save)
  const [privateDraft, setPrivateDraft] = useState('')
  const [privateStatus, setPrivateStatus] = useState<
    'idle' | 'dirty' | 'saving' | 'saved'
  >('idle')
  const [privateUpdatedAt, setPrivateUpdatedAt] = useState('')
  const privateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const loadedPrivateSessionRef = useRef<string>('')

  // Pulse check-in form
  const [moodScore, setMoodScore] = useState<number>(4)
  const [workloadLevel, setWorkloadLevel] = useState<WorkloadLevel>('balanced')
  const [pulseComment, setPulseComment] = useState('')
  const [savingPulse, setSavingPulse] = useState(false)
  const [reminding, setReminding] = useState(false)

  // Growth filter & drawer
  const [growthCategory, setGrowthCategory] = useState<'all' | GrowthCategory>(
    'all',
  )
  const [growthDrawerOpen, setGrowthDrawerOpen] = useState(false)
  const [editingGrowth, setEditingGrowth] = useState<GrowthRecord | null>(null)

  // New session drawer & review report drawer
  const [sessionDrawerOpen, setSessionDrawerOpen] = useState(false)
  const [reportDrawerOpen, setReportDrawerOpen] = useState(false)
  const [copiedSessionMd, setCopiedSessionMd] = useState(false)

  // Pre-meeting async check-in state
  const [checkinQuestions, setCheckinQuestions] = useState<Array<string>>([])
  const [checkinAnswers, setCheckinAnswers] = useState<Array<string>>([])
  const [editingQuestions, setEditingQuestions] = useState(false)
  const [savingQuestions, setSavingQuestions] = useState(false)
  const [submittingCheckin, setSubmittingCheckin] = useState(false)
  const [remindingCheckin, setRemindingCheckin] = useState(false)

  // Register workspace in centralized back stack (escape: false so desktop Esc doesn't accidentally leave workspace)
  useBackLayer(true, onBack, { escape: false })

  useEffect(() => {
    if (initialWsTab) setWsTab(initialWsTab)
  }, [initialWsTab])

  useEffect(() => {
    if (autoOpenNewSession && detail) {
      setSessionDrawerOpen(true)
      onAutoOpenConsumed?.()
    }
  }, [autoOpenNewSession, detail, onAutoOpenConsumed])

  const loadPairDetail = useCallback(
    async (preferSessionId?: string) => {
      try {
        const res = await fetchPairDetailApi(pairId)
        setDetail(res)
        setNewActionOwnerId((prev) => prev || res.pair.memberId)
        const targetId =
          preferSessionId ||
          selectedSessionId ||
          initialSessionId ||
          res.sessions[0]?.id ||
          ''
        const exists = res.sessions.some((s) => s.id === targetId)
        const resolved = exists ? targetId : (res.sessions[0]?.id ?? '')
        setSelectedSessionId(resolved)
      } catch (err) {
        await showToast('error', (err as Error).message)
      } finally {
        setLoading(false)
      }
    },
    [pairId, initialSessionId, selectedSessionId],
  )

  useEffect(() => {
    setLoading(true)
    void loadPairDetail(initialSessionId || undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pairId])

  const loadSession = useCallback(async (sid: string) => {
    if (!sid) {
      setSessionDetail(null)
      return
    }
    setSessionLoading(true)
    try {
      const res = await fetchSessionDetailApi(sid)
      setSessionDetail(res)
      setSummaryDraft(res.session.summary || '')
      setSummaryDirty(false)

      // Hydrate pre-meeting async check-in
      setCheckinQuestions(res.checkin?.questions ?? [])
      setCheckinAnswers(res.checkin?.answers ?? [])
      setEditingQuestions(false)

      loadedPrivateSessionRef.current = sid
      setPrivateDraft(res.myPrivateNote?.content ?? '')
      setPrivateUpdatedAt(res.myPrivateNote?.updatedAt ?? '')
      setPrivateStatus(res.myPrivateNote ? 'saved' : 'idle')

      const myPulse = res.pulses.find((p) => p.userId === currentUserId)
      if (myPulse) {
        setMoodScore(myPulse.moodScore)
        setWorkloadLevel(myPulse.workloadLevel)
        setPulseComment(myPulse.comment)
      } else {
        setMoodScore(4)
        setWorkloadLevel('balanced')
        setPulseComment('')
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSessionLoading(false)
    }
  }, [currentUserId])

  useEffect(() => {
    if (selectedSessionId) {
      void loadSession(selectedSessionId)
    } else {
      setSessionDetail(null)
    }
  }, [selectedSessionId, loadSession])

  // Debounced auto-save for private note
  useEffect(() => {
    if (
      !selectedSessionId ||
      loadedPrivateSessionRef.current !== selectedSessionId ||
      privateStatus !== 'dirty'
    ) {
      return
    }
    if (privateTimerRef.current) clearTimeout(privateTimerRef.current)
    privateTimerRef.current = setTimeout(() => {
      void handleSavePrivateNote(true)
    }, 850)
    return () => {
      if (privateTimerRef.current) clearTimeout(privateTimerRef.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [privateDraft, privateStatus, selectedSessionId])

  async function handleSavePrivateNote(silent = false) {
    if (!selectedSessionId) return
    setPrivateStatus('saving')
    try {
      const res = await savePrivateNoteApi(selectedSessionId, privateDraft)
      setPrivateUpdatedAt(res.privateNote.updatedAt)
      setPrivateStatus('saved')
      if (!silent) {
        await showToast(
          'success',
          locale === 'zh' ? '私密备忘已保存' : 'Private note saved',
        )
      }
    } catch (err) {
      setPrivateStatus('dirty')
      if (!silent) await showToast('error', (err as Error).message)
    }
  }

  async function handleSaveSummary() {
    if (!selectedSessionId) return
    setSavingSummary(true)
    try {
      await updateSessionApi(selectedSessionId, { summary: summaryDraft })
      setSummaryDirty(false)
      await showToast(
        'success',
        locale === 'zh' ? '共识摘要已保存' : 'Session summary saved',
      )
      void loadPairDetail(selectedSessionId)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSavingSummary(false)
    }
  }

  async function handleToggleSessionComplete() {
    if (!sessionDetail) return
    const nextStatus =
      sessionDetail.session.status === 'completed' ? 'in_progress' : 'completed'
    try {
      await updateSessionApi(sessionDetail.session.id, { status: nextStatus })
      await showToast(
        'success',
        nextStatus === 'completed'
          ? locale === 'zh'
            ? '本场谈话已标记完成'
            : 'Session marked completed'
          : locale === 'zh'
            ? '已重新开启本场谈话'
            : 'Session reopened',
      )
      await Promise.all([
        loadSession(sessionDetail.session.id),
        loadPairDetail(sessionDetail.session.id),
      ])
      onPairChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleDeleteSession() {
    if (!sessionDetail) return
    const ok = await confirmAction({
      title: t('ws.deleteSession'),
      content:
        locale === 'zh'
          ? `确定永久删除「${sessionDetail.session.title}」及其中的议题、行动项与个人备忘吗？此操作无法撤销。`
          : `Permanently delete "${sessionDetail.session.title}" along with its agendas, actions, and notes? This cannot be undone.`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteSessionApi(sessionDetail.session.id)
      await showToast(
        'success',
        locale === 'zh' ? '场次已删除' : 'Session deleted',
      )
      setSelectedSessionId('')
      await loadPairDetail()
      onPairChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleSendReminder() {
    if (!sessionDetail) return
    setReminding(true)
    try {
      const res = await sendSessionReminderApi(sessionDetail.session.id)
      await showToast(
        'success',
        res.delivered
          ? locale === 'zh'
            ? `已向 ${res.recipientName} 发送会前日程提醒`
            : `Pre-meeting reminder sent to ${res.recipientName}`
          : locale === 'zh'
            ? '已记录会前提醒时间'
            : 'Pre-meeting reminder logged',
      )
      await loadSession(sessionDetail.session.id)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setReminding(false)
    }
  }

  async function handleCopySessionMarkdown() {
    if (!sessionDetail || !detail) return
    const md = formatSessionMinutesMarkdown({
      locale,
      pair: detail.pair,
      session: sessionDetail.session,
      agendas: sessionDetail.agendas,
      actions: sessionDetail.actions,
      checkin: sessionDetail.checkin,
    })
    const ok = await copyTextToClipboard(md)
    if (ok) {
      setCopiedSessionMd(true)
      await showToast(
        'success',
        locale === 'zh'
          ? '已复制本场 Markdown 纪要（已自动排除私密备忘）'
          : 'Session Markdown copied (private notes excluded)',
      )
      window.setTimeout(() => setCopiedSessionMd(false), 1800)
    } else {
      await showToast(
        'error',
        locale === 'zh' ? '复制失败，请检查剪贴板权限' : 'Copy failed',
      )
    }
  }

  async function handleSaveCheckinQuestions() {
    if (!selectedSessionId) return
    const cleaned = checkinQuestions.map((q) => q.trim()).filter(Boolean)
    if (cleaned.length === 0) {
      await showToast(
        'warning',
        locale === 'zh' ? '请至少保留 1 个会前问题' : 'Keep at least 1 question',
      )
      return
    }
    setSavingQuestions(true)
    try {
      const res = await updateCheckinQuestionsApi(selectedSessionId, cleaned)
      setCheckinQuestions(res.checkin.questions)
      setCheckinAnswers(res.checkin.answers)
      setEditingQuestions(false)
      setSessionDetail((prev) =>
        prev ? { ...prev, checkin: res.checkin } : prev,
      )
      await showToast(
        'success',
        locale === 'zh' ? '会前收集问题已更新' : 'Check-in questions updated',
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSavingQuestions(false)
    }
  }

  async function handleSubmitCheckin() {
    if (!selectedSessionId) return
    const hasAnswer = checkinAnswers.some((a) => a.trim().length > 0)
    if (!hasAnswer) {
      await showToast(
        'warning',
        locale === 'zh'
          ? '请至少填写一条会前收集回答'
          : 'Please answer at least one check-in question',
      )
      return
    }
    setSubmittingCheckin(true)
    try {
      const res = await submitSessionCheckinApi(selectedSessionId, {
        answers: checkinAnswers,
      })
      setCheckinQuestions(res.checkin.questions)
      setCheckinAnswers(res.checkin.answers)
      setSummaryDraft(res.session.summary || '')
      setSummaryDirty(false)
      setSessionDetail((prev) =>
        prev
          ? {
              ...prev,
              checkin: res.checkin,
              agendas: res.agendas,
              session: res.session,
            }
          : prev,
      )
      await showToast(
        'success',
        locale === 'zh'
          ? `会前收集已提交，已自动同步 ${res.syncedAgendaCount} 条议题与摘要`
          : `Check-in submitted & synced ${res.syncedAgendaCount} agenda topics`,
      )
      void loadPairDetail(selectedSessionId)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmittingCheckin(false)
    }
  }

  async function handleSendCheckinReminder() {
    if (!selectedSessionId) return
    setRemindingCheckin(true)
    try {
      const res = await sendCheckinReminderApi(selectedSessionId)
      setSessionDetail((prev) =>
        prev ? { ...prev, checkin: res.checkin } : prev,
      )
      await showToast(
        'success',
        res.delivered
          ? locale === 'zh'
            ? `已向 ${res.recipientName} 发送会前收集提醒`
            : `Check-in nudge sent to ${res.recipientName}`
          : locale === 'zh'
            ? '已记录会前收集提醒'
            : 'Check-in reminder logged',
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setRemindingCheckin(false)
    }
  }

  async function handleAddAgenda() {
    if (!selectedSessionId || !newAgendaTitle.trim()) return
    setAddingAgenda(true)
    try {
      await createAgendaApi(selectedSessionId, { title: newAgendaTitle.trim() })
      setNewAgendaTitle('')
      await Promise.all([
        loadSession(selectedSessionId),
        loadPairDetail(selectedSessionId),
      ])
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setAddingAgenda(false)
    }
  }

  async function handleToggleAgendaDiscussed(item: AgendaItem) {
    try {
      await updateAgendaApi(item.id, { discussed: !item.discussed })
      await Promise.all([
        loadSession(item.sessionId),
        loadPairDetail(item.sessionId),
      ])
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleSaveAgendaNotes(item: AgendaItem) {
    try {
      await updateAgendaApi(item.id, { notes: editingAgendaNotes })
      setEditingAgendaId(null)
      await loadSession(item.sessionId)
      await showToast(
        'success',
        locale === 'zh' ? '议题纪要已保存' : 'Topic notes saved',
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleDeleteAgenda(item: AgendaItem) {
    const ok = await confirmAction({
      title: locale === 'zh' ? '删除议题' : 'Delete Topic',
      content:
        locale === 'zh'
          ? `确定删除议题「${item.title}」吗？`
          : `Delete agenda topic "${item.title}"?`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteAgendaApi(item.id)
      await Promise.all([
        loadSession(item.sessionId),
        loadPairDetail(item.sessionId),
      ])
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleAddAction() {
    if (!selectedSessionId || !newActionTitle.trim() || !detail) return
    setAddingAction(true)
    try {
      await createActionApi(selectedSessionId, {
        title: newActionTitle.trim(),
        ownerId: newActionOwnerId || detail.pair.memberId,
        dueDate: newActionDueDate,
      })
      setNewActionTitle('')
      setNewActionDueDate('')
      await Promise.all([
        loadSession(selectedSessionId),
        loadPairDetail(selectedSessionId),
      ])
      onPairChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setAddingAction(false)
    }
  }

  async function handleToggleActionStatus(item: ActionItem) {
    const next = item.status === 'done' ? 'open' : 'done'
    try {
      await updateActionApi(item.id, { status: next })
      await Promise.all([
        loadSession(item.sessionId),
        loadPairDetail(item.sessionId),
      ])
      onPairChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleDeleteAction(item: ActionItem) {
    const ok = await confirmAction({
      title: locale === 'zh' ? '删除行动项' : 'Delete Action Item',
      content:
        locale === 'zh'
          ? `确定删除行动项「${item.title}」吗？`
          : `Delete action item "${item.title}"?`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteActionApi(item.id)
      await Promise.all([
        loadSession(item.sessionId),
        loadPairDetail(item.sessionId),
      ])
      onPairChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleConvertActionToTask(item: ActionItem) {
    if (!detail || !sessionDetail) return
    const lines = [
      locale === 'zh'
        ? `来源：一对一谈话「${sessionDetail.session.title}」（${sessionDetail.session.sessionDate}）`
        : `Source: 1-on-1 Session "${sessionDetail.session.title}" (${sessionDetail.session.sessionDate})`,
      locale === 'zh'
        ? `配对成员：${detail.pair.managerName} / ${detail.pair.memberName}`
        : `Participants: ${detail.pair.managerName} / ${detail.pair.memberName}`,
      locale === 'zh'
        ? `负责人：${item.ownerName}`
        : `Assignee: ${item.ownerName}`,
      ...(item.dueDate
        ? [
            locale === 'zh'
              ? `期望截止日期：${item.dueDate}`
              : `Target Due Date: ${item.dueDate}`,
          ]
        : []),
      ...(item.rolloverCount > 0 && item.rolledFromDate
        ? [
            locale === 'zh'
              ? `注：该事项滚入自 ${item.rolledFromDate}（第 ${item.rolloverCount} 次滚入）`
              : `Note: Rolled over from ${item.rolledFromDate} (${item.rolloverCount}x)`,
          ]
        : []),
    ]
    const hostRes = await openHostAddTask({
      name: item.title,
      content: lines.join('\n'),
      owner: item.ownerId > 0 ? [item.ownerId] : [],
    })
    if (hostRes === 'unsupported') {
      const ok = await confirmAction({
        title: locale === 'zh' ? '标记为已转项目任务' : 'Mark Converted to Task',
        content:
          locale === 'zh'
            ? `当前环境未检测到工作台任务弹窗，是否将「${item.title}」标记为已转任务？`
            : `Workspace task dialog is unavailable in standalone mode. Mark "${item.title}" as converted to task?`,
      })
      if (!ok) return
    }
    try {
      await markActionTaskConvertedApi(item.id, item.title)
      await showToast(
        'success',
        locale === 'zh' ? '已关联为工作台项目任务' : 'Linked as workspace task',
      )
      await loadSession(item.sessionId)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleSavePulse() {
    if (!selectedSessionId) return
    setSavingPulse(true)
    try {
      await savePulseCheckinApi(selectedSessionId, {
        moodScore,
        workloadLevel,
        comment: pulseComment,
      })
      await showToast(
        'success',
        locale === 'zh' ? '情绪与工作负荷打卡已提交' : 'Pulse check-in saved',
      )
      await Promise.all([
        loadSession(selectedSessionId),
        loadPairDetail(selectedSessionId),
      ])
      onPairChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSavingPulse(false)
    }
  }

  async function handleChangePairStatus(next: 'active' | 'paused' | 'archived') {
    if (!detail) return
    const actionLabel =
      next === 'paused'
        ? t('pairs.pause')
        : next === 'archived'
          ? t('pairs.archive')
          : t('pairs.resume')
    const ok = await confirmAction({
      title: actionLabel,
      content:
        locale === 'zh'
          ? `确定将与 ${detail.pair.partnerName} 的 1-on-1 配对设为「${t(`pair.status.${next}`)}」吗？所有历史谈话记录均会保留。`
          : `Set your 1-on-1 pair with ${detail.pair.partnerName} to "${t(`pair.status.${next}`)}"? All historical records will be preserved.`,
      okType: next === 'archived' ? 'warning' : 'primary',
    })
    if (!ok) return
    try {
      await updatePairApi(detail.pair.id, { status: next })
      await showToast('success', `${actionLabel} ✓`)
      await loadPairDetail(selectedSessionId)
      onPairChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleDeletePair() {
    if (!detail) return
    const ok = await confirmAction({
      title: t('pairs.deletePair'),
      content:
        locale === 'zh'
          ? `确定永久删除与 ${detail.pair.partnerName} 的 1-on-1 配对及全部历史场次、行动项与成长记录吗？此操作无法撤销。`
          : `Permanently delete your 1-on-1 pair with ${detail.pair.partnerName} and all sessions, actions, and growth records? This cannot be undone.`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deletePairApi(detail.pair.id)
      await showToast(
        'success',
        locale === 'zh' ? '配对已删除' : 'Pair deleted',
      )
      onPairChanged()
      onBack()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleDeleteGrowth(rec: GrowthRecord) {
    const ok = await confirmAction({
      title: locale === 'zh' ? '删除成长记录' : 'Delete Growth Record',
      content:
        locale === 'zh'
          ? `确定删除成长记录「${rec.title}」吗？`
          : `Delete growth record "${rec.title}"?`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteGrowthRecordApi(rec.id)
      await showToast(
        'success',
        locale === 'zh' ? '成长记录已删除' : 'Growth record deleted',
      )
      await loadPairDetail(selectedSessionId)
      onPairChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const filteredGrowth = useMemo(() => {
    if (!detail) return []
    if (growthCategory === 'all') return detail.growthRecords
    return detail.growthRecords.filter((g) => g.category === growthCategory)
  }, [detail, growthCategory])

  if (loading && !detail) {
    return (
      <div className="space-y-4">
        <div className="h-14 animate-pulse rounded-2xl bg-[var(--block)]" />
        <div className="h-80 animate-pulse rounded-2xl bg-[var(--block)]" />
      </div>
    )
  }

  if (!detail) return null
  const { pair, sessions, pulseTrend } = detail
  const partnerPulse = sessionDetail?.pulses.find(
    (p) => p.userId !== currentUserId,
  )
  const latestOpenCountForRollover = sessions[0]?.openActionCount ?? 0

  const participantOptions = [
    {
      value: String(pair.managerId),
      label: `${pair.managerName} (${t('role.short.manager')})`,
    },
    {
      value: String(pair.memberId),
      label: `${pair.memberName} (${t('role.short.member')})`,
    },
  ]

  return (
    <div className="space-y-4">
      {/* Compact single-line sub-page header (UI_GUIDELINES.md §2.2) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--block)] px-4 py-3 md:px-5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] transition-colors ooo-hover-fill hover:text-[var(--text)]"
          >
            <ArrowLeft className="size-3.5" />
            <span>{t('common.back')}</span>
          </button>
          <button
            type="button"
            onClick={() => void openUserCardSafe(pair.partnerId)}
            className="flex min-w-0 items-center gap-2 text-left"
          >
            <UserAvatar
              userid={pair.partnerId}
              name={pair.partnerName}
              size={28}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate text-[15px] font-semibold text-[var(--text)]">
                  {pair.partnerName}
                </span>
                <PairRoleBadge role={pair.myRole} compact />
                <PairStatusBadge status={pair.status} />
              </div>
              <div className="hidden items-center gap-2.5 text-xs text-[var(--text-3)] sm:flex">
                <span>
                  {t(`cadence.${pair.cadence}`)} ·{' '}
                  {t(`weekday.${pair.preferredWeekday}`)} {pair.preferredTime}
                </span>
                <span className="inline-flex items-center gap-1 text-[var(--private-text)]">
                  <ShieldCheck className="size-3.5 shrink-0" />
                  <span>{t('common.privacyBadge')}</span>
                </span>
              </div>
            </div>
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setReportDrawerOpen(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] transition-colors ooo-hover-fill hover:text-[var(--text)] whitespace-nowrap"
          >
            <FileBarChart2 className="size-3.5 shrink-0" />
            <span className="hidden sm:inline">{t('cta.reviewReport')}</span>
          </button>
          <button
            type="button"
            onClick={() => setSessionDrawerOpen(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors ooo-hover-primary whitespace-nowrap"
          >
            <Plus className="size-3.5 shrink-0" />
            <span>{t('cta.newSession')}</span>
          </button>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                aria-label={t('common.more')}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] transition-colors ooo-hover-fill hover:text-[var(--text)]"
              >
                <MoreHorizontal className="size-4" />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                sideOffset={6}
                collisionPadding={overlayCollisionPadding()}
                className="z-[90] min-w-48 max-w-60 rounded-xl bg-[var(--overlay)] p-1.5 text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
                style={{ boxShadow: 'var(--overlay-shadow)' }}
              >
                <DropdownMenu.Item
                  onSelect={() => onEditPair(pair)}
                  className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)]"
                >
                  <Pencil className="size-4 shrink-0 text-[var(--text-2)]" />
                  <span>{locale === 'zh' ? '编辑配对与周期' : 'Edit Pair Settings'}</span>
                </DropdownMenu.Item>
                {pair.status === 'active' ? (
                  <DropdownMenu.Item
                    onSelect={() => void handleChangePairStatus('paused')}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)]"
                  >
                    <PauseCircle className="size-4 shrink-0 text-[var(--warning-text)]" />
                    <span>{t('pairs.pause')}</span>
                  </DropdownMenu.Item>
                ) : (
                  <DropdownMenu.Item
                    onSelect={() => void handleChangePairStatus('active')}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)]"
                  >
                    <PlayCircle className="size-4 shrink-0 text-[var(--primary-text)]" />
                    <span>{t('pairs.resume')}</span>
                  </DropdownMenu.Item>
                )}
                {pair.status !== 'archived' && (
                  <DropdownMenu.Item
                    onSelect={() => void handleChangePairStatus('archived')}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)]"
                  >
                    <Archive className="size-4 shrink-0 text-[var(--text-2)]" />
                    <span>{t('pairs.archive')}</span>
                  </DropdownMenu.Item>
                )}
                <DropdownMenu.Separator className="my-1 h-px bg-[var(--separator)]" />
                <DropdownMenu.Item
                  onSelect={() => void handleDeletePair()}
                  className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-[var(--danger-text)] outline-none transition-colors data-[highlighted]:bg-[var(--danger-soft)]"
                >
                  <Trash2 className="size-4 shrink-0" />
                  <span>{t('pairs.deletePair')}</span>
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      </div>

      {/* Sub-navigation segmented tabs (concentric rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5">
          {(
            [
              ['sessions', t('ws.tab.sessions'), sessions.length],
              ['pulse', t('ws.tab.pulse'), pulseTrend.length],
              ['growth', t('ws.tab.growth'), detail.growthRecords.length],
            ] as const
          ).map(([key, label, cnt]) => {
            const active = wsTab === key
            return (
              <button
                key={key}
                type="button"
                onClick={() => setWsTab(key)}
                className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors whitespace-nowrap select-none ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={
                  active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                }
              >
                <span className="leading-none">{label}</span>
                {cnt > 0 && <CountPill count={cnt} />}
              </button>
            )
          })}
        </div>

        {wsTab === 'growth' && (
          <button
            type="button"
            onClick={() => {
              setEditingGrowth(null)
              setGrowthDrawerOpen(true)
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors ooo-hover-primary"
          >
            <Plus className="size-3.5" />
            <span>{t('cta.newGrowth')}</span>
          </button>
        )}
      </div>

      {/* ==================== TAB 1: SESSIONS ==================== */}
      {wsTab === 'sessions' && (
        <>
          {sessions.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
              <div className="flex size-12 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
                <Calendar className="size-6" />
              </div>
              <h3 className="mt-3 text-sm font-semibold text-[var(--text)]">
                {t('ws.noSession')}
              </h3>
              <p className="mt-1 max-w-sm text-xs text-[var(--text-3)]">
                {t('ws.noSessionDesc')}
              </p>
              <button
                type="button"
                onClick={() => setSessionDrawerOpen(true)}
                className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors ooo-hover-primary"
              >
                <Plus className="size-3.5" />
                <span>{t('cta.newSession')}</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[270px_minmax(0,1fr)]">
              {/* Session selector: Mobile dropdown (unlimited safe) + Desktop vertical list */}
              <div className="lg:hidden">
                <AppSelect
                  value={selectedSessionId}
                  onValueChange={setSelectedSessionId}
                  options={sessions.map((s) => ({
                    value: s.id,
                    label: `${s.sessionDate} · ${s.title}`,
                  }))}
                />
              </div>

              <div className="hidden flex-col gap-2 lg:flex">
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="flex items-center justify-between px-4 py-3 text-xs font-semibold text-[var(--text-2)]">
                    <span>
                      {locale === 'zh' ? '历次谈话场次' : 'Session History'}
                    </span>
                    <CountPill count={sessions.length} />
                  </div>
                  <div className="divide-y divide-[var(--separator)]">
                    {sessions.map((s) => {
                      const active = s.id === selectedSessionId
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setSelectedSessionId(s.id)}
                          className={`flex w-full flex-col gap-1.5 px-4 py-3 text-left transition-colors ${
                            active
                              ? 'bg-[var(--primary-soft)]'
                              : 'ooo-hover-block'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`truncate text-xs font-semibold ${
                                active
                                  ? 'text-[var(--primary-text)]'
                                  : 'text-[var(--text)]'
                              }`}
                            >
                              {s.title}
                            </span>
                            <SessionStatusBadge status={s.status} />
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums text-[var(--text-3)]">
                            <span>{s.sessionDate}</span>
                            <span>
                              {s.discussedCount}/{s.agendaCount}{' '}
                              {locale === 'zh' ? '议题' : 'topics'}
                            </span>
                            {s.openActionCount > 0 && (
                              <span className="font-medium text-[var(--warning-text)]">
                                {s.openActionCount}{' '}
                                {locale === 'zh' ? '待办' : 'open'}
                              </span>
                            )}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>

              {/* Active Session Content */}
              <div className="min-w-0 space-y-4">
                {sessionLoading && !sessionDetail ? (
                  <div className="h-72 animate-pulse rounded-2xl bg-[var(--block)]" />
                ) : sessionDetail ? (
                  <>
                    {/* Session Header & Shared Summary Card */}
                    <section className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-semibold text-[var(--text)]">
                              {sessionDetail.session.title}
                            </h3>
                            <SessionStatusBadge
                              status={sessionDetail.session.status}
                            />
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-[var(--text-3)]">
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="size-3.5" />
                              <span>{sessionDetail.session.sessionDate}</span>
                            </span>
                            {sessionDetail.session.remindedAt && (
                              <span className="inline-flex items-center gap-1 text-[var(--primary-text)]">
                                <Bell className="size-3" />
                                <span>{t('ws.reminded')}</span>
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleCopySessionMarkdown()}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] transition-colors ooo-hover-fill hover:text-[var(--text)] whitespace-nowrap"
                          >
                            {copiedSessionMd ? (
                              <Check className="size-3.5 shrink-0 text-[var(--primary-text)]" />
                            ) : (
                              <Copy className="size-3.5 shrink-0" />
                            )}
                            <span className="hidden sm:inline">
                              {t('cta.copyMd')}
                            </span>
                            <span className="sm:hidden">
                              {t('cta.copyMdShort')}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={reminding}
                            onClick={() => void handleSendReminder()}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] transition-colors ooo-hover-fill hover:text-[var(--text)] disabled:opacity-50 whitespace-nowrap"
                          >
                            <Bell className="size-3.5 shrink-0" />
                            <span>{t('ws.remind')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleSessionComplete()}
                            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                              sessionDetail.session.status === 'completed'
                                ? 'bg-[var(--fill)] text-[var(--text-2)] ooo-hover-fill'
                                : 'bg-[var(--primary-soft)] text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]'
                            }`}
                          >
                            <CheckCircle2 className="size-3.5 shrink-0" />
                            <span>
                              {sessionDetail.session.status === 'completed'
                                ? t('ws.reopenSession')
                                : t('ws.completeSession')}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteSession()}
                            aria-label={t('ws.deleteSession')}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Shared Summary */}
                      <div className="mt-4 space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-medium text-[var(--text-2)]">
                            {t('ws.summaryLabel')}
                          </label>
                          {summaryDirty && (
                            <button
                              type="button"
                              disabled={savingSummary}
                              onClick={() => void handleSaveSummary()}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white transition-colors ooo-hover-primary disabled:opacity-50"
                            >
                              <Save className="size-3" />
                              <span>
                                {savingSummary
                                  ? t('common.saving')
                                  : t('common.save')}
                              </span>
                            </button>
                          )}
                        </div>
                        <textarea
                          rows={2}
                          value={summaryDraft}
                          onChange={(e) => {
                            setSummaryDraft(e.target.value)
                            setSummaryDirty(true)
                          }}
                          placeholder={t('ws.summaryPlaceholder')}
                          className="ooo-textarea min-h-[60px]"
                        />
                      </div>
                    </section>

                    {/* Pre-Meeting Async Check-in (3-question structured intake synced idempotently to agendas & summary) */}
                    <section className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex size-7 items-center justify-center rounded-lg bg-[var(--info-soft)] text-[var(--info-text)]">
                            <ClipboardList className="size-3.5" />
                          </span>
                          <h4 className="text-sm font-semibold text-[var(--text)]">
                            {t('checkin.title')}
                          </h4>
                          {sessionDetail.checkin?.submittedAt ? (
                            <span className="inline-flex h-[20px] items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-medium leading-none text-[var(--primary-text)]">
                              <Check className="size-3" />
                              <span>
                                {t('checkin.badge.submitted')}
                                {sessionDetail.checkin.responderName
                                  ? ` · ${sessionDetail.checkin.responderName}`
                                  : ''}
                              </span>
                            </span>
                          ) : (
                            <span className="inline-flex h-[20px] items-center rounded-full bg-[var(--fill)] px-2 text-[11px] font-medium leading-none text-[var(--text-3)]">
                              {t('checkin.badge.pending')}
                            </span>
                          )}
                        </div>

                        {pair.myRole === 'manager' && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {editingQuestions ? (
                              <button
                                type="button"
                                disabled={savingQuestions}
                                onClick={() => void handleSaveCheckinQuestions()}
                                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white transition-colors ooo-hover-primary disabled:opacity-50"
                              >
                                <Save className="size-3" />
                                <span>{t('checkin.doneCustomize')}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setEditingQuestions(true)}
                                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] transition-colors ooo-hover-fill hover:text-[var(--text)]"
                              >
                                <Pencil className="size-3" />
                                <span>{t('checkin.customize')}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={remindingCheckin}
                              onClick={() => void handleSendCheckinReminder()}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] transition-colors ooo-hover-fill hover:text-[var(--text)] disabled:opacity-50 whitespace-nowrap"
                            >
                              <Bell className="size-3" />
                              <span>
                                {sessionDetail.checkin?.remindedAt
                                  ? t('checkin.reminded')
                                  : t('checkin.remind')}
                              </span>
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="mt-3 space-y-3">
                        {checkinQuestions.map((q, idx) => (
                          <div key={idx} className="space-y-1.5">
                            {editingQuestions ? (
                              <input
                                type="text"
                                value={q}
                                onChange={(e) => {
                                  const next = [...checkinQuestions]
                                  next[idx] = e.target.value
                                  setCheckinQuestions(next)
                                }}
                                className="ooo-input font-medium"
                              />
                            ) : (
                              <label className="block text-xs font-medium text-[var(--text-2)]">
                                {idx + 1}. {q}
                              </label>
                            )}
                            <textarea
                              rows={2}
                              value={checkinAnswers[idx] ?? ''}
                              onChange={(e) => {
                                const next = [...checkinAnswers]
                                next[idx] = e.target.value
                                setCheckinAnswers(next)
                              }}
                              placeholder={t('checkin.answerPlaceholder')}
                              className="ooo-textarea min-h-[54px]"
                            />
                          </div>
                        ))}
                      </div>

                      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <span className="text-[11px] text-[var(--text-3)]">
                          {t('checkin.helper')}
                        </span>
                        <button
                          type="button"
                          disabled={submittingCheckin}
                          onClick={() => void handleSubmitCheckin()}
                          className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors ooo-hover-primary disabled:opacity-50 whitespace-nowrap"
                        >
                          <Send className="size-3.5" />
                          <span>
                            {submittingCheckin
                              ? t('checkin.submitting')
                              : t('checkin.submit')}
                          </span>
                        </button>
                      </div>
                    </section>

                    {/* Collaborative Agenda & Notes */}
                    <section className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-[var(--text)]">
                          {t('agenda.title')}
                        </h4>
                        <span className="text-xs tabular-nums text-[var(--text-3)]">
                          {
                            sessionDetail.agendas.filter((a) => a.discussed)
                              .length
                          }
                          /{sessionDetail.agendas.length} {t('agenda.discussed')}
                        </span>
                      </div>

                      <div className="mt-3 flex gap-2">
                        <input
                          type="text"
                          value={newAgendaTitle}
                          onChange={(e) => setNewAgendaTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleAddAgenda()
                          }}
                          placeholder={t('agenda.placeholder')}
                          className="ooo-input flex-1"
                        />
                        <button
                          type="button"
                          disabled={addingAgenda || !newAgendaTitle.trim()}
                          onClick={() => void handleAddAgenda()}
                          className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors ooo-hover-primary disabled:opacity-50 whitespace-nowrap"
                        >
                          <Plus className="size-3.5" />
                          <span>{t('agenda.add')}</span>
                        </button>
                      </div>

                      {sessionDetail.agendas.length === 0 ? (
                        <p className="mt-4 rounded-xl bg-[var(--block-2)] px-4 py-6 text-center text-xs text-[var(--text-3)]">
                          {t('agenda.empty')}
                        </p>
                      ) : (
                        <div className="mt-3 divide-y divide-[var(--separator)]">
                          {sessionDetail.agendas.map((item) => {
                            const isMine = item.authorId === currentUserId
                            const isEditingNotes = editingAgendaId === item.id
                            return (
                              <div key={item.id} className="py-3 first:pt-2 last:pb-0">
                                <div className="flex items-start gap-2.5">
                                  <div className="flex h-5 shrink-0 items-center">
                                    <button
                                      type="button"
                                      aria-label={t('agenda.discussed')}
                                      onClick={() =>
                                        void handleToggleAgendaDiscussed(item)
                                      }
                                      className={`inline-flex size-4 items-center justify-center rounded-[5px] border transition-colors ${
                                        item.discussed
                                          ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                                          : 'border-[var(--fill-strong)] bg-transparent hover:border-[var(--brand)]'
                                      }`}
                                    >
                                      {item.discussed && (
                                        <Check className="size-3 stroke-[2.8]" />
                                      )}
                                    </button>
                                  </div>

                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                        {item.sourceKey.startsWith('checkin:') && (
                                          <span className="inline-flex h-[18px] shrink-0 items-center rounded-full bg-[var(--info-soft)] px-1.5 text-[10px] font-medium leading-none text-[var(--info-text)]">
                                            {t('checkin.syncedBadge')}
                                          </span>
                                        )}
                                        <span
                                          className={`text-sm font-medium leading-5 ${
                                            item.discussed
                                              ? 'text-[var(--text-3)] line-through'
                                              : 'text-[var(--text)]'
                                          }`}
                                        >
                                          {item.title}
                                        </span>
                                      </div>
                                      <div className="flex items-center gap-2">
                                        <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-3)]">
                                          <UserAvatar
                                            userid={item.authorId}
                                            name={item.authorName}
                                            size={18}
                                          />
                                          <span>{item.authorName}</span>
                                          <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] leading-none text-[var(--text-2)]">
                                            {t(`role.short.${item.authorRole}`)}
                                          </span>
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            if (isEditingNotes) {
                                              setEditingAgendaId(null)
                                            } else {
                                              setEditingAgendaId(item.id)
                                              setEditingAgendaNotes(item.notes)
                                            }
                                          }}
                                          className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-[var(--text-3)] transition-colors ooo-hover-fill hover:text-[var(--text)]"
                                        >
                                          <Pencil className="size-3" />
                                          <span className="hidden sm:inline">
                                            {locale === 'zh' ? '纪要' : 'Notes'}
                                          </span>
                                        </button>
                                        {isMine && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              void handleDeleteAgenda(item)
                                            }
                                            aria-label={t('common.delete')}
                                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                                          >
                                            <Trash2 className="size-3" />
                                          </button>
                                        )}
                                      </div>
                                    </div>

                                    {isEditingNotes ? (
                                      <div className="mt-2 space-y-2">
                                        <textarea
                                          rows={2}
                                          value={editingAgendaNotes}
                                          onChange={(e) =>
                                            setEditingAgendaNotes(
                                              e.target.value,
                                            )
                                          }
                                          placeholder={t(
                                            'agenda.notesPlaceholder',
                                          )}
                                          className="ooo-textarea min-h-[60px]"
                                        />
                                        <div className="flex justify-end gap-2">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setEditingAgendaId(null)
                                            }
                                            className="inline-flex h-7 items-center rounded-lg bg-[var(--fill-button)] px-2.5 text-xs text-[var(--text)]"
                                          >
                                            {t('common.cancel')}
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              void handleSaveAgendaNotes(item)
                                            }
                                            className="inline-flex h-7 items-center rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white"
                                          >
                                            {t('common.save')}
                                          </button>
                                        </div>
                                      </div>
                                    ) : (
                                      item.notes && (
                                        <p className="mt-1.5 rounded-lg bg-[var(--block-2)] px-3 py-2 text-xs leading-relaxed text-[var(--text-2)] whitespace-pre-wrap">
                                          {item.notes}
                                        </p>
                                      )
                                    )}
                                  </div>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </section>

                    {/* Action Items with Automatic Rollover Highlight & One-Click addTask */}
                    <section className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm font-semibold text-[var(--text)]">
                            {t('action.title')}
                          </h4>
                          <CountPill
                            count={
                              sessionDetail.actions.filter(
                                (a) => a.status === 'open',
                              ).length
                            }
                            tone="warning"
                          />
                        </div>
                        <span className="text-[11px] text-[var(--text-3)]">
                          {locale === 'zh'
                            ? '未完成事项将在下次新建场次时自动滚入'
                            : 'Open items auto-roll into next session'}
                        </span>
                      </div>

                      {/* Add Action Item Form */}
                      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_165px_140px_auto]">
                        <input
                          type="text"
                          value={newActionTitle}
                          onChange={(e) => setNewActionTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleAddAction()
                          }}
                          placeholder={t('action.placeholder')}
                          className="ooo-input"
                        />
                        <AppSelect
                          value={String(newActionOwnerId || pair.memberId)}
                          onValueChange={(v) => setNewActionOwnerId(Number(v))}
                          options={participantOptions}
                        />
                        <div className="min-w-0">
                          <input
                            type="date"
                            value={newActionDueDate}
                            onChange={(e) =>
                              setNewActionDueDate(e.target.value)
                            }
                            className="ooo-input"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={addingAction || !newActionTitle.trim()}
                          onClick={() => void handleAddAction()}
                          className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors ooo-hover-primary disabled:opacity-50 whitespace-nowrap"
                        >
                          <Plus className="size-3.5" />
                          <span>{t('action.add')}</span>
                        </button>
                      </div>

                      {sessionDetail.actions.length === 0 ? (
                        <p className="mt-4 rounded-xl bg-[var(--block-2)] px-4 py-6 text-center text-xs text-[var(--text-3)]">
                          {t('action.empty')}
                        </p>
                      ) : (
                        <div className="mt-3 divide-y divide-[var(--separator)]">
                          {sessionDetail.actions.map((item) => {
                            const isDone = item.status === 'done'
                            const isRolled = item.rolloverCount > 0
                            return (
                              <div
                                key={item.id}
                                className="flex flex-col gap-2 py-3 first:pt-2 last:pb-0 sm:flex-row sm:items-start sm:justify-between"
                              >
                                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                                  <div className="flex h-5 shrink-0 items-center">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleToggleActionStatus(item)
                                      }
                                      className={`inline-flex size-4 items-center justify-center rounded-[5px] border transition-colors ${
                                        isDone
                                          ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                                          : 'border-[var(--fill-strong)] bg-transparent hover:border-[var(--brand)]'
                                      }`}
                                    >
                                      {isDone && (
                                        <Check className="size-3 stroke-[2.8]" />
                                      )}
                                    </button>
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div
                                      className={`text-sm font-medium leading-5 ${
                                        isDone
                                          ? 'text-[var(--text-3)] line-through'
                                          : 'text-[var(--text)]'
                                      }`}
                                    >
                                      {item.title}
                                    </div>
                                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs">
                                      <span className="inline-flex items-center gap-1.5 text-[var(--text-2)]">
                                        <UserAvatar
                                          userid={item.ownerId}
                                          name={item.ownerName}
                                          size={18}
                                        />
                                        <span>{item.ownerName}</span>
                                      </span>
                                      {item.dueDate && (
                                        <span className="inline-flex items-center gap-1 tabular-nums text-[var(--text-3)]">
                                          <Calendar className="size-3" />
                                          <span>{item.dueDate}</span>
                                        </span>
                                      )}
                                      {isRolled && (
                                        <span className="inline-flex h-[20px] items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 text-[11px] font-medium leading-none text-[var(--warning-text)] tabular-nums">
                                          <RefreshCw className="size-3 shrink-0" />
                                          <span>
                                            {t('action.rolledFrom')}{' '}
                                            {item.rolledFromDate}
                                            {item.rolloverCount > 1
                                              ? ` ×${item.rolloverCount}`
                                              : ''}
                                          </span>
                                        </span>
                                      )}
                                      {item.taskConverted && (
                                        <span className="inline-flex h-[20px] items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-medium leading-none text-[var(--primary-text)]">
                                          <ClipboardCheck className="size-3 shrink-0" />
                                          <span>{t('action.convertedTask')}</span>
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex shrink-0 items-center gap-1.5 pl-6 sm:pl-0">
                                  {!item.taskConverted && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleConvertActionToTask(item)
                                      }
                                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)] whitespace-nowrap"
                                    >
                                      <ExternalLink className="size-3 shrink-0" />
                                      <span>{t('action.convertTask')}</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleDeleteAction(item)
                                    }
                                    aria-label={t('common.delete')}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                                  >
                                    <Trash2 className="size-3.5" />
                                  </button>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </section>

                    {/* Personal Private Notes — STRICTLY ONLY VISIBLE TO CURRENT USER */}
                    <section className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex size-7 items-center justify-center rounded-lg bg-[var(--private-soft)] text-[var(--private-text)]">
                            <Lock className="size-3.5" />
                          </span>
                          <h4 className="text-sm font-semibold text-[var(--text)]">
                            {t('private.title')}
                          </h4>
                          <span className="inline-flex h-[20px] items-center rounded-full bg-[var(--private-soft)] px-2 text-[11px] font-medium leading-none text-[var(--private-text)]">
                            {t('private.badge')}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-[var(--text-3)]">
                            {privateStatus === 'saving'
                              ? t('private.autosaving')
                              : privateStatus === 'saved'
                                ? `${t('private.savedAt')}${privateUpdatedAt ? ` · ${privateUpdatedAt.slice(11, 16)}` : ''}`
                                : privateStatus === 'dirty'
                                  ? t('private.unsaved')
                                  : ''}
                          </span>
                          <button
                            type="button"
                            disabled={privateStatus === 'saving'}
                            onClick={() => void handleSavePrivateNote(false)}
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] transition-colors ooo-hover-fill hover:text-[var(--text)] disabled:opacity-50"
                          >
                            <Save className="size-3" />
                            <span>{t('common.save')}</span>
                          </button>
                        </div>
                      </div>

                      <div className="mt-2.5 flex items-center gap-2 rounded-xl bg-[var(--private-soft)] px-3 py-2 text-xs text-[var(--private-text)]">
                        <ShieldCheck className="size-3.5 shrink-0" />
                        <span>{t('private.notice')}</span>
                      </div>

                      <textarea
                        rows={4}
                        value={privateDraft}
                        onChange={(e) => {
                          setPrivateDraft(e.target.value)
                          setPrivateStatus('dirty')
                        }}
                        placeholder={t('private.placeholder')}
                        className="ooo-textarea mt-3 min-h-[96px]"
                      />
                    </section>

                    {/* Lightweight Mood & Workload Pulse Check-in */}
                    <section className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-[var(--text)]">
                          {t('pulse.title')}
                        </h4>
                        <div className="flex items-center gap-2 text-xs text-[var(--text-3)]">
                          <span>{t('pulse.partnerPulse')}:</span>
                          {partnerPulse ? (
                            <div className="flex items-center gap-1.5">
                              <MoodBadge
                                score={partnerPulse.moodScore}
                                showLabel={false}
                              />
                              <WorkloadBadge
                                level={partnerPulse.workloadLevel}
                              />
                            </div>
                          ) : (
                            <span>{t('pulse.notCheckedIn')}</span>
                          )}
                        </div>
                      </div>

                      <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div className="space-y-2">
                          <label className="block text-xs font-medium text-[var(--text-2)]">
                            {t('pulse.moodLabel')}
                          </label>
                          <div className="grid grid-cols-5 gap-1.5">
                            {[1, 2, 3, 4, 5].map((lv) => {
                              const active = moodScore === lv
                              return (
                                <button
                                  key={lv}
                                  type="button"
                                  onClick={() => setMoodScore(lv)}
                                  className={`flex flex-col items-center justify-center gap-1 rounded-xl py-2 text-[11px] font-medium transition-colors ${
                                    active
                                      ? `${moodToneClasses(lv)} ring-1 ring-inset ring-current`
                                      : 'bg-[var(--fill)] text-[var(--text-2)] ooo-hover-fill'
                                  }`}
                                >
                                  <MoodIcon score={lv} className="size-4" />
                                  <span className="leading-none tabular-nums">
                                    {lv}
                                  </span>
                                </button>
                              )
                            })}
                          </div>
                          <div className="text-[11px] text-[var(--text-3)]">
                            {t(`mood.${moodScore}`)}
                          </div>
                        </div>

                        <div className="space-y-2">
                          <label className="block text-xs font-medium text-[var(--text-2)]">
                            {t('pulse.workloadLabel')}
                          </label>
                          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 md:grid-cols-2">
                            {(
                              [
                                'light',
                                'balanced',
                                'heavy',
                                'overloaded',
                              ] as const
                            ).map((wl) => {
                              const active = workloadLevel === wl
                              return (
                                <button
                                  key={wl}
                                  type="button"
                                  onClick={() => setWorkloadLevel(wl)}
                                  className={`inline-flex h-9 items-center justify-center rounded-xl px-2.5 text-xs font-medium transition-colors ${
                                    active
                                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] ring-1 ring-inset ring-[var(--brand)]'
                                      : 'bg-[var(--fill)] text-[var(--text-2)] ooo-hover-fill'
                                  }`}
                                >
                                  {t(`workload.${wl}`)}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                        <input
                          type="text"
                          value={pulseComment}
                          onChange={(e) => setPulseComment(e.target.value)}
                          placeholder={t('pulse.commentPlaceholder')}
                          className="ooo-input flex-1"
                        />
                        <button
                          type="button"
                          disabled={savingPulse}
                          onClick={() => void handleSavePulse()}
                          className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors ooo-hover-primary disabled:opacity-50 whitespace-nowrap"
                        >
                          <Check className="size-3.5" />
                          <span>
                            {savingPulse
                              ? t('common.saving')
                              : t('pulse.saveBtn')}
                          </span>
                        </button>
                      </div>
                    </section>
                  </>
                ) : null}
              </div>
            </div>
          )}
        </>
      )}

      {/* ==================== TAB 2: PULSE TRENDS ==================== */}
      {wsTab === 'pulse' && (
        <div className="space-y-4">
          <section className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t('pulse.trendTitle')}
            </h3>
            <div className="mt-4">
              <PulseChart
                points={pulseTrend}
                partnerName={pair.partnerName}
              />
            </div>
          </section>

          <section className="overflow-hidden rounded-2xl bg-[var(--block)]">
            <div className="px-4 py-3.5 md:px-5">
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {t('pulse.historyTitle')}
              </h3>
            </div>
            {pulseTrend.length === 0 ? (
              <div className="px-4 pb-8 text-center text-xs text-[var(--text-3)]">
                {t('pulse.trendEmpty')}
              </div>
            ) : (
              <>
                {/* Desktop table */}
                <div className="hidden md:block">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-t border-[var(--separator)] text-[var(--text-3)]">
                        <th className="py-2.5 pl-5 pr-3 font-medium whitespace-nowrap">
                          {locale === 'zh' ? '日期' : 'Date'}
                        </th>
                        <th className="px-3 py-2.5 font-medium whitespace-nowrap">
                          {locale === 'zh' ? '谈话主题' : 'Session'}
                        </th>
                        <th className="px-3 py-2.5 font-medium whitespace-nowrap">
                          {locale === 'zh' ? '我的情绪与负荷' : 'My Pulse'}
                        </th>
                        <th className="py-2.5 pl-3 pr-5 font-medium whitespace-nowrap">
                          {pair.partnerName}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--separator)]">
                      {[...pulseTrend].reverse().map((pt) => (
                        <tr
                          key={pt.sessionId}
                          onClick={() => {
                            setSelectedSessionId(pt.sessionId)
                            setWsTab('sessions')
                          }}
                          className="cursor-pointer transition-colors ooo-hover-block"
                        >
                          <td className="py-3 pl-5 pr-3 tabular-nums text-[var(--text-2)] whitespace-nowrap">
                            {pt.sessionDate}
                          </td>
                          <td className="px-3 py-3 font-medium text-[var(--text)]">
                            {pt.sessionTitle}
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <MoodBadge score={pt.myMoodScore} />
                              <WorkloadBadge level={pt.myWorkloadLevel} />
                            </div>
                          </td>
                          <td className="py-3 pl-3 pr-5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <MoodBadge score={pt.partnerMoodScore} />
                              <WorkloadBadge level={pt.partnerWorkloadLevel} />
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile cards */}
                <div className="divide-y divide-[var(--separator)] md:hidden">
                  {[...pulseTrend].reverse().map((pt) => (
                    <div
                      key={pt.sessionId}
                      onClick={() => {
                        setSelectedSessionId(pt.sessionId)
                        setWsTab('sessions')
                      }}
                      className="space-y-2 px-4 py-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium text-[var(--text)]">
                          {pt.sessionTitle}
                        </span>
                        <span className="shrink-0 text-xs tabular-nums text-[var(--text-3)]">
                          {pt.sessionDate}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-[var(--text-3)]">
                          {t('common.me')}:
                        </span>
                        <MoodBadge score={pt.myMoodScore} showLabel={false} />
                        <WorkloadBadge level={pt.myWorkloadLevel} />
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-[var(--text-3)]">
                          {pair.partnerName}:
                        </span>
                        <MoodBadge
                          score={pt.partnerMoodScore}
                          showLabel={false}
                        />
                        <WorkloadBadge level={pt.partnerWorkloadLevel} />
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* ==================== TAB 3: GROWTH TIMELINE ==================== */}
      {wsTab === 'growth' && (
        <div className="space-y-4">
          {/* Category filters */}
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                'all',
                'milestone',
                'recognition',
                'skill',
                'career',
                'review',
              ] as const
            ).map((cat) => {
              const active = growthCategory === cat
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setGrowthCategory(cat)}
                  className={`inline-flex h-8 items-center rounded-full px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--block)] text-[var(--text-2)] ooo-hover-block hover:text-[var(--text)]'
                  }`}
                >
                  {cat === 'all' ? t('common.all') : t(`growth.${cat}`)}
                </button>
              )
            })}
          </div>

          {filteredGrowth.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {t('growth.empty')}
              </h3>
              <p className="mt-1 max-w-sm text-xs text-[var(--text-3)]">
                {t('growth.emptyDesc')}
              </p>
              <button
                type="button"
                onClick={() => {
                  setEditingGrowth(null)
                  setGrowthDrawerOpen(true)
                }}
                className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors ooo-hover-primary"
              >
                <Plus className="size-3.5" />
                <span>{t('cta.newGrowth')}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredGrowth.map((rec) => (
                <article
                  key={rec.id}
                  className="rounded-2xl bg-[var(--block)] p-4 md:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <GrowthCategoryBadge category={rec.category} />
                      <span className="text-xs tabular-nums text-[var(--text-3)]">
                        {rec.recordDate}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-3)]">
                        <UserAvatar
                          userid={rec.authorId}
                          name={rec.authorName}
                          size={18}
                        />
                        <span>{rec.authorName}</span>
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingGrowth(rec)
                          setGrowthDrawerOpen(true)
                        }}
                        aria-label={t('common.edit')}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors ooo-hover-fill hover:text-[var(--text)]"
                      >
                        <Pencil className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteGrowth(rec)}
                        aria-label={t('common.delete')}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                  <h4 className="mt-2.5 text-sm font-semibold text-[var(--text)]">
                    {rec.title}
                  </h4>
                  {rec.description && (
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-2)] whitespace-pre-wrap">
                      {rec.description}
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Drawers */}
      <SessionFormDrawer
        open={sessionDrawerOpen}
        pair={pair}
        templates={templates}
        pendingRolloverCount={latestOpenCountForRollover}
        onClose={() => setSessionDrawerOpen(false)}
        onCreated={(ses) => {
          setWsTab('sessions')
          setSelectedSessionId(ses.id)
          void loadPairDetail(ses.id)
          onPairChanged()
        }}
      />

      <GrowthFormDrawer
        open={growthDrawerOpen}
        pairId={pair.id}
        editing={editingGrowth}
        onClose={() => {
          setGrowthDrawerOpen(false)
          setEditingGrowth(null)
        }}
        onSaved={() => {
          void loadPairDetail(selectedSessionId)
          onPairChanged()
        }}
      />

      <ReviewReportDrawer
        open={reportDrawerOpen}
        pair={pair}
        onClose={() => setReportDrawerOpen(false)}
      />
    </div>
  )
}
