import { useMemo, useState } from 'react'
import { Copy, Download, Loader2, Search } from 'lucide-react'
import { DropZone } from '@/components/DropZone'
import { PrivacyBadge } from '@/components/PrivacyBadge'
import type { LocalOpPayload } from './OrganizeTool'
import { notify } from '@/lib/host-bridge'
import { useI18n } from '@/lib/i18n'
import {
  type ExtractedPageText,
  extractPdfTextLocal,
} from '@/lib/pdf-advanced'
import { cn, downloadBlob, formatBytes, stripPdfExt } from '@/lib/utils'

function highlightMatches(text: string, query: string): React.ReactNode {
  const q = query.trim()
  if (!q) return text
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'))
  return parts.map((part, idx) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark
        key={idx}
        className="rounded bg-[var(--warning-soft)] px-0.5 text-[var(--warning-text)]"
      >
        {part}
      </mark>
    ) : (
      part
    ),
  )
}

export function TextExtractTool({
  onRecordLocal,
}: {
  onRecordLocal: (op: LocalOpPayload) => void
}) {
  const { t } = useI18n()
  const [file, setFile] = useState<File | null>(null)
  const [loading, setLoading] = useState(false)
  const [pages, setPages] = useState<ExtractedPageText[]>([])
  const [query, setQuery] = useState('')
  const [format, setFormat] = useState<'txt' | 'md'>('md')

  const loadFile = async (files: File[]) => {
    const f = files[0]
    if (!f) return
    if (!f.name.toLowerCase().endsWith('.pdf') && f.type !== 'application/pdf') {
      notify.error(t('errInvalidPdf'))
      return
    }
    setFile(f)
    setLoading(true)
    const start = performance.now()
    try {
      const bytes = new Uint8Array(await f.arrayBuffer())
      const extracted = await extractPdfTextLocal(bytes)
      const durationMs = Math.round(performance.now() - start)
      setPages(extracted)
      const totalChars = extracted.reduce((acc, p) => acc + p.charCount, 0)
      onRecordLocal({
        operation: 'extract_text',
        fileName: f.name,
        fileSize: f.size,
        outputSize: totalChars,
        pageCount: extracted.length,
        durationMs,
        status: 'success',
        summary: `${totalChars} chars`,
      })
    } catch {
      notify.error(t('errInvalidPdf'))
      setFile(null)
      setPages([])
    } finally {
      setLoading(false)
    }
  }

  const totalChars = useMemo(
    () => pages.reduce((acc, p) => acc + p.charCount, 0),
    [pages],
  )

  const matchCount = useMemo(() => {
    const q = query.trim()
    if (!q) return 0
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(escaped, 'gi')
    return pages.reduce((acc, p) => acc + (p.text.match(re)?.length ?? 0), 0)
  }, [pages, query])

  const buildOutput = (mode: 'txt' | 'md') => {
    if (mode === 'md') {
      const title = file ? `# ${stripPdfExt(file.name)}\n\n` : ''
      return (
        title +
        pages
          .map((p) => `## Page ${p.pageNumber}\n\n${p.text || '*(No text)*'}`)
          .join('\n\n---\n\n')
      )
    }
    return pages
      .map((p) => `===== Page ${p.pageNumber} =====\n${p.text}`)
      .join('\n\n')
  }

  const handleCopyAll = async () => {
    const text = buildOutput(format)
    try {
      await navigator.clipboard.writeText(text)
      notify.success(t('extCopied'))
    } catch {
      const ta = document.createElement('textarea')
      ta.value = text
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
      notify.success(t('extCopied'))
    }
  }

  const handleDownload = (mode: 'txt' | 'md') => {
    if (!file) return
    const content = buildOutput(mode)
    const mime =
      mode === 'md'
        ? 'text/markdown; charset=utf-8'
        : 'text/plain; charset=utf-8'
    downloadBlob(
      new Blob([content], { type: mime }),
      `${stripPdfExt(file.name)}.${mode}`,
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-[var(--text)]">
              {t('extTitle')}
            </h2>
            <PrivacyBadge mode="local" />
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-3)]">
            {t('extSubtitle')}
          </p>
        </div>

        {file && !loading && (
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
              onClick={handleCopyAll}
              disabled={totalChars === 0}
              className="pt-btn-secondary"
            >
              <Copy className="h-3.5 w-3.5" />
              {t('extCopyAll')}
            </button>
            <button
              type="button"
              onClick={() => handleDownload('txt')}
              disabled={totalChars === 0}
              className="pt-btn-secondary"
            >
              <Download className="h-3.5 w-3.5" />
              {t('extDownloadTxt')}
            </button>
            <button
              type="button"
              onClick={() => handleDownload('md')}
              disabled={totalChars === 0}
              className="pt-btn-primary"
            >
              <Download className="h-3.5 w-3.5" />
              {t('extDownloadMd')}
            </button>
          </div>
        )}
      </div>

      {!file ? (
        <DropZone
          accept="application/pdf,.pdf"
          title={t('dropSinglePdf')}
          hint={t('dropHintPdf')}
          buttonLabel={t('chooseFile')}
          onFiles={loadFile}
        />
      ) : (
        <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--separator)] pb-3.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
              <span className="max-w-[220px] truncate font-medium text-[var(--text)]">
                {file.name}
              </span>
              <span className="tabular-nums text-[var(--text-3)]">
                {formatBytes(file.size)}
              </span>
              <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 tabular-nums">
                {t('pagesCount', { n: pages.length })}
              </span>
              <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[var(--primary-text)] tabular-nums">
                {t('extCharCount', { n: totalChars })}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('extSearchPlaceholder')}
                  className="pt-input pl-8"
                />
              </div>
              {query.trim() && (
                <span className="rounded-full bg-[var(--warning-soft)] px-2.5 py-1 text-xs font-medium text-[var(--warning-text)] tabular-nums">
                  {t('extMatchesCount', { n: matchCount })}
                </span>
              )}
              <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
                {(
                  [
                    { key: 'md', label: t('extFormatMd') },
                    { key: 'txt', label: t('extFormatTxt') },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setFormat(item.key)}
                    className={cn(
                      'h-[28px] rounded-[10px] px-2.5 text-xs font-medium transition-colors',
                      format === item.key
                        ? 'bg-[var(--segment)] text-[var(--text)]'
                        : 'text-[var(--text-2)] hover:text-[var(--text)]',
                    )}
                    style={
                      format === item.key
                        ? { boxShadow: 'var(--segment-shadow)' }
                        : undefined
                    }
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {loading ? (
            <div className="flex flex-col items-center justify-center py-14 text-[var(--text-3)]">
              <Loader2 className="h-6 w-6 animate-spin text-[var(--brand)]" />
              <p className="mt-2.5 text-xs">{t('extExtracting')}</p>
            </div>
          ) : totalChars === 0 ? (
            <div className="py-12 text-center text-sm text-[var(--text-3)]">
              {t('extEmptyText')}
            </div>
          ) : (
            <div className="max-h-[540px] space-y-3 overflow-y-auto overscroll-contain pr-1">
              {pages.map((p) => (
                <div
                  key={p.pageNumber}
                  className="rounded-xl bg-[var(--block-2)] p-3.5"
                >
                  <div className="mb-2 flex items-center justify-between text-xs text-[var(--text-3)]">
                    <span className="font-semibold text-[var(--text-2)] tabular-nums">
                      {format === 'md'
                        ? `## Page ${p.pageNumber}`
                        : t('pageLabel', { n: p.pageNumber })}
                    </span>
                    <span className="tabular-nums">
                      {t('extCharCount', { n: p.charCount })}
                    </span>
                  </div>
                  <pre className="whitespace-pre-wrap break-words font-sans text-[13px] leading-relaxed text-[var(--text)]">
                    {p.text
                      ? highlightMatches(p.text, query)
                      : t('extEmptyText')}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
