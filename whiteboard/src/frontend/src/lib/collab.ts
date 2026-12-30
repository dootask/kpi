import { getAppTokenSafe, invalidateAppTokenCache } from '@/lib/dootask'
import type { CollabPointer, RemoteCollaborator } from '@/lib/types'

export type CollabStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline'

export interface CollabCallbacks {
  onStatusChange?: (status: CollabStatus) => void
  onPresence?: (collaborators: RemoteCollaborator[], selfClientId: string) => void
  onCursor?: (msg: {
    clientId: string
    userId: number
    nickname: string
    avatar?: string
    color: string
    pointer?: CollabPointer
    selectedElementIds?: Record<string, boolean>
  }) => void
  onSceneUpdate?: (elements: unknown[], version?: number) => void
  onSceneRestore?: (payload: {
    elements: unknown[]
    appState?: Record<string, unknown>
    files?: Record<string, unknown>
    version?: number
  }) => void
}

export interface GuestCollabAuth {
  shareToken: string
  ticket?: string
  guestName?: string
}

export class CollabClient {
  private boardId: string
  private callbacks: CollabCallbacks
  private guestAuth?: GuestCollabAuth
  private ws: WebSocket | null = null
  private selfClientId = ''
  private closed = false
  private reconnectAttempt = 0
  private authRejectedCount = 0
  private reconnectTimer: number | null = null
  private heartbeatTimer: number | null = null

  constructor(
    boardId: string,
    callbacks: CollabCallbacks,
    guestAuth?: GuestCollabAuth,
  ) {
    this.boardId = boardId
    this.callbacks = callbacks
    this.guestAuth = guestAuth
  }

  async connect(): Promise<void> {
    if (this.closed) return

    let token: string | null = null
    if (!this.guestAuth) {
      token = await getAppTokenSafe()
      if (!token || this.closed) {
        this.callbacks.onStatusChange?.('offline')
        return
      }
    }

    this.callbacks.onStatusChange?.(
      this.reconnectAttempt === 0 ? 'connecting' : 'reconnecting',
    )

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const url = this.guestAuth
      ? `${proto}//${window.location.host}/apps/whiteboard/ws/public/boards/${encodeURIComponent(this.guestAuth.shareToken)}`
      : `${proto}//${window.location.host}/apps/whiteboard/ws/boards/${encodeURIComponent(this.boardId)}`

    const ws = new WebSocket(url)
    this.ws = ws

    ws.onopen = () => {
      if (this.closed) {
        ws.close()
        return
      }
      if (this.guestAuth) {
        ws.send(
          JSON.stringify({
            type: 'guest_auth',
            ticket: this.guestAuth.ticket || '',
            guestName: this.guestAuth.guestName || 'Guest',
          }),
        )
      } else {
        ws.send(JSON.stringify({ type: 'auth', token }))
      }
      this.startHeartbeat()
    }

    ws.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return
      try {
        const msg = JSON.parse(ev.data) as {
          type: string
          clientId?: string
          userId?: number
          nickname?: string
          avatar?: string
          color?: string
          collaborators?: RemoteCollaborator[]
          pointer?: CollabPointer
          selectedElementIds?: Record<string, boolean>
          elements?: unknown[]
          appState?: Record<string, unknown>
          files?: Record<string, unknown>
          version?: number
        }

        switch (msg.type) {
          case 'welcome':
            this.reconnectAttempt = 0
            this.authRejectedCount = 0
            this.selfClientId = msg.clientId || ''
            this.callbacks.onStatusChange?.('connected')
            this.callbacks.onPresence?.(
              msg.collaborators ?? [],
              this.selfClientId,
            )
            break
          case 'presence':
            this.callbacks.onPresence?.(
              msg.collaborators ?? [],
              this.selfClientId,
            )
            break
          case 'cursor':
            if (msg.clientId) {
              this.callbacks.onCursor?.({
                clientId: msg.clientId,
                userId: msg.userId ?? 0,
                nickname: msg.nickname ?? '',
                avatar: msg.avatar,
                color: msg.color ?? '#5E9E48',
                pointer: msg.pointer,
                selectedElementIds: msg.selectedElementIds,
              })
            }
            break
          case 'scene_update':
            if (Array.isArray(msg.elements)) {
              this.callbacks.onSceneUpdate?.(msg.elements, msg.version)
            }
            break
          case 'scene_restore':
            if (Array.isArray(msg.elements)) {
              this.callbacks.onSceneRestore?.({
                elements: msg.elements,
                appState: msg.appState,
                files: msg.files,
                version: msg.version,
              })
            }
            break
          case 'pong':
            break
        }
      } catch {
        // ignore malformed packets
      }
    }

    ws.onerror = () => {
      // handled in onclose
    }

    ws.onclose = (ev) => {
      this.stopHeartbeat()
      if (this.ws === ws) {
        this.ws = null
      }
      if (this.closed) return
      // Normal closure: do not loop
      if (ev.code === 1000) {
        this.callbacks.onStatusChange?.('offline')
        return
      }
      // Policy violation (auth rejected): allow at most 1 retry with fresh token
      if (ev.code === 1008) {
        this.authRejectedCount += 1
        if (this.authRejectedCount > 1 || this.guestAuth) {
          this.callbacks.onStatusChange?.('offline')
          return
        }
        invalidateAppTokenCache()
      }
      this.scheduleReconnect()
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat()
    this.heartbeatTimer = window.setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'ping' }))
      }
    }, 20_000)
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = null
    }
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer !== null) return
    if (this.reconnectAttempt >= 10) {
      this.callbacks.onStatusChange?.('offline')
      return
    }
    this.reconnectAttempt += 1
    const delay = Math.min(
      15_000,
      1000 * Math.pow(2, Math.min(4, this.reconnectAttempt - 1)),
    )
    this.callbacks.onStatusChange?.('reconnecting')
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null
      void this.connect()
    }, delay)
  }

  sendCursor(
    pointer: CollabPointer,
    selectedElementIds?: Record<string, boolean>,
  ): void {
    if (this.ws?.readyState !== WebSocket.OPEN) return
    this.ws.send(
      JSON.stringify({
        type: 'cursor',
        pointer,
        selectedElementIds,
      }),
    )
  }

  sendSceneUpdate(elements: readonly unknown[], version?: number): void {
    if (this.ws?.readyState !== WebSocket.OPEN) return
    this.ws.send(
      JSON.stringify({
        type: 'scene_update',
        elements,
        version,
      }),
    )
  }

  close(): void {
    this.closed = true
    this.stopHeartbeat()
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'client unmount')
      } catch {
        // ignore
      }
      this.ws = null
    }
  }
}
