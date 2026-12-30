import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  GitMerge,
  Loader2,
  MousePointerClick,
  Pin,
} from 'lucide-react'
import { FaviconBadge, VisibilityBadge } from '@/components/BookmarkCard'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { DuplicateGroup } from '@/lib/types'
import { cn } from '@/lib/utils'

interface DuplicateMergeDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onMerged: () => void
}

export function DuplicateMergeDrawer({
  open,
  onOpenChange,
  onMerged,
}: DuplicateMergeDrawerProps) {
  const { t } = useI18n()
  const [groups, setGroups] = useState<DuplicateGroup[]>([])
  const [loading, setLoading] = useState(false)
  const [keepChoice, setKeepChoice] = useState<Record<string, string>>({})
  const [mergingUrl, setMergingUrl] = useState<string | null>(null)

  const loadGroups = async () => {
    setLoading(true)
    try {
      const res = await api.listDuplicates()
      setGroups(res.groups)
      const defaults: Record<string, string> = {}
      for (const g of res.groups) {
        const firstEditable =
          g.bookmarks.find((b) => b.can_edit) ?? g.bookmarks[0]
        if (firstEditable) defaults[g.normalized_url] = firstEditable.id
      }
      setKeepChoice(defaults)
    } catch {
      setGroups([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!open) return
    void loadGroups()
  }, [open])

  const handleMerge = async (group: DuplicateGroup) => {
    const keepId = keepChoice[group.normalized_url]
    if (!keepId) return
    const removeIds = group.bookmarks
      .filter((b) => b.id !== keepId && b.can_edit)
      .map((b) => b.id)
    if (removeIds.length === 0) return

    const ok = await confirmAction({
      title: t('duplicateCheckTitle'),
      message: t('duplicateMergeConfirm', { count: removeIds.length }),
      confirmText: t('confirm'),
      cancelText: t('cancel'),
    })
    if (!ok) return

    setMergingUrl(group.normalized_url)
    try {
      const res = await api.mergeDuplicates(keepId, removeIds)
      void showToast('success', t('duplicateMergedDone', { removed: res.removed }))
      onMerged()
      await loadGroups()
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Merge failed',
      )
    } finally {
      setMergingUrl(null)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('duplicateCheckTitle')}
      description={t('duplicateCheckDesc')}
      sizeClassName="md:max-w-[580px]"
    >
      {loading ? (
        <div className="flex items-center justify-center py-12 text-[var(--text-3)]">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : groups.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block-2)] px-6 py-12 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
            <CheckCircle2 className="h-5 w-5" />
          </span>
          <h3 className="mt-3 text-[15px] font-semibold text-[var(--text)]">
            {t('duplicateNoneTitle')}
          </h3>
          <p className="mt-1 text-xs text-[var(--text-2)]">
            {t('duplicateNoneDesc')}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-xs font-medium text-[var(--text-2)]">
            {t('duplicateGroupsCount', { count: groups.length })}
          </p>

          {groups.map((group) => {
            const selectedKeep = keepChoice[group.normalized_url]
            const removableCount = group.bookmarks.filter(
              (b) => b.id !== selectedKeep && b.can_edit,
            ).length
            const isMerging = mergingUrl === group.normalized_url

            return (
              <div
                key={group.normalized_url}
                className="flex flex-col gap-2.5 rounded-xl bg-[var(--block-2)] p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 flex-1 truncate font-mono text-xs font-medium text-[var(--text-2)]">
                    {group.normalized_url}
                  </span>
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                    <span>{group.bookmarks.length}</span>
                  </span>
                </div>

                <div className="flex flex-col gap-1.5">
                  {group.bookmarks.map((b) => {
                    const isKept = selectedKeep === b.id
                    return (
                      <button
                        key={b.id}
                        type="button"
                        disabled={!b.can_edit}
                        onClick={() =>
                          setKeepChoice((prev) => ({
                            ...prev,
                            [group.normalized_url]: b.id,
                          }))
                        }
                        className={cn(
                          'flex items-start gap-2.5 rounded-xl bg-[var(--block)] p-2.5 text-left transition-colors disabled:opacity-60',
                          isKept &&
                            'ring-1 ring-inset ring-[var(--brand)]',
                        )}
                      >
                        <span className="mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-[var(--text-4)]">
                          {isKept && (
                            <span className="h-2.5 w-2.5 rounded-full bg-[var(--brand)]" />
                          )}
                        </span>
                        <FaviconBadge
                          favicon={b.favicon}
                          title={b.title}
                          url={b.url}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[13px] font-semibold text-[var(--text)]">
                              {b.title}
                            </span>
                            {b.is_pinned && (
                              <Pin className="h-3 w-3 shrink-0 text-[var(--primary-text)]" />
                            )}
                            {isKept && (
                              <span className="rounded bg-[var(--primary-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--primary-text)]">
                                {t('duplicateKeepLabel')}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-3)]">
                            {b.folder_name && <span>{b.folder_name}</span>}
                            <VisibilityBadge scope={b.visibility} />
                            <span className="inline-flex items-center gap-0.5 tabular-nums">
                              <MousePointerClick className="h-3 w-3" />
                              <span>{b.click_count}</span>
                            </span>
                            {b.tags.map((tg) => (
                              <span key={tg.id}>#{tg.name}</span>
                            ))}
                          </div>
                        </div>
                      </button>
                    )
                  })}
                </div>

                {group.can_merge && removableCount > 0 ? (
                  <button
                    type="button"
                    disabled={isMerging}
                    onClick={() => void handleMerge(group)}
                    className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)] disabled:opacity-60"
                  >
                    {isMerging ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <GitMerge className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {t('duplicateMergeBtn', { count: removableCount })}
                    </span>
                  </button>
                ) : (
                  <p className="text-[11px] text-[var(--text-3)]">
                    {t('duplicateReadonlyHint')}
                  </p>
                )}
              </div>
            )
          })}
        </div>
      )}
    </Drawer>
  )
}
