import { useEffect, useState } from 'react'
import { Clock, ShieldCheck, Trash2 } from 'lucide-react'
import { api } from '@/lib/api'
import { confirmAction, notifyError, notifySuccess } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { personalSecretVault } from '@/lib/secret-vault'
import type { AuditEvent, HistoryEntry } from '@/lib/types'
import {
  formatBytes,
  formatTimeShort,
  methodBadgeClass,
  statusCodeBadgeClass,
} from '@/lib/utils'

export function HistoryTab() {
  const { locale, t } = useI18n()
  const [subTab, setSubTab] = useState<'history' | 'audit'>('history')
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [audit, setAudit] = useState<AuditEvent[]>([])

  const load = async () => {
    try {
      const [hRes, aRes] = await Promise.all([api.listHistory(), api.listAudit(100)])
      setHistory(hRes.items)
      setAudit(aRes.items)
    } catch {}
  }

  useEffect(() => {
    void load()
  }, [])

  const handleClear = async () => {
    const ok = await confirmAction({
      title: t('clearHistoryTitle'),
      content: t('clearHistoryDesc'),
      confirmText: t('confirm'),
      cancelText: t('cancel'),
      type: 'warning',
    })
    if (!ok) return
    try {
      await api.clearHistory()
      personalSecretVault.clearAll()
      await notifySuccess(
        locale === 'zh'
          ? '已清空个人历史并同步销毁浏览器内存中的全部个人敏感值'
          : 'History cleared and all in-memory personal secrets purged',
      )
      void load()
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
              subTab === 'history'
                ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            {t('personalHistory')} ({history.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('audit')}
            className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
              subTab === 'audit'
                ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            {t('auditLog')} ({audit.length})
          </button>
        </div>

        {subTab === 'history' && (
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] hover:opacity-90"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t('clearHistoryBtn')}
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 rounded-xl bg-[var(--block)] px-3.5 py-2 text-xs text-[var(--text-2)]">
        <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
        <span>
          {locale === 'zh'
            ? '个人历史仅保留最近 7 天（最多 200 条）脱敏路径模板、状态码与耗时，绝不记录请求头、请求体或任何个人密值。'
            : 'Personal history keeps at most 200 redacted entries for 7 days (template path, status, duration only; zero headers or secrets).'}
        </span>
      </div>

      {subTab === 'history' ? (
        history.length === 0 ? (
          <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-xs text-[var(--text-3)]">
            {t('noData')}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                      <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                        {locale === 'zh' ? '接口模板' : 'Endpoint Template'}
                      </th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">
                        {locale === 'zh' ? '环境 / 模式' : 'Env / Mode'}
                      </th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">
                        {locale === 'zh' ? '结果' : 'Outcome'}
                      </th>
                      <th className="px-3 py-3 font-medium whitespace-nowrap">
                        {locale === 'zh' ? '耗时 / 大小' : 'Duration / Size'}
                      </th>
                      <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">
                        {locale === 'zh' ? '时间' : 'Time'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {history.map((h) => (
                      <tr key={h.id} className="al-hover-block transition-colors">
                        <td className="py-2.5 pl-4 pr-3">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-flex w-12 shrink-0 justify-center rounded px-1 py-0.5 font-mono text-[10px] font-semibold ${methodBadgeClass(h.method)}`}
                            >
                              {h.method}
                            </span>
                            <code className="font-mono text-[var(--text)]">{h.pathTemplate}</code>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-[var(--text-2)]">
                          {h.envName || '—'} ·{' '}
                          {h.executionMode === 'server_forward' ? t('modeForward') : t('modeDirect')}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {h.statusCode > 0 ? (
                            <span
                              className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${statusCodeBadgeClass(h.statusCode)}`}
                            >
                              {h.statusCode}
                            </span>
                          ) : (
                            <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] text-[var(--warning-text)]">
                              {h.outcome}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[var(--text-2)] tabular-nums">
                          {h.durationMs} ms · {formatBytes(h.responseSize)}
                        </td>
                        <td className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap text-[var(--text-3)] tabular-nums">
                          {formatTimeShort(h.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Mobile Cards */}
            <div className="space-y-2.5 md:hidden">
              {history.map((h) => (
                <div key={h.id} className="space-y-1.5 rounded-2xl bg-[var(--block)] p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${methodBadgeClass(h.method)}`}
                      >
                        {h.method}
                      </span>
                      <code className="truncate font-mono text-[var(--text)]">{h.pathTemplate}</code>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--text-2)]">
                      {h.statusCode || h.outcome}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)]">
                    <span>{h.envName}</span>
                    <span className="tabular-nums">{h.durationMs} ms</span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock className="h-3 w-3" />
                      {formatTimeShort(h.createdAt)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )
      ) : (
        <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          <div className="divide-y divide-[var(--separator)]">
            {audit.map((ev) => (
              <div
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--text)]">
                      {ev.action}
                    </span>
                    <span className="text-[var(--text-2)]">{ev.diffSummary}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                    {ev.actorName || 'System'} · {ev.resourceType}/{ev.resourceId}
                  </div>
                </div>
                <span className="shrink-0 text-[11px] text-[var(--text-3)] tabular-nums">
                  {formatTimeShort(ev.createdAt)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
