import { useEffect, useRef, useState } from 'react'
import {
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  Headset,
  Lightbulb,
  Loader2,
  Search,
  ThumbsUp,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { AttachmentList, UploadButton } from '@/components/TicketBadges'
import {
  fetchPortalInfo,
  lookupPortalTicket,
  markPortalFaqHelpfulApi,
  submitPortalTicket,
  suggestPortalFaqsApi,
  uploadAttachment,
  type PortalFaqSuggestion,
} from '@/lib/api'
import {
  applyDocumentTheme,
  copyToClipboard,
  scrollToFieldError,
  showToast,
} from '@/lib/dootask'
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
  QueueItem,
  TicketPriority,
  UploadedFileRef,
} from '@/lib/types'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function PublicPortalPage() {
  const { t } = useLocale()

  const [embedParams, setEmbedParams] = useState<EmbedParams>({
    embed: false,
    hideHeader: false,
    theme: null,
    lang: null,
    queue: null,
    tab: null,
  })
  const [logoBroken, setLogoBroken] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const [loading, setLoading] = useState(true)
  const [portal, setPortal] = useState<PortalSettings | null>(null)
  const [queues, setQueues] = useState<Array<QueueItem>>([])
  const [tab, setTab] = useState<'submit' | 'track'>('submit')

  const [title, setTitle] = useState('')
  const [queueId, setQueueId] = useState('q_tech')
  const [priority, setPriority] = useState<TicketPriority>('normal')
  const [description, setDescription] = useState('')
  const [requesterName, setRequesterName] = useState('')
  const [requesterEmail, setRequesterEmail] = useState('')
  const [attachments, setAttachments] = useState<Array<UploadedFileRef>>([])
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [receipt, setReceipt] = useState<{
    ticketNo: string
    trackToken: string
    trackUrl: string
  } | null>(null)

  const [lookupNo, setLookupNo] = useState('')
  const [lookupToken, setLookupToken] = useState('')
  const [lookingUp, setLookingUp] = useState(false)

  const [faqSuggestions, setFaqSuggestions] = useState<
    Array<PortalFaqSuggestion>
  >([])
  const [expandedFaqId, setExpandedFaqId] = useState<string | null>(null)
  const [deflectedFaqTitle, setDeflectedFaqTitle] = useState<string | null>(
    null,
  )
  const [markingHelpfulId, setMarkingHelpfulId] = useState<string | null>(null)

  const titleRef = useRef<HTMLInputElement>(null)
  const descRef = useRef<HTMLTextAreaElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const parsed = parseEmbedParams(window.location.search)
    setEmbedParams(parsed)
    if (parsed.theme) applyDocumentTheme(parsed.theme)
    if (parsed.lang) setAppLocale(parsed.lang)
    if (parsed.tab) setTab(parsed.tab)

    fetchPortalInfo()
      .then((res) => {
        setPortal(res.portal)
        setQueues(res.queues)
        const preselectedQueue =
          parsed.queue && res.queues.some((q) => q.id === parsed.queue)
            ? parsed.queue
            : res.portal.defaultQueueId || res.queues[0]?.id || 'q_tech'
        setQueueId(preselectedQueue)
        if (res.portal.title) {
          document.title = res.portal.title
        }
        if (res.portal.logoUrl) {
          applyCustomFavicon(res.portal.logoUrl)
        }
      })
      .catch((err) => void showToast('error', (err as Error).message))
      .finally(() => setLoading(false))
  }, [])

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
  }, [embedParams.embed, loading, tab, receipt, faqSuggestions.length])

  useEffect(() => {
    const q = title.trim()
    if (q.length < 2) {
      setFaqSuggestions([])
      setExpandedFaqId(null)
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      suggestPortalFaqsApi(q, queueId)
        .then((res) => {
          if (!cancelled) {
            setFaqSuggestions(res.items.slice(0, 3))
          }
        })
        .catch(() => {
          if (!cancelled) setFaqSuggestions([])
        })
    }, 300)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [title, queueId])

  const handleMarkFaqHelpful = async (faq: PortalFaqSuggestion) => {
    setMarkingHelpfulId(faq.id)
    try {
      await markPortalFaqHelpfulApi(faq.id)
      setDeflectedFaqTitle(faq.title)
      setFaqSuggestions([])
      setTitle('')
      setDescription('')
      setAttachments([])
      if (embedParams.embed) {
        postParentMessage({
          type: 'helpdesk:faq_deflected',
          faqId: faq.id,
          title: faq.title,
        })
        postParentMessage({
          type: 'dootask:helpdesk:faq_deflected',
          faqId: faq.id,
          title: faq.title,
        })
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setMarkingHelpfulId(null)
    }
  }

  const handleUpload = async (files: FileList) => {
    setUploading(true)
    try {
      const added: Array<UploadedFileRef> = []
      for (const f of Array.from(files).slice(0, 6)) {
        const res = await uploadAttachment(f, { isPublic: true })
        added.push(res.file)
      }
      setAttachments((prev) => [...prev, ...added].slice(0, 6))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setUploading(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const nextErrors: Record<string, string> = {}
    let firstEl: HTMLElement | null = null

    if (title.trim().length < 2) {
      nextErrors.title = '请输入至少 2 个字的问题标题'
      firstEl ??= titleRef.current
    }
    if (description.trim().length < 5) {
      nextErrors.description = '请提供至少 5 字的详细问题描述'
      firstEl ??= descRef.current
    }
    if (!requesterName.trim()) {
      nextErrors.requesterName = '请输入您的姓名'
      firstEl ??= nameRef.current
    }
    if (!EMAIL_RE.test(requesterEmail.trim())) {
      nextErrors.requesterEmail = '请输入有效的联系邮箱'
      firstEl ??= emailRef.current
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors)
      scrollToFieldError(firstEl)
      return
    }

    setErrors({})
    setSubmitting(true)
    try {
      const res = await submitPortalTicket({
        title: title.trim(),
        description: description.trim(),
        queueId,
        priority,
        requesterName: requesterName.trim(),
        requesterEmail: requesterEmail.trim(),
        attachments,
      })
      const forwardQs = buildEmbedSearch(embedParams)
      const fullTrackUrl = `${res.trackUrl}${forwardQs}`
      setReceipt({ ...res, trackUrl: fullTrackUrl })
      if (embedParams.embed) {
        postParentMessage({
          type: 'helpdesk:submitted',
          ticketNo: res.ticketNo,
          trackToken: res.trackToken,
          trackUrl: fullTrackUrl,
        })
        postParentMessage({
          type: 'dootask:helpdesk:submitted',
          ticketNo: res.ticketNo,
          trackToken: res.trackToken,
          trackUrl: fullTrackUrl,
        })
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!lookupToken.trim()) {
      await showToast('error', '请输入查询码')
      return
    }
    setLookingUp(true)
    try {
      const res = await lookupPortalTicket({
        ticketNo: lookupNo.trim() || undefined,
        trackToken: lookupToken.trim(),
      })
      const forwardQs = buildEmbedSearch(embedParams)
      window.location.href = `/apps/helpdesk/track/${encodeURIComponent(res.ticket.trackToken)}${forwardQs}`
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setLookingUp(false)
    }
  }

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

  const hideHeader = embedParams.embed && embedParams.hideHeader

  return (
    <div
      ref={containerRef}
      className={
        embedParams.embed
          ? 'bg-transparent p-2 sm:p-3'
          : 'min-h-dvh bg-[var(--canvas)] px-4 py-8 md:py-12'
      }
    >
      <div
        className={`mx-auto w-full max-w-2xl ${embedParams.embed ? 'space-y-3.5' : 'space-y-5'}`}
      >
        {!hideHeader && (
          <div className="flex flex-col items-center text-center space-y-2">
            {portal?.logoUrl && !logoBroken ? (
              <img
                src={portal.logoUrl}
                alt={portal.title || 'Logo'}
                onError={() => setLogoBroken(true)}
                className="h-12 w-12 rounded-xl object-cover bg-[var(--block)] shadow-sm"
              />
            ) : (
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--brand)] text-white shadow-sm">
                <Headset className="h-6 w-6" />
              </div>
            )}
            <h1 className="text-xl font-bold text-[var(--text)]">
              {portal?.title || t('appTitle')}
            </h1>
            {portal?.subtitle && (
              <p className="max-w-lg text-sm text-[var(--text-2)]">
                {portal.subtitle}
              </p>
            )}
          </div>
        )}

        <div className="flex justify-center">
          <div className="inline-flex gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5">
            <button
              type="button"
              onClick={() => setTab('submit')}
              className={`inline-flex h-[28px] items-center rounded-[10px] px-4 text-xs md:text-[13px] font-medium transition-colors ${
                tab === 'submit'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)] font-semibold'
                  : 'text-[var(--text-2)]'
              }`}
            >
              {t('portalTabSubmit')}
            </button>
            <button
              type="button"
              onClick={() => setTab('track')}
              className={`inline-flex h-[28px] items-center rounded-[10px] px-4 text-xs md:text-[13px] font-medium transition-colors ${
                tab === 'track'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)] font-semibold'
                  : 'text-[var(--text-2)]'
              }`}
            >
              {t('portalTabTrack')}
            </button>
          </div>
        </div>

        {tab === 'track' ? (
          <form
            onSubmit={(e) => void handleLookup(e)}
            className="rounded-2xl bg-[var(--block)] p-6 space-y-4"
          >
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                工单号（选填，如 HD-1001）
              </label>
              <input
                type="text"
                value={lookupNo}
                onChange={(e) => setLookupNo(e.target.value)}
                placeholder="HD-1001"
                className="hd-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('portalTrackCode')}{' '}
                <span className="text-[var(--danger-text)]">*</span>
              </label>
              <input
                type="text"
                value={lookupToken}
                onChange={(e) => setLookupToken(e.target.value)}
                placeholder="例如 demo-track-1001"
                className="hd-input"
              />
            </div>
            <button
              type="submit"
              disabled={lookingUp}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand)] text-sm font-medium text-white hd-hover-primary disabled:opacity-60"
            >
              {lookingUp ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Search className="h-4 w-4" />
              )}
              <span>{t('portalLookupBtn')}</span>
            </button>
          </form>
        ) : !portal?.enabled ? (
          <div className="rounded-2xl bg-[var(--block)] p-8 text-center text-sm text-[var(--text-2)]">
            {t('portalDisabledHint')}
          </div>
        ) : receipt ? (
          <div className="rounded-2xl bg-[var(--block)] p-6 space-y-4 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-[var(--primary-text)]" />
            <h2 className="text-lg font-bold text-[var(--text)]">
              {t('portalSubmittedTitle')}
            </h2>
            <p className="text-sm text-[var(--text-2)]">
              {t('portalSubmittedSubtitle')}
            </p>
            <div className="rounded-xl bg-[var(--block-2)] p-4 space-y-2 text-left text-sm">
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-3)]">工单号</span>
                <span className="font-mono font-bold text-[var(--text)]">
                  {receipt.ticketNo}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-3)]">
                  {t('portalTrackCode')}
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono font-semibold text-[var(--primary-text)]">
                    {receipt.trackToken}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void copyToClipboard(receipt.trackToken).then(() =>
                        showToast('success', t('copied')),
                      )
                    }}
                    className="p-1 text-[var(--text-2)] hd-hover-fill rounded"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <a
                href={receipt.trackUrl}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--brand)] px-5 text-sm font-medium text-white hd-hover-primary"
              >
                <ExternalLink className="h-4 w-4" />
                <span>{t('portalGoTrack')}</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  setReceipt(null)
                  setTitle('')
                  setDescription('')
                  setAttachments([])
                }}
                className="h-10 rounded-xl bg-[var(--fill-button)] px-4 text-sm font-medium text-[var(--text)] hd-hover-fill"
              >
                {t('portalSubmitAnother')}
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="rounded-2xl bg-[var(--block)] p-6 space-y-4"
          >
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('fieldTitle')}{' '}
                <span className="text-[var(--danger-text)]">*</span>
              </label>
              <input
                ref={titleRef}
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value)
                  if (errors.title) setErrors((p) => ({ ...p, title: '' }))
                }}
                placeholder={t('fieldTitlePlaceholder')}
                className="hd-input"
              />
              {errors.title && (
                <p className="mt-1 text-xs text-[var(--danger-text)]">
                  {errors.title}
                </p>
              )}

              {deflectedFaqTitle && (
                <div className="mt-3 rounded-xl bg-[var(--primary-soft)] p-3.5 text-xs text-[var(--primary-text)] flex items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="font-semibold">
                      {t('portalFaqSolvedThanks')}
                    </div>
                    <div className="opacity-80">「{deflectedFaqTitle}」</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeflectedFaqTitle(null)}
                    className="text-xs underline shrink-0"
                  >
                    继续提单
                  </button>
                </div>
              )}

              {faqSuggestions.length > 0 && (
                <div className="mt-3 rounded-xl bg-[var(--block-2)] p-3 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--primary-text)]">
                    <Lightbulb className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('portalFaqSuggestTitle')}</span>
                  </div>
                  <div className="space-y-1.5">
                    {faqSuggestions.map((faq) => {
                      const expanded = expandedFaqId === faq.id
                      return (
                        <div
                          key={faq.id}
                          className="rounded-lg bg-[var(--block)] overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedFaqId(expanded ? null : faq.id)
                            }
                            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-[var(--text)] hd-hover-fill"
                          >
                            <span className="truncate">{faq.title}</span>
                            <ChevronDown
                              className={`h-3.5 w-3.5 text-[var(--text-3)] shrink-0 transition-transform ${
                                expanded ? 'rotate-180' : ''
                              }`}
                            />
                          </button>
                          {expanded && (
                            <div className="px-3 pb-3 pt-1 space-y-2.5 border-t border-[var(--separator)]">
                              <p className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-2)]">
                                {faq.content}
                              </p>
                              <button
                                type="button"
                                disabled={markingHelpfulId === faq.id}
                                onClick={() => void handleMarkFaqHelpful(faq)}
                                className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                              >
                                {markingHelpfulId === faq.id ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <ThumbsUp className="h-3 w-3" />
                                )}
                                <span>{t('portalFaqSolvedBtn')}</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldQueue')}
                </label>
                <AppSelect
                  value={queueId}
                  onValueChange={setQueueId}
                  className="w-full"
                  options={queues.map((q) => ({
                    value: q.id,
                    label: q.name,
                    dotColor: q.color,
                  }))}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldPriority')}
                </label>
                <AppSelect
                  value={priority}
                  onValueChange={(v) => setPriority(v as TicketPriority)}
                  className="w-full"
                  options={[
                    { value: 'urgent', label: t('priority_urgent') },
                    { value: 'high', label: t('priority_high') },
                    { value: 'normal', label: t('priority_normal') },
                    { value: 'low', label: t('priority_low') },
                  ]}
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('fieldDesc')}{' '}
                <span className="text-[var(--danger-text)]">*</span>
              </label>
              <textarea
                ref={descRef}
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value)
                  if (errors.description)
                    setErrors((p) => ({ ...p, description: '' }))
                }}
                placeholder={t('fieldDescPlaceholder')}
                rows={4}
                className="hd-textarea"
              />
              {errors.description && (
                <p className="mt-1 text-xs text-[var(--danger-text)]">
                  {errors.description}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('portalYourName')}{' '}
                  <span className="text-[var(--danger-text)]">*</span>
                </label>
                <input
                  ref={nameRef}
                  type="text"
                  value={requesterName}
                  onChange={(e) => {
                    setRequesterName(e.target.value)
                    if (errors.requesterName)
                      setErrors((p) => ({ ...p, requesterName: '' }))
                  }}
                  placeholder="您的姓名或称呼"
                  className="hd-input"
                />
                {errors.requesterName && (
                  <p className="mt-1 text-xs text-[var(--danger-text)]">
                    {errors.requesterName}
                  </p>
                )}
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('portalYourEmail')}{' '}
                  <span className="text-[var(--danger-text)]">*</span>
                </label>
                <input
                  ref={emailRef}
                  type="email"
                  value={requesterEmail}
                  onChange={(e) => {
                    setRequesterEmail(e.target.value)
                    if (errors.requesterEmail)
                      setErrors((p) => ({ ...p, requesterEmail: '' }))
                  }}
                  placeholder="name@company.com"
                  className="hd-input"
                />
                {errors.requesterEmail && (
                  <p className="mt-1 text-xs text-[var(--danger-text)]">
                    {errors.requesterEmail}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-2)]">
                  {t('fieldAttachments')}
                </span>
                <UploadButton
                  uploading={uploading}
                  onSelectFiles={(fl) => void handleUpload(fl)}
                />
              </div>
              <AttachmentList
                attachments={attachments}
                onRemove={(id) =>
                  setAttachments((prev) => prev.filter((f) => f.id !== id))
                }
              />
            </div>

            <button
              type="submit"
              disabled={submitting || uploading}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand)] text-sm font-medium text-white hd-hover-primary disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{submitting ? t('submitting') : t('submit')}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
