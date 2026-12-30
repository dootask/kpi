import { useCallback, useEffect, useState } from 'react'
import { Toaster } from 'sonner'
import {
  BarChart3,
  FileSpreadsheet,
  FolderKanban,
  RefreshCw,
  Send,
  Ship,
} from 'lucide-react'
import { HostProvider, useHost, showToast } from '@/lib/dootask'
import { I18nProvider, useI18n } from '@/lib/i18n'
import { api, ApiError } from '@/lib/api'
import { FallbackConfirmModal } from '@/components/FallbackConfirmModal'
import { ShipmentsTab } from '@/components/ShipmentsTab'
import { WorkbenchTab } from '@/components/WorkbenchTab'
import { MastersTab } from '@/components/MastersTab'
import { DispatchesTab } from '@/components/DispatchesTab'
import { AnalyticsTab } from '@/components/AnalyticsTab'
import { PublicSharePage } from '@/components/PublicSharePage'
import type {
  BoxTemplate,
  DashboardResponse,
  DispatchRecord,
  DocTemplate,
  DocVersionMeta,
  Goods,
  MeResponse,
  Party,
  ShareGrant,
  Shipment,
  SourceOrder,
} from '@/lib/types'

type MainTab = 'shipments' | 'workbench' | 'masters' | 'dispatches' | 'analytics'
type MasterSubTab = 'parties' | 'goods' | 'boxes' | 'orders' | 'templates'

interface DeepLinkState {
  tab: MainTab
  shipmentId: string
  masterSubTab: MasterSubTab
  highlightId: string
}

const VALID_MAIN_TABS = new Set<MainTab>(['shipments', 'workbench', 'masters', 'dispatches', 'analytics'])
const VALID_MASTER_SUB_TABS = new Set<MasterSubTab>(['parties', 'goods', 'boxes', 'orders', 'templates'])

function parseInitialDeepLink(): DeepLinkState {
  const fallback: DeepLinkState = {
    tab: 'shipments',
    shipmentId: '',
    masterSubTab: 'parties',
    highlightId: '',
  }
  if (typeof window === 'undefined') return fallback
  const params = new URLSearchParams(window.location.search)
  const rawTab = (params.get('tab') ?? '').trim() as MainTab
  const rawMasterTab = (params.get('master_tab') ?? '').trim() as MasterSubTab
  const shipmentId = (params.get('shipment_id') ?? params.get('doc_id') ?? '').trim()
  const orderId = (params.get('order_id') ?? '').trim()
  const partyId = (params.get('party_id') ?? '').trim()
  const goodsId = (params.get('goods_id') ?? '').trim()

  let tab: MainTab = VALID_MAIN_TABS.has(rawTab) ? rawTab : 'shipments'
  let masterSubTab: MasterSubTab = VALID_MASTER_SUB_TABS.has(rawMasterTab) ? rawMasterTab : 'parties'
  let highlightId = ''

  if (shipmentId) {
    tab = 'workbench'
  } else if (orderId) {
    tab = 'masters'
    masterSubTab = 'orders'
    highlightId = orderId
  } else if (partyId) {
    tab = 'masters'
    masterSubTab = 'parties'
    highlightId = partyId
  } else if (goodsId) {
    tab = 'masters'
    masterSubTab = 'goods'
    highlightId = goodsId
  } else if (VALID_MASTER_SUB_TABS.has(rawMasterTab) && !VALID_MAIN_TABS.has(rawTab)) {
    tab = 'masters'
  }

  return { tab, shipmentId, masterSubTab, highlightId }
}

function extractPublicShareToken(): string | null {
  if (typeof window === 'undefined') return null
  const p = window.location.pathname
  const match = p.match(/(?:^\/apps\/trade-docs)?\/s\/([^/?#]+)/)
  return match?.[1] ? decodeURIComponent(match[1]) : null
}

function TradeDocsWorkspace() {
  const { theme } = useHost()
  const { t } = useI18n()

  const initialLink = parseInitialDeepLink()
  const [tab, setTab] = useState<MainTab>(initialLink.tab)
  const [selectedShipmentId, setSelectedShipmentId] = useState(initialLink.shipmentId)
  const [masterSubTab, setMasterSubTab] = useState<MasterSubTab>(initialLink.masterSubTab)
  const [masterHighlightId, setMasterHighlightId] = useState(initialLink.highlightId)
  const [me, setMe] = useState<MeResponse | null>(null)
  const [authError, setAuthError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [hasLoaded, setHasLoaded] = useState(false)

  const [shipments, setShipments] = useState<Shipment[]>([])
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null)
  const [parties, setParties] = useState<Party[]>([])
  const [goods, setGoods] = useState<Goods[]>([])
  const [boxes, setBoxes] = useState<BoxTemplate[]>([])
  const [orders, setOrders] = useState<SourceOrder[]>([])
  const [templates, setTemplates] = useState<DocTemplate[]>([])
  const [versions, setVersions] = useState<DocVersionMeta[]>([])
  const [shares, setShares] = useState<ShareGrant[]>([])
  const [dispatches, setDispatches] = useState<DispatchRecord[]>([])

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const meRes = await api.getMe()
      setMe(meRes)
      setAuthError(false)

      const [
        shipRes,
        dashRes,
        partyRes,
        goodsRes,
        boxRes,
        ordRes,
        tplRes,
        verRes,
        shrRes,
        dspRes,
      ] = await Promise.all([
        api.listShipments(),
        api.getDashboard(),
        api.listParties(),
        api.listGoods(),
        api.listBoxes(),
        api.listOrders(),
        api.listTemplates(),
        api.listVersions(),
        api.listShares(),
        api.listDispatches(),
      ])

      setShipments(shipRes.items)
      setDashboard(dashRes)
      setParties(partyRes.items)
      setGoods(goodsRes.items)
      setBoxes(boxRes.items)
      setOrders(ordRes.items)
      setTemplates(tplRes.items)
      setVersions(verRes.items)
      setShares(shrRes.items)
      setDispatches(dspRes.items)

      setSelectedShipmentId((prev) => {
        if (prev && shipRes.items.some((s) => s.id === prev)) return prev
        return shipRes.items[0]?.id || ''
      })
      setHasLoaded(true)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthError(true)
      } else {
        void showToast('error', err instanceof Error ? err.message : 'Failed to load workspace')
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAll(false)
  }, [loadAll])

  const openWorkbench = (shipmentId: string) => {
    setSelectedShipmentId(shipmentId)
    setTab('workbench')
  }

  const tabs: Array<{ id: MainTab; label: string; icon: typeof Ship; badge?: number }> = [
    { id: 'shipments', label: t('tabShipments'), icon: Ship },
    { id: 'workbench', label: t('tabWorkbench'), icon: FileSpreadsheet, badge: me?.counters.validation_failed || undefined },
    { id: 'masters', label: t('tabMasters'), icon: FolderKanban },
    { id: 'dispatches', label: t('tabDispatches'), icon: Send, badge: me?.counters.active_share_grants || undefined },
    { id: 'analytics', label: t('tabAnalytics'), icon: BarChart3 },
  ]

  return (
    <div className="flex min-h-screen flex-col text-[var(--text)]">
      {/* Transparent Topbar aligned to host capsule (UI_GUIDELINES §2.2 & §3.1) */}
      <header className="no-print td-header flex shrink-0 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {/* Flat solid brand icon (28x28) */}
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[#1E6B7B] text-white">
            <Ship className="h-4 w-4" />
          </div>
          <span className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
            {t('appTitle')}
          </span>

          {/* Desktop 5-Tab Segmented Navigation (>= 768px) */}
          <nav
            aria-label="Main Tabs"
            className="ml-3 hidden md:inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5"
          >
            {tabs.map((item) => {
              const Icon = item.icon
              const active = tab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  <Icon className="size-3.5 shrink-0" />
                  <span className="leading-none">{item.label}</span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                      <span>{item.badge}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => void loadAll(true)}
            title={t('refresh')}
            className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      {/* Mobile Independent First-Level Tab Strip (< 768px) */}
      <div className="no-print shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="flex overflow-x-auto td-no-scrollbar rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map((item) => {
            const Icon = item.icon
            const active = tab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <Icon className="size-3.5 shrink-0" />
                <span className="leading-none">{item.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Content Area (Desktop px-6 pt-4; Mobile px-4 pt-0; Full-Width Fluid) */}
      <main className="min-h-0 flex-1 px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {authError ? (
          <div className="mx-auto max-w-md rounded-2xl bg-[var(--block)] p-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#1E6B7B] text-white">
              <Ship className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-base font-semibold text-[var(--text)]">
              {t('authRequiredTitle')}
            </h2>
            <p className="mt-1.5 text-xs text-[var(--text-2)]">
              {t('authRequiredDesc')}
            </p>
          </div>
        ) : !hasLoaded && loading ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-24 animate-pulse rounded-2xl bg-[var(--block)]" />
              ))}
            </div>
            <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
          </div>
        ) : (
          <>
            {tab === 'shipments' && (
              <ShipmentsTab
                shipments={shipments}
                dashboard={dashboard}
                parties={parties}
                templates={templates}
                canVoid={Boolean(me?.permissions.can_void)}
                onOpenWorkbench={openWorkbench}
                onReload={() => loadAll(true)}
              />
            )}
            {tab === 'workbench' && (
              <WorkbenchTab
                shipments={shipments}
                selectedShipmentId={selectedShipmentId}
                onSelectShipmentId={setSelectedShipmentId}
                parties={parties}
                goods={goods}
                boxes={boxes}
                orders={orders}
                templates={templates}
                canIssueOrShare={Boolean(me?.permissions.can_issue_or_share)}
                onRefreshGlobal={() => loadAll(true)}
              />
            )}
            {tab === 'masters' && (
              <MastersTab
                parties={parties}
                goods={goods}
                boxes={boxes}
                orders={orders}
                templates={templates}
                canManage={Boolean(me?.permissions.can_manage_masters)}
                initialSubTab={masterSubTab}
                highlightId={masterHighlightId}
                onSubTabChange={(next) => {
                  setMasterSubTab(next)
                  setMasterHighlightId('')
                }}
                onReload={() => loadAll(true)}
              />
            )}
            {tab === 'dispatches' && (
              <DispatchesTab
                versions={versions}
                shares={shares}
                dispatches={dispatches}
                canIssueOrShare={Boolean(me?.permissions.can_issue_or_share)}
                canVoid={Boolean(me?.permissions.can_void)}
                onOpenWorkbench={openWorkbench}
                onReload={() => loadAll(true)}
              />
            )}
            {tab === 'analytics' && (
              <AnalyticsTab
                dashboard={dashboard}
                onOpenWorkbench={openWorkbench}
              />
            )}
          </>
        )}
      </main>

      <FallbackConfirmModal />
      <Toaster theme={theme} position="top-center" richColors />
    </div>
  )
}

export function App() {
  const publicToken = extractPublicShareToken()
  return (
    <I18nProvider>
      <HostProvider>
        {publicToken ? <PublicSharePage token={publicToken} /> : <TradeDocsWorkspace />}
      </HostProvider>
    </I18nProvider>
  )
}

export default App
