import { useEffect, useState } from 'react'
import { Toaster } from 'sonner'
import {
  Calculator,
  ClipboardList,
  ScanLine,
  UtensilsCrossed,
  ChefHat,
} from 'lucide-react'
import { HostProvider, useHost } from '@/lib/dootask'
import { I18nProvider, useI18n } from '@/lib/i18n'
import { api } from '@/lib/api'
import type { MePayload } from '@/lib/types'
import { OrderTodayPage } from '@/pages/OrderTodayPage'
import { MyOrdersPage } from '@/pages/MyOrdersPage'
import { CateringMgmtPage } from '@/pages/CateringMgmtPage'
import { PickupDeskPage } from '@/pages/PickupDeskPage'
import { SettlementPage } from '@/pages/SettlementPage'
import { VendorPublicPage } from '@/pages/VendorPublicPage'

type TabKey = 'order' | 'mine' | 'catering' | 'pickup' | 'settlement'

function extractVendorToken(pathname: string): string | null {
  const m = pathname.match(/\/vendor\/([^/?#]+)/)
  return m ? decodeURIComponent(m[1]) : null
}

function BrandMark() {
  return (
    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#5E9E48] text-white">
      <UtensilsCrossed className="h-4 w-4" strokeWidth={2.2} />
    </span>
  )
}

function LunchWorkspace() {
  const { hosted, theme } = useHost()
  const { isZh } = useI18n()
  const [tab, setTab] = useState<TabKey>('order')
  const [me, setMe] = useState<MePayload | null>(null)
  const [selectedSiteId, setSelectedSiteId] = useState('')
  const [error, setError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)

  const loadMe = async () => {
    try {
      const data = await api.getMe()
      setMe(data)
      setSelectedSiteId((prev) => prev || data.sites[0]?.id || 'site_hq')
      setError('')
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isZh
            ? '无法连接服务，请确认已在工作台内登录打开'
            : 'Failed to load user session',
      )
    }
  }

  useEffect(() => {
    void loadMe()
  }, [])

  const allTabs: Array<{ key: TabKey; label: string; visible: boolean }> = [
    { key: 'order', label: isZh ? '今日订餐' : 'Order', visible: true },
    { key: 'mine', label: isZh ? '我的订单' : 'My Orders', visible: true },
    {
      key: 'catering',
      label: isZh ? '供餐管理' : 'Catering',
      visible:
        !me ||
        me.capabilities.canManageCatering ||
        me.capabilities.vendorIds.length > 0,
    },
    {
      key: 'pickup',
      label: isZh ? '取餐台' : 'Pickup',
      visible: !me || me.capabilities.canVerifyPickup,
    },
    {
      key: 'settlement',
      label: isZh ? '结算' : 'Settlement',
      visible: !me || me.capabilities.canViewSettlement,
    },
  ]
  const tabs = allTabs.filter((t) => t.visible)

  const tabIcon = (key: TabKey) => {
    switch (key) {
      case 'order':
        return <UtensilsCrossed className="h-3.5 w-3.5 shrink-0" />
      case 'mine':
        return <ClipboardList className="h-3.5 w-3.5 shrink-0" />
      case 'catering':
        return <ChefHat className="h-3.5 w-3.5 shrink-0" />
      case 'pickup':
        return <ScanLine className="h-3.5 w-3.5 shrink-0" />
      case 'settlement':
        return <Calculator className="h-3.5 w-3.5 shrink-0" />
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-transparent text-[var(--text)]">
      {!hosted && <Toaster position="top-center" theme={theme} richColors />}

      {/* Transparent Header avoiding host capsule */}
      <header className="ln-header ln-no-print shrink-0">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex shrink-0 items-center gap-2">
            <BrandMark />
            <span className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
              {isZh ? '企业订餐' : 'Team Lunch'}
            </span>
          </div>

          {/* Desktop segmented tabs (concentric radius 12 / 10 / p-0.5, 32px outer) */}
          <nav
            aria-label="Primary"
            className="hidden items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
          >
            {tabs.map((t) => {
              const active = tab === t.key
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap select-none transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  {tabIcon(t.key)}
                  <span>{t.label}</span>
                </button>
              )
            })}
          </nav>
        </div>
      </header>

      {/* Mobile dedicated Tab bar (<768px) */}
      <div className="ln-no-print shrink-0 overflow-x-auto bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map((t) => {
            const active = tab === t.key
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`inline-flex h-[28px] items-center gap-1 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap select-none transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                <span>{t.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Content Area: desktop px-6 pt-4 (16px below header), mobile px-4 pt-0 */}
      <main className="min-h-0 flex-1 px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {error ? (
          <div className="mx-auto max-w-md rounded-2xl bg-[var(--block)] p-6 text-center">
            <p className="text-sm font-medium text-[var(--text)]">{error}</p>
            <button
              type="button"
              onClick={() => void loadMe()}
              className="mt-4 inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ln-hover-primary"
            >
              {isZh ? '重试加载' : 'Retry'}
            </button>
          </div>
        ) : !me ? (
          <div className="space-y-3">
            <div className="h-24 animate-pulse rounded-2xl bg-[var(--block)]" />
            <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
          </div>
        ) : (
          <>
            {tab === 'order' && (
              <OrderTodayPage
                sites={me.sites}
                selectedSiteId={selectedSiteId}
                onSelectSite={setSelectedSiteId}
                today={me.today}
                canProxyOrder={me.capabilities.canProxyOrder}
                currentUser={me.user}
                onOrderChanged={() => setRefreshKey((k) => k + 1)}
              />
            )}
            {tab === 'mine' && (
              <MyOrdersPage
                today={me.today}
                siteId={selectedSiteId}
                initialReminderPref={me.reminderPref}
                refreshKey={refreshKey}
              />
            )}
            {tab === 'catering' && (
              <CateringMgmtPage
                sites={me.sites}
                selectedSiteId={selectedSiteId}
                onSelectSite={setSelectedSiteId}
                today={me.today}
              />
            )}
            {tab === 'pickup' && (
              <PickupDeskPage siteId={selectedSiteId} today={me.today} />
            )}
            {tab === 'settlement' && (
              <SettlementPage
                sites={me.sites}
                selectedSiteId={selectedSiteId}
                onSelectSite={setSelectedSiteId}
                today={me.today}
                isAdmin={me.capabilities.isAdmin}
              />
            )}
          </>
        )}
      </main>
    </div>
  )
}

export default function App() {
  const vendorToken =
    typeof window !== 'undefined'
      ? extractVendorToken(window.location.pathname)
      : null

  return (
    <I18nProvider>
      <HostProvider skipHostConnect={Boolean(vendorToken)}>
        {vendorToken ? (
          <VendorPublicPage token={vendorToken} />
        ) : (
          <LunchWorkspace />
        )}
      </HostProvider>
    </I18nProvider>
  )
}
