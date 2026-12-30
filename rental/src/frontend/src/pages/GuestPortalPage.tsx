import { useEffect, useRef, useState } from 'react'
import { addHours, format } from 'date-fns'
import { CalendarClock, CheckCircle2, Package, ShieldCheck } from 'lucide-react'
import { api } from '@/lib/api'
import { hostToast } from '@/lib/dootask'
import { isEmbedMode, isHideHeaderMode, useEmbedResizeReporter } from '@/lib/embed'
import { formatMoney, useI18n } from '@/lib/i18n'
import type { AvailabilityItem } from '@/lib/types'
import { PrimaryButton, StatusPill } from '@/components/CommonUI'

function toLocalInput(d: Date): string {
  return format(d, "yyyy-MM-dd'T'HH:mm")
}

export function GuestPortalPage({
  mode,
  token,
}: {
  mode: 'portal' | 'booking'
  token: string
}) {
  const { lang } = useI18n()
  const embed = isEmbedMode()
  const hideHeader = isHideHeaderMode()
  const rootRef = useRef<HTMLDivElement | null>(null)
  useEmbedResizeReporter(rootRef, embed)

  const [startVal, setStartVal] = useState(() => toLocalInput(addHours(new Date(), 2)))
  const [endVal, setEndVal] = useState(() => toLocalInput(addHours(new Date(), 26)))
  const [items, setItems] = useState<AvailabilityItem[]>([])
  const [selectedPool, setSelectedPool] = useState<AvailabilityItem | null>(null)
  const [guestName, setGuestName] = useState('')
  const [guestContact, setGuestContact] = useState('')
  const [guestOrg, setGuestOrg] = useState('')
  const [purpose, setPurpose] = useState('')
  const [agreedTerms, setAgreedTerms] = useState(false)
  const [bookingData, setBookingData] = useState<Record<string, unknown> | null>(null)
  const [termsText, setTermsText] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  const loadPortal = async () => {
    setLoading(true)
    setErrorMsg('')
    try {
      const sMs = new Date(startVal).getTime()
      const eMs = new Date(endVal).getTime()
      const res = await api.publicAvailability({
        token,
        startMs: sMs,
        endMs: eMs,
      })
      setItems(res.items || [])
    } catch (err) {
      setErrorMsg((err as Error).message || '访问凭证无效或已过期')
    } finally {
      setLoading(false)
    }
  }

  const loadBooking = async () => {
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await api.publicGetBooking(token)
      setBookingData(res.booking)
      setTermsText(res.terms)
    } catch (err) {
      setErrorMsg((err as Error).message || '访问凭证无效或已过期')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (mode === 'booking') {
      loadBooking()
    } else {
      loadPortal()
    }
  }, [mode, token])

  const submitRequest = async () => {
    if (!selectedPool) return
    if (!guestName.trim() || !guestContact.trim()) {
      await hostToast('warning', lang === 'zh' ? '请填写联系人与联系方式' : 'Please fill contact info')
      return
    }
    if (!agreedTerms) {
      await hostToast('warning', lang === 'zh' ? '请先确认费用说明与归还条件' : 'Please agree to terms first')
      return
    }
    setSubmitting(true)
    try {
      const res = await api.publicCreateBooking({
        token,
        poolId: selectedPool.poolId,
        qty: 1,
        startMs: new Date(startVal).getTime(),
        endMs: new Date(endVal).getTime(),
        guestName: guestName.trim(),
        guestContact: guestContact.trim(),
        guestOrg: guestOrg.trim(),
        purpose: purpose.trim(),
      })
      setBookingData(res.booking)
      await hostToast('success', lang === 'zh' ? '外租申请已提交，等待审核确认' : 'Request submitted')
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      ref={rootRef}
      className={`min-h-full w-full ${embed ? 'bg-transparent p-2' : 'mx-auto max-w-3xl px-4 py-6'}`}
    >
      {!hideHeader ? (
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#2E8B57] text-white">
              <Package className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-[15px] font-semibold text-[var(--text)]">
                {lang === 'zh' ? '物品借还 · 外客预约与订单查询' : 'Item Rental · Guest Portal'}
              </h1>
              <p className="text-xs text-[var(--text-3)]">
                {lang === 'zh'
                  ? '仅展示开放外租品类可借余量与透明计价，不展示他人日程'
                  : 'Shows external category availability & transparent fees only'}
              </p>
            </div>
          </div>
          <StatusPill label={lang === 'zh' ? '安全访客视图' : 'Guest View'} tone="info" />
        </div>
      ) : null}

      {errorMsg ? (
        <div className="rounded-2xl bg-[var(--block)] p-6 text-center">
          <p className="text-sm font-medium text-[var(--danger-text)]">{errorMsg}</p>
        </div>
      ) : bookingData ? (
        <div className="space-y-4 rounded-2xl bg-[var(--block)] p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-[var(--primary-text)]" />
              <span className="text-base font-semibold">
                {String(bookingData.bookingNo || '')}
              </span>
            </div>
            <StatusPill label={String(bookingData.status || '')} tone="info" />
          </div>
          <div className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--block-2)] p-3 text-xs">
            <div>
              <div className="text-[var(--text-3)]">{lang === 'zh' ? '预计租金' : 'Estimated Fee'}</div>
              <div className="mt-0.5 text-sm font-semibold tabular-nums">
                {formatMoney(Number(bookingData.estimatedFeeCents || 0))}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">{lang === 'zh' ? '约定押金' : 'Required Deposit'}</div>
              <div className="mt-0.5 text-sm font-semibold tabular-nums">
                {formatMoney(Number(bookingData.depositRequiredCents || 0))}
              </div>
            </div>
          </div>
          {termsText ? (
            <div className="rounded-xl bg-[var(--fill)] p-3 text-xs leading-relaxed text-[var(--text-2)]">
              <div className="mb-1 flex items-center gap-1.5 font-medium text-[var(--text)]">
                <ShieldCheck className="h-4 w-4 text-[var(--primary-text)]" />
                {lang === 'zh' ? '费用与归还条件说明' : 'Fee & Return Terms'}
              </div>
              {termsText}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[var(--block)] p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="min-w-0">
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  {lang === 'zh' ? '计划借出' : 'Start'}
                </label>
                <input
                  type="datetime-local"
                  className="rn-input"
                  value={startVal}
                  onChange={(e) => setStartVal(e.target.value)}
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  {lang === 'zh' ? '计划归还' : 'End'}
                </label>
                <input
                  type="datetime-local"
                  className="rn-input"
                  value={endVal}
                  onChange={(e) => setEndVal(e.target.value)}
                />
              </div>
              <div className="flex items-end">
                <PrimaryButton className="w-full" onClick={loadPortal} disabled={loading}>
                  <CalendarClock className="h-4 w-4" />
                  {lang === 'zh' ? '查询可借品类' : 'Check Availability'}
                </PrimaryButton>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {items.map((it) => (
              <div
                key={it.poolId}
                onClick={() => it.isAvailable && setSelectedPool(it)}
                className={`rn-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4 ${
                  selectedPool?.poolId === it.poolId
                    ? 'ring-2 ring-[var(--brand)]'
                    : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-[var(--text)]">{it.name}</div>
                    <div className="text-xs text-[var(--text-3)]">{it.depotName}</div>
                  </div>
                  <StatusPill
                    label={
                      it.isAvailable
                        ? lang === 'zh'
                          ? `可借 ${it.availableQty}`
                          : `Avail ${it.availableQty}`
                        : lang === 'zh'
                          ? '该时段满额'
                          : 'Unavailable'
                    }
                    tone={it.isAvailable ? 'success' : 'warning'}
                  />
                </div>
                {it.quote ? (
                  <div className="mt-3 flex items-center justify-between text-xs text-[var(--text-2)]">
                    <span>
                      {lang === 'zh' ? '预估租金' : 'Est. Fee'}:{' '}
                      <strong className="text-[var(--text)] tabular-nums">
                        {formatMoney(it.quote.feeCents)}
                      </strong>
                    </span>
                    <span>
                      {lang === 'zh' ? '参考押金' : 'Deposit'}:{' '}
                      <strong className="text-[var(--text)] tabular-nums">
                        {formatMoney(it.quote.depositCents)}
                      </strong>
                    </span>
                  </div>
                ) : null}
              </div>
            ))}
          </div>

          {selectedPool ? (
            <div className="space-y-3 rounded-2xl bg-[var(--block)] p-4">
              <div className="text-sm font-semibold">
                {lang === 'zh' ? `申请外租：${selectedPool.name}` : `Request: ${selectedPool.name}`}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  className="rn-input"
                  placeholder={lang === 'zh' ? '联系人姓名 *' : 'Full Name *'}
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                />
                <input
                  className="rn-input"
                  placeholder={lang === 'zh' ? '联系电话 / 邮箱 *' : 'Phone / Email *'}
                  value={guestContact}
                  onChange={(e) => setGuestContact(e.target.value)}
                />
                <input
                  className="rn-input"
                  placeholder={lang === 'zh' ? '所属机构/团队' : 'Organization'}
                  value={guestOrg}
                  onChange={(e) => setGuestOrg(e.target.value)}
                />
                <input
                  className="rn-input"
                  placeholder={lang === 'zh' ? '使用用途说明' : 'Purpose'}
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                />
              </div>
              <div className="rounded-xl bg-[var(--fill)] p-3 text-xs text-[var(--text-2)]">
                {lang === 'zh'
                  ? `费用与归还条件：预计租金 ${formatMoney(selectedPool.quote?.feeCents || 0)}，约定押金 ${formatMoney(selectedPool.quote?.depositCents || 0)}（仅记账不线上代收），取还含 ${selectedPool.bufferAfterMin} 分钟检测缓冲，须归还全部主机及随行配件。`
                  : `Terms: Est. fee ${formatMoney(selectedPool.quote?.feeCents || 0)}, deposit ${formatMoney(selectedPool.quote?.depositCents || 0)} (recordkeeping only). Return all units and accessories on time.`}
              </div>
              <label className="flex items-start gap-2 text-xs text-[var(--text-2)]">
                <span className="flex h-5 items-center">
                  <input
                    type="checkbox"
                    checked={agreedTerms}
                    onChange={(e) => setAgreedTerms(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                </span>
                <span className="leading-5">
                  {lang === 'zh'
                    ? '我已阅读并同意上述费用核算口径、押金退抵规则与按期归还条款'
                    : 'I have reviewed and agree to the rental fee, deposit, and return terms'}
                </span>
              </label>
              <PrimaryButton onClick={submitRequest} disabled={submitting}>
                {lang === 'zh' ? '提交外租申请' : 'Submit Rental Request'}
              </PrimaryButton>
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}
