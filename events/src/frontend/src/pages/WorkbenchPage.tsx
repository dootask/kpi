import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Award,
  Calendar,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  MapPin,
  Plus,
  QrCode,
  RotateCcw,
  ScanLine,
  Search,
  Share2,
  Star,
  Ticket,
  Users,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { CheckinDesk } from '@/components/CheckinDesk'
import {
  EventStatusBadge,
  EventTypeBadge,
  RegStatusBadge,
  VisibilityBadge,
} from '@/components/EventBadges'
import { EventDetailDrawer } from '@/components/EventDetailDrawer'
import { EventFormDrawer } from '@/components/EventFormDrawer'
import { ShareEventModal } from '@/components/ShareEventModal'
import { TicketModal } from '@/components/TicketModal'
import { UserAvatar } from '@/components/UserAvatar'
import {
  cancelMyRegistration,
  fetchEvents,
  fetchMe,
  fetchMyRegistrations,
  registerInternal,
} from '@/lib/api'
import {
  confirmAction,
  showToast,
  useResolvedUsers,
} from '@/lib/dootask'
import { buildCertificateUrl } from '@/lib/embed'
import { useLocale } from '@/lib/i18n'
import type {
  AuthUser,
  EventRecord,
  GlobalKpi,
  RegistrationRecord,
} from '@/lib/types'
import { formatEventTimeRange } from '@/lib/utils'

type MainTab = 'events' | 'checkin' | 'my'

export function WorkbenchPage() {
  const { t, locale } = useLocale()
  const [activeTab, setActiveTab] = useState<MainTab>('events')
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null)
  const [events, setEvents] = useState<Array<EventRecord>>([])
  const [kpi, setKpi] = useState<GlobalKpi>({
    totalEvents: 0,
    activeEvents: 0,
    totalRegistrations: 0,
    waitlistedCount: 0,
    checkedInCount: 0,
    avgCheckinRate: 0,
  })
  const [myItems, setMyItems] = useState<
    Array<{ registration: RegistrationRecord; event: EventRecord }>
  >([])
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loadError, setLoadError] = useState('')

  // Filters
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [visFilter, setVisFilter] = useState('all')

  // Active drawers & modals
  const [formOpen, setFormOpen] = useState(false)
  const [editingEvent, setEditingEvent] = useState<EventRecord | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailEventId, setDetailEventId] = useState<string | null>(null)
  const [highlightSessionId, setHighlightSessionId] = useState<string | null>(
    null,
  )
  const [highlightRegId, setHighlightRegId] = useState<string | null>(null)
  const deepLinkAppliedRef = useRef(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [shareEvent, setShareEvent] = useState<EventRecord | null>(null)
  const [ticketOpen, setTicketOpen] = useState(false)
  const [ticketData, setTicketData] = useState<{
    registration: RegistrationRecord
    event: EventRecord
  } | null>(null)
  const [checkinEventId, setCheckinEventId] = useState('')
  const [busyEventId, setBusyEventId] = useState<string | null>(null)

  const loadAll = useCallback(async () => {
    try {
      setLoadError('')
      const [meRes, evRes, myRes] = await Promise.all([
        fetchMe(),
        fetchEvents(),
        fetchMyRegistrations(),
      ])
      setCurrentUser(meRes.user)
      setEvents(evRes.events)
      setKpi(evRes.kpi)
      setMyItems(myRes.items)
      setHasLoaded(true)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : '加载失败')
      setHasLoaded(true)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  // Handle deep-link URL query parameters on initial load (e.g. from federated search or reminder links)
  useEffect(() => {
    if (deepLinkAppliedRef.current || typeof window === 'undefined') return
    deepLinkAppliedRef.current = true
    const params = new URLSearchParams(window.location.search)
    const rawTab = (params.get('tab') ?? '').trim().toLowerCase()
    const rawEventId = (
      params.get('event_id') ??
      params.get('eventId') ??
      ''
    ).trim()
    const rawSessionId = (
      params.get('session_id') ??
      params.get('sessionId') ??
      ''
    ).trim()
    const rawRegId = (
      params.get('reg_id') ??
      params.get('regId') ??
      ''
    ).trim()

    if (rawTab === 'events' || rawTab === 'checkin' || rawTab === 'my') {
      setActiveTab(rawTab)
    }
    if (rawEventId) {
      if (rawTab === 'checkin') {
        setCheckinEventId(rawEventId)
      } else {
        setDetailEventId(rawEventId)
        setHighlightSessionId(rawSessionId || null)
        setHighlightRegId(rawRegId || null)
        setDetailOpen(true)
      }
    }
  }, [])

  // Resolve all organizer profiles from host
  const organizerIds = useMemo(
    () => events.map((e) => e.organizerUserid).filter((id) => id > 0),
    [events],
  )
  const userOf = useResolvedUsers(organizerIds)

  const hasFilters =
    search.trim() !== '' ||
    typeFilter !== 'all' ||
    statusFilter !== 'all' ||
    visFilter !== 'all'

  const filteredEvents = useMemo(() => {
    const kw = search.trim().toLowerCase()
    return events.filter((ev) => {
      if (typeFilter !== 'all' && ev.eventType !== typeFilter) return false
      if (statusFilter !== 'all' && ev.status !== statusFilter) return false
      if (visFilter !== 'all' && ev.visibility !== visFilter) return false
      if (kw) {
        const hay =
          `${ev.title} ${ev.description} ${ev.location} ${ev.organizerName} ${ev.slug}`.toLowerCase()
        if (!hay.includes(kw)) return false
      }
      return true
    })
  }, [events, search, typeFilter, statusFilter, visFilter])

  function openCreateDrawer() {
    setEditingEvent(null)
    setFormOpen(true)
  }

  function openEditDrawer(ev: EventRecord) {
    setEditingEvent(ev)
    setFormOpen(true)
  }

  function openDetail(ev: EventRecord) {
    setDetailEventId(ev.id)
    setHighlightSessionId(null)
    setHighlightRegId(null)
    setDetailOpen(true)
  }

  function openShare(ev: EventRecord) {
    setShareEvent(ev)
    setShareOpen(true)
  }

  function openCheckinFor(ev: EventRecord) {
    setCheckinEventId(ev.id)
    setActiveTab('checkin')
  }

  function openTicket(registration: RegistrationRecord, event: EventRecord) {
    setTicketData({ registration, event })
    setTicketOpen(true)
  }

  async function handleQuickEnroll(ev: EventRecord) {
    // If the event has ticket tiers, sessions, or required custom fields, open detail drawer cleanly
    if (
      ev.customFields.some((f) => f.required) ||
      (ev.ticketTypes && ev.ticketTypes.length > 0) ||
      (ev.sessions && ev.sessions.length > 0)
    ) {
      openDetail(ev)
      return
    }
    setBusyEventId(ev.id)
    try {
      const res = await registerInternal(ev.id, {
        name: currentUser?.nickname,
        email: currentUser?.email,
      })
      const st = res.registration.status
      void showToast(
        'success',
        st === 'waitlisted'
          ? t('waitlistRank', { n: res.registration.waitlistPosition })
          : st === 'pending'
            ? t('pendingConfirmTitle')
            : locale === 'zh'
              ? '一键报名成功，电子门票已发放'
              : 'Registered! E-ticket issued',
      )
      await loadAll()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '报名失败')
    } finally {
      setBusyEventId(null)
    }
  }

  async function handleCancelMy(ev: EventRecord) {
    const ok = await confirmAction({
      title: t('ticketSelfCancelConfirmTitle'),
      content: t('ticketSelfCancelConfirmDesc'),
      okType: 'danger',
    })
    if (!ok) return
    setBusyEventId(ev.id)
    try {
      const res = await cancelMyRegistration(ev.id)
      void showToast(
        'success',
        res.promotedCount > 0
          ? t('promotedNotice', { n: res.promotedCount })
          : locale === 'zh'
            ? '已取消报名'
            : 'Registration cancelled',
      )
      await loadAll()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '取消失败')
    } finally {
      setBusyEventId(null)
    }
  }

  const tabs: Array<{ key: MainTab; label: string; count?: number }> = [
    { key: 'events', label: t('tabEvents'), count: events.length },
    { key: 'checkin', label: t('tabCheckin') },
    {
      key: 'my',
      label: t('tabMyTickets'),
      count: myItems.filter((x) => x.registration.status !== 'cancelled').length,
    },
  ]

  return (
    <div className="flex min-h-[100dvh] flex-col bg-transparent text-[var(--text)]">
      {/* 透明顶栏：与宿主胶囊垂直同中线对齐 */}
      <header className="ev-header shrink-0">
        <div className="flex h-[var(--capsule-height,30px)] min-w-0 items-center gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {/* 纯平实色 28×28 应用图标 */}
            <div
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-white"
              style={{ backgroundColor: '#5E9E48' }}
              aria-hidden="true"
            >
              <CalendarCheck2 className="h-4 w-4" />
            </div>
            <h1 className="truncate text-[15px] font-semibold leading-none tracking-[-0.01em] text-[var(--text)]">
              {t('appTitle')}
            </h1>
          </div>

          {/* 桌面分段 Tabs：外轨 rounded-[12px] p-0.5 + 内部 rounded-[10px] h-[28px] */}
          <nav
            aria-label="Primary"
            className="hidden h-8 items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
          >
            {tabs.map((tab) => {
              const active = activeTab === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium leading-none transition-colors select-none whitespace-nowrap ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={
                    active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                  }
                >
                  <span>{tab.label}</span>
                  {typeof tab.count === 'number' && tab.count > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                      <span>{tab.count}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        <div className="flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={openCreateDrawer}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium leading-none text-white transition-colors select-none whitespace-nowrap ev-hover-primary"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">{t('createEvent')}</span>
            <span className="sm:hidden">{t('createEventShort')}</span>
          </button>
        </div>
      </header>

      {/* 移动端独立一级 Tab 条 */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="inline-flex w-full rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map((tab) => {
            const active = activeTab === tab.key
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2 text-xs font-medium leading-none transition-colors select-none whitespace-nowrap ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={
                  active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                }
              >
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && tab.count > 0 && (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                    <span>{tab.count}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* 主内容区：全宽流式铺开，桌面首内容顶距严格 16px，移动 pt-0 */}
      <main className="min-h-0 flex-1 px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {loadError && !events.length && (
          <div className="mb-4 rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-xs text-[var(--danger-text)]">
            {loadError}
          </div>
        )}

        {activeTab === 'events' && (
          <div className="space-y-4">
            {/* 4 个 KPI 看板卡 */}
            <section
              data-slot="kpi-grid"
              className="grid grid-cols-2 gap-3 lg:grid-cols-4"
            >
              {[
                {
                  label: t('kpiActiveEvents'),
                  value: String(kpi.activeEvents),
                  icon: Calendar,
                  tone: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
                },
                {
                  label: t('kpiTotalRegs'),
                  value: String(kpi.totalRegistrations),
                  icon: Users,
                  tone: 'bg-[var(--info-soft)] text-[var(--info-text)]',
                },
                {
                  label: t('kpiWaitlisted'),
                  value: String(kpi.waitlistedCount),
                  icon: Clock,
                  tone: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
                },
                {
                  label: t('kpiAvgCheckin'),
                  value: `${kpi.avgCheckinRate}%`,
                  icon: CheckCircle2,
                  tone: 'bg-[var(--cyan-soft)] text-[var(--cyan-text)]',
                },
              ].map((card) => {
                const Icon = card.icon
                return (
                  <div
                    key={card.label}
                    className="ev-card-hover flex items-center justify-between gap-3 rounded-2xl bg-[var(--block)] p-4"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs text-[var(--text-3)]">
                        {card.label}
                      </div>
                      <div className="mt-1.5 text-2xl font-semibold leading-none tabular-nums text-[var(--text)]">
                        {card.value}
                      </div>
                    </div>
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${card.tone}`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                  </div>
                )
              })}
            </section>

            {/* 筛选与搜索工具栏 */}
            <section className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
              <div className="relative w-full md:max-w-xs">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('searchEventsPlaceholder')}
                  className="ev-input ev-input-surface pl-9"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <AppSelect
                  variant="pill"
                  value={typeFilter}
                  onValueChange={setTypeFilter}
                  options={[
                    { value: 'all', label: t('allTypes') },
                    { value: 'salon', label: t('type_salon') },
                    { value: 'team_building', label: t('type_team_building') },
                    { value: 'training', label: t('type_training') },
                    { value: 'launch', label: t('type_launch') },
                    { value: 'seminar', label: t('type_seminar') },
                  ]}
                />
                <AppSelect
                  variant="pill"
                  value={statusFilter}
                  onValueChange={setStatusFilter}
                  options={[
                    { value: 'all', label: t('allStatuses') },
                    { value: 'ongoing', label: t('status_ongoing') },
                    { value: 'published', label: t('status_published') },
                    { value: 'draft', label: t('status_draft') },
                    { value: 'ended', label: t('status_ended') },
                    { value: 'cancelled', label: t('status_cancelled') },
                  ]}
                />
                <AppSelect
                  variant="pill"
                  value={visFilter}
                  onValueChange={setVisFilter}
                  options={[
                    { value: 'all', label: t('allVisibilities') },
                    { value: 'both', label: t('vis_both') },
                    { value: 'public', label: t('vis_public') },
                    { value: 'internal', label: t('vis_internal') },
                  ]}
                />
                {hasFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('')
                      setTypeFilter('all')
                      setStatusFilter('all')
                      setVisFilter('all')
                    }}
                    className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors ev-hover-fill hover:text-[var(--text)]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{t('resetFilters')}</span>
                  </button>
                )}
              </div>
            </section>

            {/* 活动卡片网格 */}
            {!hasLoaded ? (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-64 animate-pulse rounded-2xl bg-[var(--block)]"
                  />
                ))}
              </div>
            ) : filteredEvents.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-16 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
                  <CalendarCheck2 className="h-6 w-6" />
                </div>
                <h3 className="mt-3 text-sm font-semibold text-[var(--text)]">
                  {t('noEventsTitle')}
                </h3>
                <p className="mt-1 max-w-sm text-xs text-[var(--text-3)]">
                  {t('noEventsDesc')}
                </p>
                <button
                  type="button"
                  onClick={openCreateDrawer}
                  className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors ev-hover-primary"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('createEvent')}</span>
                </button>
              </div>
            ) : (
              <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {filteredEvents.map((ev) => {
                  const st = ev.stats
                  const approved = st?.approved ?? 0
                  const waitlisted = st?.waitlisted ?? 0
                  const checkedIn = st?.checkedIn ?? 0
                  const activeTts = (ev.ticketTypes ?? []).filter(
                    (tt) => tt.isActive,
                  )
                  const effectiveCap =
                    activeTts.length > 0
                      ? activeTts.some((tt) => tt.capacity <= 0)
                        ? 0
                        : activeTts.reduce((acc, tt) => acc + tt.capacity, 0)
                      : ev.capacity
                  const pct =
                    effectiveCap > 0
                      ? Math.min(100, Math.round((approved / effectiveCap) * 100))
                      : 0
                  const isFull =
                    effectiveCap > 0 && (st?.remainingSpots ?? 0) <= 0
                  const isClosed =
                    ev.status === 'ended' || ev.status === 'cancelled'
                  const myReg = ev.myRegistration
                  const resolvedOrg =
                    ev.organizerUserid > 0 ? userOf(ev.organizerUserid) : null
                  const orgName =
                    resolvedOrg && !resolvedOrg.nickname.startsWith('#')
                      ? resolvedOrg.nickname
                      : ev.organizerName || '—'
                  const orgAvatar =
                    resolvedOrg?.avatar || ev.organizerAvatar || ''

                  return (
                    <article
                      key={ev.id}
                      onClick={() => openDetail(ev)}
                      className="ev-card-hover ev-preview-card flex cursor-pointer flex-col overflow-hidden rounded-2xl bg-[var(--block)]"
                    >
                      {/* 纯色或海报顶条 */}
                      <div
                        className="relative flex h-24 shrink-0 flex-col justify-between p-4 text-white"
                        style={
                          ev.coverImage
                            ? {
                                backgroundImage: `linear-gradient(to bottom, rgba(0,0,0,0.28), rgba(0,0,0,0.58)), url(${ev.coverImage})`,
                                backgroundSize: 'cover',
                                backgroundPosition: 'center',
                              }
                            : { backgroundColor: ev.coverColor || '#347D1A' }
                        }
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex h-5 items-center rounded-full bg-white/20 px-2.5 text-[11px] font-medium backdrop-blur-[2px]">
                            {t(`type_${ev.eventType}`)}
                          </span>
                          <span className="inline-flex h-5 items-center rounded-full bg-black/25 px-2.5 text-[11px] font-medium">
                            {t(`status_${ev.status}`)}
                          </span>
                        </div>
                        <h3 className="line-clamp-1 text-[15px] font-semibold leading-snug">
                          {ev.title}
                        </h3>
                      </div>

                      {/* 卡片主体 */}
                      <div className="flex flex-1 flex-col justify-between gap-3.5 p-4">
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <EventStatusBadge status={ev.status} />
                            <VisibilityBadge visibility={ev.visibility} />
                            {ev.ticketTypes && ev.ticketTypes.length > 0 && (
                              <span className="inline-flex h-5 items-center rounded-full bg-[var(--fill)] px-2 text-[11px] font-medium text-[var(--text-2)]">
                                {ev.ticketTypes.length}{' '}
                                {locale === 'zh' ? '票种' : 'tiers'}
                              </span>
                            )}
                            {ev.feedbackSummary &&
                              ev.feedbackSummary.count > 0 && (
                                <span className="inline-flex h-5 items-center gap-0.5 rounded-full bg-[var(--warning-soft)] px-2 text-[11px] font-medium tabular-nums text-[var(--warning-text)]">
                                  <Star className="h-3 w-3 fill-current" />
                                  <span>
                                    {ev.feedbackSummary.averageRating.toFixed(
                                      1,
                                    )}
                                  </span>
                                </span>
                              )}
                            {waitlisted > 0 && (
                              <span className="inline-flex h-5 items-center rounded-full bg-[var(--warning-soft)] px-2 text-[11px] font-medium text-[var(--warning-text)]">
                                {t('waitlistCountBadge', { n: waitlisted })}
                              </span>
                            )}
                          </div>

                          <div className="space-y-1.5 text-xs text-[var(--text-2)]">
                            <div className="flex items-center gap-2">
                              <Calendar className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                              <span className="truncate tabular-nums">
                                {formatEventTimeRange(
                                  ev.startTime,
                                  ev.endTime,
                                  locale,
                                )}
                              </span>
                            </div>
                            {ev.location && (
                              <div className="flex items-center gap-2">
                                <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                                <span className="truncate">{ev.location}</span>
                              </div>
                            )}
                          </div>

                          {/* 名额与签到进度条 */}
                          <div className="space-y-1.5 pt-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-[var(--text-2)] tabular-nums">
                                {effectiveCap > 0
                                  ? `${approved} / ${effectiveCap}`
                                  : `${approved} · ${t('unlimited')}`}
                                {checkedIn > 0
                                  ? ` (${t('checkinCheckedIn')} ${checkedIn})`
                                  : ''}
                              </span>
                              <span
                                className={`font-medium ${
                                  isFull
                                    ? 'text-[var(--warning-text)]'
                                    : 'text-[var(--primary-text)]'
                                }`}
                              >
                                {effectiveCap <= 0
                                  ? t('unlimited')
                                  : isFull
                                    ? ev.enableWaitlist
                                      ? t('seatsFullWaitlist')
                                      : t('seatsFull')
                                    : t('seatsRemaining', {
                                        n: st?.remainingSpots ?? 0,
                                      })}
                              </span>
                            </div>
                            {effectiveCap > 0 && (
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                                <div
                                  className="h-full rounded-full transition-[width] duration-300"
                                  style={{
                                    width: `${pct}%`,
                                    backgroundColor: isFull
                                      ? 'var(--warning)'
                                      : 'var(--brand)',
                                  }}
                                />
                              </div>
                            )}
                          </div>
                        </div>

                        {/* 底栏：组织者 + 快捷操作 */}
                        <div
                          className="flex items-center justify-between gap-2 border-t border-[var(--separator)] pt-3"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            <UserAvatar
                              name={orgName}
                              avatar={orgAvatar}
                              userid={ev.organizerUserid}
                              size="picker"
                              clickable
                            />
                            <span className="truncate text-xs text-[var(--text-2)]">
                              {orgName}
                            </span>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openShare(ev)}
                              title={t('shareEvent')}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors ev-hover-fill hover:text-[var(--text)]"
                            >
                              <Share2 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openCheckinFor(ev)}
                              title={t('checkinDesk')}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors ev-hover-fill hover:text-[var(--text)]"
                            >
                              <ScanLine className="h-3.5 w-3.5" />
                            </button>

                            {myReg ? (
                              myReg.status === 'approved' &&
                              myReg.ticketCode ? (
                                <button
                                  type="button"
                                  onClick={() => openTicket(myReg, ev)}
                                  className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
                                >
                                  <QrCode className="h-3 w-3" />
                                  <span>{t('viewTicket')}</span>
                                </button>
                              ) : (
                                <RegStatusBadge
                                  status={myReg.status}
                                  waitlistPosition={myReg.waitlistPosition}
                                />
                              )
                            ) : !isClosed ? (
                              <button
                                type="button"
                                disabled={busyEventId === ev.id}
                                onClick={() => void handleQuickEnroll(ev)}
                                className="inline-flex h-7 items-center rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors ev-hover-primary disabled:opacity-60"
                              >
                                {isFull && ev.enableWaitlist
                                  ? t('joinWaitlist')
                                  : t('oneClickEnroll')}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openDetail(ev)}
                                className="inline-flex h-7 items-center rounded-full bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] transition-colors ev-hover-fill"
                              >
                                {t('manageEvent')}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </section>
            )}
          </div>
        )}

        {activeTab === 'checkin' && (
          <CheckinDesk
            events={events}
            selectedEventId={checkinEventId}
            onSelectEventId={setCheckinEventId}
            onOpenTicket={openTicket}
            onMutated={() => void loadAll()}
          />
        )}

        {activeTab === 'my' && (
          <div className="space-y-3">
            {myItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-16 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
                  <Ticket className="h-6 w-6" />
                </div>
                <h3 className="mt-3 text-sm font-semibold text-[var(--text)]">
                  {t('myTicketsEmptyTitle')}
                </h3>
                <p className="mt-1 max-w-sm text-xs text-[var(--text-3)]">
                  {t('myTicketsEmptyDesc')}
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('events')}
                  className="mt-4 inline-flex h-8 items-center rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors ev-hover-primary"
                >
                  {t('tabEvents')}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {myItems.map(({ registration: reg, event: ev }) => (
                  <div
                    key={reg.id}
                    className="ev-card-hover flex flex-col justify-between gap-3 rounded-2xl bg-[var(--block)] p-4"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <EventTypeBadge eventType={ev.eventType} />
                          <RegStatusBadge
                            status={reg.status}
                            waitlistPosition={reg.waitlistPosition}
                          />
                          {reg.checkedIn && (
                            <span className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)]">
                              <CheckCircle2 className="h-3 w-3" />
                              {t('checkedInBadge')}
                            </span>
                          )}
                        </div>
                        {reg.ticketCode && (
                          <span className="font-mono text-xs font-semibold text-[var(--text-2)]">
                            {reg.ticketCode}
                          </span>
                        )}
                      </div>

                      <h3 className="text-[15px] font-semibold text-[var(--text)]">
                        {ev.title}
                      </h3>

                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-2)]">
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5 text-[var(--text-3)]" />
                          {formatEventTimeRange(ev.startTime, ev.endTime, locale)}
                        </span>
                        {ev.location && (
                          <span className="inline-flex items-center gap-1.5">
                            <MapPin className="h-3.5 w-3.5 text-[var(--text-3)]" />
                            {ev.location}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 border-t border-[var(--separator)] pt-3">
                      {reg.checkedIn &&
                        ev.enableCertificate &&
                        reg.ticketCode && (
                          <a
                            href={buildCertificateUrl(
                              typeof window !== 'undefined'
                                ? window.location.origin
                                : '',
                              reg.ticketCode,
                            )}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
                          >
                            <Award className="h-3.5 w-3.5" />
                            <span>{t('viewCertificate')}</span>
                          </a>
                        )}
                      {reg.status === 'approved' && reg.ticketCode && (
                        <button
                          type="button"
                          onClick={() => openTicket(reg, ev)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors ev-hover-primary"
                        >
                          <QrCode className="h-3.5 w-3.5" />
                          <span>{t('viewTicket')}</span>
                        </button>
                      )}
                      {(reg.status === 'approved' ||
                        reg.status === 'waitlisted' ||
                        reg.status === 'pending') && (
                        <button
                          type="button"
                          disabled={busyEventId === ev.id}
                          onClick={() => void handleCancelMy(ev)}
                          className="inline-flex h-8 items-center rounded-full bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                        >
                          {t('cancelEnroll')}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* 右侧抽屉与居中弹窗 */}
      <EventFormDrawer
        open={formOpen}
        onOpenChange={setFormOpen}
        editingEvent={editingEvent}
        currentUser={currentUser}
        onSaved={(_saved, promotedCount) => {
          void showToast(
            'success',
            promotedCount > 0
              ? t('promotedNotice', { n: promotedCount })
              : editingEvent
                ? locale === 'zh'
                  ? '活动已更新'
                  : 'Event updated'
                : locale === 'zh'
                  ? '活动创建成功'
                  : 'Event created',
          )
          void loadAll()
        }}
      />

      <EventDetailDrawer
        open={detailOpen}
        onOpenChange={(nextOpen) => {
          setDetailOpen(nextOpen)
          if (!nextOpen) {
            setHighlightSessionId(null)
            setHighlightRegId(null)
          }
        }}
        eventId={detailEventId}
        highlightSessionId={highlightSessionId}
        highlightRegId={highlightRegId}
        currentUser={currentUser}
        onEdit={(ev) => {
          setDetailOpen(false)
          openEditDrawer(ev)
        }}
        onShare={openShare}
        onOpenCheckin={openCheckinFor}
        onOpenTicket={openTicket}
        onMutated={() => void loadAll()}
      />

      <ShareEventModal
        open={shareOpen}
        onOpenChange={setShareOpen}
        event={shareEvent}
      />

      <TicketModal
        open={ticketOpen}
        onOpenChange={setTicketOpen}
        data={ticketData}
      />
    </div>
  )
}
