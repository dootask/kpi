import { useState } from 'react'
import { Download, Upload } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { EnvBadge } from '@/components/StatusBadge'
import { api, ApiError } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type { EnvKey } from '@/lib/types'

interface ImportExportDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  envKey: EnvKey
  onImported: () => void
}

export function ImportExportDrawer({
  open,
  onOpenChange,
  envKey,
  onImported,
}: ImportExportDrawerProps) {
  const t = useT()
  const [jsonText, setJsonText] = useState('')
  const [preview, setPreview] = useState<{
    createCount: number
    updateCount: number
    segmentsCount: number
    errors: string[]
    valid: boolean
  } | null>(null)
  const [busy, setBusy] = useState(false)

  const handleExport = async (kind: 'csv' | 'json') => {
    try {
      await api.downloadExport(kind, envKey)
      void showToast('success', `Exported ${kind.toUpperCase()}`)
    } catch (err) {
      void showToast('error', String(err))
    }
  }

  const handlePreview = async () => {
    try {
      const parsed = JSON.parse(jsonText)
      setBusy(true)
      const res = await api.previewImport({ ...parsed, envKey })
      setPreview(res)
    } catch (err) {
      void showToast(
        'error',
        err instanceof ApiError ? err.message : 'Invalid JSON payload',
      )
    } finally {
      setBusy(false)
    }
  }

  const handleApply = async () => {
    try {
      const parsed = JSON.parse(jsonText)
      setBusy(true)
      const res = await api.applyImport({ ...parsed, envKey })
      void showToast(
        'success',
        `Imported: +${res.created} created, ${res.updated} updated`,
      )
      setJsonText('')
      setPreview(null)
      onOpenChange(false)
      onImported()
    } catch (err) {
      void showToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={
        <span className="inline-flex items-center gap-2">
          <span>{t('importExport')}</span>
          <EnvBadge env={envKey} />
        </span>
      }
      description={t('importNoCredsNote')}
    >
      <div className="space-y-5">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => void handleExport('csv')}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-xl bg-[var(--block-2)] px-3 text-xs font-medium text-[var(--text)] ff-hover-fill"
          >
            <Download className="size-4 text-[var(--primary-text)]" />
            {t('exportCsv')}
          </button>
          <button
            type="button"
            onClick={() => void handleExport('json')}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-xl bg-[var(--block-2)] px-3 text-xs font-medium text-[var(--text)] ff-hover-fill"
          >
            <Download className="size-4 text-[var(--primary-text)]" />
            {t('exportJson')}
          </button>
        </div>

        <div className="space-y-2 border-t border-[var(--separator)] pt-4">
          <div className="text-xs font-semibold text-[var(--text)]">
            {t('importJsonTitle')}
          </div>
          <textarea
            rows={8}
            className="ff-textarea font-mono text-xs"
            value={jsonText}
            onChange={(e) => {
              setJsonText(e.target.value)
              setPreview(null)
            }}
            placeholder='{"flags":[...],"segments":[...]}'
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!jsonText.trim() || busy}
              onClick={() => void handlePreview()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ff-hover-button disabled:opacity-50"
            >
              <Upload className="size-3.5" />
              {t('previewImport')}
            </button>
            {preview?.valid && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleApply()}
                className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ff-hover-primary"
              >
                {t('applyImport')}
              </button>
            )}
          </div>

          {preview && (
            <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1">
              <div className="font-medium">
                +{preview.createCount} create · {preview.updateCount} update ·{' '}
                {preview.segmentsCount} segments
              </div>
              {preview.errors?.length > 0 && (
                <div className="text-[var(--danger-text)]">
                  {preview.errors.join('; ')}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </Drawer>
  )
}
