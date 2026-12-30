import { useEffect, useMemo, useState } from 'react'
import {
  Copy,
  Folder,
  FolderPlus,
  Globe,
  LayoutTemplate,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Share2,
  Star,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { BrandIcon } from '@/components/BrandIcon'
import {
  DropdownContent,
  DropdownItem,
  DropdownRoot,
  DropdownSeparator,
  DropdownTrigger,
} from '@/components/DropdownMenu'
import { MiniCanvasPreview } from '@/components/MiniCanvasPreview'
import { useHost } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { formatRelativeTime } from '@/lib/utils'
import type { BoardSummaryDTO, SpaceDTO } from '@/lib/types'

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(query).matches : false,
  )
  useEffect(() => {
    const mq = window.matchMedia(query)
    const onChange = (e: MediaQueryListEvent) => setMatches(e.matches)
    setMatches(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [query])
  return matches
}

interface HomePageProps {
  spaces: SpaceDTO[]
  boards: BoardSummaryDTO[]
  trashCount: number
  loading: boolean
  hasLoaded: boolean
  selectedTab: 'all' | 'starred'
  selectedSpaceId: string
  search: string
  onTabChange: (tab: 'all' | 'starred') => void
  onSpaceChange: (spaceId: string) => void
  onSearchChange: (q: string) => void
  onOpenBoard: (board: BoardSummaryDTO) => void
  onCreateBoard: () => void
  onOpenTemplates: () => void
  onEditBoard: (board: BoardSummaryDTO) => void
  onDuplicateBoard: (board: BoardSummaryDTO) => void
  onShareBoard: (board: BoardSummaryDTO) => void
  onToggleStar: (board: BoardSummaryDTO) => void
  onDeleteBoard: (board: BoardSummaryDTO) => void
  onRestoreBoard: (board: BoardSummaryDTO) => void
  onPermanentDeleteBoard: (board: BoardSummaryDTO) => void
  onCreateSpace: () => void
  onEditSpace: (space: SpaceDTO) => void
  onDeleteSpace: (space: SpaceDTO) => void
}

export function HomePage({
  spaces,
  boards,
  trashCount,
  loading,
  hasLoaded,
  selectedTab,
  selectedSpaceId,
  search,
  onTabChange,
  onSpaceChange,
  onSearchChange,
  onOpenBoard,
  onCreateBoard,
  onOpenTemplates,
  onEditBoard,
  onDuplicateBoard,
  onShareBoard,
  onToggleStar,
  onDeleteBoard,
  onRestoreBoard,
  onPermanentDeleteBoard,
  onCreateSpace,
  onEditSpace,
  onDeleteSpace,
}: HomePageProps) {
  const { theme } = useHost()
  const { locale, t } = useLocale()
  const isDesktopSidebar = useMediaQuery('(min-width: 960px)')
  const isDark = theme === 'dark'
  const isTrashView = selectedSpaceId === 'trash'

  const spaceNameMap = useMemo(() => {
    const map = new Map<string, SpaceDTO>()
    for (const sp of spaces) map.set(sp.id, sp)
    return map
  }, [spaces])

  const hasActiveFilter =
    Boolean(search.trim()) ||
    (selectedSpaceId !== 'all' && !isTrashView) ||
    selectedTab === 'starred'

  const totalBoardCount = useMemo(
    () =>
      spaces.reduce((acc, s) => acc + s.boardCount, 0) +
      boards.filter((b) => !b.spaceId && !b.deletedAt).length,
    [spaces, boards],
  )

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-transparent">
      {/* Immersive transparent header aligned with host capsule */}
      <header className="wb-header flex shrink-0 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandIcon className="h-7 w-7" />
            <h1 className="truncate text-[16px] font-semibold tracking-tight text-[var(--text)] leading-none">
              {t('appTitle')}
            </h1>
          </div>

          {/* Desktop primary segmented tabs */}
          <div
            role="tablist"
            className="hidden md:inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none"
          >
            {(
              [
                ['all', t('allBoards')],
                ['starred', t('starredBoards')],
              ] as const
            ).map(([key, label]) => {
              const active = !isTrashView && selectedTab === key
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    if (isTrashView) onSpaceChange('all')
                    onTabChange(key)
                  }}
                  className={`inline-flex h-[28px] items-center justify-center rounded-[10px] px-3 text-[13px] font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  {label}
                </button>
              )
            })}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenTemplates}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-lg bg-[var(--block)] px-2.5 text-[13px] font-medium text-[var(--text)] whitespace-nowrap select-none transition-colors wb-hover-block"
          >
            <LayoutTemplate className="h-3.5 w-3.5 shrink-0 text-[var(--text-2)]" />
            <span className="hidden sm:inline">{t('templateLibrary')}</span>
          </button>

          <button
            type="button"
            onClick={onCreateBoard}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-[13px] font-medium text-white whitespace-nowrap select-none transition-colors wb-hover-primary"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">{t('newBoard')}</span>
            <span className="sm:hidden">{t('newBoardShort')}</span>
          </button>
        </div>
      </header>

      {/* Mobile independent primary tabs */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div
          role="tablist"
          className="grid grid-cols-2 rounded-[12px] bg-[var(--fill)] p-0.5 select-none"
        >
          {(
            [
              ['all', t('allBoards')],
              ['starred', t('starredBoards')],
            ] as const
          ).map(([key, label]) => {
            const active = !isTrashView && selectedTab === key
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  if (isTrashView) onSpaceChange('all')
                  onTabChange(key)
                }}
                className={`inline-flex h-[28px] items-center justify-center rounded-[10px] px-3 text-[13px] font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                {label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main full-width workspace */}
      <main className="flex min-h-0 flex-1 overflow-hidden px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        <div className="flex min-h-0 w-full flex-1 gap-5 overflow-hidden">
          {/* Desktop >=960px Space Sidebar */}
          {isDesktopSidebar && (
            <aside className="flex w-[216px] shrink-0 flex-col overflow-hidden rounded-2xl bg-[var(--block)] p-3">
              <div className="flex shrink-0 items-center justify-between px-2 pb-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
                  {t('spacesTitle')}
                </span>
                <button
                  type="button"
                  onClick={onCreateSpace}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-2)] transition-colors wb-hover-fill hover:text-[var(--text)]"
                  title={t('newSpace')}
                  aria-label={t('newSpace')}
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain">
                <button
                  type="button"
                  onClick={() => onSpaceChange('all')}
                  className={`flex min-h-[34px] w-full items-center justify-between gap-2 rounded-xl px-2.5 text-[13px] font-medium transition-colors ${
                    selectedSpaceId === 'all'
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'text-[var(--text-2)] wb-hover-block hover:text-[var(--text)]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Folder className="h-4 w-4 shrink-0" />
                    <span className="truncate leading-none">{t('allSpaces')}</span>
                  </span>
                  {selectedSpaceId === 'all' &&
                    boards.length > 0 &&
                    !search.trim() &&
                    selectedTab === 'all' && (
                      <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--brand)] px-1 text-[11px] font-semibold leading-none tabular-nums text-white">
                        <span>{Math.max(boards.length, totalBoardCount)}</span>
                      </span>
                    )}
                </button>

                {spaces.map((sp) => {
                  const active = selectedSpaceId === sp.id
                  return (
                    <div
                      key={sp.id}
                      className={`group flex min-h-[34px] items-center justify-between gap-1 rounded-xl pl-2.5 pr-1.5 transition-colors ${
                        active
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'text-[var(--text-2)] wb-hover-block hover:text-[var(--text)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSpaceChange(sp.id)}
                        className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left text-[13px] font-medium"
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: sp.color || '#5B6EF5' }}
                        />
                        <span className="truncate leading-none">{sp.name}</span>
                      </button>

                      <div className="flex shrink-0 items-center gap-0.5">
                        <div className="flex items-center gap-0.5 opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-opacity">
                          <button
                            type="button"
                            onClick={() => onEditSpace(sp)}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
                            aria-label={t('editSpace')}
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteSpace(sp)}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                            aria-label={t('deleteSpace')}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                        <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-3)]">
                          <span>{sp.boardCount}</span>
                        </span>
                      </div>
                    </div>
                  )
                })}

                <button
                  type="button"
                  onClick={() => onSpaceChange('uncategorized')}
                  className={`flex min-h-[34px] w-full items-center gap-2 rounded-xl px-2.5 text-[13px] font-medium transition-colors ${
                    selectedSpaceId === 'uncategorized'
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'text-[var(--text-2)] wb-hover-block hover:text-[var(--text)]'
                  }`}
                >
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--text-4)]" />
                  <span className="truncate leading-none">
                    {t('uncategorized')}
                  </span>
                </button>
              </div>

              {/* Recycle Bin footer entry */}
              <div className="mt-2 shrink-0 border-t border-[var(--separator)] pt-2">
                <button
                  type="button"
                  onClick={() => onSpaceChange('trash')}
                  className={`flex min-h-[34px] w-full items-center justify-between gap-2 rounded-xl px-2.5 text-[13px] font-medium transition-colors ${
                    isTrashView
                      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                      : 'text-[var(--text-2)] wb-hover-block hover:text-[var(--text)]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Trash2 className="h-4 w-4 shrink-0" />
                    <span className="truncate leading-none">
                      {t('trashTitle')}
                    </span>
                  </span>
                  {trashCount > 0 && (
                    <span
                      className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                        isTrashView
                          ? 'bg-[var(--danger)] text-white'
                          : 'bg-[var(--fill)] text-[var(--text-3)]'
                      }`}
                    >
                      <span>{trashCount}</span>
                    </span>
                  )}
                </button>
              </div>
            </aside>
          )}

          {/* Right main content area */}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {/* Compact space pill strip ONLY when <960px */}
            {!isDesktopSidebar && (
              <div className="wb-no-scrollbar mb-3 flex shrink-0 items-center gap-1.5 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => onSpaceChange('all')}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                    selectedSpaceId === 'all'
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--block)] text-[var(--text-2)]'
                  }`}
                >
                  <span>{t('allSpaces')}</span>
                </button>
                {spaces.map((sp) => {
                  const active = selectedSpaceId === sp.id
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => onSpaceChange(sp.id)}
                      className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'bg-[var(--block)] text-[var(--text-2)]'
                      }`}
                    >
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: sp.color || '#5B6EF5' }}
                      />
                      <span>{sp.name}</span>
                    </button>
                  )
                })}
                <button
                  type="button"
                  onClick={() => onSpaceChange('uncategorized')}
                  className={`inline-flex h-8 shrink-0 items-center rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                    selectedSpaceId === 'uncategorized'
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--block)] text-[var(--text-2)]'
                  }`}
                >
                  {t('uncategorized')}
                </button>
                <button
                  type="button"
                  onClick={() => onSpaceChange('trash')}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                    isTrashView
                      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                      : 'bg-[var(--block)] text-[var(--text-2)]'
                  }`}
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('trashTitle')}</span>
                  {trashCount > 0 && (
                    <span className="tabular-nums opacity-80">
                      {trashCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onCreateSpace}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] whitespace-nowrap"
                >
                  <FolderPlus className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('newSpace')}</span>
                </button>
              </div>
            )}

            {/* Search toolbar */}
            <div className="mb-3.5 flex shrink-0 items-center gap-2">
              <div className="relative flex-1 max-w-md">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder={t('searchPlaceholder')}
                  className="wb-input pl-9 pr-8 bg-[var(--block)]"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => onSearchChange('')}
                    className="absolute right-2 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-[var(--text-3)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
                    aria-label={t('clearSearch')}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    onSearchChange('')
                    onSpaceChange('all')
                    onTabChange('all')
                  }}
                  className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text-2)] whitespace-nowrap wb-hover-button"
                >
                  {t('clearSearch')}
                </button>
              )}
            </div>

            {/* Scrollable Board Cards Grid */}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-0.5">
              {!hasLoaded && loading ? (
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                  {[0, 1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-52 rounded-2xl bg-[var(--block)] animate-pulse"
                    />
                  ))}
                </div>
              ) : boards.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-16 text-center">
                  {isTrashView ? (
                    <Trash2 className="h-10 w-10 text-[var(--text-4)]" />
                  ) : (
                    <BrandIcon className="h-12 w-12 opacity-90" />
                  )}
                  <h2 className="mt-4 text-[15px] font-semibold text-[var(--text)]">
                    {isTrashView
                      ? t('emptyTrashTitle')
                      : search.trim()
                        ? t('emptySearchTitle')
                        : selectedTab === 'starred'
                          ? t('emptyStarredTitle')
                          : t('emptyTitle')}
                  </h2>
                  <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[var(--text-3)]">
                    {isTrashView
                      ? t('emptyTrashDesc')
                      : search.trim()
                        ? t('emptySearchDesc')
                        : selectedTab === 'starred'
                          ? t('emptyStarredDesc')
                          : t('emptyDesc')}
                  </p>
                  {!isTrashView &&
                    !search.trim() &&
                    selectedTab !== 'starred' && (
                      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={onCreateBoard}
                          className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white wb-hover-primary"
                        >
                          <Plus className="h-4 w-4 shrink-0" />
                          <span>{t('newBoard')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={onOpenTemplates}
                          className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-4 text-[13px] font-medium text-[var(--text)] wb-hover-button"
                        >
                          <LayoutTemplate className="h-4 w-4 shrink-0" />
                          <span>{t('templateLibrary')}</span>
                        </button>
                      </div>
                    )}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 pb-2">
                  {boards.map((board) => {
                    const space = board.spaceId
                      ? spaceNameMap.get(board.spaceId)
                      : undefined
                    return (
                      <article
                        key={board.id}
                        className="group relative flex flex-col overflow-hidden rounded-2xl bg-[var(--block)] wb-card-hover"
                      >
                        <div
                          role={isTrashView ? undefined : 'button'}
                          tabIndex={isTrashView ? undefined : 0}
                          onClick={() => !isTrashView && onOpenBoard(board)}
                          onKeyDown={(e) => {
                            if (
                              !isTrashView &&
                              (e.key === 'Enter' || e.key === ' ')
                            ) {
                              e.preventDefault()
                              onOpenBoard(board)
                            }
                          }}
                          className={`relative text-left outline-none ${
                            isTrashView ? 'opacity-75' : 'cursor-pointer'
                          }`}
                        >
                          <MiniCanvasPreview
                            shapes={board.previewShapes}
                            dark={isDark}
                          />

                          {!isTrashView && (
                            <div className="pointer-events-none absolute left-2.5 top-2.5 flex flex-wrap items-center gap-1.5">
                              {board.onlineCount > 0 && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--block)]/90 px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)] backdrop-blur-sm">
                                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--brand)] animate-pulse" />
                                  <Users className="h-3 w-3 shrink-0" />
                                  <span className="tabular-nums">
                                    {board.onlineCount}
                                  </span>
                                </span>
                              )}
                              {board.shareEnabled && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--block)]/90 px-2 py-0.5 text-[11px] font-medium text-[var(--info-text)] backdrop-blur-sm">
                                  <Globe className="h-3 w-3 shrink-0" />
                                  <span>{t('sharedBadge')}</span>
                                </span>
                              )}
                              {!board.canEdit && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--block)]/90 px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)] backdrop-blur-sm">
                                  <Lock className="h-3 w-3 shrink-0" />
                                  <span>{t('readonlyBadge')}</span>
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {!isTrashView && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onToggleStar(board)
                            }}
                            aria-label={board.starred ? t('unstar') : t('star')}
                            className={`absolute right-2.5 top-2.5 inline-flex h-7 w-7 items-center justify-center rounded-lg backdrop-blur-sm transition-colors ${
                              board.starred
                                ? 'bg-[var(--warning-soft)] text-[var(--warning)]'
                                : 'bg-[var(--block)]/80 text-[var(--text-3)] hover:text-[var(--text)]'
                            }`}
                          >
                            <Star
                              className={`h-3.5 w-3.5 ${board.starred ? 'fill-current' : ''}`}
                            />
                          </button>
                        )}

                        <div className="flex flex-1 flex-col justify-between p-3.5">
                          <div
                            onClick={() => !isTrashView && onOpenBoard(board)}
                            className={isTrashView ? '' : 'cursor-pointer'}
                          >
                            <h3 className="truncate text-[14px] font-semibold text-[var(--text)] leading-snug">
                              {board.title}
                            </h3>
                            <p className="mt-1 min-h-[18px] truncate text-xs text-[var(--text-3)]">
                              {isTrashView && board.deletedAt
                                ? t('deletedAtLabel', {
                                    time: formatRelativeTime(
                                      board.deletedAt,
                                      locale,
                                    ),
                                  })
                                : board.description ||
                                  (space ? space.name : t('uncategorized'))}
                            </p>
                          </div>

                          {isTrashView ? (
                            <div className="mt-3 flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => onRestoreBoard(board)}
                                className="inline-flex h-7 pointer-coarse:h-9 flex-1 items-center justify-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] whitespace-nowrap transition-colors hover:bg-[var(--primary-soft-hover)]"
                              >
                                <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                                <span>{t('restoreBoard')}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onPermanentDeleteBoard(board)}
                                className="inline-flex h-7 pointer-coarse:h-9 flex-1 items-center justify-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)] whitespace-nowrap"
                              >
                                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                                <span>{t('permanentDelete')}</span>
                              </button>
                            </div>
                          ) : (
                            <div className="mt-3 flex items-center justify-between gap-2">
                              <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[var(--text-3)]">
                                {space && (
                                  <span className="inline-flex max-w-[110px] items-center gap-1 truncate">
                                    <span
                                      className="h-2 w-2 shrink-0 rounded-full"
                                      style={{ backgroundColor: space.color }}
                                    />
                                    <span className="truncate">
                                      {space.name}
                                    </span>
                                  </span>
                                )}
                                <span className="tabular-nums">
                                  {t('elementsCount', {
                                    count: board.elementCount,
                                  })}
                                </span>
                                <span>
                                  {formatRelativeTime(board.updatedAt, locale)}
                                </span>
                              </div>

                              <DropdownRoot>
                                <DropdownTrigger asChild>
                                  <button
                                    type="button"
                                    onClick={(e) => e.stopPropagation()}
                                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors wb-hover-fill hover:text-[var(--text)]"
                                    aria-label={t('more')}
                                  >
                                    <MoreHorizontal className="h-4 w-4" />
                                  </button>
                                </DropdownTrigger>
                                <DropdownContent>
                                  {board.canEdit && (
                                    <DropdownItem
                                      icon={<Pencil className="h-4 w-4" />}
                                      label={t('editBoard')}
                                      onSelect={() => onEditBoard(board)}
                                    />
                                  )}
                                  <DropdownItem
                                    icon={<Copy className="h-4 w-4" />}
                                    label={t('duplicateBoard')}
                                    onSelect={() => onDuplicateBoard(board)}
                                  />
                                  <DropdownItem
                                    icon={<Share2 className="h-4 w-4" />}
                                    label={t('shareBoard')}
                                    onSelect={() => onShareBoard(board)}
                                  />
                                  {(board.canManage || board.canEdit) && (
                                    <>
                                      <DropdownSeparator />
                                      <DropdownItem
                                        icon={<Trash2 className="h-4 w-4" />}
                                        label={t('deleteBoard')}
                                        danger
                                        onSelect={() => onDeleteBoard(board)}
                                      />
                                    </>
                                  )}
                                </DropdownContent>
                              </DropdownRoot>
                            </div>
                          )}
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
