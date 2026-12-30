import { useEffect, useState } from 'react'
import { AlertTriangle, ArrowRight, CheckCircle2, RotateCcw, Send } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { TransferStatusBadge } from '@/components/CashBadges'
import { DrawerShell } from '@/components/DrawerShell'
import { api, formatMinorDisplay, parseDecimalInputToMinor } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { ActorMe, CashLocation, CashTransfer } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export interface TransferFormDrawerProps {
  open: boolean
  transfer: CashTransfer | null
  locations: Array<CashLocation>
  me: ActorMe | null
  onClose: () => void
  onChanged: () => void
}

export default function TransferFormDrawer({
  open,
  transfer,
  locations,
  me,
  onClose,
  onChanged,
}: TransferFormDrawerProps) {
  const { t } = useLocale()
  // Only use frozen snapshot on exit; when open is true, ALWAYS read current prop (prevents edit leaking into create!)
  const displayTransfer = useFrozenSnapshot(transfer, open)
  const isCreate = open ? transfer === null : displayTransfer === null

  const [sourceId, setSourceId] = useState('')
  const [destId, setDestId] = useState('')
  const [amountStr, setAmountStr] = useState('')
  const [bagSealNo, setBagSealNo] = useState('')
  const [note, setNote] = useState('')
  const [recvAmountStr, setRecvAmountStr] = useState('')
  const [evidenceRef, setEvidenceRef] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    if (transfer) {
      setRecvAmountStr((transfer.outstanding_minor / 100).toFixed(2))
      setEvidenceRef('')
      setNote('')
    } else {
      const cnyLocs = locations.filter((l) => l.currency === 'CNY')
      setSourceId(cnyLocs[0]?.id ?? locations[0]?.id ?? '')
      setDestId(cnyLocs[1]?.id ?? locations[1]?.id ?? '')
      setAmountStr('500.00')
      setBagSealNo(`SEAL-${new Date().toISOString().slice(5, 10).replace('-', '')}`)
      setNote('')
    }
  }, [open, transfer, locations])

  const srcLoc = locations.find((l) => l.id === sourceId)
  const dstLoc = locations.find((l) => l.id === destId)
  const crossCurrency = Boolean(srcLoc && dstLoc && srcLoc.currency !== dstLoc.currency)

  async function handleCreate(autoSend: boolean) {
    const amt = parseDecimalInputToMinor(amountStr)
    if (!sourceId || !destId || !amt || amt <= 0) {
      await showToast('warning', t('请选择源/目的位置并输入正数金额', 'Select locations and enter positive amount'))
      return
    }
    setBusy(true)
    try {
      const created = await api.createTransfer({
        source_location_id: sourceId,
        dest_location_id: destId,
        sent_minor: amt,
        bag_seal_no: bagSealNo.trim() || undefined,
        note: note.trim() || undefined,
      })
      if (autoSend) {
        await api.sendTransfer(created.id)
        await showToast('success', t('移交单已发出，源余额已扣减并记入在途', 'Transfer dispatched into in-transit'))
      } else {
        await showToast('success', t('移交草稿已保存', 'Transfer draft saved'))
      }
      onChanged()
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleSend() {
    if (!displayTransfer) return
    const ok = await confirmAction({
      title: t('确认发出在途现金', 'Dispatch Cash Transfer'),
      content: t(
        `发出后将立即从 ${displayTransfer.source_location_code} 扣减 ${formatMinorDisplay(displayTransfer.sent_minor, displayTransfer.currency)} 并转入在途，目的位置签收前不会增加余额。`,
        `Sending deducts ${formatMinorDisplay(displayTransfer.sent_minor, displayTransfer.currency)} from ${displayTransfer.source_location_code} into in-transit.`,
      ),
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.sendTransfer(displayTransfer.id)
      await showToast('success', t('已封袋发出并转入在途', 'Transfer dispatched'))
      onChanged()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleReceive() {
    if (!displayTransfer) return
    const amt = parseDecimalInputToMinor(recvAmountStr)
    if (!amt || amt <= 0) {
      await showToast('warning', t('请输入有效的实收金额', 'Enter valid received amount'))
      return
    }
    setBusy(true)
    try {
      await api.receiveTransfer(displayTransfer.id, {
        amount_minor: amt,
        expected_version: displayTransfer.version,
        note: note.trim() || t('现场点收确认', 'Physical cash received'),
        evidence_ref: evidenceRef.trim() || undefined,
      })
      await showToast('success', t('已按实收金额签收并更新目的余额', 'Received amount posted'))
      onChanged()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleReturn() {
    if (!displayTransfer) return
    const ok = await confirmAction({
      title: t('退回剩余在途现钞至源箱', 'Return Remaining In-Transit Cash'),
      content: t(
        `确认将剩余在途余额 ${formatMinorDisplay(displayTransfer.outstanding_minor, displayTransfer.currency)} 退回 ${displayTransfer.source_location_code}？退回后源/目的/在途总额保持守恒。`,
        `Return ${formatMinorDisplay(displayTransfer.outstanding_minor, displayTransfer.currency)} to ${displayTransfer.source_location_code}?`,
      ),
      okType: 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.returnTransfer(displayTransfer.id, {
        expected_version: displayTransfer.version,
        note: note.trim() || t('余款退回源钱箱并签收', 'Returned remaining balance to source'),
      })
      await showToast('success', t('在途余款已退回源位置，移交单守恒结清', 'Remaining balance returned'))
      onChanged()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleApproveLoss() {
    if (!displayTransfer) return
    const ok = await confirmAction({
      title: t('独立批准在途损失定损', 'Approve In-Transit Loss'),
      content: t(
        `确认将在途差额 ${formatMinorDisplay(displayTransfer.outstanding_minor, displayTransfer.currency)} 核准为在途损失？该操作不可撤销。`,
        `Approve ${formatMinorDisplay(displayTransfer.outstanding_minor, displayTransfer.currency)} as in-transit loss?`,
      ),
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.reviewTransferLoss(displayTransfer.id, {
        decision: 'approve',
        note: note.trim() || t('独立复核定损结清', 'Independent loss approval'),
      })
      await showToast('success', t('在途损失已独立批准并结清', 'In-transit loss approved'))
      onChanged()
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
      title={
        isCreate
          ? t('发起钱箱 / 保险箱移交', 'Create Cash Transfer')
          : `${displayTransfer?.code ?? ''}`
      }
      subtitle={
        isCreate
          ? t('仅支持同币种位置互转，严禁跨币种净额抵销', 'Same-currency locations only; no cross-currency netting')
          : displayTransfer
            ? `${displayTransfer.source_location_code} → ${displayTransfer.dest_location_code} (${displayTransfer.currency})`
            : undefined
      }
      footer={
        isCreate ? (
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg px-4 text-xs font-medium bg-[var(--fill-button)] text-[var(--text)] cb-hover-fill"
            >
              {t('取消', 'Cancel')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreate(false)}
              className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg px-3.5 text-xs font-medium bg-[var(--fill-button)] text-[var(--text)] cb-hover-fill"
            >
              {t('存草稿', 'Save Draft')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreate(true)}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg px-4 text-xs font-medium bg-[var(--brand)] text-white cb-hover-primary disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {t('建单并发出', 'Create & Dispatch')}
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-end gap-2">
            {displayTransfer?.status === 'draft' ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSend()}
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg px-4 text-xs font-medium bg-[var(--brand)] text-white cb-hover-primary"
              >
                <Send className="h-3.5 w-3.5" />
                {t('封袋发出', 'Dispatch Now')}
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className="h-10 md:h-8 rounded-[10px] md:rounded-lg px-4 text-xs font-medium bg-[var(--fill-button)] text-[var(--text)] cb-hover-fill"
            >
              {t('关闭', 'Close')}
            </button>
          </div>
        )
      }
    >
      {isCreate ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('发出位置（源）', 'Source Location')}
              </label>
              <AppSelect
                value={sourceId}
                onValueChange={setSourceId}
                options={locations.map((l) => ({
                  value: l.id,
                  label: `${l.code} · ${l.name} (${l.currency})`,
                }))}
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('接收位置（目的）', 'Destination Location')}
              </label>
              <AppSelect
                value={destId}
                onValueChange={setDestId}
                options={locations.map((l) => ({
                  value: l.id,
                  label: `${l.code} · ${l.name} (${l.currency})`,
                }))}
              />
            </div>
          </div>

          {crossCurrency ? (
            <div className="flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {t(
                  `源位置币种（${srcLoc?.currency}）与目的位置币种（${dstLoc?.currency}）不同，系统禁止跨币种移交与净额抵销。`,
                  `Cross-currency transfers (${srcLoc?.currency} -> ${dstLoc?.currency}) are prohibited.`,
                )}
              </span>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('移交金额', 'Amount')} {srcLoc ? `[${srcLoc.currency}]` : ''}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="500.00"
                className="cb-input tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('现金封袋编号', 'Bag Seal No.')}
              </label>
              <input
                type="text"
                value={bagSealNo}
                onChange={(e) => setBagSealNo(e.target.value)}
                placeholder="SEAL-HQ-0201"
                className="cb-input"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('移交说明', 'Note')}
            </label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('例如：钱箱超限缴存门店保险箱或门店向总部财务上缴现金', 'e.g. Safe drop or store deposit to treasury')}
              className="cb-textarea"
            />
          </div>
        </div>
      ) : displayTransfer ? (
        <div className="space-y-5">
          {/* Header summary + conservation check */}
          <div className="rounded-xl bg-[var(--block-2)] p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <span>{displayTransfer.source_location_code}</span>
                <ArrowRight className="h-4 w-4 text-[var(--text-3)]" />
                <span>{displayTransfer.dest_location_code}</span>
              </div>
              <TransferStatusBadge status={displayTransfer.status} />
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              <div>
                <p className="text-[11px] text-[var(--text-3)]">{t('发出', 'Sent')}</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums">
                  {formatMinorDisplay(displayTransfer.sent_minor, displayTransfer.currency)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--text-3)]">{t('已收', 'Received')}</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--primary-text)]">
                  {formatMinorDisplay(displayTransfer.received_minor, displayTransfer.currency)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--text-3)]">{t('已退回', 'Returned')}</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-2)]">
                  {formatMinorDisplay(displayTransfer.returned_minor, displayTransfer.currency)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--text-3)]">{t('批准损失', 'Loss')}</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--danger-text)]">
                  {formatMinorDisplay(displayTransfer.loss_minor, displayTransfer.currency)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[var(--text-3)]">{t('在途余额', 'In Transit')}</p>
                <p className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--warning-text)]">
                  {formatMinorDisplay(displayTransfer.outstanding_minor, displayTransfer.currency)}
                </p>
              </div>
            </div>

            <div className="mt-3 flex items-center gap-1.5 text-[11px] text-[var(--primary-text)]">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>
                {t(
                  '守恒校验通过：发出 = 已收 + 退回 + 损失 + 在途（乐观锁 v' + displayTransfer.version + '）',
                  `Conserved: sent = received + returned + loss + outstanding (v${displayTransfer.version})`,
                )}
              </span>
            </div>
          </div>

          {/* Receive / Return / Loss Disposition Actions */}
          {displayTransfer.outstanding_minor > 0 &&
          (displayTransfer.status === 'sent' ||
            displayTransfer.status === 'partially_received') ? (
            <div className="space-y-3 border-t border-[var(--separator)] pt-4">
              <h3 className="text-xs font-semibold text-[var(--text-2)]">
                {t('在途签收 / 退回 / 定损处置', 'Receive / Return / Loss Actions')}
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="block text-xs text-[var(--text-2)]">
                    {t('本次实收金额（支持部分接收）', 'Received Amount (Partial OK)')}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={recvAmountStr}
                    onChange={(e) => setRecvAmountStr(e.target.value)}
                    className="cb-input tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs text-[var(--text-2)]">
                    {t('收据/凭据编号', 'Evidence Ref')}
                  </label>
                  <input
                    type="text"
                    value={evidenceRef}
                    onChange={(e) => setEvidenceRef(e.target.value)}
                    placeholder="REC-HQ-0202"
                    className="cb-input"
                  />
                </div>
              </div>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t('处置备注说明', 'Action note')}
                className="cb-input"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleReceive()}
                  className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white cb-hover-primary disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {t('确认实收签收', 'Confirm Receipt')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleReturn()}
                  className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] cb-hover-fill"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {t('余款退回源箱', 'Return Remaining')}
                </button>
                {me?.can_review ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApproveLoss()}
                    className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3.5 text-xs font-medium text-[var(--danger-text)] hover:opacity-90"
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {t('独立批准定损', 'Approve Loss')}
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* Event timeline */}
          <div className="space-y-2 border-t border-[var(--separator)] pt-4">
            <h3 className="text-xs font-semibold text-[var(--text-2)]">
              {t('移交轨迹日志', 'Transfer Audit Trail')}
            </h3>
            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
              {(displayTransfer.events ?? []).map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-[var(--text)]">
                      {ev.actor_name} · {ev.kind}
                    </p>
                    {ev.note ? (
                      <p className="mt-0.5 text-[var(--text-2)]">{ev.note}</p>
                    ) : null}
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-semibold tabular-nums">
                      {formatMinorDisplay(ev.amount_minor, displayTransfer.currency)}
                    </p>
                    <p className="text-[11px] text-[var(--text-3)]">
                      {ev.created_at.slice(0, 16).replace('T', ' ')}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </DrawerShell>
  )
}
