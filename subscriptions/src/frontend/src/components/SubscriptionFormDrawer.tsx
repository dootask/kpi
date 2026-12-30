import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Building2,
  KeyRound,
  PieChart,
  Plus,
  Store,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  GroupPickerButton,
  OwnerPickerButton,
} from '@/components/SubscriptionBadges'
import {
  createSubscriptionApi,
  fetchDepartmentsApi,
  updateSubscriptionApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  ALL_CATEGORIES,
  ALL_CURRENCIES,
  ALL_CYCLES,
  DEFAULT_EXCHANGE_RATES,
  computeNormalizedCosts,
  formatMoney,
  todayIsoDate,
} from '@/lib/domain'
import {
  pickHostGroup,
  pickHostUsers,
  showToast,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  BillingCycle,
  CostAllocation,
  CurrencyCode,
  MeResponse,
  SaveSubscriptionPayload,
  SubscriptionCategory,
  SubscriptionItem,
} from '@/lib/types'

interface SubscriptionFormDrawerProps {
  open: boolean
  editing: SubscriptionItem | null
  me: MeResponse | null
  existingDepartments: Array<string>
  onClose: () => void
  onSaved: (sub: SubscriptionItem) => void
}

function defaultFormState(
  editing: SubscriptionItem | null,
  me: MeResponse | null,
): SaveSubscriptionPayload {
  if (editing) {
    return {
      name: editing.name,
      vendor: editing.vendor,
      category: editing.category,
      department: editing.department,
      billingCycle: editing.billingCycle,
      customCycleDays: editing.customCycleDays || 30,
      amount: editing.amount,
      currency: editing.currency,
      exchangeRate: editing.exchangeRate,
      autoRenew: editing.autoRenew,
      startDate: editing.startDate || todayIsoDate(),
      nextBillingDate: editing.nextBillingDate || todayIsoDate(),
      ownerId: editing.ownerId,
      ownerName: editing.ownerName,
      ownerAvatar: editing.ownerAvatar,
      notifyDialogId: editing.notifyDialogId,
      notifyDialogName: editing.notifyDialogName,
      accountInfo: editing.accountInfo,
      notes: editing.notes,
      seatManaged: Boolean(editing.seatManaged),
      seatTotal: editing.seatTotal || 0,
      seatUnitPrice: editing.seatUnitPrice || 0,
      allocations: editing.allocations ? [...editing.allocations] : [],
    }
  }
  const today = todayIsoDate()
  return {
    name: '',
    vendor: '',
    category: 'saas',
    department: '',
    billingCycle: 'monthly',
    customCycleDays: 30,
    amount: 0,
    currency: 'CNY',
    exchangeRate: 1,
    autoRenew: true,
    startDate: today,
    nextBillingDate: today,
    ownerId: me?.user.userid ?? 0,
    ownerName: me?.user.nickname ?? '',
    ownerAvatar: me?.user.avatar ?? '',
    notifyDialogId: 0,
    notifyDialogName: '',
    accountInfo: '',
    notes: '',
    seatManaged: false,
    seatTotal: 0,
    seatUnitPrice: 0,
    allocations: [],
  }
}

export function SubscriptionFormDrawer({
  open,
  editing,
  me,
  existingDepartments,
  onClose,
  onSaved,
}: SubscriptionFormDrawerProps) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)

  // Freeze editing mode during exit so closing animation never flips title or leaks state
  const frozenEditingRef = useRef<SubscriptionItem | null>(null)
  if (open) {
    frozenEditingRef.current = editing
  }
  const displayEditing = open ? editing : frozenEditingRef.current

  const [form, setForm] = useState<SaveSubscriptionPayload>(() =>
    defaultFormState(editing, me),
  )
  const [amountText, setAmountText] = useState<string>(() =>
    editing ? String(editing.amount) : '',
  )
  const [rateText, setRateText] = useState<string>(() =>
    editing ? String(editing.exchangeRate) : '1',
  )
  const [seatTotalText, setSeatTotalText] = useState<string>(() =>
    editing && editing.seatTotal > 0 ? String(editing.seatTotal) : '',
  )
  const [seatUnitText, setSeatUnitText] = useState<string>(() =>
    editing && editing.seatUnitPrice > 0 ? String(editing.seatUnitPrice) : '',
  )
  const [allocEnabled, setAllocEnabled] = useState<boolean>(() =>
    Boolean(editing?.allocations && editing.allocations.length > 0),
  )
  const [allocRows, setAllocRows] = useState<Array<CostAllocation>>(() =>
    editing?.allocations && editing.allocations.length > 0
      ? editing.allocations.map((a) => ({ ...a }))
      : [],
  )
  const [orgDepartments, setOrgDepartments] = useState<Array<string>>([])
  const [submitting, setSubmitting] = useState(false)

  const nameInputRef = useRef<HTMLInputElement | null>(null)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  // Reset form strictly when opening (never during exit animation)
  useEffect(() => {
    if (!open) return
    const next = defaultFormState(editing, me)
    setForm(next)
    setAmountText(editing ? String(editing.amount) : '')
    setRateText(String(next.exchangeRate))
    setSeatTotalText(
      editing && editing.seatTotal > 0 ? String(editing.seatTotal) : '',
    )
    setSeatUnitText(
      editing && editing.seatUnitPrice > 0 ? String(editing.seatUnitPrice) : '',
    )
    const hasAlloc = Boolean(editing?.allocations && editing.allocations.length > 0)
    setAllocEnabled(hasAlloc)
    setAllocRows(
      hasAlloc
        ? (editing?.allocations ?? []).map((a) => ({ ...a }))
        : [],
    )
  }, [open, editing, me])

  // Fetch organization departments when drawer opens
  useEffect(() => {
    if (!open) return
    let cancelled = false
    fetchDepartmentsApi()
      .then((res) => {
        if (cancelled) return
        const names = Array.from(
          new Set([
            ...(res.departments ?? []).map((d) => d.name),
            ...(res.existingNames ?? []),
          ]),
        ).filter(Boolean)
        setOrgDepartments(names)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [open])

  if (!rendered) return null

  const allDeptSuggestions = Array.from(
    new Set([...orgDepartments, ...existingDepartments]),
  ).filter(Boolean)

  const numericAmount = Number(amountText) || 0
  const numericRate = Number(rateText) || 1
  const preview = computeNormalizedCosts(
    numericAmount,
    numericRate,
    form.billingCycle,
    form.customCycleDays,
  )

  async function handlePickOwner() {
    const picked = await pickHostUsers({
      selected: form.ownerId > 0 ? [form.ownerId] : undefined,
      max: 1,
    })
    if (!picked) return
    if (picked.length === 0) {
      setForm((p) => ({ ...p, ownerId: 0, ownerName: '', ownerAvatar: '' }))
      return
    }
    const u = picked[0]
    setForm((p) => ({
      ...p,
      ownerId: u.userid,
      ownerName: u.nickname,
      ownerAvatar: u.avatar || '',
    }))
  }

  async function handlePickGroup() {
    const picked = await pickHostGroup(form.notifyDialogId)
    if (!picked) return
    setForm((p) => ({
      ...p,
      notifyDialogId: picked.dialogId,
      notifyDialogName: picked.name,
    }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.name.trim()) {
      await showToast('warning', t('toast.nameRequired'))
      nameInputRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      })
      if (!window.matchMedia('(pointer: coarse)').matches) {
        nameInputRef.current?.focus({ preventScroll: true })
      }
      return
    }
    if (!form.nextBillingDate) {
      await showToast('warning', t('toast.dateRequired'))
      return
    }
    const parsedAmt = Number(amountText)
    if (!Number.isFinite(parsedAmt) || parsedAmt < 0) {
      await showToast('warning', t('toast.amountInvalid'))
      return
    }
    const parsedRate = Number(rateText)
    let cleanedAllocs: Array<CostAllocation> = []
    if (allocEnabled) {
      cleanedAllocs = allocRows
        .map((r) => ({
          department: r.department.trim(),
          percent: Math.round((Number(r.percent) || 0) * 10) / 10,
        }))
        .filter((r) => r.department !== '' && r.percent > 0)
      const totalPct = cleanedAllocs.reduce((acc, r) => acc + r.percent, 0)
      if (cleanedAllocs.length === 0 || Math.abs(totalPct - 100) > 0.11) {
        await showToast('warning', t('alloc.invalidSum'))
        return
      }
    }
    const seatTotalNum = form.seatManaged
      ? Math.max(0, Math.floor(Number(seatTotalText) || 0))
      : 0
    const seatUnitNum = form.seatManaged
      ? Math.max(0, Number(seatUnitText) || 0)
      : 0
    const payload: SaveSubscriptionPayload = {
      ...form,
      name: form.name.trim(),
      vendor: form.vendor.trim(),
      department:
        form.department.trim() ||
        (cleanedAllocs.length > 0 ? cleanedAllocs[0].department : ''),
      accountInfo: form.accountInfo.trim(),
      notes: form.notes.trim(),
      amount: parsedAmt,
      exchangeRate:
        Number.isFinite(parsedRate) && parsedRate > 0
          ? parsedRate
          : DEFAULT_EXCHANGE_RATES[form.currency] ?? 1,
      seatManaged: Boolean(form.seatManaged),
      seatTotal: seatTotalNum,
      seatUnitPrice: seatUnitNum,
      allocations: cleanedAllocs,
    }

    setSubmitting(true)
    try {
      const res = editing
        ? await updateSubscriptionApi(editing.id, payload)
        : await createSubscriptionApi(payload)
      await showToast('success', editing ? t('toast.saved') : t('toast.created'))
      onSaved(res.subscription)
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        data-state={state}
        onClick={onClose}
        className="sub-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="sub-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] md:w-[540px]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        {/* Drawer Header: close button STRICTLY on LEFT of title */}
        <header className="sub-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('form.cancel')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
          >
            <ArrowLeft className="size-4 md:hidden" />
            <X className="hidden size-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold leading-tight text-[var(--text)]">
              {displayEditing ? t('form.editTitle') : t('form.createTitle')}
            </h2>
            {displayEditing && (
              <div className="mt-0.5 truncate text-[12px] text-[var(--text-3)] tabular-nums">
                {displayEditing.subNo}
              </div>
            )}
          </div>
        </header>

        {/* Scrollable single-surface form body (NO inner cards) */}
        <form
          id="subscription-form"
          onSubmit={(e) => void handleSubmit(e)}
          className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 md:px-5"
        >
          {/* Service Name */}
          <div className="space-y-1.5">
            <label className="block text-[12px] font-medium text-[var(--text-2)]">
              {t('form.name')} <span className="text-[var(--danger)]">*</span>
            </label>
            <input
              ref={nameInputRef}
              type="text"
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder={t('form.namePlaceholder')}
              className="sub-input"
            />
          </div>

          {/* Category + Vendor */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 min-w-0">
              <label className="block text-[12px] font-medium text-[var(--text-2)]">
                {t('form.category')}
              </label>
              <AppSelect
                value={form.category}
                onValueChange={(v) =>
                  setForm((p) => ({
                    ...p,
                    category: v as SubscriptionCategory,
                  }))
                }
                options={ALL_CATEGORIES.map((c) => ({
                  value: c,
                  label: t(`cat.${c}`),
                }))}
              />
            </div>

            <div className="space-y-1.5 min-w-0">
              <label className="block text-[12px] font-medium text-[var(--text-2)]">
                {t('form.vendor')}
              </label>
              <div className="relative">
                <Store className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  type="text"
                  value={form.vendor}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, vendor: e.target.value }))
                  }
                  placeholder={t('form.vendorPlaceholder')}
                  className="sub-input with-icon"
                />
              </div>
            </div>
          </div>

          {/* Department + Owner (concentric 20x20 avatar aligned with 16px icon input) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 min-w-0">
              <label className="block text-[12px] font-medium text-[var(--text-2)]">
                {t('form.department')}
              </label>
              <div className="relative">
                <Building2 className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  type="text"
                  value={form.department}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, department: e.target.value }))
                  }
                  placeholder={t('form.departmentPlaceholder')}
                  className="sub-input with-icon"
                />
              </div>
            </div>

            <div className="space-y-1.5 min-w-0">
              <label className="block text-[12px] font-medium text-[var(--text-2)]">
                {t('form.owner')}
              </label>
              <OwnerPickerButton
                userid={form.ownerId}
                name={form.ownerName}
                avatar={form.ownerAvatar}
                placeholder={t('form.pickOwner')}
                onClick={() => void handlePickOwner()}
              />
            </div>
          </div>

          {allDeptSuggestions.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {allDeptSuggestions.slice(0, 8).map((dept) => (
                <button
                  key={dept}
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, department: dept }))}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    form.department === dept
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)]'
                  }`}
                >
                  {dept}
                </button>
              ))}
            </div>
          )}

          {/* Billing Cycle + Custom Days */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 min-w-0">
              <label className="block text-[12px] font-medium text-[var(--text-2)]">
                {t('form.billingCycle')}
              </label>
              <AppSelect
                value={form.billingCycle}
                onValueChange={(v) =>
                  setForm((p) => ({ ...p, billingCycle: v as BillingCycle }))
                }
                options={ALL_CYCLES.map((c) => ({
                  value: c,
                  label: t(`cycle.${c}`),
                }))}
              />
            </div>

            {form.billingCycle === 'custom' ? (
              <div className="space-y-1.5 min-w-0">
                <label className="block text-[12px] font-medium text-[var(--text-2)]">
                  {t('form.customCycleDays')}
                </label>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  value={form.customCycleDays}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      customCycleDays: Math.max(1, Number(e.target.value) || 30),
                    }))
                  }
                  className="sub-input tabular-nums"
                />
              </div>
            ) : (
              <div className="space-y-1.5 min-w-0">
                <label className="block text-[12px] font-medium text-[var(--text-2)]">
                  {t('form.currency')}
                </label>
                <AppSelect
                  value={form.currency}
                  onValueChange={(v) => {
                    const nextCur = v as CurrencyCode
                    const nextRate = DEFAULT_EXCHANGE_RATES[nextCur] ?? 1
                    setForm((p) => ({
                      ...p,
                      currency: nextCur,
                      exchangeRate: nextRate,
                    }))
                    setRateText(String(nextRate))
                  }}
                  options={ALL_CURRENCIES.map((c) => ({
                    value: c,
                    label: c,
                  }))}
                />
              </div>
            )}
          </div>

          {/* Amount + Currency (if custom cycle) + Exchange Rate */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 min-w-0">
              <label className="block text-[12px] font-medium text-[var(--text-2)]">
                {t('form.amount')} ({form.currency}){' '}
                <span className="text-[var(--danger)]">*</span>
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={amountText}
                onChange={(e) => setAmountText(e.target.value)}
                placeholder="0.00"
                className="sub-input tabular-nums"
              />
            </div>

            <div className="space-y-1.5 min-w-0">
              <label className="block text-[12px] font-medium text-[var(--text-2)]">
                {t('form.exchangeRate')}
              </label>
              <input
                type="number"
                step="0.001"
                min="0.001"
                value={rateText}
                disabled={form.currency === 'CNY'}
                onChange={(e) => setRateText(e.target.value)}
                className="sub-input tabular-nums disabled:opacity-60"
              />
            </div>
          </div>

          {form.billingCycle === 'custom' && (
            <div className="space-y-1.5 min-w-0">
              <label className="block text-[12px] font-medium text-[var(--text-2)]">
                {t('form.currency')}
              </label>
              <AppSelect
                value={form.currency}
                onValueChange={(v) => {
                  const nextCur = v as CurrencyCode
                  const nextRate = DEFAULT_EXCHANGE_RATES[nextCur] ?? 1
                  setForm((p) => ({
                    ...p,
                    currency: nextCur,
                    exchangeRate: nextRate,
                  }))
                  setRateText(String(nextRate))
                }}
                options={ALL_CURRENCIES.map((c) => ({ value: c, label: c }))}
              />
            </div>
          )}

          {/* Live normalized fixed cost strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--fill-subtle)] px-3.5 py-2.5 text-[12px] tabular-nums">
            <span className="text-[var(--text-2)]">{t('form.previewCost')}</span>
            <div className="flex items-center gap-3">
              <span className="text-[var(--text-2)]">
                {t('form.previewMonthly')}{' '}
                <strong className="font-semibold text-[var(--primary-text)]">
                  {formatMoney(preview.monthlyCny, 'CNY')}
                </strong>
              </span>
              <span className="text-[var(--text-2)]">
                {t('form.previewAnnual')}{' '}
                <strong className="font-semibold text-[var(--text)]">
                  {formatMoney(preview.annualCny, 'CNY')}
                </strong>
              </span>
            </div>
          </div>

          {/* Dates (min-w-0 parent for iOS WebKit date patch) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 min-w-0">
              <label className="block text-[12px] font-medium text-[var(--text-2)]">
                {t('form.startDate')}
              </label>
              <input
                type="date"
                value={form.startDate}
                onChange={(e) =>
                  setForm((p) => ({ ...p, startDate: e.target.value }))
                }
                className="sub-input"
              />
            </div>

            <div className="space-y-1.5 min-w-0">
              <label className="block text-[12px] font-medium text-[var(--text-2)]">
                {t('form.nextBillingDate')}{' '}
                <span className="text-[var(--danger)]">*</span>
              </label>
              <input
                type="date"
                value={form.nextBillingDate}
                onChange={(e) =>
                  setForm((p) => ({ ...p, nextBillingDate: e.target.value }))
                }
                className="sub-input"
              />
            </div>
          </div>

          {/* Auto-renew toggle */}
          <div className="flex items-center justify-between gap-4 rounded-xl bg-[var(--fill-subtle)] px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-[var(--text)]">
                {t('form.autoRenew')}
              </div>
              <div className="text-[12px] text-[var(--text-3)]">
                {t('form.autoRenewHint')}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={form.autoRenew}
              onClick={() =>
                setForm((p) => ({ ...p, autoRenew: !p.autoRenew }))
              }
              className="sub-switch"
            />
          </div>

          {/* Seat Management Toggle & Config */}
          <div className="space-y-3 rounded-xl bg-[var(--fill-subtle)] px-3.5 py-3">
            <div className="flex items-center justify-between gap-4">
              <div className="flex min-w-0 items-start gap-2">
                <Users className="mt-0.5 size-4 shrink-0 text-[var(--primary-text)]" />
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-[var(--text)]">
                    {t('seats.enable')}
                  </div>
                  <div className="text-[12px] text-[var(--text-3)]">
                    {t('seats.enableHint')}
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(form.seatManaged)}
                onClick={() =>
                  setForm((p) => ({ ...p, seatManaged: !p.seatManaged }))
                }
                className="sub-switch"
              />
            </div>

            {form.seatManaged && (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="space-y-1 min-w-0">
                  <label className="block text-[12px] font-medium text-[var(--text-2)]">
                    {t('seats.totalSeats')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={seatTotalText}
                    onChange={(e) => setSeatTotalText(e.target.value)}
                    placeholder="20"
                    className="sub-input tabular-nums"
                  />
                </div>
                <div className="space-y-1 min-w-0">
                  <label className="block text-[12px] font-medium text-[var(--text-2)]">
                    {t('seats.unitPrice')} ({form.currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={seatUnitText}
                    onChange={(e) => setSeatUnitText(e.target.value)}
                    placeholder={
                      Number(seatTotalText) > 0 && numericAmount > 0
                        ? String(
                            Math.round(
                              (numericAmount / Number(seatTotalText)) * 100,
                            ) / 100,
                          )
                        : '0.00'
                    }
                    className="sub-input tabular-nums"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Multi-Department Cost Allocation */}
          <div className="space-y-3 rounded-xl bg-[var(--fill-subtle)] px-3.5 py-3">
            <div className="flex items-center justify-between gap-4">
              <div className="flex min-w-0 items-start gap-2">
                <PieChart className="mt-0.5 size-4 shrink-0 text-[var(--info-text)]" />
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-[var(--text)]">
                    {t('alloc.enable')}
                  </div>
                  <div className="text-[12px] text-[var(--text-3)]">
                    {t('alloc.enableHint')}
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={allocEnabled}
                onClick={() => {
                  const next = !allocEnabled
                  setAllocEnabled(next)
                  if (next && allocRows.length === 0) {
                    const primary =
                      form.department.trim() || allDeptSuggestions[0] || ''
                    const second =
                      allDeptSuggestions.find((d) => d !== primary) || ''
                    setAllocRows([
                      { department: primary, percent: 60 },
                      { department: second, percent: 40 },
                    ])
                  }
                }}
                className="sub-switch"
              />
            </div>

            {allocEnabled && (
              <div className="space-y-2.5 pt-1">
                {allocRows.map((row, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={row.department}
                      onChange={(e) => {
                        const val = e.target.value
                        setAllocRows((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, department: val } : r,
                          ),
                        )
                      }}
                      placeholder={t('alloc.deptPlaceholder')}
                      className="sub-input flex-1"
                    />
                    <div className="relative w-24 shrink-0">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="0.5"
                        value={row.percent || ''}
                        onChange={(e) => {
                          const val = Number(e.target.value) || 0
                          setAllocRows((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, percent: val } : r,
                            ),
                          )
                        }}
                        className="sub-input pr-6 text-right tabular-nums"
                      />
                      <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[12px] text-[var(--text-3)]">
                        %
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={allocRows.length <= 1}
                      onClick={() =>
                        setAllocRows((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="inline-flex h-10 md:h-8 pointer-coarse:h-10 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--fill)] hover:text-[var(--danger-text)] disabled:opacity-30"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}

                {(() => {
                  const sum =
                    Math.round(
                      allocRows.reduce(
                        (acc, r) => acc + (Number(r.percent) || 0),
                        0,
                      ) * 10,
                    ) / 10
                  const valid = Math.abs(sum - 100) <= 0.11
                  return (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[12px]">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setAllocRows((prev) => [
                              ...prev,
                              { department: '', percent: 0 },
                            ])
                          }
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-[12px] font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                        >
                          <Plus className="size-3" />
                          <span>{t('alloc.addRow')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (allocRows.length === 0) return
                            const base =
                              Math.floor((1000 / allocRows.length)) / 10
                            const rem =
                              Math.round(
                                (100 - base * (allocRows.length - 1)) * 10,
                              ) / 10
                            setAllocRows((prev) =>
                              prev.map((r, i) => ({
                                ...r,
                                percent: i === 0 ? rem : base,
                              })),
                            )
                          }}
                          className="inline-flex h-7 items-center rounded-lg bg-[var(--fill)] px-2.5 text-[12px] font-medium text-[var(--text-2)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
                        >
                          {t('alloc.splitEvenly')}
                        </button>
                      </div>
                      <span
                        className={`font-semibold tabular-nums ${
                          valid
                            ? 'text-[var(--primary-text)]'
                            : 'text-[var(--danger-text)]'
                        }`}
                      >
                        {t('alloc.totalLabel')}: {sum}%
                      </span>
                    </div>
                  )
                })()}
              </div>
            )}
          </div>

          {/* Notify Group */}
          <div className="space-y-1.5">
            <label className="block text-[12px] font-medium text-[var(--text-2)]">
              {t('form.notifyGroup')}
            </label>
            <GroupPickerButton
              dialogId={form.notifyDialogId}
              dialogName={form.notifyDialogName}
              placeholder={t('form.pickGroup')}
              clearLabel={t('form.clearGroup')}
              onPick={() => void handlePickGroup()}
              onClear={() =>
                setForm((p) => ({
                  ...p,
                  notifyDialogId: 0,
                  notifyDialogName: '',
                }))
              }
            />
          </div>

          {/* Account Info */}
          <div className="space-y-1.5">
            <label className="block text-[12px] font-medium text-[var(--text-2)]">
              {t('form.accountInfo')}
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                type="text"
                value={form.accountInfo}
                onChange={(e) =>
                  setForm((p) => ({ ...p, accountInfo: e.target.value }))
                }
                placeholder={t('form.accountPlaceholder')}
                className="sub-input with-icon"
              />
            </div>
          </div>

          {/* Notes */}
          <div className="space-y-1.5">
            <label className="block text-[12px] font-medium text-[var(--text-2)]">
              {t('form.notes')}
            </label>
            <textarea
              rows={3}
              value={form.notes}
              onChange={(e) =>
                setForm((p) => ({ ...p, notes: e.target.value }))
              }
              placeholder={t('form.notesPlaceholder')}
              className="sub-textarea"
            />
          </div>
        </form>

        {/* Sticky Drawer Footer */}
        <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] whitespace-nowrap"
          >
            {t('form.cancel')}
          </button>
          <button
            type="submit"
            form="subscription-form"
            disabled={submitting}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white transition-colors sub-hover-primary disabled:opacity-60 whitespace-nowrap"
          >
            {submitting ? t('form.saving') : t('form.save')}
          </button>
        </footer>
      </aside>
    </div>
  )
}
