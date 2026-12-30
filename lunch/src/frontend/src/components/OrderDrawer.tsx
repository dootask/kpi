import { useEffect, useState } from 'react'
import { AlertTriangle, Minus, Plus, UserPlus, Users } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { AppSelect } from '@/components/AppSelect'
import { useI18n, mealTypeText } from '@/lib/i18n'
import type {
  MealSlotRecord,
  MenuItemRecord,
  OrderPreviewResult,
  OrderRecord,
  SiteRecord,
  UserLite,
} from '@/lib/types'
import { api } from '@/lib/api'
import { pickHostUsers, showToast } from '@/lib/dootask'
import { createIdempotencyKey, formatYuan } from '@/lib/utils'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export interface OrderDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  slot: MealSlotRecord | null
  site: SiteRecord | null
  initialItem?: MenuItemRecord | null
  editingOrder?: OrderRecord | null
  canProxyOrder: boolean
  currentUser: UserLite
  onSuccess: (order: OrderRecord) => void
}

export function OrderDrawer({
  open,
  onOpenChange,
  slot,
  site,
  initialItem,
  editingOrder,
  canProxyOrder,
  currentUser,
  onSuccess,
}: OrderDrawerProps) {
  const { isZh } = useI18n()
  const displaySlot = useFrozenSnapshot(slot, open)
  const displaySite = useFrozenSnapshot(site, open)
  const displayEdit = useFrozenSnapshot(editingOrder, open)

  const [selectedItems, setSelectedItems] = useState<
    Array<{ menuItemId: string; optionSelected: string; qty: number }>
  >([])
  const [pickupPointId, setPickupPointId] = useState('')
  const [payerType, setPayerType] = useState<'employee' | 'department' | 'company_guest'>('employee')
  const [isProxy, setIsProxy] = useState(false)
  const [proxyUser, setProxyUser] = useState<UserLite | null>(null)
  const [guestName, setGuestName] = useState('')
  const [note, setNote] = useState('')
  const [preview, setPreview] = useState<OrderPreviewResult | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [idemKey, setIdemKey] = useState('')

  useEffect(() => {
    if (!open || !slot) return
    setIdemKey(createIdempotencyKey('ord'))
    const defaultPp = site?.pickupPoints[0]?.id ?? ''
    if (editingOrder) {
      setPickupPointId(editingOrder.pickupPointId || defaultPp)
      setPayerType(
        (editingOrder.payerType as 'employee' | 'department' | 'company_guest') || 'employee',
      )
      setIsProxy(editingOrder.isProxy)
      setProxyUser(
        editingOrder.isProxy && editingOrder.ownerUserid > 0
          ? { userid: editingOrder.ownerUserid, nickname: editingOrder.ownerName }
          : null,
      )
      setGuestName(editingOrder.guestName || '')
      setNote(editingOrder.note || '')
      const grouped = new Map<string, { menuItemId: string; optionSelected: string; qty: number }>()
      for (const p of editingOrder.portions) {
        const k = `${p.menuItemId}__${p.optionSelected}`
        const cur = grouped.get(k)
        if (cur) cur.qty += 1
        else grouped.set(k, { menuItemId: p.menuItemId, optionSelected: p.optionSelected, qty: 1 })
      }
      setSelectedItems(Array.from(grouped.values()))
    } else {
      setPickupPointId(defaultPp)
      setPayerType('employee')
      setIsProxy(false)
      setProxyUser(null)
      setGuestName('')
      setNote('')
      if (initialItem) {
        setSelectedItems([
          {
            menuItemId: initialItem.id,
            optionSelected: initialItem.options[0] ?? '',
            qty: 1,
          },
        ])
      } else if (slot.items[0]) {
        setSelectedItems([
          {
            menuItemId: slot.items[0].id,
            optionSelected: slot.items[0].options[0] ?? '',
            qty: 1,
          },
        ])
      } else {
        setSelectedItems([])
      }
    }
  }, [open, slot, site, initialItem, editingOrder])

  useEffect(() => {
    if (!open || !displaySlot || selectedItems.length === 0) {
      setPreview(null)
      return
    }
    let active = true
    setPreviewLoading(true)
    const ownerUid =
      payerType === 'company_guest'
        ? 0
        : isProxy && proxyUser
          ? proxyUser.userid
          : currentUser.userid
    api
      .previewOrder({
        slotId: displaySlot.id,
        ownerUserid: ownerUid,
        payerType,
        excludeOrderId: displayEdit?.id ?? '',
        items: selectedItems,
      })
      .then((res) => {
        if (active) setPreview(res)
      })
      .catch(() => {
        if (active) setPreview(null)
      })
      .finally(() => {
        if (active) setPreviewLoading(false)
      })
    return () => {
      active = false
    }
  }, [open, displaySlot, selectedItems, payerType, isProxy, proxyUser, currentUser.userid, displayEdit])

  const updateLine = (
    idx: number,
    patch: Partial<{ menuItemId: string; optionSelected: string; qty: number }>,
  ) => {
    setSelectedItems((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)),
    )
  }

  const addLine = () => {
    const first = displaySlot?.items.find((it) => it.soldOutStatus !== 'sold_out')
    if (!first) return
    setSelectedItems((prev) => [
      ...prev,
      { menuItemId: first.id, optionSelected: first.options[0] ?? '', qty: 1 },
    ])
  }

  const handleSubmit = async () => {
    if (!displaySlot || selectedItems.length === 0) return
    if (payerType === 'company_guest' && !guestName.trim()) {
      await showToast('warning', isZh ? '请填写访客姓名或单位' : 'Please enter guest name')
      return
    }
    if (isProxy && payerType !== 'company_guest' && !proxyUser) {
      await showToast('warning', isZh ? '请先选择代订同事' : 'Please select colleague')
      return
    }
    const pp = displaySite?.pickupPoints.find((p) => p.id === pickupPointId)
    setSubmitting(true)
    try {
      if (displayEdit) {
        const res = await api.modifyOrder(displayEdit.id, {
          pickupPointId: pp?.id ?? pickupPointId,
          pickupPointName: pp?.name ?? displayEdit.pickupPointName,
          items: selectedItems,
          note: note.trim(),
        })
        await showToast('success', isZh ? '订单已更新' : 'Order updated')
        onSuccess(res.order)
        onOpenChange(false)
      } else {
        const res = await api.createOrder(
          {
            slotId: displaySlot.id,
            pickupPointId: pp?.id ?? pickupPointId,
            pickupPointName: pp?.name ?? (isZh ? '默认取餐点' : 'Default Pickup'),
            payerType,
            isProxy: isProxy || payerType === 'company_guest',
            ownerUserid:
              payerType === 'company_guest'
                ? 0
                : isProxy && proxyUser
                  ? proxyUser.userid
                  : currentUser.userid,
            ownerName:
              payerType === 'company_guest'
                ? guestName.trim()
                : isProxy && proxyUser
                  ? proxyUser.nickname
                  : currentUser.nickname,
            guestName: payerType === 'company_guest' ? guestName.trim() : '',
            items: selectedItems,
            note: note.trim(),
          },
          idemKey,
        )
        await showToast('success', isZh ? '订餐成功，已生成取餐码' : 'Order placed')
        onSuccess(res.order)
        onOpenChange(false)
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : isZh ? '提交失败，请重试' : 'Failed'
      await showToast('error', msg)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={
        displayEdit
          ? isZh
            ? '修改餐单'
            : 'Modify Order'
          : isZh
            ? '确认选餐与下单'
            : 'Customize & Order'
      }
      description={
        displaySlot
          ? `${displaySlot.serviceDate} · ${mealTypeText(displaySlot.mealType, isZh)} · ${displaySlot.siteName}`
          : undefined
      }
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <div className="min-w-0 text-xs">
            <span className="text-[var(--text-3)]">{isZh ? '自付记账 ' : 'Self-pay '}</span>
            <span className="text-base font-bold text-[var(--text)] tabular-nums">
              {preview ? formatYuan(preview.selfPayCents) : '—'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text-2)] ln-hover-button"
            >
              {isZh ? '取消' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={submitting || (preview !== null && !preview.canSubmit)}
              onClick={() => void handleSubmit()}
              className="inline-flex h-8 pointer-coarse:h-10 min-w-[96px] items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ln-hover-primary disabled:opacity-50"
            >
              {submitting
                ? isZh
                  ? '待确认...'
                  : 'Submitting...'
                : displayEdit
                  ? isZh
                    ? '保存修改'
                    : 'Save Changes'
                  : isZh
                    ? '确认下单'
                    : 'Place Order'}
            </button>
          </div>
        </div>
      }
    >
      {displaySlot && (
        <div className="space-y-5">
          {/* Selected meal items */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-[var(--text)]">
                {isZh ? '所选餐品与口味规格' : 'Meals & Options'}
              </label>
              <button
                type="button"
                onClick={addLine}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)] hover:underline"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{isZh ? '加一份' : 'Add Portion'}</span>
              </button>
            </div>
            {selectedItems.map((line, idx) => {
              const item = displaySlot.items.find((m) => m.id === line.menuItemId)
              return (
                <div
                  key={`${idx}-${line.menuItemId}`}
                  className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5"
                >
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <AppSelect
                        value={line.menuItemId}
                        onValueChange={(nextId) => {
                          const nextItem = displaySlot.items.find((m) => m.id === nextId)
                          updateLine(idx, {
                            menuItemId: nextId,
                            optionSelected: nextItem?.options[0] ?? '',
                          })
                        }}
                        options={displaySlot.items.map((mi) => ({
                          value: mi.id,
                          label: `${mi.name} (${formatYuan(mi.priceCents)})${
                            mi.remainingQty === 0 || mi.soldOutStatus === 'sold_out'
                              ? isZh
                                ? ' · 已售罄'
                                : ' · Sold out'
                              : mi.remainingQty > 0
                                ? isZh
                                  ? ` · 剩${mi.remainingQty}`
                                  : ` · ${mi.remainingQty} left`
                                : ''
                          }`,
                        }))}
                      />
                    </div>
                    <div className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center rounded-lg bg-[var(--fill)] px-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (line.qty <= 1) {
                            if (selectedItems.length > 1) {
                              setSelectedItems((prev) => prev.filter((_, i) => i !== idx))
                            }
                          } else {
                            updateLine(idx, { qty: line.qty - 1 })
                          }
                        }}
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-2)] ln-hover-fill"
                        aria-label="Decrease"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-7 text-center text-xs font-semibold tabular-nums">
                        {line.qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateLine(idx, { qty: Math.min(10, line.qty + 1) })}
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-2)] ln-hover-fill"
                        aria-label="Increase"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {item && item.options.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {item.options.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => updateLine(idx, { optionSelected: opt })}
                          className={`rounded-full px-2.5 py-1 text-xs transition-colors ${
                            line.optionSelected === opt
                              ? 'bg-[var(--primary-soft)] font-medium text-[var(--primary-text)]'
                              : 'bg-[var(--fill)] text-[var(--text-2)] ln-hover-fill'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  )}
                  {item && item.allergens.length > 0 && (
                    <p className="text-[11px] text-[var(--warning-text)]">
                      {isZh ? '过敏原提示：' : 'Allergens: '}
                      {item.allergens.join('、')}
                    </p>
                  )}
                </div>
              )
            })}
          </div>

          {/* Pickup point */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[var(--text)]">
              {isZh ? '取餐点位' : 'Pickup Point'}
            </label>
            <AppSelect
              value={pickupPointId}
              onValueChange={setPickupPointId}
              options={(displaySite?.pickupPoints ?? []).map((p) => ({
                value: p.id,
                label: p.location ? `${p.name}（${p.location}）` : p.name,
              }))}
              placeholder={isZh ? '选择取餐点' : 'Select pickup point'}
            />
          </div>

          {/* Proxy / Guest Attribution (only on new orders) */}
          {!displayEdit && (
            <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                  <Users className="h-3.5 w-3.5 text-[var(--text-2)]" />
                  <span>{isZh ? '用餐归属与付款方' : 'Recipient & Payer'}</span>
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {(
                  [
                    ['employee', isZh ? '本人/个人餐补' : 'Self / Subsidy'],
                    ['department', isZh ? '部门代订归属' : 'Department'],
                    ['company_guest', isZh ? '访客招待餐' : 'Company Guest'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    disabled={val === 'department' && !canProxyOrder}
                    onClick={() => {
                      setPayerType(val)
                      setIsProxy(val !== 'employee')
                    }}
                    className={`h-8 pointer-coarse:h-10 rounded-lg px-2.5 text-xs font-medium transition-colors disabled:opacity-40 ${
                      payerType === val
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--fill)] text-[var(--text-2)] ln-hover-fill'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {payerType === 'department' && canProxyOrder && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await pickHostUsers({
                        selected: proxyUser ? [proxyUser.userid] : [],
                        max: 1,
                      })
                      if (res.status === 'picked' && res.users[0]) {
                        setProxyUser(res.users[0])
                      } else if (res.status === 'standalone') {
                        await showToast(
                          'info',
                          isZh
                            ? '请在 DooTask 客户端内选择代订同事'
                            : 'Please select a colleague inside DooTask',
                        )
                      }
                    }}
                    className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ln-hover-button"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>
                      {proxyUser
                        ? `${isZh ? '已选：' : 'Picked: '}${proxyUser.nickname}`
                        : isZh
                          ? '选择代订同事'
                          : 'Pick Colleague'}
                    </span>
                  </button>
                </div>
              )}

              {payerType === 'company_guest' && (
                <input
                  type="text"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder={isZh ? '填写访客姓名/来访单位（不占员工个人餐补）' : 'Guest name / company'}
                  className="ln-input"
                />
              )}
            </div>
          )}

          {/* Note */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[var(--text)]">
              {isZh ? '备注（可选）' : 'Note (Optional)'}
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={isZh ? '如：不要香菜、餐具减配等' : 'e.g. No cilantro'}
              className="ln-input"
            />
          </div>

          {/* Live Price / Subsidy / Self-pay Preview */}
          <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--text)]">
                {isZh ? '费用与餐补分摊预览' : 'Price & Subsidy Preview'}
              </span>
              {previewLoading && (
                <span className="text-[11px] text-[var(--text-3)]">
                  {isZh ? '实时试算中...' : 'Calculating...'}
                </span>
              )}
            </div>
            {preview && (
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between text-[var(--text-2)]">
                  <span>{isZh ? '餐品原价' : 'Subtotal'}</span>
                  <span className="tabular-nums">{formatYuan(preview.totalPriceCents)}</span>
                </div>
                <div className="flex justify-between text-[var(--primary-text)]">
                  <span>
                    {isZh ? '餐补抵扣' : 'Subsidy'}
                    {preview.subsidyPolicyName ? `（${preview.subsidyPolicyName}）` : ''}
                  </span>
                  <span className="tabular-nums font-medium">
                    -{formatYuan(preview.subsidyCents)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-[var(--separator)] pt-1.5 font-semibold text-[var(--text)]">
                  <span>{isZh ? '个人自付（仅记账）' : 'Self-pay (Ledger)'}</span>
                  <span className="tabular-nums">{formatYuan(preview.selfPayCents)}</span>
                </div>
                {payerType === 'employee' && preview.policyLimitCents > 0 && (
                  <p className="pt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                    {isZh
                      ? `本餐/本日额度 ${formatYuan(preview.policyLimitCents)}，当前可用 ${formatYuan(preview.availableSubsidyCents)}，下单后余 ${formatYuan(preview.remainingAfterCents)}`
                      : `Limit ${formatYuan(preview.policyLimitCents)}, available ${formatYuan(preview.availableSubsidyCents)}, after ${formatYuan(preview.remainingAfterCents)}`}
                  </p>
                )}
                {preview.warning && (
                  <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-2.5 py-2 text-xs text-[var(--danger-text)]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>{preview.warning}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </Drawer>
  )
}
