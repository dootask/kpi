import { useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  GitBranch,
  Loader2,
  RotateCcw,
  Undo2,
} from 'lucide-react'
import { formatYmdUtc } from '#/lib/gantt-utils'
import { useI18n } from '#/lib/i18n'
import type { PendingScheduleEdit } from '#/lib/types'

export interface PendingChangesBarProps {
  edits: Array<PendingScheduleEdit>
  saving: boolean
  onUndoOne: (taskId: number) => void
  onUndoAll: () => void
  onCommit: () => void
  onCascadeFromEdit: (edit: PendingScheduleEdit) => void
}

export function PendingChangesBar({
  edits,
  saving,
  onUndoOne,
  onUndoAll,
  onCommit,
  onCascadeFromEdit,
}: PendingChangesBarProps) {
  const { t } = useI18n()
  const [expanded, setExpanded] = useState(false)

  if (edits.length === 0) return null

  return (
    <div
      className={`fixed right-4 bottom-4 z-40 rounded-2xl bg-[var(--overlay)] text-[var(--text)] transition-all duration-200 ${
        expanded
          ? 'w-[560px] max-w-[calc(100vw-32px)] p-3.5'
          : 'px-3.5 py-2.5'
      }`}
      style={{
        boxShadow: 'var(--overlay-shadow)',
        marginBottom: 'var(--safe-area-bottom, 0px)',
      }}
    >
      {expanded ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[var(--brand)] px-1.5 text-[11px] font-bold leading-none text-white tabular-nums">
                <span>{edits.length}</span>
              </span>
              <span className="text-xs font-semibold">{t('pendingTitle')}</span>
            </div>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] gt-hover-fill hover:text-[var(--text)]"
            >
              <ChevronDown className="h-4 w-4" />
            </button>
          </div>

          <div className="max-h-64 overflow-auto rounded-xl border border-[var(--separator)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--separator)] bg-[var(--block-2)] text-[11px] text-[var(--text-3)]">
                  <th className="px-3 py-2 font-medium whitespace-nowrap">{t('pendingTask')}</th>
                  <th className="px-2 py-2 font-medium whitespace-nowrap">
                    {t('pendingOriginal')}
                  </th>
                  <th className="px-2 py-2 font-medium whitespace-nowrap">
                    {t('pendingUpdated')}
                  </th>
                  <th className="py-2 pr-3 pl-2 text-right font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)]">
                {edits.map((item) => (
                  <tr key={item.taskId} className="gt-hover-block">
                    <td className="max-w-[160px] truncate px-3 py-2 font-medium">
                      {item.taskName}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 font-mono text-[11px] text-[var(--text-3)]">
                      {item.wasUnscheduled
                        ? t('pendingUnscheduled')
                        : `${formatYmdUtc(item.oldStartAtMs)} ~ ${formatYmdUtc(item.oldEndAtMs)}`}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 font-mono text-[11px] font-medium text-[var(--primary-text)]">
                      {formatYmdUtc(item.newStartAtMs)} ~{' '}
                      {formatYmdUtc(item.newEndAtMs)}
                    </td>
                    <td className="whitespace-nowrap py-2 pr-3 pl-2 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          title={t('pendingCascade')}
                          onClick={() => onCascadeFromEdit(item)}
                          disabled={saving}
                          className="inline-flex h-6 items-center gap-1 rounded-md bg-[var(--info-soft)] px-1.5 text-[11px] font-medium text-[var(--info-text)] hover:opacity-85 disabled:opacity-40"
                        >
                          <GitBranch className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title={t('pendingUndo')}
                          onClick={() => onUndoOne(item.taskId)}
                          disabled={saving}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] gt-hover-fill hover:text-[var(--danger-text)] disabled:opacity-40"
                        >
                          <Undo2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onUndoAll}
              disabled={saving}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-[var(--text-2)] gt-hover-fill disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{t('pendingUndoAll')}</span>
            </button>
            <button
              type="button"
              onClick={onCommit}
              disabled={saving}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white gt-hover-primary disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              <span>
                {saving ? t('pendingCommitting') : t('pendingCommit')}
              </span>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text)] hover:text-[var(--primary-text)]"
          >
            <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[var(--brand)] px-1.5 text-[11px] font-bold leading-none text-white tabular-nums">
              <span>{edits.length}</span>
            </span>
            <span>{t('pendingTitle')}</span>
            <ChevronUp className="h-3.5 w-3.5 text-[var(--text-3)]" />
          </button>

          <span className="h-4 w-px bg-[var(--separator)]" />

          <button
            type="button"
            onClick={onUndoAll}
            disabled={saving}
            className="inline-flex h-7 items-center rounded-lg px-2 text-xs text-[var(--text-2)] gt-hover-fill disabled:opacity-50"
          >
            {t('pendingUndoAll')}
          </button>

          <button
            type="button"
            onClick={onCommit}
            disabled={saving}
            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white gt-hover-primary disabled:opacity-60"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ArrowRight className="h-3.5 w-3.5" />
            )}
            <span>{saving ? t('pendingCommitting') : t('pendingCommit')}</span>
          </button>
        </div>
      )}
    </div>
  )
}
