import { Plus, Trash2, Users } from 'lucide-react'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type { EnvKey, SegmentRecord } from '@/lib/types'

interface SegmentsPageProps {
  envKey: EnvKey
  segments: SegmentRecord[]
  onEdit: (seg: SegmentRecord | null) => void
  onDeleted: () => void
}

export function SegmentsPage({
  envKey,
  segments,
  onEdit,
  onDeleted,
}: SegmentsPageProps) {
  const t = useT()

  const handleDelete = async (seg: SegmentRecord) => {
    const ok = await confirmAction({
      title: `Delete Segment "${seg.name}"`,
      content: `Remove segment ${seg.key} from ${envKey.toUpperCase()}?`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.deleteSegment(envKey, seg.key)
      void showToast('info', 'Segment deleted')
      onDeleted()
    } catch (err) {
      void showToast('error', String(err))
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Users className="size-4 text-[var(--primary-text)]" />
          <span>{t('segmentsTitle')}</span>
        </div>
        <button
          type="button"
          onClick={() => onEdit(null)}
          className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white ff-hover-primary"
        >
          <Plus className="size-3.5" />
          {t('newSegment')}
        </button>
      </div>

      {segments.length === 0 ? (
        <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-xs text-[var(--text-3)]">
          {t('empty')}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {segments.map((seg) => (
            <div
              key={seg.key}
              onClick={() => onEdit(seg)}
              className="ff-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">
                    {seg.name}
                  </div>
                  <div className="font-mono text-xs text-[var(--text-3)]">
                    {seg.key} · v{seg.version}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    void handleDelete(seg)
                  }}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
              {seg.description && (
                <p className="line-clamp-2 text-xs text-[var(--text-2)]">
                  {seg.description}
                </p>
              )}
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <span className="rounded-md bg-[var(--fill)] px-2 py-0.5 font-mono text-[var(--text-2)]">
                  match: {seg.matchMode.toUpperCase()}
                </span>
                <span className="rounded-md bg-[var(--primary-soft)] px-2 py-0.5 text-[var(--primary-text)] tabular-nums">
                  {seg.conditions.length} conditions
                </span>
                {seg.includedSubjects.length > 0 && (
                  <span className="rounded-md bg-[var(--info-soft)] px-2 py-0.5 text-[var(--info-text)] tabular-nums">
                    +{seg.includedSubjects.length} included
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
