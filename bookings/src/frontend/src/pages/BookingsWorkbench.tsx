import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CalendarClock,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Link2,
  Lock,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Search,
  Share2,
  Trash2,
  User,
  Users,
  Video,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { UserAvatar } from '@/components/UserAvatar'
import { ApiError, bookingsApi } from '@/lib/api'
import {
  confirmAction,
  copyToClipboard,
  downloadDooTaskFile,
  getAppTokenSafe,
  openUserCardSafe,
  seedUserProfileCache,
  showToast,
  useHydratedUsers,
} from '@/lib/dootask'
import { buildPublicBookingUrl } from '@/lib/embed'
import { useI18n } from '@/lib/i18n'
import { formatBookingTimeRange } from '@/lib/slots'
import type {
  AuthUser,
  Booking,
  BookingTabCounts,
  BookingsKpi,
  EventType,
} from '@/lib/types'

const AvailabilityView = lazy(() =>
  import('@/components/AvailabilityView').then((m) => ({
    default: m.AvailabilityView,
  })),
)

const BookingDetailDrawer = lazy(() =>
  import('@/components/BookingDetailDrawer').then((m) => ({
    default: m.BookingDetailDrawer,
  })),
)

const EventTypeEditorDrawer = lazy(() =>
  import('@/components/EventTypeEditorDrawer').then((m) => ({
    default: m.EventTypeEditorDrawer,
  })),
)

const ShareEmbedModal = lazy(() =>
  import('@/components/ShareEmbedModal').then((m) => ({
    default: m.ShareEmbedModal,
  })),
)

type MainTab = 'bookings' | 'event-types' | 'availability'
type StatusTab = 'upcoming' | 'completed' | 'cancelled' | 'all'
type KpiFilter = 'all' | 'today' | 'next7' | 'month' | 'cancelled'

export function BookingsWorkbench() {
  const { t } = useI18n()

  const [activeTab, setActiveTab] = useState<MainTab>('bookings')
  const [user, setUser] = useState<AuthUser | null>(null)
  const [authBlocked, setAuthBlocked] = useState(false)
  const [bootstrapped, setBootstrapped] = useState(false)
  const lastFetchedFilterKeyRef = useRef<string>('')

  // Bookings state
  const [bookings, setBookings] = useState<Array<Booking>>([])
  const [kpi, setKpi] = useState<BookingsKpi>({
    todayPending: 0,
    next7Days: 0,
    thisMonthTotal: 0,
    cancelRate: 0,
    cancelledCount: 0,
    totalCount: 0,
  })
  const [counts, setCounts] = useState<BookingTabCounts>({
    upcoming: 0,
    completed: 0,
    cancelled: 0,
    all: 0,
  })
  const [loadingBookings, setLoadingBookings] = useState(true)
  const [hasLoadedBookings, setHasLoadedBookings] = useState(false)
  const [statusTab, setStatusTab] = useState<StatusTab>('upcoming')
  const [kpiFilter, setKpiFilter] = useState<KpiFilter>('all')
  const [scopeFilter, setScopeFilter] = useState<'all' | 'mine'>('all')
  const [eventTypeFilter, setEventTypeFilter] = useState('all')
  const [keyword, setKeyword] = useState('')
  const [exporting, setExporting] = useState(false)

  // Event Types state
  const [eventTypes, setEventTypes] = useState<Array<EventType>>([])
  const [loadingEvents, setLoadingEvents] = useState(true)
  const [hasLoadedEvents, setHasLoadedEvents] = useState(false)

  // Drawers & Modals (lazy-mounted on first open so exit animations stay intact)
  const [detailBookingId, setDetailBookingId] = useState<string | null>(null)
  const [hasOpenedDetail, setHasOpenedDetail] = useState(false)
  const [editorOpen, setEditorOpen] = useState(false)
  const [hasOpenedEditor, setHasOpenedEditor] = useState(false)
  const [editingEvent, setEditingEvent] = useState<EventType | null>(null)
  const [shareEvent, setShareEvent] = useState<EventType | null>(null)
  const [hasOpenedShare, setHasOpenedShare] = useState(false)

  const openDetailDrawer = useCallback((bookingId: string) => {
    setHasOpenedDetail(true)
    setDetailBookingId(bookingId)
  }, [])

  const openEventEditor = useCallback((ev: EventType | null) => {
    setHasOpenedEditor(true)
    setEditingEvent(ev)
    setEditorOpen(true)
  }, [])

  const openShareModal = useCallback((ev: EventType) => {
    setHasOpenedShare(true)
    setShareEvent(ev)
  }, [])

  // 消费机器人卡片 .open-micro-app 深链 ?bookingId=... 并立即 replaceState 清除（保留 theme / lang）
  useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    const targetBookingId = url.searchParams.get('bookingId')
    if (targetBookingId) {
      openDetailDrawer(targetBookingId)
      url.searchParams.delete('bookingId')
      window.history.replaceState(null, '', url.pathname + url.search + url.hash)
    }
  }, [openDetailDrawer])

  const loadBootstrap = useCallback(async () => {
    try {
      const token = await getAppTokenSafe()
      const [meRes, bookingsRes, evRes] = await Promise.all([
        bookingsApi.getMe(token),
        bookingsApi.listBookings({ tab: 'upcoming' }, token),
        bookingsApi.listEventTypes(token),
      ])
      const resolvedScope: 'all' | 'mine' = meRes.user.isAdmin ? 'all' : 'mine'
      lastFetchedFilterKeyRef.current = JSON.stringify({
        statusTab: 'upcoming',
        scopeFilter: resolvedScope,
        eventTypeFilter: 'all',
        kpiFilter: 'all',
        keyword: '',
      })
      setAuthBlocked(false)
      setUser(meRes.user)
      seedUserProfileCache([
        {
          userid: meRes.user.userid,
          nickname: meRes.user.nickname,
          email: meRes.user.email,
          avatar: meRes.user.avatar,
        },
      ])
      setScopeFilter(resolvedScope)
      setBookings(bookingsRes.items)
      setKpi(bookingsRes.kpi)
      setCounts(bookingsRes.counts)
      setHasLoadedBookings(true)
      setEventTypes(evRes.items)
      setHasLoadedEvents(true)
      setBootstrapped(true)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setAuthBlocked(true)
      } else {
        await showToast('error', (e as Error).message)
      }
    } finally {
      setLoadingBookings(false)
      setLoadingEvents(false)
    }
  }, [])

  const loadBookings = useCallback(async () => {
    if (authBlocked) return
    setLoadingBookings(true)
    try {
      const res = await bookingsApi.listBookings({
        tab: statusTab,
        scope: scopeFilter,
        eventTypeId: eventTypeFilter,
        kpiFilter,
        keyword,
      })
      setBookings(res.items)
      setKpi(res.kpi)
      setCounts(res.counts)
      setHasLoadedBookings(true)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setAuthBlocked(true)
      } else {
        await showToast('error', (e as Error).message)
      }
    } finally {
      setLoadingBookings(false)
    }
  }, [authBlocked, statusTab, scopeFilter, eventTypeFilter, kpiFilter, keyword])

  const loadEventTypes = useCallback(async () => {
    if (authBlocked) return
    setLoadingEvents(true)
    try {
      const res = await bookingsApi.listEventTypes()
      setEventTypes(res.items)
      setHasLoadedEvents(true)
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setLoadingEvents(false)
    }
  }, [authBlocked])

  useEffect(() => {
    void loadBootstrap()
  }, [loadBootstrap])

  const filterKey = useMemo(
    () =>
      JSON.stringify({
        statusTab,
        scopeFilter,
        eventTypeFilter,
        kpiFilter,
        keyword: keyword.trim(),
      }),
    [statusTab, scopeFilter, eventTypeFilter, kpiFilter, keyword],
  )

  useEffect(() => {
    if (!bootstrapped || authBlocked || activeTab !== 'bookings') {
      return
    }
    if (lastFetchedFilterKeyRef.current === filterKey) {
      return
    }
    const timer = setTimeout(
      () => {
        lastFetchedFilterKeyRef.current = filterKey
        void loadBookings()
      },
      keyword.trim() ? 120 : 0,
    )
    return () => clearTimeout(timer)
  }, [bootstrapped, authBlocked, activeTab, filterKey, keyword, loadBookings])

  const activeFilterCount = useMemo(() => {
    let c = 0
    if (kpiFilter !== 'all') c += 1
    if (eventTypeFilter !== 'all') c += 1
    if (keyword.trim()) c += 1
    if (user?.isAdmin && scopeFilter === 'mine') c += 1
    return c
  }, [kpiFilter, eventTypeFilter, keyword, user?.isAdmin, scopeFilter])

  const bookingHostIds = useMemo(
    () => bookings.map((b) => b.hostUserId).filter((id) => id > 0),
    [bookings],
  )
  const hydratedUsers = useHydratedUsers(bookingHostIds)

  const handleToggleKpi = (target: KpiFilter) => {
    setKpiFilter((prev) => (prev === target ? 'all' : target))
    if (target === 'cancelled') {
      setStatusTab('cancelled')
    } else if (target === 'today' || target === 'next7') {
      setStatusTab('upcoming')
    } else if (target === 'month') {
      setStatusTab('all')
    }
  }

  const handleResetFilters = () => {
    setKpiFilter('all')
    setStatusTab('upcoming')
    setEventTypeFilter('all')
    setKeyword('')
    if (user?.isAdmin) setScopeFilter('all')
  }

  const handleExportExcel = async () => {
    setExporting(true)
    try {
      const latest = await bookingsApi.listBookings({
        tab: statusTab,
        scope: scopeFilter,
        eventTypeId: eventTypeFilter,
        kpiFilter,
        keyword,
      })
      const items = latest.items
      const dateStr = new Date().toISOString().slice(0, 10)
      const filename = `bookings-${dateStr}.xlsx`
      const { buildBookingsXlsxBase64 } = await import('@/lib/export')
      const contentBase64 = await buildBookingsXlsxBase64(items)
      const res = await bookingsApi.createExport({
        filename,
        contentBase64,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      await downloadDooTaskFile(res.url, res.filename)
      await showToast(
        'success',
        `已导出 ${items.length} 条预约记录（Excel 双工作表）`,
      )
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setExporting(false)
    }
  }

  const handleToggleEventActive = async (ev: EventType) => {
    try {
      const res = await bookingsApi.updateEventType(ev.id, {
        isActive: !ev.isActive,
      })
      setEventTypes((prev) =>
        prev.map((x) =>
          x.id === ev.id
            ? { ...res.eventType, upcomingCount: x.upcomingCount }
            : x,
        ),
      )
      await showToast(
        'success',
        res.eventType.isActive ? '已启用公开预约' : '已暂停公开预约',
      )
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  const handleDeleteEvent = async (ev: EventType) => {
    const ok = await confirmAction({
      title: `删除预约类型「${ev.title}」`,
      content: '删除后原公开预约链接将失效，确定要删除吗？',
      okType: 'danger',
    })
    if (!ok) return
    try {
      await bookingsApi.deleteEventType(ev.id)
      setEventTypes((prev) => prev.filter((x) => x.id !== ev.id))
      await showToast('success', '预约类型已删除')
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  const handleCopyPublicLink = async (slug: string) => {
    if (typeof window === 'undefined') return
    const url = buildPublicBookingUrl(window.location.origin, slug)
    if (await copyToClipboard(url)) {
      await showToast('success', t.copied)
    }
  }

  const statusBadge = (status: Booking['status']) => {
    if (status === 'confirmed') {
      return {
        text: t.statusUpcoming,
        cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
      }
    }
    if (status === 'completed') {
      return {
        text: t.statusCompleted,
        cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
      }
    }
    return {
      text: t.statusCancelled,
      cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    }
  }

  const meetingIcon = (type: Booking['meetingType']) => {
    if (type === 'online')
      return <Video className="w-3.5 h-3.5 text-[var(--info-text)]" />
    if (type === 'phone')
      return <Phone className="w-3.5 h-3.5 text-[var(--warning-text)]" />
    return <MapPin className="w-3.5 h-3.5 text-[var(--primary-text)]" />
  }

  const meetingLabel = (type: Booking['meetingType']) => {
    if (type === 'online') return t.meetingOnline
    if (type === 'phone') return t.meetingPhone
    return t.meetingInPerson
  }

  const tabs: Array<{ id: MainTab; label: string; badge?: number }> = [
    {
      id: 'bookings',
      label: t.tabBookings,
      badge: kpi.todayPending > 0 ? kpi.todayPending : undefined,
    },
    { id: 'event-types', label: t.tabEventTypes },
    { id: 'availability', label: t.tabAvailability },
  ]

  return (
    <div className="min-h-screen w-full flex flex-col bg-transparent text-[var(--text)] overflow-x-hidden">
      {/* Immersive Transparent Header aligned with host capsule */}
      <header className="bk-app-header bg-transparent">
        <div className="flex min-w-0 items-center gap-2">
          <div className="h-7 w-7 rounded-lg text-white inline-flex items-center justify-center shrink-0 shadow-xs" style={{ backgroundColor: '#84C56A' }}>
            <CalendarClock className="w-4 h-4" />
          </div>
          <h1 className="text-[15px] font-semibold tracking-tight text-foreground truncate">
            {t.appTitle}
          </h1>
        </div>

        {/* Desktop Primary Tabs (max 3) */}
        <nav className="hidden md:inline-flex items-center gap-0.5 ml-3 rounded-[12px] bg-muted/80 p-0.5">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center justify-center gap-1.5 h-[28px] px-3 rounded-[10px] text-[13px] font-medium transition-all duration-150 whitespace-nowrap ${
                activeTab === tab.id
                  ? 'bg-[var(--segment)] text-foreground shadow-xs font-semibold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--brand)] text-white text-[11px] font-semibold leading-none tabular-nums shrink-0">
                  <span>{tab.badge}</span>
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="flex-1" />

        {/* Desktop Search Pill */}
        {activeTab === 'bookings' && !authBlocked && (
          <div className="hidden lg:block relative w-52">
            <Search className="w-3.5 h-3.5 text-[var(--text-3)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="bk-input with-icon !h-8 !rounded-full text-xs"
            />
          </div>
        )}

        {/* Primary CTA Pill Button */}
        {!authBlocked && (
          <button
            type="button"
            onClick={() => openEventEditor(null)}
            className="h-[var(--capsule-height,30px)] md:h-8 px-2.5 sm:px-3.5 rounded-full bg-primary text-primary-foreground text-[13px] font-medium inline-flex items-center justify-center gap-1 sm:gap-1.5 shrink-0 bk-hover-primary whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span className="sm:hidden">{t.newEventTypeShort}</span>
            <span className="hidden sm:inline">{t.newEventType}</span>
          </button>
        )}
      </header>

      {/* Mobile Primary Tabs Segmented Pill Track (transparent outer wrapper) */}
      {!authBlocked && (
        <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
          <div className="flex w-full items-center gap-0.5 rounded-[12px] bg-muted/80 p-0.5">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 h-[28px] px-2 rounded-[10px] text-[13px] font-medium transition-all duration-150 whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'bg-[var(--segment)] text-foreground shadow-xs font-semibold'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <span className="truncate">{tab.label}</span>
                {tab.badge !== undefined && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--brand)] text-white text-[11px] font-semibold leading-none tabular-nums shrink-0">
                    <span>{tab.badge}</span>
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full px-4 pt-0 pb-6 bk-safe-bottom md:px-6 md:pt-4 space-y-3.5">
        {authBlocked ? (
          <div className="rounded-2xl bg-[var(--block)] p-10 text-center space-y-3 max-w-lg mx-auto">
            <div className="w-12 h-12 rounded-2xl bg-[var(--primary-soft)] text-[var(--primary-text)] flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <h2 className="text-base font-semibold">
              {t.standaloneAuthHintTitle}
            </h2>
            <p className="text-xs text-[var(--text-2)] leading-relaxed">
              {t.standaloneAuthHintDesc}
            </p>
            <div className="pt-2 flex flex-wrap justify-center gap-2">
              <a
                href="/apps/bookings/b/product-demo-30m"
                className="h-9 px-4 rounded-full bg-[var(--brand)] text-white text-xs font-medium inline-flex items-center gap-1.5 bk-hover-primary"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                体验免登录公开预约页
              </a>
            </div>
          </div>
        ) : activeTab === 'availability' ? (
          <Suspense
            fallback={
              <div className="space-y-3">
                <div className="rounded-2xl bg-[var(--block)] h-28 animate-pulse" />
                <div className="rounded-2xl bg-[var(--block)] h-64 animate-pulse" />
              </div>
            }
          >
            <AvailabilityView />
          </Suspense>
        ) : activeTab === 'event-types' ? (
          /* Tab 2: 预约类型 */
          <div className="space-y-3">
            {!hasLoadedEvents && loadingEvents ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="rounded-2xl bg-[var(--block)] p-5 h-44 animate-pulse"
                  />
                ))}
              </div>
            ) : eventTypes.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] p-10 text-center space-y-2.5">
                <Link2 className="w-9 h-9 text-[var(--text-3)] mx-auto" />
                <div className="text-sm font-semibold">{t.emptyEventsTitle}</div>
                <p className="text-xs text-[var(--text-2)]">
                  {t.emptyEventsDesc}
                </p>
                <button
                  type="button"
                  onClick={() => openEventEditor(null)}
                  className="mt-2 h-8 px-4 rounded-full bg-primary text-primary-foreground text-xs font-medium inline-flex items-center gap-1 bk-hover-primary"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t.newEventType}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {eventTypes.map((ev) => (
                  <div
                    key={ev.id}
                    className={`rounded-2xl bg-[var(--block)] p-4 flex flex-col justify-between gap-3 transition-opacity ${
                      ev.isActive ? '' : 'opacity-65'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className="w-1.5 h-9 rounded-full shrink-0 mt-0.5"
                            style={{ backgroundColor: ev.color }}
                          />
                          <div className="min-w-0">
                            <div className="text-[15px] font-semibold truncate">
                              {ev.title}
                            </div>
                            <div className="text-[11px] font-mono text-[var(--text-3)] truncate">
                              /apps/bookings/b/{ev.slug}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={ev.isActive}
                          onClick={() => handleToggleEventActive(ev)}
                          className="bk-switch mt-0.5"
                          title={ev.isActive ? '停用' : '启用'}
                        />
                      </div>

                      {ev.description && (
                        <p className="text-xs text-[var(--text-2)] line-clamp-2 leading-relaxed">
                          {ev.description}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--fill)] text-[var(--text-2)] font-medium">
                          <Clock className="w-3 h-3" />
                          {ev.durationMinutes} {t.minutesUnit}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--fill)] text-[var(--text-2)]">
                          {meetingIcon(ev.meetingType)}
                          {meetingLabel(ev.meetingType)}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-medium ${
                            ev.assignmentMode === 'round_robin'
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              : 'bg-[var(--fill)] text-[var(--text-2)]'
                          }`}
                        >
                          {ev.assignmentMode === 'round_robin' ? (
                            <>
                              <Users className="w-3 h-3" />
                              {t.modeRoundRobin} · {ev.hostUsers.length}人
                            </>
                          ) : (
                            <>
                              <User className="w-3 h-3" />
                              {t.modeIndividual}
                            </>
                          )}
                        </span>
                        {(ev.upcomingCount ?? 0) > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-[var(--info-soft)] text-[var(--info-text)] font-medium tabular-nums">
                            待接待 {ev.upcomingCount}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="pt-2.5 border-t border-[var(--separator)] flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => handleCopyPublicLink(ev.slug)}
                          className="h-8 px-2.5 rounded-lg bg-[var(--fill-button)] text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 bk-hover-fill"
                        >
                          <Copy className="w-3 h-3 shrink-0" />
                          <span>{t.copyLink}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openShareModal(ev)}
                          className="h-8 px-2.5 rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)] text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 hover:bg-[var(--primary-soft-hover)] transition-colors"
                        >
                          <Share2 className="w-3 h-3 shrink-0" />
                          <span>{t.shareEmbed}</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEventEditor(ev)}
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-2)] bk-hover-fill"
                          title={t.edit}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteEvent(ev)}
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-3)] hover:text-[var(--danger-text)] bk-hover-fill"
                          title={t.delete}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* Tab 1: 预约日程看板 */
          <div className="space-y-3.5">
            {/* 4 KPI Cards with Linked Filter */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-3">
              {(
                [
                  {
                    id: 'today',
                    label: t.kpiToday,
                    value: String(kpi.todayPending),
                    accent: 'text-[var(--primary-text)]',
                    sub: '点击筛选今日待办',
                  },
                  {
                    id: 'next7',
                    label: t.kpiNext7,
                    value: String(kpi.next7Days),
                    accent: 'text-[var(--info-text)]',
                    sub: '未来 7 日已确认',
                  },
                  {
                    id: 'month',
                    label: t.kpiMonth,
                    value: String(kpi.thisMonthTotal),
                    accent: 'text-[var(--text)]',
                    sub: '本月全部预约单',
                  },
                  {
                    id: 'cancelled',
                    label: t.kpiCancelRate,
                    value: `${kpi.cancelRate}%`,
                    accent:
                      kpi.cancelRate >= 20
                        ? 'text-[var(--danger-text)]'
                        : 'text-[var(--warning-text)]',
                    sub: `已取消 ${kpi.cancelledCount} / ${kpi.totalCount}`,
                  },
                ] as const
              ).map((card) => {
                const selected = kpiFilter === card.id
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => handleToggleKpi(card.id)}
                    className={`rounded-2xl bg-[var(--block)] p-3.5 md:p-4 text-left transition-all ${
                      selected
                        ? 'ring-2 ring-inset ring-[var(--brand)]'
                        : 'bk-card-hover'
                    }`}
                  >
                    <div className="text-xs text-[var(--text-2)] font-medium">
                      {card.label}
                    </div>
                    <div
                      className={`text-2xl font-bold tabular-nums mt-1 ${card.accent}`}
                    >
                      {card.value}
                    </div>
                    <div className="text-[11px] text-[var(--text-3)] mt-1 truncate">
                      {card.sub}
                    </div>
                  </button>
                )
              })}
            </div>

            {/* Filter & Status Bar */}
            <div className="space-y-2.5">
              {/* Mobile / Tablet Full-Width Search (< 1024px) */}
              <div className="lg:hidden">
                <div className="relative w-full">
                  <Search className="w-4 h-4 text-[var(--text-3)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    placeholder={t.searchPlaceholder}
                    className="bk-input with-icon !h-9 md:!h-8 !rounded-full"
                  />
                </div>
              </div>

              {/* Status Pills + Filter Selects + Export (uniform h-9 mobile / h-8 desktop) */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      {
                        id: 'upcoming',
                        label: t.statusUpcoming,
                        count: counts.upcoming,
                      },
                      {
                        id: 'completed',
                        label: t.statusCompleted,
                        count: counts.completed,
                      },
                      {
                        id: 'cancelled',
                        label: t.statusCancelled,
                        count: counts.cancelled,
                      },
                      { id: 'all', label: t.statusAll, count: counts.all },
                    ] as const
                  ).map((pill) => {
                    const active = kpiFilter === 'all' && statusTab === pill.id
                    return (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => {
                          setKpiFilter('all')
                          setStatusTab(pill.id)
                        }}
                        className={`h-9 md:h-8 px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                          active
                            ? 'bg-[var(--brand)] text-white'
                            : 'bg-[var(--block)] text-[var(--text-2)] bk-hover-fill'
                        }`}
                      >
                        <span>{pill.label}</span>
                        <span
                          className={`text-[11px] tabular-nums ${
                            active ? 'text-white/90' : 'text-[var(--text-3)]'
                          }`}
                        >
                          {pill.count}
                        </span>
                      </button>
                    )
                  })}
                </div>

                {/* Filter Selects + Reset + Export */}
                <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
                  {user?.isAdmin && (
                    <AppSelect
                      variant="pill"
                      className="shrink-0"
                      value={scopeFilter}
                      onValueChange={(v) =>
                        setScopeFilter(v as 'all' | 'mine')
                      }
                      options={[
                        { value: 'all', label: t.scopeAll },
                        { value: 'mine', label: t.scopeMine },
                      ]}
                      aria-label="查看范围"
                    />
                  )}

                  <AppSelect
                    variant="pill"
                    className="max-w-[200px]"
                    value={eventTypeFilter}
                    onValueChange={setEventTypeFilter}
                    options={[
                      { value: 'all', label: t.allEventTypes },
                      ...eventTypes.map((ev) => ({
                        value: ev.id,
                        label: ev.title,
                      })),
                    ]}
                    aria-label="预约类型筛选"
                  />

                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="h-9 md:h-8 px-3 rounded-full bg-[var(--fill)] text-xs font-medium text-[var(--text-2)] whitespace-nowrap shrink-0 bk-hover-fill"
                    >
                      {t.reset}
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={exporting}
                    onClick={handleExportExcel}
                    className="h-9 md:h-8 px-3 rounded-full bg-[var(--block)] text-xs font-medium inline-flex items-center gap-1.5 text-[var(--text)] whitespace-nowrap shrink-0 bk-hover-fill disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5 text-[var(--primary-text)] shrink-0" />
                    <span>{exporting ? '导出中…' : t.exportExcel}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Bookings List: Desktop Table / Mobile Cards */}
            {!hasLoadedBookings && loadingBookings ? (
              <div className="space-y-2.5">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="rounded-2xl bg-[var(--block)] h-20 animate-pulse"
                  />
                ))}
              </div>
            ) : bookings.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] p-10 text-center space-y-2">
                <CalendarClock className="w-9 h-9 text-[var(--text-3)] mx-auto" />
                <div className="text-sm font-semibold">
                  {t.emptyBookingsTitle}
                </div>
                <p className="text-xs text-[var(--text-2)]">
                  {t.emptyBookingsDesc}
                </p>
              </div>
            ) : (
              <>
                {/* Desktop Table (>= 768px) */}
                <div className="hidden md:block rounded-2xl bg-[var(--block)] overflow-x-auto">
                  <table className="w-full min-w-[780px] text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--separator)] text-[12px] text-[var(--text-3)]">
                        <th className="py-3 px-4 font-medium whitespace-nowrap">时间 / 编号</th>
                        <th className="py-3 px-3 font-medium whitespace-nowrap">预约类型</th>
                        <th className="py-3 px-3 font-medium whitespace-nowrap">外部访客</th>
                        <th className="py-3 px-3 font-medium whitespace-nowrap">接待人</th>
                        <th className="py-3 px-3 font-medium whitespace-nowrap">状态</th>
                        <th className="py-3 px-4 font-medium text-right whitespace-nowrap">
                          操作
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--separator)] text-[13px]">
                      {bookings.map((b) => {
                        const tr = formatBookingTimeRange(
                          b.startTime,
                          b.endTime,
                          b.timezone,
                        )
                        const st = statusBadge(b.status)
                        return (
                          <tr
                            key={b.id}
                            onClick={() => openDetailDrawer(b.id)}
                            className="cursor-pointer transition-colors bk-hover-fill"
                          >
                            <td className="py-3 px-4 whitespace-nowrap">
                              <div className="font-semibold tabular-nums">
                                {tr.date} {tr.startHHmm}-{tr.endHHmm}
                              </div>
                              <div className="text-[11px] font-mono text-[var(--text-3)] mt-0.5">
                                {b.bookingCode}
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              <div className="font-medium truncate max-w-[190px]">
                                {b.eventTitle}
                              </div>
                              <div className="text-[11px] text-[var(--text-3)] inline-flex items-center gap-1 mt-0.5">
                                {meetingIcon(b.meetingType)}
                                <span>
                                  {meetingLabel(b.meetingType)} ·{' '}
                                  {b.durationMinutes}m
                                </span>
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              <div className="font-medium">{b.guestName}</div>
                              <div className="text-[11px] text-[var(--text-3)] truncate max-w-[180px]">
                                {b.guestContact}
                              </div>
                            </td>
                            <td
                              className="py-3 px-3 whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {(() => {
                                const hydrated = hydratedUsers.get(b.hostUserId)
                                const hostAvatar =
                                  hydrated?.avatar || b.hostUserAvatar
                                const hostName =
                                  (!b.hostUserName ||
                                    /^用户#\d+$/.test(b.hostUserName)) &&
                                  hydrated?.nickname
                                    ? hydrated.nickname
                                    : b.hostUserName ||
                                      hydrated?.nickname ||
                                      `用户#${b.hostUserId}`
                                return (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openUserCardSafe(b.hostUserId)
                                    }
                                    className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-0.5 rounded-full bg-[var(--fill)] text-xs font-medium text-[var(--text)] bk-hover-fill"
                                  >
                                    <UserAvatar
                                      userid={b.hostUserId}
                                      name={hostName}
                                      avatar={hostAvatar}
                                      size={18}
                                    />
                                    <span>{hostName}</span>
                                  </button>
                                )
                              })()}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${st.cls}`}
                              >
                                {st.text}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <span className="text-xs text-[var(--primary-text)] font-medium">
                                查看详情
                              </span>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Color-Block Cards (< 768px, zero horizontal overflow) */}
                <div className="md:hidden space-y-2.5">
                  {bookings.map((b) => {
                    const tr = formatBookingTimeRange(
                      b.startTime,
                      b.endTime,
                      b.timezone,
                    )
                    const st = statusBadge(b.status)
                    return (
                      <div
                        key={b.id}
                        onClick={() => openDetailDrawer(b.id)}
                        className="rounded-2xl bg-[var(--block)] p-3.5 space-y-2.5 active:opacity-80"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold truncate">
                              {b.eventTitle}
                            </div>
                            <div className="text-xs font-semibold text-[var(--primary-text)] tabular-nums mt-0.5">
                              {tr.date} {tr.startHHmm}-{tr.endHHmm}
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${st.cls}`}
                          >
                            {st.text}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-2)] pt-1 border-t border-[var(--separator)]">
                          <div className="min-w-0 truncate">
                            <span className="font-medium text-[var(--text)]">
                              {b.guestName}
                            </span>
                            <span className="mx-1.5 text-[var(--text-4)]">
                              ·
                            </span>
                            <span className="font-mono text-[11px] text-[var(--text-3)]">
                              {b.bookingCode}
                            </span>
                          </div>
                          {(() => {
                            const hydrated = hydratedUsers.get(b.hostUserId)
                            const hostAvatar =
                              hydrated?.avatar || b.hostUserAvatar
                            const hostName =
                              (!b.hostUserName ||
                                /^用户#\d+$/.test(b.hostUserName)) &&
                              hydrated?.nickname
                                ? hydrated.nickname
                                : b.hostUserName ||
                                  hydrated?.nickname ||
                                  `用户#${b.hostUserId}`
                            return (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  void openUserCardSafe(b.hostUserId)
                                }}
                                className="inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full bg-[var(--fill)] text-[11px] font-medium text-[var(--text)] shrink-0"
                              >
                                <UserAvatar
                                  userid={b.hostUserId}
                                  name={hostName}
                                  avatar={hostAvatar}
                                  size={18}
                                />
                                <span>{hostName}</span>
                              </button>
                            )
                          })()}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </div>
        )}
      </main>

      {/* Modals & Drawers (lazy-loaded on demand) */}
      {hasOpenedDetail && (
        <Suspense fallback={null}>
          <BookingDetailDrawer
            bookingId={detailBookingId}
            onClose={() => setDetailBookingId(null)}
            onChanged={() => {
              void loadBookings()
              void loadEventTypes()
            }}
          />
        </Suspense>
      )}

      {hasOpenedEditor && (
        <Suspense fallback={null}>
          <EventTypeEditorDrawer
            open={editorOpen}
            eventType={editingEvent}
            currentUser={user}
            onClose={() => setEditorOpen(false)}
            onSaved={() => {
              void loadEventTypes()
            }}
          />
        </Suspense>
      )}

      {hasOpenedShare && (
        <Suspense fallback={null}>
          <ShareEmbedModal
            open={Boolean(shareEvent)}
            eventType={shareEvent}
            onClose={() => setShareEvent(null)}
          />
        </Suspense>
      )}

      {/* Keep Globe imported cleanly for empty/public cues */}
      <span className="hidden" aria-hidden="true">
        <Globe className="w-0 h-0" />
      </span>
    </div>
  )
}
