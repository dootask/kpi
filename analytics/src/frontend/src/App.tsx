import { useCallback, useEffect, useMemo, useState } from 'react'
import { Toaster } from 'sonner'
import {
  Activity,
  BarChart3,
  FileBarChart2,
  Filter,
  Globe,
  Lock,
  LockOpen,
  RefreshCw,
  Terminal,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DebuggerDrawer } from '@/components/DebuggerDrawer'
import { EventSpecDrawer } from '@/components/EventSpecDrawer'
import { FunnelBuilderDrawer } from '@/components/FunnelBuilderDrawer'
import { ShareModal } from '@/components/ShareModal'
import { AlertDrawer } from '@/components/AlertDrawer'
import { SiteDrawer } from '@/components/SiteDrawer'
import { HistoricalImportDrawer } from '@/components/HistoricalImportDrawer'
import { OverviewPage } from '@/pages/OverviewPage'
import { EventsPage } from '@/pages/EventsPage'
import { FunnelsCohortsPage } from '@/pages/FunnelsCohortsPage'
import { ReportsPage } from '@/pages/ReportsPage'
import { SitesPage } from '@/pages/SitesPage'
import { PublicReportPage } from '@/pages/PublicReportPage'
import { api } from '@/lib/api'
import {
  confirmAction,
  initHostBridge,
  isInHost,
  openHostAddTask,
  pickGroupFromHost,
  showToast,
} from '@/lib/host'
import { getDict, resolveLang, type Lang } from '@/lib/i18n'
import { daysAgoIso, todayIso } from '@/lib/utils'
import type {
  AlertRule,
  CohortResult,
  EventRecord,
  EventSpec,
  FunnelRunResult,
  FunnelSpec,
  ImportRun,
  IngestHealthSummary,
  ReportGrant,
  SavedView,
  Site,
  SiteSummary,
} from '@/lib/types'

type TabKey = 'overview' | 'events' | 'funnels' | 'reports' | 'sites'

function extractPublicToken(): string | null {
  const m = window.location.pathname.match(/\/p\/([^/]+)/)
  return m ? decodeURIComponent(m[1]) : null
}

export function App() {
  const publicToken = useMemo(() => extractPublicToken(), [])
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  )
  const [lang, setLang] = useState<Lang>(() => {
    const sp = new URLSearchParams(window.location.search)
    return resolveLang(sp.get('lang') || navigator.language)
  })
  const dict = useMemo(() => getDict(lang), [lang])

  // Bridge host SDK
  const [bridgeReady, setBridgeReady] = useState(false)
  useEffect(() => {
    let dispose = () => {}
    initHostBridge({
      onTheme: setTheme,
      onLang: setLang,
    }).then((cleanup) => {
      dispose = cleanup
      setBridgeReady(true)
    })
    return () => dispose()
  }, [])

  if (publicToken) {
    return (
      <>
        <PublicReportPage token={publicToken} />
        <Toaster theme={theme} position="top-center" />
      </>
    )
  }

  return (
    <WorkspaceApp
      bridgeReady={bridgeReady}
      theme={theme}
      lang={lang}
      dict={dict}
    />
  )
}

function WorkspaceApp({
  bridgeReady,
  theme,
  lang,
  dict,
}: {
  bridgeReady: boolean
  theme: 'light' | 'dark'
  lang: Lang
  dict: ReturnType<typeof getDict>
}) {
  const [tab, setTab] = useState<TabKey>('overview')
  const [sites, setSites] = useState<Site[]>([])
  const [siteId, setSiteId] = useState('')
  const [datePreset, setDatePreset] = useState<'7d' | '14d' | '30d' | 'custom'>('14d')
  const [dateFrom, setDateFrom] = useState(() => daysAgoIso(13))
  const [dateTo, setDateTo] = useState(() => todayIso())
  const [suppressSmall, setSuppressSmall] = useState(true)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [authError, setAuthError] = useState('')

  // Domain state
  const [summary, setSummary] = useState<SiteSummary | null>(null)
  const [eventSpecs, setEventSpecs] = useState<EventSpec[]>([])
  const [recentEvents, setRecentEvents] = useState<EventRecord[]>([])
  const [eventFilter, setEventFilter] = useState('')
  const [ingestHealth, setIngestHealth] = useState<IngestHealthSummary | null>(null)
  const [funnels, setFunnels] = useState<FunnelSpec[]>([])
  const [selectedFunnelId, setSelectedFunnelId] = useState('')
  const [funnelResult, setFunnelResult] = useState<FunnelRunResult | null>(null)
  const [cohort, setCohort] = useState<CohortResult | null>(null)
  const [shares, setShares] = useState<ReportGrant[]>([])
  const [alerts, setAlerts] = useState<AlertRule[]>([])
  const [imports, setImports] = useState<ImportRun[]>([])
  const [views, setViews] = useState<SavedView[]>([])

  // Drawers & modals
  const [debuggerOpen, setDebuggerOpen] = useState(false)
  const [debuggerSite, setDebuggerSite] = useState<Site | null>(null)
  const [specDrawerOpen, setSpecDrawerOpen] = useState(false)
  const [editingSpec, setEditingSpec] = useState<EventSpec | null>(null)
  const [funnelDrawerOpen, setFunnelDrawerOpen] = useState(false)
  const [editingFunnel, setEditingFunnel] = useState<FunnelSpec | null>(null)
  const [shareModalOpen, setShareModalOpen] = useState(false)
  const [inspectGrant, setInspectGrant] = useState<ReportGrant | null>(null)
  const [alertDrawerOpen, setAlertDrawerOpen] = useState(false)
  const [editingAlert, setEditingAlert] = useState<AlertRule | null>(null)
  const [siteDrawerOpen, setSiteDrawerOpen] = useState(false)
  const [editingSite, setEditingSite] = useState<Site | null>(null)
  const [importDrawerOpen, setImportDrawerOpen] = useState(false)

  const activeSite = useMemo(
    () => sites.find((s) => s.id === siteId) || sites[0] || null,
    [sites, siteId],
  )

  const loadSites = useCallback(async (preferId?: string) => {
    try {
      setAuthError('')
      const res = await api.listSites()
      const list = res.sites || []
      setSites(list)
      setSiteId((prev) => {
        if (preferId && list.some((s) => s.id === preferId)) return preferId
        if (prev && list.some((s) => s.id === prev)) return prev
        return list[0]?.id || ''
      })
    } catch (err) {
      const e = err as Error & { status?: number }
      if (e.status === 401) {
        setAuthError('请在工作台登录后打开转化分析应用。 / Please open Product Analytics from the workspace.')
      } else {
        showToast('error', e.message)
      }
    }
  }, [])

  useEffect(() => {
    if (!bridgeReady) return
    void loadSites()
  }, [bridgeReady, loadSites])

  const loadSiteData = useCallback(async () => {
    if (!siteId) return
    setLoading(true)
    try {
      const [sum, evData, health, fnList, coh, shrList, alList, impList, vwList] =
        await Promise.all([
          api.getSummary(siteId, dateFrom, dateTo, suppressSmall),
          api.getEvents(siteId, dateFrom, dateTo, eventFilter),
          api.getIngestHealth(siteId, dateFrom, dateTo),
          api.listFunnels(siteId),
          api.getCohorts(siteId, dateFrom, dateTo, suppressSmall),
          api.listShares(siteId),
          api.listAlerts(siteId),
          api.listImports(siteId),
          api.listViews(siteId),
        ])
      setSummary(sum)
      setEventSpecs(evData.specs || [])
      setRecentEvents(evData.recent || [])
      setIngestHealth(health)
      const fns = fnList.funnels || []
      setFunnels(fns)
      setCohort(coh)
      setShares(shrList.shares || [])
      setAlerts(alList.alerts || [])
      setImports(impList.runs || [])
      setViews(vwList.views || [])

      const nextFunnelId =
        selectedFunnelId && fns.some((f) => f.id === selectedFunnelId)
          ? selectedFunnelId
          : fns[0]?.id || ''
      setSelectedFunnelId(nextFunnelId)
      if (nextFunnelId) {
        const fRes = await api.runFunnel(siteId, nextFunnelId, dateFrom, dateTo, suppressSmall)
        setFunnelResult(fRes)
      } else {
        setFunnelResult(null)
      }
      setHasLoaded(true)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load analytics')
    } finally {
      setLoading(false)
    }
  }, [siteId, dateFrom, dateTo, suppressSmall, eventFilter, selectedFunnelId])

  useEffect(() => {
    if (siteId) {
      void loadSiteData()
    }
  }, [loadSiteData, siteId])

  const handlePresetChange = (preset: string) => {
    const p = preset as '7d' | '14d' | '30d' | 'custom'
    setDatePreset(p)
    if (p === '7d') {
      setDateFrom(daysAgoIso(6))
      setDateTo(todayIso())
    } else if (p === '14d') {
      setDateFrom(daysAgoIso(13))
      setDateTo(todayIso())
    } else if (p === '30d') {
      setDateFrom(daysAgoIso(29))
      setDateTo(todayIso())
    }
  }

  const handleSelectFunnel = async (fid: string) => {
    setSelectedFunnelId(fid)
    if (!siteId || !fid) return
    try {
      const res = await api.runFunnel(siteId, fid, dateFrom, dateTo, suppressSmall)
      setFunnelResult(res)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Funnel run failed')
    }
  }

  const handleDeleteSpec = async (sp: EventSpec) => {
    const ok = await confirmAction({
      title: dict.common.confirmDeleteTitle,
      content: `${sp.displayName} (${sp.eventName})`,
      confirmText: dict.common.delete,
      cancelText: dict.common.cancel,
      danger: true,
    })
    if (!ok) return
    try {
      await api.deleteEventSpec(siteId, sp.id)
      showToast('success', dict.common.delete)
      void loadSiteData()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Delete failed')
    }
  }

  const handleDuplicateFunnel = async (f: FunnelSpec) => {
    try {
      const created = await api.createFunnel(siteId, {
        name: `${f.name} (Copy)`,
        description: f.description,
        steps: f.steps,
        windowMinutes: f.windowMinutes,
      })
      setSelectedFunnelId(created.id)
      showToast('success', dict.common.duplicate)
      void loadSiteData()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Duplicate failed')
    }
  }

  const handleDeleteFunnel = async (f: FunnelSpec) => {
    const ok = await confirmAction({
      title: dict.common.confirmDeleteTitle,
      content: f.name,
      confirmText: dict.common.delete,
      cancelText: dict.common.cancel,
      danger: true,
    })
    if (!ok) return
    try {
      await api.deleteFunnel(siteId, f.id)
      showToast('success', dict.common.delete)
      void loadSiteData()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Delete failed')
    }
  }

  const handleCreateTaskFromFunnel = async (res: FunnelRunResult) => {
    const deltaStr =
      res.conversionDeltaPct !== null
        ? `${res.conversionDeltaPct >= 0 ? '+' : ''}${res.conversionDeltaPct.toFixed(1)}pp`
        : '—'
    const rateStr = res.overallConversion !== null ? `${res.overallConversion.toFixed(1)}%` : '< 10 (Suppressed)'
    const ok = await openHostAddTask({
      title: `[转化跟进] ${res.funnelName} (${rateStr})`,
      lines: [
        `站点：${activeSite?.name || res.siteId}`,
        `漏斗：${res.funnelName}`,
        `时间窗：${res.dateFrom} ~ ${res.dateTo}`,
        `整体转化率：${rateStr}（同期变化：${deltaStr}）`,
        '',
        '请排查各步骤流失原因并制定优化方案。',
      ],
    })
    if (!ok) {
      showToast('info', isInHost() ? '已取消创建任务' : '仅在工作台宿主内支持一键创建任务')
    }
  }

  const handleSendDigest = async () => {
    if (!activeSite) return
    let dialogId = activeSite.notifyDialogId
    if (dialogId <= 0 && isInHost()) {
      const picked = await pickGroupFromHost()
      if (!picked) return
      dialogId = picked.dialogId
    }
    try {
      const res = await api.sendWeeklyDigest(activeSite.id, {
        dialogId,
        dateFrom,
        dateTo,
      })
      showToast(
        'success',
        res.sent ? '周摘要已发送至指定群组' : '已生成周摘要（未绑定群组或独立模式）',
      )
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Send digest failed')
    }
  }

  const handleRevokeShare = async (g: ReportGrant) => {
    const ok = await confirmAction({
      title: dict.reports.revokeShare,
      content: dict.reports.revokeConfirm,
      confirmText: dict.reports.revokeShare,
      cancelText: dict.common.cancel,
      danger: true,
    })
    if (!ok) return
    try {
      await api.revokeShare(siteId, g.id)
      showToast('success', dict.common.revoked)
      void loadSiteData()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Revoke failed')
    }
  }

  const handleDeleteAlert = async (r: AlertRule) => {
    const ok = await confirmAction({
      title: dict.common.confirmDeleteTitle,
      content: r.name,
      confirmText: dict.common.delete,
      cancelText: dict.common.cancel,
      danger: true,
    })
    if (!ok) return
    try {
      await api.deleteAlert(siteId, r.id)
      showToast('success', dict.common.delete)
      void loadSiteData()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Delete failed')
    }
  }

  const handleEvaluateAlert = async (r: AlertRule) => {
    try {
      const ev = await api.evaluateAlert(siteId, r.id)
      showToast(ev.triggered ? 'warning' : 'success', ev.summary)
      void loadSiteData()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Evaluation failed')
    }
  }

  const handleSaveView = async () => {
    if (!siteId) return
    try {
      await api.createView(siteId, {
        name: `${activeSite?.name || 'View'} (${dateFrom} ~ ${dateTo})`,
        tab,
        filters: { from: dateFrom, to: dateTo, suppress: suppressSmall ? 'true' : 'false' },
      })
      showToast('success', dict.common.save)
      void loadSiteData()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Save view failed')
    }
  }

  const handleDeleteSite = async (s: Site) => {
    const ok = await confirmAction({
      title: dict.common.confirmDeleteTitle,
      content: dict.sites.deleteSiteConfirm,
      confirmText: dict.common.delete,
      cancelText: dict.common.cancel,
      danger: true,
    })
    if (!ok) return
    try {
      await api.deleteSite(s.id)
      showToast('success', dict.common.delete)
      void loadSites()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Delete failed')
    }
  }

  const navItems: Array<{ key: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { key: 'overview', label: dict.tabs.overview, icon: BarChart3 },
    { key: 'events', label: dict.tabs.events, icon: Activity },
    { key: 'funnels', label: dict.tabs.funnels, icon: Filter },
    { key: 'reports', label: dict.tabs.reports, icon: FileBarChart2 },
    { key: 'sites', label: dict.tabs.sites, icon: Globe },
  ]

  return (
    <div className="flex min-h-screen flex-col">
      {/* Transparent Header aligned with host capsule */}
      <header className="pa-header shrink-0 no-print">
        <div className="flex min-w-0 items-center gap-3">
          {/* Flat solid 28x28 app icon + title */}
          <div className="flex shrink-0 items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2B8A6E]">
              <BarChart3 className="h-4 w-4 text-white" />
            </span>
            <span className="truncate text-[15px] font-semibold text-[var(--text)]">
              {dict.appName}
            </span>
          </div>

          {/* Desktop segmented tabs (concentric rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
          <nav className="hidden rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex">
            {navItems.map((item) => {
              const Icon = item.icon
              const active = tab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors select-none ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              )
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {activeSite && (
            <button
              type="button"
              onClick={() => {
                setDebuggerSite(activeSite)
                setDebuggerOpen(true)
              }}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] pa-row-hover whitespace-nowrap"
            >
              <Terminal className="h-3.5 w-3.5 text-[var(--primary-text)]" />
              <span className="hidden sm:inline">{dict.common.sdkDebugger}</span>
            </button>
          )}
        </div>
      </header>

      {/* Mobile separate primary tab bar (< 768px) */}
      <div className="shrink-0 overflow-x-auto bg-transparent px-4 pt-0 pb-3 md:hidden no-print">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          {navItems.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] items-center rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors select-none ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                {item.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main full-width workspace */}
      <main className="min-h-0 flex-1 px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {authError ? (
          <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-sm text-[var(--text-2)]">
            {authError}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Persistent global Site & Date Range toolbar */}
            {sites.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 no-print">
                <div className="flex flex-wrap items-center gap-2">
                  <AppSelect
                    variant="pill"
                    active
                    value={siteId}
                    onValueChange={setSiteId}
                    options={sites.map((s) => ({ value: s.id, label: s.name }))}
                  />
                  <AppSelect
                    variant="pill"
                    value={datePreset}
                    onValueChange={handlePresetChange}
                    options={[
                      { value: '7d', label: dict.dateRanges['7d'] },
                      { value: '14d', label: dict.dateRanges['14d'] },
                      { value: '30d', label: dict.dateRanges['30d'] },
                      { value: 'custom', label: dict.dateRanges.custom },
                    ]}
                  />
                  {datePreset === 'custom' && (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="date"
                        className="pa-input pa-input-surface w-34 text-xs"
                        value={dateFrom}
                        onChange={(e) => setDateFrom(e.target.value)}
                      />
                      <span className="text-xs text-[var(--text-3)]">~</span>
                      <input
                        type="date"
                        className="pa-input pa-input-surface w-34 text-xs"
                        value={dateTo}
                        onChange={(e) => setDateTo(e.target.value)}
                      />
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSuppressSmall((v) => !v)}
                    className={`inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                      suppressSmall
                        ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                        : 'bg-[var(--block)] text-[var(--text-2)] pa-row-hover'
                    }`}
                    title={dict.common.suppressedHint}
                  >
                    {suppressSmall ? <Lock className="h-3.5 w-3.5" /> : <LockOpen className="h-3.5 w-3.5" />}
                    <span>{suppressSmall ? dict.common.privacyModeOn : dict.common.privacyModeOff}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadSiteData()}
                    className="inline-flex h-8 w-8 pointer-coarse:h-10 pointer-coarse:w-10 items-center justify-center rounded-full bg-[var(--block)] text-[var(--text-2)] pa-row-hover"
                    aria-label={dict.common.refresh}
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loading && hasLoaded ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>
            )}

            {/* Tab views */}
            {tab === 'overview' && (
              <OverviewPage
                site={activeSite}
                summary={summary}
                loading={loading && !hasLoaded}
                dict={dict}
                onExportCsv={() => {
                  if (!activeSite) return
                  api
                    .downloadChannelsCSV(activeSite.id, dateFrom, dateTo, suppressSmall)
                    .catch((e) => showToast('error', String(e)))
                }}
                onOpenShare={() => {
                  setInspectGrant(null)
                  setShareModalOpen(true)
                }}
                onSendDigest={handleSendDigest}
              />
            )}

            {tab === 'events' && (
              <EventsPage
                specs={eventSpecs}
                recent={recentEvents}
                health={ingestHealth}
                eventFilter={eventFilter}
                onEventFilterChange={setEventFilter}
                dict={dict}
                onNewSpec={() => {
                  setEditingSpec(null)
                  setSpecDrawerOpen(true)
                }}
                onEditSpec={(sp) => {
                  setEditingSpec(sp)
                  setSpecDrawerOpen(true)
                }}
                onDeleteSpec={handleDeleteSpec}
                onOpenDebugger={() => {
                  setDebuggerSite(activeSite)
                  setDebuggerOpen(true)
                }}
              />
            )}

            {tab === 'funnels' && (
              <FunnelsCohortsPage
                funnels={funnels}
                selectedFunnelId={selectedFunnelId}
                onSelectFunnel={handleSelectFunnel}
                funnelResult={funnelResult}
                cohort={cohort}
                dict={dict}
                onNewFunnel={() => {
                  setEditingFunnel(null)
                  setFunnelDrawerOpen(true)
                }}
                onEditFunnel={(f) => {
                  setEditingFunnel(f)
                  setFunnelDrawerOpen(true)
                }}
                onDuplicateFunnel={handleDuplicateFunnel}
                onDeleteFunnel={handleDeleteFunnel}
                onCreateTaskFromFunnel={handleCreateTaskFromFunnel}
              />
            )}

            {tab === 'reports' && (
              <ReportsPage
                shares={shares}
                alerts={alerts}
                imports={imports}
                views={views}
                dict={dict}
                onNewShare={() => {
                  setInspectGrant(null)
                  setShareModalOpen(true)
                }}
                onInspectShare={(g) => {
                  setInspectGrant(g)
                  setShareModalOpen(true)
                }}
                onRevokeShare={handleRevokeShare}
                onNewAlert={() => {
                  setEditingAlert(null)
                  setAlertDrawerOpen(true)
                }}
                onEditAlert={(r) => {
                  setEditingAlert(r)
                  setAlertDrawerOpen(true)
                }}
                onDeleteAlert={handleDeleteAlert}
                onEvaluateAlert={handleEvaluateAlert}
                onOpenImport={() => setImportDrawerOpen(true)}
                onSaveView={handleSaveView}
                onApplyView={(v) => {
                  if (v.filters.from) setDateFrom(v.filters.from)
                  if (v.filters.to) setDateTo(v.filters.to)
                  setDatePreset('custom')
                  setTab((v.tab as TabKey) || 'overview')
                }}
                onDeleteView={async (v) => {
                  await api.deleteView(siteId, v.id)
                  void loadSiteData()
                }}
              />
            )}

            {tab === 'sites' && (
              <SitesPage
                sites={sites}
                activeSiteId={siteId}
                dict={dict}
                onSelectSite={(id) => {
                  setSiteId(id)
                  setTab('overview')
                }}
                onNewSite={() => {
                  setEditingSite(null)
                  setSiteDrawerOpen(true)
                }}
                onEditSite={(s) => {
                  setEditingSite(s)
                  setSiteDrawerOpen(true)
                }}
                onOpenDebugger={(s) => {
                  setDebuggerSite(s)
                  setDebuggerOpen(true)
                }}
                onDeleteSite={handleDeleteSite}
              />
            )}
          </div>
        )}
      </main>

      {/* Drawers & Modals */}
      <DebuggerDrawer
        open={debuggerOpen}
        onOpenChange={setDebuggerOpen}
        site={debuggerSite || activeSite}
        dict={dict}
        onEventSent={() => void loadSiteData()}
      />

      {activeSite && (
        <>
          <EventSpecDrawer
            open={specDrawerOpen}
            onOpenChange={setSpecDrawerOpen}
            siteId={activeSite.id}
            spec={editingSpec}
            dict={dict}
            onSaved={() => void loadSiteData()}
          />
          <FunnelBuilderDrawer
            open={funnelDrawerOpen}
            onOpenChange={setFunnelDrawerOpen}
            siteId={activeSite.id}
            funnel={editingFunnel}
            eventSpecs={eventSpecs}
            dict={dict}
            onSaved={(id) => {
              if (id) setSelectedFunnelId(id)
              void loadSiteData()
            }}
          />
          <ShareModal
            open={shareModalOpen}
            onOpenChange={setShareModalOpen}
            siteId={activeSite.id}
            siteName={activeSite.name}
            dateFrom={dateFrom}
            dateTo={dateTo}
            funnels={funnels}
            existingGrant={inspectGrant}
            dict={dict}
            lang={lang}
            onCreated={() => void loadSiteData()}
          />
          <AlertDrawer
            open={alertDrawerOpen}
            onOpenChange={setAlertDrawerOpen}
            siteId={activeSite.id}
            rule={editingAlert}
            funnels={funnels}
            dict={dict}
            onSaved={() => void loadSiteData()}
          />
          <HistoricalImportDrawer
            open={importDrawerOpen}
            onOpenChange={setImportDrawerOpen}
            siteId={activeSite.id}
            dict={dict}
            onImported={() => void loadSiteData()}
          />
        </>
      )}

      <SiteDrawer
        open={siteDrawerOpen}
        onOpenChange={setSiteDrawerOpen}
        site={editingSite}
        dict={dict}
        onSaved={(newId) => void loadSites(newId)}
      />

      <Toaster theme={theme} position="top-center" />
    </div>
  )
}

export default App
