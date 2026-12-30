import { useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  FileText,
  Gauge,
  Loader2,
  Lock,
  Unlock,
} from 'lucide-react'
import { Checkbox } from '@/components/Checkbox'
import { DropZone } from '@/components/DropZone'
import { PrivacyBadge } from '@/components/PrivacyBadge'
import { MetadataTool } from './MetadataTool'
import type { LocalOpPayload } from './OrganizeTool'
import { api, type InspectResult, type ServerPdfBlobResult } from '@/lib/api'
import { notify } from '@/lib/host-bridge'
import { useI18n } from '@/lib/i18n'
import { cn, downloadBlob, formatBytes, formatDuration } from '@/lib/utils'

type SecTab = 'encrypt' | 'decrypt' | 'optimize' | 'inspect' | 'metadata'

export function SecurityTool({
  hostConnected,
  maxUploadMB,
  onRecordLocal,
  onServerCompleted,
}: {
  hostConnected: boolean
  maxUploadMB: number
  onRecordLocal: (op: LocalOpPayload) => void
  onServerCompleted: () => void
}) {
  const { t } = useI18n()
  const [tab, setTab] = useState<SecTab>('encrypt')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)

  // Encrypt
  const [userPw, setUserPw] = useState('')
  const [ownerPw, setOwnerPw] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [allowPrint, setAllowPrint] = useState(true)
  const [allowCopy, setAllowCopy] = useState(false)
  const [allowModify, setAllowModify] = useState(false)
  const [allowAnnotate, setAllowAnnotate] = useState(true)

  // Decrypt & Inspect password
  const [docPw, setDocPw] = useState('')

  // Results
  const [optResult, setOptResult] = useState<ServerPdfBlobResult | null>(null)
  const [inspectResult, setInspectResult] = useState<InspectResult | null>(null)

  const maxBytes = maxUploadMB * 1024 * 1024

  const pickFile = (files: File[]) => {
    const f = files[0]
    if (!f) return
    if (!f.name.toLowerCase().endsWith('.pdf') && f.type !== 'application/pdf') {
      notify.error(t('errInvalidPdf'))
      return
    }
    if (f.size > maxBytes) {
      notify.error(t('errFileTooLarge', { mb: maxUploadMB }))
      return
    }
    setFile(f)
    setOptResult(null)
    setInspectResult(null)
  }

  const runEncrypt = async () => {
    if (!file) return
    if (!userPw.trim() && !ownerPw.trim()) {
      notify.error(t('errPasswordRequired'))
      return
    }
    setBusy(true)
    try {
      const res = await api.encryptPdf(file, {
        userPassword: userPw,
        ownerPassword: ownerPw,
        allowPrint,
        allowCopy,
        allowModify,
        allowAnnotate,
      })
      downloadBlob(res.blob, res.fileName)
      notify.success(`${t('secEncryptTab')} · ${formatDuration(res.durationMs)}`)
      onServerCompleted()
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('errGeneric'))
    } finally {
      setBusy(false)
    }
  }

  const runDecrypt = async () => {
    if (!file) return
    if (!docPw.trim()) {
      notify.error(t('errPasswordRequired'))
      return
    }
    setBusy(true)
    try {
      const res = await api.decryptPdf(file, docPw)
      downloadBlob(res.blob, res.fileName)
      notify.success(`${t('secDecryptTab')} · ${formatDuration(res.durationMs)}`)
      onServerCompleted()
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('errGeneric'))
    } finally {
      setBusy(false)
    }
  }

  const runOptimize = async () => {
    if (!file) return
    setBusy(true)
    try {
      const res = await api.optimizePdf(file)
      setOptResult(res)
      notify.success(
        res.savedBytes > 0
          ? t('secSavedPct', { pct: res.savedPercent.toFixed(1) })
          : t('secNoSmaller'),
      )
      onServerCompleted()
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('errGeneric'))
    } finally {
      setBusy(false)
    }
  }

  const runInspect = async () => {
    if (!file) return
    setBusy(true)
    try {
      const res = await api.inspectPdf(file, docPw.trim() || undefined)
      setInspectResult(res)
      onServerCompleted()
    } catch (err) {
      notify.error(err instanceof Error ? err.message : t('errGeneric'))
    } finally {
      setBusy(false)
    }
  }

  const subtitle =
    tab === 'encrypt'
      ? t('secEncryptSubtitle')
      : tab === 'decrypt'
        ? t('secDecryptSubtitle')
        : tab === 'optimize'
          ? t('secOptimizeSubtitle')
          : t('secInspectSubtitle')

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="pt-no-scrollbar inline-flex max-w-full overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
            {(
              [
                { key: 'encrypt', label: t('secEncryptTab') },
                { key: 'decrypt', label: t('secDecryptTab') },
                { key: 'optimize', label: t('secOptimizeTab') },
                { key: 'inspect', label: t('secInspectTab') },
                { key: 'metadata', label: t('secMetadataTab') },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setTab(item.key)
                  setOptResult(null)
                  setInspectResult(null)
                }}
                className={cn(
                  'h-[28px] shrink-0 whitespace-nowrap rounded-[10px] px-3 text-xs font-medium transition-colors',
                  tab === item.key
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]',
                )}
                style={
                  tab === item.key
                    ? { boxShadow: 'var(--segment-shadow)' }
                    : undefined
                }
              >
                {item.label}
              </button>
            ))}
          </div>
          {tab !== 'metadata' && <PrivacyBadge mode="server" />}
        </div>
      </div>

      {tab === 'metadata' ? (
        <MetadataTool onRecordLocal={onRecordLocal} />
      ) : (
        <>
          <p className="text-xs text-[var(--text-3)]">{subtitle}</p>

          {!hostConnected && (
            <div className="rounded-xl bg-[var(--warning-soft)] px-4 py-2.5 text-xs text-[var(--warning-text)]">
              {t('standaloneNotice')}
            </div>
          )}

          {!file ? (
        <DropZone
          accept="application/pdf,.pdf"
          title={t('dropSinglePdf')}
          hint={t('dropHintServerPdf', { mb: maxUploadMB })}
          buttonLabel={t('chooseFile')}
          onFiles={pickFile}
        />
      ) : (
        <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-5">
          {/* File header */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--separator)] pb-3.5">
            <div className="flex min-w-0 items-center gap-3">
              <FileText className="h-5 w-5 shrink-0 text-[var(--danger)]" />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-[var(--text)]">
                  {file.name}
                </p>
                <p className="text-xs text-[var(--text-3)] tabular-nums">
                  {formatBytes(file.size)}
                </p>
              </div>
            </div>
            <label className="pt-btn-secondary cursor-pointer">
              {t('replaceFile')}
              <input
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) pickFile(Array.from(e.target.files))
                  e.target.value = ''
                }}
              />
            </label>
          </div>

          {tab === 'encrypt' && (
            <div className="max-w-xl space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('secUserPw')}
                  </label>
                  <div className="relative">
                    <input
                      type={showPw ? 'text' : 'password'}
                      value={userPw}
                      onChange={(e) => setUserPw(e.target.value)}
                      placeholder={t('secUserPwPlaceholder')}
                      className="pt-input pr-9"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw((v) => !v)}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--text-3)] hover:text-[var(--text)]"
                      aria-label="Toggle password"
                    >
                      {showPw ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('secOwnerPw')}
                  </label>
                  <input
                    type={showPw ? 'text' : 'password'}
                    value={ownerPw}
                    onChange={(e) => setOwnerPw(e.target.value)}
                    placeholder={t('secOwnerPwPlaceholder')}
                    className="pt-input"
                  />
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-medium text-[var(--text-2)]">
                  {t('secPermissions')}
                </p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <Checkbox
                    checked={allowPrint}
                    onChange={setAllowPrint}
                    label={t('secAllowPrint')}
                  />
                  <Checkbox
                    checked={allowCopy}
                    onChange={setAllowCopy}
                    label={t('secAllowCopy')}
                  />
                  <Checkbox
                    checked={allowModify}
                    onChange={setAllowModify}
                    label={t('secAllowModify')}
                  />
                  <Checkbox
                    checked={allowAnnotate}
                    onChange={setAllowAnnotate}
                    label={t('secAllowAnnotate')}
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={runEncrypt}
                disabled={busy || !hostConnected}
                className="pt-btn-primary"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Lock className="h-4 w-4" />
                )}
                {busy ? t('processing') : t('secEncryptAction')}
              </button>
            </div>
          )}

          {tab === 'decrypt' && (
            <div className="max-w-md space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('secDecryptPw')}
                </label>
                <div className="relative">
                  <input
                    type={showPw ? 'text' : 'password'}
                    value={docPw}
                    onChange={(e) => setDocPw(e.target.value)}
                    placeholder={t('secDecryptPwPlaceholder')}
                    className="pt-input pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--text-3)] hover:text-[var(--text)]"
                    aria-label="Toggle password"
                  >
                    {showPw ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={runDecrypt}
                disabled={busy || !hostConnected}
                className="pt-btn-primary"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Unlock className="h-4 w-4" />
                )}
                {busy ? t('processing') : t('secDecryptAction')}
              </button>
            </div>
          )}

          {tab === 'optimize' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={runOptimize}
                  disabled={busy || !hostConnected}
                  className="pt-btn-primary"
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Gauge className="h-4 w-4" />
                  )}
                  {busy ? t('processing') : t('secOptimizeAction')}
                </button>
                {optResult && (
                  <button
                    type="button"
                    onClick={() =>
                      downloadBlob(optResult.blob, optResult.fileName)
                    }
                    className="pt-btn-secondary"
                  >
                    <Download className="h-4 w-4" />
                    {t('secDownloadResult')}
                  </button>
                )}
              </div>

              {optResult && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                    <p className="text-xs text-[var(--text-3)]">
                      {t('secOriginalSize')}
                    </p>
                    <p className="mt-1 text-base font-semibold text-[var(--text)] tabular-nums">
                      {formatBytes(optResult.originalSize)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                    <p className="text-xs text-[var(--text-3)]">
                      {t('secOptimizedSize')}
                    </p>
                    <p className="mt-1 text-base font-semibold text-[var(--text)] tabular-nums">
                      {formatBytes(optResult.outputSize)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[var(--primary-soft)] p-3.5">
                    <p className="text-xs text-[var(--primary-text)]">
                      {t('secSavedLabel')}
                    </p>
                    <p className="mt-1 text-base font-semibold text-[var(--primary-text)] tabular-nums">
                      {optResult.savedBytes > 0
                        ? t('secSavedPct', {
                            pct: optResult.savedPercent.toFixed(1),
                          })
                        : t('secNoSmaller')}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                    <p className="text-xs text-[var(--text-3)]">
                      {t('secDuration')}
                    </p>
                    <p className="mt-1 text-base font-semibold text-[var(--text)] tabular-nums">
                      {formatDuration(optResult.durationMs)}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'inspect' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-full max-w-xs">
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('secInspectPwOptional')}
                  </label>
                  <input
                    type="password"
                    value={docPw}
                    onChange={(e) => setDocPw(e.target.value)}
                    placeholder="••••••"
                    className="pt-input"
                  />
                </div>
                <button
                  type="button"
                  onClick={runInspect}
                  disabled={busy || !hostConnected}
                  className="pt-btn-primary"
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <FileCheck2 className="h-4 w-4" />
                  )}
                  {busy ? t('processing') : t('secInspectAction')}
                </button>
              </div>

              {inspectResult && (
                <div className="space-y-4 border-t border-[var(--separator)] pt-4">
                  {/* Status Banner */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        'inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-semibold',
                        inspectResult.validStrict
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : inspectResult.validRelaxed
                            ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                            : 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
                      )}
                    >
                      {inspectResult.validStrict ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5" />
                      )}
                      {inspectResult.validStrict
                        ? t('secStrictValid')
                        : inspectResult.validRelaxed
                          ? t('secRelaxedValid')
                          : t('secInvalidPdf')}
                    </span>
                    <span className="rounded-full bg-[var(--fill)] px-2.5 py-1 text-xs text-[var(--text-2)] tabular-nums">
                      {t('secMetaVersion')}: {inspectResult.version || '—'}
                    </span>
                    <span className="rounded-full bg-[var(--fill)] px-2.5 py-1 text-xs text-[var(--text-2)] tabular-nums">
                      {t('secMetaPages')}: {inspectResult.pageCount}
                    </span>
                    <span
                      className={cn(
                        'rounded-full px-2.5 py-1 text-xs font-medium',
                        inspectResult.encrypted
                          ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                          : 'bg-[var(--fill)] text-[var(--text-2)]',
                      )}
                    >
                      {t('secMetaEncrypted')}:{' '}
                      {inspectResult.encrypted
                        ? t('secMetaYes')
                        : t('secMetaNo')}
                    </span>
                  </div>

                  {inspectResult.relaxedError && (
                    <div className="rounded-xl bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs text-[var(--danger-text)] break-words">
                      {inspectResult.relaxedError}
                    </div>
                  )}

                  {/* Metadata Grid */}
                  <div className="grid grid-cols-1 gap-x-6 gap-y-2.5 rounded-xl bg-[var(--block-2)] p-4 sm:grid-cols-2">
                    {(
                      [
                        [t('secMetaTitle'), inspectResult.title],
                        [t('secMetaAuthor'), inspectResult.author],
                        [t('secMetaSubject'), inspectResult.subject],
                        [t('secMetaCreator'), inspectResult.creator],
                        [t('secMetaProducer'), inspectResult.producer],
                        [t('secMetaCreated'), inspectResult.creationDate],
                        [t('secMetaModified'), inspectResult.modificationDate],
                      ] as const
                    ).map(([label, val]) => (
                      <div key={label} className="min-w-0">
                        <span className="text-[11px] text-[var(--text-3)]">
                          {label}
                        </span>
                        <p className="truncate text-xs font-medium text-[var(--text)]">
                          {val || t('secEmptyMeta')}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Page Sizes */}
                  {inspectResult.pageSizes.length > 0 && (
                    <div>
                      <p className="mb-2 text-xs font-medium text-[var(--text-2)]">
                        {t('secMetaPageSizes')}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {inspectResult.pageSizes.map((ps, i) => (
                          <span
                            key={i}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--block-2)] px-3 py-1.5 text-xs text-[var(--text)] tabular-nums"
                          >
                            <span className="font-medium">{ps.label}</span>
                            <span className="text-[var(--text-3)]">
                              ({ps.widthPt}×{ps.heightPt} pt)
                            </span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Structural flags */}
                  <div>
                    <p className="mb-2 text-xs font-medium text-[var(--text-2)]">
                      {t('secMetaFlags')}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          [t('secFlagLinearized'), inspectResult.linearized],
                          [t('secFlagTagged'), inspectResult.tagged],
                          [t('secFlagXref'), inspectResult.usingXRefStreams],
                          [
                            t('secFlagObjStream'),
                            inspectResult.usingObjectStreams,
                          ],
                          [t('secFlagForm'), inspectResult.hasForm],
                          [t('secFlagSig'), inspectResult.hasSignatures],
                          [t('secFlagBookmarks'), inspectResult.hasBookmarks],
                        ] as const
                      ).map(([label, active]) => (
                        <span
                          key={label}
                          className={cn(
                            'rounded-full px-2.5 py-1 text-xs',
                            active
                              ? 'bg-[var(--primary-soft)] font-medium text-[var(--primary-text)]'
                              : 'bg-[var(--fill)] text-[var(--text-3)]',
                          )}
                        >
                          {label}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
        </>
      )}
    </div>
  )
}
