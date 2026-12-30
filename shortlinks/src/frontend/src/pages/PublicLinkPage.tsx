import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  Clock,
  ExternalLink,
  Lock,
  QrCode,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react'
import { api } from '@/lib/api'
import { applyThemeMode, type Locale } from '@/lib/dootask'
import { parseEmbedSearchParams } from '@/lib/embed'
import { getDict, LocaleProvider } from '@/lib/i18n'
import type { PublicLinkView } from '@/lib/types'

export function PublicLinkPage({ code }: { code: string }) {
  const embedRootRef = useRef<HTMLDivElement | null>(null)
  const [embedParams] = useState(() =>
    typeof window !== 'undefined'
      ? parseEmbedSearchParams(window.location.search)
      : {
          embed: false,
          hideHeader: false,
          theme: null as 'light' | 'dark' | null,
          lang: null as 'zh' | 'en' | null,
        },
  )

  const locale: Locale =
    embedParams.lang ??
    (typeof navigator !== 'undefined' &&
    navigator.language.toLowerCase().startsWith('zh')
      ? 'zh'
      : 'en')
  const t = getDict(locale)

  const [view, setView] = useState<PublicLinkView | null>(null)
  const [loading, setLoading] = useState(true)
  const [passcode, setPasscode] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [passcodeError, setPasscodeError] = useState('')

  useEffect(() => {
    const root = document.documentElement
    if (embedParams.theme) {
      applyThemeMode(embedParams.theme)
    }
    if (embedParams.embed) {
      root.classList.add('sl-embed')
      root.style.background = 'transparent'
      document.body.style.background = 'transparent'
    }
  }, [embedParams.embed, embedParams.theme])

  // Auto height sync to parent iframe via dootask:shortlinks:resize (50ms debounce)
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
          { type: 'dootask:shortlinks:resize', height: next },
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
  }, [embedParams.embed, view])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    api
      .getPublicLink(code, window.location.search)
      .then((res) => {
        if (cancelled) return
        setView(res)
        if (
          res.status === 'active' &&
          res.mode === 'redirect' &&
          res.targetUrl &&
          !embedParams.embed
        ) {
          window.location.replace(res.targetUrl)
        }
      })
      .catch(() => {
        if (!cancelled) setView({ status: 'not_found', code })
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [code, embedParams.embed])

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault()
    setPasscodeError('')
    if (!passcode.trim()) return
    setVerifying(true)
    try {
      const res = await api.verifyPublicPasscode(
        code,
        passcode.trim(),
        window.location.search,
      )
      setView(res)
      if (
        res.status === 'active' &&
        res.mode === 'redirect' &&
        res.targetUrl &&
        !embedParams.embed
      ) {
        window.location.replace(res.targetUrl)
      }
    } catch (err) {
      setPasscodeError(
        err instanceof Error ? err.message : 'Invalid passcode',
      )
    } finally {
      setVerifying(false)
    }
  }

  const renderStatusCard = (
    icon: React.ReactNode,
    title: string,
    desc: string,
    toneClass: string,
  ) => (
    <div className="mx-auto w-full max-w-md rounded-2xl bg-[var(--block)] p-6 text-center shadow-sm">
      <div
        className={`mx-auto mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl ${toneClass}`}
      >
        {icon}
      </div>
      <h1 className="text-[17px] font-semibold text-[var(--text)]">{title}</h1>
      <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-2)]">
        {desc}
      </p>
    </div>
  )

  return (
    <LocaleProvider value={{ locale, t }}>
      <div
        ref={embedRootRef}
        className={
          embedParams.embed
            ? 'w-full bg-transparent p-2 text-[var(--text)]'
            : 'flex min-h-[100dvh] w-full flex-col items-center justify-center bg-[var(--canvas)] px-4 py-8 text-[var(--text)]'
        }
      >
        {loading ? (
          <div className="mx-auto h-64 w-full max-w-md animate-pulse rounded-2xl bg-[var(--block)]" />
        ) : !view || view.status === 'not_found' ? (
          renderStatusCard(
            <AlertCircle className="h-6 w-6" />,
            t.publicPage.notFoundTitle,
            t.publicPage.notFoundDesc,
            'bg-[var(--fill)] text-[var(--text-3)]',
          )
        ) : view.status === 'disabled' ? (
          renderStatusCard(
            <ShieldAlert className="h-6 w-6" />,
            t.publicPage.disabledTitle,
            t.publicPage.disabledDesc,
            'bg-[var(--fill)] text-[var(--text-2)]',
          )
        ) : view.status === 'scheduled' ? (
          renderStatusCard(
            <Clock className="h-6 w-6" />,
            t.publicPage.scheduledTitle,
            t.publicPage.scheduledDesc,
            'bg-[var(--info-soft)] text-[var(--info-text)]',
          )
        ) : view.status === 'expired' ? (
          renderStatusCard(
            <Clock className="h-6 w-6" />,
            t.publicPage.expiredTitle,
            t.publicPage.expiredDesc,
            'bg-[var(--warning-soft)] text-[var(--warning-text)]',
          )
        ) : view.status === 'limit_reached' ? (
          renderStatusCard(
            <ShieldAlert className="h-6 w-6" />,
            t.publicPage.limitTitle,
            t.publicPage.limitDesc,
            'bg-[var(--danger-soft)] text-[var(--danger-text)]',
          )
        ) : view.status === 'passcode_required' ? (
          <div className="mx-auto w-full max-w-md rounded-2xl bg-[var(--block)] p-6">
            {!embedParams.hideHeader && (
              <div className="mb-4 flex items-center gap-3">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--warning-soft)] text-[var(--warning-text)]">
                  <Lock className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <h1 className="truncate text-[16px] font-semibold text-[var(--text)]">
                    {view.title || t.publicPage.passcodeTitle}
                  </h1>
                  <p className="text-xs text-[var(--text-2)]">
                    {t.publicPage.passcodeDesc}
                  </p>
                </div>
              </div>
            )}
            {view.announcement && (
              <div className="mb-4 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs text-[var(--text-2)]">
                {view.announcement}
              </div>
            )}
            <form onSubmit={(e) => void handleUnlock(e)} className="space-y-3">
              <input
                type="password"
                autoFocus={!embedParams.embed}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder={t.publicPage.passcodePlaceholder}
                className="sl-input h-10"
              />
              {passcodeError && (
                <div className="text-xs font-medium text-[var(--danger-text)]">
                  {passcodeError}
                </div>
              )}
              <button
                type="submit"
                disabled={verifying}
                className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-[var(--brand)] text-[14px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] disabled:opacity-60"
              >
                {verifying ? t.publicPage.verifying : t.publicPage.unlockBtn}
              </button>
            </form>
          </div>
        ) : view.mode === 'live_qr' ? (
          <div className="mx-auto w-full max-w-md overflow-hidden rounded-2xl bg-[var(--block)] p-6 text-center">
            {!embedParams.hideHeader && (
              <div className="mb-4 space-y-2">
                <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--primary-text)]">
                  {view.rotationMode === 'round_robin' ? (
                    <RefreshCw className="h-3 w-3" />
                  ) : (
                    <QrCode className="h-3 w-3" />
                  )}
                  <span>
                    {view.rotationMode === 'round_robin'
                      ? t.publicPage.roundRobinBadge
                      : t.publicPage.liveBadge}
                  </span>
                </div>
                <h1 className="text-[18px] font-semibold text-[var(--text)]">
                  {view.title}
                </h1>
              </div>
            )}

            {view.announcement && (
              <div className="mb-4 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-left text-xs leading-relaxed text-[var(--text-2)]">
                {view.announcement}
              </div>
            )}

            {view.activeItem && (
              <div className="space-y-3">
                {view.activeItem.qrImageUrl && (
                  <div className="mx-auto w-fit rounded-2xl bg-white p-3 shadow-xs">
                    <img
                      src={view.activeItem.qrImageUrl}
                      alt={view.activeItem.label}
                      className="h-52 w-52 object-contain"
                    />
                  </div>
                )}
                <div>
                  <div className="text-[15px] font-semibold text-[var(--text)]">
                    {view.activeItem.label}
                  </div>
                  {view.activeItem.subtitle && (
                    <div className="mt-0.5 text-xs text-[var(--text-2)]">
                      {view.activeItem.subtitle}
                    </div>
                  )}
                </div>
                <div className="text-[11px] text-[var(--text-3)]">
                  {t.publicPage.scanHint}
                </div>
                {view.activeItem.targetUrl && (
                  <a
                    href={view.activeItem.targetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--brand)] px-4 text-[14px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)]"
                  >
                    <span>
                      {view.activeItem.ctaText || t.publicPage.openTarget}
                    </span>
                    <ExternalLink className="h-4 w-4" />
                  </a>
                )}
              </div>
            )}

            {view.allCardsFull && !view.activeItem && (
              <div className="mb-4 space-y-2 rounded-xl bg-[var(--warning-soft)] p-4 text-center">
                <div className="text-[14px] font-semibold text-[var(--warning-text)]">
                  {t.publicPage.allCardsFullTitle}
                </div>
                <p className="text-xs leading-relaxed text-[var(--text-2)]">
                  {t.publicPage.allCardsFullDesc}
                </p>
              </div>
            )}

            {!view.activeItem && view.targetUrl && (
              <a
                href={view.targetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--brand)] px-4 text-[14px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)]"
              >
                <span>{t.publicPage.openTarget}</span>
                <ExternalLink className="h-4 w-4" />
              </a>
            )}
          </div>
        ) : (
          <div className="mx-auto w-full max-w-md rounded-2xl bg-[var(--block)] p-6 text-center">
            {!embedParams.hideHeader && (
              <h1 className="mb-2 text-[17px] font-semibold text-[var(--text)]">
                {view.title}
              </h1>
            )}
            <p className="mb-4 break-all text-xs text-[var(--text-2)]">
              {view.targetUrl || t.publicPage.redirecting}
            </p>
            {view.targetUrl && (
              <a
                href={view.targetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--brand)] px-4 text-[14px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)]"
              >
                <span>{t.publicPage.openTarget}</span>
                <ExternalLink className="h-4 w-4" />
              </a>
            )}
          </div>
        )}
      </div>
    </LocaleProvider>
  )
}
