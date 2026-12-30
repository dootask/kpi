import { useEffect, useState } from 'react'
import { Download, FileSpreadsheet, Upload } from 'lucide-react'
import { DrawerShell } from '@/components/DrawerShell'
import { api } from '@/lib/api'
import { confirmAction, downloadFileSafe, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { CsvImportPreview } from '@/lib/types'

interface Props {
  open: boolean
  onClose: () => void
  onImported: () => void
}

const SAMPLE_CSV = `code,name,instrument_type,range_display,unit,resolution,accuracy_class,tolerance_plus,department,location,owner_name,cycle_days,next_due_date,source_key
00142,精密针规组,gauge_block,0.50–10.00 mm,mm,0.001,0级,0.002,精密机加部,深圳一厂 · 计量室,周工,365,2027-06-30,IMP-2026-001
CAL-SZ-0315,数显千分尺,micrometer,25–50 mm,mm,0.001,0级,0.004,装配质量部,深圳一厂 · 总装检测,陈工,365,2027-07-15,IMP-2026-002
CAL-SZ-0142,重复编号示例,caliper,0–150 mm,mm,0.01,1级,0.03,精密机加部,深圳一厂,周工,365,2027-04-18,IMP-2026-003`

export default function ImportCsvDrawer({ open, onClose, onImported }: Props) {
  const { locale } = useI18n()
  const zh = locale === 'zh'
  const [csvText, setCsvText] = useState('')
  const [preview, setPreview] = useState<CsvImportPreview | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) {
      const t = window.setTimeout(() => {
        setCsvText('')
        setPreview(null)
      }, 220)
      return () => window.clearTimeout(t)
    }
  }, [open])

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      setCsvText(String(reader.result ?? ''))
      setPreview(null)
    }
    reader.readAsText(file, 'utf-8')
  }

  async function handlePreview() {
    if (!csvText.trim()) {
      void showToast(
        'warning',
        zh ? '请先粘贴 CSV 或上传文件' : 'Paste CSV or choose a file first',
      )
      return
    }
    setBusy(true)
    try {
      const res = await api.previewCsvImport(csvText)
      setPreview(res)
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleCommit() {
    if (!preview || preview.validCount <= 0) return
    const ok = await confirmAction({
      title: zh ? '确认批量导入设备台账' : 'Confirm Batch CSV Import',
      content: zh
        ? `即将导入 ${preview.validCount} 台有效量检具（跳过 ${preview.errorCount} 条错误行），是否继续？`
        : `Import ${preview.validCount} valid instruments (skipping ${preview.errorCount} error rows)?`,
      okType: 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await api.commitCsvImport(csvText)
      void showToast(
        'success',
        zh
          ? `成功导入 ${res.importedCount} 台设备`
          : `Imported ${res.importedCount} instruments`,
      )
      onImported()
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={zh ? '批量导入量检具（CSV）' : 'Import Instruments (CSV)'}
      subtitle={
        zh
          ? '支持 UTF-8 BOM、保留前导零、重复编号与来源键拦截、错误行导出'
          : 'UTF-8 BOM supported, preserves leading zeros, detects duplicate codes & source keys'
      }
      widthClass="md:max-w-[660px]"
      footer={
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setCsvText(SAMPLE_CSV)
              setPreview(null)
            }}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            {zh ? '载入示例模板' : 'Load Sample'}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePreview}
              disabled={busy}
              className="inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] disabled:opacity-60"
            >
              {zh ? '校验预览' : 'Preview'}
            </button>
            <button
              type="button"
              onClick={handleCommit}
              disabled={busy || !preview || preview.validCount === 0}
              className="inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors cal-hover-primary disabled:opacity-50"
            >
              {zh ? '提交导入' : 'Commit Import'}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--fill-subtle)] px-3.5 py-2.5 text-xs text-[var(--text-2)]">
          <span>
            {zh
              ? '列顺序：code, name, instrument_type, range_display, unit, resolution, accuracy_class, tolerance_plus, department, location, owner_name, cycle_days, next_due_date, source_key'
              : 'Columns: code, name, instrument_type, range_display, unit, resolution, accuracy_class, tolerance_plus, department, location, owner_name, cycle_days, next_due_date, source_key'}
          </span>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-2.5 py-1.5 font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]">
            <Upload className="h-3.5 w-3.5" />
            <span>{zh ? '选择 CSV 文件' : 'Choose File'}</span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={handleFileChange}
            />
          </label>
        </div>

        <textarea
          className="cal-textarea min-h-[160px] font-mono text-xs"
          placeholder={
            zh
              ? '粘贴 UTF-8 CSV 内容，或点击左下角“载入示例模板”体验前导零保留与重复校验…'
              : 'Paste UTF-8 CSV content or load sample...'
          }
          value={csvText}
          onChange={(e) => {
            setCsvText(e.target.value)
            setPreview(null)
          }}
        />

        {preview ? (
          <div className="space-y-3 border-t border-[var(--separator)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3 text-xs">
                <span className="rounded-full bg-[var(--primary-soft)] px-2.5 py-1 font-medium text-[var(--primary-text)] tabular-nums">
                  {zh ? `可导入 ${preview.validCount} 行` : `Valid: ${preview.validCount}`}
                </span>
                <span className="rounded-full bg-[var(--danger-soft)] px-2.5 py-1 font-medium text-[var(--danger-text)] tabular-nums">
                  {zh ? `错误 ${preview.errorCount} 行` : `Errors: ${preview.errorCount}`}
                </span>
              </div>
              {preview.errorCount > 0 && preview.errorCsvUrl ? (
                <button
                  type="button"
                  onClick={() =>
                    void downloadFileSafe(
                      preview.errorCsvUrl!,
                      'calibrate-import-errors.csv',
                    )
                  }
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--link)] hover:underline"
                >
                  <Download className="h-3.5 w-3.5" />
                  {zh ? '下载错误行 CSV' : 'Download Error CSV'}
                </button>
              ) : null}
            </div>

            {preview.validRows.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[var(--text-2)]">
                  {zh ? '通过校验的行（前导零完整保留）' : 'Valid Rows'}
                </p>
                <div className="overflow-x-auto rounded-xl bg-[var(--fill-subtle)]">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                        <th className="py-2 pl-3 pr-2 whitespace-nowrap">#</th>
                        <th className="py-2 px-2 whitespace-nowrap">{zh ? '编号' : 'Code'}</th>
                        <th className="py-2 px-2 whitespace-nowrap">{zh ? '名称' : 'Name'}</th>
                        <th className="py-2 px-2 whitespace-nowrap">{zh ? '量程' : 'Range'}</th>
                        <th className="py-2 pl-2 pr-3 whitespace-nowrap">{zh ? '到期日' : 'Due'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--separator)]">
                      {preview.validRows.map((r) => (
                        <tr key={r.rowNo}>
                          <td className="py-2 pl-3 pr-2 tabular-nums text-[var(--text-3)]">
                            {r.rowNo}
                          </td>
                          <td className="py-2 px-2 font-mono font-medium">
                            {r.code}
                          </td>
                          <td className="py-2 px-2">{r.name}</td>
                          <td className="py-2 px-2 text-[var(--text-2)]">
                            {r.rangeDisplay}
                          </td>
                          <td className="py-2 pl-2 pr-3 tabular-nums text-[var(--text-2)]">
                            {r.nextDueDate || '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            {preview.errors.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[var(--danger-text)]">
                  {zh ? '被拦截的错误行' : 'Rejected Rows'}
                </p>
                <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--danger-soft)] px-3 py-1 text-xs">
                  {preview.errors.map((er) => (
                    <div
                      key={er.rowNo}
                      className="flex flex-wrap items-baseline justify-between gap-2 py-2"
                    >
                      <span className="font-mono font-medium text-[var(--danger-text)]">
                        #{er.rowNo} {er.code || '(空编号)'}
                      </span>
                      <span className="text-[var(--danger-text)]">{er.error}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </DrawerShell>
  )
}
