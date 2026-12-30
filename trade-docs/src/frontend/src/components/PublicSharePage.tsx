import { useEffect, useRef, useState } from 'react'
import { Archive, Download, Lock, ShieldAlert } from 'lucide-react'
import { A4DocumentPreview } from '@/components/A4DocumentPreview'
import { api, downloadFile } from '@/lib/api'
import { applyDocumentTheme, showToast } from '@/lib/dootask'
import {
  connectEmbedResizeObserver,
  parseEmbedSearchParams,
} from '@/lib/embed'
import { setAppLocale, useI18n } from '@/lib/i18n'
import type { DocType, PublicSharePayload } from '@/lib/types'

interface PublicSharePageProps {
  token: string
}

export function PublicSharePage({ token }: PublicSharePageProps) {
  const { locale, t } = useI18n()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const embedParams = parseEmbedSearchParams(
    typeof window !== 'undefined' ? window.location.search : '',
  )

  const [payload, setPayload] = useState<PublicSharePayload | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [loading, setLoading] = useState(true)
  const [docType, setDocType] = useState<DocType>('CI')

  // Apply embed query params (?embed=1, theme=light|dark, lang=zh|en)
  useEffect(() => {
    if (embedParams.theme) {
      applyDocumentTheme(embedParams.theme)
    }
    if (embedParams.lang) {
      setAppLocale(embedParams.lang)
    }
    if (embedParams.embed) {
      document.documentElement.setAttribute('data-embed', '1')
    }
    return () => {
      document.documentElement.removeAttribute('data-embed')
    }
  }, [embedParams.embed, embedParams.theme, embedParams.lang])

  // Report content root height via ResizeObserver when embedded (?embed=1)
  useEffect(() => {
    return connectEmbedResizeObserver(rootRef.current, embedParams.embed)
  }, [embedParams.embed, payload, docType, unavailable])

  useEffect(() => {
    let alive = true
    setLoading(true)
    setUnavailable(false)
    api
      .getPublicShare(token)
      .then((res) => {
        if (!alive) return
        setPayload(res)
        if (!embedParams.lang && (res.lang === 'zh' || res.lang === 'en')) {
          setAppLocale(res.lang)
        }
        if (res.doc_types.length > 0) {
          setDocType(res.doc_types[0])
        }
      })
      .catch(() => {
        if (alive) {
          setPayload(null)
          setUnavailable(true)
        }
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [token])

  const handlePublicDownload = async (format: 'xlsx' | 'zip') => {
    try {
      await downloadFile(
        `/api/public/share/${encodeURIComponent(token)}/export?format=${format}`,
        `trade-docs_${format}.${format}`,
        false,
      )
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Download unavailable')
    }
  }

  return (
    <div
      ref={rootRef}
      className={
        embedParams.embed
          ? 'w-full bg-transparent p-2 sm:p-3'
          : 'min-h-screen w-full bg-[var(--canvas)] px-4 py-6 sm:px-6'
      }
    >
      <div className={embedParams.embed ? 'w-full space-y-3' : 'mx-auto max-w-4xl space-y-4'}>
        {!embedParams.hideHeader && (
          <header className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--block)] px-4 py-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#1E6B7B] text-white">
                <Lock className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-[var(--text)]">
                  {payload ? payload.label : t('appTitle')}
                </div>
                <div className="truncate text-xs text-[var(--text-3)]">
                  {payload
                    ? `${payload.snapshot.shipment_no} · Rev #${payload.revision_no} · ${
                        locale === 'zh' ? '货代只读单证包' : 'Read-Only Forwarder Pack'
                      }`
                    : locale === 'zh'
                      ? '只读单证包'
                      : 'Read-Only Document Pack'}
                </div>
              </div>
            </div>

            {payload && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handlePublicDownload('xlsx')}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>XLSX</span>
                </button>
                <button
                  type="button"
                  onClick={() => handlePublicDownload('zip')}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
                >
                  <Archive className="h-3.5 w-3.5" />
                  <span>ZIP</span>
                </button>
              </div>
            )}
          </header>
        )}

        {loading ? (
          <div className="rounded-2xl bg-[var(--block)] py-16 text-center text-sm text-[var(--text-3)]">
            {t('loading')}
          </div>
        ) : unavailable || !payload ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--fill)] text-[var(--text-3)]">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-base font-semibold text-[var(--text)]">
              {t('shareUnavailableTitle')}
            </h2>
            <p className="mt-1.5 max-w-md text-xs text-[var(--text-2)]">
              {t('shareUnavailableDesc')}
            </p>
          </div>
        ) : (
          <A4DocumentPreview
            snapshot={payload.snapshot}
            docType={docType}
            availableDocs={payload.doc_types}
            onDocTypeChange={setDocType}
            onPrint={() => window.print()}
            compactToolbar={embedParams.embed}
          />
        )}
      </div>
    </div>
  )
}
