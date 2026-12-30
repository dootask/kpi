import { useState } from 'react'
import { AlertTriangle, FileUp, ShieldAlert, Sparkles } from 'lucide-react'
import { Drawer } from '@/components/ui/Drawer'
import { AppSelect } from '@/components/ui/AppSelect'
import { api, ApiError } from '@/lib/api'
import { notifyError, notifySuccess } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Collection, ImportPreviewResult } from '@/lib/types'
import { methodBadgeClass } from '@/lib/utils'

interface ImportDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  collections: Collection[]
  activeCollectionId: string
  onImported: (collectionId: string) => void
}

const SAMPLE_OPENAPI = `openapi: "3.1.0"
info:
  title: Order Notification API
  version: "1.0.0"
paths:
  /orders/{id}/notify:
    post:
      summary: 发送订单履约通知
      tags: [Notifications]
      responses:
        "200":
          description: Notification queued
          content:
            application/json:
              example:
                queued: true
                channel: message
`

export function ImportDrawer({
  open,
  onOpenChange,
  collections,
  activeCollectionId,
  onImported,
}: ImportDrawerProps) {
  const { locale, t } = useI18n()
  const [format, setFormat] = useState<'openapi' | 'postman'>('openapi')
  const [targetCollectionId, setTargetCollectionId] = useState(activeCollectionId || '')
  const [newCollectionName, setNewCollectionName] = useState('')
  const [filename, setFilename] = useState('')
  const [content, setContent] = useState('')
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null)
  const [parseError, setParseError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleFile = async (file: File | null) => {
    if (!file) return
    setFilename(file.name)
    const text = await file.text()
    setContent(text)
    if (file.name.toLowerCase().includes('postman')) {
      setFormat('postman')
    }
    setPreview(null)
    setParseError('')
  }

  const runPreview = async () => {
    if (!content.trim()) {
      setParseError(locale === 'zh' ? '请粘贴规范内容或选择本地文件' : 'Paste specification content or upload a file')
      return
    }
    setLoading(true)
    setParseError('')
    try {
      const res = await api.previewImport({
        collectionId: targetCollectionId || undefined,
        format,
        content,
      })
      setPreview(res)
    } catch (err) {
      setPreview(null)
      const msg = err instanceof ApiError ? `${err.code}: ${err.message}` : String(err)
      setParseError(msg)
    } finally {
      setLoading(false)
    }
  }

  const applyImport = async () => {
    if (!content.trim()) return
    setLoading(true)
    try {
      const res = await api.applyImport({
        collectionId: targetCollectionId || undefined,
        newCollectionName: newCollectionName.trim() || undefined,
        filename,
        format,
        content,
      })
      await notifySuccess(
        locale === 'zh'
          ? `导入完成：新增 ${res.preview.createCount} 条，更新 ${res.preview.updateCount} 条`
          : `Imported: ${res.preview.createCount} created, ${res.preview.updateCount} updated`,
      )
      onImported(res.collection.id)
      onOpenChange(false)
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  const collectionOptions = [
    { value: '', label: locale === 'zh' ? '＋ 创建为新集合' : '+ Create new collection' },
    ...collections.map((c) => ({ value: c.id, label: c.name })),
  ]

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('importSpec')}
      description={
        locale === 'zh'
          ? '支持 OpenAPI 3.0/3.1 (JSON/YAML) 与 Postman v2.1；严禁远程 $ref 与脚本执行'
          : 'Supports OpenAPI 3.0/3.1 (JSON/YAML) and Postman v2.1; remote $ref & scripts strictly blocked'
      }
      sizeClassName="md:max-w-2xl"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-8 pointer-coarse:h-10 rounded-lg bg-[var(--fill)] px-3.5 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--fill-hover)]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={loading || !content.trim()}
            onClick={runPreview}
            className="h-8 pointer-coarse:h-10 rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] disabled:opacity-50"
          >
            {t('previewDiff')}
          </button>
          <button
            type="button"
            disabled={loading || !preview}
            onClick={applyImport}
            className="h-8 pointer-coarse:h-10 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white hover:bg-[var(--brand-hover)] disabled:opacity-50"
          >
            {t('applyImport')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '规范格式' : 'Specification Format'}
            </label>
            <AppSelect
              value={format}
              onValueChange={(v) => {
                setFormat(v as 'openapi' | 'postman')
                setPreview(null)
              }}
              options={[
                { value: 'openapi', label: 'OpenAPI 3.0 / 3.1 (JSON / YAML)' },
                { value: 'postman', label: 'Postman Collection v2.1 (JSON)' },
              ]}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '目标集合' : 'Target Collection'}
            </label>
            <AppSelect
              value={targetCollectionId}
              onValueChange={(v) => {
                setTargetCollectionId(v)
                setPreview(null)
              }}
              options={collectionOptions}
            />
          </div>
        </div>

        {targetCollectionId === '' && (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '新集合名称（留空则使用规范标题）' : 'New Collection Name (optional)'}
            </label>
            <input
              type="text"
              value={newCollectionName}
              onChange={(e) => setNewCollectionName(e.target.value)}
              placeholder={locale === 'zh' ? '例如：订单履约扩展接口' : 'e.g. Order Fulfillment API'}
              className="al-input"
            />
          </div>
        )}

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '规范内容（JSON / YAML）' : 'Specification Source (JSON / YAML)'}
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setFormat('openapi')
                  setContent(SAMPLE_OPENAPI)
                  setPreview(null)
                }}
                className="inline-flex items-center gap-1 rounded-md bg-[var(--fill)] px-2 py-1 text-[11px] font-medium text-[var(--text-2)] hover:text-[var(--text)]"
              >
                <Sparkles className="h-3 w-3" />
                {locale === 'zh' ? '填入示例' : 'Load Sample'}
              </button>
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-[var(--primary-soft)] px-2 py-1 text-[11px] font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]">
                <FileUp className="h-3 w-3" />
                {locale === 'zh' ? '选择文件' : 'Upload File'}
                <input
                  type="file"
                  accept=".json,.yaml,.yml"
                  className="hidden"
                  onChange={(e) => void handleFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
          </div>
          <textarea
            rows={8}
            value={content}
            onChange={(e) => {
              setContent(e.target.value)
              setPreview(null)
            }}
            placeholder={
              locale === 'zh'
                ? '粘贴 OpenAPI 3.0/3.1 JSON/YAML 或 Postman Collection v2.1 JSON…'
                : 'Paste OpenAPI 3.0/3.1 JSON/YAML or Postman Collection v2.1 JSON…'
            }
            className="al-textarea font-mono text-xs"
          />
          {filename && (
            <p className="mt-1 text-[11px] text-[var(--text-3)]">
              {locale === 'zh' ? '已载入文件：' : 'Loaded file: '} {filename}
            </p>
          )}
        </div>

        {parseError && (
          <div className="flex items-start gap-2.5 rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1 break-words">{parseError}</div>
          </div>
        )}

        {preview && (
          <div className="space-y-3 border-t border-[var(--separator)] pt-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-[var(--text)]">{preview.title}</span>
              <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                {preview.format.toUpperCase()} {preview.specVersion}
              </span>
              <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                +{preview.createCount} {locale === 'zh' ? '新增' : 'new'}
              </span>
              <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                ~{preview.updateCount} {locale === 'zh' ? '冲突更新' : 'updates'}
              </span>
            </div>

            {preview.skippedScripts.length > 0 && (
              <div className="rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
                <div className="mb-1 flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {locale === 'zh'
                    ? `已跳过 ${preview.skippedScripts.length} 段 Postman 脚本（严禁执行）`
                    : `Skipped ${preview.skippedScripts.length} Postman scripts (never executed)`}
                </div>
                <ul className="space-y-1 pl-4 text-[11px] list-disc">
                  {preview.skippedScripts.map((s, idx) => (
                    <li key={idx}>
                      {s.itemName} [{s.event}] — {s.lineCount}{' '}
                      {locale === 'zh' ? '行代码已忽略' : 'lines skipped'}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {preview.unsupportedItems.length > 0 && (
              <div className="rounded-xl bg-[var(--info-soft)] p-3 text-xs text-[var(--info-text)]">
                <div className="mb-1 font-semibold">
                  {locale === 'zh'
                    ? `OpenAPI 3.1 保留原结构报告（${preview.unsupportedItems.length} 项）`
                    : `OpenAPI 3.1 Preserved Features Report (${preview.unsupportedItems.length})`}
                </div>
                <ul className="space-y-1 pl-4 text-[11px] list-disc">
                  {preview.unsupportedItems.map((u, idx) => (
                    <li key={idx}>
                      <code className="font-mono">{u.location}</code> ({u.feature}): {u.description}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {preview.redactedFields.length > 0 && (
              <div className="rounded-xl bg-[var(--fill)] p-2.5 text-[11px] text-[var(--text-2)]">
                {locale === 'zh' ? '已自动脱敏字段：' : 'Automatically redacted fields: '}{' '}
                <span className="font-mono">{preview.redactedFields.join(', ')}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '按 Method + Path 冲突预览' : 'Method + Path Conflict Preview'}
              </div>
              <div className="max-h-56 divide-y divide-[var(--separator)] overflow-y-auto rounded-xl bg-[var(--block-2)]">
                {preview.conflicts.map((c, idx) => (
                  <div key={idx} className="flex items-center gap-2 px-3 py-2 text-xs">
                    <span
                      className={`inline-flex w-14 shrink-0 justify-center rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${methodBadgeClass(c.method)}`}
                    >
                      {c.method}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-mono text-[var(--text)]">
                      {c.path}
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        c.action === 'create'
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                      }`}
                    >
                      {c.action === 'create'
                        ? locale === 'zh'
                          ? '新增'
                          : 'Create'
                        : locale === 'zh'
                          ? `更新 (${c.changedFields.join(',')})`
                          : `Update (${c.changedFields.join(',')})`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </Drawer>
  )
}
