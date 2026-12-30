import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import '@excalidraw/excalidraw/index.css'
import { Excalidraw } from '@excalidraw/excalidraw'
import type {
  Collaborator,
  ExcalidrawImperativeAPI,
} from '@excalidraw/excalidraw/types'
import {
  AlertCircle,
  Check,
  Cloud,
  Download,
  KeyRound,
  Loader2,
  MessageSquare,
  Users,
} from 'lucide-react'
import { BrandIcon } from '@/components/BrandIcon'
import { CommentsDrawer } from '@/components/CommentsDrawer'
import { ExportModal } from '@/components/ExportModal'
import { whiteboardApi } from '@/lib/api'
import { CollabClient, type CollabStatus } from '@/lib/collab'
import { applyDocumentTheme } from '@/lib/dootask'
import { parseEmbedSearchParams } from '@/lib/embed'
import { setAppLocale, useLocale } from '@/lib/i18n'
import type { PublicBoardDTO, RemoteCollaborator } from '@/lib/types'

interface ExcalidrawElementLike {
  id: string
  version: number
  versionNonce: number
  isDeleted?: boolean
  [key: string]: unknown
}

function mergeElements(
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

function fingerprint(elements: readonly ExcalidrawElementLike[]): string {
  let hash = `${elements.length}:`
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i]
    hash += `${el.id}@${el.version}.${el.versionNonce}${el.isDeleted ? 'x' : ''};`
  }
  return hash
}

function ticketStorageKey(token: string) {
  return `wb:guest_ticket:${token}`
}

export function PublicBoardPage({ token }: { token: string }) {
  const { locale, t } = useLocale()
  const embedRootRef = useRef<HTMLDivElement | null>(null)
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

  const [embedParams, setEmbedParams] = useState(() =>
    typeof window !== 'undefined'
      ? parseEmbedSearchParams(window.location.search)
      : { embed: false, hideHeader: false, theme: null, lang: null },
  )
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light'
    const p = parseEmbedSearchParams(window.location.search)
    if (p.theme) return p.theme
    return window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light'
  })

  const [ticket, setTicket] = useState<string>(() => {
    if (typeof window === 'undefined') return ''
    try {
      return window.sessionStorage.getItem(ticketStorageKey(token)) || ''
    } catch {
      return ''
    }
  })
  const [guestName, setGuestName] = useState<string>(() => {
    if (typeof window === 'undefined') return ''
    try {
      return window.localStorage.getItem('wb:guest_name') || ''
    } catch {
      return ''
    }
  })
  const guestNameRef = useRef(guestName)
  guestNameRef.current = guestName
  const [passInput, setPassInput] = useState('')
  const [passError, setPassError] = useState('')
  const [verifying, setVerifying] = useState(false)

  const [board, setBoard] = useState<PublicBoardDTO | null>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [commentCount, setCommentCount] = useState(0)
  const [exportOpen, setExportOpen] = useState(false)
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'unsaved'>('saved')
  const [collabStatus, setCollabStatus] = useState<CollabStatus>('offline')
  const [collaborators, setCollaborators] = useState<RemoteCollaborator[]>([])

  const handleGuestNameChange = (next: string) => {
    setGuestName(next)
    try {
      window.localStorage.setItem('wb:guest_name', next)
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    const parsed = parseEmbedSearchParams(window.location.search)
    setEmbedParams(parsed)
    const root = document.documentElement
    if (parsed.theme) {
      setResolvedTheme(applyDocumentTheme(parsed.theme))
    } else {
      const mq = window.matchMedia('(prefers-color-scheme: dark)')
      setResolvedTheme(applyDocumentTheme(mq.matches ? 'dark' : 'light'))
    }
    if (parsed.embed) {
      root.classList.add('wb-embed')
      root.style.background = 'transparent'
      document.body.style.background = 'transparent'
    }
    if (parsed.lang) {
      setAppLocale(parsed.lang)
    }
  }, [token])

  // Auto-report content height in iframe embed mode (50ms debounce)
  useEffect(() => {
    if (
      !embedParams.embed ||
      typeof window === 'undefined' ||
      window.parent === window
    ) {
      return
    }
    const el = embedRootRef.current
    if (!el) return

    let timer: ReturnType<typeof setTimeout> | null = null
    let lastHeight = -1

    const reportHeight = () => {
      const next = Math.ceil(el.getBoundingClientRect().height)
      if (next > 0 && next !== lastHeight) {
        lastHeight = next
        window.parent.postMessage(
          { type: 'dootask:whiteboard:resize', height: next },
          '*',
        )
      }
    }

    const scheduleReport = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(reportHeight, 50)
    }

    reportHeight()
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(scheduleReport)
        : null
    observer?.observe(el)
    window.addEventListener('resize', scheduleReport)

    return () => {
      if (timer) clearTimeout(timer)
      observer?.disconnect()
      window.removeEventListener('resize', scheduleReport)
    }
  }, [embedParams.embed, board])

  const loadBoard = useCallback(
    async (activeTicket: string) => {
      setLoading(true)
      setNotFound(false)
      try {
        const data = await whiteboardApi.getPublicBoard(token, activeTicket)
        setBoard(data)
        if (!data.requiresPassword) {
          const elems = Array.isArray(data.elements)
            ? (data.elements as ExcalidrawElementLike[])
            : []
          const fp = fingerprint(elems)
          lastSavedFpRef.current = fp
          lastBroadcastFpRef.current = fp
          if (data.shareMode === 'comment' || data.shareMode === 'edit') {
            whiteboardApi
              .listPublicComments(token, activeTicket)
              .then((list) => setCommentCount(list.length))
              .catch(() => {})
          }
        }
      } catch {
        setNotFound(true)
      } finally {
        setLoading(false)
      }
    },
    [token],
  )

  useEffect(() => {
    void loadBoard(ticket)
  }, [loadBoard, ticket])

  const handleVerifyPasscode = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!passInput.trim() || verifying) return
    setVerifying(true)
    setPassError('')
    try {
      const res = await whiteboardApi.verifyPublicPasscode(
        token,
        passInput.trim(),
      )
      if (res.verified && res.ticket) {
        try {
          window.sessionStorage.setItem(ticketStorageKey(token), res.ticket)
        } catch {
          // ignore
        }
        setTicket(res.ticket)
        setPassInput('')
      } else {
        setPassError(t('passcodeWrong'))
      }
    } catch {
      setPassError(t('passcodeWrong'))
    } finally {
      setVerifying(false)
    }
  }

  const canGuestComment =
    Boolean(board) &&
    !board!.requiresPassword &&
    (board!.shareMode === 'comment' || board!.shareMode === 'edit')
  const canGuestEdit =
    Boolean(board) && !board!.requiresPassword && board!.shareMode === 'edit'

  // Guest real-time WebSocket co-editing when shareMode === 'edit'
  const flushCollaborators = useCallback(() => {
    const api = apiRef.current
    if (!api) return
    api.updateScene({
      collaborators: new Map(collabMapRef.current) as never,
    })
  }, [])

  const handleGuestExcalidrawApi = useCallback(
    (api: ExcalidrawImperativeAPI) => {
      apiRef.current = api
      flushCollaborators()
    },
    [flushCollaborators],
  )

  useEffect(() => {
    if (!canGuestEdit || !board?.id) return
    const client = new CollabClient(
      board.id,
      {
        onStatusChange: (st) => setCollabStatus(st),
        onPresence: (list, myId) => {
          selfClientIdRef.current = myId
          setCollaborators(list)
          const nextMap = new Map<string, Collaborator>()
          for (const peer of list) {
            if (peer.clientId === myId) continue
            const prev = collabMapRef.current.get(peer.clientId)
            nextMap.set(peer.clientId, {
              id: peer.clientId,
              username: peer.nickname,
              avatarUrl: peer.avatar,
              color: { background: peer.color, stroke: peer.color },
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
          flushCollaborators()
        },
        onCursor: (msg) => {
          if (msg.clientId === selfClientIdRef.current) return
          const prev = collabMapRef.current.get(msg.clientId)
          collabMapRef.current.set(msg.clientId, {
            ...prev,
            id: msg.clientId,
            username: msg.nickname || prev?.username || '',
            avatarUrl: msg.avatar || prev?.avatarUrl,
            color: { background: msg.color, stroke: msg.color },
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
          flushCollaborators()
        },
        onSceneUpdate: (remoteElements) => {
          const api = apiRef.current
          if (!api) return
          const cur =
            api.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[]
          const merged = mergeElements(
            cur,
            remoteElements as ExcalidrawElementLike[],
          )
          const fp = fingerprint(merged)
          if (fp === lastBroadcastFpRef.current) return
          applyingRemoteRef.current = true
          lastBroadcastFpRef.current = fp
          lastSavedFpRef.current = fp
          api.updateScene({ elements: merged as never })
          window.setTimeout(() => {
            applyingRemoteRef.current = false
          }, 0)
        },
        onSceneRestore: (payload) => {
          const api = apiRef.current
          if (!api) return
          const elems = (payload.elements ?? []) as ExcalidrawElementLike[]
          const fp = fingerprint(elems)
          applyingRemoteRef.current = true
          lastBroadcastFpRef.current = fp
          lastSavedFpRef.current = fp
          api.updateScene({ elements: elems as never })
          window.setTimeout(() => {
            applyingRemoteRef.current = false
          }, 0)
        },
      },
      {
        shareToken: token,
        ticket,
        guestName: guestNameRef.current.trim() || 'Guest',
      },
    )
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
  }, [canGuestEdit, board?.id, token, ticket, flushCollaborators])

  const handleGuestCanvasChange = useCallback(
    (
      elements: readonly unknown[],
      appState: Record<string, unknown>,
      files: Record<string, unknown>,
    ) => {
      if (!canGuestEdit || applyingRemoteRef.current) return
      const typed = elements as readonly ExcalidrawElementLike[]
      const fp = fingerprint(typed)
      if (fp !== lastBroadcastFpRef.current) {
        const now = Date.now()
        if (now - lastSceneSentRef.current >= 120) {
          lastSceneSentRef.current = now
          lastBroadcastFpRef.current = fp
          collabRef.current?.sendSceneUpdate(typed)
        }
      }
      if (fp === lastSavedFpRef.current) return
      setSaveState('unsaved')
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
      }
      saveTimerRef.current = window.setTimeout(async () => {
        saveTimerRef.current = null
        if (fp !== lastBroadcastFpRef.current) {
          lastBroadcastFpRef.current = fp
          collabRef.current?.sendSceneUpdate(typed)
        }
        setSaveState('saving')
        try {
          await whiteboardApi.savePublicScene(
            token,
            {
              guestName: guestNameRef.current.trim() || 'Guest',
              elements: typed,
              appState: {
                viewBackgroundColor: appState.viewBackgroundColor,
                gridSize: appState.gridSize,
              },
              files,
            },
            ticket,
          )
          lastSavedFpRef.current = fp
          setSaveState('saved')
        } catch {
          setSaveState('unsaved')
        }
      }, 1200)
    },
    [canGuestEdit, token, ticket],
  )

  const handleGuestPointer = useCallback(
    (payload: {
      pointer: { x: number; y: number; tool?: 'pointer' | 'laser' }
      button: 'up' | 'down'
    }) => {
      if (!canGuestEdit) return
      const now = Date.now()
      if (now - lastPointerSentRef.current < 50) return
      lastPointerSentRef.current = now
      collabRef.current?.sendCursor({
        x: payload.pointer.x,
        y: payload.pointer.y,
        button: payload.button,
        tool: payload.pointer.tool ?? 'pointer',
      })
    },
    [canGuestEdit],
  )

  const initialData = useMemo(() => {
    if (!board || board.requiresPassword) return undefined
    return {
      elements: (Array.isArray(board.elements) ? board.elements : []) as never,
      appState: {
        ...(board.appState ?? {}),
        theme: resolvedTheme,
        collaborators: new Map(),
      } as never,
      files: (board.files ?? {}) as never,
      scrollToContent: true,
    }
  }, [board?.id, board?.requiresPassword])

  const uiOptions = useMemo(
    () => ({
      canvasActions: {
        changeViewBackgroundColor: canGuestEdit,
        clearCanvas: false,
        export: false as const,
        loadScene: false,
        saveToActiveFile: false,
        toggleTheme: false,
      },
    }),
    [canGuestEdit],
  )

  const handleGuestExcalidrawChange = useCallback(
    (elems: readonly unknown[], state: unknown, files: unknown) => {
      handleGuestCanvasChange(
        elems,
        state as Record<string, unknown>,
        files as Record<string, unknown>,
      )
    },
    [handleGuestCanvasChange],
  )

  const handleGuestExcalidrawPointer = useCallback(
    (payload: unknown) => {
      handleGuestPointer(
        payload as {
          pointer: { x: number; y: number; tool?: 'pointer' | 'laser' }
          button: 'up' | 'down'
        },
      )
    },
    [handleGuestPointer],
  )

  const modeBadgeLabel =
    board?.shareMode === 'edit'
      ? t('publicEditBadge')
      : board?.shareMode === 'comment'
        ? t('publicCommentBadge')
        : t('publicReadonlyBadge')

  return (
    <div
      ref={embedRootRef}
      className={`flex flex-col ${
        embedParams.embed
          ? 'min-h-[560px] h-[100dvh] bg-transparent p-0'
          : 'h-[100dvh] bg-[var(--canvas)]'
      }`}
    >
      {!embedParams.hideHeader && (
        <header className="flex shrink-0 items-center justify-between gap-3 px-4 py-3 md:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandIcon className="h-7 w-7" />
            <h1 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {board?.title || t('appTitle')}
            </h1>
            {board && (
              <span
                className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${
                  board.shareMode === 'edit'
                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    : board.shareMode === 'comment'
                      ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                      : 'bg-[var(--fill)] text-[var(--text-2)]'
                }`}
              >
                {modeBadgeLabel}
              </span>
            )}
            {canGuestEdit && (
              <span className="hidden md:inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-3)] whitespace-nowrap">
                {saveState === 'saving' ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : saveState === 'saved' ? (
                  <Check className="h-3 w-3 text-[var(--primary-text)]" />
                ) : (
                  <Cloud className="h-3 w-3" />
                )}
                <span>
                  {saveState === 'saving'
                    ? t('saving')
                    : saveState === 'saved'
                      ? t('saved')
                      : t('unsaved')}
                </span>
              </span>
            )}
          </div>

          {board && !board.requiresPassword && (
            <div className="flex shrink-0 items-center gap-1.5">
              {canGuestEdit && (
                <span className="hidden sm:inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-2.5 text-xs text-[var(--text-2)]">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      collabStatus === 'connected'
                        ? 'bg-[var(--brand)]'
                        : 'bg-[var(--warning)]'
                    }`}
                  />
                  <Users className="h-3.5 w-3.5 text-[var(--text-3)]" />
                  <span className="tabular-nums">
                    {Math.max(1, collaborators.length)}
                  </span>
                </span>
              )}

              {canGuestComment && (
                <button
                  type="button"
                  onClick={() => setCommentsOpen(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] whitespace-nowrap wb-hover-block"
                >
                  <MessageSquare className="h-3.5 w-3.5 shrink-0 text-[var(--text-2)]" />
                  <span className="hidden sm:inline">{t('commentsTitle')}</span>
                  {commentCount > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                      <span>{commentCount}</span>
                    </span>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => setExportOpen(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] whitespace-nowrap wb-hover-block"
              >
                <Download className="h-3.5 w-3.5 shrink-0 text-[var(--text-2)]" />
                <span className="hidden sm:inline">{t('exportTitle')}</span>
              </button>
            </div>
          )}
        </header>
      )}

      <div
        className={`wb-excalidraw-shell relative min-h-0 flex-1 overflow-hidden ${
          embedParams.embed ? 'p-0' : 'px-0 pb-0 md:px-4 md:pb-4'
        }`}
      >
        <div
          className={`h-full w-full overflow-hidden bg-[var(--block)] ${
            embedParams.embed ? 'rounded-xl' : 'md:rounded-2xl'
          }`}
        >
          {loading ? (
            <div className="flex h-full items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-[var(--brand)]" />
            </div>
          ) : notFound || !board ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <AlertCircle className="h-10 w-10 text-[var(--text-4)]" />
              <h2 className="mt-3 text-[15px] font-semibold text-[var(--text)]">
                {t('publicNotFoundTitle')}
              </h2>
              <p className="mt-1 max-w-sm text-xs text-[var(--text-3)]">
                {t('publicNotFoundDesc')}
              </p>
            </div>
          ) : board.requiresPassword ? (
            <div className="flex h-full items-center justify-center px-4">
              <form
                onSubmit={(e) => void handleVerifyPasscode(e)}
                className="w-full max-w-sm rounded-2xl bg-[var(--block-2)] p-6 text-center"
              >
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
                  <KeyRound className="h-5 w-5" />
                </div>
                <h2 className="mt-3 text-[15px] font-semibold text-[var(--text)]">
                  {t('passcodeGateTitle')}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-3)]">
                  {t('passcodeGateDesc')}
                </p>
                <div className="mt-4 space-y-2.5 text-left">
                  <input
                    type="password"
                    value={passInput}
                    onChange={(e) => {
                      setPassInput(e.target.value)
                      if (passError) setPassError('')
                    }}
                    placeholder={t('passcodeInputPlaceholder')}
                    maxLength={32}
                    className="wb-input bg-[var(--block)]"
                  />
                  {passError && (
                    <p className="text-xs text-[var(--danger-text)]">
                      {passError}
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={verifying || !passInput.trim()}
                    className="inline-flex h-9 pointer-coarse:h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white wb-hover-primary disabled:opacity-50"
                  >
                    {verifying && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>{t('passcodeSubmit')}</span>
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <Excalidraw
              key={`${board.id}:${board.shareMode}`}
              excalidrawAPI={handleGuestExcalidrawApi}
              initialData={initialData}
              theme={resolvedTheme}
              langCode={locale === 'zh' ? 'zh-CN' : 'en'}
              viewModeEnabled={!canGuestEdit}
              zenModeEnabled={embedParams.embed && !canGuestEdit}
              isCollaborating={canGuestEdit && collaborators.length > 1}
              onChange={handleGuestExcalidrawChange}
              onPointerUpdate={handleGuestExcalidrawPointer}
              UIOptions={uiOptions}
            />
          )}
        </div>
      </div>

      {canGuestComment && board && (
        <CommentsDrawer
          open={commentsOpen}
          boardId={board.id}
          boardTitle={board.title}
          currentUser={null}
          guestContext={{
            shareToken: token,
            ticket,
            guestName,
            onGuestNameChange: handleGuestNameChange,
          }}
          onOpenChange={setCommentsOpen}
          onCountChange={setCommentCount}
        />
      )}

      {board && !board.requiresPassword && (
        <ExportModal
          open={exportOpen}
          boardTitle={board.title || 'whiteboard'}
          defaultTheme={resolvedTheme}
          getApi={() => apiRef.current}
          onClose={() => setExportOpen(false)}
        />
      )}
    </div>
  )
}
