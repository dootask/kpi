import { useState } from 'react'
import { Download, Upload } from 'lucide-react'
import { RightDrawer } from '@/components/RightDrawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { ImportPreviewResult } from '@/lib/types'

interface CsvImportDrawerProps {
  open: boolean
  onClose: () => void
  onImported: () => void
}

const SAMPLE_CSV = `lot_no,lot_type,item_code,item_name,supplier_name,factory_name,mfg_date,qty,uom,source_system,external_id,source_version
LOT-AL-260501-01,incoming,MAT-AL6061,6061-T6 铝合金型材,华东铝业集团,深圳一厂,2026-05-01,300,kg,inventory,GRN-260501-01,1
LOT-BAT-260501-02,incoming,MAT-BAT-6S,6S 智能锂电池组,宁德新能源,深圳一厂,2026-05-01,120,pcs,inventory,GRN-260501-02,1`

export default function CsvImportDrawer({
  open,
  onClose,
  onImported,
}: CsvImportDrawerProps) {
  const { locale, t } = useI18n()
  const [csvText, setCsvText] = useState(SAMPLE_CSV)
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null)
  const [loading, setLoading] = useState(false)

  const handlePreview = async () => {
    setLoading(true)
    try {
      const res = await api.importPreview(csvText)
      setPreview(res)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  const handleCommit = async () => {
    if (!preview || preview.valid_count === 0) return
    setLoading(true)
    try {
      const res = await api.importCommit(preview.rows)
      await showToast(
        'success',
        locale === 'zh'
          ? `批量导入完成：新建 ${res.created} 条，跳过 ${res.skipped} 条`
          : `Import committed: ${res.created} created, ${res.skipped} skipped`,
      )
      setPreview(null)
      onImported()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  const handleDownloadErrors = () => {
    if (!preview?.error_csv_text) return
    const blob = new Blob([preview.error_csv_text], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'trace-import-errors.csv'
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={locale === 'zh' ? 'CSV 批量建批导入' : 'CSV Lot Import'}
      subtitle={locale === 'zh' ? '支持 UTF-8 BOM / GBK 预览校验、来源键去重与错误行下载' : 'UTF-8 BOM preview, source deduplication, error CSV'}
      footer={
        <div className="flex items-center justify-between gap-2">
          <div>
            {preview?.error_csv_text ? (
              <button
                type="button"
                onClick={handleDownloadErrors}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{locale === 'zh' ? '下载错误行 CSV' : 'Download Errors'}</span>
              </button>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void handlePreview()}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)]"
            >
              {locale === 'zh' ? '预校验' : 'Preview'}
            </button>
            <button
              type="button"
              disabled={loading || !preview || preview.valid_count === 0}
              onClick={() => void handleCommit()}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white disabled:opacity-50"
            >
              {locale === 'zh'
                ? `提交入账 (${preview?.valid_count ?? 0})`
                : `Commit (${preview?.valid_count ?? 0})`}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <span className="text-xs text-[var(--text-2)]">
            {locale === 'zh' ? '粘贴 CSV 内容或选择本地文件：' : 'Paste CSV text or select file:'}
          </span>
          <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)]">
            <Upload className="h-3.5 w-3.5" />
            <span>{locale === 'zh' ? '选择 CSV 文件' : 'Choose CSV'}</span>
            <input
              type="file"
              accept=".csv,.txt"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (!f) return
                const reader = new FileReader()
                reader.onload = () => setCsvText(String(reader.result || ''))
                reader.readAsText(f)
              }}
            />
          </label>
        </div>

        <textarea
          rows={6}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          className="trace-textarea font-mono text-xs"
        />

        {preview ? (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
              <span>{locale === 'zh' ? `总计 ${preview.total_rows}` : `Total ${preview.total_rows}`}</span>
              <span className="font-medium text-[var(--primary-text)]">
                {locale === 'zh' ? `可导入 ${preview.valid_count}` : `Valid ${preview.valid_count}`}
              </span>
              <span className="text-[var(--warning-text)]">
                {locale === 'zh' ? `重复跳过 ${preview.duplicate_count}` : `Dup ${preview.duplicate_count}`}
              </span>
              <span className="text-[var(--danger-text)]">
                {locale === 'zh' ? `错误 ${preview.error_count}` : `Error ${preview.error_count}`}
              </span>
            </div>
            <div className="space-y-1.5">
              {preview.rows.map((r) => (
                <div
                  key={r.row_num}
                  className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs ${
                    r.status === 'error'
                      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                      : r.status === 'duplicate'
                        ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                        : 'bg-[var(--fill-subtle)] text-[var(--text)]'
                  }`}
                >
                  <div className="min-w-0 truncate">
                    <span className="mr-2 font-mono">#{r.row_num}</span>
                    <span className="font-semibold">{r.lot_no || '—'}</span>
                    <span className="ml-2">{r.item_name}</span>
                  </div>
                  <div className="shrink-0 text-right">
                    {r.error ? r.error : `${r.qty} ${r.uom}`}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </RightDrawer>
  )
}
