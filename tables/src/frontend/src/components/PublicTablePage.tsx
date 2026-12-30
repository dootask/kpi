import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Clock,
  Download,
  Lock,
  Search,
  Sigma,
  TableProperties,
  X,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { CellRenderer } from '@/components/CellRenderer'
import {
  FieldTypeIcon,
  MemberChip,
  OptionPill,
} from '@/components/ui/Badge'
import { ApiError, fetchPublicTableApi } from '@/lib/api'
import { applyDocumentTheme } from '@/lib/dootask'
import {
  evaluateFormatRulesForRecord,
  filterAndSortRecords,
  getDisplayText,
  getFormatRulePalette,
  getPrimaryField,
  normalizeImageRefs,
  resolveSelectOption,
  type EvaluatedRowFormatting,
} from '@/lib/format'
import { initFormulaEngine } from '@/lib/formula-engine'
import { normalizeLocale, setAppLocale, useLocale } from '@/lib/i18n'
import type {
  MemberRef,
  PublicTablePayload,
} from '@/lib/types'

interface PublicTablePageProps {
  token: string
}

type PageState =
  | { kind: 'loading' }
  | { kind: 'ready'; payload: PublicTablePayload }
  | { kind: 'password'; tableName: string; invalid: boolean }
  | { kind: 'expired' }
  | { kind: 'not_found'; message?: string }

export function PublicTablePage({ token }: PublicTablePageProps) {
  const { t } = useLocale()
  const rootRef = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<PageState>({ kind: 'loading' })
  const [password, setPassword] = useState('')
  const [submittingPwd, setSubmittingPwd] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [formulaReady, setFormulaReady] = useState(false)

  const params = useMemo(
    () => new URLSearchParams(window.location.search),
    [],
  )
  const isEmbed = params.get('embed') === '1' || params.get('embed') === 'true'
  const hideHeader =
    params.get('hideHeader') === '1' || params.get('hideHeader') === 'true'
  const qpTheme = params.get('theme')
  const qpLang = params.get('lang')

  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() => {
    if (qpTheme === 'dark' || qpTheme === 'light') return qpTheme
    if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
      return 'dark'
    }
    return typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light'
  })

  // Apply ?theme=, ?lang=, and ?embed=1 transparent/auto-height mode
  useEffect(() => {
    if (qpLang) {
      setAppLocale(normalizeLocale(qpLang))
    }
    if (qpTheme === 'dark' || qpTheme === 'light') {
      setResolvedTheme(applyDocumentTheme(qpTheme))
    } else {
      const dark = window.matchMedia('(prefers-color-scheme: dark)').matches
      setResolvedTheme(applyDocumentTheme(dark ? 'dark' : 'light'))
      const mq = window.matchMedia('(prefers-color-scheme: dark)')
      const onMq = (e: MediaQueryListEvent) =>
        setResolvedTheme(applyDocumentTheme(e.matches ? 'dark' : 'light'))
      mq.addEventListener('change', onMq)
      return () => mq.removeEventListener('change', onMq)
    }
  }, [qpTheme, qpLang])

  useEffect(() => {
    document.documentElement.classList.toggle('embed-mode', isEmbed)
    return () => {
      document.documentElement.classList.remove('embed-mode')
    }
  }, [isEmbed])

  // ResizeObserver postMessage for iframe auto-height (50ms debounce + dedupe)
  useEffect(() => {
    if (!isEmbed || window.parent === window) return
    const el = rootRef.current
    if (!el) return

    let timer: ReturnType<typeof setTimeout> | null = null
    let lastHeight = 0
    const postHeight = () => {
      const h = Math.ceil(el.getBoundingClientRect().height)
      if (h > 0 && h !== lastHeight) {
        lastHeight = h
        window.parent.postMessage(
          { type: 'dootask:tables:resize', height: h },
          '*',
        )
      }
    }

    const schedulePost = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(postHeight, 50)
    }

    postHeight()
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(schedulePost)
        : null
    observer?.observe(el)
    window.addEventListener('resize', schedulePost)
    return () => {
      if (timer) clearTimeout(timer)
      observer?.disconnect()
      window.removeEventListener('resize', schedulePost)
    }
  }, [isEmbed, state])

  // Initialize MoonBit formula engine for client-side conditional formatting
  useEffect(() => {
    void initFormulaEngine().then(() => setFormulaReady(true))
  }, [])

  const loadPublicTable = useCallback(
    async (pwd?: string) => {
      try {
        const payload = await fetchPublicTableApi(token, pwd)
        setState({ kind: 'ready', payload })
      } catch (err) {
        if (err instanceof ApiError) {
          if (
            err.status === 403 &&
            (err.code === 'PASSWORD_REQUIRED' ||
              err.code === 'INVALID_PASSWORD')
          ) {
            setState({
              kind: 'password',
              tableName: err.tableName || '',
              invalid: err.code === 'INVALID_PASSWORD',
            })
            return
          }
          if (err.status === 410 || err.code === 'SHARE_EXPIRED') {
            setState({ kind: 'expired' })
            return
          }
          setState({ kind: 'not_found', message: err.message })
          return
        }
        setState({ kind: 'not_found' })
      }
    },
    [token],
  )

  useEffect(() => {
    setState({ kind: 'loading' })
    void loadPublicTable()
  }, [loadPublicTable])

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault()
    if (!password.trim() || submittingPwd) return
    setSubmittingPwd(true)
    try {
      await loadPublicTable(password.trim())
    } finally {
      setSubmittingPwd(false)
    }
  }

  const readyPayload = state.kind === 'ready' ? state.payload : null

  const activeView = useMemo(() => {
    if (!readyPayload) return null
    const views = readyPayload.views ?? []
    if (readyPayload.share.view_id) {
      const matched = views.find((v) => v.id === readyPayload.share.view_id)
      if (matched) return matched
    }
    return views.find((v) => v.type === 'grid') ?? views[0] ?? null
  }, [readyPayload])

  const allFields = readyPayload?.fields ?? []

  const visibleFields = useMemo(() => {
    const hiddenSet = new Set(activeView?.hidden_field_ids ?? [])
    const primary = getPrimaryField(allFields)
    const filtered = allFields.filter(
      (f) => f.id === primary?.id || !hiddenSet.has(f.id),
    )
    const rest = filtered.filter((f) => f.id !== primary?.id)
    return primary ? [primary, ...rest] : filtered
  }, [allFields, activeView])

  const filteredRecords = useMemo(() => {
    if (!readyPayload) return []
    return filterAndSortRecords(
      readyPayload.records,
      allFields,
      keyword,
      activeView?.filters ?? [],
      activeView?.sorts ?? [],
    )
  }, [readyPayload, allFields, keyword, activeView])

  const formattingByRecordId = useMemo(() => {
    const map = new Map<string, EvaluatedRowFormatting>()
    if (!readyPayload || !formulaReady) return map
    const rules = (readyPayload.format_rules ?? []).filter(
      (r) => r.enabled && r.expression.trim() !== '',
    )
    if (rules.length === 0) return map
    for (const rec of filteredRecords) {
      const evaluated = evaluateFormatRulesForRecord(rec, allFields, rules)
      if (
        evaluated.rowStyle ||
        Object.keys(evaluated.cellStyles).length > 0
      ) {
        map.set(rec.id, evaluated)
      }
    }
    return map
  }, [readyPayload, formulaReady, filteredRecords, allFields])

  const primaryField = visibleFields[0]

  // Loading / Gate / Error States
  if (state.kind !== 'ready') {
    return (
      <div
        ref={rootRef}
        className={`flex min-h-[280px] w-full items-center justify-center p-4 ${
          isEmbed ? 'bg-transparent' : 'h-full bg-[var(--canvas)]'
        }`}
      >
        <Toaster position="top-center" theme={resolvedTheme} richColors />
        {state.kind === 'loading' && (
          <div className="rounded-2xl bg-[var(--block)] px-6 py-5 text-sm text-[var(--text-3)]">
            {t('loading')}
          </div>
        )}

        {state.kind === 'password' && (
          <form
            onSubmit={(e) => void handleUnlock(e)}
            className="w-full max-w-sm space-y-4 rounded-2xl border border-[var(--separator)] bg-[var(--block)] p-6"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
                <Lock className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h1 className="truncate text-[15px] font-semibold text-[var(--text)]">
                  {state.tableName || t('publicPasswordTitle')}
                </h1>
                <p className="mt-0.5 text-xs text-[var(--text-3)]">
                  {t('publicPasswordDesc')}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <input
                type="password"
                className="tb-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('publicPasswordPlaceholder')}
              />
              {state.invalid && (
                <div className="flex items-center gap-1.5 text-xs text-[var(--danger-text)]">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('publicPasswordInvalid')}</span>
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={!password.trim() || submittingPwd}
              className="h-9 w-full rounded-full bg-[var(--brand)] text-xs font-medium text-white transition tb-hover-primary disabled:opacity-50"
            >
              {submittingPwd ? t('loading') : t('publicPasswordSubmit')}
            </button>
          </form>
        )}

        {state.kind === 'expired' && (
          <div className="w-full max-w-sm space-y-2 rounded-2xl border border-[var(--separator)] bg-[var(--block)] p-6 text-center">
            <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--warning-soft)] text-[var(--warning-text)]">
              <Clock className="h-5 w-5" />
            </span>
            <h1 className="text-[15px] font-semibold text-[var(--text)]">
              {t('publicExpiredTitle')}
            </h1>
            <p className="text-xs leading-relaxed text-[var(--text-3)]">
              {t('publicExpiredDesc')}
            </p>
          </div>
        )}

        {state.kind === 'not_found' && (
          <div className="w-full max-w-sm space-y-2 rounded-2xl border border-[var(--separator)] bg-[var(--block)] p-6 text-center">
            <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--fill)] text-[var(--text-3)]">
              <AlertCircle className="h-5 w-5" />
            </span>
            <h1 className="text-[15px] font-semibold text-[var(--text)]">
              {t('publicNotFoundTitle')}
            </h1>
            <p className="text-xs leading-relaxed text-[var(--text-3)]">
              {t('publicNotFoundDesc')}
            </p>
          </div>
        )}
      </div>
    )
  }

  const { table, share } = state.payload

  return (
    <div
      ref={rootRef}
      className={`flex flex-col ${
        isEmbed
          ? 'bg-transparent p-2'
          : 'h-full overflow-hidden bg-[var(--canvas)]'
      }`}
    >
      <Toaster position="top-center" theme={resolvedTheme} richColors />

      {/* Public Header (hidden when ?hideHeader=1) */}
      {!hideHeader && (
        <header
          className={`flex shrink-0 flex-wrap items-center justify-between gap-2.5 bg-transparent ${
            isEmbed ? 'pb-2.5' : 'px-4 py-3 md:px-6'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white shadow-xs" style={{ backgroundColor: '#5E6AE0' }}>
              <TableProperties className="h-4 w-4" />
            </span>
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
              {table.name}
            </h1>
            <span className="hidden shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)] sm:inline-flex">
              {t('publicReadOnlyBadge')}
            </span>
            <span className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full bg-[var(--fill)] px-2 text-[11px] tabular-nums text-[var(--text-3)]">
              {t('rowsCount', { n: filteredRecords.length })}
            </span>
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 md:w-auto md:flex-nowrap">
            <div className="relative w-full md:w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                type="text"
                className="tb-input with-icon !h-9 !rounded-full !text-xs md:!h-8"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={t('searchPlaceholder')}
              />
              {keyword && (
                <button
                  type="button"
                  onClick={() => setKeyword('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-3)] hover:text-[var(--text)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {share.allow_export && (
              <button
                type="button"
                onClick={() => {
                  void import('@/lib/excel').then(({ exportTableToXlsxDirect }) =>
                    exportTableToXlsxDirect(
                      table.name,
                      visibleFields,
                      filteredRecords,
                    ),
                  )
                }}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--brand)] px-3.5 text-xs font-medium text-white tb-hover-primary md:h-8"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{t('exportXlsx')}</span>
              </button>
            )}
          </div>
        </header>
      )}

      {/* Main Content */}
      <div
        className={`flex min-h-0 flex-1 flex-col ${
          isEmbed ? '' : 'overflow-hidden px-4 pb-4 md:px-6 md:pb-6'
        }`}
      >
        {filteredRecords.length === 0 ? (
          <div className="flex flex-1 items-center justify-center rounded-2xl border border-[var(--separator)] bg-[var(--block)] py-16 text-xs text-[var(--text-3)]">
            {t('emptyRecords')}
          </div>
        ) : (
          <>
            {/* Desktop Read-Only Table (>= 768px) */}
            <div
              className={`hidden flex-col overflow-hidden rounded-2xl border border-[var(--separator)] bg-[var(--block)] md:flex ${
                isEmbed ? '' : 'min-h-0 flex-1'
              }`}
            >
              <div className={isEmbed ? 'overflow-x-auto' : 'flex-1 overflow-auto'}>
                <table className="w-full border-collapse text-left">
                  <thead className="sticky top-0 z-10 bg-[var(--block-2)] text-xs font-medium text-[var(--text-2)]">
                    <tr className="border-b border-[var(--separator)]">
                      <th className="w-10 whitespace-nowrap border-r border-[var(--separator)] px-3 py-2 text-center text-[11px] font-normal text-[var(--text-3)]">
                        #
                      </th>
                      {visibleFields.map((field) => (
                        <th
                          key={field.id}
                          style={{ minWidth: Math.max(100, field.width || 150) }}
                          className="whitespace-nowrap border-r border-[var(--separator)] px-3 py-2 font-medium last:border-r-0"
                        >
                          <div className="flex items-center gap-1.5">
                            <FieldTypeIcon
                              type={field.type}
                              className={`h-3.5 w-3.5 shrink-0 ${
                                field.type === 'formula'
                                  ? 'text-[var(--primary-text)]'
                                  : 'text-[var(--text-3)]'
                              }`}
                            />
                            <span className="truncate">{field.name}</span>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)] text-[13px]">
                    {filteredRecords.map((rec, rowIndex) => {
                      const fmt = formattingByRecordId.get(rec.id)
                      const rowBg = fmt?.rowStyle
                        ? getFormatRulePalette(fmt.rowStyle).bg
                        : undefined
                      return (
                        <tr
                          key={rec.id}
                          style={{ backgroundColor: rowBg }}
                          className={rowBg ? '' : 'tb-hover-block'}
                        >
                          <td className="border-r border-[var(--separator)] px-2 py-2 text-center text-[11px] tabular-nums text-[var(--text-3)]">
                            {rowIndex + 1}
                          </td>
                          {visibleFields.map((field) => {
                            const cellStyle = fmt?.cellStyles[field.id]
                            const cellBg = cellStyle
                              ? getFormatRulePalette(cellStyle).bg
                              : undefined
                            return (
                              <td
                                key={field.id}
                                style={{ backgroundColor: cellBg }}
                                className="max-w-[320px] border-r border-[var(--separator)] px-3 py-2 last:border-r-0"
                              >
                                <CellRenderer
                                  field={field}
                                  record={rec}
                                  onCommit={() => {}}
                                  mode="grid"
                                  readOnly
                                />
                              </td>
                            )
                          })}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Mobile Card View (< 768px, zero horizontal scroll) */}
            <div
              className={`space-y-2.5 md:hidden ${
                isEmbed ? '' : 'flex-1 overflow-y-auto pb-4'
              }`}
            >
              {filteredRecords.map((rec) => {
                const title = primaryField
                  ? getDisplayText(primaryField, rec) || '未命名记录'
                  : rec.id
                const statusField = visibleFields.find(
                  (f) => f.type === 'select',
                )
                const statusOpt = statusField
                  ? resolveSelectOption(statusField, rec.cells[statusField.id])
                  : null
                const memberField = visibleFields.find(
                  (f) => f.type === 'member',
                )
                const members =
                  memberField && Array.isArray(rec.cells[memberField.id])
                    ? (rec.cells[memberField.id] as MemberRef[])
                    : []
                const imageField = visibleFields.find(
                  (f) => f.type === 'image',
                )
                const images = imageField
                  ? normalizeImageRefs(rec.cells[imageField.id])
                  : []
                const metricFields = visibleFields
                  .filter(
                    (f) =>
                      f.id !== primaryField?.id &&
                      f.id !== statusField?.id &&
                      f.id !== memberField?.id &&
                      f.id !== imageField?.id,
                  )
                  .slice(0, 6)
                const fmt = formattingByRecordId.get(rec.id)
                const cardBg = fmt?.rowStyle
                  ? getFormatRulePalette(fmt.rowStyle).bg
                  : undefined

                return (
                  <div
                    key={rec.id}
                    style={{ backgroundColor: cardBg }}
                    className="space-y-2.5 rounded-2xl border border-[var(--separator)] bg-[var(--block)] p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 text-sm font-semibold leading-snug text-[var(--text)]">
                        {title}
                      </div>
                      {statusOpt && (
                        <OptionPill
                          label={statusOpt.label}
                          color={statusOpt.color}
                          size="xs"
                        />
                      )}
                    </div>

                    {images.length > 0 && (
                      <div className="tb-no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                        {images.slice(0, 4).map((img, idx) => (
                          <button
                            key={`${img.url}-${idx}`}
                            type="button"
                            onClick={() =>
                              window.open(img.url, '_blank', 'noopener,noreferrer')
                            }
                            className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-[var(--separator)]"
                          >
                            <img
                              src={img.url}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    )}

                    {metricFields.length > 0 && (
                      <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--fill-subtle)] p-2.5">
                        {metricFields.map((mf) => {
                          const display = getDisplayText(mf, rec)
                          const isFormula = mf.type === 'formula'
                          return (
                            <div key={mf.id} className="min-w-0">
                              <div className="flex items-center gap-1 text-[11px] text-[var(--text-3)]">
                                {isFormula && (
                                  <Sigma className="h-3 w-3 shrink-0 text-[var(--primary-text)]" />
                                )}
                                <span className="truncate">{mf.name}</span>
                              </div>
                              <div
                                className={`mt-0.5 truncate text-xs font-medium tabular-nums ${
                                  isFormula
                                    ? 'text-[var(--primary-text)]'
                                    : 'text-[var(--text)]'
                                }`}
                              >
                                {display || '—'}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )}

                    {members.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 border-t border-[var(--separator)] pt-2">
                        {members.map((m) => (
                          <MemberChip key={m.userid} member={m} compact />
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
