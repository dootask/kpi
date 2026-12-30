import { useState } from 'react'
import { Download, FileSpreadsheet, Upload } from 'lucide-react'
import { RightDrawer } from '@/components/RightDrawer'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { ImportPreviewResponse } from '@/lib/types'

interface Props {
  open: boolean
  onClose: () => void
  onImported: () => void
}

const SAMPLE_CSV = `source_key,title,severity,source_type,product_code,product_name,lot_no,factory_name,defect_qty,owner_name,due_date
IMP-2026-01,电调散热片装配间隙偏大,S2,inspect,P-DRONE-01,工业巡检无人机机架,LOT-SZ-260419,深圳一厂,35,林敏,2026-05-18
IMP-2026-02,外箱扫码标签模糊,S4,audit,P-PACK-03,航运防震包装箱,LOT-HZ-260418,惠州二厂,12,许航,2026-05-25`

export default function CsvImportDrawer({ open, onClose, onImported }: Props) {
  const { t, locale } = useI18n()
  const [csvText, setCsvText] = useState(SAMPLE_CSV)
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [committing, setCommitting] = useState(false)

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const text = await file.text()
    setCsvText(text)
    setPreview(null)
  }

  const handlePreview = async () => {
    if (!csvText.trim()) return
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

  const handleDownloadErrors = () => {
    if (!preview?.error_csv_base64) return
    const bin = atob(preview.error_csv_base64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const blob = new Blob([bytes], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'qms-import-errors.csv'
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const handleCommit = async () => {
    if (!preview || preview.valid_rows.length === 0) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '确认批量导入质量单' : 'Confirm Batch Import',
      message:
        locale === 'zh'
          ? `即将导入 ${preview.valid_rows.length} 条有效质量问题单（自动跳过 ${preview.error_rows.length} 条错误或重复来源键行），是否继续？`
          : `Import ${preview.valid_rows.length} valid quality cases (${preview.error_rows.length} error/duplicate rows skipped)?`,
    })
    if (!ok) return
    setCommitting(true)
    try {
      const res = await api.importCommit(preview.valid_rows)
      await showToast(
        'success',
        locale === 'zh'
          ? `导入完成：新增 ${res.inserted_count} 条，跳过 ${res.skipped_count} 条`
          : `Imported ${res.inserted_count} cases (${res.skipped_count} skipped)`,
      )
      setPreview(null)
      onClose()
      onImported()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setCommitting(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={t.policies.importTitle}
      subtitle={t.policies.importDesc}
      widthClass="md:w-[640px]"
      footer={
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handlePreview}
            disabled={loading || !csvText.trim()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3.5 text-sm font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] disabled:opacity-50"
          >
            <FileSpreadsheet className="h-4 w-4" />
            {loading ? t.app.loading : locale === 'zh' ? '校验并预览' : 'Validate & Preview'}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3.5 text-sm font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              disabled={!preview || preview.valid_rows.length === 0 || committing}
              onClick={handleCommit}
              className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-sm font-medium text-white hover:bg-[var(--brand-hover)] disabled:opacity-50"
            >
              {committing
                ? t.app.loading
                : locale === 'zh'
                  ? `提交导入 (${preview?.valid_rows.length ?? 0})`
                  : `Commit (${preview?.valid_rows.length ?? 0})`}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]">
            <Upload className="h-3.5 w-3.5" />
            <span>{locale === 'zh' ? '选择 CSV 文件' : 'Upload CSV File'}</span>
            <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleFileChange} />
          </label>
          <span className="text-xs text-[var(--text-3)]">
            {locale === 'zh'
              ? '支持字段：source_key, title, severity, source_type, product_code, lot_no, factory_name, defect_qty, owner_name, due_date'
              : 'Columns: source_key, title, severity, source_type, product_code, lot_no, factory_name, defect_qty, owner_name, due_date'}
          </span>
        </div>

        <textarea
          rows={7}
          className="qms-textarea font-mono text-xs"
          value={csvText}
          onChange={(e) => {
            setCsvText(e.target.value)
            setPreview(null)
          }}
        />

        {preview ? (
          <div className="space-y-3 border-t border-[var(--separator)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-3">
                <span className="text-[var(--text-2)]">
                  {locale === 'zh' ? `总计 ${preview.total_rows} 行` : `Total ${preview.total_rows}`}
                </span>
                <span className="font-medium text-[var(--primary-text)]">
                  {locale === 'zh'
                    ? `有效 ${preview.valid_rows.length} 行`
                    : `Valid ${preview.valid_rows.length}`}
                </span>
                <span className="font-medium text-[var(--danger-text)]">
                  {locale === 'zh'
                    ? `错误/重复 ${preview.error_rows.length} 行`
                    : `Errors ${preview.error_rows.length}`}
                </span>
              </div>
              {preview.error_csv_base64 ? (
                <button
                  type="button"
                  onClick={handleDownloadErrors}
                  className="inline-flex h-7 items-center gap-1 rounded-md bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                >
                  <Download className="h-3.5 w-3.5" />
                  {locale === 'zh' ? '下载错误行 CSV' : 'Download Error CSV'}
                </button>
              ) : null}
            </div>

            {preview.error_rows.length > 0 ? (
              <div className="space-y-1.5 rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
                {preview.error_rows.map((er) => (
                  <div key={er.row_no}>
                    <span className="font-semibold">
                      {locale === 'zh' ? `第 ${er.row_no} 行：` : `Row ${er.row_no}: `}
                    </span>
                    <span>{er.reason}</span>
                  </div>
                ))}
              </div>
            ) : null}

            {preview.valid_rows.length > 0 ? (
              <div className="overflow-x-auto rounded-xl bg-[var(--fill-subtle)]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--separator)] text-[var(--text-3)]">
                    <tr>
                      <th className="py-2 pl-3 pr-2 whitespace-nowrap">#</th>
                      <th className="px-2 py-2 whitespace-nowrap">{t.table.severity}</th>
                      <th className="px-2 py-2 whitespace-nowrap">{t.table.title}</th>
                      <th className="px-2 py-2 pr-3 whitespace-nowrap">{locale === 'zh' ? '批次' : 'Lot'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {preview.valid_rows.map((r) => (
                      <tr key={r.row_no}>
                        <td className="py-2 pl-3 pr-2 tabular-nums text-[var(--text-3)]">{r.row_no}</td>
                        <td className="px-2 py-2 font-semibold">{r.severity}</td>
                        <td className="px-2 py-2">{r.title}</td>
                        <td className="px-2 py-2 pr-3 font-mono text-[var(--text-2)]">{r.lot_no || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </RightDrawer>
  )
}
