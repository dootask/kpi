import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  BarChart3,
  BellRing,
  Calendar as CalendarIcon,
  Columns3,
  Filter,
  Flag,
  List as ListIcon,
  Plus,
  Search,
  Share2,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { Popover as RadixPopover } from 'radix-ui'
import { AnalyticsView } from '@/components/AnalyticsView'
import { AppSelect } from '@/components/AppSelect'
import { CalendarView } from '@/components/CalendarView'
import { CampaignManagerDrawer } from '@/components/CampaignManagerDrawer'
import {
  ChannelManagerDrawer,
  type SettingsDrawerTab,
} from '@/components/ChannelManagerDrawer'
import { CountBadge } from '@/components/ContentBadges'
import { ContentDrawer } from '@/components/ContentDrawer'
import { ContentListView } from '@/components/ContentListView'
import { KanbanView } from '@/components/KanbanView'
import { ShareScheduleModal } from '@/components/ShareScheduleModal'
import {
  downloadAnalyticsCsv,
  fetchAnalytics,
  fetchContents,
  fetchMe,
  remindContent,
  rescheduleContent,
  scanOverdue,
  transitionContent,
} from '@/lib/api'
import { seedUserProfiles, showToast, useHost } from '@/lib/dootask'
import { overlayCollisionPadding } from '@/lib/host-layout'
import { useLocale, type DictKey } from '@/lib/i18n'
import type {
  AnalyticsData,
  AnalyticsRange,
  CampaignRecord,
  ChannelRecord,
  ContentRecord,
  ContentStatus,
  ContentTemplateRecord,
  KpiSummary,
  SensitiveWordRecord,
  ShareLinkRecord,
  TagRecord,
} from '@/lib/types'
import { currentYearMonth, formatDateOnly } from '@/lib/utils'

type MainTab = 'calendar' | 'list' | 'kanban' | 'analytics'

const STATUS_OPTIONS: Array<ContentStatus> = [
  'idea',
  'drafting',
  'review',
  'scheduled',
  'published',
  'archived',
]

export function WorkspacePage() {
  const { t } = useLocale()
  const { status: hostStatus, hostUser } = useHost()

  const [tab, setTab] = useState<MainTab>('calendar')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(true)

  const [meUser, setMeUser] = useState<{
    userid: number
    nickname: string
    avatar: string
  } | null>(null)
  const [channels, setChannels] = useState<Array<ChannelRecord>>([])
  const [tags, setTags] = useState<Array<TagRecord>>([])
  const [shares, setShares] = useState<Array<ShareLinkRecord>>([])
  const [campaigns, setCampaigns] = useState<Array<CampaignRecord>>([])
  const [templates, setTemplates] = useState<Array<ContentTemplateRecord>>([])
  const [sensitiveWords, setSensitiveWords] = useState<
    Array<SensitiveWordRecord>
  >([])
  const [items, setItems] = useState<Array<ContentRecord>>([])
  const [kpis, setKpis] = useState<KpiSummary | null>(null)
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null)
  const [analyticsRange, setAnalyticsRange] = useState<AnalyticsRange>('180d')
  const [analyticsLoading, setAnalyticsLoading] = useState(false)

  // Filters
  const [month, setMonth] = useState<string>(() => currentYearMonth())
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [channelFilter, setChannelFilter] = useState<string>('all')
  const [campaignFilter, setCampaignFilter] = useState<string>('all')
  const [tagFilter, setTagFilter] = useState<string>('all')
  const [overdueOnly, setOverdueOnly] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false)
  const [scanningOverdue, setScanningOverdue] = useState(false)

  // Drawers & Modals
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editingContent, setEditingContent] = useState<ContentRecord | null>(
    null,
  )
  const [createPresetDate, setCreatePresetDate] = useState<string | undefined>(
    undefined,
  )
  const [createPresetStatus, setCreatePresetStatus] = useState<
    ContentStatus | undefined
  >(undefined)
  const [channelDrawerOpen, setChannelDrawerOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState<SettingsDrawerTab>('channels')
  const [campaignDrawerOpen, setCampaignDrawerOpen] = useState(false)
  const [shareModalOpen, setShareModalOpen] = useState(false)

  const deepLinkHandled = useRef(false)

  const loadWorkspace = useCallback(async () => {
    try {
      const [meRes, listRes] = await Promise.all([fetchMe(), fetchContents()])
      setMeUser({
        userid: meRes.user.userid,
        nickname: meRes.user.nickname,
        avatar: meRes.user.avatar,
      })
      setChannels(meRes.channels)
      setTags(meRes.tags)
      setShares(meRes.shares)
      setCampaigns(meRes.campaigns ?? [])
      setTemplates(meRes.templates ?? [])
      setSensitiveWords(meRes.sensitiveWords ?? [])
      setItems(listRes.items)
      setKpis(listRes.kpis)

      // Seed user profile cache from server data
      const userList: Array<{
        userid: number
        nickname: string
        avatar?: string
      }> = []
      if (meRes.user.userid > 0) {
        userList.push({
          userid: meRes.user.userid,
          nickname: meRes.user.nickname,
          avatar: meRes.user.avatar,
        })
      }
      for (const it of listRes.items) {
        if (it.ownerUserid > 0 && it.ownerName) {
          userList.push({
            userid: it.ownerUserid,
            nickname: it.ownerName,
            avatar: it.ownerAvatar,
          })
        }
        if (it.writerUserid > 0 && it.writerName) {
          userList.push({
            userid: it.writerUserid,
            nickname: it.writerName,
            avatar: it.writerAvatar,
          })
        }
        if (it.reviewerUserid > 0 && it.reviewerName) {
          userList.push({
            userid: it.reviewerUserid,
            nickname: it.reviewerName,
            avatar: it.reviewerAvatar,
          })
        }
      }
      seedUserProfiles(userList)

      // Handle deep-link ?content_id=... / ?contentId=... / ?campaign_id=... once
      if (!deepLinkHandled.current && typeof window !== 'undefined') {
        deepLinkHandled.current = true
        const sp = new URLSearchParams(window.location.search)
        const cid = sp.get('content_id') || sp.get('contentId')
        const cmpId = sp.get('campaign_id') || sp.get('campaignId')
        if (cid) {
          const found = listRes.items.find((x) => x.id === cid)
          if (found) {
            setEditingContent(found)
            setDrawerOpen(true)
          }
          sp.delete('content_id')
          sp.delete('contentId')
        } else if (cmpId) {
          const foundCmp = (meRes.campaigns ?? []).find((c) => c.id === cmpId)
          if (foundCmp) {
            setCampaignFilter(foundCmp.id)
            setTab('list')
          }
          sp.delete('campaign_id')
          sp.delete('campaignId')
        }
        if (cid || cmpId) {
          const nextQs = sp.toString()
          const nextUrl = nextQs
            ? `${window.location.pathname}?${nextQs}`
            : window.location.pathname
          window.history.replaceState({}, '', nextUrl)
        }
      }

      setHasLoaded(true)
    } catch (err) {
      if (!hasLoaded) {
        void showToast(
          'error',
          err instanceof Error ? err.message : 'Failed to load workspace',
        )
      }
    } finally {
      setLoading(false)
    }
  }, [hasLoaded])

  const loadAnalytics = useCallback(
    async (targetRange?: AnalyticsRange) => {
      setAnalyticsLoading(true)
      try {
        const data = await fetchAnalytics({
          range: targetRange ?? analyticsRange,
        })
        setAnalytics(data)
      } catch {
        // ignore silent refresh error
      } finally {
        setAnalyticsLoading(false)
      }
    },
    [analyticsRange],
  )

  useEffect(() => {
    if (hostStatus === 'loading') return
    void loadWorkspace()
  }, [hostStatus, loadWorkspace])

  useEffect(() => {
    if (tab === 'analytics' && hostStatus !== 'loading') {
      void loadAnalytics(analyticsRange)
    }
  }, [tab, hostStatus, analyticsRange, loadAnalytics])

  const filteredItems = useMemo(() => {
    const kw = searchText.trim().toLowerCase()
    return items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false
      if (channelFilter !== 'all' && !item.channelIds.includes(channelFilter)) {
        return false
      }
      if (campaignFilter !== 'all') {
        if (campaignFilter === 'none') {
          if (item.campaignId) return false
        } else if (item.campaignId !== campaignFilter) {
          return false
        }
      }
      if (tagFilter !== 'all' && !item.tags.includes(tagFilter)) return false
      if (overdueOnly && !item.overdue) return false
      if (kw) {
        const hit =
          item.title.toLowerCase().includes(kw) ||
          item.code.toLowerCase().includes(kw) ||
          item.summary.toLowerCase().includes(kw) ||
          item.ownerName.toLowerCase().includes(kw) ||
          item.writerName.toLowerCase().includes(kw)
        if (!hit) return false
      }
      return true
    })
  }, [
    items,
    statusFilter,
    channelFilter,
    campaignFilter,
    tagFilter,
    overdueOnly,
    searchText,
  ])

  const activeFilterCount =
    (statusFilter !== 'all' ? 1 : 0) +
    (channelFilter !== 'all' ? 1 : 0) +
    (campaignFilter !== 'all' ? 1 : 0) +
    (tagFilter !== 'all' ? 1 : 0) +
    (overdueOnly ? 1 : 0)

  function resetFilters() {
    setStatusFilter('all')
    setChannelFilter('all')
    setCampaignFilter('all')
    setTagFilter('all')
    setOverdueOnly(false)
    setSearchText('')
  }

  function handleOpenCreate(dateStr?: string, presetStatus?: ContentStatus) {
    setEditingContent(null)
    setCreatePresetDate(dateStr)
    setCreatePresetStatus(presetStatus)
    setDrawerOpen(true)
  }

  function handleSelectContent(item: ContentRecord) {
    setEditingContent(item)
    setCreatePresetDate(undefined)
    setCreatePresetStatus(undefined)
    setDrawerOpen(true)
  }

  function handleNavigateContentById(contentId: string) {
    const found = items.find((x) => x.id === contentId)
    if (found) {
      setEditingContent(found)
      setDrawerOpen(true)
    } else {
      void loadWorkspace()
    }
  }

  async function handleQuickAction(
    item: ContentRecord,
    action: 'submit_review' | 'approve' | 'publish',
  ) {
    try {
      await transitionContent(item.id, { action })
      void showToast('success', t('savedSuccess'))
      void loadWorkspace()
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Action failed',
      )
    }
  }

  async function handleMoveStatus(item: ContentRecord, target: ContentStatus) {
    try {
      await transitionContent(item.id, {
        action: 'move',
        targetStatus: target,
      })
      void showToast('success', t('savedSuccess'))
      void loadWorkspace()
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Move failed',
      )
    }
  }

  async function handleReschedule(
    item: ContentRecord,
    payload: { plannedDate?: string; deltaDays?: number },
  ) {
    try {
      const res = await rescheduleContent(item.id, payload)
      const nextDate = formatDateOnly(res.content.plannedAt)
      void showToast('success', t('rescheduledToast', { date: nextDate }))
      void loadWorkspace()
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Reschedule failed',
      )
    }
  }

  async function handleRemind(item: ContentRecord) {
    try {
      await remindContent(item.id)
      void showToast('success', t('remindSuccess'))
      void loadWorkspace()
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Remind failed',
      )
    }
  }

  async function handleScanOverdueNow() {
    setScanningOverdue(true)
    try {
      const res = await scanOverdue()
      void showToast(
        'success',
        t('overdueScanDone', {
          overdue: res.overdueCount,
          reminded: res.remindedCount,
        }),
      )
      void loadWorkspace()
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Scan failed',
      )
    } finally {
      setScanningOverdue(false)
    }
  }

  async function handleExportCsv() {
    try {
      await downloadAnalyticsCsv({ range: analyticsRange })
      void showToast('success', t('savedSuccess'))
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : 'Export failed',
      )
    }
  }

  const navItems: Array<{
    key: MainTab
    label: string
    icon: typeof CalendarIcon
  }> = [
    { key: 'calendar', label: t('navCalendar'), icon: CalendarIcon },
    { key: 'list', label: t('navList'), icon: ListIcon },
    { key: 'kanban', label: t('navKanban'), icon: Columns3 },
    { key: 'analytics', label: t('navAnalytics'), icon: BarChart3 },
  ]

  const effectiveUser = meUser
    ? meUser
    : hostUser
      ? {
          userid: hostUser.userid,
          nickname: hostUser.nickname || `#${hostUser.userid}`,
          avatar: hostUser.userimg || '',
        }
      : null

  return (
    <div className="flex min-h-[100dvh] flex-col bg-transparent text-[var(--text)]">
      {/* Header: transparent, no border-bottom, capsule midline aligned */}
      <header className="cc-header shrink-0">
        <div className="flex h-[var(--capsule-height,30px)] min-w-0 items-center gap-3">
          {/* Flat solid 28x28 app icon + Title */}
          <div className="flex shrink-0 items-center gap-2">
            <span
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-white"
              style={{ backgroundColor: '#E06D3B' }}
            >
              <CalendarIcon className="h-4 w-4 stroke-[2.2]" />
            </span>
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
              {t('appTitle')}
            </h1>
          </div>

          {/* Desktop Primary Segmented Tabs (rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
          <nav
            aria-label="Primary"
            className="hidden items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none md:inline-flex"
          >
            {navItems.map((nav) => {
              const Icon = nav.icon
              const active = tab === nav.key
              return (
                <button
                  key={nav.key}
                  type="button"
                  onClick={() => setTab(nav.key)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={
                    active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                  }
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{nav.label}</span>
                </button>
              )
            })}
          </nav>
        </div>

        {/* Right Actions: height strictly matches --capsule-height (30px) */}
        <div className="flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 md:gap-2">
          <button
            type="button"
            onClick={() => setCampaignDrawerOpen(true)}
            title={t('campaignsBtn')}
            className="hidden h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-full bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text-2)] transition-colors cc-row-hover hover:text-[var(--text)] select-none sm:inline-flex"
          >
            <Flag className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden xl:inline">{t('campaignsBtn')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSettingsTab('channels')
              setChannelDrawerOpen(true)
            }}
            title={t('channelsAndTags')}
            className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] items-center justify-center gap-1.5 rounded-full bg-[var(--block)] px-0 text-xs font-medium text-[var(--text-2)] transition-colors cc-row-hover hover:text-[var(--text)] select-none sm:w-auto sm:px-2.5"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden xl:inline">{t('channelsAndTags')}</span>
          </button>

          <button
            type="button"
            onClick={() => setShareModalOpen(true)}
            title={t('shareSchedule')}
            className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] items-center justify-center gap-1.5 rounded-full bg-[var(--block)] px-0 text-xs font-medium text-[var(--text-2)] transition-colors cc-row-hover hover:text-[var(--text)] select-none sm:w-auto sm:px-2.5"
          >
            <Share2 className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden lg:inline">{t('shareSchedule')}</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenCreate()}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-full bg-[var(--brand)] px-2.5 text-xs font-medium whitespace-nowrap text-white transition-colors cc-hover-primary select-none sm:px-3"
          >
            <Plus className="h-3.5 w-3.5 shrink-0 stroke-[2.4]" />
            <span className="hidden sm:inline">{t('newContent')}</span>
            <span className="sm:hidden">{t('newContentShort')}</span>
          </button>
        </div>
      </header>

      {/* Mobile Primary Tabs Bar (< 768px): px-4 pt-0 pb-3 */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="inline-flex w-full rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          {navItems.map((nav) => {
            const active = tab === nav.key
            return (
              <button
                key={nav.key}
                type="button"
                onClick={() => setTab(nav.key)}
                className={`inline-flex h-[28px] flex-1 items-center justify-center rounded-[10px] px-2 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={
                  active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                }
              >
                {nav.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Content Area: desktop px-6 pt-4 (16px below header), mobile px-4 pt-0 */}
      <main className="min-h-0 flex-1 px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        <div className="space-y-4">
          {/* Overdue Warning Banner (shown on non-analytics tabs when overdue items exist) */}
          {tab !== 'analytics' && kpis && kpis.overdue > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl bg-[var(--danger-soft)] px-4 py-2.5 text-xs text-[var(--danger-text)]">
              <div className="flex min-w-0 items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span className="font-medium">
                  {t('overdueBannerTitle', { count: kpis.overdue })}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setOverdueOnly((v) => !v)}
                  className="inline-flex h-7 items-center rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--danger-text)] transition-opacity hover:opacity-90"
                >
                  {overdueOnly
                    ? t('overdueBannerShowAll')
                    : t('overdueBannerAction')}
                </button>
                <button
                  type="button"
                  disabled={scanningOverdue}
                  onClick={() => void handleScanOverdueNow()}
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--danger)] px-3 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                >
                  <BellRing className="h-3 w-3" />
                  <span>{t('overdueScanNow')}</span>
                </button>
              </div>
            </div>
          )}

          {/* Filter Toolbar (Calendar / List / Kanban) */}
          {tab !== 'analytics' && (
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              {/* Search + Mobile Filter Trigger */}
              <div className="flex items-center gap-2 md:w-72">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                  <input
                    type="text"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder={t('searchPlaceholder')}
                    className="cc-input cc-input-surface pl-9"
                  />
                  {searchText && (
                    <button
                      type="button"
                      onClick={() => setSearchText('')}
                      aria-label="Clear search"
                      className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-[var(--text-3)] hover:text-[var(--text)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* Mobile Filter Popover */}
                <div className="md:hidden">
                  <RadixPopover.Root
                    open={mobileFilterOpen}
                    onOpenChange={setMobileFilterOpen}
                  >
                    <RadixPopover.Trigger asChild>
                      <button
                        type="button"
                        className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium ${
                          activeFilterCount > 0
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : 'bg-[var(--block)] text-[var(--text-2)]'
                        }`}
                      >
                        <Filter className="h-3.5 w-3.5" />
                        <span>{t('filterBtn')}</span>
                        {activeFilterCount > 0 && (
                          <CountBadge
                            count={activeFilterCount}
                            tone="primary"
                          />
                        )}
                      </button>
                    </RadixPopover.Trigger>
                    <RadixPopover.Portal>
                      <RadixPopover.Content
                        align="end"
                        sideOffset={6}
                        collisionPadding={overlayCollisionPadding()}
                        className="z-[80] w-64 space-y-3 rounded-2xl bg-[var(--overlay)] p-4 text-[var(--text)]"
                        style={{ boxShadow: 'var(--overlay-shadow)' }}
                      >
                        {campaigns.length > 0 && (
                          <div className="space-y-1.5">
                            <label className="block text-xs text-[var(--text-3)]">
                              {t('fieldCampaign')}
                            </label>
                            <AppSelect
                              value={campaignFilter}
                              onValueChange={setCampaignFilter}
                              options={[
                                { value: 'all', label: t('allCampaigns') },
                                ...campaigns.map((c) => ({
                                  value: c.id,
                                  label: c.name,
                                })),
                                { value: 'none', label: t('noCampaign') },
                              ]}
                            />
                          </div>
                        )}
                        <div className="space-y-1.5">
                          <label className="block text-xs text-[var(--text-3)]">
                            {t('colChannels')}
                          </label>
                          <AppSelect
                            value={channelFilter}
                            onValueChange={setChannelFilter}
                            options={[
                              { value: 'all', label: t('allChannels') },
                              ...channels.map((c) => ({
                                value: c.id,
                                label: c.name,
                              })),
                            ]}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="block text-xs text-[var(--text-3)]">
                            {t('colStatus')}
                          </label>
                          <AppSelect
                            value={statusFilter}
                            onValueChange={setStatusFilter}
                            options={[
                              { value: 'all', label: t('allStatuses') },
                              ...STATUS_OPTIONS.map((s) => ({
                                value: s,
                                label: t(`status_${s}` as DictKey),
                              })),
                            ]}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="block text-xs text-[var(--text-3)]">
                            {t('fieldTags')}
                          </label>
                          <AppSelect
                            value={tagFilter}
                            onValueChange={setTagFilter}
                            options={[
                              { value: 'all', label: t('allTags') },
                              ...tags.map((tg) => ({
                                value: tg.name,
                                label: `#${tg.name}`,
                              })),
                            ]}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setMobileFilterOpen(false)
                            setCampaignDrawerOpen(true)
                          }}
                          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--primary-soft)] py-2 text-xs font-medium text-[var(--primary-text)]"
                        >
                          <Flag className="h-3.5 w-3.5" />
                          <span>{t('campaignManagerTitle')}</span>
                        </button>
                        {activeFilterCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              resetFilters()
                              setMobileFilterOpen(false)
                            }}
                            className="w-full rounded-lg bg-[var(--fill)] py-2 text-xs font-medium text-[var(--text)]"
                          >
                            {t('resetFilter')}
                          </button>
                        )}
                      </RadixPopover.Content>
                    </RadixPopover.Portal>
                  </RadixPopover.Root>
                </div>
              </div>

              {/* Desktop Pill Filters (equal height 32px, conditional Reset) */}
              <div className="hidden flex-wrap items-center gap-2 md:flex">
                {campaigns.length > 0 && (
                  <AppSelect
                    variant="pill"
                    value={campaignFilter}
                    onValueChange={setCampaignFilter}
                    options={[
                      { value: 'all', label: t('allCampaigns') },
                      ...campaigns.map((c) => ({ value: c.id, label: c.name })),
                      { value: 'none', label: t('noCampaign') },
                    ]}
                  />
                )}
                <AppSelect
                  variant="pill"
                  value={channelFilter}
                  onValueChange={setChannelFilter}
                  options={[
                    { value: 'all', label: t('allChannels') },
                    ...channels.map((c) => ({ value: c.id, label: c.name })),
                  ]}
                />
                <AppSelect
                  variant="pill"
                  value={statusFilter}
                  onValueChange={setStatusFilter}
                  options={[
                    { value: 'all', label: t('allStatuses') },
                    ...STATUS_OPTIONS.map((s) => ({
                      value: s,
                      label: t(`status_${s}` as DictKey),
                    })),
                  ]}
                />
                <AppSelect
                  variant="pill"
                  value={tagFilter}
                  onValueChange={setTagFilter}
                  options={[
                    { value: 'all', label: t('allTags') },
                    ...tags.map((tg) => ({
                      value: tg.name,
                      label: `#${tg.name}`,
                    })),
                  ]}
                />
                {(activeFilterCount > 0 || searchText.trim() !== '') && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex h-8 items-center rounded-full px-2.5 text-xs font-medium text-[var(--text-2)] transition-colors cc-hover-fill hover:text-[var(--text)]"
                  >
                    {t('resetFilter')}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Active Tab Content */}
          {!hasLoaded && loading ? (
            <div className="h-[420px] animate-pulse rounded-2xl bg-[var(--block)]" />
          ) : tab === 'calendar' ? (
            <CalendarView
              items={filteredItems}
              channels={channels}
              campaigns={campaigns}
              month={month}
              onMonthChange={setMonth}
              onSelectContent={handleSelectContent}
              onQuickCreate={(dateStr) => handleOpenCreate(dateStr)}
              onReschedule={(item, payload) =>
                void handleReschedule(item, payload)
              }
            />
          ) : tab === 'list' ? (
            <ContentListView
              items={filteredItems}
              channels={channels}
              campaigns={campaigns}
              onSelectContent={handleSelectContent}
              onQuickAction={(item, action) =>
                void handleQuickAction(item, action)
              }
              onRemind={(item) => void handleRemind(item)}
            />
          ) : tab === 'kanban' ? (
            <KanbanView
              items={filteredItems}
              channels={channels}
              campaigns={campaigns}
              onSelectContent={handleSelectContent}
              onQuickCreateWithStatus={(st) => handleOpenCreate(undefined, st)}
              onMoveStatus={(item, target) =>
                void handleMoveStatus(item, target)
              }
            />
          ) : (
            <AnalyticsView
              data={analytics}
              loading={analyticsLoading}
              range={analyticsRange}
              onRangeChange={setAnalyticsRange}
              onExportCsv={() => void handleExportCsv()}
              onManageCampaigns={() => setCampaignDrawerOpen(true)}
            />
          )}
        </div>
      </main>

      {/* Rich Content Create / Edit Drawer */}
      <ContentDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        content={editingContent}
        initialDate={createPresetDate}
        initialStatus={createPresetStatus}
        channels={channels}
        tags={tags}
        campaigns={campaigns}
        templates={templates}
        sensitiveWords={sensitiveWords}
        currentUser={effectiveUser}
        onChanged={() => {
          void loadWorkspace()
          if (tab === 'analytics') void loadAnalytics(analyticsRange)
        }}
        onNavigateContent={handleNavigateContentById}
        onOpenLibrary={(libTab) => {
          setSettingsTab(libTab)
          setChannelDrawerOpen(true)
        }}
      />

      {/* Unified Library & Setup Drawer (Channels & Tags / Templates / Compliance Words) */}
      <ChannelManagerDrawer
        open={channelDrawerOpen}
        onOpenChange={setChannelDrawerOpen}
        initialTab={settingsTab}
        channels={channels}
        tags={tags}
        templates={templates}
        sensitiveWords={sensitiveWords}
        onChanged={() => void loadWorkspace()}
      />

      {/* Marketing Campaigns Manager Drawer */}
      <CampaignManagerDrawer
        open={campaignDrawerOpen}
        onOpenChange={setCampaignDrawerOpen}
        campaigns={campaigns}
        currentUser={effectiveUser}
        onChanged={() => {
          void loadWorkspace()
          if (tab === 'analytics') void loadAnalytics(analyticsRange)
        }}
      />

      {/* Dual-Tab Public Share & Embed Modal */}
      <ShareScheduleModal
        open={shareModalOpen}
        onOpenChange={setShareModalOpen}
        shares={shares}
        channels={channels}
        onUpdated={setShares}
      />
    </div>
  )
}
