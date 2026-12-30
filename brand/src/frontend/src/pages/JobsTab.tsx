import { useState } from 'react'
import {
  Activity,
  Download,
  FileArchive,
  Plus,
  Sliders,
  Sparkles,
} from 'lucide-react'
import { StatusBadge } from '@/components/StatusBadge'
import { api, fetchAuthorizedBlob, triggerBlobDownload } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  AuditEvent,
  ExportRun,
  Rendition,
  RenditionPreset,
} from '@/lib/types'

function formatSize(n?: number): string {
  if (!n) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(2)} MB`
}

export function JobsTab({
  presets,
  renditions,
  exportsList,
  audits,
  onOpenNewPreset,
  onRefresh,
}: {
  presets: RenditionPreset[]
  renditions: Rendition[]
  exportsList: ExportRun[]
  audits: AuditEvent[]
  onOpenNewPreset: () => void
  onRefresh: () => void
}) {
  const { t } = useI18n()
  const [exporting, setExporting] = useState('')

  const handleExport = async (
    kind: 'licenses_csv' | 'assets_csv' | 'guideline_bundle',
  ) => {
    setExporting(kind)
    try {
      const run = await api.createExport(kind)
      if (run.download_url) {
        const { blob, fileName } = await fetchAuthorizedBlob(run.download_url)
        triggerBlobDownload(blob, fileName)
      }
      await showToast('success', '合规台账导出已完成')
      onRefresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setExporting('')
    }
  }

  return (
    <div className="space-y-4">
      {/* Compliance Export Actions */}
      <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
            <FileArchive className="h-4 w-4 text-[var(--primary-text)]" />
            <span>治理导出（防 CSV 公式注入 · 本地构建）</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={Boolean(exporting)}
              onClick={() => handleExport('licenses_csv')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] dam-hover-fill"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t('exportLicenses')}</span>
            </button>
            <button
              type="button"
              disabled={Boolean(exporting)}
              onClick={() => handleExport('assets_csv')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] dam-hover-fill"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t('exportAssets')}</span>
            </button>
            <button
              type="button"
              disabled={Boolean(exporting)}
              onClick={() => handleExport('guideline_bundle')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white dam-hover-primary"
            >
              <FileArchive className="h-3.5 w-3.5" />
              <span>{t('exportBundle')}</span>
            </button>
          </div>
        </div>
        {exportsList.length > 0 && (
          <div className="space-y-1.5 pt-1">
            {exportsList.slice(0, 5).map((ex) => (
              <div
                key={ex.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
              >
                <div className="min-w-0 truncate">
                  <span className="font-medium text-[var(--text)]">
                    {ex.file_name || ex.kind}
                  </span>
                  <span className="ml-2 text-[var(--text-3)] tabular-nums">
                    {formatSize(ex.byte_size)} · {ex.created_at.slice(0, 16).replace('T', ' ')}
                  </span>
                </div>
                {ex.download_url && (
                  <button
                    type="button"
                    onClick={async () => {
                      const { blob, fileName } = await fetchAuthorizedBlob(
                        ex.download_url!,
                      )
                      triggerBlobDownload(blob, fileName)
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-[var(--fill-button)] px-2.5 text-[11px] font-medium text-[var(--text)]"
                  >
                    <Download className="h-3 w-3" />
                    <span>重新下载</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Rendition Presets */}
      <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
            <Sliders className="h-4 w-4 text-[var(--primary-text)]" />
            <span>本地图像衍生规格预设</span>
          </div>
          <button
            type="button"
            onClick={onOpenNewPreset}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white dam-hover-primary"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('newPreset')}</span>
          </button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {presets.map((p) => (
            <div
              key={p.id}
              className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-1 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-[var(--text-3)]">
                  {p.code} v{p.version_no}
                </span>
                <span className="rounded bg-[var(--block)] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[var(--text-2)]">
                  {p.format}
                </span>
              </div>
              <div className="text-sm font-semibold text-[var(--text)]">
                {p.title}
              </div>
              <div className="text-[11px] text-[var(--text-2)] tabular-nums">
                {p.width}×{p.height}px · 模式 {p.fit} · 质量 {p.quality} · 背景{' '}
                {p.background}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Rendition Processing Records */}
      <div className="rounded-2xl bg-[var(--block)] overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[var(--separator)] flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
          <Sparkles className="h-4 w-4 text-[var(--primary-text)]" />
          <span>衍生渲染记录（同参数摘要自动去重）</span>
        </div>
        <div className="divide-y divide-[var(--separator)]">
          {renditions.map((r) => (
            <div
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
            >
              <div className="min-w-0">
                <div className="font-medium text-[var(--text)]">
                  {r.asset_code} v{r.version_no} → {r.preset_title || r.preset_code}
                </div>
                <div className="text-[11px] text-[var(--text-3)] tabular-nums">
                  输出 {r.width}×{r.height} · {formatSize(r.byte_size)} · 摘要{' '}
                  <span className="font-mono">{r.params_digest.slice(0, 10)}</span>
                </div>
                {r.error_message && (
                  <div className="text-[11px] text-[var(--danger-text)]">
                    {r.error_message}
                  </div>
                )}
              </div>
              <StatusBadge status={r.status} />
            </div>
          ))}
        </div>
      </div>

      {/* Append-Only Audit Events */}
      <div className="rounded-2xl bg-[var(--block)] overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[var(--separator)] flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
          <Activity className="h-4 w-4 text-[var(--text-3)]" />
          <span>追加写合规审计日志（敏感口令与外链令牌永不入日志）</span>
        </div>
        <div className="divide-y divide-[var(--separator)]">
          {audits.slice(0, 20).map((ev) => (
            <div
              key={ev.id}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
            >
              <div className="min-w-0">
                <span className="font-medium text-[var(--text)]">
                  {ev.actor_name}
                </span>{' '}
                <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-2)]">
                  {ev.action}
                </span>{' '}
                <span className="text-[var(--text-2)]">
                  {ev.entity_kind}/{ev.entity_id}
                </span>
                {ev.reason && (
                  <span className="ml-2 text-[var(--text-3)]">· {ev.reason}</span>
                )}
              </div>
              <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                {ev.created_at.slice(0, 19).replace('T', ' ')}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
