import { useEffect, useState } from 'react'
import { FileDiff, History, ShieldCheck } from 'lucide-react'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { useT } from '@/lib/i18n'
import type { AuditEvent, EnvKey, RevisionRecord } from '@/lib/types'

interface ReleasesPageProps {
  envKey: EnvKey
  refreshTick: number
  onInspectRevision: (rev: RevisionRecord) => void
}

export function ReleasesPage({
  envKey,
  refreshTick,
  onInspectRevision,
}: ReleasesPageProps) {
  const t = useT()
  const [subView, setSubView] = useState<'revisions' | 'audit'>('revisions')
  const [revisions, setRevisions] = useState<RevisionRecord[]>([])
  const [audits, setAudits] = useState<AuditEvent[]>([])

  useEffect(() => {
    void Promise.all([api.listRevisions(envKey), api.listAudit(envKey)])
      .then(([revRes, audRes]) => {
        setRevisions(revRes.revisions ?? [])
        setAudits(audRes.events ?? [])
      })
      .catch(() => {})
  }, [envKey, refreshTick])

  const pending = revisions.filter((r) => r.status === 'pending_review')
  const others = revisions.filter((r) => r.status !== 'pending_review')

  return (
    <div className="space-y-4">
      {/* Pending Reviews Highlight */}
      {pending.length > 0 && (
        <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--warning-text)]">
            <ShieldCheck className="size-4" />
            <span>
              {t('pendingQueue')} ({pending.length})
            </span>
          </div>
          <div className="space-y-2">
            {pending.map((rev) => (
              <div
                key={rev.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--warning-soft)] px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                    <span className="font-mono">{rev.flagKey}</span>
                    <span className="font-mono text-[var(--warning-text)]">
                      rev #{rev.revision}
                    </span>
                    <StatusBadge status={rev.status} />
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--text-2)]">
                    {rev.summary || rev.changeType} · {rev.createdByName} ·{' '}
                    {rev.createdAt.slice(0, 16).replace('T', ' ')}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onInspectRevision(rev)}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white ff-hover-primary"
                >
                  <FileDiff className="size-3.5" />
                  {t('viewDiffReview')}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Segmented Switch: Revision History vs Audit Log */}
      <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
        <button
          type="button"
          onClick={() => setSubView('revisions')}
          className={`h-[28px] rounded-[10px] px-3 text-xs font-medium ${
            subView === 'revisions'
              ? 'bg-[var(--segment)] text-[var(--text)]'
              : 'text-[var(--text-2)]'
          }`}
        >
          {t('revisionHistory')}
        </button>
        <button
          type="button"
          onClick={() => setSubView('audit')}
          className={`h-[28px] rounded-[10px] px-3 text-xs font-medium ${
            subView === 'audit'
              ? 'bg-[var(--segment)] text-[var(--text)]'
              : 'text-[var(--text-2)]'
          }`}
        >
          {t('auditLog')}
        </button>
      </div>

      {subView === 'revisions' ? (
        <section className="overflow-hidden rounded-2xl bg-[var(--block)]">
          {others.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--text-3)]">
              {t('empty')}
            </div>
          ) : (
            <div className="divide-y divide-[var(--separator)]">
              {others.map((rev) => (
                <div
                  key={rev.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 ff-row-hover transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-semibold">
                        {rev.flagKey}
                      </span>
                      <span className="font-mono text-[var(--text-3)] tabular-nums">
                        rev #{rev.revision}
                      </span>
                      <StatusBadge status={rev.status} />
                      <span className="text-[11px] text-[var(--text-3)]">
                        {rev.changeType}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--text-2)]">
                      {rev.summary || '—'} · {rev.createdByName}
                      {rev.reviewedByName ? ` → ${rev.reviewedByName}` : ''} ·{' '}
                      <span className="font-mono text-[11px] tabular-nums">
                        {rev.createdAt.slice(0, 16).replace('T', ' ')}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onInspectRevision(rev)}
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] ff-hover-button"
                  >
                    <History className="size-3.5" />
                    Diff / {t('rollback')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section className="overflow-hidden rounded-2xl bg-[var(--block)]">
          {audits.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--text-3)]">
              {t('empty')}
            </div>
          ) : (
            <div className="divide-y divide-[var(--separator)]">
              {audits.map((ev) => (
                <div key={ev.id} className="px-4 py-3 text-xs space-y-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px]">
                        {ev.action}
                      </span>
                      <span className="font-mono font-medium">
                        {ev.entityType}:{ev.entityKey}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-[var(--text-3)] tabular-nums">
                      {ev.createdAt.slice(0, 19).replace('T', ' ')}
                    </span>
                  </div>
                  <div className="text-[var(--text-2)]">
                    {ev.actorName || `#${ev.actorUserid}`}
                    {ev.reason ? ` · ${ev.reason}` : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
