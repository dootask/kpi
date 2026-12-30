import { useCallback, useEffect, useRef, useState } from 'react'
import { BarChart3, Link2, Plus, QrCode, Sliders } from 'lucide-react'
import { BatchImportDrawer } from '@/components/BatchImportDrawer'
import { LinkDetailDrawer } from '@/components/LinkDetailDrawer'
import {
  LinkFormDrawer,
  type LinkFormPrefill,
} from '@/components/LinkFormDrawer'
import { ShareQrModal } from '@/components/ShareQrModal'
import { api } from '@/lib/api'
import {
  initHostBridge,
  subscribeFallbackToast,
  type Locale,
} from '@/lib/dootask'
import { getDict, LocaleProvider } from '@/lib/i18n'
import type { LinkKpi, RiskAlertSummary, ShortLinkItem } from '@/lib/types'
import { AnalyticsView } from '@/pages/AnalyticsView'
import { LinksWorkbench } from '@/pages/LinksWorkbench'
import { PublicLinkPage } from '@/pages/PublicLinkPage'
import { UtmBuilderView } from '@/pages/UtmBuilderView'

function extractPublicCode(): string | null {
  if (typeof window === 'undefined') return null
  const p = window.location.pathname
  const m = p.match(/(?:^|\/apps\/shortlinks)\/p\/([^/]+)/)
  return m ? decodeURIComponent(m[1]) : null
}

type MainTab = 'links' | 'analytics' | 'utm'

export function App() {
  const publicCode = extractPublicCode()
  if (publicCode) {
    return <PublicLinkPage code={publicCode} />
  }
  return <WorkspaceApp />
}

function WorkspaceApp() {
  const [locale, setLocale] = useState<Locale>(() => {
    if (typeof window !== 'undefined') {
      const qs = new URLSearchParams(window.location.search)
      const lang = qs.get('lang')
      if (lang) return lang.toLowerCase().startsWith('zh') ? 'zh' : 'en'
    }
    return 'zh'
  })
  const [ready, setReady] = useState(false)
  const [activeTab, setActiveTab] = useState<MainTab>(() => {
    if (typeof window !== 'undefined') {
      const tab = new URLSearchParams(window.location.search).get('tab')?.trim()
      if (tab === 'links' || tab === 'analytics' || tab === 'utm') {
        return tab
      }
    }
    return 'links'
  })

  const [pendingDeepLink, setPendingDeepLink] = useState<{
    linkId: string
    code: string
  } | null>(() => {
    if (typeof window === 'undefined') return null
    const qs = new URLSearchParams(window.location.search)
    const linkId = (qs.get('link_id') ?? qs.get('id') ?? '').trim()
    const code = (qs.get('code') ?? '').trim()
    if (!linkId && !code) return null
    return { linkId, code }
  })
  const deepLinkFetchingRef = useRef(false)

  const [links, setLinks] = useState<ShortLinkItem[]>([])
  const [kpi, setKpi] = useState<LinkKpi>({
    totalLinks: 0,
    activeLinks: 0,
    totalClicks: 0,
    todayClicks: 0,
    activeLiveQr: 0,
  })
  const [alerts, setAlerts] = useState<RiskAlertSummary>({
    total: 0,
    brokenCount: 0,
    expiringCount: 0,
    quotaHighCount: 0,
    lowCardsCount: 0,
  })
  const [groups, setGroups] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [hasLoaded, setHasLoaded] = useState(false)

  const [search, setSearch] = useState('')
  const [modeFilter, setModeFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [groupFilter, setGroupFilter] = useState('all')
  const [riskFilter, setRiskFilter] = useState('all')

  const [formOpen, setFormOpen] = useState(false)
  const [batchOpen, setBatchOpen] = useState(false)
  const [editingLink, setEditingLink] = useState<ShortLinkItem | null>(null)
  const [formPrefill, setFormPrefill] = useState<LinkFormPrefill | null>(null)

  const [detailOpen, setDetailOpen] = useState(false)
  const [detailLink, setDetailLink] = useState<ShortLinkItem | null>(null)

  const [shareOpen, setShareOpen] = useState(false)
  const [shareLink, setShareLink] = useState<ShortLinkItem | null>(null)

  const [fallbackToast, setFallbackToast] = useState<{
    text: string
    tone: 'success' | 'error' | 'info'
  } | null>(null)

  useEffect(() => {
    subscribeFallbackToast((msg) => {
      setFallbackToast(msg)
    })
    return () => subscribeFallbackToast(null)
  }, [])

  useEffect(() => {
    if (!fallbackToast) return
    const timer = window.setTimeout(() => setFallbackToast(null), 2600)
    return () => window.clearTimeout(timer)
  }, [fallbackToast])

  useEffect(() => {
    let cleanupFn: (() => void) | null = null
    let cancelled = false
    void initHostBridge({
      onTheme: () => {},
      onLocale: (next) => {
        if (!cancelled) setLocale(next)
      },
    }).then((res) => {
      if (cancelled) {
        res.cleanup()
        return
      }
      cleanupFn = res.cleanup
      setReady(true)
    })
    return () => {
      cancelled = true
      cleanupFn?.()
    }
  }, [])

  const fetchLinks = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.listLinks({
        search: search.trim(),
        mode: modeFilter,
        status: statusFilter,
        group: groupFilter,
        risk: riskFilter,
      })
      setLinks(res.links)
      setKpi(res.kpi)
      if (res.alerts) setAlerts(res.alerts)
      setGroups(res.groups)
      setHasLoaded(true)
    } catch {
      // keep existing state on silent refresh error
    } finally {
      setLoading(false)
    }
  }, [search, modeFilter, statusFilter, groupFilter, riskFilter])

  useEffect(() => {
    if (!ready) return
    const timer = window.setTimeout(() => {
      void fetchLinks()
    }, 120)
    return () => window.clearTimeout(timer)
  }, [ready, fetchLinks])

  useEffect(() => {
    if (!ready || !pendingDeepLink) return

    const clearDeepLinkQuery = () => {
      if (typeof window === 'undefined') return
      const url = new URL(window.location.href)
      let changed = false
      for (const key of ['link_id', 'id', 'code', 'tab']) {
        if (url.searchParams.has(key)) {
          url.searchParams.delete(key)
          changed = true
        }
      }
      if (changed) {
        window.history.replaceState(
          null,
          '',
          `${url.pathname}${url.search}${url.hash}`,
        )
      }
    }

    const { linkId, code } = pendingDeepLink
    if (linkId) {
      const localMatch = links.find((l) => l.id === linkId)
      if (localMatch) {
        setActiveTab('links')
        setDetailLink(localMatch)
        setDetailOpen(true)
        setPendingDeepLink(null)
        clearDeepLinkQuery()
        return
      }
      if (deepLinkFetchingRef.current) return
      deepLinkFetchingRef.current = true
      let cancelled = false
      void api
        .getLink(linkId)
        .then((res) => {
          if (cancelled) return
          setActiveTab('links')
          setDetailLink(res.link)
          setDetailOpen(true)
          setPendingDeepLink(null)
          clearDeepLinkQuery()
        })
        .catch(() => {
          if (cancelled) return
          if (code) {
            setPendingDeepLink({ linkId: '', code })
          } else {
            setPendingDeepLink(null)
            clearDeepLinkQuery()
          }
        })
        .finally(() => {
          deepLinkFetchingRef.current = false
        })
      return () => {
        cancelled = true
      }
    }

    if (code && hasLoaded) {
      const matched = links.find(
        (l) => l.code.toLowerCase() === code.toLowerCase(),
      )
      if (matched) {
        setActiveTab('links')
        setDetailLink(matched)
        setDetailOpen(true)
      }
      setPendingDeepLink(null)
      clearDeepLinkQuery()
    }
  }, [ready, pendingDeepLink, links, hasLoaded])

  const t = getDict(locale)

  const navItems: Array<{
    key: MainTab
    label: string
    icon: typeof Link2
    count?: number
  }> = [
    { key: 'links', label: t.tabs.links, icon: Link2, count: kpi.totalLinks },
    { key: 'analytics', label: t.tabs.analytics, icon: BarChart3 },
    { key: 'utm', label: t.tabs.utm, icon: Sliders },
  ]

  const openCreateDrawer = (prefill?: LinkFormPrefill) => {
    setEditingLink(null)
    setFormPrefill(prefill ?? null)
    setFormOpen(true)
  }

  const openEditDrawer = (item: ShortLinkItem) => {
    setFormPrefill(null)
    setEditingLink(item)
    setFormOpen(true)
  }

  const openDetailById = (id: string) => {
    const found = links.find((l) => l.id === id)
    if (found) {
      setDetailLink(found)
      setDetailOpen(true)
    } else {
      void api.getLink(id).then((res) => {
        setDetailLink(res.link)
        setDetailOpen(true)
      })
    }
  }

  return (
    <LocaleProvider value={{ locale, t }}>
      <div className="flex min-h-[100dvh] w-full flex-col overflow-x-hidden bg-[var(--canvas)] text-[var(--text)]">
        {/* Transparent borderless header aligned to host capsule */}
        <header className="sl-header flex shrink-0 items-center gap-3">
          <div className="flex min-h-[var(--capsule-height,30px)] min-w-0 flex-1 items-center gap-3 md:min-h-8">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white"
                style={{ backgroundColor: '#1FA97C' }}
              >
                <QrCode className="h-4 w-4" />
              </span>
              <h1 className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
                {t.appName}
              </h1>
            </div>

            {/* Desktop Primary Segmented Tabs: concentric rounded-[12px] p-0.5 + rounded-[10px] h-[28px] */}
            <nav
              aria-label="Primary"
              className="hidden items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
            >
              {navItems.map((item) => {
                const active = activeTab === item.key
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setActiveTab(item.key)}
                    className={`inline-flex h-[28px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-[13px] transition-colors duration-150 ${
                      active
                        ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-[var(--segment-shadow)]'
                        : 'font-medium text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                  >
                    <span className="leading-none">{item.label}</span>
                    {typeof item.count === 'number' && item.count > 0 && (
                      <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                        <span>{item.count}</span>
                      </span>
                    )}
                  </button>
                )
              })}
            </nav>
          </div>

          <button
            type="button"
            onClick={() => openCreateDrawer()}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--brand)] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] md:h-8"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">{t.cta.newLink}</span>
            <span className="sm:hidden">{t.cta.newShort}</span>
          </button>
        </header>

        {/* Mobile Primary Tab Bar (< 768px) */}
        <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
          <nav
            aria-label="Mobile Primary"
            className="flex w-full items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5"
          >
            {navItems.map((item) => {
              const active = activeTab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-[10px] px-2 text-[13px] transition-colors ${
                    active
                      ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-[var(--segment-shadow)]'
                      : 'font-medium text-[var(--text-2)]'
                  }`}
                >
                  <span className="truncate leading-none">{item.label}</span>
                </button>
              )
            })}
          </nav>
        </div>

        {/* Full-width Main Workspace: Desktop px-6 pt-4 (16px below header), Mobile px-4 pt-0 */}
        <main className="w-full flex-1 px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
          {activeTab === 'links' && (
            <LinksWorkbench
              links={links}
              kpi={kpi}
              alerts={alerts}
              groups={groups}
              loading={loading}
              hasLoaded={hasLoaded}
              search={search}
              onSearchChange={setSearch}
              modeFilter={modeFilter}
              onModeFilterChange={setModeFilter}
              statusFilter={statusFilter}
              onStatusFilterChange={setStatusFilter}
              groupFilter={groupFilter}
              onGroupFilterChange={setGroupFilter}
              riskFilter={riskFilter}
              onRiskFilterChange={setRiskFilter}
              onResetFilters={() => {
                setSearch('')
                setModeFilter('all')
                setStatusFilter('all')
                setGroupFilter('all')
                setRiskFilter('all')
              }}
              onOpenBatchImport={() => setBatchOpen(true)}
              onEdit={openEditDrawer}
              onDetail={(item) => {
                setDetailLink(item)
                setDetailOpen(true)
              }}
              onShare={(item) => {
                setShareLink(item)
                setShareOpen(true)
              }}
              onRefresh={() => void fetchLinks()}
            />
          )}

          {activeTab === 'analytics' && (
            <AnalyticsView onSelectLink={openDetailById} />
          )}

          {activeTab === 'utm' && (
            <UtmBuilderView
              onCreateShortLink={(prefill) => openCreateDrawer(prefill)}
            />
          )}
        </main>

        {/* Drawers & Modals */}
        <LinkFormDrawer
          open={formOpen}
          onOpenChange={setFormOpen}
          editing={editingLink}
          prefill={formPrefill}
          onSaved={(saved, isNew) => {
            void fetchLinks()
            if (isNew) {
              setActiveTab('links')
              setShareLink(saved)
              setShareOpen(true)
            } else if (detailLink?.id === saved.id) {
              setDetailLink(saved)
            }
          }}
        />

        <BatchImportDrawer
          open={batchOpen}
          onOpenChange={setBatchOpen}
          onImported={() => void fetchLinks()}
        />

        <LinkDetailDrawer
          open={detailOpen}
          onOpenChange={setDetailOpen}
          link={detailLink}
          onEdit={openEditDrawer}
          onShare={(item) => {
            setShareLink(item)
            setShareOpen(true)
          }}
          onLinkUpdated={(updated) => {
            setDetailLink(updated)
            void fetchLinks()
          }}
        />

        <ShareQrModal
          open={shareOpen}
          onOpenChange={setShareOpen}
          link={shareLink}
          onStyleSaved={(updated) => {
            setShareLink(updated)
            void fetchLinks()
          }}
        />

        {/* Standalone fallback Toast (only rendered outside host) */}
        {fallbackToast && (
          <div className="pointer-events-none fixed right-4 bottom-[calc(20px+var(--safe-area-bottom,0px))] z-[100]">
            <div
              className={`rounded-xl px-4 py-2.5 text-xs font-medium shadow-lg ${
                fallbackToast.tone === 'error'
                  ? 'bg-[var(--danger)] text-white'
                  : fallbackToast.tone === 'success'
                    ? 'bg-[var(--brand)] text-white'
                    : 'bg-[var(--overlay)] text-[var(--text)]'
              }`}
            >
              {fallbackToast.text}
            </div>
          </div>
        )}
      </div>
    </LocaleProvider>
  )
}
