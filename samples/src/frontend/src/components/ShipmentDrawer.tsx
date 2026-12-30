import { useEffect, useState } from 'react'
import { Check, ShieldAlert } from 'lucide-react'
import { DrawerShell } from '@/components/DrawerShell'
import { samplesApi } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type { SampleUnit } from '@/lib/types'

export interface ShipmentDrawerProps {
  open: boolean
  availableUnits: SampleUnit[]
  preselectedUnitId?: string | null
  onClose: () => void
  onCreated: () => void
}

export default function ShipmentDrawer({
  open,
  availableUnits,
  preselectedUnitId,
  onClose,
  onCreated,
}: ShipmentDrawerProps) {
  const t = useT()
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [recipientName, setRecipientName] = useState('')
  const [recipientPhone, setRecipientPhone] = useState('')
  const [shippingAddress, setShippingAddress] = useState('')
  const [carrier, setCarrier] = useState('顺丰演示速运')
  const [notes, setNotes] = useState('')
  const [previewMsg, setPreviewMsg] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setSelectedIds(preselectedUnitId ? [preselectedUnitId] : [])
    setRecipientName('')
    setRecipientPhone('')
    setShippingAddress('')
    setCarrier('顺丰演示速运')
    setNotes('')
    setPreviewMsg('')
  }, [open, preselectedUnitId])

  function toggleUnit(uid: string) {
    setSelectedIds((prev) =>
      prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid],
    )
    setPreviewMsg('')
  }

  async function handlePreview() {
    if (selectedIds.length === 0) return
    try {
      const res = await samplesApi.previewShipment(selectedIds)
      if (res.eligible) {
        setPreviewMsg(t('校验通过：全部实物在库可用、无独占锁冲突且属同一技术版次。', 'Preview passed: all units available with same spec version.'))
      } else {
        const issues = Array.isArray(res.issues) ? res.issues.join('；') : ''
        setPreviewMsg(`${t('校验阻断：', 'Blocked: ')}${issues}`)
      }
    } catch (err) {
      setPreviewMsg((err as Error).message)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (selectedIds.length === 0 || !recipientName.trim()) {
      void showToast('warning', t('请选择待寄实物并填写收件人', 'Select units and enter recipient'))
      return
    }
    setSubmitting(true)
    try {
      await samplesApi.createShipment({
        unit_ids: selectedIds,
        recipient_name: recipientName.trim(),
        recipient_phone_masked: recipientPhone.trim(),
        shipping_address: shippingAddress.trim(),
        carrier: carrier.trim(),
        notes: notes.trim(),
      })
      void showToast('success', t('已创建寄样单并原子预留实物（独占锁生效）', 'Shipment created & units atomically reserved'))
      onCreated()
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={t('新建寄样单', 'Create Sample Shipment')}
      subtitle={t('选具体唯一实物码，提交时单事务锁定 unit_claims 防借样争抢', 'Locks selected units in unit_claims atomically')}
      footer={
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handlePreview}
            disabled={selectedIds.length === 0}
            className="h-10 md:h-8 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] disabled:opacity-50"
          >
            {t('预检可用性', 'Preview Check')}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 md:h-8 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
            >
              {t('取消', 'Cancel')}
            </button>
            <button
              type="submit"
              form="sp-create-ship-form"
              disabled={submitting || selectedIds.length === 0}
              className="h-10 md:h-8 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white sp-hover-primary disabled:opacity-50"
            >
              {submitting ? t('预留中...', 'Reserving...') : t('创建并预留实物', 'Reserve & Create')}
            </button>
          </div>
        </div>
      }
    >
      <form id="sp-create-ship-form" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <div className="mb-2 text-xs font-semibold text-[var(--text)]">
            {t('选择在库可用实物（同单限同技术版次）', 'Select Available Units (Same Spec Version)')}
          </div>
          {availableUnits.length === 0 ? (
            <div className="rounded-xl bg-[var(--block-2)] p-4 text-xs text-[var(--text-3)]">
              {t('当前无在库可用（available）实物，请先完成收样验收或等待归还。', 'No available units in stock.')}
            </div>
          ) : (
            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
              {availableUnits.map((u) => {
                const checked = selectedIds.includes(u.id)
                return (
                  <label
                    key={u.id}
                    className="flex cursor-pointer items-start gap-2.5 px-3 py-2.5 text-xs sp-hover-fill"
                  >
                    <span className="flex h-5 shrink-0 items-center">
                      <span
                        className={`inline-flex h-4 w-4 items-center justify-center rounded border transition-colors ${
                          checked
                            ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                            : 'border-[var(--text-4)] bg-[var(--block)]'
                        }`}
                      >
                        {checked ? <Check className="h-3 w-3" /> : null}
                      </span>
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={checked}
                        onChange={() => toggleUnit(u.id)}
                      />
                    </span>
                    <div className="min-w-0 flex-1 leading-5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-[var(--text)]">{u.unit_code}</span>
                        <span className="text-[var(--text-2)]">{u.request_code} · Rev {u.rev_label}</span>
                      </div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        {u.customer_name} · {u.request_title} · {u.location_code}
                      </div>
                    </div>
                  </label>
                )
              })}
            </div>
          )}
        </div>

        {previewMsg ? (
          <div className="flex items-start gap-2 rounded-xl bg-[var(--info-soft)] px-3 py-2 text-xs text-[var(--info-text)]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{previewMsg}</span>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('收件人 *', 'Recipient *')}
            </label>
            <input
              className="sp-input"
              required
              value={recipientName}
              onChange={(e) => setRecipientName(e.target.value)}
              placeholder={t('例如：周明宇（演示收件人）', 'Recipient name')}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('脱敏联系电话', 'Masked Phone')}
            </label>
            <input
              className="sp-input"
              value={recipientPhone}
              onChange={(e) => setRecipientPhone(e.target.value)}
              placeholder="139****7820"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {t('收件地址（按角色授权可见，无权角色自动脱敏）', 'Shipping Address (Permission-Scoped)')}
          </label>
          <input
            className="sp-input"
            value={shippingAddress}
            onChange={(e) => setShippingAddress(e.target.value)}
            placeholder={t('虚构/脱敏演示收件地址', 'Shipping address')}
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {t('拟用承运商', 'Carrier')}
          </label>
          <input
            className="sp-input"
            value={carrier}
            onChange={(e) => setCarrier(e.target.value)}
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {t('包装与随附资料说明', 'Packaging & Enclosed Notes')}
          </label>
          <textarea
            className="sp-textarea"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t('附带规格卡、色卡、防震包装说明', 'Spec sheet, swatch card, packaging notes')}
          />
        </div>
      </form>
    </DrawerShell>
  )
}
