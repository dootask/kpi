import { useEffect, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2 } from 'lucide-react'
import { PollDetailView } from '@/components/PollDetailView'
import { pollsApi } from '@/lib/api'
import { applyDocumentTheme, showToast } from '@/lib/dootask'
import { parseEmbedSearchParams } from '@/lib/embed'
import { setAppLocale, translate, useLocale } from '@/lib/i18n'
import type { PollDetail, ScheduleChoice } from '@/lib/types'

export function PublicPollPage({ token }: { token: string }) {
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

  const [poll, setPoll] = useState<PollDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [justVoted, setJustVoted] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const parsed = parseEmbedSearchParams(window.location.search)
    setEmbedParams(parsed)
    const root = document.documentElement
    if (parsed.theme) {
      applyDocumentTheme(parsed.theme)
    }
    if (parsed.embed) {
      root.classList.add('pl-embed')
      root.style.background = 'transparent'
      document.body.style.background = 'transparent'
    } else {
      root.classList.remove('pl-embed')
    }
    if (parsed.lang) {
      setAppLocale(parsed.lang)
    }
  }, [token])

  // iframe embed mode: ResizeObserver reports height (50ms debounce) to parent window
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
          { type: 'dootask:polls:resize', height: next },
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
  }, [embedParams.embed, poll])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setLoadError(null)
    pollsApi
      .getPublicPoll(token)
      .then((res) => {
        if (!cancelled) {
          setPoll(res.poll)
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setPoll(null)
          setLoadError((e as Error).message || translate('publicNotFound'))
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [token])

  const handlePublicVote = async (payload: {
    guestName?: string
    selectedOptionIds?: Array<string>
    rankedOptionIds?: Array<string>
    scheduleChoices?: Record<string, ScheduleChoice>
    note?: string
  }) => {
    if (!payload.guestName?.trim()) {
      await showToast('warning', t('guestNameRequired'))
      return
    }
    try {
      const res = await pollsApi.submitPublicVote(token, {
        guestName: payload.guestName.trim(),
        selectedOptionIds: payload.selectedOptionIds,
        rankedOptionIds: payload.rankedOptionIds,
        scheduleChoices: payload.scheduleChoices,
        note: payload.note,
      })
      setPoll(res.poll)
      setJustVoted(true)
      await showToast('success', t('toastVoted'))
    } catch (e) {
      await showToast('error', (e as Error).message || '投票提交失败')
    }
  }

  return (
    <div
      ref={embedRootRef}
      className={
        embedParams.embed
          ? 'w-full bg-transparent p-1'
          : 'min-h-[100dvh] w-full bg-[var(--canvas)] px-4 py-6 sm:px-6 md:py-10'
      }
    >
      <div className={embedParams.embed ? 'w-full' : 'mx-auto max-w-2xl'}>
        {!embedParams.embed && !embedParams.hideHeader ? (
          <div className="mb-4 flex items-center gap-2">
            <span
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px]"
              style={{ backgroundColor: '#16A37F' }}
              aria-hidden="true"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none">
                <rect x="3.5" y="13" width="3.8" height="7.5" rx="1.4" fill="#FFFFFF" fillOpacity="0.82" />
                <rect x="10.1" y="4.5" width="3.8" height="16" rx="1.4" fill="#FFFFFF" />
                <rect x="16.7" y="9" width="3.8" height="11.5" rx="1.4" fill="#FFFFFF" fillOpacity="0.82" />
              </svg>
            </span>
            <span className="text-[15px] font-semibold text-[var(--text)]">
              {t('appName')}
            </span>
          </div>
        ) : null}

        {loading ? (
          <div className="space-y-3">
            <div className="h-48 animate-pulse rounded-2xl bg-[var(--block)]" />
            <div className="h-24 animate-pulse rounded-2xl bg-[var(--block)]" />
          </div>
        ) : loadError || !poll ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-12 text-center">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--danger-soft)] text-[var(--danger-text)]">
              <AlertCircle className="h-6 w-6" />
            </span>
            <h2 className="mt-3 text-[15px] font-semibold text-[var(--text)]">
              {loadError || t('publicNotFound')}
            </h2>
            <p className="mt-1.5 text-xs text-[var(--text-2)]">
              {t('publicNotFoundDesc')}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {justVoted ? (
              <div className="flex items-center gap-2 rounded-2xl bg-[var(--primary-soft)] px-4 py-3 text-xs font-medium text-[var(--primary-text)]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{t('publicVotedSuccess')}</span>
              </div>
            ) : null}

            <PollDetailView
              poll={poll}
              isPublic
              embed={embedParams.embed}
              hideHeader={embedParams.hideHeader}
              onVoteSubmit={handlePublicVote}
            />
          </div>
        )}
      </div>
    </div>
  )
}
