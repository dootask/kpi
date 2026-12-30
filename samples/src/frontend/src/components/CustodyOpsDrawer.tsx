import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { samplesApi } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type { SampleLocation, SampleUnit } from '@/lib/types'

export type CustodyDrawerMode = 'loan' | 'count' | 'disposition'

export interface CustodyOpsDrawerProps {
  open: boolean
  mode: CustodyDrawerMode
  availableUnits: SampleUnit[]
  locations: SampleLocation[]
  targetUnit?: SampleUnit | null
  onClose: () => void
  onCompleted: () => void
}

export default function CustodyOpsDrawer({
  open,
  mode,
  availableUnits,
  locations,
  targetUnit,
  onClose,
  onCompleted,
}: CustodyOpsDrawerProps) {
  const t = useT()
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [borrowerName, setBorrowerName] = useState('')
  const [dueOn, setDueOn] = useState('2027-04-12')
  const [purpose, setPurpose] = useState('')

  // Inventory count state
  const [countLoc, setCountLoc] = useState('all')
  const [countedCodesRaw, setCountedCodesRaw] = useState('')
  const [countNotes, setCountNotes] = useState('')

  // Disposition state
  const [dispType, setDispType] = useState('scrap')
  const [dispReason, setDispReason] = useState('')
  const [dispEv, setDispEv] = useState('')

  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    if (mode === 'loan') {
      setSelectedIds(targetUnit ? [targetUnit.id] : [])
      setBorrowerName('')
      setPurpose('')
    } else if (mode === 'count') {
      setCountLoc('all')
      setCountedCodesRaw('')
      setCountNotes('')
    } else if (mode === 'disposition') {
      setDispType(
        targetUnit?.custody_status === 'at_customer'
          ? 'customer_retain'
          : targetUnit?.custody_status === 'lost'
            ? 'loss_recovery'
            : 'scrap',
      )
      setDispReason('')
      setDispEv('')
    }
  }, [open, mode, targetUnit])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    try {
      if (mode === 'loan') {
        if (selectedIds.length === 0 || !purpose.trim()) {
          void showToast('warning', t('请选择待借实物并填写用途', 'Select units and enter purpose'))
          setSubmitting(false)
          return
        }
        await samplesApi.borrowUnits({
          unit_ids: selectedIds,
          borrower_name: borrowerName.trim() || '内部借用人',
          due_on: dueOn,
          purpose: purpose.trim(),
        })
        void showToast('success', t('借样成功，实物已独占锁定并转入在借', 'Loan created & units locked'))
      } else if (mode === 'count') {
        const codes = countedCodesRaw
          .split(/[\s,，;；\n]+/)
          .map((s) => s.trim())
          .filter(Boolean)
        const res = await samplesApi.createCount({
          location_id: countLoc === 'all' ? '' : countLoc,
          counted_unit_codes: codes,
          notes: countNotes.trim(),
        })
        void showToast(
          'success',
          res.status === 'balanced'
            ? t('盘点账实一致', 'Inventory count balanced')
            : t(
                `盘点存在差异（缺件 ${res.missing_units.length}，盈余 ${res.surplus_units.length}），未自动删改实物`,
                `Discrepancy flagged (missing ${res.missing_units.length}, surplus ${res.surplus_units.length})`,
              ),
        )
      } else if (mode === 'disposition' && targetUnit) {
        await samplesApi.requestDisposition(targetUnit.id, {
          type: dispType,
          reason: dispReason.trim(),
          evidence_ref: dispEv.trim(),
        })
        void showToast('success', t('已提交处置申请，等待独立审批人复核', 'Disposition submitted for independent approval'))
      }
      onCompleted()
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  const title =
    mode === 'loan'
      ? t('新建内部借样单', 'New Internal Loan')
      : mode === 'count'
        ? t('样品间柜位盘点', 'Sample Room Inventory Count')
        : t(`申请实物处置 · ${targetUnit?.unit_code ?? ''}`, `Request Disposition · ${targetUnit?.unit_code ?? ''}`)

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={title}
      subtitle={
        mode === 'loan'
          ? t('精确到唯一实物码，金样与隔离件禁止借出', 'Per-unit exclusive lock; sealed & quarantine blocked')
          : mode === 'count'
            ? t('冻结应有在库实物与实盘扫码比对，差异进入调查，不自动删改实物', 'Compares expected vs scanned codes without auto-deleting')
            : t('报废、客户留样、修复转可用等均需独立审批人生效', 'Requires independent approver sign-off')
      }
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 md:h-8 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
          >
            {t('取消', 'Cancel')}
          </button>
          <button
            type="submit"
            form="sp-custody-ops-form"
            disabled={submitting}
            className="h-10 md:h-8 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white sp-hover-primary disabled:opacity-50"
          >
            {submitting ? t('提交中...', 'Submitting...') : t('确认提交', 'Submit')}
          </button>
        </div>
      }
    >
      <form id="sp-custody-ops-form" onSubmit={handleSubmit} className="space-y-4">
        {mode === 'loan' ? (
          <>
            <div>
              <div className="mb-2 text-xs font-semibold text-[var(--text)]">
                {t('选择在库可用实物', 'Select Available Units')}
              </div>
              {availableUnits.length === 0 ? (
                <div className="rounded-xl bg-[var(--block-2)] p-4 text-xs text-[var(--text-3)]">
                  {t('当前无在库可用实物。', 'No available units.')}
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
                            className={`inline-flex h-4 w-4 items-center justify-center rounded border ${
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
                            onChange={() =>
                              setSelectedIds((prev) =>
                                prev.includes(u.id)
                                  ? prev.filter((x) => x !== u.id)
                                  : [...prev, u.id],
                              )
                            }
                          />
                        </span>
                        <div className="min-w-0 flex-1 leading-5">
                          <span className="font-mono font-semibold text-[var(--text)]">{u.unit_code}</span>
                          <span className="ml-2 text-[var(--text-2)]">{u.request_title} (Rev {u.rev_label})</span>
                        </div>
                      </label>
                    )
                  })}
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('借用人姓名', 'Borrower Name')}
                </label>
                <input
                  className="sp-input"
                  value={borrowerName}
                  onChange={(e) => setBorrowerName(e.target.value)}
                  placeholder={t('例如：沈默（摄影组）', 'Borrower name')}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('预计归还日期', 'Due Date')}
                </label>
                <div className="min-w-0">
                  <input
                    type="date"
                    className="sp-input"
                    value={dueOn}
                    onChange={(e) => setDueOn(e.target.value)}
                  />
                </div>
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('借样用途 *', 'Loan Purpose *')}
              </label>
              <input
                className="sp-input"
                required
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder={t('拍摄详情页 / 展会外带 / 工艺评审', 'Photo shoot / Expo / Review')}
              />
            </div>
          </>
        ) : null}

        {mode === 'count' ? (
          <>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('盘点柜位范围', 'Cabinet / Location Scope')}
              </label>
              <AppSelect
                value={countLoc}
                onValueChange={setCountLoc}
                options={[
                  { value: 'all', label: t('全部样品间在库柜位', 'All In-Room Locations') },
                  ...locations.map((l) => ({
                    value: l.id,
                    label: `${l.code} · ${l.cabinet}/${l.shelf}`,
                  })),
                ]}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('实盘扫描/手输实物码（逗号或换行分隔）', 'Scanned / Entered Unit Codes')}
              </label>
              <textarea
                className="sp-textarea font-mono"
                rows={4}
                value={countedCodesRaw}
                onChange={(e) => setCountedCodesRaw(e.target.value)}
                placeholder="SP021-B-01&#10;SP021-B-03&#10;SP024-A-01&#10;SP024-A-02"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('盘点备注', 'Count Notes')}
              </label>
              <input
                className="sp-input"
                value={countNotes}
                onChange={(e) => setCountNotes(e.target.value)}
                placeholder={t('例如：3月末例行盘点', 'Monthly room count')}
              />
            </div>
          </>
        ) : null}

        {mode === 'disposition' ? (
          <>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('处置类型', 'Disposition Type')}
              </label>
              <AppSelect
                value={dispType}
                onValueChange={setDispType}
                options={[
                  { value: 'scrap', label: t('报废（scrapped）', 'Scrap') },
                  { value: 'repair_release', label: t('修复检验通过转可用（available）', 'Repair & Release') },
                  { value: 'customer_retain', label: t('客户留样（customer_retained）', 'Customer Retained') },
                  { value: 'loss', label: t('确认遗失（lost）', 'Confirm Lost') },
                  { value: 'loss_recovery', label: t('遗失找回恢复（保留原遗失记录）', 'Loss Recovery') },
                ]}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('事实原因 *', 'Reason *')}
              </label>
              <textarea
                className="sp-textarea"
                required
                value={dispReason}
                onChange={(e) => setDispReason(e.target.value)}
                placeholder={t('说明破损程度、留样依据或找回情况', 'Describe condition, retention or recovery facts')}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('证据索引', 'Evidence Reference')}
              </label>
              <input
                className="sp-input"
                value={dispEv}
                onChange={(e) => setDispEv(e.target.value)}
                placeholder="PHOTO-2027-01"
              />
            </div>
          </>
        ) : null}
      </form>
    </DrawerShell>
  )
}
