import { useState } from 'react'
import { Download, Eraser, FileText, Loader2 } from 'lucide-react'
import { Checkbox } from '@/components/Checkbox'
import { DropZone } from '@/components/DropZone'
import { PrivacyBadge } from '@/components/PrivacyBadge'
import type { LocalOpPayload } from './OrganizeTool'
import { notify } from '@/lib/host-bridge'
import { useI18n } from '@/lib/i18n'
import {
  type PdfMetadataFields,
  readPdfMetadataLocal,
  writePdfMetadataLocal,
} from '@/lib/pdf-advanced'
import { downloadBlob, formatBytes, stripPdfExt } from '@/lib/utils'

export function MetadataTool({
  onRecordLocal,
}: {
  onRecordLocal: (op: LocalOpPayload) => void
}) {
  const { t } = useI18n()
  const [file, setFile] = useState<File | null>(null)
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null)
  const [meta, setMeta] = useState<PdfMetadataFields | null>(null)
  const [scrubDates, setScrubDates] = useState(false)
  const [saving, setSaving] = useState(false)

  const loadFile = async (files: File[]) => {
    const f = files[0]
    if (!f) return
    if (!f.name.toLowerCase().endsWith('.pdf') && f.type !== 'application/pdf') {
      notify.error(t('errInvalidPdf'))
      return
    }
    try {
      const bytes = new Uint8Array(await f.arrayBuffer())
      const parsed = await readPdfMetadataLocal(bytes)
      setFile(f)
      setPdfBytes(bytes)
      setMeta(parsed)
      setScrubDates(false)
    } catch {
      notify.error(t('errInvalidPdf'))
    }
  }

  const handleScrubAll = () => {
    if (!meta) return
    setMeta({
      ...meta,
      title: '',
      author: '',
      subject: '',
      keywords: '',
      creator: '',
      producer: '',
    })
    setScrubDates(true)
    notify.info(t('metaScrubDone'))
  }

  const handleExport = async () => {
    if (!pdfBytes || !file || !meta) return
    setSaving(true)
    const start = performance.now()
    try {
      const { bytes, pageCount } = await writePdfMetadataLocal(pdfBytes, {
        title: meta.title,
        author: meta.author,
        subject: meta.subject,
        keywords: meta.keywords,
        creator: meta.creator,
        producer: meta.producer,
        scrubDates,
      })
      const durationMs = Math.round(performance.now() - start)
      const isClean =
        !meta.author && !meta.creator && !meta.producer && scrubDates
      downloadBlob(
        new Blob([bytes as BlobPart], { type: 'application/pdf' }),
        `${stripPdfExt(file.name)}_${isClean ? 'cleaned' : 'meta'}.pdf`,
      )
      notify.success(t('metaSuccess'))
      onRecordLocal({
        operation: 'metadata',
        fileName: file.name,
        fileSize: file.size,
        outputSize: bytes.byteLength,
        pageCount,
        durationMs,
        status: 'success',
        summary: isClean ? 'scrubbed' : 'updated',
      })
    } catch {
      notify.error(t('errGeneric'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-[var(--text)]">
              {t('metaTitle')}
            </h2>
            <PrivacyBadge mode="local" />
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-3)]">
            {t('metaSubtitle')}
          </p>
        </div>
      </div>

      {!file || !meta ? (
        <DropZone
          accept="application/pdf,.pdf"
          title={t('dropSinglePdf')}
          hint={t('dropHintPdf')}
          buttonLabel={t('chooseFile')}
          onFiles={loadFile}
        />
      ) : (
        <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--separator)] pb-3.5">
            <div className="flex min-w-0 items-center gap-3">
              <FileText className="h-5 w-5 shrink-0 text-[var(--danger)]" />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-[var(--text)]">
                  {file.name}
                </p>
                <p className="text-xs text-[var(--text-3)] tabular-nums">
                  {t('pagesCount', { n: meta.pageCount })} ·{' '}
                  {formatBytes(file.size)}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="pt-btn-secondary cursor-pointer">
                {t('replaceFile')}
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) loadFile(Array.from(e.target.files))
                    e.target.value = ''
                  }}
                />
              </label>
              <button
                type="button"
                onClick={handleScrubAll}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)] transition-colors hover:opacity-90"
              >
                <Eraser className="h-3.5 w-3.5" />
                {t('metaScrubAll')}
              </button>
            </div>
          </div>

          <div className="grid max-w-2xl grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('secMetaTitle')}
              </label>
              <input
                type="text"
                value={meta.title}
                onChange={(e) => setMeta({ ...meta, title: e.target.value })}
                className="pt-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('secMetaAuthor')}
              </label>
              <input
                type="text"
                value={meta.author}
                onChange={(e) => setMeta({ ...meta, author: e.target.value })}
                className="pt-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('secMetaSubject')}
              </label>
              <input
                type="text"
                value={meta.subject}
                onChange={(e) => setMeta({ ...meta, subject: e.target.value })}
                className="pt-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('metaKeywords')}
              </label>
              <input
                type="text"
                value={meta.keywords}
                onChange={(e) => setMeta({ ...meta, keywords: e.target.value })}
                className="pt-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('secMetaCreator')}
              </label>
              <input
                type="text"
                value={meta.creator}
                onChange={(e) => setMeta({ ...meta, creator: e.target.value })}
                className="pt-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('secMetaProducer')}
              </label>
              <input
                type="text"
                value={meta.producer}
                onChange={(e) => setMeta({ ...meta, producer: e.target.value })}
                className="pt-input"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 max-w-2xl">
            <Checkbox
              checked={scrubDates}
              onChange={setScrubDates}
              label={t('metaScrubDatesLabel')}
            />
            <button
              type="button"
              onClick={handleExport}
              disabled={saving}
              className="pt-btn-primary"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              {saving ? t('processing') : t('metaExport')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
