import { useEffect, useState } from 'react'
import { History, RotateCcw } from 'lucide-react'
import { Drawer } from '@/components/ui/Drawer'
import { api } from '@/lib/api'
import { confirmAction, notifyError, notifySuccess } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { APIRequest, RequestRevision } from '@/lib/types'
import { formatTimeShort, methodBadgeClass } from '@/lib/utils'

interface RevisionsDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  request: APIRequest | null
  onRestored: (req: APIRequest) => void
}

export function RevisionsDrawer({
  open,
  onOpenChange,
  request,
  onRestored,
}: RevisionsDrawerProps) {
  const { locale, t } = useI18n()
  const [revisions, setRevisions] = useState<RequestRevision[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open || !request) return
    setLoading(true)
    api
      .listRevisions(request.id)
      .then((res) => {
        setRevisions(res.items)
        setSelectedId(res.items[0]?.id ?? '')
      })
      .catch(() => setRevisions([]))
      .finally(() => setLoading(false))
  }, [open, request])

  const selected = revisions.find((r) => r.id === selectedId) ?? revisions[0] ?? null

  const handleRestore = async (rev: RequestRevision) => {
    if (!request) return
    const ok = await confirmAction({
      title: locale === 'zh' ? `恢复至版本 v${rev.version}` : `Restore Revision v${rev.version}`,
      content:
        locale === 'zh'
          ? `确认将接口「${request.name}」恢复到 v${rev.version} 的定义吗？当前版本仍会保留在修订历史中。`
          : `Restore "${request.name}" to v${rev.version}? The current state remains in revision history.`,
      confirmText: t('restore'),
      cancelText: t('cancel'),
    })
    if (!ok) return
    try {
      const updated = await api.restoreRevision(request.id, rev.id)
      await notifySuccess(locale === 'zh' ? `已恢复至 v${rev.version}` : `Restored to v${rev.version}`)
      onRestored(updated)
      onOpenChange(false)
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('revisions')}
      description={request ? `${request.method} ${request.path} (v${request.version})` : ''}
      sizeClassName="md:max-w-2xl"
    >
      {loading ? (
        <div className="space-y-2">
          <div className="h-14 animate-pulse rounded-xl bg-[var(--fill)]" />
          <div className="h-14 animate-pulse rounded-xl bg-[var(--fill)]" />
        </div>
      ) : revisions.length === 0 ? (
        <div className="py-12 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-1.5">
            {revisions.map((rev) => (
              <div
                key={rev.id}
                onClick={() => setSelectedId(rev.id)}
                className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-xs transition-colors ${
                  selected?.id === rev.id
                    ? 'bg-[var(--primary-soft)] text-[var(--text)]'
                    : 'bg-[var(--block-2)] text-[var(--text-2)] hover:bg-[var(--fill)]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <History className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                    <span className="font-mono font-semibold text-[var(--text)]">v{rev.version}</span>
                    <span className="truncate">{rev.summary}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                    {rev.actorName || 'System'} · {formatTimeShort(rev.createdAt)}
                  </div>
                </div>
                {request && rev.version !== request.version && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      void handleRestore(rev)
                    }}
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-[11px] font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft)]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    {t('restore')}
                  </button>
                )}
              </div>
            ))}
          </div>

          {selected && request && (
            <div className="space-y-2 border-t border-[var(--separator)] pt-3">
              <div className="text-xs font-semibold text-[var(--text)]">
                {locale === 'zh'
                  ? `快照对比：v${selected.version} vs 当前 v${request.version}`
                  : `Snapshot Diff: v${selected.version} vs Current v${request.version}`}
              </div>
              <div className="grid grid-cols-1 gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs sm:grid-cols-2">
                <div>
                  <div className="mb-1 text-[11px] font-medium text-[var(--text-3)]">
                    v{selected.version}
                  </div>
                  <div className="flex items-center gap-1.5 font-mono">
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${methodBadgeClass(selected.snapshot.method)}`}>
                      {selected.snapshot.method}
                    </span>
                    <span className="truncate">{selected.snapshot.path}</span>
                  </div>
                  <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-[var(--block)] p-2 font-mono text-[11px] text-[var(--text-2)]">
                    {selected.snapshot.bodyContent || '(empty body)'}
                  </pre>
                </div>
                <div>
                  <div className="mb-1 text-[11px] font-medium text-[var(--text-3)]">
                    {locale === 'zh' ? `当前 v${request.version}` : `Current v${request.version}`}
                  </div>
                  <div className="flex items-center gap-1.5 font-mono">
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${methodBadgeClass(request.method)}`}>
                      {request.method}
                    </span>
                    <span className="truncate">{request.path}</span>
                  </div>
                  <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-[var(--block)] p-2 font-mono text-[11px] text-[var(--text-2)]">
                    {request.bodyContent || '(empty body)'}
                  </pre>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </Drawer>
  )
}
