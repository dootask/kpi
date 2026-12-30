import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  ClipboardPlus,
  ExternalLink,
  Loader2,
  RotateCcw,
  XCircle,
} from 'lucide-react'
import {
  DeliveryStatusBadge,
  ProviderBadge,
  formatTimeShort,
} from '#/components/StatusBadge'
import { AppDrawer } from '#/components/ui/AppDrawer'
import { apiRequest } from '#/lib/api-client'
import {
  confirmAction,
  openDooTaskAddTask,
  showToast,
} from '#/lib/dootask'
import { useI18n } from '#/lib/i18n'
import type { DeliveryRecord } from '#/lib/types'

function formatPrettyJson(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2)
  } catch {
    return raw
  }
}

export function DeliveryDetailDrawer({
  delivery,
  isAdmin,
  onClose,
  onReplayed,
}: {
  delivery: DeliveryRecord | null
  isAdmin: boolean
  onClose: () => void
  onReplayed: (newDelivery: DeliveryRecord) => void
}) {
  const { t, locale } = useI18n()
  const [replaying, setReplaying] = useState(false)
  const [frozenDelivery, setFrozenDelivery] = useState<DeliveryRecord | null>(
    delivery,
  )

  useEffect(() => {
    if (delivery) setFrozenDelivery(delivery)
  }, [delivery])

  const active = delivery ?? frozenDelivery

  async function handleReplay() {
    if (!delivery || !isAdmin) return
    const ok = await confirmAction({
      title: t('replay'),
      content: t('confirmReplay', { event: delivery.eventType }),
      okType: 'primary',
    })
    if (!ok) return

    setReplaying(true)
    try {
      const res = await apiRequest<{ delivery: DeliveryRecord }>(
        `/deliveries/${delivery.id}/replay`,
        { method: 'POST' },
      )
      await showToast(
        res.delivery.status === 'success' ? 'success' : 'warning',
        locale === 'zh'
          ? `重放完成：${res.delivery.status}`
          : `Replayed: ${res.delivery.status}`,
      )
      onReplayed(res.delivery)
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setReplaying(false)
    }
  }

  async function handleConvertToTask() {
    if (!delivery) return
    const title =
      delivery.normalized?.title ||
      `[${delivery.provider}] ${delivery.eventType}`
    const contentLines = [
      `来源连接器：${delivery.connectorName} (${delivery.provider})`,
      `事件类型：${delivery.eventType}`,
      `投递状态：${delivery.status} (HTTP ${delivery.httpStatus})`,
      delivery.normalized?.repo ? `仓库/项目：${delivery.normalized.repo}` : '',
      delivery.normalized?.actor ? `操作人：${delivery.normalized.actor}` : '',
      delivery.normalized?.summary ? `摘要：\n${delivery.normalized.summary}` : '',
      delivery.normalized?.url ? `原文链接：${delivery.normalized.url}` : '',
      delivery.errorMessage ? `错误信息：${delivery.errorMessage}` : '',
    ].filter(Boolean)

    const outcome = await openDooTaskAddTask({
      name: title.slice(0, 120),
      content: contentLines.join('\n'),
    })
    if (outcome === 'unsupported') {
      await showToast(
        'info',
        locale === 'zh'
          ? '请在工作台应用内使用一键转为任务功能'
          : 'Open inside your workspace to create a task',
      )
    }
  }

  return (
    <AppDrawer
      open={Boolean(delivery)}
      onClose={onClose}
      title={t('deliveryDetail')}
      widthClass="md:w-[660px]"
      footer={
        active ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => void handleConvertToTask()}
              className="wh-btn wh-btn-secondary h-10 px-4 text-sm md:h-8 md:text-[13px]"
            >
              <ClipboardPlus className="h-4 w-4 text-primary-text" />
              <span>{t('convertToTask')}</span>
            </button>
            {isAdmin && (
              <button
                type="button"
                disabled={replaying}
                onClick={() => void handleReplay()}
                className="wh-btn wh-btn-primary h-10 px-4 text-sm md:h-8 md:text-[13px]"
              >
                {replaying ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RotateCcw className="h-4 w-4" />
                )}
                <span>{t('replay')}</span>
              </button>
            )}
          </div>
        ) : undefined
      }
    >
      {active && (
        <div className="space-y-5">
          {/* 顶部元信息 */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ProviderBadge provider={active.provider} />
                <DeliveryStatusBadge status={active.status} />
                <span className="font-mono text-xs text-text-3">
                  HTTP {active.httpStatus} · {active.durationMs}ms
                </span>
              </div>
              <span className="text-xs text-text-3">
                {formatTimeShort(active.createdAt)}
              </span>
            </div>

            <div className="text-sm font-semibold text-foreground">
              {active.normalized?.title ||
                active.errorMessage ||
                active.eventType}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-2">
              <span>{active.connectorName}</span>
              <span className="font-mono">{active.eventType}</span>
              <span
                className={
                  active.signatureValid
                    ? 'text-primary-text'
                    : 'text-danger-text'
                }
              >
                {active.signatureValid ? '验签通过' : '验签拒绝'}
              </span>
            </div>

            {active.errorMessage && (
              <div className="rounded-xl bg-danger-soft px-3 py-2 text-xs text-danger-text">
                {active.errorMessage}
              </div>
            )}
          </div>

          {/* 标准化事件字段 */}
          {active.normalized && (
            <div className="space-y-2 border-t border-separator pt-4">
              <div className="text-xs font-semibold text-text-2">
                {t('normalizedSummary')}
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-text-3">Repo / Source: </span>
                  <span className="text-foreground">
                    {active.normalized.repo || '-'}
                  </span>
                </div>
                <div>
                  <span className="text-text-3">Actor: </span>
                  <span className="text-foreground">
                    {active.normalized.actor || '-'}
                  </span>
                </div>
                <div>
                  <span className="text-text-3">Branch / Env: </span>
                  <span className="text-foreground">
                    {active.normalized.branch || '-'}
                  </span>
                </div>
                <div>
                  <span className="text-text-3">Severity / Status: </span>
                  <span className="text-foreground">
                    {active.normalized.severity} / {active.normalized.status}
                  </span>
                </div>
              </div>
              {active.normalized.summary && (
                <pre className="whitespace-pre-wrap rounded-xl bg-fill-subtle p-3 text-xs leading-relaxed text-foreground">
                  {active.normalized.summary}
                </pre>
              )}
              {active.normalized.url && (
                <a
                  href={active.normalized.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-link hover:underline"
                >
                  <span>{active.normalized.url}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          )}

          {/* 命中规则与动作结果 */}
          <div className="space-y-2 border-t border-separator pt-4">
            <div className="text-xs font-semibold text-text-2">
              {t('matchedRulesLabel')}
            </div>
            {active.actionResults.length === 0 ? (
              <div className="text-xs text-text-3">
                {locale === 'zh'
                  ? '未触发任何路由动作'
                  : 'No routing actions triggered'}
              </div>
            ) : (
              <div className="space-y-2">
                {active.actionResults.map((a, idx) => {
                  const detail = a.detail ?? {}
                  const fingerprint =
                    typeof detail.fingerprint === 'string'
                      ? detail.fingerprint
                      : ''
                  const responseSnippet =
                    typeof detail.responseSnippet === 'string'
                      ? detail.responseSnippet
                      : ''
                  const attempts =
                    typeof detail.attempts === 'number' ? detail.attempts : null
                  const httpStatus =
                    typeof detail.httpStatus === 'number'
                      ? detail.httpStatus
                      : null

                  return (
                    <div
                      key={idx}
                      className="space-y-1.5 rounded-xl bg-fill-subtle p-3 text-xs"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5 font-medium text-foreground">
                            {a.ok ? (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-primary-text" />
                            ) : (
                              <XCircle className="h-3.5 w-3.5 shrink-0 text-danger-text" />
                            )}
                            <span className="truncate">{a.ruleName}</span>
                            {a.actionType === 'outbound_webhook' && (
                              <span className="rounded bg-info-soft px-1.5 py-0.5 text-[10px] text-info-text">
                                Outbound HTTP
                              </span>
                            )}
                            {a.actionType === 'dedup' && (
                              <span className="rounded bg-warning-soft px-1.5 py-0.5 text-[10px] text-warning-text">
                                {t('statusAggregated')}
                              </span>
                            )}
                            {a.actionType === 'suppression' && (
                              <span className="rounded bg-fill px-1.5 py-0.5 text-[10px] text-text-2">
                                {t('statusSuppressed')}
                              </span>
                            )}
                          </div>
                          <div className="break-all text-text-2">
                            {a.targetLabel} · {a.message}
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] text-text-3">
                          {a.durationMs}ms
                        </span>
                      </div>

                      {fingerprint && (
                        <div className="break-all font-mono text-[11px] text-text-3">
                          Fingerprint: {fingerprint}
                        </div>
                      )}

                      {a.actionType === 'outbound_webhook' &&
                        (httpStatus !== null ||
                          attempts !== null ||
                          responseSnippet) && (
                          <div className="space-y-1 rounded-lg bg-block p-2 font-mono text-[11px] text-text-2">
                            <div>
                              HTTP {httpStatus ?? 'ERR'} · Attempts:{' '}
                              {attempts ?? 1}
                            </div>
                            {responseSnippet && (
                              <div className="max-h-24 overflow-auto whitespace-pre-wrap break-all text-text-3">
                                {responseSnippet}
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

          {/* 脱敏请求头 */}
          <div className="space-y-2 border-t border-separator pt-4">
            <div className="text-xs font-semibold text-text-2">
              {t('requestHeadersLabel')}
            </div>
            <pre className="overflow-x-auto rounded-xl bg-fill-subtle p-3 font-mono text-[11px] leading-relaxed text-foreground">
              {JSON.stringify(active.requestHeaders, null, 2)}
            </pre>
          </div>

          {/* 原始 Payload */}
          <div className="space-y-2 border-t border-separator pt-4">
            <div className="text-xs font-semibold text-text-2">
              {t('rawPayloadLabel')}
            </div>
            <pre className="max-h-80 overflow-auto rounded-xl bg-fill-subtle p-3 font-mono text-[11px] leading-relaxed text-foreground">
              {formatPrettyJson(active.rawPayload)}
            </pre>
          </div>
        </div>
      )}
    </AppDrawer>
  )
}
