import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Lock,
  Send,
  Shield,
} from 'lucide-react'
import { FormRenderer, scrollToFirstErrorField } from '@/components/FormRenderer'
import { ApiError, formsApi } from '@/lib/api'
import { copyToClipboard, showToast } from '@/lib/dootask'
import { parseEmbedSearchParams } from '@/lib/embed'
import { setAppLocale, useLocale } from '@/lib/i18n'
import {
  countPriorVisibleQuestions,
  findNextNonEmptyPageIndex,
  popPageHistory,
  resolveNextPage,
  splitFormIntoPages,
} from '@/lib/pagination'
import type { PublicFormDTO } from '@/lib/types'
import { validateSubmissionAnswers } from '@/lib/validation'

function getOrCreateBrowserFingerprint(): string {
  if (typeof window === 'undefined') return ''
  const key = 'forms:client_fp'
  try {
    let fp = window.localStorage.getItem(key)
    if (!fp) {
      fp = `fp_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`
      window.localStorage.setItem(key, fp)
    }
    return fp
  } catch {
    return ''
  }
}

export function PublicFormFillPage({ token }: { token: string }) {
  const { t } = useLocale()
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

  useEffect(() => {
    if (typeof window === 'undefined') return
    const parsed = parseEmbedSearchParams(window.location.search)
    setEmbedParams(parsed)
    const root = document.documentElement
    if (parsed.theme) {
      root.classList.remove('light', 'dark')
      root.classList.add(parsed.theme)
      root.style.colorScheme = parsed.theme
    }
    if (parsed.embed) {
      root.style.background = 'transparent'
      document.body.style.background = 'transparent'
    }
    if (parsed.lang) {
      setAppLocale(parsed.lang)
    }
  }, [token])

  // iframe 嵌入模式下监听容器高度变化（50ms 防抖），向父窗口上报 dootask:forms:resize
  useEffect(() => {
    if (!embedParams.embed || typeof window === 'undefined' || window.parent === window) {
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
        window.parent.postMessage({ type: 'forms:resize', height: next }, '*')
        window.parent.postMessage({ type: 'dootask:forms:resize', height: next }, '*')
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
  }, [embedParams.embed])

  const [form, setForm] = useState<PublicFormDTO | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [answers, setAnswers] = useState<Record<string, unknown>>({})
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [password, setPassword] = useState('')
  const [unlockError, setUnlockError] = useState<string | null>(null)
  const [unlocking, setUnlocking] = useState(false)
  const [guestName, setGuestName] = useState('')
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null)
  const [submittedReceipt, setSubmittedReceipt] = useState<string | null>(null)
  const [receiptCopied, setReceiptCopied] = useState(false)
  const [pageHistory, setPageHistory] = useState<Array<number>>([0])

  const pages = useMemo(
    () => (form ? splitFormIntoPages(form.fields) : []),
    [form],
  )
  const isMultiPage = pages.length > 1
  const currentPageIndex = isMultiPage
    ? Math.min(pages.length - 1, pageHistory[pageHistory.length - 1] ?? 0)
    : 0
  const currentPage = pages[currentPageIndex]
  const nextResolution = useMemo(() => {
    if (!form || !isMultiPage) return { action: 'submit' as const }
    return resolveNextPage(pages, currentPageIndex, answers, form.fields)
  }, [form, isMultiPage, pages, currentPageIndex, answers])
  const priorQuestionCount = useMemo(() => {
    if (!form || !isMultiPage) return 0
    return countPriorVisibleQuestions(pages, currentPageIndex, answers, form.fields)
  }, [form, isMultiPage, pages, currentPageIndex, answers])

  useEffect(() => {
    if (!form) return
    const p = splitFormIntoPages(form.fields)
    if (p.length > 1) {
      const first = findNextNonEmptyPageIndex(p, 0, {}, form.fields)
      setPageHistory([first >= 0 ? first : 0])
    } else {
      setPageHistory([0])
    }
  }, [form?.id, form?.fields.length])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setLoadError(null)
    formsApi
      .getPublicForm(token)
      .then((res) => {
        if (!cancelled) setForm(res.form)
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : '表单不存在或链接已失效')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [token])

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!password.trim()) return
    setUnlockError(null)
    setUnlocking(true)
    try {
      const res = await formsApi.getPublicForm(token, password)
      setForm(res.form)
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : '访问密码不正确')
    } finally {
      setUnlocking(false)
    }
  }

  const handleNextStep = (e?: React.MouseEvent<HTMLButtonElement>) => {
    e?.preventDefault()
    e?.stopPropagation()
    if (!form || !currentPage) return
    setSubmitError(null)
    const pageCheck = validateSubmissionAnswers(
      currentPage.fields,
      answers,
      form.fields,
    )
    if (!pageCheck.valid) {
      setFieldErrors(pageCheck.errors)
      scrollToFirstErrorField(currentPage.fields, pageCheck.errors)
      return
    }
    setFieldErrors({})
    if (nextResolution.action === 'goto') {
      setPageHistory((prev) => [...prev, nextResolution.pageIndex])
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' })
      }
    }
  }

  const handlePrevStep = () => {
    setSubmitError(null)
    setFieldErrors({})
    const { stack } = popPageHistory(pageHistory)
    setPageHistory(stack)
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form) return
    if (isMultiPage && nextResolution.action === 'goto') {
      handleNextStep()
      return
    }
    setSubmitError(null)
    setFieldErrors({})

    const localCheck =
      isMultiPage && currentPage
        ? validateSubmissionAnswers(currentPage.fields, answers, form.fields)
        : validateSubmissionAnswers(form.fields, answers)
    if (!localCheck.valid) {
      setFieldErrors(localCheck.errors)
      scrollToFirstErrorField(
        isMultiPage && currentPage ? currentPage.fields : form.fields,
        localCheck.errors,
      )
      return
    }

    if (isMultiPage) {
      const fullCheck = validateSubmissionAnswers(form.fields, answers)
      if (!fullCheck.valid) {
        setFieldErrors(fullCheck.errors)
        const errPageIdx = pages.findIndex((p) =>
          p.fields.some((f) => Boolean(fullCheck.errors[f.id])),
        )
        if (errPageIdx >= 0 && errPageIdx !== currentPageIndex) {
          setPageHistory((prev) => [...prev, errPageIdx])
        }
        scrollToFirstErrorField(form.fields, fullCheck.errors)
        return
      }
    }

    setSubmitting(true)
    try {
      const res = await formsApi.submitPublicForm(
        token,
        {
          answers,
          password: password || undefined,
          submitterName: guestName.trim() || undefined,
          clientFingerprint: getOrCreateBrowserFingerprint() || undefined,
        },
        form.accessMode === 'internal',
      )
      setSubmittedMsg(res.successMessage)
      setSubmittedReceipt(res.receiptCode ?? res.response?.receiptCode ?? null)
      if (
        embedParams.embed &&
        typeof window !== 'undefined' &&
        window.parent !== window
      ) {
        const submittedPayload = {
          formId: form.id,
          responseId: res.response?.id ?? null,
          receiptCode: res.receiptCode ?? res.response?.receiptCode ?? null,
        }
        window.parent.postMessage(
          { type: 'forms:submitted', ...submittedPayload },
          '*',
        )
        window.parent.postMessage(
          { type: 'dootask:forms:submitted', ...submittedPayload },
          '*',
        )
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setSubmitError(err.message)
        if (err.details && typeof err.details === 'object') {
          const errs = err.details as Record<string, string>
          setFieldErrors(errs)
          scrollToFirstErrorField(form.fields, errs)
        }
      } else {
        setSubmitError(err instanceof Error ? err.message : '提交失败')
      }
    } finally {
      setSubmitting(false)
    }
  }

  const closedLabel = (reason?: PublicFormDTO['closedReason']): string => {
    switch (reason) {
      case 'not_published':
        return t('publicClosedNotPublished')
      case 'paused':
        return t('publicClosedPaused')
      case 'archived':
        return t('publicClosedArchived')
      case 'quota_reached':
        return t('publicClosedQuota')
      case 'deadline_passed':
        return t('publicClosedDeadline')
      default:
        return t('publicClosedPaused')
    }
  }

  return (
    <div
      ref={embedRootRef}
      className={
        embedParams.embed
          ? 'bg-transparent p-2 sm:p-3 overflow-x-clip'
          : 'min-h-dvh bg-canvas py-6 px-4 fm-safe-bottom overflow-x-clip'
      }
    >
      <div className={embedParams.embed ? 'w-full' : 'mx-auto max-w-2xl'}>
        {loading ? (
          <div className="rounded-2xl bg-block p-10 text-center text-sm text-text-3">
            {t('loading')}
          </div>
        ) : loadError || !form ? (
          <div className="rounded-2xl bg-block p-10 text-center space-y-2">
            <AlertCircle className="h-8 w-8 text-danger-text mx-auto" />
            <div className="text-base font-semibold">
              {loadError || '表单不存在'}
            </div>
          </div>
        ) : submittedMsg ? (
          <div className="rounded-2xl bg-block p-10 text-center space-y-4">
            <CheckCircle2 className="h-12 w-12 text-brand mx-auto" />
            <h1 className="text-xl font-semibold text-foreground">
              {form.title}
            </h1>
            <p className="text-sm text-text-2 whitespace-pre-wrap leading-relaxed">
              {submittedMsg}
            </p>
            {submittedReceipt ? (
              <div className="mx-auto max-w-xs rounded-2xl bg-block-2 p-4 space-y-2 border border-separator">
                <div className="text-xs text-text-2">{t('receiptCodeLabel')}</div>
                <div className="text-lg font-mono font-bold tracking-wider text-primary-text select-all">
                  {submittedReceipt}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyToClipboard(submittedReceipt)
                    if (ok) {
                      setReceiptCopied(true)
                      await showToast('success', t('receiptCopied'))
                      setTimeout(() => setReceiptCopied(false), 1800)
                    }
                  }}
                  className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-primary-soft px-3 text-xs font-medium text-primary-text whitespace-nowrap shrink-0"
                >
                  {receiptCopied ? (
                    <Check className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 shrink-0" />
                  )}
                  {receiptCopied ? t('receiptCopied') : t('copyReceiptCode')}
                </button>
              </div>
            ) : null}
            {!form.limitOnePerUser ? (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setAnswers({})
                    setSubmittedMsg(null)
                    setSubmittedReceipt(null)
                    setPageHistory([0])
                  }}
                  className="inline-flex h-10 md:h-8 items-center justify-center rounded-xl md:rounded-lg bg-fill-button px-4 text-sm md:text-[13px] font-medium text-foreground fm-hover-fill whitespace-nowrap"
                >
                  {t('publicReset')}
                </button>
              </div>
            ) : null}
          </div>
        ) : !form.acceptingResponses ? (
          <div className="rounded-2xl bg-block p-10 text-center space-y-3">
            <AlertCircle className="h-9 w-9 text-warning-text mx-auto" />
            <h1 className="text-lg font-semibold">{form.title}</h1>
            <p className="text-sm text-text-2">{closedLabel(form.closedReason)}</p>
          </div>
        ) : form.requiresPassword && !form.passwordUnlocked ? (
          <form
            onSubmit={handleUnlock}
            className="rounded-2xl bg-block p-6 md:p-8 space-y-4 max-w-md mx-auto mt-8"
          >
            <div className="h-1.5 w-14 rounded-full bg-brand" />
            <div>
              <h1 className="text-xl font-semibold text-foreground">{form.title}</h1>
              {form.description ? (
                <p className="mt-1.5 text-sm text-text-2 leading-relaxed">
                  {form.description}
                </p>
              ) : null}
            </div>
            <div className="space-y-2 pt-2 border-t border-separator">
              <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                <Lock className="h-4 w-4 text-warning-text shrink-0" />
                <span>{t('publicPasswordRequired')}</span>
              </div>
              <input
                type="password"
                required
                autoFocus
                className="fm-input"
                placeholder={t('settingsPasswordPlaceholder')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {unlockError ? (
              <div className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-xs text-danger-text">
                {unlockError}
              </div>
            ) : null}
            <button
              type="submit"
              disabled={unlocking}
              className="w-full inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-xl md:rounded-lg bg-brand px-4 text-sm md:text-[13px] font-semibold text-white fm-hover-primary disabled:opacity-50 whitespace-nowrap"
            >
              <Lock className="h-4 w-4 shrink-0" />
              {unlocking ? t('unlocking') : t('unlockForm')}
            </button>
          </form>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {form.accessMode === 'internal' ? (
              <div className="flex items-center gap-2 rounded-2xl bg-info-soft px-4 py-3 text-xs text-info-text">
                <Shield className="h-4 w-4 shrink-0" />
                <span>{t('publicInternalOnly')}</span>
              </div>
            ) : null}

            {isMultiPage && currentPage ? (
              <div className="rounded-2xl bg-block px-4 py-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-foreground truncate">
                    {t('pageProgress', {
                      current: currentPageIndex + 1,
                      total: pages.length,
                    })}
                    {currentPage.title ? ` · ${currentPage.title}` : ''}
                  </span>
                  <span className="text-text-3 tabular-nums shrink-0">
                    {Math.round(((currentPageIndex + 1) / pages.length) * 100)}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-fill">
                  <div
                    className="h-full rounded-full bg-brand transition-all duration-300"
                    style={{
                      width: `${Math.round(((currentPageIndex + 1) / pages.length) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            ) : null}

            <FormRenderer
              title={form.title}
              description={form.description}
              fields={isMultiPage && currentPage ? currentPage.fields : form.fields}
              allFields={form.fields}
              showHeader={
                embedParams.embed && embedParams.hideHeader
                  ? false
                  : !isMultiPage || currentPageIndex === 0
              }
              pageTitle={isMultiPage && currentPage ? currentPage.title : undefined}
              pageDescription={
                isMultiPage && currentPage ? currentPage.description : undefined
              }
              questionStartIndex={isMultiPage ? priorQuestionCount : 0}
              answers={answers}
              optionUsage={form.optionUsage}
              errors={fieldErrors}
              onUploadFile={(field, file) =>
                formsApi.uploadPublicFile(token, file, field.id, {
                  password: password || undefined,
                  attachAuthIfHosted: form.accessMode === 'internal',
                })
              }
              onChange={(fid, val) => {
                setAnswers((prev) => ({ ...prev, [fid]: val }))
                if (fieldErrors[fid]) {
                  setFieldErrors((prev) => {
                    const next = { ...prev }
                    delete next[fid]
                    return next
                  })
                }
              }}
            />

            {form.accessMode !== 'internal' &&
            (!isMultiPage || nextResolution.action === 'submit') ? (
              <div className="rounded-2xl bg-block p-5 space-y-1.5">
                <label className="text-xs font-medium text-text-2">
                  {t('publicGuestName')}
                </label>
                <input
                  type="text"
                  className="fm-input"
                  placeholder={t('publicGuestNamePlaceholder')}
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                />
              </div>
            ) : null}

            {submitError ? (
              <div className="rounded-xl bg-danger-soft px-4 py-3 text-xs text-danger-text">
                {submitError}
              </div>
            ) : null}

            {isMultiPage ? (
              <div className="flex items-center gap-2.5">
                {pageHistory.length > 1 ? (
                  <button
                    type="button"
                    onClick={handlePrevStep}
                    className="inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-xl md:rounded-lg bg-fill-button px-4 text-sm md:text-[13px] font-medium text-foreground fm-hover-fill whitespace-nowrap shrink-0"
                  >
                    <ArrowLeft className="h-4 w-4 shrink-0" />
                    {t('pagePrev')}
                  </button>
                ) : null}

                {nextResolution.action === 'goto' ? (
                  <button
                    key="step-next"
                    type="button"
                    onClick={handleNextStep}
                    className="flex-1 inline-flex h-10 md:h-8 items-center justify-center gap-2 rounded-xl md:rounded-lg bg-brand px-4 text-sm md:text-[13px] font-semibold text-white fm-hover-primary whitespace-nowrap"
                  >
                    {t('pageNext')}
                    <ArrowRight className="h-4 w-4 shrink-0" />
                  </button>
                ) : (
                  <button
                    key="step-submit"
                    type="submit"
                    disabled={submitting}
                    className="flex-1 inline-flex h-10 md:h-8 items-center justify-center gap-2 rounded-xl md:rounded-lg bg-brand px-4 text-sm md:text-[13px] font-semibold text-white fm-hover-primary disabled:opacity-50 whitespace-nowrap"
                  >
                    <Send className="h-4 w-4 shrink-0" />
                    {submitting ? t('publicSubmitting') : t('publicSubmit')}
                  </button>
                )}
              </div>
            ) : (
              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex h-10 md:h-8 items-center justify-center gap-2 rounded-xl md:rounded-lg bg-brand px-4 text-sm md:text-[13px] font-semibold text-white fm-hover-primary disabled:opacity-50 whitespace-nowrap"
              >
                <Send className="h-4 w-4 shrink-0" />
                {submitting ? t('publicSubmitting') : t('publicSubmit')}
              </button>
            )}
          </form>
        )}
      </div>
    </div>
  )
}
