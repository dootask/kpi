import { useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileUp, RefreshCw, Upload } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api, sha256Hex } from '@/lib/api'
import { formatBytes } from '@/lib/coords'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Asset, Folder, Project, UploadSession, Version } from '@/lib/types'

interface QueueItem {
  localId: string
  file: File
  session: UploadSession | null
  attachMode: 'suggested' | 'explicit' | 'new'
  carryOverOpen: boolean
  notes: string
  progress: number
  status: 'pending' | 'uploading' | 'ready_confirm' | 'done' | 'error'
  error?: string
  completedVersion?: Version
}

export interface UploadDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projects: Project[]
  defaultProjectId: string
  folders: Folder[]
  explicitAsset?: Asset | null
  onUploaded: (asset: Asset, version: Version) => void
}

async function probeVideoMeta(
  file: File,
): Promise<{ durationMS: number; width: number; height: number }> {
  if (!file.type.startsWith('video/')) return { durationMS: 0, width: 0, height: 0 }
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const v = document.createElement('video')
    v.preload = 'metadata'
    v.onloadedmetadata = () => {
      const durationMS = Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : 0
      const width = v.videoWidth || 0
      const height = v.videoHeight || 0
      URL.revokeObjectURL(url)
      resolve({ durationMS, width, height })
    }
    v.onerror = () => {
      URL.revokeObjectURL(url)
      resolve({ durationMS: 0, width: 0, height: 0 })
    }
    v.src = url
  })
}

export function UploadDrawer({
  open,
  onOpenChange,
  projects,
  defaultProjectId,
  folders,
  explicitAsset,
  onUploaded,
}: UploadDrawerProps) {
  const { t } = useI18n()
  const [projectId, setProjectId] = useState(defaultProjectId)
  const [folderId, setFolderId] = useState('')
  const [items, setItems] = useState<QueueItem[]>([])
  const [dragging, setDragging] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const effectiveProjectId = explicitAsset?.project_id || projectId || projects[0]?.id || ''

  const addFiles = (fileList: FileList | File[]) => {
    const arr = Array.from(fileList)
    const next: QueueItem[] = arr.map((f) => ({
      localId: `${f.name}-${f.size}-${Date.now()}-${Math.random()}`,
      file: f,
      session: null,
      attachMode: explicitAsset ? 'explicit' : 'suggested',
      carryOverOpen: true,
      notes: '',
      progress: 0,
      status: 'pending',
    }))
    setItems((prev) => [...prev, ...next])
  }

  const updateItem = (localId: string, patch: Partial<QueueItem>) => {
    setItems((prev) =>
      prev.map((it) => (it.localId === localId ? { ...it, ...patch } : it)),
    )
  }

  const startChunkUpload = async (item: QueueItem) => {
    if (!effectiveProjectId) {
      await showToast('error', t('selectProjectFirst'))
      return
    }
    updateItem(item.localId, { status: 'uploading', error: undefined })
    try {
      let sess = item.session
      if (!sess) {
        const expectedSHA = await sha256Hex(item.file).catch(() => '')
        const res = await api.initUpload({
          project_id: effectiveProjectId,
          folder_id: folderId,
          asset_id: explicitAsset?.id || '',
          filename: item.file.name,
          mime_type: item.file.type || 'application/octet-stream',
          total_size: item.file.size,
          chunk_size: 2 * 1024 * 1024,
          expected_sha256: expectedSHA,
        })
        sess = res.session
        updateItem(item.localId, { session: sess })
      } else {
        // Resume: refresh server received chunks
        const res = await api.getUploadSession(sess.id)
        sess = res.session
        updateItem(item.localId, { session: sess })
      }

      const received = new Set(sess.received_chunks || [])
      for (let i = 0; i < sess.total_chunks; i++) {
        if (received.has(i)) {
          updateItem(item.localId, {
            progress: Math.round(((i + 1) / sess.total_chunks) * 90),
          })
          continue
        }
        const start = i * sess.chunk_size
        const end = Math.min(start + sess.chunk_size, item.file.size)
        const blob = item.file.slice(start, end)
        const res = await api.uploadChunk(sess.id, i, blob)
        sess = res.session
        updateItem(item.localId, {
          session: sess,
          progress: Math.round(((i + 1) / sess.total_chunks) * 90),
        })
      }

      // If naming suggests an existing asset (and no explicit asset locked), ask user to confirm attaching vs new asset
      if (!explicitAsset && sess.suggested_asset_id) {
        updateItem(item.localId, {
          session: sess,
          status: 'ready_confirm',
          progress: 92,
        })
        return
      }

      await finalizeUpload({ ...item, session: sess })
    } catch (err) {
      updateItem(item.localId, {
        status: 'error',
        error: err instanceof Error ? err.message : 'Upload failed',
      })
    }
  }

  const finalizeUpload = async (item: QueueItem) => {
    if (!item.session) return
    updateItem(item.localId, { status: 'uploading', error: undefined })
    try {
      const videoMeta = await probeVideoMeta(item.file)
      const attachAssetId = explicitAsset
        ? explicitAsset.id
        : item.attachMode === 'suggested' && item.session.suggested_asset_id
          ? item.session.suggested_asset_id
          : ''
      const res = await api.completeUpload(item.session.id, {
        attach_asset_id: attachAssetId,
        folder_id: folderId,
        notes: item.notes,
        duration_ms: videoMeta.durationMS,
        width: videoMeta.width,
        height: videoMeta.height,
        carry_over_open: Boolean(attachAssetId) && item.carryOverOpen,
      })
      updateItem(item.localId, {
        status: 'done',
        progress: 100,
        completedVersion: res.version,
      })
      onUploaded(res.asset, res.version)
      await showToast('success', `${res.asset.name} v${res.version.version_num}`)
    } catch (err) {
      updateItem(item.localId, {
        status: 'error',
        error: err instanceof Error ? err.message : 'Complete failed',
      })
    }
  }

  const handleUploadAll = async () => {
    for (const item of items) {
      if (item.status === 'pending' || item.status === 'error') {
        await startChunkUpload(item)
      }
    }
  }

  const projectOptions = projects.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))
  const folderOptions = [
    { value: '', label: t('rootFolder') },
    ...folders
      .filter((f) => f.project_id === effectiveProjectId)
      .map((f) => ({ value: f.id, label: f.name })),
  ]

  return (
    <Drawer
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (!next) {
          setTimeout(() => setItems([]), 240)
        }
      }}
      title={
        explicitAsset
          ? `${t('uploadAsset')} · ${explicitAsset.name} (v${explicitAsset.latest_version_num + 1})`
          : t('uploadAsset')
      }
      description={t('uploadSafeHint')}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-[13px] font-medium text-[var(--text)] pf-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={items.length === 0 || items.every((i) => i.status === 'done' || i.status === 'uploading')}
            onClick={handleUploadAll}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white pf-hover-primary disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            {t('uploadAsset')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {!explicitAsset && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('tabProjects')}
              </label>
              <AppSelect
                value={effectiveProjectId}
                onValueChange={setProjectId}
                options={projectOptions}
                placeholder={t('allProjects')}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('folderLabel')}
              </label>
              <AppSelect
                value={folderId}
                onValueChange={setFolderId}
                options={folderOptions}
              />
            </div>
          </div>
        )}

        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files)
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors select-none ${
            dragging
              ? 'border-[var(--brand)] bg-[var(--primary-soft)]'
              : 'border-[var(--separator)] bg-[var(--fill-subtle)] hover:border-[var(--input-border-hover)]'
          }`}
        >
          <FileUp className="h-7 w-7 text-[var(--primary-text)]" />
          <p className="mt-2 text-sm font-medium text-[var(--text)]">
            {t('uploadDropHint')}
          </p>
          <p className="mt-1 text-xs text-[var(--text-3)]">
            PNG · JPEG · WebP · GIF · PDF · MP4 · WebM
          </p>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,video/mp4,video/webm"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) addFiles(e.target.files)
              e.target.value = ''
            }}
          />
        </div>

        {/* Upload Queue */}
        {items.length > 0 && (
          <div className="space-y-3">
            {items.map((it) => (
              <div
                key={it.localId}
                className="rounded-xl bg-[var(--block-2)] p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[var(--text)]">
                      {it.file.name}
                    </p>
                    <p className="text-xs text-[var(--text-3)] tabular-nums">
                      {formatBytes(it.file.size)} · {it.progress}%
                    </p>
                  </div>
                  {it.status === 'done' && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)]">
                      <CheckCircle2 className="h-4 w-4" />
                      v{it.completedVersion?.version_num}
                    </span>
                  )}
                  {it.status === 'error' && (
                    <button
                      type="button"
                      onClick={() => void startChunkUpload(it)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      {t('retryChunk')}
                    </button>
                  )}
                </div>

                {/* Progress bar */}
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                  <div
                    className={`h-full transition-all ${
                      it.status === 'error' ? 'bg-[var(--danger)]' : 'bg-[var(--brand)]'
                    }`}
                    style={{ width: `${it.progress}%` }}
                  />
                </div>

                {it.error && (
                  <p className="flex items-start gap-1.5 text-xs text-[var(--danger-text)]">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{it.error}</span>
                  </p>
                )}

                {/* Version Notes */}
                {it.status !== 'done' && (
                  <input
                    type="text"
                    value={it.notes}
                    onChange={(e) => updateItem(it.localId, { notes: e.target.value })}
                    placeholder={t('versionNotesPlaceholder')}
                    className="pf-input"
                  />
                )}

                {/* Naming-based version suggestion confirmation */}
                {it.status === 'ready_confirm' && it.session?.suggested_asset_id && (
                  <div className="rounded-lg bg-[var(--primary-soft)] p-3 space-y-2">
                    <p className="text-xs font-medium text-[var(--primary-text)]">
                      {t('attachSuggested')}: {it.session.suggested_asset_name} (v
                      {it.session.suggested_next_version})
                    </p>
                    <div className="flex flex-wrap gap-3 text-xs">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          checked={it.attachMode === 'suggested'}
                          onChange={() =>
                            updateItem(it.localId, { attachMode: 'suggested' })
                          }
                          className="accent-[var(--brand)]"
                        />
                        <span>
                          {t('attachSuggested')} (v{it.session.suggested_next_version})
                        </span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          checked={it.attachMode === 'new'}
                          onChange={() => updateItem(it.localId, { attachMode: 'new' })}
                          className="accent-[var(--brand)]"
                        />
                        <span>{t('createNewAsset')}</span>
                      </label>
                    </div>
                    {it.attachMode === 'suggested' && (
                      <label className="flex items-start gap-2 text-xs text-[var(--text-2)] cursor-pointer">
                        <span className="flex h-5 items-center">
                          <input
                            type="checkbox"
                            checked={it.carryOverOpen}
                            onChange={(e) =>
                              updateItem(it.localId, {
                                carryOverOpen: e.target.checked,
                              })
                            }
                            className="accent-[var(--brand)]"
                          />
                        </span>
                        <span className="leading-5">{t('carryOverToggle')}</span>
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={() => void finalizeUpload(it)}
                      className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white pf-hover-primary"
                    >
                      {t('confirm')}
                    </button>
                  </div>
                )}

                {explicitAsset && it.status !== 'done' && (
                  <label className="flex items-start gap-2 text-xs text-[var(--text-2)] cursor-pointer">
                    <span className="flex h-5 items-center">
                      <input
                        type="checkbox"
                        checked={it.carryOverOpen}
                        onChange={(e) =>
                          updateItem(it.localId, { carryOverOpen: e.target.checked })
                        }
                        className="accent-[var(--brand)]"
                      />
                    </span>
                    <span className="leading-5">{t('carryOverToggle')}</span>
                  </label>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Drawer>
  )
}
