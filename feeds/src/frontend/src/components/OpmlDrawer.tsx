import { useEffect, useState } from 'react'
import { FileUp, Loader2, ShieldAlert } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Channel, OPMLPreviewResult } from '@/lib/types'

export function OpmlDrawer({
  open,
  onOpenChange,
  channels,
  onImported,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  channels: Channel[]
  onImported: () => void
}) {
  const { t, locale } = useI18n()
  const [channelId, setChannelId] = useState('')
  const [opmlText, setOpmlText] = useState('')
  const [preview, setPreview] = useState<OPMLPreviewResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [importing, setImporting] = useState(false)

  useEffect(() => {
    if (!open) return
    setChannelId(channels[0]?.id ?? '')
    setOpmlText('')
    setPreview(null)
  }, [open, channels])

  const onFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const text = await file.text()
    setOpmlText(text)
    setPreview(null)
  }

  const handlePreview = async () => {
    if (!opmlText.trim()) {
      void showToast('warning', locale === 'zh' ? '请上传或粘贴 OPML 内容' : 'Upload or paste OPML XML')
      return
    }
    setLoading(true)
    try {
      const res = await api.previewOPML(channelId, opmlText)
      setPreview(res)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Invalid OPML')
    } finally {
      setLoading(false)
    }
  }

  const handleImport = async () => {
    if (!channelId || !opmlText.trim()) return
    const ch = channels.find((c) => c.id === channelId)
    const scope = ch?.visibility === 'personal' ? 'private_personal' : 'public_team'
    setImporting(true)
    try {
      const res = await api.importOPML(channelId, scope, opmlText)
      void showToast(
        'success',
        locale === 'zh'
          ? `导入完成：新增 ${res.added}，跳过重复 ${res.skipped}，拦截/错误 ${res.errors}`
          : `Imported: ${res.added} added, ${res.skipped} skipped, ${res.errors} rejected`,
      )
      onOpenChange(false)
      onImported()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Import failed')
    } finally {
      setImporting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('importOpml')}
      description={
        locale === 'zh'
          ? '解析 OPML 1.0/2.0 分组并执行 SSRF 预检，自动剔除重复与内网地址'
          : 'Parse OPML groups with SSRF pre-validation and deduplication'
      }
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text-2)] fd-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={loading || !opmlText.trim()}
            onClick={() => void handlePreview()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] fd-hover-fill disabled:opacity-50"
          >
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{locale === 'zh' ? '预检映射' : 'Preview'}</span>
          </button>
          <button
            type="button"
            disabled={importing || !preview || preview.add_count === 0}
            onClick={() => void handleImport()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white fd-hover-primary disabled:opacity-50"
          >
            {importing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>
              {locale === 'zh'
                ? `确认导入 (${preview?.add_count ?? 0})`
                : `Import (${preview?.add_count ?? 0})`}
            </span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '导入目标频道' : 'Target Channel'}
          </label>
          <AppSelect
            value={channelId}
            onValueChange={setChannelId}
            options={channels.map((c) => ({ value: c.id, label: c.name }))}
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '选择 .opml / .xml 文件' : 'Upload .opml / .xml file'}
          </label>
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--fill-strong)] bg-[var(--fill-subtle)] px-4 py-4 text-xs text-[var(--text-2)] fd-hover-fill">
            <FileUp className="h-4 w-4 text-[var(--text-3)]" />
            <span>{locale === 'zh' ? '点击上传 OPML 文件' : 'Choose OPML file'}</span>
            <input
              type="file"
              accept=".opml,.xml,text/xml,application/xml"
              onChange={(e) => void onFilePick(e)}
              className="hidden"
            />
          </label>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '或直接粘贴 OPML XML' : 'Or paste OPML XML'}
          </label>
          <textarea
            value={opmlText}
            onChange={(e) => {
              setOpmlText(e.target.value)
              setPreview(null)
            }}
            rows={6}
            placeholder={`<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0"><body>...</body></opml>`}
            className="fd-textarea font-mono text-xs"
          />
        </div>

        {preview && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-xl bg-[var(--primary-soft)] py-2 text-[var(--primary-text)]">
                <div className="text-base font-semibold tabular-nums">{preview.add_count}</div>
                <div>{locale === 'zh' ? '可新增' : 'To Add'}</div>
              </div>
              <div className="rounded-xl bg-[var(--fill)] py-2 text-[var(--text-2)]">
                <div className="text-base font-semibold tabular-nums">{preview.duplicate_count}</div>
                <div>{locale === 'zh' ? '已重复跳过' : 'Duplicates'}</div>
              </div>
              <div className="rounded-xl bg-[var(--danger-soft)] py-2 text-[var(--danger-text)]">
                <div className="text-base font-semibold tabular-nums">{preview.error_count}</div>
                <div>{locale === 'zh' ? '拦截/错误' : 'Blocked'}</div>
              </div>
            </div>

            <div className="max-h-60 divide-y divide-[var(--separator)] overflow-y-auto rounded-xl bg-[var(--block-2)]">
              {preview.items.map((it, i) => (
                <div key={i} className="flex items-start justify-between gap-2 px-3 py-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-[var(--text)]">{it.title}</div>
                    <div className="truncate text-[11px] text-[var(--text-3)]">{it.feed_url}</div>
                    {it.error_reason && (
                      <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[var(--danger-text)]">
                        <ShieldAlert className="h-3 w-3 shrink-0" />
                        <span className="truncate">{it.error_reason}</span>
                      </div>
                    )}
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      it.action === 'add'
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : it.action === 'error'
                          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                          : 'bg-[var(--fill)] text-[var(--text-3)]'
                    }`}
                  >
                    {it.action}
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
