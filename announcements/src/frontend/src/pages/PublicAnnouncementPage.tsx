import { useEffect, useMemo, useRef, useState } from 'react'
import { Clock, Download, Globe, Paperclip, Pin } from 'lucide-react'
import { announcementsApi } from '@/lib/api'
import { applyDocumentTheme } from '@/lib/dootask'
import { parseEmbedSearchParams } from '@/lib/embed'
import { setAppLocale, useI18n } from '@/lib/i18n'
import { renderMarkdownToSafeHtml } from '@/lib/markdown'
import type { PublicAnnouncement } from '@/lib/types'

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function PublicAnnouncementPage({ token }: { token: string }) {
  const { t } = useI18n()
  const containerRef = useRef<HTMLDivElement | null>(null)

  const [announcement, setAnnouncement] = useState<PublicAnnouncement | null>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [embedParams, setEmbedParams] = useState({
    embed: false,
    hideHeader: false,
  })

  useEffect(() => {
    if (typeof window === 'undefined') return
    const parsed = parseEmbedSearchParams(window.location.search)
    setEmbedParams({ embed: parsed.embed, hideHeader: parsed.hideHeader })
    if (parsed.theme) {
      applyDocumentTheme(parsed.theme)
    }
    if (parsed.lang) {
      setAppLocale(parsed.lang)
    }
    if (parsed.embed) {
      document.documentElement.style.background = 'transparent'
      document.body.style.background = 'transparent'
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setNotFound(false)
    announcementsApi
      .getPublicAnnouncement(token)
      .then((res) => {
        if (!cancelled) setAnnouncement(res.announcement)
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
  }, [token])

  // iframe 嵌入模式下使用 ResizeObserver 向父窗口同步高度（首次立即上报 + 50ms 防抖去重）
  useEffect(() => {
    if (!embedParams.embed || typeof window === 'undefined' || window.parent === window) {
      return
    }
    const el = containerRef.current
    if (!el) return

    let lastHeight = 0
    let debounceTimer: ReturnType<typeof setTimeout> | null = null

    const postHeight = () => {
      const height = Math.ceil(el.getBoundingClientRect().height)
      if (height > 0 && height !== lastHeight) {
        lastHeight = height
        window.parent.postMessage(
          { type: 'dootask:announcements:resize', height },
          '*',
        )
      }
    }

    const schedulePostHeight = () => {
      if (debounceTimer !== null) clearTimeout(debounceTimer)
      debounceTimer = setTimeout(() => {
        debounceTimer = null
        postHeight()
      }, 50)
    }

    postHeight()
    const observer = new ResizeObserver(schedulePostHeight)
    observer.observe(el)
    window.addEventListener('load', postHeight)
    return () => {
      if (debounceTimer !== null) clearTimeout(debounceTimer)
      observer.disconnect()
      window.removeEventListener('load', postHeight)
    }
  }, [embedParams.embed, announcement, loading, notFound])

  const renderedHtml = useMemo(
    () => renderMarkdownToSafeHtml(announcement?.contentMd || ''),
    [announcement?.contentMd],
  )

  return (
    <div
      ref={containerRef}
      className={
        embedParams.embed
          ? 'w-full bg-transparent p-2 sm:p-3'
          : 'min-h-screen w-full bg-[var(--canvas)] py-6 px-4 sm:px-6'
      }
    >
      <div className={embedParams.embed ? 'w-full' : 'max-w-3xl mx-auto'}>
        {loading ? (
          <div className="rounded-2xl bg-[var(--block)] p-6 space-y-3 animate-pulse">
            <div className="h-6 bg-[var(--fill)] rounded w-2/3" />
            <div className="h-4 bg-[var(--fill)] rounded w-1/3" />
            <div className="h-40 bg-[var(--fill)] rounded w-full" />
          </div>
        ) : notFound || !announcement ? (
          <div className="rounded-2xl bg-[var(--block)] p-10 text-center space-y-2">
            <Globe className="w-10 h-10 text-[var(--text-3)] mx-auto" />
            <h1 className="text-base font-semibold">{t.publicNotFoundTitle}</h1>
            <p className="text-xs text-[var(--text-2)]">{t.publicNotFoundDesc}</p>
          </div>
        ) : (
          <article className="rounded-2xl bg-[var(--block)] p-5 sm:p-7 space-y-4">
            {!embedParams.hideHeader && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--primary-soft)] text-[var(--primary-text)] text-xs font-medium">
                  <Globe className="w-3 h-3" />
                  {t.publicTag}
                </span>
                {announcement.isPinned && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--warning-soft)] text-[var(--warning-text)] text-xs font-medium">
                    <Pin className="w-3 h-3" />
                    {t.pinned}
                  </span>
                )}
                <span
                  className="ann-cat-tag px-2 py-0.5 rounded-md text-xs font-medium whitespace-nowrap"
                  style={
                    announcement.categoryColor
                      ? ({
                          '--cat-color': announcement.categoryColor,
                        } as React.CSSProperties)
                      : undefined
                  }
                >
                  {announcement.categoryName}
                </span>
              </div>
            )}

            <h1 className="text-xl sm:text-2xl font-bold leading-snug">
              {announcement.title}
            </h1>

            {!embedParams.hideHeader && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-2)] pb-3 border-b border-[var(--separator)]">
                <span className="font-medium text-[var(--text)]">
                  {announcement.authorName}
                </span>
                {announcement.publishedAt && (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {formatDateTime(announcement.publishedAt)}
                  </span>
                )}
              </div>
            )}

            <div
              className="ann-md"
              dangerouslySetInnerHTML={{ __html: renderedHtml }}
            />

            {announcement.attachments.length > 0 && (
              <div className="pt-4 border-t border-[var(--separator)] space-y-2">
                <div className="text-xs font-semibold text-[var(--text-2)] flex items-center gap-1.5">
                  <Paperclip className="w-3.5 h-3.5" />
                  {t.attachmentsTitle} ({announcement.attachments.length})
                </div>
                <div className="space-y-1.5">
                  {announcement.attachments.map((att) => (
                    <a
                      key={att.id}
                      href={att.downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--block-2)] text-sm ann-hover-fill"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-xs sm:text-sm">
                          {att.name}
                        </div>
                        <div className="text-[11px] text-[var(--text-3)]">
                          {formatFileSize(att.size)}
                        </div>
                      </div>
                      <span className="h-8 px-3 rounded-lg bg-[var(--fill-button)] text-xs font-medium flex items-center gap-1 shrink-0">
                        <Download className="w-3.5 h-3.5" />
                        {t.downloadBtn}
                      </span>
                    </a>
                  ))}
                </div>
              </div>
            )}
          </article>
        )}
      </div>
    </div>
  )
}
