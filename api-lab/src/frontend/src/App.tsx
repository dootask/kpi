import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Braces,
  Clock,
  FolderKanban,
  Globe,
  Server,
  ShieldAlert,
  Webhook,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { AppSelect } from '@/components/ui/AppSelect'
import { WorkbenchTab } from '@/components/WorkbenchTab'
import { EnvironmentsTab } from '@/components/EnvironmentsTab'
import { MocksTab } from '@/components/MocksTab'
import { HistoryTab } from '@/components/HistoryTab'
import { EmbedDocView } from '@/components/EmbedDocView'
import { api } from '@/lib/api'
import { HostProvider, useHost } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Collection, EnvSchema, MePayload } from '@/lib/types'

type PrimaryTab = 'collections' | 'environments' | 'mocks' | 'history'

function AppShell() {
  const { t } = useI18n()
  const { status: hostStatus, hosted, theme } = useHost()

  const urlParams = useMemo(() => {
    if (typeof window === 'undefined') return new URLSearchParams()
    return new URLSearchParams(window.location.search)
  }, [])

  const isEmbed = urlParams.get('embed') === '1'
  const embedCollectionId = urlParams.get('collectionId') ?? ''

  const [tab, setTab] = useState<PrimaryTab>('collections')
  const [me, setMe] = useState<MePayload | null>(null)
  const [collections, setCollections] = useState<Collection[]>([])
  const [environments, setEnvironments] = useState<EnvSchema[]>([])
  const [activeEnvId, setActiveEnvId] = useState('')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [error, setError] = useState('')
  const [deepLinkCollectionId, setDeepLinkCollectionId] = useState('')
  const [deepLinkRequestId, setDeepLinkRequestId] = useState('')
  const [deepLinkMockId, setDeepLinkMockId] = useState('')
  const deepLinkConsumed = useRef(false)

  const loadWorkspace = useCallback(async () => {
    try {
      const [meRes, colRes] = await Promise.all([
        api.getMe(),
        api.listCollections('all'),
      ])
      setMe(meRes)
      setEnvironments(meRes.environments ?? [])
      setCollections(colRes.items ?? [])
      setActiveEnvId((prev) => {
        if (prev && (meRes.environments ?? []).some((e) => e.id === prev)) {
          return prev
        }
        return meRes.environments?.[0]?.id ?? ''
      })
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setHasLoaded(true)
    }
  }, [])

  useEffect(() => {
    if (hostStatus === 'loading' || isEmbed) return
    void loadWorkspace()
  }, [hostStatus, isEmbed, loadWorkspace])

  // Consume deep-link query params from global unified search
  useEffect(() => {
    if (!hasLoaded || error || isEmbed || deepLinkConsumed.current) return
    const sp = new URLSearchParams(window.location.search)
    const tabParam = sp.get('tab') ?? ''
    const colId = sp.get('collection_id') || sp.get('collectionId') || ''
    const reqId = sp.get('request_id') || sp.get('requestId') || ''
    const mockId = sp.get('mock_id') || sp.get('mockId') || ''
    if (!tabParam && !colId && !reqId && !mockId) return

    deepLinkConsumed.current = true
    for (const key of ['tab', 'collection_id', 'collectionId', 'request_id', 'requestId', 'mock_id', 'mockId']) {
      sp.delete(key)
    }
    const nextUrl = `${window.location.pathname}${sp.toString() ? `?${sp.toString()}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    if (mockId || tabParam === 'mocks') {
      setTab('mocks')
      if (mockId) setDeepLinkMockId(mockId)
      return
    }
    if (tabParam === 'environments' || tabParam === 'history') {
      setTab(tabParam)
      return
    }
    if (colId || reqId) {
      setTab('collections')
      if (colId) {
        setDeepLinkCollectionId(colId)
        if (reqId) setDeepLinkRequestId(reqId)
      } else if (reqId) {
        api
          .getRequest(reqId)
          .then((res) => {
            setDeepLinkCollectionId(res.request.collectionId)
            setDeepLinkRequestId(res.request.id)
          })
          .catch(() => {})
      }
    }
  }, [hasLoaded, error, isEmbed])

  if (isEmbed) {
    return <EmbedDocView collectionId={embedCollectionId} />
  }

  const activeEnv =
    environments.find((e) => e.id === activeEnvId) ?? environments[0] ?? null

  const tabs: Array<{ key: PrimaryTab; label: string; icon: typeof FolderKanban }> = [
    { key: 'collections', label: t('tabCollections'), icon: FolderKanban },
    { key: 'environments', label: t('tabEnvironments'), icon: Server },
    { key: 'mocks', label: t('tabMocks'), icon: Webhook },
    { key: 'history', label: t('tabHistory'), icon: Clock },
  ]

  return (
    <div className="flex min-h-dvh flex-col bg-transparent text-[var(--text)]">
      {/* Transparent Top Bar aligned with host capsule */}
      <header className="al-header no-print shrink-0">
        <div className="flex min-w-0 items-center gap-2.5">
          {/* Flat solid brand icon (28x28, no gradient) */}
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2563EB] text-white">
            <Braces className="h-4 w-4" />
          </div>
          <h1 className="truncate text-[15px] font-semibold leading-none text-[var(--text)]">
            {t('appTitle')}
          </h1>

          {/* Desktop Segmented Tabs (concentric rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
          <nav
            aria-label="Primary"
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
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors select-none ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="leading-none">{item.label}</span>
                </button>
              )
            })}
          </nav>
        </div>

        {/* Right: Persistent Active Environment & Execution Mode Indicator */}
        <div className="flex shrink-0 items-center gap-2">
          {activeEnv && (
            <span
              className={`hidden h-[var(--capsule-height,30px)] items-center gap-1 rounded-full px-2.5 text-[11px] font-medium whitespace-nowrap lg:inline-flex ${
                activeEnv.serverForwardEnabled
                  ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                  : 'bg-[var(--block)] text-[var(--text-2)]'
              }`}
              title={activeEnv.baseUrl}
            >
              <Globe className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">
                {activeEnv.serverForwardEnabled ? t('modeForward') : t('modeDirect')}
              </span>
            </span>
          )}
          {activeEnv?.isProduction && (
            <span className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2 text-[11px] font-semibold text-[var(--danger-text)]">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{t('envBadgeProd')}</span>
            </span>
          )}
          {environments.length > 0 && (
            <AppSelect
              variant="pill"
              active={Boolean(activeEnv?.isProduction)}
              value={activeEnvId}
              onValueChange={setActiveEnvId}
              options={environments.map((e) => ({
                value: e.id,
                label: e.name,
              }))}
              className="max-w-36 sm:max-w-48"
            />
          )}
        </div>
      </header>

      {/* Mobile Independent First-Level Tab Strip (pb-3, main pt-0) */}
      <div className="no-print shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="grid grid-cols-4 rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] items-center justify-center rounded-[10px] px-1 text-xs font-medium whitespace-nowrap transition-colors select-none ${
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

      {/* Main Content Area: exact 16px desktop top gap / 0px mobile top padding */}
      <main className="min-h-0 flex-1 px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {!hasLoaded ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[296px_1fr]">
            <div className="h-96 animate-pulse rounded-2xl bg-[var(--block)]" />
            <div className="h-96 animate-pulse rounded-2xl bg-[var(--block)]" />
          </div>
        ) : error ? (
          <div className="rounded-2xl bg-[var(--block)] p-6 text-center text-xs text-[var(--danger-text)]">
            {error}
          </div>
        ) : tab === 'collections' ? (
          <WorkbenchTab
            collections={collections}
            activeEnv={activeEnv}
            canPublishMock={Boolean(me?.user.isMockPublisher || me?.user.isAdmin)}
            initialCollectionId={deepLinkCollectionId}
            initialRequestId={deepLinkRequestId}
            onDeepLinkHandled={() => {
              setDeepLinkCollectionId('')
              setDeepLinkRequestId('')
            }}
            onRefreshAll={() => void loadWorkspace()}
            onSwitchToMocks={() => setTab('mocks')}
          />
        ) : tab === 'environments' ? (
          <EnvironmentsTab
            environments={environments}
            activeEnvId={activeEnvId}
            isAdmin={Boolean(me?.user.isAdmin)}
            onSelectEnv={setActiveEnvId}
            onRefresh={() => void loadWorkspace()}
          />
        ) : tab === 'mocks' ? (
          <MocksTab
            canPublish={Boolean(me?.user.isMockPublisher || me?.user.isAdmin)}
            initialMockId={deepLinkMockId}
            onDeepLinkHandled={() => setDeepLinkMockId('')}
            onRefreshDashboard={() => void loadWorkspace()}
          />
        ) : (
          <HistoryTab />
        )}
      </main>

      {!hosted && <Toaster theme={theme} position="bottom-right" richColors />}
    </div>
  )
}

export default function App() {
  return (
    <HostProvider>
      <AppShell />
    </HostProvider>
  )
}
