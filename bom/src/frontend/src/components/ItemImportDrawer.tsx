import { useEffect, useState } from 'react'
import { Download, FileSpreadsheet, Upload } from 'lucide-react'
import { DrawerShell } from '@/components/DrawerShell'
import { AppSelect } from '@/components/AppSelect'
import { commitItemsCsv, createItem, previewItemsCsv } from '@/lib/api'
import { downloadFileSafe, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { CsvPreviewResult, UomRecord } from '@/lib/types'

interface ItemImportDrawerProps {
  open: boolean
  mode: 'create' | 'csv'
  canViewCost: boolean
  uoms: Array<UomRecord>
  onClose: () => void
  onChanged: () => void
}

const SAMPLE_CSV = `source_key,item_code,name,spec,item_type,base_uom_code,unit_cost_cents,factory_id
ERP-A100-CF,A100-DUP-DEMO,重复来源键测试件,3.0mm 碳板,component,PCS,12800,FAC-SZ-01
ERP-WASHER-M3,WASHER-M3-NYLON,M3尼龙绝缘垫片,DIN125 0.5mm,component,PCS,12,FAC-SZ-01
ERP-MOTOR-4006,MOT-BLDC-4006,4006 无刷盘式电机,380KV 工业级,component,PCS,24500,FAC-SZ-01`

export default function ItemImportDrawer({
  open,
  mode,
  canViewCost,
  uoms,
  onClose,
  onChanged,
}: ItemImportDrawerProps) {
  const { t, locale } = useI18n()
  const [tab, setTab] = useState<'create' | 'csv'>(mode)

  // Single item form
  const [itemCode, setItemCode] = useState('')
  const [name, setName] = useState('')
  const [spec, setSpec] = useState('')
  const [itemType, setItemType] = useState('component')
  const [baseUom, setBaseUom] = useState('PCS')
  const [unitCostYuan, setUnitCostYuan] = useState('')
  const [factoryId, setFactoryId] = useState('FAC-SZ-01')
  const [sourceKey, setSourceKey] = useState('')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)

  // CSV preview
  const [csvText, setCsvText] = useState(SAMPLE_CSV)
  const [preview, setPreview] = useState<CsvPreviewResult | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [committing, setCommitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setTab(mode)
    setPreview(null)
    if (mode === 'create') {
      setItemCode('')
      setName('')
      setSpec('')
      setItemType('component')
      setBaseUom('PCS')
      setUnitCostYuan('')
      setFactoryId('FAC-SZ-01')
      setSourceKey('')
      setNotes('')
    }
  }, [open, mode])

  async function handleCreateItem(e: React.FormEvent) {
    e.preventDefault()
    if (!itemCode.trim() || !name.trim()) {
      void showToast('warning', locale === 'en' ? 'Code and name are required' : '请填写物料编码与名称')
      return
    }
    setSaving(true)
    try {
      const cents =
        canViewCost && unitCostYuan.trim() !== ''
          ? Math.round(Number(unitCostYuan) * 100)
          : 0
      await createItem({
        itemCode: itemCode.trim(),
        name: name.trim(),
        spec: spec.trim(),
        itemType,
        baseUomCode: baseUom,
        unitCostCents: Number.isFinite(cents) && cents >= 0 ? cents : 0,
        defaultFactoryId: factoryId,
        sourceKey: sourceKey.trim(),
        notes: notes.trim(),
      })
      void showToast('success', locale === 'en' ? 'Item created' : '物料已创建')
      onChanged()
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handlePreview() {
    if (!csvText.trim()) return
    setPreviewing(true)
    try {
      const res = await previewItemsCsv(csvText)
      setPreview(res)
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setPreviewing(false)
    }
  }

  async function handleCommit() {
    if (!csvText.trim()) return
    setCommitting(true)
    try {
      const res = await commitItemsCsv(csvText)
      void showToast(
        'success',
        locale === 'en'
          ? `Imported ${res.importedCount} items (${res.skippedCount} duplicates skipped)`
          : `成功入库 ${res.importedCount} 条物料（跳过重复 ${res.skippedCount} 条）`,
      )
      onChanged()
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setCommitting(false)
    }
  }

  function handleFilePick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result)
        setPreview(null)
      }
    }
    reader.readAsText(file, 'utf-8')
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={tab === 'create' ? t('newItem') : t('csvPreviewTitle')}
      subtitle={
        tab === 'create'
          ? locale === 'en'
            ? 'Register a part, subassembly, phantom, or raw material'
            : '维护成品、半成品、标准件、虚拟件与原材料主数据'
          : locale === 'en'
            ? 'UTF-8 BOM CSV preview with source_key deduplication and downloadable error sheet'
            : '支持来源键自动去重、错误行定位下载与分批提交'
      }
      widthClass="md:max-w-[640px]"
      footer={
        tab === 'create' ? (
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs md:text-[13px] font-medium text-[var(--text)]"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              form="bom-item-form"
              disabled={saving}
              className="inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs md:text-[13px] font-medium text-white bom-hover-primary disabled:opacity-50"
            >
              {saving ? t('loading') : t('save')}
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handlePreview}
              disabled={previewing}
              className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3.5 text-xs md:text-[13px] font-medium text-[var(--text)]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              {previewing ? t('loading') : locale === 'en' ? 'Validate Preview' : '校验预览'}
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3.5 text-xs md:text-[13px] font-medium text-[var(--text)]"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                onClick={handleCommit}
                disabled={committing || !preview || preview.validCount === 0}
                className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs md:text-[13px] font-medium text-white bom-hover-primary disabled:opacity-50"
              >
                {committing ? t('loading') : t('csvCommitBtn')}
              </button>
            </div>
          </div>
        )
      }
    >
      <div className="mb-4 inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
        <button
          type="button"
          onClick={() => setTab('create')}
          className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
            tab === 'create'
              ? 'bg-[var(--segment)] text-[var(--text)]'
              : 'text-[var(--text-2)] hover:text-[var(--text)]'
          }`}
          style={tab === 'create' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
        >
          {t('newItem')}
        </button>
        <button
          type="button"
          onClick={() => setTab('csv')}
          className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
            tab === 'csv'
              ? 'bg-[var(--segment)] text-[var(--text)]'
              : 'text-[var(--text-2)] hover:text-[var(--text)]'
          }`}
          style={tab === 'csv' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
        >
          {t('importCsv')}
        </button>
      </div>

      {tab === 'create' ? (
        <form id="bom-item-form" onSubmit={handleCreateItem} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'en' ? 'Item Code' : '物料编码'} *
              </label>
              <input
                value={itemCode}
                onChange={(e) => setItemCode(e.target.value)}
                placeholder="e.g. BRKT-AL-02"
                className="bom-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'en' ? 'Item Name' : '物料名称'} *
              </label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={locale === 'en' ? 'CNC Bracket' : 'CNC 铝合金支架'}
                className="bom-input"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'en' ? 'Specification' : '规格型号'}
            </label>
            <input
              value={spec}
              onChange={(e) => setSpec(e.target.value)}
              placeholder="6061-T6 阳极氧化"
              className="bom-input"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'en' ? 'Type' : '物料类型'}
              </label>
              <AppSelect
                value={itemType}
                onValueChange={setItemType}
                options={[
                  { value: 'finished', label: t('typeFinished') },
                  { value: 'subassembly', label: t('typeSubassembly') },
                  { value: 'component', label: t('typeComponent') },
                  { value: 'raw', label: t('typeRaw') },
                  { value: 'phantom', label: t('typePhantom') },
                  { value: 'optional', label: t('typeOptional') },
                ]}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'en' ? 'Base UOM' : '主计量单位'}
              </label>
              <AppSelect
                value={baseUom}
                onValueChange={setBaseUom}
                options={uoms.map((u) => ({
                  value: u.code,
                  label: `${u.code} (${locale === 'en' ? u.nameEn : u.nameZh})`,
                }))}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'en' ? 'Default Factory' : '默认工厂'}
              </label>
              <AppSelect
                value={factoryId}
                onValueChange={setFactoryId}
                options={[
                  { value: 'FAC-SZ-01', label: '深圳一厂' },
                  { value: 'FAC-SZ-02', label: '深圳二厂' },
                  { value: 'FAC-SUZ-01', label: '苏州制造中心' },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {canViewCost ? (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'en' ? 'Standard Cost (CNY)' : '标准单价（元）'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={unitCostYuan}
                  onChange={(e) => setUnitCostYuan(e.target.value)}
                  placeholder="0.00"
                  className="bom-input tabular-nums"
                />
              </div>
            ) : null}
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'en' ? 'Source Key (dedup)' : '外部来源键（防重）'}
              </label>
              <input
                value={sourceKey}
                onChange={(e) => setSourceKey(e.target.value)}
                placeholder="ERP-PART-001"
                className="bom-input"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'en' ? 'Notes' : '备注'}
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="bom-textarea"
            />
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]">
              <Upload className="h-3.5 w-3.5" />
              {locale === 'en' ? 'Load .csv File' : '选择本地 CSV 文件'}
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={handleFilePick}
                className="hidden"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setCsvText(SAMPLE_CSV)
                setPreview(null)
              }}
              className="text-xs font-medium text-[var(--primary-text)] hover:underline"
            >
              {locale === 'en' ? 'Load Demo Sample (with duplicate key)' : '填入演示样本（含重复来源键）'}
            </button>
          </div>

          <textarea
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value)
              setPreview(null)
            }}
            rows={7}
            className="bom-textarea font-mono text-xs"
          />

          {preview ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--fill-subtle)] px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-3 tabular-nums">
                  <span className="font-medium text-[var(--primary-text)]">
                    {locale === 'en' ? 'Valid:' : '可导入:'} {preview.validCount}
                  </span>
                  <span className="font-medium text-[var(--warning-text)]">
                    {locale === 'en' ? 'Duplicates:' : '重复跳过:'} {preview.duplicateCount}
                  </span>
                  <span className="font-medium text-[var(--danger-text)]">
                    {locale === 'en' ? 'Errors:' : '错误:'} {preview.errorCount}
                  </span>
                </div>
                {preview.errorCsvUrl ? (
                  <button
                    type="button"
                    onClick={() =>
                      void downloadFileSafe(preview.errorCsvUrl!, 'items-import-errors.csv')
                    }
                    className="inline-flex items-center gap-1 font-medium text-[var(--danger-text)] hover:underline"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t('downloadErrorCsv')}
                  </button>
                ) : null}
              </div>

              <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                {preview.rows.map((r) => (
                  <div key={r.rowNo} className="flex items-start justify-between gap-3 px-3 py-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--text)]">
                        #{r.rowNo} · {r.itemCode || '(空)'} {r.name}
                      </div>
                      <div className="text-[var(--text-3)]">
                        {r.sourceKey ? `Key: ${r.sourceKey} · ` : ''}
                        {r.baseUomCode} · {r.factoryId}
                      </div>
                      {r.error ? (
                        <div className="mt-0.5 text-[var(--danger-text)]">{r.error}</div>
                      ) : null}
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        r.status === 'valid'
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : r.status.startsWith('duplicate')
                            ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                            : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                      }`}
                    >
                      {r.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </DrawerShell>
  )
}
