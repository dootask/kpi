import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Bell,
  BellRing,
  ChevronUp,
  Flag,
  Lock,
  MessageSquare,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  BrandMark,
  CategoryBadge,
  ChangelogCategoryBadge,
  CountBadge,
  PriorityBadge,
  StatusBadge,
  UserAvatar,
} from '@/components/Badges'
import { Drawer } from '@/components/Drawer'
import {
  getSavedGuestEmail,
  roadmapApi,
  saveGuestEmail,
} from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { type PortalTab, parseEmbedSearchParams } from '@/lib/embed'
import { setAppLocale, useLocale } from '@/lib/i18n'
import type {
  FeedbackCategory,
  FeedbackCommentDTO,
  FeedbackItemDTO,
  FeedbackPriority,
  PublicPortalDTO,
  SimilarFeedbackDTO,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

function formatDateTime(ms: number): string {
  if (!ms) return ''
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function PublicPortalPage({ slug }: { slug: string }) {
  const { t } = useLocale()
  const contentRootRef = useRef<HTMLDivElement | null>(null)
  const [embedParams, setEmbedParams] = useState(() =>
    typeof window !== 'undefined'
      ? parseEmbedSearchParams(window.location.search)
      : {
          embed: false,
          hideHeader: false,
          theme: null as 'light' | 'dark' | null,
          lang: null as 'zh' | 'en' | null,
          tab: null as PortalTab | null,
        },
  )

  const [activeTab, setActiveTab] = useState<PortalTab>(
    () => embedParams.tab ?? 'feedback',
  )
  const [portal, setPortal] = useState<PublicPortalDTO | null>(null)
  const [loading, setLoading] = useState(true)
  const [privateBlocked, setPrivateBlocked] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [sortBy, setSortBy] = useState('votes')

  // Guest submit drawer
  const [submitOpen, setSubmitOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState<FeedbackCategory>('feature')
  const [priority, setPriority] = useState<FeedbackPriority>('medium')
  const [guestName, setGuestName] = useState('')
  const [guestEmail, setGuestEmail] = useState(() => getSavedGuestEmail())
  const [similarItems, setSimilarItems] = useState<Array<SimilarFeedbackDTO>>([])
  const [submitting, setSubmitting] = useState(false)

  // Public item detail drawer + guest status subscription
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailItem, setDetailItem] = useState<FeedbackItemDTO | null>(null)
  const [detailComments, setDetailComments] = useState<
    Array<FeedbackCommentDTO>
  >([])
  const [commentBody, setCommentBody] = useState('')
  const [commentGuestName, setCommentGuestName] = useState('')
  const [postingComment, setPostingComment] = useState(false)
  const [subEmail, setSubEmail] = useState(() => getSavedGuestEmail())
  const [subName, setSubName] = useState('')
  const [submittingSub, setSubmittingSub] = useState(false)

  const frozenDetail = useFrozenSnapshot(detailItem, detailOpen)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const parsed = parseEmbedSearchParams(window.location.search)
    setEmbedParams(parsed)
    if (parsed.tab) setActiveTab(parsed.tab)

    const root = document.documentElement
    if (parsed.theme) {
      root.classList.remove('light', 'dark')
      root.classList.add(parsed.theme)
      root.style.colorScheme = parsed.theme
    }
    if (parsed.embed) {
      root.classList.add('rm-embed')
      root.style.background = 'transparent'
      document.body.style.background = 'transparent'
    }
    if (parsed.lang) {
      setAppLocale(parsed.lang)
    }
  }, [slug])

  // Real-time similar dedupe check on public submit drawer
  useEffect(() => {
    if (!submitOpen) {
      setSimilarItems([])
      return
    }
    const q = title.trim()
    if (q.length < 2) {
      setSimilarItems([])
      return
    }
    let cancelled = false
    const timer = setTimeout(() => {
      roadmapApi
        .findPublicSimilar(portal?.board.slug || slug, q, 4)
        .then((res) => {
          if (!cancelled) setSimilarItems(res.items)
        })
        .catch(() => {
          if (!cancelled) setSimilarItems([])
        })
    }, 260)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [submitOpen, title, slug, portal?.board.slug])

  // iframe 嵌入高度同步契约：ResizeObserver 监听内容根节点，50ms 防抖发送 dootask:roadmap:resize
  useEffect(() => {
    if (
      !embedParams.embed ||
      typeof window === 'undefined' ||
      window.parent === window
    ) {
      return
    }
    const el = contentRootRef.current
    if (!el) return

    let timer: ReturnType<typeof setTimeout> | null = null
    let lastHeight = -1

    const reportHeight = () => {
      const next = Math.ceil(el.getBoundingClientRect().height)
      if (next > 0 && next !== lastHeight) {
        lastHeight = next
        window.parent.postMessage(
          { type: 'dootask:roadmap:resize', height: next },
          '*',
        )
      }
    }

    const scheduleReport = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(reportHeight, 50)
    }

    reportHeight()

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(scheduleReport)
      ro.observe(el)
    }
    window.addEventListener('resize', scheduleReport)

    return () => {
      if (timer) clearTimeout(timer)
      ro?.disconnect()
      window.removeEventListener('resize', scheduleReport)
    }
  }, [embedParams.embed, activeTab, portal])

  const loadPortal = useCallback(async () => {
    try {
      const data = await roadmapApi.getPublicPortal(slug, {
        category: categoryFilter,
        q: searchText,
        sort: sortBy,
      })
      setPortal(data)
      setPrivateBlocked(false)
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('未对外公开') || err.message.includes('未找到'))
      ) {
        setPrivateBlocked(true)
      }
    } finally {
      setLoading(false)
    }
  }, [slug, categoryFilter, searchText, sortBy])

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadPortal()
    }, 100)
    return () => clearTimeout(timer)
  }, [loadPortal])

  const handlePublicVote = async (
    e: React.MouseEvent,
    item: { id: string },
  ) => {
    e.stopPropagation()
    if (!portal?.board.allowPublicVote) return
    try {
      const res = await roadmapApi.togglePublicVote(item.id, guestName)
      const patch = (arr: Array<FeedbackItemDTO>) =>
        arr.map((it) =>
          it.id === item.id
            ? { ...it, votedByMe: res.voted, voteCount: res.voteCount }
            : it,
        )
      setPortal((prev) =>
        prev
          ? {
              ...prev,
              items: patch(prev.items),
              roadmap: {
                planned: patch(prev.roadmap.planned),
                in_progress: patch(prev.roadmap.in_progress),
                shipped: patch(prev.roadmap.shipped),
              },
            }
          : prev,
      )
      setSimilarItems((prev) =>
        prev.map((x) =>
          x.id === item.id
            ? { ...x, votedByMe: res.voted, voteCount: res.voteCount }
            : x,
        ),
      )
      setDetailItem((prev) =>
        prev && prev.id === item.id
          ? { ...prev, votedByMe: res.voted, voteCount: res.voteCount }
          : prev,
      )
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    }
  }

  const openPublicDetail = async (item: FeedbackItemDTO) => {
    setDetailItem(item)
    setDetailComments([])
    setDetailOpen(true)
    try {
      const res = await roadmapApi.getPublicItem(item.id)
      setDetailItem(res.item)
      setDetailComments(res.comments)
    } catch {
      // keep initial item
    }
  }

  const handleGuestSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!title.trim()) {
      await showToast('warning', t('fieldTitlePlaceholder'))
      return
    }
    setSubmitting(true)
    try {
      if (guestEmail.trim()) saveGuestEmail(guestEmail.trim())
      await roadmapApi.createPublicItem(portal?.board.slug || slug, {
        title: title.trim(),
        description: description.trim(),
        category,
        priority,
        tags: [],
        guestName: guestName.trim(),
        guestEmail: guestEmail.trim(),
      })
      await showToast('success', t('createdSuccess'))
      setTitle('')
      setDescription('')
      setSimilarItems([])
      setSubmitOpen(false)
      void loadPortal()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    } finally {
      setSubmitting(false)
    }
  }

  const handleGuestSubscribe = async (
    action: 'subscribe' | 'unsubscribe',
  ) => {
    if (!detailItem) return
    if (!subEmail.trim()) {
      await showToast('warning', t('publicSubscribeEmailPlaceholder'))
      return
    }
    setSubmittingSub(true)
    try {
      saveGuestEmail(subEmail.trim())
      const res = await roadmapApi.togglePublicSubscribe(detailItem.id, {
        email: subEmail.trim(),
        name: subName.trim() || guestName.trim(),
        action,
      })
      setDetailItem((prev) =>
        prev
          ? {
              ...prev,
              subscribedByMe: res.subscribed,
              subscriberCount: res.subscriberCount,
            }
          : prev,
      )
      await showToast(
        'success',
        res.subscribed ? t('subscribeSuccess') : t('unsubscribeSuccess'),
      )
      void loadPortal()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    } finally {
      setSubmittingSub(false)
    }
  }

  const handleGuestComment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!detailItem || !commentBody.trim()) return
    setPostingComment(true)
    try {
      const res = await roadmapApi.addPublicComment(detailItem.id, {
        body: commentBody.trim(),
        guestName: commentGuestName.trim() || guestName.trim(),
      })
      setDetailComments((prev) => [...prev, res.comment])
      setCommentBody('')
      await showToast('success', t('commentAdded'))
      void loadPortal()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    } finally {
      setPostingComment(false)
    }
  }

  if (privateBlocked) {
    return (
      <div
        ref={contentRootRef}
        className={`mx-auto max-w-2xl ${embedParams.embed ? 'p-3' : 'px-4 py-16'}`}
      >
        <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] p-10 text-center">
          <Lock className="h-8 w-8 text-[var(--text-3)]" />
          <h1 className="mt-3 text-base font-semibold text-[var(--text)]">
            {t('publicPrivateTitle')}
          </h1>
          <p className="mt-1 text-xs text-[var(--text-2)]">
            {t('publicPrivateDesc')}
          </p>
        </div>
      </div>
    )
  }

  const board = portal?.board
  const tabs: Array<{ key: PortalTab; label: string; count?: number }> = [
    { key: 'feedback', label: t('tabFeedback'), count: portal?.kpi.total },
    {
      key: 'roadmap',
      label: t('tabRoadmap'),
      count: portal
        ? portal.kpi.planned + portal.kpi.inProgress + portal.kpi.shipped
        : undefined,
    },
    {
      key: 'changelog',
      label: t('tabChangelog'),
      count: portal?.kpi.changelogCount,
    },
  ]

  return (
    <div
      ref={contentRootRef}
      className={
        embedParams.embed
          ? 'w-full bg-transparent p-2 sm:p-3 text-[var(--text)]'
          : 'mx-auto min-h-[100dvh] w-full max-w-5xl px-4 py-6 sm:px-6 text-[var(--text)]'
      }
    >
      <div className="space-y-4">
        {/* 公开门户头部（支持 ?hideHeader=1 隐藏） */}
        {!embedParams.hideHeader ? (
          <header className="rounded-2xl bg-[var(--block)] p-4 sm:p-5 space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <BrandMark size={36} />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="size-2.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor: board?.accentColor || '#2E9E7F',
                      }}
                    />
                    <h1 className="truncate text-lg font-semibold text-[var(--text)]">
                      {board?.name || t('appTitle')}
                    </h1>
                  </div>
                  {board?.description ? (
                    <p className="mt-0.5 text-xs text-[var(--text-2)]">
                      {board.description}
                    </p>
                  ) : null}
                </div>
              </div>

              {board?.allowPublicSubmit ? (
                <button
                  type="button"
                  onClick={() => setSubmitOpen(true)}
                  className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white whitespace-nowrap rm-hover-primary"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('publicSubmitBtn')}</span>
                </button>
              ) : null}
            </div>

            {board?.welcomeMessage ? (
              <div className="rounded-xl bg-[var(--block-2)] px-3.5 py-2 text-xs text-[var(--text-2)]">
                {board.welcomeMessage}
              </div>
            ) : null}
          </header>
        ) : null}

        {/* 门户导航栏 */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div
            role="tablist"
            className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5"
          >
            {tabs.map((tab) => {
              const active = activeTab === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.key)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  <span className="leading-none">{tab.label}</span>
                  {typeof tab.count === 'number' ? (
                    <CountBadge
                      count={tab.count}
                      tone={active ? 'brand' : 'muted'}
                    />
                  ) : null}
                </button>
              )
            })}
          </div>

          {embedParams.hideHeader && board?.allowPublicSubmit ? (
            <button
              type="button"
              onClick={() => setSubmitOpen(true)}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3.5 text-xs font-medium text-white whitespace-nowrap rm-hover-primary"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>{t('publicSubmitBtn')}</span>
            </button>
          ) : null}
        </div>

        {/* Loading skeleton */}
        {loading && !portal ? (
          <div className="space-y-2.5 rounded-2xl bg-[var(--block)] p-4">
            <div className="h-14 rounded-xl bg-[var(--fill)]" />
            <div className="h-14 rounded-xl bg-[var(--fill)]" />
            <div className="h-14 rounded-xl bg-[var(--fill)]" />
          </div>
        ) : null}

        {/* Public Feedback List */}
        {portal && activeTab === 'feedback' ? (
          <div className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full bg-[var(--block)] px-3 border-[1.5px] border-transparent focus-within:border-[var(--input-border-focus)]">
                <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder={t('searchPlaceholder')}
                  className="min-w-0 flex-1 bg-transparent text-xs text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-2">
                <AppSelect
                  variant="pill"
                  value={categoryFilter}
                  onValueChange={setCategoryFilter}
                  options={[
                    { value: 'all', label: t('allCategory') },
                    { value: 'feature', label: t('catFeature') },
                    { value: 'improvement', label: t('catImprovement') },
                    { value: 'bug', label: t('catBug') },
                    { value: 'integration', label: t('catIntegration') },
                    { value: 'ux', label: t('catUx') },
                  ]}
                />
                <AppSelect
                  variant="pill"
                  value={sortBy}
                  onValueChange={setSortBy}
                  active={false}
                  options={[
                    { value: 'votes', label: t('sortVotes') },
                    { value: 'newest', label: t('sortNewest') },
                  ]}
                />
              </div>
            </div>

            {portal.items.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] p-10 text-center">
                <Sparkles className="h-7 w-7 text-[var(--text-3)]" />
                <p className="mt-2.5 text-sm font-medium">
                  {t('emptyFeedbackTitle')}
                </p>
                <p className="mt-1 text-xs text-[var(--text-3)]">
                  {t('emptyFeedbackDesc')}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {portal.items.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => void openPublicDetail(item)}
                    className="rm-card-hover flex cursor-pointer items-start gap-3.5 rounded-2xl bg-[var(--block)] p-4"
                  >
                    <button
                      type="button"
                      disabled={!board?.allowPublicVote}
                      onClick={(e) => void handlePublicVote(e, item)}
                      className={`flex w-12 shrink-0 flex-col items-center justify-center rounded-xl py-2 transition-colors select-none disabled:opacity-60 ${
                        item.votedByMe
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'bg-[var(--fill)] text-[var(--text-2)] rm-hover-fill'
                      }`}
                    >
                      <ChevronUp className="h-4 w-4" />
                      <span className="text-xs font-semibold tabular-nums leading-none">
                        {item.voteCount}
                      </span>
                    </button>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={item.status} />
                        <CategoryBadge category={item.category} />
                        {item.milestone ? (
                          <span className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--fill)] px-2 text-[11px] font-medium text-[var(--text-2)]">
                            <Flag className="h-3 w-3 shrink-0" />
                            <span>{item.milestone}</span>
                          </span>
                        ) : null}
                      </div>
                      <h2 className="text-sm font-semibold text-[var(--text)]">
                        {item.title}
                      </h2>
                      {item.description ? (
                        <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-2)]">
                          {item.description}
                        </p>
                      ) : null}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[11px] text-[var(--text-3)]">
                        <span>{item.reporterName}</span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <MessageSquare className="h-3 w-3 shrink-0" />
                          <span>
                            {item.commentCount} {t('commentsCount')}
                          </span>
                        </span>
                        {item.subscriberCount > 0 ? (
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Bell className="h-3 w-3 shrink-0" />
                            <span>
                              {item.subscriberCount} {t('subscribersCount')}
                            </span>
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {/* Public Roadmap Kanban */}
        {portal && activeTab === 'roadmap' ? (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
            {[
              {
                key: 'planned',
                label: t('statusPlanned'),
                dot: 'bg-[var(--violet)]',
                tone: 'muted' as const,
                list: portal.roadmap.planned,
              },
              {
                key: 'in_progress',
                label: t('statusInProgress'),
                dot: 'bg-[var(--info)]',
                tone: 'info' as const,
                list: portal.roadmap.in_progress,
              },
              {
                key: 'shipped',
                label: t('statusShipped'),
                dot: 'bg-[var(--brand)]',
                tone: 'brand' as const,
                list: portal.roadmap.shipped,
              },
            ].map((col) => (
              <section
                key={col.key}
                className="flex flex-col rounded-2xl bg-[var(--block)] p-3.5"
              >
                <div className="mb-3 flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <span className={`size-2 rounded-full ${col.dot}`} />
                    <h2 className="text-sm font-semibold">{col.label}</h2>
                  </div>
                  <CountBadge count={col.list.length} tone={col.tone} />
                </div>

                {col.list.length === 0 ? (
                  <div className="rounded-xl bg-[var(--block-2)] py-8 text-center text-xs text-[var(--text-3)]">
                    {t('emptyRoadmapColumn')}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {col.list.map((item) => (
                      <div
                        key={item.id}
                        onClick={() => void openPublicDetail(item)}
                        className="rm-card-hover cursor-pointer rounded-xl bg-[var(--block-2)] p-3 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="line-clamp-2 text-[13px] font-medium leading-snug text-[var(--text)]">
                            {item.title}
                          </h3>
                          <button
                            type="button"
                            disabled={!board?.allowPublicVote}
                            onClick={(e) => void handlePublicVote(e, item)}
                            className={`flex min-w-[38px] shrink-0 flex-col items-center rounded-lg px-1.5 py-1 text-xs font-semibold tabular-nums ${
                              item.votedByMe
                                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                : 'bg-[var(--block)] text-[var(--text-2)]'
                            }`}
                          >
                            <ChevronUp className="h-3.5 w-3.5" />
                            <span className="leading-none">
                              {item.voteCount}
                            </span>
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <CategoryBadge category={item.category} />
                          {item.milestone ? (
                            <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[11px] text-[var(--text-2)]">
                              {item.milestone}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            ))}
          </div>
        ) : null}

        {/* Public Changelogs */}
        {portal && activeTab === 'changelog' ? (
          <div className="space-y-3">
            {portal.changelogs.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] p-10 text-center">
                <Sparkles className="h-7 w-7 text-[var(--text-3)]" />
                <p className="mt-2.5 text-sm font-medium">
                  {t('emptyChangelogTitle')}
                </p>
              </div>
            ) : (
              portal.changelogs.map((cl) => (
                <article
                  key={cl.id}
                  className="rounded-2xl bg-[var(--block)] p-4 sm:p-5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex h-6 items-center rounded-full bg-[var(--primary-soft)] px-2.5 font-mono text-xs font-semibold text-[var(--primary-text)]">
                      {cl.version}
                    </span>
                    <ChangelogCategoryBadge category={cl.category} />
                    <span className="text-xs text-[var(--text-3)] tabular-nums">
                      {cl.releaseDate}
                    </span>
                  </div>
                  <h2 className="text-base font-semibold">{cl.title}</h2>
                  {cl.summary ? (
                    <p className="text-sm text-[var(--text-2)]">{cl.summary}</p>
                  ) : null}
                  {cl.content ? (
                    <div className="whitespace-pre-wrap rounded-xl bg-[var(--block-2)] p-3.5 text-xs leading-relaxed text-[var(--text)]">
                      {cl.content}
                    </div>
                  ) : null}
                  {cl.linkedItems && cl.linkedItems.length > 0 ? (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {cl.linkedItems.map((li) => (
                        <button
                          key={li.id}
                          type="button"
                          onClick={() => void openPublicDetail(li)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 py-1 text-xs text-[var(--text)] rm-hover-fill"
                        >
                          <span className="font-mono text-[var(--primary-text)]">
                            {li.code}
                          </span>
                          <span className="max-w-[240px] truncate">
                            {li.title}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </article>
              ))
            )}
          </div>
        ) : null}

        {!embedParams.embed ? (
          <footer className="pt-2 text-center text-[11px] text-[var(--text-3)]">
            {t('publicPoweredFooter')}
          </footer>
        ) : null}
      </div>

      {/* Guest Submit Drawer (with real-time similar feedback dedupe) */}
      <Drawer
        open={submitOpen}
        onOpenChange={setSubmitOpen}
        title={t('publicSubmitBtn')}
        footer={
          <>
            <button
              type="button"
              onClick={() => setSubmitOpen(false)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] rm-hover-button"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleGuestSubmit()}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white rm-hover-primary disabled:opacity-50"
            >
              {submitting ? t('saving') : t('submit')}
            </button>
          </>
        }
      >
        <form onSubmit={(e) => void handleGuestSubmit(e)} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldTitle')}{' '}
              <span className="text-[var(--danger-text)]">*</span>
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('fieldTitlePlaceholder')}
              className="rm-input"
            />

            {/* 公开提交实时相似建议防重 */}
            {similarItems.length > 0 ? (
              <div className="mt-2 rounded-xl bg-[var(--block-2)] p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--primary-text)]">
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('similarTitle')}</span>
                </div>
                <div className="space-y-1.5">
                  {similarItems.map((sim) => (
                    <div
                      key={sim.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[var(--block)] px-2.5 py-2"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 text-xs">
                          <span className="shrink-0 font-mono text-[11px] text-[var(--text-3)]">
                            {sim.code}
                          </span>
                          <span className="truncate font-medium text-[var(--text)]">
                            {sim.title}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <StatusBadge status={sim.status} />
                          <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                            {t('similarMatchLabel')} {sim.similarityScore}%
                          </span>
                        </div>
                      </div>
                      {board?.allowPublicVote ? (
                        <button
                          type="button"
                          onClick={(e) => void handlePublicVote(e, sim)}
                          className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-semibold tabular-nums whitespace-nowrap transition-colors ${
                            sim.votedByMe
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              : 'bg-[var(--fill)] text-[var(--text-2)] rm-hover-fill'
                          }`}
                        >
                          <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                          <span>{sim.voteCount}</span>
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldDesc')}
            </label>
            <textarea
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('fieldDescPlaceholder')}
              className="rm-textarea"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldCategory')}
              </label>
              <AppSelect
                value={category}
                onValueChange={(v) => setCategory(v as FeedbackCategory)}
                options={[
                  { value: 'feature', label: t('catFeature') },
                  { value: 'improvement', label: t('catImprovement') },
                  { value: 'bug', label: t('catBug') },
                  { value: 'integration', label: t('catIntegration') },
                  { value: 'ux', label: t('catUx') },
                ]}
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldPriority')}
              </label>
              <AppSelect
                value={priority}
                onValueChange={(v) => setPriority(v as FeedbackPriority)}
                options={[
                  { value: 'low', label: t('prioLow') },
                  { value: 'medium', label: t('prioMedium') },
                  { value: 'high', label: t('prioHigh') },
                  { value: 'urgent', label: t('prioUrgent') },
                ]}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('publicGuestName')}
              </label>
              <input
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder={t('publicGuestNamePlaceholder')}
                className="rm-input"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('publicGuestEmail')}
              </label>
              <input
                type="email"
                value={guestEmail}
                onChange={(e) => setGuestEmail(e.target.value)}
                placeholder={t('publicGuestEmailPlaceholder')}
                className="rm-input"
              />
            </div>
          </div>
        </form>
      </Drawer>

      {/* Public Item Detail Drawer (with Guest Status Subscription) */}
      <Drawer
        open={detailOpen}
        onOpenChange={setDetailOpen}
        title={frozenDetail ? `${frozenDetail.code} · ${frozenDetail.title}` : ''}
        description={
          frozenDetail
            ? `${frozenDetail.reporterName} · ${formatDateTime(frozenDetail.createdAt)}`
            : undefined
        }
      >
        {frozenDetail ? (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={frozenDetail.status} />
                  <CategoryBadge category={frozenDetail.category} />
                  <PriorityBadge priority={frozenDetail.priority} />
                </div>
                {frozenDetail.description ? (
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text)]">
                    {frozenDetail.description}
                  </p>
                ) : null}
              </div>

              <button
                type="button"
                disabled={!board?.allowPublicVote}
                onClick={(e) => void handlePublicVote(e, frozenDetail)}
                className={`flex shrink-0 flex-col items-center rounded-xl px-3 py-2 text-xs font-semibold tabular-nums ${
                  frozenDetail.votedByMe
                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    : 'bg-[var(--fill)] text-[var(--text-2)]'
                }`}
              >
                <ChevronUp className="h-4 w-4" />
                <span>{frozenDetail.voteCount}</span>
              </button>
            </div>

            {frozenDetail.officialResponse ? (
              <div className="rounded-xl bg-[var(--primary-soft)] p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--primary-text)]">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('officialBadge')}</span>
                </div>
                <p className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--text)]">
                  {frozenDetail.officialResponse}
                </p>
              </div>
            ) : null}

            {/* 访客一键订阅状态进展 */}
            <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                  {frozenDetail.subscribedByMe ? (
                    <BellRing className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                  ) : (
                    <Bell className="h-3.5 w-3.5 shrink-0 text-[var(--text-2)]" />
                  )}
                  <span>{t('publicSubscribeTitle')}</span>
                </div>
                <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                  {frozenDetail.subscriberCount} {t('subscribersCount')}
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-2)]">
                {t('publicSubscribeDesc')}
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="email"
                  value={subEmail}
                  onChange={(e) => setSubEmail(e.target.value)}
                  placeholder={t('publicSubscribeEmailPlaceholder')}
                  className="rm-input"
                />
                <input
                  type="text"
                  value={subName}
                  onChange={(e) => setSubName(e.target.value)}
                  placeholder={t('publicSubscribeNamePlaceholder')}
                  className="rm-input"
                />
              </div>
              <div className="flex justify-end gap-2">
                {frozenDetail.subscribedByMe ? (
                  <button
                    type="button"
                    disabled={submittingSub}
                    onClick={() => void handleGuestSubscribe('unsubscribe')}
                    className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] rm-hover-button disabled:opacity-50"
                  >
                    {t('publicUnsubscribeSubmit')}
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={submittingSub}
                  onClick={() => void handleGuestSubscribe('subscribe')}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white rm-hover-primary disabled:opacity-50"
                >
                  <Bell className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {frozenDetail.subscribedByMe
                      ? t('subscribedBtn')
                      : t('publicSubscribeSubmit')}
                  </span>
                </button>
              </div>
            </div>

            <div className="border-t border-[var(--separator)] pt-4 space-y-3">
              <h3 className="text-xs font-semibold text-[var(--text-2)]">
                {t('comments')} ({detailComments.length})
              </h3>
              {detailComments.length === 0 ? (
                <p className="py-3 text-center text-xs text-[var(--text-3)]">
                  {t('noCommentsYet')}
                </p>
              ) : (
                <div className="space-y-2">
                  {detailComments.map((c) => {
                    const isOfficial = c.authorType === 'official'
                    return (
                      <div
                        key={c.id}
                        className={`rounded-xl px-3.5 py-2.5 space-y-1 ${
                          isOfficial
                            ? 'bg-[var(--primary-soft)]'
                            : 'bg-[var(--block-2)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <UserAvatar
                              name={c.authorName}
                              avatar={c.authorAvatar}
                              size="sm"
                            />
                            <span className="text-xs font-medium">
                              {c.authorName}
                            </span>
                            {isOfficial ? (
                              <span className="inline-flex h-4 items-center gap-0.5 rounded-full bg-[var(--brand)] px-1.5 text-[10px] font-medium text-white">
                                <ShieldCheck className="h-2.5 w-2.5" />
                                <span>{t('officialBadge')}</span>
                              </span>
                            ) : null}
                          </div>
                          <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                            {formatDateTime(c.createdAt)}
                          </span>
                        </div>
                        <p className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--text)]">
                          {c.body}
                        </p>
                      </div>
                    )
                  })}
                </div>
              )}

              {board?.allowPublicComment ? (
                <form
                  onSubmit={(e) => void handleGuestComment(e)}
                  className="space-y-2 pt-1"
                >
                  <input
                    type="text"
                    value={commentGuestName}
                    onChange={(e) => setCommentGuestName(e.target.value)}
                    placeholder={t('publicCommentGuestPlaceholder')}
                    className="rm-input"
                  />
                  <textarea
                    rows={2}
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                    placeholder={t('commentPlaceholder')}
                    className="rm-textarea"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={postingComment || !commentBody.trim()}
                      className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white rm-hover-primary disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{t('commentSubmit')}</span>
                    </button>
                  </div>
                </form>
              ) : null}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
