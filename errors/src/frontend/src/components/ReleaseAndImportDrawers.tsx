import { useEffect, useState } from 'react'
import { Upload } from 'lucide-react'
import { Drawer } from './Drawer'
import { AppSelect } from './AppSelect'
import { t, type Lang } from '@/lib/i18n'
import type { Release } from '@/lib/types'
import { createRelease, importEventsBatch, uploadSourceMap } from '@/lib/api'
import { showToast } from '@/lib/host'

export function ReleaseDrawer({
  open,
  projectId,
  environments,
  lang,
  onClose,
  onCreated,
}: {
  open: boolean
  projectId: string
  environments: string[]
  lang: Lang
  onClose: () => void
  onCreated: () => void
}) {
  const [version, setVersion] = useState('')
  const [environment, setEnvironment] = useState('production')
  const [artifactId, setArtifactId] = useState('')
  const [commitSha, setCommitSha] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setVersion('')
    setEnvironment(environments[0] || 'production')
    setArtifactId('')
    setCommitSha('')
    setNotes('')
  }, [open, environments])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!version.trim()) {
      showToast('error', lang === 'zh' ? '请填写版本号' : 'Version is required')
      return
    }
    setBusy(true)
    try {
      await createRelease({
        projectId,
        version: version.trim(),
        environment,
        artifactId: artifactId.trim(),
        commitSha: commitSha.trim(),
        notes: notes.trim(),
      })
      showToast('success', lang === 'zh' ? '版本已登记并分配递增部署序号' : 'Release registered')
      onCreated()
      onClose()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to create release')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose()
      }}
      title={t(lang, 'newRelease')}
      sizeClassName="md:max-w-md"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text-2)] err-hover-button"
          >
            {t(lang, 'cancel')}
          </button>
          <button
            type="submit"
            form="err-release-form"
            disabled={busy}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white err-hover-primary disabled:opacity-50"
          >
            {t(lang, 'create')}
          </button>
        </>
      }
    >
      <form id="err-release-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '版本号 *' : 'Release Version *'}
          </label>
          <input
            type="text"
            className="err-input font-mono"
            value={version}
            onChange={(e) => setVersion(e.target.value)}
            placeholder="v1.5.0"
          />
          <p className="text-[11px] text-[var(--text-3)]">
            {lang === 'zh'
              ? '系统自动分配单调递增部署序号（deploy_seq），用于精准回归判定。'
              : 'Automatically receives a monotonically increasing deploy_seq for regression detection.'}
          </p>
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '部署环境' : 'Environment'}
          </label>
          <AppSelect
            value={environment}
            onValueChange={setEnvironment}
            options={(environments.length > 0 ? environments : ['production', 'staging']).map((e) => ({
              value: e,
              label: e,
            }))}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '制品号 (Artifact ID)' : 'Artifact ID'}
            </label>
            <input
              type="text"
              className="err-input font-mono"
              value={artifactId}
              onChange={(e) => setArtifactId(e.target.value)}
              placeholder="order-web-1.5.0"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">Commit SHA</label>
            <input
              type="text"
              className="err-input font-mono"
              value={commitSha}
              onChange={(e) => setCommitSha(e.target.value)}
              placeholder="7f3c9a1"
            />
          </div>
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '变更说明' : 'Release Notes'}
          </label>
          <textarea
            rows={3}
            className="err-textarea"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
      </form>
    </Drawer>
  )
}

export function SourceMapDrawer({
  open,
  projectId,
  releases,
  defaultRelease,
  lang,
  onClose,
  onUploaded,
}: {
  open: boolean
  projectId: string
  releases: Release[]
  defaultRelease?: string
  lang: Lang
  onClose: () => void
  onUploaded: () => void
}) {
  const [releaseVersion, setReleaseVersion] = useState('')
  const [minifiedFile, setMinifiedFile] = useState('')
  const [sourceMapJson, setSourceMapJson] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setReleaseVersion(defaultRelease || releases[0]?.version || '')
    setMinifiedFile('')
    setSourceMapJson('')
  }, [open, defaultRelease, releases])

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const text = await file.text()
    setSourceMapJson(text)
    if (!minifiedFile) {
      setMinifiedFile(file.name.replace(/\.map$/i, ''))
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!releaseVersion || !minifiedFile.trim() || !sourceMapJson.trim()) {
      showToast('error', lang === 'zh' ? '请填写版本、压缩文件名并上传 SourceMap 内容' : 'All fields are required')
      return
    }
    setBusy(true)
    try {
      await uploadSourceMap({
        projectId,
        releaseVersion,
        minifiedFile: minifiedFile.trim(),
        sourceMapJson: sourceMapJson.trim(),
      })
      showToast('success', lang === 'zh' ? 'SourceMap 已上传并关联至版本' : 'SourceMap uploaded')
      onUploaded()
      onClose()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Upload failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose()
      }}
      title={t(lang, 'uploadSourceMap')}
      description={t(lang, 'sourceMapsHint')}
      sizeClassName="md:max-w-lg"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text-2)] err-hover-button"
          >
            {t(lang, 'cancel')}
          </button>
          <button
            type="submit"
            form="err-sm-form"
            disabled={busy}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white err-hover-primary disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{t(lang, 'uploadSourceMap')}</span>
          </button>
        </>
      }
    >
      <form id="err-sm-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '关联版本 *' : 'Release Version *'}
          </label>
          <AppSelect
            value={releaseVersion}
            onValueChange={setReleaseVersion}
            options={releases.map((r) => ({
              value: r.version,
              label: `${r.version} (#${r.deploySeq})`,
            }))}
            placeholder="v1.4.0"
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '压缩文件名（匹配堆栈 filename）*' : 'Minified File Path *'}
          </label>
          <input
            type="text"
            className="err-input font-mono"
            value={minifiedFile}
            onChange={(e) => setMinifiedFile(e.target.value)}
            placeholder="assets/checkout.min.js"
          />
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-[var(--text-2)]">
              SourceMap v3 JSON *
            </label>
            <label className="cursor-pointer text-xs font-medium text-[var(--primary-text)] hover:underline">
              {lang === 'zh' ? '选择本地 .map 文件' : 'Choose local .map file'}
              <input
                type="file"
                accept=".map,.json"
                className="hidden"
                onChange={(e) => void handleFilePick(e)}
              />
            </label>
          </div>
          <textarea
            rows={8}
            className="err-textarea font-mono text-xs"
            value={sourceMapJson}
            onChange={(e) => setSourceMapJson(e.target.value)}
            placeholder='{"version":3,"file":"app.min.js","sources":["src/app.ts"],"names":["submit"],"mappings":"AAAA"}'
          />
        </div>
      </form>
    </Drawer>
  )
}

export function BatchImportDrawer({
  open,
  projectId,
  defaultRelease,
  lang,
  onClose,
  onImported,
}: {
  open: boolean
  projectId: string
  defaultRelease?: string
  lang: Lang
  onClose: () => void
  onImported: () => void
}) {
  const [jsonText, setJsonText] = useState('')
  const [busy, setBusy] = useState(false)

  const samplePayload = JSON.stringify(
    [
      {
        event_id: `offline-batch-${Date.now()}-1`,
        environment: 'production',
        release: defaultRelease || 'v1.4.0',
        error_type: 'CheckoutValidationError',
        error_code: 'ERR_ORDER_422',
        message: 'ERR_ORDER_422: invalid shipping zip for order ord-771234',
        user_id: 'offline-user-1',
        frames: [
          {
            filename: 'src/checkout/validate.ts',
            function: 'validateAddress',
            line: 64,
            column: 12,
            in_app: true,
          },
        ],
        tags: { service: 'order-web', module: 'checkout' },
        context: { url_path: '/checkout/address', http_method: 'POST', status_code: 422 },
      },
    ],
    null,
    2,
  )

  useEffect(() => {
    if (open && !jsonText) {
      setJsonText(samplePayload)
    }
  }, [open])

  const handleImport = async () => {
    let parsed: unknown
    try {
      parsed = JSON.parse(jsonText)
    } catch {
      showToast('error', lang === 'zh' ? 'JSON 格式无效' : 'Invalid JSON syntax')
      return
    }
    const events = Array.isArray(parsed) ? parsed : [parsed]
    setBusy(true)
    try {
      const res = await importEventsBatch(projectId, events)
      showToast(
        'success',
        lang === 'zh'
          ? `导入完成：接收 ${res.accepted}，去重 ${res.deduped}，忽略 ${res.ignored}，失败 ${res.failed}`
          : `Imported: ${res.accepted} accepted, ${res.deduped} deduped, ${res.ignored} ignored, ${res.failed} failed`,
      )
      onImported()
      onClose()
    } catch (e) {
      showToast('error', e instanceof Error ? e.message : 'Import failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose()
      }}
      title={t(lang, 'importBatch')}
      description={
        lang === 'zh'
          ? '粘贴自有轻量协议 JSON 事件数组，入库前自动执行完整脱敏、去重与指纹归并。'
          : 'Paste a JSON array of lightweight events. Full redaction, dedup, and grouping apply.'
      }
      sizeClassName="md:max-w-xl"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text-2)] err-hover-button"
          >
            {t(lang, 'cancel')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleImport()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white err-hover-primary disabled:opacity-50"
          >
            {t(lang, 'confirm')}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-[var(--text-2)]">JSON Events Array</span>
          <button
            type="button"
            onClick={() => setJsonText(samplePayload)}
            className="text-xs font-medium text-[var(--primary-text)] hover:underline"
          >
            {lang === 'zh' ? '填充示例样本' : 'Load sample payload'}
          </button>
        </div>
        <textarea
          rows={14}
          className="err-textarea font-mono text-xs"
          value={jsonText}
          onChange={(e) => setJsonText(e.target.value)}
        />
      </div>
    </Drawer>
  )
}
