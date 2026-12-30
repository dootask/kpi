import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  Calendar,
  Check,
  Copy,
  Printer,
  ShieldCheck,
  X,
} from 'lucide-react'
import { GrowthCategoryBadge, SessionStatusBadge } from '@/components/Badges'
import { PulseChart } from '@/components/PulseChart'
import { fetchReviewReportApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import {
  copyTextToClipboard,
  formatReviewReportMarkdown,
  printReviewReportA4,
} from '@/lib/export-utils'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import {
  useAnimatedPresence,
  useFrozenSnapshot,
} from '@/lib/use-animated-presence'
import type { GrowthCategory, PairSummary, ReviewReportResponse } from '@/lib/types'

type RangePreset = 'quarter' | 'halfYear' | 'year' | 'all' | 'custom'

function shiftToday(deltaDays: number): string {
  const d = new Date()
  d.setDate(d.getDate() + deltaDays)
  return d.toISOString().slice(0, 10)
}

export function ReviewReportDrawer({
  open,
  pair,
  onClose,
}: {
  open: boolean
  pair: PairSummary | null
  onClose: () => void
}) {
  const { locale, t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const displayPair = useFrozenSnapshot(pair, open)

  const [preset, setPreset] = useState<RangePreset>('year')
  const [fromDate, setFromDate] = useState(() => shiftToday(-365))
  const [toDate, setToDate] = useState(() => shiftToday(0))
  const [loading, setLoading] = useState(false)
  const [report, setReport] = useState<ReviewReportResponse | null>(null)
  const [copied, setCopied] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const loadReport = useCallback(async () => {
    if (!pair) return
    setLoading(true)
    try {
      const res = await fetchReviewReportApi(pair.id, {
        from: fromDate,
        to: toDate,
      })
      setReport(res)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [pair, fromDate, toDate])

  useEffect(() => {
    if (open && pair) {
      void loadReport()
    }
  }, [open, pair, loadReport])

  const displayReport = useFrozenSnapshot(report, open)

  function applyPreset(next: RangePreset) {
    setPreset(next)
    const today = shiftToday(0)
    setToDate(today)
    if (next === 'quarter') {
      setFromDate(shiftToday(-90))
    } else if (next === 'halfYear') {
      setFromDate(shiftToday(-180))
    } else if (next === 'year') {
      setFromDate(shiftToday(-365))
    } else if (next === 'all') {
      setFromDate('2020-01-01')
    }
  }

  async function handleCopyMarkdown() {
    if (!displayReport) return
    const md = formatReviewReportMarkdown(displayReport, locale)
    const ok = await copyTextToClipboard(md)
    if (ok) {
      setCopied(true)
      await showToast('success', t('report.copiedToast'))
      window.setTimeout(() => setCopied(false), 1800)
    } else {
      await showToast(
        'error',
        locale === 'zh' ? '复制失败，请手动复制' : 'Copy failed',
      )
    }
  }

  const groupedGrowth = useMemo(() => {
    if (!displayReport) return []
    const cats: Array<GrowthCategory> = [
      'milestone',
      'recognition',
      'skill',
      'career',
      'review',
    ]
    return cats
      .map((cat) => ({
        category: cat,
        items: displayReport.growthRecords.filter((g) => g.category === cat),
      }))
      .filter((g) => g.items.length > 0)
  }, [displayReport])

  if (!rendered) return null

  const wlTotal = displayReport
    ? displayReport.workloadDistribution.light +
      displayReport.workloadDistribution.balanced +
      displayReport.workloadDistribution.heavy +
      displayReport.workloadDistribution.overloaded
    : 0

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        data-state={state}
        onClick={onClose}
        className="ooo-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="ooo-drawer-panel relative z-10 flex h-full w-full max-w-[740px] flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        {/* Header with close button on LEFT */}
        <div className="ooo-drawer-header" data-slot="drawer-header">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors ooo-hover-fill hover:text-[var(--text)]"
          >
            <ArrowLeft className="size-4 md:hidden" />
            <X className="hidden size-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold leading-tight text-[var(--text)]">
              {t('report.title')}
              {displayPair ? ` · ${displayPair.memberName}` : ''}
            </h2>
            <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">
              {fromDate} ~ {toDate}
            </p>
          </div>
        </div>

        {/* Scrollable Body — single --block surface, flat sections without nested card borders */}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          {/* Privacy-safe notice */}
          <div className="flex items-start gap-2.5 rounded-xl bg-[var(--primary-soft)] px-3.5 py-2.5 text-xs text-[var(--primary-text)]">
            <ShieldCheck className="mt-0.5 size-4 shrink-0" />
            <span>{t('report.privacyNotice')}</span>
          </div>

          {/* Range Presets + Custom Dates */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['quarter', t('report.preset.quarter')],
                  ['halfYear', t('report.preset.halfYear')],
                  ['year', t('report.preset.year')],
                  ['all', t('report.preset.all')],
                ] as const
              ).map(([key, label]) => {
                const active = preset === key
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => applyPreset(key)}
                    className={`inline-flex h-7 items-center rounded-full px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--fill)] text-[var(--text-2)] ooo-hover-fill hover:text-[var(--text)]'
                    }`}
                  >
                    {label}
                  </button>
                )
              })}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="relative min-w-0">
                <Calendar className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => {
                    setPreset('custom')
                    setFromDate(e.target.value)
                  }}
                  className="ooo-input with-icon"
                />
              </div>
              <div className="relative min-w-0">
                <Calendar className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => {
                    setPreset('custom')
                    setToDate(e.target.value)
                  }}
                  className="ooo-input with-icon"
                />
              </div>
            </div>
          </div>

          {loading && !displayReport ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-20 animate-pulse rounded-xl bg-[var(--block-2)]"
                  />
                ))}
              </div>
              <div className="h-44 animate-pulse rounded-xl bg-[var(--block-2)]" />
            </div>
          ) : displayReport ? (
            <>
              {/* 4 Summary Metrics */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('report.sessions')}
                  </div>
                  <div className="mt-1.5 text-xl font-semibold leading-none tabular-nums text-[var(--text)]">
                    {displayReport.sessionCount}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('report.actionsDone')}
                  </div>
                  <div className="mt-1.5 text-xl font-semibold leading-none tabular-nums text-[var(--primary-text)]">
                    {displayReport.completedActionCount}
                    <span className="ml-1 text-xs font-normal text-[var(--text-3)]">
                      /{displayReport.totalActionCount} ({displayReport.completionRate}%)
                    </span>
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('report.avgMood')}
                  </div>
                  <div className="mt-1.5 text-xl font-semibold leading-none tabular-nums text-[var(--text)]">
                    {displayReport.avgMoodScore !== null
                      ? `${displayReport.avgMoodScore} / 5`
                      : '—'}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('report.growthTotal')}
                  </div>
                  <div className="mt-1.5 text-xl font-semibold leading-none tabular-nums text-[var(--text)]">
                    {displayReport.growthRecords.length}
                  </div>
                </div>
              </div>

              {/* Workload Distribution & Pulse Trend */}
              <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-[var(--text)]">
                    {t('report.workloadDist')}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2.5 text-[11px] tabular-nums text-[var(--text-2)]">
                    <span>
                      {t('workload.light')}{' '}
                      {displayReport.workloadDistribution.light}
                    </span>
                    <span>
                      {t('workload.balanced')}{' '}
                      {displayReport.workloadDistribution.balanced}
                    </span>
                    <span className="text-[var(--warning-text)]">
                      {t('workload.heavy')}{' '}
                      {displayReport.workloadDistribution.heavy}
                    </span>
                    <span className="text-[var(--danger-text)]">
                      {t('workload.overloaded')}{' '}
                      {displayReport.workloadDistribution.overloaded}
                    </span>
                  </div>
                </div>

                {wlTotal > 0 && (
                  <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                    {displayReport.workloadDistribution.light > 0 && (
                      <div
                        style={{
                          width: `${(displayReport.workloadDistribution.light / wlTotal) * 100}%`,
                          backgroundColor: 'var(--info)',
                        }}
                      />
                    )}
                    {displayReport.workloadDistribution.balanced > 0 && (
                      <div
                        style={{
                          width: `${(displayReport.workloadDistribution.balanced / wlTotal) * 100}%`,
                          backgroundColor: 'var(--brand)',
                        }}
                      />
                    )}
                    {displayReport.workloadDistribution.heavy > 0 && (
                      <div
                        style={{
                          width: `${(displayReport.workloadDistribution.heavy / wlTotal) * 100}%`,
                          backgroundColor: 'var(--warning)',
                        }}
                      />
                    )}
                    {displayReport.workloadDistribution.overloaded > 0 && (
                      <div
                        style={{
                          width: `${(displayReport.workloadDistribution.overloaded / wlTotal) * 100}%`,
                          backgroundColor: 'var(--danger)',
                        }}
                      />
                    )}
                  </div>
                )}

                {displayReport.pulseTrend.length > 0 && (
                  <div className="pt-1">
                    <PulseChart
                      points={displayReport.pulseTrend}
                      partnerName={displayReport.pair.partnerName}
                    />
                  </div>
                )}
              </div>

              {/* Categorized Growth Timeline */}
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-[var(--text)]">
                  {t('report.growthByCat')}
                </h3>
                {groupedGrowth.length === 0 ? (
                  <p className="rounded-xl bg-[var(--block-2)] px-4 py-5 text-center text-xs text-[var(--text-3)]">
                    {t('growth.empty')}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {groupedGrowth.map((group) => (
                      <div
                        key={group.category}
                        className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5"
                      >
                        <div className="flex items-center gap-2">
                          <GrowthCategoryBadge category={group.category} />
                          <span className="text-xs tabular-nums text-[var(--text-3)]">
                            {group.items.length}
                          </span>
                        </div>
                        <ul className="space-y-2">
                          {group.items.map((g) => (
                            <li key={g.id} className="space-y-0.5">
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="text-xs font-semibold text-[var(--text)]">
                                  {g.title}
                                </span>
                                <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-3)]">
                                  {g.recordDate}
                                </span>
                              </div>
                              {g.description && (
                                <p className="text-xs leading-relaxed text-[var(--text-2)]">
                                  {g.description}
                                </p>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Core Session Summaries */}
              <div className="space-y-2.5">
                <h3 className="text-sm font-semibold text-[var(--text)]">
                  {t('report.sessionHighlights')}
                </h3>
                {displayReport.sessionHighlights.length === 0 ? (
                  <p className="rounded-xl bg-[var(--block-2)] px-4 py-5 text-center text-xs text-[var(--text-3)]">
                    {t('ws.noSession')}
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)] px-3.5">
                    {displayReport.sessionHighlights.map((h) => (
                      <div key={h.sessionId} className="space-y-1.5 py-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-[var(--text)]">
                              {h.title}
                            </span>
                            <SessionStatusBadge status={h.status} />
                          </div>
                          <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                            {h.sessionDate}
                          </span>
                        </div>
                        <div className="text-[11px] tabular-nums text-[var(--text-3)]">
                          {locale === 'zh'
                            ? `议题 ${h.discussedCount}/${h.agendaCount} · 行动项 ${h.completedActionCount} 已完成 / ${h.openActionCount} 待办`
                            : `Topics ${h.discussedCount}/${h.agendaCount} · Actions ${h.completedActionCount} done / ${h.openActionCount} open`}
                        </div>
                        {h.summary && (
                          <p className="text-xs leading-relaxed text-[var(--text-2)] whitespace-pre-wrap">
                            {h.summary}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>

        {/* Sticky Footer: One-click Copy Markdown & A4 Print / PDF */}
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
          <button
            type="button"
            disabled={!displayReport}
            onClick={() => void handleCopyMarkdown()}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] disabled:opacity-50 whitespace-nowrap"
          >
            {copied ? (
              <Check className="size-3.5 text-[var(--primary-text)]" />
            ) : (
              <Copy className="size-3.5" />
            )}
            <span>{t('report.copyMd')}</span>
          </button>
          <button
            type="button"
            disabled={!displayReport}
            onClick={() => {
              if (displayReport) printReviewReportA4(displayReport, locale)
            }}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors ooo-hover-primary disabled:opacity-50 whitespace-nowrap"
          >
            <Printer className="size-3.5" />
            <span>{t('report.printPdf')}</span>
          </button>
        </div>
      </aside>
    </div>
  )
}
