import { useState } from 'react'
import { FileSpreadsheet, ShieldAlert } from 'lucide-react'
import { Drawer } from './Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/host'
import type { ImportRun } from '@/lib/types'
import type { Dict } from '@/lib/i18n'

const SAMPLE_CSV = `day,channel,device_type,path_template,pageviews,sessions,visitors,goal_conversions
2026-04-01,direct,desktop,/,320,128,110,24
2026-04-02,search.example.com,mobile,/products/:id,280,104,92,19`

export function HistoricalImportDrawer({
  open,
  onOpenChange,
  siteId,
  dict,
  onImported,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  siteId: string
  dict: Dict
  onImported: () => void
}) {
  const [filename, setFilename] = useState('historical-daily.csv')
  const [csvText, setCsvText] = useState(SAMPLE_CSV)
  const [preview, setPreview] = useState<ImportRun | null>(null)
  const [busy, setBusy] = useState(false)

  const runImport = async (dryRun: boolean) => {
    if (!csvText.trim()) {
      showToast('warning', 'CSV content is required')
      return
    }
    setBusy(true)
    try {
      const res = await api.importHistoricalCSV(siteId, {
        filename: filename.trim() || 'historical.csv',
        csv: csvText,
        dryRun,
      })
      setPreview(res)
      if (!dryRun) {
        showToast('success', `Imported ${res.rowsImported} rows (skipped ${res.rowsSkipped}, failed ${res.rowsFailed})`)
        onImported()
        onOpenChange(false)
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Import failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={dict.reports.importCsv}
      description={dict.overview.historicalDesc}
      sizeClassName="md:max-w-xl"
      closeLabel={dict.common.close}
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => runImport(true)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] pa-hover-button"
          >
            Preview
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => runImport(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white pa-hover-primary disabled:opacity-60"
          >
            {busy ? dict.common.loading : dict.reports.importCsv}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2 rounded-xl bg-[var(--info-soft)] p-3 text-xs text-[var(--info-text)]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{dict.overview.historicalDesc}</span>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-[var(--text-2)]">Filename</span>
          <input className="pa-input" value={filename} onChange={(e) => setFilename(e.target.value)} />
        </label>

        <label className="block space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-2)]">CSV (UTF-8)</span>
            <button
              type="button"
              onClick={() => setCsvText(SAMPLE_CSV)}
              className="inline-flex items-center gap-1 text-xs text-[var(--primary-text)] hover:underline"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Sample
            </button>
          </div>
          <textarea
            rows={8}
            className="pa-textarea font-mono text-xs"
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
          />
        </label>

        {preview && (
          <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3 text-xs">
            <div className="flex flex-wrap gap-3 font-medium tabular-nums">
              <span>Total: {preview.rowsTotal}</span>
              <span className="text-[var(--primary-text)]">Valid: {preview.rowsImported}</span>
              <span className="text-[var(--text-3)]">Skipped: {preview.rowsSkipped}</span>
              <span className="text-[var(--danger-text)]">Failed: {preview.rowsFailed}</span>
            </div>
            {preview.errors.length > 0 && (
              <div className="space-y-1 text-[11px] text-[var(--danger-text)]">
                {preview.errors.slice(0, 5).map((e, i) => (
                  <div key={i}>
                    Row {e.row}: {e.reason}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Drawer>
  )
}
