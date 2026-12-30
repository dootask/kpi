import { useState } from 'react'
import {
  Download,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react'
import {
  DeliveryStatusBadge,
  ProviderBadge,
  formatTimeShort,
} from '#/components/StatusBadge'
import { TruncatedTitle } from '#/components/TruncatedTitle'
import { AppSelect } from '#/components/ui/AppSelect'
import { apiRequest } from '#/lib/api-client'
import {
  confirmAction,
  downloadDooTaskFile,
  showToast,
} from '#/lib/dootask'
import { useI18n } from '#/lib/i18n'
import type { ConnectorDto, DeliveryRecord } from '#/lib/types'

export function DeliveriesTab({
  deliveries,
  total,
  connectors,
  isAdmin,
  loading,
  connectorId,
  status,
  query,
  onFilterChange,
  onSelectDelivery,
  onRefresh,
}: {
  deliveries: Array<DeliveryRecord>
  total: number
  connectors: Array<ConnectorDto>
  isAdmin: boolean
  loading: boolean
  connectorId: string
  status: string
  query: string
  onFilterChange: (next: {
    connectorId?: string
    status?: string
    query?: string
  }) => void
  onSelectDelivery: (d: DeliveryRecord) => void
  onRefresh: () => void
}) {
  const { t, locale } = useI18n()
  const [exporting, setExporting] = useState(false)

  const activeFilterCount =
    (connectorId !== 'all' ? 1 : 0) +
    (status !== 'all' ? 1 : 0) +
    (query.trim() ? 1 : 0)

  const connectorOptions = [
    { value: 'all', label: t('allConnectors') },
    ...connectors.map((c) => ({ value: c.id, label: c.name })),
  ]

  const statusOptions = [
    { value: 'all', label: t('statusAll') },
    { value: 'success', label: t('statusSuccess') },
    { value: 'partial', label: t('statusPartial') },
    { value: 'failed', label: t('statusFailed') },
    { value: 'skipped', label: t('statusSkipped') },
    { value: 'rejected', label: t('statusRejected') },
    { value: 'aggregated', label: t('statusAggregated') },
    { value: 'suppressed', label: t('statusSuppressed') },
  ]

  async function handleExportCsv() {
    setExporting(true)
    try {
      const res = await apiRequest<{ url: string }>('/downloads/sign', {
        method: 'POST',
        json: {
          connectorId: connectorId !== 'all' ? connectorId : undefined,
          status: status !== 'all' ? status : undefined,
          q: query.trim() || undefined,
        },
      })
      await downloadDooTaskFile(res.url, 'webhook-deliveries.csv')
      await showToast('success', locale === 'zh' ? '已开始导出 CSV' : 'CSV export started')
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setExporting(false)
    }
  }

  async function handleClearLogs() {
    if (!isAdmin) return
    const ok = await confirmAction({
      title: t('clearLogs'),
      content: t('confirmClearLogs'),
      okType: 'danger',
    })
    if (!ok) return
    try {
      const qs = connectorId !== 'all' ? `?connectorId=${encodeURIComponent(connectorId)}` : ''
      await apiRequest(`/deliveries${qs}`, { method: 'DELETE' })
      await showToast('success', locale === 'zh' ? '日志已清空' : 'Logs cleared')
      onRefresh()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      {/* 筛选栏：移动端搜索框独占首行、筛选与操作按钮折行等高（h-9 md:h-8） */}
      <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between md:gap-3">
        <div className="relative w-full md:w-64 md:shrink-0">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-text-3" />
          <input
            type="text"
            value={query}
            onChange={(e) => onFilterChange({ query: e.target.value })}
            placeholder={t('searchLogs')}
            className="wh-input with-icon md:rounded-full"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-[148px] flex-1 sm:flex-none md:w-48">
            <AppSelect
              value={connectorId}
              onValueChange={(v) => onFilterChange({ connectorId: v })}
              options={connectorOptions}
            />
          </div>
          <div className="min-w-[128px] flex-1 sm:flex-none md:w-auto md:min-w-[136px]">
            <AppSelect
              value={status}
              onValueChange={(v) => onFilterChange({ status: v })}
              options={statusOptions}
            />
          </div>
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={() =>
                onFilterChange({ connectorId: 'all', status: 'all', query: '' })
              }
              className="wh-btn wh-btn-secondary h-9 shrink-0 whitespace-nowrap px-3 text-sm md:h-8 md:text-[13px]"
            >
              {t('reset')}
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            className="wh-btn wh-btn-secondary wh-btn-icon h-9 w-9 shrink-0 md:h-8 md:w-8"
            aria-label="Refresh"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportCsv()}
            className="wh-btn wh-btn-secondary h-9 shrink-0 whitespace-nowrap px-3 text-sm md:h-8 md:text-[13px]"
          >
            {exporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            <span>{t('exportCsv')}</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => void handleClearLogs()}
              className="wh-btn wh-btn-danger wh-btn-icon h-9 w-9 shrink-0 md:h-8 md:w-8"
              title={t('clearLogs')}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* 结果列表 */}
      {loading && deliveries.length === 0 ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-20 animate-pulse rounded-2xl bg-block" />
          ))}
        </div>
      ) : deliveries.length === 0 ? (
        <div className="rounded-2xl bg-block px-6 py-12 text-center text-sm text-text-3">
          {t('noDataYet')}
        </div>
      ) : (
        <>
          {/* 宽屏表格 */}
          <div className="hidden overflow-x-auto rounded-2xl bg-block md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-separator text-xs text-text-3">
                  <th className="px-5 py-3 font-medium whitespace-nowrap">
                    {locale === 'zh' ? '状态' : 'Status'}
                  </th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">
                    {locale === 'zh' ? '事件 / 标题' : 'Event / Title'}
                  </th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">
                    {locale === 'zh' ? '连接器' : 'Connector'}
                  </th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">
                    {locale === 'zh' ? '命中规则' : 'Rules'}
                  </th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">
                    {locale === 'zh' ? '耗时' : 'Latency'}
                  </th>
                  <th className="px-5 py-3 text-right font-medium whitespace-nowrap">
                    {locale === 'zh' ? '时间' : 'Time'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-separator">
                {deliveries.map((d) => (
                  <tr
                    key={d.id}
                    onClick={() => onSelectDelivery(d)}
                    className="wh-hover-block cursor-pointer transition-colors"
                  >
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-1.5">
                        <DeliveryStatusBadge status={d.status} />
                        {d.isTest && (
                          <span className="rounded bg-info-soft px-1.5 py-0.5 text-[10px] font-medium text-info-text">
                            TEST
                          </span>
                        )}
                        {d.replayedFromId && (
                          <span className="rounded bg-warning-soft px-1.5 py-0.5 text-[10px] font-medium text-warning-text">
                            REPLAY
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="max-w-[300px] px-3 py-3">
                      <TruncatedTitle
                        text={d.normalized?.title || d.errorMessage || d.eventType}
                        className="font-medium text-foreground"
                      />
                      <div className="mt-0.5 truncate text-xs text-text-3">
                        {d.eventType} · HTTP {d.httpStatus}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-1.5">
                        <ProviderBadge provider={d.provider} />
                        <span className="max-w-[140px] truncate text-xs text-text-2">
                          {d.connectorName}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-xs tabular-nums text-text-2">
                      {d.matchedRuleNames.length > 0
                        ? `${d.matchedRuleNames.length} (${d.actionResults.filter((a) => a.ok).length}/${d.actionResults.length})`
                        : '-'}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap font-mono text-xs tabular-nums text-text-3">
                      {d.durationMs}ms
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap text-xs tabular-nums text-text-3">
                      {formatTimeShort(d.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* 窄屏色块卡片 */}
          <div className="space-y-3 md:hidden">
            {deliveries.map((d) => (
              <div
                key={d.id}
                onClick={() => onSelectDelivery(d)}
                className="rounded-2xl bg-block p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <ProviderBadge provider={d.provider} />
                    <DeliveryStatusBadge status={d.status} />
                  </div>
                  <span className="text-[11px] text-text-3">
                    {formatTimeShort(d.createdAt)}
                  </span>
                </div>
                <div className="mt-2">
                  <TruncatedTitle
                    text={d.normalized?.title || d.errorMessage || d.eventType}
                    className="text-sm font-medium text-foreground"
                  />
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-3">
                  <span>{d.connectorName}</span>
                  <span>{d.eventType}</span>
                  <span>{d.durationMs}ms</span>
                </div>
              </div>
            ))}
          </div>

          <div className="text-right text-xs text-text-3">
            {locale === 'zh'
              ? `共 ${total} 条记录（当前显示 ${deliveries.length} 条）`
              : `Total ${total} records (showing ${deliveries.length})`}
          </div>
        </>
      )}
    </div>
  )
}
