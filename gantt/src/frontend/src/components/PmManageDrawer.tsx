import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  Camera,
  Check,
  Code2,
  Copy,
  Diamond,
  Lock,
  Plus,
  Share2,
  Trash2,
  X,
} from 'lucide-react'
import { AppSelect } from '#/components/ui/AppSelect'
import {
  createBaseline,
  createMilestone,
  createShare,
  deleteBaseline,
  deleteMilestone,
  deleteShare,
  fetchShares,
} from '#/lib/api'
import { useBackLayer } from '#/lib/back-intercept'
import { confirmAction, showToast } from '#/lib/dootask'
import { formatYmdUtc, todayUtcMs } from '#/lib/gantt-utils'
import { holdDrawerCapsule } from '#/lib/host-layout'
import { useI18n } from '#/lib/i18n'
import type {
  BaselineRecord,
  BaselineSummary,
  MilestoneItem,
  ProjectItem,
  ShareLinkItem,
} from '#/lib/types'
import { useAnimatedPresence } from '#/lib/use-animated-presence'

export type PmDrawerTab = 'milestones' | 'baselines' | 'shares'

export interface PmManageDrawerProps {
  open: boolean
  initialTab?: PmDrawerTab
  projects: Array<ProjectItem>
  selectedProjectIds: Array<number>
  milestones: Array<MilestoneItem>
  baselines: Array<BaselineRecord>
  activeBaselineId: string
  baselineSummary: BaselineSummary | null
  onClose: () => void
  onSelectBaseline: (baselineId: string) => void
  onDataMutated: () => Promise<void>
}

export function PmManageDrawer({
  open,
  initialTab = 'milestones',
  projects,
  selectedProjectIds,
  milestones,
  baselines,
  activeBaselineId,
  baselineSummary,
  onClose,
  onSelectBaseline,
  onDataMutated,
}: PmManageDrawerProps) {
  const { t } = useI18n()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const [tab, setTab] = useState<PmDrawerTab>(initialTab)

  // Milestone form
  const [msProjectId, setMsProjectId] = useState('')
  const [msTitle, setMsTitle] = useState('')
  const [msDate, setMsDate] = useState(() => formatYmdUtc(todayUtcMs()))
  const [msStatus, setMsStatus] = useState<'upcoming' | 'achieved' | 'delayed'>(
    'upcoming',
  )
  const [msNote, setMsNote] = useState('')

  // Baseline form
  const [blName, setBlName] = useState('')
  const [blNote, setBlNote] = useState('')

  // Share form & list
  const [shares, setShares] = useState<Array<ShareLinkItem>>([])
  const [shTitle, setShTitle] = useState('')
  const [shPassword, setShPassword] = useState('')
  const [shExpires, setShExpires] = useState('30')
  const [shAllowMember, setShAllowMember] = useState(true)
  const [shBaselineId, setShBaselineId] = useState('')
  const [busy, setBusy] = useState(false)

  useBackLayer(open, onClose)
  useEffect(() => {
    if (!open) return
    setTab(initialTab)
    return holdDrawerCapsule()
  }, [open, initialTab])

  useEffect(() => {
    if (!open) return
    if (!msProjectId && selectedProjectIds.length > 0) {
      setMsProjectId(String(selectedProjectIds[0]))
    }
    if (tab === 'shares') {
      void fetchShares()
        .then((res) => setShares(res.shares))
        .catch(() => {})
    }
  }, [open, tab, selectedProjectIds, msProjectId])

  if (!rendered) return null

  const projectMap = new Map(projects.map((p) => [p.projectId, p.name]))
  const selectedProjects = projects.filter((p) =>
    selectedProjectIds.includes(p.projectId),
  )

  const handleAddMilestone = async () => {
    const pid = Number(msProjectId)
    if (!pid || !msTitle.trim() || !msDate) return
    setBusy(true)
    try {
      await createMilestone({
        projectId: pid,
        title: msTitle.trim(),
        targetDate: msDate,
        status: msStatus,
        note: msNote.trim(),
      })
      setMsTitle('')
      setMsNote('')
      await onDataMutated()
      void showToast('success', t('milestoneAdd'))
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Failed to create milestone',
      )
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteMilestone = async (id: string) => {
    const ok = await confirmAction({
      title: t('deleteConfirmTitle'),
      content: t('deleteConfirmBody'),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteMilestone(id)
      await onDataMutated()
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Delete failed',
      )
    }
  }

  const handleCaptureBaseline = async () => {
    if (!blName.trim() || selectedProjectIds.length === 0) return
    setBusy(true)
    try {
      const res = await createBaseline({
        name: blName.trim(),
        note: blNote.trim(),
        projectIds: selectedProjectIds,
      })
      setBlName('')
      setBlNote('')
      await onDataMutated()
      onSelectBaseline(res.baseline.id)
      void showToast('success', t('baselineCapture'))
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Failed to capture baseline',
      )
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteBaseline = async (id: string) => {
    const ok = await confirmAction({
      title: t('deleteConfirmTitle'),
      content: t('deleteConfirmBody'),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteBaseline(id)
      if (activeBaselineId === id) onSelectBaseline('')
      await onDataMutated()
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Delete failed',
      )
    }
  }

  const handleCreateShare = async () => {
    if (!shTitle.trim() || selectedProjectIds.length === 0) return
    setBusy(true)
    try {
      const res = await createShare({
        title: shTitle.trim(),
        projectIds: selectedProjectIds,
        baselineId: shBaselineId,
        allowMemberView: shAllowMember,
        expiresInDays: Number(shExpires) || 0,
        password: shPassword.trim(),
      })
      setShares((prev) => [res.share, ...prev])
      setShTitle('')
      setShPassword('')
      void showToast('success', t('shareCreate'))
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Failed to create share',
      )
    } finally {
      setBusy(false)
    }
  }

  const handleRevokeShare = async (id: string) => {
    const ok = await confirmAction({
      title: t('deleteConfirmTitle'),
      content: t('deleteConfirmBody'),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteShare(id)
      setShares((prev) => prev.filter((s) => s.id !== id))
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Revoke failed',
      )
    }
  }

  const copyAbsoluteUrl = async (relPath: string) => {
    const url = `${window.location.origin}${relPath}`
    try {
      await navigator.clipboard.writeText(url)
      void showToast('success', t('shareCopied'))
    } catch {
      try {
        const textarea = document.createElement('textarea')
        textarea.value = url
        textarea.setAttribute('readonly', '')
        textarea.style.position = 'fixed'
        textarea.style.left = '-9999px'
        textarea.style.top = '0'
        document.body.appendChild(textarea)
        textarea.select()
        const copied = document.execCommand('copy')
        document.body.removeChild(textarea)
        if (copied) {
          void showToast('success', t('shareCopied'))
        } else {
          void showToast('error', t('shareCopyLink'))
        }
      } catch {
        void showToast('error', t('shareCopyLink'))
      }
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        data-state={state}
        onClick={onClose}
        className="gt-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="gt-drawer-panel relative z-10 flex h-full w-full max-w-[480px] flex-col bg-[var(--block)] text-[var(--text)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="gt-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] gt-hover-fill hover:text-[var(--text)]"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold">
            {t('pmDrawerTitle')}
          </h2>
        </div>

        {/* Drawer Segment Tabs */}
        <div className="shrink-0 px-4 pt-3 pb-2 md:px-5">
          <div className="grid grid-cols-3 rounded-[12px] bg-[var(--fill)] p-0.5">
            {(
              [
                { key: 'milestones', label: t('pmTabMilestones'), icon: Diamond },
                { key: 'baselines', label: t('pmTabBaselines'), icon: Camera },
                { key: 'shares', label: t('pmTabShares'), icon: Share2 },
              ] as const
            ).map((item) => {
              const Icon = item.icon
              const active = tab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-all ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-xs'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="gt-safe-bottom min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-2 md:px-5">
          {/* TAB 1: Milestones */}
          {tab === 'milestones' && (
            <>
              <div className="space-y-2.5 rounded-2xl bg-[var(--block-2)] p-3.5">
                <div className="text-xs font-semibold">{t('milestoneAdd')}</div>
                <AppSelect
                  value={msProjectId}
                  onValueChange={setMsProjectId}
                  options={selectedProjects.map((p) => ({
                    value: String(p.projectId),
                    label: p.name,
                  }))}
                  placeholder={t('milestoneProject')}
                />
                <input
                  type="text"
                  value={msTitle}
                  onChange={(e) => setMsTitle(e.target.value)}
                  placeholder={t('milestoneTitle')}
                  className="gt-input"
                />
                <div className="grid grid-cols-2 gap-2">
                  <div className="min-w-0">
                    <input
                      type="date"
                      value={msDate}
                      onChange={(e) => setMsDate(e.target.value)}
                      className="gt-input"
                    />
                  </div>
                  <div className="min-w-0">
                    <AppSelect
                      value={msStatus}
                      onValueChange={(v) =>
                        setMsStatus(v as 'upcoming' | 'achieved' | 'delayed')
                      }
                      options={[
                        { value: 'upcoming', label: t('milestoneStatusUpcoming') },
                        { value: 'achieved', label: t('milestoneStatusAchieved') },
                        { value: 'delayed', label: t('milestoneStatusDelayed') },
                      ]}
                    />
                  </div>
                </div>
                <input
                  type="text"
                  value={msNote}
                  onChange={(e) => setMsNote(e.target.value)}
                  placeholder={t('milestoneNote')}
                  className="gt-input"
                />
                <button
                  type="button"
                  disabled={busy || !msProjectId || !msTitle.trim()}
                  onClick={() => void handleAddMilestone()}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--brand)] text-xs font-medium text-white gt-hover-primary disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('milestoneAdd')}</span>
                </button>
              </div>

              {milestones.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--text-3)]">
                  {t('milestoneEmpty')}
                </div>
              ) : (
                <div className="space-y-2">
                  {milestones.map((ms) => (
                    <div
                      key={ms.id}
                      className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <Diamond
                            className="h-3.5 w-3.5 shrink-0 fill-current"
                            style={{
                              color:
                                ms.status === 'delayed'
                                  ? 'var(--danger)'
                                  : ms.color || 'var(--brand)',
                            }}
                          />
                          <span className="truncate text-xs font-semibold">
                            {ms.title}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-3)]">
                          <span>{ms.targetDate}</span>
                          <span className="truncate">
                            {projectMap.get(ms.projectId) || `#${ms.projectId}`}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteMilestone(ms.id)}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] gt-hover-fill hover:text-[var(--danger-text)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* TAB 2: Baselines */}
          {tab === 'baselines' && (
            <>
              <div className="space-y-2.5 rounded-2xl bg-[var(--block-2)] p-3.5">
                <div className="text-xs font-semibold">
                  {t('baselineCapture')}
                </div>
                <input
                  type="text"
                  value={blName}
                  onChange={(e) => setBlName(e.target.value)}
                  placeholder={t('baselineName')}
                  className="gt-input"
                />
                <input
                  type="text"
                  value={blNote}
                  onChange={(e) => setBlNote(e.target.value)}
                  placeholder={t('baselineNote')}
                  className="gt-input"
                />
                <button
                  type="button"
                  disabled={
                    busy || !blName.trim() || selectedProjectIds.length === 0
                  }
                  onClick={() => void handleCaptureBaseline()}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--brand)] text-xs font-medium text-white gt-hover-primary disabled:opacity-50"
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>{t('baselineCapture')}</span>
                </button>
              </div>

              {baselineSummary && (
                <div className="grid grid-cols-3 gap-2 rounded-xl bg-[var(--block-2)] p-3 text-center">
                  <div>
                    <div className="text-base font-bold text-[var(--danger-text)] tabular-nums">
                      {baselineSummary.delayedCount}
                    </div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('baselineDelayed')}
                    </div>
                  </div>
                  <div>
                    <div className="text-base font-bold text-[var(--primary-text)] tabular-nums">
                      {baselineSummary.aheadCount}
                    </div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('baselineAhead')}
                    </div>
                  </div>
                  <div>
                    <div className="text-base font-bold text-[var(--text)] tabular-nums">
                      {baselineSummary.onTrackCount}
                    </div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('baselineOnTrack')}
                    </div>
                  </div>
                </div>
              )}

              {baselines.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--text-3)]">
                  {t('baselineEmpty')}
                </div>
              ) : (
                <div className="space-y-2">
                  {baselines.map((b) => {
                    const isActive = activeBaselineId === b.id
                    return (
                      <div
                        key={b.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-semibold">
                            {b.name}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                            {b.createdDate} · {b.taskCount} tasks ·{' '}
                            {b.createdByName}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onSelectBaseline(isActive ? '' : b.id)
                            }
                            className={`inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium transition-colors ${
                              isActive
                                ? 'bg-[var(--brand)] text-white'
                                : 'bg-[var(--primary-soft)] text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]'
                            }`}
                          >
                            {isActive && <Check className="h-3 w-3" />}
                            <span>
                              {isActive
                                ? t('baselineStop')
                                : t('baselineCompare')}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteBaseline(b.id)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] gt-hover-fill hover:text-[var(--danger-text)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </>
          )}

          {/* TAB 3: Read-Only Client Shares */}
          {tab === 'shares' && (
            <>
              <div className="space-y-2.5 rounded-2xl bg-[var(--block-2)] p-3.5">
                <div className="text-xs font-semibold">{t('shareCreate')}</div>
                <input
                  type="text"
                  value={shTitle}
                  onChange={(e) => setShTitle(e.target.value)}
                  placeholder={t('shareTitle')}
                  className="gt-input"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="password"
                    value={shPassword}
                    onChange={(e) => setShPassword(e.target.value)}
                    placeholder={t('sharePassword')}
                    className="gt-input"
                  />
                  <AppSelect
                    value={shExpires}
                    onValueChange={setShExpires}
                    options={[
                      { value: '0', label: t('shareExpiresNever') },
                      { value: '7', label: t('shareExpires7d') },
                      { value: '30', label: t('shareExpires30d') },
                      { value: '90', label: t('shareExpires90d') },
                    ]}
                  />
                </div>
                {baselines.length > 0 && (
                  <AppSelect
                    value={shBaselineId}
                    onValueChange={setShBaselineId}
                    options={[
                      { value: '', label: t('shareBaseline') },
                      ...baselines.map((b) => ({
                        value: b.id,
                        label: b.name,
                      })),
                    ]}
                  />
                )}
                <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-2)]">
                  <input
                    type="checkbox"
                    checked={shAllowMember}
                    onChange={(e) => setShAllowMember(e.target.checked)}
                    className="h-4 w-4 rounded accent-[var(--brand)]"
                  />
                  <span>{t('shareAllowMember')}</span>
                </label>
                <button
                  type="button"
                  disabled={
                    busy || !shTitle.trim() || selectedProjectIds.length === 0
                  }
                  onClick={() => void handleCreateShare()}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--brand)] text-xs font-medium text-white gt-hover-primary disabled:opacity-50"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>{t('shareCreate')}</span>
                </button>
              </div>

              {shares.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--text-3)]">
                  {t('shareEmpty')}
                </div>
              ) : (
                <div className="space-y-2">
                  {shares.map((s) => (
                    <div
                      key={s.id}
                      className="space-y-2 rounded-xl bg-[var(--block-2)] p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-semibold">
                              {s.title}
                            </span>
                            {s.hasPassword && (
                              <Lock className="h-3 w-3 shrink-0 text-[var(--warning-text)]" />
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                            {s.projectIds.length} projects ·{' '}
                            {s.expiresDate || t('shareExpiresNever')}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRevokeShare(s.id)}
                          className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] text-[var(--danger-text)] gt-hover-fill"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>{t('shareRevoke')}</span>
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void copyAbsoluteUrl(s.sharePath)}
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                        >
                          <Copy className="h-3 w-3" />
                          <span>{t('shareCopyLink')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void copyAbsoluteUrl(s.embedPath)}
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text-2)] gt-hover-fill hover:text-[var(--text)]"
                        >
                          <Code2 className="h-3 w-3" />
                          <span>{t('shareCopyEmbed')}</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  )
}
