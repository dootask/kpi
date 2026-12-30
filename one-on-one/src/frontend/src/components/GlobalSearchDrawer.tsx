import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  CheckSquare,
  FileText,
  Lock,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import { CountPill, UserAvatar } from '@/components/Badges'
import { searchWorkspaceApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { SearchHit, SearchResultResponse, SearchScope } from '@/lib/types'

function HighlightText({ text, keyword }: { text: string; keyword: string }) {
  const kw = keyword.trim()
  if (!kw || !text) return <>{text}</>
  const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'))
  return (
    <>
      {parts.map((part, idx) =>
        part.toLowerCase() === kw.toLowerCase() ? (
          <mark
            key={idx}
            className="rounded bg-[var(--warning-soft)] px-0.5 text-[var(--warning-text)]"
          >
            {part}
          </mark>
        ) : (
          <span key={idx}>{part}</span>
        ),
      )}
    </>
  )
}

export function GlobalSearchDrawer({
  open,
  onClose,
  onSelectHit,
}: {
  open: boolean
  onClose: () => void
  onSelectHit: (hit: SearchHit) => void
}) {
  const { locale, t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<SearchScope>('all')
  const [loading, setLoading] = useState(false)
  const [data, setData] = useState<SearchResultResponse | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!open) return
    // Focus search input on desktop only (avoid popping mobile keyboard unexpectedly)
    const isDesktop = window.matchMedia('(pointer: fine)').matches
    if (isDesktop) {
      const timer = window.setTimeout(() => {
        inputRef.current?.focus({ preventScroll: true })
      }, 120)
      return () => window.clearTimeout(timer)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const trimmed = query.trim()
    if (!trimmed) {
      setData(null)
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    const timer = window.setTimeout(() => {
      void searchWorkspaceApi(trimmed, scope)
        .then((res) => {
          if (!cancelled) setData(res)
        })
        .catch((err) => {
          if (!cancelled) void showToast('error', (err as Error).message)
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 220)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [open, query, scope])

  if (!rendered) return null

  const scopeTabs: Array<{ key: SearchScope; label: string; count?: number }> = [
    { key: 'all', label: t('search.scope.all'), count: data?.counts.all },
    { key: 'agenda', label: t('search.scope.agenda'), count: data?.counts.agenda },
    { key: 'action', label: t('search.scope.action'), count: data?.counts.action },
    { key: 'growth', label: t('search.scope.growth'), count: data?.counts.growth },
    {
      key: 'private',
      label: t('search.scope.private'),
      count: data?.counts.private,
    },
  ]

  function renderScopeIcon(hitScope: SearchHit['scope']) {
    if (hitScope === 'action') return <CheckSquare className="size-3.5" />
    if (hitScope === 'growth') return <Sparkles className="size-3.5" />
    if (hitScope === 'private') return <Lock className="size-3.5" />
    return <FileText className="size-3.5" />
  }

  function scopeBadgeClasses(hitScope: SearchHit['scope']) {
    if (hitScope === 'action')
      return 'bg-[var(--info-soft)] text-[var(--info-text)]'
    if (hitScope === 'growth')
      return 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
    if (hitScope === 'private')
      return 'bg-[var(--private-soft)] text-[var(--private-text)]'
    return 'bg-[var(--fill)] text-[var(--text-2)]'
  }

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
        className="ooo-drawer-panel relative z-10 flex h-full w-full max-w-[600px] flex-col bg-[var(--block)]"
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
              {t('search.title')}
            </h2>
            <p className="mt-0.5 truncate text-xs text-[var(--text-3)]">
              {t('search.subtitle')}
            </p>
          </div>
        </div>

        {/* Search Input & Concentric Scope Tabs */}
        <div className="shrink-0 space-y-3 border-b border-[var(--separator)] px-4 pb-3.5 md:px-5">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('search.placeholder')}
              className="ooo-input with-icon pr-8"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label={t('common.reset')}
                className="absolute top-1/2 right-2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-[var(--text-3)] ooo-hover-fill hover:text-[var(--text)]"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <div className="ooo-no-scrollbar flex overflow-x-auto">
            <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5">
              {scopeTabs.map((st) => {
                const active = scope === st.key
                return (
                  <button
                    key={st.key}
                    type="button"
                    onClick={() => setScope(st.key)}
                    className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium transition-colors whitespace-nowrap select-none ${
                      active
                        ? 'bg-[var(--segment)] text-[var(--text)]'
                        : 'text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                    style={
                      active
                        ? { boxShadow: 'var(--segment-shadow)' }
                        : undefined
                    }
                  >
                    <span className="leading-none">{st.label}</span>
                    {st.count !== undefined && st.count > 0 && (
                      <CountPill
                        count={st.count}
                        tone={st.key === 'private' ? 'primary' : 'neutral'}
                      />
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {/* Results */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
          {!query.trim() ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="flex size-11 items-center justify-center rounded-2xl bg-[var(--fill)] text-[var(--text-3)]">
                <Search className="size-5" />
              </div>
              <p className="mt-3 max-w-xs text-xs text-[var(--text-3)]">
                {t('search.emptyPrompt')}
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                {(locale === 'zh'
                  ? ['网关', '告警', '看板', '复盘']
                  : ['网关', '看板', '复盘', '架构']
                ).map((kw) => (
                  <button
                    key={kw}
                    type="button"
                    onClick={() => setQuery(kw)}
                    className="inline-flex h-7 items-center rounded-full bg-[var(--fill)] px-3 text-xs text-[var(--text-2)] transition-colors ooo-hover-fill hover:text-[var(--text)]"
                  >
                    {kw}
                  </button>
                ))}
              </div>
            </div>
          ) : loading && !data ? (
            <div className="space-y-2.5 py-2">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-20 animate-pulse rounded-xl bg-[var(--block-2)]"
                />
              ))}
            </div>
          ) : !data || data.results.length === 0 ? (
            <div className="py-16 text-center text-xs text-[var(--text-3)]">
              {t('search.noResults')}
            </div>
          ) : (
            <div className="divide-y divide-[var(--separator)]">
              {data.results.map((hit) => (
                <button
                  key={`${hit.scope}-${hit.id}`}
                  type="button"
                  onClick={() => {
                    onSelectHit(hit)
                    onClose()
                  }}
                  className="group flex w-full flex-col gap-1.5 rounded-xl px-3 py-3 text-left transition-colors ooo-hover-block"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`inline-flex h-[20px] shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-medium leading-none ${scopeBadgeClasses(hit.scope)}`}
                      >
                        {renderScopeIcon(hit.scope)}
                        <span>{t(`search.scope.${hit.scope}`)}</span>
                      </span>
                      {hit.isPrivate && (
                        <span className="inline-flex h-[20px] shrink-0 items-center rounded-full bg-[var(--private-soft)] px-2 text-[10px] font-medium leading-none text-[var(--private-text)]">
                          {t('private.badge')}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-2)]">
                        <UserAvatar
                          userid={hit.partnerId}
                          name={hit.partnerName}
                          size={18}
                        />
                        <span className="truncate font-medium">
                          {hit.partnerName}
                        </span>
                      </span>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-[var(--text-3)]">
                      <Calendar className="size-3" />
                      <span>{hit.sessionDate}</span>
                    </span>
                  </div>

                  <div className="text-sm font-semibold leading-snug text-[var(--text)]">
                    <HighlightText text={hit.title} keyword={query} />
                  </div>

                  {hit.snippet && hit.snippet !== hit.title && (
                    <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-2)]">
                      <HighlightText text={hit.snippet} keyword={query} />
                    </p>
                  )}

                  <div className="flex items-center justify-between text-[11px] text-[var(--text-3)]">
                    <span className="truncate">
                      {hit.sessionTitle || hit.partnerName}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-[var(--primary-text)] opacity-80 transition-opacity group-hover:opacity-100">
                      <span>{t('search.jumpHint')}</span>
                      <ArrowRight className="size-3" />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  )
}
