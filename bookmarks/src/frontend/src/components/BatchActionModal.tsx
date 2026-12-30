import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Loader2, X } from 'lucide-react'
import { AppSelect, type SelectOption } from '@/components/AppSelect'
import { useBackLayer } from '@/lib/back-intercept'
import { useI18n } from '@/lib/i18n'
import type { Department, Folder, VisibilityScope } from '@/lib/types'
import { useAnimatedPresence, useFrozenSnapshot } from '@/lib/use-animated-presence'
import { cn } from '@/lib/utils'

export type BatchModalMode = 'move_folder' | 'add_tags' | 'set_visibility'

interface BatchActionModalProps {
  mode: BatchModalMode | null
  selectedCount: number
  folders: Folder[]
  departments: Department[]
  onClose: () => void
  onSubmit: (payload: {
    action: BatchModalMode
    folder_id?: string
    tags?: string[]
    visibility?: VisibilityScope
    department_ids?: number[]
  }) => Promise<void>
}

export function BatchActionModal({
  mode,
  selectedCount,
  folders,
  departments,
  onClose,
  onSubmit,
}: BatchActionModalProps) {
  const { t } = useI18n()
  const open = mode !== null
  const { rendered, state: animState } = useAnimatedPresence(open, 160)
  const displayMode = useFrozenSnapshot(mode, open)

  const [folderId, setFolderId] = useState('')
  const [tagsText, setTagsText] = useState('')
  const [visibility, setVisibility] = useState<VisibilityScope>('all')
  const [departmentIds, setDepartmentIds] = useState<number[]>([])
  const [submitting, setSubmitting] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    setFolderId('')
    setTagsText('')
    setVisibility('all')
    setDepartmentIds([])
  }, [open, mode])

  const folderOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: t('folderUncategorized') },
      ...folders.map((f) => ({
        value: f.id,
        label: f.parent_id ? `— ${f.name}` : f.name,
      })),
    ],
    [folders, t],
  )

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!displayMode) return
    if (displayMode === 'add_tags' && !tagsText.trim()) return
    if (
      displayMode === 'set_visibility' &&
      visibility === 'department' &&
      departmentIds.length === 0
    ) {
      return
    }
    setSubmitting(true)
    try {
      const tags = tagsText
        .split(/[,，;]+/)
        .map((s) => s.trim())
        .filter(Boolean)
      await onSubmit({
        action: displayMode,
        folder_id: folderId,
        tags,
        visibility,
        department_ids: visibility === 'department' ? departmentIds : [],
      })
      onClose()
    } finally {
      setSubmitting(false)
    }
  }

  if (!rendered || !displayMode || typeof document === 'undefined') return null

  const title =
    displayMode === 'move_folder'
      ? t('batchMoveTitle')
      : displayMode === 'add_tags'
        ? t('batchTagsTitle')
        : t('batchVisibilityTitle')

  return createPortal(
    <div className="fixed inset-0 z-[75] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
      <div
        data-state={animState}
        onClick={onClose}
        className="bm-backdrop fixed inset-0"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={animState}
        onClick={(e) => e.stopPropagation()}
        className="bm-modal-panel relative z-10 flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--separator)] px-5 py-3.5">
          <div className="min-w-0 flex-1 pr-2">
            <h3 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {title}
            </h3>
            <p className="text-xs text-[var(--text-3)]">
              {t('selectedCount', { count: selectedCount })}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          id="bm-batch-form"
          onSubmit={handleConfirm}
          className="min-h-0 flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-3.5"
        >
          {displayMode === 'move_folder' && (
            <AppSelect
              value={folderId}
              onValueChange={setFolderId}
              options={folderOptions}
              placeholder={t('folderUncategorized')}
            />
          )}

          {displayMode === 'add_tags' && (
            <input
              type="text"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder={t('batchTagsPlaceholder')}
              className="bm-input"
              required
            />
          )}

          {displayMode === 'set_visibility' && (
            <>
              <AppSelect
                value={visibility}
                onValueChange={(v) => setVisibility(v as VisibilityScope)}
                options={[
                  { value: 'all', label: t('scopeAll') },
                  { value: 'department', label: t('scopeDepartment') },
                  { value: 'personal', label: t('scopePersonal') },
                ]}
              />
              {visibility === 'department' && departments.length > 0 && (
                <div className="flex max-h-44 flex-col gap-1 overflow-y-auto rounded-xl bg-[var(--block-2)] p-2">
                  {departments.map((d) => {
                    const checked = departmentIds.includes(d.id)
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() =>
                          setDepartmentIds((prev) =>
                            prev.includes(d.id)
                              ? prev.filter((x) => x !== d.id)
                              : [...prev, d.id],
                          )
                        }
                        className="flex items-start gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-[var(--fill)]"
                      >
                        <span className="flex h-5 items-center">
                          <span
                            className={cn(
                              'inline-flex h-4 w-4 items-center justify-center rounded-[4px] border',
                              checked
                                ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                                : 'border-[var(--text-4)]',
                            )}
                          >
                            {checked && <Check className="h-3 w-3 stroke-[3]" />}
                          </span>
                        </span>
                        <span className="leading-5 text-[var(--text)]">
                          {d.name}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </>
          )}
        </form>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-4 text-[13px] font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="bm-batch-form"
            disabled={submitting}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white hover:bg-[var(--brand-hover)] disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{t('applyAction')}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
