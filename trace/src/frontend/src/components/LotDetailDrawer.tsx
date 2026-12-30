import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpLeft,
  CheckCircle2,
  Download,
  Lock,
  Paperclip,
  Scissors,
  Unlock,
} from 'lucide-react'
import {
  DataQualityBadge,
  LotStatusBadge,
  LotTypeBadge,
} from '@/components/Badges'
import { RightDrawer } from '@/components/RightDrawer'
import { api, downloadWithAuth } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { LotDetailResponse, MeResponse } from '@/lib/types'

interface LotDetailDrawerProps {
  lotId: string | null
  me: MeResponse | null
  onClose: () => void
  onChanged: () => void
  onTraceLot: (lotNo: string, direction: 'downstream' | 'upstream') => void
}

export default function LotDetailDrawer({
  lotId,
  me,
  onClose,
  onChanged,
  onTraceLot,
}: LotDetailDrawerProps) {
  const { locale, t } = useI18n()
  const open = lotId !== null
  const [detail, setDetail] = useState<LotDetailResponse | null>(null)
  const [loading, setLoading] = useState(false)

  // Split inline form
  const [splitOpen, setSplitOpen] = useState(false)
  const [splitQty, setSplitQty] = useState('')
  const [childLotNo, setChildLotNo] = useState('')
  const [splitReason, setSplitReason] = useState('')
  const [busy, setBusy] = useState(false)

  const loadDetail = useCallback(async (id: string) => {
    setLoading(true)
    try {
      const res = await api.getLot(id)
      setDetail(res)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (lotId) {
      setSplitOpen(false)
      setSplitQty('')
      setChildLotNo('')
      setSplitReason('')
      void loadDetail(lotId)
    }
  }, [lotId, loadDetail])

  // Freeze display snapshot during exit transition (UI_GUIDELINES §4.3)
  const display = useFrozenSnapshot(detail, open)
  const lot = display?.lot

  const handleSplit = async () => {
    if (!lot || Number(splitQty) <= 0) {
      await showToast('warning', locale === 'zh' ? '请输入大于 0 的拆分数量' : 'Enter split quantity > 0')
      return
    }
    setBusy(true)
    try {
      const res = await api.splitLot(
        lot.id,
        {
          version: lot.version,
          child_lot_no: childLotNo.trim() || undefined,
          split_qty: Number(splitQty),
          reason: splitReason.trim() || undefined,
        },
        `split-${lot.id}-${Date.now()}`,
      )
      await showToast(
        'success',
        locale === 'zh'
          ? `拆批成功：生成 ${res.child_lot.lot_no}，父批结存 ${res.parent_lot.closing_qty} ${lot.uom}`
          : `Split created ${res.child_lot.lot_no}; parent balance ${res.parent_lot.closing_qty} ${lot.uom}`,
      )
      setSplitOpen(false)
      setSplitQty('')
      setChildLotNo('')
      await loadDetail(lot.id)
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleQuarantine = async () => {
    if (!lot) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '隔离冻结批次' : 'Quarantine Lot',
      message:
        locale === 'zh'
          ? `确认将批次 ${lot.lot_no}（结存 ${lot.closing_qty} ${lot.uom}）标记为已隔离？隔离后该批次将禁止继续投入生产、拆批或出货。`
          : `Quarantine lot ${lot.lot_no} (balance ${lot.closing_qty} ${lot.uom})? It will be blocked from consumption, splitting, or shipment.`,
      confirmText: locale === 'zh' ? '确认隔离' : 'Quarantine',
      danger: true,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.quarantineLot(
        lot.id,
        lot.version,
        locale === 'zh' ? '质量复核触发临时冻结隔离' : 'Quarantined pending quality review',
      )
      await showToast('success', locale === 'zh' ? '批次已隔离' : 'Lot quarantined')
      await loadDetail(lot.id)
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleRelease = async () => {
    if (!lot) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '放行隔离批次' : 'Release Quarantined Lot',
      message:
        locale === 'zh'
          ? `确认解除批次 ${lot.lot_no} 的隔离状态并允许恢复流转？`
          : `Release lot ${lot.lot_no} from quarantine?`,
      confirmText: locale === 'zh' ? '确认放行' : 'Release',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.releaseLot(
        lot.id,
        lot.version,
        locale === 'zh' ? '质量复检合格解除隔离放行' : 'Released after quality verification',
      )
      await showToast('success', locale === 'zh' ? '批次已放行' : 'Lot released')
      await loadDetail(lot.id)
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleUploadFile = async (file: File) => {
    if (!lot) return
    setBusy(true)
    try {
      await api.uploadLotAttachment(lot.id, file)
      await showToast('success', locale === 'zh' ? '凭证附件已上传' : 'Attachment uploaded')
      await loadDetail(lot.id)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={lot ? lot.lot_no : t.common.loading}
      subtitle={lot ? `${lot.item_name} (${lot.item_code}) · ${lot.factory_name}` : undefined}
      widthClass="md:w-[680px]"
      footer={
        lot ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onTraceLot(lot.lot_no, 'downstream')
                }}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
              >
                <ArrowDownRight className="h-3.5 w-3.5" />
                <span>{t.common.traceForward}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onTraceLot(lot.lot_no, 'upstream')
                }}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
              >
                <ArrowUpLeft className="h-3.5 w-3.5" />
                <span>{t.common.traceBackward}</span>
              </button>
            </div>
            <div className="flex items-center gap-2">
              {lot.closing_qty > 0 && lot.status !== 'quarantined' && lot.status !== 'scrapped' ? (
                <button
                  type="button"
                  onClick={() => setSplitOpen((v) => !v)}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                >
                  <Scissors className="h-3.5 w-3.5" />
                  <span>{locale === 'zh' ? '拆批' : 'Split'}</span>
                </button>
              ) : null}
              {me?.permissions.can_approve_recall && lot.status !== 'quarantined' && lot.status !== 'scrapped' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleQuarantine()}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>{locale === 'zh' ? '隔离冻结' : 'Quarantine'}</span>
                </button>
              ) : null}
              {me?.permissions.can_approve_recall && lot.status === 'quarantined' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRelease()}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                >
                  <Unlock className="h-3.5 w-3.5" />
                  <span>{locale === 'zh' ? '解除放行' : 'Release'}</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null
      }
    >
      {loading && !lot ? (
        <div className="py-12 text-center text-sm text-[var(--text-3)]">{t.common.loading}</div>
      ) : lot ? (
        <div className="space-y-5">
          {/* Status & Warning Row */}
          <div className="flex flex-wrap items-center gap-2">
            <LotTypeBadge lotType={lot.lot_type} />
            <LotStatusBadge status={lot.status} />
            <DataQualityBadge quality={lot.data_quality} />
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
              {lot.conserved ? (
                <CheckCircle2 className="h-3 w-3 text-[var(--primary-text)]" />
              ) : (
                <AlertTriangle className="h-3 w-3 text-[var(--danger-text)]" />
              )}
              <span>{locale === 'zh' ? '数量守恒通过' : 'Balance Conserved'}</span>
            </span>
          </div>

          {lot.incomplete_reason ? (
            <div className="rounded-xl bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs text-[var(--warning-text)]">
              {lot.incomplete_reason}
            </div>
          ) : null}
          {lot.quarantine_reason ? (
            <div className="rounded-xl bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs text-[var(--danger-text)]">
              {locale === 'zh' ? '隔离原因：' : 'Quarantine: '}
              {lot.quarantine_reason}
            </div>
          ) : null}

          {/* Inline Split Lot Section (single drawer surface, no nested card) */}
          {splitOpen ? (
            <div className="space-y-3 rounded-xl bg-[var(--fill-subtle)] p-3.5">
              <div className="text-xs font-semibold text-[var(--text)]">
                {locale === 'zh'
                  ? `从 ${lot.lot_no} 拆出子批次（可用结存 ${lot.closing_qty} ${lot.uom}）`
                  : `Split from ${lot.lot_no} (Available ${lot.closing_qty} ${lot.uom})`}
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  type="number"
                  step="any"
                  value={splitQty}
                  onChange={(e) => setSplitQty(e.target.value)}
                  placeholder={`${locale === 'zh' ? '拆分数量' : 'Split qty'} (≤ ${lot.closing_qty})`}
                  className="trace-input"
                />
                <input
                  type="text"
                  value={childLotNo}
                  onChange={(e) => setChildLotNo(e.target.value)}
                  placeholder={locale === 'zh' ? '子批次号（留空自动生成）' : 'Child lot no (auto)'}
                  className="trace-input"
                />
              </div>
              <input
                type="text"
                value={splitReason}
                onChange={(e) => setSplitReason(e.target.value)}
                placeholder={locale === 'zh' ? '拆批原因（如余料分装/委外发料）' : 'Reason'}
                className="trace-input"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSplitOpen(false)}
                  className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs text-[var(--text)]"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSplit()}
                  className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                >
                  {locale === 'zh' ? '确认拆批' : 'Confirm Split'}
                </button>
              </div>
            </div>
          ) : null}

          {/* Quantity Conservation Ledger Breakdown */}
          <div>
            <div className="mb-2 text-xs font-semibold text-[var(--text-2)]">
              {locale === 'zh' ? `数量守恒台账（单位：${lot.uom}，精度 ${lot.precision} 位）` : `Conservation Ledger (${lot.uom})`}
            </div>
            <div className="grid grid-cols-4 gap-2 text-center tabular-nums">
              {[
                { label: locale === 'zh' ? '期初' : 'Open', val: lot.opening_qty },
                { label: locale === 'zh' ? '来料' : 'Recv', val: lot.received_qty },
                { label: locale === 'zh' ? '产出' : 'Prod', val: lot.produced_qty },
                { label: locale === 'zh' ? '退回' : 'Ret', val: lot.returned_qty },
                { label: locale === 'zh' ? '消耗' : 'Cons', val: lot.consumed_qty },
                { label: locale === 'zh' ? '出货' : 'Ship', val: lot.shipped_qty },
                { label: locale === 'zh' ? '报废' : 'Scrap', val: lot.scrapped_qty },
                { label: locale === 'zh' ? '结存' : 'Close', val: lot.closing_qty, accent: true },
              ].map((cell) => (
                <div key={cell.label} className="rounded-xl bg-[var(--fill-subtle)] py-2 px-1">
                  <div className="text-[11px] text-[var(--text-3)]">{cell.label}</div>
                  <div className={`text-sm font-semibold ${cell.accent ? 'text-[var(--primary-text)]' : 'text-[var(--text)]'}`}>
                    {cell.val}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Core Attributes */}
          <div className="grid grid-cols-2 gap-y-2 gap-x-4 border-t border-[var(--separator)] pt-4 text-xs">
            <div>
              <span className="text-[var(--text-3)]">{locale === 'zh' ? '供应商/车间：' : 'Supplier: '}</span>
              <span className="text-[var(--text)]">{lot.supplier_name || '—'}</span>
            </div>
            <div>
              <span className="text-[var(--text-3)]">{locale === 'zh' ? '制造日期：' : 'Mfg Date: '}</span>
              <span className="tabular-nums text-[var(--text)]">{lot.mfg_date || '—'}</span>
            </div>
            <div>
              <span className="text-[var(--text-3)]">{locale === 'zh' ? '来源系统：' : 'Source: '}</span>
              <span className="text-[var(--text)]">
                {lot.source_system} {lot.external_id ? `/ ${lot.external_id} (v${lot.source_version})` : ''}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-3)]">{locale === 'zh' ? '序列号数：' : 'Serials: '}</span>
              <span className="tabular-nums text-[var(--text)]">
                {display?.serials.length ?? 0}
                {(lot.missing_serials ?? 0) > 0 ? ` (${lot.missing_serials} 待核)` : ''}
              </span>
            </div>
          </div>

          {/* Attachments with magic-byte upload */}
          <div className="border-t border-[var(--separator)] pt-4">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-2)]">
                <Paperclip className="h-3.5 w-3.5" />
                <span>{locale === 'zh' ? '追溯凭证附件（魔数校验，≤20MB）' : 'Evidence Attachments (≤20MB)'}</span>
              </div>
              <label className="inline-flex h-7 cursor-pointer items-center rounded-md bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]">
                <span>{locale === 'zh' ? '上传凭证' : 'Upload'}</span>
                <input
                  type="file"
                  className="hidden"
                  accept=".jpg,.jpeg,.png,.webp,.pdf,.csv,.txt,.xlsx,.docx"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void handleUploadFile(f)
                    e.target.value = ''
                  }}
                />
              </label>
            </div>
            {display && display.attachments.length > 0 ? (
              <div className="space-y-1.5">
                {display.attachments.map((att) => (
                  <div key={att.id} className="flex items-center justify-between rounded-lg bg-[var(--fill-subtle)] px-3 py-2 text-xs">
                    <div className="min-w-0 truncate">
                      <span className="font-medium text-[var(--text)]">{att.file_name}</span>
                      <span className="ml-2 text-[var(--text-3)]">{(att.size_bytes / 1024).toFixed(1)} KB</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void downloadWithAuth(`/attachments/${att.id}`, att.file_name)}
                      className="inline-flex items-center gap-1 text-[var(--primary-text)]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{locale === 'zh' ? '下载' : 'Download'}</span>
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-[var(--text-3)]">{locale === 'zh' ? '暂无附件' : 'No attachments'}</div>
            )}
          </div>

          {/* Immutable Audit Ledger Events */}
          <div className="border-t border-[var(--separator)] pt-4">
            <div className="mb-2 text-xs font-semibold text-[var(--text-2)]">
              {locale === 'zh' ? `不可变事件账（${display?.events.length ?? 0} 条）` : `Immutable Ledger Events (${display?.events.length ?? 0})`}
            </div>
            <div className="space-y-2">
              {display?.events.map((ev) => (
                <div key={ev.id} className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-medium text-[var(--text)]">
                      {ev.event_type}
                      {ev.qty_delta !== 0 ? (
                        <span className={`ml-2 tabular-nums ${ev.qty_delta > 0 ? 'text-[var(--primary-text)]' : 'text-[var(--info-text)]'}`}>
                          {ev.qty_delta > 0 ? `+${ev.qty_delta}` : ev.qty_delta} {ev.uom}
                        </span>
                      ) : null}
                    </span>
                    <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                      {ev.actor_name} · {ev.occurred_at.slice(0, 19).replace('T', ' ')}
                    </span>
                  </div>
                  {ev.reason ? <div className="mt-0.5 text-[var(--text-2)]">{ev.reason}</div> : null}
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </RightDrawer>
  )
}
