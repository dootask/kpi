import { useMemo, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
} from 'lucide-react'
import { Drawer } from './Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { BatchImportItem, BatchImportResult } from '@/lib/types'
import { triggerBlobDownload } from '@/lib/zip'

const TEMPLATE_CSV = [
  'title,code,target_url,group_name,tags,utm_source,utm_medium,utm_campaign',
  '官网产品介绍页,prod-home,https://example.com/product,市场推广,官网|首页,wechat,poster,q3_launch',
  '渠道白皮书下载,,https://example.com/whitepaper,商务合作,白皮书|资料,email,newsletter,q3_partner',
].join('\r\n')

function parseCsvLine(line: string): string[] {
  const cols: string[] = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          cur += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        cur += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      cols.push(cur.trim())
      cur = ''
    } else {
      cur += ch
    }
  }
  cols.push(cur.trim())
  return cols
}

function parseCsvText(raw: string): BatchImportItem[] {
  const cleaned = raw.replace(/^\uFEFF/, '')
  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const items: BatchImportItem[] = []
  let headerChecked = false
  let rowNum = 0
  for (const line of lines) {
    const cols = parseCsvLine(line)
    if (!headerChecked) {
      headerChecked = true
      const c0 = (cols[0] ?? '').toLowerCase()
      const c2 = (cols[2] ?? '').toLowerCase()
      if (c0 === 'title' || c2 === 'target_url' || c0 === '标题') {
        continue
      }
    }
    rowNum++
    const tagsRaw = cols[4] ?? ''
    const tags = tagsRaw
      .split(/[|;，,]/)
      .map((s) => s.trim())
      .filter(Boolean)
    items.push({
      row: rowNum,
      title: cols[0] ?? '',
      code: cols[1] ?? '',
      targetUrl: cols[2] ?? '',
      groupName: cols[3] ?? '',
      tags,
      utmSource: cols[5] ?? '',
      utmMedium: cols[6] ?? '',
      utmCampaign: cols[7] ?? '',
    })
  }
  return items
}

function validatePreviewRow(
  item: BatchImportItem,
): 'ok' | 'missing_title' | 'invalid_url' | 'invalid_code' {
  if (!item.title.trim()) return 'missing_title'
  const u = item.targetUrl.trim().toLowerCase()
  if (!u.startsWith('http://') && !u.startsWith('https://')) {
    return 'invalid_url'
  }
  const c = item.code.trim()
  if (c && !/^[a-zA-Z0-9_-]{3,48}$/.test(c)) {
    return 'invalid_code'
  }
  return 'ok'
}

export function BatchImportDrawer({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  onImported: () => void
}) {
  const { t } = useLocale()
  const [csvText, setCsvText] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<BatchImportResult | null>(null)

  const parsedRows = useMemo(() => parseCsvText(csvText), [csvText])
  const checkedRows = useMemo(
    () =>
      parsedRows.map((item) => ({
        item,
        check: validatePreviewRow(item),
      })),
    [parsedRows],
  )
  const validCount = checkedRows.filter((r) => r.check === 'ok').length
  const invalidCount = checkedRows.length - validCount

  const handleDownloadTemplate = () => {
    const blob = new Blob([`\uFEFF${TEMPLATE_CSV}\r\n`], {
      type: 'text/csv;charset=utf-8',
    })
    triggerBlobDownload(blob, 'shortlinks-batch-template.csv')
  }

  const handleUploadFile = async (file: File) => {
    const text = await file.text()
    setCsvText(text)
    setResult(null)
  }

  const handleSubmit = async () => {
    if (parsedRows.length === 0) return
    setSubmitting(true)
    setResult(null)
    try {
      const res = await api.batchCreateLinks({ items: parsedRows })
      setResult(res)
      showToast(
        t.batch.resultSuccess
          .replace('{created}', String(res.createdCount))
          .replace('{failed}', String(res.failedCount)),
        res.failedCount > 0 ? 'info' : 'success',
      )
      if (res.createdCount > 0) {
        onImported()
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Import failed', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const handleClose = (next: boolean) => {
    onOpenChange(next)
  }

  return (
    <Drawer
      open={open}
      onOpenChange={handleClose}
      title={t.batch.drawerTitle}
      description={t.batch.drawerDesc}
      sizeClassName="md:max-w-2xl"
      footer={
        <>
          <button
            type="button"
            onClick={() => handleClose(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-4 text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
          >
            {t.actions.cancel}
          </button>
          <button
            type="button"
            disabled={submitting || parsedRows.length === 0}
            onClick={() => void handleSubmit()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] disabled:opacity-50"
          >
            {submitting
              ? t.batch.submitting
              : t.batch.submitBtn.replace('{n}', String(parsedRows.length))}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Template & Upload Bar */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{t.batch.downloadTemplate}</span>
          </button>
          <label className="inline-flex h-8 pointer-coarse:h-10 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]">
            <Upload className="h-3.5 w-3.5" />
            <span>{t.batch.uploadCsv}</span>
            <input
              type="file"
              accept=".csv,text/csv,text/plain"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void handleUploadFile(f)
                e.target.value = ''
              }}
            />
          </label>
        </div>

        {/* Paste Area */}
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {t.batch.pasteLabel}
          </label>
          <textarea
            rows={6}
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value)
              setResult(null)
            }}
            placeholder={TEMPLATE_CSV}
            className="sl-textarea font-mono text-xs leading-relaxed"
          />
          <p className="text-[11px] text-[var(--text-3)]">{t.batch.pasteHint}</p>
        </div>

        {/* Result Banner (after submit) */}
        {result && (
          <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
              <span>
                {t.batch.resultSuccess
                  .replace('{created}', String(result.createdCount))
                  .replace('{failed}', String(result.failedCount))}
              </span>
            </div>
            {result.failed.length > 0 && (
              <div className="space-y-1.5 border-t border-[var(--separator)] pt-2">
                <div className="text-xs font-medium text-[var(--danger-text)]">
                  {t.batch.failedTitle}
                </div>
                <div className="max-h-40 space-y-1 overflow-y-auto">
                  {result.failed.map((f, idx) => (
                    <div
                      key={idx}
                      className="flex items-start gap-2 rounded-lg bg-[var(--danger-soft)] px-2.5 py-1.5 text-xs text-[var(--danger-text)]"
                    >
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <span className="font-semibold">
                          #{f.row} {f.title || f.code || '(empty)'}
                        </span>
                        <span className="mx-1.5 opacity-70">—</span>
                        <span>{f.message}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Pre-flight Preview Table */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
              <FileSpreadsheet className="h-3.5 w-3.5 text-[var(--primary-text)]" />
              <span>{t.batch.previewTitle}</span>
            </span>
            {checkedRows.length > 0 && (
              <span className="text-[11px] tabular-nums text-[var(--text-2)]">
                {t.batch.previewCount
                  .replace('{n}', String(checkedRows.length))
                  .replace('{valid}', String(validCount))
                  .replace('{invalid}', String(invalidCount))}
              </span>
            )}
          </div>

          {checkedRows.length === 0 ? (
            <div className="rounded-xl bg-[var(--block-2)] px-4 py-8 text-center text-xs text-[var(--text-3)]">
              {t.batch.emptyPreview}
            </div>
          ) : (
            <div className="max-h-64 overflow-auto rounded-xl bg-[var(--block-2)]">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-[11px] font-medium text-[var(--text-3)]">
                    <th className="whitespace-nowrap py-2 pr-2 pl-3">
                      {t.batch.colRow}
                    </th>
                    <th className="whitespace-nowrap px-2 py-2">
                      {t.batch.colTitle}
                    </th>
                    <th className="whitespace-nowrap px-2 py-2">
                      {t.batch.colCode}
                    </th>
                    <th className="whitespace-nowrap px-2 py-2">
                      {t.batch.colTarget}
                    </th>
                    <th className="whitespace-nowrap py-2 pr-3 pl-2 text-right">
                      {t.batch.colCheck}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {checkedRows.slice(0, 50).map(({ item, check }) => (
                    <tr key={item.row}>
                      <td className="whitespace-nowrap py-2 pr-2 pl-3 tabular-nums text-[var(--text-3)]">
                        #{item.row}
                      </td>
                      <td className="max-w-[140px] truncate px-2 py-2 font-medium text-[var(--text)]">
                        {item.title || '—'}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 font-mono text-[11px] text-[var(--text-2)]">
                        {item.code || t.batch.autoCode}
                      </td>
                      <td className="max-w-[180px] truncate px-2 py-2 font-mono text-[11px] text-[var(--text-2)]">
                        {item.targetUrl || '—'}
                      </td>
                      <td className="whitespace-nowrap py-2 pr-3 pl-2 text-right">
                        {check === 'ok' ? (
                          <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--primary-text)]">
                            {t.batch.checkOk}
                          </span>
                        ) : (
                          <span className="rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--danger-text)]">
                            {check === 'missing_title'
                              ? t.batch.checkMissingTitle
                              : check === 'invalid_url'
                                ? t.batch.checkInvalidUrl
                                : t.batch.checkInvalidCode}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </Drawer>
  )
}
