import { useState } from 'react'
import { FileUp, CheckCircle2, AlertCircle } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { ImportRun } from '@/lib/types'

const SAMPLE_CSV = `source_key,product_code,style_code,title,brand,category_code,sku_code,color,capacity,barcode,title_en,material_zh,material_en,ref_price
CUP-W-350,SPU-CUP-001,000012,轻旅保温杯,栖物家居,CAT-THERMOS,CUP-W-350,砂白,350ml,0691234567898,Light Travel Insulated Tumbler - Sand White 350ml,316食品级不锈钢,316 Food-Grade Stainless Steel,129.00
CUP-G-500,SPU-CUP-001,000012,轻旅保温杯,栖物家居,CAT-THERMOS,CUP-G-500,松绿,500ml,0691234567928,Light Travel Insulated Tumbler - Pine Green 500ml,316食品级不锈钢,316 Food-Grade Stainless Steel,149.00`

export default function ImportCsvDrawer({
  open,
  onOpenChange,
  onCommitted,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCommitted: () => void
}) {
  const { t, locale } = useI18n()
  const [filename, setFilename] = useState('catalog-import.csv')
  const [csvText, setCsvText] = useState(SAMPLE_CSV)
  const [preview, setPreview] = useState<ImportRun | null>(null)
  const [busy, setBusy] = useState(false)

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setFilename(f.name)
    const txt = await f.text()
    setCsvText(txt)
    setPreview(null)
  }

  const handlePreview = async () => {
    setBusy(true)
    try {
      const run = await api.previewImport({ filename, csv_data: csvText })
      setPreview(run)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Preview failed')
    } finally {
      setBusy(false)
    }
  }

  const handleCommit = async () => {
    if (!preview) return
    const ok = await confirmAction({
      title: t('importCsv'),
      content: locale === 'zh'
        ? `确认提交 ${preview.valid_rows} 条有效商品/SKU 记录？同源键重复导入将幂等更新，不会新建重复 SKU。`
        : `Commit ${preview.valid_rows} validated rows idempotently?`,
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await api.commitImport(preview.id)
      setPreview(res)
      void showToast(
        'success',
        locale === 'zh'
          ? `导入完成：新增 ${res.created_count}，更新 ${res.updated_count}`
          : `Committed: ${res.created_count} created, ${res.updated_count} updated`,
      )
      onCommitted()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Commit failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      sizeClassName="md:max-w-[640px]"
      title={t('importCsv')}
      description={locale === 'zh' ? 'UTF-8 BOM 安全解析，严格保留前导零款号与条码' : 'UTF-8 BOM safe, preserves leading zeros'}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] cat-hover-fill"
          >
            {t('close')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handlePreview()}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] cat-hover-fill"
          >
            {locale === 'zh' ? '预检校验' : 'Preview & Validate'}
          </button>
          {preview && preview.status === 'previewed' && preview.error_rows === 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCommit()}
              className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white cat-hover-primary"
            >
              {locale === 'zh' ? `确认提交 (${preview.valid_rows} 行)` : `Commit (${preview.valid_rows})`}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] cat-hover-fill">
            <FileUp className="h-3.5 w-3.5" />
            <span>{locale === 'zh' ? '选择 CSV 文件' : 'Choose CSV File'}</span>
            <input type="file" accept=".csv,text/csv" onChange={handleFile} className="hidden" />
          </label>
          <span className="font-mono text-xs text-[var(--text-3)]">{filename}</span>
        </div>

        <textarea
          rows={8}
          value={csvText}
          onChange={(e) => {
            setCsvText(e.target.value)
            setPreview(null)
          }}
          className="cat-textarea font-mono text-xs"
        />

        {preview && (
          <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <StatusBadge tone={preview.error_rows === 0 ? 'primary' : 'danger'}>
                {preview.error_rows === 0 ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : (
                  <AlertCircle className="h-3 w-3" />
                )}
                <span>
                  {locale === 'zh'
                    ? `共 ${preview.total_rows} 行 · 有效 ${preview.valid_rows} · 错误 ${preview.error_rows}`
                    : `${preview.total_rows} total · ${preview.valid_rows} valid · ${preview.error_rows} errors`}
                </span>
              </StatusBadge>
              {preview.status === 'committed' && (
                <StatusBadge tone="info">
                  {locale === 'zh'
                    ? `已提交：新增 ${preview.created_count} / 更新 ${preview.updated_count}`
                    : `Committed: ${preview.created_count} created / ${preview.updated_count} updated`}
                </StatusBadge>
              )}
            </div>
            {preview.rows && preview.rows.length > 0 && (
              <div className="max-h-56 overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                      <th className="py-1.5 pr-2">#</th>
                      <th className="px-2 py-1.5">SKU</th>
                      <th className="px-2 py-1.5">{t('styleCode')}</th>
                      <th className="px-2 py-1.5">{locale === 'zh' ? '条码' : 'Barcode'}</th>
                      <th className="py-1.5 pl-2">{locale === 'zh' ? '校验' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {preview.rows.map((r) => (
                      <tr key={r.row_num}>
                        <td className="py-1.5 pr-2 tabular-nums text-[var(--text-3)]">{r.row_num}</td>
                        <td className="px-2 py-1.5 font-mono">{r.raw.sku_code}</td>
                        <td className="px-2 py-1.5 font-mono">{r.raw.style_code}</td>
                        <td className="px-2 py-1.5 font-mono">{r.raw.barcode}</td>
                        <td className="py-1.5 pl-2">
                          <StatusBadge tone={r.status === 'valid' ? 'primary' : 'danger'}>
                            {r.error_message || r.action_taken || r.status}
                          </StatusBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </Drawer>
  )
}
