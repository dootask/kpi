import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import {
  BarChart3,
  Building2,
  ListOrdered,
  MonitorSpeaker,
  RefreshCw,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { AppSelect } from '@/components/AppSelect'
import { api, ApiError } from '@/lib/api'
import { HostProvider, useHost } from '@/lib/dootask'
import { I18nProvider, useI18n } from '@/lib/i18n'
import type {
  Department,
  QueueItem,
  ScreenGrant,
  Site,
  Ticket,
  WindowItem,
} from '@/lib/types'
import { WindowDeskTab } from '@/pages/WindowDeskTab'
import { QueueBoardTab } from '@/pages/QueueBoardTab'
import { SitesScreensTab } from '@/pages/SitesScreensTab'
import { ReportsTab } from '@/pages/ReportsTab'
import { PublicScreenPage } from '@/pages/PublicScreenPage'
import { PublicKioskPage } from '@/pages/PublicKioskPage'
import { PublicTicketPage } from '@/pages/PublicTicketPage'

// Lazy drawers — each rendered inside its own independent <Suspense> per UI_GUIDELINES §4.3
const ProxyTakeDrawer = lazy(() =>
  import('@/components/ProxyTakeDrawer').then((m) => ({
    default: m.ProxyTakeDrawer,
  })),
)
const TransferDrawer = lazy(() =>
  import('@/components/TransferDrawer').then((m) => ({
    default: m.TransferDrawer,
  })),
)
const PriorityDrawer = lazy(() =>
  import('@/components/PriorityDrawer').then((m) => ({
    default: m.PriorityDrawer,
  })),
)
const SiteDrawer = lazy(() =>
  import('@/components/SiteDrawer').then((m) => ({ default: m.SiteDrawer })),
)
const QueueEditDrawer = lazy(() =>
  import('@/components/QueueWindowDrawers').then((m) => ({
    default: m.QueueEditDrawer,
  })),
)
const WindowEditDrawer = lazy(() =>
  import('@/components/QueueWindowDrawers').then((m) => ({
    default: m.WindowEditDrawer,
  })),
)
const CSVImportDrawer = lazy(() =>
  import('@/components/QueueWindowDrawers').then((m) => ({
    default: m.CSVImportDrawer,
  })),
)
const GrantDrawer = lazy(() =>
  import('@/components/GrantDrawer').then((m) => ({ default: m.GrantDrawer })),
)
const ShareEmbedModal = lazy(() =>
  import('@/components/GrantDrawer').then((m) => ({
    default: m.ShareEmbedModal,
  })),
)
const ReceiptPrintModal = lazy(() =>
  import('@/components/ReceiptPrintModal').then((m) => ({
    default: m.ReceiptPrintModal,
  })),
)

type TabKey = 'desk' | 'queue' | 'sites' | 'reports'

function parsePublicRoute(): {
  kind: 'screen' | 'kiosk' | 'ticket' | null
  token: string
} {
  if (typeof window === 'undefined') return { kind: null, token: '' }
  const p = window.location.pathname
    .replace(/^\/apps\/queue/, '')
    .replace(/\/+$/, '')
  const m = p.match(/^\/(screen|kiosk|ticket)\/([^/]+)$/)
  if (!m) return { kind: null, token: '' }
  return {
    kind: m[1] as 'screen' | 'kiosk' | 'ticket',
    token: decodeURIComponent(m[2]),
  }
}

function BrandLogo() {
  return (
    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0F766E]">
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none">
        <path
          d="M5 4C3.895 4 3 4.895 3 6V9.5C4.38 9.5 5.5 10.62 5.5 12C5.5 13.38 4.38 14.5 3 14.5V18C3 19.105 3.895 20 5 20H19C20.105 20 21 19.105 21 18V14.5C19.62 14.5 18.5 13.38 18.5 12C18.5 10.62 19.62 9.5 21 9.5V6C21 4.895 20.105 4 19 4H5Z"
          fill="#FFFFFF"
        />
        <rect x="8" y="8.5" width="8" height="2" rx="1" fill="#0F766E" />
        <rect x="8" y="13.5" width="5" height="2" rx="1" fill="#0F766E" />
      </svg>
    </div>
  )
}

function WorkspaceApp() {
  const { status: hostStatus, theme } = useHost()
  const { t } = useI18n()

  const [tab, setTab] = useState<TabKey>('desk')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [authError, setAuthError] = useState(false)
  const [sites, setSites] = useState<Site[]>([])
  const [departments, setDepartments] = useState<Department[]>([])
  const [selectedSiteId, setSelectedSiteId] = useState('')
  const [selectedWindowId, setSelectedWindowId] = useState('')

  const [queues, setQueues] = useState<QueueItem[]>([])
  const [windows, setWindows] = useState<WindowItem[]>([])
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [grants, setGrants] = useState<ScreenGrant[]>([])
  const [ticketFilters, setTicketFilters] = useState({
    queue_id: 'all',
    status: 'active',
    priority: 'all',
    q: '',
  })

  // Drawers & Modals state
  const [proxyOpen, setProxyOpen] = useState(false)
  const [transferTicket, setTransferTicket] = useState<Ticket | null>(null)
  const [transferOpen, setTransferOpen] = useState(false)
  const [priorityTicket, setPriorityTicket] = useState<Ticket | null>(null)
  const [priorityOpen, setPriorityOpen] = useState(false)
  const [siteDrawerOpen, setSiteDrawerOpen] = useState(false)
  const [editingSite, setEditingSite] = useState<Site | null>(null)
  const [queueDrawerOpen, setQueueDrawerOpen] = useState(false)
  const [editingQueue, setEditingQueue] = useState<QueueItem | null>(null)
  const [windowDrawerOpen, setWindowDrawerOpen] = useState(false)
  const [editingWindow, setEditingWindow] = useState<WindowItem | null>(null)
  const [csvDrawerOpen, setCsvDrawerOpen] = useState(false)
  const [grantDrawerOpen, setGrantDrawerOpen] = useState(false)
  const [shareModalOpen, setShareModalOpen] = useState(false)
  const [shareGrant, setShareGrant] = useState<ScreenGrant | null>(null)
  const [receiptOpen, setReceiptOpen] = useState(false)
  const [receiptTicket, setReceiptTicket] = useState<Ticket | null>(null)

  const activeSite =
    sites.find((s) => s.id === selectedSiteId) ??
    sites.find((s) => !s.is_template) ??
    sites[0] ??
    null

  const loadBootstrap = useCallback(async () => {
    try {
      const me = await api.getMe()
      setAuthError(false)
      setSites(me.sites || [])
      if (me.sites && me.sites.length > 0) {
        setSelectedSiteId((prev) =>
          me.sites.some((s) => s.id === prev)
            ? prev
            : (me.sites.find((s) => !s.is_template)?.id ?? me.sites[0].id),
        )
      }
      api
        .getDepartments()
        .then((res) => setDepartments(res.departments || []))
        .catch(() => {})
      setHasLoaded(true)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthError(true)
      }
      setHasLoaded(true)
    }
  }, [])

  const loadSiteData = useCallback(
    async (siteId: string) => {
      if (!siteId) return
      const [qRes, wRes, tRes, gRes] = await Promise.all([
        api.listQueues(siteId).catch(() => null),
        api.listWindows(siteId).catch(() => null),
        api.listTickets(siteId, ticketFilters).catch(() => null),
        api.listGrants(siteId).catch(() => null),
      ])
      if (qRes) setQueues(qRes.queues || [])
      if (wRes) {
        const list = wRes.windows || []
        setWindows(list)
        setSelectedWindowId((prev) =>
          list.some((w) => w.id === prev) ? prev : (list[0]?.id ?? ''),
        )
      }
      if (tRes) setTickets(tRes.tickets || [])
      if (gRes) setGrants(gRes.grants || [])
    },
    [ticketFilters],
  )

  useEffect(() => {
    if (hostStatus === 'loading') return
    void loadBootstrap()
  }, [hostStatus, loadBootstrap])

  useEffect(() => {
    if (!activeSite) return
    void loadSiteData(activeSite.id)
  }, [activeSite?.id, loadSiteData])

  // Gentle live polling to keep counter & queue board synchronized across clerks
  useEffect(() => {
    if (!activeSite || authError) return
    const timer = window.setInterval(() => {
      void loadSiteData(activeSite.id)
    }, 6000)
    return () => window.clearInterval(timer)
  }, [activeSite?.id, authError, loadSiteData])

  const handleRefreshAll = () => {
    void loadBootstrap()
    if (activeSite) void loadSiteData(activeSite.id)
  }

  const waitingBadgeCount = queues.reduce(
    (sum, q) => sum + (q.waiting_count ?? 0),
    0,
  )

  const navTabs: Array<{
    key: TabKey
    label: string
    icon: typeof MonitorSpeaker
    badge?: number
  }> = [
    { key: 'desk', label: t('tabDesk'), icon: MonitorSpeaker },
    {
      key: 'queue',
      label: t('tabQueue'),
      icon: ListOrdered,
      badge: waitingBadgeCount > 0 ? waitingBadgeCount : undefined,
    },
    { key: 'sites', label: t('tabSites'), icon: Building2 },
    { key: 'reports', label: t('tabReports'), icon: BarChart3 },
  ]

  return (
    <div className="flex h-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      <Toaster theme={theme} position="top-center" richColors />

      {/* Transparent Full-Width Header aligned with Host Capsule */}
      <header className="qd-app-header">
        <div className="flex min-w-0 items-center gap-2.5">
          <BrandLogo />
          <span className="truncate text-[15px] font-semibold text-[var(--text)]">
            {t('appName')}
          </span>
        </div>

        {/* Desktop Segmented Primary Tabs (exact 32px height: rounded-[12px] p-0.5 + h-[28px] rounded-[10px]) */}
        <nav
          aria-label="Primary Tabs"
          className="hidden items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
        >
          {navTabs.map((item) => {
            const Icon = item.icon
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors whitespace-nowrap select-none ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={
                  active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                }
              >
                <Icon className="size-3.5 shrink-0" />
                <span className="leading-none">{item.label}</span>
                {item.badge !== undefined && (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none text-[var(--primary-text)] tabular-nums">
                    <span>{item.badge}</span>
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        <div className="min-w-0 flex-1" />

        {/* Right Header Controls aligned to capsule height */}
        <div className="flex shrink-0 items-center gap-2">
          {sites.length > 0 && activeSite && (
            <div className="hidden sm:block">
              <AppSelect
                variant="pill"
                value={activeSite.id}
                onValueChange={setSelectedSiteId}
                options={sites.map((s) => ({
                  value: s.id,
                  label: s.is_template ? `${s.name} (${t('templateTag')})` : s.name,
                }))}
                className="!h-[var(--capsule-height,30px)] max-w-[200px]"
              />
            </div>
          )}
          <button
            type="button"
            onClick={handleRefreshAll}
            className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] shrink-0 items-center justify-center rounded-full bg-[var(--block)] text-[var(--text-2)] qd-hover-block hover:text-[var(--text)]"
            aria-label={t('refresh')}
            title={t('refresh')}
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Mobile Primary Tab Strip (<768px) */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="qd-no-scrollbar flex items-center gap-1 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
          {navTabs.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] flex-1 shrink-0 items-center justify-center gap-1 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap select-none ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={
                  active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                }
              >
                <span className="leading-none">{item.label}</span>
                {item.badge !== undefined && (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none text-[var(--primary-text)] tabular-nums">
                    <span>{item.badge}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Content Area (exact spacing per UI_GUIDELINES §2.2: desktop pt-4 px-6, mobile pt-0 px-4) */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {!hasLoaded ? (
          <div className="space-y-4">
            <div className="h-24 animate-pulse rounded-2xl bg-[var(--block)]" />
            <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
          </div>
        ) : authError ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-16 text-center">
            <BrandLogo />
            <p className="mt-4 text-sm font-medium text-[var(--text)]">
              {t('authRequired')}
            </p>
            <button
              type="button"
              onClick={handleRefreshAll}
              className="mt-4 h-9 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white"
            >
              {t('retry')}
            </button>
          </div>
        ) : !activeSite ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-16 text-center">
            <p className="text-sm text-[var(--text-2)]">{t('noData')}</p>
            <button
              type="button"
              onClick={() => {
                setEditingSite(null)
                setSiteDrawerOpen(true)
              }}
              className="mt-4 h-9 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white"
            >
              {t('newSite')}
            </button>
          </div>
        ) : (
          <>
            {tab === 'desk' && (
              <WindowDeskTab
                site={activeSite}
                queues={queues}
                windows={windows}
                selectedWindowId={selectedWindowId}
                onSelectWindow={setSelectedWindowId}
                onRefresh={() => void loadSiteData(activeSite.id)}
                onOpenProxyTake={() => setProxyOpen(true)}
                onOpenTransfer={(tk) => {
                  setTransferTicket(tk)
                  setTransferOpen(true)
                }}
                onPrintTicket={(tk) => {
                  setReceiptTicket(tk)
                  setReceiptOpen(true)
                }}
              />
            )}

            {tab === 'queue' && (
              <QueueBoardTab
                site={activeSite}
                queues={queues}
                windows={windows}
                selectedWindowId={selectedWindowId}
                tickets={tickets}
                onFilterChange={setTicketFilters}
                onRefresh={() => void loadSiteData(activeSite.id)}
                onOpenProxyTake={() => setProxyOpen(true)}
                onOpenTransfer={(tk) => {
                  setTransferTicket(tk)
                  setTransferOpen(true)
                }}
                onOpenPriority={(tk) => {
                  setPriorityTicket(tk)
                  setPriorityOpen(true)
                }}
                onPrintTicket={(tk) => {
                  setReceiptTicket(tk)
                  setReceiptOpen(true)
                }}
              />
            )}

            {tab === 'sites' && (
              <SitesScreensTab
                sites={sites}
                site={activeSite}
                queues={queues}
                windows={windows}
                grants={grants}
                onSelectSite={setSelectedSiteId}
                onRefresh={handleRefreshAll}
                onCreateSite={() => {
                  setEditingSite(null)
                  setSiteDrawerOpen(true)
                }}
                onEditSite={(s) => {
                  setEditingSite(s)
                  setSiteDrawerOpen(true)
                }}
                onAddQueue={() => {
                  setEditingQueue(null)
                  setQueueDrawerOpen(true)
                }}
                onEditQueue={(q) => {
                  setEditingQueue(q)
                  setQueueDrawerOpen(true)
                }}
                onAddWindow={() => {
                  setEditingWindow(null)
                  setWindowDrawerOpen(true)
                }}
                onEditWindow={(w) => {
                  setEditingWindow(w)
                  setWindowDrawerOpen(true)
                }}
                onOpenCSVImport={() => setCsvDrawerOpen(true)}
                onCreateGrant={() => setGrantDrawerOpen(true)}
                onShareGrant={(g) => {
                  setShareGrant(g)
                  setShareModalOpen(true)
                }}
              />
            )}

            {tab === 'reports' && <ReportsTab site={activeSite} />}
          </>
        )}
      </main>

      {/* Independent <Suspense> per lazy Drawer / Modal so opening one never hides another */}
      {activeSite && (
        <>
          <Suspense fallback={null}>
            <ProxyTakeDrawer
              open={proxyOpen}
              onOpenChange={setProxyOpen}
              siteId={activeSite.id}
              queues={queues}
              onIssued={(tk) => {
                void loadSiteData(activeSite.id)
                setReceiptTicket(tk)
              }}
            />
          </Suspense>

          <Suspense fallback={null}>
            <TransferDrawer
              open={transferOpen}
              onOpenChange={setTransferOpen}
              ticket={transferTicket}
              queues={queues}
              windows={windows}
              onTransferred={() => void loadSiteData(activeSite.id)}
            />
          </Suspense>

          <Suspense fallback={null}>
            <PriorityDrawer
              open={priorityOpen}
              onOpenChange={setPriorityOpen}
              ticket={priorityTicket}
              onUpdated={() => void loadSiteData(activeSite.id)}
            />
          </Suspense>

          <Suspense fallback={null}>
            <QueueEditDrawer
              open={queueDrawerOpen}
              onOpenChange={setQueueDrawerOpen}
              siteId={activeSite.id}
              queue={editingQueue}
              onSaved={() => void loadSiteData(activeSite.id)}
            />
          </Suspense>

          <Suspense fallback={null}>
            <WindowEditDrawer
              open={windowDrawerOpen}
              onOpenChange={setWindowDrawerOpen}
              siteId={activeSite.id}
              windowItem={editingWindow}
              queues={queues}
              onSaved={() => void loadSiteData(activeSite.id)}
            />
          </Suspense>

          <Suspense fallback={null}>
            <CSVImportDrawer
              open={csvDrawerOpen}
              onOpenChange={setCsvDrawerOpen}
              siteId={activeSite.id}
              onImported={() => void loadSiteData(activeSite.id)}
            />
          </Suspense>

          <Suspense fallback={null}>
            <GrantDrawer
              open={grantDrawerOpen}
              onOpenChange={setGrantDrawerOpen}
              siteId={activeSite.id}
              onCreated={(g) => {
                void loadSiteData(activeSite.id)
                setShareGrant(g)
                setShareModalOpen(true)
              }}
            />
          </Suspense>

          <Suspense fallback={null}>
            <ShareEmbedModal
              open={shareModalOpen}
              onOpenChange={setShareModalOpen}
              grant={shareGrant}
            />
          </Suspense>

          <Suspense fallback={null}>
            <ReceiptPrintModal
              open={receiptOpen}
              onOpenChange={setReceiptOpen}
              ticket={receiptTicket}
              site={activeSite}
            />
          </Suspense>
        </>
      )}

      <Suspense fallback={null}>
        <SiteDrawer
          open={siteDrawerOpen}
          onOpenChange={setSiteDrawerOpen}
          site={editingSite}
          departments={departments}
          onSaved={(saved) => {
            void loadBootstrap()
            setSelectedSiteId(saved.id)
          }}
        />
      </Suspense>
    </div>
  )
}

export function App() {
  const pub = parsePublicRoute()
  return (
    <I18nProvider>
      <HostProvider>
        {pub.kind === 'screen' ? (
          <PublicScreenPage token={pub.token} />
        ) : pub.kind === 'kiosk' ? (
          <PublicKioskPage token={pub.token} />
        ) : pub.kind === 'ticket' ? (
          <PublicTicketPage token={pub.token} />
        ) : (
          <WorkspaceApp />
        )}
      </HostProvider>
    </I18nProvider>
  )
}

export default App
