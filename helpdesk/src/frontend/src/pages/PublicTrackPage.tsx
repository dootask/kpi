import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Headset, Loader2, Send, Star } from 'lucide-react'
import {
  AttachmentList,
  PriorityBadge,
  SlaBadge,
  StatusBadge,
  UploadButton,
} from '@/components/TicketBadges'
import {
  fetchPortalInfo,
  fetchPublicTicket,
  postPublicCsat,
  postPublicReply,
  uploadAttachment,
} from '@/lib/api'
import { applyDocumentTheme, showToast } from '@/lib/dootask'
import {
  applyCustomFavicon,
  buildEmbedSearch,
  parseEmbedParams,
  postParentMessage,
  type EmbedParams,
} from '@/lib/embed'
import { setAppLocale, useLocale } from '@/lib/i18n'
import type {
  PortalSettings,
  PublicTicketView,
  UploadedFileRef,
} from '@/lib/types'

function formatTime(iso?: string | null): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function PublicTrackPage({ token }: { token: string }) {
  const { t } = useLocale()

  const [embedParams, setEmbedParams] = useState<EmbedParams>({
    embed: false,
    hideHeader: false,
    theme: null,
    lang: null,
    queue: null,
    tab: null,
  })
  const [portal, setPortal] = useState<PortalSettings | null>(null)
  const [logoBroken, setLogoBroken] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const [ticket, setTicket] = useState<PublicTicketView | null>(null)
  const [loading, setLoading] = useState(true)
  const [notFoundErr, setNotFoundErr] = useState(false)

  const [replyText, setReplyText] = useState('')
  const [replyFiles, setReplyFiles] = useState<Array<UploadedFileRef>>([])
  const [uploading, setUploading] = useState(false)
  const [sending, setSending] = useState(false)

  const [csatScore, setCsatScore] = useState(5)
  const [csatComment, setCsatComment] = useState('')
  const [csatSaving, setCsatSaving] = useState(false)

  useEffect(() => {
    const parsed = parseEmbedParams(window.location.search)
    setEmbedParams(parsed)
    if (parsed.theme) applyDocumentTheme(parsed.theme)
    if (parsed.lang) setAppLocale(parsed.lang)

    setLoading(true)
    setNotFoundErr(false)
    Promise.all([
      fetchPublicTicket(token),
      fetchPortalInfo().catch(() => null),
    ])
      .then(([ticketRes, portalRes]) => {
        setTicket(ticketRes.ticket)
        if (portalRes?.portal) {
          setPortal(portalRes.portal)
          document.title = `${ticketRes.ticket.ticketNo} - ${portalRes.portal.title}`
          if (portalRes.portal.logoUrl) {
            applyCustomFavicon(portalRes.portal.logoUrl)
          }
        } else {
          document.title = `${ticketRes.ticket.ticketNo} - Helpdesk`
        }
      })
      .catch(() => setNotFoundErr(true))
      .finally(() => setLoading(false))
  }, [token])

  // iframe ResizeObserver (50ms debounce)
  useEffect(() => {
    if (!embedParams.embed) return
    const el = containerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let timer: number | null = null
    let lastHeight = -1
    const emit = () => {
      const height = Math.ceil(el.getBoundingClientRect().height)
      if (height > 0 && height !== lastHeight) {
        lastHeight = height
        postParentMessage({ type: 'helpdesk:resize', height })
        postParentMessage({ type: 'dootask:helpdesk:resize', height })
      }
    }
    const ro = new ResizeObserver(() => {
      if (timer !== null) window.clearTimeout(timer)
      timer = window.setTimeout(emit, 50)
    })
    ro.observe(el)
    emit()
    return () => {
      ro.disconnect()
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [embedParams.embed, loading, ticket?.comments.length])

  const handleUpload = async (files: FileList) => {
    setUploading(true)
    try {
      const added: Array<UploadedFileRef> = []
      for (const f of Array.from(files).slice(0, 6)) {
        const res = await uploadAttachment(f, { isPublic: true })
        added.push(res.file)
      }
      setReplyFiles((prev) => [...prev, ...added].slice(0, 6))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setUploading(false)
    }
  }

  const handleFollowUp = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!replyText.trim() && replyFiles.length === 0) return
    setSending(true)
    try {
      const res = await postPublicReply(token, {
        content: replyText.trim(),
        attachments: replyFiles,
      })
      setTicket(res.ticket)
      setReplyText('')
      setReplyFiles([])
      await showToast('success', t('saved'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSending(false)
    }
  }

  const handleCsat = async () => {
    setCsatSaving(true)
    try {
      const res = await postPublicCsat(token, {
        score: csatScore,
        comment: csatComment,
      })
      setTicket(res.ticket)
      await showToast('success', t('csatThanks'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setCsatSaving(false)
    }
  }

  const portalHref = `/apps/helpdesk/portal${buildEmbedSearch(embedParams)}`

  if (loading) {
    return (
      <div
        className={`flex items-center justify-center ${
          embedParams.embed
            ? 'py-16 bg-transparent'
            : 'min-h-dvh bg-[var(--canvas)]'
        }`}
      >
        <Loader2 className="h-6 w-6 animate-spin text-[var(--brand)]" />
      </div>
    )
  }

  if (notFoundErr || !ticket) {
    return (
      <div
        ref={containerRef}
        className={`flex flex-col items-center justify-center px-4 text-center space-y-4 ${
          embedParams.embed
            ? 'py-12 bg-transparent'
            : 'min-h-dvh bg-[var(--canvas)]'
        }`}
      >
        <Headset className="h-10 w-10 text-[var(--text-3)]" />
        <p className="text-sm text-[var(--text-2)]">{t('trackNotFound')}</p>
        <a
          href={portalHref}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--brand)] px-4 text-sm font-medium text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          返回自助门户
        </a>
      </div>
    )
  }

  const hideHeader = embedParams.embed && embedParams.hideHeader

  return (
    <div
      ref={containerRef}
      className={
        embedParams.embed
          ? 'bg-transparent p-2 sm:p-3'
          : 'min-h-dvh bg-[var(--canvas)] px-4 py-6 md:py-10'
      }
    >
      <div className="mx-auto w-full max-w-2xl space-y-4">
        {!hideHeader && (
          <div className="flex items-center justify-between gap-2">
            <a
              href={portalHref}
              className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)]"
            >
              {portal?.logoUrl && !logoBroken ? (
                <img
                  src={portal.logoUrl}
                  alt={portal.title || 'Logo'}
                  onError={() => setLogoBroken(true)}
                  className="h-6 w-6 rounded-md object-cover shrink-0"
                />
              ) : (
                <ArrowLeft className="h-3.5 w-3.5" />
              )}
              <span>{portal?.title || '返回自助门户'}</span>
            </a>
            <span className="font-mono text-xs font-semibold text-[var(--text-2)]">
              {ticket.ticketNo}
            </span>
          </div>
        )}

        <div className="rounded-2xl bg-[var(--block)] p-5 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={ticket.status} />
            <PriorityBadge priority={ticket.priority} />
            <SlaBadge sla={ticket.slaStatus} />
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--fill)] px-2.5 py-0.5 text-xs text-[var(--text-2)]">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: ticket.queueColor }}
              />
              {ticket.queueName}
            </span>
          </div>

          <h1 className="text-lg font-bold text-[var(--text)]">
            {ticket.title}
          </h1>
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-2)]">
            {ticket.description}
          </p>
          <AttachmentList attachments={ticket.attachments} />

          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 pt-3 border-t border-[var(--separator)] text-xs text-[var(--text-3)]">
            <div>提交人：{ticket.requesterName}</div>
            <div>受理坐席：{ticket.assigneeName}</div>
            <div>提交时间：{formatTime(ticket.createdAt)}</div>
            <div>
              {t('slaResolution')}：
              {ticket.resolvedAt
                ? `${t('slaCompleted')} (${formatTime(ticket.resolvedAt)})`
                : formatTime(ticket.resolutionDueAt)}
            </div>
          </div>
        </div>

        {(ticket.status === 'resolved' || ticket.status === 'closed') && (
          <div className="rounded-2xl bg-[var(--block)] p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[var(--text)]">
              {t('csatTitle')}
            </h2>
            {ticket.csatScore !== null ? (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Star
                      key={n}
                      className={`h-5 w-5 ${
                        n <= (ticket.csatScore ?? 0)
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-[var(--text-4)]'
                      }`}
                    />
                  ))}
                </div>
                <p className="text-xs text-[var(--text-2)]">
                  {ticket.csatComment || t('csatThanks')}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-[var(--text-2)]">
                  {t('csatPrompt')}
                </p>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setCsatScore(n)}
                      className="p-1"
                    >
                      <Star
                        className={`h-6 w-6 ${
                          n <= csatScore
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-[var(--text-4)]'
                        }`}
                      />
                    </button>
                  ))}
                </div>
                <textarea
                  value={csatComment}
                  onChange={(e) => setCsatComment(e.target.value)}
                  placeholder={t('csatCommentPlaceholder')}
                  rows={2}
                  className="hd-textarea"
                />
                <button
                  type="button"
                  disabled={csatSaving}
                  onClick={() => void handleCsat()}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-medium text-white hd-hover-primary whitespace-nowrap shrink-0"
                >
                  {csatSaving && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  <span>{t('csatSubmit')}</span>
                </button>
              </div>
            )}
          </div>
        )}

        <div className="rounded-2xl bg-[var(--block)] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[var(--text)]">
            {t('timelineTitle')} ({ticket.comments.length})
          </h2>
          {ticket.comments.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--text-3)]">
              {t('noComments')}
            </p>
          ) : (
            <div className="space-y-3">
              {ticket.comments.map((c) => (
                <div
                  key={c.id}
                  className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--text)]">
                      {c.authorName}
                    </span>
                    <span className="text-[var(--text-3)]">
                      {formatTime(c.createdAt)}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-2)]">
                    {c.content}
                  </p>
                  <AttachmentList attachments={c.attachments} />
                </div>
              ))}
            </div>
          )}

          {ticket.status !== 'closed' && (
            <form
              onSubmit={(e) => void handleFollowUp(e)}
              className="pt-3 border-t border-[var(--separator)] space-y-2.5"
            >
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('trackFollowUpTitle')}
              </label>
              <textarea
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder={t('trackFollowUpPlaceholder')}
                rows={3}
                className="hd-textarea"
              />
              <AttachmentList
                attachments={replyFiles}
                onRemove={(id) =>
                  setReplyFiles((prev) => prev.filter((f) => f.id !== id))
                }
              />
              <div className="flex items-center justify-between">
                <UploadButton
                  uploading={uploading}
                  onSelectFiles={(fl) => void handleUpload(fl)}
                />
                <button
                  type="submit"
                  disabled={
                    sending ||
                    uploading ||
                    (!replyText.trim() && replyFiles.length === 0)
                  }
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-medium text-white hd-hover-primary disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {sending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  <span>{sending ? t('sending') : t('trackSendFollowUp')}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
