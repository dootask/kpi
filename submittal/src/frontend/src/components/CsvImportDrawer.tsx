import { useState } from 'react'
import { FileSpreadsheet } from 'lucide-react'
import { commitCSVImport, previewCSVImport } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { CSVPreviewResult } from '@/lib/types'
import { Drawer } from '@/components/Drawer'

interface Props {
  open: boolean
  onClose: () => void
  onImported: () => void
}

const SAMPLE_CSV = `submittal_no,source_key,title,project_code,project_name,submittal_type,discipline,spec_section,supplier,drawing_ref,applicable_zones
SUB-TH-260512-031,IMP-031,A1塔楼消防应急灯具样品报审,TH-2026,天河智谷二期,sample,fire,GB 17945-2024,盛安消防电气,E-FP-201 Rev.A,A1 塔楼公区
SUB-TH-260512-032,IMP-032,地下室防水卷材材料报审,TH-2026,天河智谷二期,material,civil,GB 18242-2008,东方雨虹防水,S-WP-03 Rev.B,B1/B2 地下室外墙`

export default function CsvImportDrawer({ open, onClose, onImported }: Props) {
  const { locale, t } = useI18n()
  const [csvText, setCsvText] = useState('')
  const [preview, setPreview] = useState<CSVPreviewResult | null>(null)
  const [busy, setBusy] = useState(false)

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (!f) return
    const text = await f.text()
    setCsvText(text)
    setPreview(null)
  }

  const handlePreview = async () => {
    if (!csvText.trim()) {
      await showToast('warning', locale === 'zh' ? '请先粘贴或选择 CSV 文件' : 'Provide CSV data first')
      return
    }
    setBusy(true)
    try {
      const res = await previewCSVImport(csvText)
      setPreview(res)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleCommit = async () => {
    if (!csvText.trim()) return
    setBusy(true)
    try {
      const res = await commitCSVImport(csvText)
      await showToast(
        'success',
        locale === 'zh'
          ? `导入完成：新增 ${res.created} 条，跳过重复 ${res.skipped} 条，错误 ${res.failed} 条`
          : `Imported ${res.created}, skipped ${res.skipped}, failed ${res.failed}`,
      )
      setCsvText('')
      setPreview(null)
      onImported()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={locale === 'zh' ? 'CSV 批量导入技术报审' : 'Import Submittals (CSV)'}
      subtitle={
        locale === 'zh'
          ? '支持 UTF-8 BOM，预检校验字段与 source_key 去重后再入库'
          : 'UTF-8 BOM supported with validation preview and source_key deduplication'
      }
      widthClass="md:w-[620px]"
      footer={
        <>
          <button type="button" onClick={onClose} className="sub-btn-secondary">
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={busy || !csvText.trim()}
            onClick={handlePreview}
            className="sub-btn-secondary"
          >
            {locale === 'zh' ? '校验预览' : 'Preview'}
          </button>
          <button
            type="button"
            disabled={busy || !preview || preview.validRows === 0}
            onClick={handleCommit}
            className="sub-btn-primary"
          >
            {locale === 'zh'
              ? `确认导入 (${preview?.validRows ?? 0})`
              : `Import (${preview?.validRows ?? 0})`}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3">
          <div className="flex items-center gap-2 text-xs text-[var(--text-2)]">
            <FileSpreadsheet className="h-4 w-4 text-[var(--primary-text)]" />
            <span>
              {locale === 'zh'
                ? '可上传 UTF-8 CSV 文件或载入示例数据'
                : 'Upload UTF-8 CSV file or load sample template'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setCsvText(SAMPLE_CSV)
                setPreview(null)
              }}
              className="rounded-lg bg-[var(--fill-button)] px-2.5 py-1 text-xs font-medium text-[var(--text)]"
            >
              {locale === 'zh' ? '填入示例' : 'Load Sample'}
            </button>
            <label className="cursor-pointer rounded-lg bg-[var(--primary-soft)] px-2.5 py-1 text-xs font-medium text-[var(--primary-text)]">
              {locale === 'zh' ? '选择 CSV' : 'Pick CSV'}
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={handleFile}
              />
            </label>
          </div>
        </div>

        <textarea
          rows={7}
          className="sub-textarea font-mono text-xs"
          value={csvText}
          onChange={(e) => {
            setCsvText(e.target.value)
            setPreview(null)
          }}
          placeholder="submittal_no,source_key,title,project_code,project_name,submittal_type,discipline,..."
        />

        {preview && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-[var(--primary-soft)] p-2.5 text-center">
                <div className="text-lg font-semibold tabular-nums text-[var(--primary-text)]">
                  {preview.validRows}
                </div>
                <div className="text-[11px] text-[var(--text-2)]">
                  {locale === 'zh' ? '可导入' : 'Valid'}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--warning-soft)] p-2.5 text-center">
                <div className="text-lg font-semibold tabular-nums text-[var(--warning-text)]">
                  {preview.duplicateRows}
                </div>
                <div className="text-[11px] text-[var(--text-2)]">
                  {locale === 'zh' ? '重复跳过' : 'Duplicates'}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--danger-soft)] p-2.5 text-center">
                <div className="text-lg font-semibold tabular-nums text-[var(--danger-text)]">
                  {preview.errorRows}
                </div>
                <div className="text-[11px] text-[var(--text-2)]">
                  {locale === 'zh' ? '格式错误' : 'Errors'}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              {preview.rows.map((r) => (
                <div
                  key={r.rowNumber}
                  className="flex items-start justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-[var(--text)]">
                      #{r.rowNumber} {r.data.title || '(无标题)'}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                      {r.data.submittalNo || '-'} · {r.data.projectName} · {r.data.discipline}
                    </div>
                    {r.errors.length > 0 && (
                      <div className="mt-1 text-[11px] text-[var(--danger-text)]">
                        {r.errors.join('; ')}
                      </div>
                    )}
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      r.errors.length > 0
                        ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                        : r.duplicate
                          ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                          : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    }`}
                  >
                    {r.errors.length > 0
                      ? locale === 'zh'
                        ? '错误'
                        : 'Error'
                      : r.duplicate
                        ? locale === 'zh'
                          ? '重复'
                          : 'Dup'
                        : locale === 'zh'
                          ? '有效'
                          : 'Valid'}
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
