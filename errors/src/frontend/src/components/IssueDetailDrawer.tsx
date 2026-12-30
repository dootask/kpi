import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  Code2,
  Eye,
  EyeOff,
  GitBranch,
  Layers,
  ListTodo,
  Play,
  RotateCcw,
  ShieldCheck,
  Split,
  UserCheck,
  UserPlus,
} from 'lucide-react'
import { Drawer } from './Drawer'
import { AppSelect } from './AppSelect'
import { PriorityBadge, StatusBadge } from './StatusBadge'
import { HourlyChart } from './HourlyChart'
import { t, type Lang } from '@/lib/i18n'
import type { IssueDetail, IssuePriority, Release } from '@/lib/types'
import {
  fetchIssueDetail,
  notifyIssueGroup,
  splitIssue,
  updateIssue,
} from '@/lib/api'
import {
  confirmAction,
  fetchHostUsers,
  isInHost,
  openHostAddTask,
  openHostUserCard,
  pickGroupFromHost,
  pickUsersFromHost,
  showToast,
} from '@/lib/host'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import { formatCount, formatRelativeTime, formatShortDateTime } from '@/lib/utils'

interface IssueDetailDrawerProps {
  issueId: string | null
  releases: Release[]
  lang: Lang
  onClose: () => void
  onMutated: () => void
}

export function IssueDetailDrawer({
  issueId,
  releases,
  lang,
  onClose,
  onMutated,
}: IssueDetailDrawerProps) {
  const open = Boolean(issueId)
  const [detail, setDetail] = useState<IssueDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [subTab, setSubTab] = useState<'stack' | 'raw' | 'timeline'>('stack')
  const [sampleIdx, setSampleIdx] = useState(0)
  const [showFramework, setShowFramework] = useState(false)
  const [useSourceMap, setUseSourceMap] = useState(true)
  const [resolveRelease, setResolveRelease] = useState('')
  const [snoozeHours, setSnoozeHours] = useState('24')
  const [showResolveBox, setShowResolveBox] = useState(false)
  const [showSnoozeBox, setShowSnoozeBox] = useState(false)
  const [busy, setBusy] = useState(false)
  const [assigneeAvatar, setAssigneeAvatar] = useState('')

  const loadDetail = async (id: string) => {
    setLoading(true)
    try {
      const data = await fetchIssueDetail(id)
      setDetail(data)
      setSampleIdx(0)
      if (data.issue.assigneeId > 0) {
        const users = await fetchHostUsers([data.issue.assigneeId])
        setAssigneeAvatar(users[0]?.avatar || '')
      } else {
        setAssigneeAvatar('')
      }
      if (releases.length > 0 && !resolveRelease) {
        setResolveRelease(releases[0].version)
      }
    } catch (e) {
      showToast('error', e instanceof Error ? e.message : 'Failed to load issue')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!issueId) return
    setSubTab('stack')
    setShowResolveBox(false)
    setShowSnoozeBox(false)
    void loadDetail(issueId)
  }, [issueId])

  useEffect(() => {
    if (releases.length > 0 && !resolveRelease) {
      setResolveRelease(releases[0].version)
    }
  }, [releases])

  // Freeze snapshot during close animation so content never flickers
  const displayDetail = useFrozenSnapshot(detail, open)
  const issue = displayDetail?.issue
  const samples = displayDetail?.samples ?? []
  const activeSample = samples[sampleIdx] ?? samples[0] ?? null

  const handleStatusChange = async (
    nextStatus: string,
    extra?: { fixedReleaseVersion?: string; snoozeHours?: number },
  ) => {
    if (!issue) return
    setBusy(true)
    try {
      await updateIssue(issue.id, {
        status: nextStatus,
        fixedReleaseVersion: extra?.fixedReleaseVersion,
        snoozeHours: extra?.snoozeHours,
      })
      setShowResolveBox(false)
      setShowSnoozeBox(false)
      showToast('success', lang === 'zh' ? '问题状态已更新' : 'Issue status updated')
      await loadDetail(issue.id)
      onMutated()
    } catch (e) {
      showToast('error', e instanceof Error ? e.message : 'Update failed')
    } finally {
      setBusy(false)
    }
  }

  const handlePriorityChange = async (p: IssuePriority) => {
    if (!issue) return
    setBusy(true)
    try {
      await updateIssue(issue.id, { priority: p })
      await loadDetail(issue.id)
      onMutated()
    } catch (e) {
      showToast('error', e instanceof Error ? e.message : 'Update failed')
    } finally {
      setBusy(false)
    }
  }

  const handleAssignUser = async () => {
    if (!issue) return
    if (isInHost()) {
      const picked = await pickUsersFromHost(issue.assigneeId > 0 ? [issue.assigneeId] : [], 1)
      if (picked === null) return // user cancelled -> preserve existing
      setBusy(true)
      try {
        if (picked.length === 0) {
          await updateIssue(issue.id, { assigneeId: 0, assigneeName: '' })
        } else {
          await updateIssue(issue.id, {
            assigneeId: picked[0].userid,
            assigneeName: picked[0].nickname,
          })
          setAssigneeAvatar(picked[0].avatar || '')
        }
        await loadDetail(issue.id)
        onMutated()
        showToast('success', lang === 'zh' ? '维护人已更新' : 'Maintainer updated')
      } catch (e) {
        showToast('error', e instanceof Error ? e.message : 'Assign failed')
      } finally {
        setBusy(false)
      }
    } else {
      showToast(
        'info',
        lang === 'zh'
          ? '组织架构选人请在工作台宿主环境中打开'
          : 'Open inside the workspace host to pick members from the directory',
      )
    }
  }

  const handleNotifyGroup = async () => {
    if (!issue) return
    if (!isInHost()) {
      showToast(
        'info',
        lang === 'zh'
          ? '群通知请在工作台宿主环境中操作'
          : 'Open inside the workspace host to notify a group',
      )
      return
    }
    const group = await pickGroupFromHost()
    if (!group) return
    const ok = await confirmAction({
      title: lang === 'zh' ? '发送脱敏群通知' : 'Send Sanitized Group Notice',
      content:
        lang === 'zh'
          ? `向所选群发送问题 ${issue.shortCode} 的脱敏汇总？（仅含错误类别、计数与版本，绝不外泄堆栈原文）`
          : `Send sanitized summary of ${issue.shortCode} to the selected group? (Category, count, and release only; no stack trace text.)`,
      confirmText: t(lang, 'confirm'),
      cancelText: t(lang, 'cancel'),
    })
    if (!ok) return
    setBusy(true)
    try {
      await notifyIssueGroup(issue.id, group.dialogId)
      showToast('success', lang === 'zh' ? '脱敏通知已发送至群聊' : 'Sanitized notice sent')
    } catch (e) {
      showToast('error', e instanceof Error ? e.message : 'Notify failed')
    } finally {
      setBusy(false)
    }
  }

  const handleCreateTask = async () => {
    if (!issue) return
    const topFrame = activeSample?.frames.find((f) => f.inApp) ?? activeSample?.frames[0]
    const frameLine = topFrame
      ? `${topFrame.sourceMapApplied && topFrame.originalFilename ? topFrame.originalFilename : topFrame.filename}:${topFrame.sourceMapApplied && topFrame.originalLine ? topFrame.originalLine : topFrame.line} (${topFrame.sourceMapApplied && topFrame.originalFunction ? topFrame.originalFunction : topFrame.function})`
      : issue.culprit || '-'
    const deepLink = `${window.location.origin}/apps/errors/?issue=${encodeURIComponent(issue.id)}`
    const lines = [
      `[${issue.shortCode}] ${issue.errorType}${issue.errorCode ? ` (${issue.errorCode})` : ''}`,
      `${lang === 'zh' ? '状态' : 'Status'}: ${issue.status} | ${lang === 'zh' ? '优先级' : 'Priority'}: ${issue.priority.toUpperCase()}`,
      `${lang === 'zh' ? '累计次数' : 'Events'}: ${issue.eventCount} | ${lang === 'zh' ? '最近版本' : 'Last Release'}: ${issue.lastRelease || 'unversioned'}`,
      `${lang === 'zh' ? '应用首帧（已脱敏）' : 'Top Frame (Redacted)'}: ${frameLine}`,
      '',
      `${lang === 'zh' ? '受权详情链接' : 'Authorized Link'}: ${deepLink}`,
    ]
    const opened = await openHostAddTask({
      title: `[${issue.shortCode}] 修复 ${issue.errorType}${issue.errorCode ? ` (${issue.errorCode})` : ''}`,
      lines,
      owner: issue.assigneeId > 0 ? [issue.assigneeId] : undefined,
    })
    if (!opened) {
      showToast(
        'info',
        lang === 'zh'
          ? '请在工作台宿主环境中调用转任务能力'
          : 'Open inside the workspace host to create a linked task',
      )
    }
  }

  const handleSplitFingerprint = async (fp: string) => {
    if (!issue) return
    const ok = await confirmAction({
      title: t(lang, 'splitFingerprint'),
      content:
        lang === 'zh'
          ? `确认解除指纹 ${fp} 的合并映射？后续命中该指纹的新事件将独立归组。`
          : `Unmap fingerprint ${fp}? Future events matching it will form a separate issue.`,
      confirmText: t(lang, 'confirm'),
      cancelText: t(lang, 'cancel'),
    })
    if (!ok) return
    setBusy(true)
    try {
      await splitIssue(issue.id, fp)
      await loadDetail(issue.id)
      onMutated()
      showToast('success', lang === 'zh' ? '已拆分指纹映射' : 'Fingerprint unmapped')
    } catch (e) {
      showToast('error', e instanceof Error ? e.message : 'Split failed')
    } finally {
      setBusy(false)
    }
  }

  const frames = activeSample?.frames ?? []
  const frameworkCount = frames.filter((f) => !f.inApp).length
  const visibleFrames = showFramework ? frames : frames.filter((f) => f.inApp)
  const effectiveFrames = visibleFrames.length > 0 ? visibleFrames : frames

  const secondaryFingerprints = (issue?.mergedFingerprints ?? []).filter(
    (fp) => fp !== issue?.fingerprint,
  )

  return (
    <Drawer
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose()
      }}
      title={
        issue ? (
          <span className="inline-flex items-center gap-2">
            <span className="font-mono text-xs text-[var(--text-3)]">{issue.shortCode}</span>
            <span className="truncate">{issue.errorType}</span>
          </span>
        ) : (
          t(lang, 'detailTitle')
        )
      }
      description={issue ? issue.culprit || issue.title : undefined}
      sizeClassName="md:max-w-3xl"
      footer={
        issue ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleNotifyGroup}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors err-hover-button whitespace-nowrap"
              >
                <Bell className="h-3.5 w-3.5 shrink-0" />
                <span>{t(lang, 'notifyGroup')}</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleCreateTask}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors err-hover-button whitespace-nowrap"
              >
                <ListTodo className="h-3.5 w-3.5 shrink-0" />
                <span>{t(lang, 'createTask')}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {issue.status !== 'in_progress' && issue.status !== 'resolved' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleStatusChange('in_progress')}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors err-hover-button whitespace-nowrap"
                >
                  <Play className="h-3.5 w-3.5 shrink-0" />
                  <span>{t(lang, 'markInProgress')}</span>
                </button>
              )}
              {issue.status !== 'snoozed' && issue.status !== 'resolved' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setShowSnoozeBox((v) => !v)
                    setShowResolveBox(false)
                  }}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors err-hover-button whitespace-nowrap"
                >
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span>{t(lang, 'markSnoozed')}</span>
                </button>
              )}
              {issue.status === 'resolved' || issue.status === 'snoozed' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleStatusChange('open')}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors err-hover-button whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                  <span>{t(lang, 'reopen')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setShowResolveBox((v) => !v)
                    setShowSnoozeBox(false)
                  }}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors err-hover-primary whitespace-nowrap"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{t(lang, 'markResolved')}</span>
                </button>
              )}
            </div>
          </div>
        ) : undefined
      }
    >
      {loading && !issue ? (
        <div className="space-y-3 py-6">
          <div className="h-6 w-2/3 animate-pulse rounded-lg bg-[var(--fill)]" />
          <div className="h-24 w-full animate-pulse rounded-xl bg-[var(--fill)]" />
          <div className="h-44 w-full animate-pulse rounded-xl bg-[var(--fill)]" />
        </div>
      ) : issue ? (
        <div className="space-y-5">
          {/* Headline & Status row */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={issue.status} lang={lang} />
              <PriorityBadge priority={issue.priority} lang={lang} />
              {issue.errorCode && (
                <span className="inline-flex h-[22px] items-center rounded-full bg-[var(--fill)] px-2 font-mono text-[11px] font-medium text-[var(--text)]">
                  {issue.errorCode}
                </span>
              )}
              <span className="inline-flex h-[22px] items-center rounded-full bg-[var(--fill-subtle)] px-2 text-[11px] text-[var(--text-2)]">
                {issue.environment}
              </span>
              {issue.fixedVersion && (
                <span className="inline-flex h-[22px] items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)] tabular-nums">
                  <GitBranch className="h-3 w-3" />
                  {t(lang, 'fixedInRelease')}: {issue.fixedVersion} (#{issue.fixedDeploySeq})
                </span>
              )}
              {issue.hasUnversionedEvents && (
                <span className="inline-flex h-[22px] items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 text-[11px] text-[var(--warning-text)]">
                  <AlertTriangle className="h-3 w-3" />
                  {t(lang, 'unversionedFlag')}
                </span>
              )}
            </div>
            <p className="break-words text-sm font-medium leading-relaxed text-[var(--text)]">
              {issue.title}
            </p>
          </div>

          {/* Inline Resolve Release Panel */}
          {showResolveBox && (
            <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="text-xs font-medium text-[var(--text)]">
                {t(lang, 'fixedInRelease')}
              </div>
              <p className="text-xs text-[var(--text-3)]">{t(lang, 'resolveHint')}</p>
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-[180px] flex-1">
                  <AppSelect
                    value={resolveRelease}
                    onValueChange={setResolveRelease}
                    options={releases.map((r) => ({
                      value: r.version,
                      label: `${r.version} (#${r.deploySeq})`,
                    }))}
                    placeholder="v1.4.0"
                  />
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void handleStatusChange('resolved', { fixedReleaseVersion: resolveRelease })
                  }
                  className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white err-hover-primary"
                >
                  {t(lang, 'confirm')}
                </button>
                <button
                  type="button"
                  onClick={() => setShowResolveBox(false)}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs text-[var(--text-2)]"
                >
                  {t(lang, 'cancel')}
                </button>
              </div>
            </div>
          )}

          {/* Inline Snooze Duration Panel */}
          {showSnoozeBox && (
            <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="text-xs font-medium text-[var(--text)]">
                {t(lang, 'snoozeDuration')}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-[160px] flex-1">
                  <AppSelect
                    value={snoozeHours}
                    onValueChange={setSnoozeHours}
                    options={[
                      { value: '4', label: t(lang, 'snoozeHours4') },
                      { value: '24', label: t(lang, 'snoozeHours24') },
                      { value: '72', label: t(lang, 'snoozeHours72') },
                      { value: '168', label: t(lang, 'snoozeHours168') },
                    ]}
                  />
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void handleStatusChange('snoozed', { snoozeHours: Number(snoozeHours) || 24 })
                  }
                  className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white err-hover-primary"
                >
                  {t(lang, 'confirm')}
                </button>
                <button
                  type="button"
                  onClick={() => setShowSnoozeBox(false)}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs text-[var(--text-2)]"
                >
                  {t(lang, 'cancel')}
                </button>
              </div>
            </div>
          )}

          {/* Key metrics strip (flat tinted blocks, no nested cards) */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5">
              <div className="text-[11px] text-[var(--text-3)]">{t(lang, 'colEvents')}</div>
              <div className="mt-1 text-base font-semibold text-[var(--text)] tabular-nums">
                {formatCount(issue.eventCount)}
                <span className="ml-1 text-xs font-normal text-[var(--text-3)]">
                  / {issue.sampleCount}
                </span>
              </div>
            </div>
            <div className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5">
              <div className="text-[11px] text-[var(--text-3)]">{t(lang, 'colUsers')}</div>
              <div className="mt-1 text-base font-semibold text-[var(--text)] tabular-nums">
                {formatCount(issue.affectedUsers)}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5">
              <div className="text-[11px] text-[var(--text-3)]">{t(lang, 'colRelease')}</div>
              <div className="mt-1 truncate font-mono text-sm font-semibold text-[var(--text)]">
                {issue.lastRelease || '—'}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5">
              <div className="text-[11px] text-[var(--text-3)]">{t(lang, 'colLastSeen')}</div>
              <div className="mt-1 text-sm font-medium text-[var(--text)] tabular-nums">
                {formatRelativeTime(issue.lastSeenAt, lang)}
              </div>
            </div>
          </div>

          {/* Priority & Maintainer controls (aligned height & 20x20 avatar center alignment) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t(lang, 'colPriority')}
              </label>
              <AppSelect
                value={issue.priority}
                onValueChange={(v) => void handlePriorityChange(v as IssuePriority)}
                disabled={busy}
                options={[
                  { value: 'p0', label: t(lang, 'priorityP0') },
                  { value: 'p1', label: t(lang, 'priorityP1') },
                  { value: 'p2', label: t(lang, 'priorityP2') },
                  { value: 'p3', label: t(lang, 'priorityP3') },
                ]}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t(lang, 'assignMaintainer')}
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={handleAssignUser}
                className={
                  issue.assigneeName
                    ? 'inline-flex h-8 pointer-coarse:h-10 w-full items-center gap-1.5 rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill)] pr-3 pl-[10px] text-left text-[13px] pointer-coarse:text-[16px] text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)]'
                    : 'inline-flex h-8 pointer-coarse:h-10 w-full items-center gap-2 rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill)] px-3 text-left text-[13px] pointer-coarse:text-[16px] text-[var(--text-3)] transition-colors hover:bg-[var(--fill-hover)]'
                }
              >
                {issue.assigneeName ? (
                  <>
                    {assigneeAvatar ? (
                      <img
                        src={assigneeAvatar}
                        alt={issue.assigneeName}
                        className="size-5 shrink-0 rounded-full object-cover"
                      />
                    ) : (
                      <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[10px] font-semibold text-[var(--primary-text)]">
                        {issue.assigneeName.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <span
                      className="min-w-0 flex-1 truncate text-[var(--text)]"
                      onClick={(e) => {
                        if (issue.assigneeId > 0) {
                          e.stopPropagation()
                          openHostUserCard(issue.assigneeId)
                        }
                      }}
                    >
                      {issue.assigneeName}
                    </span>
                    <UserCheck className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                  </>
                ) : (
                  <>
                    <UserPlus className="size-4 shrink-0 text-[var(--text-3)]" />
                    <span className="min-w-0 flex-1 truncate">{t(lang, 'pickMaintainer')}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Hourly Trend (mini) & Release Distribution */}
          <div className="space-y-3 border-t border-[var(--separator)] pt-4">
            <HourlyChart
              buckets={displayDetail?.hourlyTrend ?? []}
              height={96}
              emptyText={t(lang, 'emptyIssues')}
              hoverHint={t(lang, 'trendHoverHint')}
              compact
            />
            {(displayDetail?.releaseBreakdown?.length ?? 0) > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[var(--text-2)]">
                  {t(lang, 'releaseDist')}
                </div>
                <div className="flex flex-wrap gap-2">
                  {displayDetail!.releaseBreakdown.map((rb) => (
                    <div
                      key={`${rb.releaseVersion}-${rb.deploySeq}`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--fill-subtle)] px-2.5 py-1 text-xs tabular-nums"
                    >
                      <span className="font-mono font-medium text-[var(--text)]">
                        {rb.releaseVersion}
                      </span>
                      {rb.deploySeq > 0 && (
                        <span className="text-[11px] text-[var(--text-3)]">#{rb.deploySeq}</span>
                      )}
                      <span className="font-semibold text-[var(--primary-text)]">
                        {formatCount(rb.eventCount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Redaction Security Banner */}
          <div className="flex items-start gap-2 rounded-xl bg-[var(--primary-soft)] px-3 py-2.5 text-xs text-[var(--primary-text)]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{t(lang, 'redactedBanner')}</span>
          </div>

          {/* Sub-tabs: Stack | Redacted Raw | Activity + Sample Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--separator)] pt-4">
            <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5">
              {(
                [
                  ['stack', t(lang, 'tabStack')],
                  ['raw', t(lang, 'tabRaw')],
                  ['timeline', t(lang, 'tabTimeline')],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSubTab(key)}
                  className={
                    subTab === key
                      ? 'h-[28px] rounded-[10px] bg-[var(--segment)] px-3 text-xs font-medium text-[var(--text)] shadow-[var(--segment-shadow)] transition-colors whitespace-nowrap'
                      : 'h-[28px] rounded-[10px] px-3 text-xs font-medium text-[var(--text-2)] transition-colors hover:text-[var(--text)] whitespace-nowrap'
                  }
                >
                  {label}
                </button>
              ))}
            </div>

            {samples.length > 0 && subTab !== 'timeline' && (
              <div className="w-full sm:w-56">
                <AppSelect
                  value={String(sampleIdx)}
                  onValueChange={(v) => setSampleIdx(Number(v) || 0)}
                  options={samples.map((s, idx) => ({
                    value: String(idx),
                    label: `#${idx + 1} · ${s.releaseVersion || 'unver'} · ${s.occurredAt.slice(11, 19)}`,
                  }))}
                />
              </div>
            )}
          </div>

          {/* Sub-tab content */}
          {subTab === 'stack' && (
            <div className="space-y-3">
              {!activeSample ? (
                <div className="rounded-xl bg-[var(--fill-subtle)] px-4 py-6 text-center text-xs text-[var(--text-3)]">
                  {t(lang, 'noSamplesStored')}
                </div>
              ) : (
                <>
                  {/* Sample Meta & Toggles */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2 text-[var(--text-2)]">
                      {activeSample.safeContext.httpMethod && (
                        <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--text)]">
                          {activeSample.safeContext.httpMethod}
                        </span>
                      )}
                      {activeSample.safeContext.urlPath && (
                        <span className="max-w-[260px] truncate font-mono text-[11px]">
                          {activeSample.safeContext.urlPath}
                        </span>
                      )}
                      {activeSample.safeContext.statusCode ? (
                        <span className="font-mono text-[11px] text-[var(--warning-text)]">
                          HTTP {activeSample.safeContext.statusCode}
                        </span>
                      ) : null}
                      {activeSample.userHash && (
                        <span className="font-mono text-[11px] text-[var(--text-3)]">
                          anon:{activeSample.userHash}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {activeSample.sourceMapApplied && (
                        <button
                          type="button"
                          onClick={() => setUseSourceMap((v) => !v)}
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)]"
                        >
                          <Code2 className="h-3.5 w-3.5" />
                          <span>
                            {useSourceMap
                              ? t(lang, 'sourceMapResolved')
                              : t(lang, 'minifiedStack')}
                          </span>
                        </button>
                      )}
                      {frameworkCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowFramework((v) => !v)}
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-[11px] text-[var(--text-2)] hover:text-[var(--text)]"
                        >
                          {showFramework ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {showFramework
                              ? t(lang, 'hideFrameworkFrames')
                              : `${t(lang, 'showFrameworkFrames')} (${frameworkCount})`}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Stack Frames */}
                  <div className="overflow-hidden rounded-xl bg-[var(--block-2)] divide-y divide-[var(--separator)]">
                    {effectiveFrames.map((f, idx) => {
                      const mapped = useSourceMap && f.sourceMapApplied
                      const file = mapped && f.originalFilename ? f.originalFilename : f.filename
                      const fn = mapped && f.originalFunction ? f.originalFunction : f.function
                      const ln = mapped && f.originalLine ? f.originalLine : f.line
                      const col = mapped && f.originalColumn ? f.originalColumn : f.column
                      const ctx = mapped && f.originalContext ? f.originalContext : f.contextLine
                      return (
                        <div
                          key={`${idx}-${file}-${ln}`}
                          className={
                            f.inApp ? 'px-3.5 py-2.5' : 'bg-[var(--fill-subtle)] px-3.5 py-2 opacity-70'
                          }
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
                            <div className="min-w-0 flex-1 break-all">
                              <span className="font-semibold text-[var(--text)]">
                                {file || '<unknown>'}
                              </span>
                              {ln > 0 && (
                                <span className="text-[var(--primary-text)]">
                                  :{ln}
                                  {col > 0 ? `:${col}` : ''}
                                </span>
                              )}
                              {fn && (
                                <span className="ml-2 text-[var(--text-2)]">in {fn}</span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {mapped && (
                                <span className="rounded bg-[var(--primary-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--primary-text)]">
                                  SM
                                </span>
                              )}
                              <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] text-[var(--text-3)]">
                                {f.inApp ? 'in-app' : 'framework'}
                              </span>
                            </div>
                          </div>
                          {ctx && (
                            <pre className="mt-1.5 overflow-x-auto rounded-lg bg-[var(--block)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-2)]">
                              {ctx}
                            </pre>
                          )}
                        </div>
                      )
                    })}
                  </div>

                  {/* Safe Tags */}
                  {Object.keys(activeSample.safeTags ?? {}).length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(activeSample.safeTags).map(([k, v]) => (
                        <span
                          key={k}
                          className="inline-flex items-center gap-1 rounded-md bg-[var(--fill-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-2)]"
                        >
                          <span className="text-[var(--text-3)]">{k}:</span>
                          <span className="text-[var(--text)]">{v}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {subTab === 'raw' && (
            <div>
              {activeSample ? (
                <pre className="max-h-96 overflow-auto rounded-xl bg-[var(--block-2)] p-3.5 font-mono text-xs leading-relaxed text-[var(--text-2)] whitespace-pre-wrap break-all">
                  {(() => {
                    try {
                      return JSON.stringify(JSON.parse(activeSample.rawRedactedJson), null, 2)
                    } catch {
                      return activeSample.rawRedactedJson
                    }
                  })()}
                </pre>
              ) : (
                <div className="rounded-xl bg-[var(--fill-subtle)] px-4 py-6 text-center text-xs text-[var(--text-3)]">
                  {t(lang, 'noSamplesStored')}
                </div>
              )}
            </div>
          )}

          {subTab === 'timeline' && (
            <div className="space-y-3">
              {secondaryFingerprints.length > 0 && (
                <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text)]">
                    <Layers className="h-3.5 w-3.5 text-[var(--text-2)]" />
                    <span>{t(lang, 'mergedFingerprints')}</span>
                  </div>
                  <div className="space-y-1.5">
                    {secondaryFingerprints.map((fp) => (
                      <div
                        key={fp}
                        className="flex items-center justify-between gap-2 rounded-lg bg-[var(--block)] px-2.5 py-1.5 text-xs"
                      >
                        <span className="truncate font-mono text-[var(--text-2)]">{fp}</span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSplitFingerprint(fp)}
                          className="inline-flex h-6 items-center gap-1 rounded bg-[var(--fill-button)] px-2 text-[11px] font-medium text-[var(--text)] err-hover-button whitespace-nowrap"
                        >
                          <Split className="h-3 w-3" />
                          <span>{t(lang, 'splitFingerprint')}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {(displayDetail?.actions ?? []).map((act) => (
                  <div
                    key={act.id}
                    className="flex items-start justify-between gap-3 rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="font-medium text-[var(--text)]">
                        {act.actorName || 'System'}{' '}
                        <span className="font-normal text-[var(--text-3)]">· {act.action}</span>
                      </div>
                      <p className="break-words text-[var(--text-2)]">{act.detail}</p>
                    </div>
                    <span className="shrink-0 text-[11px] text-[var(--text-3)] tabular-nums">
                      {formatShortDateTime(act.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : null}
    </Drawer>
  )
}
