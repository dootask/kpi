import type { PodSubmitPayload } from '@/lib/types'

const QUEUE_KEY = 'delivery_pending_sync_queue_v1'
const DRAFT_PREFIX = 'delivery_stop_draft_v1_'

export interface PendingSyncItem {
  id: string
  stopId: string
  stopNo: string
  customerName: string
  payload: PodSubmitPayload
  queuedAt: string
  lastError?: string
}

const listeners = new Set<() => void>()

function emitChange(): void {
  for (const fn of listeners) fn()
}

export function subscribeOfflineQueue(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function loadPendingQueue(): Array<PendingSyncItem> {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function savePendingQueue(items: Array<PendingSyncItem>): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(QUEUE_KEY, JSON.stringify(items))
  } catch {
    // ignore storage quota errors
  }
  emitChange()
}

export function enqueuePendingPod(item: PendingSyncItem): void {
  const list = loadPendingQueue().filter(
    (x) => x.payload.deviceEventId !== item.payload.deviceEventId,
  )
  list.push(item)
  savePendingQueue(list)
}

export function removePendingPod(deviceEventId: string): void {
  const list = loadPendingQueue().filter(
    (x) => x.payload.deviceEventId !== deviceEventId,
  )
  savePendingQueue(list)
}

export function markPendingPodError(deviceEventId: string, errMsg: string): void {
  const list = loadPendingQueue().map((item) =>
    item.payload.deviceEventId === deviceEventId
      ? { ...item, lastError: errMsg }
      : item,
  )
  savePendingQueue(list)
}

export function generateDeviceEventId(stopId: string): string {
  const rand = Math.random().toString(36).slice(2, 8)
  return `devt_${stopId.slice(-6)}_${Date.now()}_${rand}`
}

export function saveStopDraft(stopId: string, draft: unknown): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(`${DRAFT_PREFIX}${stopId}`, JSON.stringify(draft))
  } catch {
    // ignore
  }
}

export function loadStopDraft<T>(stopId: string): T | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(`${DRAFT_PREFIX}${stopId}`)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

export function clearStopDraft(stopId: string): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(`${DRAFT_PREFIX}${stopId}`)
  } catch {
    // ignore
  }
}
