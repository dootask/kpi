import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileCode2, GitCompare, Upload } from 'lucide-react'
import { Drawer } from './Drawer'
import { AppSelect } from './AppSelect'
import { api } from '@/lib/api'
import { showToast } from '@/lib/host'
import { t, type Lang } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { ComponentItem, FormatType, ImportDiff } from '@/lib/types'

interface ImportDiffDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: string
  component: ComponentItem | null
  lang: Lang
  onCompleted: () => void
}

export function ImportDiffDrawer({
  open,
  onOpenChange,
  projectId,
  component,
  lang,
  onCompleted,
}: ImportDiffDrawerProps) {
  const displayComp = useFrozenSnapshot(component, open)
  const isNewComponent = !displayComp

  // New component fields
  const [compName, setCompName] = useState('')
  const [compFormat, setCompFormat] = useState<FormatType>('json')
  const [fileTemplate, setFileTemplate] = useState('locales/{locale}/messages.json')

  // Import source fields
  const [filename, setFilename] = useState('')
  const [content, setContent] = useState('')
  const [diff, setDiff] = useState<ImportDiff | null>(null)
  const [renameMap, setRenameMap] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    setDiff(null)
    setRenameMap({})
    setContent('')
    if (component) {
      setCompName(component.name)
      setCompFormat(component.format)
      setFileTemplate(component.fileTemplate)
      setFilename(component.fileTemplate.split('/').pop() || `source.${component.format}`)
    } else {
      setCompName('')
      setCompFormat('json')
      setFileTemplate('locales/{locale}/messages.json')
      setFilename('messages.json')
    }
  }, [open, component])

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setFilename(file.name)
    const ext = file.name.split('.').pop()?.toLowerCase()
    if (isNewComponent) {
      if (ext === 'yaml' || ext === 'yml') setCompFormat('yaml')
      else if (ext === 'po' || ext === 'pot') setCompFormat('po')
      else if (ext === 'xlf' || ext === 'xliff') setCompFormat('xliff')
      else if (ext === 'json') setCompFormat('json')
      if (!compName) setCompName(file.name)
    }
    const reader = new FileReader()
    reader.onload = () => {
      setContent(String(reader.result ?? ''))
      setDiff(null)
    }
    reader.readAsText(file, 'utf-8')
  }

  const handlePreview = async () => {
    if (!content.trim()) {
      showToast('warning', lang === 'zh' ? '请上传或粘贴源语言文件内容' : 'Please upload or paste source file content')
      return
    }
    setLoading(true)
    try {
      let targetCompId = displayComp?.id
      if (!targetCompId) {
        if (!compName.trim()) {
          showToast('error', lang === 'zh' ? '请填写组件名称' : 'Component name is required')
          setLoading(false)
          return
        }
        const created = await api.createComponent(projectId, {
          name: compName.trim(),
          format: compFormat,
          fileTemplate: fileTemplate.trim(),
        })
        targetCompId = created.component.id
        // Also immediately preview against the newly created component
        const prev = await api.previewImport(targetCompId, {
          filename: filename || `${compName}.${compFormat}`,
          format: compFormat,
          content,
        })
        // Immediately confirm if brand new or keep componentId
        await api.confirmImport(targetCompId, {
          filename: filename || `${compName}.${compFormat}`,
          format: compFormat,
          content,
        })
        showToast('success', `${t(lang, 'importSuccess')} (+${prev.diff.added.length})`)
        onCompleted()
        onOpenChange(false)
        return
      }

      const existingComp = displayComp
      if (!existingComp) return

      const res = await api.previewImport(existingComp.id, {
        filename: filename || existingComp.fileTemplate,
        format: existingComp.format,
        content,
      })
      setDiff(res.diff)
      const autoRenames: Record<string, string> = {}
      for (const r of res.diff.suspectedRenames) {
        autoRenames[r.fromKeyPath] = r.toKeyPath
      }
      setRenameMap(autoRenames)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Preview failed')
    } finally {
      setLoading(false)
    }
  }

  const handleConfirm = async () => {
    if (!displayComp || !content.trim()) return
    setLoading(true)
    try {
      await api.confirmImport(displayComp.id, {
        filename: filename || displayComp.fileTemplate,
        format: displayComp.format,
        content,
        renameMap,
      })
      showToast('success', t(lang, 'importSuccess'))
      onCompleted()
      onOpenChange(false)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Import failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={isNewComponent ? t(lang, 'addComponent') : t(lang, 'importSource')}
      description={displayComp ? `${displayComp.name} (${displayComp.format.toUpperCase()})` : undefined}
      sizeClassName="md:max-w-2xl"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] l10n-hover-button"
          >
            {t(lang, 'cancel')}
          </button>
          {diff ? (
            <button
              type="button"
              disabled={loading}
              onClick={handleConfirm}
              className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white l10n-hover-primary disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {loading ? '...' : t(lang, 'confirmMerge')}
            </button>
          ) : (
            <button
              type="button"
              disabled={loading}
              onClick={handlePreview}
              className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white l10n-hover-primary disabled:opacity-50"
            >
              <GitCompare className="h-3.5 w-3.5" />
              {loading
                ? '...'
                : isNewComponent
                  ? lang === 'zh'
                    ? '创建并导入'
                    : 'Create & Import'
                  : t(lang, 'previewDiff')}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {isNewComponent && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t(lang, 'componentName')} *
              </label>
              <input
                type="text"
                value={compName}
                onChange={(e) => setCompName(e.target.value)}
                placeholder="Checkout JSON"
                className="l10n-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t(lang, 'format')}
              </label>
              <AppSelect
                value={compFormat}
                onValueChange={(v) => setCompFormat(v as FormatType)}
                options={[
                  { value: 'json', label: 'JSON (Nested / Flat)' },
                  { value: 'yaml', label: 'YAML (AST Comments)' },
                  { value: 'po', label: 'GNU gettext PO' },
                  { value: 'xliff', label: 'XLIFF 1.2' },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t(lang, 'fileTemplate')}
              </label>
              <input
                type="text"
                value={fileTemplate}
                onChange={(e) => setFileTemplate(e.target.value)}
                className="l10n-input font-mono text-xs"
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors l10n-hover-button">
            <Upload className="h-3.5 w-3.5" />
            {lang === 'zh' ? '选择本地语言文件' : 'Upload Local File'}
            <input
              type="file"
              accept=".json,.yaml,.yml,.po,.pot,.xlf,.xliff"
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
          {filename && (
            <span className="inline-flex items-center gap-1 font-mono text-xs text-[var(--text-2)]">
              <FileCode2 className="h-3.5 w-3.5 text-[var(--text-3)]" />
              {filename}
            </span>
          )}
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh'
              ? '源文件内容（支持 JSON / YAML / PO / XLIFF 1.2，原样保留 BOM、注释、换行与转义）'
              : 'Source File Content (JSON / YAML / PO / XLIFF 1.2 — preserves BOM, comments, EOL & escapes)'}
          </label>
          <textarea
            rows={10}
            value={content}
            onChange={(e) => {
              setContent(e.target.value)
              setDiff(null)
            }}
            placeholder='{"order.id": "订单编号 {orderNo}", "order": {"status": "已发货"}}'
            className="l10n-textarea font-mono text-xs"
          />
        </div>

        {diff && (
          <div className="space-y-3 border-t border-[var(--separator)] pt-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-xl bg-[var(--primary-soft)] p-2.5">
                <div className="text-[11px] text-[var(--primary-text)]">{t(lang, 'addedKeys')}</div>
                <div className="text-lg font-semibold tabular-nums text-[var(--primary-text)]">
                  +{diff.added.length}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--warning-soft)] p-2.5">
                <div className="text-[11px] text-[var(--warning-text)]">{t(lang, 'updatedKeys')}</div>
                <div className="text-lg font-semibold tabular-nums text-[var(--warning-text)]">
                  ~{diff.updated.length}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--danger-soft)] p-2.5">
                <div className="text-[11px] text-[var(--danger-text)]">{t(lang, 'removedKeys')}</div>
                <div className="text-lg font-semibold tabular-nums text-[var(--danger-text)]">
                  -{diff.removed.length}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--fill)] p-2.5">
                <div className="text-[11px] text-[var(--text-2)]">{t(lang, 'unchangedKeys')}</div>
                <div className="text-lg font-semibold tabular-nums text-[var(--text)]">
                  {diff.unchangedCount}
                </div>
              </div>
            </div>

            {diff.duplicateKeys.length > 0 && (
              <div className="rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
                <div className="mb-1 flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {t(lang, 'duplicateWarning')}: {diff.duplicateKeys.join(', ')}
                </div>
              </div>
            )}

            {diff.sameLeafCollisions.length > 0 && (
              <div className="rounded-xl bg-[var(--info-soft)] p-3 text-xs text-[var(--info-text)]">
                <div className="font-semibold">{t(lang, 'collisionWarning')}</div>
                <div className="mt-1 font-mono text-[11px]">{diff.sameLeafCollisions.join('; ')}</div>
              </div>
            )}

            {diff.unknownNodes.length > 0 && (
              <div className="rounded-xl bg-[var(--fill)] p-3 text-xs text-[var(--text-2)]">
                <div className="font-medium">{t(lang, 'unknownWarning')}</div>
                <div className="mt-1 font-mono text-[11px]">{diff.unknownNodes.join(', ')}</div>
              </div>
            )}

            {diff.suspectedRenames.length > 0 && (
              <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3">
                <div className="text-xs font-semibold text-[var(--text)]">
                  {t(lang, 'renameWarning')}
                </div>
                {diff.suspectedRenames.map((r) => {
                  const checked = renameMap[r.fromKeyPath] === r.toKeyPath
                  return (
                    <label
                      key={`${r.fromKeyPath}->${r.toKeyPath}`}
                      className="flex cursor-pointer items-start gap-2 text-xs"
                    >
                      <span className="flex h-5 items-center">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setRenameMap((prev) => {
                              const next = { ...prev }
                              if (e.target.checked) next[r.fromKeyPath] = r.toKeyPath
                              else delete next[r.fromKeyPath]
                              return next
                            })
                          }}
                          className="h-4 w-4 accent-[var(--brand)]"
                        />
                      </span>
                      <span className="min-w-0 flex-1 leading-5">
                        <code className="text-[var(--danger-text)]">{r.fromKeyPath}</code> →{' '}
                        <code className="text-[var(--primary-text)]">{r.toKeyPath}</code>
                        <span className="ml-2 text-[var(--text-3)]">({r.source})</span>
                      </span>
                    </label>
                  )
                })}
              </div>
            )}

            {diff.updated.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-[var(--text-2)]">
                  {t(lang, 'updatedKeys')}
                </div>
                {diff.updated.slice(0, 8).map((u) => (
                  <div key={u.keyPath} className="rounded-lg bg-[var(--block-2)] p-2 text-xs">
                    <div className="font-mono font-medium text-[var(--text)]">{u.keyPath}</div>
                    <div className="text-[var(--danger-text)] line-through">{u.oldSource}</div>
                    <div className="text-[var(--primary-text)]">{u.newSource}</div>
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
