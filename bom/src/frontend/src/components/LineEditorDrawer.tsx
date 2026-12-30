import { useEffect, useState } from 'react'
import { DrawerShell } from '@/components/DrawerShell'
import { AppSelect } from '@/components/AppSelect'
import { addBomLine, updateBomLine } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { BomDetail, BomLine, ItemRecord, UomRecord } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

interface LineEditorDrawerProps {
  open: boolean
  bom: BomDetail | null
  editingLine: BomLine | null
  items: Array<ItemRecord>
  uoms: Array<UomRecord>
  onClose: () => void
  onSaved: (detail: BomDetail) => void
}

export default function LineEditorDrawer({
  open,
  bom,
  editingLine,
  items,
  uoms,
  onClose,
  onSaved,
}: LineEditorDrawerProps) {
  const { t, locale } = useI18n()
  const displayLine = useFrozenSnapshot(editingLine, open)
  const displayBom = useFrozenSnapshot(bom, open)

  const [componentItemId, setComponentItemId] = useState('')
  const [parentLineId, setParentLineId] = useState('')
  const [lineNo, setLineNo] = useState('10')
  const [qtyStr, setQtyStr] = useState('1')
  const [uomCode, setUomCode] = useState('PCS')
  const [scrapPct, setScrapPct] = useState('0')
  const [fixedScrapStr, setFixedScrapStr] = useState('0')
  const [roundingMode, setRoundingMode] = useState('exact')
  const [refDes, setRefDes] = useState('')
  const [lineKind, setLineKind] = useState('standard')
  const [altGroupCode, setAltGroupCode] = useState('')
  const [isPrimaryAlt, setIsPrimaryAlt] = useState(true)
  const [featureGroup, setFeatureGroup] = useState('')
  const [featureOption, setFeatureOption] = useState('')
  const [isDefaultOption, setIsDefaultOption] = useState(true)
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open || !bom) return
    if (editingLine) {
      setComponentItemId(editingLine.componentItemId)
      setParentLineId(editingLine.parentLineId)
      setLineNo(String(editingLine.lineNo))
      setQtyStr(editingLine.qtyFraction)
      setUomCode(editingLine.uomCode)
      setScrapPct(String(editingLine.scrapRateBps / 100))
      setFixedScrapStr(
        editingLine.fixedScrapDen > 1
          ? `${editingLine.fixedScrapNum}/${editingLine.fixedScrapDen}`
          : String(editingLine.fixedScrapNum),
      )
      setRoundingMode(editingLine.roundingMode)
      setRefDes(editingLine.referenceDesignator)
      setLineKind(editingLine.lineKind)
      setAltGroupCode(editingLine.altGroupCode)
      setIsPrimaryAlt(editingLine.isPrimaryAlt)
      setFeatureGroup(editingLine.featureGroup)
      setFeatureOption(editingLine.featureOption)
      setIsDefaultOption(editingLine.isDefaultOption)
      setNotes(editingLine.notes)
    } else {
      const nextNo =
        bom.lines.reduce((max, l) => Math.max(max, l.lineNo), 0) + 10
      const firstComp = items.find((i) => i.id !== bom.revision.productId) ?? items[0]
      setComponentItemId(firstComp?.id ?? '')
      setParentLineId('')
      setLineNo(String(nextNo))
      setQtyStr('1')
      setUomCode(firstComp?.baseUomCode ?? 'PCS')
      setScrapPct('2')
      setFixedScrapStr('0')
      setRoundingMode('exact')
      setRefDes('')
      setLineKind('standard')
      setAltGroupCode('')
      setIsPrimaryAlt(true)
      setFeatureGroup('')
      setFeatureOption('')
      setIsDefaultOption(true)
      setNotes('')
    }
  }, [open, bom, editingLine, items])

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    if (!displayBom || !componentItemId) return
    setSaving(true)
    try {
      const payload = {
        version: displayBom.revision.version,
        parentLineId,
        lineNo: Number(lineNo) || 10,
        sortOrder: Number(lineNo) || 10,
        componentItemId,
        uomCode,
        qty: qtyStr.trim() || '1',
        fixedScrap: fixedScrapStr.trim() || '0',
        scrapRateBps: Math.round((Number(scrapPct) || 0) * 100),
        roundingMode,
        referenceDesignator: refDes.trim(),
        lineKind,
        altGroupCode: altGroupCode.trim(),
        isPrimaryAlt,
        altPriority: isPrimaryAlt ? 1 : 2,
        featureGroup: featureGroup.trim(),
        featureOption: featureOption.trim(),
        isDefaultOption,
        notes: notes.trim(),
      }
      const next = displayLine
        ? await updateBomLine(displayBom.revision.id, displayLine.id, payload)
        : await addBomLine(displayBom.revision.id, payload)
      void showToast(
        'success',
        displayLine
          ? locale === 'en'
            ? 'Line updated'
            : '结构行已更新'
          : locale === 'en'
            ? 'Line added'
            : '已添加结构行',
      )
      onSaved(next)
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const parentOptions = [
    { value: '', label: locale === 'en' ? '(Top Level)' : '（顶层直挂）' },
    ...(displayBom?.lines ?? [])
      .filter((l) => l.id !== displayLine?.id)
      .map((l) => ({
        value: l.id,
        label: `L${l.lineNo} · ${l.componentCode} ${l.componentName}`,
      })),
  ]

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={displayLine ? t('editLine') : t('addLine')}
      subtitle={
        displayBom
          ? `${displayBom.revision.productCode} ${displayBom.revision.revisionCode} · ${displayBom.revision.factoryName}`
          : ''
      }
      widthClass="md:max-w-[540px]"
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs md:text-[13px] font-medium text-[var(--text)]"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="bom-line-form"
            disabled={saving}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs md:text-[13px] font-medium text-white bom-hover-primary disabled:opacity-50"
          >
            {saving ? t('loading') : t('save')}
          </button>
        </div>
      }
    >
      <form id="bom-line-form" onSubmit={handleSave} className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'en' ? 'Component Item' : '子件物料'} *
          </label>
          <AppSelect
            value={componentItemId}
            onValueChange={(v) => {
              setComponentItemId(v)
              const found = items.find((i) => i.id === v)
              if (found && !displayLine) setUomCode(found.baseUomCode)
            }}
            options={items.map((i) => ({
              value: i.id,
              label: `${i.itemCode} · ${i.name} (${i.baseUomCode})`,
            }))}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'en' ? 'Parent Line (Hierarchy)' : '上级结构行（层级归属）'}
            </label>
            <AppSelect
              value={parentLineId}
              onValueChange={setParentLineId}
              options={parentOptions}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'en' ? 'Line No & Ref Designator' : '行号 / 位号'}
            </label>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                value={lineNo}
                onChange={(e) => setLineNo(e.target.value)}
                className="bom-input tabular-nums"
                placeholder="10"
              />
              <input
                value={refDes}
                onChange={(e) => setRefDes(e.target.value)}
                className="bom-input"
                placeholder="S1-S24"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'en' ? 'Qty (exact fraction)' : '用量（支持分数 1/3）'} *
            </label>
            <input
              value={qtyStr}
              onChange={(e) => setQtyStr(e.target.value)}
              placeholder="24 或 1/3"
              className="bom-input tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'en' ? 'UOM' : '用量单位'}
            </label>
            <AppSelect
              value={uomCode}
              onValueChange={setUomCode}
              options={uoms.map((u) => ({ value: u.code, label: u.code }))}
            />
          </div>
          <div className="col-span-2 sm:col-span-1">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'en' ? 'Scrap Rate (%)' : '损耗率 (%)'}
            </label>
            <input
              type="number"
              step="0.1"
              min="0"
              value={scrapPct}
              onChange={(e) => setScrapPct(e.target.value)}
              className="bom-input tabular-nums"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'en' ? 'Fixed Scrap' : '固定损耗'}
            </label>
            <input
              value={fixedScrapStr}
              onChange={(e) => setFixedScrapStr(e.target.value)}
              className="bom-input tabular-nums"
              placeholder="0"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'en' ? 'Rounding' : '舍入模式'}
            </label>
            <AppSelect
              value={roundingMode}
              onValueChange={setRoundingMode}
              options={[
                { value: 'exact', label: locale === 'en' ? 'Exact Fraction' : '保留精确分数' },
                { value: 'ceil', label: locale === 'en' ? 'Ceil Up' : '向上取整' },
                { value: 'round_half_up', label: locale === 'en' ? 'Half Up' : '四舍五入' },
              ]}
            />
          </div>
          <div className="col-span-2 sm:col-span-1">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'en' ? 'Line Kind' : '节点性质'}
            </label>
            <AppSelect
              value={lineKind}
              onValueChange={setLineKind}
              options={[
                { value: 'standard', label: locale === 'en' ? 'Standard' : '标准件' },
                { value: 'phantom', label: locale === 'en' ? 'Phantom' : '虚拟件（穿透）' },
                { value: 'optional', label: locale === 'en' ? 'Optional' : '可选特征件' },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'en' ? 'Alternative Group' : '替代组编码（选填）'}
            </label>
            <input
              value={altGroupCode}
              onChange={(e) => setAltGroupCode(e.target.value)}
              placeholder="M3-SS304/M3-TI"
              className="bom-input"
            />
          </div>
          <div className="flex items-end pb-1.5">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text)]">
              <input
                type="checkbox"
                checked={isPrimaryAlt}
                onChange={(e) => setIsPrimaryAlt(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
              {locale === 'en' ? 'Default Primary in Alt Group' : '替代组默认主料'}
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'en' ? 'Mutex Feature Group' : '互斥特征组'}
            </label>
            <input
              value={featureGroup}
              onChange={(e) => setFeatureGroup(e.target.value)}
              placeholder="PROP-KIT"
              className="bom-input"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'en' ? 'Feature Option' : '特征选项值'}
            </label>
            <input
              value={featureOption}
              onChange={(e) => setFeatureOption(e.target.value)}
              placeholder="CARBON-15"
              className="bom-input"
            />
          </div>
          <div className="flex items-end pb-1.5">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text)]">
              <input
                type="checkbox"
                checked={isDefaultOption}
                onChange={(e) => setIsDefaultOption(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
              {locale === 'en' ? 'Default Option' : '默认命中'}
            </label>
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'en' ? 'Notes' : '工艺备注'}
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            className="bom-textarea"
          />
        </div>
      </form>
    </DrawerShell>
  )
}
