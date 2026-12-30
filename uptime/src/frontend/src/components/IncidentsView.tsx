import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  ArrowLeft,
  CheckSquare,
  Clock,
  Plus,
  Send,
  Trash2,
  Wrench,
  X,
} from 'lucide-react'
import {
  IncidentStatusPill,
  SeverityPill,
  formatMttr,
  formatShortTime,
} from '#/components/UptimeBadges'
import { AppSelect } from '#/components/ui/AppSelect'
import {
  addIncidentUpdateApi,
  createIncidentApi,
  deleteIncidentApi,
  fetchIncidents,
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
import type {
  Incident,
  IncidentKind,
  IncidentSeverity,
  IncidentStatus,
  Monitor,
} from '#/lib/types'

interface IncidentsViewProps {
  active?: boolean
  monitors: Array<Monitor>
  isAdmin: boolean
  selectedIncidentId: string | null
  createOpen: boolean
  onSelectIncident: (id: string | null) => void
  onCloseCreate: () => void
  onOpenCreate: () => void
  onUnresolvedChange: (count: number) => void
}

export function IncidentsView({
  active = true,
  monitors,
  isAdmin,
  selectedIncidentId,
  createOpen,
  onSelectIncident,
  onCloseCreate,
  onOpenCreate,
  onUnresolvedChange,
}: IncidentsViewProps) {
  const { t } = useLocale()
  const [incidents, setIncidents] = useState<Array<Incident>>([])
  const [loading, setLoading] = useState(true)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [kindFilter, setKindFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchIncidents({
        kind: kindFilter,
        status: statusFilter,
      })
      setIncidents(res.items ?? [])
      onUnresolvedChange(res.unresolvedCount ?? 0)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
      setHasLoaded(true)
    }
  }, [kindFilter, statusFilter, onUnresolvedChange])

  useEffect(() => {
    if (!active) return
    void load()
  }, [active, load])

  const selectedIncident =
    incidents.find((i) => i.id === selectedIncidentId) ?? null

  return (
    <div className="space-y-4">
      {/* 筛选栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <AppSelect
            variant="pill"
            value={kindFilter}
            onValueChange={setKindFilter}
            className="w-auto min-w-[112px]"
            options={[
              { value: 'all', label: t('incKind_all') },
              { value: 'incident', label: t('incKind_incident') },
              { value: 'maintenance', label: t('incKind_maintenance') },
            ]}
          />
          <AppSelect
            variant="pill"
            value={statusFilter}
            onValueChange={setStatusFilter}
            className="w-auto min-w-[112px]"
            options={[
              { value: 'all', label: t('status_all') },
              { value: 'open', label: '进行中' },
              { value: 'resolved', label: t('incStatus_resolved') },
              { value: 'scheduled', label: t('incStatus_scheduled') },
              { value: 'completed', label: t('incStatus_completed') },
            ]}
          />
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={onOpenCreate}
            className="inline-flex h-9 md:h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] up-hover-fill"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            {t('newIncident')}
          </button>
        )}
      </div>

      {/* 列表 */}
      {!hasLoaded && loading ? (
        <div className="space-y-2.5">
          {[1, 2, 3].map((k) => (
            <div
              key={k}
              className="h-24 animate-pulse rounded-2xl bg-[var(--block)]"
            />
          ))}
        </div>
      ) : incidents.length === 0 ? (
        <div className="rounded-2xl bg-[var(--block)] px-6 py-12 text-center">
          <AlertTriangle className="mx-auto h-8 w-8 text-[var(--text-3)]" />
          <div className="mt-2.5 text-sm font-semibold text-[var(--text)]">
            {t('noIncidentsTitle')}
          </div>
          <p className="mt-1 text-xs text-[var(--text-3)]">
            {t('noIncidentsDesc')}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {incidents.map((inc) => (
            <button
              key={inc.id}
              type="button"
              onClick={() => onSelectIncident(inc.id)}
              className="w-full rounded-2xl bg-[var(--block)] p-4 text-left transition up-card-hover"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <span
                    className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                      inc.kind === 'maintenance'
                        ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                        : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                    }`}
                  >
                    {inc.kind === 'maintenance' ? (
                      <Wrench className="h-3.5 w-3.5" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-[var(--text)]">
                        {inc.title}
                      </span>
                      <SeverityPill severity={inc.severity} />
                      <span className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[10px] text-[var(--text-3)]">
                        {inc.autoGenerated ? t('autoDetected') : t('manualNotice')}
                      </span>
                    </div>
                    {inc.summary && (
                      <p className="mt-1 line-clamp-2 text-xs text-[var(--text-2)]">
                        {inc.summary}
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)]">
                      {inc.monitorName && (
                        <span className="font-medium text-[var(--text-2)]">
                          {inc.monitorName}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {formatShortTime(inc.startedAt)}
                      </span>
                      {inc.mttrSeconds !== null && (
                        <span className="rounded-md bg-[var(--primary-soft)] px-1.5 py-0.5 font-medium text-[var(--primary-text)] tabular-nums">
                          {t('mttrLabel')} {formatMttr(inc.mttrSeconds)}
                        </span>
                      )}
                      <span>{inc.updates.length} 条进展</span>
                    </div>
                  </div>
                </div>
                <IncidentStatusPill status={inc.status} />
              </div>
            </button>
          ))}
        </div>
      )}

      {/* 新建故障/维护通告弹窗 */}
      <IncidentCreateModal
        open={createOpen}
        monitors={monitors}
        onClose={onCloseCreate}
        onCreated={() => void load()}
      />

      {/* 故障详情与时间线抽屉 */}
      <IncidentDetailDrawer
        incident={selectedIncident}
        isAdmin={isAdmin}
        onClose={() => onSelectIncident(null)}
        onChanged={() => void load()}
      />
    </div>
  )
}

function IncidentCreateModal({
  open,
  monitors,
  onClose,
  onCreated,
}: {
  open: boolean
  monitors: Array<Monitor>
  onClose: () => void
  onCreated: () => void
}) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 180)
  useBackLayer(open, onClose)

  const [kind, setKind] = useState<IncidentKind>('incident')
  const [title, setTitle] = useState('')
  const [severity, setSeverity] = useState<IncidentSeverity>('major')
  const [monitorId, setMonitorId] = useState('')
  const [summary, setSummary] = useState('')
  const [scheduledStart, setScheduledStart] = useState('')
  const [scheduledEnd, setScheduledEnd] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setKind('incident')
    setTitle('')
    setSeverity('major')
    setMonitorId('')
    setSummary('')
    setScheduledStart('')
    setScheduledEnd('')
  }, [open])

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  if (!rendered) return null

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) {
      await showToast('warning', '请填写通告标题')
      return
    }
    setSaving(true)
    try {
      await createIncidentApi({
        kind,
        title: title.trim(),
        severity: kind === 'maintenance' ? 'maintenance' : severity,
        monitorId: monitorId || null,
        summary: summary.trim(),
        scheduledStart:
          kind === 'maintenance' && scheduledStart
            ? new Date(scheduledStart).toISOString()
            : null,
        scheduledEnd:
          kind === 'maintenance' && scheduledEnd
            ? new Date(scheduledEnd).toISOString()
            : null,
      })
      await showToast(
        'success',
        kind === 'maintenance' ? '计划维护窗口已发布' : '故障通告已发布',
      )
      onCreated()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const drawerNode = (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        data-state={state}
        onClick={onClose}
        className="up-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="up-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] md:max-w-[540px]"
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
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--text)]">
            {t('newIncident')}
          </h2>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0 space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  通告类型
                </label>
                <AppSelect
                  value={kind}
                  onValueChange={(v) => setKind(v as IncidentKind)}
                  options={[
                    { value: 'incident', label: '故障排查通告' },
                    { value: 'maintenance', label: '计划维护窗口' },
                  ]}
                />
              </div>
              <div className="min-w-0 space-y-1">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  影响级别
                </label>
                <AppSelect
                  value={kind === 'maintenance' ? 'maintenance' : severity}
                  disabled={kind === 'maintenance'}
                  onValueChange={(v) => setSeverity(v as IncidentSeverity)}
                  options={[
                    { value: 'minor', label: '轻度波动' },
                    { value: 'major', label: '主要故障' },
                    { value: 'critical', label: '核心中断' },
                    { value: 'maintenance', label: '计划维护' },
                  ]}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                标题 *
              </label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="如：核心网关升级维护窗口 / 华东节点访问异常"
                className="up-input"
                required
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                关联监控项（可选）
              </label>
              <AppSelect
                value={monitorId}
                onValueChange={setMonitorId}
                options={[
                  { value: '', label: '不指定（全局通告）' },
                  ...monitors.map((m) => ({ value: m.id, label: m.name })),
                ]}
              />
            </div>

            {kind === 'maintenance' && (
              <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="min-w-0 space-y-1">
                  <label className="block text-xs font-medium text-[var(--text-2)]">
                    计划开始时间
                  </label>
                  <input
                    type="datetime-local"
                    value={scheduledStart}
                    onChange={(e) => setScheduledStart(e.target.value)}
                    className="up-input"
                  />
                </div>
                <div className="min-w-0 space-y-1">
                  <label className="block text-xs font-medium text-[var(--text-2)]">
                    计划结束时间
                  </label>
                  <input
                    type="datetime-local"
                    value={scheduledEnd}
                    onChange={(e) => setScheduledEnd(e.target.value)}
                    className="up-input"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                通告摘要与初始进展
              </label>
              <textarea
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="说明影响范围、排查方向或维护方案…"
                className="up-textarea"
              />
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
            <button
              type="button"
              onClick={onClose}
              className="h-8 pointer-coarse:h-10 shrink-0 whitespace-nowrap rounded-full bg-[var(--fill-button)] px-4 text-[13px] pointer-coarse:text-sm font-medium text-[var(--text)] up-hover-fill"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-8 pointer-coarse:h-10 shrink-0 whitespace-nowrap rounded-full bg-primary px-4 text-[13px] pointer-coarse:text-sm font-medium text-primary-foreground up-hover-primary disabled:opacity-60"
            >
              {saving ? '发布中…' : '发布'}
            </button>
          </div>
        </form>
      </aside>
    </div>
  )

  return typeof document !== 'undefined'
    ? createPortal(drawerNode, document.body)
    : drawerNode
}

function IncidentDetailDrawer({
  incident,
  isAdmin,
  onClose,
  onChanged,
}: {
  incident: Incident | null
  isAdmin: boolean
  onClose: () => void
  onChanged: () => void
}) {
  const { t } = useLocale()
  const open = Boolean(incident)
  const { rendered, state } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  const [cachedIncident, setCachedIncident] = useState<Incident | null>(
    incident,
  )
  const [nextStatus, setNextStatus] = useState<IncidentStatus>('identified')
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!incident) return
    setCachedIncident(incident)
    if (incident.kind === 'maintenance') {
      setNextStatus(
        incident.status === 'scheduled' ? 'in_progress' : 'completed',
      )
    } else {
      const flow: Record<string, IncidentStatus> = {
        investigating: 'identified',
        identified: 'monitoring',
        monitoring: 'resolved',
        resolved: 'resolved',
      }
      setNextStatus(flow[incident.status] ?? 'monitoring')
    }
    setMessage('')
  }, [incident])

  const resolved = open ? incident : cachedIncident
  if (!rendered || !resolved) return null
  const current = resolved

  async function handlePostUpdate(e: React.FormEvent) {
    e.preventDefault()
    if (!message.trim()) {
      await showToast('warning', '请填写时间线进展说明')
      return
    }
    setSubmitting(true)
    try {
      await addIncidentUpdateApi(current.id, {
        status: nextStatus,
        message: message.trim(),
      })
      setMessage('')
      await showToast('success', '时间线已更新')
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDelete() {
    const ok = await confirmAction({
      title: '删除事件记录',
      content: `确定删除「${current.title}」吗？`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteIncidentApi(current.id)
      await showToast('success', '记录已删除')
      onChanged()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleCreateTask() {
    const res = await openDooTaskAddTask({
      name: `[故障复盘] ${current.title}`,
      content: [
        `事件标题：${current.title}`,
        `关联服务：${current.monitorName || '全局'}`,
        `发生时间：${new Date(current.startedAt).toLocaleString('zh-CN', { hour12: false })}`,
        `报错摘要：${current.errorDetail || current.summary || '-'}`,
        current.mttrSeconds !== null
          ? `恢复时长 (MTTR)：${formatMttr(current.mttrSeconds)}`
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
    })
    if (res === 'unsupported') {
      await showToast('info', '请在工作台应用内使用一键创建任务功能')
    }
  }

  const statusOptions =
    current.kind === 'maintenance'
      ? [
          { value: 'scheduled', label: t('incStatus_scheduled') },
          { value: 'in_progress', label: t('incStatus_in_progress') },
          { value: 'completed', label: t('incStatus_completed') },
        ]
      : [
          { value: 'investigating', label: t('incStatus_investigating') },
          { value: 'identified', label: t('incStatus_identified') },
          { value: 'monitoring', label: t('incStatus_monitoring') },
          { value: 'resolved', label: t('incStatus_resolved') },
        ]

  const detailDrawerNode = (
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
        className="up-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] md:max-w-[540px]"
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
          <div className="min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--text)]">
            {current.title}
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <IncidentStatusPill status={current.status} />
              <SeverityPill severity={current.severity} />
              {current.monitorName && (
                <span className="inline-flex items-center whitespace-nowrap rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] leading-none text-[var(--text-2)]">
                  {current.monitorName}
                </span>
              )}
              {current.mttrSeconds !== null && (
                <span className="inline-flex h-[20px] shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-medium leading-none tabular-nums text-[var(--primary-text)]">
                  <span>MTTR {formatMttr(current.mttrSeconds)}</span>
                </span>
              )}
            </div>

            {current.summary && (
              <p className="text-xs leading-relaxed text-[var(--text-2)]">
                {current.summary}
              </p>
            )}

            {current.errorDetail && (
              <div className="rounded-xl bg-[var(--danger-soft)] px-3 py-2 font-mono text-[11px] text-[var(--danger-text)]">
                {current.errorDetail}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleCreateTask()}
                className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground up-hover-primary"
              >
                <CheckSquare className="h-3.5 w-3.5 shrink-0" />
                {t('createEmergencyTask')}
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  {t('delete')}
                </button>
              )}
            </div>
          </div>

          {/* 时间线 */}
          <div className="space-y-3 border-t border-[var(--separator)] pt-4">
            <div className="text-xs font-semibold text-[var(--text)]">
              {t('timelineTitle')}
            </div>
            <div className="space-y-3 pl-2">
              {current.updates.map((upd, idx) => (
                <div
                  key={upd.id}
                  className="relative border-l-2 border-[var(--separator)] pb-2 pl-4 last:pb-0"
                >
                  <span
                    className={`absolute -left-[5px] top-1 h-2 w-2 rounded-full ${
                      idx === current.updates.length - 1
                        ? 'bg-[var(--brand)]'
                        : 'bg-[var(--text-4)]'
                    }`}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <IncidentStatusPill status={upd.status} />
                    <span className="text-[11px] font-medium text-[var(--text-2)]">
                      {upd.authorName}
                    </span>
                    <span className="text-[11px] text-[var(--text-3)]">
                      {formatShortTime(upd.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--text)]">
                    {upd.message}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* 追加时间线进度 */}
          {isAdmin && (
            <form
              id="incident-timeline-form"
              onSubmit={(e) => void handlePostUpdate(e)}
              className="space-y-3 border-t border-[var(--separator)] pt-4"
            >
              <div className="text-xs font-semibold text-[var(--text)]">
                {t('addTimelineUpdate')}
              </div>
              <AppSelect
                value={nextStatus}
                onValueChange={(v) => setNextStatus(v as IncidentStatus)}
                options={statusOptions}
              />
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="输入排查定位结果、切换方案或恢复确认说明…"
                className="up-textarea"
                required
              />
            </form>
          )}
        </div>

        {isAdmin && (
          <div className="flex shrink-0 items-center justify-end border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
            <button
              type="submit"
              form="incident-timeline-form"
              disabled={submitting}
              className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-4 text-[13px] pointer-coarse:text-sm font-medium text-primary-foreground up-hover-primary disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5 shrink-0" />
              {submitting ? '提交中…' : '发布进度'}
            </button>
          </div>
        )}
      </aside>
    </div>
  )

  return typeof document !== 'undefined'
    ? createPortal(detailDrawerNode, document.body)
    : detailDrawerNode
}
