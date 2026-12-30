import { useState } from 'react'
import { FileSpreadsheet, Upload } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { importOrdersCsv } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type { CSVImportResult } from '@/lib/types'

interface CsvImportDrawerProps {
  open: boolean
  onClose: () => void
  onImported: () => void
}

const SAMPLE_CSV = `source_key,title,customer_name,customer_contact,site_name,equipment_code,service_type,priority,sla_hours,timezone
imp-2605-001,新风机组季度滤网更换,星澜科技园,王磊,B栋 4F 空调室,PAU-B4,inspect,normal,6,Asia/Shanghai
imp-2605-002,配电柜红外测温巡检,海棠商厦,李娜,B1 变配电室,MDB-02,inspect,high,4,Asia/Shanghai`

export default function CsvImportDrawer({
  open,
  onClose,
  onImported,
}: CsvImportDrawerProps) {
  const { locale } = useT()
  const [csvText, setCsvText] = useState(SAMPLE_CSV)
  const [preview, setPreview] = useState<CSVImportResult | null>(null)
  const [busy, setBusy] = useState(false)

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      setCsvText(String(reader.result || ''))
      setPreview(null)
    }
    reader.readAsText(file, 'utf-8')
  }

  async function runPreview() {
    if (!csvText.trim()) return
    setBusy(true)
    try {
      const res = await importOrdersCsv(csvText, true)
      setPreview(res)
    } catch (e) {
      await showToast('error', String(e))
    } finally {
      setBusy(false)
    }
  }

  async function runImport() {
    if (!preview || preview.validRows === 0) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认批量导入工单？' : 'Confirm Batch CSV Import?',
      content:
        locale === 'zh'
          ? `即将导入 ${preview.validRows} 条有效工单（自动跳过 ${preview.duplicateCount} 条重复来源键与 ${preview.errorCount} 条错误行）。`
          : `Import ${preview.validRows} valid order(s), skipping ${preview.duplicateCount} duplicate(s) and ${preview.errorCount} error(s).`,
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await importOrdersCsv(csvText, false)
      setPreview(res)
      onImported()
      await showToast(
        'success',
        locale === 'zh'
          ? `成功导入 ${res.importedCount} 条外勤工单`
          : `Imported ${res.importedCount} order(s)`,
      )
    } catch (e) {
      await showToast('error', String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={locale === 'zh' ? 'CSV 批量导入工单' : 'Batch Import Orders (CSV)'}
      subtitle={
        locale === 'zh'
          ? '支持 UTF-8 BOM、导入前预检错误行与来源键自动去重'
          : 'Supports UTF-8 BOM, dry-run preview, error highlighting, and source_key dedup'
      }
      footer={
        <>
          <button type="button" onClick={onClose} className="fs-btn-secondary">
            {locale === 'zh' ? '关闭' : 'Close'}
          </button>
          <button
            type="button"
            disabled={busy || !csvText.trim()}
            onClick={runPreview}
            className="fs-btn-secondary"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            {locale === 'zh' ? '预检解析' : 'Preview'}
          </button>
          <button
            type="button"
            disabled={busy || !preview || preview.validRows === 0}
            onClick={runImport}
            className="fs-btn-primary"
          >
            <Upload className="h-3.5 w-3.5" />
            {locale === 'zh' ? '确认导入' : 'Import Valid Rows'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-2)]">
          <span>
            {locale === 'zh'
              ? '列头：source_key, title, customer_name, customer_contact, site_name, equipment_code, service_type, priority, sla_hours, timezone'
              : 'Columns: source_key, title, customer_name, customer_contact, site_name, equipment_code, service_type, priority, sla_hours, timezone'}
          </span>
          <label className="fs-btn-secondary cursor-pointer text-xs">
            <Upload className="h-3.5 w-3.5" />
            {locale === 'zh' ? '选择 CSV 文件' : 'Upload File'}
            <input type="file" accept=".csv,text/csv" onChange={handleFile} className="hidden" />
          </label>
        </div>

        <textarea
          rows={6}
          value={csvText}
          onChange={(e) => {
            setCsvText(e.target.value)
            setPreview(null)
          }}
          className="fs-textarea font-mono text-xs"
        />

        {preview && (
          <div className="space-y-3">
            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="rounded-xl bg-[var(--block-2)] p-2.5">
                <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '总行数' : 'Total'}</div>
                <div className="text-base font-semibold tabular-nums">{preview.totalRows}</div>
              </div>
              <div className="rounded-xl bg-[var(--primary-soft)] p-2.5">
                <div className="text-[11px] text-[var(--primary-text)]">{locale === 'zh' ? '有效' : 'Valid'}</div>
                <div className="text-base font-semibold tabular-nums text-[var(--primary-text)]">{preview.validRows}</div>
              </div>
              <div className="rounded-xl bg-[var(--warning-soft)] p-2.5">
                <div className="text-[11px] text-[var(--warning-text)]">{locale === 'zh' ? '去重跳过' : 'Duplicate'}</div>
                <div className="text-base font-semibold tabular-nums text-[var(--warning-text)]">{preview.duplicateCount}</div>
              </div>
              <div className="rounded-xl bg-[var(--danger-soft)] p-2.5">
                <div className="text-[11px] text-[var(--danger-text)]">{locale === 'zh' ? '错误行' : 'Errors'}</div>
                <div className="text-base font-semibold tabular-nums text-[var(--danger-text)]">{preview.errorCount}</div>
              </div>
            </div>

            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
              {preview.rows.map((r) => (
                <div key={r.rowNumber} className="flex items-start justify-between gap-2 px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--text)]">
                      #{r.rowNumber} · {r.title || '(空标题)'}
                    </div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {r.customerName} · {r.siteName} · {r.equipmentCode}
                      {r.error ? ` — ${r.error}` : ''}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      r.status === 'imported' || r.status === 'valid'
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : r.status === 'duplicate'
                          ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                          : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                    }`}
                  >
                    {r.orderNo || r.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Drawer>
  )
}
