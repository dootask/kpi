import { useState } from 'react'
import { CloudUpload, RefreshCw, Trash2, WifiOff } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import {
  getLocalDeviceId,
  saveOfflineQueue,
  syncOfflineQueue,
} from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type { OfflineQueuedEvent, OfflineSyncResult } from '@/lib/types'

interface OfflineSyncDrawerProps {
  open: boolean
  onClose: () => void
  queue: OfflineQueuedEvent[]
  onQueueChange: (next: OfflineQueuedEvent[]) => void
  onSynced: () => void
}

export default function OfflineSyncDrawer({
  open,
  onClose,
  queue,
  onQueueChange,
  onSynced,
}: OfflineSyncDrawerProps) {
  const { locale } = useT()
  const [syncing, setSyncing] = useState(false)
  const [lastResult, setLastResult] = useState<OfflineSyncResult | null>(null)
  const deviceId = getLocalDeviceId()

  async function handleSync() {
    if (queue.length === 0) return
    setSyncing(true)
    try {
      const res = await syncOfflineQueue(deviceId, queue)
      setLastResult(res)
      // Keep only conflicting items in queue so user never loses input
      const conflictSeqs = new Set(
        res.results.filter((r) => r.status === 'conflict').map((r) => r.deviceSeq),
      )
      const remaining = queue.filter((ev) => conflictSeqs.has(ev.deviceSeq))
      saveOfflineQueue(remaining)
      onQueueChange(remaining)
      onSynced()
      await showToast(
        res.conflicts > 0 ? 'warning' : 'success',
        locale === 'zh'
          ? `同步完成：生效 ${res.applied} 条，去重 ${res.deduplicated} 条，冲突 ${res.conflicts} 条`
          : `Synced: ${res.applied} applied, ${res.deduplicated} deduped, ${res.conflicts} conflicts`,
      )
    } catch (e) {
      await showToast('error', String(e))
    } finally {
      setSyncing(false)
    }
  }

  function clearQueue() {
    saveOfflineQueue([])
    onQueueChange([])
    setLastResult(null)
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={locale === 'zh' ? '弱网离线待同步队列' : 'Offline Sync Queue'}
      subtitle={
        locale === 'zh'
          ? `设备号 ${deviceId} · 严格按设备流水号排序去重，签字/完工等高风险动作须在线复核`
          : `Device ${deviceId} · Ordered by deviceSeq with dedup; high-risk actions require online verification`
      }
      footer={
        <>
          <button type="button" onClick={onClose} className="fs-btn-secondary">
            {locale === 'zh' ? '关闭' : 'Close'}
          </button>
          {queue.length > 0 && (
            <button type="button" onClick={clearQueue} className="fs-btn-danger">
              <Trash2 className="h-3.5 w-3.5" />
              {locale === 'zh' ? '清空队列' : 'Clear'}
            </button>
          )}
          <button
            type="button"
            disabled={syncing || queue.length === 0}
            onClick={handleSync}
            className="fs-btn-primary"
          >
            <CloudUpload className="h-3.5 w-3.5" />
            {syncing
              ? locale === 'zh'
                ? '同步中…'
                : 'Syncing…'
              : locale === 'zh'
                ? '立即按流水号同步'
                : 'Sync by Sequence'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-2)]">
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning-text)]" />
          <div>
            {locale === 'zh'
              ? '地下机房或弱网环境下，出发、到场、检查清单与材料草稿可暂存本地队列。恢复联网后即使多条事件乱序到达，服务端也会严格按设备流水号重放并自动幂等去重。'
              : 'Depart, arrive, checklist, and material drafts can be queued locally in weak-network sites. On reconnect, the server sorts by device sequence and deduplicates replays.'}
          </div>
        </div>

        {queue.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block-2)] py-10 text-center">
            <RefreshCw className="mb-2 h-6 w-6 text-[var(--text-3)]" />
            <p className="text-sm font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '当前离线队列为空' : 'Offline queue is empty'}
            </p>
            <p className="mt-1 text-xs text-[var(--text-3)]">
              {locale === 'zh'
                ? '可在「外勤日程」中使用离线暂存按钮缓存现场事件'
                : 'Queue field check-ins from Schedule tab when signal is poor'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
            {queue.map((ev) => (
              <div key={ev.deviceSeq} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-medium text-[var(--text)]">
                    <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px]">
                      #{ev.deviceSeq}
                    </span>
                    <span>{ev.eventType}</span>
                    {ev.orderNo && (
                      <span className="text-[var(--text-3)]">{ev.orderNo}</span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-[var(--text-3)]">
                    {ev.occurredAt}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = queue.filter((x) => x.deviceSeq !== ev.deviceSeq)
                    saveOfflineQueue(next)
                    onQueueChange(next)
                  }}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {lastResult && (
          <div className="space-y-2 border-t border-[var(--separator)] pt-3">
            <div className="text-xs font-semibold text-[var(--text)]">
              {locale === 'zh' ? '最近一次同步回执' : 'Latest Sync Receipt'}
            </div>
            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
              {lastResult.results.map((r) => (
                <div key={`${r.deviceSeq}-${r.eventType}`} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-mono">#{r.deviceSeq}</span> · {r.eventType}
                    {r.message && (
                      <div className="text-[11px] text-[var(--text-3)]">{r.message}</div>
                    )}
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      r.status === 'applied'
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : r.status === 'deduplicated'
                          ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                          : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                    }`}
                  >
                    {r.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Drawer>
  )
}
