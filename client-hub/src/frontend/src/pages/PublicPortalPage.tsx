import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Link2,
  Lock,
  MessageSquare,
  Milestone,
  Package,
  Send,
  ShieldAlert,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react'
import { ApiError, clientHubApi } from '@/lib/api'
import { applyThemeMode, showToast } from '@/lib/dootask'
import { parseEmbedSearchParams } from '@/lib/embed'
import { setAppLocale, useI18n } from '@/lib/i18n'
import type {
  ClientRequestRecord,
  DeliverableRecord,
  MilestoneRecord,
  PublicPortalResponse,
} from '@/lib/types'
import { formatBytes, formatDate, formatDateTime } from '@/lib/utils'
import { Modal } from '@/components/Modal'
import { SignaturePad, type SignatureValue } from '@/components/SignaturePad'
import {
  ClientRequestStatusBadge,
  MilestoneStatusBadge,
  ProjectStatusBadge,
} from '@/components/StatusBadges'

function passcodeStorageKey(token: string) {
  return `client-hub:passcode:${token}`
}

export function PublicPortalPage({ token }: { token: string }) {
  const { t, locale } = useI18n()
  const embedRootRef = useRef<HTMLDivElement | null>(null)
  const [embedParams, setEmbedParams] = useState(() =>
    typeof window !== 'undefined'
      ? parseEmbedSearchParams(window.location.search)
      : {
          embed: false,
          hideHeader: false,
          theme: null as 'light' | 'dark' | null,
          lang: null as 'zh' | 'en' | null,
        },
  )

  const [passcode, setPasscode] = useState(() => {
    try {
      return window.sessionStorage.getItem(passcodeStorageKey(token)) ?? ''
    } catch {
      return ''
    }
  })
  const [passcodeInput, setPasscodeInput] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [verifyError, setVerifyError] = useState('')

  const [portal, setPortal] = useState<PublicPortalResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)

  // Client online acceptance modal state
  const [acceptOpen, setAcceptOpen] = useState(false)
  const [acceptMode, setAcceptMode] = useState<'approve' | 'request_changes'>(
    'approve',
  )
  const [acceptMilestone, setAcceptMilestone] = useState<MilestoneRecord | null>(
    null,
  )
  const [signerName, setSignerName] = useState('')
  const [acceptNote, setAcceptNote] = useState('')
  const [signature, setSignature] = useState<SignatureValue>({
    type: 'drawn',
    data: '',
  })
  const [submittingAccept, setSubmittingAccept] = useState(false)

  // Client comment form
  const [clientAuthor, setClientAuthor] = useState('')
  const [clientMessage, setClientMessage] = useState('')
  const [sendingComment, setSendingComment] = useState(false)

  // Client request upload / confirm per-item state
  const [reqFiles, setReqFiles] = useState<Record<string, File | null>>({})
  const [reqNotes, setReqNotes] = useState<Record<string, string>>({})
  const [reqDragId, setReqDragId] = useState<string | null>(null)
  const [submittingReqId, setSubmittingReqId] = useState<string | null>(null)

  // Apply embed URL params (?embed=1, ?hideHeader=1, ?theme=, ?lang=)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const parsed = parseEmbedSearchParams(window.location.search)
    setEmbedParams(parsed)
    const root = document.documentElement
    if (parsed.theme) {
      applyThemeMode(parsed.theme)
    }
    if (parsed.embed) {
      root.classList.add('ch-embed')
      root.style.background = 'transparent'
      document.body.style.background = 'transparent'
    } else {
      root.classList.remove('ch-embed')
    }
    if (parsed.lang) {
      setAppLocale(parsed.lang)
    }
  }, [token])

  // Report height changes via postMessage in ?embed=1 mode (UI_GUIDELINES.md §7)
  useEffect(() => {
    if (
      !embedParams.embed ||
      typeof window === 'undefined' ||
      window.parent === window
    ) {
      return
    }
    const el = embedRootRef.current
    if (!el) return

    let timer: ReturnType<typeof setTimeout> | null = null
    let lastHeight = -1

    const reportHeight = () => {
      const next = Math.ceil(el.getBoundingClientRect().height)
      if (next > 0 && next !== lastHeight) {
        lastHeight = next
        window.parent.postMessage(
          { type: 'dootask:client-hub:resize', height: next },
          '*',
        )
      }
    }

    const scheduleReport = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(reportHeight, 50)
    }

    reportHeight()

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(scheduleReport)
      ro.observe(el)
    }
    window.addEventListener('resize', scheduleReport)
    return () => {
      if (timer) clearTimeout(timer)
      ro?.disconnect()
      window.removeEventListener('resize', scheduleReport)
    }
  }, [embedParams.embed, portal])

  const loadPortal = useCallback(
    async (codeToUse?: string, options?: { silent?: boolean }) => {
      setLoading(true)
      setNotFound(false)
      try {
        const res = await clientHubApi.getPublicPortal(
          token,
          codeToUse ?? passcode,
          { silent: options?.silent },
        )
        setPortal(res)
        if (res.project.contactName) {
          setSignerName((prev) => prev || res.project.contactName)
          setClientAuthor((prev) => prev || res.project.contactName)
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          setNotFound(true)
        } else {
          showToast(
            err instanceof Error ? err.message : 'Failed to load portal',
            'error',
          )
        }
      } finally {
        setLoading(false)
      }
    },
    [token, passcode],
  )

  useEffect(() => {
    void loadPortal()
  }, [loadPortal])

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault()
    if (!passcodeInput.trim()) return
    setVerifying(true)
    setVerifyError('')
    try {
      await clientHubApi.verifyPublicPasscode(token, passcodeInput.trim())
      const nextCode = passcodeInput.trim()
      setPasscode(nextCode)
      try {
        window.sessionStorage.setItem(passcodeStorageKey(token), nextCode)
      } catch {
        // ignore storage errors
      }
      await loadPortal(nextCode)
    } catch (err) {
      setVerifyError(
        err instanceof Error ? err.message : 'Invalid passcode',
      )
    } finally {
      setVerifying(false)
    }
  }

  function openAcceptModal(
    ms: MilestoneRecord,
    mode: 'approve' | 'request_changes',
  ) {
    setAcceptMilestone(ms)
    setAcceptMode(mode)
    setAcceptNote('')
    const defaultName = signerName || portal?.project.contactName || ''
    setSignerName(defaultName)
    setSignature({ type: 'drawn', data: '' })
    setAcceptOpen(true)
  }

  async function handleSubmitAcceptance(e: React.FormEvent) {
    e.preventDefault()
    if (!acceptMilestone || !signerName.trim()) return
    if (acceptMode === 'request_changes' && !acceptNote.trim()) {
      showToast(t('acceptNoteChangesPh'), 'error')
      return
    }
    setSubmittingAccept(true)
    try {
      const sigType =
        acceptMode === 'approve'
          ? signature.type === 'drawn' && signature.data.startsWith('data:image/png')
            ? 'drawn'
            : 'typed'
          : undefined
      const sigData =
        acceptMode === 'approve'
          ? sigType === 'drawn'
            ? signature.data
            : signature.data.trim() || signerName.trim()
          : undefined

      await clientHubApi.submitPublicAcceptance(
        token,
        acceptMilestone.id,
        {
          action: acceptMode,
          signerName: signerName.trim(),
          note: acceptNote.trim(),
          signatureType: sigType,
          signatureData: sigData,
        },
        passcode,
      )
      showToast(
        acceptMode === 'approve'
          ? t('acceptanceSubmitted')
          : t('changesSubmitted'),
        'success',
      )
      setAcceptOpen(false)
      await loadPortal(undefined, { silent: true })
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Submit failed', 'error')
    } finally {
      setSubmittingAccept(false)
    }
  }

  async function handleSubmitClientRequest(reqItem: ClientRequestRecord) {
    const submitter =
      clientAuthor.trim() || portal?.project.contactName || t('roleClient')
    const note = (reqNotes[reqItem.id] ?? '').trim()
    setSubmittingReqId(reqItem.id)
    try {
      if (reqItem.kind === 'file_upload') {
        const file = reqFiles[reqItem.id]
        if (!file) {
          showToast(t('dropZoneTitle'), 'error')
          return
        }
        const fd = new FormData()
        fd.append('file', file)
        fd.append('submittedBy', submitter)
        fd.append('note', note)
        if (passcode) fd.append('passcode', passcode)
        await clientHubApi.submitPublicClientRequestFile(
          token,
          reqItem.id,
          fd,
          passcode,
        )
      } else {
        await clientHubApi.submitPublicClientRequestConfirm(
          token,
          reqItem.id,
          { submittedBy: submitter, note },
          passcode,
        )
      }
      setReqFiles((prev) => ({ ...prev, [reqItem.id]: null }))
      setReqNotes((prev) => ({ ...prev, [reqItem.id]: '' }))
      showToast(t('materialSubmittedToast'), 'success')
      await loadPortal(undefined, { silent: true })
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed', 'error')
    } finally {
      setSubmittingReqId(null)
    }
  }

  async function handleSendClientComment(e: React.FormEvent) {
    e.preventDefault()
    if (!clientMessage.trim()) return
    setSendingComment(true)
    try {
      await clientHubApi.postPublicComment(
        token,
        {
          authorName:
            clientAuthor.trim() || portal?.project.contactName || t('roleClient'),
          content: clientMessage.trim(),
        },
        passcode,
      )
      setClientMessage('')
      showToast(t('commentSent'), 'success')
      await loadPortal(undefined, { silent: true })
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Send failed', 'error')
    } finally {
      setSendingComment(false)
    }
  }

  const groupedDeliverables = useMemo(() => {
    const map = new Map<string, DeliverableRecord[]>()
    if (!portal?.deliverables) return []
    for (const d of portal.deliverables) {
      const key = d.packageName || t('fieldPackageNamePh')
      const arr = map.get(key) ?? []
      arr.push(d)
      map.set(key, arr)
    }
    return Array.from(map.entries())
  }, [portal?.deliverables, t])

  const progressPct = useMemo(() => {
    const list = portal?.milestones ?? []
    if (list.length === 0) return 0
    const approved = list.filter((m) => m.status === 'approved').length
    return Math.round((approved / list.length) * 100)
  }, [portal?.milestones])

  const outerPad = embedParams.embed
    ? 'px-2 py-2 sm:px-3 sm:py-3'
    : 'px-4 py-6 sm:px-6 sm:py-8'

  if (loading && !portal) {
    return (
      <div
        ref={embedRootRef}
        className={`w-full ${embedParams.embed ? 'bg-transparent' : 'min-h-dvh bg-[var(--canvas)]'} ${outerPad}`}
      >
        <div className="mx-auto max-w-4xl py-16 text-center text-sm text-[var(--text-3)]">
          {t('loading')}
        </div>
      </div>
    )
  }

  if (notFound || !portal) {
    return (
      <div
        ref={embedRootRef}
        className={`flex w-full items-center justify-center ${embedParams.embed ? 'bg-transparent py-8' : 'min-h-dvh bg-[var(--canvas)] px-4 py-12'}`}
      >
        <div className="w-full max-w-md rounded-2xl bg-[var(--block)] p-7 text-center">
          <AlertCircle className="mx-auto h-10 w-10 text-[var(--danger-text)]" />
          <h1 className="mt-3 text-base font-semibold text-[var(--text)]">
            {t('portalNotFoundTitle')}
          </h1>
          <p className="mt-1.5 text-[13px] text-[var(--text-2)]">
            {t('portalNotFoundDesc')}
          </p>
        </div>
      </div>
    )
  }

  if (portal.status === 'disabled' || portal.status === 'expired') {
    const isExpired = portal.status === 'expired'
    return (
      <div
        ref={embedRootRef}
        className={`flex w-full items-center justify-center ${embedParams.embed ? 'bg-transparent py-8' : 'min-h-dvh bg-[var(--canvas)] px-4 py-12'}`}
      >
        <div className="w-full max-w-md rounded-2xl bg-[var(--block)] p-7 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-[var(--warning-text)]" />
          <div className="mt-2 text-xs font-medium text-[var(--text-3)]">
            {portal.project.clientName} · {portal.project.name}
          </div>
          <h1 className="mt-2 text-base font-semibold text-[var(--text)]">
            {isExpired ? t('portalExpiredTitle') : t('portalDisabledTitle')}
          </h1>
          <p className="mt-1.5 text-[13px] text-[var(--text-2)]">
            {isExpired ? t('portalExpiredDesc') : t('portalDisabledDesc')}
          </p>
        </div>
      </div>
    )
  }

  if (portal.status === 'locked') {
    return (
      <div
        ref={embedRootRef}
        className={`flex w-full items-center justify-center ${embedParams.embed ? 'bg-transparent py-6' : 'min-h-dvh bg-[var(--canvas)] px-4 py-12'}`}
      >
        <div className="w-full max-w-md rounded-2xl bg-[var(--block)] p-6 sm:p-7">
          <div className="flex items-center gap-3">
            <span
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
              style={{ backgroundColor: portal.project.accentColor }}
            >
              <Lock className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="truncate text-xs font-medium text-[var(--text-3)]">
                {portal.project.clientName}
              </div>
              <h1 className="truncate text-[16px] font-semibold text-[var(--text)]">
                {portal.project.name}
              </h1>
            </div>
          </div>

          <div className="mt-5 space-y-1">
            <h2 className="text-[14px] font-semibold text-[var(--text)]">
              {t('portalLockedTitle')}
            </h2>
            <p className="text-xs leading-relaxed text-[var(--text-2)]">
              {t('portalLockedDesc')}
            </p>
          </div>

          <form onSubmit={handleUnlock} className="mt-4 space-y-3">
            <input
              type="password"
              data-testid="portal-passcode-input"
              value={passcodeInput}
              onChange={(e) => {
                setPasscodeInput(e.target.value)
                setVerifyError('')
              }}
              placeholder={t('passcodeInputPh')}
              className="ch-input"
              autoFocus
              required
            />
            {verifyError && (
              <p className="text-xs font-medium text-[var(--danger-text)]">
                {verifyError}
              </p>
            )}
            <button
              type="submit"
              data-testid="portal-unlock-btn"
              disabled={verifying}
              className="inline-flex h-9 pointer-coarse:h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)] disabled:opacity-60"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>{verifying ? t('unlocking') : t('unlockPortal')}</span>
            </button>
          </form>
        </div>
      </div>
    )
  }

  const milestones = portal.milestones ?? []
  const clientRequests = portal.clientRequests ?? []
  const updates = portal.updates ?? []
  const comments = portal.comments ?? []

  return (
    <div
      ref={embedRootRef}
      data-testid="public-portal-root"
      className={`w-full ${embedParams.embed ? 'bg-transparent' : 'min-h-dvh bg-[var(--canvas)]'} ${outerPad}`}
    >
      <div className="mx-auto max-w-4xl space-y-4">
        {/* Hero Header Banner (hidden if ?hideHeader=1) */}
        {!embedParams.hideHeader && (
          <header
            data-testid="portal-hero-header"
            className="overflow-hidden rounded-2xl bg-[var(--block)]"
          >
            <div
              className="h-1.5 w-full"
              style={{ backgroundColor: portal.project.accentColor }}
            />
            <div className="p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="inline-flex h-5 items-center rounded-full px-2.5 text-[11px] font-semibold text-white"
                      style={{ backgroundColor: portal.project.accentColor }}
                    >
                      {t('portalBadge')}
                    </span>
                    <span className="text-xs font-medium text-[var(--text-2)]">
                      {portal.project.clientName}
                    </span>
                    <ProjectStatusBadge status={portal.project.status} />
                  </div>
                  <h1 className="text-xl font-semibold tracking-tight text-[var(--text)]">
                    {portal.project.name}
                  </h1>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-4 text-xs text-[var(--text-2)]">
                  {portal.project.ownerName && (
                    <div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        {t('projectManager')}
                      </div>
                      <div className="mt-0.5 font-medium text-[var(--text)]">
                        {portal.project.ownerName}
                      </div>
                    </div>
                  )}
                  {portal.project.contactName && (
                    <div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        {t('clientContact')}
                      </div>
                      <div className="mt-0.5 font-medium text-[var(--text)]">
                        {portal.project.contactName}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {portal.project.welcomeMessage && (
                <p className="mt-3 rounded-xl bg-[var(--block-2)] px-4 py-3 text-[13px] leading-relaxed text-[var(--text-2)]">
                  {portal.project.welcomeMessage}
                </p>
              )}

              {/* Overall Delivery Progress */}
              <div className="mt-4 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--text-2)]">
                    {t('overallProgress')}
                  </span>
                  <span className="font-semibold tabular-nums text-[var(--text)]">
                    {progressPct}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                  <div
                    className="h-full rounded-full bg-[var(--brand)] transition-all"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            </div>
          </header>
        )}

        {/* Section 1: Milestones & Online Acceptance */}
        <section className="rounded-2xl bg-[var(--block)] p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <Milestone className="h-4 w-4 text-[var(--primary-text)]" />
            <h2 className="text-[15px] font-semibold text-[var(--text)]">
              {t('portalMilestones')}
            </h2>
          </div>

          {milestones.length === 0 ? (
            <p className="mt-4 text-xs text-[var(--text-3)]">
              {t('noMilestones')}
            </p>
          ) : (
            <div className="mt-3 divide-y divide-[var(--separator)]">
              {milestones.map((ms, idx) => {
                const canAccept =
                  ms.status === 'pending_acceptance' ||
                  ms.status === 'in_progress' ||
                  ms.status === 'changes_requested'
                return (
                  <div key={ms.id} className="py-4 first:pt-2 last:pb-1">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                            <span>{idx + 1}</span>
                          </span>
                          <span className="text-[14px] font-semibold text-[var(--text)]">
                            {ms.title}
                          </span>
                          <MilestoneStatusBadge status={ms.status} />
                        </div>
                        {ms.description && (
                          <p className="text-[13px] leading-relaxed text-[var(--text-2)]">
                            {ms.description}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-3)]">
                          {ms.dueDate && (
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Clock className="h-3.5 w-3.5" />
                              <span>{formatDate(ms.dueDate)}</span>
                            </span>
                          )}
                          {ms.ownerName && <span>{ms.ownerName}</span>}
                        </div>
                      </div>

                      {canAccept && (
                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          <button
                            type="button"
                            data-testid={`accept-approve-${ms.id}`}
                            onClick={() => openAcceptModal(ms, 'approve')}
                            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)]"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>{t('approveBtn')}</span>
                          </button>
                          <button
                            type="button"
                            data-testid={`accept-changes-${ms.id}`}
                            onClick={() => openAcceptModal(ms, 'request_changes')}
                            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)]"
                          >
                            <span>{t('requestChangesBtn')}</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {ms.acceptedBy && (
                      <div className="mt-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-[var(--text)]">
                            {t('acceptedBy')}: {ms.acceptedBy}
                          </span>
                          <span className="tabular-nums text-[var(--text-3)]">
                            {formatDateTime(ms.acceptedAt, locale)}
                          </span>
                        </div>
                        {ms.acceptanceNote && (
                          <p className="mt-1 text-[var(--text-2)]">
                            {ms.acceptanceNote}
                          </p>
                        )}
                        {ms.signatureType === 'drawn' && ms.signatureData ? (
                          <div className="mt-2 inline-block rounded-lg bg-white p-1.5">
                            <img
                              src={ms.signatureData}
                              alt="Signature"
                              className="h-12 max-w-[200px] object-contain"
                            />
                          </div>
                        ) : ms.signatureData ? (
                          <div className="mt-1 text-xs italic text-[var(--text-2)]">
                            {t('signatureLabel')}: {ms.signatureData}
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </section>

        {/* Section 1.5: Client Action Checklist & Login-Free File Upload Zone */}
        {clientRequests.length > 0 && (
          <section
            data-testid="portal-client-requests"
            className="rounded-2xl bg-[var(--block)] p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ClipboardList className="h-4 w-4 text-[var(--primary-text)]" />
                <h2 className="text-[15px] font-semibold text-[var(--text)]">
                  {t('portalClientRequests')}
                </h2>
                <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1.5 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                  <span>
                    {
                      clientRequests.filter((r) => r.status === 'approved')
                        .length
                    }
                    /{clientRequests.length}
                  </span>
                </span>
              </div>
              <span className="text-xs text-[var(--text-3)]">
                {t('portalClientRequestsHint')}
              </span>
            </div>

            <div className="mt-3 divide-y divide-[var(--separator)]">
              {clientRequests.map((req, idx) => {
                const canSubmit =
                  req.status === 'pending' ||
                  req.status === 'revision_requested'
                const pickedFile = reqFiles[req.id] ?? null
                const isDragging = reqDragId === req.id
                const isBusy = submittingReqId === req.id
                const reqDlUrl = req.fileName
                  ? clientHubApi.buildPublicRequestDownloadUrl(token, req.id, {
                      passcode,
                    })
                  : ''
                return (
                  <div
                    key={req.id}
                    data-testid={`portal-request-${req.id}`}
                    className="py-4 first:pt-2 last:pb-1 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                            <span>{idx + 1}</span>
                          </span>
                          <span className="text-[14px] font-semibold text-[var(--text)]">
                            {req.title}
                          </span>
                          <ClientRequestStatusBadge status={req.status} />
                          {req.required && (
                            <span className="inline-flex h-5 items-center rounded-full bg-[var(--danger-soft)] px-2 text-[10px] font-medium text-[var(--danger-text)]">
                              {t('requestRequired')}
                            </span>
                          )}
                        </div>
                        {req.description && (
                          <p className="text-[13px] leading-relaxed text-[var(--text-2)]">
                            {req.description}
                          </p>
                        )}
                        {req.dueDate && (
                          <div className="inline-flex items-center gap-1 text-xs tabular-nums text-[var(--text-3)]">
                            <Clock className="h-3.5 w-3.5" />
                            <span>
                              {t('requestDueDate')}：{formatDate(req.dueDate)}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Revision reason callout */}
                    {req.status === 'revision_requested' && req.reviewNote && (
                      <div className="rounded-xl bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs text-[var(--danger-text)]">
                        <span className="font-semibold">
                          {t('revisionNoticeLabel')}：
                        </span>
                        {req.reviewNote}
                      </div>
                    )}

                    {/* Already submitted or approved summary */}
                    {!canSubmit && (
                      <div className="rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-[var(--text)]">
                            {t('submittedByLabel')}：{req.submittedBy}
                          </span>
                          <span className="tabular-nums text-[var(--text-3)]">
                            {formatDateTime(req.submittedAt, locale)}
                          </span>
                        </div>
                        {req.submittedNote && (
                          <p className="text-[var(--text-2)]">
                            {req.submittedNote}
                          </p>
                        )}
                        {req.fileName && reqDlUrl && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                            <span className="inline-flex min-w-0 items-center gap-1.5 text-[var(--text)]">
                              <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                              <span className="truncate font-medium">
                                {req.fileName}
                              </span>
                              <span className="shrink-0 tabular-nums text-[var(--text-3)]">
                                ({formatBytes(req.fileSize)})
                              </span>
                            </span>
                            <a
                              href={reqDlUrl}
                              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)]"
                            >
                              <Download className="h-3.5 w-3.5" />
                              <span>{t('download')}</span>
                            </a>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Login-free Drag & Drop File Upload OR Confirm Only Action */}
                    {canSubmit && (
                      <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
                        {req.kind === 'file_upload' && (
                          <label
                            onDragOver={(e) => {
                              e.preventDefault()
                              setReqDragId(req.id)
                            }}
                            onDragLeave={() => setReqDragId(null)}
                            onDrop={(e) => {
                              e.preventDefault()
                              setReqDragId(null)
                              const f = e.dataTransfer.files?.[0] ?? null
                              if (f) {
                                setReqFiles((prev) => ({
                                  ...prev,
                                  [req.id]: f,
                                }))
                              }
                            }}
                            className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-[1.5px] border-dashed px-4 py-5 text-center transition-colors select-none ${
                              isDragging
                                ? 'border-[var(--brand)] bg-[var(--primary-soft)]'
                                : 'border-[var(--fill-strong)] bg-[var(--block)] hover:border-[var(--input-border-hover)]'
                            }`}
                          >
                            <UploadCloud className="h-6 w-6 text-[var(--primary-text)]" />
                            <div className="mt-1.5 text-xs font-medium text-[var(--text)]">
                              {pickedFile
                                ? `${t('selectedFileLabel')}：${pickedFile.name} (${formatBytes(pickedFile.size)})`
                                : t('dropZoneTitle')}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                              {t('dropZoneHint')}
                            </div>
                            <input
                              type="file"
                              data-testid={`portal-request-file-${req.id}`}
                              className="sr-only"
                              onChange={(e) => {
                                const f = e.target.files?.[0] ?? null
                                setReqFiles((prev) => ({
                                  ...prev,
                                  [req.id]: f,
                                }))
                              }}
                            />
                          </label>
                        )}

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <input
                            type="text"
                            value={clientAuthor}
                            onChange={(e) => setClientAuthor(e.target.value)}
                            placeholder={t('submitterNamePh')}
                            className="ch-input"
                          />
                          <div className="flex items-center gap-2 sm:col-span-2">
                            <input
                              type="text"
                              data-testid={`portal-request-note-${req.id}`}
                              value={reqNotes[req.id] ?? ''}
                              onChange={(e) =>
                                setReqNotes((prev) => ({
                                  ...prev,
                                  [req.id]: e.target.value,
                                }))
                              }
                              placeholder={t('submitNotePh')}
                              className="ch-input flex-1"
                            />
                            <button
                              type="button"
                              data-testid={`portal-request-submit-${req.id}`}
                              disabled={
                                isBusy ||
                                (req.kind === 'file_upload' && !pickedFile)
                              }
                              onClick={() => void handleSubmitClientRequest(req)}
                              className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)] disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>
                                {isBusy
                                  ? t('submittingMaterial')
                                  : req.kind === 'file_upload'
                                    ? req.status === 'revision_requested'
                                      ? t('reuploadMaterialBtn')
                                      : t('submitMaterialBtn')
                                    : t('confirmItemBtn')}
                              </span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* Section 2: Shared Deliverable Packages */}
        <section className="rounded-2xl bg-[var(--block)] p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-[var(--primary-text)]" />
              <h2 className="text-[15px] font-semibold text-[var(--text)]">
                {t('portalDeliverables')}
              </h2>
            </div>
            <span className="text-xs text-[var(--text-3)]">
              {t('visitorNameDownloadHint')}
            </span>
          </div>

          {groupedDeliverables.length === 0 ? (
            <p className="mt-4 text-xs text-[var(--text-3)]">
              {t('noDeliverables')}
            </p>
          ) : (
            <div className="mt-4 space-y-4">
              {groupedDeliverables.map(([pkg, items]) => (
                <div key={pkg} className="space-y-2">
                  <div className="text-xs font-semibold text-[var(--text-2)]">
                    {pkg}
                  </div>
                  <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                    {items.map((del) => {
                      const dlUrl = clientHubApi.buildPublicDownloadUrl(
                        token,
                        del.id,
                        {
                          passcode,
                          visitor:
                            clientAuthor.trim() ||
                            portal.project.contactName ||
                            t('roleClient'),
                        },
                      )
                      return (
                        <div
                          key={del.id}
                          className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              {del.kind === 'link' ? (
                                <Link2 className="h-4 w-4 shrink-0 text-[var(--info-text)]" />
                              ) : (
                                <FileText className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                              )}
                              <span className="truncate text-[13px] font-medium text-[var(--text)]">
                                {del.title}
                              </span>
                              <span className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-2)]">
                                {del.version}
                              </span>
                            </div>
                            {del.description && (
                              <p className="text-xs text-[var(--text-3)]">
                                {del.description}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] tabular-nums text-[var(--text-3)]">
                              {del.kind === 'file' && (
                                <span>
                                  {del.fileName} ({formatBytes(del.fileSize)})
                                </span>
                              )}
                              <span>
                                {formatDateTime(del.createdAt, locale)}
                              </span>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            <a
                              href={dlUrl}
                              target={del.kind === 'link' ? '_blank' : undefined}
                              rel={
                                del.kind === 'link'
                                  ? 'noopener noreferrer'
                                  : undefined
                              }
                              data-testid={`portal-download-${del.id}`}
                              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
                            >
                              {del.kind === 'link' ? (
                                <>
                                  <ExternalLink className="h-3.5 w-3.5" />
                                  <span>{t('openLink')}</span>
                                </>
                              ) : (
                                <>
                                  <Download className="h-3.5 w-3.5" />
                                  <span>{t('download')}</span>
                                </>
                              )}
                            </a>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Section 3: Client-Visible Updates */}
        <section className="rounded-2xl bg-[var(--block)] p-5 sm:p-6">
          <h2 className="text-[15px] font-semibold text-[var(--text)]">
            {t('portalUpdates')}
          </h2>
          {updates.length === 0 ? (
            <p className="mt-3 text-xs text-[var(--text-3)]">
              {t('noUpdates')}
            </p>
          ) : (
            <div className="mt-3 divide-y divide-[var(--separator)]">
              {updates.map((upd) => (
                <div key={upd.id} className="py-3.5 first:pt-1 last:pb-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[14px] font-semibold text-[var(--text)]">
                      {upd.title}
                    </span>
                    <span className="text-xs tabular-nums text-[var(--text-3)]">
                      {formatDateTime(upd.createdAt, locale)}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-[var(--text-2)]">
                    {upd.content}
                  </p>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {upd.authorName}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Section 4: Two-Way Client & Delivery Team Comments */}
        <section className="rounded-2xl bg-[var(--block)] p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-[var(--primary-text)]" />
            <h2 className="text-[15px] font-semibold text-[var(--text)]">
              {t('portalDiscussion')}
            </h2>
          </div>

          <div className="mt-4 space-y-2.5">
            {comments.length === 0 ? (
              <p className="text-xs text-[var(--text-3)]">{t('noComments')}</p>
            ) : (
              comments.map((cmt) => {
                const isTeam = cmt.authorRole === 'team'
                return (
                  <div
                    key={cmt.id}
                    className={`rounded-xl px-4 py-3 ${
                      isTeam ? 'bg-[var(--primary-soft)]' : 'bg-[var(--block-2)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex h-5 items-center rounded-full px-2 text-[11px] font-medium ${
                            isTeam
                              ? 'bg-[var(--brand)] text-white'
                              : 'bg-[var(--info-soft)] text-[var(--info-text)]'
                          }`}
                        >
                          {isTeam ? t('roleTeam') : t('roleClient')}
                        </span>
                        <span className="text-[13px] font-semibold text-[var(--text)]">
                          {cmt.authorName}
                        </span>
                      </div>
                      <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                        {formatDateTime(cmt.createdAt, locale)}
                      </span>
                    </div>
                    <p className="mt-1.5 whitespace-pre-wrap text-[13px] text-[var(--text)]">
                      {cmt.content}
                    </p>
                  </div>
                )
              })
            )}
          </div>

          <form
            onSubmit={handleSendClientComment}
            className="mt-4 space-y-2.5 border-t border-[var(--separator)] pt-4"
          >
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <input
                type="text"
                data-testid="portal-comment-author"
                value={clientAuthor}
                onChange={(e) => setClientAuthor(e.target.value)}
                placeholder={t('clientNamePh')}
                className="ch-input"
                required
              />
              <div className="flex items-center gap-2 sm:col-span-2">
                <input
                  type="text"
                  data-testid="portal-comment-input"
                  value={clientMessage}
                  onChange={(e) => setClientMessage(e.target.value)}
                  placeholder={t('clientMessagePh')}
                  className="ch-input flex-1"
                  required
                />
                <button
                  type="submit"
                  data-testid="portal-comment-submit"
                  disabled={sendingComment}
                  className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)] disabled:opacity-60"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{t('sendClientMessage')}</span>
                </button>
              </div>
            </div>
          </form>
        </section>
      </div>

      {/* Milestone Online Sign-Off Modal */}
      <Modal
        open={acceptOpen}
        onOpenChange={setAcceptOpen}
        title={
          acceptMode === 'approve'
            ? t('acceptModalApproveTitle')
            : t('acceptModalChangesTitle')
        }
        description={acceptMilestone?.title}
        maxWidthClassName="max-w-lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAcceptOpen(false)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg px-3.5 text-[13px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill)]"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              form="ch-accept-form"
              data-testid="accept-submit-btn"
              disabled={submittingAccept}
              className={`inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg px-4 text-[13px] font-medium text-white transition-colors disabled:opacity-60 ${
                acceptMode === 'approve'
                  ? 'bg-[var(--brand)] hover:bg-[var(--brand-hover)]'
                  : 'bg-[var(--danger)] hover:bg-[var(--danger-hover)]'
              }`}
            >
              {acceptMode === 'approve'
                ? t('submitApprove')
                : t('submitChanges')}
            </button>
          </>
        }
      >
        <form
          id="ch-accept-form"
          onSubmit={handleSubmitAcceptance}
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('signerNameLabel')} <span className="text-[var(--danger-text)]">*</span>
            </label>
            <input
              type="text"
              data-testid="accept-signer-input"
              value={signerName}
              onChange={(e) => setSignerName(e.target.value)}
              placeholder={t('signerNamePh')}
              className="ch-input"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('acceptNoteLabel')}
              {acceptMode === 'request_changes' && (
                <span className="text-[var(--danger-text)]"> *</span>
              )}
            </label>
            <textarea
              rows={3}
              data-testid="accept-note-input"
              value={acceptNote}
              onChange={(e) => setAcceptNote(e.target.value)}
              placeholder={
                acceptMode === 'approve'
                  ? t('acceptNoteApprovePh')
                  : t('acceptNoteChangesPh')
              }
              className="ch-textarea"
              required={acceptMode === 'request_changes'}
            />
          </div>

          {acceptMode === 'approve' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('signatureLabel')}
              </label>
              <SignaturePad
                value={signature}
                defaultSignerName={signerName}
                onChange={setSignature}
              />
            </div>
          )}
        </form>
      </Modal>
    </div>
  )
}
