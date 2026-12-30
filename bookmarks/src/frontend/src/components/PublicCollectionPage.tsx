import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ExternalLink,
  Loader2,
  MousePointerClick,
  Search,
  X,
} from 'lucide-react'
import { FaviconBadge } from '@/components/BookmarkCard'
import { FolderIconGlyph } from '@/components/FolderIcons'
import { api } from '@/lib/api'
import { applyDocumentTheme } from '@/lib/dootask'
import { parseEmbedSearchParams, useEmbedAutoResize } from '@/lib/embed'
import { setAppLocale, useI18n } from '@/lib/i18n'
import type { PublicBookmarkItem, PublicCollectionView } from '@/lib/types'
import { cn, extractHostname, getAccentClasses } from '@/lib/utils'

export function PublicCollectionPage({ token }: { token: string }) {
  const { t } = useI18n()
  const rootRef = useRef<HTMLDivElement>(null)
  const embedParams = useMemo(
    () =>
      parseEmbedSearchParams(
        typeof window !== 'undefined' ? window.location.search : '',
      ),
    [],
  )

  const [collection, setCollection] = useState<PublicCollectionView | null>(
    null,
  )
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [query, setQuery] = useState('')

  useEmbedAutoResize(rootRef, embedParams.embed)

  useEffect(() => {
    if (embedParams.theme) {
      applyDocumentTheme(embedParams.theme)
    } else {
      const prefersDark = window.matchMedia(
        '(prefers-color-scheme: dark)',
      ).matches
      applyDocumentTheme(prefersDark ? 'dark' : 'light')
    }
    if (embedParams.lang) {
      setAppLocale(embedParams.lang)
    }
    document.documentElement.classList.toggle('bm-embed', embedParams.embed)
    return () => {
      document.documentElement.classList.remove('bm-embed')
    }
  }, [embedParams])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setNotFound(false)
    api
      .getPublicCollection(token)
      .then((res) => {
        if (!cancelled) {
          setCollection(res.collection)
          document.title = `${res.collection.title} · ${t('appTitle')}`
        }
      })
      .catch(() => {
        if (!cancelled) setNotFound(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [token, t])

  const filtered = useMemo(() => {
    if (!collection) return []
    const q = query.trim().toLowerCase()
    if (!q) return collection.bookmarks
    return collection.bookmarks.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.url.toLowerCase().includes(q) ||
        b.description.toLowerCase().includes(q) ||
        (b.shortcut && b.shortcut.toLowerCase().includes(q)) ||
        b.tags.some((tg) => tg.toLowerCase().includes(q)),
    )
  }, [collection, query])

  const handleOpen = (item: PublicBookmarkItem) => {
    window.open(item.url, '_blank', 'noopener,noreferrer')
    api
      .recordPublicCollectionClick(token, item.id)
      .then((res) => {
        setCollection((prev) =>
          prev
            ? {
                ...prev,
                bookmarks: prev.bookmarks.map((b) =>
                  b.id === item.id ? { ...b, click_count: res.click_count } : b,
                ),
              }
            : prev,
        )
      })
      .catch(() => {})
  }

  const accent = getAccentClasses(collection?.color || 'brand')

  return (
    <div
      ref={rootRef}
      className={cn(
        'w-full text-[var(--text)]',
        embedParams.embed
          ? 'bg-transparent p-2'
          : 'min-h-dvh bg-[var(--canvas)] px-4 py-6 md:px-8 md:py-8',
      )}
    >
      <div
        className={cn(
          'mx-auto flex w-full flex-col gap-4',
          embedParams.embed ? 'max-w-none' : 'max-w-5xl',
        )}
      >
        {loading ? (
          <div className="flex items-center justify-center py-16 text-[var(--text-3)]">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : notFound || !collection ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--warning-soft)] text-[var(--warning-text)]">
              <AlertCircle className="h-5 w-5" />
            </span>
            <h1 className="mt-3.5 text-[16px] font-semibold text-[var(--text)]">
              {t('publicPortalNotFoundTitle')}
            </h1>
            <p className="mt-1 text-sm text-[var(--text-2)]">
              {t('publicPortalNotFoundDesc')}
            </p>
          </div>
        ) : (
          <>
            {!embedParams.hideHeader && (
              <header className="flex flex-col gap-3 rounded-2xl bg-[var(--block)] p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-3.5">
                  <span
                    className={cn(
                      'flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl',
                      accent.bgSoft,
                      accent.text,
                    )}
                  >
                    <FolderIconGlyph
                      icon={collection.icon}
                      className="h-5 w-5"
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="text-[18px] font-semibold tracking-tight text-[var(--text)]">
                        {collection.title}
                      </h1>
                      <span className="inline-flex h-5 items-center rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)]">
                        {t('publicPortalBadge')}
                      </span>
                    </div>
                    {collection.description && (
                      <p className="mt-1 text-sm text-[var(--text-2)]">
                        {collection.description}
                      </p>
                    )}
                  </div>
                </div>

                {collection.bookmarks.length > 4 && (
                  <div className="relative w-full shrink-0 sm:w-60">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={t('searchPlaceholder')}
                      className="bm-input pl-9 pr-8"
                    />
                    {query && (
                      <button
                        type="button"
                        onClick={() => setQuery('')}
                        className="absolute top-1/2 right-2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-[var(--text-3)] hover:bg-[var(--fill)]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </header>
            )}

            {filtered.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] px-6 py-12 text-center text-sm text-[var(--text-3)]">
                {t('publicPortalEmpty')}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {filtered.map((item) => (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleOpen(item)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        handleOpen(item)
                      }
                    }}
                    className="bm-card-hover group flex cursor-pointer flex-col rounded-2xl bg-[var(--block)] p-4 text-left outline-none"
                  >
                    <div className="flex items-start gap-2.5">
                      <FaviconBadge
                        favicon={item.favicon}
                        title={item.title}
                        url={item.url}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <h2 className="min-w-0 flex-1 truncate text-[14px] font-semibold text-[var(--text)]">
                            {item.title}
                          </h2>
                          {item.shortcut && (
                            <span className="inline-flex h-5 shrink-0 items-center rounded-md bg-[var(--fill)] px-1.5 font-mono text-[11px] font-medium text-[var(--primary-text)]">
                              /{item.shortcut}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">
                          {extractHostname(item.url)}
                        </p>
                      </div>
                      <ExternalLink className="h-4 w-4 shrink-0 text-[var(--text-4)] transition-colors group-hover:text-[var(--primary-text)]" />
                    </div>

                    {item.description && (
                      <p className="mt-2.5 line-clamp-2 text-[13px] leading-relaxed text-[var(--text-2)]">
                        {item.description}
                      </p>
                    )}

                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        {item.folder_name && (
                          <span className="inline-flex h-5 items-center rounded-full bg-[var(--fill)] px-2 text-[11px] text-[var(--text-2)]">
                            {item.folder_name}
                          </span>
                        )}
                        {item.tags.slice(0, 2).map((tg) => (
                          <span
                            key={tg}
                            className="inline-flex h-5 items-center rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)]"
                          >
                            #{tg}
                          </span>
                        ))}
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[var(--text-3)] tabular-nums">
                        <MousePointerClick className="h-3 w-3" />
                        <span>{item.click_count}</span>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
