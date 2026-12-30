import { useEffect, useState } from 'react'
import {
  BellOff,
  Check,
  QrCode,
  Receipt,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { PickupQrModal } from '@/components/PickupQrModal'
import { useI18n, mealTypeText, orderStatusText, payerTypeText } from '@/lib/i18n'
import type { OrderRecord, ReminderPref, SubsidyEntryRecord } from '@/lib/types'
import { api } from '@/lib/api'
import { confirmAction, pickHostUsers, showToast } from '@/lib/dootask'
import { formatDateTimeShort, formatYuan } from '@/lib/utils'

export interface MyOrdersPageProps {
  today: string
  siteId: string
  initialReminderPref: ReminderPref
  refreshKey: number
}

export function MyOrdersPage({
  today,
  siteId,
  initialReminderPref,
  refreshKey,
}: MyOrdersPageProps) {
  const { isZh } = useI18n()
  const [orders, setOrders] = useState<OrderRecord[]>([])
  const [subsidyLimit, setSubsidyLimit] = useState(0)
  const [subsidyUsed, setSubsidyUsed] = useState(0)
  const [subsidyAvail, setSubsidyAvail] = useState(0)
  const [entries, setEntries] = useState<SubsidyEntryRecord[]>([])
  const [showLedger, setShowLedger] = useState(false)
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState('all')

  const [qrOrder, setQrOrder] = useState<OrderRecord | null>(null)
  const [qrOpen, setQrOpen] = useState(false)

  // Reminder DND drawer
  const [prefOpen, setPrefOpen] = useState(false)
  const [pref, setPref] = useState<ReminderPref>(initialReminderPref)
  const [savingPref, setSavingPref] = useState(false)

  const loadData = async () => {
    try {
      const [ordRes, subRes] = await Promise.all([
        api.listOrders({ scope: 'mine', status: statusFilter }),
        api.getMySubsidy({ serviceDate: today, mealType: 'lunch', siteId }),
      ])
      setOrders(ordRes.orders)
      setSubsidyLimit(subRes.limitCents)
      setSubsidyUsed(subRes.usedCents)
      setSubsidyAvail(subRes.availableCents)
      setEntries(subRes.entries)
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '加载订单失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadData()
  }, [statusFilter, siteId, refreshKey])

  const handleCancel = async (order: OrderRecord) => {
    const ok = await confirmAction({
      title: isZh ? '确认取消该订餐订单？' : 'Cancel this meal order?',
      content: isZh
        ? `取消 ${order.serviceDate} ${mealTypeText(order.mealType, true)}（${order.orderNo}）后，所占库存将立即释放，已扣餐补 ${formatYuan(order.subsidyCents)} 将按原分摊全额冲回。`
        : `Cancelling ${order.orderNo} will release reserved stock and refund ${formatYuan(order.subsidyCents)} subsidy.`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.cancelOrder(order.id, isZh ? '本人截止前取消' : 'Cancelled by employee')
      await showToast('success', isZh ? '订单已取消，餐补已恢复' : 'Cancelled & subsidy restored')
      await loadData()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '取消失败')
    }
  }

  const handleDelegate = async (order: OrderRecord) => {
    const picked = await pickHostUsers({
      selected: order.delegateUserid > 0 ? [order.delegateUserid] : [],
      max: 1,
    })
    if (picked.status === 'standalone') {
      await showToast(
        'info',
        isZh
          ? '请在 DooTask 客户端内选择代领同事'
          : 'Please select a delegate inside DooTask',
      )
      return
    }
    if (picked.status !== 'picked' || !picked.users[0]) {
      return
    }
    const uid = picked.users[0].userid
    const name = picked.users[0].nickname
    try {
      await api.delegateOrder(order.id, uid, name)
      await showToast('success', isZh ? `已授权 ${name} 代领` : `Delegated to ${name}`)
      await loadData()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '设置代领失败')
    }
  }

  const handleConsent = async (orderId: string, portionId: string, accept: boolean) => {
    try {
      await api.respondSubstitute(orderId, portionId, accept)
      await showToast(
        'success',
        accept
          ? isZh
            ? '已同意售罄替代菜品'
            : 'Accepted substitution'
          : isZh
            ? '已拒绝替代并冲回该份餐补'
            : 'Rejected & refunded',
      )
      await loadData()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '处理失败')
    }
  }

  return (
    <div className="space-y-4">
      {/* Subsidy summary strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{isZh ? '今日餐补总额度' : 'Meal Subsidy Limit'}</div>
          <div className="mt-1 text-xl font-bold text-[var(--text)] tabular-nums">
            {formatYuan(subsidyLimit)}
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{isZh ? '当前可用餐补' : 'Available Subsidy'}</div>
          <div className="mt-1 text-xl font-bold text-[var(--primary-text)] tabular-nums">
            {formatYuan(subsidyAvail)}
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{isZh ? '已占用/实扣' : 'Used'}</div>
          <div className="mt-1 text-xl font-bold text-[var(--text)] tabular-nums">
            {formatYuan(subsidyUsed)}
          </div>
        </div>
        <div className="flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{isZh ? '快捷设置' : 'Preferences'}</div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowLedger((v) => !v)}
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] ln-hover-fill"
            >
              <Receipt className="h-3.5 w-3.5" />
              <span>{isZh ? '餐补流水' : 'Ledger'}</span>
            </button>
            <button
              type="button"
              onClick={() => setPrefOpen(true)}
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] ln-hover-fill"
            >
              <BellOff className="h-3.5 w-3.5" />
              <span>{isZh ? '提醒/免打扰' : 'DND'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible subsidy ledger */}
      {showLedger && (
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <h3 className="mb-3 text-sm font-semibold text-[var(--text)]">
            {isZh ? '餐补账本流水（整数分精确记账）' : 'Subsidy Ledger Entries'}
          </h3>
          {entries.length === 0 ? (
            <p className="text-xs text-[var(--text-3)]">{isZh ? '暂无补贴变动记录' : 'No ledger entries yet'}</p>
          ) : (
            <div className="divide-y divide-[var(--separator)]">
              {entries.slice(0, 12).map((e) => (
                <div key={e.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[var(--text)]">{e.reason}</div>
                    <div className="text-[11px] text-[var(--text-3)] tabular-nums">
                      {e.serviceDate} · {formatDateTimeShort(e.createdAt)}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 font-semibold tabular-nums ${
                      e.amountCents >= 0 ? 'text-[var(--primary-text)]' : 'text-[var(--text)]'
                    }`}
                  >
                    {e.amountCents >= 0 ? '+' : ''}
                    {formatYuan(e.amountCents)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Status filter pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(['all', 'active', 'locked', 'ready', 'picked', 'cancelled'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`inline-flex h-7 items-center rounded-full px-3 text-xs font-medium transition-colors ${
              statusFilter === st
                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                : 'bg-[var(--block)] text-[var(--text-2)] ln-hover-fill'
            }`}
          >
            {st === 'all' ? (isZh ? '全部订单' : 'All') : orderStatusText(st, isZh)}
          </button>
        ))}
      </div>

      {/* Orders: wide screen table / narrow screen cards */}
      {loading ? (
        <div className="h-48 animate-pulse rounded-2xl bg-[var(--block)]" />
      ) : orders.length === 0 ? (
        <div className="rounded-2xl bg-[var(--block)] py-14 text-center text-sm text-[var(--text-3)]">
          {isZh ? '暂无订餐记录，去「今日订餐」选一份吧' : 'No orders yet'}
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                    <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">{isZh ? '日期/餐次' : 'Date & Meal'}</th>
                    <th className="px-3 py-3 font-medium whitespace-nowrap">{isZh ? '餐品明细' : 'Items'}</th>
                    <th className="px-3 py-3 font-medium whitespace-nowrap">{isZh ? '取餐点 / 归属' : 'Pickup / Payer'}</th>
                    <th className="px-3 py-3 font-medium whitespace-nowrap">{isZh ? '原价 / 补贴 / 自付' : 'Amount'}</th>
                    <th className="px-3 py-3 font-medium whitespace-nowrap">{isZh ? '状态' : 'Status'}</th>
                    <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">{isZh ? '操作' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {orders.map((ord) => {
                    const canCancel = ord.status === 'active' && Date.now() < ord.cutoffAt
                    return (
                      <tr key={ord.id} className="ln-row-hover transition-colors">
                        <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                          <div className="font-medium text-[var(--text)] tabular-nums">
                            {ord.serviceDate} · {mealTypeText(ord.mealType, isZh)}
                          </div>
                          <div className="text-[11px] text-[var(--text-3)] font-mono">{ord.orderNo}</div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="space-y-1">
                            {ord.portions.map((p) => (
                              <div key={p.id} className="flex items-center gap-2">
                                <span className="text-[var(--text)]">
                                  {p.itemName}
                                  {p.optionSelected ? ` (${p.optionSelected})` : ''}
                                </span>
                                {p.substituteConsent === 'pending' && (
                                  <span className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => void handleConsent(ord.id, p.id, true)}
                                      className="inline-flex h-5 items-center gap-0.5 rounded bg-[var(--primary-soft)] px-1.5 text-[11px] text-[var(--primary-text)]"
                                    >
                                      <Check className="h-3 w-3" />
                                      {isZh ? '同意替代' : 'Accept'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleConsent(ord.id, p.id, false)}
                                      className="inline-flex h-5 items-center gap-0.5 rounded bg-[var(--danger-soft)] px-1.5 text-[11px] text-[var(--danger-text)]"
                                    >
                                      <X className="h-3 w-3" />
                                      {isZh ? '拒绝退补' : 'Reject'}
                                    </button>
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="text-[var(--text)]">{ord.pickupPointName}</div>
                          <div className="text-[11px] text-[var(--text-3)]">
                            {payerTypeText(ord.payerType, isZh)}
                            {ord.delegateName ? ` · 代领:${ord.delegateName}` : ''}
                          </div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap tabular-nums">
                          <div className="font-medium text-[var(--text)]">{formatYuan(ord.totalPriceCents)}</div>
                          <div className="text-[11px] text-[var(--primary-text)]">
                            -{formatYuan(ord.subsidyCents)} / 自付 {formatYuan(ord.selfPayCents)}
                          </div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
                              ord.status === 'picked'
                                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                : ord.status === 'cancelled' || ord.status === 'halted_refunded'
                                  ? 'bg-[var(--fill)] text-[var(--text-3)]'
                                  : ord.status === 'unclaimed'
                                    ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                                    : 'bg-[var(--info-soft)] text-[var(--info-text)]'
                            }`}
                          >
                            {orderStatusText(ord.status, isZh)}
                          </span>
                        </td>
                        <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {ord.status !== 'cancelled' && ord.status !== 'halted_refunded' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setQrOrder(ord)
                                  setQrOpen(true)
                                }}
                                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2 text-xs text-[var(--text)] ln-hover-fill"
                              >
                                <QrCode className="h-3.5 w-3.5" />
                                <span>{isZh ? '取餐码' : 'QR'}</span>
                              </button>
                            )}
                            {ord.status !== 'picked' &&
                              ord.status !== 'cancelled' &&
                              ord.status !== 'halted_refunded' && (
                                <button
                                  type="button"
                                  onClick={() => void handleDelegate(ord)}
                                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2 text-xs text-[var(--text-2)] ln-hover-fill"
                                >
                                  <UserCheck className="h-3.5 w-3.5" />
                                  <span>{isZh ? '代领' : 'Delegate'}</span>
                                </button>
                              )}
                            {canCancel && (
                              <button
                                type="button"
                                onClick={() => void handleCancel(ord)}
                                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2 text-xs text-[var(--danger-text)]"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                <span>{isZh ? '退单' : 'Cancel'}</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile cards (< 768px) */}
          <div className="space-y-3 md:hidden">
            {orders.map((ord) => {
              const canCancel = ord.status === 'active' && Date.now() < ord.cutoffAt
              return (
                <div key={ord.id} className="space-y-3 rounded-2xl bg-[var(--block)] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-[var(--text)] tabular-nums">
                        {ord.serviceDate} · {mealTypeText(ord.mealType, isZh)}
                      </div>
                      <div className="text-xs text-[var(--text-3)]">{ord.pickupPointName}</div>
                    </div>
                    <span className="shrink-0 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                      {orderStatusText(ord.status, isZh)}
                    </span>
                  </div>
                  <div className="space-y-1 text-xs text-[var(--text-2)]">
                    {ord.portions.map((p) => (
                      <div key={p.id}>
                        {p.itemName}
                        {p.optionSelected ? ` (${p.optionSelected})` : ''}
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--separator)] pt-2.5 text-xs">
                    <span className="tabular-nums font-medium text-[var(--text)]">
                      {formatYuan(ord.totalPriceCents)}
                      <span className="ml-1.5 font-normal text-[var(--primary-text)]">
                        -{formatYuan(ord.subsidyCents)}
                      </span>
                    </span>
                    <div className="flex items-center gap-2">
                      {ord.status !== 'cancelled' && ord.status !== 'halted_refunded' && (
                        <button
                          type="button"
                          onClick={() => {
                            setQrOrder(ord)
                            setQrOpen(true)
                          }}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                        >
                          <QrCode className="h-3.5 w-3.5" />
                          <span>{ord.pickupCode}</span>
                        </button>
                      )}
                      {canCancel && (
                        <button
                          type="button"
                          onClick={() => void handleCancel(ord)}
                          className="inline-flex h-8 items-center rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                        >
                          {isZh ? '退单' : 'Cancel'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}

      <PickupQrModal
        open={qrOpen}
        onOpenChange={setQrOpen}
        order={qrOrder}
        onDelegateClick={(o) => void handleDelegate(o)}
      />

      <Drawer
        open={prefOpen}
        onOpenChange={setPrefOpen}
        title={isZh ? '个人提醒与免打扰设置' : 'Reminder & DND Preferences'}
        description={isZh ? '临时停餐与退补通知将优先直达，不受免打扰屏蔽' : 'Emergency halt notices bypass DND'}
        footer={
          <button
            type="button"
            disabled={savingPref}
            onClick={async () => {
              setSavingPref(true)
              try {
                await api.saveReminderPref(pref)
                await showToast('success', isZh ? '提醒设置已保存' : 'Saved')
                setPrefOpen(false)
              } catch (err) {
                await showToast('error', err instanceof Error ? err.message : '保存失败')
              } finally {
                setSavingPref(false)
              }
            }}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ln-hover-primary disabled:opacity-50"
          >
            {isZh ? '保存设置' : 'Save'}
          </button>
        }
      >
        <div className="space-y-4">
          <label className="flex items-center justify-between rounded-xl bg-[var(--block-2)] p-3.5 text-sm">
            <span>{isZh ? '开餐通知' : 'Menu Open Reminder'}</span>
            <input
              type="checkbox"
              checked={pref.notifyOpen}
              onChange={(e) => setPref({ ...pref, notifyOpen: e.target.checked })}
              className="h-4 w-4 accent-[var(--brand)]"
            />
          </label>
          <label className="flex items-center justify-between rounded-xl bg-[var(--block-2)] p-3.5 text-sm">
            <span>{isZh ? '截止前 30 分钟未订提醒' : '30-min Cutoff Reminder (Unordered)'}</span>
            <input
              type="checkbox"
              checked={pref.notifyCutoff}
              onChange={(e) => setPref({ ...pref, notifyCutoff: e.target.checked })}
              className="h-4 w-4 accent-[var(--brand)]"
            />
          </label>
          <label className="flex items-center justify-between rounded-xl bg-[var(--block-2)] p-3.5 text-sm">
            <span>{isZh ? '餐品送达可取及滞留提醒' : 'Pickup Ready & Overdue Reminder'}</span>
            <input
              type="checkbox"
              checked={pref.notifyReady}
              onChange={(e) => setPref({ ...pref, notifyReady: e.target.checked })}
              className="h-4 w-4 accent-[var(--brand)]"
            />
          </label>
          <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
            <label className="flex items-center justify-between text-sm">
              <span>{isZh ? '开启免打扰时段' : 'Enable Quiet Hours (DND)'}</span>
              <input
                type="checkbox"
                checked={pref.dndEnabled}
                onChange={(e) => setPref({ ...pref, dndEnabled: e.target.checked })}
                className="h-4 w-4 accent-[var(--brand)]"
              />
            </label>
            {pref.dndEnabled && (
              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label className="mb-1 block text-xs text-[var(--text-3)]">{isZh ? '开始' : 'Start'}</label>
                  <input
                    type="time"
                    value={pref.dndStart}
                    onChange={(e) => setPref({ ...pref, dndStart: e.target.value })}
                    className="ln-input"
                  />
                </div>
                <div className="min-w-0">
                  <label className="mb-1 block text-xs text-[var(--text-3)]">{isZh ? '结束' : 'End'}</label>
                  <input
                    type="time"
                    value={pref.dndEnd}
                    onChange={(e) => setPref({ ...pref, dndEnd: e.target.value })}
                    className="ln-input"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </Drawer>
    </div>
  )
}
