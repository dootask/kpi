import { useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Award,
  BarChart3,
  Bell,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  Download,
  EyeOff,
  Lock,
  Megaphone,
  MessageSquareShare,
  Plus,
  Send,
  Shield,
  Table2,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import {
  formatDeadlineCountdown,
  getPollTypeMeta,
} from '@/components/PollCard'
import { ScheduleMatrix } from '@/components/ScheduleMatrix'
import { UserAvatar } from '@/components/UserAvatar'
import { pollsApi } from '@/lib/api'
import {
  confirmAction,
  copyToClipboard,
  downloadFileSafe,
  showToast,
  useHydratedUsers,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  OptionStat,
  PollDetail,
  ScheduleChoice,
} from '@/lib/types'

interface PollDetailViewProps {
  poll: PollDetail
  isPublic?: boolean
  embed?: boolean
  hideHeader?: boolean
  onVoteSubmit: (payload: {
    guestName?: string
    selectedOptionIds?: Array<string>
    rankedOptionIds?: Array<string>
    scheduleChoices?: Record<string, ScheduleChoice>
    note?: string
  }) => Promise<void>
  onWithdrawVote?: () => Promise<void>
  onConfirmSlot?: (optionId: string) => Promise<void>
  onAddOption?: (label: string) => Promise<void>
  onAnnounceResult?: () => void
  onRemindInGroup?: (prefillNote: string) => void
}

export function PollDetailView({
  poll,
  isPublic = false,
  embed = false,
  hideHeader = false,
  onVoteSubmit,
  onWithdrawVote,
  onConfirmSlot,
  onAddOption,
  onAnnounceResult,
  onRemindInGroup,
}: PollDetailViewProps) {
  const { t } = useLocale()
  const [selectedIds, setSelectedIds] = useState<Array<string>>([])
  const [rankedIds, setRankedIds] = useState<Array<string>>([])
  const [scheduleChoices, setScheduleChoices] = useState<
    Record<string, ScheduleChoice>
  >({})
  const [note, setNote] = useState('')
  const [guestName, setGuestName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [confirmingSlot, setConfirmingSlot] = useState(false)
  const [participantsOpen, setParticipantsOpen] = useState(false)
  const [statsTab, setStatsTab] = useState<'overview' | 'crosstab'>('overview')
  const [newOptionLabel, setNewOptionLabel] = useState('')
  const [addingOption, setAddingOption] = useState(false)
  const [reminding, setReminding] = useState(false)
  const [exportingCsv, setExportingCsv] = useState(false)
  const [exportingIcs, setExportingIcs] = useState(false)

  // Hydrate all internal user avatars (creator + targets + non-anonymous voters)
  const userIdsToHydrate = useMemo(() => {
    const ids: Array<number> = []
    if (poll.createdBy > 0) ids.push(poll.createdBy)
    for (const uid of poll.targetUserIds || []) {
      if (uid > 0) ids.push(uid)
    }
    if (!poll.anonymous && poll.stats.resultsVisible) {
      for (const p of poll.stats.participants) {
        if (p.userId > 0) ids.push(p.userId)
      }
      for (const st of poll.stats.optionStats) {
        for (const v of st.voters) {
          if (v.userId > 0) ids.push(v.userId)
        }
      }
    }
    return ids
  }, [poll])

  const userMap = useHydratedUsers(userIdsToHydrate)

  useEffect(() => {
    if (poll.myVote) {
      setSelectedIds([...poll.myVote.selectedOptionIds])
      setRankedIds([...poll.myVote.rankedOptionIds])
      setScheduleChoices({ ...poll.myVote.scheduleChoices })
      setNote(poll.myVote.note || '')
      if (isPublic && poll.myVote.voterName) {
        setGuestName(poll.myVote.voterName)
      }
    } else {
      setSelectedIds([])
      setRankedIds(
        poll.pollType === 'ranked' ? poll.options.map((o) => o.id) : [],
      )
      setScheduleChoices({})
      setNote('')
    }
  }, [poll.id, poll.myVote?.updatedAt, poll.pollType, isPublic])

  const isOpen = poll.status === 'open'
  const isReadOnlyPublic = isPublic && poll.publicMode !== 'vote'
  const canVote =
    isOpen && !isReadOnlyPublic && (!poll.hasVoted || poll.allowChangeVote)
  const canWithdraw =
    !isPublic &&
    isOpen &&
    poll.hasVoted &&
    poll.allowChangeVote &&
    Boolean(onWithdrawVote)
  const canParticipantAddOption =
    !isPublic &&
    isOpen &&
    poll.allowAddOption &&
    (poll.pollType === 'single' || poll.pollType === 'multiple') &&
    Boolean(onAddOption)

  const statMap = useMemo(() => {
    const m = new Map<string, OptionStat>()
    for (const st of poll.stats.optionStats) {
      m.set(st.optionId, st)
    }
    return m
  }, [poll.stats.optionStats])

  const optionMap = useMemo(() => {
    return new Map(poll.options.map((o) => [o.id, o]))
  }, [poll.options])

  const confirmedOption = poll.confirmedOptionId
    ? optionMap.get(poll.confirmedOptionId) ?? null
    : null

  const rankedLeaderboard = useMemo(() => {
    if (poll.pollType !== 'ranked' || !poll.stats.resultsVisible) return []
    return [...poll.options].sort((a, b) => {
      const sa = statMap.get(a.id)
      const sb = statMap.get(b.id)
      const diff = (sb?.bordaScore ?? 0) - (sa?.bordaScore ?? 0)
      if (diff !== 0) return diff
      const fcDiff = (sb?.firstChoiceCount ?? 0) - (sa?.firstChoiceCount ?? 0)
      if (fcDiff !== 0) return fcDiff
      return a.sortOrder - b.sortOrder
    })
  }, [poll.options, poll.pollType, poll.stats.resultsVisible, statMap])

  const typeMeta = getPollTypeMeta(poll.pollType)
  const TypeIcon = typeMeta.icon
  const creatorHydrated = userMap.get(poll.createdBy)
  const creatorName =
    creatorHydrated?.nickname || poll.createdByName || `#${poll.createdBy}`
  const creatorAvatar = creatorHydrated?.avatar || poll.createdByAvatar

  const participation = poll.stats.participation
  const deptBreakdown = poll.stats.departmentBreakdown || []
  const maxDeptCell = useMemo(() => {
    let maxVal = 1
    for (const row of deptBreakdown) {
      if (row.suppressed) continue
      for (const v of Object.values(row.optionCounts || {})) {
        if (v > maxVal) maxVal = v
      }
    }
    return maxVal
  }, [deptBreakdown])

  const toggleSingleOrMultiple = (optionId: string) => {
    if (!canVote) return
    if (poll.pollType === 'single') {
      setSelectedIds([optionId])
      return
    }
    setSelectedIds((prev) => {
      if (prev.includes(optionId)) {
        return prev.filter((id) => id !== optionId)
      }
      if (poll.maxChoices > 0 && prev.length >= poll.maxChoices) {
        void showToast(
          'warning',
          t('choiceRuleMultiple', {
            min: poll.minChoices,
            max: poll.maxChoices,
            cur: prev.length,
          }),
        )
        return prev
      }
      return [...prev, optionId]
    })
  }

  const moveRank = (index: number, delta: -1 | 1) => {
    if (!canVote) return
    const target = index + delta
    if (target < 0 || target >= rankedIds.length) return
    setRankedIds((prev) => {
      const next = [...prev]
      const tmp = next[index]
      next[index] = next[target]
      next[target] = tmp
      return next
    })
  }

  const removeFromRank = (optionId: string) => {
    if (!canVote) return
    setRankedIds((prev) => prev.filter((id) => id !== optionId))
  }

  const addToRank = (optionId: string) => {
    if (!canVote) return
    setRankedIds((prev) => (prev.includes(optionId) ? prev : [...prev, optionId]))
  }

  const handleConfirmSlotClick = async (optionId: string) => {
    if (!onConfirmSlot) return
    const opt = poll.options.find((o) => o.id === optionId)
    const ok = await confirmAction({
      title: optionId ? t('confirmLockSlotTitle') : t('confirmUnlockSlotTitle'),
      content: optionId
        ? t('confirmLockSlotContent', { slot: opt?.label || '' })
        : t('confirmUnlockSlotContent'),
      okType: 'primary',
    })
    if (!ok) return
    setConfirmingSlot(true)
    try {
      await onConfirmSlot(optionId)
    } finally {
      setConfirmingSlot(false)
    }
  }

  const handleAddInlineOption = async () => {
    if (!onAddOption || addingOption) return
    const trimmed = newOptionLabel.trim()
    if (!trimmed) return
    setAddingOption(true)
    try {
      await onAddOption(trimmed)
      setNewOptionLabel('')
    } finally {
      setAddingOption(false)
    }
  }

  const handleExportIcs = async () => {
    if (exportingIcs) return
    setExportingIcs(true)
    try {
      if (isPublic) {
        const url = pollsApi.getPublicIcsUrl(poll.shareToken)
        await downloadFileSafe(url, `${poll.title}.ics`)
        await showToast('success', t('toastIcsReady'))
      } else {
        const res = await pollsApi.createIcsCalendarLink(poll.id)
        await downloadFileSafe(res.url, res.filename)
        await showToast('success', t('toastIcsReady'))
      }
    } catch (e) {
      await showToast('error', (e as Error).message || '导出 .ics 失败')
    } finally {
      setExportingIcs(false)
    }
  }

  const handleExportCsv = async () => {
    if (exportingCsv) return
    setExportingCsv(true)
    try {
      const res = await pollsApi.createCsvExportLink(poll.id)
      await downloadFileSafe(res.url, res.filename)
      await showToast('success', t('toastExportReady'))
    } catch (e) {
      await showToast('error', (e as Error).message || '导出 CSV 失败')
    } finally {
      setExportingCsv(false)
    }
  }

  const buildReminderCopyText = (): string => {
    const pendingNames = (participation?.pendingTargetUserIds || []).map(
      (uid) => `@${userMap.get(uid)?.nickname || `用户#${uid}`}`,
    )
    const mentions = pendingNames.length > 0 ? `${pendingNames.join(' ')} ` : ''
    const dlText = formatDeadlineCountdown(
      poll.deadlineAt,
      poll.status,
      poll.isExpired,
      t,
    )
    return `${mentions}请尽快参与「${poll.title}」（${dlText}）。`
  }

  const handleCopyReminder = async () => {
    const txt = buildReminderCopyText()
    if (await copyToClipboard(txt)) {
      await showToast('success', t('toastCopied'))
    }
  }

  const handleDirectRemind = async () => {
    const pendingIds = participation?.pendingTargetUserIds || []
    if (pendingIds.length === 0 || reminding) return
    const ok = await confirmAction({
      title: t('confirmRemindTitle'),
      content: t('confirmRemindContent', { n: pendingIds.length }),
      okType: 'primary',
    })
    if (!ok) return
    setReminding(true)
    try {
      const res = await pollsApi.remindNonVoters(poll.id, pendingIds)
      if (res.sent > 0 && res.failed === 0) {
        await showToast('success', t('toastRemindSuccess', { n: res.sent }))
      } else if (res.sent > 0) {
        await showToast(
          'warning',
          t('toastRemindPartial', { ok: res.sent, fail: res.failed }),
        )
      } else {
        await showToast('error', t('toastRemindFailed'))
      }
    } catch (e) {
      await showToast('error', (e as Error).message || t('toastRemindFailed'))
    } finally {
      setReminding(false)
    }
  }

  const handleSubmit = async () => {
    if (!canVote || submitting) return
    if (isPublic && !guestName.trim()) {
      await showToast('warning', t('guestNameRequired'))
      return
    }
    if (poll.pollType === 'single' && selectedIds.length !== 1) {
      await showToast('warning', t('choiceRuleSingle'))
      return
    }
    if (poll.pollType === 'multiple') {
      if (selectedIds.length < poll.minChoices) {
        await showToast(
          'warning',
          poll.maxChoices > 0
            ? t('choiceRuleMultiple', {
                min: poll.minChoices,
                max: poll.maxChoices,
                cur: selectedIds.length,
              })
            : t('choiceRuleMultipleMin', {
                min: poll.minChoices,
                cur: selectedIds.length,
              }),
        )
        return
      }
    }
    if (poll.pollType === 'ranked' && rankedIds.length === 0) {
      await showToast('warning', t('choiceRuleRanked'))
      return
    }
    if (
      poll.pollType === 'schedule' &&
      Object.keys(scheduleChoices).length === 0
    ) {
      await showToast('warning', t('choiceRuleSchedule'))
      return
    }

    setSubmitting(true)
    try {
      await onVoteSubmit({
        guestName: isPublic ? guestName.trim() : undefined,
        selectedOptionIds:
          poll.pollType === 'single' || poll.pollType === 'multiple'
            ? selectedIds
            : undefined,
        rankedOptionIds: poll.pollType === 'ranked' ? rankedIds : undefined,
        scheduleChoices:
          poll.pollType === 'schedule' ? scheduleChoices : undefined,
        note: note.trim(),
      })
    } finally {
      setSubmitting(false)
    }
  }

  const handleWithdraw = async () => {
    if (!onWithdrawVote) return
    const ok = await confirmAction({
      title: t('confirmWithdrawTitle'),
      content: t('confirmWithdrawContent'),
      okType: 'danger',
    })
    if (!ok) return
    setSubmitting(true)
    try {
      await onWithdrawVote()
    } finally {
      setSubmitting(false)
    }
  }

  const unrankedOptions =
    poll.pollType === 'ranked'
      ? poll.options.filter((o) => !rankedIds.includes(o.id))
      : []

  return (
    <div className={embed ? 'space-y-3' : 'space-y-4'}>
      {/* Confirmed Schedule Final Slot Banner (.ics + announce to group) */}
      {poll.pollType === 'schedule' && confirmedOption ? (
        <section className="flex flex-col gap-3 rounded-2xl bg-[var(--primary-soft)] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5 min-w-0">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[var(--primary-text)]" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[var(--primary-text)]">
                {t('confirmedBannerTitle')}
              </div>
              <div className="mt-0.5 text-[15px] font-semibold text-[var(--text)]">
                {confirmedOption.label}
              </div>
              {confirmedOption.description ? (
                <div className="mt-0.5 text-xs text-[var(--text-2)]">
                  {confirmedOption.description}
                </div>
              ) : null}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exportingIcs}
              onClick={() => void handleExportIcs()}
              className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-semibold text-[var(--text)] whitespace-nowrap pl-hover-fill disabled:opacity-50"
            >
              <CalendarPlus className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
              <span>{t('exportIcs')}</span>
            </button>
            {!isPublic && onAnnounceResult ? (
              <button
                type="button"
                onClick={onAnnounceResult}
                className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-semibold text-white whitespace-nowrap pl-hover-primary"
              >
                <Megaphone className="h-3.5 w-3.5 shrink-0" />
                <span>{t('announceToGroup')}</span>
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Main Poll Card */}
      <section className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
        {!hideHeader ? (
          <div className="mb-4 space-y-2.5 border-b border-[var(--separator)] pb-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-xs font-medium whitespace-nowrap ${typeMeta.softClass}`}
              >
                <TypeIcon className="h-3.5 w-3.5 shrink-0" />
                <span className="leading-none">{t(typeMeta.labelKey)}</span>
              </span>
              <span
                className={`inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap ${
                  isOpen
                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    : 'bg-[var(--fill)] text-[var(--text-3)]'
                }`}
              >
                <span
                  className={`size-1.5 rounded-full ${
                    isOpen ? 'bg-[var(--brand)]' : 'bg-[var(--text-3)]'
                  }`}
                />
                <span className="leading-none">
                  {isOpen
                    ? t('statusOpen')
                    : poll.isExpired
                      ? t('statusExpired')
                      : t('statusClosed')}
                </span>
              </span>
              {poll.anonymous ? (
                <span className="inline-flex h-6 items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] whitespace-nowrap">
                  <Lock className="h-3 w-3 shrink-0" />
                  <span className="leading-none">{t('badgeAnonymous')}</span>
                </span>
              ) : null}
              {poll.hasVoted ? (
                <span className="inline-flex h-6 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] whitespace-nowrap">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="leading-none">{t('badgeVoted')}</span>
                </span>
              ) : null}
            </div>

            <h1 className="text-lg font-semibold leading-snug text-[var(--text)] md:text-xl">
              {poll.title}
            </h1>

            {poll.description ? (
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-2)]">
                {poll.description}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1 text-xs text-[var(--text-3)]">
              <div className="flex items-center gap-1.5">
                <UserAvatar
                  userid={poll.createdBy}
                  name={creatorName}
                  avatar={creatorAvatar}
                  size={20}
                  clickable={!isPublic}
                />
                <span className="text-[var(--text-2)]">{creatorName}</span>
              </div>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <Users className="h-3.5 w-3.5 shrink-0" />
                <span className="leading-none tabular-nums">
                  {t('votersCount', { n: poll.stats.totalVoters })}
                </span>
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <Clock className="h-3.5 w-3.5 shrink-0" />
                <span className="leading-none">
                  {formatDeadlineCountdown(
                    poll.deadlineAt,
                    poll.status,
                    poll.isExpired,
                    t,
                  )}
                </span>
              </span>
            </div>
          </div>
        ) : null}

        {/* Stats View Switcher (Overview vs Department Cross-Tab) + CSV Export */}
        {!isPublic && poll.stats.resultsVisible ? (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div
              role="tablist"
              className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 text-xs select-none"
            >
              <button
                type="button"
                role="tab"
                aria-selected={statsTab === 'overview'}
                onClick={() => setStatsTab('overview')}
                className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 font-medium whitespace-nowrap transition-colors ${
                  statsTab === 'overview'
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5 shrink-0" />
                <span>{t('statsViewStandard')}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={statsTab === 'crosstab'}
                onClick={() => setStatsTab('crosstab')}
                className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 font-medium whitespace-nowrap transition-colors ${
                  statsTab === 'crosstab'
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                <Table2 className="h-3.5 w-3.5 shrink-0" />
                <span>{t('statsViewCrossTab')}</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {onAnnounceResult &&
              !(poll.pollType === 'schedule' && confirmedOption) ? (
                <button
                  type="button"
                  onClick={onAnnounceResult}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] whitespace-nowrap hover:bg-[var(--primary-soft-hover)]"
                >
                  <Megaphone className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('announceToGroup')}</span>
                </button>
              ) : null}
              <button
                type="button"
                disabled={exportingCsv}
                onClick={() => void handleExportCsv()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] whitespace-nowrap pl-hover-fill hover:text-[var(--text)] disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span>{t('exportCsv')}</span>
              </button>
            </div>
          </div>
        ) : null}

        {/* Cross-Tab Department Heatmap View */}
        {statsTab === 'crosstab' && !isPublic && poll.stats.resultsVisible ? (
          <div className="space-y-3">
            {poll.anonymous ? (
              <div className="flex items-center gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs text-[var(--text-2)]">
                <Shield className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                <span>{t('crossTabAnonHint')}</span>
              </div>
            ) : null}
            {deptBreakdown.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--text-3)]">
                {t('crossTabEmpty')}
              </p>
            ) : (
              <div className="min-w-0 overflow-x-auto rounded-xl bg-[var(--block-2)]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                      <th className="py-2.5 pl-3 pr-3 font-medium whitespace-nowrap">
                        {t('crossTabDeptCol')}
                      </th>
                      <th className="py-2.5 px-2.5 text-center font-medium whitespace-nowrap">
                        {t('crossTabVotersCol')}
                      </th>
                      {poll.options.map((opt) => (
                        <th
                          key={opt.id}
                          className="max-w-[140px] truncate py-2.5 px-2.5 text-center font-medium whitespace-nowrap"
                          title={opt.label}
                        >
                          {opt.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {deptBreakdown.map((row) => (
                      <tr
                        key={row.department}
                        className="transition-colors pl-hover-block"
                      >
                        <td className="py-2.5 pl-3 pr-3 font-medium text-[var(--text)] whitespace-nowrap">
                          {row.department}
                        </td>
                        <td className="py-2.5 px-2.5 text-center font-semibold text-[var(--text-2)] tabular-nums whitespace-nowrap">
                          {row.voterCount}
                        </td>
                        {poll.options.map((opt) => {
                          if (row.suppressed) {
                            return (
                              <td
                                key={opt.id}
                                className="py-2.5 px-2.5 text-center text-[11px] text-[var(--text-3)] whitespace-nowrap"
                              >
                                {t('crossTabSuppressed')}
                              </td>
                            )
                          }
                          const val = row.optionCounts?.[opt.id] ?? 0
                          const ratio = maxDeptCell > 0 ? val / maxDeptCell : 0
                          const alpha = val > 0 ? 0.1 + ratio * 0.28 : 0
                          return (
                            <td
                              key={opt.id}
                              className="py-2 px-2 text-center tabular-nums whitespace-nowrap"
                            >
                              <span
                                className={`inline-flex h-6 min-w-8 items-center justify-center rounded-md px-2 font-semibold ${
                                  val > 0
                                    ? 'text-[var(--primary-text)]'
                                    : 'text-[var(--text-4)]'
                                }`}
                                style={
                                  alpha > 0
                                    ? {
                                        backgroundColor: `rgba(132, 197, 106, ${alpha.toFixed(2)})`,
                                      }
                                    : undefined
                                }
                              >
                                {val}
                              </span>
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Contextual notices */}
            <div className="mb-4 space-y-2">
              {poll.anonymous ? (
                <div className="flex items-center gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs text-[var(--text-2)]">
                  <Shield className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                  <span>{t('anonymousNotice')}</span>
                </div>
              ) : null}
              {!isOpen ? (
                <div className="flex items-center gap-2 rounded-xl bg-[var(--fill)] px-3 py-2 text-xs text-[var(--text-2)]">
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('pollClosedNotice')}</span>
                </div>
              ) : isReadOnlyPublic ? (
                <div className="flex items-center gap-2 rounded-xl bg-[var(--info-soft)] px-3 py-2 text-xs text-[var(--info-text)]">
                  <EyeOff className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('readOnlyPublicNotice')}</span>
                </div>
              ) : poll.hasVoted && !poll.allowChangeVote ? (
                <div className="flex items-center gap-2 rounded-xl bg-[var(--primary-soft)] px-3 py-2 text-xs text-[var(--primary-text)]">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('noChangeNotice')}</span>
                </div>
              ) : null}
              {!poll.stats.resultsVisible ? (
                <div className="flex items-center gap-2 rounded-xl bg-[var(--warning-soft)] px-3 py-2 text-xs text-[var(--warning-text)]">
                  <EyeOff className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {poll.stats.resultsHiddenReason === 'after_close'
                      ? t('resultsHiddenAfterClose')
                      : t('resultsHiddenAfterVote')}
                  </span>
                </div>
              ) : null}
            </div>

            {canVote ? (
              <p className="mb-3 text-xs font-medium text-[var(--text-2)]">
                {poll.pollType === 'single'
                  ? t('choiceRuleSingle')
                  : poll.pollType === 'multiple'
                    ? poll.maxChoices > 0
                      ? t('choiceRuleMultiple', {
                          min: poll.minChoices,
                          max: poll.maxChoices,
                          cur: selectedIds.length,
                        })
                      : t('choiceRuleMultipleMin', {
                          min: poll.minChoices,
                          cur: selectedIds.length,
                        })
                    : poll.pollType === 'ranked'
                      ? t('choiceRuleRanked')
                      : t('choiceRuleSchedule')}
              </p>
            ) : null}

            {isPublic && canVote ? (
              <div className="mb-4">
                <label
                  htmlFor="pl-guest-name"
                  className="mb-1.5 block text-xs font-medium text-[var(--text-2)]"
                >
                  {t('guestNameLabel')}{' '}
                  <span className="text-[var(--danger-text)]">*</span>
                </label>
                <input
                  id="pl-guest-name"
                  type="text"
                  maxLength={40}
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder={t('guestNamePlaceholder')}
                  className="pl-input max-w-sm"
                />
              </div>
            ) : null}

            {/* Poll Body by Type */}
            {poll.pollType === 'schedule' ? (
              <ScheduleMatrix
                poll={poll}
                draftChoices={scheduleChoices}
                onChoiceChange={(oid, next) =>
                  setScheduleChoices((prev) => ({ ...prev, [oid]: next }))
                }
                canVote={canVote}
                canManage={!isPublic && poll.canManage}
                confirmingSlot={confirmingSlot}
                onConfirmSlot={handleConfirmSlotClick}
                userMap={userMap}
              />
            ) : poll.pollType === 'single' || poll.pollType === 'multiple' ? (
              <div className="space-y-2.5">
                {poll.options.map((opt) => {
                  const selected = selectedIds.includes(opt.id)
                  const st = statMap.get(opt.id)
                  const pct = st ? Math.min(100, Math.max(0, st.percentage)) : 0
                  const showBar = poll.stats.resultsVisible && st

                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={!canVote}
                      onClick={() => toggleSingleOrMultiple(opt.id)}
                      className={`relative block w-full overflow-hidden rounded-xl p-3 text-left transition-all disabled:cursor-default ${
                        selected
                          ? 'bg-[var(--primary-soft)] ring-1 ring-inset ring-[var(--brand)]'
                          : 'bg-[var(--block-2)] pl-hover-fill'
                      }`}
                    >
                      {showBar && pct > 0 ? (
                        <div
                          className="pointer-events-none absolute inset-y-0 left-0 bg-[var(--brand)]/12 transition-[width] duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      ) : null}

                      <div className="relative z-10 flex items-start gap-2.5">
                        <span className="flex h-5 shrink-0 items-center">
                          {poll.pollType === 'single' ? (
                            <span
                              className={`flex h-4 w-4 items-center justify-center rounded-full border-[1.5px] transition-colors ${
                                selected
                                  ? 'border-[var(--brand)] bg-[var(--brand)]'
                                  : 'border-[var(--text-4)] bg-[var(--block)]'
                              }`}
                            >
                              {selected ? (
                                <span className="h-1.5 w-1.5 rounded-full bg-white" />
                              ) : null}
                            </span>
                          ) : (
                            <span
                              className={`flex h-4 w-4 items-center justify-center rounded-[5px] border-[1.5px] transition-colors ${
                                selected
                                  ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                                  : 'border-[var(--text-4)] bg-[var(--block)]'
                              }`}
                            >
                              {selected ? (
                                <Check className="h-3 w-3 stroke-[3]" />
                              ) : null}
                            </span>
                          )}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <span className="text-sm font-medium leading-5 text-[var(--text)]">
                                {opt.label}
                              </span>
                              {opt.addedByName ? (
                                <span className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-3)] whitespace-nowrap">
                                  {t('addedByTag', { name: opt.addedByName })}
                                </span>
                              ) : null}
                            </div>
                            {showBar ? (
                              <span className="shrink-0 text-xs font-semibold text-[var(--text-2)] tabular-nums whitespace-nowrap">
                                {t('votesNum', { n: st.voteCount })}{' '}
                                <span className="font-normal text-[var(--text-3)]">
                                  ({st.percentage}%)
                                </span>
                              </span>
                            ) : null}
                          </div>
                          {opt.description ? (
                            <p className="mt-0.5 text-xs text-[var(--text-3)]">
                              {opt.description}
                            </p>
                          ) : null}

                          {showBar ? (
                            <div className="mt-2 space-y-1.5">
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                                <div
                                  className="h-full rounded-full bg-[var(--brand)] transition-[width] duration-300"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              {!poll.anonymous && st.voters.length > 0 ? (
                                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                  {st.voters.slice(0, 8).map((v, i) => {
                                    const hv =
                                      v.userId > 0
                                        ? userMap.get(v.userId)
                                        : undefined
                                    return (
                                      <UserAvatar
                                        key={`${v.userId}-${i}`}
                                        userid={v.userId}
                                        name={hv?.nickname || v.name}
                                        avatar={hv?.avatar || v.avatar}
                                        size={18}
                                        clickable={false}
                                      />
                                    )
                                  })}
                                  {st.voters.length > 8 ? (
                                    <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                                      +{st.voters.length - 8}
                                    </span>
                                  ) : null}
                                </div>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </button>
                  )
                })}

                {/* Inline Participant Add-Option Bar */}
                {canParticipantAddOption ? (
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      maxLength={160}
                      value={newOptionLabel}
                      onChange={(e) => setNewOptionLabel(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          void handleAddInlineOption()
                        }
                      }}
                      placeholder={t('addOptionInlinePlaceholder')}
                      className="pl-input flex-1"
                    />
                    <button
                      type="button"
                      disabled={addingOption || !newOptionLabel.trim()}
                      onClick={() => void handleAddInlineOption()}
                      className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center gap-1 rounded-[10px] md:rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-semibold text-[var(--primary-text)] whitespace-nowrap hover:bg-[var(--primary-soft-hover)] disabled:opacity-45"
                    >
                      <Plus className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('addOptionInlineBtn')}</span>
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              /* Ranked choice (Borda count) */
              <div className="space-y-4">
                {canVote ? (
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold text-[var(--text-2)]">
                      {t('rankedListTitle')}
                    </div>
                    <div className="space-y-2">
                      {rankedIds.map((oid, idx) => {
                        const opt = optionMap.get(oid)
                        if (!opt) return null
                        return (
                          <div
                            key={oid}
                            className="flex items-center gap-2.5 rounded-xl bg-[var(--block-2)] px-3 py-2.5"
                          >
                            <span
                              className={`inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-semibold leading-none tabular-nums ${
                                idx === 0
                                  ? 'bg-[var(--brand)] text-white'
                                  : idx === 1
                                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                    : 'bg-[var(--fill)] text-[var(--text-2)]'
                              }`}
                            >
                              <span>{idx + 1}</span>
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-sm font-medium text-[var(--text)]">
                                {opt.label}
                              </div>
                              {opt.description ? (
                                <div className="truncate text-xs text-[var(--text-3)]">
                                  {opt.description}
                                </div>
                              ) : null}
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveRank(idx, -1)}
                                aria-label={t('moveUp')}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--block)] text-[var(--text-2)] pl-hover-fill disabled:opacity-30"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === rankedIds.length - 1}
                                onClick={() => moveRank(idx, 1)}
                                aria-label={t('moveDown')}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--block)] text-[var(--text-2)] pl-hover-fill disabled:opacity-30"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                              {rankedIds.length > 1 ? (
                                <button
                                  type="button"
                                  onClick={() => removeFromRank(oid)}
                                  aria-label={t('removeFromRank')}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              ) : null}
                            </div>
                          </div>
                        )
                      })}
                    </div>

                    {unrankedOptions.length > 0 ? (
                      <div className="pt-1">
                        <div className="mb-1.5 text-xs text-[var(--text-3)]">
                          {t('unrankedPool')}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {unrankedOptions.map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => addToRank(opt.id)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] pl-hover-fill hover:text-[var(--text)]"
                            >
                              <Plus className="h-3.5 w-3.5 shrink-0" />
                              <span className="truncate max-w-[200px]">
                                {opt.label}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {poll.stats.resultsVisible ? (
                  <div className="rounded-2xl bg-[var(--block-2)] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-2)]">
                        <Award className="h-4 w-4 text-[var(--primary-text)]" />
                        <span>{t('resultsSection')}</span>
                      </div>
                      <span className="text-xs text-[var(--text-3)] tabular-nums">
                        {t('votersCount', { n: poll.stats.totalVoters })}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {rankedLeaderboard.map((opt) => {
                        const st = statMap.get(opt.id)
                        const pos = st?.rankPosition ?? 0
                        const pct = st
                          ? Math.min(100, Math.max(0, st.percentage))
                          : 0
                        return (
                          <div
                            key={opt.id}
                            className="rounded-xl bg-[var(--block)] p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`inline-flex h-[20px] min-w-[20px] shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold leading-none tabular-nums ${
                                    pos === 1
                                      ? 'bg-[var(--brand)] text-white'
                                      : 'bg-[var(--fill)] text-[var(--text-2)]'
                                  }`}
                                >
                                  <span>{pos || '-'}</span>
                                </span>
                                <span className="truncate text-sm font-medium text-[var(--text)]">
                                  {opt.label}
                                </span>
                              </div>
                              <span className="shrink-0 text-xs font-semibold text-[var(--primary-text)] tabular-nums whitespace-nowrap">
                                {t('bordaScore', { n: st?.bordaScore ?? 0 })}
                              </span>
                            </div>
                            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                              <div
                                className="h-full rounded-full bg-[var(--brand)] transition-[width] duration-300"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                              <span>
                                {t('firstChoice', {
                                  n: st?.firstChoiceCount ?? 0,
                                })}
                              </span>
                              {st && st.rankCount > 0 ? (
                                <span>{t('avgRank', { n: st.avgRank })}</span>
                              ) : null}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
            )}

            {/* Optional Note & Submit Bar */}
            {canVote ? (
              <div className="mt-4 space-y-3 border-t border-[var(--separator)] pt-4">
                <div>
                  <label
                    htmlFor="pl-vote-note"
                    className="mb-1.5 block text-xs font-medium text-[var(--text-2)]"
                  >
                    {t('noteLabel')}
                  </label>
                  <input
                    id="pl-vote-note"
                    type="text"
                    maxLength={300}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={t('notePlaceholder')}
                    className="pl-input"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  {canWithdraw ? (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleWithdraw}
                      className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--danger-soft)] px-3.5 text-xs font-medium text-[var(--danger-text)] whitespace-nowrap transition-opacity hover:opacity-90 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('withdrawVote')}</span>
                    </button>
                  ) : (
                    <div />
                  )}

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleSubmit}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 min-w-[116px] items-center justify-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-semibold text-white whitespace-nowrap pl-hover-primary disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {submitting
                        ? t('submitting')
                        : poll.hasVoted
                          ? t('updateVote')
                          : t('submitVote')}
                    </span>
                  </button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </section>

      {/* Target Participation Progress & Non-Voter Reminder Panel */}
      {!isPublic && participation && participation.targetCount > 0 ? (
        <section className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[var(--primary-text)]" />
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {t('participationTitle')}
              </h3>
            </div>
            <span className="text-xs font-semibold text-[var(--primary-text)] tabular-nums">
              {t('participationSummary', {
                voted: participation.votedTargetCount,
                total: participation.targetCount,
                rate: participation.completionRate,
              })}
            </span>
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
            <div
              className="h-full rounded-full bg-[var(--brand)] transition-[width] duration-300"
              style={{
                width: `${Math.min(100, Math.max(0, participation.completionRate))}%`,
              }}
            />
          </div>

          {poll.anonymous ? (
            <p className="text-[11px] text-[var(--text-3)]">
              {t('anonParticipationHint')}
            </p>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {/* Voted target members */}
            <div className="rounded-xl bg-[var(--block-2)] p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-[var(--primary-text)]">
                <span>{t('votedMembers')}</span>
                <span className="tabular-nums">
                  {participation.votedTargetCount}
                </span>
              </div>
              {participation.votedTargetUserIds.length === 0 ? (
                <p className="text-xs text-[var(--text-3)]">—</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {participation.votedTargetUserIds.map((uid) => {
                    const u = userMap.get(uid)
                    const name = u?.nickname || `用户#${uid}`
                    return (
                      <span
                        key={uid}
                        className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--block)] pl-1 pr-2.5 text-xs text-[var(--text)]"
                      >
                        <UserAvatar
                          userid={uid}
                          name={name}
                          avatar={u?.avatar}
                          size={20}
                        />
                        <span className="max-w-[90px] truncate">{name}</span>
                      </span>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Pending non-voters */}
            <div className="rounded-xl bg-[var(--block-2)] p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-[var(--warning-text)]">
                <span>{t('pendingMembers')}</span>
                <span className="tabular-nums">
                  {participation.pendingTargetCount}
                </span>
              </div>
              {participation.pendingTargetUserIds.length === 0 ? (
                <p className="text-xs font-medium text-[var(--primary-text)]">
                  {t('allTargetsVoted')}
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {participation.pendingTargetUserIds.map((uid) => {
                    const u = userMap.get(uid)
                    const name = u?.nickname || `用户#${uid}`
                    return (
                      <span
                        key={uid}
                        className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--block)] pl-1 pr-2.5 text-xs text-[var(--text)]"
                      >
                        <UserAvatar
                          userid={uid}
                          name={name}
                          avatar={u?.avatar}
                          size={20}
                        />
                        <span className="max-w-[90px] truncate">{name}</span>
                      </span>
                    )
                  })}
                </div>
              )}
            </div>
          </div>

          {participation.pendingTargetCount > 0 && isOpen ? (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleCopyReminder()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] whitespace-nowrap pl-hover-fill"
              >
                <Copy className="h-3.5 w-3.5 shrink-0" />
                <span>{t('copyRemindText')}</span>
              </button>
              {onRemindInGroup ? (
                <button
                  type="button"
                  onClick={() => onRemindInGroup(buildReminderCopyText())}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] whitespace-nowrap pl-hover-fill"
                >
                  <MessageSquareShare className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('remindGroupBtn')}</span>
                </button>
              ) : null}
              {poll.canManage ? (
                <button
                  type="button"
                  disabled={reminding}
                  onClick={() => void handleDirectRemind()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-semibold text-white whitespace-nowrap pl-hover-primary disabled:opacity-50"
                >
                  <Bell className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {t('remindDirectBtn', {
                      n: participation.pendingTargetCount,
                    })}
                  </span>
                </button>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Participants Breakdown Disclosure */}
      {poll.stats.resultsVisible && poll.pollType !== 'schedule' ? (
        <section className="overflow-hidden rounded-2xl bg-[var(--block)]">
          <button
            type="button"
            aria-expanded={participantsOpen}
            aria-controls="pl-participants-body"
            onClick={() => setParticipantsOpen((v) => !v)}
            className={`flex h-11 w-full items-center justify-between gap-2 px-4 text-left transition-colors ${
              participantsOpen
                ? 'bg-black/[0.025] dark:bg-white/[0.03] pl-hover-block'
                : 'pl-hover-block'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <ChevronRight
                className={`h-4 w-4 shrink-0 text-[var(--text-3)] transition-transform duration-200 ${
                  participantsOpen ? 'rotate-90' : ''
                }`}
              />
              <span className="text-sm font-semibold text-[var(--text)]">
                {t('participantsSection')}
              </span>
              <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none text-[var(--text-2)] tabular-nums">
                <span>{poll.stats.participants.length}</span>
              </span>
            </div>
            {poll.anonymous ? (
              <span className="text-xs text-[var(--text-3)] whitespace-nowrap">
                {t('badgeAnonymous')}
              </span>
            ) : null}
          </button>

          <div
            id="pl-participants-body"
            className="grid transition-[grid-template-rows] duration-200"
            style={{ gridTemplateRows: participantsOpen ? '1fr' : '0fr' }}
          >
            <div className="min-h-0 overflow-hidden">
              <div className="px-4 py-3.5">
                {poll.stats.participants.length === 0 ? (
                  <p className="py-2 text-center text-xs text-[var(--text-3)]">
                    {t('noParticipantsYet')}
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--separator)]">
                    {poll.stats.participants.map((row) => {
                      const hv =
                        row.userId > 0 ? userMap.get(row.userId) : undefined
                      const displayName = hv?.nickname || row.name
                      const displayAvatar = hv?.avatar || row.avatar
                      const chosenLabels =
                        poll.pollType === 'ranked'
                          ? row.rankedOptionIds.map(
                              (id, idx) =>
                                `#${idx + 1} ${optionMap.get(id)?.label || id}`,
                            )
                          : row.selectedOptionIds.map(
                              (id) => optionMap.get(id)?.label || id,
                            )

                      return (
                        <div
                          key={row.voterId}
                          className="flex flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <UserAvatar
                              userid={row.userId}
                              name={displayName}
                              avatar={displayAvatar}
                              size={24}
                              anonymous={poll.anonymous}
                              clickable={!isPublic}
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-sm font-medium text-[var(--text)]">
                                  {displayName}
                                </span>
                                {!poll.anonymous && row.departmentName ? (
                                  <span className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[10px] text-[var(--text-3)]">
                                    {row.departmentName}
                                  </span>
                                ) : null}
                                {row.voterType === 'guest' && !poll.anonymous ? (
                                  <span className="rounded-full bg-[var(--info-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--info-text)]">
                                    {t('publicBadgeGuest')}
                                  </span>
                                ) : null}
                              </div>
                              {row.note ? (
                                <p className="truncate text-xs text-[var(--text-3)]">
                                  {row.note}
                                </p>
                              ) : null}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1 pl-8 sm:justify-end sm:pl-0">
                            {chosenLabels.map((lbl, i) => (
                              <span
                                key={`${row.voterId}-${i}`}
                                className="max-w-[220px] truncate rounded-md bg-[var(--fill)] px-2 py-0.5 text-xs text-[var(--text-2)]"
                              >
                                {lbl}
                              </span>
                            ))}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  )
}
