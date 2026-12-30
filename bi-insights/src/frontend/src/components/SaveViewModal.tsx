import { useEffect, useState } from 'react'
import { BookmarkPlus, X } from 'lucide-react'
import { createSavedViewApi } from '#/lib/api'
import { useBackLayer } from '#/lib/back-intercept'
import { showToast } from '#/lib/dootask'
import { useLocale } from '#/lib/i18n'
import type { GlobalFilterState, SavedViewRecord } from '#/lib/types'
import { useAnimatedPresence } from '#/lib/use-animated-presence'

export interface SaveViewModalProps {
  open: boolean
  filter: GlobalFilterState
  onClose: () => void
  onSaved: (view: SavedViewRecord) => void
}

export function SaveViewModal({
  open,
  filter,
  onClose,
  onSaved,
}: SaveViewModalProps) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 180)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [isShared, setIsShared] = useState(true)
  const [saving, setSaving] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (open) {
      setName('')
      setDescription('')
      setIsShared(true)
    }
  }, [open])

  if (!rendered) return null

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    try {
      const res = await createSavedViewApi({
        name: name.trim(),
        description: description.trim(),
        isShared,
        projectIds: filter.projectIds,
        dateRangePreset: filter.range,
        startDate: filter.startDate,
        endDate: filter.endDate,
        groupBy: filter.groupBy,
      })
      await showToast('success', t('savedToast'))
      onSaved(res.view)
      onClose()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
      role="dialog"
      aria-modal="true"
      data-state={state}
    >
      <div
        className="bi-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="bi-modal-panel relative z-10 flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--block)] p-5"
        data-state={state}
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
            <BookmarkPlus className="h-4 w-4 text-[var(--primary-text)]" />
            {t('newViewBtn')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--fill)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('viewNameLabel')}
            </label>
            <input
              type="text"
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('viewNamePlaceholder')}
              className="bi-input"
              autoFocus
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('viewDescLabel')}
            </label>
            <input
              type="text"
              maxLength={160}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="bi-input"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs text-[var(--text-2)] select-none">
            <input
              type="checkbox"
              checked={isShared}
              onChange={(e) => setIsShared(e.target.checked)}
              className="h-4 w-4 rounded accent-[var(--brand)]"
            />
            {t('viewSharedLabel')}
          </label>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            disabled={saving || !name.trim()}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-primary px-4 text-xs font-medium text-primary-foreground transition bi-hover-primary disabled:opacity-60"
          >
            {saving ? t('saving') : t('save')}
          </button>
        </div>
      </form>
    </div>
  )
}
