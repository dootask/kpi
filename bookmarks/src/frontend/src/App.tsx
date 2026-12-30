import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  AlertCircle,
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Bookmark as BookmarkIcon,
  Check,
  CheckSquare,
  Download,
  ExternalLink,
  FolderInput,
  FolderPlus,
  GitMerge,
  Globe,
  Layers,
  LayoutGrid,
  Link2Off,
  List,
  Loader2,
  Minus,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Search,
  Share2,
  Shield,
  SlidersHorizontal,
  Tag as TagIcon,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { Toaster } from 'sonner'
import { AppSelect, type SelectOption } from '@/components/AppSelect'
import {
  BatchActionModal,
  type BatchModalMode,
} from '@/components/BatchActionModal'
import {
  BookmarkGridCard,
  BookmarkListRow,
  FaviconBadge,
  type BookmarkActions,
} from '@/components/BookmarkCard'
import { BookmarkDetailDrawer } from '@/components/BookmarkDetailDrawer'
import { BookmarkFormDrawer } from '@/components/BookmarkFormDrawer'
import { BottomSheet } from '@/components/BottomSheet'
import { CollectionFormDrawer } from '@/components/CollectionFormDrawer'
import { CollectionShareModal } from '@/components/CollectionShareModal'
import { CommandPaletteModal } from '@/components/CommandPaletteModal'
import { StandaloneConfirmHost } from '@/components/ConfirmModal'
import { DuplicateMergeDrawer } from '@/components/DuplicateMergeDrawer'
import { FolderIconGlyph } from '@/components/FolderIcons'
import { FolderModal } from '@/components/FolderModal'
import { ImportExportDrawer } from '@/components/ImportExportDrawer'
import { NavigationPanel } from '@/components/NavigationPanel'
import { PublicCollectionPage } from '@/components/PublicCollectionPage'
import { ApiError, api } from '@/lib/api'
import {
  HostProvider,
  confirmAction,
  copyToClipboard,
  showToast,
  useHost,
} from '@/lib/dootask'
import { extractPublicCollectionToken } from '@/lib/embed'
import { overlayCollisionPadding } from '@/lib/host-layout'
import { I18nProvider, useI18n } from '@/lib/i18n'
import type {
  BatchActionType,
  Bookmark,
  BookmarkStats,
  Collection,
  Department,
  Folder,
  HealthCheckStatus,
  LayoutMode,
  NavView,
  SortOption,
  Tag,
  UserProfile,
  VisibilityScope,
} from '@/lib/types'
import { useMediaQuery } from '@/lib/use-media-query'
import { cn, extractHostname, getAccentClasses } from '@/lib/utils'

const EMPTY_STATS: BookmarkStats = {
  total: 0,
  pinned: 0,
  broken: 0,
  warning: 0,
  healthy: 0,
  archived: 0,
  personal: 0,
  duplicate_groups: 0,
}

function BookmarksLogoGlyph() {
  return (
    <span
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
      style={{ backgroundColor: '#2B7DE9' }}
    >
      <svg
        viewBox="0 0 128 128"
        fill="none"
        className="h-5 w-5"
        aria-hidden="true"
      >
        <path
          d="M52 24H86C91.5228 24 96 28.4772 96 34V92L75 78L52 92V24Z"
          fill="#FFFFFF"
          fillOpacity="0.48"
        />
        <path
          d="M32 34C32 28.4772 36.4772 24 42 24H74C79.5228 24 84 28.4772 84 34V104L58 88L32 104V34Z"
          fill="#FFFFFF"
        />
      </svg>
    </span>
  )
}

function BookmarksWorkspace() {
  const { status: hostStatus, theme } = useHost()
  const { t } = useI18n()

  // Mutually exclusive responsive breakpoints (strictly ONE navigation rendered)
  const isWide = useMediaQuery('(min-width: 960px)')
  const isMedium = useMediaQuery(
    '(min-width: 640px) and (max-width: 959.98px)',
  )
  const isNarrow = !isWide && !isMedium

  const [me, setMe] = useState<UserProfile | null>(null)
  const [departments, setDepartments] = useState<Department[]>([])
  const [folders, setFolders] = useState<Folder[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  const [collections, setCollections] = useState<Collection[]>([])
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([])
  const [allVisibleBookmarks, setAllVisibleBookmarks] = useState<Bookmark[]>([])
  const [pinnedBookmarks, setPinnedBookmarks] = useState<Bookmark[]>([])
  const [stats, setStats] = useState<BookmarkStats>(EMPTY_STATS)
  const [healthStatus, setHealthStatus] = useState<HealthCheckStatus | null>(
    null,
  )

  const [hasLoaded, setHasLoaded] = useState(false)
  const [authFailed, setAuthFailed] = useState(false)
  const [checkingId, setCheckingId] = useState<string | null>(null)

  // Filters & view state
  const [activeView, setActiveView] = useState<NavView>('all')
  const [activeCollectionId, setActiveCollectionId] = useState<string | null>(
    null,
  )
  const [selectedFolderId, setSelectedFolderId] = useState('')
  const [selectedVisibility, setSelectedVisibility] = useState<
    '' | VisibilityScope
  >('')
  const [selectedTag, setSelectedTag] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [sortBy, setSortBy] = useState<SortOption>('pinned_recent')
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('grid')

  // Multi-select batch mode
  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [batchModalMode, setBatchModalMode] = useState<BatchModalMode | null>(
    null,
  )
  const [batchBusy, setBatchBusy] = useState(false)

  // Overlays
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [cmdOpen, setCmdOpen] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [editingBookmark, setEditingBookmark] = useState<Bookmark | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [inspectBookmark, setInspectBookmark] = useState<Bookmark | null>(null)
  const [folderModalOpen, setFolderModalOpen] = useState(false)
  const [editingFolder, setEditingFolder] = useState<Folder | null>(null)
  const [importExportOpen, setImportExportOpen] = useState(false)
  const [importExportTab, setImportExportTab] = useState<'import' | 'export'>(
    'import',
  )
  const [dedupeOpen, setDedupeOpen] = useState(false)
  const [collectionFormOpen, setCollectionFormOpen] = useState(false)
  const [editingCollection, setEditingCollection] = useState<Collection | null>(
    null,
  )
  const [shareCollectionModal, setShareCollectionModal] =
    useState<Collection | null>(null)

  const deepLinkConsumed = useRef(false)
  const pollTimerRef = useRef<number | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchQuery.trim())
    }, 180)
    return () => window.clearTimeout(timer)
  }, [searchQuery])

  // Global '/' quick-jump command palette (only when not focused in an editable control, no modifiers)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !cmdOpen
      ) {
        const el = document.activeElement as HTMLElement | null
        const tag = el?.tagName?.toLowerCase()
        if (
          tag === 'input' ||
          tag === 'textarea' ||
          tag === 'select' ||
          el?.isContentEditable
        ) {
          return
        }
        e.preventDefault()
        setCmdOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [cmdOpen])

  const loadMetadata = useCallback(async () => {
    const [meRes, foldersRes, tagsRes, healthRes, allRes, colsRes] =
      await Promise.all([
        api.getMe(),
        api.listFolders(),
        api.listTags(),
        api.getHealthCheckStatus(),
        api.listBookmarks({ archived: 'false', sort: 'pinned_recent' }),
        api.listCollections(),
      ])
    setMe(meRes.user)
    setStats(meRes.stats)
    setFolders(foldersRes.folders)
    setTags(tagsRes.tags)
    setHealthStatus(healthRes)
    setAllVisibleBookmarks(allRes.bookmarks)
    setPinnedBookmarks(allRes.bookmarks.filter((b) => b.is_pinned))
    setCollections(colsRes.collections)

    api
      .listDepartments()
      .then((res) => setDepartments(res.departments))
      .catch(() => {})
  }, [])

  const currentListFilters = useMemo(
    () => ({
      q: debouncedQuery || undefined,
      folder_id:
        activeView === 'all' && selectedFolderId ? selectedFolderId : undefined,
      tag: selectedTag || undefined,
      visibility: selectedVisibility || undefined,
      sort: sortBy,
      archived: activeView === 'archived' ? 'true' : 'false',
      pinned: activeView === 'pinned' ? 'true' : undefined,
      health: activeView === 'broken' ? 'broken' : undefined,
    }),
    [
      activeView,
      selectedFolderId,
      selectedVisibility,
      selectedTag,
      debouncedQuery,
      sortBy,
    ],
  )

  const loadBookmarks = useCallback(async () => {
    if (activeView === 'collections') return
    const res = await api.listBookmarks(currentListFilters)
    setBookmarks(res.bookmarks)
    setStats(res.stats)
  }, [activeView, currentListFilters])

  const refreshAll = useCallback(async () => {
    try {
      setAuthFailed(false)
      await Promise.all([loadMetadata(), loadBookmarks()])
      setHasLoaded(true)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthFailed(true)
      }
      setHasLoaded(true)
    }
  }, [loadMetadata, loadBookmarks])

  useEffect(() => {
    if (hostStatus === 'loading') return
    void refreshAll()
  }, [hostStatus]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!hasLoaded || authFailed) return
    void loadBookmarks().catch(() => {})
  }, [loadBookmarks, hasLoaded, authFailed])

  // Clear selection when changing views or turning off batch mode
  useEffect(() => {
    setSelectedIds([])
  }, [activeView, selectedFolderId, activeCollectionId, selectionMode])

  // Consume deep-link ?bookmark_id=... from global unified search
  useEffect(() => {
    if (!hasLoaded || authFailed || deepLinkConsumed.current) return
    const sp = new URLSearchParams(window.location.search)
    const bid = sp.get('bookmark_id')
    if (!bid) return
    deepLinkConsumed.current = true
    sp.delete('bookmark_id')
    const nextUrl = `${window.location.pathname}${sp.toString() ? `?${sp.toString()}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    api
      .getBookmark(bid)
      .then((res) => {
        setInspectBookmark(res.bookmark)
        setDetailOpen(true)
      })
      .catch(() => {})
  }, [hasLoaded, authFailed])

  useEffect(() => {
    return () => {
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current)
      }
    }
  }, [])

  const startHealthPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current)
    }
    pollTimerRef.current = window.setInterval(() => {
      api
        .getHealthCheckStatus()
        .then((st) => {
          setHealthStatus(st)
          if (!st.running) {
            if (pollTimerRef.current !== null) {
              window.clearInterval(pollTimerRef.current)
              pollTimerRef.current = null
            }
            void refreshAll()
            if (st.last_run) {
              void showToast(
                'success',
                t('scanFinished', {
                  healthy: st.last_run.healthy_count,
                  warning: st.last_run.warning_count,
                  broken: st.last_run.broken_count,
                }),
              )
            }
          }
        })
        .catch(() => {})
    }, 1500)
  }, [refreshAll, t])

  const handleTriggerScan = async () => {
    try {
      const res = await api.triggerHealthCheck()
      setHealthStatus(res.status)
      if (res.started) {
        void showToast('info', t('scanStarted'))
      } else {
        void showToast('info', t('scanAlreadyRunning'))
      }
      startHealthPolling()
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Scan failed',
      )
    }
  }

  const handleOpenBookmark = useCallback((b: Bookmark) => {
    window.open(b.url, '_blank', 'noopener,noreferrer')
    api
      .recordClick(b.id)
      .then((res) => {
        const patch = (list: Bookmark[]) =>
          list.map((item) =>
            item.id === b.id ? { ...item, click_count: res.click_count } : item,
          )
        setBookmarks(patch)
        setPinnedBookmarks(patch)
        setAllVisibleBookmarks(patch)
        setInspectBookmark((prev) =>
          prev && prev.id === b.id
            ? { ...prev, click_count: res.click_count }
            : prev,
        )
      })
      .catch(() => {})
  }, [])

  const handleCopyBookmark = useCallback(
    async (b: Bookmark) => {
      const ok = await copyToClipboard(b.url)
      if (ok) void showToast('success', t('copiedUrl'))
    },
    [t],
  )

  const handleTogglePin = useCallback(
    async (b: Bookmark) => {
      try {
        const res = await api.togglePin(b.id)
        void showToast(
          'success',
          res.bookmark.is_pinned ? t('bookmarkPinned') : t('bookmarkUnpinned'),
        )
        setInspectBookmark((prev) =>
          prev && prev.id === b.id ? res.bookmark : prev,
        )
        await refreshAll()
      } catch (err) {
        void showToast(
          'error',
          err instanceof Error ? err.message : 'Operation failed',
        )
      }
    },
    [refreshAll, t],
  )

  const handleToggleArchive = useCallback(
    async (b: Bookmark) => {
      if (!b.is_archived) {
        const ok = await confirmAction({
          title: t('archiveBookmark'),
          message: t('archiveBookmarkConfirm', { title: b.title }),
          confirmText: t('archiveBookmark'),
          cancelText: t('cancel'),
        })
        if (!ok) return
      }
      try {
        const res = await api.toggleArchive(b.id)
        void showToast(
          'success',
          res.bookmark.is_archived
            ? t('bookmarkArchived')
            : t('bookmarkRestored'),
        )
        setInspectBookmark((prev) =>
          prev && prev.id === b.id ? res.bookmark : prev,
        )
        await refreshAll()
      } catch (err) {
        void showToast(
          'error',
          err instanceof Error ? err.message : 'Operation failed',
        )
      }
    },
    [refreshAll, t],
  )

  const handleRecheck = useCallback(
    async (b: Bookmark) => {
      setCheckingId(b.id)
      try {
        const res = await api.checkBookmarkHealth(b.id)
        void showToast('success', t('checkCompleted'))
        setInspectBookmark((prev) =>
          prev && prev.id === b.id ? res.bookmark : prev,
        )
        await refreshAll()
      } catch (err) {
        void showToast(
          'error',
          err instanceof Error ? err.message : 'Check failed',
        )
      } finally {
        setCheckingId(null)
      }
    },
    [refreshAll, t],
  )

  const handleDeleteBookmark = useCallback(
    async (b: Bookmark) => {
      const ok = await confirmAction({
        title: t('deleteBookmark'),
        message: t('deleteBookmarkConfirm', { title: b.title }),
        confirmText: t('deleteBookmark'),
        cancelText: t('cancel'),
        danger: true,
      })
      if (!ok) return
      try {
        await api.deleteBookmark(b.id)
        void showToast('success', t('bookmarkDeleted'))
        if (inspectBookmark?.id === b.id) {
          setDetailOpen(false)
        }
        await refreshAll()
      } catch (err) {
        void showToast(
          'error',
          err instanceof Error ? err.message : 'Delete failed',
        )
      }
    },
    [inspectBookmark, refreshAll, t],
  )

  const handleDeleteFolder = useCallback(
    async (f: Folder) => {
      const ok = await confirmAction({
        title: t('deleteFolder'),
        message: t('deleteFolderConfirm', { name: f.name }),
        confirmText: t('deleteFolder'),
        cancelText: t('cancel'),
        danger: true,
      })
      if (!ok) return
      try {
        await api.deleteFolder(f.id)
        if (selectedFolderId === f.id) setSelectedFolderId('')
        void showToast('success', t('folderDeleted'))
        await refreshAll()
      } catch (err) {
        void showToast(
          'error',
          err instanceof Error ? err.message : 'Delete failed',
        )
      }
    },
    [selectedFolderId, refreshAll, t],
  )

  const handleDeleteCollection = useCallback(
    async (col: Collection) => {
      const ok = await confirmAction({
        title: t('deleteCollection'),
        message: t('deleteCollectionConfirm', { title: col.title }),
        confirmText: t('deleteCollection'),
        cancelText: t('cancel'),
        danger: true,
      })
      if (!ok) return
      try {
        await api.deleteCollection(col.id)
        if (activeCollectionId === col.id) setActiveCollectionId(null)
        void showToast('success', t('collectionDeleted'))
        await refreshAll()
      } catch (err) {
        void showToast(
          'error',
          err instanceof Error ? err.message : 'Delete failed',
        )
      }
    },
    [activeCollectionId, refreshAll, t],
  )

  const handleCleanupBroken = useCallback(
    async (mode: 'archive' | 'delete') => {
      const editableCount =
        activeView === 'broken'
          ? bookmarks.filter((b) => b.can_edit).length
          : stats.broken
      const ok = await confirmAction({
        title:
          mode === 'delete'
            ? t('cleanupBrokenDelete')
            : t('cleanupBrokenArchive'),
        message:
          mode === 'delete'
            ? t('cleanupBrokenConfirmDelete', { count: editableCount })
            : t('cleanupBrokenConfirmArchive', { count: editableCount }),
        confirmText: t('confirm'),
        cancelText: t('cancel'),
        danger: mode === 'delete',
      })
      if (!ok) return
      try {
        const res = await api.cleanupBroken(mode)
        void showToast('success', t('cleanupBrokenDone', { count: res.affected }))
        await refreshAll()
      } catch (err) {
        void showToast(
          'error',
          err instanceof Error ? err.message : 'Cleanup failed',
        )
      }
    },
    [activeView, bookmarks, stats.broken, refreshAll, t],
  )

  // Batch action execution
  const executeBatch = useCallback(
    async (payload: {
      action: BatchActionType
      folder_id?: string
      tags?: string[]
      visibility?: VisibilityScope
      department_ids?: number[]
    }) => {
      if (selectedIds.length === 0) return
      if (payload.action === 'delete') {
        const ok = await confirmAction({
          title: t('batchDelete'),
          message: t('batchDeleteConfirm', { count: selectedIds.length }),
          confirmText: t('deleteBookmark'),
          cancelText: t('cancel'),
          danger: true,
        })
        if (!ok) return
      } else if (payload.action === 'archive') {
        const ok = await confirmAction({
          title: t('batchArchive'),
          message: t('batchArchiveConfirm', { count: selectedIds.length }),
          confirmText: t('archiveBookmark'),
          cancelText: t('cancel'),
        })
        if (!ok) return
      }

      setBatchBusy(true)
      try {
        const res = await api.batchOperate({
          ids: selectedIds,
          ...payload,
        })
        void showToast('success', t('batchDone', { affected: res.affected }))
        setSelectedIds([])
        await refreshAll()
      } catch (err) {
        void showToast(
          'error',
          err instanceof Error ? err.message : 'Batch action failed',
        )
      } finally {
        setBatchBusy(false)
      }
    },
    [selectedIds, refreshAll, t],
  )

  const bookmarkActions = useMemo<BookmarkActions>(
    () => ({
      onOpen: handleOpenBookmark,
      onInspect: (b) => {
        setInspectBookmark(b)
        setDetailOpen(true)
      },
      onCopy: (b) => void handleCopyBookmark(b),
      onEdit: (b) => {
        setDetailOpen(false)
        setEditingBookmark(b)
        setFormOpen(true)
      },
      onTogglePin: (b) => void handleTogglePin(b),
      onToggleArchive: (b) => void handleToggleArchive(b),
      onRecheck: (b) => void handleRecheck(b),
      onDelete: (b) => void handleDeleteBookmark(b),
      checkingId,
    }),
    [
      handleOpenBookmark,
      handleCopyBookmark,
      handleTogglePin,
      handleToggleArchive,
      handleRecheck,
      handleDeleteBookmark,
      checkingId,
    ],
  )

  const activeCollection = useMemo(
    () => collections.find((c) => c.id === activeCollectionId) ?? null,
    [collections, activeCollectionId],
  )

  const pinnedCollections = useMemo(
    () => collections.filter((c) => c.is_pinned),
    [collections],
  )

  const displayedBookmarks = useMemo(() => {
    if (activeCollection) {
      const q = debouncedQuery.toLowerCase()
      const list = activeCollection.bookmarks ?? []
      if (!q) return list
      return list.filter(
        (b) =>
          b.title.toLowerCase().includes(q) ||
          b.url.toLowerCase().includes(q) ||
          (b.shortcut && b.shortcut.toLowerCase().includes(q)) ||
          b.description.toLowerCase().includes(q),
      )
    }
    return bookmarks
  }, [activeCollection, bookmarks, debouncedQuery])

  const editableDisplayedIds = useMemo(
    () => displayedBookmarks.filter((b) => b.can_edit).map((b) => b.id),
    [displayedBookmarks],
  )

  const allEditableSelected =
    editableDisplayedIds.length > 0 &&
    editableDisplayedIds.every((id) => selectedIds.includes(id))
  const someSelected = selectedIds.length > 0 && !allEditableSelected

  const toggleSelectId = useCallback((id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }, [])

  const toggleSelectAll = () => {
    if (allEditableSelected) {
      setSelectedIds([])
    } else {
      setSelectedIds(editableDisplayedIds)
    }
  }

  const activeFilterCount =
    (activeView !== 'all' ? 1 : 0) +
    (selectedFolderId ? 1 : 0) +
    (selectedVisibility ? 1 : 0) +
    (selectedTag ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0)

  const resetAllFilters = () => {
    setActiveView('all')
    setActiveCollectionId(null)
    setSelectedFolderId('')
    setSelectedVisibility('')
    setSelectedTag('')
    setSearchQuery('')
  }

  const sortOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'pinned_recent', label: t('sortDefault') },
      { value: 'popular', label: t('sortPopular') },
      { value: 'newest', label: t('sortNewest') },
      { value: 'title', label: t('sortTitle') },
    ],
    [t],
  )

  const mediumFolderOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: t('folderAll') },
      ...folders.map((f) => ({
        value: f.id,
        label: f.parent_id ? `— ${f.name}` : f.name,
      })),
    ],
    [folders, t],
  )

  const mediumScopeOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: t('scopeAllVisible') },
      { value: 'all', label: t('scopeAll') },
      { value: 'department', label: t('scopeDepartment') },
      { value: 'personal', label: t('scopePersonal') },
    ],
    [t],
  )

  const mediumTagOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: t('allTags') },
      ...tags.map((tg) => ({ value: tg.name, label: `#${tg.name}` })),
    ],
    [tags, t],
  )

  const isCleanHome =
    activeView === 'all' &&
    !activeCollection &&
    !selectedFolderId &&
    !selectedTag &&
    !selectedVisibility &&
    !debouncedQuery

  const showPinnedCollections = isCleanHome && pinnedCollections.length > 0
  const showPinnedPortal = isCleanHome && pinnedBookmarks.length > 0

  const currentHeading = useMemo(() => {
    if (activeCollection) return activeCollection.title
    if (selectedFolderId && activeView === 'all') {
      const f = folders.find((item) => item.id === selectedFolderId)
      if (f) return f.name
    }
    if (activeView === 'pinned') return t('viewPinned')
    if (activeView === 'collections') return t('collectionsTitle')
    if (activeView === 'broken') return t('viewBroken')
    if (activeView === 'archived') return t('viewArchived')
    return t('allBookmarksTitle')
  }, [activeCollection, activeView, selectedFolderId, folders, t])

  const navPanelProps = {
    activeView,
    onSelectView: (v: NavView) => {
      setActiveCollectionId(null)
      setActiveView(v)
    },
    selectedFolderId,
    onSelectFolder: (fid: string) => {
      setActiveCollectionId(null)
      setSelectedFolderId(fid)
    },
    selectedVisibility,
    onSelectVisibility: setSelectedVisibility,
    selectedTag,
    onSelectTag: setSelectedTag,
    folders,
    tags,
    stats,
    collectionsCount: collections.length,
    currentUserId: me?.id ?? 0,
    isAdmin: Boolean(me?.is_admin),
    onCreateFolder: () => {
      setEditingFolder(null)
      setFolderModalOpen(true)
    },
    onEditFolder: (f: Folder) => {
      setEditingFolder(f)
      setFolderModalOpen(true)
    },
    onDeleteFolder: (f: Folder) => void handleDeleteFolder(f),
  }

  return (
    <div className="flex min-h-dvh w-full flex-col overflow-x-hidden bg-[var(--canvas)] text-[var(--text)]">
      {/* Transparent borderless header aligned with host capsule */}
      <header className="bm-header flex shrink-0 items-center justify-between gap-3">
        <div className="flex min-h-[var(--capsule-height,30px)] min-w-0 flex-1 items-center gap-2.5 md:min-h-8">
          <BookmarksLogoGlyph />
          <h1 className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
            {t('appTitle')}
          </h1>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {/* Quick Jump trigger */}
          {!authFailed && (
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              title={`${t('quickJump')} (/)`}
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--block)] px-2.5 text-[13px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--block-hover)] hover:text-[var(--text)] md:h-8 md:px-3"
            >
              <Search className="h-3.5 w-3.5 text-[var(--text-3)]" />
              <span className="hidden md:inline">{t('quickJump')}</span>
              <kbd className="hidden rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] font-medium leading-none text-[var(--text-3)] sm:inline-block">
                /
              </kbd>
            </button>
          )}

          {/* Tools DropdownMenu (Import/Export, Duplicates, Collections, Health Scan) */}
          {!authFailed && (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  aria-label={t('toolsMenu')}
                  title={t('toolsMenu')}
                  className="relative inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] shrink-0 items-center justify-center rounded-full bg-[var(--block)] text-[var(--text-2)] transition-colors hover:bg-[var(--block-hover)] hover:text-[var(--text)] outline-none md:h-8 md:w-8"
                >
                  <MoreHorizontal className="h-4 w-4" />
                  {stats.duplicate_groups > 0 && (
                    <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-[var(--warning)]" />
                  )}
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  sideOffset={4}
                  collisionPadding={overlayCollisionPadding()}
                  className="z-[90] min-w-52 max-w-64 rounded-xl bg-[var(--overlay)] p-1.5 text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
                  style={{ boxShadow: 'var(--overlay-shadow)' }}
                >
                  <DropdownMenu.Item
                    onSelect={() => {
                      setImportExportTab('import')
                      setImportExportOpen(true)
                    }}
                    className="flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-[13px] outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)]"
                  >
                    <Upload className="h-4 w-4 shrink-0 text-[var(--text-2)]" />
                    <span className="flex-1 truncate">{t('tabImport')}</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={() => {
                      setImportExportTab('export')
                      setImportExportOpen(true)
                    }}
                    className="flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-[13px] outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)]"
                  >
                    <Download className="h-4 w-4 shrink-0 text-[var(--text-2)]" />
                    <span className="flex-1 truncate">{t('tabExport')}</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={() => setDedupeOpen(true)}
                    className="flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-[13px] outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)]"
                  >
                    <GitMerge className="h-4 w-4 shrink-0 text-[var(--text-2)]" />
                    <span className="flex-1 truncate">
                      {t('duplicateCheckTitle')}
                    </span>
                    {stats.duplicate_groups > 0 && (
                      <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                        <span>{stats.duplicate_groups}</span>
                      </span>
                    )}
                  </DropdownMenu.Item>
                  <DropdownMenu.Separator className="my-1 mx-2 h-px bg-[var(--separator)]" />
                  <DropdownMenu.Item
                    onSelect={() => {
                      setEditingCollection(null)
                      setCollectionFormOpen(true)
                    }}
                    className="flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-[13px] outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)]"
                  >
                    <Layers className="h-4 w-4 shrink-0 text-[var(--text-2)]" />
                    <span className="flex-1 truncate">
                      {t('newCollection')}
                    </span>
                  </DropdownMenu.Item>
                  {me?.is_admin && (
                    <DropdownMenu.Item
                      disabled={Boolean(healthStatus?.running)}
                      onSelect={() => void handleTriggerScan()}
                      className="flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-[13px] outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)] disabled:opacity-50"
                    >
                      {healthStatus?.running ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--primary-text)]" />
                      ) : (
                        <Activity className="h-4 w-4 shrink-0 text-[var(--text-2)]" />
                      )}
                      <span className="flex-1 truncate">
                        {healthStatus?.running ? t('scanning') : t('scanNow')}
                      </span>
                    </DropdownMenu.Item>
                  )}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          )}

          {/* Primary green CTA */}
          <button
            type="button"
            onClick={() => {
              setEditingBookmark(null)
              setFormOpen(true)
            }}
            disabled={authFailed}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--brand)] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] disabled:opacity-50 md:h-8"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">{t('newBookmark')}</span>
            <span className="sm:hidden">{t('newShort')}</span>
          </button>
        </div>
      </header>

      {/* Main full-width workspace */}
      <main
        className={cn(
          'flex min-h-0 flex-1 w-full flex-col px-4 pt-0 md:px-6 md:pt-4',
          selectionMode && selectedIds.length > 0
            ? 'pb-[calc(92px+var(--safe-area-bottom,0px))]'
            : 'pb-[calc(24px+var(--safe-area-bottom,0px))]',
        )}
      >
        {authFailed ? (
          <div className="flex flex-1 items-center justify-center py-16">
            <div className="flex max-w-sm flex-col items-center rounded-2xl bg-[var(--block)] p-6 text-center">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--warning-soft)] text-[var(--warning-text)]">
                <AlertCircle className="h-5 w-5" />
              </span>
              <h2 className="mt-3.5 text-[15px] font-semibold text-[var(--text)]">
                {t('authRequiredTitle')}
              </h2>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-2)]">
                {t('authRequiredDesc')}
              </p>
              <button
                type="button"
                onClick={() => void refreshAll()}
                className="mt-4 inline-flex h-8 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white hover:bg-[var(--brand-hover)]"
              >
                {t('retry')}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 items-start gap-6">
            {/* 1. Wide (>= 960px): Sticky Left Sidebar */}
            {isWide && (
              <aside className="sticky top-4 flex max-h-[calc(100dvh-96px)] w-[202px] xl:w-[228px] shrink-0 flex-col overflow-y-auto overscroll-contain pr-1 pb-8 bm-no-scrollbar">
                <NavigationPanel {...navPanelProps} />
              </aside>
            )}

            {/* Main right content column */}
            <div className="flex min-w-0 flex-1 flex-col gap-4">
              {/* 2. Medium (640–959px): Compact Horizontal Filter Bar */}
              {isMedium && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5">
                    {(
                      [
                        ['all', t('viewAll'), 0],
                        ['pinned', t('viewPinned'), 0],
                        ['collections', t('viewCollections'), collections.length],
                        ['broken', t('viewBroken'), stats.broken],
                        ['archived', t('viewArchived'), 0],
                      ] as const
                    ).map(([id, label, badge]) => {
                      const active =
                        activeView === id &&
                        !selectedFolderId &&
                        !activeCollection
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => {
                            setActiveCollectionId(null)
                            setActiveView(id)
                            setSelectedFolderId('')
                          }}
                          className={cn(
                            'inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-2.5 text-[13px] whitespace-nowrap transition-colors',
                            active
                              ? 'bg-[var(--segment)] font-semibold text-[var(--text)]'
                              : 'font-medium text-[var(--text-2)] hover:text-[var(--text)]',
                          )}
                          style={
                            active
                              ? { boxShadow: 'var(--segment-shadow)' }
                              : undefined
                          }
                        >
                          <span className="leading-none">{label}</span>
                          {badge > 0 && id === 'broken' && (
                            <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
                              <span>{badge}</span>
                            </span>
                          )}
                        </button>
                      )
                    })}
                  </div>

                  {activeView !== 'collections' && (
                    <>
                      <AppSelect
                        variant="pill"
                        value={selectedFolderId}
                        onValueChange={(v) => {
                          setActiveCollectionId(null)
                          setActiveView('all')
                          setSelectedFolderId(v)
                        }}
                        options={mediumFolderOptions}
                        placeholder={t('folderAll')}
                      />
                      <AppSelect
                        variant="pill"
                        value={selectedVisibility}
                        onValueChange={(v) =>
                          setSelectedVisibility(v as '' | VisibilityScope)
                        }
                        options={mediumScopeOptions}
                        placeholder={t('scopeAllVisible')}
                      />
                      {tags.length > 0 && (
                        <AppSelect
                          variant="pill"
                          value={selectedTag}
                          onValueChange={setSelectedTag}
                          options={mediumTagOptions}
                          placeholder={t('allTags')}
                        />
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setEditingFolder(null)
                      setFolderModalOpen(true)
                    }}
                    title={t('newFolder')}
                    aria-label={t('newFolder')}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--block)] text-[var(--text-2)] transition-colors hover:bg-[var(--block-hover)] hover:text-[var(--text)]"
                  >
                    <FolderPlus className="h-4 w-4" />
                  </button>
                </div>
              )}

              {/* Broken-link alert banner (with one-click archive all broken) */}
              {stats.broken > 0 &&
                activeView !== 'broken' &&
                activeView !== 'archived' &&
                activeView !== 'collections' &&
                !activeCollection && (
                  <div className="flex flex-col gap-3 rounded-2xl bg-[var(--danger-soft)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      <Link2Off className="mt-0.5 h-4 w-4 shrink-0 text-[var(--danger-text)]" />
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-semibold text-[var(--danger-text)]">
                          {t('brokenAlertTitle', { count: stats.broken })}
                        </p>
                        <p className="mt-0.5 text-xs text-[var(--text-2)]">
                          {t('brokenAlertDesc')}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCleanupBroken('archive')}
                        className="inline-flex h-7 items-center justify-center gap-1 rounded-lg bg-[var(--block)]/80 px-2.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--block)] whitespace-nowrap"
                      >
                        <Archive className="h-3.5 w-3.5" />
                        <span>{t('cleanupBrokenArchive')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveCollectionId(null)
                          setActiveView('broken')
                          setSelectedFolderId('')
                        }}
                        className="inline-flex h-7 items-center justify-center rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--danger-text)] transition-colors hover:bg-[var(--block-hover)] whitespace-nowrap"
                      >
                        {t('viewBrokenAction')}
                      </button>
                    </div>
                  </div>
                )}

              {/* Collections management view */}
              {activeView === 'collections' && !activeCollection ? (
                <section className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-[15px] font-semibold text-[var(--text)]">
                        {t('collectionsTitle')}
                      </h2>
                      <p className="mt-0.5 text-xs text-[var(--text-3)]">
                        {t('collectionsHint')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCollection(null)
                        setCollectionFormOpen(true)
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-[13px] font-medium text-white hover:bg-[var(--brand-hover)]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>{t('newCollection')}</span>
                    </button>
                  </div>

                  {collections.length === 0 ? (
                    <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
                      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--fill)] text-[var(--text-3)]">
                        <Layers className="h-6 w-6" />
                      </span>
                      <h3 className="mt-3 text-[15px] font-semibold text-[var(--text)]">
                        {t('collectionsTitle')}
                      </h3>
                      <p className="mt-1 max-w-sm text-xs text-[var(--text-2)]">
                        {t('collectionsHint')}
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {collections.map((col) => {
                        const accent = getAccentClasses(col.color)
                        return (
                          <article
                            key={col.id}
                            onClick={() => setActiveCollectionId(col.id)}
                            className="bm-card-hover flex cursor-pointer flex-col rounded-2xl bg-[var(--block)] p-4"
                          >
                            <div className="flex items-start gap-3">
                              <span
                                className={cn(
                                  'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                                  accent.bgSoft,
                                  accent.text,
                                )}
                              >
                                <FolderIconGlyph
                                  icon={col.icon}
                                  className="h-5 w-5"
                                />
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <h3 className="min-w-0 flex-1 truncate text-[14px] font-semibold text-[var(--text)]">
                                    {col.title}
                                  </h3>
                                  {col.is_pinned && (
                                    <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                                  )}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-3)]">
                                  <span>
                                    {t('collectionItemsCount', {
                                      count: col.bookmark_count,
                                    })}
                                  </span>
                                  {col.is_public && (
                                    <span className="inline-flex h-4 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-1.5 text-[10px] font-medium text-[var(--primary-text)]">
                                      <Globe className="h-2.5 w-2.5" />
                                      <span>{t('publicPortalBadge')}</span>
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {col.description && (
                              <p className="mt-2.5 line-clamp-2 text-[13px] text-[var(--text-2)]">
                                {col.description}
                              </p>
                            )}

                            {/* Mini favicon preview row */}
                            {col.bookmarks && col.bookmarks.length > 0 && (
                              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                                {col.bookmarks.slice(0, 5).map((bm) => (
                                  <FaviconBadge
                                    key={bm.id}
                                    favicon={bm.favicon}
                                    title={bm.title}
                                    url={bm.url}
                                    size="sm"
                                  />
                                ))}
                              </div>
                            )}

                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="mt-auto flex items-center justify-end gap-1.5 pt-3.5"
                            >
                              <button
                                type="button"
                                onClick={() => setShareCollectionModal(col)}
                                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                              >
                                <Share2 className="h-3 w-3" />
                                <span>{t('shareCollection')}</span>
                              </button>
                              {col.can_edit && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingCollection(col)
                                      setCollectionFormOpen(true)
                                    }}
                                    aria-label={t('editCollection')}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] hover:text-[var(--text)]"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleDeleteCollection(col)
                                    }
                                    aria-label={t('deleteCollection')}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </article>
                        )
                      })}
                    </div>
                  )}
                </section>
              ) : (
                <>
                  {/* Compact single-line sub-header when inspecting a Collection */}
                  {activeCollection && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--block)] px-4 py-3">
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setActiveCollectionId(null)}
                          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)]"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">
                            {t('collectionBackAll')}
                          </span>
                        </button>
                        <div className="min-w-0 flex-1">
                          <h2 className="truncate text-[14px] font-semibold text-[var(--text)]">
                            {activeCollection.title}
                          </h2>
                          {activeCollection.description && (
                            <p className="truncate text-xs text-[var(--text-3)]">
                              {activeCollection.description}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setShareCollectionModal(activeCollection)
                          }
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                        >
                          <Share2 className="h-3.5 w-3.5" />
                          <span>{t('shareCollection')}</span>
                        </button>
                        {activeCollection.can_edit && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCollection(activeCollection)
                              setCollectionFormOpen(true)
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>{t('editCollection')}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Pinned Collections Strip on Home */}
                  {showPinnedCollections && (
                    <section
                      aria-label={t('collectionsTitle')}
                      className="flex flex-col gap-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Layers className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                          <h2 className="text-[13px] font-semibold text-[var(--text)]">
                            {t('collectionsTitle')}
                          </h2>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveCollectionId(null)
                            setActiveView('collections')
                          }}
                          className="text-xs font-medium text-[var(--primary-text)] hover:underline"
                        >
                          {t('collectionViewAll')}
                        </button>
                      </div>
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        {pinnedCollections.map((col) => {
                          const accent = getAccentClasses(col.color)
                          return (
                            <div
                              key={col.id}
                              role="button"
                              tabIndex={0}
                              onClick={() => setActiveCollectionId(col.id)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault()
                                  setActiveCollectionId(col.id)
                                }
                              }}
                              className="bm-card-hover flex cursor-pointer items-center justify-between gap-3 rounded-2xl bg-[var(--block)] px-4 py-3.5 text-left outline-none"
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-3">
                                <span
                                  className={cn(
                                    'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                                    accent.bgSoft,
                                    accent.text,
                                  )}
                                >
                                  <FolderIconGlyph
                                    icon={col.icon}
                                    className="h-5 w-5"
                                  />
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <p className="truncate text-[14px] font-semibold text-[var(--text)]">
                                      {col.title}
                                    </p>
                                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-3)]">
                                      <span>{col.bookmark_count}</span>
                                    </span>
                                  </div>
                                  <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                                    {col.description || t('collectionsHint')}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setShareCollectionModal(col)
                                }}
                                title={t('shareCollection')}
                                aria-label={t('shareCollection')}
                                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
                              >
                                <Share2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )
                        })}
                      </div>
                    </section>
                  )}

                  {/* Pinned Quick-Access Portal Strip */}
                  {showPinnedPortal && (
                    <section
                      aria-label={t('pinnedPortalTitle')}
                      className="flex flex-col gap-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Pin className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                          <h2 className="text-[13px] font-semibold text-[var(--text)]">
                            {t('pinnedPortalTitle')}
                          </h2>
                          <span className="hidden text-xs text-[var(--text-3)] sm:inline">
                            {t('pinnedPortalHint')}
                          </span>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
                        {pinnedBookmarks.map((item) => (
                          <div
                            key={item.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => handleOpenBookmark(item)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                handleOpenBookmark(item)
                              }
                            }}
                            className="bm-card-hover group flex cursor-pointer items-center gap-2.5 rounded-2xl bg-[var(--block)] px-3.5 py-3 text-left outline-none"
                          >
                            <FaviconBadge
                              favicon={item.favicon}
                              title={item.title}
                              url={item.url}
                              size="md"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[13px] font-semibold text-[var(--text)]">
                                {item.title}
                              </p>
                              <p className="mt-0.5 truncate text-[11px] text-[var(--text-3)]">
                                {item.shortcut
                                  ? `/${item.shortcut} · ${extractHostname(item.url)}`
                                  : extractHostname(item.url)}
                              </p>
                            </div>
                            <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[var(--text-4)] transition-colors group-hover:text-[var(--primary-text)]" />
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Search & Controls Toolbar */}
                  <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
                    <div className="relative flex min-w-0 flex-1 md:max-w-md">
                      <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={t('searchPlaceholder')}
                        className="bm-input pl-9 pr-8"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          aria-label={t('close')}
                          className="absolute top-1/2 right-2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-[var(--text-3)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {/* 3. Narrow (< 640px): Bottom Sheet trigger */}
                      {isNarrow && (
                        <button
                          type="button"
                          onClick={() => setMobileNavOpen(true)}
                          className={cn(
                            'inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors whitespace-nowrap',
                            activeFilterCount > 0
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              : 'bg-[var(--block)] text-[var(--text-2)]',
                          )}
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                          <span className="leading-none">
                            {t('filterCountBadge')}
                          </span>
                          {activeFilterCount > 0 && (
                            <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--brand)] px-1 text-[11px] font-semibold leading-none tabular-nums text-white">
                              <span>{activeFilterCount}</span>
                            </span>
                          )}
                        </button>
                      )}

                      {/* Batch Manage mode toggle */}
                      <button
                        type="button"
                        onClick={() => setSelectionMode((v) => !v)}
                        className={cn(
                          'inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors whitespace-nowrap',
                          selectionMode
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : 'bg-[var(--block)] text-[var(--text-2)] bm-row-hover hover:text-[var(--text)]',
                        )}
                      >
                        <CheckSquare className="h-3.5 w-3.5 shrink-0" />
                        <span className="leading-none">
                          {selectionMode ? t('exitBatch') : t('batchManage')}
                        </span>
                      </button>

                      {!activeCollection && (
                        <AppSelect
                          variant="pill"
                          value={sortBy}
                          onValueChange={(v) => setSortBy(v as SortOption)}
                          options={sortOptions}
                          active={false}
                        />
                      )}

                      {/* Segmented View Tabs: exact rounded-[12px] p-0.5 + rounded-[10px] h-[28px] */}
                      <div
                        role="group"
                        aria-label={t('layoutGrid')}
                        className="inline-flex shrink-0 items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5"
                      >
                        <button
                          type="button"
                          onClick={() => setLayoutMode('grid')}
                          title={t('layoutGrid')}
                          aria-label={t('layoutGrid')}
                          className={cn(
                            'inline-flex h-[28px] w-8 items-center justify-center rounded-[10px] transition-colors',
                            layoutMode === 'grid'
                              ? 'bg-[var(--segment)] text-[var(--text)]'
                              : 'text-[var(--text-3)] hover:text-[var(--text)]',
                          )}
                          style={
                            layoutMode === 'grid'
                              ? { boxShadow: 'var(--segment-shadow)' }
                              : undefined
                          }
                        >
                          <LayoutGrid className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setLayoutMode('list')}
                          title={t('layoutList')}
                          aria-label={t('layoutList')}
                          className={cn(
                            'inline-flex h-[28px] w-8 items-center justify-center rounded-[10px] transition-colors',
                            layoutMode === 'list'
                              ? 'bg-[var(--segment)] text-[var(--text)]'
                              : 'text-[var(--text-3)] hover:text-[var(--text)]',
                          )}
                          style={
                            layoutMode === 'list'
                              ? { boxShadow: 'var(--segment-shadow)' }
                              : undefined
                          }
                        >
                          <List className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {activeFilterCount > 0 && (
                        <button
                          type="button"
                          onClick={resetAllFilters}
                          className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill-hover)] hover:text-[var(--text)] whitespace-nowrap"
                        >
                          <RotateCcw className="h-3 w-3 shrink-0" />
                          <span>{t('resetFilters')}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Section sub-header with count, tri-state Select All, and Broken Cleanup */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {selectionMode && editableDisplayedIds.length > 0 && (
                        <button
                          type="button"
                          onClick={toggleSelectAll}
                          className="inline-flex items-center gap-2 rounded-lg px-1.5 py-1 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill)]"
                        >
                          <span
                            className={cn(
                              'inline-flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors',
                              allEditableSelected || someSelected
                                ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                                : 'border-[var(--text-4)] bg-transparent',
                            )}
                          >
                            {allEditableSelected ? (
                              <Check className="h-3 w-3 stroke-[3]" />
                            ) : someSelected ? (
                              <Minus className="h-3 w-3 stroke-[3]" />
                            ) : null}
                          </span>
                          <span>{t('selectAll')}</span>
                        </button>
                      )}
                      <h2 className="truncate text-[13px] font-semibold text-[var(--text)]">
                        {currentHeading}
                      </h2>
                      <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-3)]">
                        <span>{displayedBookmarks.length}</span>
                      </span>
                      {selectedTag && (
                        <span className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)]">
                          <span>#{selectedTag}</span>
                          <button
                            type="button"
                            onClick={() => setSelectedTag('')}
                            className="inline-flex h-3.5 w-3.5 items-center justify-center"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </span>
                      )}
                    </div>

                    {/* One-click broken links cleanup actions on Broken view */}
                    {activeView === 'broken' &&
                      displayedBookmarks.some((b) => b.can_edit) && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleCleanupBroken('archive')}
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--block-hover)]"
                          >
                            <Archive className="h-3.5 w-3.5 text-[var(--text-2)]" />
                            <span>{t('cleanupBrokenArchive')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCleanupBroken('delete')}
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)] hover:opacity-90"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>{t('cleanupBrokenDelete')}</span>
                          </button>
                        </div>
                      )}
                  </div>

                  {/* Bookmarks Grid / List / Loading / Empty */}
                  {!hasLoaded ? (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                      {[1, 2, 3, 4, 5, 6].map((i) => (
                        <div
                          key={i}
                          className="h-40 rounded-2xl bg-[var(--block)] p-4 animate-pulse"
                        >
                          <div className="flex items-center gap-2.5">
                            <div className="h-8 w-8 rounded-lg bg-[var(--fill)]" />
                            <div className="flex-1 space-y-1.5">
                              <div className="h-3.5 w-2/3 rounded bg-[var(--fill)]" />
                              <div className="h-2.5 w-1/3 rounded bg-[var(--fill)]" />
                            </div>
                          </div>
                          <div className="mt-4 space-y-2">
                            <div className="h-3 w-full rounded bg-[var(--fill)]" />
                            <div className="h-3 w-4/5 rounded bg-[var(--fill)]" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : displayedBookmarks.length === 0 ? (
                    <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
                      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--fill)] text-[var(--text-3)]">
                        <BookmarkIcon className="h-6 w-6" />
                      </span>
                      <h3 className="mt-3.5 text-[15px] font-semibold text-[var(--text)]">
                        {activeView === 'broken'
                          ? t('emptyBrokenTitle')
                          : activeView === 'archived'
                            ? t('emptyArchivedTitle')
                            : t('emptyTitle')}
                      </h3>
                      <p className="mt-1 max-w-sm text-[13px] text-[var(--text-2)]">
                        {activeView === 'broken'
                          ? t('emptyBrokenDesc')
                          : activeView === 'archived'
                            ? t('emptyArchivedDesc')
                            : t('emptyDesc')}
                      </p>
                      {activeFilterCount > 0 && (
                        <button
                          type="button"
                          onClick={resetAllFilters}
                          className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3.5 text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>{t('resetFilters')}</span>
                        </button>
                      )}
                    </div>
                  ) : layoutMode === 'grid' ? (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                      {displayedBookmarks.map((b) => (
                        <BookmarkGridCard
                          key={b.id}
                          bookmark={b}
                          actions={bookmarkActions}
                          selectionMode={selectionMode}
                          selected={selectedIds.includes(b.id)}
                          onToggleSelect={toggleSelectId}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                      {displayedBookmarks.map((b, idx) => (
                        <BookmarkListRow
                          key={b.id}
                          bookmark={b}
                          actions={bookmarkActions}
                          isLast={idx === displayedBookmarks.length - 1}
                          selectionMode={selectionMode}
                          selected={selectedIds.includes(b.id)}
                          onToggleSelect={toggleSelectId}
                        />
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Floating Bottom Batch Action Bar (respecting safe-area-bottom) */}
      {selectionMode && selectedIds.length > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(16px+var(--safe-area-bottom,0px))] z-40 flex justify-center px-4 pointer-events-none">
          <div
            className="pointer-events-auto flex max-w-full flex-wrap items-center gap-1.5 rounded-2xl bg-[var(--overlay)] px-3 py-2 text-[var(--text)]"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <span className="inline-flex h-7 items-center rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-semibold text-[var(--primary-text)] whitespace-nowrap">
              {t('selectedCount', { count: selectedIds.length })}
            </span>

            <button
              type="button"
              disabled={batchBusy}
              onClick={() => setBatchModalMode('move_folder')}
              className="inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill)] whitespace-nowrap"
            >
              <FolderInput className="h-3.5 w-3.5 text-[var(--text-2)]" />
              <span>{t('batchMoveFolder')}</span>
            </button>
            <button
              type="button"
              disabled={batchBusy}
              onClick={() => setBatchModalMode('add_tags')}
              className="inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill)] whitespace-nowrap"
            >
              <TagIcon className="h-3.5 w-3.5 text-[var(--text-2)]" />
              <span>{t('batchAddTags')}</span>
            </button>
            <button
              type="button"
              disabled={batchBusy}
              onClick={() => setBatchModalMode('set_visibility')}
              className="inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill)] whitespace-nowrap"
            >
              <Shield className="h-3.5 w-3.5 text-[var(--text-2)]" />
              <span>{t('batchSetVisibility')}</span>
            </button>

            {activeView !== 'archived' && (
              <>
                <button
                  type="button"
                  disabled={batchBusy}
                  onClick={() => void executeBatch({ action: 'pin' })}
                  className="inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill)] whitespace-nowrap"
                >
                  <Pin className="h-3.5 w-3.5 text-[var(--text-2)]" />
                  <span>{t('batchPin')}</span>
                </button>
                <button
                  type="button"
                  disabled={batchBusy}
                  onClick={() => void executeBatch({ action: 'unpin' })}
                  className="inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill)] whitespace-nowrap"
                >
                  <PinOff className="h-3.5 w-3.5 text-[var(--text-2)]" />
                  <span>{t('batchUnpin')}</span>
                </button>
              </>
            )}

            <button
              type="button"
              disabled={batchBusy}
              onClick={() =>
                void executeBatch({
                  action: activeView === 'archived' ? 'restore' : 'archive',
                })
              }
              className="inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill)] whitespace-nowrap"
            >
              {activeView === 'archived' ? (
                <ArchiveRestore className="h-3.5 w-3.5 text-[var(--text-2)]" />
              ) : (
                <Archive className="h-3.5 w-3.5 text-[var(--text-2)]" />
              )}
              <span>
                {activeView === 'archived'
                  ? t('batchRestore')
                  : t('batchArchive')}
              </span>
            </button>

            <button
              type="button"
              disabled={batchBusy}
              onClick={() => void executeBatch({ action: 'delete' })}
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)] hover:opacity-90 whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t('batchDelete')}</span>
            </button>

            <button
              type="button"
              onClick={() => setSelectedIds([])}
              aria-label={t('close')}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Narrow (< 640px) Bottom Sheet Navigation */}
      <BottomSheet
        open={mobileNavOpen && isNarrow}
        onOpenChange={setMobileNavOpen}
        title={t('browseAndFilter')}
      >
        <NavigationPanel
          {...navPanelProps}
          onAfterSelect={() => setMobileNavOpen(false)}
        />
      </BottomSheet>

      {/* Quick Jump Command Palette */}
      <CommandPaletteModal
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        bookmarks={allVisibleBookmarks}
        collections={collections}
        onOpenBookmark={handleOpenBookmark}
        onSelectCollection={(col) => {
          setActiveView('collections')
          setActiveCollectionId(col.id)
        }}
      />

      {/* Import / Export Drawer */}
      <ImportExportDrawer
        open={importExportOpen}
        onOpenChange={setImportExportOpen}
        initialTab={importExportTab}
        folders={folders}
        departments={departments}
        currentFilteredCount={displayedBookmarks.length}
        totalVisibleCount={stats.total}
        currentFilters={currentListFilters}
        onImported={() => void refreshAll()}
      />

      {/* Duplicate Detection & Merge Drawer */}
      <DuplicateMergeDrawer
        open={dedupeOpen}
        onOpenChange={setDedupeOpen}
        onMerged={() => void refreshAll()}
      />

      {/* Collection Create/Edit Drawer */}
      <CollectionFormDrawer
        open={collectionFormOpen}
        onOpenChange={setCollectionFormOpen}
        collection={editingCollection}
        allBookmarks={allVisibleBookmarks}
        onSaved={() => void refreshAll()}
      />

      {/* Dual-Tab Collection Share & Embed Modal */}
      <CollectionShareModal
        open={shareCollectionModal !== null}
        onOpenChange={(v) => {
          if (!v) setShareCollectionModal(null)
        }}
        collection={shareCollectionModal}
        onUpdated={(updated) => {
          setShareCollectionModal(updated)
          setCollections((prev) =>
            prev.map((c) => (c.id === updated.id ? updated : c)),
          )
        }}
      />

      {/* Batch Action Modal (Move Folder / Add Tags / Set Visibility) */}
      <BatchActionModal
        mode={batchModalMode}
        selectedCount={selectedIds.length}
        folders={folders}
        departments={departments}
        onClose={() => setBatchModalMode(null)}
        onSubmit={executeBatch}
      />

      {/* Create / Edit Bookmark Right Drawer */}
      <BookmarkFormDrawer
        open={formOpen}
        onOpenChange={setFormOpen}
        bookmark={editingBookmark}
        defaultFolderId={selectedFolderId}
        folders={folders}
        tags={tags}
        departments={departments}
        onSaved={() => {
          void refreshAll()
        }}
        onInspectExisting={(existing) => {
          setInspectBookmark(existing)
          setDetailOpen(true)
        }}
      />

      {/* Inspect Bookmark Detail & Health Diagnostics Right Drawer */}
      <BookmarkDetailDrawer
        open={detailOpen}
        onOpenChange={setDetailOpen}
        bookmark={inspectBookmark}
        actions={bookmarkActions}
      />

      {/* Create / Edit Folder Modal */}
      <FolderModal
        open={folderModalOpen}
        onOpenChange={setFolderModalOpen}
        folder={editingFolder}
        folders={folders}
        onSaved={() => {
          void refreshAll()
        }}
      />

      <StandaloneConfirmHost />
      <Toaster theme={theme} position="top-center" richColors />
    </div>
  )
}

export function App() {
  const publicToken = useMemo(
    () =>
      typeof window !== 'undefined'
        ? extractPublicCollectionToken(window.location.pathname)
        : null,
    [],
  )

  if (publicToken) {
    return (
      <I18nProvider>
        <PublicCollectionPage token={publicToken} />
      </I18nProvider>
    )
  }

  return (
    <I18nProvider>
      <HostProvider>
        <BookmarksWorkspace />
      </HostProvider>
    </I18nProvider>
  )
}

export default App
