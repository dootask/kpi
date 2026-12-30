import { useEffect, useState } from 'react'
import { Download, Plus, Send, Truck } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { OutboundStatusPill } from '@/components/StatusBadge'
import { apiFetch, downloadAuthenticatedCsv } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type {
  AuthUser,
  CostAllocationRow,
  DepartmentLite,
  Depot,
  OutboundShipment,
} from '@/lib/types'

interface OutboundPageProps {
  me: AuthUser
  depots: Depot[]
  activeDepotId: number
  departments: DepartmentLite[]
  shipments: OutboundShipment[]
  allocations: CostAllocationRow[]
  focusOutboundId?: string | null
  onFocusOutboundConsumed?: () => void
  onChanged: () => void
}

export function OutboundPage({
  me,
  depots,
  activeDepotId,
  departments,
  shipments,
  allocations,
  focusOutboundId,
  onFocusOutboundConsumed,
  onChanged,
}: OutboundPageProps) {
  const t = useT()
  const [createOpen, setCreateOpen] = useState(false)
  const [depotId, setDepotId] = useState(String(activeDepotId || 1))
  const [deptName, setDeptName] = useState('')
  const [costCenter, setCostCenter] = useState('')
  const [recipientName, setRecipientName] = useState('')
  const [phoneTail, setPhoneTail] = useState('')
  const [destination, setDestination] = useState('')
  const [carrier, setCarrier] = useState('顺丰速运')
  const [weightKg, setWeightKg] = useState('0.5')
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const [editTarget, setEditTarget] = useState<OutboundShipment | null>(null)
  const frozenEdit = useFrozenSnapshot(editTarget, Boolean(editTarget))
  const [detailTarget, setDetailTarget] = useState<OutboundShipment | null>(null)
  const frozenDetail = useFrozenSnapshot(detailTarget, Boolean(detailTarget))
  const [advStatus, setAdvStatus] = useState('handed_to_carrier')
  const [advCarrier, setAdvCarrier] = useState('')
  const [advTracking, setAdvTracking] = useState('')
  const [advFeeYuan, setAdvFeeYuan] = useState('')
  const [advWeight, setAdvWeight] = useState('')

  useEffect(() => {
    if (!focusOutboundId) return
    const matched = shipments.find((s) => s.id === focusOutboundId)
    if (matched) {
      setDetailTarget(matched)
    }
    onFocusOutboundConsumed?.()
  }, [focusOutboundId, shipments, onFocusOutboundConsumed])

  useEffect(() => {
    if (!detailTarget) return
    const fresh = shipments.find((s) => s.id === detailTarget.id)
    if (fresh) {
      setDetailTarget(fresh)
    }
  }, [shipments, detailTarget])

  const canFinance = me.is_admin || me.is_finance || me.is_supervisor

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    if (!recipientName.trim() || !destination.trim()) {
      void showToast('warning', t('请填写收件方与目的地', 'Recipient and destination required'))
      return
    }
    setSubmitting(true)
    try {
      await apiFetch('/outbound', {
        method: 'POST',
        body: JSON.stringify({
          depot_id: Number(depotId) || activeDepotId || 1,
          department_name: deptName.trim(),
          cost_center: costCenter.trim(),
          recipient_name: recipientName.trim(),
          recipient_phone_tail: phoneTail.trim(),
          destination: destination.trim(),
          carrier,
          weight_kg: Number(weightKg) || 0.5,
          notes: notes.trim(),
        }),
      })
      void showToast('success', t('寄件申请已提交至收发室', 'Shipping request submitted'))
      setCreateOpen(false)
      setRecipientName('')
      setPhoneTail('')
      setDestination('')
      setNotes('')
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Error')
    } finally {
      setSubmitting(false)
    }
  }

  function openAdvance(o: OutboundShipment) {
    setEditTarget(o)
    setAdvStatus(
      o.status === 'requested'
        ? 'received_at_desk'
        : o.status === 'received_at_desk'
          ? 'handed_to_carrier'
          : 'completed',
    )
    setAdvCarrier(o.carrier || '顺丰速运')
    setAdvTracking(o.tracking_no || '')
    setAdvFeeYuan(o.fee_cents > 0 ? (o.fee_cents / 100).toFixed(2) : '')
    setAdvWeight(o.weight_kg > 0 ? String(o.weight_kg) : '0.5')
  }

  async function handleAdvance(e: React.FormEvent) {
    e.preventDefault()
    if (!editTarget) return
    setSubmitting(true)
    try {
      const feeCents = advFeeYuan.trim() !== '' ? Math.round(Number(advFeeYuan) * 100) : -1
      await apiFetch(`/outbound/${editTarget.id}/advance`, {
        method: 'POST',
        body: JSON.stringify({
          status: advStatus,
          carrier: advCarrier.trim(),
          tracking_no: advTracking.trim(),
          weight_kg: Number(advWeight) || 0,
          fee_cents: Number.isFinite(feeCents) ? feeCents : -1,
        }),
      })
      void showToast('success', t('寄件状态与运单费用已更新', 'Shipment updated'))
      setEditTarget(null)
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Error')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleCancel(o: OutboundShipment) {
    const ok = await confirmAction({
      title: t('取消寄件申请', 'Cancel Shipping Request'),
      content: t(`确认取消寄件单 ${o.shipment_no} 吗？`, `Cancel shipment ${o.shipment_no}?`),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await apiFetch(`/outbound/${o.id}/advance`, {
        method: 'POST',
        body: JSON.stringify({ status: 'cancelled' }),
      })
      void showToast('success', t('已取消寄件申请', 'Shipment cancelled'))
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Error')
    }
  }

  const activeEdit = editTarget ?? frozenEdit
  const activeDetail = detailTarget ?? frozenDetail

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold text-[var(--text)]">
            {t('寄件申请与部门费用分摊', 'Outbound Shipping & Cost Allocation')}
          </h2>
          <p className="text-xs text-[var(--text-3)]">
            {t(
              '寄件申请 → 前台收件 → 交承运商 → 运单与费用回填，自动按部门/成本中心汇总分摊',
              'Request -> Desk Receive -> Carrier Handover -> Waybill & Fee Writeback by Department',
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canFinance && (
            <button
              type="button"
              onClick={() =>
                void downloadAuthenticatedCsv(
                  '/exports/outbound.csv',
                  'mailroom-outbound-billing.csv',
                )
              }
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] mr-hover-block"
            >
              <Download className="size-3.5" />
              <span>{t('导出寄件账单', 'Export Billing')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setDepotId(String(activeDepotId || depots[0]?.id || 1))
              setCreateOpen(true)
            }}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-semibold text-white mr-hover-primary"
          >
            <Plus className="size-4" />
            <span>{t('发起寄件申请', 'New Shipment')}</span>
          </button>
        </div>
      </div>

      {/* Department Cost Allocation Cards for Finance / Supervisors / Admins */}
      {canFinance && allocations.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {allocations.map((a, idx) => (
            <div key={`${a.department_name}-${idx}`} className="rounded-2xl bg-[var(--block)] p-4">
              <div className="truncate text-xs font-medium text-[var(--text-2)]">
                {a.department_name || t('未分配部门', 'Unassigned')}
                {a.cost_center ? ` · ${a.cost_center}` : ''}
              </div>
              <div className="mt-1.5 text-xl font-bold tabular-nums text-[var(--text)]">
                ¥{(a.total_fee_cents / 100).toFixed(2)}
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                {t(`${a.shipment_count} 票 · 共 ${a.total_weight_kg.toFixed(1)} kg`, `${a.shipment_count} shipments · ${a.total_weight_kg.toFixed(1)} kg`)}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Desktop Table */}
      <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
        {shipments.length === 0 ? (
          <div className="py-14 text-center text-xs text-[var(--text-3)]">
            {t('暂无寄件记录', 'No outbound shipments')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                  <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">{t('寄件单号', 'Shipment #')}</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">{t('寄件人 / 部门', 'Sender / Dept')}</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">{t('收件方与目的地', 'Destination')}</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">{t('承运商 / 运单号', 'Carrier / Tracking')}</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">{t('费用', 'Fee')}</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">{t('状态', 'Status')}</th>
                  <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">{t('操作', 'Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)]">
                {shipments.map((o) => (
                  <tr key={o.id} className="transition-colors mr-hover-block">
                    <td className="py-3 pl-4 pr-3">
                      <button
                        type="button"
                        onClick={() => setDetailTarget(o)}
                        className="font-mono font-semibold text-[var(--text)] hover:text-[var(--primary-text)] text-left"
                      >
                        {o.shipment_no}
                      </button>
                      <div className="text-[11px] text-[var(--text-3)]">{o.depot_name}</div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-medium">{o.sender_name}</div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        {o.department_name} {o.cost_center ? `· ${o.cost_center}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-medium">{o.recipient_name}</div>
                      <div className="max-w-[200px] truncate text-[11px] text-[var(--text-3)]">
                        {o.destination}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div>{o.carrier || '—'}</div>
                      <div className="font-mono text-[11px] text-[var(--text-3)]">
                        {o.tracking_no || t('待回填', 'Pending')}
                      </div>
                    </td>
                    <td className="px-3 py-3 font-semibold tabular-nums whitespace-nowrap">
                      {o.fee_cents > 0 ? `¥${(o.fee_cents / 100).toFixed(2)}` : '—'}
                    </td>
                    <td className="px-3 py-3">
                      <OutboundStatusPill status={o.status} />
                    </td>
                    <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {(me.is_staff || me.is_finance) &&
                          o.status !== 'completed' &&
                          o.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => openAdvance(o)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                            >
                              <Truck className="size-3.5" />
                              <span>{t('流转/回填', 'Update')}</span>
                            </button>
                          )}
                        {(o.status === 'requested' || o.status === 'received_at_desk') &&
                          (o.sender_userid === me.userid || me.is_staff) && (
                            <button
                              type="button"
                              onClick={() => void handleCancel(o)}
                              className="inline-flex h-7 items-center rounded-lg bg-[var(--fill)] px-2 text-xs text-[var(--text-2)] mr-hover-fill"
                            >
                              {t('取消', 'Cancel')}
                            </button>
                          )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Mobile Cards */}
      <div className="space-y-2.5 md:hidden">
        {shipments.map((o) => (
          <div key={o.id} className="rounded-2xl bg-[var(--block)] p-3.5 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <button
                  type="button"
                  onClick={() => setDetailTarget(o)}
                  className="font-mono font-semibold text-[var(--text)] hover:text-[var(--primary-text)] text-left"
                >
                  {o.shipment_no}
                </button>
                <div className="mt-0.5 text-[var(--text-2)]">
                  {o.recipient_name} · {o.destination}
                </div>
              </div>
              <OutboundStatusPill status={o.status} />
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[var(--text-3)]">
              <span>
                {o.department_name} · {o.carrier} {o.tracking_no || ''}
              </span>
              <span className="font-semibold text-[var(--text)] tabular-nums">
                {o.fee_cents > 0 ? `¥${(o.fee_cents / 100).toFixed(2)}` : '—'}
              </span>
            </div>
            {(me.is_staff || me.is_finance) &&
              o.status !== 'completed' &&
              o.status !== 'cancelled' && (
                <div className="mt-2.5 flex justify-end">
                  <button
                    type="button"
                    onClick={() => openAdvance(o)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                  >
                    <Truck className="size-3.5" />
                    <span>{t('流转/回填运单与费用', 'Update / Writeback')}</span>
                  </button>
                </div>
              )}
          </div>
        ))}
      </div>

      {/* Create Outbound Request Drawer */}
      <Drawer
        open={createOpen}
        onOpenChange={setCreateOpen}
        title={t('发起寄件申请', 'New Outbound Shipping Request')}
        description={t('提交后将物品交至站点前台，前台交承运商后自动回填运单号与费用', 'Drop item at site desk after submitting')}
        sizeClassName="md:max-w-[520px]"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium mr-hover-fill"
            >
              {t('取消', 'Cancel')}
            </button>
            <button
              type="submit"
              form="mr-outbound-create"
              disabled={submitting}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-semibold text-white mr-hover-primary disabled:opacity-50"
            >
              <Send className="size-3.5" />
              <span>{t('提交寄件申请', 'Submit Request')}</span>
            </button>
          </>
        }
      >
        <form id="mr-outbound-create" className="space-y-3.5" onSubmit={handleCreate}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">{t('交寄站点', 'Site')}</label>
              <AppSelect
                value={depotId}
                onValueChange={setDepotId}
                options={depots.map((d) => ({ value: String(d.id), label: d.name }))}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">{t('费用归属部门', 'Billing Department')}</label>
              {departments.length > 0 ? (
                <AppSelect
                  value={deptName}
                  onValueChange={setDeptName}
                  placeholder={t('选择部门', 'Select department')}
                  options={departments.map((d) => ({ value: d.name, label: d.name }))}
                />
              ) : (
                <input
                  type="text"
                  value={deptName}
                  onChange={(e) => setDeptName(e.target.value)}
                  placeholder={t('如 产品研发部', 'e.g. Engineering')}
                  className="mr-input"
                />
              )}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">{t('收件人 / 单位', 'Recipient')}</label>
              <input
                type="text"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                placeholder={t('收件方名称', 'Recipient name')}
                className="mr-input"
                required
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">{t('收件方电话尾号', 'Phone Tail')}</label>
              <input
                type="text"
                maxLength={4}
                value={phoneTail}
                onChange={(e) => setPhoneTail(e.target.value)}
                placeholder="4位尾号"
                className="mr-input tabular-nums"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">{t('目的地地址', 'Destination')}</label>
            <input
              type="text"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder={t('省市区及详细地址', 'Full shipping destination')}
              className="mr-input"
              required
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">{t('承运商', 'Carrier')}</label>
              <AppSelect
                value={carrier}
                onValueChange={setCarrier}
                options={['顺丰速运', '京东物流', 'EMS', '德邦快递', 'DHL'].map((c) => ({
                  value: c,
                  label: c,
                }))}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">{t('预估重量 (kg)', 'Weight (kg)')}</label>
              <input
                type="number"
                step="0.1"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                className="mr-input tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">{t('成本中心编码', 'Cost Center')}</label>
              <input
                type="text"
                value={costCenter}
                onChange={(e) => setCostCenter(e.target.value)}
                placeholder="如 CC-RD-01"
                className="mr-input"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">{t('托寄物说明', 'Notes')}</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('如：合同原件、测试样机等', 'Package contents & instructions')}
              className="mr-textarea"
            />
          </div>
        </form>
      </Drawer>

      {/* Outbound Shipment Detail Drawer */}
      <Drawer
        open={Boolean(detailTarget)}
        onOpenChange={(v) => {
          if (!v) setDetailTarget(null)
        }}
        title={activeDetail ? activeDetail.shipment_no : t('寄件详情', 'Shipment Detail')}
        description={
          activeDetail
            ? `${activeDetail.depot_name} · ${activeDetail.carrier || t('待指定承运商', 'Carrier pending')}`
            : undefined
        }
        sizeClassName="md:max-w-[500px]"
        footer={
          activeDetail ? (
            <>
              {(activeDetail.status === 'requested' || activeDetail.status === 'received_at_desk') &&
                (activeDetail.sender_userid === me.userid || me.is_staff) && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = activeDetail
                      setDetailTarget(null)
                      void handleCancel(target)
                    }}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg bg-[var(--danger-soft)] px-3.5 text-xs font-medium text-[var(--danger-text)]"
                  >
                    {t('取消寄件', 'Cancel')}
                  </button>
                )}
              {(me.is_staff || me.is_finance) &&
                activeDetail.status !== 'completed' &&
                activeDetail.status !== 'cancelled' && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = activeDetail
                      setDetailTarget(null)
                      openAdvance(target)
                    }}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-semibold text-white mr-hover-primary"
                  >
                    <Truck className="size-3.5" />
                    <span>{t('流转 / 回填运单与费用', 'Update / Writeback')}</span>
                  </button>
                )}
            </>
          ) : undefined
        }
      >
        {activeDetail && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-2 border-b border-[var(--separator)] pb-3">
              <OutboundStatusPill status={activeDetail.status} />
              {activeDetail.cost_center && (
                <span className="inline-flex h-5 items-center rounded-full bg-[var(--fill)] px-2 text-[11px] font-medium text-[var(--text-2)]">
                  {activeDetail.cost_center}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 border-b border-[var(--separator)] pb-4">
              <div>
                <div className="text-[11px] text-[var(--text-3)]">{t('寄件人', 'Sender')}</div>
                <div className="mt-0.5 font-medium text-[var(--text)]">{activeDetail.sender_name || '—'}</div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-3)]">{t('费用归属部门', 'Department')}</div>
                <div className="mt-0.5 font-medium text-[var(--text)]">{activeDetail.department_name || '—'}</div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-3)]">{t('收件方', 'Recipient')}</div>
                <div className="mt-0.5 font-medium text-[var(--text)]">
                  {activeDetail.recipient_name}
                  {activeDetail.recipient_phone_tail ? ` (${activeDetail.recipient_phone_tail})` : ''}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-3)]">{t('承运商 / 运单号', 'Carrier / Tracking')}</div>
                <div className="mt-0.5 font-mono font-medium text-[var(--text)]">
                  {activeDetail.carrier || '—'} {activeDetail.tracking_no || ''}
                </div>
              </div>
              <div className="col-span-2">
                <div className="text-[11px] text-[var(--text-3)]">{t('目的地地址', 'Destination')}</div>
                <div className="mt-0.5 font-medium text-[var(--text)]">{activeDetail.destination}</div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-3)]">{t('重量', 'Weight')}</div>
                <div className="mt-0.5 font-medium tabular-nums text-[var(--text)]">
                  {activeDetail.weight_kg > 0 ? `${activeDetail.weight_kg} kg` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-3)]">{t('寄费', 'Fee')}</div>
                <div className="mt-0.5 font-semibold tabular-nums text-[var(--text)]">
                  {activeDetail.fee_cents > 0 ? `¥${(activeDetail.fee_cents / 100).toFixed(2)}` : '—'}
                </div>
              </div>
              {activeDetail.handed_at && (
                <div className="col-span-2">
                  <div className="text-[11px] text-[var(--text-3)]">{t('交承运商时间', 'Handed At')}</div>
                  <div className="mt-0.5 font-mono text-[var(--text-2)]">{activeDetail.handed_at}</div>
                </div>
              )}
              <div className="col-span-2">
                <div className="text-[11px] text-[var(--text-3)]">{t('创建时间', 'Created At')}</div>
                <div className="mt-0.5 font-mono text-[var(--text-2)]">{activeDetail.created_at}</div>
              </div>
            </div>
            {activeDetail.notes && (
              <div>
                <div className="text-[11px] text-[var(--text-3)]">{t('托寄物说明', 'Notes')}</div>
                <p className="mt-1 whitespace-pre-wrap text-[var(--text)]">{activeDetail.notes}</p>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* Advance & Fee Writeback Drawer */}
      <Drawer
        open={Boolean(editTarget)}
        onOpenChange={(v) => {
          if (!v) setEditTarget(null)
        }}
        title={activeEdit ? `${activeEdit.shipment_no} · ${t('流转与费用回填', 'Dispatch & Fee Writeback')}` : ''}
        description={activeEdit ? `${activeEdit.sender_name} (${activeEdit.department_name})` : undefined}
        sizeClassName="md:max-w-[460px]"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditTarget(null)}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium mr-hover-fill"
            >
              {t('取消', 'Cancel')}
            </button>
            <button
              type="submit"
              form="mr-outbound-adv"
              disabled={submitting}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-semibold text-white mr-hover-primary disabled:opacity-50"
            >
              {t('保存更新', 'Save Update')}
            </button>
          </>
        }
      >
        <form id="mr-outbound-adv" className="space-y-3.5" onSubmit={handleAdvance}>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">{t('目标状态', 'Next Status')}</label>
            <AppSelect
              value={advStatus}
              onValueChange={setAdvStatus}
              options={[
                { value: 'received_at_desk', label: t('前台已收件', 'Received at Desk') },
                { value: 'handed_to_carrier', label: t('已交承运商（回填运单与费用）', 'Handed to Carrier') },
                { value: 'completed', label: t('已签收完成', 'Completed') },
              ]}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">{t('承运商', 'Carrier')}</label>
            <input
              type="text"
              value={advCarrier}
              onChange={(e) => setAdvCarrier(e.target.value)}
              className="mr-input"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">{t('运单号回填', 'Tracking Number')}</label>
            <input
              type="text"
              value={advTracking}
              onChange={(e) => setAdvTracking(e.target.value)}
              placeholder="如 SF8800192837"
              className="mr-input font-mono"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">{t('实付寄费（元）', 'Shipping Fee (CNY)')}</label>
              <input
                type="number"
                step="0.01"
                value={advFeeYuan}
                onChange={(e) => setAdvFeeYuan(e.target.value)}
                placeholder="23.00"
                className="mr-input tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">{t('计费重量 (kg)', 'Weight (kg)')}</label>
              <input
                type="number"
                step="0.1"
                value={advWeight}
                onChange={(e) => setAdvWeight(e.target.value)}
                className="mr-input tabular-nums"
              />
            </div>
          </div>
        </form>
      </Drawer>
    </div>
  )
}
