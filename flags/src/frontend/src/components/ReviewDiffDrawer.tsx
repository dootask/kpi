import { useEffect, useState } from 'react'
import { Check, RotateCcw, ShieldAlert, X } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { EnvBadge, StatusBadge } from '@/components/StatusBadge'
import { api, ApiError } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { RevisionRecord } from '@/lib/types'

interface ReviewDiffDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  revision: RevisionRecord | null
  currentUserId: number
  onDone: () => void
}

export function ReviewDiffDrawer({
  open,
  onOpenChange,
  revision,
  currentUserId,
  onDone,
}: ReviewDiffDrawerProps) {
  const t = useT()
  const displayRev = useFrozenSnapshot(revision, open)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) setComment('')
  }, [open, revision])

  const isPending = displayRev?.status === 'pending_review'
  const isSelfAuthor =
    Boolean(displayRev) &&
    currentUserId > 0 &&
    displayRev?.createdBy === currentUserId

  const handleApprove = async () => {
    if (!displayRev) return
    const ok = await confirmAction({
      title: t('approve'),
      content: `Approve and publish ${displayRev.flagKey} rev #${displayRev.revision} to ${displayRev.envKey.toUpperCase()}?`,
      okType: 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.approveRevision(
        displayRev.id,
        comment.trim() || 'Approved after diff & impact verification',
      )
      void showToast('success', `${displayRev.flagKey} published`)
      onOpenChange(false)
      onDone()
    } catch (err) {
      void showToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    } finally {
      setBusy(false)
    }
  }

  const handleReject = async () => {
    if (!displayRev) return
    const ok = await confirmAction({
      title: t('reject'),
      content: `Reject pending change ${displayRev.flagKey} rev #${displayRev.revision}?`,
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.rejectRevision(
        displayRev.id,
        comment.trim() || 'Changes requested',
      )
      void showToast('info', `${displayRev.flagKey} rejected`)
      onOpenChange(false)
      onDone()
    } catch (err) {
      void showToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    } finally {
      setBusy(false)
    }
  }

  const handleRollback = async () => {
    if (!displayRev) return
    const ok = await confirmAction({
      title: t('rollbackToRev'),
      content: `Rollback ${displayRev.flagKey} in ${displayRev.envKey.toUpperCase()} to rev #${displayRev.revision}? A new incrementing revision will be created.`,
      okType: 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.rollbackFlag(
        displayRev.flagKey,
        displayRev.envKey,
        displayRev.revision,
        `Rollback to rev #${displayRev.revision}`,
      )
      void showToast('success', `Rolled back to rev #${displayRev.revision}`)
      onOpenChange(false)
      onDone()
    } catch (err) {
      void showToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      sizeClassName="md:max-w-2xl"
      title={
        displayRev ? (
          <span className="inline-flex items-center gap-2">
            <span>{t('diffTitle')}</span>
            <EnvBadge env={displayRev.envKey} />
          </span>
        ) : (
          ''
        )
      }
      description={
        displayRev
          ? `${displayRev.flagKey} · rev #${displayRev.revision} · ${displayRev.createdByName}`
          : undefined
      }
      footer={
        displayRev ? (
          isPending ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleReject()}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3.5 text-[13px] font-medium text-[var(--danger-text)] disabled:opacity-50"
              >
                <X className="size-3.5" />
                {t('reject')}
              </button>
              <button
                type="button"
                disabled={busy || isSelfAuthor}
                onClick={() => void handleApprove()}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white ff-hover-primary disabled:opacity-50"
              >
                <Check className="size-3.5" />
                {t('approve')}
              </button>
            </>
          ) : (
            displayRev.status !== 'active' &&
            displayRev.status !== 'rejected' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRollback()}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3.5 text-[13px] font-medium text-[var(--text)] ff-hover-button"
              >
                <RotateCcw className="size-3.5" />
                {t('rollbackToRev')}
              </button>
            )
          )
        ) : undefined
      }
    >
      {displayRev && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={displayRev.status} />
            <span className="text-xs text-[var(--text-2)]">
              {displayRev.summary || displayRev.changeType}
            </span>
          </div>

          {isPending && isSelfAuthor && (
            <div className="flex items-start gap-2 rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
              <ShieldAlert className="mt-0.5 size-4 shrink-0" />
              <span>{t('selfApprovalBlocked')}</span>
            </div>
          )}

          {/* Field Diff */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[var(--text-2)]">
              Diff ({displayRev.diff?.length ?? 0})
            </div>
            {(!displayRev.diff || displayRev.diff.length === 0) ? (
              <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-3)]">
                No field differences recorded.
              </div>
            ) : (
              displayRev.diff.map((d, i) => (
                <div
                  key={i}
                  className="rounded-xl bg-[var(--block-2)] p-3 space-y-2"
                >
                  <div className="font-mono text-xs font-semibold text-[var(--text)]">
                    {d.field}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <pre className="overflow-x-auto rounded-lg bg-[var(--danger-soft)] p-2 font-mono text-[11px] text-[var(--danger-text)]">
                      - {JSON.stringify(d.before, null, 2)}
                    </pre>
                    <pre className="overflow-x-auto rounded-lg bg-[var(--primary-soft)] p-2 font-mono text-[11px] text-[var(--primary-text)]">
                      + {JSON.stringify(d.after, null, 2)}
                    </pre>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Sample Impact Preview */}
          {displayRev.impactPreview && displayRev.impactPreview.length > 0 && (
            <div className="space-y-2 border-t border-[var(--separator)] pt-3">
              <div className="text-xs font-semibold text-[var(--text-2)]">
                {t('impactPreview')}
              </div>
              <div className="overflow-hidden rounded-xl bg-[var(--block-2)]">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                      <th className="py-2 pl-3 pr-2 font-medium whitespace-nowrap">
                        Subject
                      </th>
                      <th className="py-2 px-2 font-medium whitespace-nowrap">
                        Before
                      </th>
                      <th className="py-2 pl-2 pr-3 font-medium whitespace-nowrap">
                        After
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayRev.impactPreview.map((s) => (
                      <tr
                        key={s.subjectKey}
                        className="border-b border-[var(--separator)] last:border-none"
                      >
                        <td className="py-2 pl-3 pr-2 font-mono">
                          {s.subjectKey}
                        </td>
                        <td className="py-2 px-2 font-mono text-[var(--text-2)]">
                          {s.beforeVariant}
                        </td>
                        <td
                          className={`py-2 pl-2 pr-3 font-mono font-medium ${
                            s.changed
                              ? 'text-[var(--primary-text)]'
                              : 'text-[var(--text-3)]'
                          }`}
                        >
                          {s.afterVariant} {s.changed ? '●' : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {isPending && (
            <div className="space-y-1.5 border-t border-[var(--separator)] pt-3">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('reviewComment')}
              </label>
              <input
                type="text"
                className="ff-input"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Verified impact samples & rollout thresholds"
              />
            </div>
          )}
        </div>
      )}
    </Drawer>
  )
}
