import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import {
  Activity,
  FileEdit,
  Mail,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldBan,
  Users,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { PublicShareModal } from '@/components/PublicShareModal'
import { CountPill } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { showToast, useHost } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { CampaignsTab } from '@/pages/CampaignsTab'
import { ChannelsReportsTab } from '@/pages/ChannelsReportsTab'
import {
  PublicConfirmPage,
  PublicSubscribePage,
  PublicUnsubscribePage,
} from '@/pages/PublicPages'
import { QueueTab } from '@/pages/QueueTab'
import { SubscribersTab } from '@/pages/SubscribersTab'
import { SuppressionsTab } from '@/pages/SuppressionsTab'
import type {
  AuditEvent,
  Campaign,
  DashboardSummary,
  MailingList,
  SMTPChannel,
  Segment,
  SenderIdentity,
  SimulatedInboxItem,
  Subscriber,
  SuppressionEntry,
  Tag,
  Template,
} from '@/lib/types'

// Independent lazy Drawers (each in its own <Suspense> so opening one never unmounts another)
const SubscriberDetailDrawer = lazy(
  () => import('@/components/SubscriberDetailDrawer'),
)
const ImportCsvDrawer = lazy(() => import('@/components/ImportCsvDrawer'))
const SegmentDrawer = lazy(() => import('@/components/SegmentDrawer'))
const CampaignFormDrawer = lazy(() => import('@/components/CampaignFormDrawer'))
const CampaignDrawer = lazy(() => import('@/components/CampaignDrawer'))
const SmtpChannelDrawer = lazy(() => import('@/components/SmtpChannelDrawer'))
const BounceImportDrawer = lazy(() => import('@/components/BounceImportDrawer'))
const InboxPreviewDrawer = lazy(() => import('@/components/InboxPreviewDrawer'))

type PrimaryTab =
  | 'subscribers'
  | 'campaigns'
  | 'queue'
  | 'suppressions'
  | 'channels'

const VALID_PRIMARY_TABS: ReadonlySet<string> = new Set([
  'subscribers',
  'campaigns',
  'queue',
  'suppressions',
  'channels',
])

function readInitialDeepLink(): {
  tab: PrimaryTab
  list: string
} {
  if (typeof window === 'undefined') {
    return { tab: 'subscribers', list: 'all' }
  }
  const sp = new URLSearchParams(window.location.search)
  const rawTab = sp.get('tab')?.trim() || ''
  let tab: PrimaryTab = VALID_PRIMARY_TABS.has(rawTab)
    ? (rawTab as PrimaryTab)
    : 'subscribers'
  if (!VALID_PRIMARY_TABS.has(rawTab)) {
    if (sp.get('campaign_id') || sp.get('template_id')) {
      tab = 'campaigns'
    } else if (sp.get('list') || sp.get('segment_id') || sp.get('subscriber_id')) {
      tab = 'subscribers'
    }
  }
  const list = sp.get('list')?.trim() || 'all'
  return { tab, list }
}

function detectPublicRoute(): 'subscribe' | 'confirm' | 'unsubscribe' | null {
  if (typeof window === 'undefined') return null
  const p = window.location.pathname
  if (p.includes('/public/subscribe')) return 'subscribe'
  if (p.includes('/public/confirm')) return 'confirm'
  if (p.includes('/public/unsubscribe')) return 'unsubscribe'
  return null
}

export function App() {
  const pub = detectPublicRoute()
  if (pub === 'subscribe') return <PublicSubscribePage />
  if (pub === 'confirm') return <PublicConfirmPage />
  if (pub === 'unsubscribe') return <PublicUnsubscribePage />
  return <WorkspaceApp />
}

function WorkspaceApp() {
  const { status: hostStatus, hosted, theme } = useHost()
  const { t } = useI18n()

  const initialLink = readInitialDeepLink()
  const [tab, setTab] = useState<PrimaryTab>(initialLink.tab)
  const [authError, setAuthError] = useState('')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(false)

  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null)
  const [subscribers, setSubscribers] = useState<Subscriber[]>([])
  const [lists, setLists] = useState<MailingList[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  const [segments, setSegments] = useState<Segment[]>([])
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [suppressions, setSuppressions] = useState<SuppressionEntry[]>([])
  const [senders, setSenders] = useState<SenderIdentity[]>([])
  const [channels, setChannels] = useState<SMTPChannel[]>([])
  const [inbox, setInbox] = useState<SimulatedInboxItem[]>([])
  const [audits, setAudits] = useState<AuditEvent[]>([])

  // Filters
  const [statusFilter, setStatusFilter] = useState('all')
  const [listFilter, setListFilter] = useState(initialLink.list)
  const [searchQuery, setSearchQuery] = useState('')
  const [revealEmail, setRevealEmail] = useState(false)
  const [supReasonFilter, setSupReasonFilter] = useState('all')

  // Independent Drawer & Modal states
  const [subDetailOpen, setSubDetailOpen] = useState(false)
  const [selectedSub, setSelectedSub] = useState<Subscriber | null>(null)

  const [importOpen, setImportOpen] = useState(false)
  const [segmentOpen, setSegmentOpen] = useState(false)
  const [initialSegmentId, setInitialSegmentId] = useState<string | null>(null)
  const [publicShareOpen, setPublicShareOpen] = useState(false)

  const [campFormOpen, setCampFormOpen] = useState(false)
  const [initialTemplate, setInitialTemplate] = useState<Template | null>(null)
  const [campDetailOpen, setCampDetailOpen] = useState(false)
  const [selectedCampId, setSelectedCampId] = useState<string | null>(null)

  const [smtpOpen, setSmtpOpen] = useState(false)
  const [bounceOpen, setBounceOpen] = useState(false)
  const [inboxOpen, setInboxOpen] = useState(false)
  const [selectedInbox, setSelectedInbox] = useState<SimulatedInboxItem | null>(
    null,
  )

  const deepLinkConsumed = useRef(false)

  const loadSubscribers = useCallback(async () => {
    try {
      const res = await api.listSubscribers({
        status: statusFilter,
        list: listFilter,
        q: searchQuery,
        reveal: revealEmail,
      })
      setSubscribers(res.items)
    } catch {
      // background refresh
    }
  }, [statusFilter, listFilter, searchQuery, revealEmail])

  const loadSuppressions = useCallback(async () => {
    try {
      const res = await api.listSuppressions(supReasonFilter)
      setSuppressions(res.items)
    } catch {
      // ignore
    }
  }, [supReasonFilter])

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      await api.getMe()
      setAuthError('')
      const [
        dash,
        subRes,
        listRes,
        tagRes,
        segRes,
        campRes,
        supRes,
        senderRes,
        chRes,
        inboxRes,
        audRes,
      ] = await Promise.all([
        api.getDashboard(),
        api.listSubscribers({
          status: statusFilter,
          list: listFilter,
          q: searchQuery,
          reveal: revealEmail,
        }),
        api.listLists(),
        api.listTags(),
        api.listSegments(),
        api.listCampaigns(),
        api.listSuppressions(supReasonFilter),
        api.listSenderIdentities(),
        api.listSMTPChannels(),
        api.listSimulatedInbox(),
        api.listAuditEvents(30).catch(() => ({ items: [] })),
      ])
      setDashboard(dash)
      setSubscribers(subRes.items)
      setLists(listRes.items)
      setTags(tagRes.items)
      setSegments(segRes.items)
      setCampaigns(campRes.items)
      setSuppressions(supRes.items)
      setSenders(senderRes.items)
      setChannels(chRes.items)
      setInbox(inboxRes.items)
      setAudits(audRes.items)
      setHasLoaded(true)
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : t('authRequired'))
    } finally {
      setLoading(false)
    }
  }, [statusFilter, listFilter, searchQuery, revealEmail, supReasonFilter, t])

  useEffect(() => {
    if (hostStatus === 'loading') return
    void loadAll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostStatus])

  useEffect(() => {
    if (!hasLoaded) return
    const timer = window.setTimeout(() => {
      void loadSubscribers()
    }, 180)
    return () => window.clearTimeout(timer)
  }, [hasLoaded, loadSubscribers])

  useEffect(() => {
    if (!hasLoaded) return
    void loadSuppressions()
  }, [hasLoaded, loadSuppressions])

  // Consume deep-link query params from global unified search (preserving theme/lang)
  useEffect(() => {
    if (!hasLoaded || deepLinkConsumed.current) return
    const sp = new URLSearchParams(window.location.search)
    const rawTab = sp.get('tab')?.trim() || ''
    const campaignId = sp.get('campaign_id')?.trim() || ''
    const listCode = sp.get('list')?.trim() || ''
    const segmentId = sp.get('segment_id')?.trim() || ''
    const templateId = sp.get('template_id')?.trim() || ''
    const subscriberId = sp.get('subscriber_id')?.trim() || ''

    if (
      !rawTab &&
      !campaignId &&
      !listCode &&
      !segmentId &&
      !templateId &&
      !subscriberId
    ) {
      return
    }
    deepLinkConsumed.current = true

    // Clean only consumed deep-link params, keeping theme/lang/host params intact
    for (const key of [
      'tab',
      'campaign_id',
      'list',
      'segment_id',
      'template_id',
      'subscriber_id',
    ]) {
      sp.delete(key)
    }
    const qs = sp.toString()
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    if (VALID_PRIMARY_TABS.has(rawTab)) {
      setTab(rawTab as PrimaryTab)
    }

    if (campaignId) {
      setTab('campaigns')
      setSelectedCampId(campaignId)
      setCampDetailOpen(true)
      return
    }

    if (templateId) {
      setTab('campaigns')
      api
        .listTemplates()
        .then((res) => {
          const found = res.items.find((tpl) => tpl.id === templateId) || null
          if (found) {
            setInitialTemplate(found)
            setCampFormOpen(true)
          }
        })
        .catch(() => {})
      return
    }

    if (segmentId) {
      setTab('subscribers')
      setInitialSegmentId(segmentId)
      setSegmentOpen(true)
      return
    }

    if (subscriberId) {
      setTab('subscribers')
      const localMatch = subscribers.find((s) => s.id === subscriberId)
      if (localMatch) {
        setSelectedSub(localMatch)
        setSubDetailOpen(true)
      } else {
        api
          .listSubscribers({ status: 'all', list: 'all' })
          .then((res) => {
            const found = res.items.find((s) => s.id === subscriberId)
            if (found) {
              setSelectedSub(found)
              setSubDetailOpen(true)
            }
          })
          .catch(() => {})
      }
      return
    }

    if (listCode) {
      setTab('subscribers')
      setListFilter(listCode)
    }
  }, [hasLoaded, subscribers])

  const tabs: Array<{
    id: PrimaryTab
    label: string
    icon: React.ReactNode
    badge?: number
    badgeTone?: 'warning' | 'danger' | 'info'
  }> = [
    {
      id: 'subscribers',
      label: t('tabSubscribers'),
      icon: <Users className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: 'campaigns',
      label: t('tabCampaigns'),
      icon: <FileEdit className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: 'queue',
      label: t('tabQueue'),
      icon: <Send className="h-3.5 w-3.5 shrink-0" />,
      badge: dashboard?.uncertain_deliveries ?? 0,
      badgeTone: 'warning',
    },
    {
      id: 'suppressions',
      label: t('tabSuppressions'),
      icon: <ShieldBan className="h-3.5 w-3.5 shrink-0" />,
      badge: dashboard?.suppressed_count ?? 0,
      badgeTone: 'danger',
    },
    {
      id: 'channels',
      label: t('tabChannels'),
      icon: <Activity className="h-3.5 w-3.5 shrink-0" />,
    },
  ]

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      {!hosted && <Toaster theme={theme} position="top-center" richColors />}

      {/* Transparent Header aligned with host capsule */}
      <header className="nl-app-header justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2563EB] text-white">
            <Mail className="h-4 w-4" />
          </div>
          <h1 className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
            {dashboard?.publication_name || t('appName')}
          </h1>

          {/* Desktop Concentric Segmented Tabs (R_outer=12, p-0.5, R_inner=10, h-28 => 32px) */}
          <nav
            aria-label="Primary Navigation"
            className="hidden md:inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5"
          >
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                data-testid={`nav-tab-${item.id}`}
                className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-xs font-medium leading-none transition-colors select-none ${
                  tab === item.id
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={
                  tab === item.id
                    ? { boxShadow: 'var(--segment-shadow)' }
                    : undefined
                }
              >
                {item.icon}
                <span>{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <CountPill count={item.badge} tone={item.badgeTone} />
                )}
              </button>
            ))}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void loadAll()
              void showToast('info', t('refresh'))
            }}
            className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] items-center justify-center rounded-lg bg-[var(--block)] text-[var(--text-2)] nl-hover-block hover:text-[var(--text)]"
            title={t('refresh')}
            aria-label={t('refresh')}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      {/* Mobile Primary Tabs (< 768px) */}
      <div className="nl-no-scrollbar shrink-0 overflow-x-auto bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-xs font-medium leading-none transition-colors select-none ${
                tab === item.id
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={
                tab === item.id
                  ? { boxShadow: 'var(--segment-shadow)' }
                  : undefined
              }
            >
              <span>{item.label}</span>
              {item.badge !== undefined && item.badge > 0 && (
                <CountPill count={item.badge} tone={item.badgeTone} />
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Main Content */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {authError && !hasLoaded ? (
          <div className="mx-auto mt-10 max-w-md rounded-2xl bg-[var(--block)] p-6 text-center space-y-3">
            <ShieldAlert className="mx-auto h-9 w-9 text-[var(--warning-text)]" />
            <p className="text-sm font-medium text-[var(--text)]">{t('authRequired')}</p>
            <p className="text-xs text-[var(--text-3)]">{authError}</p>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white"
            >
              {t('refresh')}
            </button>
          </div>
        ) : !hasLoaded ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-24 animate-pulse rounded-2xl bg-[var(--block)]" />
              ))}
            </div>
            <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
          </div>
        ) : (
          <>
            {tab === 'subscribers' && (
              <SubscribersTab
                dashboard={dashboard}
                subscribers={subscribers}
                lists={lists}
                statusFilter={statusFilter}
                setStatusFilter={setStatusFilter}
                listFilter={listFilter}
                setListFilter={setListFilter}
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                revealEmail={revealEmail}
                setRevealEmail={setRevealEmail}
                onSelectSubscriber={(s) => {
                  setSelectedSub(s)
                  setSubDetailOpen(true)
                }}
                onOpenImport={() => setImportOpen(true)}
                onOpenSegments={() => {
                  setInitialSegmentId(null)
                  setSegmentOpen(true)
                }}
                onOpenPublicShare={() => setPublicShareOpen(true)}
              />
            )}
            {tab === 'campaigns' && (
              <CampaignsTab
                campaigns={campaigns}
                onSelectCampaign={(id) => {
                  setSelectedCampId(id)
                  setCampDetailOpen(true)
                }}
                onNewCampaign={() => {
                  setInitialTemplate(null)
                  setCampFormOpen(true)
                }}
                onChanged={() => void loadAll()}
              />
            )}
            {tab === 'queue' && (
              <QueueTab campaigns={campaigns} onChanged={() => void loadAll()} />
            )}
            {tab === 'suppressions' && (
              <SuppressionsTab
                suppressions={suppressions}
                reasonFilter={supReasonFilter}
                setReasonFilter={setSupReasonFilter}
                onOpenBounceImport={() => setBounceOpen(true)}
                onChanged={() => void loadAll()}
              />
            )}
            {tab === 'channels' && (
              <ChannelsReportsTab
                dashboard={dashboard}
                campaigns={campaigns}
                senders={senders}
                channels={channels}
                inbox={inbox}
                audits={audits}
                onConfigureSmtp={() => setSmtpOpen(true)}
                onSelectInboxItem={(item) => {
                  setSelectedInbox(item)
                  setInboxOpen(true)
                }}
                onChanged={() => void loadAll()}
              />
            )}
          </>
        )}
      </main>

      {/* Independent <Suspense> per lazy Drawer */}
      <Suspense fallback={null}>
        <SubscriberDetailDrawer
          open={subDetailOpen}
          onOpenChange={setSubDetailOpen}
          subscriber={selectedSub}
          onChanged={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ImportCsvDrawer
          open={importOpen}
          onOpenChange={setImportOpen}
          onCommitted={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <SegmentDrawer
          open={segmentOpen}
          onOpenChange={setSegmentOpen}
          lists={lists}
          tags={tags}
          segments={segments}
          initialSegmentId={initialSegmentId}
          onSaved={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CampaignFormDrawer
          open={campFormOpen}
          onOpenChange={setCampFormOpen}
          segments={segments}
          senders={senders}
          channels={channels}
          initialTemplate={initialTemplate}
          onCreated={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CampaignDrawer
          open={campDetailOpen}
          onOpenChange={setCampDetailOpen}
          campaignId={selectedCampId}
          onChanged={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <SmtpChannelDrawer
          open={smtpOpen}
          onOpenChange={setSmtpOpen}
          onSaved={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <BounceImportDrawer
          open={bounceOpen}
          onOpenChange={setBounceOpen}
          onImported={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <InboxPreviewDrawer
          open={inboxOpen}
          onOpenChange={setInboxOpen}
          item={selectedInbox}
        />
      </Suspense>

      <PublicShareModal
        open={publicShareOpen}
        onOpenChange={setPublicShareOpen}
        publicationName={dashboard?.publication_name || t('appName')}
      />
    </div>
  )
}
