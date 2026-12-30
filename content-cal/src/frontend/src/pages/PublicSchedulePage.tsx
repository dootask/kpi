import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  List as ListIcon,
  Lock,
} from 'lucide-react'
import { ChannelChip, StatusPill } from '@/components/ContentBadges'
import { ApiError, fetchPublicShare } from '@/lib/api'
import { applyDocumentTheme } from '@/lib/dootask'
import { parseEmbedSearchParams } from '@/lib/embed'
import { setAppLocale, useLocale } from '@/lib/i18n'
import type { ChannelRecord, PublicContentItem } from '@/lib/types'
import {
  currentYearMonth,
  formatDateOnly,
  formatShortDateTime,
  hexToSoftBg,
  pad2,
  shiftYearMonth,
} from '@/lib/utils'

function buildMonthGrid(ym: string) {
  const [yStr, mStr] = ym.split('-')
  const year = Number(yStr) || new Date().getFullYear()
  const monthIdx = (Number(mStr) || 1) - 1
  const first = new Date(year, monthIdx, 1)
  const startOffset = (first.getDay() + 6) % 7
  const gridStart = new Date(year, monthIdx, 1 - startOffset)
  const cells: Array<{ dateStr: string; day: number; inMonth: boolean }> = []
  for (let i = 0; i < 42; i += 1) {
    const d = new Date(
      gridStart.getFullYear(),
      gridStart.getMonth(),
      gridStart.getDate() + i,
    )
    cells.push({
      dateStr: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,
      day: d.getDate(),
      inMonth: d.getMonth() === monthIdx,
    })
  }
  return cells
}

export function PublicSchedulePage({ token }: { token: string }) {
  const { locale, t } = useLocale()
  const embedParams = useMemo(
    () =>
      parseEmbedSearchParams(
        typeof window !== 'undefined' ? window.location.search : '',
      ),
    [],
  )

  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [requiresPasscode, setRequiresPasscode] = useState(false)
  const [passcodeInput, setPasscodeInput] = useState('')
  const [passcodeError, setPasscodeError] = useState('')
  const [savedPasscode, setSavedPasscode] = useState('')

  const [shareMeta, setShareMeta] = useState<{
    title: string
    description: string
  } | null>(null)
  const [channels, setChannels] = useState<Array<ChannelRecord>>([])
  const [items, setItems] = useState<Array<PublicContentItem>>([])

  const [month, setMonth] = useState(() => currentYearMonth())
  const [channelFilter, setChannelFilter] = useState('all')
  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar')

  const rootRef = useRef<HTMLDivElement | null>(null)

  // Apply embed / theme / lang URL params
  useEffect(() => {
    if (embedParams.embed) {
      document.documentElement.classList.add('cc-embed')
    }
    if (embedParams.theme) {
      applyDocumentTheme(embedParams.theme)
    }
    if (embedParams.lang) {
      setAppLocale(embedParams.lang)
    }
    return () => {
      document.documentElement.classList.remove('cc-embed')
    }
  }, [embedParams])

  // Auto-height resize contract: postMessage `{ type: 'dootask:content-cal:resize', height }`
  useEffect(() => {
    if (!embedParams.embed || typeof window === 'undefined') return
    if (window.parent === window) return
    const el = rootRef.current
    if (!el) return

    let lastHeight = 0
    let timer: number | null = null

    const postHeight = () => {
      const h = Math.ceil(el.getBoundingClientRect().height)
      if (h > 0 && h !== lastHeight) {
        lastHeight = h
        window.parent.postMessage(
          { type: 'dootask:content-cal:resize', height: h },
          '*',
        )
      }
    }

    const schedulePost = () => {
      if (timer !== null) window.clearTimeout(timer)
      timer = window.setTimeout(postHeight, 50)
    }

    postHeight()
    const ro = new ResizeObserver(schedulePost)
    ro.observe(el)
    return () => {
      if (timer !== null) window.clearTimeout(timer)
      ro.disconnect()
    }
  }, [embedParams.embed, loading, viewMode, items.length, requiresPasscode])

  const loadData = useCallback(
    async (codeOverride?: string) => {
      setLoading(true)
      setErrorMsg('')
      setPasscodeError('')
      try {
        const res = await fetchPublicShare(token, {
          passcode: codeOverride ?? savedPasscode,
        })
        if (res.requiresPasscode) {
          setRequiresPasscode(true)
          setShareMeta({
            title: res.title || t('appTitle'),
            description: res.description || '',
          })
          return
        }
        setRequiresPasscode(false)
        setShareMeta({
          title: res.share?.title || t('appTitle'),
          description: res.share?.description || '',
        })
        setChannels(res.channels ?? [])
        setItems(res.items ?? [])
      } catch (err) {
        if (err instanceof ApiError) {
          if (err.status === 401) {
            setRequiresPasscode(true)
            setPasscodeError(t('publicPasscodeError'))
            return
          }
          if (err.status === 403) {
            setErrorMsg(t('publicDisabled'))
            return
          }
          if (err.status === 404) {
            setErrorMsg(t('publicNotFound'))
            return
          }
        }
        setErrorMsg(err instanceof Error ? err.message : 'Load failed')
      } finally {
        setLoading(false)
      }
    },
    [token, savedPasscode, t],
  )

  useEffect(() => {
    void loadData()
  }, [loadData])

  const channelMap = useMemo(() => {
    const m = new Map<string, ChannelRecord>()
    for (const c of channels) m.set(c.id, c)
    return m
  }, [channels])

  const filteredItems = useMemo(() => {
    return items.filter((it) => {
      if (channelFilter !== 'all' && !it.channelIds.includes(channelFilter)) {
        return false
      }
      return true
    })
  }, [items, channelFilter])

  const monthItems = useMemo(() => {
    return filteredItems.filter((it) => it.plannedAt.startsWith(month))
  }, [filteredItems, month])

  const itemsByDate = useMemo(() => {
    const m = new Map<string, Array<PublicContentItem>>()
    for (const it of filteredItems) {
      const d = formatDateOnly(it.plannedAt)
      if (!d) continue
      const list = m.get(d) ?? []
      list.push(it)
      m.set(d, list)
    }
    return m
  }, [filteredItems])

  const monthCells = useMemo(() => buildMonthGrid(month), [month])
  const weekdays = useMemo(() => t('weekdays').split(','), [t])
  const monthLabel = useMemo(() => {
    const [y, m] = month.split('-')
    if (locale === 'zh') return `${y} 年 ${Number(m)} 月`
    return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
    })
  }, [month, locale])

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault()
    if (!passcodeInput.trim()) return
    setSavedPasscode(passcodeInput.trim())
    await loadData(passcodeInput.trim())
  }

  return (
    <div
      ref={rootRef}
      className={`text-[var(--text)] ${
        embedParams.embed
          ? 'bg-transparent p-2'
          : 'mx-auto min-h-[100dvh] max-w-6xl bg-transparent px-4 py-6 md:px-6'
      }`}
    >
      {/* Header (omitted when hideHeader=1) */}
      {!embedParams.hideHeader && (
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span
              className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-white"
              style={{ backgroundColor: '#E06D3B' }}
            >
              <CalendarIcon className="h-5 w-5" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-semibold text-[var(--text)]">
                  {shareMeta?.title || t('appTitle')}
                </h1>
                <span className="inline-flex h-5 items-center rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)]">
                  {t('publicReadOnlyBadge')}
                </span>
              </div>
              {shareMeta?.description && (
                <p className="mt-1 text-xs text-[var(--text-2)]">
                  {shareMeta.description}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
      ) : errorMsg ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-16 text-center">
          <AlertCircle className="mb-3 h-8 w-8 text-[var(--danger-text)]" />
          <p className="text-sm font-medium text-[var(--text)]">{errorMsg}</p>
        </div>
      ) : requiresPasscode ? (
        <div className="mx-auto max-w-sm rounded-2xl bg-[var(--block)] p-6 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
            <Lock className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-[var(--text)]">
            {t('publicPasscodeTitle')}
          </h2>
          {shareMeta?.title && (
            <p className="mt-1 text-xs text-[var(--text-3)]">
              {shareMeta.title}
            </p>
          )}
          <form onSubmit={(e) => void handleUnlock(e)} className="mt-4 space-y-3">
            <input
              type="password"
              value={passcodeInput}
              onChange={(e) => setPasscodeInput(e.target.value)}
              placeholder={t('publicPasscodePlaceholder')}
              className="cc-input text-center"
            />
            {passcodeError && (
              <p className="text-xs text-[var(--danger-text)]">
                {passcodeError}
              </p>
            )}
            <button
              type="submit"
              className="inline-flex h-9 w-full items-center justify-center rounded-lg bg-[var(--brand)] text-xs font-medium text-white transition-colors cc-hover-primary"
            >
              {t('publicPasscodeSubmit')}
            </button>
          </form>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Toolbar: Month navigation + Channel filter pills + Calendar/List toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="inline-flex items-center rounded-full bg-[var(--block)] p-0.5">
              <button
                type="button"
                onClick={() => setMonth((m) => shiftYearMonth(m, -1))}
                aria-label="Prev"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-2)] cc-hover-fill hover:text-[var(--text)]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[110px] px-2 text-center text-xs font-semibold tabular-nums">
                {monthLabel}
              </span>
              <button
                type="button"
                onClick={() => setMonth((m) => shiftYearMonth(m, 1))}
                aria-label="Next"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-2)] cc-hover-fill hover:text-[var(--text)]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
              <button
                type="button"
                onClick={() => setViewMode('calendar')}
                className={`inline-flex h-[28px] items-center gap-1 rounded-[10px] px-3 text-xs font-medium transition-colors ${
                  viewMode === 'calendar'
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                <CalendarIcon className="h-3.5 w-3.5" />
                <span>{t('navCalendar')}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`inline-flex h-[28px] items-center gap-1 rounded-[10px] px-3 text-xs font-medium transition-colors ${
                  viewMode === 'list'
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                <ListIcon className="h-3.5 w-3.5" />
                <span>{t('navList')}</span>
              </button>
            </div>
          </div>

          {/* Channel filter chips */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setChannelFilter('all')}
              className={`inline-flex h-7 items-center rounded-full px-3 text-xs font-medium transition-colors ${
                channelFilter === 'all'
                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                  : 'bg-[var(--block)] text-[var(--text-2)]'
              }`}
            >
              {t('allChannels')}
            </button>
            {channels.map((ch) => {
              const active = channelFilter === ch.id
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setChannelFilter(ch.id)}
                  className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors"
                  style={
                    active
                      ? {
                          backgroundColor: hexToSoftBg(ch.color, 0.18),
                          color: 'var(--text)',
                          boxShadow: `inset 0 0 0 1px ${ch.color}`,
                        }
                      : {
                          backgroundColor: 'var(--block)',
                          color: 'var(--text-2)',
                        }
                  }
                >
                  <span
                    className="size-1.5 rounded-full"
                    style={{ backgroundColor: ch.color }}
                  />
                  <span>{ch.name}</span>
                </button>
              )
            })}
          </div>

          {/* Calendar Grid (Desktop) / Agenda List (Mobile or List mode) */}
          {viewMode === 'calendar' && (
            <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
              <div className="grid grid-cols-7 border-b border-[var(--separator)] bg-[var(--block-2)]">
                {weekdays.map((wd) => (
                  <div
                    key={wd}
                    className="px-3 py-2 text-xs font-medium text-[var(--text-3)]"
                  >
                    {locale === 'zh' ? `周${wd}` : wd}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 divide-x divide-y divide-[var(--separator)]">
                {monthCells.map((cell) => {
                  const dayItems = itemsByDate.get(cell.dateStr) ?? []
                  return (
                    <div
                      key={cell.dateStr}
                      className={`min-h-[104px] p-2 ${
                        cell.inMonth
                          ? 'bg-[var(--block)]'
                          : 'bg-[var(--block-2)]/60'
                      }`}
                    >
                      <span
                        className={`mb-1.5 inline-block text-xs font-semibold tabular-nums ${
                          cell.inMonth
                            ? 'text-[var(--text)]'
                            : 'text-[var(--text-4)]'
                        }`}
                      >
                        {cell.day}
                      </span>
                      <div className="space-y-1">
                        {dayItems.map((it) => {
                          const ch = it.channelIds
                            .map((cid) => channelMap.get(cid))
                            .find(Boolean)
                          const accent = ch?.color || '#2F7AE5'
                          return (
                            <div
                              key={it.id}
                              className="rounded-md px-1.5 py-1 text-[11px] leading-tight"
                              style={{
                                backgroundColor: hexToSoftBg(accent, 0.13),
                                borderLeft: `2.5px solid ${accent}`,
                              }}
                            >
                              <p className="truncate font-medium text-[var(--text)]">
                                {it.title}
                              </p>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* List View (Always visible on mobile, or on desktop when viewMode==='list') */}
          <div
            className={
              viewMode === 'calendar' ? 'space-y-2.5 md:hidden' : 'space-y-2.5'
            }
          >
            {(viewMode === 'list' ? filteredItems : monthItems).length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] px-6 py-12 text-center text-xs text-[var(--text-3)]">
                {t('emptyContents')}
              </div>
            ) : (
              (viewMode === 'list' ? filteredItems : monthItems).map((it) => (
                <div
                  key={it.id}
                  className="rounded-2xl bg-[var(--block)] p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] text-[var(--text-3)]">
                          {it.code}
                        </span>
                        <span className="text-xs tabular-nums text-[var(--text-3)]">
                          {formatShortDateTime(it.plannedAt)}
                        </span>
                      </div>
                      <h3 className="mt-1 text-sm font-semibold text-[var(--text)]">
                        {it.title}
                      </h3>
                      {it.summary && (
                        <p className="mt-1 text-xs leading-relaxed text-[var(--text-2)]">
                          {it.summary}
                        </p>
                      )}
                    </div>
                    <StatusPill status={it.status} />
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    {it.channelIds.map((cid) => {
                      const ch = channelMap.get(cid)
                      return ch ? (
                        <ChannelChip key={cid} channel={ch} compact />
                      ) : null
                    })}
                    {it.tags.map((tg) => (
                      <span
                        key={tg}
                        className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-3)]"
                      >
                        #{tg}
                      </span>
                    ))}
                  </div>

                  {it.publishLinks.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--separator)] pt-2.5">
                      {it.publishLinks.map((lk) => {
                        const ch = channelMap.get(lk.channelId)
                        return (
                          <a
                            key={lk.id}
                            href={lk.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                          >
                            <span>{ch?.name || t('openLink')}</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )
                      })}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
