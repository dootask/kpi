import { useEffect, useState } from 'react'
import {
  Activity,
  Bot,
  Copy,
  Download,
  ExternalLink,
  GitBranch,
  History,
  Pencil,
  QrCode,
  Smartphone,
  TrendingUp,
} from 'lucide-react'
import { Drawer } from './Drawer'
import { AnalyticsCharts } from './AnalyticsCharts'
import { api } from '@/lib/api'
import { copyToClipboard, openExternalUrl, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  AnalyticsData,
  ShortLinkItem,
  TargetHistoryItem,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import { formatShortDateTime } from '@/lib/utils'

export function LinkDetailDrawer({
  open,
  onOpenChange,
  link,
  onEdit,
  onShare,
  onLinkUpdated,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  link: ShortLinkItem | null
  onEdit: (item: ShortLinkItem) => void
  onShare: (item: ShortLinkItem) => void
  onLinkUpdated?: (item: ShortLinkItem) => void
}) {
  const { t, locale } = useLocale()
  const displayLink = useFrozenSnapshot(link, open)

  const [tab, setTab] = useState<'analytics' | 'targets' | 'history'>(
    'analytics',
  )
  const [days, setDays] = useState(14)
  const [excludeBots, setExcludeBots] = useState(false)
  const [checkingHealth, setCheckingHealth] = useState(false)
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null)
  const [history, setHistory] = useState<TargetHistoryItem[]>([])
  const [detailLink, setDetailLink] = useState<ShortLinkItem | null>(null)

  useEffect(() => {
    if (!open || !link) return
    let cancelled = false
    setDetailLink(link)
    void Promise.all([
      api.getLink(link.id).catch(() => null),
      api.getLinkAnalytics(link.id, days, excludeBots).catch(() => null),
    ]).then(([detailRes, statsRes]) => {
      if (cancelled) return
      if (detailRes) {
        setDetailLink(detailRes.link)
        setHistory(detailRes.history)
      }
      if (statsRes) {
        setAnalytics(statsRes)
      }
    })
    return () => {
      cancelled = true
    }
  }, [open, link, days, excludeBots])

  const activeLink = (open ? detailLink ?? link : displayLink) ?? displayLink
  const origin =
    typeof window !== 'undefined' ? window.location.origin : ''
  const shortUrl = activeLink ? `${origin}${activeLink.shortPath}` : ''

  const handleCheckHealth = async () => {
    if (!activeLink) return
    setCheckingHealth(true)
    try {
      const res = await api.checkLinkHealth(activeLink.id)
      setDetailLink(res.link)
      onLinkUpdated?.(res.link)
      showToast(
        res.link.healthStatus === 'ok'
          ? `${t.health.ok} (HTTP ${res.link.lastHttpCode || 200})`
          : `${t.health.broken}: ${res.link.healthError || 'Error'}`,
        res.link.healthStatus === 'ok' ? 'success' : 'error',
      )
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Check failed', 'error')
    } finally {
      setCheckingHealth(false)
    }
  }

  const historyActionLabel = (action: string) => {
    if (action === 'created') return t.detail.historyCreated
    if (action === 'target_updated') return t.detail.historyTargetUpdated
    if (action === 'live_items_updated') return t.detail.historyLiveUpdated
    if (action === 'mode_changed') return t.detail.historyModeChanged
    if (action === 'routing_updated') return t.detail.historyRoutingUpdated
    if (action === 'auto_failover') return t.detail.historyAutoFailover
    return t.detail.historyPolicyUpdated
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={activeLink?.title ?? t.detail.title}
      description={activeLink ? `/apps/shortlinks/r/${activeLink.code}` : ''}
      sizeClassName="md:max-w-2xl"
      footer={
        activeLink ? (
          <>
            <button
              type="button"
              onClick={() => {
                void api
                  .downloadCsv(activeLink.id, excludeBots)
                  .then(() => showToast(t.actions.csvExported, 'success'))
                  .catch((e) =>
                    showToast(
                      e instanceof Error ? e.message : 'Export failed',
                      'error',
                    ),
                  )
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t.actions.exportCsv}</span>
            </button>
            <button
              type="button"
              onClick={() => onShare(activeLink)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
            >
              <QrCode className="h-3.5 w-3.5" />
              <span>{t.actions.shareQr}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenChange(false)
                onEdit(activeLink)
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>{t.actions.edit}</span>
            </button>
          </>
        ) : undefined
      }
    >
      {activeLink && (
        <div className="space-y-4">
          {/* Quick URL Bar */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--block-2)] p-3">
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-[var(--text)]">
              {shortUrl}
            </span>
            <button
              type="button"
              onClick={() => {
                void copyToClipboard(shortUrl).then((ok) => {
                  if (ok) showToast(t.actions.copied, 'success')
                })
              }}
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]"
            >
              <Copy className="h-3 w-3" />
              <span>{t.actions.copyLink}</span>
            </button>
            <button
              type="button"
              onClick={() => openExternalUrl(shortUrl)}
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]"
            >
              <ExternalLink className="h-3 w-3" />
              <span>{t.actions.openTest}</span>
            </button>
          </div>

          {/* Inner Segmented Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
              {(
                [
                  ['analytics', t.detail.tabAnalytics, TrendingUp],
                  ['targets', t.detail.tabTargets, QrCode],
                  ['history', t.detail.tabHistory, History],
                ] as const
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs transition-colors ${
                    tab === key
                      ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-[var(--segment-shadow)]'
                      : 'font-medium text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {tab === 'analytics' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setExcludeBots((v) => !v)}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors ${
                    excludeBots
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--fill)] text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  <Bot className="h-3.5 w-3.5 shrink-0" />
                  <span>{t.analytics.excludeBots}</span>
                  {analytics && analytics.botClicks > 0 && (
                    <span className="rounded-full bg-[var(--block)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--text-2)]">
                      {analytics.botClicks}
                    </span>
                  )}
                </button>
                <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
                  {[7, 14, 30].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDays(d)}
                      className={`h-[28px] rounded-[10px] px-2.5 text-xs tabular-nums transition-colors ${
                        days === d
                          ? 'bg-[var(--segment)] font-semibold text-[var(--text)]'
                          : 'text-[var(--text-2)] hover:text-[var(--text)]'
                      }`}
                    >
                      {d}d
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {tab === 'analytics' && analytics && (
            <div className="space-y-4">
              {analytics.variants && analytics.variants.length > 0 && (
                <div className="rounded-2xl bg-[var(--block-2)] p-4">
                  <div className="mb-3 flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text)]">
                    <GitBranch className="h-4 w-4 text-[var(--primary-text)]" />
                    <span>{t.routing.variantStatsTitle}</span>
                  </div>
                  <div className="space-y-3">
                    {analytics.variants.map((v) => (
                      <div key={v.variantId} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="truncate font-semibold text-[var(--text)]">
                              {v.label}
                            </span>
                            {v.weight > 0 && (
                              <span className="shrink-0 rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--text-2)]">
                                {t.routing.targetWeight} {v.weight}
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 font-medium tabular-nums text-[var(--text)]">
                            {v.clicks} ({v.percentage}%)
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                          <div
                            className="h-full rounded-full bg-[var(--brand)] transition-all duration-300"
                            style={{
                              width: `${Math.max(4, v.percentage)}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <AnalyticsCharts data={analytics} compact />
            </div>
          )}

          {tab === 'targets' && (
            <div className="space-y-3">
              {/* Target URL Health Status Card */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3.5">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      activeLink.healthStatus === 'ok'
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : activeLink.healthStatus === 'broken'
                          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                          : 'bg-[var(--fill)] text-[var(--text-3)]'
                    }`}
                  >
                    <Activity className="h-3 w-3" />
                    <span>
                      {t.health[activeLink.healthStatus]}
                      {activeLink.lastHttpCode > 0
                        ? ` (HTTP ${activeLink.lastHttpCode})`
                        : ''}
                    </span>
                  </span>
                  {activeLink.healthError && (
                    <span className="text-xs text-[var(--danger-text)]">
                      {activeLink.healthError}
                    </span>
                  )}
                  {activeLink.lastCheckedAt && (
                    <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                      {t.health.lastChecked}:{' '}
                      {formatShortDateTime(activeLink.lastCheckedAt, locale)}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={checkingHealth}
                  onClick={() => void handleCheckHealth()}
                  className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)] disabled:opacity-50"
                >
                  <Activity
                    className={`h-3.5 w-3.5 ${checkingHealth ? 'animate-spin' : ''}`}
                  />
                  <span>
                    {checkingHealth ? t.cta.checkingHealth : t.health.checkOne}
                  </span>
                </button>
              </div>

              {activeLink.mode === 'redirect' &&
                activeLink.routingMode === 'device' && (
                  <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                      <Smartphone className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                      <span>{t.routing.device}</span>
                    </div>
                    {(
                      [
                        ['iOS', activeLink.deviceRules?.ios],
                        ['Android', activeLink.deviceRules?.android],
                        ['Desktop', activeLink.deviceRules?.desktop],
                      ] as const
                    ).map(([label, url]) =>
                      url ? (
                        <div
                          key={label}
                          className="flex items-center justify-between gap-2 rounded-lg bg-[var(--block)] px-3 py-2 text-xs"
                        >
                          <span className="shrink-0 font-semibold text-[var(--text)]">
                            {label}
                          </span>
                          <span className="min-w-0 truncate font-mono text-[11px] text-[var(--text-2)]">
                            {url}
                          </span>
                        </div>
                      ) : null,
                    )}
                  </div>
                )}

              {activeLink.mode === 'redirect' &&
                activeLink.routingMode === 'ab_split' &&
                activeLink.abVariants?.length > 0 && (
                  <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                      <GitBranch className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                      <span>{t.routing.ab_split}</span>
                    </div>
                    {activeLink.abVariants.map((v) => (
                      <div
                        key={v.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-[var(--block)] px-3 py-2 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="shrink-0 rounded-md bg-[var(--primary-soft)] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--primary-text)]">
                            {v.weight}
                          </span>
                          <span className="shrink-0 font-semibold text-[var(--text)]">
                            {v.label}
                          </span>
                          <span className="min-w-0 truncate font-mono text-[11px] text-[var(--text-2)]">
                            {v.targetUrl}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

              {activeLink.targetUrl && (
                <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                  <div className="text-xs text-[var(--text-3)]">
                    {activeLink.routingMode === 'device'
                      ? t.routing.fallbackUrl
                      : t.form.targetUrlLabel}
                  </div>
                  <div className="mt-1 break-all font-mono text-xs text-[var(--text)]">
                    {activeLink.targetUrl}
                  </div>
                </div>
              )}

              {activeLink.mode === 'live_qr' && (
                <div className="space-y-2.5">
                  {activeLink.announcement && (
                    <div className="rounded-xl bg-[var(--primary-soft)] p-3 text-xs text-[var(--primary-text)]">
                      {activeLink.announcement}
                    </div>
                  )}
                  {activeLink.liveItems.map((it) => {
                    const pct =
                      it.maxScans > 0
                        ? Math.min(
                            100,
                            Math.round((it.scanCount / it.maxScans) * 100),
                          )
                        : 0
                    return (
                      <div
                        key={it.id}
                        className="space-y-2 rounded-xl bg-[var(--block-2)] p-3"
                      >
                        <div className="flex items-center gap-3">
                          {it.qrImageUrl ? (
                            <img
                              src={it.qrImageUrl}
                              alt={it.label}
                              className="h-14 w-14 shrink-0 rounded-lg bg-white object-cover p-1"
                            />
                          ) : (
                            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-3)]">
                              <QrCode className="h-6 w-6" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-[13px] font-semibold text-[var(--text)]">
                                {it.label}
                              </span>
                              {it.isActive &&
                                activeLink.rotationMode === 'manual' && (
                                  <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--primary-text)]">
                                    {t.form.activeBadge}
                                  </span>
                                )}
                              {it.isFull && (
                                <span className="rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--danger-text)]">
                                  {t.form.cardFullBadge}
                                </span>
                              )}
                            </div>
                            {it.subtitle && (
                              <div className="mt-0.5 truncate text-xs text-[var(--text-2)]">
                                {it.subtitle}
                              </div>
                            )}
                            {it.targetUrl && (
                              <div className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-3)]">
                                {it.targetUrl}
                              </div>
                            )}
                          </div>
                          <span className="shrink-0 text-xs font-medium tabular-nums text-[var(--text-2)]">
                            {it.maxScans > 0
                              ? `${it.scanCount}/${it.maxScans}`
                              : `${it.scanCount} ${t.detail.scans}`}
                          </span>
                        </div>
                        {it.maxScans > 0 && (
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                            <div
                              className={`h-full rounded-full transition-all ${
                                it.isFull
                                  ? 'bg-[var(--danger)]'
                                  : pct >= 85
                                    ? 'bg-[var(--warning)]'
                                    : 'bg-[var(--brand)]'
                              }`}
                              style={{ width: `${Math.max(3, pct)}%` }}
                            />
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'history' && (
            <div className="space-y-2.5">
              {history.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--text-3)]">
                  {t.detail.noHistory}
                </div>
              ) : (
                history.map((h) => (
                  <div
                    key={h.id}
                    className="space-y-1.5 rounded-xl bg-[var(--block-2)] p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[var(--text)]">
                        {historyActionLabel(h.action)}
                      </span>
                      <span className="tabular-nums text-[var(--text-3)]">
                        {h.changedByName} ·{' '}
                        {formatShortDateTime(h.changedAt, locale)}
                      </span>
                    </div>
                    {h.previousSummary && (
                      <div className="break-all text-xs text-[var(--text-3)]">
                        {t.detail.before}: {h.previousSummary}
                      </div>
                    )}
                    {h.nextSummary && (
                      <div className="break-all text-xs text-[var(--text)]">
                        {t.detail.after}: {h.nextSummary}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </Drawer>
  )
}
