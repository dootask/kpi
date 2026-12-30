import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  FileUp,
  Filter,
  Plus,
  RefreshCw,
  Rss,
  ShieldAlert,
  Tag,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { ChannelDrawer } from '@/components/ChannelDrawer'
import { DigestDrawer } from '@/components/DigestDrawer'
import { OpmlDrawer } from '@/components/OpmlDrawer'
import { RuleDrawer } from '@/components/RuleDrawer'
import { ShareModal } from '@/components/ShareModal'
import { SourceDrawer } from '@/components/SourceDrawer'
import { CountPill } from '@/components/StatusBadge'
import { TriageDrawer } from '@/components/TriageDrawer'
import { api } from '@/lib/api'
import { showToast, useHost } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { PublicSharePage } from '@/pages/PublicSharePage'
import { ReaderTab } from '@/pages/ReaderTab'
import { RulesDigestsTab } from '@/pages/RulesDigestsTab'
import { SourcesTab } from '@/pages/SourcesTab'
import { TriageTab } from '@/pages/TriageTab'
import type {
  AnalyticsResponse,
  Channel,
  DashboardSummary,
  Department,
  DigestRun,
  Entry,
  FilterRule,
  MeUser,
  ShareGrant,
  Source,
} from '@/lib/types'

type PrimaryTab = 'reader' | 'triage' | 'sources' | 'rules'

function extractPublicToken(): string | null {
  if (typeof window === 'undefined') return null
  const m = window.location.pathname.match(/\/public\/([^/]+)/)
  return m ? decodeURIComponent(m[1]) : null
}

export function App() {
  const publicToken = extractPublicToken()
  if (publicToken) {
    return <PublicSharePage token={publicToken} />
  }
  return <WorkspaceApp />
}

function WorkspaceApp() {
  const { status: hostStatus, hosted, theme } = useHost()
  const { t, locale } = useI18n()

  const [tab, setTab] = useState<PrimaryTab>('reader')
  const [me, setMe] = useState<MeUser | null>(null)
  const [authError, setAuthError] = useState('')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(false)

  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null)
  const [channels, setChannels] = useState<Channel[]>([])
  const [departments, setDepartments] = useState<Department[]>([])
  const [sources, setSources] = useState<Source[]>([])
  const [entries, setEntries] = useState<Entry[]>([])
  const [rules, setRules] = useState<FilterRule[]>([])
  const [digests, setDigests] = useState<DigestRun[]>([])
  const [shares, setShares] = useState<ShareGrant[]>([])
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null)

  // Reader & Triage filter state
  const [selectedChannelId, setSelectedChannelId] = useState('all')
  const [selectedSourceId, setSelectedSourceId] = useState('all')
  const [filterMode, setFilterMode] = useState<'all' | 'unread' | 'starred'>('all')
  const [triageStatus, setTriageStatus] = useState('all')
  const [priority, setPriority] = useState('all')
  const [searchQuery, setSearchQuery] = useState('')

  // Drawers & Modals (each kept mounted cleanly with frozen snapshot)
  const [sourceDrawerOpen, setSourceDrawerOpen] = useState(false)
  const [editingSource, setEditingSource] = useState<Source | null>(null)
  const [sourceDefaultCh, setSourceDefaultCh] = useState<string | undefined>(undefined)

  const [channelDrawerOpen, setChannelDrawerOpen] = useState(false)
  const [editingChannel, setEditingChannel] = useState<Channel | null>(null)

  const [opmlDrawerOpen, setOpmlDrawerOpen] = useState(false)

  const [triageDrawerOpen, setTriageDrawerOpen] = useState(false)
  const [triageEntry, setTriageEntry] = useState<Entry | null>(null)

  const [ruleDrawerOpen, setRuleDrawerOpen] = useState(false)
  const [editingRule, setEditingRule] = useState<FilterRule | null>(null)

  const [digestDrawerOpen, setDigestDrawerOpen] = useState(false)
  const [editingDigest, setEditingDigest] = useState<DigestRun | null>(null)

  const [shareModalOpen, setShareModalOpen] = useState(false)
  const [activeShare, setActiveShare] = useState<ShareGrant | null>(null)
  const [deepLinkEntryId, setDeepLinkEntryId] = useState('')
  const deepLinkConsumed = useRef(false)

  const loadEntries = useCallback(async () => {
    try {
      const res = await api.listEntries({
        channel_id: selectedChannelId,
        source_id: tab === 'reader' ? selectedSourceId : 'all',
        unread_only: tab === 'reader' && filterMode === 'unread',
        starred_only: tab === 'reader' && filterMode === 'starred',
        triage_status: tab === 'triage' ? triageStatus : 'all',
        priority: tab === 'triage' ? priority : 'all',
        q: searchQuery,
        limit: 80,
      })
      setEntries(res.items)
    } catch {
      // handled at workspace level
    }
  }, [
    selectedChannelId,
    selectedSourceId,
    filterMode,
    triageStatus,
    priority,
    searchQuery,
    tab,
  ])

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [meRes, dashRes, srcRes, rulRes, digRes, shrRes, anaRes] =
        await Promise.all([
          api.getMe(),
          api.getDashboard(),
          api.listSources(),
          api.listRules(),
          api.listDigests(),
          api.listShares(),
          api.getAnalytics(),
        ])
      setMe(meRes.user)
      setDashboard(dashRes)
      setChannels(dashRes.channels)
      setSources(srcRes)
      setRules(rulRes)
      setDigests(digRes)
      setShares(shrRes)
      setAnalytics(anaRes)
      setAuthError('')
      setHasLoaded(true)
      api
        .getDepartments()
        .then(setDepartments)
        .catch(() => {})
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to connect to feeds service',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (hostStatus === 'loading') return
    void loadAll()
  }, [hostStatus, loadAll])

  useEffect(() => {
    if (!hasLoaded) return
    const timer = window.setTimeout(() => {
      void loadEntries()
    }, 120)
    return () => window.clearTimeout(timer)
  }, [hasLoaded, loadEntries])

  // Consume deep-link query params from global unified search
  useEffect(() => {
    if (!hasLoaded || deepLinkConsumed.current) return
    const sp = new URLSearchParams(window.location.search)
    const tabParam = sp.get('tab')
    const entryId = sp.get('entry_id')
    const channelId = sp.get('channel_id')
    const sourceId = sp.get('source_id')

    if (!tabParam && !entryId && !channelId && !sourceId) return
    deepLinkConsumed.current = true
    for (const k of ['tab', 'entry_id', 'channel_id', 'source_id']) {
      sp.delete(k)
    }
    const nextUrl = `${window.location.pathname}${sp.toString() ? `?${sp.toString()}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    if (channelId) {
      setSelectedChannelId(channelId)
    }
    if (sourceId) {
      setSelectedSourceId(sourceId)
    }
    if (entryId) {
      setTab('reader')
      setDeepLinkEntryId(entryId)
    } else if (
      tabParam === 'reader' ||
      tabParam === 'triage' ||
      tabParam === 'sources' ||
      tabParam === 'rules'
    ) {
      setTab(tabParam)
    }
  }, [hasLoaded])

  const refreshEverything = useCallback(() => {
    void loadAll()
    void loadEntries()
  }, [loadAll, loadEntries])

  const handleQuickClaim = async (entry: Entry) => {
    try {
      await api.updateTriage(entry.id, {
        status: 'claimed',
        assignee_id: me?.id ?? 0,
        assignee_name: me?.nickname ?? '',
        assignee_avatar: me?.avatar ?? '',
        priority: entry.triage.priority,
        note: entry.triage.note,
        version: entry.triage.version,
      })
      void showToast('success', locale === 'zh' ? '已认领该条目' : 'Entry claimed')
      refreshEverything()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Claim failed')
    }
  }

  const canManageEntryChannel = (entry: Entry | null) => {
    if (!entry || !me) return false
    if (me.is_admin) return true
    const ch = channels.find((c) => c.id === entry.channel_id)
    if (!ch) return false
    if (ch.visibility === 'personal') return ch.owner_user_id === me.id
    return (ch.editor_ids || []).includes(me.id)
  }

  const tabs: Array<{
    key: PrimaryTab
    label: string
    icon: typeof BookOpen
    badge?: number
    tone?: 'brand' | 'warning' | 'danger'
  }> = [
    {
      key: 'reader',
      label: t('tabReader'),
      icon: BookOpen,
      badge: dashboard?.unread_count ?? 0,
      tone: 'brand',
    },
    {
      key: 'triage',
      label: t('tabTriage'),
      icon: Tag,
      badge: dashboard?.pending_triage ?? 0,
      tone: 'warning',
    },
    {
      key: 'sources',
      label: t('tabSources'),
      icon: Rss,
      badge: (dashboard?.backoff_sources ?? 0) + (dashboard?.paused_sources ?? 0),
      tone: 'danger',
    },
    {
      key: 'rules',
      label: t('tabRules'),
      icon: Filter,
    },
  ]

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      {!hosted && (
        <Toaster
          position="top-center"
          theme={theme}
          richColors
          offset={16}
        />
      )}

      {/* Transparent Full-Width Header aligned with Host Capsule */}
      <header className="fd-app-header">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[#0284C7] text-white">
            <Rss className="h-4 w-4" />
          </div>
          <span className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
            {t('appName')}
          </span>
        </div>

        {/* Desktop Concentric Segmented Tabs (R_outer=12, p-0.5, R_inner=10, h-28 => 32px) */}
        <nav
          aria-label="Primary Tabs"
          className="ml-2 hidden shrink-0 items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
        >
          {tabs.map((item) => {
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
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="leading-none">{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <CountPill count={item.badge} tone={item.tone} />
                )}
              </button>
            )
          })}
        </nav>

        {/* Right Header Actions aligned to Capsule Height */}
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={refreshEverything}
            className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] fd-hover-fill hover:text-[var(--text)]"
            aria-label={t('refresh')}
            title={t('refresh')}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setOpmlDrawerOpen(true)}
            className="hidden h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] fd-hover-fill hover:text-[var(--text)] sm:inline-flex"
          >
            <FileUp className="h-3.5 w-3.5 shrink-0" />
            <span className="leading-none whitespace-nowrap">OPML</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingSource(null)
              setSourceDefaultCh(
                selectedChannelId !== 'all' ? selectedChannelId : undefined,
              )
              setSourceDrawerOpen(true)
            }}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white fd-hover-primary"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="leading-none whitespace-nowrap">
              {locale === 'zh' ? '订阅' : 'Add'}
            </span>
          </button>
        </div>
      </header>

      {/* Mobile Primary Tab Strip (< 768px) */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="fd-no-scrollbar flex w-full overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] flex-1 shrink-0 items-center justify-center gap-1 rounded-[10px] px-2.5 text-xs font-medium transition-colors whitespace-nowrap select-none ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <span className="leading-none">{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <CountPill count={item.badge} tone={item.tone} />
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Content Area (Desktop pt-4 px-6, Mobile pt-0 px-4) */}
      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {authError && !hasLoaded ? (
          <div className="mx-auto my-auto max-w-md rounded-2xl bg-[var(--block)] p-6 text-center">
            <ShieldAlert className="mx-auto mb-3 h-8 w-8 text-[var(--warning-text)]" />
            <h2 className="text-sm font-semibold text-[var(--text)]">
              {locale === 'zh' ? '请在工作台内打开资讯雷达' : 'Open inside Workspace'}
            </h2>
            <p className="mt-1.5 text-xs text-[var(--text-3)]">{authError}</p>
            <button
              type="button"
              onClick={refreshEverything}
              className="mt-4 inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white fd-hover-primary"
            >
              {t('refresh')}
            </button>
          </div>
        ) : (
          <>
            {tab === 'reader' && (
              <ReaderTab
                channels={channels}
                sources={sources}
                entries={entries}
                loading={loading}
                selectedChannelId={selectedChannelId}
                onSelectChannel={setSelectedChannelId}
                selectedSourceId={selectedSourceId}
                onSelectSource={setSelectedSourceId}
                filterMode={filterMode}
                onFilterModeChange={setFilterMode}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                onEntriesChanged={refreshEverything}
                onOpenTriage={(ent) => {
                  setTriageEntry(ent)
                  setTriageDrawerOpen(true)
                }}
                deepLinkEntryId={deepLinkEntryId}
                onDeepLinkEntryHandled={() => setDeepLinkEntryId('')}
              />
            )}
            {tab === 'triage' && (
              <TriageTab
                channels={channels}
                entries={entries}
                dashboard={dashboard}
                loading={loading}
                channelId={selectedChannelId}
                onChannelChange={setSelectedChannelId}
                triageStatus={triageStatus}
                onTriageStatusChange={setTriageStatus}
                priority={priority}
                onPriorityChange={setPriority}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                onOpenTriage={(ent) => {
                  setTriageEntry(ent)
                  setTriageDrawerOpen(true)
                }}
                onQuickClaim={(ent) => void handleQuickClaim(ent)}
              />
            )}
            {tab === 'sources' && (
              <SourcesTab
                channels={channels}
                sources={sources}
                shares={shares}
                isAdmin={Boolean(me?.is_admin)}
                onAddSource={(cid) => {
                  setEditingSource(null)
                  setSourceDefaultCh(cid)
                  setSourceDrawerOpen(true)
                }}
                onEditSource={(src) => {
                  setEditingSource(src)
                  setSourceDrawerOpen(true)
                }}
                onAddChannel={() => {
                  setEditingChannel(null)
                  setChannelDrawerOpen(true)
                }}
                onEditChannel={(ch) => {
                  setEditingChannel(ch)
                  setChannelDrawerOpen(true)
                }}
                onOpenOpml={() => setOpmlDrawerOpen(true)}
                onOpenShareModal={(g) => {
                  setActiveShare(g)
                  setShareModalOpen(true)
                }}
                onRefreshAll={refreshEverything}
              />
            )}
            {tab === 'rules' && (
              <RulesDigestsTab
                rules={rules}
                digests={digests}
                analytics={analytics}
                isAdmin={Boolean(me?.is_admin)}
                onNewRule={() => {
                  setEditingRule(null)
                  setRuleDrawerOpen(true)
                }}
                onEditRule={(r) => {
                  setEditingRule(r)
                  setRuleDrawerOpen(true)
                }}
                onNewDigest={() => {
                  setEditingDigest(null)
                  setDigestDrawerOpen(true)
                }}
                onEditDigest={(d) => {
                  setEditingDigest(d)
                  setDigestDrawerOpen(true)
                }}
                onRefreshAll={refreshEverything}
              />
            )}
          </>
        )}
      </main>

      {/* Independent Suspense boundaries for every Drawer / Modal */}
      <Suspense fallback={null}>
        <SourceDrawer
          open={sourceDrawerOpen}
          onOpenChange={setSourceDrawerOpen}
          editing={editingSource}
          channels={channels}
          defaultChannelId={sourceDefaultCh}
          onSaved={refreshEverything}
        />
      </Suspense>
      <Suspense fallback={null}>
        <ChannelDrawer
          open={channelDrawerOpen}
          onOpenChange={setChannelDrawerOpen}
          editing={editingChannel}
          departments={departments}
          isAdmin={Boolean(me?.is_admin)}
          onSaved={refreshEverything}
        />
      </Suspense>
      <Suspense fallback={null}>
        <OpmlDrawer
          open={opmlDrawerOpen}
          onOpenChange={setOpmlDrawerOpen}
          channels={channels}
          onImported={refreshEverything}
        />
      </Suspense>
      <Suspense fallback={null}>
        <TriageDrawer
          open={triageDrawerOpen}
          onOpenChange={setTriageDrawerOpen}
          entry={triageEntry}
          canManageChannel={canManageEntryChannel(triageEntry)}
          onUpdated={() => refreshEverything()}
        />
      </Suspense>
      <Suspense fallback={null}>
        <RuleDrawer
          open={ruleDrawerOpen}
          onOpenChange={setRuleDrawerOpen}
          editing={editingRule}
          channels={channels}
          onSaved={refreshEverything}
        />
      </Suspense>
      <Suspense fallback={null}>
        <DigestDrawer
          open={digestDrawerOpen}
          onOpenChange={setDigestDrawerOpen}
          editing={editingDigest}
          channels={channels}
          onSaved={refreshEverything}
        />
      </Suspense>
      <Suspense fallback={null}>
        <ShareModal
          open={shareModalOpen}
          onOpenChange={setShareModalOpen}
          grant={activeShare}
        />
      </Suspense>
    </div>
  )
}
