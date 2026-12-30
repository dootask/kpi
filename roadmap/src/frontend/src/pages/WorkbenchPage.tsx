import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  Bell,
  Check,
  ChevronUp,
  Download,
  Filter,
  Flag,
  Layers,
  MessageSquare,
  Minus,
  Pencil,
  Pin,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  BrandMark,
  CategoryBadge,
  ChangelogCategoryBadge,
  CountBadge,
  CustomerTierBadge,
  PriorityBadge,
  RiceScoreBadge,
  SpaceDotBadge,
  StatusBadge,
  UserAvatar,
} from '@/components/Badges'
import { ChangelogFormDrawer } from '@/components/ChangelogFormDrawer'
import { FeedbackDetailDrawer } from '@/components/FeedbackDetailDrawer'
import { FeedbackFormDrawer } from '@/components/FeedbackFormDrawer'
import { PriorityMatrixView } from '@/components/PriorityMatrixView'
import { SharePortalModal } from '@/components/SharePortalModal'
import { SpaceManagerDrawer } from '@/components/SpaceManagerDrawer'
import { roadmapApi } from '@/lib/api'
import { confirmAction, showToast, useHost } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  AuthMeUser,
  BoardDTO,
  ChangelogDTO,
  DialogLiteDTO,
  FeedbackItemDTO,
  FeedbackStatus,
  KpiSummaryDTO,
  ProjectLiteDTO,
} from '@/lib/types'

type MainTab = 'feedback' | 'matrix' | 'roadmap' | 'changelog'

export function WorkbenchPage() {
  const { locale, t } = useLocale()
  const host = useHost()

  const [activeTab, setActiveTab] = useState<MainTab>('feedback')
  const [me, setMe] = useState<AuthMeUser | null>(null)
  const [boards, setBoards] = useState<Array<BoardDTO>>([])
  const [activeBoardId, setActiveBoardId] = useState<string>('all')
  const [kpi, setKpi] = useState<KpiSummaryDTO>({
    total: 0,
    underReview: 0,
    planned: 0,
    inProgress: 0,
    shipped: 0,
    declined: 0,
    totalVotes: 0,
    changelogCount: 0,
  })
  const [items, setItems] = useState<Array<FeedbackItemDTO>>([])
  const [allItems, setAllItems] = useState<Array<FeedbackItemDTO>>([])
  const [milestones, setMilestones] = useState<Array<string>>([])
  const [changelogs, setChangelogs] = useState<Array<ChangelogDTO>>([])
  const [projects, setProjects] = useState<Array<ProjectLiteDTO>>([])
  const [dialogs, setDialogs] = useState<Array<DialogLiteDTO>>([])

  const [hasLoaded, setHasLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isPublicFallback, setIsPublicFallback] = useState(false)
  const [exportingCsv, setExportingCsv] = useState(false)

  // Filters
  const [searchText, setSearchText] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [priorityFilter, setPriorityFilter] = useState('all')
  const [customerTierFilter, setCustomerTierFilter] = useState('all')
  const [milestoneFilter, setMilestoneFilter] = useState('all')
  const [sortBy, setSortBy] = useState('votes')
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false)

  // Batch selection (admin)
  const [selectedIds, setSelectedIds] = useState<Array<string>>([])
  const [batchStatus, setBatchStatus] = useState('')

  // Drawers & Modals
  const [formOpen, setFormOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<FeedbackItemDTO | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailItemId, setDetailItemId] = useState<string | null>(null)
  const [detailInitialItem, setDetailInitialItem] =
    useState<FeedbackItemDTO | null>(null)
  const [changelogFormOpen, setChangelogFormOpen] = useState(false)
  const [editingChangelog, setEditingChangelog] = useState<ChangelogDTO | null>(
    null,
  )
  const [spaceDrawerOpen, setSpaceDrawerOpen] = useState(false)
  const [spaceDrawerMode, setSpaceDrawerMode] = useState<'edit' | 'create'>(
    'edit',
  )
  const [spaceDrawerBoardId, setSpaceDrawerBoardId] = useState<string | null>(
    null,
  )
  const [shareOpen, setShareOpen] = useState(false)

  const deepLinkHandledRef = useRef(false)
  const fetchSeqRef = useRef(0)
  const metaLoadedRef = useRef(false)
  const isAdmin = Boolean(me?.isAdmin)

  const activeBoards = useMemo(
    () => boards.filter((b) => !b.archived),
    [boards],
  )

  const currentBoard = useMemo(() => {
    if (activeBoardId === 'all') return activeBoards[0] ?? boards[0] ?? null
    return boards.find((b) => b.id === activeBoardId) ?? activeBoards[0] ?? null
  }, [activeBoardId, activeBoards, boards])

  const totalAcrossSpaces = useMemo(
    () => activeBoards.reduce((sum, b) => sum + (b.itemCount || 0), 0),
    [activeBoards],
  )

  const activeFilterCount = useMemo(() => {
    let n = 0
    if (statusFilter !== 'all') n += 1
    if (categoryFilter !== 'all') n += 1
    if (priorityFilter !== 'all') n += 1
    if (customerTierFilter !== 'all') n += 1
    if (milestoneFilter !== 'all') n += 1
    return n
  }, [
    statusFilter,
    categoryFilter,
    priorityFilter,
    customerTierFilter,
    milestoneFilter,
  ])

  const hasAnyFilter = activeFilterCount > 0 || searchText.trim() !== ''

  const resetFilters = () => {
    setSearchText('')
    setStatusFilter('all')
    setCategoryFilter('all')
    setPriorityFilter('all')
    setCustomerTierFilter('all')
    setMilestoneFilter('all')
    setSortBy('votes')
  }

  const refreshMeta = useCallback(async () => {
    if (host.status === 'loading') return
    try {
      const meRes = await roadmapApi.getMe()
      setMe(meRes.user)
      setBoards(meRes.boards?.length ? meRes.boards : [meRes.board])
      setIsPublicFallback(false)
      metaLoadedRef.current = true
      // Load workspace projects & group dialogs asynchronously without blocking list rendering
      void Promise.all([
        roadmapApi.listProjects().catch(() => ({ projects: [] })),
        roadmapApi.listDialogs().catch(() => ({ dialogs: [] })),
      ]).then(([projRes, dlgRes]) => {
        setProjects(projRes.projects)
        setDialogs(dlgRes.dialogs)
      })
    } catch {
      // handled in fetchAll fallback
    }
  }, [host.status])

  useEffect(() => {
    void refreshMeta()
  }, [refreshMeta])

  const fetchAll = useCallback(async () => {
    if (host.status === 'loading') return
    const seq = ++fetchSeqRef.current
    try {
      setLoadError(null)
      const boardParam = activeBoardId === 'all' ? undefined : activeBoardId

      if (!metaLoadedRef.current) {
        const meRes = await roadmapApi.getMe()
        if (seq !== fetchSeqRef.current) return
        setMe(meRes.user)
        setBoards(meRes.boards?.length ? meRes.boards : [meRes.board])
        setIsPublicFallback(false)
        metaLoadedRef.current = true
      }

      const [filteredRes, allRes, clRes, boardsRes] = await Promise.all([
        roadmapApi.listItems({
          boardId: boardParam,
          status: statusFilter,
          category: categoryFilter,
          priority: priorityFilter,
          customerTier: customerTierFilter,
          milestone: milestoneFilter,
          q: searchText,
          sort: sortBy,
        }),
        roadmapApi.listItems({ boardId: boardParam, sort: 'votes' }),
        roadmapApi.listChangelogs(boardParam),
        roadmapApi.listBoards(true),
      ])
      if (seq !== fetchSeqRef.current) return
      setItems(filteredRes.items)
      setKpi(filteredRes.kpi)
      setMilestones(filteredRes.milestones)
      setAllItems(allRes.items)
      setChangelogs(clRes.changelogs)
      if (boardsRes.boards?.length) {
        setBoards(boardsRes.boards)
      }
      setHasLoaded(true)
    } catch {
      if (seq !== fetchSeqRef.current) return
      try {
        const pub = await roadmapApi.getPublicPortal('public', {
          status: statusFilter,
          category: categoryFilter,
          q: searchText,
          sort: sortBy,
        })
        if (seq !== fetchSeqRef.current) return
        setBoards([pub.board])
        setItems(pub.items)
        setAllItems(pub.items)
        setChangelogs(pub.changelogs)
        setKpi(pub.kpi)
        setIsPublicFallback(true)
        setHasLoaded(true)
      } catch (err) {
        if (seq !== fetchSeqRef.current) return
        setLoadError(err instanceof Error ? err.message : t('loadFailed'))
        setHasLoaded(true)
      }
    }
  }, [
    host.status,
    activeBoardId,
    statusFilter,
    categoryFilter,
    priorityFilter,
    customerTierFilter,
    milestoneFilter,
    searchText,
    sortBy,
    t,
  ])

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchAll()
    }, 60)
    return () => clearTimeout(timer)
  }, [fetchAll])

  // Clear batch selection when space changes
  useEffect(() => {
    setSelectedIds([])
  }, [activeBoardId])

  // Handle deep-link ?item_id= / ?itemId= / ?changelog_id= / ?board_id= / ?tab= once loaded, then clean query params
  useEffect(() => {
    if (!hasLoaded || deepLinkHandledRef.current || typeof window === 'undefined') {
      return
    }
    const url = new URL(window.location.href)
    const itemId =
      (url.searchParams.get('item_id') ?? url.searchParams.get('itemId'))?.trim() ??
      ''
    const changelogId =
      (
        url.searchParams.get('changelog_id') ??
        url.searchParams.get('changelogId')
      )?.trim() ?? ''
    const boardId =
      (url.searchParams.get('board_id') ?? url.searchParams.get('boardId'))?.trim() ??
      ''
    const tabParam = url.searchParams.get('tab')?.trim() ?? ''
    if (!itemId && !changelogId && !boardId && !tabParam) return

    deepLinkHandledRef.current = true
    if (boardId && boards.some((b) => b.id === boardId)) {
      setActiveBoardId(boardId)
    }
    if (
      tabParam === 'feedback' ||
      tabParam === 'matrix' ||
      tabParam === 'roadmap' ||
      tabParam === 'changelog'
    ) {
      setActiveTab(tabParam)
    }
    if (itemId) {
      const found = allItems.find((x) => x.id === itemId) ?? null
      setDetailItemId(itemId)
      setDetailInitialItem(found)
      setDetailOpen(true)
    } else if (changelogId) {
      setActiveTab('changelog')
      window.requestAnimationFrame(() => {
        const el = document.querySelector(
          `[data-changelog-id="${CSS.escape(changelogId)}"]`,
        )
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      })
    }
    url.searchParams.delete('item_id')
    url.searchParams.delete('itemId')
    url.searchParams.delete('changelog_id')
    url.searchParams.delete('changelogId')
    url.searchParams.delete('board_id')
    url.searchParams.delete('boardId')
    url.searchParams.delete('tab')
    window.history.replaceState({}, '', url.pathname + url.search + url.hash)
  }, [hasLoaded, allItems, boards])

  const openCreateFeedback = () => {
    setEditingItem(null)
    setFormOpen(true)
  }

  const openDetail = (item: FeedbackItemDTO) => {
    setDetailItemId(item.id)
    setDetailInitialItem(item)
    setDetailOpen(true)
  }

  const openSpaceSettings = (boardId?: string, mode: 'edit' | 'create' = 'edit') => {
    setSpaceDrawerMode(mode)
    setSpaceDrawerBoardId(
      boardId ?? (activeBoardId === 'all' ? activeBoards[0]?.id ?? null : activeBoardId),
    )
    setSpaceDrawerOpen(true)
  }

  const handleExportCsv = async () => {
    if (exportingCsv) return
    setExportingCsv(true)
    try {
      const { blob, filename } = await roadmapApi.exportItemsCsv({
        boardId: activeBoardId === 'all' ? undefined : activeBoardId,
        status: statusFilter,
        category: categoryFilter,
        priority: priorityFilter,
        customerTier: customerTierFilter,
        milestone: milestoneFilter,
        q: searchText,
        sort: sortBy,
        lang: locale,
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      await showToast('success', t('exportCsvSuccess'))
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    } finally {
      setExportingCsv(false)
    }
  }

  const handleToggleVote = async (
    e: React.MouseEvent,
    item: FeedbackItemDTO,
  ) => {
    e.stopPropagation()
    try {
      const res = isPublicFallback
        ? await roadmapApi.togglePublicVote(item.id)
        : await roadmapApi.toggleVote(item.id)
      const patch = (arr: Array<FeedbackItemDTO>) =>
        arr.map((it) =>
          it.id === item.id
            ? { ...it, votedByMe: res.voted, voteCount: res.voteCount }
            : it,
        )
      setItems(patch)
      setAllItems(patch)
      setKpi((prev) => ({
        ...prev,
        totalVotes: Math.max(0, prev.totalVotes + (res.voted ? 1 : -1)),
      }))
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    }
  }

  const handleQuickAdvanceStatus = async (
    e: React.MouseEvent,
    item: FeedbackItemDTO,
    nextStatus: FeedbackStatus,
  ) => {
    e.stopPropagation()
    if (!isAdmin) return
    try {
      const res = await roadmapApi.updateItem(item.id, { status: nextStatus })
      await showToast(
        'success',
        res.notified || res.notifiedCount > 0
          ? t('shippedNotified')
          : t('statusUpdated'),
      )
      void fetchAll()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    }
  }

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  const allSelected =
    items.length > 0 && items.every((it) => selectedIds.includes(it.id))
  const someSelected = selectedIds.length > 0 && !allSelected

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds([])
    } else {
      setSelectedIds(items.map((it) => it.id))
    }
  }

  const handleBatchStatusApply = async (nextStatus: string) => {
    if (!nextStatus || selectedIds.length === 0) return
    try {
      const res = await roadmapApi.batchItems({
        ids: selectedIds,
        action: 'update',
        status: nextStatus,
      })
      setSelectedIds([])
      setBatchStatus('')
      await showToast(
        'success',
        res.notifiedCount > 0 ? t('shippedNotified') : t('batchDone'),
      )
      void fetchAll()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    }
  }

  const handleBatchDelete = async () => {
    if (selectedIds.length === 0) return
    const ok = await confirmAction({
      title: t('batchDeleteConfirmTitle'),
      content: `${t('batchDeleteConfirmDesc')} (${selectedIds.length})`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await roadmapApi.batchItems({
        ids: selectedIds,
        action: 'delete',
      })
      setSelectedIds([])
      await showToast('success', t('batchDone'))
      void fetchAll()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    }
  }

  const handleDeleteChangelog = async (entry: ChangelogDTO) => {
    const ok = await confirmAction({
      title: t('deleteChangelogTitle'),
      content: t('deleteChangelogDesc'),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await roadmapApi.deleteChangelog(entry.id)
      await showToast('success', t('changelogDeleted'))
      void fetchAll()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    }
  }

  const roadmapColumns = useMemo(
    () => [
      {
        key: 'planned' as const,
        label: t('statusPlanned'),
        dot: 'bg-[var(--violet)]',
        tone: 'muted' as const,
        nextStatus: 'in_progress' as FeedbackStatus,
        items: allItems.filter((it) => it.status === 'planned'),
      },
      {
        key: 'in_progress' as const,
        label: t('statusInProgress'),
        dot: 'bg-[var(--info)]',
        tone: 'info' as const,
        nextStatus: 'shipped' as FeedbackStatus,
        items: allItems.filter((it) => it.status === 'in_progress'),
      },
      {
        key: 'shipped' as const,
        label: t('statusShipped'),
        dot: 'bg-[var(--brand)]',
        tone: 'brand' as const,
        nextStatus: null as FeedbackStatus | null,
        items: allItems.filter((it) => it.status === 'shipped'),
      },
    ],
    [allItems, t],
  )

  const shippedItems = useMemo(
    () => allItems.filter((it) => it.status === 'shipped'),
    [allItems],
  )

  const showSpaceBadge = activeBoardId === 'all' && activeBoards.length > 1

  const tabs: Array<{ key: MainTab; label: string; count?: number }> = [
    { key: 'feedback', label: t('tabFeedback'), count: kpi.total },
    { key: 'matrix', label: t('tabMatrix') },
    {
      key: 'roadmap',
      label: t('tabRoadmap'),
      count: kpi.planned + kpi.inProgress + kpi.shipped,
    },
    { key: 'changelog', label: t('tabChangelog'), count: kpi.changelogCount },
  ]

  const selectedSingleBoard =
    activeBoardId !== 'all'
      ? activeBoards.find((b) => b.id === activeBoardId) ?? null
      : null

  return (
    <div className="flex min-h-[100dvh] flex-col bg-transparent text-[var(--text)]">
      {/* 透明沉浸式顶栏 */}
      <header className="rm-header shrink-0">
        <div className="flex h-[var(--capsule-height,30px)] min-w-0 items-center gap-2.5 md:gap-4">
          <div className="flex min-w-0 items-center gap-2">
            <BrandMark size={28} />
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
              {t('appTitle')}
            </h1>
          </div>

          {/* 桌面一级分段 Tabs（同心圆角 12px/10px，外高 32px） */}
          <nav
            role="tablist"
            className="hidden h-[32px] items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
          >
            {tabs.map((tab) => {
              const active = activeTab === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.key)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-2.5 lg:px-3 text-xs font-medium whitespace-nowrap transition-colors select-none ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  <span className="leading-none">{tab.label}</span>
                  {typeof tab.count === 'number' && hasLoaded ? (
                    <CountBadge
                      count={tab.count}
                      tone={active ? 'brand' : 'muted'}
                    />
                  ) : null}
                </button>
              )
            })}
          </nav>
        </div>

        {/* 右侧操作区（严格对齐胶囊高度 30px） */}
        <div className="flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] sm:w-auto shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--fill-button)] sm:px-3 text-xs font-medium text-[var(--text)] whitespace-nowrap transition-colors rm-hover-button"
            title={t('sharePortal')}
            aria-label={t('sharePortal')}
          >
            <Share2 className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden lg:inline leading-none">
              {t('sharePortal')}
            </span>
          </button>

          {isAdmin ? (
            <button
              type="button"
              onClick={() => openSpaceSettings()}
              className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] shrink-0 items-center justify-center rounded-full bg-[var(--fill-button)] text-[var(--text-2)] transition-colors rm-hover-button hover:text-[var(--text)]"
              title={t('portalSettings')}
              aria-label={t('portalSettings')}
            >
              <Settings className="h-3.5 w-3.5 shrink-0" />
            </button>
          ) : null}

          {activeTab === 'changelog' && isAdmin ? (
            <button
              type="button"
              onClick={() => {
                setEditingChangelog(null)
                setChangelogFormOpen(true)
              }}
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white whitespace-nowrap transition-colors rm-hover-primary"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none md:hidden">{t('newChangelog')}</span>
              <span className="hidden leading-none md:inline">
                {t('newChangelogFull')}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={openCreateFeedback}
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white whitespace-nowrap transition-colors rm-hover-primary"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none md:hidden">{t('newFeedback')}</span>
              <span className="hidden leading-none md:inline">
                {t('newFeedbackFull')}
              </span>
            </button>
          )}
        </div>
      </header>

      {/* 移动端独立一级 Tab 条（pt-0 pb-3，零叠加边距） */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div
          role="tablist"
          className="grid grid-cols-4 rounded-[12px] bg-[var(--fill)] p-0.5"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.key
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex h-[28px] items-center justify-center rounded-[10px] px-1.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                <span className="truncate leading-none">{tab.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* 主工作区：全宽流式布局，桌面 pt-4 (16px)，移动 pt-0 */}
      <main className="min-h-0 flex-1 px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {/* 多产品空间切换条（紧贴 main 顶，确保桌面 firstContent.top - header.bottom === 16px） */}
        {activeBoards.length > 0 ? (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setActiveBoardId('all')}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors select-none ${
                  activeBoardId === 'all'
                    ? 'bg-[var(--block)] text-[var(--text)] shadow-[var(--segment-shadow)] ring-1 ring-inset ring-[var(--brand)]'
                    : 'bg-[var(--fill)] text-[var(--text-2)] rm-hover-fill hover:text-[var(--text)]'
                }`}
              >
                <Layers className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                <span className="leading-none">{t('allSpaces')}</span>
                <CountBadge
                  count={totalAcrossSpaces}
                  tone={activeBoardId === 'all' ? 'brand' : 'muted'}
                />
              </button>

              {activeBoards.map((b) => {
                const active = activeBoardId === b.id
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setActiveBoardId(b.id)}
                    className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors select-none ${
                      active
                        ? 'bg-[var(--block)] text-[var(--text)] shadow-[var(--segment-shadow)] ring-1 ring-inset ring-[var(--brand)]'
                        : 'bg-[var(--fill)] text-[var(--text-2)] rm-hover-fill hover:text-[var(--text)]'
                    }`}
                  >
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: b.accentColor || '#2E9E7F' }}
                    />
                    <span className="max-w-[160px] truncate leading-none">
                      {b.name}
                    </span>
                    <CountBadge
                      count={b.itemCount || 0}
                      tone={active ? 'brand' : 'muted'}
                    />
                  </button>
                )
              })}
            </div>

            <div className="hidden shrink-0 items-center gap-2 sm:flex">
              {selectedSingleBoard?.notifyDialogId ? (
                <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--info-soft)] px-2.5 text-[11px] font-medium text-[var(--info-text)] whitespace-nowrap">
                  <Bell className="h-3 w-3 shrink-0" />
                  <span className="max-w-[140px] truncate">
                    {selectedSingleBoard.notifyDialogName ||
                      `#${selectedSingleBoard.notifyDialogId}`}
                  </span>
                </span>
              ) : null}
              {isAdmin ? (
                <button
                  type="button"
                  onClick={() => openSpaceSettings(undefined, 'create')}
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] whitespace-nowrap rm-hover-fill hover:text-[var(--text)]"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('spaceNew')}</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {isPublicFallback ? (
          <div className="mb-3 rounded-xl bg-[var(--info-soft)] px-3.5 py-2 text-xs text-[var(--info-text)]">
            {t('standaloneHint')}
          </div>
        ) : null}

        {loadError && !hasLoaded ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] p-10 text-center">
            <p className="text-sm text-[var(--text-2)]">{loadError}</p>
            <button
              type="button"
              onClick={() => void fetchAll()}
              className="mt-3 inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white rm-hover-primary"
            >
              {t('retry')}
            </button>
          </div>
        ) : null}

        {/* === TAB 1: 反馈池 === */}
        {activeTab === 'feedback' ? (
          <div className="space-y-4">
            {/* KPI 概览卡片 */}
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
              {[
                {
                  label: t('kpiTotal'),
                  value: kpi.total,
                  sub: `${kpi.totalVotes} ${t('votesUnit')}`,
                  filter: 'all',
                  accent: 'text-[var(--text)]',
                },
                {
                  label: t('kpiUnderReview'),
                  value: kpi.underReview,
                  sub: t('statusUnderReview'),
                  filter: 'under_review',
                  accent: 'text-[var(--warning-text)]',
                },
                {
                  label: t('kpiInProgress'),
                  value: kpi.inProgress,
                  sub: `${t('statusPlanned')} ${kpi.planned}`,
                  filter: 'in_progress',
                  accent: 'text-[var(--info-text)]',
                },
                {
                  label: t('kpiShipped'),
                  value: kpi.shipped,
                  sub: `${kpi.changelogCount} ${t('tabChangelog')}`,
                  filter: 'shipped',
                  accent: 'text-[var(--primary-text)]',
                },
              ].map((card) => {
                const isSelected =
                  statusFilter === card.filter && card.filter !== 'all'
                return (
                  <button
                    key={card.label}
                    type="button"
                    onClick={() =>
                      setStatusFilter(
                        statusFilter === card.filter ? 'all' : card.filter,
                      )
                    }
                    className={`rm-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 md:p-4 text-left ${
                      isSelected ? 'ring-1 ring-[var(--brand)]' : ''
                    }`}
                  >
                    <span className="text-xs font-medium text-[var(--text-2)]">
                      {card.label}
                    </span>
                    <div className="mt-2 flex items-baseline justify-between gap-2">
                      <span
                        className={`text-2xl font-bold leading-none tabular-nums ${card.accent}`}
                      >
                        {card.value}
                      </span>
                      <span className="truncate text-[11px] text-[var(--text-3)] tabular-nums">
                        {card.sub}
                      </span>
                    </div>
                  </button>
                )
              })}
            </div>

            {/* 搜索与筛选工具栏 */}
            <div className="space-y-2.5">
              <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                {/* 搜索框：窄屏独占首行 */}
                <div className="flex items-center gap-2 md:min-w-[240px] md:max-w-sm md:flex-1">
                  <div className="flex h-10 md:h-8 min-w-0 flex-1 items-center gap-2 rounded-full bg-[var(--block)] px-3 transition-colors border-[1.5px] border-transparent focus-within:border-[var(--input-border-focus)]">
                    <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                    <input
                      type="text"
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      placeholder={t('searchPlaceholder')}
                      className="min-w-0 flex-1 bg-transparent text-[16px] md:text-xs text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none"
                    />
                  </div>
                  {/* 移动端次级筛选按钮 */}
                  <button
                    type="button"
                    onClick={() => setMobileFilterOpen((v) => !v)}
                    className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap md:hidden ${
                      activeFilterCount > 0
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--block)] text-[var(--text-2)]'
                    }`}
                  >
                    <Filter className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('filter')}</span>
                    {activeFilterCount > 0 ? (
                      <CountBadge count={activeFilterCount} tone="brand" />
                    ) : null}
                  </button>
                </div>

                {/* 桌面端平铺筛选胶囊 + CSV 导出 */}
                <div className="hidden flex-wrap items-center gap-2 md:flex">
                  <AppSelect
                    variant="pill"
                    value={statusFilter}
                    onValueChange={setStatusFilter}
                    className="max-w-[150px]"
                    options={[
                      { value: 'all', label: t('allStatus') },
                      { value: 'under_review', label: t('statusUnderReview') },
                      { value: 'planned', label: t('statusPlanned') },
                      { value: 'in_progress', label: t('statusInProgress') },
                      { value: 'shipped', label: t('statusShipped') },
                      { value: 'declined', label: t('statusDeclined') },
                    ]}
                  />
                  <AppSelect
                    variant="pill"
                    value={categoryFilter}
                    onValueChange={setCategoryFilter}
                    className="max-w-[150px]"
                    options={[
                      { value: 'all', label: t('allCategory') },
                      { value: 'feature', label: t('catFeature') },
                      { value: 'improvement', label: t('catImprovement') },
                      { value: 'bug', label: t('catBug') },
                      { value: 'integration', label: t('catIntegration') },
                      { value: 'ux', label: t('catUx') },
                    ]}
                  />
                  <AppSelect
                    variant="pill"
                    value={customerTierFilter}
                    onValueChange={setCustomerTierFilter}
                    className="max-w-[155px]"
                    options={[
                      { value: 'all', label: t('allCustomerTier') },
                      { value: 'strategic', label: t('tierStrategic') },
                      { value: 'core', label: t('tierCore') },
                      { value: 'standard', label: t('tierStandard') },
                    ]}
                  />
                  {milestones.length > 0 ? (
                    <AppSelect
                      variant="pill"
                      value={milestoneFilter}
                      onValueChange={setMilestoneFilter}
                      className="max-w-[150px]"
                      options={[
                        { value: 'all', label: t('allMilestone') },
                        ...milestones.map((m) => ({ value: m, label: m })),
                      ]}
                    />
                  ) : null}
                  <AppSelect
                    variant="pill"
                    value={sortBy}
                    onValueChange={setSortBy}
                    active={false}
                    className="max-w-[155px]"
                    options={[
                      { value: 'votes', label: t('sortVotes') },
                      { value: 'rice', label: t('sortRice') },
                      { value: 'newest', label: t('sortNewest') },
                      { value: 'updated', label: t('sortUpdated') },
                    ]}
                  />
                  {!isPublicFallback ? (
                    <button
                      type="button"
                      disabled={exportingCsv}
                      onClick={() => void handleExportCsv()}
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] whitespace-nowrap rm-hover-fill hover:text-[var(--text)] disabled:opacity-50"
                      title={t('exportCsv')}
                    >
                      <Download className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('exportCsv')}</span>
                    </button>
                  ) : null}
                  {hasAnyFilter ? (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text-2)] whitespace-nowrap rm-hover-button hover:text-[var(--text)]"
                    >
                      <RotateCcw className="h-3 w-3 shrink-0" />
                      <span>{t('resetFilters')}</span>
                    </button>
                  ) : null}
                </div>
              </div>

              {/* 移动端折叠筛选面板 */}
              {mobileFilterOpen ? (
                <div className="grid grid-cols-2 gap-2 rounded-2xl bg-[var(--block)] p-3 md:hidden">
                  <AppSelect
                    value={statusFilter}
                    onValueChange={(v) => {
                      setStatusFilter(v)
                      setMobileFilterOpen(false)
                    }}
                    options={[
                      { value: 'all', label: t('allStatus') },
                      { value: 'under_review', label: t('statusUnderReview') },
                      { value: 'planned', label: t('statusPlanned') },
                      { value: 'in_progress', label: t('statusInProgress') },
                      { value: 'shipped', label: t('statusShipped') },
                      { value: 'declined', label: t('statusDeclined') },
                    ]}
                  />
                  <AppSelect
                    value={categoryFilter}
                    onValueChange={(v) => {
                      setCategoryFilter(v)
                      setMobileFilterOpen(false)
                    }}
                    options={[
                      { value: 'all', label: t('allCategory') },
                      { value: 'feature', label: t('catFeature') },
                      { value: 'improvement', label: t('catImprovement') },
                      { value: 'bug', label: t('catBug') },
                      { value: 'integration', label: t('catIntegration') },
                      { value: 'ux', label: t('catUx') },
                    ]}
                  />
                  <AppSelect
                    value={customerTierFilter}
                    onValueChange={(v) => {
                      setCustomerTierFilter(v)
                      setMobileFilterOpen(false)
                    }}
                    options={[
                      { value: 'all', label: t('allCustomerTier') },
                      { value: 'strategic', label: t('tierStrategic') },
                      { value: 'core', label: t('tierCore') },
                      { value: 'standard', label: t('tierStandard') },
                    ]}
                  />
                  <AppSelect
                    value={sortBy}
                    onValueChange={(v) => {
                      setSortBy(v)
                      setMobileFilterOpen(false)
                    }}
                    options={[
                      { value: 'votes', label: t('sortVotes') },
                      { value: 'rice', label: t('sortRice') },
                      { value: 'newest', label: t('sortNewest') },
                      { value: 'updated', label: t('sortUpdated') },
                    ]}
                  />
                  {!isPublicFallback ? (
                    <button
                      type="button"
                      onClick={() => {
                        void handleExportCsv()
                        setMobileFilterOpen(false)
                      }}
                      className="col-span-2 inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[var(--fill)] text-xs font-medium text-[var(--text)]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{t('exportCsv')}</span>
                    </button>
                  ) : null}
                  {hasAnyFilter ? (
                    <button
                      type="button"
                      onClick={() => {
                        resetFilters()
                        setMobileFilterOpen(false)
                      }}
                      className="col-span-2 inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[var(--fill-button)] text-xs font-medium text-[var(--text)]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>{t('resetFilters')}</span>
                    </button>
                  ) : null}
                </div>
              ) : null}

              {/* 管理员批量操作栏 */}
              {isAdmin && selectedIds.length > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--primary-soft)] px-4 py-2.5">
                  <div className="flex items-center gap-2 text-xs font-medium text-[var(--primary-text)]">
                    <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {t('batchSelected')} {selectedIds.length} {t('batchUnit')}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-36">
                      <AppSelect
                        value={batchStatus}
                        onValueChange={(v) => {
                          setBatchStatus(v)
                          void handleBatchStatusApply(v)
                        }}
                        placeholder={t('batchSetStatus')}
                        options={[
                          {
                            value: 'under_review',
                            label: t('statusUnderReview'),
                          },
                          { value: 'planned', label: t('statusPlanned') },
                          { value: 'in_progress', label: t('statusInProgress') },
                          { value: 'shipped', label: t('statusShipped') },
                          { value: 'declined', label: t('statusDeclined') },
                        ]}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleBatchDelete()}
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] whitespace-nowrap"
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('batchDelete')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedIds([])}
                      className="inline-flex h-8 shrink-0 items-center rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] whitespace-nowrap"
                    >
                      {t('batchClear')}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

            {/* 列表主体：桌面端表格 / 移动端无边框卡片 */}
            {!hasLoaded ? (
              <div className="space-y-2.5 rounded-2xl bg-[var(--block)] p-4">
                <div className="h-12 rounded-xl bg-[var(--fill)]" />
                <div className="h-12 rounded-xl bg-[var(--fill)]" />
                <div className="h-12 rounded-xl bg-[var(--fill)]" />
              </div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
                <Sparkles className="h-8 w-8 text-[var(--text-3)]" />
                <p className="mt-3 text-sm font-medium text-[var(--text)]">
                  {t('emptyFeedbackTitle')}
                </p>
                <p className="mt-1 text-xs text-[var(--text-3)]">
                  {t('emptyFeedbackDesc')}
                </p>
                <button
                  type="button"
                  onClick={openCreateFeedback}
                  className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white rm-hover-primary"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('newFeedbackFull')}</span>
                </button>
              </div>
            ) : (
              <>
                {/* 宽屏表格 */}
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-xs font-medium text-[var(--text-3)]">
                          {isAdmin ? (
                            <th className="w-10 py-3 pl-4 pr-2">
                              <button
                                type="button"
                                onClick={toggleSelectAll}
                                className={`flex h-4 w-4 items-center justify-center rounded border transition-colors ${
                                  allSelected || someSelected
                                    ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                                    : 'border-[var(--text-4)] bg-transparent'
                                }`}
                                aria-label="Select all"
                              >
                                {allSelected ? (
                                  <Check className="h-3 w-3" />
                                ) : someSelected ? (
                                  <Minus className="h-3 w-3" />
                                ) : null}
                              </button>
                            </th>
                          ) : null}
                          <th
                            className={`py-3 ${isAdmin ? 'px-2' : 'pl-4 pr-2'} whitespace-nowrap`}
                          >
                            {t('colVotes')}
                          </th>
                          <th className="py-3 px-3 whitespace-nowrap">
                            {t('colTitle')}
                          </th>
                          <th className="py-3 px-3 whitespace-nowrap">
                            {t('colStatus')}
                          </th>
                          <th className="py-3 px-3 whitespace-nowrap">
                            {t('colRice')}
                          </th>
                          <th className="py-3 px-3 whitespace-nowrap">
                            {t('colMilestone')}
                          </th>
                          <th className="py-3 pl-3 pr-4 whitespace-nowrap">
                            {t('colOwner')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {items.map((item) => {
                          const checked = selectedIds.includes(item.id)
                          return (
                            <tr
                              key={item.id}
                              onClick={() => openDetail(item)}
                              className="rm-row-hover cursor-pointer transition-colors"
                            >
                              {isAdmin ? (
                                <td
                                  className="w-10 py-3 pl-4 pr-2 align-middle"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    toggleSelectId(item.id)
                                  }}
                                >
                                  <button
                                    type="button"
                                    className={`flex h-4 w-4 items-center justify-center rounded border transition-colors ${
                                      checked
                                        ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                                        : 'border-[var(--text-4)] bg-transparent'
                                    }`}
                                    aria-label={`Select ${item.code}`}
                                  >
                                    {checked ? (
                                      <Check className="h-3 w-3" />
                                    ) : null}
                                  </button>
                                </td>
                              ) : null}

                              <td
                                className={`w-[72px] py-3 ${isAdmin ? 'px-2' : 'pl-4 pr-2'} align-middle whitespace-nowrap`}
                              >
                                <button
                                  type="button"
                                  onClick={(e) => void handleToggleVote(e, item)}
                                  className={`inline-flex h-8 min-w-[54px] items-center justify-center gap-1 rounded-xl px-2 text-xs font-semibold tabular-nums transition-colors select-none ${
                                    item.votedByMe
                                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                      : 'bg-[var(--fill)] text-[var(--text-2)] rm-hover-fill'
                                  }`}
                                >
                                  <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                                  <span>{item.voteCount}</span>
                                </button>
                              </td>

                              <td className="min-w-[260px] py-3 px-3 align-middle">
                                <div className="flex items-center gap-1.5">
                                  {item.pinned ? (
                                    <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                                  ) : null}
                                  <span className="shrink-0 font-mono text-xs text-[var(--text-3)]">
                                    {item.code}
                                  </span>
                                  <span className="truncate text-sm font-medium text-[var(--text)]">
                                    {item.title}
                                  </span>
                                </div>
                                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-3)]">
                                  {showSpaceBadge ? (
                                    <SpaceDotBadge
                                      name={item.boardName}
                                      color={item.boardColor}
                                    />
                                  ) : null}
                                  <CategoryBadge category={item.category} />
                                  <CustomerTierBadge
                                    tier={item.customerTier}
                                    customerName={item.customerName}
                                  />
                                  <span className="inline-flex items-center gap-1 tabular-nums">
                                    <MessageSquare className="h-3 w-3 shrink-0" />
                                    <span>{item.commentCount}</span>
                                  </span>
                                  {item.subscriberCount > 0 ? (
                                    <span className="inline-flex items-center gap-1 tabular-nums">
                                      <Bell className="h-3 w-3 shrink-0" />
                                      <span>{item.subscriberCount}</span>
                                    </span>
                                  ) : null}
                                  <span className="truncate">
                                    {item.reporterName}
                                  </span>
                                </div>
                              </td>

                              <td className="py-3 px-3 align-middle whitespace-nowrap">
                                <StatusBadge status={item.status} />
                              </td>

                              <td className="py-3 px-3 align-middle whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  <RiceScoreBadge score={item.riceScore} />
                                  <PriorityBadge priority={item.priority} />
                                </div>
                              </td>

                              <td className="py-3 px-3 align-middle whitespace-nowrap text-xs text-[var(--text-2)]">
                                {item.milestone ? (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-[var(--fill)] px-2 py-0.5 font-medium">
                                    <Flag className="h-3 w-3 shrink-0 text-[var(--text-3)]" />
                                    <span>{item.milestone}</span>
                                  </span>
                                ) : (
                                  <span className="text-[var(--text-4)]">—</span>
                                )}
                              </td>

                              <td className="py-3 pl-3 pr-4 align-middle whitespace-nowrap">
                                {item.ownerUserid > 0 ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <UserAvatar
                                      userid={item.ownerUserid}
                                      name={item.ownerName}
                                      avatar={item.ownerAvatar}
                                      size="sm"
                                      clickable
                                    />
                                    <span className="max-w-[96px] truncate text-xs text-[var(--text-2)]">
                                      {item.ownerName}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-xs text-[var(--text-4)]">
                                    {t('unassigned')}
                                  </span>
                                )}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* 移动端无边框色块卡片 */}
                <div className="space-y-2.5 md:hidden">
                  {items.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => openDetail(item)}
                      className="rm-card-hover flex items-start gap-3 rounded-2xl bg-[var(--block)] p-3.5"
                    >
                      <button
                        type="button"
                        onClick={(e) => void handleToggleVote(e, item)}
                        className={`flex w-11 shrink-0 flex-col items-center justify-center rounded-xl py-2 transition-colors select-none ${
                          item.votedByMe
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : 'bg-[var(--fill)] text-[var(--text-2)]'
                        }`}
                      >
                        <ChevronUp className="h-4 w-4" />
                        <span className="text-xs font-semibold tabular-nums leading-none">
                          {item.voteCount}
                        </span>
                      </button>

                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="line-clamp-2 text-sm font-medium leading-snug text-[var(--text)]">
                            <span className="mr-1 font-mono text-xs text-[var(--text-3)]">
                              {item.code}
                            </span>
                            {item.title}
                          </h3>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {showSpaceBadge ? (
                            <SpaceDotBadge
                              name={item.boardName}
                              color={item.boardColor}
                            />
                          ) : null}
                          <StatusBadge status={item.status} />
                          <RiceScoreBadge score={item.riceScore} />
                          <CustomerTierBadge
                            tier={item.customerTier}
                            customerName={item.customerName}
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                          {item.milestone ? (
                            <span className="inline-flex items-center gap-1">
                              <Flag className="h-3 w-3 shrink-0" />
                              <span>{item.milestone}</span>
                            </span>
                          ) : null}
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <MessageSquare className="h-3 w-3 shrink-0" />
                            <span>{item.commentCount}</span>
                          </span>
                          {item.ownerUserid > 0 ? (
                            <span className="inline-flex items-center gap-1">
                              <UserAvatar
                                userid={item.ownerUserid}
                                name={item.ownerName}
                                avatar={item.ownerAvatar}
                                size="xs"
                              />
                              <span className="truncate">{item.ownerName}</span>
                            </span>
                          ) : (
                            <span>{item.reporterName}</span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        ) : null}

        {/* === TAB 2: 优先级矩阵（影响×紧急四象限） === */}
        {activeTab === 'matrix' ? (
          <PriorityMatrixView
            items={allItems}
            showSpaceBadge={showSpaceBadge}
            onSelectItem={openDetail}
            onToggleVote={(e, it) => void handleToggleVote(e, it)}
          />
        ) : null}

        {/* === TAB 3: 路线图看板 === */}
        {activeTab === 'roadmap' ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {roadmapColumns.map((col) => (
              <section
                key={col.key}
                className="flex flex-col rounded-2xl bg-[var(--block)] p-3.5"
              >
                <div className="mb-3 flex items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2">
                    <span className={`size-2 shrink-0 rounded-full ${col.dot}`} />
                    <h2 className="text-sm font-semibold text-[var(--text)]">
                      {col.label}
                    </h2>
                  </div>
                  <CountBadge count={col.items.length} tone={col.tone} />
                </div>

                {col.items.length === 0 ? (
                  <div className="flex flex-1 items-center justify-center rounded-xl bg-[var(--block-2)] px-4 py-10 text-xs text-[var(--text-3)]">
                    {t('emptyRoadmapColumn')}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {col.items.map((item) => (
                      <div
                        key={item.id}
                        onClick={() => openDetail(item)}
                        className="rm-card-hover cursor-pointer rounded-xl bg-[var(--block-2)] p-3 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-3)]">
                              <span className="font-mono">{item.code}</span>
                              {showSpaceBadge ? (
                                <SpaceDotBadge
                                  name={item.boardName}
                                  color={item.boardColor}
                                />
                              ) : null}
                              {item.milestone ? (
                                <span className="inline-flex items-center gap-0.5 rounded bg-[var(--fill)] px-1.5 py-0.5 font-medium text-[var(--text-2)]">
                                  <Flag className="h-2.5 w-2.5 shrink-0" />
                                  <span>{item.milestone}</span>
                                </span>
                              ) : null}
                            </div>
                            <h3 className="mt-1 line-clamp-2 text-[13px] font-medium leading-snug text-[var(--text)]">
                              {item.title}
                            </h3>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => void handleToggleVote(e, item)}
                            className={`flex min-w-[40px] shrink-0 flex-col items-center justify-center rounded-lg px-1.5 py-1 text-xs font-semibold tabular-nums transition-colors ${
                              item.votedByMe
                                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                : 'bg-[var(--block)] text-[var(--text-2)]'
                            }`}
                          >
                            <ChevronUp className="h-3.5 w-3.5" />
                            <span className="leading-none">{item.voteCount}</span>
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <CategoryBadge category={item.category} />
                            <RiceScoreBadge score={item.riceScore} />
                            <CustomerTierBadge
                              tier={item.customerTier}
                              customerName={item.customerName}
                            />
                          </div>

                          <div className="flex items-center gap-2">
                            {item.ownerUserid > 0 ? (
                              <UserAvatar
                                userid={item.ownerUserid}
                                name={item.ownerName}
                                avatar={item.ownerAvatar}
                                size="sm"
                                clickable
                              />
                            ) : null}
                            {isAdmin && col.nextStatus ? (
                              <button
                                type="button"
                                onClick={(e) =>
                                  void handleQuickAdvanceStatus(
                                    e,
                                    item,
                                    col.nextStatus!,
                                  )
                                }
                                title={
                                  col.nextStatus === 'in_progress'
                                    ? t('statusInProgress')
                                    : t('statusShipped')
                                }
                                className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--block)] text-[var(--text-2)] rm-hover-fill hover:text-[var(--primary-text)]"
                              >
                                <ArrowRight className="h-3.5 w-3.5" />
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            ))}
          </div>
        ) : null}

        {/* === TAB 4: 更新日志 === */}
        {activeTab === 'changelog' ? (
          <div className="space-y-3">
            {changelogs.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
                <Sparkles className="h-8 w-8 text-[var(--text-3)]" />
                <p className="mt-3 text-sm font-medium text-[var(--text)]">
                  {t('emptyChangelogTitle')}
                </p>
                <p className="mt-1 text-xs text-[var(--text-3)]">
                  {t('emptyChangelogDesc')}
                </p>
              </div>
            ) : (
              changelogs.map((cl) => (
                <article
                  key={cl.id}
                  data-changelog-id={cl.id}
                  className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {showSpaceBadge && cl.boardName ? (
                          <SpaceDotBadge
                            name={cl.boardName}
                            color={cl.boardColor}
                          />
                        ) : null}
                        <span className="inline-flex h-6 items-center rounded-full bg-[var(--primary-soft)] px-2.5 font-mono text-xs font-semibold text-[var(--primary-text)]">
                          {cl.version}
                        </span>
                        <ChangelogCategoryBadge category={cl.category} />
                        <span className="text-xs text-[var(--text-3)] tabular-nums">
                          {cl.releaseDate}
                        </span>
                        {!cl.published ? (
                          <span className="inline-flex h-5 items-center rounded-full bg-[var(--warning-soft)] px-2 text-[11px] font-medium text-[var(--warning-text)]">
                            {t('draftBadge')}
                          </span>
                        ) : null}
                      </div>
                      <h2 className="text-base font-semibold text-[var(--text)]">
                        {cl.title}
                      </h2>
                    </div>

                    {isAdmin ? (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingChangelog(cl)
                            setChangelogFormOpen(true)
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] rm-hover-fill hover:text-[var(--text)]"
                          aria-label={t('edit')}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteChangelog(cl)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--danger-soft)] text-[var(--danger-text)]"
                          aria-label={t('delete')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : null}
                  </div>

                  {cl.summary ? (
                    <p className="text-sm text-[var(--text-2)]">{cl.summary}</p>
                  ) : null}

                  {cl.content ? (
                    <div className="whitespace-pre-wrap rounded-xl bg-[var(--block-2)] p-3.5 text-xs leading-relaxed text-[var(--text)]">
                      {cl.content}
                    </div>
                  ) : null}

                  {cl.linkedItems && cl.linkedItems.length > 0 ? (
                    <div className="space-y-1.5 pt-1">
                      <span className="text-xs font-medium text-[var(--text-3)]">
                        {t('linkedItemsLabel')}
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {cl.linkedItems.map((li) => (
                          <button
                            key={li.id}
                            type="button"
                            onClick={() => openDetail(li)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 py-1 text-xs text-[var(--text)] transition-colors rm-hover-fill"
                          >
                            <span className="font-mono text-[var(--primary-text)]">
                              {li.code}
                            </span>
                            <span className="max-w-[260px] truncate">
                              {li.title}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </article>
              ))
            )}
          </div>
        ) : null}
      </main>

      {/* Drawers & Modals */}
      <FeedbackFormDrawer
        open={formOpen}
        item={editingItem}
        boards={boards}
        defaultBoardId={
          activeBoardId === 'all' ? activeBoards[0]?.id ?? '' : activeBoardId
        }
        isAdmin={isAdmin}
        onOpenChange={setFormOpen}
        onSaved={() => void fetchAll()}
        onVotedSimilar={() => void fetchAll()}
      />

      <FeedbackDetailDrawer
        open={detailOpen}
        itemId={detailItemId}
        initialItem={detailInitialItem}
        allItems={allItems}
        currentUser={me}
        projects={projects}
        onOpenChange={setDetailOpen}
        onEdit={(it) => {
          setDetailOpen(false)
          setEditingItem(it)
          setFormOpen(true)
        }}
        onChanged={() => void fetchAll()}
      />

      <ChangelogFormDrawer
        open={changelogFormOpen}
        entry={editingChangelog}
        boards={boards}
        defaultBoardId={
          activeBoardId === 'all' ? activeBoards[0]?.id ?? '' : activeBoardId
        }
        shippedItems={shippedItems}
        onOpenChange={setChangelogFormOpen}
        onSaved={() => void fetchAll()}
      />

      <SpaceManagerDrawer
        open={spaceDrawerOpen}
        boards={boards}
        initialBoardId={spaceDrawerBoardId}
        initialMode={spaceDrawerMode}
        dialogs={dialogs}
        onOpenChange={setSpaceDrawerOpen}
        onChanged={(nextId) => {
          if (nextId) setActiveBoardId(nextId)
          void fetchAll()
        }}
      />

      <SharePortalModal
        open={shareOpen}
        boards={boards}
        board={currentBoard}
        onClose={() => setShareOpen(false)}
        onOpenSettings={
          isAdmin
            ? (bid) => {
                setShareOpen(false)
                openSpaceSettings(bid, 'edit')
              }
            : undefined
        }
      />
    </div>
  )
}
