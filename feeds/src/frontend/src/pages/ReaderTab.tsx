import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  BookOpen,
  CheckCheck,
  CheckCircle2,
  Circle,
  ExternalLink,
  GitBranch,
  Globe2,
  History,
  Layers,
  Lock,
  Search,
  Sparkles,
  Star,
  Tag,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  CountPill,
  PriorityBadge,
  TriageStatusBadge,
} from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { confirmAction, showToast } from '@/lib/dootask'
import { formatShortTime, useI18n } from '@/lib/i18n'
import type { Channel, Entry, Source } from '@/lib/types'

export function ReaderTab({
  channels,
  sources,
  entries,
  loading,
  selectedChannelId,
  onSelectChannel,
  selectedSourceId,
  onSelectSource,
  filterMode,
  onFilterModeChange,
  searchQuery,
  onSearchChange,
  onEntriesChanged,
  onOpenTriage,
  deepLinkEntryId,
  onDeepLinkEntryHandled,
}: {
  channels: Channel[]
  sources: Source[]
  entries: Entry[]
  loading: boolean
  selectedChannelId: string
  onSelectChannel: (id: string) => void
  selectedSourceId: string
  onSelectSource: (id: string) => void
  filterMode: 'all' | 'unread' | 'starred'
  onFilterModeChange: (m: 'all' | 'unread' | 'starred') => void
  searchQuery: string
  onSearchChange: (q: string) => void
  onEntriesChanged: () => void
  onOpenTriage: (entry: Entry) => void
  deepLinkEntryId?: string
  onDeepLinkEntryHandled?: () => void
}) {
  const { t, locale } = useI18n()
  const [activeEntryId, setActiveEntryId] = useState<string>('')
  const [activeDetail, setActiveDetail] = useState<Entry | null>(null)
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false)
  const [noteDraft, setNoteDraft] = useState('')
  const [savingNote, setSavingNote] = useState(false)
  const [markBeforeDate, setMarkBeforeDate] = useState('')
  const [showDateMark, setShowDateMark] = useState(false)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const pinnedDeepLinkIdRef = useRef<string>('')

  useBackLayer(mobileDetailOpen, () => setMobileDetailOpen(false))

  // Open deep-linked entry from global unified search
  useEffect(() => {
    if (!deepLinkEntryId) return
    let cancelled = false
    pinnedDeepLinkIdRef.current = deepLinkEntryId
    api
      .getEntry(deepLinkEntryId)
      .then((full) => {
        if (cancelled) return
        setActiveEntryId(full.id)
        setActiveDetail(full)
        setNoteDraft(full.personal_note || '')
        setMobileDetailOpen(true)
      })
      .catch(() => {
        if (!cancelled) pinnedDeepLinkIdRef.current = ''
      })
      .finally(() => {
        if (!cancelled) onDeepLinkEntryHandled?.()
      })
    return () => {
      cancelled = true
    }
  }, [deepLinkEntryId, onDeepLinkEntryHandled])

  // Keep active entry synced with list
  useEffect(() => {
    if (entries.length === 0) {
      if (pinnedDeepLinkIdRef.current && pinnedDeepLinkIdRef.current === activeEntryId) {
        return
      }
      setActiveEntryId('')
      setActiveDetail(null)
      return
    }
    const found = entries.find((e) => e.id === activeEntryId)
    if (found) {
      setActiveDetail(found)
      setNoteDraft(found.personal_note || '')
    } else if (
      !mobileDetailOpen &&
      !(pinnedDeepLinkIdRef.current && pinnedDeepLinkIdRef.current === activeEntryId)
    ) {
      setActiveEntryId(entries[0].id)
      setActiveDetail(entries[0])
      setNoteDraft(entries[0].personal_note || '')
    }
  }, [entries, activeEntryId, mobileDetailOpen])

  const selectEntry = async (entry: Entry, openMobile = true) => {
    pinnedDeepLinkIdRef.current = ''
    setActiveEntryId(entry.id)
    setActiveDetail(entry)
    setNoteDraft(entry.personal_note || '')
    if (openMobile) setMobileDetailOpen(true)
    try {
      const full = await api.getEntry(entry.id)
      setActiveDetail(full)
      setNoteDraft(full.personal_note || '')
    } catch {
      // keep list snapshot
    }
  }

  const switchClusterEntry = async (entryId: string) => {
    try {
      const full = await api.getEntry(entryId)
      setActiveEntryId(full.id)
      setActiveDetail(full)
      setNoteDraft(full.personal_note || '')
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed to load source version')
    }
  }

  const toggleRead = async (entry: Entry) => {
    try {
      const updated = await api.setRead(entry.id, !entry.is_read)
      setActiveDetail((prev) => (prev?.id === updated.id ? updated : prev))
      onEntriesChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed')
    }
  }

  const toggleStar = async (entry: Entry) => {
    try {
      const updated = await api.setStar(entry.id, !entry.is_starred)
      setActiveDetail((prev) => (prev?.id === updated.id ? updated : prev))
      onEntriesChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed')
    }
  }

  const saveNote = async () => {
    if (!activeDetail) return
    setSavingNote(true)
    try {
      const updated = await api.setNote(activeDetail.id, noteDraft)
      setActiveDetail(updated)
      void showToast('success', locale === 'zh' ? '个人注记已保存' : 'Personal note saved')
      onEntriesChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed')
    } finally {
      setSavingNote(false)
    }
  }

  const handleMarkAllRead = async (beforeDate?: string) => {
    const scopeDesc = beforeDate
      ? locale === 'zh'
        ? `将 ${beforeDate} 及以前的未读条目全部标为已读（仅影响您本人未读状态）？`
        : `Mark all entries on or before ${beforeDate} as read for yourself?`
      : locale === 'zh'
        ? '将当前筛选范围内的未读条目全部标为已读（仅影响您本人未读状态）？'
        : 'Mark all visible unread entries as read for yourself?'
    const ok = await confirmAction({
      title: t('markAllRead'),
      content: scopeDesc,
      okType: 'primary',
    })
    if (!ok) return
    try {
      const res = await api.markAllRead({
        channel_id: selectedChannelId !== 'all' ? selectedChannelId : undefined,
        source_id: selectedSourceId !== 'all' ? selectedSourceId : undefined,
        before_date: beforeDate || undefined,
      })
      void showToast(
        'success',
        locale === 'zh'
          ? `已将 ${res.marked_count} 条标为已读`
          : `Marked ${res.marked_count} entries as read`,
      )
      setShowDateMark(false)
      onEntriesChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed')
    }
  }

  // Reader keyboard shortcuts: ONLY bare keys (no metaKey/ctrlKey/altKey) and ONLY outside inputs.
  // NEVER listens to or hijacks host shortcuts.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      if (e.key === '/') {
        e.preventDefault()
        searchInputRef.current?.focus()
        return
      }
      if (entries.length === 0) return
      const curIdx = entries.findIndex((x) => x.id === activeEntryId)
      if (e.key === 'j') {
        e.preventDefault()
        const next = entries[Math.min(entries.length - 1, curIdx + 1)]
        if (next) void selectEntry(next, false)
      } else if (e.key === 'k') {
        e.preventDefault()
        const prev = entries[Math.max(0, curIdx - 1)]
        if (prev) void selectEntry(prev, false)
      } else if (e.key === 'm' && activeDetail) {
        e.preventDefault()
        void toggleRead(activeDetail)
      } else if (e.key === 's' && activeDetail) {
        e.preventDefault()
        void toggleStar(activeDetail)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [entries, activeEntryId, activeDetail])

  const sourcesByChannel = useMemo(() => {
    const map = new Map<string, Source[]>()
    for (const s of sources) {
      const list = map.get(s.channel_id) ?? []
      list.push(s)
      map.set(s.channel_id, list)
    }
    return map
  }, [sources])

  const totalUnread = useMemo(
    () => channels.reduce((acc, c) => acc + (c.unread_count || 0), 0),
    [channels],
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {/* Top Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 md:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={t('searchPlaceholder')}
            className="fd-input with-icon"
          />
        </div>

        {/* Mobile Channel selector */}
        <div className="w-full sm:w-auto lg:hidden">
          <AppSelect
            variant="pill"
            value={selectedChannelId}
            onValueChange={(v) => {
              onSelectChannel(v)
              onSelectSource('all')
            }}
            options={[
              { value: 'all', label: t('allChannels') },
              ...channels.map((c) => ({
                value: c.id,
                label: `${c.name}${c.unread_count > 0 ? ` (${c.unread_count})` : ''}`,
              })),
            ]}
          />
        </div>

        {/* Segmented filter: All / Unread / Starred */}
        <div className="inline-flex shrink-0 rounded-[12px] bg-[var(--fill)] p-0.5">
          {(
            [
              ['all', t('allItems')],
              ['unread', t('unreadOnly')],
              ['starred', t('starredOnly')],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => onFilterModeChange(val)}
              className={`inline-flex h-[28px] items-center rounded-[10px] px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                filterMode === val
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={
                filterMode === val ? { boxShadow: 'var(--segment-shadow)' } : undefined
              }
            >
              {label}
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowDateMark((v) => !v)}
            className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] fd-hover-block hover:text-[var(--text)]"
          >
            <CheckCheck className="h-3.5 w-3.5 shrink-0" />
            <span className="whitespace-nowrap">{t('markAllRead')}</span>
          </button>
        </div>
      </div>

      {/* Optional Date-based Batch Mark-Read Bar */}
      {showDateMark && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--block)] px-4 py-3 text-xs">
          <span className="font-medium text-[var(--text)]">{t('markReadBefore')}:</span>
          <div className="w-40 min-w-0">
            <input
              type="date"
              value={markBeforeDate}
              onChange={(e) => setMarkBeforeDate(e.target.value)}
              className="fd-input"
            />
          </div>
          <button
            type="button"
            onClick={() => void handleMarkAllRead(markBeforeDate || undefined)}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white fd-hover-primary"
          >
            {markBeforeDate
              ? locale === 'zh'
                ? '标记该日及以前已读'
                : 'Mark Up To Date'
              : locale === 'zh'
                ? '全部标为已读'
                : 'Mark All Visible Read'}
          </button>
          <button
            type="button"
            onClick={() => setShowDateMark(false)}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill)] px-3 text-xs text-[var(--text-2)] fd-hover-fill"
          >
            {t('cancel')}
          </button>
        </div>
      )}

      {/* Desktop 3-Pane / Mobile Drill-Down */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[224px_340px_minmax(0,1fr)]">
        {/* Pane 1: Source Tree (Desktop >= 1024px) */}
        <aside className="hidden min-h-0 flex-col overflow-hidden rounded-2xl bg-[var(--block)] lg:flex">
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 space-y-1">
            <button
              type="button"
              onClick={() => {
                onSelectChannel('all')
                onSelectSource('all')
              }}
              className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs font-medium transition-colors ${
                selectedChannelId === 'all' && selectedSourceId === 'all'
                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                  : 'text-[var(--text)] fd-hover-fill'
              }`}
            >
              <span className="inline-flex items-center gap-2 truncate">
                <BookOpen className="h-4 w-4 shrink-0" />
                <span className="truncate">{t('allChannels')}</span>
              </span>
              <CountPill count={totalUnread} tone="brand" />
            </button>

            {channels.map((ch) => {
              const chSources = sourcesByChannel.get(ch.id) ?? []
              const chActive =
                selectedChannelId === ch.id && selectedSourceId === 'all'
              return (
                <div key={ch.id} className="pt-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectChannel(ch.id)
                      onSelectSource('all')
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      chActive
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'text-[var(--text-2)] fd-hover-fill hover:text-[var(--text)]'
                    }`}
                  >
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      {ch.visibility === 'personal' ? (
                        <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                      ) : (
                        <Layers className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                      )}
                      <span className="truncate">{ch.name}</span>
                    </span>
                    <CountPill count={ch.unread_count} />
                  </button>

                  {chSources.length > 0 && (
                    <div className="mt-0.5 space-y-0.5 pl-3">
                      {chSources.map((src) => {
                        const sActive = selectedSourceId === src.id
                        const dotCls =
                          src.status === 'paused'
                            ? 'bg-[var(--danger)]'
                            : src.status === 'backoff'
                              ? 'bg-[var(--warning)]'
                              : 'bg-[var(--brand)]'
                        return (
                          <button
                            key={src.id}
                            type="button"
                            onClick={() => {
                              onSelectChannel(ch.id)
                              onSelectSource(src.id)
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors ${
                              sActive
                                ? 'bg-[var(--primary-soft)] font-medium text-[var(--primary-text)]'
                                : 'text-[var(--text-2)] fd-hover-fill hover:text-[var(--text)]'
                            }`}
                          >
                            <span className="inline-flex min-w-0 items-center gap-2">
                              <span
                                className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotCls}`}
                                title={src.last_error || src.status}
                              />
                              <span className="truncate">{src.title}</span>
                            </span>
                            <CountPill count={src.unread_count} />
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          <div className="shrink-0 border-t border-[var(--separator)] px-3 py-2 text-[11px] text-[var(--text-3)]">
            {t('shortcutsHint')}
          </div>
        </aside>

        {/* Pane 2: Entry List */}
        <section
          className={`min-h-0 flex-col overflow-hidden rounded-2xl bg-[var(--block)] ${
            mobileDetailOpen ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="min-h-0 flex-1 divide-y divide-[var(--separator)] overflow-y-auto overscroll-contain">
            {loading && entries.length === 0 ? (
              <div className="space-y-3 p-4">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-20 animate-pulse rounded-xl bg-[var(--fill)]"
                  />
                ))}
              </div>
            ) : entries.length === 0 ? (
              <div className="flex h-full min-h-[220px] flex-col items-center justify-center p-6 text-center text-xs text-[var(--text-3)]">
                <BookOpen className="mb-2 h-7 w-7 opacity-40" />
                <p>{t('noEntries')}</p>
              </div>
            ) : (
              entries.map((item) => {
                const selected = item.id === activeEntryId
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void selectEntry(item, true)}
                    className={`block w-full px-4 py-3 text-left transition-colors ${
                      selected
                        ? 'bg-[var(--primary-soft)]'
                        : 'fd-hover-block'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <span
                        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                          item.is_read ? 'bg-transparent' : 'bg-[var(--brand)]'
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <h3
                            className={`line-clamp-2 text-[13px] leading-snug ${
                              item.is_read
                                ? 'font-normal text-[var(--text-2)]'
                                : 'font-semibold text-[var(--text)]'
                            }`}
                          >
                            {item.title}
                          </h3>
                          {item.is_starred && (
                            <Star className="mt-0.5 h-3.5 w-3.5 shrink-0 fill-[var(--warning)] text-[var(--warning)]" />
                          )}
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs text-[var(--text-3)]">
                          {item.summary_text}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[var(--text-3)]">
                          <span className="truncate font-medium text-[var(--text-2)]">
                            {item.source_title}
                          </span>
                          <span className="tabular-nums">
                            {formatShortTime(item.published_at, locale)}
                          </span>
                          {item.cluster_size > 1 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--info-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--info-text)]">
                              <GitBranch className="h-2.5 w-2.5" />
                              <span>{t('clusterBadge', { n: item.cluster_size })}</span>
                            </span>
                          )}
                          {item.revision_count > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--warning-text)]">
                              <History className="h-2.5 w-2.5" />
                              <span>{t('revisionBadge')}</span>
                            </span>
                          )}
                          {item.source_scope === 'private_personal' && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--fill)] px-1.5 py-0.5 text-[10px] text-[var(--text-2)]">
                              <Lock className="h-2.5 w-2.5" />
                              <span>{t('privateSourceBadge')}</span>
                            </span>
                          )}
                          <PriorityBadge priority={item.triage.priority} />
                        </div>
                      </div>
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </section>

        {/* Pane 3: Sanitized Reading Pane */}
        <article
          className={`min-h-0 flex-col overflow-hidden rounded-2xl bg-[var(--block)] ${
            mobileDetailOpen ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!activeDetail ? (
            <div className="flex h-full min-h-[260px] flex-col items-center justify-center p-8 text-center text-xs text-[var(--text-3)]">
              <Sparkles className="mb-2 h-8 w-8 opacity-35" />
              <p className="max-w-xs">{t('selectEntryHint')}</p>
            </div>
          ) : (
            <>
              {/* Sticky Action Bar */}
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--separator)] px-4 py-3 md:px-5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMobileDetailOpen(false)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] fd-hover-fill lg:hidden"
                    aria-label={t('back')}
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleRead(activeDetail)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] fd-hover-fill hover:text-[var(--text)]"
                  >
                    {activeDetail.is_read ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                    ) : (
                      <Circle className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {activeDetail.is_read ? t('markUnread') : t('markRead')}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleStar(activeDetail)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] fd-hover-fill hover:text-[var(--text)]"
                  >
                    <Star
                      className={`h-3.5 w-3.5 ${
                        activeDetail.is_starred
                          ? 'fill-[var(--warning)] text-[var(--warning)]'
                          : ''
                      }`}
                    />
                    <span>{activeDetail.is_starred ? t('unstar') : t('star')}</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenTriage(activeDetail)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                  >
                    <Tag className="h-3.5 w-3.5" />
                    <span>{t('triageAction')}</span>
                  </button>
                  {activeDetail.canonical_url && (
                    <a
                      href={activeDetail.canonical_url}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] fd-hover-fill"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">{t('openOriginal')}</span>
                    </a>
                  )}
                </div>
              </div>

              {/* Scrollable Article Content */}
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 md:px-6">
                <div className="mx-auto max-w-3xl space-y-4">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-3)]">
                    <span className="font-medium text-[var(--text-2)]">
                      {activeDetail.channel_name}
                    </span>
                    <span>/</span>
                    <span>{activeDetail.source_title}</span>
                    {activeDetail.author && (
                      <>
                        <span>·</span>
                        <span>{activeDetail.author}</span>
                      </>
                    )}
                    <span className="tabular-nums">
                      {formatShortTime(activeDetail.published_at, locale)}
                    </span>
                    <TriageStatusBadge status={activeDetail.triage.status} />
                    <PriorityBadge priority={activeDetail.triage.priority} />
                    {activeDetail.triage.approved_for_public && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                        <Globe2 className="h-3 w-3" />
                        <span>{t('publicApprovedBadge')}</span>
                      </span>
                    )}
                  </div>

                  <h1 className="text-lg font-semibold leading-snug text-[var(--text)] md:text-xl">
                    {activeDetail.title}
                  </h1>

                  {/* Multi-Source Cluster Switcher */}
                  {activeDetail.cluster_sources &&
                    activeDetail.cluster_sources.length > 1 && (
                      <div className="rounded-xl bg-[var(--info-soft)] p-3">
                        <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[var(--info-text)]">
                          <GitBranch className="h-3.5 w-3.5" />
                          <span>
                            {t('clusterSources')} ({activeDetail.cluster_sources.length})
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {activeDetail.cluster_sources.map((cs) => {
                            const isCur = cs.entry_id === activeDetail.id
                            return (
                              <button
                                key={cs.entry_id}
                                type="button"
                                onClick={() => void switchClusterEntry(cs.entry_id)}
                                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs transition-colors ${
                                  isCur
                                    ? 'bg-[var(--block)] font-semibold text-[var(--text)] shadow-xs'
                                    : 'bg-[var(--block)]/60 text-[var(--text-2)] hover:bg-[var(--block)]'
                                }`}
                              >
                                <span>{cs.source_title}</span>
                                <span className="text-[10px] text-[var(--text-3)] tabular-nums">
                                  {formatShortTime(cs.published_at, locale)}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}

                  {/* Revision Diff Banner */}
                  {activeDetail.revision_diff && (
                    <div className="rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
                      <div className="flex items-center gap-1.5 font-semibold">
                        <History className="h-3.5 w-3.5 shrink-0" />
                        <span>{t('revisionDiffTitle')}</span>
                        <span className="ml-auto font-normal tabular-nums opacity-80">
                          {formatShortTime(activeDetail.revision_diff.changed_at, locale)}
                        </span>
                      </div>
                      {activeDetail.revision_diff.previous_title !==
                        activeDetail.revision_diff.new_title && (
                        <div className="mt-1.5 text-[var(--text-2)]">
                          <span className="font-medium">{t('previousTitle')}: </span>
                          <span className="line-through opacity-75">
                            {activeDetail.revision_diff.previous_title}
                          </span>
                        </div>
                      )}
                      {activeDetail.revision_diff.previous_summary !==
                        activeDetail.revision_diff.new_summary && (
                        <div className="mt-1 text-[var(--text-2)]">
                          <span className="font-medium">{t('previousSummary')}: </span>
                          <span className="opacity-80">
                            {activeDetail.revision_diff.previous_summary}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Sanitized HTML Content (Server-side stripped of scripts/trackers/third-party assets) */}
                  <div
                    className="fd-prose pt-1"
                    dangerouslySetInnerHTML={{
                      __html:
                        activeDetail.sanitized_html ||
                        `<p>${activeDetail.summary_text}</p>`,
                    }}
                  />

                  {/* Team Triage Summary Block */}
                  {(activeDetail.triage.note ||
                    activeDetail.triage.assignee_name ||
                    activeDetail.triage.linked_task_id > 0) && (
                    <div className="rounded-xl bg-[var(--block-2)] p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--text)]">
                          {t('tabTriage')}
                        </span>
                        <div className="flex items-center gap-2">
                          {activeDetail.triage.assignee_name && (
                            <span className="text-[var(--text-2)]">
                              {locale === 'zh' ? '认领人：' : 'Owner: '}
                              {activeDetail.triage.assignee_name}
                            </span>
                          )}
                          {activeDetail.triage.linked_task_id > 0 && (
                            <span className="rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--info-text)]">
                              #{activeDetail.triage.linked_task_id}
                            </span>
                          )}
                        </div>
                      </div>
                      {activeDetail.triage.note && (
                        <p className="mt-1.5 text-[var(--text-2)]">
                          {activeDetail.triage.note}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Private Personal Note */}
                  <div className="border-t border-[var(--separator)] pt-4">
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                      {t('personalNote')}
                    </label>
                    <textarea
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      rows={2}
                      placeholder={t('personalNotePlaceholder')}
                      className="fd-textarea"
                    />
                    <div className="mt-2 flex justify-end">
                      <button
                        type="button"
                        disabled={savingNote}
                        onClick={() => void saveNote()}
                        className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] fd-hover-fill disabled:opacity-50"
                      >
                        {savingNote ? t('saving') : t('saveNote')}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </article>
      </div>
    </div>
  )
}
