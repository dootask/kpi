import { useState } from 'react'
import { AppSelect } from '@/components/AppSelect'
import { RightDrawer } from '@/components/RightDrawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { Lot } from '@/lib/types'

export type OperationMode = 'transform' | 'merge' | 'rework' | 'shipment'

interface OperationDrawerProps {
  mode: OperationMode | null
  lots: Lot[]
  onClose: () => void
  onDone: () => void
}

export default function OperationDrawer({
  mode,
  lots,
  onClose,
  onDone,
}: OperationDrawerProps) {
  const { locale, t } = useI18n()
  const open = mode !== null
  const displayMode = useFrozenSnapshot(mode, open) ?? 'transform'

  // Shared inputs
  const activeLots = lots.filter((l) => l.closing_qty > 0 && l.status !== 'quarantined' && l.status !== 'scrapped')
  const lotOptions = activeLots.map((l) => ({
    value: l.id,
    label: `${l.lot_no} (${l.item_name} · ${l.closing_qty} ${l.uom})`,
  }))
  const allLotOptions = lots.map((l) => ({
    value: l.id,
    label: `${l.lot_no} (${l.item_name})`,
  }))

  // Transform / Merge fields
  const [inputLot1, setInputLot1] = useState('')
  const [inputQty1, setInputQty1] = useState('10')
  const [inputLot2, setInputLot2] = useState('')
  const [inputQty2, setInputQty2] = useState('10')
  const [outLotNo, setOutLotNo] = useState('')
  const [outItemCode, setOutItemCode] = useState('P-DRONE-01')
  const [outItemName, setOutItemName] = useState('工业巡检无人机整机')
  const [outQty, setOutQty] = useState('5')
  const [outUom, setOutUom] = useState('台')
  const [trType, setTrType] = useState('assembly')
  const [isRework, setIsRework] = useState(false)
  const [notes, setNotes] = useState('')
  const [mergePreviewRes, setMergePreviewRes] = useState<{
    target_lot_no: string
    merged_qty: number
    uom: string
    warnings: string[]
  } | null>(null)

  // Shipment fields
  const [shipNo, setShipNo] = useState('')
  const [soNo, setSoNo] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [shipLotId, setShipLotId] = useState('')
  const [shipQty, setShipQty] = useState('5')
  const [submitting, setSubmitting] = useState(false)

  const handleRunMergePreview = async () => {
    if (!inputLot1 || !inputLot2) {
      await showToast('warning', locale === 'zh' ? '请选择 2 个输入批次进行合批试算' : 'Select 2 input lots')
      return
    }
    setSubmitting(true)
    try {
      const res = await api.mergePreview({
        target_lot_no: outLotNo.trim() || undefined,
        inputs: [
          { lot_id: inputLot1, qty: Number(inputQty1) },
          { lot_id: inputLot2, qty: Number(inputQty2) },
        ],
      })
      setMergePreviewRes({
        target_lot_no: res.target_lot_no,
        merged_qty: res.merged_qty,
        uom: res.uom,
        warnings: res.warnings || [],
      })
      setOutLotNo(res.target_lot_no)
      setOutItemCode(res.item_code)
      setOutItemName(res.item_name)
      setOutQty(String(res.merged_qty))
      setOutUom(res.uom)
      await showToast('success', locale === 'zh' ? '合批试算校验通过' : 'Merge preview validated')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  const handleSubmit = async () => {
    setSubmitting(true)
    try {
      if (displayMode === 'shipment') {
        if (!shipNo.trim() || !soNo.trim() || !customerName.trim() || !shipLotId || Number(shipQty) <= 0) {
          await showToast('warning', locale === 'zh' ? '请完整填写出货信息' : 'Fill required shipment fields')
          setSubmitting(false)
          return
        }
        await api.linkShipment(
          {
            shipment_no: shipNo.trim(),
            sales_order_no: soNo.trim(),
            customer_name: customerName.trim(),
            lot_id: shipLotId,
            qty: Number(shipQty),
          },
          `ship-${shipNo.trim()}-${Date.now()}`,
        )
        await showToast('success', locale === 'zh' ? '出货单已关联并扣减结存' : 'Shipment linked')
      } else if (displayMode === 'rework') {
        if (!inputLot1 || !inputLot2 || Number(inputQty1) <= 0) {
          await showToast('warning', locale === 'zh' ? '请选择源批次与目标批次' : 'Select source and target lots')
          setSubmitting(false)
          return
        }
        await api.createConsumption({
          input_lot_id: inputLot1,
          output_lot_id: inputLot2,
          qty: Number(inputQty1),
          process_step: '显式返工回流',
          is_rework: true,
          notes: notes.trim(),
        })
        await showToast('success', locale === 'zh' ? '返工边已登记' : 'Rework edge recorded')
      } else {
        const inputs: Array<{ lot_id: string; qty: number }> = []
        if (inputLot1) inputs.push({ lot_id: inputLot1, qty: Number(inputQty1) })
        if (inputLot2) inputs.push({ lot_id: inputLot2, qty: Number(inputQty2) })
        if (inputs.length === 0 || !outLotNo.trim()) {
          await showToast('warning', locale === 'zh' ? '请填写输入批次与输出批号' : 'Fill inputs and output lot')
          setSubmitting(false)
          return
        }
        await api.createTransformation(
          {
            transform_type: displayMode === 'merge' ? 'merge' : trType,
            is_rework: isRework || trType === 'rework',
            inputs,
            output: {
              lot_no: outLotNo.trim(),
              item_code: outItemCode.trim(),
              item_name: outItemName.trim(),
              qty: Number(outQty),
              uom: outUom.trim(),
            },
            notes: notes.trim(),
          },
          `tr-${outLotNo.trim()}-${Date.now()}`,
        )
        await showToast('success', locale === 'zh' ? '加工转换已入账并建立谱系边' : 'Transformation recorded')
      }
      onDone()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  const title =
    displayMode === 'shipment'
      ? locale === 'zh'
        ? '关联客户出货单'
        : 'Link Customer Shipment'
      : displayMode === 'merge'
        ? locale === 'zh'
          ? '合批试算与执行'
          : 'Merge Preview & Commit'
        : locale === 'zh'
          ? '登记合流转换 / 返工'
          : 'Record Transformation'

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
          >
            {t.common.cancel}
          </button>
          {displayMode === 'merge' ? (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleRunMergePreview()}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
            >
              {locale === 'zh' ? '执行试算校验' : 'Run Preview'}
            </button>
          ) : null}
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white disabled:opacity-60"
          >
            {submitting ? t.common.submitting : t.common.confirm}
          </button>
        </div>
      }
    >
      {displayMode === 'shipment' ? (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '出货单号 *' : 'Shipment No *'}</label>
              <input value={shipNo} onChange={(e) => setShipNo(e.target.value)} placeholder="SHP-260501-01" className="trace-input" />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '销售订单号 *' : 'Sales Order *'}</label>
              <input value={soNo} onChange={(e) => setSoNo(e.target.value)} placeholder="SO-2026-0501" className="trace-input" />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '客户名称 *' : 'Customer *'}</label>
            <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder={locale === 'zh' ? '客户公司全称' : 'Customer name'} className="trace-input" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '出货批次 *' : 'Lot *'}</label>
              <AppSelect value={shipLotId} onValueChange={setShipLotId} options={lotOptions} placeholder={locale === 'zh' ? '选择可用批次' : 'Select lot'} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '出货数量 *' : 'Qty *'}</label>
              <input type="number" step="any" value={shipQty} onChange={(e) => setShipQty(e.target.value)} className="trace-input" />
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {displayMode === 'transform' ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '转换类型' : 'Transform Type'}</label>
                <AppSelect
                  value={trType}
                  onValueChange={setTrType}
                  options={[
                    { value: 'assembly', label: locale === 'zh' ? '多料合流装配' : 'Assembly' },
                    { value: 'subcontract', label: locale === 'zh' ? '外协加工转换' : 'Subcontract' },
                    { value: 'rework', label: locale === 'zh' ? '返工转换' : 'Rework' },
                    { value: 'replace', label: locale === 'zh' ? '替换料转换' : 'Replace' },
                  ]}
                />
              </div>
              <div className="flex items-end pb-1">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text)]">
                  <input
                    type="checkbox"
                    checked={isRework}
                    onChange={(e) => setIsRework(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                  <span>{locale === 'zh' ? '显式标记为返工边 (is_rework)' : 'Explicit rework edge'}</span>
                </label>
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '输入批次 1 *' : 'Input Lot 1 *'}</label>
              <AppSelect value={inputLot1} onValueChange={setInputLot1} options={lotOptions} placeholder={locale === 'zh' ? '选择输入批次' : 'Select lot'} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '投入数量' : 'Qty'}</label>
              <input type="number" step="any" value={inputQty1} onChange={(e) => setInputQty1(e.target.value)} className="trace-input" />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                {locale === 'zh' ? '输入批次 2（多料合流/合批）' : 'Input Lot 2 (optional)'}
              </label>
              <AppSelect value={inputLot2} onValueChange={setInputLot2} options={allLotOptions} placeholder={locale === 'zh' ? '可选第二个输入批次' : 'Optional second lot'} />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '投入数量' : 'Qty'}</label>
              <input type="number" step="any" value={inputQty2} onChange={(e) => setInputQty2(e.target.value)} className="trace-input" />
            </div>
          </div>

          {mergePreviewRes ? (
            <div className="rounded-xl bg-[var(--primary-soft)] p-3 text-xs text-[var(--primary-text)]">
              <div className="font-semibold">
                {locale === 'zh'
                  ? `试算通过：预计合批产出 ${mergePreviewRes.target_lot_no} = ${mergePreviewRes.merged_qty} ${mergePreviewRes.uom}`
                  : `Validated: ${mergePreviewRes.target_lot_no} = ${mergePreviewRes.merged_qty} ${mergePreviewRes.uom}`}
              </div>
              {mergePreviewRes.warnings.map((w, i) => (
                <div key={i} className="mt-1 text-[var(--warning-text)]">
                  {w}
                </div>
              ))}
            </div>
          ) : null}

          <div className="border-t border-[var(--separator)] pt-3 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '输出批次号 *' : 'Output Lot No *'}</label>
                <input value={outLotNo} onChange={(e) => setOutLotNo(e.target.value)} placeholder="LOT-OUT-260501-01" className="trace-input" />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '输出物料编码 *' : 'Output Item Code *'}</label>
                <input value={outItemCode} onChange={(e) => setOutItemCode(e.target.value)} className="trace-input" />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-1">
                <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '输出数量 *' : 'Qty *'}</label>
                <input type="number" step="any" value={outQty} onChange={(e) => setOutQty(e.target.value)} className="trace-input" />
              </div>
              <div className="sm:col-span-1">
                <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '单位 *' : 'UOM *'}</label>
                <input value={outUom} onChange={(e) => setOutUom(e.target.value)} className="trace-input" />
              </div>
              <div className="sm:col-span-1">
                <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '输出物料名 *' : 'Item Name *'}</label>
                <input value={outItemName} onChange={(e) => setOutItemName(e.target.value)} className="trace-input" />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">{locale === 'zh' ? '工艺/转换备注' : 'Notes'}</label>
              <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="trace-textarea" />
            </div>
          </div>
        </div>
      )}
    </RightDrawer>
  )
}
