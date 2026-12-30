import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  EyeOff,
  Play,
  ShieldCheck,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { RecallStatusBadge } from '@/components/Badges'
import { RightDrawer } from '@/components/RightDrawer'
import { api, downloadWithAuth } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { Lot, MeResponse, RecallCase, RecallImpact } from '@/lib/types'

interface RecallDrawerProps {
  open: boolean
  recallId: string | null // null => create mode; string => detail mode
  lots: Lot[]
  me: MeResponse | null
  onClose: () => void
  onChanged: () => void
  onSelectLot: (id: string) => void
}

export default function RecallDrawer({
  open,
  recallId,
  lots,
  me,
  onClose,
  onChanged,
  onSelectLot,
}: RecallDrawerProps) {
  const { locale, t } = useI18n()
  const isCreate = recallId === null

  // Create form state
  const [title, setTitle] = useState('')
  const [rootLotId, setRootLotId] = useState('LOT-AL-260401-08')
  const [reason, setReason] = useState('')
  const [severity, setSeverity] = useState('S2')
  const [mode, setMode] = useState('sandbox')

  // Detail state
  const [recall, setRecall] = useState<RecallCase | null>(null)
  const [impact, setImpact] = useState<RecallImpact | null>(null)
  const [masked, setMasked] = useState(false)
  const [busy, setBusy] = useState(false)

  const loadRecall = useCallback(async (id: string, useMask: boolean) => {
    try {
      const res = await api.getRecall(id)
      setRecall(res.recall)
      if (res.recall.impact) {
        const impRes = await api.getRecallImpact(id, useMask)
        setImpact(impRes.impact)
      } else {
        setImpact(null)
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }, [])

  useEffect(() => {
    if (open && recallId) {
      void loadRecall(recallId, masked)
    }
  }, [open, recallId, masked, loadRecall])

  const displayRecall = useFrozenSnapshot(recall, open && !isCreate)
  const displayImpact = useFrozenSnapshot(impact, open && !isCreate)

  const handleCreate = async () => {
    if (!title.trim() || !rootLotId.trim() || !reason.trim()) {
      await showToast('warning', locale === 'zh' ? '请填写召回标题、疑似根批次与原因' : 'Fill required recall fields')
      return
    }
    setBusy(true)
    try {
      const created = await api.createRecall({
        title: title.trim(),
        root_lot_id: rootLotId.trim(),
        reason: reason.trim(),
        severity,
        mode,
      })
      // Automatically run impact assessment in sandbox mode for instant feedback
      await api.assessRecall(created.recall.id, {})
      await showToast(
        'success',
        locale === 'zh'
          ? `已创建召回演练 ${created.recall.recall_no} 并完成影响评估`
          : `Created ${created.recall.recall_no} and assessed impact`,
      )
      setTitle('')
      setReason('')
      onChanged()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleAssess = async () => {
    if (!displayRecall) return
    setBusy(true)
    try {
      const res = await api.assessRecall(displayRecall.id, {})
      setRecall(res.recall)
      setImpact(res.impact)
      await showToast('success', locale === 'zh' ? '已完成最新影响评估与证据链刷新' : 'Impact assessment refreshed')
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleApprove = async (quarantineLots: boolean) => {
    if (!displayRecall) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '质量负责人复核审批召回' : 'Approve Recall Case',
      message: quarantineLots
        ? locale === 'zh'
          ? `确认批准召回单 ${displayRecall.recall_no}，并同步冻结隔离受影响的在库可用批次？`
          : `Approve ${displayRecall.recall_no} and quarantine open affected lots?`
        : locale === 'zh'
          ? `确认批准召回单 ${displayRecall.recall_no}（仅审批演练/方案，不冻结库存）？`
          : `Approve ${displayRecall.recall_no} without quarantining stock?`,
      confirmText: locale === 'zh' ? '确认审批' : 'Approve',
      danger: quarantineLots,
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await api.approveRecall(
        displayRecall.id,
        displayRecall.version,
        locale === 'zh' ? '质量负责人复核证据链与影响范围确认批准' : 'Approved by quality lead after evidence review',
        quarantineLots,
      )
      setRecall(res.recall)
      await showToast(
        'success',
        locale === 'zh'
          ? `召回已批准（冻结批次 ${res.quarantined_lots} 个）`
          : `Recall approved (${res.quarantined_lots} lots quarantined)`,
      )
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleCloseRecall = async () => {
    if (!displayRecall) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '关闭召回单' : 'Close Recall',
      message:
        locale === 'zh'
          ? `确认关闭召回单 ${displayRecall.recall_no}？关闭后记录将只读归档。`
          : `Close recall ${displayRecall.recall_no}?`,
      confirmText: locale === 'zh' ? '确认关闭' : 'Close',
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await api.closeRecall(
        displayRecall.id,
        locale === 'zh' ? '演练/处置复盘完成，按程序关闭归档' : 'Closed after verification',
      )
      setRecall(res.recall)
      await showToast('success', locale === 'zh' ? '召回单已关闭' : 'Recall closed')
      onChanged()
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
      title={
        isCreate
          ? locale === 'zh'
            ? '新建召回演练 / 评估草稿'
            : 'New Recall Drill'
          : displayRecall?.recall_no || t.common.loading
      }
      subtitle={isCreate ? undefined : displayRecall?.title}
      widthClass="md:w-[700px]"
      footer={
        isCreate ? (
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreate()}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white disabled:opacity-60"
            >
              {busy ? t.common.submitting : locale === 'zh' ? '创建并执行评估' : 'Create & Assess'}
            </button>
          </div>
        ) : displayRecall ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void downloadWithAuth(
                    `/exports/recall/${displayRecall.id}${masked ? '?masked=1' : ''}`,
                    `${displayRecall.recall_no}-impact.csv`,
                  )
                }
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{locale === 'zh' ? '导出证据清单' : 'Export CSV'}</span>
              </button>
              {displayRecall.status !== 'closed' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleAssess()}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{locale === 'zh' ? '重算影响' : 'Re-assess'}</span>
                </button>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              {me?.permissions.can_approve_recall && displayRecall.status === 'assessed' ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApprove(false)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>{locale === 'zh' ? '复核批准' : 'Approve'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApprove(true)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger)] px-3 text-xs font-medium text-white"
                  >
                    <span>{locale === 'zh' ? '批准并冻结在库批' : 'Approve & Quarantine'}</span>
                  </button>
                </>
              ) : null}
              {me?.permissions.can_approve_recall && displayRecall.status !== 'closed' && displayRecall.status !== 'draft' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCloseRecall()}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{locale === 'zh' ? '关闭' : 'Close'}</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null
      }
    >
      {isCreate ? (
        <div className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '召回主题 *' : 'Recall Title *'}
            </label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={locale === 'zh' ? '如：6061 支架阳极氧化偏薄召回演练' : 'Recall drill title'}
              className="trace-input"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '疑似问题根批次 *' : 'Root Suspect Lot *'}
              </label>
              <AppSelect
                value={rootLotId}
                onValueChange={setRootLotId}
                options={lots.map((l) => ({ value: l.lot_no, label: `${l.lot_no} (${l.item_name})` }))}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '演练模式' : 'Mode'}
              </label>
              <AppSelect
                value={mode}
                onValueChange={setMode}
                options={[
                  { value: 'sandbox', label: locale === 'zh' ? '沙盒演练（推荐）' : 'Sandbox Drill' },
                  { value: 'formal', label: locale === 'zh' ? '正式召回提案' : 'Formal Proposal' },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '风险等级' : 'Severity'}
              </label>
              <AppSelect
                value={severity}
                onValueChange={setSeverity}
                options={[
                  { value: 'S1', label: 'S1 (紧急)' },
                  { value: 'S2', label: 'S2 (重大)' },
                  { value: 'S3', label: 'S3 (一般)' },
                ]}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '触发原因与特征条件 *' : 'Trigger Reason *'}
            </label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={locale === 'zh' ? '说明触发质量事件、疑似批次范围及演练目标' : 'Describe quality defect or drill trigger'}
              className="trace-textarea"
            />
          </div>
        </div>
      ) : displayRecall ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <RecallStatusBadge status={displayRecall.status} />
              <span className="rounded bg-[var(--fill)] px-2 py-0.5 text-xs text-[var(--text-2)]">
                {displayRecall.mode === 'formal' ? (locale === 'zh' ? '正式召回' : 'Formal') : locale === 'zh' ? '沙盒演练' : 'Sandbox'}
              </span>
              <span className="text-xs text-[var(--text-3)]">as_of: {displayRecall.as_of.slice(0, 19).replace('T', ' ')}</span>
            </div>
            <button
              type="button"
              onClick={() => setMasked((m) => !m)}
              className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium ${
                masked
                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                  : 'bg-[var(--fill)] text-[var(--text-2)]'
              }`}
            >
              <EyeOff className="h-3.5 w-3.5" />
              <span>{t.common.maskedMode}</span>
            </button>
          </div>

          {/* Impact KPI Grid */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-center tabular-nums">
            <div className="rounded-xl bg-[var(--fill-subtle)] py-2.5 px-2">
              <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '已出货台数' : 'Shipped'}</div>
              <div className="text-lg font-semibold text-[var(--danger-text)]">{displayRecall.affected_shipped_qty}</div>
            </div>
            <div className="rounded-xl bg-[var(--fill-subtle)] py-2.5 px-2">
              <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '涉及客户' : 'Customers'}</div>
              <div className="text-lg font-semibold text-[var(--text)]">{displayRecall.affected_customers_count}</div>
            </div>
            <div className="rounded-xl bg-[var(--fill-subtle)] py-2.5 px-2">
              <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '成品在库' : 'FG Stock'}</div>
              <div className="text-lg font-semibold text-[var(--text)]">{displayRecall.affected_fg_qty}</div>
            </div>
            <div className="rounded-xl bg-[var(--fill-subtle)] py-2.5 px-2">
              <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '关联批次' : 'Lots'}</div>
              <div className="text-lg font-semibold text-[var(--text)]">{displayRecall.affected_lots_count}</div>
            </div>
          </div>

          {displayRecall.incomplete_warnings.length > 0 ? (
            <div className="rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
              <div className="flex items-center gap-1 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>{locale === 'zh' ? '谱系不完整/冲突提示' : 'Incomplete / Conflict Warnings'}</span>
              </div>
              {displayRecall.incomplete_warnings.map((w, idx) => (
                <div key={idx} className="mt-1">
                  [{w.lot_no || w.code}] {w.message}
                </div>
              ))}
            </div>
          ) : null}

          {/* Evidence Chain (clickable back to every lot) */}
          {displayImpact && displayImpact.evidence_chain.length > 0 ? (
            <div className="border-t border-[var(--separator)] pt-3">
              <div className="mb-2 text-xs font-semibold text-[var(--text-2)]">
                {locale === 'zh'
                  ? `逐条影响证据链（${displayImpact.evidence_chain.length} 条，可直溯批次）`
                  : `Evidence Chain (${displayImpact.evidence_chain.length} items)`}
              </div>
              <div className="space-y-2">
                {displayImpact.evidence_chain.map((ev, idx) => (
                  <div
                    key={idx}
                    onClick={() => {
                      onClose()
                      onSelectLot(ev.lot_id)
                    }}
                    className="cursor-pointer rounded-xl bg-[var(--fill-subtle)] p-3 text-xs transition-colors hover:bg-[var(--fill)]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-[var(--info-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--info-text)]">
                          {ev.evidence_type}
                        </span>
                        <span className="font-semibold text-[var(--text)]">{ev.ref_no}</span>
                        {ev.sales_order_no ? <span className="text-[var(--text-2)]">{ev.sales_order_no}</span> : null}
                        {ev.customer_name ? <span className="font-medium text-[var(--text)]">{ev.customer_name}</span> : null}
                      </div>
                      <span className="font-semibold tabular-nums text-[var(--danger-text)]">
                        {ev.qty} {ev.uom}
                      </span>
                    </div>
                    <div className="mt-1 text-[var(--text-2)]">{ev.summary}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--text-3)]">
                      <span>{ev.path_lot_nos.join(' → ')}</span>
                      {ev.serial_range ? <span className="font-mono">{ev.serial_range}</span> : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Notice Draft */}
          {displayRecall.notice_draft ? (
            <div className="border-t border-[var(--separator)] pt-3">
              <div className="mb-1.5 text-xs font-semibold text-[var(--text-2)]">
                {locale === 'zh' ? '客户通知草稿（仅草稿，不自动发送）' : 'Customer Notification Draft (Review Only)'}
              </div>
              <pre className="whitespace-pre-wrap rounded-xl bg-[var(--fill-subtle)] p-3 font-sans text-xs leading-relaxed text-[var(--text-2)]">
                {displayRecall.notice_draft}
              </pre>
            </div>
          ) : null}
        </div>
      ) : null}
    </RightDrawer>
  )
}
