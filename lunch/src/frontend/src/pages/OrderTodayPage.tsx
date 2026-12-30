import { useEffect, useMemo, useState } from 'react'
import {
  Clock,
  MapPin,
  QrCode,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  UtensilsCrossed,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { OrderDrawer } from '@/components/OrderDrawer'
import { PickupQrModal } from '@/components/PickupQrModal'
import { useI18n, categoryText, mealTypeText, slotStatusText } from '@/lib/i18n'
import type {
  MealSlotRecord,
  MenuItemRecord,
  OrderRecord,
  SiteRecord,
  UserLite,
} from '@/lib/types'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { formatCountdown, formatYuan } from '@/lib/utils'

export interface OrderTodayPageProps {
  sites: SiteRecord[]
  selectedSiteId: string
  onSelectSite: (siteId: string) => void
  today: string
  canProxyOrder: boolean
  currentUser: UserLite
  onOrderChanged: () => void
}

function addDays(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number)
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + delta))
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n))
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`
}

function weekdayLabel(ymd: string, isZh: boolean): string {
  const [y, m, d] = ymd.split('-').map(Number)
  const wd = new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay()
  const zh = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const en = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  return isZh ? zh[wd] : en[wd]
}

export function OrderTodayPage({
  sites,
  selectedSiteId,
  onSelectSite,
  today,
  canProxyOrder,
  currentUser,
  onOrderChanged,
}: OrderTodayPageProps) {
  const { isZh } = useI18n()
  const [selectedDate, setSelectedDate] = useState(today)
  const [mealType, setMealType] = useState('lunch')
  const [category, setCategory] = useState('all')
  const [slots, setSlots] = useState<MealSlotRecord[]>([])
  const [myOrders, setMyOrders] = useState<OrderRecord[]>([])
  const [subsidyAvail, setSubsidyAvail] = useState<number | null>(null)
  const [subsidyLimit, setSubsidyLimit] = useState<number>(0)
  const [loading, setLoading] = useState(true)
  const [nowMs, setNowMs] = useState(Date.now())

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [pickedItem, setPickedItem] = useState<MenuItemRecord | null>(null)
  const [editingOrder, setEditingOrder] = useState<OrderRecord | null>(null)
  const [qrOrder, setQrOrder] = useState<OrderRecord | null>(null)
  const [qrOpen, setQrOpen] = useState(false)
  const [reordering, setReordering] = useState(false)

  const dates = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(today, i)),
    [today],
  )

  const loadData = async () => {
    try {
      const [menuRes, subRes] = await Promise.all([
        api.listMenus({
          siteId: selectedSiteId,
          fromDate: today,
          toDate: addDays(today, 6),
        }),
        api.getMySubsidy({
          serviceDate: selectedDate,
          mealType,
          siteId: selectedSiteId,
        }),
      ])
      setSlots(menuRes.slots)
      setMyOrders(menuRes.myOrders)
      setSubsidyAvail(subRes.availableCents)
      setSubsidyLimit(subRes.limitCents)
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '加载菜单失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadData()
  }, [selectedSiteId, selectedDate, mealType])

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])

  const currentSite = sites.find((s) => s.id === selectedSiteId) ?? sites[0] ?? null
  const daySlots = slots.filter((s) => s.serviceDate === selectedDate)
  const activeSlot =
    daySlots.find((s) => s.mealType === mealType) ?? daySlots[0] ?? null

  const existingOrderForSlot = useMemo(() => {
    if (!activeSlot) return null
    return (
      myOrders.find(
        (o) =>
          o.slotId === activeSlot.id &&
          o.ownerUserid === currentUser.userid &&
          o.status !== 'cancelled' &&
          o.status !== 'halted_refunded',
      ) ?? null
    )
  }, [activeSlot, myOrders, currentUser.userid])

  const lastCompletedOrder = useMemo(() => {
    return myOrders.find((o) => o.status !== 'cancelled' && o.status !== 'halted_refunded') ?? null
  }, [myOrders])

  const filteredItems = useMemo(() => {
    if (!activeSlot) return []
    if (category === 'all') return activeSlot.items
    return activeSlot.items.filter((it) => it.category === category)
  }, [activeSlot, category])

  const isClosed =
    !activeSlot || activeSlot.status !== 'open' || nowMs >= activeSlot.cutoffAt

  const handleReorder = async () => {
    if (!lastCompletedOrder || !activeSlot) return
    setReordering(true)
    try {
      const res = await api.reorder(lastCompletedOrder.id, activeSlot.id)
      await showToast('success', isZh ? '已按常用餐单快速下单' : 'Reordered successfully')
      setQrOrder(res.order)
      setQrOpen(true)
      await loadData()
      onOrderChanged()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '再来一单失败')
    } finally {
      setReordering(false)
    }
  }

  return (
    <div className="space-y-4 pb-20 md:pb-0">
      {/* Top filter bar: Site + Subsidy Badge + Reorder */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <AppSelect
            variant="pill"
            value={selectedSiteId}
            onValueChange={onSelectSite}
            options={sites.map((s) => ({ value: s.id, label: s.name }))}
            placeholder={isZh ? '选择园区' : 'Site'}
            className="max-w-[200px]"
          />
          {subsidyAvail !== null && subsidyLimit > 0 && (
            <div className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-full bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] tabular-nums">
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>
                {isZh ? '可用餐补 ' : 'Subsidy '}
                {formatYuan(subsidyAvail)}
              </span>
            </div>
          )}
        </div>

        {lastCompletedOrder && activeSlot && !isClosed && !existingOrderForSlot && (
          <button
            type="button"
            disabled={reordering}
            onClick={() => void handleReorder()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-full bg-[var(--block)] px-3.5 text-xs font-medium text-[var(--text)] ln-card-hover disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5 text-[var(--primary-text)]" />
            <span>{isZh ? '常用再来一单' : 'Quick Reorder'}</span>
          </button>
        )}
      </div>

      {/* 7-day horizontal date strip */}
      <div className="-mx-1 -mt-1 flex gap-2 overflow-x-auto px-1 pt-1 pb-2">
        {dates.map((d) => {
          const active = d === selectedDate
          const hasSlot = slots.some((s) => s.serviceDate === d)
          return (
            <button
              key={d}
              type="button"
              onClick={() => setSelectedDate(d)}
              className={`flex min-w-[78px] shrink-0 flex-col items-center rounded-xl px-3 py-2 text-center transition-colors ${
                active
                  ? 'bg-[var(--brand)] text-white'
                  : 'bg-[var(--block)] text-[var(--text)] ln-card-hover'
              }`}
            >
              <span
                className={`text-[11px] ${active ? 'text-white/85' : 'text-[var(--text-3)]'}`}
              >
                {d === today ? (isZh ? '今天' : 'Today') : weekdayLabel(d, isZh)}
              </span>
              <span className="mt-0.5 text-sm font-semibold tabular-nums">
                {d.slice(5)}
              </span>
              <span
                className={`mt-1 h-1.5 w-1.5 rounded-full ${
                  hasSlot
                    ? active
                      ? 'bg-white'
                      : 'bg-[var(--brand)]'
                    : 'bg-transparent'
                }`}
              />
            </button>
          )
        })}
      </div>

      {/* Meal slot switcher & live countdown banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--block)] p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
            {(['lunch', 'dinner', 'breakfast', 'supper'] as const).map((mt) => {
              const exists = daySlots.some((s) => s.mealType === mt)
              const active = (activeSlot?.mealType ?? mealType) === mt
              if (!exists && mt !== 'lunch' && mt !== 'dinner') return null
              return (
                <button
                  key={mt}
                  type="button"
                  onClick={() => setMealType(mt)}
                  className={`inline-flex h-[28px] items-center rounded-[10px] px-3 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  {mealTypeText(mt, isZh)}
                </button>
              )
            })}
          </div>

          {activeSlot && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                isClosed
                  ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                  : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
              }`}
            >
              <Clock className="h-3 w-3" />
              <span className="tabular-nums">
                {activeSlot.status !== 'open'
                  ? slotStatusText(activeSlot.status, isZh)
                  : formatCountdown(activeSlot.cutoffAt, nowMs, isZh)}
              </span>
            </span>
          )}
        </div>

        {activeSlot && (
          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-2)]">
            <span className="inline-flex items-center gap-1 tabular-nums">
              <MapPin className="h-3.5 w-3.5 text-[var(--text-3)]" />
              {isZh ? '取餐 ' : 'Pickup '}
              {activeSlot.pickupStart}–{activeSlot.pickupEnd}
            </span>
            {existingOrderForSlot && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setQrOrder(existingOrderForSlot)
                    setQrOpen(true)
                  }}
                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  <span className="font-mono">{existingOrderForSlot.pickupCode}</span>
                </button>
                {!isClosed && (
                  <button
                    type="button"
                    onClick={() => {
                      setPickedItem(null)
                      setEditingOrder(existingOrderForSlot)
                      setDrawerOpen(true)
                    }}
                    className="inline-flex h-7 items-center rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] ln-hover-button"
                  >
                    {isZh ? '修改餐单' : 'Modify'}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Category pills */}
      {activeSlot && activeSlot.items.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {['all', 'set_meal', 'light', 'noodle', 'vegetarian', 'drink'].map((cat) => {
            const count =
              cat === 'all'
                ? activeSlot.items.length
                : activeSlot.items.filter((i) => i.category === cat).length
            if (cat !== 'all' && count === 0) return null
            const active = category === cat
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    : 'bg-[var(--block)] text-[var(--text-2)] ln-hover-fill'
                }`}
              >
                <span>{cat === 'all' ? (isZh ? '全部' : 'All') : categoryText(cat, isZh)}</span>
                <span className="tabular-nums opacity-75">{count}</span>
              </button>
            )
          })}
        </div>
      )}

      {/* Menu grid */}
      {loading ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-44 animate-pulse rounded-2xl bg-[var(--block)] p-4" />
          ))}
        </div>
      ) : !activeSlot || filteredItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] py-16 text-center">
          <UtensilsCrossed className="mb-3 h-10 w-10 text-[var(--text-4)]" />
          <p className="text-sm font-medium text-[var(--text-2)]">
            {isZh ? '该日期暂无开放供餐菜单' : 'No menu available for this date'}
          </p>
          <p className="mt-1 text-xs text-[var(--text-3)]">
            {isZh ? '请切换其他日期、餐次或在供餐管理中排餐' : 'Try another date or meal slot'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filteredItems.map((item) => {
            const soldOut =
              item.soldOutStatus === 'sold_out' || item.remainingQty === 0
            const estSubsidy =
              subsidyAvail !== null ? Math.min(subsidyAvail, item.priceCents) : 0
            const estSelf = Math.max(0, item.priceCents - estSubsidy)

            return (
              <div
                key={item.id}
                className="flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4 ln-card-hover"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-[15px] font-semibold text-[var(--text)]">
                        {item.name}
                      </h3>
                      <p className="mt-0.5 text-xs text-[var(--text-3)]">
                        {item.vendorName} · {categoryText(item.category, isZh)}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                        soldOut
                          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                          : item.remainingQty > 0 && item.remainingQty <= 5
                            ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                            : 'bg-[var(--fill)] text-[var(--text-2)]'
                      }`}
                    >
                      {soldOut
                        ? isZh
                          ? '已售罄'
                          : 'Sold Out'
                        : item.remainingQty > 0
                          ? isZh
                            ? `余 ${item.remainingQty} 份`
                            : `${item.remainingQty} left`
                          : isZh
                            ? '不限量'
                            : 'Open'}
                    </span>
                  </div>

                  {item.description && (
                    <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-2)]">
                      {item.description}
                    </p>
                  )}

                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {item.allergens.map((a) => (
                      <span
                        key={a}
                        className="rounded-md bg-[var(--warning-soft)] px-1.5 py-0.5 text-[11px] text-[var(--warning-text)]"
                      >
                        {a}
                      </span>
                    ))}
                    {item.options.slice(0, 3).map((opt) => (
                      <span
                        key={opt}
                        className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] text-[var(--text-3)]"
                      >
                        {opt}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="mt-4 flex items-end justify-between gap-2 border-t border-[var(--separator)] pt-3">
                  <div>
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-base font-bold text-[var(--text)] tabular-nums">
                        {formatYuan(item.priceCents)}
                      </span>
                      {estSubsidy > 0 && (
                        <span className="text-[11px] font-medium text-[var(--primary-text)] tabular-nums">
                          {isZh ? `补贴后自付 ${formatYuan(estSelf)}` : `Self ${formatYuan(estSelf)}`}
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isClosed || soldOut}
                    onClick={() => {
                      setEditingOrder(existingOrderForSlot)
                      setPickedItem(item)
                      setDrawerOpen(true)
                    }}
                    className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white ln-hover-primary disabled:opacity-45"
                  >
                    <ShoppingBag className="h-3.5 w-3.5" />
                    <span>
                      {existingOrderForSlot
                        ? isZh
                          ? '更换/加订'
                          : 'Change'
                        : isZh
                          ? '立即选餐'
                          : 'Order'}
                    </span>
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Mobile sticky bottom summary bar */}
      {activeSlot && !isClosed && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-[var(--separator)] bg-[var(--block)] px-4 pt-2.5 pb-[calc(12px+var(--safe-area-bottom,0px))] md:hidden">
          <div className="min-w-0 text-xs">
            <div className="truncate font-medium text-[var(--text)]">
              {existingOrderForSlot
                ? `${isZh ? '已订：' : 'Ordered: '}${existingOrderForSlot.pickupCode}`
                : `${activeSlot.serviceDate.slice(5)} ${mealTypeText(activeSlot.mealType, isZh)}`}
            </div>
            <div className="text-[11px] text-[var(--text-3)] tabular-nums">
              {subsidyAvail !== null && subsidyLimit > 0
                ? `${isZh ? '可用餐补 ' : 'Subsidy '}${formatYuan(subsidyAvail)}`
                : formatCountdown(activeSlot.cutoffAt, nowMs, isZh)}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingOrder(existingOrderForSlot)
              setPickedItem(filteredItems[0] ?? null)
              setDrawerOpen(true)
            }}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--brand)] px-4 text-sm font-medium text-white"
          >
            <span>{existingOrderForSlot ? (isZh ? '修改餐单' : 'Edit Order') : isZh ? '去选餐' : 'Order Now'}</span>
          </button>
        </div>
      )}

      <OrderDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        slot={activeSlot}
        site={currentSite}
        initialItem={pickedItem}
        editingOrder={editingOrder}
        canProxyOrder={canProxyOrder}
        currentUser={currentUser}
        onSuccess={(ord) => {
          setQrOrder(ord)
          setQrOpen(true)
          void loadData()
          onOrderChanged()
        }}
      />

      <PickupQrModal
        open={qrOpen}
        onOpenChange={setQrOpen}
        order={qrOrder}
      />
    </div>
  )
}
