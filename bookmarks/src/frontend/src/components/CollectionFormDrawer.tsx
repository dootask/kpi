import { useEffect, useMemo, useState } from 'react'
import { Check, Loader2, Search } from 'lucide-react'
import { FaviconBadge } from '@/components/BookmarkCard'
import { Drawer } from '@/components/Drawer'
import { FOLDER_COLOR_LIST, FOLDER_ICON_LIST } from '@/components/FolderIcons'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Bookmark, Collection } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import { cn, extractHostname } from '@/lib/utils'

interface CollectionFormDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  collection: Collection | null
  allBookmarks: Bookmark[]
  onSaved: (saved: Collection) => void
}

export function CollectionFormDrawer({
  open,
  onOpenChange,
  collection,
  allBookmarks,
  onSaved,
}: CollectionFormDrawerProps) {
  const { t } = useI18n()
  const display = useFrozenSnapshot(collection, open)
  const isEditing = Boolean(display)

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [icon, setIcon] = useState('sparkles')
  const [color, setColor] = useState('brand')
  const [isPinned, setIsPinned] = useState(true)
  const [isPublic, setIsPublic] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [filterText, setFilterText] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setFilterText('')
    if (collection) {
      setTitle(collection.title)
      setDescription(collection.description)
      setIcon(collection.icon || 'sparkles')
      setColor(collection.color || 'brand')
      setIsPinned(collection.is_pinned)
      setIsPublic(collection.is_public)
      setSelectedIds(collection.bookmark_ids ?? [])
    } else {
      setTitle('')
      setDescription('')
      setIcon('sparkles')
      setColor('brand')
      setIsPinned(true)
      setIsPublic(false)
      setSelectedIds([])
    }
  }, [open, collection])

  const filteredBookmarks = useMemo(() => {
    const q = filterText.trim().toLowerCase()
    return allBookmarks
      .filter((b) => !b.is_archived)
      .filter(
        (b) =>
          !q ||
          b.title.toLowerCase().includes(q) ||
          b.url.toLowerCase().includes(q) ||
          (b.shortcut && b.shortcut.toLowerCase().includes(q)),
      )
  }, [allBookmarks, filterText])

  const toggleId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return
    setSaving(true)
    try {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        icon,
        color,
        is_pinned: isPinned,
        is_public: isPublic,
        sort_order: collection?.sort_order ?? 20,
        bookmark_ids: selectedIds,
      }
      const res = collection
        ? await api.updateCollection(collection.id, payload)
        : await api.createCollection(payload)
      void showToast('success', t('collectionSaved'))
      onSaved(res.collection)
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

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={isEditing ? t('editCollection') : t('newCollection')}
      description={t('collectionsHint')}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-4 text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="bm-collection-form"
            disabled={saving || !title.trim()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] disabled:opacity-60"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{saving ? t('saving') : t('save')}</span>
          </button>
        </>
      }
    >
      <form
        id="bm-collection-form"
        onSubmit={handleSubmit}
        className="flex flex-col gap-4"
      >
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="bm-col-title"
            className="text-[13px] font-medium text-[var(--text)]"
          >
            {t('collectionTitleField')}{' '}
            <span className="text-[var(--danger-text)]">*</span>
          </label>
          <input
            id="bm-col-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('collectionTitlePlaceholder')}
            className="bm-input"
            required
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="bm-col-desc"
            className="text-[13px] font-medium text-[var(--text)]"
          >
            {t('collectionDescField')}
          </label>
          <textarea
            id="bm-col-desc"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('collectionDescPlaceholder')}
            className="bm-textarea"
          />
        </div>

        {/* Icon & Color */}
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

        {/* Switches */}
        <div className="flex flex-col gap-2">
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-[var(--text)]">
                {t('collectionPinField')}
              </p>
              <p className="text-xs text-[var(--text-3)]">
                {t('collectionPinHint')}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isPinned}
              onClick={() => setIsPinned((v) => !v)}
              className={cn(
                'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors',
                isPinned ? 'bg-[var(--brand)]' : 'bg-[var(--fill-button)]',
              )}
            >
              <span
                className={cn(
                  'inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform',
                  isPinned ? 'translate-x-[22px]' : 'translate-x-[2px]',
                )}
              />
            </button>
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-[var(--text)]">
                {t('collectionPublicField')}
              </p>
              <p className="text-xs text-[var(--text-3)]">
                {t('collectionPublicHint')}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isPublic}
              onClick={() => setIsPublic((v) => !v)}
              className={cn(
                'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors',
                isPublic ? 'bg-[var(--brand)]' : 'bg-[var(--fill-button)]',
              )}
            >
              <span
                className={cn(
                  'inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform',
                  isPublic ? 'translate-x-[22px]' : 'translate-x-[2px]',
                )}
              />
            </button>
          </label>
        </div>

        {/* Bookmark multi-selector */}
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-medium text-[var(--text)]">
            {t('collectionBookmarksField', { count: selectedIds.length })}
          </span>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder={t('collectionSearchBookmarks')}
              className="bm-input pl-8"
            />
          </div>
          <div className="flex max-h-60 flex-col gap-0.5 overflow-y-auto rounded-xl bg-[var(--block-2)] p-1.5">
            {filteredBookmarks.map((b) => {
              const checked = selectedIds.includes(b.id)
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => toggleId(b.id)}
                  className="flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-[var(--fill)]"
                >
                  <span className="flex h-5 items-center">
                    <span
                      className={cn(
                        'inline-flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors',
                        checked
                          ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                          : 'border-[var(--text-4)] bg-transparent',
                      )}
                    >
                      {checked && <Check className="h-3 w-3 stroke-[3]" />}
                    </span>
                  </span>
                  <FaviconBadge
                    favicon={b.favicon}
                    title={b.title}
                    url={b.url}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium leading-5 text-[var(--text)]">
                      {b.title}
                    </p>
                    <p className="truncate text-[11px] text-[var(--text-3)]">
                      {extractHostname(b.url)}
                    </p>
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      </form>
    </Drawer>
  )
}
