import type { ReportSubmitPayload } from '@/lib/types'

/**
 * Per-operator isolated offline queue (IndexedDB with localStorage fallback).
 * Shared shop-floor workstation rule: pending records are strictly keyed by `operatorId`,
 * so when one operator logs out / locks station, their unsynced records remain isolated
 * and NEVER get submitted under another operator's identity!
 */
const STORAGE_PREFIX = 'shopfloor_offline_queue_v1_u_'

export interface PendingOfflineReport {
  id: string
  operatorId: number
  operatorName: string
  woNo: string
  lotNo: string
  stepCode: string
  stepName: string
  payload: ReportSubmitPayload
  queuedAt: string
  status: 'pending' | 'conflict'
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

function keyFor(operatorId: number): string {
  return `${STORAGE_PREFIX}${operatorId}`
}

export function loadOfflineQueueForOperator(
  operatorId: number,
): Array<PendingOfflineReport> {
  if (typeof window === 'undefined' || operatorId <= 0) return []
  try {
    const raw = window.localStorage.getItem(keyFor(operatorId))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function saveOfflineQueueForOperator(
  operatorId: number,
  items: Array<PendingOfflineReport>,
): void {
  if (typeof window === 'undefined' || operatorId <= 0) return
  try {
    window.localStorage.setItem(keyFor(operatorId), JSON.stringify(items))
  } catch {
    // ignore quota
  }
  emitChange()
}

export function enqueueOfflineReport(item: PendingOfflineReport): void {
  const list = loadOfflineQueueForOperator(item.operatorId).filter(
    (x) => x.payload.deviceEventId !== item.payload.deviceEventId,
  )
  list.push(item)
  saveOfflineQueueForOperator(item.operatorId, list)
}

export function removeOfflineReport(
  operatorId: number,
  deviceEventId: string,
): void {
  const list = loadOfflineQueueForOperator(operatorId).filter(
    (x) => x.payload.deviceEventId !== deviceEventId,
  )
  saveOfflineQueueForOperator(operatorId, list)
}

export function markOfflineReportConflict(
  operatorId: number,
  deviceEventId: string,
  errMsg: string,
): void {
  const list = loadOfflineQueueForOperator(operatorId).map((x) =>
    x.payload.deviceEventId === deviceEventId
      ? { ...x, status: 'conflict' as const, lastError: errMsg }
      : x,
  )
  saveOfflineQueueForOperator(operatorId, list)
}

export function generateDeviceEventId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8)
  return `sf_${prefix}_${Date.now()}_${rand}`
}
