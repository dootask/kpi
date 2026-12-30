import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import '@excalidraw/excalidraw/index.css'
import { Excalidraw } from '@excalidraw/excalidraw'
import type {
  Collaborator,
  ExcalidrawImperativeAPI,
} from '@excalidraw/excalidraw/types'
import {
  ArrowLeft,
  Check,
  CheckSquare,
  Cloud,
  Copy,
  Download,
  History,
  LayoutTemplate,
  Loader2,
  Lock,
  MessageSquare,
  Minimize2,
  MoreHorizontal,
  Pencil,
  Presentation,
  Share2,
  Trash2,
  Users,
} from 'lucide-react'
import { CommentsDrawer } from '@/components/CommentsDrawer'
import {
  DropdownContent,
  DropdownItem,
  DropdownRoot,
  DropdownSeparator,
  DropdownTrigger,
} from '@/components/DropdownMenu'
import { ExportModal } from '@/components/ExportModal'
import { SaveTemplateDrawer } from '@/components/SaveTemplateDrawer'
import { SnapshotsDrawer } from '@/components/SnapshotsDrawer'
import { whiteboardApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { CollabClient, type CollabStatus } from '@/lib/collab'
import { createWorkspaceTask, showToast, useHost } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  BoardDetailDTO,
  RemoteCollaborator,
  UserProfile,
} from '@/lib/types'

interface ExcalidrawElementLike {
  id: string
  version: number
  versionNonce: number
  isDeleted?: boolean
  [key: string]: unknown
}

function mergeSceneElements(
  local: readonly ExcalidrawElementLike[],
  remote: readonly ExcalidrawElementLike[],
): ExcalidrawElementLike[] {
  const byId = new Map<string, ExcalidrawElementLike>()
  const order: string[] = []
  for (const el of local) {
    byId.set(el.id, el)
    order.push(el.id)
  }
  for (const el of remote) {
    const existing = byId.get(el.id)
    if (!existing) {
      byId.set(el.id, el)
      order.push(el.id)
    } else if (
      el.version > existing.version ||
      (el.version === existing.version && el.versionNonce > existing.versionNonce)
    ) {
      byId.set(el.id, el)
    }
  }
  return order.map((id) => byId.get(id)!).filter(Boolean)
}

function computeSceneFingerprint(
  elements: readonly ExcalidrawElementLike[],
): string {
  let hash = `${elements.length}:`
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i]
    hash += `${el.id}@${el.version}.${el.versionNonce}${el.isDeleted ? 'x' : ''};`
  }
  return hash
}

interface BoardEditorPageProps {
  boardId: string
  currentUser: UserProfile | null
  onBack: () => void
  onEditMeta: (board: BoardDetailDTO) => void
  onDuplicateBoard: (board: BoardDetailDTO) => void
  onOpenShare: (board: BoardDetailDTO) => void
  onDeleteBoard: (board: BoardDetailDTO) => void
  onTemplateSaved?: () => void
  onBoardChanged?: (board: BoardDetailDTO) => void
  externalBoardPatch?: BoardDetailDTO | null
}

export function BoardEditorPage({
  boardId,
  currentUser,
  onBack,
  onEditMeta,
  onDuplicateBoard,
  onOpenShare,
  onDeleteBoard,
  onTemplateSaved,
  onBoardChanged,
  externalBoardPatch,
}: BoardEditorPageProps) {
  const { theme } = useHost()
  const { locale, t } = useLocale()

  const [board, setBoard] = useState<BoardDetailDTO | null>(null)
  const [loading, setLoading] = useState(true)
  const [saveState, setSaveState] = useState<
    'saved' | 'saving' | 'unsaved' | 'error'
  >('saved')
  const [collabStatus, setCollabStatus] = useState<CollabStatus>('connecting')
  const [collaborators, setCollaborators] = useState<RemoteCollaborator[]>([])
  const [selfClientId, setSelfClientId] = useState('')
  const [historyOpen, setHistoryOpen] = useState(false)
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [saveTplOpen, setSaveTplOpen] = useState(false)
  const [presentationMode, setPresentationMode] = useState(false)
  const [commentCount, setCommentCount] = useState(0)

  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null)
  const collabRef = useRef<CollabClient | null>(null)
  const collabMapRef = useRef<Map<string, Collaborator>>(new Map())
  const selfClientIdRef = useRef('')
  const applyingRemoteRef = useRef(false)
  const lastSavedFpRef = useRef('')
  const lastBroadcastFpRef = useRef('')
  const saveTimerRef = useRef<number | null>(null)
  const lastPointerSentRef = useRef(0)
  const lastSceneSentRef = useRef(0)
  const onBackRef = useRef(onBack)
  onBackRef.current = onBack
  const onBoardChangedRef = useRef(onBoardChanged)
  onBoardChangedRef.current = onBoardChanged
  const onTemplateSavedRef = useRef(onTemplateSaved)
  onTemplateSavedRef.current = onTemplateSaved

  const canEdit = board ? board.canEdit : true

  const stableBack = useCallback(() => {
    onBackRef.current()
  }, [])

  // Register native back to return to list (keep desktop Esc inside Excalidraw)
  useBackLayer(true, stableBack, { escape: false })
  // Presentation mode exits cleanly on Esc / native back via centralized stack
  useBackLayer(presentationMode, () => setPresentationMode(false), {
    escape: true,
  })

  useEffect(() => {
    if (externalBoardPatch && externalBoardPatch.id === boardId) {
      setBoard((prev) =>
        prev
          ? {
              ...prev,
              title: externalBoardPatch.title,
              description: externalBoardPatch.description,
              spaceId: externalBoardPatch.spaceId,
              starred: externalBoardPatch.starred,
              accessMode: externalBoardPatch.accessMode,
              editorIds: externalBoardPatch.editorIds,
              canEdit: externalBoardPatch.canEdit,
              canManage: externalBoardPatch.canManage,
              shareEnabled: externalBoardPatch.shareEnabled,
              shareToken: externalBoardPatch.shareToken,
              shareMode: externalBoardPatch.shareMode,
              shareHasPassword: externalBoardPatch.shareHasPassword,
            }
          : prev,
      )
    }
  }, [externalBoardPatch, boardId])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    Promise.all([
      whiteboardApi.getBoard(boardId),
      whiteboardApi.listComments(boardId).catch(() => []),
    ])
      .then(([detail, comments]) => {
        if (cancelled) return
        setBoard(detail)
        setCommentCount(comments.length)
        const elems = Array.isArray(detail.elements)
          ? (detail.elements as ExcalidrawElementLike[])
          : []
        const fp = computeSceneFingerprint(elems)
        lastSavedFpRef.current = fp
        lastBroadcastFpRef.current = fp
        setSaveState('saved')
      })
      .catch(async (err) => {
        if (!cancelled) {
          await showToast(
            'error',
            (err as Error).message || 'Failed to load board',
          )
          onBackRef.current()
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [boardId])

  const flushCollaboratorsToCanvas = useCallback(() => {
    const api = apiRef.current
    if (!api) return
    api.updateScene({
      collaborators: new Map(collabMapRef.current) as never,
    })
  }, [])

  const handleExcalidrawApi = useCallback(
    (api: ExcalidrawImperativeAPI) => {
      apiRef.current = api
      flushCollaboratorsToCanvas()
    },
    [flushCollaboratorsToCanvas],
  )

  useEffect(() => {
    if (!boardId) return
    const client = new CollabClient(boardId, {
      onStatusChange: (st) => setCollabStatus(st),
      onPresence: (list, myId) => {
        selfClientIdRef.current = myId
        setSelfClientId(myId)
        setCollaborators(list)

        const nextMap = new Map<string, Collaborator>()
        for (const peer of list) {
          if (peer.clientId === myId) continue
          const prev = collabMapRef.current.get(peer.clientId)
          nextMap.set(peer.clientId, {
            id: peer.clientId,
            username: peer.nickname,
            avatarUrl: peer.avatar,
            color: {
              background: peer.color,
              stroke: peer.color,
            },
            pointer: peer.pointer
              ? {
                  x: peer.pointer.x,
                  y: peer.pointer.y,
                  tool: peer.pointer.tool ?? 'pointer',
                }
              : prev?.pointer,
            button: peer.pointer?.button ?? prev?.button,
          })
        }
        collabMapRef.current = nextMap
        flushCollaboratorsToCanvas()
      },
      onCursor: (msg) => {
        if (msg.clientId === selfClientIdRef.current) return
        const prev = collabMapRef.current.get(msg.clientId)
        collabMapRef.current.set(msg.clientId, {
          ...prev,
          id: msg.clientId,
          username: msg.nickname || prev?.username || '',
          avatarUrl: msg.avatar || prev?.avatarUrl,
          color: {
            background: msg.color,
            stroke: msg.color,
          },
          pointer: msg.pointer
            ? {
                x: msg.pointer.x,
                y: msg.pointer.y,
                tool: msg.pointer.tool ?? 'pointer',
              }
            : prev?.pointer,
          button: msg.pointer?.button ?? prev?.button,
          selectedElementIds: msg.selectedElementIds as never,
        })
        flushCollaboratorsToCanvas()
      },
      onSceneUpdate: (remoteElements) => {
        const api = apiRef.current
        if (!api) return
        const current =
          api.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[]
        const merged = mergeSceneElements(
          current,
          remoteElements as ExcalidrawElementLike[],
        )
        const nextFp = computeSceneFingerprint(merged)
        if (nextFp === lastBroadcastFpRef.current) return
        applyingRemoteRef.current = true
        lastBroadcastFpRef.current = nextFp
        lastSavedFpRef.current = nextFp
        api.updateScene({ elements: merged as never })
        window.setTimeout(() => {
          applyingRemoteRef.current = false
        }, 0)
      },
      onSceneRestore: (payload) => {
        const api = apiRef.current
        if (!api) return
        const elems = (payload.elements ?? []) as ExcalidrawElementLike[]
        const nextFp = computeSceneFingerprint(elems)
        applyingRemoteRef.current = true
        lastBroadcastFpRef.current = nextFp
        lastSavedFpRef.current = nextFp
        api.updateScene({ elements: elems as never })
        window.setTimeout(() => {
          applyingRemoteRef.current = false
        }, 0)
      },
    })
    collabRef.current = client
    void client.connect()

    return () => {
      client.close()
      collabRef.current = null
      collabMapRef.current.clear()
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
        saveTimerRef.current = null
      }
    }
  }, [boardId, flushCollaboratorsToCanvas])

  const persistSceneNow = useCallback(
    async (
      elements: readonly ExcalidrawElementLike[],
      appState: Record<string, unknown>,
      files: Record<string, unknown>,
      fp: string,
    ) => {
      setSaveState('saving')
      try {
        const safeAppState = {
          viewBackgroundColor: appState.viewBackgroundColor,
          gridSize: appState.gridSize,
        }
        const saved = await whiteboardApi.saveScene(boardId, {
          elements,
          appState: safeAppState,
          files,
        })
        lastSavedFpRef.current = fp
        setSaveState('saved')
        setBoard((prev) => {
          if (!prev) return prev
          const updated: BoardDetailDTO = {
            ...prev,
            version: saved.version,
            elementCount: saved.elementCount,
            updatedAt: saved.updatedAt,
          }
          onBoardChangedRef.current?.(updated)
          return updated
        })
      } catch {
        setSaveState('error')
      }
    },
    [boardId],
  )

  const handleCanvasChange = useCallback(
    (
      elements: readonly unknown[],
      appState: Record<string, unknown>,
      files: Record<string, unknown>,
    ) => {
      if (applyingRemoteRef.current || !canEdit || presentationMode) return
      const typedElems = elements as readonly ExcalidrawElementLike[]
      const fp = computeSceneFingerprint(typedElems)

      if (fp !== lastBroadcastFpRef.current) {
        const now = Date.now()
        if (now - lastSceneSentRef.current >= 120) {
          lastSceneSentRef.current = now
          lastBroadcastFpRef.current = fp
          collabRef.current?.sendSceneUpdate(typedElems)
        }
      }

      if (fp === lastSavedFpRef.current) return
      setSaveState('unsaved')

      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
      }
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null
        if (fp !== lastBroadcastFpRef.current) {
          lastBroadcastFpRef.current = fp
          collabRef.current?.sendSceneUpdate(typedElems)
        }
        void persistSceneNow(typedElems, appState, files, fp)
      }, 1200)
    },
    [persistSceneNow, canEdit, presentationMode],
  )

  const handlePointerUpdate = useCallback(
    (payload: {
      pointer: { x: number; y: number; tool?: 'pointer' | 'laser' }
      button: 'up' | 'down'
    }) => {
      const now = Date.now()
      if (now - lastPointerSentRef.current < 50) return
      lastPointerSentRef.current = now
      const selected = apiRef.current?.getAppState().selectedElementIds as
        | Record<string, boolean>
        | undefined
      collabRef.current?.sendCursor(
        {
          x: payload.pointer.x,
          y: payload.pointer.y,
          button: payload.button,
          tool: payload.pointer.tool ?? 'pointer',
        },
        selected,
      )
    },
    [],
  )

  const handleCreateTask = async () => {
    if (!board) return
    const url =
      typeof window !== 'undefined'
        ? `${window.location.origin}/apps/whiteboard/boards/${encodeURIComponent(board.id)}`
        : ''
    const lines = [
      t('taskPrefillBoardLine', { title: board.title }),
      ...(board.description ? [board.description] : []),
      t('taskPrefillElementsLine', { count: board.elementCount }),
      '',
      t('taskPrefillLinkLine', { url }),
    ]
    await createWorkspaceTask({
      name: board.title,
      content: lines.join('\n'),
    })
  }

  const handleSaveAsTemplate = async (payload: {
    name: string
    description: string
    scope: 'team' | 'personal'
  }) => {
    const api = apiRef.current
    const elements = api ? api.getSceneElements() : board?.elements ?? []
    await whiteboardApi.createTemplate({
      name: payload.name,
      description: payload.description,
      scope: payload.scope,
      elements,
    })
    await showToast('success', t('templateSaved'))
    onTemplateSavedRef.current?.()
  }

  const handleRestored = (restored: BoardDetailDTO) => {
    setBoard(restored)
    onBoardChangedRef.current?.(restored)
    const api = apiRef.current
    if (api) {
      const elems = (restored.elements ?? []) as ExcalidrawElementLike[]
      const fp = computeSceneFingerprint(elems)
      applyingRemoteRef.current = true
      lastSavedFpRef.current = fp
      lastBroadcastFpRef.current = fp
      api.updateScene({ elements: elems as never })
      window.setTimeout(() => {
        applyingRemoteRef.current = false
      }, 0)
    }
  }

  const initialData = useMemo(() => {
    if (!board) return undefined
    return {
      elements: (Array.isArray(board.elements) ? board.elements : []) as never,
      appState: {
        ...(board.appState ?? {}),
        theme,
        collaborators: new Map(),
      } as never,
      files: (board.files ?? {}) as never,
      scrollToContent: true,
    }
  }, [board?.id])

  const uiOptions = useMemo(
    () => ({
      canvasActions: {
        changeViewBackgroundColor: canEdit,
        clearCanvas: canEdit,
        export: { saveFileToDisk: true },
        loadScene: canEdit,
        saveToActiveFile: false,
        toggleTheme: false,
      },
    }),
    [canEdit],
  )

  const handleExcalidrawChange = useCallback(
    (elems: readonly unknown[], state: unknown, files: unknown) => {
      handleCanvasChange(
        elems,
        state as Record<string, unknown>,
        files as Record<string, unknown>,
      )
    },
    [handleCanvasChange],
  )

  const handleExcalidrawPointer = useCallback(
    (payload: unknown) => {
      handlePointerUpdate(
        payload as {
          pointer: { x: number; y: number; tool?: 'pointer' | 'laser' }
          button: 'up' | 'down'
        },
      )
    },
    [handlePointerUpdate],
  )

  const otherOnline = collaborators.filter((c) => c.clientId !== selfClientId)
  const onlineTotal = Math.max(1, collaborators.length)

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-[var(--canvas)]">
      {/* Immersive editor header (hidden during Presentation Mode) */}
      {!presentationMode && (
        <header className="wb-header flex shrink-0 items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              type="button"
              onClick={stableBack}
              aria-label={t('back')}
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1 rounded-lg bg-[var(--block)] px-2 sm:px-2.5 text-[13px] font-medium text-[var(--text)] whitespace-nowrap transition-colors wb-hover-block"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">{t('back')}</span>
            </button>

            <button
              type="button"
              onClick={() => board && canEdit && onEditMeta(board)}
              title={board?.title}
              className={`min-w-0 flex-1 md:flex-initial truncate rounded-lg px-1.5 sm:px-2 py-1 text-left text-[15px] font-semibold text-[var(--text)] transition-colors ${
                canEdit ? 'wb-hover-fill' : 'cursor-default'
              }`}
            >
              {board?.title || '...'}
            </button>

            {!canEdit ? (
              <span
                title={t('readonlyBadge')}
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--warning-soft)] px-1.5 md:px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)] whitespace-nowrap"
              >
                <Lock className="h-3 w-3 shrink-0" />
                <span className="hidden md:inline">{t('readonlyBadge')}</span>
              </span>
            ) : (
              <span className="hidden lg:inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-3)] whitespace-nowrap">
                {saveState === 'saving' ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    <span>{t('saving')}</span>
                  </>
                ) : saveState === 'saved' ? (
                  <>
                    <Check className="h-3 w-3 text-[var(--primary-text)]" />
                    <span>{t('saved')}</span>
                  </>
                ) : saveState === 'unsaved' ? (
                  <>
                    <Cloud className="h-3 w-3" />
                    <span>{t('unsaved')}</span>
                  </>
                ) : (
                  <span className="text-[var(--danger-text)]">
                    {t('saveFailed')}
                  </span>
                )}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {/* Compact online weak indicator on mobile only when multi-user active */}
            {onlineTotal > 1 && (
              <span
                title={t('onlineCount', { count: onlineTotal })}
                className="inline-flex md:hidden h-[var(--capsule-height,30px)] items-center gap-1 rounded-lg bg-[var(--block)] px-2 text-xs text-[var(--text-2)] select-none"
              >
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--brand)]" />
                <span className="tabular-nums font-medium">{onlineTotal}</span>
              </span>
            )}

            {/* Desktop (>=768px) Online collaborators pill */}
            <div
              title={
                collabStatus === 'connected'
                  ? t('collabConnected')
                  : collabStatus === 'reconnecting'
                    ? t('collabReconnecting')
                    : t('collabOffline')
              }
              className="hidden md:inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--block)] px-2.5 text-xs text-[var(--text-2)] select-none"
            >
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  collabStatus === 'connected'
                    ? 'bg-[var(--brand)]'
                    : collabStatus === 'reconnecting'
                      ? 'bg-[var(--warning)] animate-pulse'
                      : 'bg-[var(--text-4)]'
                }`}
              />
              {otherOnline.length > 0 ? (
                <div className="flex items-center -space-x-1.5">
                  {otherOnline.slice(0, 3).map((peer) => (
                    <span
                      key={peer.clientId}
                      title={peer.nickname}
                      className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold text-white ring-2 ring-[var(--block)]"
                      style={{ backgroundColor: peer.color }}
                    >
                      {(peer.nickname || '?').slice(0, 1).toUpperCase()}
                    </span>
                  ))}
                </div>
              ) : (
                <Users className="h-3.5 w-3.5 text-[var(--text-3)]" />
              )}
              <span className="tabular-nums font-medium">{onlineTotal}</span>
            </div>

            {/* Desktop (>=768px) Presentation Mode button */}
            <button
              type="button"
              onClick={() => setPresentationMode(true)}
              title={t('presentationMode')}
              className="hidden md:inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] whitespace-nowrap transition-colors wb-hover-block"
            >
              <Presentation className="h-3.5 w-3.5 shrink-0 text-[var(--text-2)]" />
              <span className="hidden xl:inline leading-none">
                {t('presentationMode')}
              </span>
            </button>

            {/* Desktop (>=768px) Comments button */}
            <button
              type="button"
              onClick={() => setCommentsOpen(true)}
              title={t('commentsTitle')}
              className="hidden md:inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] whitespace-nowrap transition-colors wb-hover-block"
            >
              <MessageSquare className="h-3.5 w-3.5 shrink-0 text-[var(--text-2)]" />
              {commentCount > 0 && (
                <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                  <span>{commentCount}</span>
                </span>
              )}
            </button>

            {/* Desktop (>=768px) History Snapshots button */}
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              title={t('historyTitle')}
              className="hidden md:inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] whitespace-nowrap transition-colors wb-hover-block"
            >
              <History className="h-3.5 w-3.5 shrink-0 text-[var(--text-2)]" />
              <span className="hidden lg:inline leading-none">
                {t('historyTitle')}
              </span>
            </button>

            {/* Desktop (>=768px) Share button */}
            <button
              type="button"
              onClick={() => board && onOpenShare(board)}
              className={`hidden md:inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                board?.shareEnabled
                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                  : 'bg-[var(--brand)] text-white wb-hover-primary'
              }`}
            >
              <Share2 className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{t('shareBoard')}</span>
            </button>

            {/* More actions dropdown (mobile houses Share/Comments/History cleanly to keep title readable) */}
            <DropdownRoot>
              <DropdownTrigger asChild>
                <button
                  type="button"
                  aria-label={t('more')}
                  className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] items-center justify-center rounded-lg bg-[var(--block)] text-[var(--text-2)] transition-colors wb-hover-block hover:text-[var(--text)]"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              </DropdownTrigger>
              <DropdownContent>
                <div className="md:hidden">
                  <DropdownItem
                    icon={<Share2 className="h-4 w-4" />}
                    label={t('shareBoard')}
                    onSelect={() => board && onOpenShare(board)}
                  />
                  <DropdownItem
                    icon={<MessageSquare className="h-4 w-4" />}
                    label={
                      commentCount > 0
                        ? `${t('commentsTitle')} (${commentCount})`
                        : t('commentsTitle')
                    }
                    onSelect={() => setCommentsOpen(true)}
                  />
                  <DropdownItem
                    icon={<History className="h-4 w-4" />}
                    label={t('historyTitle')}
                    onSelect={() => setHistoryOpen(true)}
                  />
                  <DropdownSeparator />
                </div>
                {canEdit && (
                  <DropdownItem
                    icon={<Pencil className="h-4 w-4" />}
                    label={t('editBoard')}
                    onSelect={() => board && onEditMeta(board)}
                  />
                )}
                <DropdownItem
                  icon={<Download className="h-4 w-4" />}
                  label={t('exportTitle')}
                  onSelect={() => setExportOpen(true)}
                />
                <DropdownItem
                  icon={<Presentation className="h-4 w-4" />}
                  label={t('presentationMode')}
                  onSelect={() => setPresentationMode(true)}
                />
                <DropdownSeparator />
                <DropdownItem
                  icon={<Copy className="h-4 w-4" />}
                  label={t('duplicateBoard')}
                  onSelect={() => board && onDuplicateBoard(board)}
                />
                <DropdownItem
                  icon={<LayoutTemplate className="h-4 w-4" />}
                  label={t('saveAsTemplate')}
                  onSelect={() => setSaveTplOpen(true)}
                />
                <DropdownItem
                  icon={<CheckSquare className="h-4 w-4" />}
                  label={t('createTask')}
                  onSelect={() => void handleCreateTask()}
                />
                {board && (board.canManage || board.canEdit) && (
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
        </header>
      )}

      {/* Infinite Excalidraw Canvas */}
      <div
        className={`wb-excalidraw-shell relative min-h-0 flex-1 overflow-hidden ${
          presentationMode
            ? 'p-0'
            : 'px-0 pb-[var(--safe-area-bottom,0px)] md:px-4 md:pb-[calc(14px+var(--safe-area-bottom,0px))]'
        }`}
      >
        <div
          className={`h-full w-full overflow-hidden bg-[var(--block)] ${
            presentationMode ? '' : 'md:rounded-2xl'
          }`}
        >
          {loading || !board ? (
            <div className="flex h-full w-full items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-[var(--brand)]" />
            </div>
          ) : (
            <Excalidraw
              key={board.id}
              excalidrawAPI={handleExcalidrawApi}
              initialData={initialData}
              theme={theme}
              langCode={locale === 'zh' ? 'zh-CN' : 'en'}
              viewModeEnabled={!canEdit || presentationMode}
              zenModeEnabled={presentationMode}
              isCollaborating={collaborators.length > 1}
              onChange={handleExcalidrawChange}
              onPointerUpdate={handleExcalidrawPointer}
              UIOptions={uiOptions}
            />
          )}
        </div>

        {/* Floating exit pill in Presentation Mode */}
        {presentationMode && (
          <div className="fixed bottom-[calc(20px+var(--safe-area-bottom,0px))] right-5 z-40 flex items-center gap-2 rounded-full bg-[var(--overlay)]/95 px-3 py-1.5 backdrop-blur-md" style={{ boxShadow: 'var(--overlay-shadow)' }}>
            <span className="max-w-[180px] truncate text-xs font-medium text-[var(--text-2)]">
              {board?.title}
            </span>
            <button
              type="button"
              onClick={() => setPresentationMode(false)}
              className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white whitespace-nowrap wb-hover-primary"
            >
              <Minimize2 className="h-3.5 w-3.5 shrink-0" />
              <span>{t('exitPresentation')}</span>
            </button>
          </div>
        )}
      </div>

      {/* Drawers & Export Modal */}
      <SnapshotsDrawer
        open={historyOpen}
        boardId={boardId}
        canEdit={canEdit}
        onOpenChange={setHistoryOpen}
        onRestored={handleRestored}
      />

      <CommentsDrawer
        open={commentsOpen}
        boardId={boardId}
        boardTitle={board?.title}
        currentUser={currentUser}
        onOpenChange={setCommentsOpen}
        onCountChange={setCommentCount}
      />

      <SaveTemplateDrawer
        open={saveTplOpen}
        defaultName={board?.title || ''}
        defaultDescription={board?.description || ''}
        onOpenChange={setSaveTplOpen}
        onSubmit={handleSaveAsTemplate}
      />

      <ExportModal
        open={exportOpen}
        boardTitle={board?.title || 'whiteboard'}
        defaultTheme={theme}
        getApi={() => apiRef.current}
        onClose={() => setExportOpen(false)}
      />
    </div>
  )
}
