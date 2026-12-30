import { Printer } from 'lucide-react'
import { Modal } from '@/components/Modal'
import { formatTimecode } from '@/lib/coords'
import { useI18n } from '@/lib/i18n'
import type { Annotation, Version } from '@/lib/types'

export interface PrintChecklistModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectName: string
  assetName: string
  version: Version
  annotations: Annotation[]
  externalOnly?: boolean
}

export function PrintChecklistModal({
  open,
  onOpenChange,
  projectName,
  assetName,
  version,
  annotations,
  externalOnly = false,
}: PrintChecklistModalProps) {
  const { t } = useI18n()
  const filtered = externalOnly
    ? annotations.filter((a) => a.visibility === 'external')
    : annotations

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t('printChecklist')}
      maxWidthClass="max-w-4xl"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-4 text-[13px] font-medium text-[var(--text)] pf-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white pf-hover-primary"
          >
            <Printer className="h-3.5 w-3.5" />
            {t('printChecklist')}
          </button>
        </>
      }
    >
      <div className="pf-print-sheet space-y-4 text-[var(--text)]">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--separator)] pb-3">
          <div>
            <p className="text-xs text-[var(--text-3)]">{projectName}</p>
            <h2 className="text-lg font-semibold">
              {assetName} · v{version.version_num}
            </h2>
            <p className="text-xs text-[var(--text-2)]">
              {version.original_filename} · SHA-256: {version.sha256?.slice(0, 12) || '—'} · {t('checklistItemsCount')}: {filtered.length}
            </p>
          </div>
          {version.media_kind === 'image' && version.media_url && (
            <div className="relative h-20 w-32 overflow-hidden rounded-lg border border-[var(--separator)]">
              <img
                src={version.media_url}
                alt={assetName}
                className="h-full w-full object-cover"
              />
              {filtered.map((a) => (
                <span
                  key={a.id}
                  style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#2F7AE5] text-[9px] font-bold text-white"
                >
                  {a.number}
                </span>
              ))}
            </div>
          )}
        </div>

        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--separator)] text-[var(--text-2)]">
              <th className="py-2 pr-2 whitespace-nowrap">#</th>
              <th className="py-2 pr-2 whitespace-nowrap">{t('colLocation')}</th>
              <th className="py-2 pr-2 whitespace-nowrap">{t('colStatus')}</th>
              <th className="py-2 pr-2 whitespace-nowrap">{t('colAuthor')}</th>
              <th className="py-2 pr-2">{t('colCommentReplies')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--separator)]">
            {filtered.map((a) => (
              <tr key={a.id}>
                <td className="py-2.5 pr-2 align-top font-semibold tabular-nums">
                  #{a.number}
                </td>
                <td className="py-2.5 pr-2 align-top whitespace-nowrap tabular-nums text-[var(--text-2)]">
                  {version.media_kind === 'video'
                    ? `${formatTimecode(a.time_start_ms)}${a.time_end_ms ? `–${formatTimecode(a.time_end_ms)}` : ''}`
                    : version.media_kind === 'pdf'
                      ? `P${a.page_num} (${Math.round(a.x * 100)}%,${Math.round(a.y * 100)}%)`
                      : `(${Math.round(a.x * 100)}%, ${Math.round(a.y * 100)}%)`}
                  {a.needs_reposition && (
                    <div className="text-[10px] font-medium text-[var(--warning-text)]">
                      [{t('repositionBadge')}]
                    </div>
                  )}
                </td>
                <td className="py-2.5 pr-2 align-top whitespace-nowrap">
                  {a.status === 'resolved' ? t('filterResolved') : t('filterOpen')}
                  {a.is_blocking ? ` · ${t('blockingBadge')}` : ''}
                </td>
                <td className="py-2.5 pr-2 align-top whitespace-nowrap">
                  {a.author_name}
                </td>
                <td className="py-2.5 align-top">
                  <p>{a.body}</p>
                  {a.replies.length > 0 && (
                    <div className="mt-1 space-y-0.5 pl-3 text-[11px] text-[var(--text-2)]">
                      {a.replies.map((r) => (
                        <p key={r.id}>
                          <strong>{r.author_name}:</strong> {r.body}
                        </p>
                      ))}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}
