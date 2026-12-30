import { useState } from 'react'
import { AlertCircle, CheckCircle2, FileSpreadsheet } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { csApi } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { ImportPreviewResult } from '@/lib/types'

const SAMPLE_CUSTOMERS_CSV = `external_key,name,segment,product_key,start_on,end_on,currency,reference_amount_minor
CTR-DEMO-101,清澜医疗科技,enterprise,project-collab,2027-01-01,2027-12-31,CNY,4200000
CTR-DEMO-102,南山精密仪器,growth,field-ops,2027-02-01,2028-01-31,CNY,2600000`

const SAMPLE_METRICS_CSV = `service_id,metric_key,period,value_scaled,source_key
svc_lanyu_ops,activity,2026-12,72,lanyu_act_202612`

export default function CsvImportDrawer({
  open,
  onClose,
  onCommitted,
}: {
  open: boolean
  onClose: () => void
  onCommitted: () => void
}) {
  const { t } = useLocale()
  const [kind, setKind] = useState<'customers' | 'metrics'>('customers')
  const [csvText, setCsvText] = useState(SAMPLE_CUSTOMERS_CSV)
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null)
  const [loading, setLoading] = useState(false)

  function handleKindChange(next: string) {
    const k = next === 'metrics' ? 'metrics' : 'customers'
    setKind(k)
    setPreview(null)
    setCsvText(k === 'customers' ? SAMPLE_CUSTOMERS_CSV : SAMPLE_METRICS_CSV)
  }

  async function handlePreview() {
    setLoading(true)
    try {
      const res = await csApi.previewImport(kind, csvText)
      setPreview(res)
      if (res.error_rows > 0) {
        void showToast(
          'warning',
          t(`预检发现 ${res.error_rows} 条错误行`, `Found ${res.error_rows} invalid rows`),
        )
      } else {
        void showToast(
          'success',
          t(`预检通过，共 ${res.valid_rows} 行可提交`, `${res.valid_rows} valid rows ready`),
        )
      }
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  async function handleCommit() {
    if (!preview) return
    setLoading(true)
    try {
      const res = await csApi.commitImport(preview.id)
      void showToast(
        'success',
        t(
          `导入完成：成功 ${res.committed_rows} 行，跳过 ${res.skipped_rows} 行`,
          `Committed ${res.committed_rows}, skipped ${res.skipped_rows}`,
        ),
      )
      setPreview(null)
      onCommitted()
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={t('CSV 批量导入预检与提交', 'CSV Import Preview & Commit')}
      subtitle={t(
        '先逐行预检校验，零错误行后幂等提交入库',
        'Validate rows before idempotent batch commit',
      )}
      widthClass="md:w-[620px]"
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 md:h-8 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] cs-hover-fill"
          >
            {t('关闭', 'Close')}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void handlePreview()}
            className="h-10 md:h-8 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] cs-hover-fill disabled:opacity-50"
          >
            {t('执行预检', 'Run Preview')}
          </button>
          <button
            type="button"
            disabled={loading || !preview || preview.error_rows > 0 || preview.valid_rows === 0}
            onClick={() => void handleCommit()}
            className="h-10 md:h-8 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white cs-hover-primary disabled:opacity-50"
          >
            {t('确认提交批次', 'Commit Batch')}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {t('导入模板类型', 'Import Template')}
          </label>
          <AppSelect
            value={kind}
            onValueChange={handleKindChange}
            options={[
              {
                value: 'customers',
                label: t('已成交客户建档 (customers)', 'Post-Sale Customers'),
              },
              {
                value: 'metrics',
                label: t('健康指标观察值 (metrics)', 'Health Metric Observations'),
              },
            ]}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('CSV 数据（UTF-8）', 'CSV Payload (UTF-8)')}
            </label>
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-3)]">
              <FileSpreadsheet className="h-3.5 w-3.5" />
              {t('同来源键自动幂等防重', 'Idempotent by source key')}
            </span>
          </div>
          <textarea
            className="cs-textarea min-h-[160px] font-mono text-xs"
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value)
              setPreview(null)
            }}
          />
        </div>

        {preview ? (
          <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="font-medium text-[var(--text)]">
                {t(`总行数：${preview.total_rows}`, `Total: ${preview.total_rows}`)}
              </span>
              <span className="inline-flex items-center gap-1 text-[var(--primary-text)]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {t(`有效：${preview.valid_rows}`, `Valid: ${preview.valid_rows}`)}
              </span>
              <span className="inline-flex items-center gap-1 text-[var(--danger-text)]">
                <AlertCircle className="h-3.5 w-3.5" />
                {t(`错误：${preview.error_rows}`, `Errors: ${preview.error_rows}`)}
              </span>
            </div>
            {preview.errors.length > 0 ? (
              <div className="space-y-1.5">
                {preview.errors.map((err, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger-text)]"
                  >
                    {t(`第 ${err.row} 行：${err.message}`, `Row ${err.row}: ${err.message}`)}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </DrawerShell>
  )
}
