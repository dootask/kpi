import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  ListTree,
  Loader2,
  Menu,
  Search,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react'
import { MarkdownView } from '@/components/MarkdownView'
import {
  fetchPublicDoc,
  fetchPublicSpace,
  searchPublicSpace,
  submitPublicFeedback,
} from '@/lib/api'
import { applyDocumentTheme } from '@/lib/dootask'
import {
  buildForwardEmbedQuery,
  parseEmbedSearchParams,
  postWikiResize,
} from '@/lib/embed'
import { normalizeLocale, setAppLocale, useI18n } from '@/lib/i18n'
import { parseMarkdown } from '@/lib/markdown'
import type {
  PublicDocDetail,
  PublicDocNav,
  PublicSpace,
  SearchHit,
} from '@/lib/types'

interface PubTreeNode {
  doc: PublicDocNav
  children: Array<PubTreeNode>
}

function buildPublicTree(docs: Array<PublicDocNav>): Array<PubTreeNode> {
  const map = new Map<string, PubTreeNode>()
  for (const d of docs) map.set(d.id, { doc: d, children: [] })
  const roots: Array<PubTreeNode> = []
  for (const d of docs) {
    const node = map.get(d.id)!
    if (d.parentId && map.has(d.parentId)) {
      map.get(d.parentId)!.children.push(node)
    } else {
      roots.push(node)
    }
  }
  return roots
}

export default function PublicHelpCenter({
  spaceSlug,
  initialDocSlug,
}: {
  spaceSlug: string
  initialDocSlug?: string
}) {
  const { t } = useI18n()
  const embedParams = useMemo(
    () =>
      parseEmbedSearchParams(
        typeof window !== 'undefined' ? window.location.search : '',
      ),
    [],
  )

  const [space, setSpace] = useState<PublicSpace | null>(null)
  const [navDocs, setNavDocs] = useState<Array<PublicDocNav>>([])
  const [activeSlug, setActiveSlug] = useState<string>(initialDocSlug || '')
  const [doc, setDoc] = useState<PublicDocDetail | null>(null)
  const [prevDoc, setPrevDoc] = useState<PublicDocNav | null>(null)
  const [nextDoc, setNextDoc] = useState<PublicDocNav | null>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState('')
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})

  // Search state
  const [searchQ, setSearchQ] = useState('')
  const [searchHits, setSearchHits] = useState<Array<SearchHit> | null>(null)
  const [searching, setSearching] = useState(false)

  // Visitor feedback state
  const [vote, setVote] = useState<boolean | null>(null)
  const [reason, setReason] = useState('')
  const [fbSubmitted, setFbSubmitted] = useState(false)
  const [fbSubmitting, setFbSubmitting] = useState(false)

  const rootRef = useRef<HTMLDivElement | null>(null)

  // Apply embed theme/lang & transparent mode
  useEffect(() => {
    if (embedParams.theme) {
      applyDocumentTheme(embedParams.theme)
    }
    if (embedParams.lang) {
      setAppLocale(normalizeLocale(embedParams.lang))
    }
    if (embedParams.embed) {
      document.documentElement.classList.add('wiki-embed')
    }
  }, [embedParams])

  // Broadcast height to parent iframe in embed mode
  useEffect(() => {
    if (!embedParams.embed || typeof window === 'undefined') return
    if (window.parent === window) return
    const el = rootRef.current
    if (!el) return

    let lastHeight = 0
    let timer: number | null = null

    const flush = () => {
      const height = Math.ceil(el.getBoundingClientRect().height)
      if (height > 0 && height !== lastHeight) {
        lastHeight = height
        postWikiResize(height)
      }
    }

    const schedule = () => {
      if (timer !== null) window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        timer = null
        flush()
      }, 50)
    }

    flush()
    const ro = new ResizeObserver(schedule)
    ro.observe(el)
    window.addEventListener('load', flush)
    return () => {
      if (timer !== null) window.clearTimeout(timer)
      ro.disconnect()
      window.removeEventListener('load', flush)
    }
  }, [embedParams.embed])

  // Load public space & nav list
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setNotFound('')
    fetchPublicSpace(spaceSlug)
      .then((res) => {
        if (cancelled) return
        setSpace(res.space)
        setNavDocs(res.docs)
        const target = initialDocSlug || res.docs[0]?.slug || ''
        setActiveSlug(target)
        if (!target) setLoading(false)
      })
      .catch((e) => {
        if (!cancelled) {
          setNotFound((e as Error).message || '该公开帮助中心不存在或已关闭')
          setLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [spaceSlug, initialDocSlug])

  // Load active published doc
  useEffect(() => {
    if (!activeSlug || !space) return
    let cancelled = false
    setLoading(true)
    setVote(null)
    setReason('')
    setFbSubmitted(false)
    fetchPublicDoc(spaceSlug, activeSlug)
      .then((res) => {
        if (cancelled) return
        setDoc(res.doc)
        setPrevDoc(res.prev)
        setNextDoc(res.next)
        document.title = `${res.doc.title} · ${res.space.name}`
      })
      .catch((e) => {
        if (!cancelled) {
          setNotFound((e as Error).message || '文档不存在或尚未发布')
          setDoc(null)
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [spaceSlug, activeSlug, space?.slug])

  // Public search (debounced)
  useEffect(() => {
    const q = searchQ.trim()
    if (!q) {
      setSearchHits(null)
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      setSearching(true)
      searchPublicSpace(spaceSlug, q)
        .then((res) => {
          if (!cancelled) setSearchHits(res.results)
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setSearching(false)
        })
    }, 180)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [spaceSlug, searchQ])

  const tree = useMemo(() => buildPublicTree(navDocs), [navDocs])
  const toc = useMemo(
    () => (doc ? parseMarkdown(doc.contentMd).toc : []),
    [doc?.contentMd],
  )

  const navigateToDoc = (slug: string) => {
    setActiveSlug(slug)
    setSearchQ('')
    setSearchHits(null)
    setMobileNavOpen(false)
    if (typeof window !== 'undefined') {
      const qs = buildForwardEmbedQuery(window.location.search)
      const nextPath = `/apps/wiki/p/${encodeURIComponent(spaceSlug)}/${encodeURIComponent(slug)}${qs ? `?${qs}` : ''}`
      window.history.pushState({}, '', nextPath)
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleFeedbackSubmit = async (helpfulVal: boolean, submitNow = false) => {
    if (!doc) return
    setVote(helpfulVal)
    if (helpfulVal || submitNow) {
      setFbSubmitting(true)
      try {
        const res = await submitPublicFeedback(spaceSlug, doc.slug, {
          helpful: helpfulVal,
          reason: helpfulVal ? '' : reason.trim(),
        })
        setDoc((prev) =>
          prev
            ? { ...prev, helpfulYes: res.helpfulYes, helpfulNo: res.helpfulNo }
            : prev,
        )
        setFbSubmitted(true)
      } catch {
        // ignore network hiccup
      } finally {
        setFbSubmitting(false)
      }
    }
  }

  const renderTreeNodes = (nodes: Array<PubTreeNode>, depth = 0) =>
    nodes.map((node) => {
      const active = node.doc.slug === activeSlug
      const hasChildren = node.children.length > 0
      const isCollapsed = Boolean(collapsed[node.doc.id])
      return (
        <div key={node.doc.id}>
          <button
            type="button"
            onClick={() => navigateToDoc(node.doc.slug)}
            style={{ paddingLeft: `${10 + depth * 14}px` }}
            className={`w-full text-left flex items-center gap-1.5 py-2 pr-2.5 rounded-lg text-[13px] transition-colors ${
              active
                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] font-semibold'
                : 'text-[var(--text)] hover:bg-[var(--fill)]'
            }`}
          >
            {hasChildren ? (
              <span
                onClick={(e) => {
                  e.stopPropagation()
                  setCollapsed((prev) => ({
                    ...prev,
                    [node.doc.id]: !prev[node.doc.id],
                  }))
                }}
                className="w-4 h-4 flex items-center justify-center text-[var(--text-3)] shrink-0"
              >
                {isCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </span>
            ) : (
              <FileText className="w-3.5 h-3.5 text-[var(--text-3)] shrink-0" />
            )}
            <span className="truncate flex-1">{node.doc.title}</span>
          </button>
          {hasChildren && !isCollapsed && renderTreeNodes(node.children, depth + 1)}
        </div>
      )
    })

  if (notFound) {
    return (
      <div
        ref={rootRef}
        style={embedParams.embed ? { backgroundColor: 'transparent' } : undefined}
        className={`flex flex-col items-center justify-center p-8 text-center ${
          embedParams.embed
            ? 'min-h-[320px] bg-transparent'
            : 'min-h-screen bg-[var(--canvas)]'
        }`}
      >
        <div className="w-12 h-12 rounded-2xl bg-[var(--primary-soft)] flex items-center justify-center mb-3">
          <BookOpen className="w-6 h-6 text-[var(--primary-text)]" />
        </div>
        <h2 className="text-base font-semibold mb-1">{notFound}</h2>
        <p className="text-xs text-[var(--text-3)]">
          请检查链接是否正确，或联系文档维护团队确认是否已开启对外公开。
        </p>
      </div>
    )
  }

  return (
    <div
      ref={rootRef}
      style={embedParams.embed ? { backgroundColor: 'transparent' } : undefined}
      className={
        embedParams.embed
          ? 'flex flex-col bg-transparent'
          : 'min-h-screen flex flex-col bg-[var(--canvas)]'
      }
    >
      {/* Public Header (hidden when hideHeader=1) */}
      {!embedParams.hideHeader && (
        <header className="sticky top-0 z-30 border-b border-[var(--separator)] bg-[var(--block)]/90 backdrop-blur-md">
          <div className="w-full px-4 md:px-6 h-14 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                className="md:hidden w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-2)] wiki-hover-fill shrink-0"
                aria-label="打开目录"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="w-7 h-7 rounded-lg flex items-center justify-center text-white shrink-0 shadow-xs" style={{ backgroundColor: '#6E6AE8' }}>
                <BookOpen className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate">
                  {space?.name || '帮助中心'}
                </div>
                {space?.description && (
                  <div className="text-[11px] text-[var(--text-3)] truncate hidden sm:block">
                    {space.description}
                  </div>
                )}
              </div>
            </div>

            {/* Public Search */}
            <div className="relative w-48 sm:w-72 shrink-0">
              <Search className="w-3.5 h-3.5 text-[var(--text-3)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="搜索帮助文档..."
                className="wiki-input with-icon pointer-fine:text-xs"
              />
              {searchQ && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQ('')
                    setSearchHits(null)
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-3)] hover:text-[var(--text)]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {searchHits !== null && (
                <div
                  className="absolute right-0 mt-1.5 w-80 sm:w-96 max-h-80 overflow-y-auto rounded-xl bg-[var(--overlay)] p-1.5 border border-[var(--separator)] z-40"
                  style={{ boxShadow: 'var(--overlay-shadow)' }}
                >
                  {searching ? (
                    <div className="py-6 text-center text-xs text-[var(--text-3)]">
                      搜索中...
                    </div>
                  ) : searchHits.length === 0 ? (
                    <div className="py-6 text-center text-xs text-[var(--text-3)]">
                      未找到相关帮助文档
                    </div>
                  ) : (
                    searchHits.map((h) => (
                      <button
                        key={h.docId}
                        type="button"
                        onClick={() => navigateToDoc(h.docSlug)}
                        className="w-full text-left p-2.5 rounded-lg hover:bg-[var(--fill)] space-y-0.5"
                      >
                        <div className="text-xs font-semibold truncate">
                          {h.title}
                        </div>
                        <div className="text-[11px] text-[var(--text-3)] line-clamp-2">
                          {h.snippet}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </header>
      )}

      {/* Mobile Drawer Nav */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 bg-[var(--mask)] md:hidden flex"
          onClick={() => setMobileNavOpen(false)}
        >
          <div
            className="w-72 max-w-[85vw] h-full bg-[var(--block)] p-3 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2.5 mb-2 border-b border-[var(--separator)]">
              <span className="text-sm font-semibold truncate">
                {space?.name}
              </span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-2)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-0.5">
              {renderTreeNodes(tree)}
            </div>
          </div>
        </div>
      )}

      {/* Body Layout */}
      <div className="flex-1 w-full px-4 md:px-6 py-4 md:py-5 flex gap-4 lg:gap-5 items-start">
        {/* Desktop Left Sidebar */}
        <aside className="hidden md:block w-60 xl:w-64 shrink-0 sticky top-20 rounded-2xl bg-[var(--block)] p-3 border border-[var(--separator)] max-h-[calc(100vh-6rem)] overflow-y-auto">
          <div className="px-2 pb-2 mb-1.5 border-b border-[var(--separator)] text-xs font-semibold text-[var(--text-2)]">
            文档目录（{navDocs.length}）
          </div>
          <div className="space-y-0.5">{renderTreeNodes(tree)}</div>
        </aside>

        {/* Center Article */}
        <main className="flex-1 min-w-0 rounded-2xl bg-[var(--block)] p-5 md:p-8 border border-[var(--separator)]">
          {loading ? (
            <div className="py-16 flex items-center justify-center gap-2 text-xs text-[var(--text-3)]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{t.loading}</span>
            </div>
          ) : !doc ? (
            <div className="py-16 text-center text-sm text-[var(--text-3)]">
              该帮助中心暂未发布公开文档
            </div>
          ) : (
            <article className="space-y-6">
              <div className="space-y-2 pb-4 border-b border-[var(--separator)]">
                <h1 className="text-2xl font-bold tracking-tight">
                  {doc.title}
                </h1>
                {doc.summary && (
                  <p className="text-sm text-[var(--text-2)] leading-relaxed">
                    {doc.summary}
                  </p>
                )}
                <div className="text-xs text-[var(--text-3)]">
                  最近更新：{doc.updatedAt.slice(0, 16).replace('T', ' ')}
                </div>
              </div>

              <MarkdownView content={doc.contentMd} />

              {/* Visitor Feedback Widget */}
              <div className="mt-8 pt-6 border-t border-[var(--separator)]">
                <div className="rounded-xl bg-[var(--block-2)] p-4 md:p-5 space-y-3">
                  {fbSubmitted ? (
                    <div className="flex items-center gap-2 text-sm text-[var(--primary-text)] font-medium">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{t.helpfulThanks}</span>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="text-sm font-medium">
                          {t.helpfulQuestion}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={fbSubmitting}
                            onClick={() => handleFeedbackSubmit(true, true)}
                            className={`h-9 md:h-8 px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition-colors whitespace-nowrap ${
                              vote === true
                                ? 'bg-[var(--primary-soft)] border-[var(--brand)] text-[var(--primary-text)]'
                                : 'bg-[var(--block)] border-[var(--separator)] hover:bg-[var(--fill)]'
                            }`}
                          >
                            <ThumbsUp className="w-3.5 h-3.5" />
                            <span>
                              {t.helpfulYes}
                              {doc.helpfulYes > 0 ? ` (${doc.helpfulYes})` : ''}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={fbSubmitting}
                            onClick={() => setVote(false)}
                            className={`h-9 md:h-8 px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition-colors whitespace-nowrap ${
                              vote === false
                                ? 'bg-[var(--danger-soft)] border-[var(--danger)] text-[var(--danger-text)]'
                                : 'bg-[var(--block)] border-[var(--separator)] hover:bg-[var(--fill)]'
                            }`}
                          >
                            <ThumbsDown className="w-3.5 h-3.5" />
                            <span>{t.helpfulNo}</span>
                          </button>
                        </div>
                      </div>

                      {vote === false && (
                        <div className="space-y-2 pt-1">
                          <textarea
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            placeholder="告诉我们哪里不够清晰或缺少哪些信息（选填）..."
                            className="wiki-textarea !min-h-[72px] pointer-fine:text-xs"
                          />
                          <div className="flex justify-end">
                            <button
                              type="button"
                              disabled={fbSubmitting}
                              onClick={() => handleFeedbackSubmit(false, true)}
                              className="h-8 px-3.5 rounded-lg bg-[var(--brand)] text-white text-xs font-medium wiki-hover-primary disabled:opacity-60"
                            >
                              {fbSubmitting ? '提交中...' : '提交改进建议'}
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Prev / Next Navigation */}
              {(prevDoc || nextDoc) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  {prevDoc ? (
                    <button
                      type="button"
                      onClick={() => navigateToDoc(prevDoc.slug)}
                      className="text-left p-3.5 rounded-xl border border-[var(--separator)] hover:border-[var(--brand)] hover:bg-[var(--block-2)] transition-all"
                    >
                      <div className="text-[11px] text-[var(--text-3)] inline-flex items-center gap-1 mb-1">
                        <ArrowLeft className="w-3 h-3" />
                        上一篇
                      </div>
                      <div className="text-sm font-semibold truncate">
                        {prevDoc.title}
                      </div>
                    </button>
                  ) : (
                    <div />
                  )}
                  {nextDoc && (
                    <button
                      type="button"
                      onClick={() => navigateToDoc(nextDoc.slug)}
                      className="text-right p-3.5 rounded-xl border border-[var(--separator)] hover:border-[var(--brand)] hover:bg-[var(--block-2)] transition-all"
                    >
                      <div className="text-[11px] text-[var(--text-3)] inline-flex items-center justify-end gap-1 mb-1">
                        下一篇
                        <ArrowRight className="w-3 h-3" />
                      </div>
                      <div className="text-sm font-semibold truncate">
                        {nextDoc.title}
                      </div>
                    </button>
                  )}
                </div>
              )}
            </article>
          )}
        </main>

        {/* Right Floating TOC */}
        {toc.length > 0 && (
          <aside className="hidden lg:block w-48 xl:w-52 shrink-0 sticky top-20 rounded-2xl bg-[var(--block)] p-3.5 border border-[var(--separator)] max-h-[calc(100vh-6rem)] overflow-y-auto">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-2)] mb-2">
              <ListTree className="w-3.5 h-3.5" />
              <span>本文大纲</span>
            </div>
            <nav className="space-y-1">
              {toc.map((item) => (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  onClick={(e) => {
                    e.preventDefault()
                    document
                      .getElementById(item.id)
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }}
                  style={{ paddingLeft: `${(item.level - 1) * 10}px` }}
                  className="block text-xs text-[var(--text-2)] hover:text-[var(--primary-text)] py-1 truncate transition-colors"
                >
                  {item.text}
                </a>
              ))}
            </nav>
          </aside>
        )}
      </div>
    </div>
  )
}
