import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Download,
  FileDown,
  Lock,
  MessageSquare,
  Printer,
  Send,
  ShieldOff,
} from 'lucide-react'
import { PrintChecklistModal } from '@/components/PrintChecklistModal'
import {
  ProofCanvas,
  type DraftShape,
  type DrawTool,
} from '@/components/ProofCanvas'
import { StatusBadge } from '@/components/StatusBadge'
import { api, ApiError } from '@/lib/api'
import { formatTimecode } from '@/lib/coords'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Annotation, PublicSharePayload, Version } from '@/lib/types'

export function PublicSharePage({ token }: { token: string }) {
  const { t } = useI18n()
  const sp = new URLSearchParams(window.location.search)
  const isEmbed = sp.get('embed') === '1'
  const hideHeader = sp.get('hideHeader') === '1'

  const [payload, setPayload] = useState<PublicSharePayload | null>(null)
  const [passcode, setPasscode] = useState('')
  const [needPasscode, setNeedPasscode] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [loading, setLoading] = useState(true)

  const [annotations, setAnnotations] = useState<Annotation[]>([])
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null)
  const [activeTool, setActiveTool] = useState<DrawTool>('point')
  const [pageNum, setPageNum] = useState(1)
  const [videoTimeMS, setVideoTimeMS] = useState(0)
  const [rangeStartMS, setRangeStartMS] = useState<number | null>(null)
  const [rangeEndMS, setRangeEndMS] = useState<number | null>(null)

  const [guestName, setGuestName] = useState('')
  const [draftShape, setDraftShape] = useState<DraftShape | null>(null)
  const [draftBody, setDraftBody] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [printOpen, setPrintOpen] = useState(false)

  const contentRef = useRef<HTMLDivElement | null>(null)

  // Auto-sync embed height per UI_GUIDELINES §7
  useEffect(() => {
    if (!isEmbed || window.parent === window) return
    const el = contentRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let lastHeight = 0
    let timer = 0
    const report = () => {
      const h = Math.ceil(el.getBoundingClientRect().height)
      if (h > 0 && h !== lastHeight) {
        lastHeight = h
        const targetOrigin = document.referrer
          ? new URL(document.referrer).origin
          : '*'
        window.parent.postMessage(
          { type: 'dootask:proof:resize', height: h },
          targetOrigin,
        )
      }
    }
    report()
    const obs = new ResizeObserver(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(report, 50)
    })
    obs.observe(el)
    return () => {
      window.clearTimeout(timer)
      obs.disconnect()
    }
  }, [isEmbed, payload, annotations.length])

  const loadShare = useCallback(
    async (code = '') => {
      setLoading(true)
      setUnavailable(false)
      setNeedPasscode(false)
      try {
        const res = await api.getPublicShare(token, code)
        setPayload(res)
        setAnnotations(res.annotations)
      } catch (err) {
        if (err instanceof ApiError && err.code === 'passcode_required') {
          setNeedPasscode(true)
        } else {
          setUnavailable(true)
        }
      } finally {
        setLoading(false)
      }
    },
    [token],
  )

  useEffect(() => {
    void loadShare()
  }, [loadShare])

  const handleSubmitGuestAnnotation = async () => {
    if (!payload || !draftShape || !draftBody.trim()) return
    setSubmitting(true)
    try {
      const res = await api.createPublicAnnotation(token, passcode, {
        guest_name: guestName.trim() || 'Guest',
        shape_type: draftShape.shape_type,
        page_num: draftShape.page_num,
        x: draftShape.x,
        y: draftShape.y,
        w: draftShape.w,
        h: draftShape.h,
        points: draftShape.points,
        pdf_rotation: draftShape.pdf_rotation,
        pdf_crop_box: draftShape.pdf_crop_box,
        time_start_ms: draftShape.time_start_ms,
        time_end_ms: draftShape.time_end_ms,
        body: draftBody.trim(),
      })
      setAnnotations((prev) => [...prev, res.annotation])
      setSelectedAnnId(res.annotation.id)
      setDraftShape(null)
      setDraftBody('')
    } catch (err) {
      if (err instanceof ApiError && (err.status === 410 || err.status === 403)) {
        setUnavailable(true)
      }
      await showToast('error', err instanceof Error ? err.message : 'Comment failed')
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-sm text-[var(--text-3)]">
        {t('loadingReview')}
      </div>
    )
  }

  if (needPasscode) {
    return (
      <div className="flex min-h-full items-center justify-center p-4">
        <div className="w-full max-w-sm rounded-2xl bg-[var(--block)] p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
            <Lock className="h-4 w-4 text-[var(--primary-text)]" />
            <span>{t('passcodePrompt')}</span>
          </div>
          <input
            type="password"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void loadShare(passcode)
            }}
            className="pf-input"
            placeholder={t('passcodePlaceholder')}
          />
          <button
            type="button"
            onClick={() => void loadShare(passcode)}
            className="inline-flex h-10 md:h-8 w-full items-center justify-center rounded-lg bg-[var(--brand)] text-xs font-medium text-white pf-hover-primary"
          >
            {t('verifyPasscode')}
          </button>
        </div>
      </div>
    )
  }

  if (unavailable || !payload) {
    return (
      <div className="flex min-h-full items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl bg-[var(--block)] p-8 text-center space-y-3">
          <ShieldOff className="mx-auto h-10 w-10 text-[var(--text-3)]" />
          <h1 className="text-base font-semibold text-[var(--text)]">
            {t('shareUnavailableTitle')}
          </h1>
          <p className="text-xs text-[var(--text-2)]">
            {t('shareUnavailableDesc')}
          </p>
        </div>
      </div>
    )
  }

  const versionForCanvas: Version = {
    ...payload.version,
    asset_id: '',
    size_bytes: 0,
    sha256: '',
    uploaded_by: 0,
    uploaded_by_name: '',
    notes: '',
    open_annotations: payload.summary.open_annotations,
    blocking_count: 0,
    created_at: '',
  }

  const exportCsvUrl = `/apps/proof/api/public/share/${encodeURIComponent(token)}/export${
    passcode ? `?passcode=${encodeURIComponent(passcode)}` : ''
  }`

  return (
    <div
      ref={contentRef}
      className={`flex min-h-full flex-col ${isEmbed ? 'bg-transparent p-2' : 'h-full p-4 md:p-6'}`}
    >
      {!hideHeader && (
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0F766E] text-xs font-bold text-white">
                P
              </span>
              <h1 className="truncate text-sm font-semibold text-[var(--text)]">
                {payload.round.asset_name} · v{payload.round.version_num}
              </h1>
              <StatusBadge status={payload.round.status} />
            </div>
            {payload.round.external_summary && (
              <p className="mt-0.5 text-xs text-[var(--text-2)]">
                {payload.round.external_summary}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {payload.share.allow_download && (
              <a
                href={`${payload.version.media_url}${payload.version.media_url.includes('?') ? '&' : '?'}download=1`}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] pf-hover-block"
              >
                <Download className="h-3.5 w-3.5" />
                {t('downloadOriginal')}
              </a>
            )}
            <a
              href={exportCsvUrl}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] pf-hover-block"
            >
              <FileDown className="h-3.5 w-3.5" />
              {t('exportCsv')}
            </a>
            <button
              type="button"
              onClick={() => setPrintOpen(true)}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] pf-hover-block"
            >
              <Printer className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>
      )}

      <div className="flex min-h-[520px] flex-1 flex-col gap-3 lg:flex-row">
        <div className="flex min-w-0 flex-1 flex-col">
          <ProofCanvas
            version={versionForCanvas}
            compareMode="single"
            annotations={annotations}
            selectedAnnotationId={selectedAnnId}
            onSelectAnnotation={(a) => {
              setSelectedAnnId(a.id)
              if (a.page_num > 0) setPageNum(a.page_num)
              if (a.time_start_ms !== null && a.time_start_ms !== undefined) {
                setVideoTimeMS(a.time_start_ms)
              }
            }}
            activeTool={activeTool}
            onToolChange={setActiveTool}
            canAnnotate={
              payload.share.allow_comment && payload.version.status !== 'locked'
            }
            onDraftShape={setDraftShape}
            watermarkEnabled={payload.project.watermark_enabled}
            watermarkText={payload.project.watermark_text}
            pageNum={pageNum}
            onPageChange={setPageNum}
            videoTimeMS={videoTimeMS}
            onVideoTimeChange={setVideoTimeMS}
            rangeStartMS={rangeStartMS}
            rangeEndMS={rangeEndMS}
            onRangeChange={(s, e) => {
              setRangeStartMS(s)
              setRangeEndMS(e)
            }}
          />
        </div>

        {/* External-Only Annotations Panel */}
        <aside className="flex w-full flex-col overflow-hidden rounded-2xl bg-[var(--block)] lg:w-[320px] lg:shrink-0">
          <div className="border-b border-[var(--separator)] p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
                <MessageSquare className="h-4 w-4 text-[var(--primary-text)]" />
                {t('annotations')} ({annotations.length})
              </span>
              <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[10px] text-[var(--text-3)]">
                {t('unverifiedGuest')}
              </span>
            </div>
            {payload.share.allow_comment && (
              <input
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder={t('guestNamePlaceholder')}
                className="pf-input"
              />
            )}
          </div>

          {draftShape && payload.share.allow_comment && (
            <div className="space-y-2 border-b border-[var(--separator)] bg-[var(--primary-soft)]/50 p-3">
              <textarea
                value={draftBody}
                onChange={(e) => setDraftBody(e.target.value)}
                placeholder={t('guestCommentPlaceholder')}
                rows={2}
                className="pf-textarea"
              />
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setDraftShape(null)}
                  className="h-7 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={submitting || !draftBody.trim()}
                  onClick={() => void handleSubmitGuestAnnotation()}
                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white pf-hover-primary disabled:opacity-50"
                >
                  <Send className="h-3 w-3" />
                  {t('addAnnotation')}
                </button>
              </div>
            </div>
          )}

          <div className="min-h-0 flex-1 divide-y divide-[var(--separator)] overflow-y-auto overscroll-contain">
            {annotations.map((ann) => (
              <div
                key={ann.id}
                onClick={() => setSelectedAnnId(ann.id)}
                className={`cursor-pointer p-3 ${
                  ann.id === selectedAnnId ? 'bg-[var(--primary-soft)]/40' : ''
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--info)] px-1 text-[10px] font-semibold leading-none tabular-nums text-white">
                    <span>{ann.number}</span>
                  </span>
                  <span className="font-medium text-[var(--text)]">
                    {ann.author_name}
                  </span>
                  {ann.time_start_ms !== null && ann.time_start_ms !== undefined && (
                    <span className="font-mono text-[10px] text-[var(--text-3)]">
                      {formatTimecode(ann.time_start_ms)}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-[var(--text-2)]">{ann.body}</p>
              </div>
            ))}
          </div>
        </aside>
      </div>

      <PrintChecklistModal
        open={printOpen}
        onOpenChange={setPrintOpen}
        projectName={payload.project.name}
        assetName={payload.round.asset_name}
        version={versionForCanvas}
        annotations={annotations}
        externalOnly
      />
    </div>
  )
}
