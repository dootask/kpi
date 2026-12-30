import { useEffect, useRef, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Globe,
  Wrench,
  XCircle,
} from 'lucide-react'
import {
  IncidentStatusPill,
  MonitorStatusPill,
  formatMttr,
  formatShortTime,
} from '#/components/UptimeBadges'
import { fetchPublicStatusPage } from '#/lib/api'
import { applyDocumentTheme } from '#/lib/dootask'
import { parseEmbedSearchParams } from '#/lib/embed'
import { setAppLocale, useLocale } from '#/lib/i18n'
import type { PublicStatusMonitor, PublicStatusPagePayload } from '#/lib/types'

function Daily90Bars({ monitor }: { monitor: PublicStatusMonitor }) {
  const { t } = useLocale()
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)
  const activeDay = hoveredIdx !== null ? monitor.daily90[hoveredIdx] : null

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-px sm:gap-[2px] h-7">
        {monitor.daily90.map((d, idx) => {
          const color =
            d.status === 'none'
              ? 'bg-[var(--fill)]'
              : d.status === 'up'
                ? 'bg-[var(--brand)]'
                : d.status === 'degraded'
                  ? 'bg-[var(--warning)]'
                  : 'bg-[var(--danger)]'
          return (
            <button
              key={d.date}
              type="button"
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              onFocus={() => setHoveredIdx(idx)}
              onBlur={() => setHoveredIdx(null)}
              title={`${d.date} · ${d.status === 'none' ? t('pubNoData') : `${d.uptimePct.toFixed(2)}% (${t('pubDowntimeMin')}: ${d.downtimeMinutes})`}`}
              className={`h-6 flex-1 min-w-0 rounded-[2px] transition-transform hover:scale-y-110 ${color}`}
              aria-label={`${d.date} ${d.uptimePct}%`}
            />
          )
        })}
      </div>

      <div className="flex items-center justify-between text-[11px] text-[var(--text-3)] tabular-nums">
        <span>{t('pubDaysAgo')}</span>
        <span className="truncate px-2 text-center font-medium text-[var(--text-2)]">
          {activeDay
            ? activeDay.status === 'none'
              ? `${activeDay.date} · ${t('pubNoData')}`
              : `${activeDay.date} · ${activeDay.uptimePct.toFixed(2)}%${activeDay.downtimeMinutes > 0 ? ` · ${t('pubDowntimeMin')} ${activeDay.downtimeMinutes}m` : ''}`
            : `${monitor.uptime90d.toFixed(2)}%`}
        </span>
        <span>{t('pubToday')}</span>
      </div>
    </div>
  )
}

export function PublicStatusPage({ slug }: { slug: string }) {
  const { t } = useLocale()
  const containerRef = useRef<HTMLDivElement | null>(null)

  const [data, setData] = useState<PublicStatusPagePayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [embedParams, setEmbedParams] = useState({
    embed: false,
    hideHeader: false,
  })

  useEffect(() => {
    if (typeof window === 'undefined') return
    const parsed = parseEmbedSearchParams(window.location.search)
    setEmbedParams({ embed: parsed.embed, hideHeader: parsed.hideHeader })
    if (parsed.theme) {
      applyDocumentTheme(parsed.theme)
    }
    if (parsed.lang) {
      setAppLocale(parsed.lang)
    }
    if (parsed.embed) {
      document.documentElement.style.background = 'transparent'
      document.body.style.background = 'transparent'
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setNotFound(false)
    fetchPublicStatusPage(slug)
      .then((res) => {
        if (!cancelled) setData(res)
      })
      .catch(() => {
        if (!cancelled) setNotFound(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [slug])

  // iframe 嵌入模式下使用 ResizeObserver 向宿主页同步高度，避免双滚动条
  useEffect(() => {
    if (!embedParams.embed || typeof window === 'undefined') return
    if (window.parent === window) return
    const el = containerRef.current
    if (!el) return

    let lastHeight = 0
    let timer: number | null = null

    const flush = () => {
      const height = Math.ceil(el.getBoundingClientRect().height)
      if (height > 0 && height !== lastHeight) {
        lastHeight = height
        window.parent.postMessage({ type: 'dootask:uptime:resize', height }, '*')
        window.parent.postMessage({ type: 'uptime:resize', height }, '*')
      }
    }

    const schedule = () => {
      if (timer !== null) window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        timer = null
        flush()
      }, 50)
    }

    flush()
    const observer = new ResizeObserver(schedule)
    observer.observe(el)
    window.addEventListener('load', flush)
    return () => {
      if (timer !== null) window.clearTimeout(timer)
      observer.disconnect()
      window.removeEventListener('load', flush)
    }
  }, [embedParams.embed])

  const bannerConfig =
    data?.overallStatus === 'outage'
      ? {
          bg: 'bg-[var(--danger-soft)]',
          text: 'text-[var(--danger-text)]',
          icon: <XCircle className="h-5 w-5 shrink-0" />,
          label: t('pubOutage'),
        }
      : data?.overallStatus === 'degraded'
        ? {
            bg: 'bg-[var(--warning-soft)]',
            text: 'text-[var(--warning-text)]',
            icon: <AlertTriangle className="h-5 w-5 shrink-0" />,
            label: t('pubDegraded'),
          }
        : data?.overallStatus === 'maintenance'
          ? {
              bg: 'bg-[var(--info-soft)]',
              text: 'text-[var(--info-text)]',
              icon: <Wrench className="h-5 w-5 shrink-0" />,
              label: t('pubMaintenance'),
            }
          : {
              bg: 'bg-[var(--primary-soft)]',
              text: 'text-[var(--primary-text)]',
              icon: <CheckCircle2 className="h-5 w-5 shrink-0" />,
              label: t('pubOperational'),
            }

  return (
    <div
      ref={containerRef}
      className={
        embedParams.embed
          ? 'w-full bg-transparent p-2 sm:p-3'
          : 'min-h-screen w-full bg-[var(--canvas)] px-4 py-6 sm:px-6 sm:py-8'
      }
    >
      <div
        className={
          embedParams.embed ? 'w-full space-y-4' : 'mx-auto max-w-3xl space-y-5'
        }
      >
        {loading ? (
          <div className="space-y-3 rounded-2xl bg-[var(--block)] p-6 animate-pulse">
            <div className="h-7 w-1/2 rounded bg-[var(--fill)]" />
            <div className="h-14 w-full rounded-xl bg-[var(--fill)]" />
            <div className="h-32 w-full rounded-xl bg-[var(--fill)]" />
          </div>
        ) : notFound || !data ? (
          <div className="space-y-2 rounded-2xl bg-[var(--block)] p-10 text-center">
            <Globe className="mx-auto h-10 w-10 text-[var(--text-3)]" />
            <h1 className="text-base font-semibold text-[var(--text)]">
              {t('pubNotFoundTitle')}
            </h1>
            <p className="text-xs text-[var(--text-2)]">
              {t('pubNotFoundDesc')}
            </p>
          </div>
        ) : (
          <>
            {/* 品牌页头（?hideHeader=1 时隐藏） */}
            {!embedParams.hideHeader && (
              <header className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  {data.logoUrl ? (
                    <img
                      src={data.logoUrl}
                      alt={data.title}
                      className="h-10 w-10 shrink-0 rounded-xl bg-[var(--block)] object-contain p-1"
                    />
                  ) : (
                    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                      <Activity className="h-5 w-5" />
                    </span>
                  )}
                  <div className="min-w-0">
                    <h1 className="truncate text-lg font-bold tracking-tight text-[var(--text)] sm:text-xl">
                      {data.title}
                    </h1>
                    {data.subtitle && (
                      <p className="truncate text-xs text-[var(--text-2)]">
                        {data.subtitle}
                      </p>
                    )}
                  </div>
                </div>

                <div className="text-left text-[11px] text-[var(--text-3)] sm:text-right">
                  <div>{t('pub90dUptime')}</div>
                  <div className="text-sm font-bold tabular-nums text-[var(--primary-text)]">
                    {data.overallUptime90d.toFixed(2)}%
                  </div>
                </div>
              </header>
            )}

            {/* 全局状态横幅 */}
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3.5 ${bannerConfig.bg} ${bannerConfig.text}`}
            >
              <div className="flex items-center gap-2.5 text-sm font-semibold">
                {bannerConfig.icon}
                <span>{bannerConfig.label}</span>
              </div>
              <span className="text-[11px] opacity-80">
                {formatShortTime(data.updatedAt)}
              </span>
            </div>

            {/* 分组服务与 90 天可用率绿条 */}
            <div className="space-y-4">
              {data.groups.map((grp) => (
                <section
                  key={grp.name}
                  className="space-y-3 rounded-2xl bg-[var(--block)] p-4 sm:p-5"
                >
                  <div className="text-xs font-semibold tracking-wide text-[var(--text-2)]">
                    {grp.name}
                  </div>
                  <div className="divide-y divide-[var(--separator)]">
                    {grp.monitors.map((mon) => (
                      <div
                        key={mon.id}
                        className="space-y-2 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium text-[var(--text)]">
                            {mon.name}
                          </span>
                          <MonitorStatusPill status={mon.status} />
                        </div>
                        <Daily90Bars monitor={mon} />
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>

            {/* 近期故障与维护通告 */}
            {data.showIncidents && (
              <section className="space-y-3 rounded-2xl bg-[var(--block)] p-4 sm:p-5">
                <h2 className="text-sm font-semibold text-[var(--text)]">
                  {t('pubRecentNotices')}
                </h2>
                {data.incidents.length === 0 ? (
                  <p className="text-xs text-[var(--text-3)]">
                    {t('pubNoNotices')}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {data.incidents.map((inc) => (
                      <div
                        key={inc.id}
                        className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-[var(--text)]">
                            {inc.title}
                          </span>
                          <IncidentStatusPill status={inc.status} />
                        </div>
                        {inc.summary && (
                          <p className="text-xs text-[var(--text-2)]">
                            {inc.summary}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-3)]">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {formatShortTime(inc.startedAt)}
                          </span>
                          {inc.mttrSeconds !== null && (
                            <span className="text-[var(--primary-text)] font-medium">
                              MTTR {formatMttr(inc.mttrSeconds)}
                            </span>
                          )}
                        </div>
                        {inc.updates.length > 0 && (
                          <div className="space-y-1.5 border-t border-[var(--separator)] pt-2">
                            {inc.updates.map((u) => (
                              <div
                                key={u.id}
                                className="flex flex-wrap items-baseline gap-2 text-xs"
                              >
                                <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                                  {formatShortTime(u.createdAt)}
                                </span>
                                <span className="text-[var(--text)]">
                                  {u.message}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {!embedParams.embed && (
              <footer className="pb-2 text-center text-[11px] text-[var(--text-3)]">
                {t('pubPoweredBy')}
              </footer>
            )}
          </>
        )}
      </div>
    </div>
  )
}
