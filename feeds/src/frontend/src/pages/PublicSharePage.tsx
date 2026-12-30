import { useEffect, useRef, useState } from 'react'
import { ExternalLink, Globe2, Loader2, Lock, Rss } from 'lucide-react'
import { api } from '@/lib/api'
import { isEmbedMode, isHideHeaderMode, useEmbedResize } from '@/lib/embed'
import { formatShortTime, useI18n } from '@/lib/i18n'
import type { PublicSharePayload } from '@/lib/types'

export function PublicSharePage({ token }: { token: string }) {
  const { t, locale } = useI18n()
  const rootRef = useRef<HTMLDivElement | null>(null)
  useEmbedResize(rootRef)

  const embed = isEmbedMode()
  const hideHeader = isHideHeaderMode()

  const [payload, setPayload] = useState<PublicSharePayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [passcode, setPasscode] = useState('')
  const [verifying, setVerifying] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    api
      .getPublicShare(token)
      .then((res) => {
        if (active) setPayload(res)
      })
      .catch(() => {
        if (active) setError(t('shareUnavailable'))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [token])

  const submitPasscode = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!passcode.trim()) return
    setVerifying(true)
    setError('')
    try {
      const res = await api.verifyPublicShare(token, passcode.trim())
      setPayload(res)
    } catch {
      setError(locale === 'zh' ? '访问口令不正确' : 'Invalid passcode')
    } finally {
      setVerifying(false)
    }
  }

  return (
    <div
      ref={rootRef}
      className={`w-full ${
        embed
          ? 'bg-transparent p-2'
          : 'mx-auto min-h-full max-w-3xl px-4 py-6 md:px-6 md:py-10'
      }`}
    >
      {!hideHeader && (
        <header className="mb-4 flex items-center gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0284C7] text-white">
            <Rss className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-semibold text-[var(--text)]">
              {payload?.grant_name || t('publicShareTitle')}
            </h1>
            <p className="truncate text-xs text-[var(--text-3)]">
              {t('publicFeedSubtitle')}
            </p>
          </div>
        </header>
      )}

      {loading ? (
        <div className="flex items-center justify-center rounded-2xl bg-[var(--block)] py-16 text-xs text-[var(--text-3)]">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          <span>{t('loading')}</span>
        </div>
      ) : error && !payload?.needs_passcode ? (
        <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-sm text-[var(--text-2)]">
          <Globe2 className="mx-auto mb-3 h-8 w-8 text-[var(--text-3)] opacity-50" />
          <p>{error}</p>
        </div>
      ) : payload?.needs_passcode ? (
        <form
          onSubmit={(e) => void submitPasscode(e)}
          className="mx-auto max-w-sm space-y-3 rounded-2xl bg-[var(--block)] p-6"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
            <Lock className="h-4 w-4 text-[var(--primary-text)]" />
            <span>{t('passcodeRequired')}</span>
          </div>
          <input
            type="password"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            placeholder={t('passcodePlaceholder')}
            className="fd-input"
          />
          {error && <p className="text-xs text-[var(--danger-text)]">{error}</p>}
          <button
            type="submit"
            disabled={verifying}
            className="inline-flex h-10 md:h-8 w-full items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] text-xs font-medium text-white fd-hover-primary disabled:opacity-50"
          >
            {verifying ? t('loading') : t('unlock')}
          </button>
        </form>
      ) : (
        <div className="overflow-hidden rounded-2xl bg-[var(--block)] divide-y divide-[var(--separator)]">
          {!payload || payload.items.length === 0 ? (
            <div className="p-10 text-center text-xs text-[var(--text-3)]">
              {locale === 'zh'
                ? '当前暂无已批准对外发布的精选链接'
                : 'No approved public links available yet'}
            </div>
          ) : (
            payload.items.map((item) => (
              <a
                key={item.id}
                href={item.url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="flex items-start justify-between gap-3 px-4 py-3.5 transition-colors fd-hover-block"
              >
                <div className="min-w-0 flex-1">
                  <h2 className="text-[14px] font-medium leading-snug text-[var(--text)]">
                    {item.title}
                  </h2>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                    <span>{item.source_title}</span>
                    <span className="tabular-nums">
                      {formatShortTime(item.published_at, locale)}
                    </span>
                  </div>
                </div>
                <ExternalLink className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-3)]" />
              </a>
            ))
          )}
        </div>
      )}
    </div>
  )
}
