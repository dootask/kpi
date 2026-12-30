import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { Popover as RadixPopover } from 'radix-ui'
import {
  BarChart3,
  ExternalLink,
  Globe,
  Headset,
  Inbox,
  Loader2,
  Lock,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  PriorityBadge,
  SlaBadge,
  StatusBadge,
  TruncatedTitle,
  UserChip,
} from '@/components/TicketBadges'
import { ApiError, fetchMe, fetchTickets } from '@/lib/api'
import { getAppTokenSafe, showToast } from '@/lib/dootask'
import { overlayCollisionPadding } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type {
  AnalyticsSummary,
  AuthUser,
  CannedResponse,
  FaqArticle,
  PortalSettings,
  QueueItem,
  SlaPolicy,
  Ticket,
  TicketPriority,
  TicketStatus,
  TicketView,
} from '@/lib/types'

const AnalyticsView = lazy(() =>
  import('@/components/AnalyticsView').then((m) => ({
    default: m.AnalyticsView,
  })),
)
const SettingsView = lazy(() =>
  import('@/components/SettingsView').then((m) => ({
    default: m.SettingsView,
  })),
)
const TicketDetailDrawer = lazy(() =>
  import('@/components/TicketDetailDrawer').then((m) => ({
    default: m.TicketDetailDrawer,
  })),
)
const CreateTicketModal = lazy(() =>
  import('@/components/CreateTicketModal').then((m) => ({
    default: m.CreateTicketModal,
  })),
)
const PortalShareModal = lazy(() =>
  import('@/components/PortalShareModal').then((m) => ({
    default: m.PortalShareModal,
  })),
)

function TabLoadingFallback() {
  return (
    <div className="flex py-20 items-center justify-center">
      <Loader2 className="h-6 w-6 animate-spin text-[var(--brand)]" />
    </div>
  )
}

type MainTab = 'workbench' | 'analytics' | 'settings'

function formatRelative(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60_000)
  if (diffMin < 1) return '刚刚'
  if (diffMin < 60) return `${diffMin}m`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h`
  return `${d.getMonth() + 1}-${String(d.getDate()).padStart(2, '0')}`
}

export function HelpdeskWorkbench() {
  const { t } = useLocale()

  const [booting, setBooting] = useState(true)
  const [authBlocked, setAuthBlocked] = useState(false)
  const [user, setUser] = useState<AuthUser | null>(null)
  const [queues, setQueues] = useState<Array<QueueItem>>([])
  const [slaPolicies, setSlaPolicies] = useState<Array<SlaPolicy>>([])
  const [cannedResponses, setCannedResponses] = useState<Array<CannedResponse>>(
    [],
  )
  const [faqs, setFaqs] = useState<Array<FaqArticle>>([])
  const [portalSettings, setPortalSettings] = useState<PortalSettings>({
    enabled: true,
    title: '',
    subtitle: '',
    defaultQueueId: 'q_tech',
    logoUrl: '',
  })
  const [botReady, setBotReady] = useState(false)

  const [mainTab, setMainTab] = useState<MainTab>('workbench')
  const [view, setView] = useState<TicketView>('all')
  const [statusFilter, setStatusFilter] = useState<TicketStatus | 'all'>('all')
  const [priorityFilter, setPriorityFilter] = useState<TicketPriority | 'all'>(
    'all',
  )
  const [queueFilter, setQueueFilter] = useState<string>('all')
  const [keyword, setKeyword] = useState('')
  const [filterOpen, setFilterOpen] = useState(false)

  const [tickets, setTickets] = useState<Array<Ticket>>([])
  const [hasLoadedTickets, setHasLoadedTickets] = useState(false)
  const [cachedAnalytics, setCachedAnalytics] =
    useState<AnalyticsSummary | null>(null)
  const [counts, setCounts] = useState({
    all: 0,
    mine: 0,
    unassigned: 0,
    slaRisk: 0,
    submitted: 0,
  })
  const [loadingList, setLoadingList] = useState(false)

  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null)
  const [pendingFaqId, setPendingFaqId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [portalModalOpen, setPortalModalOpen] = useState(false)

  // 按需挂载懒加载弹窗/抽屉，首次打开后保持挂载以完整保留 useAnimatedPresence 退场动画
  const [drawerMounted, setDrawerMounted] = useState(false)
  const [createMounted, setCreateMounted] = useState(false)
  const [portalModalMounted, setPortalModalMounted] = useState(false)
  if (selectedTicketId && !drawerMounted) setDrawerMounted(true)
  if (createOpen && !createMounted) setCreateMounted(true)
  if (portalModalOpen && !portalModalMounted) setPortalModalMounted(true)

  const initialLoadedKeyRef = useRef<string | null>(null)
  const deepLinkConsumedRef = useRef(false)

  // 消费机器人消息卡片与联邦搜索跳转参数（ticket_id / ticketId / faq_id / tab），并 replaceState 清理防止刷新重复触发
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      booting ||
      authBlocked ||
      !user ||
      deepLinkConsumedRef.current
    ) {
      return
    }
    const url = new URL(window.location.href)
    const tid =
      (url.searchParams.get('ticket_id') ?? url.searchParams.get('ticketId'))?.trim() ??
      ''
    const faqId =
      (url.searchParams.get('faq_id') ?? url.searchParams.get('faqId'))?.trim() ??
      ''
    const tab = url.searchParams.get('tab')?.trim() ?? ''
    if (!tid && !faqId && !tab) return
    deepLinkConsumedRef.current = true
    if (tid) {
      setMainTab('workbench')
      setSelectedTicketId(tid)
    } else if (faqId && user.isAgent) {
      setMainTab('settings')
      setPendingFaqId(faqId)
    } else if (tab === 'settings' && user.isAgent) {
      setMainTab('settings')
    } else if (tab === 'analytics' && user.isAgent) {
      setMainTab('analytics')
    } else if (tab === 'tickets' || tab === 'workbench') {
      setMainTab('workbench')
    }
    url.searchParams.delete('ticket_id')
    url.searchParams.delete('ticketId')
    url.searchParams.delete('faq_id')
    url.searchParams.delete('faqId')
    url.searchParams.delete('tab')
    window.history.replaceState({}, '', url.pathname + url.search + url.hash)
  }, [booting, authBlocked, user])

  // 消除串行瀑布：拿到 AppToken 后立即并行发起 /api/me 与首屏 /api/tickets
  useEffect(() => {
    let cancelled = false
    setBooting(true)
    ;(async () => {
      try {
        const token = await getAppTokenSafe()
        if (cancelled) return
        const [meRes, ticketsRes] = await Promise.all([
          fetchMe(token),
          fetchTickets({}, token).catch(() => null),
        ])
        if (cancelled) return
        setAuthBlocked(false)
        setUser(meRes.user)
        setQueues(meRes.queues)
        setSlaPolicies(meRes.slaPolicies)
        setCannedResponses(meRes.cannedResponses)
        setFaqs(meRes.faqs ?? [])
        setPortalSettings(meRes.portalSettings)
        setBotReady(meRes.botReady)
        const initialView: TicketView = meRes.user.isAgent
          ? 'all'
          : 'submitted'
        setView(initialView)
        if (ticketsRes) {
          setTickets(ticketsRes.items)
          setCounts(ticketsRes.counts)
          setHasLoadedTickets(true)
          initialLoadedKeyRef.current = `workbench|${initialView}|all|all|all|`
        }
      } catch (err) {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 401) {
          setAuthBlocked(true)
        } else {
          void showToast('error', (err as Error).message)
        }
      } finally {
        if (!cancelled) setBooting(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const loadTickets = useCallback(async () => {
    if (!user) return
    setLoadingList(true)
    try {
      const res = await fetchTickets({
        view,
        status: statusFilter,
        priority: priorityFilter,
        queueId: queueFilter,
        keyword,
      })
      setTickets(res.items)
      setCounts(res.counts)
      setHasLoadedTickets(true)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthBlocked(true)
      } else {
        await showToast('error', (err as Error).message)
      }
    } finally {
      setLoadingList(false)
    }
  }, [user, view, statusFilter, priorityFilter, queueFilter, keyword])

  useEffect(() => {
    if (mainTab !== 'workbench' || !user) return
    const queryKey = `${mainTab}|${view}|${statusFilter}|${priorityFilter}|${queueFilter}|${keyword}`
    if (initialLoadedKeyRef.current === queryKey) {
      initialLoadedKeyRef.current = null
      return
    }
    initialLoadedKeyRef.current = null
    void loadTickets()
  }, [
    mainTab,
    user,
    view,
    statusFilter,
    priorityFilter,
    queueFilter,
    keyword,
    loadTickets,
  ])

  const activeFilterCount =
    (statusFilter !== 'all' ? 1 : 0) +
    (priorityFilter !== 'all' ? 1 : 0) +
    (queueFilter !== 'all' ? 1 : 0)

  const resetFilters = () => {
    setStatusFilter('all')
    setPriorityFilter('all')
    setQueueFilter('all')
    setKeyword('')
  }

  const isAgent = Boolean(user?.isAgent)

  const viewTabs: Array<{ key: TicketView; label: string; count: number }> =
    isAgent
      ? [
          { key: 'all', label: t('viewAll'), count: counts.all },
          { key: 'mine', label: t('viewMine'), count: counts.mine },
          {
            key: 'unassigned',
            label: t('viewUnassigned'),
            count: counts.unassigned,
          },
          { key: 'sla_risk', label: t('viewSlaRisk'), count: counts.slaRisk },
          {
            key: 'submitted',
            label: t('viewSubmitted'),
            count: counts.submitted,
          },
        ]
      : [
          {
            key: 'submitted',
            label: t('viewSubmitted'),
            count: counts.submitted,
          },
        ]

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-transparent text-[var(--text)]">
      {/* Immersive Transparent Borderless Top Bar aligned with DooTask capsule */}
      <header className="hd-app-header bg-transparent">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-white shrink-0" style={{ backgroundColor: '#3998B8' }}>
            <Headset className="h-4 w-4" />
          </span>
          <h1 className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
            {t('appTitle')}
          </h1>
        </div>

        {/* Desktop 3-Tab Segmented Pill Rail */}
        {isAgent && (
          <nav className="hidden md:inline-flex items-center gap-0.5 ml-3 rounded-[12px] bg-black/[0.05] dark:bg-white/[0.08] p-0.5">
            <button
              type="button"
              onClick={() => setMainTab('workbench')}
              className={`inline-flex items-center justify-center gap-1.5 h-[28px] px-3 rounded-[10px] text-[13px] font-medium transition-all duration-150 whitespace-nowrap ${
                mainTab === 'workbench'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-xs font-semibold'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <Inbox className="h-3.5 w-3.5 shrink-0" />
              <span>{t('tabWorkbench')}</span>
              {counts.all > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--fill)] text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)] shrink-0">
                  <span>{counts.all}</span>
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setMainTab('analytics')}
              className={`inline-flex items-center justify-center gap-1.5 h-[28px] px-3 rounded-[10px] text-[13px] font-medium transition-all duration-150 whitespace-nowrap ${
                mainTab === 'analytics'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-xs font-semibold'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5 shrink-0" />
              <span>{t('tabAnalytics')}</span>
            </button>
            <button
              type="button"
              onClick={() => setMainTab('settings')}
              className={`inline-flex items-center justify-center gap-1.5 h-[28px] px-3 rounded-[10px] text-[13px] font-medium transition-all duration-150 whitespace-nowrap ${
                mainTab === 'settings'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-xs font-semibold'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <Settings className="h-3.5 w-3.5 shrink-0" />
              <span>{t('tabSettings')}</span>
            </button>
          </nav>
        )}

        {!authBlocked && (
          <div className="ml-auto flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPortalModalOpen(true)}
              className="inline-flex h-[var(--capsule-height,30px)] md:h-8 items-center justify-center gap-1.5 rounded-full bg-[var(--fill-button)] px-3 text-[13px] font-medium text-[var(--text)] hd-hover-fill whitespace-nowrap shrink-0"
            >
              <Globe className="h-3.5 w-3.5 text-[var(--primary-text)] shrink-0" />
              <span className="hidden sm:inline">{t('portalShare')}</span>
              <span className="sm:hidden">{t('portalShareShort')}</span>
            </button>

            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex h-[var(--capsule-height,30px)] md:h-8 items-center justify-center gap-1.5 rounded-full bg-[var(--brand)] px-3.5 text-[13px] font-medium text-white hd-hover-primary whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">{t('newTicket')}</span>
              <span className="sm:hidden">{t('newTicketShort')}</span>
            </button>
          </div>
        )}
      </header>

      {/* Mobile 3-Tab Segmented Pill Rail */}
      {isAgent && (
        <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
          <div className="flex w-full items-center gap-0.5 rounded-[12px] bg-black/[0.05] dark:bg-white/[0.08] p-0.5">
            {(
              [
                { key: 'workbench', label: t('tabWorkbench'), icon: Inbox },
                { key: 'analytics', label: t('tabAnalytics'), icon: BarChart3 },
                { key: 'settings', label: t('tabSettings'), icon: Settings },
              ] as const
            ).map((item) => {
              const Icon = item.icon
              const active = mainTab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setMainTab(item.key)}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 h-[28px] px-2 rounded-[10px] text-[13px] font-medium whitespace-nowrap transition-all duration-150 ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-xs font-semibold'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Main Scrollable Content: mobile pt-0 (12px from header/tabs), desktop md:pt-4 (16px from header) */}
      <main className="flex-1 overflow-y-auto px-4 pt-0 pb-4 md:px-6 md:pt-4">
        {booting ? (
          <div className="space-y-3.5">
            <div className="flex items-center gap-2">
              {[72, 86, 68].map((w) => (
                <div
                  key={w}
                  style={{ width: `${w}px` }}
                  className="h-8 animate-pulse rounded-full bg-[var(--block)]"
                />
              ))}
            </div>
            <div className="space-y-2.5">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-20 animate-pulse rounded-2xl bg-[var(--block)]"
                />
              ))}
            </div>
          </div>
        ) : authBlocked ? (
          <div className="mx-auto mt-12 max-w-md rounded-2xl bg-[var(--block)] p-6 text-center space-y-3">
            <div className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--fill)] text-[var(--text-2)]">
              <Lock className="h-5 w-5" />
            </div>
            <h2 className="text-base font-semibold text-[var(--text)]">
              {t('authBlockedTitle')}
            </h2>
            <p className="text-xs leading-relaxed text-[var(--text-2)]">
              {t('authBlockedDesc')}
            </p>
            <div className="pt-2">
              <a
                href="/apps/helpdesk/portal"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--brand)] px-4 text-xs font-medium text-white hd-hover-primary"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>{t('portalShare')}</span>
              </a>
            </div>
          </div>
        ) : mainTab === 'analytics' && isAgent ? (
          <Suspense fallback={<TabLoadingFallback />}>
            <AnalyticsView
              cachedAnalytics={cachedAnalytics}
              onAnalyticsLoaded={setCachedAnalytics}
            />
          </Suspense>
        ) : mainTab === 'settings' && isAgent ? (
          <Suspense fallback={<TabLoadingFallback />}>
            <SettingsView
              queues={queues}
              slaPolicies={slaPolicies}
              cannedResponses={cannedResponses}
              faqs={faqs}
              portalSettings={portalSettings}
              botReady={botReady}
              initialFaqId={pendingFaqId}
              onInitialFaqConsumed={() => setPendingFaqId(null)}
              onQueuesChange={setQueues}
              onSlaChange={setSlaPolicies}
              onCannedChange={setCannedResponses}
              onFaqsChange={setFaqs}
              onPortalChange={setPortalSettings}
            />
          </Suspense>
        ) : (
          <div className="space-y-3.5 hd-safe-bottom">
            {/* View Pills with Vertically Centered Badges */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 hd-no-scrollbar">
              {viewTabs.map((vt) => {
                const active = view === vt.key
                return (
                  <button
                    key={vt.key}
                    type="button"
                    onClick={() => setView(vt.key)}
                    className={`inline-flex h-9 md:h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-[var(--brand)] text-white'
                        : 'bg-[var(--block)] text-[var(--text-2)] hd-hover-block'
                    }`}
                  >
                    <span>{vt.label}</span>
                    <span
                      className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-semibold leading-none tabular-nums shrink-0 ${
                        active
                          ? 'bg-white/20 text-white'
                          : vt.key === 'sla_risk' && vt.count > 0
                            ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                            : 'bg-[var(--fill)] text-[var(--text-3)]'
                      }`}
                    >
                      <span>{vt.count}</span>
                    </span>
                  </button>
                )
              })}
            </div>

            {/* Search & Filters Bar (0 native <select>) */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full md:w-auto md:flex-1 md:min-w-[200px] md:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder={t('searchPlaceholder')}
                  className="hd-input with-icon md:rounded-full"
                />
              </div>

              <div className="hidden md:flex flex-wrap items-center gap-2">
                <AppSelect
                  value={statusFilter}
                  onValueChange={(v) =>
                    setStatusFilter(v as TicketStatus | 'all')
                  }
                  className="w-auto min-w-[124px]"
                  options={[
                    { value: 'all', label: t('allStatuses') },
                    { value: 'open', label: t('status_open') },
                    { value: 'in_progress', label: t('status_in_progress') },
                    {
                      value: 'pending_customer',
                      label: t('status_pending_customer'),
                    },
                    { value: 'resolved', label: t('status_resolved') },
                    { value: 'closed', label: t('status_closed') },
                  ]}
                />
                <AppSelect
                  value={priorityFilter}
                  onValueChange={(v) =>
                    setPriorityFilter(v as TicketPriority | 'all')
                  }
                  className="w-auto min-w-[124px]"
                  options={[
                    { value: 'all', label: t('allPriorities') },
                    { value: 'urgent', label: t('priority_urgent') },
                    { value: 'high', label: t('priority_high') },
                    { value: 'normal', label: t('priority_normal') },
                    { value: 'low', label: t('priority_low') },
                  ]}
                />
                <AppSelect
                  value={queueFilter}
                  onValueChange={setQueueFilter}
                  className="w-auto min-w-[136px]"
                  options={[
                    { value: 'all', label: t('allQueues') },
                    ...queues.map((q) => ({
                      value: q.id,
                      label: q.name,
                      dotColor: q.color,
                    })),
                  ]}
                />
                {(activeFilterCount > 0 || keyword.trim()) && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="h-9 md:h-8 rounded-lg px-2.5 text-xs font-medium text-[var(--primary-text)] hd-hover-fill whitespace-nowrap shrink-0"
                  >
                    {t('resetFilter')}
                  </button>
                )}
              </div>

              <div className="flex md:hidden items-center gap-2">
                <RadixPopover.Root
                  open={filterOpen}
                  onOpenChange={setFilterOpen}
                >
                  <RadixPopover.Trigger asChild>
                    <button
                      type="button"
                      className="inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] whitespace-nowrap shrink-0"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('filterBtn')}</span>
                      {activeFilterCount > 0 && (
                        <span className="inline-flex items-center justify-center min-w-[16px] h-[16px] shrink-0 rounded-full bg-[var(--brand)] px-1 text-[10px] leading-none tabular-nums text-white">
                          <span>{activeFilterCount}</span>
                        </span>
                      )}
                    </button>
                  </RadixPopover.Trigger>
                  <RadixPopover.Portal>
                    <RadixPopover.Content
                      align="start"
                      sideOffset={6}
                      collisionPadding={overlayCollisionPadding()}
                      className="z-50 w-72 space-y-3 rounded-2xl bg-[var(--overlay)] p-4 shadow-[var(--overlay-shadow)]"
                    >
                      <div className="space-y-1">
                        <span className="text-xs text-[var(--text-3)]">
                          {t('colStatus')}
                        </span>
                        <AppSelect
                          value={statusFilter}
                          onValueChange={(v) => {
                            setStatusFilter(v as TicketStatus | 'all')
                            setFilterOpen(false)
                          }}
                          className="w-full"
                          options={[
                            { value: 'all', label: t('allStatuses') },
                            { value: 'open', label: t('status_open') },
                            {
                              value: 'in_progress',
                              label: t('status_in_progress'),
                            },
                            {
                              value: 'pending_customer',
                              label: t('status_pending_customer'),
                            },
                            { value: 'resolved', label: t('status_resolved') },
                            { value: 'closed', label: t('status_closed') },
                          ]}
                        />
                      </div>
                      <div className="space-y-1">
                        <span className="text-xs text-[var(--text-3)]">
                          {t('colPriority')}
                        </span>
                        <AppSelect
                          value={priorityFilter}
                          onValueChange={(v) => {
                            setPriorityFilter(v as TicketPriority | 'all')
                            setFilterOpen(false)
                          }}
                          className="w-full"
                          options={[
                            { value: 'all', label: t('allPriorities') },
                            { value: 'urgent', label: t('priority_urgent') },
                            { value: 'high', label: t('priority_high') },
                            { value: 'normal', label: t('priority_normal') },
                            { value: 'low', label: t('priority_low') },
                          ]}
                        />
                      </div>
                      <div className="space-y-1">
                        <span className="text-xs text-[var(--text-3)]">
                          {t('colQueue')}
                        </span>
                        <AppSelect
                          value={queueFilter}
                          onValueChange={(v) => {
                            setQueueFilter(v)
                            setFilterOpen(false)
                          }}
                          className="w-full"
                          options={[
                            { value: 'all', label: t('allQueues') },
                            ...queues.map((q) => ({
                              value: q.id,
                              label: q.name,
                              dotColor: q.color,
                            })),
                          ]}
                        />
                      </div>
                      {activeFilterCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            resetFilters()
                            setFilterOpen(false)
                          }}
                          className="w-full h-10 rounded-lg bg-[var(--fill-button)] text-sm font-medium text-[var(--text)]"
                        >
                          {t('resetFilter')}
                        </button>
                      )}
                    </RadixPopover.Content>
                  </RadixPopover.Portal>
                </RadixPopover.Root>
                {(activeFilterCount > 0 || keyword.trim()) && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="h-10 rounded-[10px] px-2.5 text-xs font-medium text-[var(--primary-text)] hd-hover-fill whitespace-nowrap shrink-0"
                  >
                    {t('resetFilter')}
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => void loadTickets()}
                disabled={loadingList}
                title="Refresh"
                className="ml-auto inline-flex h-10 w-10 md:h-8 md:w-8 pointer-coarse:h-10 pointer-coarse:w-10 items-center justify-center rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-[var(--block)] text-[var(--text-2)] hd-hover-block shrink-0"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`}
                />
              </button>
            </div>

            {/* SWR Ticket List: skeleton ONLY before initial load, zero flicker on tab/filter switch */}
            {!hasLoadedTickets && loadingList ? (
              <div className="space-y-2">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-16 animate-pulse rounded-2xl bg-[var(--block)]"
                  />
                ))}
              </div>
            ) : tickets.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] py-16 text-center">
                <Inbox className="mb-3 h-10 w-10 text-[var(--text-4)]" />
                <p className="text-sm font-medium text-[var(--text)]">
                  {t('emptyTickets')}
                </p>
                <p className="mt-1 text-xs text-[var(--text-3)]">
                  {t('emptyTicketsHint')}
                </p>
              </div>
            ) : (
              <>
                {/* Wide-screen Table (>= 768px) */}
                <div className="hidden md:block overflow-x-auto rounded-2xl bg-[var(--block)]">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-[var(--separator)] text-[11px] font-medium text-[var(--text-3)]">
                        <th className="py-3 pl-4 pr-3 whitespace-nowrap">{t('colTicket')}</th>
                        <th className="px-3 py-3 whitespace-nowrap">{t('colStatus')}</th>
                        <th className="px-3 py-3 whitespace-nowrap">{t('colPriority')}</th>
                        <th className="px-3 py-3 whitespace-nowrap">{t('colQueue')}</th>
                        <th className="px-3 py-3 whitespace-nowrap">{t('colAssignee')}</th>
                        <th className="px-3 py-3 whitespace-nowrap">{t('colSla')}</th>
                        <th className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                          {t('colUpdated')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--separator)]">
                      {tickets.map((tk) => (
                        <tr
                          key={tk.id}
                          onClick={() => setSelectedTicketId(tk.id)}
                          className="cursor-pointer transition-colors hd-hover-block"
                        >
                          <td className="max-w-[320px] py-3 pl-4 pr-3">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-semibold text-[var(--text-2)] shrink-0">
                                {tk.ticketNo}
                              </span>
                              <TruncatedTitle
                                title={tk.title}
                                className="text-sm font-medium text-[var(--text)]"
                              />
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--text-3)]">
                              <span>{tk.requesterName}</span>
                              <span>
                                {tk.source === 'portal'
                                  ? t('sourcePortal')
                                  : t('sourceInternal')}
                              </span>
                              {tk.commentCount > 0 && (
                                <span className="inline-flex items-center gap-0.5">
                                  <MessageSquare className="h-3 w-3" />{' '}
                                  {tk.commentCount}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <StatusBadge status={tk.status} />
                          </td>
                          <td className="px-3 py-3">
                            <PriorityBadge priority={tk.priority} />
                          </td>
                          <td className="px-3 py-3">
                            <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-2)] whitespace-nowrap">
                              <span
                                className="h-2 w-2 rounded-full shrink-0"
                                style={{ backgroundColor: tk.queueColor }}
                              />
                              {tk.queueName}
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            {tk.assigneeId ? (
                              <UserChip
                                userid={tk.assigneeId}
                                name={tk.assigneeName}
                                avatar={tk.assigneeAvatar}
                              />
                            ) : (
                              <span className="text-xs text-[var(--text-3)]">
                                {t('unassigned')}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <SlaBadge sla={tk.slaStatus} />
                          </td>
                          <td className="py-3 pl-3 pr-4 text-right text-xs text-[var(--text-3)] whitespace-nowrap">
                            {formatRelative(tk.updatedAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Narrow-screen Color-Block Cards (< 768px, 390x844 zero overflow) */}
                <div className="grid grid-cols-1 gap-2.5 md:hidden">
                  {tickets.map((tk) => (
                    <div
                      key={tk.id}
                      onClick={() => setSelectedTicketId(tk.id)}
                      className="rounded-2xl bg-[var(--block)] p-3.5 space-y-2.5 active:bg-[var(--block-hover)]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-semibold text-[var(--text-2)]">
                              {tk.ticketNo}
                            </span>
                            <PriorityBadge priority={tk.priority} />
                            <StatusBadge status={tk.status} />
                          </div>
                          <TruncatedTitle
                            title={tk.title}
                            className="text-sm font-semibold text-[var(--text)]"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--text-2)] min-w-0">
                          <span className="inline-flex items-center gap-1 shrink-0">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: tk.queueColor }}
                            />
                            {tk.queueName}
                          </span>
                          {tk.assigneeId ? (
                            <UserChip
                              userid={tk.assigneeId}
                              name={tk.assigneeName}
                              avatar={tk.assigneeAvatar}
                            />
                          ) : (
                            <span className="text-[var(--text-3)]">
                              {t('unassigned')}
                            </span>
                          )}
                        </div>
                        <SlaBadge sla={tk.slaStatus} />
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </main>

      {drawerMounted && (
        <Suspense fallback={null}>
          <TicketDetailDrawer
            ticketId={selectedTicketId}
            user={user}
            queues={queues}
            cannedResponses={cannedResponses}
            faqs={faqs}
            onClose={() => setSelectedTicketId(null)}
            onSelectTicket={(tid) => setSelectedTicketId(tid)}
            onChanged={(updated) => {
              setTickets((prev) =>
                prev.map((item) => (item.id === updated.id ? updated : item)),
              )
              void loadTickets()
            }}
            onDeleted={(deletedId) => {
              setTickets((prev) => prev.filter((item) => item.id !== deletedId))
              void loadTickets()
            }}
            onFaqUsed={(faqId) => {
              setFaqs((prev) =>
                prev.map((f) =>
                  f.id === faqId ? { ...f, usageCount: f.usageCount + 1 } : f,
                ),
              )
            }}
          />
        </Suspense>
      )}

      {createMounted && (
        <Suspense fallback={null}>
          <CreateTicketModal
            open={createOpen}
            queues={queues}
            onClose={() => setCreateOpen(false)}
            onCreated={(created) => {
              void loadTickets()
              setSelectedTicketId(created.id)
            }}
          />
        </Suspense>
      )}

      {portalModalMounted && (
        <Suspense fallback={null}>
          <PortalShareModal
            open={portalModalOpen}
            portalSettings={portalSettings}
            queues={queues}
            isAgent={isAgent}
            onClose={() => setPortalModalOpen(false)}
            onUpdated={setPortalSettings}
          />
        </Suspense>
      )}
    </div>
  )
}
