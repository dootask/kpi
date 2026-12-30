import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Toaster } from 'sonner'
import { Loader2, Lock } from 'lucide-react'
import { BoardFormDrawer } from '@/components/BoardFormDrawer'
import { FallbackConfirmHost } from '@/components/ConfirmDialog'
import { ShareModal } from '@/components/ShareModal'
import { SpaceFormDrawer } from '@/components/SpaceFormDrawer'
import { TemplateCenterDrawer } from '@/components/TemplateCenterDrawer'
import { ApiError, whiteboardApi } from '@/lib/api'
import { confirmAction, HostProvider, showToast, useHost } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { HomePage } from '@/pages/HomePage'
import type {
  AccessMode,
  BoardDetailDTO,
  BoardSummaryDTO,
  BoardTemplate,
  ShareMode,
  SpaceDTO,
  TemplateItemDTO,
  UserProfile,
} from '@/lib/types'

const BoardEditorPage = lazy(() =>
  import('@/pages/BoardEditorPage').then((m) => ({
    default: m.BoardEditorPage,
  })),
)
const PublicBoardPage = lazy(() =>
  import('@/pages/PublicBoardPage').then((m) => ({
    default: m.PublicBoardPage,
  })),
)

function PageSpinner() {
  return (
    <div className="flex h-[100dvh] items-center justify-center">
      <Loader2 className="h-6 w-6 animate-spin text-[var(--brand)]" />
    </div>
  )
}

const BASE_PATH = '/apps/whiteboard'

type RouteState =
  | { kind: 'home' }
  | { kind: 'board'; boardId: string }
  | { kind: 'public'; token: string }

function parseRoute(pathname: string): RouteState {
  let rel = pathname
  if (rel.startsWith(BASE_PATH)) {
    rel = rel.slice(BASE_PATH.length)
  }
  const clean = rel.replace(/\/+$/, '') || '/'
  const publicMatch = clean.match(/^\/s\/([^/]+)$/)
  if (publicMatch) {
    return { kind: 'public', token: decodeURIComponent(publicMatch[1]) }
  }
  const boardMatch = clean.match(/^\/boards\/([^/]+)$/)
  if (boardMatch) {
    return { kind: 'board', boardId: decodeURIComponent(boardMatch[1]) }
  }
  return { kind: 'home' }
}

function WorkspaceApp({
  route,
  navigate,
}: {
  route: Exclude<RouteState, { kind: 'public' }>
  navigate: (next: RouteState) => void
}) {
  const { status, theme } = useHost()
  const { locale, t } = useLocale()

  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null)
  const [authError, setAuthError] = useState(false)
  const [spaces, setSpaces] = useState<SpaceDTO[]>([])
  const [boards, setBoards] = useState<BoardSummaryDTO[]>([])
  const [templates, setTemplates] = useState<TemplateItemDTO[]>([])
  const [trashCount, setTrashCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [hasLoaded, setHasLoaded] = useState(false)

  const [selectedTab, setSelectedTab] = useState<'all' | 'starred'>('all')
  const [selectedSpaceId, setSelectedSpaceId] = useState('all')
  const [search, setSearch] = useState('')

  // Drawers & Modals
  const [boardDrawerOpen, setBoardDrawerOpen] = useState(false)
  const [editingBoard, setEditingBoard] = useState<BoardSummaryDTO | null>(null)
  const [spaceDrawerOpen, setSpaceDrawerOpen] = useState(false)
  const [editingSpace, setEditingSpace] = useState<SpaceDTO | null>(null)
  const [templateDrawerOpen, setTemplateDrawerOpen] = useState(false)
  const [shareBoard, setShareBoard] = useState<BoardSummaryDTO | null>(null)
  const [editorPatch, setEditorPatch] = useState<BoardDetailDTO | null>(null)

  const loadWorkspace = useCallback(async () => {
    setLoading(true)
    try {
      const isTrash = selectedSpaceId === 'trash'
      const [me, spRes, bRes, tplRes] = await Promise.all([
        whiteboardApi.me(),
        whiteboardApi.listSpaces(),
        whiteboardApi.listBoards({
          spaceId:
            isTrash || selectedSpaceId === 'all' ? undefined : selectedSpaceId,
          search: search.trim() || undefined,
          starred: !isTrash && selectedTab === 'starred' ? true : undefined,
          trash: isTrash ? true : undefined,
        }),
        whiteboardApi.listTemplates(),
      ])
      setCurrentUser(me)
      setSpaces(spRes.spaces)
      setBoards(bRes.boards)
      setTrashCount(bRes.trashCount ?? spRes.trashCount)
      setTemplates(tplRes.templates)
      setAuthError(false)
      setHasLoaded(true)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthError(true)
      }
    } finally {
      setLoading(false)
    }
  }, [selectedSpaceId, search, selectedTab])

  useEffect(() => {
    if (status === 'loading') return
    void loadWorkspace()
  }, [status, loadWorkspace])

  const handleSubmitBoard = async (payload: {
    id?: string
    title: string
    description: string
    spaceId: string
    template: BoardTemplate
    customTemplateId?: string
    accessMode: AccessMode
    editorIds: number[]
  }) => {
    if (payload.id) {
      const updated = await whiteboardApi.updateBoard(payload.id, {
        title: payload.title,
        description: payload.description,
        spaceId: payload.spaceId,
        ...(editingBoard?.canManage
          ? {
              accessMode: payload.accessMode,
              editorIds: payload.editorIds,
            }
          : {}),
      })
      setEditorPatch(updated)
      await showToast('success', t('boardUpdated'))
      await loadWorkspace()
    } else {
      const created = await whiteboardApi.createBoard({
        title: payload.title,
        description: payload.description,
        spaceId: payload.spaceId,
        template: payload.template,
        customTemplateId: payload.customTemplateId,
        accessMode: payload.accessMode,
        editorIds: payload.editorIds,
      })
      await showToast('success', t('boardCreated'))
      await loadWorkspace()
      navigate({ kind: 'board', boardId: created.id })
    }
  }

  const handleUseTemplate = async (tpl: TemplateItemDTO) => {
    const title = locale === 'en' && tpl.nameEn ? tpl.nameEn : tpl.name
    const spaceId =
      selectedSpaceId !== 'all' &&
      selectedSpaceId !== 'uncategorized' &&
      selectedSpaceId !== 'trash'
        ? selectedSpaceId
        : ''
    const created = await whiteboardApi.createBoard({
      title,
      description:
        locale === 'en' && tpl.descriptionEn
          ? tpl.descriptionEn
          : tpl.description,
      spaceId,
      template: tpl.builtIn ? ((tpl.key as BoardTemplate) || 'blank') : undefined,
      customTemplateId: tpl.builtIn ? undefined : tpl.id,
    })
    await showToast('success', t('boardCreated'))
    await loadWorkspace()
    navigate({ kind: 'board', boardId: created.id })
  }

  const handleDeleteTemplate = async (tpl: TemplateItemDTO) => {
    try {
      await whiteboardApi.deleteTemplate(tpl.id)
      await showToast('success', t('templateDeleted'))
      await loadWorkspace()
    } catch (err) {
      await showToast('error', (err as Error).message || t('saveFailed'))
    }
  }

  const handleDuplicateBoard = async (board: BoardSummaryDTO) => {
    try {
      const suffix = locale === 'zh' ? ' (副本)' : ' (Copy)'
      const created = await whiteboardApi.duplicateBoard(
        board.id,
        `${board.title}${suffix}`,
      )
      await showToast('success', t('boardDuplicated'))
      await loadWorkspace()
      navigate({ kind: 'board', boardId: created.id })
    } catch (err) {
      await showToast('error', (err as Error).message || t('saveFailed'))
    }
  }

  const handleSubmitSpace = async (payload: {
    id?: string
    name: string
    description: string
    color: string
  }) => {
    if (payload.id) {
      await whiteboardApi.updateSpace(payload.id, {
        name: payload.name,
        description: payload.description,
        color: payload.color,
      })
      await showToast('success', t('spaceUpdated'))
    } else {
      await whiteboardApi.createSpace({
        name: payload.name,
        description: payload.description,
        color: payload.color,
      })
      await showToast('success', t('spaceCreated'))
    }
    await loadWorkspace()
  }

  const handleDeleteSpace = async (space: SpaceDTO) => {
    const ok = await confirmAction({
      title: t('deleteSpaceConfirmTitle'),
      content: t('deleteSpaceConfirmBody', { name: space.name }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await whiteboardApi.deleteSpace(space.id)
      if (selectedSpaceId === space.id) {
        setSelectedSpaceId('all')
      }
      await showToast('success', t('spaceDeleted'))
      await loadWorkspace()
    } catch (err) {
      await showToast('error', (err as Error).message || t('saveFailed'))
    }
  }

  const handleToggleStar = async (board: BoardSummaryDTO) => {
    try {
      const updated = await whiteboardApi.updateBoard(board.id, {
        starred: !board.starred,
      })
      setBoards((prev) =>
        prev.map((b) =>
          b.id === board.id ? { ...b, starred: updated.starred } : b,
        ),
      )
      if (selectedTab === 'starred' && !updated.starred) {
        setBoards((prev) => prev.filter((b) => b.id !== board.id))
      }
    } catch (err) {
      await showToast('error', (err as Error).message || t('saveFailed'))
    }
  }

  const handleDeleteBoard = async (board: BoardSummaryDTO) => {
    const ok = await confirmAction({
      title: t('deleteBoardConfirmTitle'),
      content: t('deleteBoardConfirmBody', { name: board.title }),
      okType: 'warning',
    })
    if (!ok) return
    try {
      await whiteboardApi.deleteBoard(board.id)
      await showToast('success', t('boardMovedToTrash'))
      if (route.kind === 'board' && route.boardId === board.id) {
        navigate({ kind: 'home' })
      }
      await loadWorkspace()
    } catch (err) {
      await showToast('error', (err as Error).message || t('saveFailed'))
    }
  }

  const handleRestoreBoard = async (board: BoardSummaryDTO) => {
    const ok = await confirmAction({
      title: t('restoreBoardConfirmTitle'),
      content: t('restoreBoardConfirmBody', { name: board.title }),
      okType: 'primary',
    })
    if (!ok) return
    try {
      await whiteboardApi.restoreBoard(board.id)
      await showToast('success', t('boardRestored'))
      await loadWorkspace()
    } catch (err) {
      await showToast('error', (err as Error).message || t('saveFailed'))
    }
  }

  const handlePermanentDeleteBoard = async (board: BoardSummaryDTO) => {
    const ok = await confirmAction({
      title: t('permanentDeleteConfirmTitle'),
      content: t('permanentDeleteConfirmBody', { name: board.title }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await whiteboardApi.permanentDeleteBoard(board.id)
      await showToast('success', t('boardPermanentlyDeleted'))
      await loadWorkspace()
    } catch (err) {
      await showToast('error', (err as Error).message || t('saveFailed'))
    }
  }

  const handleUpdateShare = async (
    boardId: string,
    payload: {
      enabled?: boolean
      mode?: ShareMode
      password?: string
      resetToken?: boolean
    },
  ) => {
    const res = await whiteboardApi.updateShare(boardId, payload)
    setBoards((prev) =>
      prev.map((b) =>
        b.id === boardId
          ? {
              ...b,
              shareEnabled: res.shareEnabled,
              shareToken: res.shareToken,
              shareMode: res.shareMode,
              shareHasPassword: res.shareHasPassword,
              updatedAt: res.updatedAt,
            }
          : b,
      ),
    )
    setShareBoard((prev) =>
      prev && prev.id === boardId
        ? {
            ...prev,
            shareEnabled: res.shareEnabled,
            shareToken: res.shareToken,
            shareMode: res.shareMode,
            shareHasPassword: res.shareHasPassword,
            updatedAt: res.updatedAt,
          }
        : prev,
    )
    setEditorPatch((prev) =>
      prev && prev.id === boardId
        ? {
            ...prev,
            shareEnabled: res.shareEnabled,
            shareToken: res.shareToken,
            shareMode: res.shareMode,
            shareHasPassword: res.shareHasPassword,
          }
        : ({
            ...(shareBoard ?? ({ id: boardId } as BoardDetailDTO)),
            shareEnabled: res.shareEnabled,
            shareToken: res.shareToken,
            shareMode: res.shareMode,
            shareHasPassword: res.shareHasPassword,
          } as BoardDetailDTO),
    )
  }

  const loadWorkspaceRef = useRef(loadWorkspace)
  loadWorkspaceRef.current = loadWorkspace
  const handleDuplicateBoardRef = useRef(handleDuplicateBoard)
  handleDuplicateBoardRef.current = handleDuplicateBoard
  const handleDeleteBoardRef = useRef(handleDeleteBoard)
  handleDeleteBoardRef.current = handleDeleteBoard

  const handleEditorBack = useCallback(() => {
    navigate({ kind: 'home' })
    void loadWorkspaceRef.current()
  }, [navigate])

  const handleEditorEditMeta = useCallback((b: BoardDetailDTO) => {
    setEditingBoard(b)
    setBoardDrawerOpen(true)
  }, [])

  const handleEditorDuplicate = useCallback((b: BoardDetailDTO) => {
    void handleDuplicateBoardRef.current(b)
  }, [])

  const handleEditorShare = useCallback((b: BoardDetailDTO) => {
    setShareBoard(b)
  }, [])

  const handleEditorDelete = useCallback((b: BoardDetailDTO) => {
    void handleDeleteBoardRef.current(b)
  }, [])

  const handleEditorTemplateSaved = useCallback(() => {
    void loadWorkspaceRef.current()
  }, [])

  const handleEditorBoardChanged = useCallback((b: BoardDetailDTO) => {
    setBoards((prev) => {
      let changed = false
      const next = prev.map((item) => {
        if (item.id !== b.id) return item
        if (
          item.elementCount === b.elementCount &&
          item.updatedAt === b.updatedAt
        ) {
          return item
        }
        changed = true
        return {
          ...item,
          elementCount: b.elementCount,
          updatedAt: b.updatedAt,
        }
      })
      return changed ? next : prev
    })
  }, [])

  if (authError) {
    return (
      <div className="flex h-[100dvh] items-center justify-center px-4">
        <div className="w-full max-w-sm rounded-2xl bg-[var(--block)] p-6 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--fill)] text-[var(--text-2)]">
            <Lock className="h-5 w-5" />
          </div>
          <h2 className="mt-3 text-[15px] font-semibold text-[var(--text)]">
            {t('authRequiredTitle')}
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-3)]">
            {t('authRequiredDesc')}
          </p>
          <button
            type="button"
            onClick={() => void loadWorkspace()}
            className="mt-4 inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white wb-hover-primary"
          >
            {t('retry')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <>
      {route.kind === 'board' ? (
        <Suspense fallback={<PageSpinner />}>
          <BoardEditorPage
            boardId={route.boardId}
            currentUser={currentUser}
            onBack={handleEditorBack}
            onEditMeta={handleEditorEditMeta}
            onDuplicateBoard={handleEditorDuplicate}
            onOpenShare={handleEditorShare}
            onDeleteBoard={handleEditorDelete}
            onTemplateSaved={handleEditorTemplateSaved}
            onBoardChanged={handleEditorBoardChanged}
            externalBoardPatch={editorPatch}
          />
        </Suspense>
      ) : (
        <HomePage
          spaces={spaces}
          boards={boards}
          trashCount={trashCount}
          loading={loading}
          hasLoaded={hasLoaded}
          selectedTab={selectedTab}
          selectedSpaceId={selectedSpaceId}
          search={search}
          onTabChange={setSelectedTab}
          onSpaceChange={setSelectedSpaceId}
          onSearchChange={setSearch}
          onOpenBoard={(b) => navigate({ kind: 'board', boardId: b.id })}
          onCreateBoard={() => {
            setEditingBoard(null)
            setBoardDrawerOpen(true)
          }}
          onOpenTemplates={() => setTemplateDrawerOpen(true)}
          onEditBoard={(b) => {
            setEditingBoard(b)
            setBoardDrawerOpen(true)
          }}
          onDuplicateBoard={(b) => void handleDuplicateBoard(b)}
          onShareBoard={(b) => setShareBoard(b)}
          onToggleStar={(b) => void handleToggleStar(b)}
          onDeleteBoard={(b) => void handleDeleteBoard(b)}
          onRestoreBoard={(b) => void handleRestoreBoard(b)}
          onPermanentDeleteBoard={(b) => void handlePermanentDeleteBoard(b)}
          onCreateSpace={() => {
            setEditingSpace(null)
            setSpaceDrawerOpen(true)
          }}
          onEditSpace={(sp) => {
            setEditingSpace(sp)
            setSpaceDrawerOpen(true)
          }}
          onDeleteSpace={(sp) => void handleDeleteSpace(sp)}
        />
      )}

      <BoardFormDrawer
        open={boardDrawerOpen}
        editingBoard={editingBoard}
        defaultSpaceId={selectedSpaceId}
        spaces={spaces}
        templates={templates}
        onOpenChange={setBoardDrawerOpen}
        onOpenTemplateCenter={() => setTemplateDrawerOpen(true)}
        onSubmit={handleSubmitBoard}
      />

      <TemplateCenterDrawer
        open={templateDrawerOpen}
        templates={templates}
        currentUser={currentUser}
        onOpenChange={setTemplateDrawerOpen}
        onUseTemplate={handleUseTemplate}
        onDeleteTemplate={handleDeleteTemplate}
      />

      <SpaceFormDrawer
        open={spaceDrawerOpen}
        editingSpace={editingSpace}
        onOpenChange={setSpaceDrawerOpen}
        onSubmit={handleSubmitSpace}
      />

      <ShareModal
        board={shareBoard}
        onClose={() => setShareBoard(null)}
        onUpdateShare={handleUpdateShare}
      />

      <FallbackConfirmHost />
      <Toaster theme={theme} position="top-center" richColors />
    </>
  )
}

export default function App() {
  const [route, setRoute] = useState<RouteState>(() =>
    typeof window !== 'undefined'
      ? parseRoute(window.location.pathname)
      : { kind: 'home' },
  )

  useEffect(() => {
    const onPopState = () => {
      setRoute(parseRoute(window.location.pathname))
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const navigate = useCallback((next: RouteState) => {
    setRoute(next)
    if (typeof window === 'undefined') return
    const qs = window.location.search
    let targetPath = `${BASE_PATH}/`
    if (next.kind === 'board') {
      targetPath = `${BASE_PATH}/boards/${encodeURIComponent(next.boardId)}`
    } else if (next.kind === 'public') {
      targetPath = `${BASE_PATH}/s/${encodeURIComponent(next.token)}`
    }
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', `${targetPath}${qs}`)
    }
  }, [])

  if (route.kind === 'public') {
    return (
      <HostProvider skipHost>
        <Suspense fallback={<PageSpinner />}>
          <PublicBoardPage token={route.token} />
        </Suspense>
        <Toaster position="top-center" richColors />
      </HostProvider>
    )
  }

  return (
    <HostProvider>
      <WorkspaceApp route={route} navigate={navigate} />
    </HostProvider>
  )
}
