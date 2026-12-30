import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  BookmarkPlus,
  CalendarClock,
  CheckCircle2,
  CopyPlus,
  Edit3,
  Megaphone,
  MessageSquareShare,
  MoreHorizontal,
  Play,
  Plus,
  RefreshCw,
  Search,
  Share2,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
} from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { AppSelect } from '@/components/AppSelect'
import { GroupPushModal } from '@/components/GroupPushModal'
import { PollCard } from '@/components/PollCard'
import { PollDetailView } from '@/components/PollDetailView'
import { PollEditorDrawer } from '@/components/PollEditorDrawer'
import { ShareModal } from '@/components/ShareModal'
import { pollsApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  confirmAction,
  showToast,
  useHost,
  useHydratedUsers,
} from '@/lib/dootask'
import { overlayCollisionPadding } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type {
  PollCounts,
  PollDetail,
  PollPayload,
  PollSummary,
  PollTemplate,
  PublicMode,
  ScheduleChoice,
} from '@/lib/types'

type ScopeTab = 'all' | 'mine' | 'participated'

function BrandIcon() {
  return (
    <span
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px]"
      style={{ backgroundColor: '#16A37F' }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none">
        <rect x="3.5" y="13" width="3.8" height="7.5" rx="1.4" fill="#FFFFFF" fillOpacity="0.82" />
        <rect x="10.1" y="4.5" width="3.8" height="16" rx="1.4" fill="#FFFFFF" />
        <rect x="16.7" y="9" width="3.8" height="11.5" rx="1.4" fill="#FFFFFF" fillOpacity="0.82" />
      </svg>
    </span>
  )
}

export function PollsWorkspacePage() {
  const { t } = useLocale()
  const { status: hostStatus } = useHost()

  const [scope, setScope] = useState<ScopeTab>('all')
  const [pollTypeFilter, setPollTypeFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false)

  const [polls, setPolls] = useState<Array<PollSummary>>([])
  const [counts, setCounts] = useState<PollCounts>({
    all: 0,
    open: 0,
    mine: 0,
    participated: 0,
  })
  const [templates, setTemplates] = useState<Array<PollTemplate>>([])
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loadingList, setLoadingList] = useState(false)

  // Detail subpage state
  const [activePollId, setActivePollId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null
    return new URLSearchParams(window.location.search).get('pollId')
  })
  const [activePoll, setActivePoll] = useState<PollDetail | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)

  // Drawers & Modals
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingPoll, setEditingPoll] = useState<PollDetail | null>(null)
  const [reuseDraft, setReuseDraft] = useState<PollPayload | null>(null)
  const [sharePoll, setSharePoll] = useState<PollDetail | null>(null)
  const [pushModalState, setPushModalState] = useState<{
    poll: PollDetail | null
    mode: 'invite' | 'result'
    initialNote: string
  }>({ poll: null, mode: 'invite', initialNote: '' })

  const fetchTemplates = useCallback(async () => {
    try {
      const res = await pollsApi.listTemplates()
      setTemplates(res.items || [])
    } catch {
      // ignore non-critical
    }
  }, [])

  const fetchList = useCallback(async () => {
    setLoadingList(true)
    try {
      const res = await pollsApi.listPolls({
        scope,
        pollType: pollTypeFilter,
        status: statusFilter,
        q: searchQuery,
      })
      setPolls(res.items || [])
      if (res.counts) setCounts(res.counts)
      setHasLoaded(true)
    } catch (e) {
      setHasLoaded(true)
      await showToast('error', (e as Error).message || '加载投票列表失败')
    } finally {
      setLoadingList(false)
    }
  }, [scope, pollTypeFilter, statusFilter, searchQuery])

  const fetchDetail = useCallback(async (id: string) => {
    setLoadingDetail(true)
    try {
      const res = await pollsApi.getPoll(id)
      setActivePoll(res.poll)
    } catch (e) {
      await showToast('error', (e as Error).message || '加载投票详情失败')
      setActivePollId(null)
      setActivePoll(null)
    } finally {
      setLoadingDetail(false)
    }
  }, [])

  useEffect(() => {
    if (hostStatus === 'loading') return
    void fetchList()
  }, [hostStatus, scope, pollTypeFilter, statusFilter, searchQuery])

  useEffect(() => {
    if (hostStatus === 'loading') return
    void fetchTemplates()
  }, [hostStatus, fetchTemplates])

  useEffect(() => {
    if (hostStatus === 'loading') return
    if (!activePollId) {
      setActivePoll(null)
      return
    }
    void fetchDetail(activePollId)
  }, [hostStatus, activePollId, fetchDetail])

  const closeDetail = useCallback(() => {
    setActivePollId(null)
    setActivePoll(null)
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      if (url.searchParams.has('pollId')) {
        url.searchParams.delete('pollId')
        window.history.replaceState({}, '', url.toString())
      }
    }
    void fetchList()
  }, [fetchList])

  useBackLayer(Boolean(activePollId), closeDetail, { escape: false })

  const creatorIds = useMemo(
    () => polls.map((p) => p.createdBy).filter((id) => id > 0),
    [polls],
  )
  const creatorMap = useHydratedUsers(creatorIds)

  const activeFilterCount =
    (pollTypeFilter !== 'all' ? 1 : 0) + (statusFilter !== 'all' ? 1 : 0)
  const hasAnyFilter = activeFilterCount > 0 || searchQuery.trim() !== ''

  const resetFilters = () => {
    setPollTypeFilter('all')
    setStatusFilter('all')
    setSearchQuery('')
  }

  const openCreateDrawer = () => {
    setEditingPoll(null)
    setReuseDraft(null)
    setEditorOpen(true)
  }

  const openEditDrawer = (poll: PollDetail) => {
    setReuseDraft(null)
    setEditingPoll(poll)
    setEditorOpen(true)
  }

  const handleReusePoll = async (poll: PollDetail) => {
    try {
      const res = await pollsApi.getReuseDraft(poll.id)
      setEditingPoll(null)
      setReuseDraft(res.draft)
      setEditorOpen(true)
      if (poll.pollType === 'schedule' || poll.deadlineAt) {
        await showToast('info', t('reusePollShifted'))
      }
    } catch (e) {
      await showToast('error', (e as Error).message || '复用失败')
    }
  }

  const handleSaveAsTemplate = async (poll: PollDetail) => {
    try {
      await pollsApi.createTemplateFromPoll(poll.id, poll.title)
      await showToast('success', t('toastTemplateSaved'))
      void fetchTemplates()
    } catch (e) {
      await showToast('error', (e as Error).message || '保存模板失败')
    }
  }

  const handleDeleteTemplate = async (tpl: PollTemplate) => {
    try {
      await pollsApi.deleteTemplate(tpl.id)
      await showToast('success', t('toastTemplateDeleted'))
      void fetchTemplates()
    } catch (e) {
      await showToast('error', (e as Error).message || '删除模板失败')
    }
  }

  const handleSavePoll = async (payload: PollPayload, editingId?: string) => {
    if (editingId) {
      const res = await pollsApi.updatePoll(editingId, payload)
      setActivePoll(res.poll)
      await showToast('success', t('toastUpdated'))
    } else {
      const res = await pollsApi.createPoll(payload)
      setActivePollId(res.poll.id)
      setActivePoll(res.poll)
      await showToast('success', t('toastCreated'))
    }
    void fetchList()
  }

  const handleVoteSubmit = async (payload: {
    selectedOptionIds?: Array<string>
    rankedOptionIds?: Array<string>
    scheduleChoices?: Record<string, ScheduleChoice>
    note?: string
  }) => {
    if (!activePoll) return
    const wasVoted = activePoll.hasVoted
    try {
      const res = await pollsApi.submitVote(activePoll.id, payload)
      setActivePoll(res.poll)
      await showToast('success', wasVoted ? t('toastVoteUpdated') : t('toastVoted'))
      void fetchList()
    } catch (e) {
      await showToast('error', (e as Error).message || '投票提交失败')
    }
  }

  const handleWithdrawVote = async () => {
    if (!activePoll) return
    try {
      const res = await pollsApi.withdrawVote(activePoll.id)
      setActivePoll(res.poll)
      await showToast('success', t('toastVoteWithdrawn'))
      void fetchList()
    } catch (e) {
      await showToast('error', (e as Error).message || '撤回选票失败')
    }
  }

  const handleConfirmSlot = async (optionId: string) => {
    if (!activePoll) return
    try {
      const res = await pollsApi.confirmSlot(activePoll.id, optionId)
      setActivePoll(res.poll)
      await showToast(
        'success',
        optionId ? t('toastSlotConfirmed') : t('toastSlotUnlocked'),
      )
      void fetchList()
    } catch (e) {
      await showToast('error', (e as Error).message || '操作失败')
    }
  }

  const handleAddOption = async (label: string) => {
    if (!activePoll) return
    try {
      const res = await pollsApi.addOption(activePoll.id, label)
      setActivePoll(res.poll)
      await showToast('success', t('toastOptionAdded'))
      void fetchList()
    } catch (e) {
      await showToast('error', (e as Error).message || '补充选项失败')
    }
  }

  const handleCloseOrReopen = async (poll: PollDetail) => {
    const isOpen = poll.status === 'open'
    const ok = await confirmAction({
      title: isOpen ? t('confirmCloseTitle') : t('confirmReopenTitle'),
      content: isOpen ? t('confirmCloseContent') : t('confirmReopenContent'),
      okType: isOpen ? 'warning' : 'primary',
    })
    if (!ok) return
    try {
      const res = isOpen
        ? await pollsApi.closePoll(poll.id)
        : await pollsApi.reopenPoll(poll.id)
      setActivePoll(res.poll)
      await showToast('success', isOpen ? t('toastClosed') : t('toastReopened'))
      void fetchList()
    } catch (e) {
      await showToast('error', (e as Error).message || '操作失败')
    }
  }

  const handleDeletePoll = async (poll: PollDetail) => {
    const ok = await confirmAction({
      title: t('confirmDeleteTitle'),
      content: t('confirmDeleteContent', { title: poll.title }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await pollsApi.deletePoll(poll.id)
      await showToast('success', t('toastDeleted'))
      setActivePollId(null)
      setActivePoll(null)
      void fetchList()
    } catch (e) {
      await showToast('error', (e as Error).message || '删除失败')
    }
  }

  const handleUpdateShare = async (
    pollId: string,
    payload: {
      publicEnabled: boolean
      publicMode: PublicMode
      regenerate?: boolean
    },
  ) => {
    try {
      const res = await pollsApi.updateShare(pollId, payload)
      setActivePoll(res.poll)
      setSharePoll(res.poll)
      await showToast(
        'success',
        payload.regenerate ? t('toastTokenRotated') : t('toastShareUpdated'),
      )
      void fetchList()
    } catch (e) {
      await showToast('error', (e as Error).message || '更新分享设置失败')
    }
  }

  const tabs: Array<{ key: ScopeTab; label: string; count: number }> = [
    { key: 'all', label: t('tabAll'), count: counts.all },
    { key: 'mine', label: t('tabMine'), count: counts.mine },
    { key: 'participated', label: t('tabParticipated'), count: counts.participated },
  ]

  const typeOptions = [
    { value: 'all', label: t('filterTypeAll') },
    { value: 'schedule', label: t('typeSchedule') },
    { value: 'single', label: t('typeSingle') },
    { value: 'multiple', label: t('typeMultiple') },
    { value: 'ranked', label: t('typeRanked') },
  ]

  const statusOptions = [
    { value: 'all', label: t('filterStatusAll') },
    { value: 'open', label: t('filterStatusOpen') },
    { value: 'closed', label: t('filterStatusClosed') },
  ]

  // ---- Detail Subpage View ----
  if (activePollId) {
    return (
      <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
        <header className="pl-header flex shrink-0 items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              type="button"
              onClick={closeDetail}
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] whitespace-nowrap pl-hover-fill"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
              <span>{t('backToList')}</span>
            </button>
            <h2
              className="min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--text)]"
              title={activePoll?.title || ''}
            >
              {activePoll?.title || t('appName')}
            </h2>
          </div>

          {activePoll ? (
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setPushModalState({
                    poll: activePoll,
                    mode: 'invite',
                    initialNote: '',
                  })
                }
                className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] whitespace-nowrap pl-hover-fill"
                title={t('pushToGroup')}
              >
                <MessageSquareShare className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">{t('pushToGroup')}</span>
              </button>

              <button
                type="button"
                onClick={() => setSharePoll(activePoll)}
                className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white whitespace-nowrap pl-hover-primary"
                title={t('share')}
              >
                <Share2 className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">{t('share')}</span>
              </button>

              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <button
                    type="button"
                    aria-label={t('moreActions')}
                    className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] pl-hover-fill hover:text-[var(--text)]"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    align="end"
                    sideOffset={4}
                    collisionPadding={overlayCollisionPadding()}
                    className="z-[90] min-w-48 max-w-60 rounded-xl bg-[var(--overlay)] p-1.5 text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
                    style={{ boxShadow: 'var(--overlay-shadow)' }}
                  >
                    <DropdownMenu.Item
                      onSelect={() => void handleReusePoll(activePoll)}
                      className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-xs font-medium outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)]"
                    >
                      <CopyPlus className="h-4 w-4 shrink-0 text-[var(--text-2)]" />
                      <span>{t('reusePoll')}</span>
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      onSelect={() => void handleSaveAsTemplate(activePoll)}
                      className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-xs font-medium outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)]"
                    >
                      <BookmarkPlus className="h-4 w-4 shrink-0 text-[var(--text-2)]" />
                      <span>{t('saveAsTemplate')}</span>
                    </DropdownMenu.Item>
                    {activePoll.stats.resultsVisible ? (
                      <DropdownMenu.Item
                        onSelect={() =>
                          setPushModalState({
                            poll: activePoll,
                            mode: 'result',
                            initialNote: '',
                          })
                        }
                        className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-xs font-medium outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)]"
                      >
                        <Megaphone className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                        <span>{t('announceToGroup')}</span>
                      </DropdownMenu.Item>
                    ) : null}

                    {activePoll.canManage ? (
                      <>
                        <DropdownMenu.Separator className="my-1 mx-2 h-px bg-[var(--separator)]" />
                        <DropdownMenu.Item
                          onSelect={() => openEditDrawer(activePoll)}
                          className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-xs font-medium outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)]"
                        >
                          <Edit3 className="h-4 w-4 shrink-0 text-[var(--text-2)]" />
                          <span>{t('edit')}</span>
                        </DropdownMenu.Item>
                        <DropdownMenu.Item
                          onSelect={() => void handleCloseOrReopen(activePoll)}
                          className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-xs font-medium outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)]"
                        >
                          {activePoll.status === 'open' ? (
                            <>
                              <Square className="h-4 w-4 shrink-0 text-[var(--warning-text)]" />
                              <span>{t('closeEarly')}</span>
                            </>
                          ) : (
                            <>
                              <Play className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                              <span>{t('reopen')}</span>
                            </>
                          )}
                        </DropdownMenu.Item>
                        <DropdownMenu.Separator className="my-1 mx-2 h-px bg-[var(--separator)]" />
                        <DropdownMenu.Item
                          onSelect={() => void handleDeletePoll(activePoll)}
                          className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-xs font-medium text-[var(--danger-text)] outline-none transition-colors data-[highlighted]:bg-[var(--danger-soft)]"
                        >
                          <Trash2 className="h-4 w-4 shrink-0" />
                          <span>{t('delete')}</span>
                        </DropdownMenu.Item>
                      </>
                    ) : null}
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            </div>
          ) : null}
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
          <div className="mx-auto max-w-4xl">
            {loadingDetail && !activePoll ? (
              <div className="space-y-3">
                <div className="h-48 animate-pulse rounded-2xl bg-[var(--block)]" />
                <div className="h-24 animate-pulse rounded-2xl bg-[var(--block)]" />
              </div>
            ) : activePoll ? (
              <PollDetailView
                poll={activePoll}
                onVoteSubmit={handleVoteSubmit}
                onWithdrawVote={handleWithdrawVote}
                onConfirmSlot={handleConfirmSlot}
                onAddOption={handleAddOption}
                onAnnounceResult={() =>
                  setPushModalState({
                    poll: activePoll,
                    mode: 'result',
                    initialNote: '',
                  })
                }
                onRemindInGroup={(prefillNote) =>
                  setPushModalState({
                    poll: activePoll,
                    mode: 'invite',
                    initialNote: prefillNote,
                  })
                }
              />
            ) : null}
          </div>
        </main>

        <PollEditorDrawer
          open={editorOpen}
          editingPoll={editingPoll}
          reuseDraft={reuseDraft}
          templates={templates}
          onOpenChange={setEditorOpen}
          onDeleteTemplate={handleDeleteTemplate}
          onSubmit={handleSavePoll}
        />
        <ShareModal
          poll={sharePoll}
          onClose={() => setSharePoll(null)}
          onUpdateShare={handleUpdateShare}
        />
        <GroupPushModal
          poll={pushModalState.poll}
          mode={pushModalState.mode}
          initialNote={pushModalState.initialNote}
          onClose={() =>
            setPushModalState((prev) => ({ ...prev, poll: null }))
          }
        />
      </div>
    )
  }

  // ---- Main Workspace List View ----
  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      <header className="pl-header flex shrink-0 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex items-center gap-2 shrink-0">
            <BrandIcon />
            <span className="text-[15px] font-semibold tracking-tight text-[var(--text)]">
              {t('appName')}
            </span>
          </div>

          <nav
            role="tablist"
            className="hidden md:inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none"
          >
            {tabs.map((tab) => {
              const active = scope === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setScope(tab.key)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  <span className="leading-none">{tab.label}</span>
                  <span
                    className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                      active
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--fill)] text-[var(--text-3)]'
                    }`}
                  >
                    <span>{tab.count}</span>
                  </span>
                </button>
              )
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => void fetchList()}
            aria-label={t('refresh')}
            className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] pl-hover-fill hover:text-[var(--text)]"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`}
            />
          </button>
          <button
            type="button"
            onClick={openCreateDrawer}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-semibold text-white whitespace-nowrap pl-hover-primary select-none"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">{t('newPoll')}</span>
            <span className="sm:hidden">{t('newPollShort')}</span>
          </button>
        </div>
      </header>

      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <nav
          role="tablist"
          className="grid grid-cols-3 rounded-[12px] bg-[var(--fill)] p-0.5 select-none"
        >
          {tabs.map((tab) => {
            const active = scope === tab.key
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setScope(tab.key)}
                className={`inline-flex h-[28px] items-center justify-center gap-1 rounded-[10px] px-2 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                <span className="truncate leading-none">{tab.label}</span>
                <span
                  className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                    active
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--fill)] text-[var(--text-3)]'
                  }`}
                >
                  <span>{tab.count}</span>
                </span>
              </button>
            )
          })}
        </nav>
      </div>

      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        <div className="mb-4 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1 md:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="pl-input with-icon pr-8"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-[var(--text-3)] pl-hover-fill"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>

            <button
              type="button"
              onClick={() => setMobileFilterOpen((v) => !v)}
              className={`inline-flex h-10 pointer-coarse:h-10 md:hidden shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                activeFilterCount > 0 || mobileFilterOpen
                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                  : 'bg-[var(--block)] text-[var(--text-2)]'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
              <span>{t('filterToggle')}</span>
              {activeFilterCount > 0 ? (
                <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--brand)] px-1 text-[11px] font-semibold leading-none text-white tabular-nums">
                  <span>{activeFilterCount}</span>
                </span>
              ) : null}
            </button>

            <div className="hidden md:flex items-center gap-2">
              <AppSelect
                variant="pill"
                value={pollTypeFilter}
                onValueChange={setPollTypeFilter}
                options={typeOptions}
              />
              <AppSelect
                variant="pill"
                value={statusFilter}
                onValueChange={setStatusFilter}
                options={statusOptions}
              />
              {hasAnyFilter ? (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex h-8 shrink-0 items-center rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] whitespace-nowrap pl-hover-fill hover:text-[var(--text)]"
                >
                  {t('filterReset')}
                </button>
              ) : null}
            </div>
          </div>

          {mobileFilterOpen ? (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--block)] p-3 md:hidden">
              <div className="min-w-[130px] flex-1">
                <AppSelect
                  value={pollTypeFilter}
                  onValueChange={(v) => {
                    setPollTypeFilter(v)
                    setMobileFilterOpen(false)
                  }}
                  options={typeOptions}
                />
              </div>
              <div className="min-w-[120px] flex-1">
                <AppSelect
                  value={statusFilter}
                  onValueChange={(v) => {
                    setStatusFilter(v)
                    setMobileFilterOpen(false)
                  }}
                  options={statusOptions}
                />
              </div>
              {hasAnyFilter ? (
                <button
                  type="button"
                  onClick={() => {
                    resetFilters()
                    setMobileFilterOpen(false)
                  }}
                  className="inline-flex h-10 items-center rounded-[10px] bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)]"
                >
                  {t('filterReset')}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        {!hasLoaded ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {[1, 2, 3].map((k) => (
              <div
                key={k}
                className="h-44 animate-pulse rounded-2xl bg-[var(--block)]"
              />
            ))}
          </div>
        ) : polls.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
              {hasAnyFilter ? (
                <CheckCircle2 className="h-6 w-6" />
              ) : (
                <CalendarClock className="h-6 w-6" />
              )}
            </span>
            <h3 className="mt-3.5 text-[15px] font-semibold text-[var(--text)]">
              {hasAnyFilter ? t('emptyFilteredTitle') : t('emptyTitle')}
            </h3>
            <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[var(--text-2)]">
              {hasAnyFilter ? t('emptyFilteredDesc') : t('emptyDesc')}
            </p>
            <div className="mt-4 flex items-center gap-2">
              {hasAnyFilter ? (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex h-9 items-center rounded-xl bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] pl-hover-fill"
                >
                  {t('filterReset')}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={openCreateDrawer}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--brand)] px-4 text-xs font-semibold text-white pl-hover-primary"
                >
                  <Plus className="h-4 w-4" />
                  <span>{t('newPoll')}</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {polls.map((poll) => (
              <PollCard
                key={poll.id}
                poll={poll}
                creatorProfile={creatorMap.get(poll.createdBy)}
                onSelect={(p) => setActivePollId(p.id)}
              />
            ))}
          </div>
        )}
      </main>

      <PollEditorDrawer
        open={editorOpen}
        editingPoll={editingPoll}
        reuseDraft={reuseDraft}
        templates={templates}
        onOpenChange={setEditorOpen}
        onDeleteTemplate={handleDeleteTemplate}
        onSubmit={handleSavePoll}
      />
      <ShareModal
        poll={sharePoll}
        onClose={() => setSharePoll(null)}
        onUpdateShare={handleUpdateShare}
      />
      <GroupPushModal
        poll={pushModalState.poll}
        mode={pushModalState.mode}
        initialNote={pushModalState.initialNote}
        onClose={() => setPushModalState((prev) => ({ ...prev, poll: null }))}
      />
    </div>
  )
}
