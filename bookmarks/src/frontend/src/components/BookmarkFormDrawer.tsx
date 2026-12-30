import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Loader2,
  Plus,
  Sparkles,
  X,
} from 'lucide-react'
import { AppSelect, type SelectOption } from '@/components/AppSelect'
import { FaviconBadge } from '@/components/BookmarkCard'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  Bookmark,
  BookmarkPayload,
  Department,
  Folder,
  Tag,
  VisibilityScope,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import { cn, extractHostname } from '@/lib/utils'

interface BookmarkFormDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  bookmark: Bookmark | null
  defaultFolderId?: string
  folders: Folder[]
  tags: Tag[]
  departments: Department[]
  onSaved: (saved: Bookmark, isNew: boolean) => void
  onInspectExisting?: (existing: Bookmark) => void
}

function buildIndentedFolderOptions(
  folders: Folder[],
  uncategorizedLabel: string,
): SelectOption[] {
  const byParent = new Map<string, Folder[]>()
  for (const f of folders) {
    const pid = f.parent_id || ''
    const arr = byParent.get(pid) ?? []
    arr.push(f)
    byParent.set(pid, arr)
  }
  const opts: SelectOption[] = [{ value: '', label: uncategorizedLabel }]
  const visited = new Set<string>()
  const walk = (parentId: string, depth: number) => {
    const children = byParent.get(parentId) ?? []
    for (const f of children) {
      if (visited.has(f.id)) continue
      visited.add(f.id)
      const prefix = depth > 0 ? `${'— '.repeat(depth)}` : ''
      opts.push({ value: f.id, label: `${prefix}${f.name}` })
      walk(f.id, depth + 1)
    }
  }
  walk('', 0)
  for (const f of folders) {
    if (!visited.has(f.id)) {
      opts.push({ value: f.id, label: f.name })
    }
  }
  return opts
}

export function BookmarkFormDrawer({
  open,
  onOpenChange,
  bookmark,
  defaultFolderId = '',
  folders,
  tags,
  departments,
  onSaved,
  onInspectExisting,
}: BookmarkFormDrawerProps) {
  const { t } = useI18n()
  const displayBookmark = useFrozenSnapshot(bookmark, open)
  const isEditing = Boolean(displayBookmark)

  const [url, setUrl] = useState('')
  const [shortcut, setShortcut] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [ogImage, setOgImage] = useState('')
  const [favicon, setFavicon] = useState('')
  const [folderId, setFolderId] = useState('')
  const [visibility, setVisibility] = useState<VisibilityScope>('all')
  const [departmentIds, setDepartmentIds] = useState<number[]>([])
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [newTagInput, setNewTagInput] = useState('')
  const [isPinned, setIsPinned] = useState(false)
  const [duplicateMatches, setDuplicateMatches] = useState<Bookmark[]>([])

  const [fetching, setFetching] = useState(false)
  const [saving, setSaving] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [coverErr, setCoverErr] = useState(false)
  const [formError, setFormError] = useState<{
    field: 'url' | 'title' | 'departments' | 'general'
    message: string
  } | null>(null)

  const urlInputRef = useRef<HTMLInputElement>(null)
  const titleInputRef = useRef<HTMLInputElement>(null)
  const deptRef = useRef<HTMLDivElement>(null)
  const lastAutoFetchedUrl = useRef('')

  useEffect(() => {
    if (!open) return
    setFormError(null)
    setCoverErr(false)
    setNewTagInput('')
    setAdvancedOpen(false)
    setDuplicateMatches([])
    if (bookmark) {
      setUrl(bookmark.url)
      setShortcut(bookmark.shortcut || '')
      setTitle(bookmark.title)
      setDescription(bookmark.description)
      setOgImage(bookmark.og_image)
      setFavicon(bookmark.favicon)
      setFolderId(bookmark.folder_id || '')
      setVisibility(bookmark.visibility || 'all')
      setDepartmentIds(bookmark.department_ids ?? [])
      setSelectedTags(bookmark.tags.map((item) => item.name))
      setIsPinned(bookmark.is_pinned)
      lastAutoFetchedUrl.current = bookmark.url
    } else {
      setUrl('')
      setShortcut('')
      setTitle('')
      setDescription('')
      setOgImage('')
      setFavicon('')
      setFolderId(
        defaultFolderId && defaultFolderId !== 'uncategorized'
          ? defaultFolderId
          : '',
      )
      setVisibility('all')
      setDepartmentIds([])
      setSelectedTags([])
      setIsPinned(false)
      lastAutoFetchedUrl.current = ''
    }
  }, [open, bookmark, defaultFolderId])

  // Real-time duplicate URL check (debounced 320ms)
  useEffect(() => {
    if (!open) return
    const clean = url.trim()
    if (clean.length < 4) {
      setDuplicateMatches([])
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      api
        .checkDuplicateURL(clean, bookmark?.id)
        .then((res) => {
          if (!cancelled) setDuplicateMatches(res.duplicates ?? [])
        })
        .catch(() => {
          if (!cancelled) setDuplicateMatches([])
        })
    }, 320)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [open, url, bookmark?.id])

  const folderOptions = useMemo(
    () => buildIndentedFolderOptions(folders, t('folderUncategorized')),
    [folders, t],
  )

  const visibilityOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: t('scopeAll') },
      { value: 'department', label: t('scopeDepartment') },
      { value: 'personal', label: t('scopePersonal') },
    ],
    [t],
  )

  const runFetchMeta = async (targetUrl: string, overwriteAll: boolean) => {
    const clean = targetUrl.trim()
    if (!clean) return
    let candidate = clean
    if (!candidate.includes('://')) candidate = `https://${candidate}`
    try {
      new URL(candidate)
    } catch {
      return
    }
    setFetching(true)
    lastAutoFetchedUrl.current = clean
    try {
      const { meta } = await api.fetchMeta(candidate)
      if (overwriteAll || !title.trim()) {
        if (meta.title) setTitle(meta.title)
      }
      if (overwriteAll || !description.trim()) {
        if (meta.description) setDescription(meta.description)
      }
      if (overwriteAll || !ogImage.trim()) {
        if (meta.og_image) {
          setOgImage(meta.og_image)
          setCoverErr(false)
        }
      }
      if (overwriteAll || !favicon.trim()) {
        if (meta.favicon) setFavicon(meta.favicon)
      }
      if (overwriteAll) {
        void showToast('success', t('fetchMetaSuccess'))
      }
    } catch {
      if (overwriteAll) {
        void showToast('warning', t('fetchMetaBlocked'))
      }
    } finally {
      setFetching(false)
    }
  }

  // Auto-fetch metadata when user pastes a new URL
  const handleUrlPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').trim()
    if (
      pasted &&
      /^https?:\/\/\S+/i.test(pasted) &&
      pasted !== lastAutoFetchedUrl.current
    ) {
      window.setTimeout(() => {
        void runFetchMeta(pasted, false)
      }, 60)
    }
  }

  const toggleDept = (id: number) => {
    setDepartmentIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  const toggleTag = (name: string) => {
    setSelectedTags((prev) =>
      prev.some((x) => x.toLowerCase() === name.toLowerCase())
        ? prev.filter((x) => x.toLowerCase() !== name.toLowerCase())
        : [...prev, name],
    )
  }

  const handleAddTag = () => {
    const clean = newTagInput.trim()
    if (!clean) return
    if (!selectedTags.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      setSelectedTags((prev) => [...prev, clean])
    }
    setNewTagInput('')
  }

  const focusField = (el: HTMLElement | null) => {
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    const isTouch =
      typeof window !== 'undefined' &&
      window.matchMedia('(pointer: coarse)').matches
    if (!isTouch && typeof (el as HTMLInputElement).focus === 'function') {
      ;(el as HTMLInputElement).focus({ preventScroll: true })
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)
    const cleanUrl = url.trim()
    const cleanTitle = title.trim()
    if (!cleanUrl) {
      setFormError({ field: 'url', message: t('urlRequired') })
      focusField(urlInputRef.current)
      return
    }
    if (!cleanTitle) {
      setFormError({ field: 'title', message: t('titleRequired') })
      focusField(titleInputRef.current)
      return
    }
    if (visibility === 'department' && departmentIds.length === 0) {
      setFormError({ field: 'departments', message: t('deptRequired') })
      focusField(deptRef.current)
      return
    }

    const payload: BookmarkPayload = {
      title: cleanTitle,
      url: cleanUrl,
      shortcut: shortcut.trim().toLowerCase().replace(/[^a-z0-9_-]/g, ''),
      description: description.trim(),
      og_image: ogImage.trim(),
      favicon: favicon.trim(),
      folder_id: folderId,
      visibility,
      department_ids: visibility === 'department' ? departmentIds : [],
      tags: selectedTags,
      is_pinned: isPinned,
    }

    setSaving(true)
    try {
      if (bookmark) {
        const res = await api.updateBookmark(bookmark.id, payload)
        onSaved(res.bookmark, false)
        void showToast('success', t('bookmarkUpdated'))
      } else {
        const res = await api.createBookmark(payload)
        onSaved(res.bookmark, true)
        void showToast('success', t('bookmarkCreated'))
      }
      onOpenChange(false)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Save failed'
      setFormError({ field: 'general', message: msg })
      void showToast('error', msg)
    } finally {
      setSaving(false)
    }
  }

  const showPreview = Boolean(url.trim() && (title.trim() || ogImage.trim() || favicon.trim()))

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={isEditing ? t('drawerEditTitle') : t('drawerCreateTitle')}
      description={isEditing ? t('drawerEditDesc') : t('drawerCreateDesc')}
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
            form="bm-bookmark-form"
            disabled={saving}
            className="inline-flex h-8 pointer-coarse:h-10 min-w-[84px] items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] disabled:opacity-60"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{saving ? t('saving') : t('save')}</span>
          </button>
        </>
      }
    >
      <form
        id="bm-bookmark-form"
        onSubmit={handleSubmit}
        className="flex flex-col gap-4"
        noValidate
      >
        {/* URL + auto-fetch button */}
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="bm-url"
            className="text-[13px] font-medium text-[var(--text)]"
          >
            {t('fieldUrl')} <span className="text-[var(--danger-text)]">*</span>
          </label>
          <div className="flex items-center gap-2">
            <input
              ref={urlInputRef}
              id="bm-url"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onPaste={handleUrlPaste}
              onBlur={() => {
                if (
                  url.trim() &&
                  !title.trim() &&
                  url.trim() !== lastAutoFetchedUrl.current
                ) {
                  void runFetchMeta(url, false)
                }
              }}
              placeholder={t('fieldUrlPlaceholder')}
              className="bm-input flex-1"
            />
            <button
              type="button"
              onClick={() => void runFetchMeta(url, true)}
              disabled={fetching || !url.trim()}
              className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg pointer-coarse:rounded-[10px] bg-[var(--primary-soft)] px-3 text-[13px] font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)] disabled:opacity-50 whitespace-nowrap"
            >
              {fetching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>{fetching ? t('fetchingMeta') : t('fetchMeta')}</span>
            </button>
          </div>
          {formError?.field === 'url' && (
            <p className="text-xs text-[var(--danger-text)]">
              {formError.message}
            </p>
          )}
          {duplicateMatches.length > 0 && (
            <div className="mt-1 flex items-center justify-between gap-2 rounded-xl bg-[var(--warning-soft)] px-3 py-2 text-xs text-[var(--warning-text)]">
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {t('duplicateAlertInline', {
                    names: duplicateMatches.map((m) => m.title).join(' / '),
                  })}
                </span>
              </div>
              {onInspectExisting && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false)
                    onInspectExisting(duplicateMatches[0])
                  }}
                  className="shrink-0 rounded-md bg-[var(--block)] px-2 py-0.5 text-[11px] font-medium text-[var(--text)] hover:bg-[var(--fill)]"
                >
                  {t('duplicateInspectExisting')}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Live metadata preview (flat --block-2 surface, NOT nested card) */}
        {showPreview && (
          <div className="overflow-hidden rounded-xl bg-[var(--block-2)]">
            {ogImage && !coverErr && (
              <div className="h-28 w-full overflow-hidden bg-[var(--fill)]">
                <img
                  src={ogImage}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                  onError={() => setCoverErr(true)}
                />
              </div>
            )}
            <div className="flex items-center gap-2.5 px-3 py-2.5">
              <FaviconBadge
                favicon={favicon}
                title={title || url}
                url={url}
                size="sm"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-[var(--text)]">
                  {title || extractHostname(url)}
                </p>
                <p className="truncate text-xs text-[var(--text-3)]">
                  {extractHostname(url)}
                </p>
              </div>
              <span className="shrink-0 rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] text-[var(--text-3)]">
                {t('previewCardLabel')}
              </span>
            </div>
          </div>
        )}

        {/* Title */}
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="bm-title"
            className="text-[13px] font-medium text-[var(--text)]"
          >
            {t('fieldTitle')}{' '}
            <span className="text-[var(--danger-text)]">*</span>
          </label>
          <input
            ref={titleInputRef}
            id="bm-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('fieldTitlePlaceholder')}
            className="bm-input"
          />
          {formError?.field === 'title' && (
            <p className="text-xs text-[var(--danger-text)]">
              {formError.message}
            </p>
          )}
        </div>

        {/* Short Alias */}
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="bm-shortcut"
            className="text-[13px] font-medium text-[var(--text)]"
          >
            {t('fieldShortcut')}
          </label>
          <div className="relative flex items-center">
            <span className="pointer-events-none absolute left-3 font-mono text-xs text-[var(--text-3)]">
              /
            </span>
            <input
              id="bm-shortcut"
              type="text"
              value={shortcut}
              onChange={(e) =>
                setShortcut(
                  e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''),
                )
              }
              maxLength={32}
              placeholder={t('fieldShortcutPlaceholder')}
              className="bm-input pl-6 font-mono text-[13px]"
            />
          </div>
        </div>

        {/* Description */}
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="bm-desc"
            className="text-[13px] font-medium text-[var(--text)]"
          >
            {t('fieldDesc')}
          </label>
          <textarea
            id="bm-desc"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('fieldDescPlaceholder')}
            className="bm-textarea"
          />
        </div>

        {/* Folder & Visibility side by side */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="bm-folder"
              className="text-[13px] font-medium text-[var(--text)]"
            >
              {t('fieldFolder')}
            </label>
            <AppSelect
              id="bm-folder"
              value={folderId}
              onValueChange={setFolderId}
              options={folderOptions}
              placeholder={t('folderUncategorized')}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="bm-visibility"
              className="text-[13px] font-medium text-[var(--text)]"
            >
              {t('fieldVisibility')}
            </label>
            <AppSelect
              id="bm-visibility"
              value={visibility}
              onValueChange={(v) => setVisibility(v as VisibilityScope)}
              options={visibilityOptions}
            />
          </div>
        </div>

        {/* Department multi-select when visibility === 'department' */}
        {visibility === 'department' && (
          <div ref={deptRef} className="flex flex-col gap-2">
            <span className="text-[13px] font-medium text-[var(--text)]">
              {t('fieldDepartments')}{' '}
              <span className="text-[var(--danger-text)]">*</span>
            </span>
            {departments.length === 0 ? (
              <p className="rounded-lg bg-[var(--block-2)] px-3 py-2 text-xs text-[var(--text-3)]">
                {t('noDepartmentsHint')}
              </p>
            ) : (
              <div className="flex max-h-40 flex-col gap-1 overflow-y-auto rounded-xl bg-[var(--block-2)] p-2">
                {departments.map((d) => {
                  const checked = departmentIds.includes(d.id)
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => toggleDept(d.id)}
                      className="flex items-start gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-[var(--fill)]"
                      style={{ paddingLeft: `${8 + d.level * 14}px` }}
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
                      <span className="min-w-0 flex-1 leading-5 text-[var(--text)]">
                        {d.name}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
            {formError?.field === 'departments' && (
              <p className="text-xs text-[var(--danger-text)]">
                {formError.message}
              </p>
            )}
          </div>
        )}

        {/* Tags */}
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-medium text-[var(--text)]">
            {t('fieldTags')}
          </span>
          {selectedTags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {selectedTags.map((tagName) => (
                <span
                  key={tagName}
                  className="inline-flex h-6 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                >
                  <span>#{tagName}</span>
                  <button
                    type="button"
                    onClick={() => toggleTag(tagName)}
                    className="inline-flex h-4 w-4 items-center justify-center rounded-full hover:bg-[var(--primary-soft-hover)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newTagInput}
              onChange={(e) => setNewTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleAddTag()
                }
              }}
              placeholder={t('addTagPlaceholder')}
              className="bm-input flex-1"
            />
            <button
              type="button"
              onClick={handleAddTag}
              disabled={!newTagInput.trim()}
              className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center justify-center gap-1 rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill-button)] px-3 text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('addTagBtn')}</span>
            </button>
          </div>
          {tags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {tags.slice(0, 12).map((tag) => {
                const active = selectedTags.some(
                  (x) => x.toLowerCase() === tag.name.toLowerCase(),
                )
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => toggleTag(tag.name)}
                    className={cn(
                      'inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium transition-colors',
                      active
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)]',
                    )}
                  >
                    #{tag.name}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Pinned switch */}
        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-[var(--text)]">
              {t('fieldPinned')}
            </p>
            <p className="text-xs text-[var(--text-3)]">
              {t('fieldPinnedHint')}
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

        {/* Advanced OG image & Favicon Disclosure (no header divider line per §6.4) */}
        <div className="overflow-hidden rounded-xl bg-[var(--block-2)]">
          <button
            type="button"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((v) => !v)}
            className={cn(
              'flex h-11 w-full items-center gap-2 px-3.5 text-left text-[13px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--block-hover)]',
              advancedOpen && 'bg-black/[0.025] dark:bg-white/[0.03]',
            )}
          >
            <ChevronRight
              className={cn(
                'h-4 w-4 shrink-0 text-[var(--text-3)] transition-transform duration-200',
                advancedOpen && 'rotate-90',
              )}
            />
            <span>{t('fieldOgImage').split('（')[0].split('(')[0]} / Favicon</span>
          </button>
          <div
            className="grid transition-[grid-template-rows] duration-200"
            style={{ gridTemplateRows: advancedOpen ? '1fr' : '0fr' }}
          >
            <div className="min-h-0 overflow-hidden">
              <div className="flex flex-col gap-3 px-3.5 py-3">
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="bm-og-image"
                    className="text-xs font-medium text-[var(--text-2)]"
                  >
                    {t('fieldOgImage')}
                  </label>
                  <input
                    id="bm-og-image"
                    type="url"
                    value={ogImage}
                    onChange={(e) => {
                      setOgImage(e.target.value)
                      setCoverErr(false)
                    }}
                    placeholder="https://example.com/og-cover.png"
                    className="bm-input"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="bm-favicon"
                    className="text-xs font-medium text-[var(--text-2)]"
                  >
                    {t('fieldFavicon')}
                  </label>
                  <input
                    id="bm-favicon"
                    type="url"
                    value={favicon}
                    onChange={(e) => setFavicon(e.target.value)}
                    placeholder="https://example.com/favicon.ico"
                    className="bm-input"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </form>
    </Drawer>
  )
}
