import { useState } from 'react'
import {
  AlertCircle,
  BellRing,
  Camera,
  CheckSquare,
  Download,
  ExternalLink,
  PackageCheck,
  Printer,
  Search,
  ShieldCheck,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { BarcodeScannerModal } from '@/components/BarcodeScannerModal'
import { Drawer } from '@/components/Drawer'
import { PrintLabelsModal } from '@/components/PrintLabelsModal'
import { ParcelFlags, ParcelStatusPill } from '@/components/StatusBadge'
import { apiFetch, downloadAuthenticatedCsv } from '@/lib/api'
import {
  confirmAction,
  createDisputeTaskSafe,
  showToast,
} from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type { AuthUser, Depot, Dispute, Parcel } from '@/lib/types'

interface PendingPageProps {
  me: AuthUser
  depots: Depot[]
  activeDepotId: number
  onDepotChange: (id: number) => void
  parcels: Parcel[]
  disputes: Dispute[]
  statusFilter: string
  onStatusFilterChange: (v: string) => void
  flagFilter: string
  onFlagFilterChange: (v: string) => void
  keyword: string
  onKeywordChange: (v: string) => void
  onOpenParcel: (id: string) => void
  onChanged: () => void
}

export function PendingPage({
  me,
  depots,
  activeDepotId,
  onDepotChange,
  parcels,
  disputes,
  statusFilter,
  onStatusFilterChange,
  flagFilter,
  onFlagFilterChange,
  keyword,
  onKeywordChange,
  onOpenParcel,
  onChanged,
}: PendingPageProps) {
  const t = useT()
  const [verifyOpen, setVerifyOpen] = useState(false)
  const [verifyCode, setVerifyCode] = useState('')
  const [verifyPickCount, setVerifyPickCount] = useState('')
  const [verifyNote, setVerifyNote] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [scanOpen, setScanOpen] = useState(false)
  const [printOpen, setPrintOpen] = useState(false)
  const [witnessTarget, setWitnessTarget] = useState<Dispute | null>(null)
  const [witnessNote, setWitnessNote] = useState('')
  const [witnessBusy, setWitnessBusy] = useState(false)

  const openDisputes = disputes.filter((d) => d.status !== 'resolved')

  async function handleQuickVerify(e: React.FormEvent) {
    e.preventDefault()
    if (!verifyCode.trim()) return
    setVerifying(true)
    try {
      const res = await apiFetch<{ parcel: Parcel; picked_now: number }>(
        '/pickup/verify',
        {
          method: 'POST',
          body: JSON.stringify({
            depot_id: activeDepotId,
            code: verifyCode.trim().toUpperCase(),
            mode: 'code',
            pick_count: Number(verifyPickCount) || 0,
            signature_note: verifyNote.trim(),
          }),
        },
      )
      void showToast(
        'success',
        t(
          `核销成功：${res.parcel.parcel_no} 本次交接 ${res.picked_now} 件（状态：${res.parcel.status}）`,
          `Handed over ${res.picked_now} unit(s) of ${res.parcel.parcel_no}`,
        ),
      )
      setVerifyCode('')
      setVerifyPickCount('')
      setVerifyNote('')
      setVerifyOpen(false)
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Error')
    } finally {
      setVerifying(false)
    }
  }

  async function handleScanLookup(code: string) {
    try {
      const res = await apiFetch<{ parcel: Parcel }>(
        `/parcels/scan?code=${encodeURIComponent(code)}&depot_id=${activeDepotId}`,
      )
      onOpenParcel(res.parcel.id)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : t('未在本园区找到该运单', 'Not found in this site'))
    }
  }

  async function handleSweepRemind() {
    const ok = await confirmAction({
      title: t('执行滞留催领与照片清理', 'Run Overdue Reminders & Photo Cleanup'),
      content: t(
        '将对超过 24/72 小时未领包裹发送合并私信催领（冷藏件优先），并按站点保留期清理未冻结的过期照片。',
        'Send merged 24h/72h reminders (cold-chain prioritized) and clean expired non-frozen photos.',
      ),
    })
    if (!ok) return
    try {
      const r = await apiFetch<{ reminders_sent: number; photos_cleaned: number }>(
        '/maintenance/sweep',
        { method: 'POST' },
      )
      void showToast(
        'success',
        t(
          `已发送 ${r.reminders_sent} 位成员催领，清理 ${r.photos_cleaned} 张过期照片`,
          `Sent ${r.reminders_sent} reminder(s), cleaned ${r.photos_cleaned} photo(s)`,
        ),
      )
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Error')
    }
  }

  async function handleWitnessReturn() {
    if (!witnessTarget) return
    setWitnessBusy(true)
    try {
      const res = await apiFetch<{ parcel: Parcel }>(
        `/disputes/${witnessTarget.id}/witness-return`,
        {
          method: 'POST',
          body: JSON.stringify({
            resolution_note: witnessNote.trim() || '主管现场见证实物归还，重发新取件码',
            unfreeze_photos: false,
          }),
        },
      )
      void showToast(
        'success',
        t(
          `已见证实物归还，重发新取件码：${res.parcel.pickup_code || '已生成'}（保留全历史）`,
          'Physical return witnessed and new pickup code issued',
        ),
      )
      setWitnessTarget(null)
      setWitnessNote('')
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Error')
    } finally {
      setWitnessBusy(false)
    }
  }

  async function handleCreateDisputeTask(d: Dispute) {
    const created = await createDisputeTaskSafe({
      name: `[收发室错领追查] ${d.parcel_no}`,
      lines: [
        `站点：${d.depot_name}`,
        `包裹单号：${d.parcel_no}`,
        `申报人：${d.opened_by_name}`,
        `纠纷说明：${d.reason}`,
        '',
        '请核查监控与签收记录，追回实物后由站点主管在收发室执行「见证归还重发凭据」。',
      ],
      owner: [me.userid],
    })
    if (!created) {
      void showToast(
        'info',
        t(
          '未创建任务（独立浏览环境不支持宿主任务弹窗，或已取消）',
          'Task creation cancelled or unavailable outside host',
        ),
      )
      return
    }
    try {
      await apiFetch(`/disputes/${d.id}/task`, {
        method: 'POST',
        body: JSON.stringify({ task_id: created.taskId }),
      })
      void showToast('success', t(`已关联追查任务 #${created.taskId}`, `Linked task #${created.taskId}`))
      onChanged()
    } catch {
      // ignore
    }
  }

  const hasFilters = statusFilter !== 'pending_pickup' || flagFilter !== 'all' || keyword.trim() !== ''

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 md:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => onKeywordChange(e.target.value)}
              placeholder={t('搜包裹号 / 运单号 / 收件人 / 货架', 'Search parcel, tracking, recipient, shelf')}
              className="mr-input with-icon"
            />
          </div>
          {depots.length > 1 && (
            <AppSelect
              variant="pill"
              value={String(activeDepotId)}
              onValueChange={(v) => onDepotChange(Number(v))}
              options={depots.map((d) => ({ value: String(d.id), label: d.name }))}
            />
          )}
          <AppSelect
            variant="pill"
            value={statusFilter}
            onValueChange={onStatusFilterChange}
            options={[
              { value: 'pending_pickup', label: t('在库待领', 'In Custody') },
              { value: 'all', label: t('全部状态', 'All Status') },
              { value: 'ready', label: t('待领取', 'Ready') },
              { value: 'partial_picked', label: t('部分领取', 'Partial') },
              { value: 'unclaimed', label: t('待认领', 'Unclaimed') },
              { value: 'quarantined', label: t('异常隔离', 'Quarantined') },
              { value: 'disputed', label: t('错领纠纷', 'Disputed') },
              { value: 'picked', label: t('已领完', 'Picked') },
              { value: 'returned', label: t('已退回', 'Returned') },
            ]}
          />
          <AppSelect
            variant="pill"
            value={flagFilter}
            onValueChange={onFlagFilterChange}
            options={[
              { value: 'all', label: t('全部类型', 'All Flags') },
              { value: 'cold', label: t('冷藏件', 'Cold Chain') },
              { value: 'valuable', label: t('贵重件', 'Valuable') },
              { value: 'damaged', label: t('破损件', 'Damaged') },
              { value: 'unclaimed', label: t('仅待认领', 'Unclaimed Only') },
            ]}
          />
          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                onStatusFilterChange('pending_pickup')
                onFlagFilterChange('all')
                onKeywordChange('')
              }}
              className="text-xs font-medium text-[var(--primary-text)] hover:underline"
            >
              {t('重置', 'Reset')}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setVerifyOpen(true)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-semibold text-white mr-hover-primary whitespace-nowrap"
          >
            <PackageCheck className="size-4" />
            <span>{t('取件码核销', 'Verify Pickup')}</span>
          </button>
          <button
            type="button"
            onClick={() => setScanOpen(true)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] mr-hover-block whitespace-nowrap"
          >
            <Camera className="size-3.5" />
            <span>{t('扫码查件', 'Scan')}</span>
          </button>
          <button
            type="button"
            onClick={() => setPrintOpen(true)}
            disabled={parcels.length === 0}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] mr-hover-block disabled:opacity-40 whitespace-nowrap"
          >
            <Printer className="size-3.5" />
            <span>{t('批印标签', 'Labels')}</span>
          </button>
          <button
            type="button"
            onClick={handleSweepRemind}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] mr-hover-block whitespace-nowrap"
          >
            <BellRing className="size-3.5" />
            <span>{t('催领/清理', 'Remind')}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              void downloadAuthenticatedCsv(
                `/exports/parcels.csv?depot_id=${activeDepotId}`,
                'mailroom-parcels.csv',
              )
            }
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] mr-hover-block whitespace-nowrap"
          >
            <Download className="size-3.5" />
            <span>{t('导出', 'Export')}</span>
          </button>
        </div>
      </div>

      {/* Active Mispickup Disputes Alert Bar */}
      {openDisputes.length > 0 && (
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-[var(--danger-text)]">
            <AlertCircle className="size-4" />
            <span>
              {t(`待处理错领纠纷 (${openDisputes.length})`, `Open Mispickup Disputes (${openDisputes.length})`)}
            </span>
          </div>
          <div className="divide-y divide-[var(--separator)]">
            {openDisputes.map((d) => (
              <div
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onOpenParcel(d.parcel_id)}
                    className="font-mono font-semibold text-[var(--text)] hover:underline"
                  >
                    {d.parcel_no}
                  </button>
                  <span className="ml-2 text-[var(--text-2)]">
                    {d.depot_name} · {d.opened_by_name}: {d.reason}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCreateDisputeTask(d)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-[11px] font-medium mr-hover-fill"
                  >
                    <ExternalLink className="size-3" />
                    <span>
                      {d.task_id > 0
                        ? t(`任务 #${d.task_id}`, `Task #${d.task_id}`)
                        : t('转追查任务', 'Create Task')}
                    </span>
                  </button>
                  {(me.is_admin || me.supervisor_depot_ids.includes(d.depot_id)) && (
                    <button
                      type="button"
                      onClick={() => setWitnessTarget(d)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-[11px] font-medium text-white mr-hover-primary"
                    >
                      <ShieldCheck className="size-3.5" />
                      <span>{t('主管见证归还', 'Witness Return')}</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Desktop Table */}
      <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
        {parcels.length === 0 ? (
          <div className="py-14 text-center text-xs text-[var(--text-3)]">
            {t('当前筛选条件下暂无包裹记录', 'No parcels match the current filters')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                  <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">{t('包裹单号 / 运单', 'Parcel / Waybill')}</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">{t('收件人（部门/尾号）', 'Recipient')}</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">{t('货架', 'Shelf')}</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">{t('件数', 'Units')}</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">{t('状态与标志', 'Status & Flags')}</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">{t('入库时间', 'Arrived')}</th>
                  <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">{t('操作', 'Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)]">
                {parcels.map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => onOpenParcel(p.id)}
                    className="cursor-pointer transition-colors mr-hover-block"
                  >
                    <td className="py-3 pl-4 pr-3">
                      <div className="font-mono font-semibold text-[var(--text)]">{p.parcel_no}</div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        {p.carrier} · {p.tracking_no}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-medium text-[var(--text)]">
                        {p.recipient_name || t('待认领', 'Unclaimed')}
                      </div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        {p.recipient_dept || '—'} {p.recipient_tail ? `· 尾号${p.recipient_tail}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-3 font-mono font-semibold whitespace-nowrap">
                      {p.shelf_code || '—'}
                    </td>
                    <td className="px-3 py-3 tabular-nums whitespace-nowrap">
                      {p.picked_unit_count}/{p.unit_count}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <ParcelStatusPill status={p.status} />
                        <ParcelFlags parcel={p} />
                      </div>
                    </td>
                    <td className="px-3 py-3 tabular-nums text-[var(--text-2)] whitespace-nowrap">
                      {p.arrived_at.replace('T', ' ').slice(0, 16)}
                    </td>
                    <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onOpenParcel(p.id)
                        }}
                        className="inline-flex h-7 items-center rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] mr-hover-fill"
                      >
                        {t('详情/处置', 'Manage')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Mobile Cards (<768px) */}
      <div className="space-y-2.5 md:hidden">
        {parcels.length === 0 ? (
          <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-xs text-[var(--text-3)]">
            {t('暂无包裹记录', 'No parcels')}
          </div>
        ) : (
          parcels.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onOpenParcel(p.id)}
              className="mr-card-hover block w-full rounded-2xl bg-[var(--block)] p-3.5 text-left"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate font-mono text-xs font-semibold text-[var(--text)]">
                    {p.parcel_no}
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--text-2)]">
                    {p.carrier} {p.tracking_no_masked}
                  </div>
                </div>
                <ParcelStatusPill status={p.status} />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                <span>
                  {p.recipient_name || t('待认领', 'Unclaimed')}
                  {p.recipient_dept ? ` (${p.recipient_dept})` : ''}
                </span>
                <span className="font-mono font-semibold">{t('货架', 'Shelf')} {p.shelf_code || '—'}</span>
                <span className="tabular-nums">
                  {p.picked_unit_count}/{p.unit_count} {t('件', 'units')}
                </span>
              </div>
              <div className="mt-2">
                <ParcelFlags parcel={p} />
              </div>
            </button>
          ))
        )}
      </div>

      {/* Quick Pickup Code Verification Drawer */}
      <Drawer
        open={verifyOpen}
        onOpenChange={setVerifyOpen}
        title={t('取件码 / 代领码核销台', 'Pickup Code Verification')}
        description={t('输入 6 位取件码或代领短码完成出站交付；错码超上限将触发冷却保护', 'Enter 6-char pickup or proxy code')}
        sizeClassName="md:max-w-[460px]"
        footer={
          <>
            <button
              type="button"
              onClick={() => setVerifyOpen(false)}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium mr-hover-fill"
            >
              {t('取消', 'Cancel')}
            </button>
            <button
              type="submit"
              form="mr-verify-form"
              disabled={verifying || !verifyCode.trim()}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-semibold text-white mr-hover-primary disabled:opacity-50"
            >
              <CheckSquare className="size-3.5" />
              <span>{verifying ? t('核销中...', 'Verifying...') : t('确认核销出库', 'Confirm Handover')}</span>
            </button>
          </>
        }
      >
        <form id="mr-verify-form" className="space-y-4" onSubmit={handleQuickVerify}>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('6 位取件码或一次代领短码', '6-Char Pickup / Proxy Code')}
            </label>
            <input
              type="text"
              value={verifyCode}
              onChange={(e) => setVerifyCode(e.target.value.toUpperCase())}
              placeholder="如 K8M4P2"
              className="mr-input font-mono text-base tracking-[0.18em] uppercase"
              autoFocus
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('分件交付件数（留空或 0 表示领走全部剩余件）', 'Units to hand over (empty = all remaining)')}
            </label>
            <input
              type="number"
              min={0}
              value={verifyPickCount}
              onChange={(e) => setVerifyPickCount(e.target.value)}
              placeholder={t('例如 3 件中先领 2 件填 2', 'e.g. 2 of 3')}
              className="mr-input tabular-nums"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('签收留证备注（选填）', 'Signature / Handover Note')}
            </label>
            <input
              type="text"
              value={verifyNote}
              onChange={(e) => setVerifyNote(e.target.value)}
              placeholder={t('核对工牌/本人签收', 'Checked badge / signed')}
              className="mr-input"
            />
          </div>
        </form>
      </Drawer>

      {/* Supervisor Witness Return Drawer */}
      <Drawer
        open={Boolean(witnessTarget)}
        onOpenChange={(v) => {
          if (!v) setWitnessTarget(null)
        }}
        title={t('主管见证实物归还并重发凭据', 'Supervisor Witness Physical Return')}
        description={witnessTarget ? `${witnessTarget.parcel_no} · ${witnessTarget.reason}` : undefined}
        sizeClassName="md:max-w-[460px]"
        footer={
          <>
            <button
              type="button"
              onClick={() => setWitnessTarget(null)}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium mr-hover-fill"
            >
              {t('取消', 'Cancel')}
            </button>
            <button
              type="button"
              disabled={witnessBusy}
              onClick={handleWitnessReturn}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-semibold text-white mr-hover-primary disabled:opacity-50"
            >
              {witnessBusy ? t('处理中...', 'Saving...') : t('确认实物归还并重发新码', 'Confirm & Reissue Code')}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="rounded-xl bg-[var(--warning-soft)] p-3 text-[var(--warning-text)]">
            {t(
              '确认后将恢复对应子包裹为在库状态、轮换重发新取件码，并完整保留原错领与归还托管历史，绝不删除任何历史记录。',
              'Restores returned units to stored state, issues a fresh pickup code, and preserves full immutable custody history.',
            )}
          </div>
          <div className="space-y-1">
            <label className="font-medium text-[var(--text-2)]">
              {t('见证核对说明', 'Witness Verification Note')}
            </label>
            <textarea
              value={witnessNote}
              onChange={(e) => setWitnessNote(e.target.value)}
              placeholder={t('例如：已核对原外箱完整，由错领人当面交回并重新上架', 'Verified package intact and returned in person')}
              className="mr-textarea"
            />
          </div>
        </div>
      </Drawer>

      <BarcodeScannerModal
        open={scanOpen}
        onOpenChange={setScanOpen}
        onDetected={(code) => void handleScanLookup(code)}
        title={t('扫码查件（严守本园区隔离）', 'Scan Parcel (Site-Isolated)')}
      />

      <PrintLabelsModal
        open={printOpen}
        parcels={parcels.slice(0, 24)}
        onOpenChange={setPrintOpen}
      />
    </div>
  )
}
