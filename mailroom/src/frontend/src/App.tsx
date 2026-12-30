import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ClipboardCheck,
  Package,
  PackageCheck,
  PackagePlus,
  RefreshCw,
  Send,
  Snowflake,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { ParcelDetailDrawer } from '@/components/ParcelDetailDrawer'
import { CountBadge } from '@/components/StatusBadge'
import { apiFetch } from '@/lib/api'
import { HostProvider, showToast, useHost } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type {
  AuditLog,
  AuthUser,
  CostAllocationRow,
  DashboardStats,
  DepartmentLite,
  Depot,
  DirectoryUser,
  Dispute,
  InventoryCount,
  OutboundShipment,
  Parcel,
  PickupGrant,
  RoleBinding,
  Shelf,
} from '@/lib/types'
import { IntakePage } from '@/pages/IntakePage'
import { InventoryPage } from '@/pages/InventoryPage'
import { MyParcelsPage } from '@/pages/MyParcelsPage'
import { OutboundPage } from '@/pages/OutboundPage'
import { PendingPage } from '@/pages/PendingPage'
import { PublicVoucherPage } from '@/pages/PublicVoucherPage'

type TabKey = 'intake' | 'pending' | 'outbound' | 'my' | 'inventory'

function MailroomLogoIcon() {
  return (
    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#D47A2A]">
      <svg viewBox="0 0 128 128" fill="none" className="h-5 w-5">
        <path d="M64 18L106 39V89L64 110L22 89V39L64 18Z" fill="#FFFFFF" />
        <path d="M22 39L64 60L106 39" stroke="#D47A2A" strokeWidth="8" strokeLinejoin="round" />
        <path d="M64 60V110" stroke="#D47A2A" strokeWidth="8" strokeLinecap="round" />
      </svg>
    </span>
  )
}

function MailroomAppInner() {
  const t = useT()
  const { status: hostStatus, hosted, theme } = useHost()

  const searchParams = useMemo(() => new URLSearchParams(window.location.search), [])
  const voucherToken = searchParams.get('voucher') || ''
  const isEmbed = searchParams.get('embed') === '1'
  const hideHeader = searchParams.get('hideHeader') === '1'

  const [me, setMe] = useState<AuthUser | null>(null)
  const [depots, setDepots] = useState<Depot[]>([])
  const [activeDepotId, setActiveDepotId] = useState<number>(1)
  const [tab, setTab] = useState<TabKey>('my')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [authError, setAuthError] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  // Data slices
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [shelves, setShelves] = useState<Shelf[]>([])
  const [directoryUsers, setDirectoryUsers] = useState<DirectoryUser[]>([])
  const [departments, setDepartments] = useState<DepartmentLite[]>([])
  const [parcels, setParcels] = useState<Parcel[]>([])
  const [myParcels, setMyParcels] = useState<Parcel[]>([])
  const [myGrants, setMyGrants] = useState<PickupGrant[]>([])
  const [disputes, setDisputes] = useState<Dispute[]>([])
  const [shipments, setShipments] = useState<OutboundShipment[]>([])
  const [allocations, setAllocations] = useState<CostAllocationRow[]>([])
  const [counts, setCounts] = useState<InventoryCount[]>([])
  const [roles, setRoles] = useState<RoleBinding[]>([])
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([])

  // Filters for Pending tab
  const [statusFilter, setStatusFilter] = useState('pending_pickup')
  const [flagFilter, setFlagFilter] = useState('all')
  const [keyword, setKeyword] = useState('')

  // Detail drawer & deep-link state
  const [selectedParcelId, setSelectedParcelId] = useState<string | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [focusOutboundId, setFocusOutboundId] = useState<string | null>(null)
  const deepLinkConsumed = useRef(false)

  // Embed height ResizeObserver (§7)
  const embedRootRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!isEmbed || window.parent === window || !embedRootRef.current) return
    const el = embedRootRef.current
    let lastH = 0
    let timer = 0
    const send = () => {
      const h = Math.ceil(el.getBoundingClientRect().height)
      if (h > 0 && h !== lastH) {
        lastH = h
        window.parent.postMessage({ type: 'dootask:mailroom:resize', height: h }, '*')
      }
    }
    send()
    const ro = new ResizeObserver(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(send, 50)
    })
    ro.observe(el)
    return () => {
      window.clearTimeout(timer)
      ro.disconnect()
    }
  }, [isEmbed, hasLoaded])

  const loadData = useCallback(
    async (userObj: AuthUser, depotId: number, silent = false) => {
      if (!silent) setRefreshing(true)
      try {
        const reqs: Array<Promise<unknown>> = [
          apiFetch<DashboardStats>(`/dashboard?depot_id=${depotId}`).then(setStats),
          apiFetch<{ items: Parcel[]; grants: PickupGrant[] }>('/parcels/my').then((r) => {
            setMyParcels(r.items)
            setMyGrants(r.grants)
          }),
          apiFetch<{ items: Shelf[] }>('/shelves').then((r) => setShelves(r.items)),
          apiFetch<{ items: DirectoryUser[] }>('/directory/users').then((r) =>
            setDirectoryUsers(r.items),
          ),
          apiFetch<{ items: DepartmentLite[] }>('/departments')
            .then((r) => setDepartments(r.items))
            .catch(() => {}),
          apiFetch<{ items: OutboundShipment[] }>('/outbound').then((r) =>
            setShipments(r.items),
          ),
        ]

        if (!isEmbed && userObj.is_staff) {
          const qs = new URLSearchParams({
            depot_id: String(depotId),
            status: statusFilter,
            flag: flagFilter,
            keyword: keyword.trim(),
          })
          reqs.push(
            apiFetch<{ items: Parcel[] }>(`/parcels?${qs.toString()}`).then((r) =>
              setParcels(r.items),
            ),
            apiFetch<{ items: Dispute[] }>('/disputes').then((r) => setDisputes(r.items)),
            apiFetch<{ items: InventoryCount[] }>('/counts').then((r) => setCounts(r.items)),
            apiFetch<{ items: AuditLog[] }>('/audit-logs').then((r) => setAuditLogs(r.items)),
          )
        }
        if (!isEmbed && (userObj.is_admin || userObj.is_finance || userObj.is_supervisor)) {
          reqs.push(
            apiFetch<{ items: CostAllocationRow[] }>('/outbound/allocation')
              .then((r) => setAllocations(r.items))
              .catch(() => {}),
          )
        }
        if (!isEmbed && userObj.is_admin) {
          reqs.push(
            apiFetch<{ items: RoleBinding[] }>('/roles')
              .then((r) => setRoles(r.items))
              .catch(() => {}),
          )
        }

        await Promise.all(reqs)
      } catch (e) {
        if (!silent) {
          void showToast('error', e instanceof Error ? e.message : t('数据加载失败', 'Load failed'))
        }
      } finally {
        setRefreshing(false)
      }
    },
    [flagFilter, isEmbed, keyword, statusFilter, t],
  )

  // Initial bootstrap after host handshake
  useEffect(() => {
    if (voucherToken) return
    if (hostStatus === 'loading') return
    let cancelled = false
    async function init() {
      try {
        const res = await apiFetch<{ user: AuthUser; depots: Depot[] }>('/me')
        if (cancelled) return
        setMe(res.user)
        setDepots(res.depots)
        const defDepot = res.depots[0]?.id ?? 1
        setActiveDepotId(defDepot)
        const initialTab: TabKey = isEmbed
          ? 'my'
          : res.user.is_staff
            ? 'pending'
            : res.user.is_finance
              ? 'outbound'
              : 'my'
        setTab(initialTab)
        await loadData(res.user, defDepot, false)
        if (!cancelled) setHasLoaded(true)
      } catch (e) {
        if (!cancelled) {
          setAuthError(
            e instanceof Error
              ? e.message
              : t('请在工作台宿主内打开收发室应用以完成身份认证', 'Open Mailroom inside the workspace host to authenticate'),
          )
          setHasLoaded(true)
        }
      }
    }
    void init()
    return () => {
      cancelled = true
    }
  }, [hostStatus, isEmbed, voucherToken])

  // Silent reload when depot or filters change after initial load
  useEffect(() => {
    if (!hasLoaded || !me || voucherToken) return
    const timer = window.setTimeout(() => {
      void loadData(me, activeDepotId, true)
    }, 150)
    return () => window.clearTimeout(timer)
  }, [activeDepotId, statusFilter, flagFilter, keyword, hasLoaded, me, loadData, voucherToken])

  // Consume deep-link query params from global federated search (?parcel_id=...&outbound_id=...&tab=...&depot_id=...)
  useEffect(() => {
    if (!hasLoaded || !me || authError || voucherToken || deepLinkConsumed.current) return
    const sp = new URLSearchParams(window.location.search)
    const targetParcelId = sp.get('parcel_id')
    const targetOutboundId = sp.get('outbound_id')
    const targetGrantId = sp.get('grant_id')
    const targetTab = sp.get('tab')
    const targetDepotRaw = sp.get('depot_id')
    if (!targetParcelId && !targetOutboundId && !targetGrantId && !targetTab && !targetDepotRaw) {
      return
    }
    deepLinkConsumed.current = true
    sp.delete('parcel_id')
    sp.delete('outbound_id')
    sp.delete('grant_id')
    sp.delete('tab')
    sp.delete('depot_id')
    const qs = sp.toString()
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    if (targetDepotRaw) {
      const parsedDepot = Number(targetDepotRaw)
      if (Number.isInteger(parsedDepot) && depots.some((d) => d.id === parsedDepot)) {
        setActiveDepotId(parsedDepot)
      }
    }

    if (targetParcelId) {
      const nextTab: TabKey =
        targetTab === 'pending' && me.is_staff
          ? 'pending'
          : targetTab === 'my'
            ? 'my'
            : me.is_staff
              ? 'pending'
              : 'my'
      setTab(nextTab)
      setSelectedParcelId(targetParcelId)
      setDetailOpen(true)
    } else if (targetOutboundId) {
      setTab('outbound')
      setFocusOutboundId(targetOutboundId)
    } else if (targetGrantId) {
      setTab('my')
    } else if (targetTab) {
      const allowedTabs: TabKey[] = me.is_staff
        ? ['intake', 'pending', 'outbound', 'my', 'inventory']
        : ['outbound', 'my']
      if (allowedTabs.includes(targetTab as TabKey)) {
        setTab(targetTab as TabKey)
      }
    }
  }, [hasLoaded, me, authError, voucherToken, depots])

  // Public invited proxy voucher page (no login required, strictly sanitized projection)
  if (voucherToken) {
    return <PublicVoucherPage token={voucherToken} />
  }

  const tabs: Array<{ id: TabKey; label: string; icon: React.ReactNode; badge?: number }> = me
    ? [
        ...(me.is_staff
          ? [
              { id: 'intake' as const, label: t('收件台', 'Intake'), icon: <PackagePlus className="size-3.5" /> },
              {
                id: 'pending' as const,
                label: t('待领取', 'Pending'),
                icon: <PackageCheck className="size-3.5" />,
                badge: (stats?.ready_count ?? 0) + (stats?.partial_count ?? 0) + (stats?.unclaimed_count ?? 0),
              },
            ]
          : []),
        { id: 'outbound' as const, label: t('寄件', 'Outbound'), icon: <Send className="size-3.5" /> },
        {
          id: 'my' as const,
          label: t('我的包裹', 'My Parcels'),
          icon: <Package className="size-3.5" />,
          badge: stats?.my_pending_count ?? 0,
        },
        ...(me.is_staff
          ? [{ id: 'inventory' as const, label: t('盘点', 'Inventory'), icon: <ClipboardCheck className="size-3.5" /> }]
          : []),
      ]
    : []

  const openParcel = (id: string) => {
    setSelectedParcelId(id)
    setDetailOpen(true)
  }

  // Embed self-service mode (?embed=1): authenticated personal desk only, transparent & compact
  if (isEmbed) {
    return (
      <div ref={embedRootRef} className="bg-transparent p-2">
        {!hideHeader && (
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <MailroomLogoIcon />
              <span className="text-sm font-semibold text-[var(--text)]">
                {t('我的包裹自助台', 'My Parcels Desk')}
              </span>
            </div>
          </div>
        )}
        {authError ? (
          <div className="rounded-2xl bg-[var(--block)] p-6 text-center text-xs text-[var(--text-2)]">
            {authError}
          </div>
        ) : (
          <MyParcelsPage
            parcels={myParcels}
            grants={myGrants}
            onOpenParcel={openParcel}
            onChanged={() => me && void loadData(me, activeDepotId, true)}
            compactEmbed
          />
        )}
        {me && (
          <ParcelDetailDrawer
            parcelId={selectedParcelId}
            open={detailOpen}
            onOpenChange={setDetailOpen}
            me={me}
            shelves={shelves}
            directoryUsers={directoryUsers}
            onChanged={() => void loadData(me, activeDepotId, true)}
          />
        )}
      </div>
    )
  }

  return (
    <div
      className={`flex h-[100dvh] flex-col overflow-hidden ${hosted ? 'bg-transparent' : 'bg-[var(--canvas)]'}`}
    >
      {/* Top App Header (transparent, no bottom border, capsule aligned) */}
      <header className="mr-app-header justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex shrink-0 items-center gap-2">
            <MailroomLogoIcon />
            <h1 className="truncate text-[15px] font-semibold leading-none text-[var(--text)]">
              {t('收发室', 'Mailroom')}
            </h1>
          </div>

          {/* Desktop Segmented Tabs: rounded-[12px] p-0.5 + rounded-[10px] h-[28px] */}
          {tabs.length > 1 && (
            <nav className="hidden rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex">
              {tabs.map((item) => {
                const active = tab === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium leading-none transition-colors whitespace-nowrap select-none ${
                      active
                        ? 'bg-[var(--segment)] text-[var(--text)]'
                        : 'text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                    style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                    {item.badge ? <CountBadge count={item.badge} tone={active ? 'primary' : 'neutral'} /> : null}
                  </button>
                )
              })}
            </nav>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {me && (
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void loadData(me, activeDepotId, false)}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors mr-hover-fill"
              title={t('刷新数据', 'Refresh')}
            >
              <RefreshCw className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{t('刷新', 'Refresh')}</span>
            </button>
          )}
        </div>
      </header>

      {/* Mobile Primary Tab Bar (<768px) */}
      {tabs.length > 1 && (
        <div className="mr-no-scrollbar shrink-0 overflow-x-auto bg-transparent px-4 pt-0 pb-3 md:hidden">
          <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
            {tabs.map((item) => {
              const active = tab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium leading-none whitespace-nowrap select-none ${
                    active ? 'bg-[var(--segment)] text-[var(--text)]' : 'text-[var(--text-2)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  <span>{item.label}</span>
                  {item.badge ? <CountBadge count={item.badge} tone={active ? 'primary' : 'neutral'} /> : null}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Main Fluid Scroll Workspace */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {!hasLoaded ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-22 animate-pulse rounded-2xl bg-[var(--block)]" />
              ))}
            </div>
            <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
          </div>
        ) : authError || !me ? (
          <div className="mx-auto mt-10 max-w-md rounded-2xl bg-[var(--block)] p-6 text-center">
            <AlertTriangle className="mx-auto mb-2.5 size-8 text-[var(--warning-text)]" />
            <div className="text-sm font-semibold">{t('身份认证未就绪', 'Authentication Required')}</div>
            <p className="mt-1.5 text-xs text-[var(--text-2)]">{authError}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* KPI Summary Row */}
            {stats && (
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
                <button
                  type="button"
                  onClick={() => setTab(me.is_staff ? 'pending' : 'my')}
                  className="mr-card-hover rounded-2xl bg-[var(--block)] p-3.5 text-left"
                >
                  <div className="text-xs text-[var(--text-3)]">
                    {me.is_staff ? t('站点在库待领', 'In Custody') : t('我的待领包裹', 'My Pending')}
                  </div>
                  <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--text)]">
                    {me.is_staff
                      ? stats.ready_count + stats.partial_count + stats.unclaimed_count
                      : stats.my_pending_count}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                    {me.is_staff
                      ? t(`待认领 ${stats.unclaimed_count} · 部分领 ${stats.partial_count}`, `Unclaimed ${stats.unclaimed_count}`)
                      : t('凭最新取件码领取', 'Use live pickup code')}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (me.is_staff) {
                      setFlagFilter('cold')
                      setTab('pending')
                    }
                  }}
                  className="mr-card-hover rounded-2xl bg-[var(--block)] p-3.5 text-left"
                >
                  <div className="flex items-center gap-1 text-xs text-[var(--info-text)]">
                    <Snowflake className="size-3.5" />
                    <span>{t('冷藏优先在库', 'Cold-Chain Active')}</span>
                  </div>
                  <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--text)]">
                    {stats.cold_active_count}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                    {t('优先提醒防变质', 'Priority reminder')}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (me.is_staff) {
                      setStatusFilter('quarantined')
                      setTab('pending')
                    }
                  }}
                  className="mr-card-hover rounded-2xl bg-[var(--block)] p-3.5 text-left"
                >
                  <div className="text-xs text-[var(--warning-text)]">
                    {t('超 24h 滞留 / 异常隔离', 'Overdue 24h / Quarantined')}
                  </div>
                  <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--text)]">
                    {stats.overdue_24h_count}{' '}
                    <span className="text-sm font-medium text-[var(--danger-text)]">
                      / {stats.quarantined_count + stats.open_disputes_count}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                    {t(`72h 滞留 ${stats.overdue_72h_count} · 纠纷 ${stats.open_disputes_count}`, `72h+ ${stats.overdue_72h_count}`)}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setTab('outbound')}
                  className="mr-card-hover rounded-2xl bg-[var(--block)] p-3.5 text-left"
                >
                  <div className="text-xs text-[var(--text-3)]">
                    {t('寄件待发 / 累计分摊寄费', 'Outbound Pending / Fees')}
                  </div>
                  <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--text)]">
                    {stats.outbound_pending_count}{' '}
                    <span className="text-sm font-semibold text-[var(--primary-text)]">
                      ¥{(stats.outbound_total_fee_cents / 100).toFixed(0)}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                    {t('按部门/成本中心核算', 'By dept & cost center')}
                  </div>
                </button>
              </div>
            )}

            {/* Active Page */}
            {tab === 'intake' && me.is_staff && (
              <IntakePage
                depots={depots}
                activeDepotId={activeDepotId}
                onDepotChange={setActiveDepotId}
                shelves={shelves}
                directoryUsers={directoryUsers}
                onOpenParcel={openParcel}
                onChanged={() => void loadData(me, activeDepotId, true)}
              />
            )}

            {tab === 'pending' && me.is_staff && (
              <PendingPage
                me={me}
                depots={depots}
                activeDepotId={activeDepotId}
                onDepotChange={setActiveDepotId}
                parcels={parcels}
                disputes={disputes}
                statusFilter={statusFilter}
                onStatusFilterChange={setStatusFilter}
                flagFilter={flagFilter}
                onFlagFilterChange={setFlagFilter}
                keyword={keyword}
                onKeywordChange={setKeyword}
                onOpenParcel={openParcel}
                onChanged={() => void loadData(me, activeDepotId, true)}
              />
            )}

            {tab === 'outbound' && (
              <OutboundPage
                me={me}
                depots={depots}
                activeDepotId={activeDepotId}
                departments={departments}
                shipments={shipments}
                allocations={allocations}
                focusOutboundId={focusOutboundId}
                onFocusOutboundConsumed={() => setFocusOutboundId(null)}
                onChanged={() => void loadData(me, activeDepotId, true)}
              />
            )}

            {tab === 'my' && (
              <MyParcelsPage
                parcels={myParcels}
                grants={myGrants}
                onOpenParcel={openParcel}
                onChanged={() => void loadData(me, activeDepotId, true)}
              />
            )}

            {tab === 'inventory' && me.is_staff && (
              <InventoryPage
                me={me}
                depots={depots}
                activeDepotId={activeDepotId}
                onDepotChange={setActiveDepotId}
                shelves={shelves}
                counts={counts}
                roles={roles}
                auditLogs={auditLogs}
                onChanged={() => void loadData(me, activeDepotId, true)}
              />
            )}
          </div>
        )}
      </main>

      {me && (
        <ParcelDetailDrawer
          parcelId={selectedParcelId}
          open={detailOpen}
          onOpenChange={setDetailOpen}
          me={me}
          shelves={shelves}
          directoryUsers={directoryUsers}
          onChanged={() => void loadData(me, activeDepotId, true)}
        />
      )}

      {!hosted && <Toaster theme={theme} position="top-center" richColors />}
    </div>
  )
}

export default function App() {
  return (
    <HostProvider>
      <MailroomAppInner />
    </HostProvider>
  )
}
