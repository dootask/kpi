import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CornerDownLeft, ExternalLink, Layers, Search, X } from 'lucide-react'
import { FaviconBadge } from '@/components/BookmarkCard'
import { FolderIconGlyph } from '@/components/FolderIcons'
import { useBackLayer } from '@/lib/back-intercept'
import { useI18n } from '@/lib/i18n'
import type { Bookmark, Collection } from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import { cn, extractHostname, getAccentClasses } from '@/lib/utils'

interface CommandPaletteModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  bookmarks: Bookmark[]
  collections: Collection[]
  onOpenBookmark: (b: Bookmark) => void
  onSelectCollection: (c: Collection) => void
}

type ResultItem =
  | { kind: 'bookmark'; item: Bookmark; exactAlias: boolean; score: number }
  | { kind: 'collection'; item: Collection; score: number }

export function CommandPaletteModal({
  open,
  onOpenChange,
  bookmarks,
  collections,
  onOpenBookmark,
  onSelectCollection,
}: CommandPaletteModalProps) {
  const { t } = useI18n()
  const { rendered, state: animState } = useAnimatedPresence(open, 150)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useBackLayer(open, () => onOpenChange(false))

  useEffect(() => {
    if (!open) return
    setQuery('')
    setActiveIndex(0)
    const isTouch = window.matchMedia('(pointer: coarse)').matches
    if (!isTouch) {
      window.setTimeout(() => inputRef.current?.focus(), 30)
    }
  }, [open])

  const results = useMemo<ResultItem[]>(() => {
    const raw = query.trim().toLowerCase()
    const cleanAlias = raw.replace(/^\/+/, '')

    const list: ResultItem[] = []
    for (const b of bookmarks) {
      if (b.is_archived) continue
      const sc = (b.shortcut || '').toLowerCase()
      const titleL = b.title.toLowerCase()
      const urlL = b.url.toLowerCase()
      const descL = b.description.toLowerCase()
      const tagsL = b.tags.map((tg) => tg.name.toLowerCase())

      if (!raw) {
        const base = (b.is_pinned ? 200 : 0) + Math.min(b.click_count, 100) + (sc ? 30 : 0)
        list.push({ kind: 'bookmark', item: b, exactAlias: false, score: base })
        continue
      }

      let score = 0
      let exactAlias = false
      if (sc && cleanAlias && sc === cleanAlias) {
        score = 1000
        exactAlias = true
      } else if (sc && cleanAlias && sc.startsWith(cleanAlias)) {
        score = 800
      } else if (titleL.startsWith(raw)) {
        score = 600
      } else if (titleL.includes(raw)) {
        score = 450
      } else if (urlL.includes(raw)) {
        score = 320
      } else if (tagsL.some((tg) => tg.includes(raw))) {
        score = 280
      } else if (descL.includes(raw)) {
        score = 200
      }

      if (score > 0) {
        list.push({
          kind: 'bookmark',
          item: b,
          exactAlias,
          score: score + Math.min(b.click_count, 50),
        })
      }
    }

    for (const c of collections) {
      if (!raw) {
        if (c.is_pinned) {
          list.push({ kind: 'collection', item: c, score: 150 })
        }
        continue
      }
      if (
        c.title.toLowerCase().includes(raw) ||
        c.description.toLowerCase().includes(raw)
      ) {
        list.push({ kind: 'collection', item: c, score: 380 })
      }
    }

    list.sort((a, b) => b.score - a.score)
    return list.slice(0, 12)
  }, [bookmarks, collections, query])

  useEffect(() => {
    setActiveIndex(0)
  }, [query, results.length])

  const triggerItem = (res: ResultItem) => {
    onOpenChange(false)
    if (res.kind === 'bookmark') {
      onOpenBookmark(res.item)
    } else {
      onSelectCollection(res.item)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIndex((prev) =>
        results.length === 0 ? 0 : (prev + 1) % results.length,
      )
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIndex((prev) =>
        results.length === 0 ? 0 : (prev - 1 + results.length) % results.length,
      )
    } else if (e.key === 'Enter' && results[activeIndex]) {
      e.preventDefault()
      triggerItem(results[activeIndex])
    }
  }

  if (!rendered || typeof document === 'undefined') return null

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-start justify-center px-4 pt-[calc(var(--overlay-top)+48px)] pb-[calc(var(--safe-area-bottom)+16px)]">
      <div
        data-state={animState}
        onClick={() => onOpenChange(false)}
        className="bm-backdrop fixed inset-0"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={animState}
        onKeyDown={handleKeyDown}
        onClick={(e) => e.stopPropagation()}
        className="bm-modal-panel relative z-10 flex max-h-[min(540px,80vh)] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex shrink-0 items-center gap-2.5 border-b border-[var(--separator)] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('cmdPlaceholder')}
            className="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--text)] outline-none placeholder:text-[var(--text-3)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <kbd className="hidden rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-3)] sm:inline-block">
            ESC
          </kbd>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
          {results.length === 0 ? (
            <div className="py-10 text-center text-sm text-[var(--text-3)]">
              {t('cmdEmpty')}
            </div>
          ) : (
            <div className="flex flex-col gap-0.5">
              {results.map((entry, idx) => {
                const selected = idx === activeIndex
                if (entry.kind === 'bookmark') {
                  const b = entry.item
                  return (
                    <button
                      key={`bm-${b.id}`}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => triggerItem(entry)}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors',
                        selected
                          ? 'bg-[var(--primary-soft)] text-[var(--text)]'
                          : 'hover:bg-[var(--fill)]',
                      )}
                    >
                      <FaviconBadge
                        favicon={b.favicon}
                        title={b.title}
                        url={b.url}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-[13px] font-semibold text-[var(--text)]">
                            {b.title}
                          </span>
                          {b.shortcut && (
                            <span
                              className={cn(
                                'inline-flex h-5 shrink-0 items-center rounded-md px-1.5 font-mono text-[11px] font-medium',
                                entry.exactAlias
                                  ? 'bg-[var(--brand)] text-white'
                                  : 'bg-[var(--fill)] text-[var(--primary-text)]',
                              )}
                            >
                              /{b.shortcut}
                            </span>
                          )}
                          {entry.exactAlias && (
                            <span className="hidden text-[11px] font-medium text-[var(--primary-text)] sm:inline">
                              {t('cmdAliasExact')}
                            </span>
                          )}
                        </div>
                        <p className="truncate text-xs text-[var(--text-3)]">
                          {extractHostname(b.url)}
                          {b.description ? ` · ${b.description}` : ''}
                        </p>
                      </div>
                      <ExternalLink
                        className={cn(
                          'h-3.5 w-3.5 shrink-0',
                          selected
                            ? 'text-[var(--primary-text)]'
                            : 'text-[var(--text-4)]',
                        )}
                      />
                    </button>
                  )
                }

                const col = entry.item
                const accent = getAccentClasses(col.color)
                return (
                  <button
                    key={`col-${col.id}`}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => triggerItem(entry)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors',
                      selected
                        ? 'bg-[var(--primary-soft)] text-[var(--text)]'
                        : 'hover:bg-[var(--fill)]',
                    )}
                  >
                    <span
                      className={cn(
                        'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md',
                        accent.bgSoft,
                        accent.text,
                      )}
                    >
                      <FolderIconGlyph icon={col.icon} className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[13px] font-semibold text-[var(--text)]">
                          {col.title}
                        </span>
                        <span className="inline-flex h-4 shrink-0 items-center gap-1 rounded-full bg-[var(--fill)] px-1.5 text-[10px] font-medium text-[var(--text-3)]">
                          <Layers className="h-2.5 w-2.5" />
                          <span>{t('cmdSectionCollections')}</span>
                        </span>
                      </div>
                      <p className="truncate text-xs text-[var(--text-3)]">
                        {t('collectionItemsCount', {
                          count: col.bookmark_count,
                        })}
                        {col.description ? ` · ${col.description}` : ''}
                      </p>
                    </div>
                    <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-[var(--text-4)]" />
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between border-t border-[var(--separator)] px-4 py-2 text-[11px] text-[var(--text-3)]">
          <span>{t('cmdHint')}</span>
          <span className="tabular-nums">{results.length}</span>
        </div>
      </div>
    </div>,
    document.body,
  )
}
