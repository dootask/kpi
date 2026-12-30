import { useEffect, useState } from 'react'
import { addHours, format } from 'date-fns'
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardPlus,
  Printer,
  RefreshCw,
  ShieldCheck,
  Upload,
  UserPlus,
} from 'lucide-react'
import { api } from '@/lib/api'
import {
  hostConfirm,
  hostCreateTask,
  hostSelectUsers,
  hostToast,
} from '@/lib/dootask'
import { formatMoney, useI18n, type DictKey } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type {
  AuthUser,
  Booking,
  DamageCase,
  Depot,
  DepositEntry,
  Handoff,
  Pool,
  PriceQuote,
  RateVersion,
  UnitItem,
} from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  bookingStatusTone,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
  SignatureBox,
  StatusPill,
} from './CommonUI'

function toLocalDT(ms: number): string {
  return format(new Date(ms), "yyyy-MM-dd'T'HH:mm")
}

// 1. Booking Create Drawer
export function BookingCreateDrawer({
  open,
  onClose,
  pools,
  rates,
  initialPoolId,
  initialStartMs,
  initialEndMs,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  pools: Pool[]
  rates: RateVersion[]
  initialPoolId: string
  initialStartMs: number
  initialEndMs: number
  onCreated: () => void
}) {
  const { lang, t } = useI18n()
  const [poolId, setPoolId] = useState('')
  const [bookingType, setBookingType] = useState<'internal' | 'external'>('internal')
  const [startVal, setStartVal] = useState('')
  const [endVal, setEndVal] = useState('')
  const [qty, setQty] = useState('1')
  const [purpose, setPurpose] = useState('')
  const [isHold, setIsHold] = useState(false)
  const [allowWaitlist, setAllowWaitlist] = useState(false)
  const [guestName, setGuestName] = useState('')
  const [guestContact, setGuestContact] = useState('')
  const [guestOrg, setGuestOrg] = useState('')
  const [rateId, setRateId] = useState('')
  const [borrowerUid, setBorrowerUid] = useState<number>(0)
  const [quote, setQuote] = useState<PriceQuote | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    const p = initialPoolId || pools[0]?.id || ''
    setPoolId(p)
    setStartVal(toLocalDT(initialStartMs || addHours(new Date(), 1).getTime()))
    setEndVal(toLocalDT(initialEndMs || addHours(new Date(), 5).getTime()))
    setBookingType('internal')
    setQty('1')
    setPurpose('')
    setIsHold(false)
    setAllowWaitlist(false)
    setGuestName('')
    setGuestContact('')
    setGuestOrg('')
    setRateId('')
    setBorrowerUid(0)
  }, [open, initialPoolId, initialStartMs, initialEndMs])

  useEffect(() => {
    if (!open || !poolId || !startVal || !endVal) return
    const sMs = new Date(startVal).getTime()
    const eMs = new Date(endVal).getTime()
    if (!sMs || !eMs || eMs <= sMs) return
    api
      .previewPrice({
        poolId,
        bookingType,
        startMs: sMs,
        endMs: eMs,
        qty: Math.max(1, Number(qty) || 1),
        rateVersionId: rateId || undefined,
      })
      .then((res) => setQuote(res.quote))
      .catch(() => setQuote(null))
  }, [open, poolId, bookingType, startVal, endVal, qty, rateId])

  const selectedPool = pools.find((p) => p.id === poolId)

  const handleSubmit = async () => {
    const sMs = new Date(startVal).getTime()
    const eMs = new Date(endVal).getTime()
    if (!poolId || !sMs || !eMs || eMs <= sMs) {
      await hostToast('warning', lang === 'zh' ? '请选择有效资源与时间段' : 'Select valid pool & window')
      return
    }
    if (bookingType === 'external' && (!guestName.trim() || !guestContact.trim())) {
      await hostToast('warning', lang === 'zh' ? '外租预约请填写外客姓名与联系方式' : 'Guest contact required')
      return
    }
    setBusy(true)
    try {
      const idem = `bk_${poolId}_${sMs}_${eMs}_${Date.now()}`
      await api.createBooking(
        {
          poolId,
          qty: Math.max(1, Number(qty) || 1),
          bookingType,
          startMs: sMs,
          endMs: eMs,
          purpose: purpose.trim(),
          isHold,
          holdMinutes: 30,
          allowWaitlist,
          borrowerUserid: borrowerUid,
          externalGuestName: guestName.trim(),
          externalGuestContact: guestContact.trim(),
          externalGuestOrg: guestOrg.trim(),
          rateVersionId: rateId,
        },
        idem,
      )
      await hostToast('success', lang === 'zh' ? '预约单已提交' : 'Booking created')
      onCreated()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={t('newBooking')}
      subtitle={
        selectedPool
          ? `${selectedPool.name} · ${t('bufferHint')} ${selectedPool.bufferAfterMin} min`
          : undefined
      }
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('cancel')}</SecondaryButton>
          <PrimaryButton onClick={handleSubmit} disabled={busy}>
            {busy ? t('loading') : t('confirm')}
          </PrimaryButton>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '借用模式' : 'Booking Mode'}
          </label>
          <div className="inline-flex h-8 items-center rounded-[12px] bg-[var(--fill)] p-0.5">
            <button
              type="button"
              onClick={() => setBookingType('internal')}
              className={`h-[28px] rounded-[10px] px-3 text-xs font-medium ${
                bookingType === 'internal'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)]'
              }`}
              style={bookingType === 'internal' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              {t('internalFree')}
            </button>
            <button
              type="button"
              onClick={() => setBookingType('external')}
              className={`h-[28px] rounded-[10px] px-3 text-xs font-medium ${
                bookingType === 'external'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)]'
              }`}
              style={bookingType === 'external' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              {t('externalPaid')}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '选择器材/套装池' : 'Resource Pool'}
            </label>
            <AppSelect
              value={poolId}
              onValueChange={setPoolId}
              options={pools.map((p) => ({
                value: p.id,
                label: `${p.name} (${p.code})`,
              }))}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '数量' : 'Quantity'}
            </label>
            <input
              type="number"
              min={1}
              max={selectedPool?.totalQty || 10}
              className="rn-input"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
          </div>
        </div>

        {selectedPool?.poolType === 'bundle' && selectedPool.parts.length > 0 ? (
          <div className="rounded-xl bg-[var(--fill)] p-3 text-xs">
            <div className="mb-1 font-medium text-[var(--text)]">
              {lang === 'zh' ? '套装全件原子锁定清单：' : 'Atomic Bundle Components:'}
            </div>
            <ul className="space-y-1 text-[var(--text-2)]">
              {selectedPool.parts.map((pt) => (
                <li key={pt.id}>
                  • {pt.label || pt.componentPoolName} ×{pt.requiredQty}
                  {pt.componentUnitSerial ? ` (${pt.componentUnitSerial})` : ''}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '计划借出时间' : 'Start Time'}
            </label>
            <input
              type="datetime-local"
              className="rn-input"
              value={startVal}
              onChange={(e) => setStartVal(e.target.value)}
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '计划归还时间' : 'End Time'}
            </label>
            <input
              type="datetime-local"
              className="rn-input"
              value={endVal}
              onChange={(e) => setEndVal(e.target.value)}
            />
          </div>
        </div>

        {bookingType === 'internal' ? (
          <div className="flex items-center justify-between rounded-xl bg-[var(--fill)] px-3 py-2 text-xs">
            <span className="text-[var(--text-2)]">
              {borrowerUid > 0
                ? lang === 'zh'
                  ? `指定代借人：成员 #${borrowerUid}`
                  : `Assigned Borrower: #${borrowerUid}`
                : lang === 'zh'
                  ? '借用人：当前登录本人'
                  : 'Borrower: Current User'}
            </span>
            <SecondaryButton
              size="sm"
              onClick={async () => {
                const picked = await hostSelectUsers({
                  selected: borrowerUid > 0 ? [borrowerUid] : [],
                  max: 1,
                })
                if (picked && picked.length > 0) setBorrowerUid(picked[0])
              }}
            >
              <UserPlus className="h-3.5 w-3.5" />
              {lang === 'zh' ? '选人代借' : 'Pick User'}
            </SecondaryButton>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {lang === 'zh' ? '外客姓名 *' : 'Guest Name *'}
              </label>
              <input
                className="rn-input"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {lang === 'zh' ? '联系方式 *' : 'Contact *'}
              </label>
              <input
                className="rn-input"
                value={guestContact}
                onChange={(e) => setGuestContact(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {lang === 'zh' ? '外客机构' : 'Organization'}
              </label>
              <input
                className="rn-input"
                value={guestOrg}
                onChange={(e) => setGuestOrg(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {lang === 'zh' ? '外租计费模板' : 'Rate Template'}
              </label>
              <AppSelect
                value={rateId}
                onValueChange={setRateId}
                options={[
                  { value: '', label: lang === 'zh' ? '使用池默认模板' : 'Pool Default Rate' },
                  ...rates.map((r) => ({ value: r.id, label: `${r.name} (${r.billingMode})` })),
                ]}
              />
            </div>
          </div>
        )}

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '借用用途与备注' : 'Purpose & Notes'}
          </label>
          <textarea
            className="rn-textarea"
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            placeholder={lang === 'zh' ? '例如：发布会现场机位录制、移动端弱网联调…' : 'Describe purpose...'}
          />
        </div>

        <div className="flex flex-wrap gap-4 text-xs text-[var(--text-2)]">
          <label className="flex items-start gap-2">
            <span className="flex h-5 items-center">
              <input
                type="checkbox"
                checked={isHold}
                onChange={(e) => setIsHold(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
            </span>
            <span className="leading-5">
              {lang === 'zh' ? '临时占位 30 分钟（超时自动释放）' : '30-min Temporary Hold'}
            </span>
          </label>
          <label className="flex items-start gap-2">
            <span className="flex h-5 items-center">
              <input
                type="checkbox"
                checked={allowWaitlist}
                onChange={(e) => setAllowWaitlist(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
            </span>
            <span className="leading-5">
              {lang === 'zh' ? '若时段冲突则自动加入候补队列' : 'Join waitlist on conflict'}
            </span>
          </label>
        </div>

        {quote ? (
          <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-2)]">
                {lang === 'zh' ? '费用试算（建单即冻结计价快照）' : 'Price Quote (Frozen on Submit)'}
              </span>
              <StatusPill
                label={quote.rentalType === 'internal_free' ? t('internalFree') : quote.billingMode}
                tone="info"
              />
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div>
                <div className="text-[11px] text-[var(--text-3)]">{lang === 'zh' ? '预计租金' : 'Est. Fee'}</div>
                <div className="text-base font-semibold tabular-nums text-[var(--text)]">
                  {formatMoney(quote.feeCents, quote.currency)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-3)]">{lang === 'zh' ? '约定押金' : 'Deposit'}</div>
                <div className="text-base font-semibold tabular-nums text-[var(--text)]">
                  {formatMoney(quote.depositCents, quote.currency)}
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </RightDrawer>
  )
}

// 2. Booking Detail & Reschedule / Extend Drawer
export function BookingDetailDrawer({
  open,
  onClose,
  bookingId,
  me,
  units,
  onOpenHandoff,
  onOpenDeposit,
  onOpenDamage,
  onOpenPrint,
  onMutated,
}: {
  open: boolean
  onClose: () => void
  bookingId: string | null
  me: AuthUser | null
  units: UnitItem[]
  onOpenHandoff: (bk: Booking, mode: 'checkout' | 'return') => void
  onOpenDeposit: (bk: Booking) => void
  onOpenDamage: (bk: Booking) => void
  onOpenPrint: (bk: Booking, handoffs: Handoff[], deposits: DepositEntry[]) => void
  onMutated: () => void
}) {
  const { lang, t } = useI18n()
  const frozenId = useFrozenSnapshot(bookingId, open)
  const [booking, setBooking] = useState<Booking | null>(null)
  const [handoffs, setHandoffs] = useState<Handoff[]>([])
  const [deposits, setDeposits] = useState<DepositEntry[]>([])
  const [damages, setDamages] = useState<DamageCase[]>([])
  const [extendEndVal, setExtendEndVal] = useState('')
  const [swapUnitId, setSwapUnitId] = useState('')
  const [previewMsg, setPreviewMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const loadDetail = async (id: string) => {
    try {
      const res = await api.getBookingDetail(id)
      setBooking(res.booking)
      setHandoffs(res.handoffs || [])
      setDeposits(res.deposits || [])
      setDamages(res.damageCases || [])
      setExtendEndVal(toLocalDT(res.booking.endMs + 2 * 3_600_000))
      setSwapUnitId('')
      setPreviewMsg('')
    } catch {
      // Keep frozen during close
    }
  }

  useEffect(() => {
    if (open && frozenId) {
      loadDetail(frozenId)
    }
  }, [open, frozenId])

  const bk = booking
  const samePoolUnits = bk?.reservations[0]
    ? units.filter(
        (u) =>
          u.poolId === bk.reservations[0].poolId &&
          u.status === 'available' &&
          u.id !== bk.reservations[0].unitId,
      )
    : []

  const runTransition = async (status: string, confirmTitle: string, confirmText: string) => {
    if (!bk) return
    const ok = await hostConfirm({ title: confirmTitle, content: confirmText })
    if (!ok) return
    setBusy(true)
    try {
      await api.transitionBooking(bk.id, status, confirmTitle)
      await hostToast('success', lang === 'zh' ? '状态已更新' : 'Status updated')
      await loadDetail(bk.id)
      onMutated()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const runReschedule = async (dryRun: boolean) => {
    if (!bk || !extendEndVal) return
    setBusy(true)
    try {
      const res = await api.rescheduleBooking(bk.id, {
        startMs: bk.startMs,
        endMs: new Date(extendEndVal).getTime(),
        swapUnitId: swapUnitId || undefined,
        dryRun,
      })
      if (dryRun) {
        setPreviewMsg(
          res.ok
            ? lang === 'zh'
              ? '冲突预检通过：新时段/替换机可用'
              : 'Preview OK: no conflict'
            : (res.conflicts || []).join('；'),
        )
      } else {
        await hostToast('success', lang === 'zh' ? '改期/换机已生效' : 'Rescheduled')
        await loadDetail(bk.id)
        onMutated()
      }
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={bk ? bk.bookingNo : t('loading')}
      subtitle={bk ? `${bk.depotName} · ${bk.bookingType === 'external' ? bk.externalGuestName : bk.borrowerName}` : undefined}
      widthClass="md:w-[620px]"
      footer={
        bk ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <SecondaryButton size="sm" onClick={() => onOpenPrint(bk, handoffs, deposits)}>
              <Printer className="h-3.5 w-3.5" />
              {t('printSlip')}
            </SecondaryButton>
            <div className="flex flex-wrap items-center gap-2">
              {bk.status === 'pending_approval' && (me?.isDispatcher || me?.isAdmin) ? (
                <PrimaryButton
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    runTransition(
                      'reserved',
                      lang === 'zh' ? '审批通过预约单' : 'Approve Booking',
                      lang === 'zh' ? `确认批准预约单 ${bk.bookingNo}？` : `Approve ${bk.bookingNo}?`,
                    )
                  }
                >
                  {lang === 'zh' ? '审批通过' : 'Approve'}
                </PrimaryButton>
              ) : null}
              {(bk.status === 'reserved' || bk.status === 'staging' || bk.status === 'partially_out') &&
              (me?.isCustodian || me?.isDispatcher || me?.isAdmin) ? (
                <PrimaryButton size="sm" onClick={() => onOpenHandoff(bk, 'checkout')}>
                  {t('checkout')}
                </PrimaryButton>
              ) : null}
              {(bk.status === 'checked_out' ||
                bk.status === 'partially_out' ||
                bk.status === 'partially_returned') &&
              (me?.isCustodian || me?.isDispatcher || me?.isAdmin) ? (
                <PrimaryButton size="sm" onClick={() => onOpenHandoff(bk, 'return')}>
                  {t('returnItem')}
                </PrimaryButton>
              ) : null}
              {bk.status === 'pending_settlement' && (me?.isFinance || me?.isAdmin) ? (
                <PrimaryButton
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    runTransition(
                      'closed',
                      lang === 'zh' ? '确认结单关闭' : 'Close Booking',
                      lang === 'zh'
                        ? `确认关闭 ${bk.bookingNo}？（要求押金余额已清零）`
                        : `Close ${bk.bookingNo}? Deposit balance must be 0.`,
                    )
                  }
                >
                  {lang === 'zh' ? '结单关闭' : 'Close Order'}
                </PrimaryButton>
              ) : null}
              {(bk.status === 'hold' ||
                bk.status === 'pending_approval' ||
                bk.status === 'reserved' ||
                bk.status === 'staging') ? (
                <SecondaryButton
                  size="sm"
                  danger
                  disabled={busy}
                  onClick={() =>
                    runTransition(
                      'cancelled',
                      lang === 'zh' ? '取消预约单' : 'Cancel Booking',
                      lang === 'zh'
                        ? `确认取消 ${bk.bookingNo} 并立即释放未出借档期？`
                        : `Cancel ${bk.bookingNo} and release reserved slots?`,
                    )
                  }
                >
                  {lang === 'zh' ? '取消预约' : 'Cancel'}
                </SecondaryButton>
              ) : null}
            </div>
          </div>
        ) : null
      }
    >
      {bk ? (
        <div className="space-y-5">
          {/* Status & Alerts */}
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill
              label={t(`status_${bk.status}` as DictKey)}
              tone={bookingStatusTone(bk.status, bk.isOverdue)}
            />
            {bk.isOverdue ? <StatusPill label={t('overdueAlert')} tone="danger" /> : null}
            {bk.isWaitlist ? <StatusPill label={t('joinWaitlist')} tone="warning" /> : null}
            <StatusPill
              label={bk.bookingType === 'external' ? t('externalPaid') : t('internalFree')}
              tone="neutral"
            />
          </div>

          {bk.conflictRiskNote ? (
            <div className="flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{bk.conflictRiskNote}</span>
            </div>
          ) : null}

          {/* Core Info */}
          <div className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--block-2)] p-3 text-xs">
            <div>
              <div className="text-[var(--text-3)]">{lang === 'zh' ? '借出时间' : 'Start'}</div>
              <div className="mt-0.5 font-medium tabular-nums">
                {bk.startIso.slice(0, 16).replace('T', ' ')}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">{lang === 'zh' ? '约定归还' : 'End'}</div>
              <div className="mt-0.5 font-medium tabular-nums">
                {bk.endIso.slice(0, 16).replace('T', ' ')}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">{lang === 'zh' ? '租金（预计/结算）' : 'Rental Fee'}</div>
              <div className="mt-0.5 font-semibold tabular-nums">
                {formatMoney(bk.finalFeeCents || bk.estimatedFeeCents, bk.currency)}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">{lang === 'zh' ? '押金余额（收-退-抵）' : 'Deposit Balance'}</div>
              <div className="mt-0.5 font-semibold tabular-nums">
                {formatMoney(bk.depositBalanceCents, bk.currency)}
                <span className="ml-1 font-normal text-[var(--text-3)]">
                  ({lang === 'zh' ? '需收' : 'Req'} {formatMoney(bk.depositRequiredCents)})
                </span>
              </div>
            </div>
          </div>

          {/* Reservations & Missing Accessories */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[var(--text-2)]">
              {lang === 'zh' ? '锁定器材与配件追踪' : 'Reserved Items & Accessories'}
            </div>
            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
              {bk.reservations.map((r) => (
                <div key={r.id} className="space-y-1.5 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[var(--text)]">
                      {r.poolName} {r.unitSerial ? `· ${r.unitSerial}` : `×${r.qty}`}
                    </span>
                    <StatusPill label={r.status} tone={r.accessoriesMissing.length > 0 ? 'warning' : 'info'} />
                  </div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {lang === 'zh' ? '出借/归还' : 'Out/Ret'}: {r.checkedOutQty}/{r.returnedQty} ·{' '}
                    {lang === 'zh' ? '含缓冲占至' : 'Buffer until'}{' '}
                    {r.effectiveEndIso.slice(0, 16).replace('T', ' ')}
                  </div>
                  {r.accessoriesMissing.length > 0 ? (
                    <div className="rounded-lg bg-[var(--warning-soft)] px-2.5 py-1.5 text-[11px] text-[var(--warning-text)]">
                      {lang === 'zh' ? '未还配件（尚未释放）：' : 'Unreturned Accessories: '}
                      <strong>{r.accessoriesMissing.join('、')}</strong>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>

          {/* Extend / Swap Replacement */}
          {bk.status !== 'closed' && bk.status !== 'cancelled' && bk.status !== 'no_show' ? (
            <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-xs font-semibold text-[var(--text)]">
                {lang === 'zh' ? '续租改期与替换机改配（先预检冲突）' : 'Extend / Swap Unit'}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="min-w-0">
                  <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                    {lang === 'zh' ? '新归还时间' : 'New End Time'}
                  </label>
                  <input
                    type="datetime-local"
                    className="rn-input"
                    value={extendEndVal}
                    onChange={(e) => setExtendEndVal(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                    {lang === 'zh' ? '同池替换机（可选）' : 'Swap Available Unit'}
                  </label>
                  <AppSelect
                    value={swapUnitId}
                    onValueChange={setSwapUnitId}
                    options={[
                      { value: '', label: lang === 'zh' ? '保持原序列号' : 'Keep Current Unit' },
                      ...samePoolUnits.map((u) => ({
                        value: u.id,
                        label: `${u.serialNo} (${u.conditionGrade})`,
                      })),
                    ]}
                  />
                </div>
              </div>
              {previewMsg ? (
                <div className="rounded-lg bg-[var(--fill)] px-2.5 py-1.5 text-xs text-[var(--text-2)]">
                  {previewMsg}
                </div>
              ) : null}
              <div className="flex items-center gap-2">
                <SecondaryButton size="sm" onClick={() => runReschedule(true)} disabled={busy}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '预检冲突' : 'Preview Conflict'}
                </SecondaryButton>
                <PrimaryButton size="sm" onClick={() => runReschedule(false)} disabled={busy}>
                  {lang === 'zh' ? '确认改期/换机' : 'Apply Change'}
                </PrimaryButton>
              </div>
            </div>
          ) : null}

          {/* Quick Finance / Damage Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {(me?.isFinance || me?.isAdmin) ? (
              <SecondaryButton size="sm" onClick={() => onOpenDeposit(bk)}>
                {lang === 'zh' ? '登记押金/退抵' : 'Deposit Ledger'}
              </SecondaryButton>
            ) : null}
            {(me?.isCustodian || me?.isDispatcher || me?.isAdmin) ? (
              <SecondaryButton size="sm" onClick={() => onOpenDamage(bk)}>
                {t('reportDamage')}
              </SecondaryButton>
            ) : null}
          </div>

          {/* Handoffs Timeline */}
          {handoffs.length > 0 ? (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--text-2)]">
                {lang === 'zh' ? '交接签收记录（封存防篡改）' : 'Sealed Handoff Records'}
              </div>
              <div className="space-y-2">
                {handoffs.map((h) => (
                  <div key={h.id} className="rounded-xl bg-[var(--block-2)] p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">
                        {h.handoffType === 'checkout'
                          ? lang === 'zh'
                            ? '出借交接'
                            : 'Checkout'
                          : lang === 'zh'
                            ? '归还验收'
                            : 'Return'}{' '}
                        · {h.unitSerial || '数量池'} ({h.conditionGrade})
                      </span>
                      {h.isSealed ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[var(--primary-text)]">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          {lang === 'zh' ? '已封存' : 'Sealed'}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-3)]">
                      {h.performedByName} · {h.createdAt.slice(0, 16).replace('T', ' ')}
                    </div>
                    {h.notes ? <p className="mt-1 text-[var(--text-2)]">{h.notes}</p> : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Damage cases */}
          {damages.length > 0 ? (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--text-2)]">
                {lang === 'zh' ? '缺损与争议单' : 'Damage / Missing Cases'}
              </div>
              {damages.map((c) => (
                <div key={c.id} className="rounded-xl bg-[var(--danger-soft)] p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[var(--danger-text)]">
                      {c.caseNo} · {c.caseType}
                    </span>
                    <StatusPill label={c.status} tone="danger" />
                  </div>
                  <p className="mt-1 text-[var(--text)]">{c.description}</p>
                  <div className="mt-2 flex items-center justify-between text-[11px]">
                    <span>
                      {lang === 'zh' ? '定损/核定：' : 'Claim/Approved: '}
                      {formatMoney(c.claimCents)} / {formatMoney(c.approvedCents)}
                    </span>
                    <SecondaryButton
                      size="sm"
                      onClick={async () => {
                        const created = await hostCreateTask({
                          name: `[物品借还] ${c.caseNo} ${c.bookingNo} 缺损跟进`,
                          lines: [
                            `关联预约单：${c.bookingNo}`,
                            `实物序列号：${c.unitSerial || '—'}`,
                            `问题描述：${c.description}`,
                            `索赔金额：${formatMoney(c.claimCents)}`,
                          ],
                        })
                        if (created) {
                          await api.updateDamageCase(c.id, { linkedTaskId: created.id })
                          await hostToast('success', lang === 'zh' ? `已关联任务 #${created.id}` : `Linked task #${created.id}`)
                          await loadDetail(bk.id)
                        }
                      }}
                    >
                      <ClipboardPlus className="h-3.5 w-3.5" />
                      {c.linkedTaskId > 0 ? `#${c.linkedTaskId}` : t('createTask')}
                    </SecondaryButton>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </RightDrawer>
  )
}

// 3. Handoff Checkout / Return Drawer (with per-accessory checklist, photo upload, dual SignaturePad!)
export function HandoffDrawer({
  open,
  onClose,
  booking,
  mode,
  depots,
  onCompleted,
}: {
  open: boolean
  onClose: () => void
  booking: Booking | null
  mode: 'checkout' | 'return'
  depots: Depot[]
  onCompleted: () => void
}) {
  const { lang, t } = useI18n()
  const bk = useFrozenSnapshot(booking, open)
  const [unitKey, setUnitKey] = useState('')
  const [qty, setQty] = useState('1')
  const [conditionGrade, setConditionGrade] = useState('A')
  const [returnDepotId, setReturnDepotId] = useState('')
  const [checkedAccessories, setCheckedAccessories] = useState<string[]>([])
  const [notes, setNotes] = useState('')
  const [photoIds, setPhotoIds] = useState<string[]>([])
  const [borrowerSig, setBorrowerSig] = useState('')
  const [custodianSig, setCustodianSig] = useState('')
  const [busy, setBusy] = useState(false)

  const activeRes = bk?.reservations.find((r) =>
    mode === 'checkout'
      ? r.status === 'active' || r.checkedOutQty < r.qty
      : r.status === 'checked_out' || r.status === 'partially_returned',
  )

  useEffect(() => {
    if (!open || !bk) return
    const r = bk.reservations.find((x) =>
      mode === 'checkout'
        ? x.status === 'active' || x.checkedOutQty < x.qty
        : x.status === 'checked_out' || x.status === 'partially_returned',
    )
    setUnitKey(r?.unitSerial || '')
    setQty(String(r ? Math.max(1, r.qty - (mode === 'checkout' ? r.checkedOutQty : r.returnedQty)) : 1))
    setConditionGrade('A')
    setReturnDepotId(bk.depotId)
    setCheckedAccessories(
      mode === 'return'
        ? r?.accessoriesMissing || r?.accessoriesTotal || []
        : r?.accessoriesTotal || [],
    )
    setNotes('')
    setPhotoIds([])
    setBorrowerSig('')
    setCustodianSig('')
  }, [open, bk, mode])

  const allAcc = activeRes?.accessoriesTotal || []
  const alreadyRet = activeRes?.accessoriesReturned || []
  const missingCount =
    mode === 'return'
      ? allAcc.filter((a) => !alreadyRet.includes(a) && !checkedAccessories.includes(a)).length
      : 0

  const toggleAcc = (acc: string) => {
    setCheckedAccessories((prev) =>
      prev.includes(acc) ? prev.filter((x) => x !== acc) : [...prev, acc],
    )
  }

  const handleUploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !bk) return
    try {
      const uploaded = await api.uploadPhoto(file, 'handoff', bk.id)
      setPhotoIds((prev) => [...prev, uploaded.id])
      await hostToast('success', lang === 'zh' ? `已上传成色照片：${uploaded.filename}` : 'Photo uploaded')
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  const handleSubmit = async () => {
    if (!bk) return
    setBusy(true)
    try {
      if (mode === 'checkout') {
        await api.checkoutHandoff({
          bookingId: bk.id,
          unitKey: unitKey.trim(),
          qty: Math.max(1, Number(qty) || 1),
          conditionGrade,
          notes: notes.trim(),
          photoIds,
          borrowerSignature: borrowerSig || 'confirmed:borrower',
          custodianSignature: custodianSig || 'confirmed:custodian',
          checkItems: allAcc.map((a) => ({
            itemName: a,
            expectedQty: 1,
            actualQty: checkedAccessories.includes(a) ? 1 : 0,
            isAccessory: true,
            status: checkedAccessories.includes(a) ? 'ok' : 'missing',
            notes: '',
          })),
        })
        await hostToast('success', lang === 'zh' ? '出借交接完成并已双签封存' : 'Checkout sealed')
      } else {
        await api.returnHandoff({
          bookingId: bk.id,
          unitKey: unitKey.trim(),
          qty: Math.max(0, Number(qty) || 0),
          returnDepotId,
          conditionGrade,
          returnedAccessories: checkedAccessories,
          notes: notes.trim(),
          photoIds,
          borrowerSignature: borrowerSig || 'confirmed:borrower',
          custodianSignature: custodianSig || 'confirmed:custodian',
          checkItems: [],
        })
        await hostToast(
          missingCount > 0 ? 'warning' : 'success',
          missingCount > 0
            ? lang === 'zh'
              ? `主机已登记归还，仍有 ${missingCount} 项未还配件未释放`
              : `Unit returned with ${missingCount} unreturned accessories`
            : lang === 'zh'
              ? '归还验收已登记，实物进入待复检'
              : 'Return recorded; pending inspection',
        )
      }
      onCompleted()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={mode === 'checkout' ? t('checkout') : t('returnItem')}
      subtitle={bk ? `${bk.bookingNo} · ${activeRes?.poolName || ''}` : undefined}
      widthClass="md:w-[580px]"
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('cancel')}</SecondaryButton>
          <PrimaryButton onClick={handleSubmit} disabled={busy}>
            <CheckCircle2 className="h-4 w-4" />
            {busy
              ? t('loading')
              : mode === 'checkout'
                ? lang === 'zh'
                  ? '确认出借并封存'
                  : 'Confirm & Seal'
                : lang === 'zh'
                  ? '确认归还登记'
                  : 'Confirm Return'}
          </PrimaryButton>
        </>
      }
    >
      <div className="space-y-4">
        {mode === 'return' && missingCount > 0 ? (
          <div className="flex items-start gap-2 rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {lang === 'zh'
                ? `常显缺件提醒：当前仍有 ${missingCount} 项必选配件未勾选归还。主机先还不会释放未还配件，实物将锁定在「待检」状态。`
                : `Missing accessories alert: ${missingCount} required accessories unchecked. Returning the main body will NOT release unreturned accessories.`}
            </span>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '核验序列号 / 二维码' : 'Verify Serial / QR'}
            </label>
            <input
              className="rn-input font-mono"
              value={unitKey}
              onChange={(e) => setUnitKey(e.target.value)}
              placeholder="SN-FX3-001"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '本次数量' : 'Qty'}
            </label>
            <input
              type="number"
              min={mode === 'return' ? 0 : 1}
              className="rn-input"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '外观成色评级' : 'Condition Grade'}
            </label>
            <AppSelect
              value={conditionGrade}
              onValueChange={setConditionGrade}
              options={[
                { value: 'A', label: lang === 'zh' ? 'A 级 · 完好无划痕' : 'Grade A · Mint' },
                { value: 'B', label: lang === 'zh' ? 'B 级 · 正常使用痕迹' : 'Grade B · Normal Wear' },
                { value: 'C', label: lang === 'zh' ? 'C 级 · 存在磕碰/需检修' : 'Grade C · Needs Service' },
              ]}
            />
          </div>
          {mode === 'return' ? (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {lang === 'zh' ? '还入库点（异地自动待转运）' : 'Return Depot'}
              </label>
              <AppSelect
                value={returnDepotId}
                onValueChange={setReturnDepotId}
                options={depots.map((d) => ({ value: d.id, label: d.name }))}
              />
            </div>
          ) : null}
        </div>

        {/* Mandatory Accessories Checklist */}
        {allAcc.length > 0 ? (
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '必选配件逐项点检' : 'Mandatory Accessories Checklist'}
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {allAcc.map((acc) => {
                const donePreviously = mode === 'return' && alreadyRet.includes(acc)
                const checked = donePreviously || checkedAccessories.includes(acc)
                return (
                  <label
                    key={acc}
                    className={`flex items-start gap-2 rounded-xl px-3 py-2 text-xs ${
                      checked
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--fill)] text-[var(--text-2)]'
                    }`}
                  >
                    <span className="flex h-5 items-center">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={donePreviously}
                        onChange={() => toggleAcc(acc)}
                        className="h-4 w-4 accent-[var(--brand)]"
                      />
                    </span>
                    <span className="leading-5">
                      {acc}
                      {donePreviously ? (lang === 'zh' ? '（已还）' : ' (Returned)') : ''}
                    </span>
                  </label>
                )
              })}
            </div>
          </div>
        ) : null}

        {/* Photo Upload */}
        <div className="flex items-center justify-between rounded-xl bg-[var(--fill)] px-3 py-2 text-xs">
          <span className="flex items-center gap-1.5 text-[var(--text-2)]">
            <Camera className="h-4 w-4" />
            {lang === 'zh' ? `成色与配件存证照片（已传 ${photoIds.length} 张）` : `Condition Photos (${photoIds.length})`}
          </span>
          <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--fill-button-hover)]">
            <Upload className="h-3.5 w-3.5" />
            {lang === 'zh' ? '上传照片' : 'Upload'}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={handleUploadPhoto}
            />
          </label>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '交接备注' : 'Notes'}
          </label>
          <textarea
            className="rn-textarea"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={lang === 'zh' ? '记录外观细节、电量或未还配件约定补还时间…' : 'Notes...'}
          />
        </div>

        {/* Dual Signature Pads */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <SignatureBox
            label={lang === 'zh' ? '借用方手写签收' : 'Borrower Signature'}
            value={borrowerSig}
            onChange={setBorrowerSig}
          />
          <SignatureBox
            label={lang === 'zh' ? '保管人复核签章' : 'Custodian Signature'}
            value={custodianSig}
            onChange={setCustodianSig}
          />
        </div>
      </div>
    </RightDrawer>
  )
}

// 4. Deposit Entry & Damage Case Drawer
export function FinanceDamageDrawer({
  open,
  onClose,
  mode,
  booking,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  mode: 'deposit' | 'damage'
  booking: Booking | null
  onSaved: () => void
}) {
  const { lang, t } = useI18n()
  const bk = useFrozenSnapshot(booking, open)
  const [entryType, setEntryType] = useState<'collect' | 'refund' | 'deduction' | 'extra_receivable'>('collect')
  const [amountYuan, setAmountYuan] = useState('500')
  const [reason, setReason] = useState('')
  const [caseType, setCaseType] = useState('damage')
  const [severity, setSeverity] = useState('minor')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open || !bk) return
    setEntryType(bk.depositBalanceCents > 0 ? 'refund' : 'collect')
    setAmountYuan(
      bk.depositBalanceCents > 0
        ? String(bk.depositBalanceCents / 100)
        : String((bk.depositRequiredCents || 50000) / 100),
    )
    setReason('')
    setCaseType('damage')
    setSeverity('minor')
  }, [open, bk, mode])

  const handleSave = async () => {
    if (!bk) return
    const cents = Math.round((Number(amountYuan) || 0) * 100)
    if (cents <= 0) {
      await hostToast('warning', lang === 'zh' ? '请输入大于 0 的金额' : 'Amount must be > 0')
      return
    }
    setBusy(true)
    try {
      if (mode === 'deposit') {
        await api.createDepositEntry({
          bookingId: bk.id,
          entryType,
          amountCents: cents,
          reason: reason.trim(),
        })
        await hostToast(
          'success',
          entryType === 'deduction'
            ? lang === 'zh'
              ? '押金抵扣申请已提交，待另一名财务/管理员复核生效'
              : 'Deduction submitted for second-person review'
            : lang === 'zh'
              ? '押金流水已入账'
              : 'Deposit entry posted',
        )
      } else {
        await api.createDamageCase({
          bookingId: bk.id,
          unitId: bk.reservations[0]?.unitId || '',
          caseType,
          severity,
          description: reason.trim() || '归还点检发现缺损',
          claimCents: cents,
        })
        await hostToast('success', lang === 'zh' ? '缺损争议单已创建' : 'Damage case created')
      }
      onSaved()
      onClose()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={mode === 'deposit' ? (lang === 'zh' ? '押金与应收登记' : 'Deposit Ledger Entry') : t('reportDamage')}
      subtitle={bk ? `${bk.bookingNo} · ${lang === 'zh' ? '当前押金余额' : 'Balance'}: ${formatMoney(bk.depositBalanceCents)}` : undefined}
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('cancel')}</SecondaryButton>
          <PrimaryButton onClick={handleSave} disabled={busy}>
            {busy ? t('loading') : t('save')}
          </PrimaryButton>
        </>
      }
    >
      <div className="space-y-4">
        {mode === 'deposit' ? (
          <>
            <div className="rounded-xl bg-[var(--fill)] p-3 text-xs text-[var(--text-2)]">
              {t('depositNote')}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {lang === 'zh' ? '流水类型' : 'Entry Type'}
              </label>
              <AppSelect
                value={entryType}
                onValueChange={(v) => setEntryType(v as typeof entryType)}
                options={[
                  { value: 'collect', label: t('depositCollect') },
                  { value: 'refund', label: t('depositRefund') },
                  { value: 'deduction', label: t('depositDeduction') },
                  { value: 'extra_receivable', label: t('extraReceivable') },
                ]}
              />
            </div>
          </>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {lang === 'zh' ? '争议类型' : 'Case Type'}
              </label>
              <AppSelect
                value={caseType}
                onValueChange={setCaseType}
                options={[
                  { value: 'missing_accessory', label: lang === 'zh' ? '缺件' : 'Missing Accessory' },
                  { value: 'damage', label: lang === 'zh' ? '外观/功能损坏' : 'Damage' },
                  { value: 'loss', label: lang === 'zh' ? '整机遗失' : 'Loss' },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {lang === 'zh' ? '严重程度' : 'Severity'}
              </label>
              <AppSelect
                value={severity}
                onValueChange={setSeverity}
                options={[
                  { value: 'minor', label: lang === 'zh' ? '轻微' : 'Minor' },
                  { value: 'major', label: lang === 'zh' ? '较重' : 'Major' },
                  { value: 'total_loss', label: lang === 'zh' ? '全损' : 'Total Loss' },
                ]}
              />
            </div>
          </div>
        )}

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '金额（元 CNY）' : 'Amount (CNY)'}
          </label>
          <input
            type="number"
            min={0.01}
            step={0.01}
            className="rn-input tabular-nums"
            value={amountYuan}
            onChange={(e) => setAmountYuan(e.target.value)}
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '原因与凭证说明' : 'Reason / Description'}
          </label>
          <textarea
            className="rn-textarea"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={lang === 'zh' ? '填写实收凭证号、损坏部位或双方确认说明…' : 'Enter reason...'}
          />
        </div>
      </div>
    </RightDrawer>
  )
}

// 5. Pool / Unit / CSV Import Drawer
export function ResourceManageDrawer({
  open,
  onClose,
  mode,
  depots,
  pools,
  rates,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  mode: 'pool' | 'unit' | 'csv'
  depots: Depot[]
  pools: Pool[]
  rates: RateVersion[]
  onSaved: () => void
}) {
  const { lang, t } = useI18n()
  const [depotId, setDepotId] = useState(depots[0]?.id || 'depot_hq')
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [poolType, setPoolType] = useState('serialized')
  const [totalQty, setTotalQty] = useState('1')
  const [bufferAfter, setBufferAfter] = useState('30')
  const [allowExternal, setAllowExternal] = useState(true)
  const [rateId, setRateId] = useState(rates[0]?.id || 'rate_internal_free')

  // Unit fields
  const [targetPoolId, setTargetPoolId] = useState(pools[0]?.id || '')
  const [serialNo, setSerialNo] = useState('')
  const [assetRef, setAssetRef] = useState('')
  const [modelName, setModelName] = useState('')
  const [accessoriesRaw, setAccessoriesRaw] = useState('原装电池×2;原装充电器;收纳包')

  // CSV fields
  const [csvText, setCsvText] = useState(
    'pool_code,serial_no,model_name,asset_hub_ref,condition_grade,accessories\nCAM-FX3,SN-FX3-003,FX3 Cinema Line,AST-AV-2025-003,A,NP-FZ100电池×2;原装充电器;XLR手柄',
  )
  const [csvResult, setCsvResult] = useState<{
    dryRun: boolean
    totalRows: number
    insertedCount: number
    skippedCount: number
    failedCount: number
    errors: Array<{ row: number; error: string }>
  } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setDepotId(depots[0]?.id || 'depot_hq')
    setTargetPoolId(pools.find((p) => p.poolType === 'serialized')?.id || pools[0]?.id || '')
    setCsvResult(null)
  }, [open, depots, pools])

  const handleSave = async () => {
    setBusy(true)
    try {
      if (mode === 'pool') {
        await api.createPool({
          depotId,
          code,
          name,
          category: 'equipment',
          poolType,
          totalQty: Number(totalQty) || 1,
          bufferAfterMin: Number(bufferAfter) || 30,
          rateVersionId: rateId,
          allowExternal,
          requireApproval: false,
        })
        await hostToast('success', lang === 'zh' ? '资源池已创建' : 'Pool created')
        onSaved()
        onClose()
      } else if (mode === 'unit') {
        const acc = accessoriesRaw
          .split(/[;；,]/)
          .map((s) => s.trim())
          .filter(Boolean)
        await api.createUnit({
          poolId: targetPoolId,
          serialNo,
          assetHubRef: assetRef,
          modelName,
          conditionGrade: 'A',
          accessories: acc,
        })
        await hostToast('success', lang === 'zh' ? '实物序列号已登记并锁定唯一入口' : 'Unit registered')
        onSaved()
        onClose()
      } else {
        const res = await api.importUnitsCsv(csvText, false)
        setCsvResult(res)
        await hostToast(
          'success',
          lang === 'zh'
            ? `导入完成：新增 ${res.insertedCount}，跳过 ${res.skippedCount}，失败 ${res.failedCount}`
            : `Imported: ${res.insertedCount} inserted, ${res.failedCount} failed`,
        )
        onSaved()
      }
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={
        mode === 'pool'
          ? lang === 'zh'
            ? '新建资源池'
            : 'New Resource Pool'
          : mode === 'unit'
            ? lang === 'zh'
              ? '登记实物与资产编号'
              : 'Register Physical Unit'
            : t('importCsv')
      }
      footer={
        <>
          <SecondaryButton onClick={onClose}>{t('cancel')}</SecondaryButton>
          {mode === 'csv' ? (
            <SecondaryButton
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  const res = await api.importUnitsCsv(csvText, true)
                  setCsvResult(res)
                } catch (err) {
                  await hostToast('error', (err as Error).message)
                } finally {
                  setBusy(false)
                }
              }}
            >
              {lang === 'zh' ? '预览校验' : 'Dry-Run Preview'}
            </SecondaryButton>
          ) : null}
          <PrimaryButton onClick={handleSave} disabled={busy}>
            {busy ? t('loading') : mode === 'csv' ? (lang === 'zh' ? '执行导入' : 'Commit Import') : t('save')}
          </PrimaryButton>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-xl bg-[var(--fill)] p-3 text-xs text-[var(--text-2)]">
          {t('assetHubNote')}
        </div>

        {mode === 'pool' ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {lang === 'zh' ? '所属库点' : 'Depot'}
                </label>
                <AppSelect
                  value={depotId}
                  onValueChange={setDepotId}
                  options={depots.map((d) => ({ value: d.id, label: d.name }))}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {lang === 'zh' ? '池类型' : 'Pool Type'}
                </label>
                <AppSelect
                  value={poolType}
                  onValueChange={setPoolType}
                  options={[
                    { value: 'serialized', label: t('type_serialized') },
                    { value: 'quantity', label: t('type_quantity') },
                    { value: 'bundle', label: t('type_bundle') },
                  ]}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {lang === 'zh' ? '资源池编码 *' : 'Code *'}
                </label>
                <input
                  className="rn-input font-mono"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="CAM-A7M4"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {lang === 'zh' ? '资源池名称 *' : 'Name *'}
                </label>
                <input
                  className="rn-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="全画幅微单主机"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {lang === 'zh' ? '总数量' : 'Total Qty'}
                </label>
                <input
                  type="number"
                  min={1}
                  className="rn-input"
                  value={totalQty}
                  onChange={(e) => setTotalQty(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {lang === 'zh' ? '还后缓冲(分)' : 'Buffer (min)'}
                </label>
                <input
                  type="number"
                  min={0}
                  className="rn-input"
                  value={bufferAfter}
                  onChange={(e) => setBufferAfter(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {lang === 'zh' ? '计费模板' : 'Rate'}
                </label>
                <AppSelect
                  value={rateId}
                  onValueChange={setRateId}
                  options={rates.map((r) => ({ value: r.id, label: r.name }))}
                />
              </div>
            </div>
            <label className="flex items-start gap-2 text-xs text-[var(--text-2)]">
              <span className="flex h-5 items-center">
                <input
                  type="checkbox"
                  checked={allowExternal}
                  onChange={(e) => setAllowExternal(e.target.checked)}
                  className="h-4 w-4 accent-[var(--brand)]"
                />
              </span>
              <span className="leading-5">
                {lang === 'zh' ? '开放外客门户查询可借余量与外租申请' : 'Allow external guest requests'}
              </span>
            </label>
          </>
        ) : mode === 'unit' ? (
          <>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {lang === 'zh' ? '归属资源池' : 'Pool'}
              </label>
              <AppSelect
                value={targetPoolId}
                onValueChange={setTargetPoolId}
                options={pools
                  .filter((p) => p.poolType === 'serialized')
                  .map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {lang === 'zh' ? '实物序列号 *' : 'Serial No *'}
                </label>
                <input
                  className="rn-input font-mono"
                  value={serialNo}
                  onChange={(e) => setSerialNo(e.target.value)}
                  placeholder="SN-FX3-003"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {lang === 'zh' ? '资产中心编号（防重复建池）' : 'Asset-Hub Ref'}
                </label>
                <input
                  className="rn-input font-mono"
                  value={assetRef}
                  onChange={(e) => setAssetRef(e.target.value)}
                  placeholder="AST-AV-2025-003"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {lang === 'zh' ? '型号规格' : 'Model Name'}
              </label>
              <input
                className="rn-input"
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {lang === 'zh' ? '必选配件包（分号分隔）' : 'Mandatory Accessories (semicolon separated)'}
              </label>
              <input
                className="rn-input"
                value={accessoriesRaw}
                onChange={(e) => setAccessoriesRaw(e.target.value)}
              />
            </div>
          </>
        ) : (
          <>
            <div className="text-xs text-[var(--text-2)]">
              {lang === 'zh'
                ? '格式：pool_code,serial_no,model_name,asset_hub_ref,condition_grade,accessories（配件以分号分隔）'
                : 'Format: pool_code,serial_no,model_name,asset_hub_ref,condition_grade,accessories'}
            </div>
            <textarea
              className="rn-textarea min-h-[160px] font-mono text-xs"
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
            />
            {csvResult ? (
              <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3 text-xs">
                <div className="font-medium">
                  {csvResult.dryRun ? (lang === 'zh' ? '预览校验结果' : 'Preview Result') : (lang === 'zh' ? '导入执行结果' : 'Import Result')}：
                  {lang === 'zh'
                    ? ` 共 ${csvResult.totalRows} 行 · 可新增 ${csvResult.insertedCount} · 跳过重复 ${csvResult.skippedCount} · 失败 ${csvResult.failedCount}`
                    : ` Total ${csvResult.totalRows}, Insert ${csvResult.insertedCount}, Skip ${csvResult.skippedCount}, Fail ${csvResult.failedCount}`}
                </div>
                {csvResult.errors.map((e, i) => (
                  <div key={i} className="text-[var(--danger-text)]">
                    Row {e.row}: {e.error}
                  </div>
                ))}
              </div>
            ) : null}
          </>
        )}
      </div>
    </RightDrawer>
  )
}
