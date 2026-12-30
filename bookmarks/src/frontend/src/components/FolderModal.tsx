import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Loader2, X } from 'lucide-react'
import { AppSelect, type SelectOption } from '@/components/AppSelect'
import {
  FOLDER_COLOR_LIST,
  FOLDER_ICON_LIST,
} from '@/components/FolderIcons'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Folder } from '@/lib/types'
import { useAnimatedPresence, useFrozenSnapshot } from '@/lib/use-animated-presence'
import { useBackLayer } from '@/lib/back-intercept'
import { cn } from '@/lib/utils'

interface FolderModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  folder: Folder | null
  folders: Folder[]
  onSaved: () => void
}

export function FolderModal({
  open,
  onOpenChange,
  folder,
  folders,
  onSaved,
}: FolderModalProps) {
  const { t } = useI18n()
  const { rendered, state: animState } = useAnimatedPresence(open, 160)
  const displayFolder = useFrozenSnapshot(folder, open)
  const isEditing = Boolean(displayFolder)

  const [name, setName] = useState('')
  const [parentId, setParentId] = useState('')
  const [icon, setIcon] = useState('folder')
  const [color, setColor] = useState('brand')
  const [saving, setSaving] = useState(false)

  useBackLayer(open, () => onOpenChange(false))

  useEffect(() => {
    if (!open) return
    if (folder) {
      setName(folder.name)
      setParentId(folder.parent_id || '')
      setIcon(folder.icon || 'folder')
      setColor(folder.color || 'brand')
    } else {
      setName('')
      setParentId('')
      setIcon('folder')
      setColor('brand')
    }
  }, [open, folder])

  const parentOptions = useMemo<SelectOption[]>(() => {
    const list: SelectOption[] = [{ value: '', label: t('noParentFolder') }]
    for (const f of folders) {
      if (folder && f.id === folder.id) continue
      list.push({ value: f.id, label: f.name })
    }
    return list
  }, [folders, folder, t])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        parent_id: parentId,
        icon,
        color,
        sort_order: folder?.sort_order ?? (folders.length + 1) * 10,
      }
      if (folder) {
        await api.updateFolder(folder.id, payload)
      } else {
        await api.createFolder(payload)
      }
      void showToast('success', t('folderSaved'))
      onSaved()
      onOpenChange(false)
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Save failed',
      )
    } finally {
      setSaving(false)
    }
  }

  if (!rendered || typeof document === 'undefined') return null

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
      <div
        data-state={animState}
        onClick={() => onOpenChange(false)}
        className="bm-backdrop fixed inset-0"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={animState}
        className="bm-modal-panel relative z-10 flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--separator)] px-5 py-3.5">
          <h3 className="text-[15px] font-semibold text-[var(--text)]">
            {isEditing ? t('editFolder') : t('newFolder')}
          </h3>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          id="bm-folder-form"
          onSubmit={handleSubmit}
          className="min-h-0 flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4"
        >
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="bm-folder-name"
              className="text-[13px] font-medium text-[var(--text)]"
            >
              {t('folderName')}{' '}
              <span className="text-[var(--danger-text)]">*</span>
            </label>
            <input
              id="bm-folder-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('folderNamePlaceholder')}
              className="bm-input"
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="bm-folder-parent"
              className="text-[13px] font-medium text-[var(--text)]"
            >
              {t('parentFolder')}
            </label>
            <AppSelect
              id="bm-folder-parent"
              value={parentId}
              onValueChange={setParentId}
              options={parentOptions}
            />
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-medium text-[var(--text)]">
              {t('folderIcon')}
            </span>
            <div className="grid grid-cols-5 gap-2">
              {FOLDER_ICON_LIST.map(({ key, Icon }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setIcon(key)}
                  className={cn(
                    'flex h-9 items-center justify-center rounded-lg transition-colors',
                    icon === key
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] ring-1 ring-inset ring-[var(--brand)]'
                      : 'bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)]',
                  )}
                >
                  <Icon className="h-4 w-4" />
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-medium text-[var(--text)]">
              {t('folderColor')}
            </span>
            <div className="flex items-center gap-3">
              {FOLDER_COLOR_LIST.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setColor(item.key)}
                  aria-label={item.key}
                  className={cn(
                    'h-6 w-6 rounded-full transition-transform',
                    item.swatch,
                    color === item.key &&
                      'ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--block)] scale-105',
                  )}
                />
              ))}
            </div>
          </div>
        </form>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-5 py-3.5">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-4 text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="bm-folder-form"
            disabled={saving || !name.trim()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] disabled:opacity-60"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{t('save')}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
