import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { Bell, Plus, Webhook } from 'lucide-react'
import { OverviewTab } from '#/components/OverviewTab'
import { apiRequest } from '#/lib/api-client'
import {
  fetchDooTaskUsersSafe,
  getAppTokenSafe,
  showToast,
} from '#/lib/dootask'
import { useI18n } from '#/lib/i18n'
import type {
  AlertSettings,
  AuthUser,
  ConnectorDto,
  DeliveryRecord,
  OverviewStats,
  ProviderType,
  RoutingRuleRecord,
  UserLite,
} from '#/lib/types'

const ConnectorsTab = lazy(() =>
  import('#/components/ConnectorsTab').then((m) => ({
    default: m.ConnectorsTab,
  })),
)
const DeliveriesTab = lazy(() =>
  import('#/components/DeliveriesTab').then((m) => ({
    default: m.DeliveriesTab,
  })),
)
const ConnectorDrawer = lazy(() =>
  import('#/components/ConnectorDrawer').then((m) => ({
    default: m.ConnectorDrawer,
  })),
)
const RuleEditorDrawer = lazy(() =>
  import('#/components/RuleEditorDrawer').then((m) => ({
    default: m.RuleEditorDrawer,
  })),
)
const DeliveryDetailDrawer = lazy(() =>
  import('#/components/DeliveryDetailDrawer').then((m) => ({
    default: m.DeliveryDetailDrawer,
  })),
)
const SettingsDrawer = lazy(() =>
  import('#/components/SettingsDrawer').then((m) => ({
    default: m.SettingsDrawer,
  })),
)
const SimulatorModal = lazy(() =>
  import('#/components/SimulatorModal').then((m) => ({
    default: m.SimulatorModal,
  })),
)

type MainTab = 'overview' | 'connectors' | 'logs'

function TabChunkFallback() {
  return (
    <div className="space-y-3">
      <div className="h-12 animate-pulse rounded-2xl bg-block" />
      <div className="h-44 animate-pulse rounded-2xl bg-block" />
    </div>
  )
}

export function WebhookHubApp() {
  const { t } = useI18n()

  const [activeTab, setActiveTab] = useState<MainTab>('overview')
  const [me, setMe] = useState<AuthUser | null>(null)
  const [settings, setSettings] = useState<AlertSettings | null>(null)
  const [overview, setOverview] = useState<OverviewStats | null>(null)
  const [connectors, setConnectors] = useState<Array<ConnectorDto>>([])
  const [deliveries, setDeliveries] = useState<Array<DeliveryRecord>>([])
  const [deliveriesTotal, setDeliveriesTotal] = useState(0)
  const [userMap, setUserMap] = useState<Record<number, UserLite>>({})
  const [initialLoading, setInitialLoading] = useState(true)
  const hasLoadedRef = useRef(false)

  // Logs filters (mirrored in ref so refreshAll remains stable across filter changes)
  const [logConnectorId, setLogConnectorId] = useState('all')
  const [logStatus, setLogStatus] = useState('all')
  const [logQuery, setLogQuery] = useState('')
  const logFiltersRef = useRef({
    connectorId: 'all',
    status: 'all',
    query: '',
  })

  // Drawers & modals
  const [connectorDrawerOpen, setConnectorDrawerOpen] = useState(false)
  const [editingConnectorId, setEditingConnectorId] = useState<string | null>(
    null,
  )
  const [presetProvider, setPresetProvider] = useState<
    ProviderType | undefined
  >(undefined)
  const [ruleEditorState, setRuleEditorState] = useState<{
    open: boolean
    connector: ConnectorDto | null
    rule: RoutingRuleRecord | null
  }>({ open: false, connector: null, rule: null })
  const [simulatorConnector, setSimulatorConnector] =
    useState<ConnectorDto | null>(null)
  const [selectedDelivery, setSelectedDelivery] =
    useState<DeliveryRecord | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)

  // One-way mount latches: never fetch lazy drawer/modal chunks on first paint,
  // and once opened keep mounted so exit animations with frozen content run smoothly.
  const [everOpened, setEverOpened] = useState({
    connector: false,
    rule: false,
    simulator: false,
    delivery: false,
    settings: false,
  })

  useEffect(() => {
    if (connectorDrawerOpen && !everOpened.connector) {
      setEverOpened((p) => ({ ...p, connector: true }))
    }
  }, [connectorDrawerOpen, everOpened.connector])

  useEffect(() => {
    if (ruleEditorState.open && !everOpened.rule) {
      setEverOpened((p) => ({ ...p, rule: true }))
    }
  }, [ruleEditorState.open, everOpened.rule])

  useEffect(() => {
    if (simulatorConnector && !everOpened.simulator) {
      setEverOpened((p) => ({ ...p, simulator: true }))
    }
  }, [simulatorConnector, everOpened.simulator])

  useEffect(() => {
    if (selectedDelivery && !everOpened.delivery) {
      setEverOpened((p) => ({ ...p, delivery: true }))
    }
  }, [selectedDelivery, everOpened.delivery])

  useEffect(() => {
    if (settingsOpen && !everOpened.settings) {
      setEverOpened((p) => ({ ...p, settings: true }))
    }
  }, [settingsOpen, everOpened.settings])

  const isAdmin = Boolean(me?.isAdmin)

  const buildDeliveriesPath = useCallback(
    (opts?: { connectorId?: string; status?: string; q?: string }) => {
      const cid = opts?.connectorId ?? logFiltersRef.current.connectorId
      const st = opts?.status ?? logFiltersRef.current.status
      const q = opts?.q ?? logFiltersRef.current.query
      const params = new URLSearchParams()
      if (cid && cid !== 'all') params.set('connectorId', cid)
      if (st && st !== 'all') params.set('status', st)
      if (q.trim()) params.set('q', q.trim())
      params.set('limit', '50')
      return `/deliveries?${params.toString()}`
    },
    [],
  )

  const fetchDeliveries = useCallback(
    async (opts?: {
      connectorId?: string
      status?: string
      q?: string
      token?: string | null
    }) => {
      const path = buildDeliveriesPath(opts)
      const res = await apiRequest<{
        items: Array<DeliveryRecord>
        total: number
      }>(path, opts && 'token' in opts ? { token: opts.token } : undefined)
      setDeliveries(res.items ?? [])
      setDeliveriesTotal(res.total ?? 0)
    },
    [buildDeliveriesPath],
  )

  const refreshAll = useCallback(async () => {
    // SWR: only show skeleton on very first load, zero skeleton flash on refreshes or tab switches
    if (!hasLoadedRef.current) {
      setInitialLoading(true)
    }
    try {
      // Acquire app token once, then fire /me + all core first-screen queries in parallel
      const token = await getAppTokenSafe()
      const [meRes, ovRes, connRes, dlvRes] = await Promise.all([
        apiRequest<{ user: AuthUser; settings: AlertSettings }>('/me', {
          token,
        }),
        apiRequest<OverviewStats>('/overview', { token }),
        apiRequest<{ items: Array<ConnectorDto> }>('/connectors', { token }),
        apiRequest<{ items: Array<DeliveryRecord>; total: number }>(
          buildDeliveriesPath(),
          { token },
        ),
      ])
      setMe(meRes.user)
      setSettings(meRes.settings)
      setOverview(ovRes)
      setConnectors(connRes.items ?? [])
      setDeliveries(dlvRes.items ?? [])
      setDeliveriesTotal(dlvRes.total ?? 0)
      hasLoadedRef.current = true

      const uids = Array.from(
        new Set([
          ...(connRes.items ?? []).map((c) => c.ownerUserId),
          ...meRes.settings.alertAdminUserIds,
        ]),
      ).filter((id) => id > 0)
      if (uids.length > 0) {
        void Promise.all([
          apiRequest<{ users: Record<number, UserLite> }>('/users/resolve', {
            method: 'POST',
            json: { userIds: uids },
            token,
          })
            .then((r) => r.users ?? {})
            .catch(() => ({}) as Record<number, UserLite>),
          fetchDooTaskUsersSafe(uids),
        ]).then(([apiUsers, hostUsers]) => {
          const merged: Record<number, UserLite> = {}
          for (const uid of uids) {
            const apiU = apiUsers[uid]
            const hostU = hostUsers[uid]
            if (apiU || hostU) {
              merged[uid] = {
                userid: uid,
                nickname: hostU?.nickname || apiU?.nickname || `用户#${uid}`,
                email: hostU?.email || apiU?.email,
                avatar: hostU?.avatar || apiU?.avatar,
              }
            }
          }
          if (Object.keys(merged).length > 0) {
            setUserMap((prev) => ({ ...prev, ...merged }))
          }
        })
      }
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setInitialLoading(false)
    }
  }, [buildDeliveriesPath])

  // Start initial authenticated fetch immediately on mount (runs in parallel with host theme/layout init)
  useEffect(() => {
    void refreshAll()
  }, [refreshAll])

  // Deep-link support: ?tab=logs&deliveryId=dlv_xxx（消费后立即清理 tab/deliveryId，保留 theme/lang）
  useEffect(() => {
    const url = new URL(window.location.href)
    const tab = url.searchParams.get('tab')
    const deliveryId = url.searchParams.get('deliveryId')
    if (!tab && !deliveryId) return

    if (tab === 'logs' || tab === 'connectors' || tab === 'overview') {
      setActiveTab(tab)
    }
    if (deliveryId) {
      setActiveTab('logs')
      apiRequest<{ item: DeliveryRecord }>(`/deliveries/${deliveryId}`)
        .then((res) => setSelectedDelivery(res.item))
        .catch(() => {})
    }

    url.searchParams.delete('tab')
    url.searchParams.delete('deliveryId')
    const nextSearch = url.searchParams.toString()
    const nextUrl = `${url.pathname}${nextSearch ? `?${nextSearch}` : ''}${url.hash}`
    window.history.replaceState(null, '', nextUrl)
  }, [])

  async function handleToggleConnector(c: ConnectorDto, nextEnabled: boolean) {
    try {
      await apiRequest(`/connectors/${c.id}/toggle`, {
        method: 'POST',
        json: { enabled: nextEnabled },
      })
      await showToast('success', nextEnabled ? t('enabled') : t('disabled'))
      void refreshAll()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  function handleFilterChange(next: {
    connectorId?: string
    status?: string
    query?: string
  }) {
    const cid = next.connectorId ?? logFiltersRef.current.connectorId
    const st = next.status ?? logFiltersRef.current.status
    const q = next.query ?? logFiltersRef.current.query
    logFiltersRef.current = { connectorId: cid, status: st, query: q }
    if (next.connectorId !== undefined) setLogConnectorId(next.connectorId)
    if (next.status !== undefined) setLogStatus(next.status)
    if (next.query !== undefined) setLogQuery(next.query)
    void fetchDeliveries({ connectorId: cid, status: st, q })
  }

  const navTabs = [
    { key: 'overview' as const, label: t('tabOverview'), count: 0 },
    {
      key: 'connectors' as const,
      label: t('tabConnectors'),
      count: connectors.length,
    },
    { key: 'logs' as const, label: t('tabLogs'), count: 0 },
  ]

  return (
    <div className="flex h-full flex-col overflow-x-hidden bg-transparent">
      {/* 通透无边框沉浸式顶栏：桌面端品牌 + 分段页签 + 操作按钮单行对齐宿主胶囊 */}
      <header className="wh-app-header bg-transparent">
        <div className="flex min-w-0 items-center gap-2">
          <div className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white shadow-xs" style={{ backgroundColor: '#9B5FD6' }}>
            <Webhook className="h-4 w-4" />
          </div>
          <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
            {t('appTitleShort')}
          </h1>
        </div>

        {/* 桌面端一级页签（统一分段胶囊轨） */}
        <nav className="ml-3 hidden items-center gap-0.5 rounded-[12px] bg-muted/80 p-0.5 md:inline-flex">
          {navTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex h-[28px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-[13px] font-medium transition-all duration-150 ${
                activeTab === tab.key
                  ? 'bg-segment font-semibold text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count > 0 && (
                <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-fill px-1 text-[11px] font-semibold leading-none tabular-nums text-text-2">
                  <span>{tab.count}</span>
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="flex-1" />

        <div className="flex shrink-0 items-center gap-2">
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="wh-hover-fill inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] shrink-0 items-center justify-center rounded-full bg-fill-button text-foreground transition-colors"
                title={t('settings')}
                aria-label={t('settings')}
              >
                <Bell className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingConnectorId(null)
                  setPresetProvider(undefined)
                  setConnectorDrawerOpen(true)
                }}
                className="wh-btn-primary inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[13px] font-medium transition-colors"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span className="sm:hidden">{t('newConnectorShort')}</span>
                <span className="hidden sm:inline">{t('newConnector')}</span>
              </button>
            </>
          )}
        </div>
      </header>

      {/* 移动端一级页签行（通透无底色、紧凑分段胶囊轨） */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="flex w-full items-center gap-0.5 rounded-[12px] bg-muted/80 p-0.5">
          {navTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-2 text-[13px] font-medium transition-all duration-150 ${
                activeTab === tab.key
                  ? 'bg-segment font-semibold text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <span className="truncate">{tab.label}</span>
              {tab.count > 0 && (
                <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-fill px-1 text-[11px] font-semibold leading-none tabular-nums text-text-2">
                  <span>{tab.count}</span>
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* 主滚动区：移动端 pt-0 承接页签栏 12px 下边距，桌面端 md:pt-4 与顶栏底边保持 16px 间距 */}
      <main className="wh-safe-bottom min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pt-0 md:px-6 md:pt-4">
        {activeTab === 'overview' && (
          <OverviewTab
            stats={overview}
            recentDeliveries={deliveries}
            loading={initialLoading && !overview}
            onSelectDelivery={(d) => setSelectedDelivery(d)}
            onJumpToLogs={() => setActiveTab('logs')}
            onRefresh={() => void refreshAll()}
          />
        )}

        {activeTab === 'connectors' && (
          <Suspense fallback={<TabChunkFallback />}>
            <ConnectorsTab
              connectors={connectors}
              userMap={userMap}
              isAdmin={isAdmin}
              loading={initialLoading && connectors.length === 0}
              onCreateNew={(preset) => {
                setEditingConnectorId(null)
                setPresetProvider(preset)
                setConnectorDrawerOpen(true)
              }}
              onOpenConnector={(c) => {
                setEditingConnectorId(c.id)
                setPresetProvider(undefined)
                setConnectorDrawerOpen(true)
              }}
              onOpenSimulator={(c) => setSimulatorConnector(c)}
              onToggleConnector={handleToggleConnector}
            />
          </Suspense>
        )}

        {activeTab === 'logs' && (
          <Suspense fallback={<TabChunkFallback />}>
            <DeliveriesTab
              deliveries={deliveries}
              total={deliveriesTotal}
              connectors={connectors}
              isAdmin={isAdmin}
              loading={initialLoading && deliveries.length === 0}
              connectorId={logConnectorId}
              status={logStatus}
              query={logQuery}
              onFilterChange={handleFilterChange}
              onSelectDelivery={(d) => setSelectedDelivery(d)}
              onRefresh={() => void fetchDeliveries()}
            />
          </Suspense>
        )}
      </main>

      {/* 连接器配置/新建抽屉（按需懒加载，首次打开后常驻以保留退场动画） */}
      {(connectorDrawerOpen || everOpened.connector) && (
        <Suspense fallback={null}>
          <ConnectorDrawer
            open={connectorDrawerOpen}
            onClose={() => setConnectorDrawerOpen(false)}
            connectorId={editingConnectorId}
            presetProvider={presetProvider}
            isAdmin={isAdmin}
            onSaved={() => void refreshAll()}
            onDeleted={() => void refreshAll()}
            onOpenRuleEditor={(c, rule) =>
              setRuleEditorState({ open: true, connector: c, rule })
            }
            onOpenSimulator={(c) => setSimulatorConnector(c)}
          />
        </Suspense>
      )}

      {/* 路由规则编辑抽屉（叠加在连接器抽屉之上） */}
      {(ruleEditorState.open || everOpened.rule) && (
        <Suspense fallback={null}>
          <RuleEditorDrawer
            open={ruleEditorState.open}
            onClose={() =>
              setRuleEditorState((prev) => ({ ...prev, open: false }))
            }
            connector={ruleEditorState.connector}
            rule={ruleEditorState.rule}
            userMap={userMap}
            onSaved={() => {
              void refreshAll()
              if (editingConnectorId) {
                const id = editingConnectorId
                setEditingConnectorId(null)
                setTimeout(() => setEditingConnectorId(id), 0)
              }
            }}
          />
        </Suspense>
      )}

      {/* 签名测试模拟器弹窗 */}
      {(Boolean(simulatorConnector) || everOpened.simulator) && (
        <Suspense fallback={null}>
          <SimulatorModal
            open={Boolean(simulatorConnector)}
            onClose={() => setSimulatorConnector(null)}
            connector={simulatorConnector}
            onSimulated={() => void refreshAll()}
          />
        </Suspense>
      )}

      {/* 投递日志详情抽屉 */}
      {(Boolean(selectedDelivery) || everOpened.delivery) && (
        <Suspense fallback={null}>
          <DeliveryDetailDrawer
            delivery={selectedDelivery}
            isAdmin={isAdmin}
            onClose={() => setSelectedDelivery(null)}
            onReplayed={(next) => {
              setSelectedDelivery(next)
              void refreshAll()
            }}
          />
        </Suspense>
      )}

      {/* 管理员告警与机器人设置抽屉 */}
      {(settingsOpen || everOpened.settings) && (
        <Suspense fallback={null}>
          <SettingsDrawer
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            settings={settings}
            userMap={userMap}
            onSaved={(next) => setSettings(next)}
          />
        </Suspense>
      )}
    </div>
  )
}
