import { useCallback, useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, Search } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  SignedPhotoGrid,
  UserChip,
  formatDateTimeShort,
} from '@/components/InspectBadges'
import { fetchRecords } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { InspectionRecord } from '@/lib/types'

export function RecordsView({
  refreshKey,
  focusRecordId,
  onFocusRecordConsumed,
}: {
  refreshKey: number
  focusRecordId?: string | null
  onFocusRecordConsumed?: () => void
}) {
  const { t } = useLocale()
  const [records, setRecords] = useState<Array<InspectionRecord>>([])
  const [hasLoaded, setHasLoaded] = useState(false)
  const [resultFilter, setResultFilter] = useState('all')
  const [keyword, setKeyword] = useState('')
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetchRecords({
        result: resultFilter,
        keyword,
      })
      setRecords(res.items ?? [])
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setHasLoaded(true)
    }
  }, [resultFilter, keyword])

  useEffect(() => {
    void load()
  }, [load, refreshKey])

  useEffect(() => {
    if (!focusRecordId || !hasLoaded) return
    const exists = records.some((r) => r.id === focusRecordId)
    if (exists) {
      setExpandedId(focusRecordId)
      window.requestAnimationFrame(() => {
        const el = document.getElementById(`inspect-record-${focusRecordId}`)
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      })
    }
    onFocusRecordConsumed?.()
  }, [focusRecordId, hasLoaded, records, onFocusRecordConsumed])

  return (
    <div className="space-y-3">
      {/* 筛选条 */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
          <input
            className="ins-input with-icon"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={t('searchRecordsPlaceholder')}
          />
        </div>
        <AppSelect
          variant="pill"
          value={resultFilter}
          onValueChange={setResultFilter}
          className="max-w-[180px]"
          options={[
            { value: 'all', label: t('filterAllStatus') },
            { value: 'normal', label: t('statusNormal') },
            { value: 'abnormal', label: t('statusAbnormal') },
          ]}
        />
      </div>

      {/* 列表（静默 SWR 刷新无骨架屏闪烁） */}
      {!hasLoaded ? (
        <div className="space-y-2.5">
          <div className="h-20 animate-pulse rounded-2xl bg-[var(--block)]" />
          <div className="h-20 animate-pulse rounded-2xl bg-[var(--block)]" />
        </div>
      ) : records.length === 0 ? (
        <div className="rounded-2xl bg-[var(--block)] py-14 text-center text-sm text-[var(--text-3)]">
          {t('noRecords')}
        </div>
      ) : (
        <div className="space-y-2.5">
          {records.map((rec) => {
            const expanded = expandedId === rec.id
            return (
              <div
                key={rec.id}
                id={`inspect-record-${rec.id}`}
                className="overflow-hidden rounded-2xl bg-[var(--block)] ins-card-hover"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : rec.id)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-[var(--text)]">
                        {rec.pointName}
                      </span>
                      <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-2)]">
                        {rec.pointCode}
                      </span>
                      <span
                        className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-medium ${
                          rec.result === 'abnormal'
                            ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                            : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        }`}
                      >
                        {rec.result === 'abnormal'
                          ? t('abnormalCountBadge', { n: rec.abnormalCount })
                          : t('statusNormal')}
                      </span>
                      <span className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] text-[var(--text-3)]">
                        {t(`source_${rec.source}`)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                      <span>{rec.pointArea || '未分组'}</span>
                      <span>{rec.templateName}</span>
                      <UserChip
                        userid={rec.inspectorId}
                        name={rec.inspectorName}
                        avatar={rec.inspectorAvatar}
                      />
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-xs tabular-nums text-[var(--text-3)]">
                      {formatDateTimeShort(rec.checkedAt)}
                    </span>
                    {expanded ? (
                      <ChevronUp className="h-4 w-4 text-[var(--text-3)]" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-[var(--text-3)]" />
                    )}
                  </div>
                </button>

                {expanded && (
                  <div className="space-y-3 border-t border-[var(--separator)] px-4 py-3.5">
                    <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
                      {rec.answers.map((ans) => (
                        <div
                          key={ans.itemId}
                          className={`rounded-xl px-3 py-2 text-xs ${
                            ans.status === 'abnormal'
                              ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                              : 'bg-[var(--fill-subtle)] text-[var(--text)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-medium">
                              {ans.label}
                            </span>
                            <span className="shrink-0 font-semibold tabular-nums">
                              {ans.itemType === 'number'
                                ? `${ans.value}${ans.unit}`
                                : ans.itemType === 'checkbox'
                                  ? ans.value === 'true'
                                    ? '已确认'
                                    : '未确认'
                                  : ans.itemType === 'text'
                                    ? ans.value || '—'
                                    : ans.status === 'abnormal'
                                      ? '异常'
                                      : '正常'}
                            </span>
                          </div>
                          {ans.itemType === 'number' &&
                            ans.prevNumericValue !== null &&
                            ans.delta !== null && (
                              <div className="mt-0.5 text-[11px] opacity-80">
                                上次 {ans.prevNumericValue}
                                {ans.unit} · 较上次{' '}
                                {ans.delta >= 0 ? `+${ans.delta}` : ans.delta}
                                {ans.unit}
                              </div>
                            )}
                          {ans.note && (
                            <div className="mt-0.5 text-[11px] opacity-80">
                              {ans.note}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    {rec.remark && (
                      <p className="text-xs text-[var(--text-2)]">
                        现场备注：{rec.remark}
                      </p>
                    )}

                    {rec.photos.length > 0 && (
                      <div className="max-w-md">
                        <SignedPhotoGrid fileIds={rec.photos} />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
