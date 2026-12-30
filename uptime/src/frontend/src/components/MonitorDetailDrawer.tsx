import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Activity,
  ArrowLeft,
  CheckSquare,
  Copy,
  Edit3,
  Pause,
  Play,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react'
import {
  HeartbeatStrip,
  IncidentStatusPill,
  LatencySparkline,
  MonitorStatusPill,
  MonitorTypePill,
  SslBadge,
  formatMttr,
  formatShortTime,
} from '#/components/UptimeBadges'
import {
  deleteMonitorApi,
  fetchMonitorDetail,
  probeMonitorNowApi,
  updateMonitorApi,
} from '#/lib/api'
import { useBackLayer } from '#/lib/back-intercept'
import {
  confirmAction,
  openDooTaskAddTask,
  showToast,
} from '#/lib/dootask'
import { holdDrawerCapsule } from '#/lib/host-layout'
import { useLocale } from '#/lib/i18n'
import { useAnimatedPresence } from '#/lib/use-animated-presence'
import type { Monitor, MonitorDetail } from '#/lib/types'

interface Props {
  monitorId: string | null
  isAdmin: boolean
  onClose: () => void
  onEdit: (m: Monitor) => void
  onChanged: () => void
  onSelectIncident: (incidentId: string) => void
}

export function MonitorDetailDrawer({
  monitorId,
  isAdmin,
  onClose,
  onEdit,
  onChanged,
  onSelectIncident,
}: Props) {
  const { t } = useLocale()
  const open = Boolean(monitorId)
  const { rendered, state } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  const [detail, setDetail] = useState<MonitorDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [probing, setProbing] = useState(false)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const load = useCallback(async (id: string) => {
    setLoading(true)
    try {
      const res = await fetchMonitorDetail(id)
      setDetail(res.monitor)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!monitorId) return
    void load(monitorId)
  }, [monitorId, load])

  if (!rendered) return null

  const activeDetail =
    open && monitorId && detail && detail.id !== monitorId ? null : detail

  const pushUrl =
    activeDetail?.heartbeatToken && typeof window !== 'undefined'
      ? `${window.location.origin}/apps/uptime/api/public/push/${activeDetail.heartbeatToken}`
      : ''

  async function handleProbeNow() {
    if (!detail) return
    setProbing(true)
    try {
      const res = await probeMonitorNowApi(detail.id)
      setDetail(res.monitor)
      onChanged()
      if (res.monitor.status === 'down') {
        await showToast('error', `探测异常：${res.monitor.lastError || '失败'}`)
      } else {
        await showToast(
          'success',
          `探测完成：${res.monitor.lastLatencyMs ?? 0}ms`,
        )
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setProbing(false)
    }
  }

  async function handleTogglePause() {
    if (!activeDetail) return
    if (!activeDetail.paused) {
      const ok = await confirmAction({
        title: '暂停巡检',
        content: `确定暂停监控项「${activeDetail.name}」的巡检与告警吗？`,
        okType: 'warning',
      })
      if (!ok) return
    }
    try {
      await updateMonitorApi(activeDetail.id, { paused: !activeDetail.paused })
      await load(activeDetail.id)
      onChanged()
      await showToast('success', activeDetail.paused ? '已恢复巡检' : '已暂停巡检')
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleDelete() {
    if (!detail) return
    const ok = await confirmAction({
      title: '删除监控项',
      content: `确定删除监控项「${detail.name}」及其历史巡检记录吗？此操作不可撤销。`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteMonitorApi(detail.id)
      await showToast('success', '监控项已删除')
      onChanged()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleCreateTask() {
    if (!detail) return
    const nowText = detail.lastCheckedAt
      ? new Date(detail.lastCheckedAt).toLocaleString('zh-CN', { hour12: false })
      : new Date().toLocaleString('zh-CN', { hour12: false })
    const res = await openDooTaskAddTask({
      name: `[服务巡检] ${detail.name} 异常排查与复盘`,
      content: [
        `服务名称：${detail.name}`,
        `所属分组：${detail.groupName}`,
        `探测类型：${detail.type.toUpperCase()} (${detail.target})`,
        `当前状态：${detail.status}`,
        `报错摘要：${detail.lastError || '无最新报错（常规复盘/优化）'}`,
        `检测时间：${nowText}`,
        detail.sslDaysRemaining !== null
          ? `SSL 剩余天数：${detail.sslDaysRemaining} 天`
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
    })
    if (res === 'unsupported') {
      await showToast('info', '请在工作台应用内使用一键创建任务功能')
    }
  }

  async function handleCopyPushUrl() {
    if (!pushUrl) return
    try {
      await navigator.clipboard.writeText(pushUrl)
      await showToast('success', t('copied'))
    } catch {
      await showToast('warning', pushUrl)
    }
  }

  const drawerNode = (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div
        data-state={state}
        onClick={onClose}
        className="up-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="up-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] md:max-w-[560px]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="up-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--fill)] text-[var(--text)] up-hover-fill"
            aria-label={t('close')}
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] font-semibold text-[var(--text)]">
              {activeDetail?.name || '监控详情'}
            </div>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
          {loading && !activeDetail ? (
            <div className="space-y-3">
              <div className="h-24 animate-pulse rounded-xl bg-[var(--block-2)]" />
              <div className="h-40 animate-pulse rounded-xl bg-[var(--block-2)]" />
            </div>
          ) : activeDetail ? (
            <>
              {/* 基础状态与操作 */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <MonitorStatusPill status={activeDetail.status} />
                  <MonitorTypePill type={activeDetail.type} />
                  <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                    {activeDetail.groupName}
                  </span>
                  <SslBadge days={activeDetail.sslDaysRemaining} />
                  {activeDetail.demoMode && (
                    <span className="rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[11px] text-[var(--info-text)]">
                      {t('demoBadge')}
                    </span>
                  )}
                </div>

                <div className="break-all rounded-xl bg-[var(--block-2)] px-3 py-2 font-mono text-xs text-[var(--text-2)]">
                  {activeDetail.type === 'http'
                    ? `${activeDetail.method} ${activeDetail.target}`
                    : activeDetail.target}
                </div>

                {activeDetail.lastError && (
                  <div className="rounded-xl bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger-text)]">
                    {activeDetail.lastError}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={probing}
                    onClick={() => void handleProbeNow()}
                    className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground up-hover-primary disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 shrink-0 ${probing ? 'animate-spin' : ''}`}
                    />
                    {probing ? t('probing') : t('probeNow')}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCreateTask()}
                    className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] up-hover-fill"
                  >
                    <CheckSquare className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                    {t('createEmergencyTask')}
                  </button>

                  {isAdmin && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleTogglePause()}
                        className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] up-hover-fill"
                      >
                        {activeDetail.paused ? (
                          <Play className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <Pause className="h-3.5 w-3.5 shrink-0" />
                        )}
                        {activeDetail.paused ? t('resume') : t('pause')}
                      </button>
                      <button
                        type="button"
                        onClick={() => onEdit(activeDetail)}
                        className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] up-hover-fill"
                      >
                        <Edit3 className="h-3.5 w-3.5 shrink-0" />
                        {t('edit')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete()}
                        className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                      >
                        <Trash2 className="h-3.5 w-3.5 shrink-0" />
                        {t('delete')}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Heartbeat 推入地址 */}
              {activeDetail.type === 'heartbeat' && pushUrl && (
                <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {t('heartbeatPushUrl')}
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 truncate rounded-lg bg-[var(--block-2)] px-2.5 py-1.5 text-[11px] text-[var(--text-2)]">
                      {pushUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopyPushUrl()}
                      className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] up-hover-fill"
                    >
                      <Copy className="h-3.5 w-3.5 shrink-0" />
                      {t('copy')}
                    </button>
                  </div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    示例：<code>curl -fsS &quot;{pushUrl}?status=up&amp;ping=12&quot;</code>
                  </div>
                </div>
              )}

              {/* 核心指标 */}
              <div className="grid grid-cols-2 gap-2.5 border-t border-[var(--separator)] pt-4 sm:grid-cols-4">
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('avgLatency')}
                  </div>
                  <div className="mt-1 text-base font-bold tabular-nums text-[var(--text)]">
                    {activeDetail.avgLatencyMs} ms
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('uptime24h')}
                  </div>
                  <div className="mt-1 text-base font-bold tabular-nums text-[var(--primary-text)]">
                    {activeDetail.uptime24h.toFixed(2)}%
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('uptime30d')}
                  </div>
                  <div className="mt-1 text-base font-bold tabular-nums text-[var(--primary-text)]">
                    {activeDetail.uptime30d.toFixed(2)}%
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-3">
                  <div className="text-[11px] text-[var(--text-3)]">
                    巡检策略
                  </div>
                  <div className="mt-1 text-sm font-semibold tabular-nums text-[var(--text)]">
                    {activeDetail.intervalSec}s · ×{activeDetail.retryThreshold}
                  </div>
                </div>
              </div>

              {/* 响应时间折线图 & 近 30 次心跳 */}
              <div className="space-y-3 border-t border-[var(--separator)] pt-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                    <Activity className="h-3.5 w-3.5 text-[var(--brand)]" />
                    {t('responseChartTitle')}
                  </div>
                  <span className="text-[11px] text-[var(--text-3)]">
                    {formatShortTime(activeDetail.lastCheckedAt)}
                  </span>
                </div>
                <HeartbeatStrip bars={activeDetail.recentHeartbeats} count={30} />
                <LatencySparkline bars={activeDetail.recentHeartbeats} />
              </div>

              {/* 关联故障记录 */}
              {activeDetail.recentIncidents.length > 0 && (
                <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {t('relatedIncidentsTitle')}
                  </div>
                  <div className="space-y-2">
                    {activeDetail.recentIncidents.map((inc) => (
                      <button
                        key={inc.id}
                        type="button"
                        onClick={() => onSelectIncident(inc.id)}
                        className="flex w-full items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-left up-hover-fill"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-medium text-[var(--text)]">
                            {inc.title}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                            {formatShortTime(inc.startedAt)}
                            {inc.mttrSeconds !== null &&
                              ` · MTTR ${formatMttr(inc.mttrSeconds)}`}
                          </div>
                        </div>
                        <IncidentStatusPill status={inc.status} />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 巡检日志 */}
              <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                <div className="text-xs font-semibold text-[var(--text)]">
                  {t('checkLogsTitle')}
                </div>
                <div className="space-y-1.5">
                  {activeDetail.checks.slice(0, 20).map((chk) => (
                    <div
                      key={chk.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            chk.status === 'up'
                              ? 'bg-[var(--brand)]'
                              : chk.status === 'degraded'
                                ? 'bg-[var(--warning)]'
                                : 'bg-[var(--danger)]'
                          }`}
                        />
                        <span className="truncate text-[var(--text)]">
                          {chk.message || chk.status}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-[11px] tabular-nums text-[var(--text-3)]">
                        <span>{chk.latencyMs}ms</span>
                        <span>{formatShortTime(chk.checkedAt)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : null}
        </div>
      </aside>
    </div>
  )

  return typeof document !== 'undefined'
    ? createPortal(drawerNode, document.body)
    : drawerNode
}
