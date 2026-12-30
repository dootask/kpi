import { useEffect, useMemo, useState } from 'react'
import {
  CheckCircle2,
  EyeOff,
  Lock,
  RotateCcw,
  ShieldCheck,
  UserCheck,
} from 'lucide-react'
import { DrawerShell } from '@/components/DrawerShell'
import { api, formatMinorDisplay } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { ActorMe, CashCount, CashShift, Denomination } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export interface BlindCountDrawerProps {
  open: boolean
  shift: CashShift | null
  count: CashCount | null
  denominations: Array<Denomination>
  me: ActorMe | null
  onClose: () => void
  onChanged: () => void
}

export default function BlindCountDrawer({
  open,
  shift,
  count,
  denominations,
  me,
  onClose,
  onChanged,
}: BlindCountDrawerProps) {
  const { t } = useLocale()
  const displayShift = useFrozenSnapshot(shift, open)
  const displayCount = useFrozenSnapshot(count, open)

  const [qtyMap, setQtyMap] = useState<Record<number, number>>({})
  const [bagSealNo, setBagSealNo] = useState('')
  const [recountReason, setRecountReason] = useState('')
  const [busy, setBusy] = useState(false)

  const currencyDenoms = useMemo(() => {
    const cur = displayShift?.currency ?? 'CNY'
    return denominations.filter((d) => d.currency === cur)
  }, [denominations, displayShift?.currency])

  useEffect(() => {
    if (!open || !count) return
    const next: Record<number, number> = {}
    for (const ln of count.lines ?? []) {
      next[ln.denomination_minor] = ln.quantity
    }
    setQtyMap(next)
    setBagSealNo(count.bag_seal_no || '')
    setRecountReason('')
  }, [open, count])

  const liveTotalMinor = useMemo(() => {
    let sum = 0
    for (const d of currencyDenoms) {
      const q = qtyMap[d.value_minor] ?? 0
      sum += d.value_minor * q
    }
    return sum
  }, [currencyDenoms, qtyMap])

  const isDraft = displayCount?.status === 'draft'
  const isSealed =
    displayCount?.status === 'submitted' || displayCount?.status === 'accepted'
  const currency = displayShift?.currency ?? 'CNY'

  const handoverSig = displayCount?.signatures?.find((s) => s.kind === 'handover')
  const receiverSig = displayCount?.signatures?.find((s) => s.kind === 'receiver')

  async function handleSaveDraft() {
    if (!displayCount) return
    setBusy(true)
    try {
      const lines = currencyDenoms.map((d) => ({
        denomination_minor: d.value_minor,
        quantity: Math.max(0, Math.trunc(qtyMap[d.value_minor] ?? 0)),
      }))
      await api.saveCountLines(displayCount.id, {
        bag_seal_no: bagSealNo.trim() || undefined,
        lines,
      })
      await showToast('success', t('盘点券别草稿已保存', 'Count draft saved'))
      onChanged()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleSeal() {
    if (!displayCount) return
    const ok = await confirmAction({
      title: t('封存本轮盲盘', 'Seal Blind Count Round'),
      content: t(
        `当前实盘合计 ${formatMinorDisplay(liveTotalMinor, currency)}。封存后券别明细将永久锁定不可修改，并立即揭示账面余额与长短款差异，确认封存？`,
        `Counted physical total is ${formatMinorDisplay(liveTotalMinor, currency)}. Lines become immutable once sealed and book variance will be disclosed. Continue?`,
      ),
      okType: 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      const lines = currencyDenoms.map((d) => ({
        denomination_minor: d.value_minor,
        quantity: Math.max(0, Math.trunc(qtyMap[d.value_minor] ?? 0)),
      }))
      await api.saveCountLines(displayCount.id, {
        bag_seal_no: bagSealNo.trim() || undefined,
        lines,
      })
      const sealed = await api.sealCount(displayCount.id)
      const diffText =
        sealed.difference_minor === 0
          ? t('账实相符（差异 0.00）', 'Balanced (Variance 0.00)')
          : t(
              `发现差异 ${formatMinorDisplay(sealed.difference_minor, currency)}，已生成差异复核单`,
              `Variance detected: ${formatMinorDisplay(sealed.difference_minor, currency)}`,
            )
      await showToast(
        sealed.difference_minor === 0 ? 'success' : 'warning',
        t(`第 ${displayCount.round_no} 轮已封存：${diffText}`, `Round ${displayCount.round_no} sealed: ${diffText}`),
      )
      onChanged()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleRecount() {
    if (!displayCount) return
    const ok = await confirmAction({
      title: t('退回复点（开启新轮次）', 'Request Recount (New Round)'),
      content: t(
        '原封存轮次将保留为历史记录不可覆盖，系统将自动新建下一轮次空白盲盘供重新点钞。',
        'Current round remains immutable and a new recount round will be opened.',
      ),
      okType: 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.requestRecount(
        displayCount.id,
        recountReason.trim() || t('主管抽检要求重新复点', 'Supervisor requested recount'),
      )
      await showToast('success', t('已开启新一轮复点草稿', 'New recount round opened'))
      onChanged()
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleSign(kind: 'handover' | 'receiver') {
    if (!displayCount) return
    setBusy(true)
    try {
      await api.signHandoff(displayCount.id, {
        kind,
        note:
          kind === 'handover'
            ? t('交出人核对实盘签交确认', 'Handover confirmed')
            : t('接班人点收实物签交确认', 'Receiver confirmed'),
      })
      await showToast(
        'success',
        kind === 'handover'
          ? t('交出人签名已完成', 'Handover signature recorded')
          : t('接收人签名已完成', 'Receiver signature recorded'),
      )
      onChanged()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleCloseShift() {
    if (!displayShift) return
    const ok = await confirmAction({
      title: t('确认正式关班', 'Close Cash Shift'),
      content: t(
        '关班后本班次账目永久锁定，晚到款项须在下一活动班创建补正记录。确认关闭班次？',
        'Closed shifts are permanently locked. Late cash must be amended in the next active shift. Confirm close?',
      ),
      okType: 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.closeShift(displayShift.id)
      await showToast('success', t('班次已正式关闭并锁定交接基数', 'Shift closed successfully'))
      onChanged()
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      widthClass="md:w-[620px]"
      title={
        displayCount
          ? t(
              `${displayShift?.location_code ?? ''} · 第 ${displayCount.round_no} 轮${displayCount.count_type === 'spot_check' ? '中途抽盘' : '交班盲盘'}`,
              `${displayShift?.location_code ?? ''} · Round ${displayCount.round_no} Blind Count`,
            )
          : t('盲盘点钞', 'Blind Count')
      }
      subtitle={
        displayShift
          ? `${displayShift.shift_name} · ${t(`截止流水 #${displayCount?.cutoff_seq ?? 0}`, `Cutoff #${displayCount?.cutoff_seq ?? 0}`)}`
          : undefined
      }
      footer={
        displayCount ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-[var(--text-2)]">
              {t('当前实盘合计：', 'Counted Total: ')}
              <span className="font-semibold text-[var(--text)] tabular-nums">
                {formatMinorDisplay(isDraft ? liveTotalMinor : displayCount.actual_minor, currency)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {isDraft ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSaveDraft()}
                    className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg px-3.5 text-xs font-medium bg-[var(--fill-button)] text-[var(--text)] cb-hover-fill transition-colors"
                  >
                    {t('暂存草稿', 'Save Draft')}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSeal()}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg px-4 text-xs font-medium bg-[var(--brand)] text-white cb-hover-primary disabled:opacity-50 transition-colors"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    {t('封存并揭示差异', 'Seal & Disclose')}
                  </button>
                </>
              ) : isSealed &&
                displayCount.count_type === 'closing' &&
                displayShift?.status !== 'closed' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCloseShift()}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg px-4 text-xs font-medium bg-[var(--brand)] text-white cb-hover-primary disabled:opacity-50 transition-colors"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {t('核验双签并关班', 'Verify & Close Shift')}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg px-4 text-xs font-medium bg-[var(--fill-button)] text-[var(--text)] cb-hover-fill transition-colors"
                >
                  {t('关闭', 'Close')}
                </button>
              )}
            </div>
          </div>
        ) : null
      }
    >
      {displayCount ? (
        <div className="space-y-5">
          {/* Blind isolation notice or post-seal variance reveal */}
          {isDraft ? (
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--info-soft)] p-3.5 text-xs text-[var(--info-text)]">
              <EyeOff className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-semibold">
                  {t('严格盲盘隔离中：封存前隐藏账面余额', 'Strict Blind Count Active: Book Balance Hidden')}
                </p>
                <p className="mt-0.5 opacity-90">
                  {t(
                    '请按实际清点的纸币与硬币张数如实录入，点击“封存并揭示差异”后系统将锁定本轮券别并比对截止流水账面。',
                    'Enter actual physical banknote and coin quantities. Expected book balance is disclosed only after sealing.',
                  )}
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
              <div>
                <p className="text-[11px] text-[var(--text-3)]">
                  {t('截止账面应有', 'Expected Book')}
                </p>
                <p className="mt-1 text-base font-semibold tabular-nums text-[var(--text)]">
                  {formatMinorDisplay(displayCount.expected_minor, currency)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--text-3)]">
                  {t('封存实盘合计', 'Sealed Physical')}
                </p>
                <p className="mt-1 text-base font-semibold tabular-nums text-[var(--text)]">
                  {formatMinorDisplay(displayCount.actual_minor, currency)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--text-3)]">
                  {t('长短款差异', 'Variance')}
                </p>
                <p
                  className={`mt-1 text-base font-semibold tabular-nums ${
                    (displayCount.difference_minor ?? 0) === 0
                      ? 'text-[var(--primary-text)]'
                      : 'text-[var(--danger-text)]'
                  }`}
                >
                  {formatMinorDisplay(displayCount.difference_minor, currency)}
                </p>
              </div>
            </div>
          )}

          {/* Bag seal no */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('封袋编号', 'Bag Seal No.')}
            </label>
            <input
              type="text"
              disabled={!isDraft}
              value={bagSealNo}
              onChange={(e) => setBagSealNo(e.target.value)}
              placeholder="BAG-SZ01-0201A"
              className="cb-input disabled:opacity-60"
            />
          </div>

          {/* Denomination quick-entry grid */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[var(--text-2)]">
                {t(`券别点钞明细 (${currency})`, `Denomination Count (${currency})`)}
              </h3>
              <span className="text-[11px] text-[var(--text-3)]">
                {isDraft
                  ? t('支持快速 +1 / +5 键入', 'Quick +1 / +5 steppers')
                  : t('已封存锁定，不可修改', 'Sealed & Immutable')}
              </span>
            </div>

            <div className="divide-y divide-[var(--separator)] overflow-hidden rounded-xl bg-[var(--block-2)]">
              {currencyDenoms.map((d) => {
                const qty = qtyMap[d.value_minor] ?? 0
                const sub = d.value_minor * qty
                return (
                  <div
                    key={d.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[var(--text)]">
                        {d.label}
                      </p>
                      <p className="text-[11px] text-[var(--text-3)]">
                        {d.kind === 'note' ? t('纸币', 'Note') : t('硬币', 'Coin')} ·{' '}
                        {formatMinorDisplay(d.value_minor, currency)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {isDraft ? (
                        <button
                          type="button"
                          onClick={() =>
                            setQtyMap((prev) => ({
                              ...prev,
                              [d.value_minor]: Math.max(0, (prev[d.value_minor] ?? 0) - 1),
                            }))
                          }
                          className="h-8 w-8 rounded-lg bg-[var(--fill-button)] text-xs font-semibold text-[var(--text)] cb-hover-fill"
                        >
                          -1
                        </button>
                      ) : null}
                      <input
                        type="number"
                        min={0}
                        step={1}
                        disabled={!isDraft}
                        value={qty}
                        onChange={(e) => {
                          const v = Math.max(0, Math.trunc(Number(e.target.value) || 0))
                          setQtyMap((prev) => ({ ...prev, [d.value_minor]: v }))
                        }}
                        className="cb-input !w-20 text-center tabular-nums disabled:opacity-60"
                      />
                      {isDraft ? (
                        <button
                          type="button"
                          onClick={() =>
                            setQtyMap((prev) => ({
                              ...prev,
                              [d.value_minor]: (prev[d.value_minor] ?? 0) + 1,
                            }))
                          }
                          className="h-8 w-8 rounded-lg bg-[var(--fill-button)] text-xs font-semibold text-[var(--text)] cb-hover-fill"
                        >
                          +1
                        </button>
                      ) : null}
                    </div>
                    <div className="w-24 text-right text-xs font-semibold tabular-nums text-[var(--text)]">
                      {formatMinorDisplay(sub, currency)}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Post-seal dual-signer handoff & supervisor recount */}
          {isSealed ? (
            <div className="space-y-3 border-t border-[var(--separator)] pt-4">
              <h3 className="text-xs font-semibold text-[var(--text-2)]">
                {t('双人不同主体签交确认', 'Dual Distinct-Person Handoff Signatures')}
              </h3>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="flex items-center justify-between rounded-xl bg-[var(--block-2)] p-3">
                  <div>
                    <p className="text-xs font-medium text-[var(--text)]">
                      {t('交出人签字', 'Handover Signer')}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[var(--text-3)]">
                      {handoverSig
                        ? `${handoverSig.signer_name} · ${handoverSig.signed_at.slice(11, 16)}`
                        : t('待交出人确认', 'Pending handover')}
                    </p>
                  </div>
                  {handoverSig ? (
                    <CheckCircle2 className="h-4 w-4 text-[var(--primary-text)]" />
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSign('handover')}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      {t('签交出', 'Sign')}
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between rounded-xl bg-[var(--block-2)] p-3">
                  <div>
                    <p className="text-xs font-medium text-[var(--text)]">
                      {t('接收人签字（须不同主体）', 'Receiver Signer (Distinct)')}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[var(--text-3)]">
                      {receiverSig
                        ? `${receiverSig.signer_name} · ${receiverSig.signed_at.slice(11, 16)}`
                        : t('待接班人点收', 'Pending receiver')}
                    </p>
                  </div>
                  {receiverSig ? (
                    <CheckCircle2 className="h-4 w-4 text-[var(--primary-text)]" />
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSign('receiver')}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      {t('签接收', 'Sign')}
                    </button>
                  )}
                </div>
              </div>

              {me?.can_supervise && displayCount.status === 'submitted' ? (
                <div className="space-y-2 rounded-xl bg-[var(--warning-soft)] p-3">
                  <p className="text-xs font-medium text-[var(--warning-text)]">
                    {t('主管复点控制（开启新轮次，保留原封存记录）', 'Supervisor Recount Control')}
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={recountReason}
                      onChange={(e) => setRecountReason(e.target.value)}
                      placeholder={t('复点原因说明', 'Recount reason')}
                      className="cb-input flex-1 !bg-[var(--block)]"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRecount()}
                      className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--warning)] px-3 text-xs font-medium text-white hover:opacity-90"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {t('退回复点', 'Recount')}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </DrawerShell>
  )
}
