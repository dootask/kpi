import { useCallback, useEffect, useState } from 'react'
import { BookmarkPlus, Clock, History, RotateCcw } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { whiteboardApi } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { formatDateTime } from '@/lib/utils'
import type { BoardDetailDTO, SnapshotDTO } from '@/lib/types'

interface SnapshotsDrawerProps {
  open: boolean
  boardId: string
  canEdit?: boolean
  onOpenChange: (open: boolean) => void
  onRestored: (board: BoardDetailDTO) => void
}

export function SnapshotsDrawer({
  open,
  boardId,
  canEdit = true,
  onOpenChange,
  onRestored,
}: SnapshotsDrawerProps) {
  const { t } = useLocale()
  const [snapshots, setSnapshots] = useState<SnapshotDTO[]>([])
  const [loading, setLoading] = useState(false)
  const [label, setLabel] = useState('')
  const [creating, setCreating] = useState(false)
  const [restoringId, setRestoringId] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!boardId) return
    setLoading(true)
    try {
      const list = await whiteboardApi.listSnapshots(boardId)
      setSnapshots(list)
    } catch {
      // ignore
    } finally {
      setLoading(false)
    }
  }, [boardId])

  useEffect(() => {
    if (open) {
      void load()
    }
  }, [open, load])

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (creating) return
    setCreating(true)
    try {
      await whiteboardApi.createSnapshot(boardId, label.trim())
      setLabel('')
      await showToast('success', t('snapshotSaved'))
      await load()
    } catch (err) {
      await showToast('error', (err as Error).message || t('saveFailed'))
    } finally {
      setCreating(false)
    }
  }

  const handleRestore = async (snap: SnapshotDTO) => {
    const ok = await confirmAction({
      title: t('restoreConfirmTitle'),
      content: t('restoreConfirmBody'),
      okType: 'warning',
    })
    if (!ok) return
    setRestoringId(snap.id)
    try {
      const restored = await whiteboardApi.restoreSnapshot(boardId, snap.id)
      onRestored(restored)
      await showToast('success', t('snapshotRestored'))
      await load()
    } catch (err) {
      await showToast('error', (err as Error).message || t('saveFailed'))
    } finally {
      setRestoringId(null)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('historyTitle')}
      description={t('historyDesc')}
    >
      <div className="space-y-4">
        {canEdit && (
          <form onSubmit={(e) => void handleCreate(e)} className="flex items-center gap-2">
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={t('snapshotPlaceholder')}
              maxLength={80}
              className="wb-input min-w-0 flex-1"
            />
            <button
              type="submit"
              disabled={creating}
              className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg pointer-coarse:rounded-[10px] bg-[var(--brand)] px-3 text-[13px] font-medium text-white whitespace-nowrap wb-hover-primary disabled:opacity-50"
            >
              <BookmarkPlus className="h-3.5 w-3.5 shrink-0" />
              <span>{t('saveSnapshot')}</span>
            </button>
          </form>
        )}

        {loading && snapshots.length === 0 ? (
          <div className="space-y-2.5">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-16 rounded-xl bg-[var(--block-2)] animate-pulse"
              />
            ))}
          </div>
        ) : snapshots.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block-2)] px-6 py-10 text-center">
            <History className="h-8 w-8 text-[var(--text-4)]" />
            <p className="mt-2.5 text-sm font-medium text-[var(--text)]">
              {t('noSnapshots')}
            </p>
            <p className="mt-1 text-xs text-[var(--text-3)]">
              {t('noSnapshotsDesc')}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--separator)]">
            {snapshots.map((snap) => (
              <div
                key={snap.id}
                className="flex items-center justify-between gap-3 py-3 first:pt-1"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                        snap.auto
                          ? 'bg-[var(--fill)] text-[var(--text-2)]'
                          : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      }`}
                    >
                      {snap.auto ? t('snapshotAuto') : t('snapshotManual')}
                    </span>
                    <span className="truncate text-[13px] font-medium text-[var(--text)]">
                      {snap.label || formatDateTime(snap.createdAt)}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-3)]">
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock className="h-3 w-3 shrink-0" />
                      {formatDateTime(snap.createdAt)}
                    </span>
                    <span>{t('elementsCount', { count: snap.elementCount })}</span>
                    {snap.createdByName && <span>{snap.createdByName}</span>}
                  </div>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    disabled={restoringId === snap.id}
                    onClick={() => void handleRestore(snap)}
                    className="inline-flex h-7 pointer-coarse:h-9 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] whitespace-nowrap wb-hover-button disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('restoreSnapshot')}</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Drawer>
  )
}
