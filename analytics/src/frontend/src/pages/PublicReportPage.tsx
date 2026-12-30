import { useEffect, useState } from 'react'
import { Download, Lock, ShieldAlert, ShieldCheck } from 'lucide-react'
import { CohortMatrix, FunnelChart, TrendChart } from '@/components/Charts'
import { api } from '@/lib/api'
import { parseEmbedSearchParams } from '@/lib/embed'
import { applyThemeMode } from '@/lib/host'
import { getDict, resolveLang, type Lang } from '@/lib/i18n'
import type { ReportGrant } from '@/lib/types'
import { formatNumber, formatPercent } from '@/lib/utils'

export function PublicReportPage({ token }: { token: string }) {
  const params = parseEmbedSearchParams(window.location.search)
  const [lang] = useState<Lang>(() => params.lang || resolveLang(navigator.language))
  const dict = getDict(lang)

  const [grant, setGrant] = useState<ReportGrant | null>(null)
  const [loading, setLoading] = useState(true)
  const [needPasscode, setNeedPasscode] = useState(false)
  const [passcodeTitle, setPasscodeTitle] = useState('')
  const [passcode, setPasscode] = useState('')
  const [passError, setPassError] = useState('')
  const [unavailable, setUnavailable] = useState(false)

  useEffect(() => {
    if (params.theme) {
      applyThemeMode(params.theme)
    }
    if (params.embed) {
      document.documentElement.classList.add('pa-embed')
    }
  }, [params.theme, params.embed])

  const load = async (code = '') => {
    setLoading(true)
    setPassError('')
    try {
      const data = await api.getPublicShare(token, code)
      setGrant(data)
      setNeedPasscode(false)
      setUnavailable(false)
    } catch (err) {
      const e = err as Error & { status?: number; payload?: Record<string, unknown> }
      if (e.status === 401 && e.payload?.passcodeRequired) {
        setNeedPasscode(true)
        setPasscodeTitle(String(e.payload.title || ''))
        if (code) setPassError(dict.publicReport.wrongPasscode)
      } else {
        setUnavailable(true)
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [token])

  const outerPad = params.embed ? 'p-2' : 'mx-auto max-w-5xl px-4 py-6 md:px-6'

  if (loading && !grant && !needPasscode) {
    return (
      <div className={outerPad}>
        <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
      </div>
    )
  }

  if (unavailable) {
    return (
      <div className={outerPad}>
        <div className="mx-auto max-w-md rounded-2xl bg-[var(--block)] p-8 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-[var(--fill)] text-[var(--text-3)]">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <h1 className="text-base font-semibold text-[var(--text)]">
            {dict.publicReport.unavailableTitle}
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-3)]">
            {dict.publicReport.unavailableDesc}
          </p>
        </div>
      </div>
    )
  }

  if (needPasscode) {
    return (
      <div className={outerPad}>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void load(passcode)
          }}
          className="mx-auto max-w-sm space-y-4 rounded-2xl bg-[var(--block)] p-6"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
            <Lock className="h-4 w-4 text-[var(--primary-text)]" />
            <span>{passcodeTitle || dict.publicReport.frozenBadge}</span>
          </div>
          <p className="text-xs text-[var(--text-2)]">{dict.publicReport.passcodePrompt}</p>
          <input
            type="password"
            className="pa-input"
            placeholder={dict.publicReport.passcodePlaceholder}
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
          />
          {passError && <div className="text-xs text-[var(--danger-text)]">{passError}</div>}
          <button
            type="submit"
            className="inline-flex h-8 pointer-coarse:h-10 w-full items-center justify-center rounded-lg bg-[var(--brand)] text-xs font-medium text-white pa-hover-primary"
          >
            {dict.publicReport.unlock}
          </button>
        </form>
      </div>
    )
  }

  const snap = grant?.snapshot
  if (!grant || !snap) return null

  return (
    <div className={`${outerPad} space-y-4`}>
      {!params.hideHeader && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--block)] px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-base font-semibold text-[var(--text)]">{grant.title}</h1>
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                <ShieldCheck className="h-3 w-3" />
                {dict.publicReport.frozenBadge}
              </span>
            </div>
            <div className="mt-0.5 text-xs tabular-nums text-[var(--text-3)]">
              {snap.siteName} · {snap.dateFrom} ~ {snap.dateTo} ({snap.timezone})
            </div>
          </div>
          <a
            href={api.publicShareCSVUrl(token, passcode)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] pa-hover-button"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </a>
        </div>
      )}

      {/* Privacy notice */}
      <div className="flex items-start gap-2 rounded-xl bg-[var(--warning-soft)] px-4 py-2.5 text-xs text-[var(--warning-text)]">
        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>{snap.kAnonymityNotice}</span>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: dict.overview.pageviews, val: formatNumber(snap.pageviews) },
          { label: dict.overview.sessions, val: formatNumber(snap.sessions) },
          { label: dict.overview.visitors, val: formatNumber(snap.visitors) },
          { label: dict.overview.conversions, val: formatNumber(snap.goalConversions) },
        ].map((k) => (
          <div key={k.label} className="rounded-2xl bg-[var(--block)] p-4">
            <div className="text-xs text-[var(--text-2)]">{k.label}</div>
            <div className="mt-1 text-xl font-bold tabular-nums text-[var(--text)]">{k.val}</div>
          </div>
        ))}
      </div>

      {/* Trend */}
      <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
        <h2 className="mb-3 text-sm font-semibold text-[var(--text)]">{dict.overview.trendTitle}</h2>
        <TrendChart data={snap.trend} dict={dict} />
      </div>

      {/* Channels (k-anonymity protected) */}
      <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
        <div className="px-4 py-3.5 md:px-5">
          <h2 className="text-sm font-semibold text-[var(--text)]">{dict.overview.channelsTitle}</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-t border-[var(--separator)] text-[var(--text-3)]">
                <th className="whitespace-nowrap py-2.5 pl-5 pr-3 font-medium">{dict.overview.colChannel}</th>
                <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">{dict.overview.colSessions}</th>
                <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">{dict.overview.colPv}</th>
                <th className="whitespace-nowrap py-2.5 pl-3 pr-5 text-right font-medium">{dict.overview.colRate}</th>
              </tr>
            </thead>
            <tbody>
              {snap.channels.map((ch) => (
                <tr key={ch.key} className="border-t border-[var(--separator)]">
                  <td className="py-2.5 pl-5 pr-3 font-medium text-[var(--text)]">{ch.label}</td>
                  {ch.suppressed ? (
                    <td colSpan={3} className="py-2.5 pl-3 pr-5 text-right">
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                        <Lock className="h-3 w-3" />
                        {dict.common.suppressedBadge}
                      </span>
                    </td>
                  ) : (
                    <>
                      <td className="px-3 py-2.5 text-right tabular-nums text-[var(--text)]">
                        {formatNumber(ch.sessions)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-[var(--text-2)]">
                        {formatNumber(ch.pageviews)}
                      </td>
                      <td className="py-2.5 pl-3 pr-5 text-right font-medium tabular-nums text-[var(--primary-text)]">
                        {formatPercent(ch.conversionRate)}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Optional frozen funnel */}
      {snap.funnel && (
        <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
          <h2 className="mb-3 text-sm font-semibold text-[var(--text)]">{snap.funnel.funnelName}</h2>
          <FunnelChart result={snap.funnel} dict={dict} />
        </div>
      )}

      {/* Optional frozen cohort */}
      {snap.cohort && snap.cohort.retentionAvailable && (
        <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
          <h2 className="mb-3 text-sm font-semibold text-[var(--text)]">{dict.funnels.cohortTitle}</h2>
          <CohortMatrix cohort={snap.cohort} dict={dict} />
        </div>
      )}
    </div>
  )
}
